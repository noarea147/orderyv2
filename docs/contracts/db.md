# Contract — `@ordery/db`

Prisma **7.10** (`prisma-client` generator, **no Rust query engine**: `@prisma/adapter-pg` + `pg`) on PostgreSQL 16.
Consumed **as source** (`main` → `src/index.ts`); the generated client lives in `packages/db/src/generated/prisma`
(gitignored, produced by `prisma generate`, which runs on `postinstall`).

```ts
import { prisma, Prisma, OrderStatus, type Venue, readTranslations, getPricingConfig } from '@ordery/db';
```

**Setup per consumer**

- Dependency: `"@ordery/db": "workspace:*"`.
- Next.js: `transpilePackages: ['@ordery/db', '@ordery/shared']` and
  `serverExternalPackages: ['pg', '@prisma/adapter-pg']` (keep `pg` out of the bundle). Never import `@ordery/db`
  from client components or the Edge runtime (it needs `node:` APIs) — for enum values in client code use the
  constants of `@ordery/shared` (identical values, a test enforces it).
- `DATABASE_URL` must be in `process.env` **before** `@ordery/db` is imported (the root `.env` is the source of
  truth; Prisma CLI commands of this package load it themselves through `prisma.config.ts`).
- Better Auth: `prismaAdapter(prisma, { provider: 'postgresql' })` — see "Auth tables" below.

## Scripts

Root (`pnpm <script>`) → forwarded to this package:

| Script                    | What it does                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm db:local`           | Docker-free PostgreSQL 16 (embedded binaries) in the **foreground**; Ctrl+C stops it. Exits 0 at once if a server already answers. Creates the cluster in `./.pgdata` and the database when missing. |
| `pnpm db:migrate`         | `prisma migrate deploy`                                                                              |
| `pnpm db:seed`            | `tsx prisma/seed.ts` — **truncates every table**, then loads the demo data (≈ 7 s)                   |
| `pnpm db:bootstrap`       | reference data of a real platform: plans, pricing config, catalog, neighborhoods, templates (each only when its table is empty), missing Ramadan periods; `--admin <email>` gives the admin role |
| `pnpm db:reset`           | `prisma migrate reset --force` + seed (see the warning below)                                        |

Package only (`pnpm --filter @ordery/db <script>`):

| Script             | What it does                                                             |
| ------------------ | ------------------------------------------------------------------------ |
| `db:local:start`   | start the embedded server **detached**, return when it is ready          |
| `db:local:stop`    | stop it (`pg_ctl stop -m fast`)                                          |
| `db:local:status`  | reachable? embedded pid? data dir                                        |
| `db:migrate:dev`   | `prisma migrate dev` (create a migration after editing the schema)       |
| `generate`         | `prisma generate` (also `postinstall`)                                   |
| `db:studio`        | `prisma studio`                                                          |
| `lint` / `typecheck` / `test` | ESLint / `tsc --noEmit` / Vitest integration tests (25 tests) |

Notes for agents and CI:

- `pnpm db:reset` / `prisma migrate reset` is **refused by Prisma when run by an AI agent** without the user's
  explicit consent. Agents that need clean data should run `pnpm db:seed` (it truncates everything first).
  If the schema changes, add a migration with `db:migrate:dev`.
- `pnpm --filter @ordery/db test` never touches the dev database: it creates/migrates/seeds a separate
  `ordery_test` database on the same server, and starts (then stops) the embedded server itself when nothing is
  listening on the `DATABASE_URL` port.
- Windows without the Visual C++ runtime: put `vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140.dll` (x64) in
  `<repo>/.tools/vcruntime` (gitignored) or set `ORDERY_VCRUNTIME_DIR`. **Already done on this machine.**

Env vars: `DATABASE_URL` (required at runtime; default `postgresql://ordery:ordery@localhost:5432/ordery?schema=public`),
optional `DATABASE_POOL_MAX` (10), `PRISMA_LOG_QUERIES=1`, `ORDERY_PGDATA`, `ORDERY_VCRUNTIME_DIR`,
`SEED_ALLOW_PRODUCTION=1` (the seed refuses `NODE_ENV=production` otherwise).

## Exports (`src/index.ts`)

