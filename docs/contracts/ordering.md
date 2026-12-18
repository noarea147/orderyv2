# Contract — ordering (`ordering`)

Orders end to end: `POST /orders`, guest / customer tracking (SSE), the business order board, service
requests ("call the waiter" / "request the bill"), the QR web menu `/q/[token]` and the dashboard
board `/dashboard/orders`. Money = integer millimes. Errors use the core envelope.

Server logic: `apps/web/src/server/orders/*` (importable from server components and other features).

## 1. Customer / guest API (base `/api/v1`)

| Route | Auth | Body / query | Response |
|---|---|---|---|
| `POST /orders` | public (rate limit `orders`) | `orderCreateSchema` (shared) + optional `returnUrl`; header `Idempotency-Key` (or body `idempotencyKey`, 8–80 chars) | `201 OrderView` with `accessToken`, `paymentId`, `paymentUrl` (Konnect) |
| `GET /orders/:orderId` | customer who placed it, guest with `?token=` / `x-access-token`, venue staff (`order:board`), admin | — | `OrderView` (staff: + `customerPhone`, `acceptedAt`, `readyAt`) — 404 for everyone else |
| `GET /orders/:orderId/stream` | same | `?token=` | SSE: `order.updated` `{ type, order: OrderView, at }`; the current state is sent first |
| `POST /orders/:orderId/cancel` | customer / guest token | `?token=` | `OrderView` — only while `pending` (409 `INVALID_TRANSITION` after) |
| `GET /orders/:orderId/reorder` | customer / guest token | `?token=` | `reorderResponseSchema` `{ venue, lines, changes }` — "Order again": what can be ordered now, re-priced, and what changed; writes nothing |
| `GET /me/orders` | user | `cursor`, `limit` | `{ items: OrderView[], nextCursor }`, newest first |
| `POST /service-requests` | public (10 / 10 min / IP) | `{ qrToken /* table token */, type: 'call_waiter' \| 'bill', paymentPreference?: 'cash' \| 'card', note? }` | `201 ServiceRequestDto`; an open request of the same type for the table (< 10 min) is returned instead of a new one; a venue (no table) token → 400 `details.reason='table_required'` |
| `GET /service-requests/:requestId?qrToken=` | the table holding the QR | — | `ServiceRequestDto` (guest polls it to show "a waiter is on the way") |

`OrderView` = shared `OrderDto` + `paymentId: string | null`, `itemCount` (qty of available lines),
staff only `acceptedAt`, `readyAt` (`orderViewSchema` in `@/server/orders/dto`).
`ServiceRequestDto = { id, venueId, type, status: 'open'|'acknowledged', table: {id,label,zone}|null, note, createdAt, acknowledgedAt }`.

### `POST /orders` rules (in this order)

1. Idempotency: a key already used for this venue returns the same order (with `accessToken`). Concurrent
   duplicates are serialized (per-venue advisory lock + unique key).
2. Venue published (404), plan has `ordering` (409 `ORDERING_DISABLED` `details.reason='plan'`), `acceptOrders`
   (`'paused'`), mode toggle (`'dine_in_off'` / `'pickup_off'`).
3. `dine_in` needs a **table** QR token of this venue (400 `details.reason='table_required'`); pickup ignores the table.
4. Guests must send `guestName` + `guestPhone` (`+216…`, normalized); signed-in customers may add a phone.
5. Hours (Africa/Tunis engine): dine-in and ASAP pickup → open now; scheduled pickup → `pickupAt ≥ now + pickupPrepMinutes`
   (2 min tolerance; 422 `fieldErrors.pickupAt=['too_early']`), ≤ 24 h ahead, open at `pickupAt`. Closed → 409
   `VENUE_CLOSED` (`details.reason`, `opensAt`). A venue without any hours is not blocked.
6. Lines: item of one of the venue's menus (else 409 `ITEM_UNAVAILABLE` `reason='not_on_menu'`), available
   (`'sold_out'`), its menu window active now (`'menu_not_active'`, `activeFrom/To`); variant required when the item
   has variants and must belong to it; options must belong to the item, no duplicates, at most the group's
   `maxSelectable` (422 `details.group/max`). **Every price is recomputed** (variant or item price + option extras);
   client prices are ignored.
