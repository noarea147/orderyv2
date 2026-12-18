# Decisions — `packages/db`

- **Prisma 7.10.1, not 8.** The npm `latest` tag is `8.0.0-rc`; 7.10.1 is the newest stable release. It uses the
  `prisma-client` generator (TypeScript output in `src/generated/prisma`, gitignored) and the Rust-free client
  through `@prisma/adapter-pg` + `pg`, so no query-engine binary is needed on Windows. The datasource URL lives in
  `prisma.config.ts` (Prisma 7 no longer reads it from the schema). `migrate dev` does not regenerate the client in
  Prisma 7, so `prisma generate` runs on `postinstall` and must be re-run after a schema change.
- **Docker-free local PostgreSQL.** `embedded-postgres` 16.16.0-beta.19 ships real PostgreSQL 16 binaries (the
  package's `latest` is a 19 beta; the spec asks for 16). We call `initdb` / `pg_ctl` directly instead of the
  package's JS wrapper so the server can run detached, be stopped from another process and report status. Cluster
  in `./.pgdata`, `--locale=C --encoding=UTF8`, scram-sha-256, `timezone=UTC`, listening on localhost only.
- **Visual C++ runtime workaround.** This machine has no `vcruntime140.dll`, so `postgres.exe` exited with
  0xC0000135. The scripts prepend `<repo>/.tools/vcruntime` (gitignored) or `ORDERY_VCRUNTIME_DIR` to `PATH` and
  print a clear message when the DLLs are missing. No admin rights or system-wide install needed.
- **Enums vs strings.** Closed lifecycle sets (statuses, order type, payment method/purpose, boost type, plan code,
  …) are native Postgres enums whose values equal the snake_case codes in `@ordery/shared`; a test compares both
  lists. Admin-editable catalogs (venue types, amenities, tags, allergens, governorates, sizes, materials) are
  `String` / `String[]`, validated by shared zod schemas, so the admin can add entries without a migration.
  `User.role` is a string because Better Auth's admin plugin writes it.
- **Better Auth field names** are kept as-is (`image` for the avatar, `phoneNumber`, `phoneNumberVerified`,
  `banned`, `banReason`, `banExpires`, `Session.impersonatedBy`), tables mapped to `user` / `session` / `account` /
  `verification`. A test signs in seeded users and signs up a new one through the real Prisma adapter.
- **Search columns.** Postgres runs with the C locale and without `unaccent`, so `Venue.searchText` and
  `MenuItem.searchText` store text normalized by shared `normalizeText` (lower-case, accent-free, FR + AR + EN
  names). Writers must maintain them with `venueSearchText` / `itemSearchText`.
- **Geo.** No PostGIS (not simple to install here): `lat` / `lng` double columns with a composite index; distance
  is a Haversine expression in raw SQL, as the spec allows.
- **Venue settings live on `Venue`** (ordering toggles, min order, prep time, languages, theme color) rather than
  in a separate table: always read together with the venue. `Venue.qrToken` is the general, table-less QR code.
- **Orders** carry a short human `number`, an `accessToken` (capability for guests to follow their order without
  an account) and a unique `idempotencyKey` (safe retries from flaky mobile networks).
- **Reviews**: `userId` is nullable with `SetNull` so account deletion anonymizes instead of deleting;
  `@@unique([venueId, userId])` enforces one review per user per venue (NULLs do not collide).
- **Subscriptions**: one row per business (`businessId` unique); `freeBoostUsedAt` tracks the monthly premium perk.
- **Physical menus**: `PhysicalMenuSlot` is the source of truth for the Swap Guide; `outOfSyncCount` on the order
  is only a cache for list views. Refill kits are `PhysicalMenuOrder` rows with `kind = refill_kit` and a
  `parentOrderId`; `spareInventory` is the spare-tile stock left for that menu.
- **Pricing config** (boost prices, material prices, spare kit size, banner day rates) is one validated JSON
  document per key in `PlatformConfig`, read with `getPricingConfig` (falls back to shared defaults).
- **`RateLimitBucket`** exists so the production rate limiter can be Postgres-backed without another migration.
- **Seed**: deterministic (mulberry32 PRNG, readable `seed_*` ids), truncate-first so it is idempotent; only the
  reference "now" moves. It refuses `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=1`. Plans: owner1 premium
  (26 venues), owner2 pro (3 Sousse venues), owner3 free (1 venue, no ordering) so every plan path has demo data.
  150 reviews = 5 customers × 30 venues (the one-review-per-venue rule holds). Upscale venues get a
  `priceLevelOverride` (3 or 4) because the median-of-section-medians rule yields only levels 1–2 when a menu has
  several cheap drinks sections. The out-of-sync demo uses shared `priceToTiles` / `computeDigitKit` and is checked
  with `planSwapGuide`; the Mojito change `9,500 → 10,500` fits because the slot has 2 dinar digits.
  PDFs are not pre-generated (`pdfUrl` null) — the API renders them on demand. Images are picsum URLs.
- **Tests use a separate `ordery_test` database** on the same server, created/migrated/seeded in Vitest global
  setup; the embedded server is started (and stopped afterwards) only if nothing was listening.
- **Migration**: a single `init` migration. It was regenerated with `prisma migrate diff --from-empty` after the
  schema settled (Prisma refuses `migrate reset` from an AI agent without the user's consent, so the dev database
  was not reset; the regenerated SQL equals what is applied and `migrate dev` reports "Already in sync").
- **`db:bootstrap` for real platforms.** The app needs rows that no migration creates (without the `free` plan, nobody can
  create a business). `prisma/seed/reference.ts` holds them for both the demo seed and `pnpm db:bootstrap`, which runs on
  every release: it fills a table only when it is empty, so nothing an admin edited or deleted comes back.
