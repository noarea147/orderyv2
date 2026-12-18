# Contract — business API (`/api/v1/biz/*`, area `biz_api`)

The REST API behind the business dashboard (spec §6): businesses, venues, settings, photos, menu
editor, prices, hours / calendar, events, tables & QR, reviews (owner side), staff, imports and AI.
Orders, boosts / banners / subscription, analytics and physical-menu routes live in other areas.

- Server logic: `apps/web/src/server/biz/*` (+ `apps/web/src/server/physical-menu-sync.ts`).
- Routes: `apps/web/src/app/api/v1/biz/**/route.ts`, cron: `apps/web/src/app/api/cron/daily/route.ts`.
- Every route is built with `route()` (error envelope, 422 validation, CSRF, OpenAPI). Every route is
  `auth: 'user'`; ownership via `requireVenueAccess` / `requireAccessTo(kind, id)` → **404** for
  unrelated callers, **403** for members whose role lacks the action. Mutations are audited.
- Dates come back as ISO strings; money is **integer millimes**; translations are `{ fr, ar?, en? }`;
  images are `{ thumb, card, full }` (upload first with `POST /api/v1/uploads`, then send the variants).
- i18n namespace: `bizApi` (`bizApi.checklist.<key>`, `bizApi.roles.<role>`, `bizApi.staffInvite.*`,
  `bizApi.csvErrors.<code>`).

## Roles (who may call what)

| Action (shared `can()`)                                                   | owner | manager | editor | waiter                     |
| ------------------------------------------------------------------------- | ----- | ------- | ------ | -------------------------- |
| read venue / menu tree / hours / events / calendar (`venue:read_private`) | ✓     | ✓       | ✓      | ✓                          |
| venue profile, publish, settings, hours, tables, reviews, staff           | ✓     | ✓       | –      | – (tables: read + QR only) |
| menu editor, bulk price, import, translate, events, photos                | ✓     | ✓       | ✓      | –                          |
| item availability (sold out today, reset)                                 | ✓     | ✓       | ✓      | ✓                          |
| create venue, delete venue, business update                               | ✓     | –       | –      | –                          |

Admins pass every venue check.

## Businesses