- `prisma: PrismaClient` — process-wide singleton (cached on `globalThis` outside production; lazy connection).
- `createPrismaClient({ url?, logQueries?, poolMax? }): PrismaClient` — for scripts/tests; `$disconnect()` it.
- `PrismaClient`, `Prisma` namespace (`Prisma.VenueWhereInput`, `Prisma.TransactionClient`, `Prisma.sql`, …),
  every model type (`User`, `Venue`, `MenuItem`, …) and every enum both as value and type (`OrderStatus.pending`),
  plus `$Enums`.
- JSON readers (`src/json.ts`, also `@ordery/db/json`): `readTranslations(json): Translations`,
  `readImage(json): ImageVariants | null`, `readImageList(json)`, `readOrderOptions(json): OrderOptionSnapshot[]`,
  `readTileCounts(json): TileCounts`, `readDigitSlots(json): DigitSlotSnapshot[]`.
- Search text: `venueSearchText({ name, neighborhood, city })`, `itemSearchText(nameJson)` — **every write path
  that changes a venue name/area or an item name must store these** in `Venue.searchText` / `MenuItem.searchText`
  (normalized, accent-free; query with `normalizeText(q)` + `contains`).
- Platform config (`src/config.ts`): `PLATFORM_CONFIG_KEYS` (`pricing`, `banner_pricing`),
  `getPricingConfig(db): Promise<PricingConfig>` (zod-validated, falls back to defaults),
  `setPricingConfig(db, value)`, `getBannerPricing(db): Promise<BannerPricing>`, `DEFAULT_PRICING_CONFIG`,
  `DEFAULT_BANNER_PRICING` (`{ perDayMillimes: { home_top: 15000, search_inline: 8000 }, governorateMultiplierPercent }`).
- `@ordery/db/seed`: `runSeed(prisma, { now?, log? }): Promise<SeedSummary>`, `truncateAll(prisma)` and the seed
  constants; `@ordery/db/seed-constants`: constants only (safe to import from Playwright tests).

## Schema overview (`prisma/schema.prisma`, 1 migration: `20261209214114_init`)

Conventions: ids are `String` (`cuid()` default; seed ids are readable `seed_*`); **money = `Int` millimes**;
timestamps UTC; translations `Json {fr, ar?, en?}`; images `Json {thumb, card, full}`; enums use the snake_case
codes of `@ordery/shared`; catalog codes (venue `types`, `amenities`, item `tags`/`allergens`, `governorate`,
physical-menu `size`/`material`/`fontPair`/`logoPlacement`) are plain strings validated by the shared zod schemas.

