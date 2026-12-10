# Decisions

Choices made where the specification ([`CLAUDE.md`](./CLAUDE.md)) left room, recorded per area. The
detailed records live in [`docs/decisions/`](./docs/decisions); what each area exposes to the
others is in [`docs/contracts/`](./docs/contracts).

| Area | Decisions | Highlights |
| --- | --- | --- |
| Repo root & `packages/shared` | [shared.md](./docs/decisions/shared.md) | pnpm + Turborepo (with a `pnpm -r` fallback), money as integer millimes, Africa/Tunis opening-hours engine, ranking, RBAC `can()`, i18n parity |
| `packages/db` | [db.md](./docs/decisions/db.md) | Prisma 7 + `pg` adapter, lat/lng + Haversine (no PostGIS), embedded PostgreSQL fallback, deterministic seed |
| `packages/pdf` | [pdf.md](./docs/decisions/pdf.md) | `@react-pdf/renderer`, 3 mm bleed + crop marks, tile sheet, bundled Arabic-capable fonts |
| Web core (`apps/web`, `@tawla/ui`) | [web-core.md](./docs/decisions/web-core.md) | one `route()` wrapper, CSRF by Origin, locale cookie, mockable clock, production fail-closed config, trusted client IP, daily jobs scheduling |
| Public + customer API | [public_api.md](./docs/decisions/public_api.md) | search and recommended ranking, home feed, reviews and moderation rules |
| Business API | [biz_api.md](./docs/decisions/biz_api.md) | menu editor endpoints, price-change log, plan limits, imports, translatable option groups |
| Ordering | [ordering.md](./docs/decisions/ordering.md) | order board + SSE, Konnect orders on the board once paid, abandoned checkouts, partial refunds |
| Public web | [public_web.md](./docs/decisions/public_web.md) | SSR venue pages + JSON-LD, SEO listings, QR web menu |
| Dashboard UI | [dashboard.md](./docs/decisions/dashboard.md) | onboarding wizard, menu editor UX, calendar |
| Physical menu shop | [physical_menu.md](./docs/decisions/physical_menu.md) | digit slots and kit, proofs, Swap Guide, fulfilment export |
| Growth | [growth.md](./docs/decisions/growth.md) | boosts and caps, banners, plans and billing |
| Admin | [admin.md](./docs/decisions/admin.md) | back-office, moderation, revenue by purpose, audit log |
| Mobile | [mobile.md](./docs/decisions/mobile.md) | Expo Router app, offline cache, RTL, deep links |

When you make a new decision, add it to the matching file above (and to the area's contract if
it changes what others can rely on).