| Method & path                       | Body / query           | Response                                                                                                                    |
| ----------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /biz/businesses`               |                        | `{ items: BusinessDto[] }` (caller's own)                                                                                   |
| `POST /biz/businesses`              | `businessCreateSchema` | `201 BusinessDto` — free plan + active free `Subscription`. `409` if the user already has a business (`details.businessId`) |
| `GET /biz/businesses/:businessId`   |                        | `BusinessDto` (owner, manager)                                                                                              |
| `PATCH /biz/businesses/:businessId` | `businessUpdateSchema` | `BusinessDto` (owner)                                                                                                       |
| `DELETE /biz/businesses/:businessId` | `{ confirm: "<display name>" }` | `{ deleted: true, venues }` (owner). `400 confirmation_required`; `409 business_has_open_purchases` (`physicalOrders`, `boosts`, `banners` counts) while a paid printed menu is not delivered or a paid boost / banner is active |

`BusinessDto = { id, legalName, displayName, taxId, phone, email, verified, venueCount, plan: { code, name: Translations, priceMillimesMonthly, limits: PlanLimits }, subscription: { status, currentPeriodEnd, cancelAtPeriodEnd } | null, createdAt }`

## Venues

| Method & path                                | Body / query                                                                                                          | Response                                                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues`                            |                                                                                                                       | `{ items: BizVenueDto[] }` venues the caller is a member of (switcher)                                                                                                           |
| `POST /biz/venues`                           | `venueCreateSchema` (`businessId` optional = the caller's business)                                                   | `201 BizVenueDto` — status `draft`, unique slug, general `qrToken`, an empty default menu "Menu". `402 PLAN_LIMIT` (venues), `400 details.reason='no_business'`                  |
| `GET /biz/venues/:venueId`                   |                                                                                                                       | `BizVenueDto`                                                                                                                                                                    |
| `PATCH /biz/venues/:venueId`                 | `venueUpdateSchema` (profile, map pin, socials, amenities, `logo`, `coverImage`, `priceLevelOverride`; `null` clears) | `BizVenueDto`. The slug never changes (SEO)                                                                                                                                      |
| `DELETE /biz/venues/:venueId?confirm=<slug>` |                                                                                                                       | `204` (owner). `400 details.reason='confirmation_required'` without the slug                                                                                                     |
| `GET /biz/venues/:venueId/checklist`         |                                                                                                                       | `Checklist`                                                                                                                                                                      |
| `POST /biz/venues/:venueId/publish`          |                                                                                                                       | `BizVenueDto` (status `published`, `publishedAt` kept from the first publish). `409 details = { reason: 'checklist_incomplete', missing: ChecklistKey[] }`; `403` when suspended |
| `POST /biz/venues/:venueId/unpublish`        |                                                                                                                       | `BizVenueDto` (status `draft`)                                                                                                                                                   |
| `GET /biz/venues/:venueId/settings`          |                                                                                                                       | `SettingsDto`                                                                                                                                                                    |
| `PATCH /biz/venues/:venueId/settings`        | `venueSettingsSchema`                                                                                                 | `SettingsDto`. Turning `acceptOrders` / `acceptPickup` on needs the `ordering` feature (`402 PLAN_FEATURE`)                                                                      |

```ts
BizVenueDto = {
  id, businessId, slug, name, types, description: Translations | null, governorate, city, neighborhood, address,
  lat, lng, phone, whatsapp, instagram, facebook, coverImage, logo, amenities,
  priceLevel /* effective 1–4 | null */, priceLevelDerived, priceLevelOverride,
  status: 'draft' | 'published' | 'suspended', verified, avgRating, reviewCount, followerCount,
  qrToken, qrUrl /* NEXT_PUBLIC_APP_URL/q/<token> */, publicUrl /* …/v/<slug> */,
  settings: SettingsDto, menuUpdatedAt, publishedAt, createdAt, updatedAt,
  role: 'owner' | 'manager' | 'waiter' | 'editor' | 'admin' | null,
}
SettingsDto = { acceptOrders, acceptDineIn, acceptPickup, minOrderMillimes, pickupPrepMinutes, taxServiceNote,
  languages: Locale[], themeColor, resetAvailabilityAtMidnight }
Checklist = { venueId, status, ready, missing: ChecklistKey[] /* required */, recommended: ChecklistKey[], score /* 0–100 */,
  items: { key, done, required, href /* dashboard page */, labelKey /* bizApi.checklist.<key> */ }[] }
ChecklistKey = 'profile' | 'contact' | 'hours' | 'menu' | 'cover'   // required
             | 'logo' | 'photos' | 'description' | 'amenities'      // recommended (≥3 photos, fr description ≥ 20 chars)
```

### Photos

| Method & path                              | Body                                      | Response                                 |
| ------------------------------------------ | ----------------------------------------- | ---------------------------------------- |
| `GET /biz/venues/:venueId/photos`          |                                           | `{ items: PhotoDto[] }` in display order |
| `POST /biz/venues/:venueId/photos`         | `photoCreateSchema` `{ image, caption? }` | `201 PhotoDto` (max 30)                  |
| `POST /biz/venues/:venueId/photos/reorder` | `{ ids }` (all photo ids)                 | `{ ok: true }`                           |
| `PATCH /biz/photos/:photoId`               | `{ caption }`                             | `PhotoDto`                               |
| `DELETE /biz/photos/:photoId`              |                                           | `204` (stored files removed best-effort) |

`PhotoDto = { id, image, caption, order, createdAt }`. Logo / cover: `PATCH /biz/venues/:id` with `logo` / `coverImage`.

## Menu editor

| Method & path                                  | Body                                                                                                                    | Response                                                                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/menus`               |                                                                                                                         | `MenuTree`                                                                                                           |
| `POST /biz/venues/:venueId/menus`              | `menuCreateSchema`                                                                                                      | `201 Menu row + sections: []`. `402 PLAN_LIMIT` (menus). The first menu or `isDefault:true` becomes the only default |
| `POST /biz/venues/:venueId/menus/reorder`      | `{ ids }`                                                                                                               | `{ ok }`                                                                                                             |
| `PATCH /biz/menus/:menuId`                     | `menuUpdateSchema`                                                                                                      | Menu row (`409` when un-defaulting the only default)                                                                 |
| `DELETE /biz/menus/:menuId`                    |                                                                                                                         | `204` (another menu becomes default)                                                                                 |
| `POST /biz/menus/:menuId/sections`             | `{ name: Translations }`                                                                                                | `201 { id, menuId, name, order, items: [] }`                                                                         |
| `POST /biz/menus/:menuId/sections/reorder`     | `{ ids }`                                                                                                               | `{ ok }`                                                                                                             |
| `PATCH /biz/sections/:sectionId`               | `{ name? }`                                                                                                             | `{ id, menuId, name, order }`                                                                                        |
| `DELETE /biz/sections/:sectionId`              |                                                                                                                         | `204`                                                                                                                |
| `POST /biz/sections/:sectionId/items/reorder`  | `{ ids }` — final order of that section; ids from other sections of the venue are **moved** here (drag across sections) | `{ ok }`                                                                                                             |
| `POST /biz/items`                              | `itemCreateSchema` (`sectionId`, translations, price, photo, tags, allergens, variants, options)                        | `201 BizItemDto`. `402 PLAN_LIMIT` (items)                                                                           |
| `GET /biz/items/:itemId`                       |                                                                                                                         | `BizItemDto`                                                                                                         |
| `PATCH /biz/items/:itemId`                     | `itemUpdateSchema` (`sectionId` moves; `variants` / `options` replace the lists, matched by `id`)                       | `BizItemDto`                                                                                                         |
| `DELETE /biz/items/:itemId`                    |                                                                                                                         | `204`                                                                                                                |
| `PATCH /biz/items/:itemId/price`               | `{ priceMillimes }`                                                                                                     | `BizItemDto` (inline edit)                                                                                           |
| `PATCH /biz/items/:itemId/availability`        | `{ available }`                                                                                                         | `BizItemDto` (**waiters allowed**)                                                                                   |
| `POST /biz/items/:itemId/variants`             | `variantInputSchema` without `id`                                                                                       | `201 VariantDto` (max 10)                                                                                            |
| `PATCH /biz/variants/:variantId` / `DELETE`    | partial variant                                                                                                         | `VariantDto` / `204`                                                                                                 |
| `POST /biz/items/:itemId/options`              | `optionInputSchema` without `id`                                                                                        | `201 OptionDto` (max 40)                                                                                             |
| `PATCH /biz/options/:optionId` / `DELETE`      | partial option                                                                                                          | `OptionDto` / `204`                                                                                                  |
| `POST /biz/venues/:venueId/availability`       | `{ itemIds, available }`                                                                                                | `{ updated }` (waiters allowed)                                                                                      |
| `POST /biz/venues/:venueId/availability/reset` |                                                                                                                         | `{ updated }` — everything back in stock now                                                                         |
| `POST /biz/venues/:venueId/bulk-price/preview` | `bulkPriceSchema`                                                                                                       | `BulkPriceResult` (nothing saved)                                                                                    |
| `POST /biz/venues/:venueId/bulk-price`         | `bulkPriceSchema` (`preview: true` = same as the preview route)                                                         | `BulkPriceResult` (saved)                                                                                            |

```ts
MenuTree = { venueId, updatedAt /* Venue.menuUpdatedAt */, usage: { menus: { count, limit|null }, items: { count, limit|null } },
  menus: { id, name, isDefault, activeFrom, activeTo, activeNow, order,
    sections: { id, menuId, name: { fr, ar|null, en|null }, order, items: BizItemDto[] }[] }[] }
BizItemDto = { id, sectionId, name: { fr, ar|null, en|null }, description: { fr|null, ar|null, en|null } | null, priceMillimes,
  photo, tags, allergens, available, order, variants: VariantDto[], options: OptionDto[], updatedAt }
VariantDto = { id, name, nameAr, nameEn, priceMillimes, order }
OptionDto  = { id, group, name, nameAr, nameEn, extraMillimes, maxSelectable, order }
BulkPriceResult = { preview: boolean, rows: { itemId, variantId|null, name, oldMillimes, newMillimes }[],
  changed: number, physicalMenusAffected: number }
```

Bulk price: `mode: 'percent' | 'amount'`, `value` (percent −90…500 or signed millimes), `roundTo: 100 | 500 | null`
(nearest, half up), `includeVariants` (default true). Rounding is `applyBulkPriceUpdate` of `@ordery/shared`.

**Side effects of every menu write**: `Venue.menuUpdatedAt` = now, `Venue.priceLevel` re-derived (median of
section medians; items with variants count with their cheapest variant), `MenuItem.searchText` refreshed.
**Every price change** (inline, item PATCH, variant PATCH, bulk, CSV / AI re-import) inserts one `PriceChange`
per changed row (`changedById` = caller) and calls `markPhysicalMenusOutOfSync`.

## Physical menu sync — `@/server/physical-menu-sync` (for the physical-menu area)

```ts
markPhysicalMenusOutOfSync(change: { venueId: string; itemIds?: string[]; variantIds?: string[] },
                           options?: { db?: TransactionClient; notify?: boolean /* default true */ })
  → Promise<{ orders: PhysicalMenuSyncState[]; affected: number }>
recomputePhysicalMenuSync(orderId, db?) → Promise<PhysicalMenuSyncState | null>
PhysicalMenuSyncState = { id, outOfSyncCount, layoutChanged, previous: { outOfSyncCount, layoutChanged } }
physicalSlotLabel(itemName: Json, variant?: { name, nameAr?, nameEn? }) → { fr, ar?, en? }
```

- Recomputes **every** `kind='menu'` order of the venue whose status is in `PHYSICAL_MENU_SYNC_STATUSES`
  (paid → delivered) and stores the caches `outOfSyncCount` / `layoutChanged`.
- Out of sync slot: item/variant still exists and `tilesToMillimes(slot.currentTiles, order.priceFormat) !== price`
  (variant price when `variantId`, else item price). Slots are the source of truth; call it again after
  "mark synced" (or update the cache yourself) to refresh the count.
- `layoutChanged`: a printed item / variant was deleted or moved out of `sectionsIncluded`, a variant was
  added / removed on a printed item, an item was **created after the order** in an included section, or a
  printed item was renamed (slot `label.fr` ≠ `physicalSlotLabel(item.name, variant).fr`). **Create slot labels
  with `physicalSlotLabel`** so rename detection works (`"Item"` or `"Item — Variant"`).
- Notifies owner + managers + editors in-app (`physical_menu_out_of_sync`, `url: /dashboard/physical-menu/<id>/swap-guide`)
  when a menu goes from fully in sync to out of sync / layout changed (after the transaction, never throws).

## Hours & calendar

| Method & path                                                     | Body / query                                                                                                     | Response                                                                                                             |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/hours`                                  |                                                                                                                  | `{ weekly: RangeDto[], special: SpecialDto[] /* from today */, ramadan: RamadanDto[], ramadanPeriods: PeriodDto[] }` |
| `PUT /biz/venues/:venueId/hours`                                  | `weeklyHoursSchema` `{ ranges: { weekday 0=Sun, opens, closes, closesNextDay }[] }` (copy-to-all is client side) | same as GET. `422 details = { reason: 'overlapping_ranges', weekdays }`                                              |
| `GET /biz/venues/:venueId/special-hours?from&to`                  | local dates                                                                                                      | `{ items: SpecialDto[] }`                                                                                            |
| `POST /biz/venues/:venueId/special-hours`                         | `specialHoursSchema` — upsert by date                                                                            | `201 SpecialDto` (`closesNextDay` derived from opens/closes)                                                         |
| `PUT /biz/special-hours/:specialHoursId` / `DELETE`               | `specialHoursSchema`                                                                                             | `SpecialDto` / `204`                                                                                                 |
| `GET /biz/venues/:venueId/ramadan`                                |                                                                                                                  | `{ items: RamadanDto[], periods: PeriodDto[] }`                                                                      |
| `PUT /biz/venues/:venueId/ramadan`                                | `ramadanScheduleSchema` (upsert by year)                                                                         | `RamadanDto`                                                                                                         |
| `DELETE /biz/venues/:venueId/ramadan/:year`                       |                                                                                                                  | `204`                                                                                                                |
| `GET /biz/venues/:venueId/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD` | default today + 41 days, max 92 days                                                                             | `CalendarFeed`                                                                                                       |

```ts
RangeDto = { id, weekday, opens, closes, closesNextDay }
SpecialDto = { id, date: 'YYYY-MM-DD', closed, opens, closes, closesNextDay, note }
RamadanDto = { id, year, opens, closes, closesNextDay, note, period: { start, end, approximate } | null }
PeriodDto = { year, start, end, approximate }
CalendarFeed = { from, to, specialHours: SpecialDto[], ramadan: (PeriodDto & { hours: { opens, closes, note } | null })[],
  events: { eventId, title, category, status, recurring, startsAt, endsAt }[] /* RRULE occurrences expanded */ }
```

## Events

| Method & path                                   | Body / query                                                                   | Response                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------ |
| `GET /biz/venues/:venueId/events?scope=upcoming | past                                                                           | all&status&cursor&limit` | upcoming = not archived                        | `{ items: BizEventDto[], nextCursor }` |
| `POST /biz/venues/:venueId/events`              | `eventCreateSchema` (RRULE, category, price, bookingUrl, cover, `status: draft | published`)              | `201 BizEventDto`. `402 PLAN_FEATURE` (events) |
| `GET /biz/events/:eventId`                      |                                                                                | `BizEventDto`            |
| `PATCH /biz/events/:eventId`                    | `eventUpdateSchema` (status `draft                                             | published                | cancelled                                      | archived`)                             | `BizEventDto` |
| `DELETE /biz/events/:eventId`                   |                                                                                | `204`                    |

`BizEventDto = { id, venueId, title, description, coverImage, startsAt, endsAt, rrule, category, priceMillimes, bookingUrl, status, nextOccurrence: { startsAt, endsAt } | null, isPast, notifiedAt, createdAt, updatedAt }`.
Publishing notifies the venue's followers (in-app + push, `event_new`) **once** (`notifiedAt` claimed atomically),
only when the venue is published and the event is not over. Server helpers: `notifyFollowersOfEvent(eventId, at)`,
`archivePastEvents(at)` in `@/server/biz/events`.

## Tables & QR codes

| Method & path                                                             | Body / query                                              | Response                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/tables`                                         |                                                           | `{ items: TableDto[] }` natural label order (manager, waiter, owner)                                       |
| `POST /biz/venues/:venueId/tables`                                        | `tableCreateSchema`                                       | `201 TableDto` (`409` duplicate label; max 300)                                                            |
| `POST /biz/venues/:venueId/tables/bulk`                                   | `tableBulkCreateSchema` `{ prefix='T', from, to, zone? }` | `201 { created: TableDto[], skipped: string[] }`                                                           |
| `PATCH /biz/tables/:tableId`                                              | `tableUpdateSchema`                                       | `TableDto`                                                                                                 |
| `DELETE /biz/tables/:tableId`                                             |                                                           | `204` (`409 details.reason='active_orders'`)                                                               |
| `POST /biz/tables/:tableId/regenerate-token`                              |                                                           | `TableDto` with a new token                                                                                |
| `GET /biz/tables/:tableId/qr.svg?download=1`                              |                                                           | `image/svg+xml`                                                                                            |
| `GET /biz/venues/:venueId/qr.svg?download=1`                              |                                                           | general venue QR (no table)                                                                                |
| `GET /biz/venues/:venueId/tables/qr.pdf?tableIds=a,b&venueQr=1&locale=fr` | `venueQr` default true                                    | `application/pdf` A4 grid (`renderTableQrSheetPdf`; logo converted to PNG; "Ordery" branding on free plans) |

`TableDto = { id, venueId, label, zone, qrToken /* 22 chars */, qrUrl /* NEXT_PUBLIC_APP_URL/q/<token> */, order, createdAt }`.
Tables do not require the ordering feature (the QR menu works on every plan).

## Reviews (owner side)

| Method & path                                          | Body / query                | Response                                                                                                  |
| ------------------------------------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/reviews?rating=&replied=true | false&status=&cursor&limit` |                                                                                                           | `{ items: BizReviewDto[], nextCursor }` newest first, all statuses |
| `GET /biz/venues/:venueId/reviews/summary`             |                             | `ReviewSummaryDto`                                                                                        |
| `PUT /biz/reviews/:reviewId/reply`                     | `{ text }`                  | `BizReviewDto` — create or edit; reviewer notified (`review_reply`, push) on create only. `422 PROFANITY` |
| `DELETE /biz/reviews/:reviewId/reply`                  |                             | `204`                                                                                                     |
| `POST /biz/reviews/:reviewId/report`                   | `{ reason }`                | `201 { id, reviewId, reason, createdAt }` (`byVenue: true`; `409` while an open venue report exists)      |

```ts
BizReviewDto = reviewDtoSchema fields + { reportedByVenue: boolean }   // author { id|null, name ('Deleted user'), avatar }
ReviewSummaryDto = { avgRating, reviewCount, distribution: [1★…5★], subRatings: { food, service, ambiance, value },
  trend: { month: 'YYYY-MM', count, avgRating|null }[12], replies: { replied, unreplied, rate /* % */, medianHours|null },
  hiddenOrFlagged }
```

## Staff

| Method & path                              | Body                                            | Response                                                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/staff`           |                                                 | `{ owner, members, invites, seats: { used, limit                                                                                                                                          | null } }` |
| `POST /biz/venues/:venueId/staff`          | `staffInviteSchema` `{ email? , phone?, role }` | `201 InviteDto & { emailed }` — email with the link (`/invite/<token>`, 7 days); phone invites return the link to share (WhatsApp). `402 PLAN_FEATURE/PLAN_LIMIT`, `409` already a member |
| `PATCH /biz/staff/:staffId`                | `{ role }`                                      | `{ id, userId, venueId, role }`                                                                                                                                                           |
| `DELETE /biz/staff/:staffId`               |                                                 | `204`                                                                                                                                                                                     |
| `DELETE /biz/staff-invites/:inviteId`      |                                                 | `204` (revoked, seat freed)                                                                                                                                                               |
| `POST /biz/staff-invites/:inviteId/resend` |                                                 | `InviteDto & { emailed }` (+7 days)                                                                                                                                                       |

`members: { id /* VenueStaff id */, userId, name, email|null, phone, avatar, role, createdAt }[]`,
`InviteDto = { id, email, phone, role, state: 'pending'|'accepted'|'revoked'|'expired', expiresAt, createdAt, url }`.
Acceptance is the core route `POST /api/v1/staff-invites/accept`. Existing users also get an in-app `staff_invite` notification.

## Import & AI

| Method & path                                  | Body                                                      | Response                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /biz/venues/:venueId/import/csv-template` |                                                           | `text/csv` (UTF-8 BOM, `;` separated, example rows)                                                 |
| `POST /biz/venues/:venueId/import/csv`         | multipart `file` or JSON `{ csv }` (≤ 1 MB, ≤ 2000 rows)  | `CsvPreview` — nothing saved                                                                        |
| `POST /biz/venues/:venueId/import/photo`       | multipart `file` (jpg/png/webp/heic ≤ 8 MB)               | `{ menu: ImportedMenu, stats }` — `404 details.reason='ai_disabled'` without `ANTHROPIC_API_KEY`    |
| `POST /biz/venues/:venueId/import/commit`      | `menuImportCommitSchema` `{ menuId?, menu, mode: 'append' | 'replace' }`                                                                                        | `201 ImportResult` |
| `GET /biz/ai/status`                           |                                                           | `{ enabled, photoImport, translate }` — hide the AI buttons when false                              |
| `POST /biz/ai/translate`                       | `autoTranslateSchema` `{ texts, from, to[] }`             | `{ items: { source, translations: { fr?, ar?, en? } }[] }`                                          |
| `POST /biz/venues/:venueId/ai/translate-menu`  | `{ menuId?, overwrite=false }`                            | `{ translated, sections, items, remaining }` — fills missing ar/en names + descriptions from French |

```ts
CsvPreview = { menu: ImportedMenu | null, rows, validRows, stats: { sections, items, variants },
  errors: { row /* file line, header = 1 */, field, code, message }[] }
// codes: required | too_long | invalid_price | price_too_high | unknown_tag | duplicate_variant | duplicate_item
//        | missing_column | empty_file | too_many_rows | invalid_menu   (labels: bizApi.csvErrors.<code>)
ImportResult = { menuId, sectionsCreated, itemsCreated, itemsUpdated, priceChanges, physicalMenusAffected }
```

CSV columns = `MENU_CSV_COLUMNS` (`section_fr…`, `price`, `variant`, `tags`). One row per item; rows repeating the
same section + item with a `variant` value become variants (item price = cheapest). Prices in dinars (`4,500`,
`4.5`, `12 DT`); > 1000 DT is rejected as "typed in millimes". Tags: codes or FR/EN/AR labels, separated by `|`.
Commit `append` merges sections and items by French name (case/accent-insensitive) and **updates prices in place**
(logged as `PriceChange`, physical menus flagged); `replace` empties the target menu first. Plan item limits apply to
created items. AI: `@anthropic-ai/sdk`, model `ANTHROPIC_MODEL` or `claude-opus-5-5`, structured JSON outputs
(`output_config.format`), server-side refusal fallbacks; helpers `aiEnabled()`, `importMenuFromPhoto()`,
`translateTexts()`, `setAnthropicClient()` (tests) in `@/server/biz/ai`.

## Daily jobs (cron)

`GET|POST /api/cron/daily` with `Authorization: Bearer $CRON_SECRET` (or `x-cron-secret`); without `CRON_SECRET`
it only runs outside production. Returns `{ at, availability: { venues, items }, eventsArchived }`. Jobs
(`@/server/biz/jobs`): `runDailyAvailabilityReset(now, { venueIds? })` — items sold out **before** today's local
midnight come back for venues with `resetAvailabilityAtMidnight` (idempotent); `archivePastEvents(now)`;
`runDailyJobs(now)`. Schedule it once a night after 00:00 Africa/Tunis (e.g. `5 23 * * *` UTC = 00:05 in Tunis, no DST).

## Other server helpers (for other areas)

`@/server/biz/common`: `requireAccessTo(auth, kind, id, action)` (kinds: menu, section, item, variant, option,
photo, event, table, review, staff, invite, specialHours), `venueIdOf.*`, `touchVenueMenu(venueId, at, db?)`,
`recordPriceChanges(venueId, rows, userId, at, db?)`, `roleAt(auth, venueId)`.
`@/server/biz/venues`: `generateVenueSlug`, `slugBase`, `transliterateArabic`, `uniqueQrToken`, `venueChecklist`,
`toBizVenueDto`. `@/server/biz/menu`: `loadMenuTree`, `toItemDto`, `computeBulkPrice`, `resetVenueAvailability`.
`@/server/biz/tables`: `renderQrSheet`, `qrSvgResponse`. `@/server/biz/import`: `parseCsv`, `previewCsv`,
`csvTemplate`, `commitImport`.

## Tests

`apps/web/test/biz-venues.test.ts`, `biz-menu.test.ts`, `biz-import.test.ts`, `biz-operations.test.ts`
(+ `biz-helpers.ts`: `newOwner(plan)` creates a fresh owner/business/venue so tests never mutate the demo venues).
Run alongside other agents with `WEB_TEST_DATABASE=<own db> pnpm --filter @ordery/web test`.