| Area | Models (notable fields) |
| --- | --- |
| Auth | `User` (table `user`: `name, email, emailVerified, image` = avatar, `role` text `customer\|admin`, `phoneNumber, phoneNumberVerified, locale, banned, banReason, banExpires, notificationPrefs`), `Session` (`token, expiresAt, ipAddress, userAgent, impersonatedBy`), `Account` (`accountId, providerId, password, …tokens`), `Verification`, `PushToken` (`token` unique, `platform ios\|android\|web`) |
| Business | `Plan` (`code, name, priceMillimesMonthly, limits` = shared `PlanLimits`), `Business` (`ownerId, planId, verified`), `Subscription` (1 per business: `status, currentPeriodStart/End, cancelAtPeriodEnd, freeBoostUsedAt, pendingPlanCode` — scheduled downgrade / cancellation applied at period end, migration `20261210180000_growth_subscription_pending_plan`) |
| Venue | `Venue` (spec fields + `qrToken` = general venue QR, `followerCount`, `searchText`, `menuUpdatedAt`, `publishedAt`, settings: `acceptOrders, acceptDineIn, acceptPickup, minOrderMillimes, pickupPrepMinutes, taxServiceNote, languages[], themeColor, resetAvailabilityAtMidnight`), `VenueStaff` (unique `venueId+userId`), `StaffInvite` (`token` unique, `email?, phone?, role, expiresAt, acceptedAt, revokedAt`), `Photo` (`url` = image variants), `OpeningHours` (weekday 0 = Sunday, several ranges per day), `SpecialHours` (unique `venueId+date`, `date` is a DATE), `RamadanSchedule` (unique `venueId+year`), `RamadanPeriod` (`year` unique, `startsOn, endsOn, approximate`) |
| Menu | `Menu` (`isDefault, activeFrom/activeTo` HH:MM, `order`), `MenuSection`, `MenuItem` (`priceMillimes, photo, tags[], allergens[], available, order, searchText`), `ItemVariant` (`name, nameAr, nameEn, priceMillimes`), `ItemOption` (`group, name, nameAr, nameEn, extraMillimes, maxSelectable`), `PriceChange` (`venueId, itemId? / variantId?, old/newMillimes, changedById, changedAt`) |
| Tables & events | `Table` (`label` unique per venue, `zone, qrToken` unique), `Event` (`title, description` plain text, `startsAt, endsAt, rrule, category, priceMillimes, bookingUrl, status, notifiedAt`) |
| Reviews | `Review` (`userId` **nullable** → "Deleted user"; unique `venueId+userId`; `rating, foodRating, serviceRating, ambianceRating, valueRating, photos[], visitDate, status, moderationNote, helpfulCount`), `ReviewReply` (1 per review), `ReviewReport` (`byVenue, resolvedAt`), `ReviewHelpful`, `Favorite`, `Follow` |
| Orders | `Order` (`number` e.g. "A27", `tableId?, userId?, type, status, totalMillimes, paymentMethod, paymentStatus, guestName, guestPhone, pickupAt, rejectReason, accessToken` unique = guest capability, `idempotencyKey` unique, `acceptedAt, readyAt, closedAt`), `OrderItem` (`options` snapshot JSON, `nameSnapshot, unitMillimes` incl. extras, `qty, note, unavailable`), `Payment` (`provider, purpose, refId, amountMillimes, status, providerRef` unique, `paymentUrl, userId?, businessId?, meta, raw, paidAt`), `ServiceRequest` ("call waiter" / "bill" from a table QR: `venueId, tableId?, type call_waiter\|bill, status open\|acknowledged, note, acknowledgedAt, acknowledgedById`; migration `20261210120000_ordering_service_requests`, see ordering.md) |
| Ads | `Boost` (`type, scopeKind, governorate, neighborhood?, scopeKey` = `areaScopeKey()`, `eventId?, startsAt, endsAt, durationDays, priceMillimes, status, freePlanPerk, impressions, clicks`), `Banner` (`venueId?` null = admin promo, `businessId?, image, targetUrl?, targetVenueId?, placement, scope…, priceMillimes, status, rejectionReason, impressions, clicks`) |
| Physical menu | `PhysicalMenuTemplate` (`code` unique, `format, sizes[], materials[], basePriceMillimes, previewImage, layout` = shared `TemplateLayout`, `active`), `PhysicalMenuOrder` (`kind menu\|refill_kit, parentOrderId?, templateId?` null for refills, `size, customSizeMm, material, colorTheme, logoPlacement, fontPair, quantity, menuId, sectionsIncluded[], itemsIncluded[], language, priceFormat, slotWidth, headroom, digitSlots` snapshot, `digitKit, spareInventory` = remaining spare tiles, `pdfUrl, tileSheetPdfUrl, proofApprovedAt, priceMillimes, priceBreakdown, shippingAddress, paymentMethod, paymentStatus, status, trackingNote, outOfSyncCount` (cache), `layoutChanged, lastSyncedAt, paidAt, shippedAt, deliveredAt`), `PhysicalMenuSlot` (`itemId?, variantId?, slotIndex, label` translations, `printedMillimes, currentTiles, syncedAt`) |
| Platform | `Notification` (`type, payload {title, body, …ids}, readAt`), `AnalyticsEvent` (no user id; `meta` e.g. `{boostId}`, `{itemId}`, `{orderId}`), `AuditLog` (`actorId?, actorLabel, action, entity, entityId, diff`), `PlatformConfig` (key → Json), `Neighborhood`, `ContentItem` (`kind governorate\|amenity\|venue_type`, `code, label, data`), `RateLimitBucket` (`key, count, resetAt`) |

Delete behaviour: deleting a `User` cascades sessions/accounts/favorites/follows/notifications/push tokens/staff
roles and **nulls** `Review.userId`, `Order.userId`, `ReviewReply.authorUserId`, `AuditLog.actorId`,
`Payment.userId`; it is **restricted** while the user still owns a `Business`. Deleting a `Venue` cascades
everything under it. Deleting a `MenuItem`/`ItemVariant` nulls `OrderItem` and `PhysicalMenuSlot` links
(→ "layout changed") and cascades its `PriceChange` rows.

