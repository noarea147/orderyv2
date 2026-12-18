# Contract — physical menu shop + Swap Guide (spec §8)

Owned paths: `apps/web/src/server/physical-menu/**`, `apps/web/src/app/api/v1/biz/physical-menu/**`,
`apps/web/src/app/api/v1/admin/physical-orders/**`, `apps/web/src/app/api/v1/admin/templates/**`,
`apps/web/src/app/dashboard/physical-menu/**`, `apps/web/src/app/admin/physical-orders/**`,
`apps/web/src/app/admin/templates/**`, `apps/web/test/physical-menu.test.ts`. i18n namespace: `physicalMenu`
(+ read-only use of `swapGuide.*`, `notifications.physicalMenuStatus`, `emails.physicalMenuStatusSubject`).

No schema change: everything uses the existing `PhysicalMenuTemplate` / `PhysicalMenuOrder` / `PhysicalMenuSlot`
models. Money is integer millimes everywhere; every price is computed server-side.

## Lifecycle

```
draft ──proof──▶ proof_ready ──approve──▶ approved ──pay──▶ paid ──admin──▶ in_production ──▶ shipped ──▶ delivered
  ▲  └────────── PUT (edit) ◀───────────┘      │  (Konnect: paid when the payment hook runs;
  └── cancel (owner) from draft / proof_ready / approved      cash on delivery: paid at once, payment pending until delivered)
admin: paid / in_production → cancelled (paid Konnect payment marked refunded)
```

- Slots (`PhysicalMenuSlot`) are created at **proof** time, 0-based `slotIndex`; the number printed on the board
  and shown everywhere is `slotIndex + 1` (`slotNumber()`), so seeded orders (0-based too) match.
- Slot labels use `physicalSlotLabel()` of `@/server/physical-menu-sync` (rename detection).
- A menu is tracked by the Swap Guide from `paid` on (`PHYSICAL_MENU_SYNC_STATUSES`); `markOrderPaid()` recomputes
  `outOfSyncCount` immediately (prices may have moved between proof and payment).
- Refill kits are `PhysicalMenuOrder` rows with `kind = refill_kit`, `parentOrderId`, the parent's `templateId`
  (for the tile size), `digitKit.total` = tiles ordered; they start at `approved` and skip the proof. When a refill
  kit is marked **delivered**, its tiles are added to the parent's `spareInventory`.

## REST API (`/api/v1`, all `route()` handlers, OpenAPI tags `biz:physical-menu` / `admin:physical-menu`)

