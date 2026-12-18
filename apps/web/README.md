# @ordery/web

Next.js 15 (App Router) app that serves everything web-side of Ordery:

| Path | What |
| --- | --- |
| `/`, `/explore`, `/v/<slug>`, `/<locale>/<type>/<governorate>/<neighborhood>` | public site and SEO pages (server-rendered, JSON-LD, sitemap, robots) |
| `/q/<qrToken>` | QR web menu with table context and guest ordering |
| `/dashboard/*` | business dashboard (onboarding, menu, hours, events, tables/QR, orders, reviews, analytics, boosts, billing, physical menu, staff, settings) |
| `/admin/*` | admin back-office |
| `/api/v1/*` | REST API (`/api/v1/openapi.json`), Better Auth under `/api/v1/auth/*` |
| `/api/cron/daily` | daily jobs (`CRON_SECRET`) |
| `/api/health` | health check |
| `/dev/*` | dev tools (mailbox, mock Konnect page) — development and e2e only |

## Scripts

```bash
pnpm --filter @ordery/web dev          # next dev on :3000 (loads the root .env)
pnpm --filter @ordery/web build        # production build (NODE_ENV forced to production)
pnpm --filter @ordery/web start        # production server on :3000
pnpm --filter @ordery/web lint
pnpm --filter @ordery/web typecheck
pnpm --filter @ordery/web test         # Vitest integration tests on their own seeded database
pnpm --filter @ordery/web e2e          # Playwright (see playwright.config.ts for E2E_* overrides)
```

Several dev servers can run side by side: `NEXT_DIST_DIR=.next-<name> pnpm --filter @ordery/web
exec node scripts/run.mjs next dev --port <port>`.

## Layout

```
src/app            routes (pages, layouts, route handlers)
src/components     web, dashboard and admin components
src/i18n           next-intl setup (messages from @ordery/shared, locale cookie, RTL)
src/server         server-only code: route() wrapper, auth + RBAC, payments, orders, biz, public,
                   analytics, boosts/billing, physical menu, admin, storage, email, push, cron
src/instrumentation.ts   start-up checks (production config) + in-process daily jobs timer
test/              Vitest integration tests     e2e/   Playwright specs
```

Conventions (see `docs/contracts/web-core.md`): every API handler uses `route()`; business logic
reads time from `now()` / `ctx.now`; money is integer millimes; user-facing strings come from
`packages/shared/i18n/{fr,ar,en}.json`.

## Configuration

All variables are in the root `.env.example`. In production the server refuses to start with dev
secrets or `PAYMENT_MOCK=true`; set `CLIENT_IP_HEADER` or `TRUSTED_PROXY_HOPS` for rate limits and
schedule `/api/cron/daily` (Vercel cron in `vercel.json`, crontab, or `IN_PROCESS_CRON=1`). The production image is
[`Dockerfile`](./Dockerfile), built from the repository root. See the
root [README](../../README.md) for setup, seed accounts and deployment.
