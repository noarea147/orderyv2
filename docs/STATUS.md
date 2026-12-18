# Status — final verification of spec §15

Run on 2026-12-11, Windows 10, Node from `~/tools/node`, pnpm 9.15.9, embedded PostgreSQL 16 on 5432 (databases
`ordery` and `ordery_e2e`), Docker Desktop for the compose check. Web servers of the check ran on port 3500.

## §15 checklist

| # | Criterion | Result | Evidence |
| - | --------- | ------ | -------- |
| 1 | `docker compose up -d && pnpm i && pnpm db:migrate && pnpm db:seed && pnpm dev` starts web + Expo | PASS | `POSTGRES_PORT=55432 MINIO_PORT=59000 MINIO_CONSOLE_PORT=59001 MAILPIT_SMTP_PORT=51025 MAILPIT_UI_PORT=58025 docker compose -p ordery-check up -d --wait`: postgres, minio, mailpit **healthy**, `minio-init` exit 0 ("bucket ordery ready"); `pnpm db:migrate` + `pnpm db:seed` against it → 30 venues (`psql` count); MinIO `/minio/health/live` 200, Mailpit UI 200; stack removed with `down -v`. `pnpm install` / `db:migrate` / `db:seed` on the local server: OK (30 venues, 1 127 items, 150 reviews, 151 orders, 5 boosts, 3 out-of-sync slots). `WEB_PORT=3500 pnpm dev`: `/api/health` 200, `/` 200, Metro `/status` = `packager-status:running` |
| 2 | `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; Playwright passes | PASS | lint exit 0 (0 warnings), typecheck exit 0 (6 workspaces), test exit 0: shared 312, mobile 24 (Jest), db 44, pdf 14, ui 27, web 144 tests. `E2E_PORT=3500 pnpm e2e`: **25 passed (4.7 m)** |
| 3 | Unit tests: money, isOpenNow, ranking, plan limits, boost cap, digit kit, Swap Guide diff | PASS | covered in `packages/shared` and `apps/web` suites (part of `pnpm test` above) |
| 4 | E2E owner signs up → venue public in `/explore` and `/v/<slug>` | PASS | `owner-onboarding.spec.ts` |
| 5 | E2E guest QR order → live board → Ready → guest page updates | PASS | `flow-qr-order.spec.ts` |
| 6 | E2E review + owner reply visible publicly | PASS | `owner-reviews.spec.ts` |
| 7 | E2E 7-day `featured_home` boost (Konnect mock), labelled, ends | PASS | `flow-boost.spec.ts` |
| 8 | E2E physical wall menu: proof + tile sheet, approve, pay, ship, out of sync, Swap Guide, mark synced | PASS | `flow-physical-menu.spec.ts` |
| 9 | Arabic RTL on web (dashboard + QR menu) and mobile | PASS (web) / PARTIAL (mobile) | `owner-rtl.spec.ts` (2 tests); smoke crawl checks `dir="rtl"` on every page in `ar`. Mobile RTL is implemented (`I18nManager` + reload prompt) and unit-tested, not checked on a device |
| 10 | Mobile: all screens | PARTIAL | `pnpm --filter @ordery/mobile typecheck` / `lint` / `test` (24 Jest tests) pass; `npx expo export --platform android` bundles (6 MB Hermes bundle). Not run on a device or emulator |
| 11 | Money integer millimes, no floats | PASS | `packages/db/test/seed.test.ts` "stores every money column as a 4-byte integer"; grep for `parseFloat`/`toFixed`/division in money paths: only ratings, coordinates, the bulk-price *percentage* input, integer dinar/millime splits (`Math.trunc`, modulo) and chart axes rounded to whole DT for display |
| 12 | Sponsored content always labelled | PASS | web: `VenueCard`, `SponsoredBanner` (home/search inline), explore map boosted pins, event tiles; mobile: `VenueCards`, `EventCard`, `BannerAd`, and (fixed in this pass) boosted `map_pin` pins on the native map, test in `apps/mobile/test/map.test.tsx` |
| 13 | README: setup, credentials, env, architecture, deploy | PASS | `README.md` |
| — | `pnpm --filter @ordery/web build` | PASS | exit 0 |
| — | Smoke crawl (`SMOKE_BASE_URL=http://localhost:3500 node apps/web/scripts/smoke-crawl.mjs` against `next start`) | PASS | 1 477 checks (69 pages × 2 locales + 108 API GETs, 6 roles) in 42.6 s, "all good" |

## Fixed in this pass

- Playwright waited for `/api/health`, which answers 503 until the e2e database exists, while Playwright starts the
  web server *before* the global setup that creates it: on a clean machine the suite timed out after 15 min. It now
  waits for `/robots.txt` (no database).
- Boosted map pins in the mobile native map had no "Sponsorisé" label.
- Smoke crawl did not know the newer invoice-PDF (`{paymentId}`) and "order again" routes (3 false failures).
- `WEB_PORT` overrides the port of `next dev` / `next start` (default stays 3000; Expo is unaffected).
- `docker-compose.yml`: host ports overridable by env, Mailpit healthcheck.

## Known limitations

- The native mobile app was not run on a device or emulator (Jest + Android bundle export only).
- Real Konnect payments (sandbox keys), the Claude API (photo import / auto-translate), Google OAuth, Expo Push,
  Resend/SMTP delivery and S3 uploads against MinIO from the app were not exercised; dev drivers and mocks were used.
- Turborepo's binary cannot start on this machine; `scripts/task.mjs` ran the tasks with `pnpm -r`.
- One `fetch failed (ETIMEDOUT)` was logged by the e2e server during the suite (an outbound request), without a test
  failure.
