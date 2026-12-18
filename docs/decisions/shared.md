# Decisions — repo root & `packages/shared`

## Root / tooling

- **Turbo with a pnpm fallback.** Root scripts call `node scripts/task.mjs <task>`, which runs `turbo run <task>` and
  falls back to `pnpm -r run <task>` when the turbo binary cannot start. The dev machine used for this build has no
  Microsoft Visual C++ runtime (`vcruntime140.dll`), so `turbo.exe` exits with `0xC0000135`; the fallback keeps
  `pnpm lint|typecheck|test|dev|build` working everywhere. Turborepo stays the primary runner (`turbo.json`).
- **`node-linker=hoisted`** in `.npmrc` (Expo/Metro needs a flat `node_modules`).
- **No stub packages** were created for `db`, `pdf`, `ui`, `web`, `mobile`: `pnpm install` succeeds without them.
- **`turbo.json` uses `envMode: loose`** so tasks see `.env` variables without listing each one.
- **Postgres image is `postgres:16-alpine`, no PostGIS** — the spec allows lat/lng columns + Haversine.
- **MinIO image from Chainguard** (`cgr.dev/chainguard/minio`): `minio/minio` and `minio/mc` no longer exist on Docker Hub or
  Quay, which broke `docker compose up`. Production can pin a digest or a private copy with `MINIO_IMAGE`.
- **ESLint is not type-aware** (fast, no per-package `parserOptions.project`); `no-explicit-any` is an error in shared
  packages.
- `.env.example` adds a few variables beyond the spec list: `OTP_DRIVER`, `PUSH_DRIVER`, `EXPO_ACCESS_TOKEN`,
  `STORAGE_LOCAL_DIR`, `S3_PUBLIC_URL`, `S3_FORCE_PATH_STYLE`, `EMAIL_FROM`, `CRON_SECRET`, `ALLOW_TIME_MOCK`
  (lets e2e tests mock "now" — must be off in production), `ANTHROPIC_MODEL`, store links.

## Package shape

- **Consumed as TypeScript source** (`exports` → `./src/*.ts`, no build step). Next needs
  `transpilePackages: ['@ordery/shared']`; Metro and Vitest read it directly. Imports are extension-less
  (`moduleResolution: bundler`).
- **No Node-only APIs**: time zones via `Intl`, randomness via `globalThis.crypto.getRandomValues`, base64url by hand.
- **zod pinned to `~3.24`** (v3 API, compatible with `@asteasolutions/zod-to-openapi` v7).
- **Enum codes are `snake_case`** (`ben_arous`, `coffee_shop`, `featured_home`) so they can be Prisma enum values as-is;
  URL slugs are separate (`ben-arous`, `coffee-shop`).

## Money

- `formatTND` never groups thousands (`1234,567 DT`) and always uses western digits, also in Arabic (`4,500 د.ت`).
- `parseTND` treats both `,` and `.` as the **decimal** separator (`4,500` = 4 dinars 500 millimes, `4.5` = 4,500 DT).
  Parsing is digit-string based; more than 3 decimals, negatives and anything non-numeric return `null`.
- Percentages may have decimals (7.5 %) but are converted to integer basis points before touching money; division
  rounds half away from zero (`divRound`).

## Opening hours

- Weekday convention: **0 = Sunday … 6 = Saturday** (same as `Date#getDay`).
- A range is past-midnight when `closesNextDay` is true **or** `closes <= opens` (so `00:00–00:00` = 24 h).
- Precedence per local date: special day (closure or special hours) → Ramadan schedule (only inside the Ramadan
  period) → weekly hours. A special day that is neither closed nor has hours is just a note.
- A special closure does **not** cut the previous day's past-midnight range (the bar that opened Friday still closes
  at 01:00 on a Saturday marked closed).
- Touching/overlapping ranges are merged so `closesAt` is the real closing time. Closing time is exclusive.
- `nextOpening` looks 8 days ahead. If `Intl` time zones are unavailable the engine falls back to a fixed UTC+1
  (Tunisia has had no DST since 2009).
- Ramadan dates in `RAMADAN_DATES_APPROX` (2025–2028) are approximate astronomical dates, flagged `approximate`.

## Ranking

- Score = `0.40·relevance + 0.25·distance + 0.25·rating + 0.10·recency` (all in [0, 1]).
  Distance half-life 3 km, menu-recency half-life 45 days, Bayesian prior 3.8★ with weight 8.
- With a text query, venues with zero relevance are dropped; boosted venues are pinned only if they match.
- Max 2 pinned `top_search` boosts, pinned in organic score order; extra boosted venues rank organically.
- Ties: plan priority (premium > pro > free), then id — fully deterministic.
- Explicit sorts (distance / rating / price) never pin sponsored venues.

## Price level

