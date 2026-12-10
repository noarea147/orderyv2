# Tawla (طاولة)

Platform for cafés and restaurants in Tunisia: a business dashboard (digital menu, hours, events,
tables and QR codes, live orders, reviews, analytics, boosts), a customer mobile app (Expo), a QR
web menu with ordering, public SEO pages, an admin back-office, and a **physical menu shop** whose
prices use swappable digit tiles, kept in sync by the **Swap Guide**.

The product specification is [`CLAUDE.md`](./CLAUDE.md). Design decisions are indexed in
[`DECISIONS.md`](./DECISIONS.md); each area's contract (what it exposes) is in
[`docs/contracts/`](./docs/contracts).

---

## Quick start

Requirements: Node ≥ 20.11, pnpm 9, and either Docker or the embedded PostgreSQL.

```bash
cp .env.example .env          # the dev values work as-is
docker compose up -d          # Postgres 16, MinIO, Mailpit
pnpm i
pnpm db:migrate
pnpm db:seed
pnpm dev                      # web on http://localhost:3000 + Expo (Metro on :8081)
```

**No Docker?** `pnpm db:local` runs an embedded PostgreSQL 16 on port 5432 with the same
`tawla/tawla` credentials (data in `./.pgdata`; on Windows without the Visual C++ runtime, see
`TAWLA_VCRUNTIME_DIR` in `.env.example` and `docs/contracts/db.md`). Storage then defaults to the
local driver (`STORAGE_DRIVER=local`, files under `./storage`) and email to the console driver
(read them at `/dev/mailbox`).

Useful dev pages: `/dev/mailbox` (emails and OTP codes), `/dev/konnect/<ref>` (mock Konnect payment
page, shown automatically when paying), `/api/v1/openapi.json` (API spec), `/api/health`.

## Seed accounts

All of this is demo data from `pnpm db:seed` (`packages/db/prisma/seed/constants.ts`). Never use
these credentials anywhere real.

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin@tawla.local` | `Admin1234!` | `/admin` back-office |
| Owner (premium) | `owner1@tawla.local` | `Owner1234!` | Groupe Jasmin; demo venue **Café Jasmin du Lac** (`/v/cafe-jasmin-du-lac`), live orders, boost, physical menus (one out of sync for the Swap Guide) |
| Owner (pro) | `owner2@tawla.local` | `Owner1234!` | Sahel Coffee Co. (Sousse) |
| Owner (free) | `owner3@tawla.local` | `Owner1234!` | Café El Fell (free-plan limits) |
| Staff — manager | `manager@tawla.local` | `Staff1234!` | Café Jasmin du Lac |
| Staff — waiter | `waiter@tawla.local` | `Staff1234!` | Café Jasmin du Lac (order board) |
| Staff — editor | `editor@tawla.local` | `Staff1234!` | Café Jasmin du Lac (menu + events) |
| Customers | `customer1@tawla.local` … `customer5@tawla.local` | `Customer1234!` | customer3 uses Arabic, customer4 English |

Phone sign-in uses the console OTP provider: the code is printed in the server log and shown on
`/dev/mailbox`. Table QR demo: `http://localhost:3000/q/seedtable00000000000T1` (table T1, Terrasse).

## Architecture

```
apps/web        Next.js 15 (App Router): public site + SEO pages, QR web menu (/q/<token>),
                business dashboard (/dashboard), admin (/admin), REST API (/api/v1/*), cron route
apps/mobile     Expo (expo-router) customer app — see apps/mobile/README.md
packages/db     Prisma schema, migrations, seed, embedded-Postgres scripts
packages/shared zod schemas, money (integer millimes), Africa/Tunis opening-hours logic, ranking,
                plans, boosts, digit kit + Swap Guide, RBAC (`can()`), i18n fr/ar/en
packages/ui     shared web UI (shadcn/ui + Tailwind)
packages/pdf    print-ready physical menu, tile sheet, QR sheet and Swap Guide PDFs
```

- **Money** is always an integer number of millimes (`4500` = 4,500 DT); helpers `formatTND` /
  `parseTND` in `@tawla/shared`.
- **Time**: all business logic uses the mockable clock (`now()` / route `ctx.now`) and the
  `Africa/Tunis` zone; timestamps are stored in UTC.
- **API**: every handler goes through `route()` (zod validation, auth + RBAC, CSRF for cookie
  sessions, rate limits, error envelope `{ error: { code, message, details? } }`). Auth is Better
  Auth under `/api/v1/auth/*` (cookies on web, bearer tokens on mobile).
- **Payments**: one `PaymentProvider` interface (`CashProvider`, `KonnectProvider`) for orders,
  boosts, subscriptions, physical menus and banners. With `PAYMENT_MOCK=true` (development / e2e only)
  Konnect is simulated by `/dev/konnect/<ref>` and an HMAC-signed webhook.
- **Realtime**: Server-Sent Events for the order board and order tracking, 5 s polling fallback.

Per-area details: `docs/contracts/*.md` (API surface, helpers, conventions) and `docs/decisions/*.md`.

