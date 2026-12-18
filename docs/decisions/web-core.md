# Decisions — web core (`apps/web`) and `@ordery/ui`

- **Locale in a cookie, no locale-prefixed routing.** `ordery_locale` cookie → `Accept-Language` →
  `fr`. Only the SEO listings use `/<locale>/…`; the middleware passes that locale in a request
  header instead of rewriting, so those pages are ordinary App Router routes.
- **One `route()` wrapper for every API handler.** CSRF, session, auth mode, rate limit, zod
  validation, error envelope, request id, logging and OpenAPI metadata in one place; RBAC on the
  resource stays explicit in the handler (`requireVenueAccess`).
- **Unrelated users get 404, members without the permission get 403** on venue-scoped routes, so
  venue ids cannot be probed. Non-admins get a 404 page on `/admin`.
- **CSRF = Origin check** on cookie-authenticated unsafe requests (no token to thread through the
  UI). Bearer requests are exempt: nothing ambient to abuse.
- **Validation errors are 422**, malformed JSON is 400.
- **OpenAPI by discovery.** `/api/v1/openapi.json` walks `src/app/api/**/route.ts` with webpack's
  `require.context` and reads each handler's metadata; the URL comes from the file path. No
  registry to keep in sync. A schema the generator cannot express is skipped and listed, never a 500.
- **Several copies of zod are installed** (Better Auth brings zod 4, the workspace uses zod 3).
  `ZodError` is detected by shape, and the OpenAPI generator's `.openapi()` method is attached to
  whichever zod copy built a schema.
- **Payments settle through one guarded update** (`pending → paid|failed`), so webhook retries and
  the return-page reconciliation cannot fulfil twice. Fulfilment is a hook registry; a failing hook
  is recorded on the payment and can be retried, the payment itself is never rolled back.
- **Cash payments stay `pending`** until a human confirms them; ordering features must not wait
  for `paid` to accept a cash order.
- **Mock Konnect goes through the real webhook route** with an HMAC signature, so dev and e2e
  exercise the production code path. Real Konnect webhooks are verified by asking the Konnect API.
- **Payment hooks are listed in a manifest file** (`src/server/payments/hooks.ts`) because Next
  loads route modules lazily: a webhook could otherwise run before the feature module registered.
- **SSE bus is in-process.** Enough for one instance (VPS / Fly single machine). On a multi-instance or
  serverless deployment an event may be published where the client's stream is not connected, so the client hook
  keeps a safety poll running while the stream is open (5 s on the order tracker and in the app, 8 s on the order
  board, paused while the tab is hidden) and falls back to 5 s polling when the stream cannot be kept open.
- **Dev mailbox, OTP list and sent pushes live in memory** (`globalThis`), cleared on restart.
- **Mock clock only outside production or with `E2E=1`**; the rate limiter and sessions always
  use real time.
- **`scripts/run.mjs` loads the root `.env`** (Next only reads the app folder) and forces
  `NODE_ENV` to match the Next command: the root `.env` says `development`, which breaks `next build`.
- **Everyone signs up as `customer`.** "Business owner" is owning a `Business`, created by the
  onboarding wizard; the signup page only changes where the user lands.
- **Phone OTP sign-up creates a placeholder email** (`<digits>@phone.ordery.local`) because
  `User.email` is required.
- **Local storage driver serves files through `/api/files/*`** with immutable caching; keys are
  random, so URLs are unguessable but public (same as a public bucket).
- **Images are sniffed by magic bytes**, not by the client's content type; HEIC is converted
  before `sharp`.
- **Fonts come from `next/font/google`** (Inter + Cairo), which needs network access at build time.
- **Web tests use their own database** (`ordery_web_test`), seeded with a fixed clock, so they never
  touch dev data or the `@ordery/db` test database.
- **`/dev/*` is blocked in the middleware in production** (hard 404) in addition to the layout
  check, because a streamed not-found page answers 200.
- **Loading boundaries live in `dashboard/loading.tsx` and `admin/loading.tsx` only** (integration
  phase). A root `app/loading.tsx` wrapped every page and layout in Suspense, so `notFound()` (unknown
  venue / legal doc / listing, non-admins on `/admin`) streamed a 200. Now public pages and the admin guard
  answer real 404s; a `notFound()` from a dashboard/admin *page* (below those boundaries) is still a soft 404.
