# Decisions — ordering

- **Konnect orders are invisible to the board until paid.** The kitchen never prepares an order whose online payment
  was abandoned; the payment hook publishes `order.created` (and the staff notification) at payment time. A failed /
  cancelled Konnect payment cancels the still-pending order; the customer can "Order again" (cart refilled).
- **Cash orders get a `Payment` row too** (pending until "Mark paid"), so revenue by purpose and the payments admin
  see every order the same way. Free (0 millime) orders skip the payment and are `paid`.
- **Idempotency key is namespaced by venue and by request** (`<venueId>:<key>:<digest of the cart, mode, payment
  method…>`) in `Order.idempotencyKey`; a per-venue Postgres advisory lock serializes order creation, which also
  keeps daily numbers unique. A replay of the same request returns `201` with the original order (clients treat
  both alike) and opens its Konnect page if the first attempt never got that far; the same key with another cart or
  payment method is a new order. The clients keep the key until the order succeeds, the request changes, or a final
  answer comes back (a 4xx, or `PAYMENT_FAILED`).
- **A Konnect page that cannot be opened closes the order.** The order is saved before the gateway is called; when
  the call fails the payment is cancelled (which cancels the order the venue never saw), the key is released and the
  error (`PAYMENT_FAILED`, 502/503) is returned, so the customer can retry or pay cash.
- **Money that arrives after the purchase was closed is kept on record.** A payment we had cancelled (order
  cancelled, method switched) but that the provider reports paid becomes `paid` with its whole amount in
  `refundedMillimes` and `meta.refundDue`; nothing is fulfilled. It is listed in Admin → Payments to refund (and
  counted in the admin "to do" list), audited (`payment.refund_due`) and notified to the admins; an order shows the
  amount as owed back. The admin returns the money in the Konnect back-office and marks it refunded.
- **Order numbers** = a day letter (A–Z cycling by day of year) + daily counter: short to shout across a café, unique
  within the day.
- **Menu time windows are enforced** when ordering: a breakfast item cannot be ordered at 16:00 (the menu still shows
  it, greyed with its hours). A scheduled pickup is checked at its pickup time, like the opening hours.
- **Opening hours**: dine-in and ASAP pickup need the venue open now; scheduled pickup must be ≥ prep time ahead,
  ≤ 24 h, at an open time. Venues with no hours at all are not blocked (the owner controls the "Accept orders" switch).
  The QR page offers pickup slots every 15 min up to closing time.
- **Order rate limits**: guests are counted per table QR (dine-in) or per venue (pickup) within one IP, 12 per
  10 min, because a whole café shares one Wi-Fi address; signed-in customers per account. A per-caller ceiling
  (60 per 10 min) stays on top, and cancelling has its own budget.
- **Item unavailable** locks the order row for the change (two tablets striking different lines both count),
  strikes the line (kept for the record), recomputes the total and the pending payment amount,
  marks the menu item sold out (the shared midnight reset brings it back) and notifies the customer. When nothing is
  left the order is rejected with "Articles indisponibles". A paid Konnect order keeps its paid amount; the
  difference is refunded at the counter (Konnect has no refund API).
- **Customer cancellation** only while `pending` (shared `ORDER_CUSTOMER_CANCELLABLE`); staff cannot use the customer
  route. Closing an order cancels a pending payment or marks a paid one `refunded` (bookkeeping).
- **Customer SSE channel never carries the phone or access token**; staff payloads include the phone.
- **Service requests** are a small additive model; repeated taps within 10 minutes return the open request (no spam),
  acknowledged requests stay faded on the board for 10 minutes. Bill requests store the payment preference first in
  `note`. Rate limited by IP (10 / 10 min).
- **QR menu caching**: data cache (not full-page cache, the page reads the locale cookie and the session) keyed by a
  cheap menu version + tag `venue-menu:<id>`; correctness never depends on someone remembering to revalidate.
  `activeNow` is recomputed after reading the cache.
- **Item names in order snapshots are French** (the venue's working language) + variant name; option snapshots keep
  the option names as entered. Customers see their own language on the menu.
- **Push** for accepted / ready / rejected / cancelled / item unavailable; preparing and served are in-app only (noise).
- **Board alerts** use a Web Audio chime (no audio asset), unlocked on the first click; browser notifications only when
  the tab is hidden. The board stays mounted on the History tab so alerts keep working.
- **CSV export** is gated by plan feature `csvExport` (premium) and `order:export` (owner / manager); cells starting
  with `= + - @` are prefixed with `'` (formula injection).
- `next.config.mjs` reads `NEXT_DIST_DIR` so parallel dev servers (several agents / worktrees) do not share `.next`.
- **Abandoned online checkouts are not orders.** Analytics (KPIs, daily series, top items, order hours), the dashboard
  home "today" numbers and the order history / CSV use the board's rule (`ON_BOARD_WHERE`: cash, or online payment
  paid / refunded). The daily job `cancelAbandonedOnlineOrders` reconciles Konnect order payments still pending after
  60 minutes with the provider and settles them `cancelled` (the order hook cancels the order).
- **Partial refunds are recorded.** Marking a line unavailable on an already paid order (online or at the counter)
  stores the amount owed back in `Order.refundDueMillimes` and `Payment.refundedMillimes` (audit entry
  `refundDueMillimes`), shown on the board card, the QR tracking page and the app. Admin revenue by purpose is net of
  `refundedMillimes`; `refundedByPurpose` includes it. The money itself goes back at the counter / via the Konnect
  back-office (no refund API).
- **Languages shown on the QR menu** (`Venue.languages`) are enforced in the i18n request config for `/q/<token>…`:
  a visitor whose language is not shown gets the venue's first language, and the switcher only lists the shown ones
  (hidden when there is just one). The public page `/v/<slug>` and the app keep following the visitor's language.
- **Browser message subsets**: the root layout only ships `common/errors/nav`; each route group adds its own catalogue
  (`src/i18n/messages.ts`). A client component of the QR menu that needs a new namespace must add it to
  `QR_MESSAGE_KEYS` (`test/client-messages.test.ts` fails otherwise).
- **App / store links**: `/.well-known/*` association files answer 404 until `IOS_TEAM_ID` / `ANDROID_SHA256_CERT` are
  set (a broken file would be cached by Apple / Google). "Get the app" is hidden when the visitor's store has no URL.
- **"Ready around …"** on the guest tracker exists for "as soon as possible" pickups only (accepted time + venue prep
  time). No "n orders ahead": the guest stream only carries their own order, so the count would go stale.
- **Order ready while the phone is locked**: the alert (chime, vibration, toast, tab title) is replayed when the guest
  comes back to the page. Web Push for guests (service worker + VAPID) is not built in v1; signed-in app users get Expo push.
- **Allergen chips** filter on what the venue declared and always show the "check with the staff" notice.
- **Order line names per language**: `OrderItem.nameTranslations` (`{ fr, ar?, en? }`, nullable) and the option snapshot
  (`nameAr/nameEn/groupAr/groupEn`) freeze every menu language at order time. Show them with `orderItemName()` /
  `orderOptionName()` of `@ordery/shared`; orders placed before the column fall back to the French `nameSnapshot`.
- **"Order again"** (`GET /orders/:id/reorder`, guest token or owner of the order) writes nothing: it returns the lines
  that can be ordered now, at today's prices, plus a list of changes (removed, sold out, menu not active, size gone,
  option gone, price changed). The QR page asks before filling the cart when something changed; the app shows the
  changes above the cart. Options are matched by id, or by French name for orders that predate the stored ids.