## Environment variables

Everything is listed and commented in [`.env.example`](./.env.example). The ones that matter for a
deployment:

| Variable | Production value |
| --- | --- |
| `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL` | your public https origin |
| `BETTER_AUTH_SECRET` | random, ≥ 32 chars (`openssl rand -base64 32`) |
| `DATABASE_URL` | PostgreSQL 16 |
| `PAYMENT_MOCK` | `false` (or unset), with `KONNECT_API_URL` / `KONNECT_API_KEY` / `KONNECT_WALLET_ID` |
| `CRON_SECRET` | random; authorises `/api/cron/daily` |
| `CLIENT_IP_HEADER` or `TRUSTED_PROXY_HOPS` | how to read the client IP for rate limits (see below) |
| `STORAGE_DRIVER=s3` + `S3_*` | Cloudflare R2 / S3 / MinIO |
| `EMAIL_DRIVER` (`resend` / `smtp`) | + `RESEND_API_KEY` or `SMTP_*` |
| `PUSH_DRIVER=expo` | + `EXPO_ACCESS_TOKEN` if enhanced push security is on |
| `RATE_LIMIT_DRIVER` | `postgres` or `upstash` when running more than one instance |
| `ANTHROPIC_API_KEY` | optional: menu photo import and auto-translate |

**The server refuses to start in production** (`apps/web/src/instrumentation.ts`) when
`BETTER_AUTH_SECRET` is missing, short or the dev value, when `PAYMENT_MOCK=true`, or when
`KONNECT_WEBHOOK_SECRET` / `CRON_SECRET` keep their dev values. Mock payments, `/dev/*` pages and
the mockable clock never run in production (only with `E2E=1`, which the Playwright suite sets).

**Client IP / rate limits.** Every IP-keyed limit (sign-in, OTP, guest orders, analytics, service
requests) uses `clientIp()`: with `CLIENT_IP_HEADER` set (`fly-client-ip` on Fly,
`cf-connecting-ip` behind Cloudflare, `x-real-ip` set by your own nginx) only that header is used;
otherwise `X-Forwarded-For` is read from the right, skipping `TRUSTED_PROXY_HOPS` (default 1)
proxies of yours. Better Auth receives the same value. Never expose the Node server directly
without a proxy that sets one of these.

## Daily jobs

`GET|POST /api/cron/daily` (header `Authorization: Bearer $CRON_SECRET`) runs, idempotently: the
"reset all at midnight" availability reset, archiving of past events, cancelling Konnect checkouts
abandoned for over an hour, ending boosts and banners, and subscription renewals / downgrades.
Run it at **00:05 Africa/Tunis (23:05 UTC)**:

- **Vercel**: `apps/web/vercel.json` already declares the cron (Vercel sends the bearer secret).
- **VPS / Fly**: a crontab line, e.g.
  `5 23 * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://tawla.example/api/cron/daily`
- **Single long-running server** (and `pnpm dev`, where it is on by default): `IN_PROCESS_CRON=1`
  starts an in-process timer (`apps/web/src/server/cron.ts`).

## Tests

```bash
pnpm lint && pnpm typecheck && pnpm test     # = pnpm ci
pnpm --filter @tawla/web e2e:install          # once: Playwright Chromium
pnpm e2e                                      # web e2e (own database tawla_e2e, production build)
```

The web integration tests create and seed their own database (`tawla_web_test`, override with
`WEB_TEST_DATABASE`). E2E overrides (`E2E_PORT`, `E2E_DATABASE_URL`, `NEXT_DIST_DIR`, `E2E_SERVER=dev`)
are documented in `apps/web/playwright.config.ts`.

## Deploy

**Web (Vercel)**: import the repo, root directory `apps/web`, install command `pnpm i`, build
`pnpm --filter @tawla/web build`. Set the variables above; run `pnpm db:migrate` against the
production database on each release (CI step or `prisma migrate deploy`). Crons come from
`apps/web/vercel.json`.

**Web (Fly.io or a VPS with Docker)**: build with `pnpm i --frozen-lockfile && pnpm --filter
@tawla/web build`, run `pnpm db:migrate`, then `pnpm --filter @tawla/web start` (port 3000) behind
your proxy (nginx / Caddy / Fly edge) with TLS. Set `CLIENT_IP_HEADER` (Fly: `fly-client-ip`) or
`TRUSTED_PROXY_HOPS`, `RATE_LIMIT_DRIVER=postgres` for several instances, and either a crontab line
or `IN_PROCESS_CRON=1` for the daily jobs. Use managed PostgreSQL 16 and R2/S3 for images.

**Mobile (EAS)**: see [`apps/mobile/README.md`](./apps/mobile/README.md) — `eas build` per profile,
with `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_APP_URL` pointing at the deployed web app and universal
links for `/v/<slug>` and `/q/<token>`.

## Workspace READMEs

[`apps/web`](./apps/web/README.md) · [`apps/mobile`](./apps/mobile/README.md) ·
[`packages/pdf`](./packages/pdf/README.md)
