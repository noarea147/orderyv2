# Contract — repo root

## Layout

```
apps/web  apps/mobile  packages/db  packages/shared  packages/ui  packages/pdf  docs/  scripts/
```

Workspaces: `apps/*`, `packages/*` (pnpm 9, `node-linker=hoisted` for Expo/Metro). Package names: `@ordery/web`,
`@ordery/mobile`, `@ordery/db`, `@ordery/shared`, `@ordery/ui`, `@ordery/pdf`.

## Root scripts (`package.json`)

| Script                                       | What it runs                                                      |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm dev`                                   | `dev` in every workspace (web on :3000 + Expo)                    |
| `pnpm build` / `lint` / `typecheck` / `test` | the same-named script in every workspace that defines it          |
| `pnpm run ci`                                | `pnpm lint && pnpm typecheck && pnpm test`                        |
| `pnpm e2e`                                   | `pnpm --filter @ordery/web e2e` (Playwright)                       |
| `pnpm db:bootstrap [--admin <email>]`        | reference data of a real platform (no demo data), see db.md       |
| `pnpm db:local`                              | `pnpm --filter @ordery/db db:local` (embedded Postgres, port 5432) |
| `pnpm db:migrate` / `db:seed` / `db:reset`   | `pnpm --filter @ordery/db <same>`                                  |
| `pnpm format` / `format:check`               | Prettier                                                          |

**Smoke crawl** (whole-system check against a running server, after `pnpm db:seed`):
`NEXT_DIST_DIR=.next-smoke pnpm --filter @ordery/web build`, then `pnpm --filter @ordery/web start` (same env), then
`node apps/web/scripts/smoke-crawl.mjs` (`SMOKE_BASE_URL`, `SMOKE_ROLES`, `SMOKE_VERBOSE=1`). It signs in every
seeded role, GETs every page route (fr + `ordery_locale=ar`) and every GET operation of `/api/v1/openapi.json`, and
exits 1 on 5xx, error overlays / "Application error", missing `dir="rtl"`, soft or unexpected 404s and RBAC
surprises (non-admins on `/admin` must get a real 404). ≈ 1 450 checks in ≈ 45 s.

`pnpm dev` on Windows: the fallback runs `pnpm -r --parallel run dev` → Next on :3000 (`WEB_PORT` overrides it for `next dev`/`next start`) and `expo start` (Metro on
:8081) side by side; stop it with Ctrl+C (or `taskkill /T /F /PID <pid>` when started detached).

`dev|build|lint|typecheck|test` go through `scripts/task.mjs <task>`: it runs `turbo run <task>` and falls back to
`pnpm -r run <task>` when the turbo binary cannot start (see decisions). Force the fallback with `ORDERY_NO_TURBO=1`.

**Each workspace must define** the scripts it supports among: `dev`, `build`, `lint`, `typecheck`, `test`
(missing ones are skipped). `@ordery/web` must define `e2e`; `@ordery/db` must define `db:local`, `db:migrate`,
`db:seed`, `db:reset`.

## Shared config

- `tsconfig.base.json` — strict, `noUncheckedIndexedAccess`, `moduleResolution: bundler`, `noEmit`. Extend it:
  `{ "extends": "../../tsconfig.base.json" }` and add `lib`/`jsx`/`types` as needed.
- `eslint.config.mjs` — flat config (`@eslint/js` + `typescript-eslint` recommended + `eslint-config-prettier`).
  ESLint 9 finds it from any workspace automatically; to extend:
  `import base from '../../eslint.config.mjs'; export default [...base, { /* overrides */ }];`
  `no-explicit-any` is an **error** in `packages/shared`, `packages/pdf`, `packages/db/src`.
- `prettier.config.mjs` — single quotes, semicolons, trailing commas, width 100.
- `turbo.json` — tasks `build` (outputs `.next/**`, `dist/**`), `dev` (persistent), `lint`, `typecheck`, `test`, `e2e`;
  `envMode: loose` (tasks see the whole environment).

## Environment (`.env.example`, copied to `.env` for dev)

`NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `EXPO_PUBLIC_API_URL`, `LOG_LEVEL`, `DATABASE_URL`
(`postgresql://ordery:ordery@localhost:5432/ordery?schema=public`), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OTP_DRIVER=console`, `STORAGE_DRIVER=local|s3`, `STORAGE_LOCAL_DIR`,
`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`,
`S3_PUBLIC_URL`, `PAYMENT_MOCK=true`, `KONNECT_API_URL`, `KONNECT_API_KEY`, `KONNECT_WALLET_ID`,
`KONNECT_WEBHOOK_SECRET`, `EMAIL_DRIVER=console|smtp|resend`, `EMAIL_FROM`, `RESEND_API_KEY`, `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, `EXPO_ACCESS_TOKEN`, `PUSH_DRIVER=console|expo`,
`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `RATE_LIMIT_DRIVER=memory|postgres|upstash`, `UPSTASH_REDIS_REST_URL`,
`UPSTASH_REDIS_REST_TOKEN`, `EXPO_PUBLIC_APP_SCHEME`, `NEXT_PUBLIC_IOS_APP_URL`, `NEXT_PUBLIC_ANDROID_APP_URL`,
`CRON_SECRET`, `ALLOW_TIME_MOCK`, `GOOGLE_MAPS_ANDROID_API_KEY`.

The `.env` lives at the repo root; workspaces must load it from there (e.g. `dotenv -e ../../.env`).
Add new variables to `.env.example` (and note them in your contract).

## Deployment files

`apps/web/Dockerfile` (context = repo root; targets `runner`, `tools`), `.dockerignore`, `docker-compose.prod.yml` +
`.env.production.example` + `deploy/` (Caddyfile, `minio-init.sh`, `release.sh` = migrate + bootstrap, shipped in the image as
`/migrate/release.sh`), `fly.toml`, `apps/web/vercel.json` + `scripts/vercel-build.mjs`, `.github/workflows/ci.yml`.
A new workspace package must be added to the `manifests` stage of the Dockerfile. How to use them: README, "Deploy".

## docker-compose

Host ports overridable by env (`POSTGRES_PORT`, `MINIO_PORT`, `MINIO_CONSOLE_PORT`, `MAILPIT_SMTP_PORT`, `MAILPIT_UI_PORT`); every service has a healthcheck.
`postgres:16-alpine` (5432, ordery/ordery/ordery), `minio` (Chainguard image; 9000 API, 9001 console, root `ordery` / `ordery-secret`) with a
one-shot `minio-init` that creates the public-read bucket `ordery`, `mailpit` (SMTP 1025, UI 8025).