Swap Guide data flow: a slot is out of sync when
`tilesToMillimes(slot.currentTiles, order.priceFormat) !== (variant ?? item).priceMillimes`; feed the slots to
`planSwapGuide(slots, order.priceFormat, order.slotWidth, readTileCounts(order.spareInventory))`. Price-update code
must (1) insert a `PriceChange`, (2) recompute `PhysicalMenuOrder.outOfSyncCount` for orders of that venue in
`PHYSICAL_MENU_SYNC_STATUSES`, (3) bump `Venue.menuUpdatedAt`.

### Auth tables (Better Auth)

Verified by `test/better-auth.test.ts` (sign-in of seeded users, sign-up) with:

```ts
betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  emailAndPassword: { enabled: true },
  user: { additionalFields: { locale: { type: 'string', required: false, defaultValue: 'fr' } } },
  plugins: [admin({ defaultRole: 'customer', adminRoles: ['admin'] }), phoneNumber({ sendOTP }), bearer()],
});
```

Model accessors are `prisma.user | session | account | verification` (tables mapped to the same lowercase names).
The phone lives in `User.phoneNumber` (`+216XXXXXXXX`), the avatar in `User.image`.

## Seed (`pnpm db:seed`)

Deterministic (seeded PRNG, fixed ids); only "now" moves. Images are `https://picsum.photos/seed/...` URLs
(allow that host in `next.config` `images.remotePatterns`). **`pdfUrl` / `tileSheetPdfUrl` are null** on the two
seeded physical orders: generate the PDFs on demand.