| Method & path | Auth / RBAC action | Body / query → response |
|---|---|---|
| `GET /biz/physical-menu/templates` | user | `{ items: TemplateDto[] }` (active only) |
| `GET /biz/physical-menu/templates/:templateId/preview.svg?color=%23RRGGBB` | public | generated SVG of the layout (columns, dashed tile frames, QR block), cache 5 min |
| `POST /biz/physical-menu/quote` | `physical_menu:order` | `physicalMenuCreateSchema` → `QuoteResult` |
| `POST /biz/physical-menu/preview.pdf` | `physical_menu:order` | `physicalMenuCreateSchema` → `application/pdf` (live preview, nothing saved, first copy only) |
| `GET /biz/physical-menu?venueId=` | `physical_menu:swap_guide` | `{ items: PhysicalMenuOrderView[], canOrder }`, newest first, refill kits included; waiters only get printed menus |
| `POST /biz/physical-menu` | `physical_menu:order` | `physicalMenuCreateSchema` → 201 `PhysicalMenuOrderView` (draft). 422 `details.reason='too_many_items'` when the content does not fit one sheet |
| `GET /biz/physical-menu/:orderId` | `physical_menu:read` | `PhysicalMenuOrderDetail` |
| `PUT /biz/physical-menu/:orderId` | `physical_menu:order` | `physicalMenuCreateSchema` (same `venueId`) → view; draft / proof_ready only, back to `draft`, slots + files dropped |
| `POST /biz/physical-menu/:orderId/proof` | `physical_menu:order` | → view (`proof_ready`): slots from the live menu, `menu.pdf` + `tiles.pdf` rendered and stored, `digitKit`, `spareInventory = kit.spares`, price recomputed |
| `POST /biz/physical-menu/:orderId/approve` | `physical_menu:approve_proof` | → view (`approved`). Price-only edits since the proof are folded into the slots / kit; a changed layout (items added/removed/renamed, wider slots) → 409 `CONFLICT` `details.reason='proof_outdated'` |
| `POST /biz/physical-menu/:orderId/pay` | `physical_menu:pay` (owner) | `physicalMenuPaySchema` `{ shippingAddress, paymentMethod: 'konnect'\|'cash' }` → `{ order, payment: PaymentDto }`. Konnect: client calls `POST /payments/:id/init { returnUrl }` and redirects. Cash: order `paid`, payment `pending` |
| `POST /biz/physical-menu/:orderId/cancel` | `physical_menu:order` | → view; draft / proof_ready / approved only (409 `INVALID_TRANSITION` after payment) |
| `GET /biz/physical-menu/:orderId/digit-kit` | `physical_menu:read` | `DigitKit & { copies, lines: { tile, needed, spares, total }[] }` |
| `GET /biz/physical-menu/:orderId/menu.pdf[?inline=1]` | `physical_menu:read` (admins pass) | print-ready menu PDF (stored file, or rendered from the slots on demand and stored — seeded orders have none) |
| `GET /biz/physical-menu/:orderId/tiles.pdf[?inline=1]` | `physical_menu:read` | tile sheet PDF (`digitKit.total` at true tile size) |
| `GET /biz/physical-menu/:orderId/swap-guide[?locale=]` | `physical_menu:swap_guide` | `SwapGuideView` |
| `GET /biz/physical-menu/:orderId/swap-guide.pdf[?locale=&inline=1]` | `physical_menu:swap_guide` | printable Swap Guide (`renderSwapGuidePdf`) |
| `POST /biz/physical-menu/:orderId/mark-synced[?locale=]` | `physical_menu:mark_synced` | `markSyncedSchema` `{ slotIds? }` (default: every out-of-sync swappable slot) → `{ synced, skipped, shortfall, guide: SwapGuideView }` |
| `POST /biz/physical-menu/:orderId/refill-kit` | `physical_menu:pay` | `refillKitSchema` `{ tiles?, shippingAddress?, paymentMethod='cash' }` → 201 `{ order, payment }`. Default tiles = `suggestedRefill`; default address = the menu's |
| `GET /admin/physical-orders` | admin + `physical_menu:fulfil` | query `status, paymentStatus, kind=menu\|refill_kit, q, includeDrafts=1, cursor, limit` → `{ items, nextCursor, countsByStatus }` (drafts / proofs hidden by default) |
| `GET /admin/physical-orders/:orderId` | admin | `PhysicalMenuOrderDetail` |
| `PATCH /admin/physical-orders/:orderId` | admin | `physicalMenuAdminUpdateSchema` `{ status?, trackingNote? }` → detail. Transitions validated with `canTransitionPhysicalMenu` ∩ `PHYSICAL_MENU_ADMIN_STATUSES` (409 `INVALID_TRANSITION`). Side effects below |
| `GET /admin/physical-orders/:orderId/export.zip` | admin | ZIP `ordery-<venue>-<REF>/{menu.pdf, tiles.pdf, spec.json}` (`spec.json` = `buildPartnerSpec` + `kind`, validated with `partnerSpecSchema`); refill kits: `tiles.pdf` + refill `spec.json` |
| `GET /admin/templates` · `POST /admin/templates` | admin + `physical_menu_template:manage` | list (`TemplateDto & { orderCount }`) · create (`physicalMenuTemplateSchema`, layout validated by `templateLayoutSchema`) |
| `GET / PATCH / DELETE /admin/templates/:templateId` | admin | PATCH = partial schema + `sortOrder`; DELETE deletes a never-ordered template, otherwise deactivates it (`{ deleted, deactivated }`) |