- Median of the per-section medians, thresholds `< 6 DT → 1`, `< 14 DT → 2`, `< 28 DT → 3`, else 4
  (`PRICE_LEVEL_THRESHOLDS`). Per-section medians stop a long drinks list from hiding expensive mains.

## Plans

- `staff` limits: free 0, pro 10 per venue, premium unlimited. Premium analytics stay at 90 days ("everything in pro").
- Premium physical-menu discount defaults to 10 %. Boosts/banners can be bought on every plan.
- `resolvePlanLimits` reads the admin-edited JSON defensively (bad values fall back to defaults).

## Boosts

- Boost windows are half-open `[startsAt, endsAt)`; `active` and `pending_payment` boosts hold a slot.
- The cap applies to the **peak** concurrency over the whole requested duration, not just the start instant.
- Default caps per area: featured_home 5, **top_search 2** (never sell more than can be pinned), map_pin 10,
  event_highlight 5. Governorate scope costs ×2.5 the neighborhood price. All in `DEFAULT_BOOST_PRICING` (seed/admin).
- A neighborhood-scope boost needs the viewer's neighborhood to match; a governorate-scope boost covers everyone in it.

## Physical menu

- **Tiles string includes the fixed comma** (`"_4,500"`), and swap positions are 1-based **including the comma**.
  This reproduces the spec example exactly (`4,500 → 5,000`: position 1 and position 3) and matches what the owner
  sees on the board. Blank tile = `_`.
- `width` = number of **dinar digits** (1–3). Default = max digits on the menu (spec); `minDinarDigits: 2`
  ("headroom" option in the order flow) avoids a reprint when a price crosses 10 DT.
- Errors are a typed `PhysicalMenuError` with `code`: `SLOT_TOO_SMALL` (message "slot too small, reprint needed"),
  `SHORT_FORMAT_PRECISION`, `PRICE_TOO_LARGE` (≥ 1000 DT), `INVALID_PRICE`, `INVALID_TILES`; `try*` variants return a
  result object instead of throwing.
- Spare kit: +N of each digit **and** N blanks (a price that loses a digit needs a blank).
- Swap planning uses net inventory: removed tiles go back to the pool before additions are counted (the owner can do
  all removals first). Refill suggestion = shortfall + a fresh spare set for each missing digit.
- **Cash on delivery:** the order still moves to status `paid` (shown as "Confirmed") so production can start; the
  `Payment` row stays `pending` until delivery. `PHYSICAL_MENU_SYNC_STATUSES` = paid → delivered.

## RBAC

- Business owners are regular users (`role: customer`) who own a `Business`; "owner" and staff sub-roles are
  **scoped roles** derived from `ownedBusinessIds` / `staff[]`, not global roles.
- Deny by default: a business action without a resource is refused (except for admins).
- Manager = everything except billing-type actions (`boost:purchase`, `banner:submit`, `physical_menu:pay`,
  `subscription:*`, `billing:manage`), business edits, and creating/deleting venues. Managers may manage staff.
- Waiters can view the Swap Guide (they are the ones swapping tiles) but only manager/editor can mark it synced.
- Guests may `order:create` (QR web ordering); banned users keep read-only public access.

## Validation

- Phone: accepts `+216 XX XXX XXX`, `00216…`, bare 8 digits; outputs E.164 `+216XXXXXXXX`. First digit must be
  2/3/4/5/7/9.
- Translations: French is required for names; Arabic/English optional. Descriptions are optional in all languages.
- `orderCreateSchema` never accepts prices (unknown keys are stripped) — the server recomputes from the DB.
  Dine-in requires the table `qrToken`.
- Query-string schemas coerce (`csvArray`, `queryBoolean`, `queryNumber`) so the same schema serves web and mobile.
- Variants/options carry optional `nameAr` / `nameEn` in addition to the spec's single `name`.

## i18n

- Placeholders are single-brace `{name}` (next-intl native; i18next needs `interpolation: { prefix: '{', suffix: '}' }`).
  No ICU plurals, so both libraries render the same strings. French uses the typographic apostrophe `’` so ICU never
  sees `'{`.
- Catalog labels for enums (venue types, amenities, tags, allergens, event categories, governorates) live in
  `constants` (`*_LABELS`), not in the JSON files — one source for web, mobile, PDF and seed.
- A test enforces identical keys and placeholders across `fr`, `ar`, `en`.

## Profanity

- Whole-word matching after normalization (accents, leetspeak, repeated letters, spaced letters), plus a few phrases.
  Mild words that are legitimate in a review ("dirty", "crap") are deliberately not in the list.
  A hit should flag for moderation / ask the user to rephrase — never silently delete.

## RRULE

- Own ~150-line implementation instead of the `rrule` package (smaller, no Luxon, works on Hermes). Supports
  `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL`, `BYDAY`, `COUNT`, `UNTIL`. Occurrences keep the Tunis wall-clock time.