### Credentials (dev only)

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin@ordery.local` | `Admin1234!` | `role = admin` |
| Owner (premium) | `owner1@ordery.local` | `Owner1234!` | Groupe Jasmin — 26 venues, incl. the demo venue |
| Owner (pro) | `owner2@ordery.local` | `Owner1234!` | Sahel Coffee Co. — 3 venues in Sousse |
| Owner (free) | `owner3@ordery.local` | `Owner1234!` | Café El Fell — 1 venue, no ordering, branding shown |
| Staff — manager | `manager@ordery.local` | `Staff1234!` | manager at the demo venue |
| Staff — waiter | `waiter@ordery.local` | `Staff1234!` | waiter at the demo venue and at Khezama Coffee House |
| Staff — editor | `editor@ordery.local` | `Staff1234!` | editor at the demo venue and at L'Atelier Torréfié |
| Customers | `customer1@ordery.local` … `customer5@ordery.local` | `Customer1234!` | locales fr, fr, ar, en, fr |

### Fixed ids, slugs and tokens (import them from `@ordery/db/seed-constants`)

| Constant | Value |
| --- | --- |
| `SEED_MAIN_VENUE` | id `seed_venue_01`, slug `cafe-jasmin-du-lac` (Lac 1, premium, ordering + pickup on, 12 tables) |
| `SEED_MAIN_VENUE.qrToken` | `seedvenue0000000000001` (general venue QR, no table) |
| `SEED_MAIN_VENUE.tableT1` | id `seed_table_01_01`, **T1 — Terrasse**, token `seedtable00000000000T1` → `/q/seedtable00000000000T1` |
| `SEED_MAIN_VENUE.tableT2` | id `seed_table_01_02`, T2 — Terrasse, token `seedtable00000000000T2` |
| `SEED_PRO_VENUE` | id `seed_venue_28`, slug `khezama-coffee-house` (Sousse Khezama, pro, ordering on) |
| `SEED_FREE_VENUE` | id `seed_venue_26`, slug `cafe-el-fell` (Manouba, free plan); table T1 token `seedfree000000000000T1` |
| `SEED_PHYSICAL_ORDER_OUT_OF_SYNC` | `seed_physical_order_1` — wall board A2 of the demo venue, **delivered**, 27 slots, 3 out of sync |
| `SEED_PHYSICAL_ORDER_IN_PRODUCTION` | `seed_physical_order_2` — 12 table stands A5 for Maison Zitouna (`seed_venue_05`), paid, in production |
| `SEED_OUT_OF_SYNC_CHANGES` | Citronnade `4,500→5,000`, Thé aux pignons `5,000→5,500`, Mojito `9,500→10,500` (tiles `_9,500`→`10,500`) |
| `SEED_STAFF_INVITE` | token `seedinvite000000000001`, `nouveau.serveur@ordery.local`, waiter, pending |
| Id patterns | venues `seed_venue_NN` (01–30), tables `seed_table_NN_TT`, menus `seed_menu_NN_1` (`_2` = breakfast menu), sections `seed_sec_NN_<key>`, items `seed_item_NN_<key>` (e.g. `seed_item_01_cappuccino`), variants `seed_var_NN_<key>_<i>`, options `seed_opt_NN_<key>_<i>`, orders `seed_order_NN_SSS`, boosts `seed_boost_1…5`, events `seed_event_NN`, templates `seed_template_<code>` |

No seeded order uses tables T1/T2 of the demo venue (kept clean for e2e). The demo venue has 3 live orders
(`ready` pickup of customer1, `preparing` on T5, `pending` on T3).

### What is in the data set

- 3 plans (free 0 / pro 39 DT / premium 89 DT, limits = `DEFAULT_PLAN_LIMITS`), pricing config, 24 governorates +
  amenities + venue types as `ContentItem`, all shared neighborhoods, Ramadan periods for the current and next year
  (approximate).
- 30 published venues: Lac 1 (4), Lac 2 (4), La Marsa (4), Sidi Bou Said (3), Ennasr (3), Menzah (2),
  Centre-ville (3), Ariana Ville (2), Manouba (1), Denden (1), Sousse Khezama (2), Sousse Centre (1). Weekly hours (20
  venues close after midnight on some days; restaurants have two services and close on Monday), special hours,
  18 Ramadan schedules, 3–6 photos each, 5–14 tables each.
- ≈ 1 130 menu items FR + AR + EN, ≈ 9 sections catalog (coffee, tea, cold drinks, breakfast/brunch, Tunisian
  dishes, grill, street food, pizzas, crêpes, pastries) with variants (Petit/Grand, Thon/Escalope/Mixte…) and
  option groups (Lait, Suppléments, Piquant, Garnitures, Parfum). Brunch venues on paid plans have a second
  time-windowed menu (07:00–12:00).
- 23 events (weekly football nights, live music, DJ, quiz, workshops, special menus; 2 archived, 1 draft,
  1 cancelled), 150 reviews (146 visible, 2 flagged, 2 hidden; 56 owner replies; helpful votes; 2 open reports)
  with consistent `avgRating` / `reviewCount`, favorites + follows with consistent `followerCount`.
- ≈ 150 orders over the last 30 days (26 + 3 live at the demo venue) with `OrderItem` snapshots and `Payment`
  rows for Konnect orders.
- 4 active boosts — `seed_boost_1` featured_home (demo venue, Lac 1), `_2` top_search (Kahwa Corner, Lac 2),
  `_3` map_pin (Dar Marsa Grill, governorate Tunis), `_4` event_highlight (Le Corsaire Rooftop, Sousse Khezama) —
  plus 1 ended (`_5`), each with a paid `Payment` and matching `boost_impression` / `boost_click` analytics events;
  1 active `home_top` banner (`seed_banner_1`, Sunset Rooftop, governorate Tunis).
- 4 physical menu templates (`wall_board_classic`, `table_stand_a5`, `tent_card`, `window_sticker`), the 2 orders
  above with slots, digit kits, spare inventory, price breakdown and payments.
- ≈ 26 000 analytics events over 30 days, 15 notifications, 13 audit-log rows, 1 push token, 1 pending staff invite.
- 3 table service requests on the demo venue board: `seed_service_request_1` call_waiter on T4 (open),
  `_2` bill on T6 (open, note `card`), `_3` call_waiter on T5 (acknowledged by the waiter). One active
  subscription per plan (owner1 premium, owner2 pro, owner3 free), none with a `pendingPlanCode`.

## Changes made outside `packages/db`

- `.gitignore`: added `.tools/` (local Visual C++ runtime DLLs for the embedded PostgreSQL on Windows).
- `.env.example`: documented the optional `DATABASE_POOL_MAX`, `PRISMA_LOG_QUERIES`, `ORDERY_PGDATA`,
  `ORDERY_VCRUNTIME_DIR`.
