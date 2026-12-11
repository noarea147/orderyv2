# Decisions

Choices made where the specification ([`CLAUDE.md`](./CLAUDE.md)) left room, or where reality forced a deviation.
This page is the consolidated view, by theme. The full records, with the reasoning and the edge cases, stay in
[`docs/decisions/`](./docs/decisions) (one file per area); what each area exposes to the others is in
[`docs/contracts/`](./docs/contracts).

**Contents** — [Deviations from the spec](#deviations-and-limits-to-know-first) ·
[Platform](#1-platform-and-tooling) · [Data](#2-data-and-domain-rules) · [API and security](#3-api-auth-and-security) ·
[Discovery](#4-discovery-search-and-public-web) · [Menu and dashboard](#5-menu-and-dashboard) ·
[Ordering and payments](#6-ordering-and-payments) · [Reviews](#7-reviews-and-moderation) ·
[Physical menu](#8-physical-menu-and-swap-guide) · [Boosts, banners, plans](#9-boosts-banners-plans) ·
[Admin](#10-admin) · [Mobile](#11-mobile-app) · [Deployment](#12-deployment) · [Detailed records](#detailed-records)

## Deviations and limits to know first

| Spec                                 | What was built                                                                                 | Why                                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| PostGIS if simple (§2)               | `lat` / `lng` columns + Haversine in SQL                                                       | the spec's own fallback; plain `postgres:16` everywhere ([db](./docs/decisions/db.md))                                |
| Phone OTP (§2)                       | provider interface with the `console` driver only                                              | no SMS gateway in v1: phone sign-in needs one before production                                                       |
| Price slot `DD,MMM` (§8.2)           | default slot width gets one spare dinar digit in the wizard ("headroom", can be turned off)    | a 9,500 drink going to 10,000 no longer needs a reprint ([physical menu](./docs/decisions/physical_menu.md))          |
| Cash on delivery → `paid` (§8.3)     | the order is `paid` (shown as "Confirmed") at once, its `Payment` stays pending until delivery | production has to start before the cash arrives                                                                       |
| Refunds                              | recorded in Tawla, money returned by hand                                                      | Konnect has no refund API                                                                                             |
| SSE across instances (§2)            | in-process event bus + safety poll while the stream is open + 5 s polling fallback             | works on one server and on serverless; plug a shared bus into `setEventBus()` to scale out ([web core](./docs/decisions/web-core.md)) |
| Mobile maps on Android (§2)          | OSM tiles inside the Google Maps SDK view, which needs a free key                              | `react-native-maps` crashes without one; builds without a key show lists ([mobile](./docs/decisions/mobile.md))       |
| Invoices                             | no VAT line                                                                                    | the platform has no tax configuration ([growth](./docs/decisions/growth.md))                                          |
| Guest "order ready" alert on the web | replayed when the page is visible again                                                        | no Web Push for guests in v1 ([ordering](./docs/decisions/ordering.md))                                               |

## 1. Platform and tooling

- **Turborepo with a `pnpm -r` fallback** (`scripts/task.mjs`): `turbo.exe` cannot start on Windows without the Visual
  C++ runtime; the commands are the same either way.
- **`node-linker=hoisted`**: Expo / Metro needs a flat `node_modules`.
- **Packages are consumed as TypeScript source**, with no build step (`transpilePackages` in Next, Metro, Vitest).
- **One `.env` at the repository root**, loaded by every tool; variables already in the environment win.
- **Docker is optional in development**: `pnpm db:local` runs real PostgreSQL 16 binaries from npm.
- **Prisma 7** with the `pg` adapter: no query-engine binary; the client is generated on `postinstall`.
- **Each test suite owns a database** (`tawla_test`, `tawla_web_test`, `tawla_e2e`); none touches the dev data.

## 2. Data and domain rules

- **Money is `Int` millimes** everywhere. Percentages become basis points before touching money and round half away
  from zero. `parseTND` reads `,` and `.` as the decimal separator; amounts are never grouped by thousands.
- **Time**: business logic reads a mockable clock; local dates are `Africa/Tunis`. Precedence per day: special day →
  Ramadan schedule (inside the admin's dates) → weekly hours. A range closing at or before its opening ends the next day.
- **Closed lifecycles are Postgres enums, catalogs are validated strings** (types, amenities, tags…).
- **Accent-free search columns** (`searchText`) are maintained by the writers instead of the `unaccent` extension.
- **Price level** is the median of the section medians: < 6, < 14, < 28 DT, else 4; the owner can override it.
- **Catalog labels live in constants, not in the i18n files**, so web, mobile, PDF and seed share one source. A test
  enforces identical i18n keys and placeholders in fr, ar and en.
- **The seed is deterministic and truncates first**; it refuses `NODE_ENV=production` without `SEED_ALLOW_PRODUCTION=1`.

## 3. API, auth and security

- **One `route()` wrapper** does CSRF, session, auth mode, rate limit, zod validation, error envelope, logging and
  OpenAPI metadata. Permissions on the resource stay explicit in the handler.
- **Strangers get 404, members without the right get 403**, so ids cannot be probed.
- **CSRF is an Origin check** on cookie sessions; bearer requests are exempt.
- **Production fails closed**: the server refuses to start with dev secrets or mock payments; `/dev/*` and the mockable
  clock exist only in development and under `E2E=1`.
- **Client IP from trusted sources only** (`CLIENT_IP_HEADER`, else `X-Forwarded-For` counted from the right).
- **Owners are ordinary users who own a `Business`**; owner and staff roles are scoped, deny by default. Managers cannot
  pay, buy or delete venues; waiters can read the Swap Guide but not confirm it.
- **Better Auth's admin endpoints are disabled**; admin actions go through our audited routes.

## 4. Discovery, search and public web

- **SQL selects candidates, shared pure functions rank them**: 40 % relevance, 25 % distance (half-life 3 km), 25 %
  Bayesian rating, 10 % menu freshness. At most 2 `top_search` boosts are pinned, only when they match.
- **Every query word must match** the venue or one single dish; cards show the matching dishes with prices.
- **Locale in a cookie, no prefixed routing**, except the SEO listings and the hreflang venue pages.
- **Explore keeps its state in the URL**; filtered URLs are `noindex`, the listing pages are the indexable entries.
- **Location is opt-in and rounded to about 1 km** before it leaves the device, never stored.
- **`/account/delete` is the public account-deletion URL** (Google Play): readable signed out, deletes through
  `DELETE /api/v1/me` when signed in. Its fallback address is `SUPPORT_EMAIL = support@ordery.app`: no support
  address existed under the new name (the legal pages still say `legal@tawla.tn`), so that mailbox must exist.

## 5. Menu and dashboard

- **Onboarding resumes from what exists**, not from a stored wizard state.
- **Closing after midnight is derived** from the times and shown as a badge, not asked with a checkbox.
- **Inline prices save on blur**; a change that affects a printed menu shows a link to its Swap Guide at once.
- **French is the required language** of names; Arabic and English are optional.
- **AI import and translation appear only with an API key**, and the owner reviews the result before it is saved.

## 6. Ordering and payments

- **Konnect orders reach the board once paid**; checkouts abandoned for an hour are cancelled by the daily job and
  never counted in analytics.
- **Payments settle through one guarded update**, so webhook retries cannot fulfil twice. The mock uses the real
  webhook route, with a signature.
- **The server recomputes every price**; an idempotency key and a per-venue lock prevent duplicates.
- **An unavailable line is struck, not deleted**; on a paid order the amount owed back is recorded.
- **Order lines freeze their names in every language.** "Order again" re-validates against today's menu and shows what
  changed.

## 7. Reviews and moderation

- **Profanity and bursts flag a review, they do not refuse it**; three distinct reports send it back to moderation.
- **Aggregates are recomputed inside the transaction** from visible reviews. Deleting an account anonymises its reviews.

## 8. Physical menu and Swap Guide

- **A tiles string includes the comma** (`_4,500`) and positions count it, so "tile 3" is what the owner sees.
- **`PhysicalMenuSlot` is the truth**; the out-of-sync count on the order is a cache.
- **The proof freezes the content.** Later price edits are folded in at approval; layout edits need a new proof.
- **Content must fit one sheet**; the tile size never changes with the paper size, so refill kits always match.
- **Removed tiles go back to the spare box** before new ones are counted. An overflowing price stays out of sync until a
  reprint ("slot too small").
- **Print files are vector, 3 mm bleed, crop marks, bundled OFL fonts** — react-pdf cannot write a `TrimBox`, so the
  size is also printed under the sheet and given in the partner JSON.

## 9. Boosts, banners, plans

- **State is computed from the dates**, so a boost stops on time whether or not the daily job ran.
- **The cap applies to what is shown together** over the whole period; an unpaid booking holds its slot 30 minutes.
- **Banners are paid after approval** and must be active to be shown.
- **Upgrades are immediate and prorated; downgrades wait for the period end** and are refused while usage exceeds the
  target plan. Past-due accounts keep their features for 7 days.

## 10. Admin

- **Impersonation is a read-only page**, with no owner session: nothing can be done "as the owner".
- **Suspending, refunding and banning need a reason** and are written to the audit log.
- **Codes are fixed, labels are editable** (types, amenities, governorates); neighborhoods are fully editable.

## 11. Mobile app

- **Typed client by hand over the shared zod types**, with the token in SecureStore and no cookies.
- **Dine-in needs a table QR scanned less than 4 hours ago**; otherwise pickup, or a read-only menu.
- **Visited venues and menus stay available offline** for 7 days (React Query persistence).
- **Permissions are asked when they explain themselves** (push after an order, camera on the scan tab).

## 12. Deployment

- **One Docker image for web and migrations.** Next's standalone output plus the Prisma CLI in `/migrate`, so the same
  image can run `prisma migrate deploy` before it serves (compose job, Fly release command).
- **Every release also bootstraps the reference data** (plans, prices, catalog, print templates): the app cannot create a
  business without them. Only empty tables are filled, so admin edits are never undone.
- **MinIO comes from Chainguard's image**: the project withdrew its own from Docker Hub and Quay. R2 or any S3 service
  replaces it without code changes.
- **An image belongs to one domain**: Next inlines `NEXT_PUBLIC_*` and the allowed image hosts at build time.
- **`output: 'standalone'` is opt-in** (`NEXT_OUTPUT=standalone`, set by the Dockerfile): its symlinks fail on Windows
  without admin rights, and Vercel does not need it.
- **Debian slim, not Alpine**: glibc builds of `sharp` and of the Prisma schema engine, no musl surprises.
- **Images are served from the site's own domain** (`/media/*` → MinIO) on a VPS: one DNS record and one certificate.
  Objects are readable by key but the bucket cannot be listed.
- **Vercel previews never migrate**; production builds do (`scripts/vercel-build.mjs`).

## Detailed records

| Area                              | Decisions                                             | Contract                                                               |
| --------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| Repo root and `packages/shared`   | [shared.md](./docs/decisions/shared.md)               | [root](./docs/contracts/root.md), [shared](./docs/contracts/shared.md) |
| `packages/db`                     | [db.md](./docs/decisions/db.md)                       | [db](./docs/contracts/db.md)                                           |
| `packages/pdf`                    | [pdf.md](./docs/decisions/pdf.md)                     | [pdf](./docs/contracts/pdf.md)                                         |
| Web core and `packages/ui`        | [web-core.md](./docs/decisions/web-core.md)           | [web-core](./docs/contracts/web-core.md)                               |
| Public and customer API           | [public_api.md](./docs/decisions/public_api.md)       | [public_api](./docs/contracts/public_api.md)                           |
| Business API                      | [biz_api.md](./docs/decisions/biz_api.md)             | [biz_api](./docs/contracts/biz_api.md)                                 |
| Ordering                          | [ordering.md](./docs/decisions/ordering.md)           | [ordering](./docs/contracts/ordering.md)                               |
| Public web                        | [public_web.md](./docs/decisions/public_web.md)       | [public_web](./docs/contracts/public_web.md)                           |
| Dashboard                         | [dashboard.md](./docs/decisions/dashboard.md)         | [dashboard](./docs/contracts/dashboard.md)                             |
| Physical menu shop                | [physical_menu.md](./docs/decisions/physical_menu.md) | [physical_menu](./docs/contracts/physical_menu.md)                     |
| Boosts, banners, plans, analytics | [growth.md](./docs/decisions/growth.md)               | [growth](./docs/contracts/growth.md)                                   |
| Admin back-office                 | [admin.md](./docs/decisions/admin.md)                 | [admin](./docs/contracts/admin.md)                                     |
| Mobile app                        | [mobile.md](./docs/decisions/mobile.md)               | [mobile](./docs/contracts/mobile.md)                                   |

A new decision goes in the file of its area first (and in the contract if others rely on it), then here when it
changes what a newcomer should know.