Admin status side effects: `shipped` → `shippedAt`; `delivered` → `deliveredAt`, the pending **cash** payment is
confirmed (`confirmCashPayment` → hook sets `paymentStatus='paid'`), refill tiles credited to the parent menu;
`cancelled` → pending payments cancelled, paid ones marked refunded. Every status change notifies the owner +
managers (`notifyStatus`: in-app `physical_menu_status` with `titleKey: notifications.physicalMenuStatus`, email in
the recipient's locale, push on shipped / delivered; `url: /dashboard/physical-menu/<id>`). Every write is audited
(`entity: 'physical_menu_order'`, `diff.status = { from, to }` feeds the tracking timeline).

### Payloads (TypeScript, `import type` from the server modules in client code)

```ts
// @/server/physical-menu/orders
QuoteResult = { itemCount, sectionCount, capacity, fits, sheets, shortFormatPossible, slotWidth, copies,
                digitKit: DigitKit, discountPercent, price: PhysicalMenuPrice }   // superset of physicalMenuQuoteResponseSchema
PhysicalMenuOrderView = { id, kind: 'menu'|'refill_kit', parentOrderId, venueId, venueName, venueSlug,
  template: { id, code, name, format } | null, size, customSizeMm, material, colorTheme, logoPlacement, fontPair,
  quantity, menuId, sectionsIncluded, itemsIncluded, language, priceFormat, slotWidth, headroom, slotCount,
  digitKit: DigitKit | null, spareInventory: TileCounts | null, hasMenuPdf, hasTileSheetPdf,
  menuPdfUrl, tileSheetPdfUrl /* authenticated /api/v1/biz/... links */, proofApprovedAt, priceMillimes,
  priceBreakdown, shippingAddress, paymentMethod, paymentStatus, paymentId, paymentUrl, status, trackingNote,
  outOfSyncCount, layoutChanged, tracked, lastSyncedAt, paidAt, shippedAt, deliveredAt, createdAt, updatedAt }
// @/server/physical-menu/detail
PhysicalMenuOrderDetail = PhysicalMenuOrderView & { timeline: { status, reached, at }[], payment: PaymentDto | null,
  refills: PhysicalMenuOrderView[], parent: { id, templateName, size } | null }
// @/server/physical-menu/swap
SwapGuideView = { orderId, venueName, status, tracked, format, width, copies, slotCount,
  slots: SwapGuideSlotView[] /* only slots needing work */, outOfSyncCount, errorCount, swapCount,
  tilesNeeded, tilesReleased, spareInventory, remainingSpares, shortfall, needsRefill, suggestedRefill,
  refillQuote: PhysicalMenuPrice | null, pendingRefill: { id, status } | null,
  layoutChanged, layoutAdded: string[] /* item names */, layoutRemoved: string[], lastSyncedAt }
SwapGuideSlotView = { slotId, slotNumber, slotIndex, itemId, itemName, variantName, currentTiles, newTiles,
  oldMillimes, newMillimes, swaps: { position, remove, add }[], error: { code: 'SLOT_TOO_SMALL'|..., message } | null,
  lastChangedAt }
// @/server/physical-menu/templates
TemplateDto = { id, code, name, format, sizes, materials, basePriceMillimes, previewImage, previewUrl, layout, active, sortOrder }
```

Errors: 422 `SHORT_FORMAT_PRECISION` (short format with a price that is not a multiple of 100 millimes),
422 `VALIDATION_ERROR` (`size_not_offered`, `material_not_offered`, `unknown_section`, `unknown_item`,
`empty_selection`, `no_menu`, `too_many_items`), 409 `INVALID_TRANSITION`, 409 `CONFLICT` (`proof_outdated`).

## Pricing (server only — `@/server/physical-menu/pricing`)

`computePhysicalMenuPrice` with: template `basePriceMillimes`; size multiplier = `PricingConfig.physicalMenu
.sizeMultiplierPercent[size]` (custom size: the smallest standard size covering its area; above A1, A1 × area ratio);
material multiplier from the config; `quantity`; tiles = `digitKit.totalTiles × tileUnitMillimes`; discount =
`plan.limits.physicalMenuDiscountPercent`; shipping from the config. Refill kit = tiles × tile price − discount +
shipping. Exports: `physicalMenuPricing()`, `sizeMultiplierPercent()`, `materialMultiplierPercent()`,
`planDiscountPercent()`, `menuPrice()`, `refillPrice()`.

## Server helpers other areas may use

- `markOrderPaid(id, at, { paymentStatus, method?, actor? })` — idempotent approved → paid.
- `recomputePhysicalMenuSync` / `markPhysicalMenusOutOfSync` stay in `@/server/physical-menu-sync` (biz_api).
- `buildSwapGuide(orderRow, locale)`, `orderDetail(id)`, `orderView(id)`, `loadOrderRow(id)`.
- `createZip(entries)` / `readZip(buffer)` (`@/server/physical-menu/zip`, deflate, no dependency).
- Payment hooks: `src/server/physical-menu/payment-hooks.ts` (registered in `src/server/payments/hooks.ts`).

## Pages

| Route | What |
|---|---|
| `/dashboard/physical-menu` | hero ("how it works" + animated `4,500 → 5,000` tile swap), out-of-sync banner, list of menus and refill kits with status + "Out of sync (n prices)" / "Layout changed" badges |
| `/dashboard/physical-menu/new[?orderId=]` | wizard: template (generated previews in the venue colour, capacity, sizes, from-price) → content (sections / items with tri-state checkboxes, language, price format with short-format guard, headroom) → style (colour, logo placement, font pair, **live PDF preview**) → material, size (custom mm), quantity (per-table hint) → digit kit ("You need 14 × '5'", table, sample slots). Sidebar: live server quote (fits indicator, price breakdown, plan discount). `?orderId=` edits a draft/proof |
| `/dashboard/physical-menu/[orderId]` | 7-step stepper; draft → generate proof; proof viewer (embedded menu / tile sheet PDFs, approve, regenerate, edit); shipping + payment (Konnect redirect or cash on delivery); tracking timeline, tracking note, files, sync card, refill kits |
| `/dashboard/physical-menu/[orderId]/swap-guide` | per slot: old tiles (to take off, dashed red) → new tiles (to put on, green), numbered swap steps, price change date, per-slot "done" checkboxes; spare-tile table (in your box / put on / taken off / left); refill kit dialog (address + Konnect / cash); "Reprint needed" and "Layout changed" cards; sticky "I updated the physical menu" + confirm dialog; printable PDF |
| `/admin/physical-orders` | fulfilment queue: status quick filters with counts, status / payment / type filters, search, drafts toggle, infinite list |
| `/admin/physical-orders/[orderId]` | files (print PDF, tile sheet, partner ZIP), allowed next statuses only, tracking note, timeline, tile counts, address, payment |
| `/admin/templates` | template cards with generated preview + order count; create / edit dialog (sizes, materials, base price `MoneyInput`, layout JSON validated client- and server-side), delete-or-deactivate |

Client components live in `src/app/dashboard/physical-menu/_components/` (`TileStrip`, `Tile`, `StatusBadge`,
`SyncBadge`, `Stepper`, `KitTable`, `ShippingPayForm`, `physicalKeys` query keys). Mobile does not use this area.

## Tests

`apps/web/test/physical-menu.test.ts` (17 tests): templates + SVG preview, admin template CRUD, quote math vs
`computePhysicalMenuPrice`, headroom, short-format refusal, option / selection validation, "too many items",
live preview PDF, draft → edit → proof (slots, PDFs, digit kit) → approve (price folded in) → cash payment →
admin transitions (invalid skip refused, delivery confirms cash) → price change → out of sync → Swap Guide
(`4,500 → 5,000` = tile 1 `4→5`, tile 3 `5→0`) → mark synced (spare accounting) → overflow `SLOT_TOO_SMALL` +
layout change → refill suggestion, RBAC (waiter / manager / stranger), refill order + delivery credit → partner
ZIP contents; seeded order shows exactly the 3 seeded changes; seeded orders render PDFs on demand.
Run: `WEB_TEST_DATABASE=<own db> pnpm --filter @ordery/web exec vitest run test/physical-menu.test.ts`.

## Changes outside the owned paths

- `apps/web/src/server/payments/hooks.ts`: enabled `import '@/server/physical-menu/payment-hooks'`.
- `packages/shared/i18n/{fr,ar,en}.json`: new keys under `physicalMenu` only (`ui`, `wizard`, `detail`, `guide`,
  `admin`, `notify`, `steps.label`).