7. `totalMillimes ≥ minOrderMillimes` (400 `details.reason='min_order'`).
8. Order number: day letter + daily counter (`F04`). A `Payment` (purpose `order`) is created for both methods:
   cash stays `pending` until staff confirm it; Konnect is initialised right away and `paymentUrl` returned
   (default return page `/q/<token>/order/<id>?t=<accessToken>`; mobile passes its own `returnUrl`, in which
   `{orderId}` and `{accessToken}` are filled in; `POST /payments/:id/init?token=<accessToken>` resumes the payment).
9. Records `order_placed` analytics (source `qr` / `app` / `web`), publishes SSE, notifies staff in-app.

**Konnect orders reach the board only once paid** (hook `onPaymentSucceeded('order')` publishes `order.created`).
A failed / cancelled Konnect payment cancels the still-pending order (`paymentStatus` follows).

## 2. Business API

| Route | Permission | Notes |
|---|---|---|
| `GET /biz/venues/:venueId/orders/board` | `order:board` | `BoardResponse { venueId, orderingFeature, settings {acceptOrders, acceptDineIn, acceptPickup, pickupPrepMinutes, minOrderMillimes}, orders: OrderView[] /* active + served < 3 h, on-board only */, serviceRequests, today {orders, revenueMillimes}, at }` |
| `GET /biz/venues/:venueId/orders/stream` | `order:board` | SSE: `ready`, `order.created`, `order.updated` (`{ type, order, at }`), `service.created`, `service.updated` (`{ request, at }`) |
| `GET /biz/venues/:venueId/orders` | `order:history` | `orderHistoryQuerySchema` (status csv, type, from/to local dates, tableId, cursor, limit) → `{ items, nextCursor, summary {count, revenueMillimes /* excl. cancelled/rejected */} }` |
| `GET /biz/venues/:venueId/orders/export` | `order:export` + plan `csvExport` | same filters (+ `locale`), CSV UTF-8 BOM, max 10 000 rows |
| `GET /biz/orders/:orderId` | `order:board` | staff `OrderView` |
| `PATCH /biz/orders/:orderId` | `order:update_status` | `orderStatusUpdateSchema` `{ status, reason? }` — shared transition map; `rejected` needs a reason (422); concurrent change → 409 `CONFLICT`; cancel/reject releases a pending payment (`cancelled`) or marks a paid one `refunded` |
| `POST /biz/orders/:orderId/items/:orderItemId/unavailable` | `order:update_status` | `{ soldOut = true }` — line struck out, total + pending payment amount recalculated, menu item marked sold out, customer notified; nothing left → order rejected |
| `POST /biz/orders/:orderId/mark-paid` | `order:update_status` | confirms the cash payment (`confirmCashPayment`) → `paymentStatus: 'paid'` |
| `PATCH /biz/service-requests/:requestId` | `order:update_status` | `{ status: 'acknowledged' }` |

The board toggles use the existing `PATCH /biz/venues/:venueId/settings` (`venue:settings`, managers / owner).

Customer notifications (`notify`, type `order_status`): accepted, preparing, ready, served, rejected, cancelled
(`notifications.order*` keys) — push for accepted / **ready** / rejected / cancelled; item unavailable →
`ordering.notify.itemUnavailable` + push. Guests follow the live page instead. Staff: `order_new` in-app.

## 3. Server helpers (`@/server/orders/*`)

| Module | Exports |
|---|---|
| `dto` | `ORDER_INCLUDE`, `OrderRow`, `orderViewSchema`, `OrderView`, `toOrderDto(row, { accessToken?, staff?, paymentId?, paymentUrl? })`, `loadOrder(id)`, `paymentOf(orderId)`, `isOnBoard`, `ON_BOARD_WHERE`, `publishOrder(row, 'created'\|'updated', paymentId?)` |
| `create` | `createOrder(input, { auth, now, origin, idempotencyKey?, returnUrl? })` |
| `pricing` | `priceOrder(catalog, lines, now)` (pure), `totalOfLines(lines)` |
| `access` | `loadOrderForViewer(auth, id, token)`, `viewerOf`, `accessTokenOf(request, url)`, `sameToken` |
| `status` | `updateOrderStatus`, `cancelOwnOrder`, `markOrderItemUnavailable`, `markOrderPaid` |
| `board` | `loadBoard`, `loadHistory`, `historyWhere`, `exportHistoryCsv` |
| `service-requests` | `createServiceRequest`, `listServiceRequests`, `acknowledgeServiceRequest`, `getServiceRequestForTable`, schemas |
| `cache` | **`revalidateVenueMenu(venueId)`** (tag `venue-menu:<id>`), `getQrMenu(venueId, { locale, now })`, `menuVersion(venueId)` |
| `notify` | `notifyCustomerStatus`, `notifyCustomerItemUnavailable`, `notifyStaffNewOrder` |
| `payment-hooks` | registered in `src/server/payments/hooks.ts` |

