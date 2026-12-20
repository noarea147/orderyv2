# Ordery (طاولة)

A platform for **cafés and restaurants in Tunisia**, in French, Arabic (RTL) and English:

- **Business dashboard** — digital menu, prices, hours and Ramadan schedules, events, tables and QR codes, a live order
  board, reviews, analytics, boosts, plans and staff.
- **Customer app** (iOS + Android) — discover places nearby, search dishes, scan a table QR code, order, follow, review.
- **QR web menu and public site** — the same menus with no app to install, server-rendered for search engines.
- **Physical menu shop** — a printed menu whose prices are **swappable digit tiles**. When a price changes in the
  dashboard, the **Swap Guide** tells the owner exactly which tiles to change on which slot.
- **Admin back-office** — moderation, verification, printing queue, ads, plans, content.

Specification: [`CLAUDE.md`](./CLAUDE.md) · Decisions: [`DECISIONS.md`](./DECISIONS.md) · What each area exposes:
[`docs/contracts/`](./docs/contracts)

**Contents** — [Setup](#setup) · [Seed accounts](#seed-accounts) · [Demo tour](#a-10-minute-demo) ·
[Architecture](#architecture) · [Environment](#environment-variables) · [Scripts](#scripts) · [Testing](#testing) ·
[Troubleshooting](#troubleshooting) · [Daily jobs](#daily-jobs) · [Deploy](#deploy)

---

## Setup

You need **Node ≥ 20.11** (22 recommended), **pnpm 9** (`npm i -g pnpm@9`) and, for the first option, Docker.

**With Docker**

```bash
docker compose up -d && pnpm i && pnpm db:migrate && pnpm db:seed && pnpm dev
```

Compose starts PostgreSQL 16 (5432), MinIO (9000, console 9001) and Mailpit (SMTP 1025, inbox
<http://localhost:8025>).

**Without Docker** (Windows included) — PostgreSQL 16 runs from an npm package, with its data in `./.pgdata`:

```bash
pnpm i
pnpm --filter @ordery/db db:local:start     # in the background; `pnpm db:local` keeps it in the foreground
pnpm db:migrate
pnpm db:seed
pnpm dev
```

`pnpm dev` starts the web app on <http://localhost:3000> and Expo (Metro on 8081; press `a`, `i`, or scan the code). Port 3000 taken? `WEB_PORT=3500 pnpm dev` moves the web app (Expo keeps 8081).
No `.env` is needed: the defaults are the development values. To change one, `cp .env.example .env` and edit it.

By default images are written to `./storage` and emails are shown at [`/dev/mailbox`](http://localhost:3000/dev/mailbox).
To use MinIO and Mailpit from the compose file instead, set `STORAGE_DRIVER=s3` and `EMAIL_DRIVER=smtp`.

| Useful in development | |
| --- | --- |
| `/dev/mailbox` | emails sent, and the codes of phone sign-in |
| `/dev/konnect/<ref>` | simulated Konnect payment page (opens by itself when you pay) |
| `/api/v1/openapi.json` | API description |
| `/api/health` | server and database status |

## Seed accounts

`pnpm db:seed` **empties every table**, then loads the demo data. These accounts are for development only.

| Role | Email | Password | What to look at |
| --- | --- | --- | --- |
| Admin | `admin@ordery.local` | `Admin1234!` | `/admin` |
| Owner, premium | `owner1@ordery.local` | `Owner1234!` | Groupe Jasmin: 26 venues, including the demo venue |
| Owner, pro | `owner2@ordery.local` | `Owner1234!` | Sahel Coffee Co.: 3 venues in Sousse |
| Owner, free | `owner3@ordery.local` | `Owner1234!` | Café El Fell: 1 venue, plan limits, no ordering |
| Staff, manager | `manager@ordery.local` | `Staff1234!` | demo venue: everything but billing |
| Staff, waiter | `waiter@ordery.local` | `Staff1234!` | demo venue and Khezama Coffee House: order board |
| Staff, editor | `editor@ordery.local` | `Staff1234!` | demo venue and L'Atelier Torréfié: menu and events |
| Customer | `customer1@ordery.local` | `Customer1234!` | French; has an order ready at the demo venue |
| Customer | `customer2@ordery.local` | `Customer1234!` | French |
| Customer | `customer3@ordery.local` | `Customer1234!` | Arabic |
| Customer | `customer4@ordery.local` | `Customer1234!` | English |
| Customer | `customer5@ordery.local` | `Customer1234!` | French |

Addresses that never change:

| | |
| --- | --- |
| Demo venue — **Café Jasmin du Lac** (Lac 1, premium) | `/v/cafe-jasmin-du-lac` |
| Its tables **T1** and **T2** (Terrasse) | `/q/seedtable00000000000T1`, `/q/seedtable00000000000T2` |
| Its general QR code, no table | `/q/seedvenue0000000000001` |
| Pro venue, Sousse | `/v/khezama-coffee-house` |
| Free venue and its table T1 (menu only, "Powered by Ordery") | `/v/cafe-el-fell`, `/q/seedfree000000000000T1` |
| Wall board out of sync by 3 prices | `/dashboard/physical-menu/seed_physical_order_1` |
| Table stands in production | `/admin/physical-orders/seed_physical_order_2` |
| Pending waiter invitation (`nouveau.serveur@ordery.local`) | `/invite/seedinvite000000000001` |

## A 10-minute demo

Use a normal window for the owner and a private window (or a phone) for the guest. The site opens in French; the
language switcher is in the header.

1. **Order from a table (guest, 2 min).** Open `/q/seedtable00000000000T1`: the banner says table T1, Terrasse. Add a
   cappuccino with oat milk and a chocolate-hazelnut crêpe with banana, choose cash at the counter, enter a name and a phone
   number, and send the order. Keep the page open. Orders are only taken while the venue is open (from 07:00).
2. **Live board (staff, 2 min).** Sign in as `waiter@ordery.local` and open `/dashboard/orders` on Café Jasmin du Lac. The
   order is in Pending. Accept it and move it to Ready: the guest's page follows without a reload.
3. **Swap Guide (owner, 2 min).** Sign in as `owner1@ordery.local`, choose Café Jasmin du Lac, and open
   `/dashboard/physical-menu`: the wall board is out of sync by 3 prices. Its Swap Guide shows the tiles to take
   off and put on (citronnade 4,500 → 5,000, thé aux pignons 5,000 → 5,500, mojito 9,500 → 10,500). Change another
   price in `/dashboard/menu` and it joins the list; "I updated the physical menu" clears it.
4. **Order a printed menu (owner, optional).** `/dashboard/physical-menu/new`: template, content, style, digit kit, then the proof — a
   print-ready PDF with empty tile frames and the sheet of digit tiles.
5. **Buy a boost (owner, 2 min).** Sign in as `owner2@ordery.local` (Khezama Coffee House), open `/dashboard/boosts`, keep
   "Featured on the home page", choose 7 days and pay on the simulated Konnect page. On the home page, with Sousse Khezama as the
   area, the venue is in "Featured", labelled **Sponsorisé**. (Premium owners get their first one each month for free, without
   payment.)
6. **Back-office (admin, 2 min).** Sign in as `admin@ordery.local`: `/admin` for the numbers, `/admin/physical-orders` to
   download the partner ZIP and move an order to shipped, `/admin/moderation` for two reported reviews.

## Architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    app["apps/mobile<br/>Expo · customers"]
    browser["Browser<br/>site · QR menu · dashboard · admin"]
  end
  subgraph web ["apps/web · Next.js 15"]
    pages["Pages (SSR)"]
    api["REST /api/v1 · SSE"]
    cron["/api/cron/daily"]
  end
  subgraph packages [packages]
    shared["shared<br/>zod · money · time · ranking<br/>digit kit · RBAC · i18n"]
    db["db<br/>Prisma · migrations · seed"]
    pdf["pdf<br/>menus · tiles · QR sheets"]
    ui["ui<br/>components · tokens"]
  end
  pg[("PostgreSQL 16")]
  s3[("S3 / R2 / MinIO<br/>or ./storage")]
  ext["Konnect · Resend / SMTP<br/>Expo Push · Claude API"]

  app -- bearer token --> api
  browser -- cookie --> pages
  browser -- cookie --> api
  pages --> db
  api --> db
  cron --> db
  api --> pdf
  pages --> ui
  db --> pg
  api --> s3
  api --> ext
  app -.-> shared
  web -.-> shared
  pdf -.-> shared
  db -.-> shared
```

| Workspace | Role |
| --- | --- |
| [`apps/web`](./apps/web/README.md) | public site, QR menu, dashboard, admin, API, daily jobs |
| [`apps/mobile`](./apps/mobile/README.md) | customer app |
| [`packages/shared`](./packages/shared/README.md) | domain rules and validation shared by everything, i18n |
| [`packages/db`](./packages/db/README.md) | Prisma schema, migrations, seed, embedded PostgreSQL |
| [`packages/pdf`](./packages/pdf/README.md) | print-ready PDFs |
| [`packages/ui`](./packages/ui/README.md) | web components and design tokens |

Rules that hold everywhere:

- **Money is an integer number of millimes** (`4500` = 4,500 DT), never a float.
- **Business logic reads the clock through `now()` / `ctx.now`** (mockable) and reasons in `Africa/Tunis`; the
  database stores UTC.
- **Every API handler goes through `route()`**: validation, session, permissions, CSRF, rate limits, error format.
- **Payments have one interface** (`CashProvider`, `KonnectProvider`) for orders, boosts, plans, banners and prints.
- **Text shown to people lives in `packages/shared/i18n/{fr,ar,en}.json`**; a test keeps the three files in step.

## Environment variables

One `.env` at the root serves every workspace; variables already in the environment win. "Production" says whether a
real deployment must set it. Comments and defaults are in [`.env.example`](./.env.example).

| Variable | Purpose | Production |
| --- | --- | --- |
| **App** | | |
| `NODE_ENV` | set by the commands themselves | — |
| `NEXT_PUBLIC_APP_URL` | public address of the site: QR codes, emails, SEO, links (**build time too**) | **required** |
| `LOG_LEVEL` | `debug`, `info`, `warn`… | optional |
| `TRUSTED_ORIGINS` | extra origins allowed to write with cookies, comma-separated | optional |
| **Database** | | |
| `DATABASE_URL` | PostgreSQL 16 connection string | **required** |
| `DIRECT_DATABASE_URL` | connection for the migrations of a Vercel build, when `DATABASE_URL` is pooled | on Vercel |
| `DATABASE_POOL_MAX` | connections per process (10) | optional |
| `PRISMA_LOG_QUERIES` | `1` logs SQL | optional |
| `ORDERY_PGDATA`, `ORDERY_VCRUNTIME_DIR` | embedded PostgreSQL: data folder, Visual C++ DLLs | dev only |
| **Sign-in** | | |
| `BETTER_AUTH_SECRET` | signs sessions, at least 32 random characters | **required** |
| `BETTER_AUTH_URL` | same as `NEXT_PUBLIC_APP_URL` | **required** |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Website Google sign-in | optional |
| `GOOGLE_ANDROID_CLIENT_ID` | Additional Google ID-token audience for the Android app | optional |
| `OTP_DRIVER` | `console` is the only driver: no SMS gateway yet | — |
| **Files** | | |
| `STORAGE_DRIVER` | `local`, `s3` or `blob` (Vercel Blob) | `blob` or `s3` on Vercel, `s3` on Fly |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token, added by Vercel when a Blob store is connected | with `blob` |
| `BLOB_PUBLIC_URL` | public base of the store; read from the token when empty | optional |
| `STORAGE_LOCAL_DIR` | folder of the `local` driver | with `local` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | bucket (R2, S3, MinIO) | with `s3` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | its credentials | with `s3` |
| `S3_FORCE_PATH_STYLE` | `true` for MinIO and R2 | with `s3` |
| `S3_PUBLIC_URL` | public address of the objects (**build time too**: allowed image host) | with `s3` |
| **Payments** | | |
| `PAYMENT_MOCK` | `true` simulates Konnect; refused in production | must be `false` |
| `KONNECT_API_URL`, `KONNECT_API_KEY`, `KONNECT_WALLET_ID` | Konnect account | for online payment |
| `KONNECT_WEBHOOK_SECRET` | signs the simulated webhook; the dev value is refused | empty or random |
| `INVOICE_ISSUER` | invoice header: `name \| address \| tax id` | recommended |
| **Email and push** | | |
| `EMAIL_DRIVER` | `console`, `smtp` or `resend` | `smtp` or `resend` |
| `EMAIL_FROM` | sender | **required** |
| `RESEND_API_KEY` | | with `resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | | with `smtp` |
| `PUSH_DRIVER` | `console` or `expo` | `expo` |
| `EXPO_ACCESS_TOKEN` | if enhanced push security is on | optional |
| **AI** | | |
| `ANTHROPIC_API_KEY` | menu import from a photo and translation, hidden when empty | optional |
| `ANTHROPIC_MODEL` | replaces the default model | optional |
| **Limits and jobs** | | |
| `RATE_LIMIT_DRIVER` | `memory`, `postgres` or `upstash` | `postgres` or `upstash` with several instances |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | | with `upstash` |
| `CLIENT_IP_HEADER` | header set by your edge that holds the client IP | on Fly, Cloudflare |
| `TRUSTED_PROXY_HOPS` | else, how many of your proxies add to `X-Forwarded-For` (1) | optional |
| `CRON_SECRET` | protects `/api/cron/daily` | **required** |
| `IN_PROCESS_CRON` | `1` runs the daily jobs inside the web process | one server, no cron |
| `ORDERY_PDF_FONTS_DIR` | fonts folder, if a deployment moves it | set by the Docker image |
| **Mobile** (read when the app is built) | | |
| `EXPO_PUBLIC_API_URL` | address of the API; a LAN address for a real phone | **required** |
| `EXPO_PUBLIC_APP_URL` | address of the site in links and universal links | **required** |
| `EXPO_PUBLIC_APP_SCHEME` | deep-link scheme (`ordery`) | optional |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Google server OAuth client used to obtain ID tokens in the Android app | required for native Google sign-in |
| `EAS_PROJECT_ID` | push tokens on real builds | **required** for push |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Android maps; lists are shown without it | recommended |
| `NEXT_PUBLIC_IOS_APP_URL`, `NEXT_PUBLIC_ANDROID_APP_URL` | store pages linked by the site (**build time**) | once published |
| `IOS_TEAM_ID`, `ANDROID_SHA256_CERT` | identities for universal links, read by the web server | for universal links |
| **Tests** | | |
| `ALLOW_TIME_MOCK` | lets `x-ordery-now` set the time outside production | ignored |
| `E2E`, `RATE_LIMIT_DISABLED` | set by Playwright: dev pages and mockable clock, no rate limits | never |

**The server refuses to start in production** when `BETTER_AUTH_SECRET` is missing, short or the dev value, when
`PAYMENT_MOCK` is on, or when `KONNECT_WEBHOOK_SECRET` or `CRON_SECRET` keeps its dev value. Never expose the Node server
without a proxy in front: the client IP of the rate limits comes from the proxy's header.

## Scripts

| Command (at the root) | |
| --- | --- |
| `pnpm dev` | web on 3000 + Expo |
| `pnpm build` | production build of the web app |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | in every workspace; `pnpm run ci` chains the three |
| `pnpm e2e` | Playwright |
| `pnpm db:local` | embedded PostgreSQL in the foreground (`--filter @ordery/db db:local:start`, `:stop`, `:status` for the background) |
| `pnpm db:migrate` | apply the migrations |
| `pnpm db:seed` | empty the database and load the demo data |
| `pnpm db:bootstrap` | first data of a real platform (plans, prices, templates), `--admin <email>` |
| `pnpm db:reset` | drop, migrate and seed |
| `pnpm format` | Prettier |

## Testing

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @ordery/web e2e:install     # once: Chromium
pnpm e2e                                 # builds the app, then runs the browser tests on port 3000
```

- **Unit and integration** (Vitest): shared rules, PDFs, schema and seed, the API against a real database. Each suite creates
  its own database (`ordery_test`, `ordery_web_test`); your data is not touched.
- **Web e2e** (Playwright): its own database `ordery_e2e`. `E2E_PORT=3100 pnpm e2e` uses another port; the other
  switches are at the top of [`playwright.config.ts`](./apps/web/playwright.config.ts).
- **Mobile** (Jest + React Native Testing Library): `pnpm --filter @ordery/mobile test`. There is no device test
  suite; check a build by hand before a release.
- **Smoke crawl** of every page and GET endpoint as every role, against a running server:
  `node apps/web/scripts/smoke-crawl.mjs` ([how](./docs/contracts/root.md)).

[`ci.yml`](./.github/workflows/ci.yml) runs all of it on every push to `main` and every pull request, plus a build of the
Docker image.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **Windows**: exit code `0xC0000135`, `vcruntime140.dll` missing, PostgreSQL or Jest does not start | Install the [Visual C++ runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe). Without admin rights, put `vcruntime140.dll`, `vcruntime140_1.dll` and `msvcp140.dll` (x64) in `.tools/vcruntime/` |
| **Windows**: "turbo is not usable on this machine" | Same cause, harmless: the task runs through `pnpm -r` |
| **Port 3000 is taken** | `NEXT_PUBLIC_APP_URL=http://localhost:3100 BETTER_AUTH_URL=http://localhost:3100 pnpm --filter @ordery/web exec node scripts/run.mjs next dev --port 3100`. The addresses must match the port, or sign-in is refused |
| **Port 5432 is taken** | Another PostgreSQL is running. Stop it, or map the compose service to another port and change `DATABASE_URL` |
| `docker compose up` after `pnpm db:local` (or the reverse) | Both want 5432: `pnpm --filter @ordery/db db:local:stop` first. Their data is separate, so migrate and seed again |
| The phone cannot reach the API | `localhost` is the phone itself: set `EXPO_PUBLIC_API_URL=http://<your LAN IP>:3000`, restart Expo, and allow Node in the firewall |
| Type errors about the Prisma client after a pull | `pnpm --filter @ordery/db generate`, then `pnpm db:migrate` |
| `pnpm ci` says "not implemented" | pnpm reserves that name: `pnpm run ci` |
| Git Bash turns `/migrate/…` into `C:/Program Files/Git/migrate/…` in a `docker` command | Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell |
| The build fails while fetching fonts | `next/font` downloads Inter and Cairo from Google during `next build`: it needs the network |

## Daily jobs

`/api/cron/daily`, with `Authorization: Bearer $CRON_SECRET`, resets "sold out today", archives past events, cancels
abandoned online checkouts, closes boosts and banners, and renews or downgrades plans. It is safe to run
twice. Run it at 00:05 in Tunis (23:05 UTC), in **one** of these ways:

- **Vercel** — already declared in `apps/web/vercel.json`.
- **One long-running server** — `IN_PROCESS_CRON=1` (the Docker stack and `fly.toml` do this).
- **A crontab** — `5 23 * * * curl -fsS -H "Authorization: Bearer <CRON_SECRET>" https://<domain>/api/cron/daily`

## Deploy

Whatever the target, you need a PostgreSQL 16 database, an S3-compatible bucket, an email sender and a Konnect account.
Migrations alone leave the database without plans, prices or print templates; each target below also runs
`db:bootstrap`, which adds them (and never demo data). See [First admin](#first-admin) for the last step.

### A. Vercel + managed services

1. **Database** — create one on Neon or Supabase (region close to Paris). Keep two connection strings: the pooled one
   for the app and the direct one for migrations.
2. **Images** — simplest: in the Vercel project, Storage → create a **Blob** store and connect it (it adds `BLOB_READ_WRITE_TOKEN`), then `STORAGE_DRIVER=blob`. Or create a Cloudflare R2 bucket, connect a public domain to it (e.g. `media.example.com`), and an API token. Then
   `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_PUBLIC_URL=https://media.example.com`.
3. **Email** — verify your domain on Resend: `EMAIL_DRIVER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`.
4. **Project** — import the repository with **Root Directory `apps/web`**.
   [`apps/web/vercel.json`](./apps/web/vercel.json) already sets the install command, the build command and the cron.
5. **Variables** — everything marked required above, plus `DIRECT_DATABASE_URL` (the direct connection string),
   `RATE_LIMIT_DRIVER=postgres`, `STORAGE_DRIVER=blob` (or `s3`) and `PUSH_DRIVER=expo`. Leave `PAYMENT_MOCK` out.
6. **Deploy.** Production builds migrate and bootstrap the database first; preview builds never touch it, so give them
   their own database.

Functions run in `fra1` (Frankfurt, `regions` in `vercel.json`): keep the database in the same region.
Functions do not share memory, so live order updates rely on the 5-second polling, and streams end at the plan's time
limit (clients reconnect). Prefer B or C if the order board is your main use.

### B. One server with Docker

[`docker-compose.prod.yml`](./docker-compose.prod.yml) runs the web app, PostgreSQL, MinIO and Caddy, which gets the HTTPS
certificate by itself. Plan for 2 GB of memory to run it, 4 GB to build on the server.

```bash
# DNS: an A record for your domain → the server; ports 80 and 443 open
git clone <this repository> ordery && cd ordery
cp .env.production.example .env.production     # fill in the "Required" block
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
curl https://<domain>/api/health
```

- **Update**: `git pull`, then the same `up -d --build`. A one-shot `migrate` container updates the database before the
  new web container starts; if it fails, the web container is not replaced.
- **Images** are served at `https://<domain>/media/…`; MinIO itself is not exposed.
- **Backups**: `docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_dump -U ordery -Fc ordery > ordery.dump`, and a copy of the
  `miniodata` volume.
- **Demo data** on an empty server (it erases the database):
  `docker compose --env-file .env.production -f docker-compose.prod.yml run --rm --build -e SEED_ALLOW_PRODUCTION=1 seed`

The image alone, for another host. `NEXT_PUBLIC_*` and `S3_PUBLIC_URL` are compiled in, so build one per domain:

```bash
docker build -f apps/web/Dockerfile -t ordery-web \
  --build-arg NEXT_PUBLIC_APP_URL=https://example.com --build-arg S3_PUBLIC_URL=https://media.example.com .
docker run --rm -e DATABASE_URL=… ordery-web sh /migrate/release.sh
docker run -d -p 127.0.0.1:3000:3000 --env-file .env.production -e DATABASE_URL=… ordery-web
```

### C. Fly.io

[`fly.toml`](./fly.toml) uses the same image; the release command updates the database. Set your app name and the two
public addresses in it, then:

```bash
fly apps create <app>
fly secrets set DATABASE_URL=… BETTER_AUTH_SECRET=… CRON_SECRET=… KONNECT_API_URL=… KONNECT_API_KEY=… \
  KONNECT_WALLET_ID=… EMAIL_DRIVER=resend EMAIL_FROM=… RESEND_API_KEY=… \
  S3_ENDPOINT=… S3_BUCKET=… S3_ACCESS_KEY_ID=… S3_SECRET_ACCESS_KEY=…
fly deploy
```

Use a direct (not pooled) `DATABASE_URL`. One machine keeps live updates instant; with more, other machines' boards catch up by
polling.

### D. Mobile app with EAS

From `apps/mobile`, with the addresses of your deployment in [`eas.json`](./apps/mobile/eas.json):

```bash
npm i -g eas-cli && eas login && eas init
eas env:create --name EAS_PROJECT_ID --value <id> --environment production
eas env:create --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --environment production
eas build -p android --profile preview          # an APK to try on a phone
eas build -p all --profile production && eas submit -p android && eas submit -p ios
```

| Profile | Output | API |
| --- | --- | --- |
| `development` | internal APK | your LAN address |
| `preview` | internal APK / ad hoc | staging |
| `production` | store builds, version code incremented | production |

**Store submission.** The identifier is `com.ordery.app` on both stores. You need an Apple Developer and a Google Play
account; Google wants the first upload by hand and a service-account key for the next ones. The forms ask for a privacy policy
(`/legal/privacy`), a way to delete the account (Profile → Delete account), a test account, and why the app uses the camera (table
QR codes), location (places nearby, never stored) and calendar (events).

**Universal links** — `https://<domain>/q/…` and `/v/…` open the app:

1. Set `EXPO_PUBLIC_APP_URL` to the production address before building: the app declares that host.
2. On the **web** server, set `IOS_TEAM_ID` (Apple Developer → Membership) and `ANDROID_SHA256_CERT` (Play Console → App
   integrity → app signing key, not the upload key) and restart.
3. Check `https://<domain>/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`: JSON, no redirect (404 until the variables are set).
4. Reinstall the app: both systems read these files at install time.

### First admin

Sign up on the deployed site with your address, then give that account the admin role once:

```bash
# Docker
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate sh /migrate/release.sh --admin you@example.com
# Fly
fly ssh console -C "sh /migrate/release.sh --admin you@example.com"
# Vercel, or any database you can reach from your computer
DATABASE_URL=… pnpm db:bootstrap --admin you@example.com
```

Then review plans and prices in `/admin/plans`, print templates in `/admin/templates`, and neighborhoods and Ramadan dates in
`/admin/content`. Running the command again changes nothing you edited there.

### Before opening to the public

- Phone sign-in has no SMS gateway: the code is only logged. Add a driver or keep to email and Google.
- Test one real Konnect payment and its webhook (`/api/v1/payments/konnect/webhook` must be reachable from outside).
- Confirm the Ramadan dates in `/admin/content`: the seeded ones are approximate.