- **Unknown QR tokens answer 404** with the friendly "invalid QR" screen (`(qr)/q/[token]/not-found.tsx`);
  an unknown order under `/q/<token>/order/<id>` uses the generic 404 page.
- **Smoke crawl**: `apps/web/scripts/smoke-crawl.mjs` (see the root contract) GETs every page and every GET
  operation of the OpenAPI document as guest / customer / owner / waiter / editor / admin, in fr and ar.

## Security & API hardening pass

- **Production fails closed.** `env.paymentMock` is `devToolsEnabled && PAYMENT_MOCK`: a production deploy never
  settles mock Konnect payments, whatever the env says. `src/instrumentation.ts` calls `assertProductionConfig()`
  at server start and refuses to boot in production (non-E2E) with a missing / short / dev `BETTER_AUTH_SECRET`,
  `PAYMENT_MOCK=true`, or the dev `KONNECT_WEBHOOK_SECRET` / `CRON_SECRET`. A production build whose
  `NEXT_PUBLIC_APP_URL` is explicitly localhost (local `next start`, smoke crawl) is exempt — mock payments stay off
  there anyway.
- **Client IP from trusted sources only.** `clientIp()` reads `CLIENT_IP_HEADER` when set (edge-set header), else
  `X-Forwarded-For` from the right, skipping `TRUSTED_PROXY_HOPS` (default 1) of our own proxies. `x-real-ip` /
  `fly-client-ip` are no longer trusted implicitly. The Better Auth route rewrites `x-ordery-client-ip` with that value
  and Better Auth reads only that header (`advanced.ipAddress.ipAddressHeaders`).
- **`/_next/image` loopback hosts** (`localhost`, `127.0.0.1`, any port) are allowed only outside production or with
  `E2E=1`; the app / S3 public URLs are pinned to their port.
- **Daily jobs are scheduled**: `apps/web/vercel.json` cron at 23:05 UTC (00:05 Africa/Tunis), or the in-process
  timer `src/server/cron.ts` (`IN_PROCESS_CRON`, default on with `next dev`), or a crontab line (README).
- **Password reset**: `/forgot-password` → emailed link → `/reset-password` (Better Auth endpoints). The link is valid for 1 h and
  once, always ends on our own page (the request's `redirectTo` is ignored, the link carries the token), and a reset
  signs the account out everywhere. The answer never tells whether an account exists. The mobile app opens the web page.

## Uploads, request size and auth limits (security pass)

- **Uploaded images have an owner.** `POST /uploads` records who stored each image (`Upload`: key base +
  user). Every image field a client sends (venue cover / logo, gallery, item photo, event cover, banner,
  review photos, avatar) must point at an image uploaded by the caller or by a member of the same venue;
  a value that is already stored may be sent back unchanged (seed placeholders, images older than the
  table). Stored files are deleted only on behalf of their uploader's venue, so files with no upload record
  are simply left in place.
- **`keyFromUrl()` knows our storage only**: our origin (or a root-relative `/api/files/…`), the S3 public
  URL / endpoint and the configured Blob store.
- **The server never requests a URL chosen by a client.** PDF logos and Open Graph covers go through
  `readImageBytes()`: the storage driver for our files, else https on the seed's placeholder host with
  redirects checked by hand. Anything else renders without the image.
- **`next/image`** accepts this project's Blob store host (from `BLOB_PUBLIC_URL` / `BLOB_READ_WRITE_TOKEN`
  at build time) and the seed's placeholder host, not every Blob store.
- **Request bodies are capped in `route()`** (`maxBodyBytes`; 1 MB for JSON, 9 MB when the handler reads a
  multipart body itself), by `Content-Length` and again while reading. Analytics `meta` is at most 8 flat
  keys of 40 characters.
- **Sign-in, sign-up, OTP and reset attempts** are counted per client IP through the shared `RateLimiter`
  before Better Auth sees them, so `RATE_LIMIT_DRIVER=postgres` makes those budgets hold across instances.
- **Staff invitations**: the link is the secret. It is emailed to the invited address (or handed over by the
  owner for phone invitations); the in-app notification with the link is only created for an account whose
  matching email / phone is verified.
- **Deleting a business** (owner, typed display name): refused while a paid printed menu is not delivered
  or a paid boost / banner is still active; otherwise venues cascade, the team's and the reviews' stored
  images are removed and payment rows stay without the business. Admin deletion of an owner account still
  requires the business to be deleted first.