QR menu cache: the menu tree is cached per venue + locale (`unstable_cache`, 5 min, tag `venue-menu:<id>`), and
the key carries `menuVersion` (max of `Venue.menuUpdatedAt`, `Venue.updatedAt`, items' `updatedAt`, item count),
so every menu write is visible on the next request even without calling `revalidateVenueMenu`. Menu-editing code
may call `revalidateVenueMenu(venueId)` to drop entries early (no-op outside Next).

## 4. Pages

- `/q/[token]` (`src/app/(qr)/q/[token]/page.tsx`, no site chrome, `noindex`): table banner
  (`data-testid="table-banner"`, "You are at T1 — Terrasse"), language switcher (RTL), open status, sticky menu tabs /
  search / section chips, items (`data-testid="menu-item"`, sold out greyed), item sheet (variants radio, option
  groups with max, qty, note; `data-testid="add-to-cart"`), cart bar (`view-cart`), checkout sheet (dine-in / pickup +
  15-min slots, guest name + phone, cash / Konnect, note; `place-order`), "Call the waiter" / "Request the bill"
  (`call-waiter`, `request-bill`; table QR only), dismissible "Get the app" banner, "Powered by Ordery"
  (`powered-by`, free plan), links to orders placed from this device (`track-order-link`). Venue QR (no table):
  pickup only when enabled, otherwise browse only. Records `qr_scan` (source `qr`, once per 30-minute visit) and `item_view`.
- `/q/[token]/order/[orderId]?t=<accessToken>`: live status (`data-testid="order-status"`, `[data-status]`,
  `order-total`), SSE with 5 s polling fallback, progress steps, payment state (reconciles Konnect on return
  `?payment=success|failed`), cancel while pending (`cancel-order`), "Order again" refills the cart.
- `/dashboard/orders`: tabs Board / History. Board: toggles (accept orders / dine-in / pickup), live indicator, sound
  (Web Audio chime) + browser notifications button, table-requests lane (`service-request`), five columns
  (`column-<status>`), cards (`order-card`, `data-order-id`, `data-status`; action buttons
  `order-action-<next status>`, reject dialog with reason presets `confirm-reject`, per-line unavailable, mark paid),
  ticking elapsed time, "(n) Orders" tab title. History: filters, cursor "Load more", CSV export (`export-csv`).

Client storage keys (QR menu): `ordery.cart.<venueId>`, `ordery.orders.<venueId>`, `ordery.idem.<venueId>`,
`ordery.flag.app-banner`; board: `ordery.board.sound`.

## 5. Data

New model `ServiceRequest` (`venueId, tableId?, type call_waiter|bill, status open|acknowledged, note,
acknowledgedAt, acknowledgedById, createdAt`), migration `20261210120000_ordering_service_requests`.

## 6. i18n

Namespace `ordering` (`notify`, `reasons`, `paymentMethod`, `paymentStatus`, `csv`, `qr`, `checkout`, `status`,
`board`, `history`); also reuses `cart`, `order`, `menu`, `qrMenu`, `dashboard.orders`, `notifications`, `errors`.

## 7. Dev / tests

`apps/web/test/orders.test.ts` (19 tests: pricing + tampering, option max, variants, sold out, menu window, guest
validation, hours, pickup times, min order, idempotency incl. concurrent, access control, SSE initial state, cancel,
transitions + SSE publish, reject reason, unavailable line, cash, Konnect board visibility, history / CSV, service
requests). `next.config.mjs` honours `NEXT_DIST_DIR` so several dev servers can run from `apps/web`.
