# Decisions — web core (`apps/web`) and `@tawla/ui`

- **Locale in a cookie, no locale-prefixed routing.** `tawla_locale` cookie → `Accept-Language` →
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
- **SSE bus is in-process.** Enough for one instance (VPS / Fly single machine); the client hook
  falls back to 5 s polling, which also covers multi-instance deployments until a shared bus is added.
- **Dev mailbox, OTP list and sent pushes live in memory** (`globalThis`), cleared on restart.
- **Mock clock only outside production or with `E2E=1`**; the rate limiter and sessions always
  use real time.
- **`scripts/run.mjs` loads the root `.env`** (Next only reads the app folder) and forces
  `NODE_ENV` to match the Next command: the root `.env` says `development`, which breaks `next build`.
- **Everyone signs up as `customer`.** "Business owner" is owning a `Business`, created by the
  onboarding wizard; the signup page only changes where the user lands.
- **Phone OTP sign-up creates a placeholder email** (`<digits>@phone.tawla.local`) because
  `User.email` is required.
- **Local storage driver serves files through `/api/files/*`** with immutable caching; keys are
  random, so URLs are unguessable but public (same as a public bucket).
- **Images are sniffed by magic bytes**, not by the client's content type; HEIC is converted
  before `sharp`.
- **Fonts come from `next/font/google`** (Inter + Cairo), which needs network access at build time.
- **Web tests use their own database** (`tawla_web_test`), seeded with a fixed clock, so they never
  touch dev data or the `@tawla/db` test database.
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
