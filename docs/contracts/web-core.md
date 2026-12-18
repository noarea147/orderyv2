# Contract — web core (`apps/web`, `@ordery/web`) and `@ordery/ui`

Everything feature agents need to add API routes and pages on top of the core. Paths are relative
to `apps/web/` unless they start with `packages/`. Import alias: `@/…` → `apps/web/src/…`.

## 0. Quick rules

- **API routes**: always `export const GET = route({...})` (never a hand-written handler). The
  wrapper does CSRF, session, auth mode, rate limit, zod validation, the error envelope, logging,
  the request id, the mock clock and OpenAPI registration. Import everything from `@/server/api`.
- **Errors**: `throw new ApiError(code, message?, { details })`. Never build error JSON yourself.
- **Time**: `ctx.now` in routes, `now()` from `@/server/clock` elsewhere, `await serverNow()` in
  server components. Never `new Date()` for business logic (the e2e suite mocks time).
- **Money**: integer millimes everywhere; format with `formatTND` from `@ordery/shared`.
- **Venue-scoped routes**: `await requireVenueAccess(auth, venueId, action)` first. It returns 404
  for people unrelated to the venue and 403 for members whose role lacks the action.
- **Plan limits**: `await assertPlanLimit(...)` / `assertPlanFeature(...)` before creating.
- **Pages**: public pages go in `src/app/(site)/…` (header + footer); dashboard pages in
  `src/app/dashboard/…`; admin pages in `src/app/admin/…`. The QR web menu (`/q/[qrToken]`) goes
  directly under `src/app/q/` (no site chrome).
- **Strings**: `useTranslations()` / `getTranslations()` from next-intl, keys in
  `packages/shared/i18n/{fr,ar,en}.json`. Use logical Tailwind classes (`ms-*`, `pe-*`, `text-start`)
  so Arabic flips; wrap numbers/prices/emails in `ltr-nums`; add `rtl-flip` to directional icons.
- `import { z } from 'zod'` is fine in `apps/web`. Several physical copies of zod are installed:
  never use `instanceof ZodError` (use `isZodError`) and never call `.openapi()` on schemas.

## 1. Scripts

| Command (in `apps/web`, or `pnpm --filter @ordery/web <script>`) | What |
|---|---|
| `pnpm dev` | `next dev` on :3000 with the root `.env` loaded (`scripts/run.mjs`) |
| `pnpm build` / `pnpm start` | production build / server (NODE_ENV forced to `production`) |
| `pnpm lint` / `pnpm typecheck` | eslint (`src test e2e scripts`) / `tsc --noEmit` |
| `pnpm test` | Vitest integration tests against a seeded `ordery_web_test` database (starts the embedded Postgres when none is running, and stops it afterwards) |
| `pnpm e2e` | Playwright (`e2e/*.spec.ts`); global setup runs `db:migrate` + `db:seed` on `E2E_DATABASE_URL` (default db `ordery_e2e`); web server = production build (`next build` + `next start`, `E2E=1`) in `NEXT_DIST_DIR` (default `.next-e2e`) on `E2E_PORT` (default 3000). `E2E_SERVER=dev` uses `next dev`, `E2E_SKIP_BUILD=1` reuses the last build, `E2E_OUTPUT_DIR` moves the artifacts, `TEST_NOW` freezes the server clock. Decision: a production build (≈ 3 min) is used because `next dev` compiles each route on first hit (slow, flaky timeouts). First time: `pnpm e2e:install` |

Test helpers for new Vitest files: `test/helpers.ts` → `call(handler, path, { method, as, body, params, headers })`
(calls a `route()` handler like Next does; `as: 'admin' | 'owner1' | 'owner2' | 'owner3' | 'manager' | 'waiter' | 'editor' | 'customer'`
signs the seeded user in with a bearer token), `tokenFor(user)`, `ORIGIN`, `ErrorBody`.

## 2. Worked example — a route handler

`src/app/api/v1/biz/venues/[venueId]/tables/route.ts`

```ts
import { prisma } from '@ordery/db';
import { idSchema, paginationQuerySchema } from '@ordery/shared';
import { z } from 'zod';
import {
  ApiError, RATE_LIMITS, assertPlanFeature, audit, paginate, prismaCursor, requireVenueAccess, route,
} from '@/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'List the tables of a venue',
  auth: 'user',
  params,
  query: paginationQuerySchema,                       // { cursor?, limit }
  handler: async ({ auth, params, query }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'table:read');
    const rows = await prisma.table.findMany({
      where: { venueId: venue.id },
      orderBy: { id: 'asc' },
      take: query.limit + 1,                          // one extra row tells if there is a next page
      ...prismaCursor(query.cursor),
    });
    return paginate(rows, query.limit, (row) => row.id);   // { items, nextCursor }
  },
});

export const POST = route({
  summary: 'Create a table',
  auth: 'user',
  params,
  body: z.object({ label: z.string().min(1).max(20), zone: z.string().max(40).optional() }),
  rateLimit: RATE_LIMITS.uploads,                     // or { limit: 30, windowSec: 60 }
  status: 201,
  handler: async ({ auth, params, body, user, now, log }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'table:write');
    await assertPlanFeature(venue.businessId, 'ordering');
    const exists = await prisma.table.findFirst({ where: { venueId: venue.id, label: body.label } });
    if (exists) throw new ApiError('CONFLICT', 'A table with this label already exists', { details: { field: 'label' } });
    const table = await prisma.table.create({ data: { venueId: venue.id, ...body, qrToken: generateQrToken(), createdAt: now } });
    await audit(user, 'table.create', 'table', table.id, body);
    log.info({ tableId: table.id }, 'table created');
    return table;                                     // → 201 JSON
  },
});
```

The file path gives the OpenAPI path (`/api/v1/biz/venues/{venueId}/tables`) automatically.

### `route(config)` — `@/server/route` (re-exported by `@/server/api`)

```ts
route({
  auth: 'public' | 'user' | 'admin',   // public: guests allowed (ctx.user may be null) · user: 401 for guests,
                                        // 403 for banned · admin: 401 guests, 403 non-admins
  params?, query?, body?: ZodType,      // validated → 422 VALIDATION_ERROR with details.fieldErrors
  rateLimit?: RateLimitRule,            // { name?, limit, windowSec, by?: 'auto'|'ip'|'user' } → 429 + Retry-After
  csrf?: false,                         // only for third-party webhooks
  status?: number,                      // success status (default 200)
  cacheControl?: string,                // default 'no-store'
  summary?, description?, tags?, response?: ZodType, hidden?: boolean,   // OpenAPI only
  handler: (ctx) => data | Response | undefined,
}): RouteHandler
```

`ctx = { request, params, query, body, auth: AuthContext, user, requestId, log, now, ip, url }`.
Return a value (sent as JSON), a `Response` (sent as is: streams, files, redirects) or nothing (204).
Repeated query keys are joined with commas (`?types=cafe&types=rooftop` → `'cafe,rooftop'`).
For multipart, omit `body` and read `await request.formData()` (see `src/app/api/v1/uploads/route.ts`).
Next passes `params` as a promise; `route()` awaits it.

### Errors — `@/server/errors`

`new ApiError(code, message?, { details?, status?, headers?, cause? })`; shorthands `badRequest(msg, details?)`,
`unauthorized()`, `forbidden()`, `notFound(what?)`, `conflict(msg, details?)`; `isApiError`, `isZodError`.

Envelope: `{ "error": { "code", "message", "details"? } }` + header `x-request-id`.

| Code | Status | | Code | Status |
|---|---|---|---|---|
| `BAD_REQUEST` | 400 | | `VALIDATION_ERROR` | 422 |
| `UNAUTHORIZED` | 401 | | `RATE_LIMITED` | 429 |
| `PLAN_LIMIT`, `PLAN_FEATURE`, `PAYMENT_FAILED` | 402 | | `INTERNAL_ERROR` | 500 (message never leaked) |
| `FORBIDDEN` | 403 | | `NOT_FOUND` | 404 |
| `CONFLICT` | 409 | | other codes of `API_ERROR_CODES` | see `ERROR_STATUS` |

Thrown Prisma errors are mapped: `P2002` → 409 `CONFLICT`, `P2025` → 404, `P2003` → 409. Errors
thrown by `@ordery/shared` that carry a known `.code` keep it.

### Auth context — `@/server/auth/context`

```ts
getAuthContext(request: Request | Headers): Promise<AuthContext>   // cookie session or `Authorization: Bearer <token>`
interface AuthContext {
  user: AuthUser | null;           // { id, name, email, emailVerified, phone, avatar, locale, role: 'customer'|'admin', banned }
  session: { id, expiresAt } | null;
  via: 'cookie' | 'bearer' | null;
  actor: Actor;                    // for can() of @ordery/shared
  memberships: { businesses: { id, displayName, planCode, verified }[];
                 venues: { id, slug, name, businessId, status, role: 'owner'|'manager'|'waiter'|'editor' }[] };
  isAdmin: boolean;
}
```

Banned users are treated as guests by `user` / `admin` routes (403).

### RBAC — `@/server/rbac`

| Helper | Behaviour |
|---|---|
| `authorize(auth, action, resource?)` | throws 401 (guest) / 403 when `can()` says no |
| `isAllowed(auth, action, resource?)` | boolean |
| `requireAuthUser(auth)` / `requireAdmin(auth)` | return `AuthUser` or throw 401 / 403 |
| `requireVenueAccess(auth, venueId, action)` → `VenueRef { id, slug, name, businessId, status, role }` | 404 when the venue does not exist **or** the caller has no link to it; 403 when a member lacks the action; admins pass |
| `requireVenueAccessVia(auth, action, loadVenueId)` | same, when the route has an item / order id: `loadVenueId` returns the venue id or null (→ 404) |
| `requireBusinessAccess(auth, businessId, action)` / `requireBusinessOwner(auth, businessId)` → `BusinessRef` | owner or admin |

Actions are the `Action` union of `@ordery/shared` (`menu:write`, `order:board`, `venue:settings`,
`boost:purchase`, `subscription:manage`, …).

### Plans — `@/server/plan`

```ts
assertPlanLimit(businessId, 'venues' | 'menus' | 'items' | 'staff', { venueId?, adding = 1, db? })
  → { remaining: number | null, plan }          // throws ApiError('PLAN_LIMIT', 402, details { resource, limit, current, plan })
assertPlanFeature(businessId, feature, db?) → BusinessPlan   // throws ApiError('PLAN_FEATURE', 402)
getBusinessPlan(businessId, db?) / getVenuePlan(venueId, db?) → { code, limits, ... }
countPlanResource(businessId, resource, venueId, db?)
```

`menus`, `items`, `staff` are per venue (pass `venueId`); pending staff invitations count as seats.
Pass `db: tx` inside `prisma.$transaction` for a consistent count + insert.

### Pagination — `@/server/pagination`

`paginate(rows, limit, cursorOf)` → `{ items, nextCursor }` (fetch `limit + 1` rows),
`prismaCursor(cursor)` → `{ cursor: { id }, skip: 1 }` for id-ordered lists,
`encodeCursor(value)` / `decodeCursor<T>(cursor)` (opaque base64url JSON; a bad cursor → 400),
`decodeOffset(cursor)` / `paginateOffset(all, offset, limit)` for ranked (in-memory) lists.

### Rate limiting — `@/server/rate-limit`

`RATE_LIMITS = { auth, otp, reviews, orders, analytics, uploads, payments, search, ai }`. Drivers:
`RATE_LIMIT_DRIVER=memory` (dev) | `postgres` (table `RateLimitBucket`, atomic upsert) | `upstash`.
`enforceRateLimit(rule & { name }, identity, now?)` for manual use; `setRateLimiter(limiter | null)` in tests;
`RATE_LIMIT_DISABLED=1` switches it off (e2e).
`clientIp(headers, { header?, hops? })`: `CLIENT_IP_HEADER` only when set, else `X-Forwarded-For` read from the right
skipping `TRUSTED_PROXY_HOPS` (default 1) — never the leftmost, client-controlled entry. `withTrustedClientIp(request)`
sets `x-ordery-client-ip` for Better Auth (its only IP header).

### CSRF — `@/server/csrf`

Unsafe methods with cookies must carry an `Origin` (or `Referer`) equal to the request origin,
`NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL` or one of `TRUSTED_ORIGINS`. Bearer-token requests and
cookie-less requests are exempt. `fetch` from our own pages always sends `Origin`, so the web
client needs nothing special. Failure → 403 `FORBIDDEN`, `details.reason = 'csrf_missing_origin' | 'csrf_cross_origin'`.

### Audit — `@/server/audit`

`audit(actor, action, entity, entityId, diff?, db?)` (actor: `AuthContext | AuthUser | { id, label } | null`),
`diffOf(before, after)` → `{ field: { from, to } }` of the changed fields. Never throws.

## 3. Worked example — a protected page

`src/app/dashboard/tables/page.tsx`

```tsx
import { prisma } from '@ordery/db';
import { Card, CardContent, CardHeader, CardTitle, EmptyState } from '@ordery/ui';
import { getTranslations } from 'next-intl/server';
import { requireCurrentVenue } from '@/server/auth/session';
import { isAllowed } from '@/server/rbac';
import { getSession } from '@/server/auth/session';
import { notFound } from 'next/navigation';

export default async function TablesPage() {
  const venue = await requireCurrentVenue();         // → /login when signed out, /dashboard/onboarding without a venue
  const auth = await getSession();                    // cached per request
  if (!isAllowed(auth, 'table:read', { venueId: venue.id, businessId: venue.businessId })) notFound();
  const t = await getTranslations('dashboard.tables');
  const tables = await prisma.table.findMany({ where: { venueId: venue.id }, orderBy: { label: 'asc' } });
  if (tables.length === 0) return <EmptyState title={t('empty')} />;
  return (
    <div className="space-y-6">
      <h1 className="page-title">{t('title')}</h1>
      {/* client components fetch / mutate with `api` from '@/lib/api-client' + TanStack Query */}
    </div>
  );
}
```

### Page helpers — `@/server/auth/session` (server components / actions only)

| Helper | Behaviour |
|---|---|
| `getSession()` | `AuthContext` of the request (React `cache`: one DB lookup per render) |
| `requireUser(next?)` | redirects to `/login?next=…` when signed out (or banned) |
| `requireRole('admin', next?)` | signed out → login; wrong role → `notFound()` |
| `requireDashboardUser()` | signed in **and** owner/staff, else `/dashboard/onboarding`. Do not use in `dashboard/layout.tsx` |
| `getCurrentVenue(ctx?)` | venue selected in the switcher (cookie `ordery_venue`), else the first membership, else null |
| `requireCurrentVenue(ctx?)` | same, redirecting to `/dashboard/onboarding` when the user has no venue |

Admins have no memberships: admin pages take the venue id from the URL.

`src/middleware.ts` only bounces cookie-less visitors from `/dashboard` and `/admin` to login,
forwards `x-ordery-pathname`, sets `x-ordery-locale` on `/<locale>/…` pages and hard-404s `/dev/*`
in production. It never rewrites, so `/[locale]/[type]/[governorate]/[neighborhood]` routes work
as plain App Router pages (put them in `src/app/(site)/[locale]/[type]/…` and validate the
segments with `toLocale` / `notFound()`).

### Shells

- `src/app/(site)/layout.tsx` — `SiteHeader` (nav `/explore`, `/#business`, `/business/pricing`, language switcher, account menu) + `SiteFooter` (links to `/legal/terms`, `/legal/privacy`, `/legal/sponsored`).
- `src/app/dashboard/layout.tsx` — `AppShell` with sidebar (dark, fixed ≥ `lg`; drawer below), `VenueSwitcher`, nav filtered by role. Nav entries live in `src/app/dashboard/nav.ts` (`DASHBOARD_SECTIONS`): `/dashboard`, `/dashboard/orders`, `/menu`, `/reviews`, `/hours`, `/events`, `/tables`, `/physical-menu`, `/analytics`, `/boosts`, `/staff`, `/billing`, `/settings`. `/dashboard/onboarding` must exist (the core links to it; `?new=venue` = add a venue).
- `src/app/admin/layout.tsx` — `AppShell` with `/admin`, `/admin/venues`, `/moderation`, `/users`, `/boosts`, `/physical-orders`, `/templates`, `/plans`, `/content`, `/audit`.
- `AppShell` props (`@/components/shell/app-shell`): `{ root, navLabel, groups: { title?, items: { href, label, icon, badge? }[] }[], sidebarTop?, sidebarBottom?, topbarStart?, topbarEnd?, children }`. Content max width 1200 px; main has `id="main"`.
- Placeholders to replace: `src/app/(site)/page.tsx` (landing), `src/app/dashboard/page.tsx`, `src/app/admin/page.tsx`.
- CSS helpers (`src/app/globals.css`): `.page-title`, `.page-subtitle`, `.skip-link`; from `@ordery/ui`: `.ltr-nums`, `.rtl-flip`, `.tap-target`.

### i18n

Locale resolution (`src/i18n/request.ts`): `/<locale>/…` path prefix → cookie `ordery_locale` →
signed-in user's `locale` is written to the cookie by `setLocaleAction` → `Accept-Language` → `fr`.
`<html lang dir>` is set in the root layout. `LanguageSwitcher` (`@/components/language-switcher`,
prop `tone?: 'default' | 'inverse'`) calls `setLocaleAction(locale)` (`@/i18n/actions`), which
sets the cookie and updates `User.locale`. `localeFromPath`, `switchPathLocale` in `@/i18n/config`.
Fonts: Inter (Latin) + Cairo (Arabic) through `next/font/google`, CSS variables `--font-inter`, `--font-cairo`.

## 4. Auth (Better Auth) — `@/server/auth/auth`

Mounted at `/api/v1/auth/*` (`src/app/api/v1/auth/[...all]/route.ts`). Cookie prefix `ordery`
(`ordery.session_token`). Plugins: `admin` (role on `User.role`), `phoneNumber`, `bearer`, `nextCookies`.

| Endpoint | Notes |
|---|---|
| `POST /api/v1/auth/sign-up/email` `{ name, email, password, locale? }` | signs in; everyone starts as `customer` (a business owner = a user who owns a `Business`) |
| `POST /api/v1/auth/sign-in/email` `{ email, password }` | sets the cookie; body has `token` → mobile sends `Authorization: Bearer <token>` (also returned in the `set-auth-token` response header) |
| `POST /api/v1/auth/sign-out`, `GET /api/v1/auth/get-session` | |
| `POST /api/v1/auth/phone-number/send-otp` `{ phoneNumber: '+216XXXXXXXX' }`, `POST …/phone-number/verify` `{ phoneNumber, code }` | dev provider logs the code to the console and lists it on `/dev/mailbox`; unknown numbers are signed up |
| `GET /api/v1/auth/sign-in/social` (Google) | only when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are set |
| `POST /api/v1/auth/request-password-reset` | email through `sendEmail` |

Browser requests to these endpoints need an `Origin` header (Better Auth's own CSRF check).
Auth endpoints are not listed in `/api/v1/openapi.json` (Better Auth serves them).

Client: `authClient` from `@/lib/auth-client` (`signIn.email`, `signUp.email`, `signOut`,
`phoneNumber.sendOtp/verify`, `useSession`), `safeNextPath(next)`.

Pages: `/login?next=`, `/signup?as=business&next=` (business → `/dashboard/onboarding`),
`POST /logout` (form-friendly; `GET /logout` → `/logout/confirm`), `/invite/[token]`.

Core API already implemented: `GET /api/v1/me`, `PATCH /api/v1/me` (`meUpdateSchema`),
`POST /api/v1/staff-invites/accept` `{ token }` (`@/server/staff-invites`: `getInvite(token, at?)`,
`acceptInvite(token, user, at?)`; the invitation must match the user's email or phone). The staff
feature creates `StaffInvite` rows and emails the link `/invite/<token>`.

## 5. Infrastructure services

### Storage + images — `@/server/storage`, `@/server/images`

`getStorage()` → `Storage { driver, put(key, body, contentType), get(key), delete(key), url(key) }`;
drivers `STORAGE_DRIVER=local` (folder `storage/`, served by `GET /api/files/<key>`) | `s3`
(R2 / MinIO); `MemoryStorage` + `setStorage()` for tests; `keyFromUrl(url)`.

`saveImage(bytes, folder)` → `{ thumb, card, full, width, height }` (WebP 200 / 600 / 1400 px
URLs; accepts jpg / png / webp / heic ≤ 8 MB, sniffed by magic bytes; throws 413 / 415
`VALIDATION_ERROR`). `saveFile(body, { folder, extension, contentType, name? })` → URL (PDFs, ZIPs).

`POST /api/v1/uploads` (multipart: `file`, `kind` ∈ `uploadKindSchema`; auth `user`) →
`201 { kind, thumb, card, full, width, height }`. Client: `api.upload('/uploads', file, { kind: 'photo' })`.
Store the three URLs on the entity.

### Email — `@/server/email`

`sendEmail({ to, subject, html, text?, replyTo? })` → `{ ok, id? }` (never throws; logged).
`renderEmail({ locale, title, body: string[], cta?: { label, url }, footer? })` → `{ html, text }`
(branded, RTL-aware). Drivers `EMAIL_DRIVER=console | smtp | resend`. Outside production every
email is also kept in the dev mailbox: page `/dev/mailbox`, `listMailbox()`, `latestEmailTo(address)`, `clearMailbox()`.

### Push — `@/server/push`

`sendPush(userIds, { title, body, data?, channelId? })` → `{ sent }` (looks up `PushToken` rows;
`PUSH_DRIVER=console | expo`; invalid Expo tokens are deleted). `listSentPushes()` in dev.

### Notifications — `@/server/notifications`

```ts
notify(userId, type, payload, { push?: true | PushMessage, email?: { subject?, title, body[], cta? } })
  → { notificationId, pushed, emailed }
notifyMany(userIds, type, payload | (userId) => payload, channels?)
venueRecipients(venueId, roles = ['manager']) → owner + staff user ids
```

Writes the in-app `Notification` row, publishes `notification` on the user's SSE channel, then
push / email according to the user's `notificationPrefs`. Payload:
`{ titleKey?, params?, title?, body?, venueSlug?, orderId?, eventId?, reviewId?, physicalMenuOrderId?, url? }`.

### Realtime (SSE) — `@/server/sse`, `@/lib/use-event-stream`

Server:

```ts
publish(channels.venueOrders(venueId), 'order.updated', { id, status });
// channels.order(orderId) · channels.venueOrders(venueId) · channels.user(userId)

export const GET = route({ auth: 'user', params, handler: async ({ request, auth, params }) => {
  await requireVenueAccess(auth, params.venueId, 'order:board');
  return sseResponse(request, { channels: [channels.venueOrders(params.venueId)], initial: [{ event: 'ready', data: {} }] });
}});
```

`sseResponse(request, { channels, initial?, heartbeatMs = 15 s, maxDurationMs?, filter? })`.
The bus is in-process (`MemoryEventBus`); `setEventBus()` swaps it (multi-instance deployments
need a Postgres LISTEN/NOTIFY or Redis bus — the 5 s polling fallback keeps clients correct meanwhile).

Client:

```ts
const status = useEventStream({
  url: `/api/v1/biz/venues/${venueId}/orders/stream`,   // null disables
  events: ['order.created', 'order.updated'],
  onEvent: () => queryClient.invalidateQueries({ queryKey: ['orders', venueId] }),
  poll: () => queryClient.invalidateQueries({ queryKey: ['orders', venueId] }),   // every 5 s while SSE is down
});   // 'connecting' | 'live' | 'polling' | 'closed'
```

### Payments — `@/server/payments`

```ts
const payment = await createPayment({ purpose, refId, amountMillimes, provider: 'cash' | 'konnect', userId?, businessId?, db? });
// idempotent per (purpose, refId, provider) while pending. Return payment.id to the client.
```

Client flow: `POST /api/v1/payments/:id/init?token=` with body `{ returnUrl? }` → `PaymentDto { id, provider, purpose, refId, amountMillimes, status, paymentUrl, createdAt }`.
Konnect: redirect the browser to `paymentUrl`; the payer comes back to
`returnUrl?payment=success|failed&paymentId=…` (`returnUrl` must be a site path or a `ordery://` link).
Calling init again within 20 minutes with the same `returnUrl` and amount gives the same hosted page back.
Cash: `paymentUrl` is null and the payment **stays `pending`** until staff / admin call
`confirmCashPayment(paymentId)`. `GET /api/v1/payments/:id?token=` reads the state (and reconciles
a pending Konnect payment with the provider). Access: payer, owner of `businessId`, admin, or — for
guest orders — `?token=` (or header `x-access-token`) = the order's `accessToken`.

Fulfilment: register hooks in `src/server/payments/hooks.ts` (the manifest imported by the
payment service; add one import line per feature module):

```ts
// src/server/boosts/payment-hooks.ts
import { onPaymentSucceeded, onPaymentFailed } from '@/server/payments/registry';
onPaymentSucceeded('boost', async (payment) => { /* activate boost payment.refId; must be idempotent */ }, 'boosts');
onPaymentFailed('boost', async (payment) => { /* release the slot */ }, 'boosts');
```

Hooks run once when the payment settles (webhook retries are no-ops). A throwing hook does not
undo the payment: the error is stored in `payment.meta.fulfilmentErrors` and `retryFulfilment(id)`
re-runs the hooks. Other helpers: `settlePayment(id, 'paid' | 'failed' | 'cancelled', raw?)`,
`markRefunded(id)`, `reconcilePayment(id)`, `toPaymentDto(payment)`, `getPaymentProvider(method)`,
`setPaymentProvider(method, provider | null)`.

`PAYMENT_MOCK=true` (dev default): Konnect's hosted page is `/dev/konnect/<paymentRef>` with
**Pay** (`data-testid="mock-pay"`) and **Simulate a failed payment** (`data-testid="mock-fail"`)
buttons; they call `POST /api/v1/payments/konnect/webhook?payment_ref=&status=&sig=` (HMAC with
`KONNECT_WEBHOOK_SECRET`) and redirect to the return URL. With real keys the webhook verifies the
payment by calling the Konnect API (`GET /payments/:ref`), which is Konnect's signature model.

### Analytics — `@/server/analytics`

`trackEvents(events, at?)` → `{ accepted }` (batched `createMany`; boost impressions / clicks also
increment the `Boost` counters when `meta.boostId` is set), `trackEvent(event)` fire-and-forget.
`TrackedEvent { venueId, type, source, tableId?, meta?, at? }`. The public `POST /api/v1/analytics`
route is for the public-API agent to add on top (`rateLimit: RATE_LIMITS.analytics`).

### Clock — `@/server/clock`

`now()` (inside a request: honours the override), `nowFor(headers)`, `await serverNow()` (server
components). Overrides, only when `NODE_ENV !== 'production'` (and `ALLOW_TIME_MOCK` not `false`)
or `E2E=1`: header `x-ordery-now` (alias `x-test-now`), cookie `ordery_now`, env `TEST_NOW` — ISO
timestamps. Playwright: `context.addCookies([{ name: 'ordery_now', value: '2026-12-25T10:00:00Z', url }])`.
The rate limiter and session expiry use real time.

### Misc

`log()` / `logger` (`@/server/logger`, pino, request-scoped with `requestId`), `env` (`@/server/env`,
typed lazy getters: `env.appUrl`, `env.isProduction`, `env.devToolsEnabled`, `env.paymentMock`,
`env.anthropicApiKey`, …), `requestOrigin(request | headers)` (`@/server/http`),
`GET /api/health` → `{ status: 'ok' | 'degraded', db, time, version }` (503 when the DB is down),
`GET /api/v1/openapi.json` (OpenAPI 3.0; every `route()` under `src/app/api/**/route.ts` is
discovered automatically; routes the generator cannot express are listed in `x-skipped-routes`
instead of breaking the document).

## 6. Client data layer

```ts
import { api, ApiClientError, errorMessageKey, isApiClientError } from '@/lib/api-client';

const page = await api.get<Paginated<Table>>(`/biz/venues/${id}/tables`, { query: { limit: 50 } });
await api.post('/orders', body);  await api.patch(path, body);  await api.put(path, body);  await api.delete(path);
await api.upload<UploadResult>('/uploads', file, { kind: 'item' });
```

Paths are relative to `/api/v1`. Failures throw `ApiClientError { status, code, message, details, fieldErrors, requestId }`;
`t(errorMessageKey(error))` gives a translated message (`errors.*` keys). Optional `schema` parses the response.
`<Providers>` (root layout) supplies TanStack Query (`staleTime` 30 s, no retry on 4xx), the Radix
tooltip provider and the `<Toaster>` — call `toast.success(...)` / `toast.error(...)` anywhere.

## 7. `@ordery/ui` (`packages/ui`)

`import { Button, … } from '@ordery/ui'`. Tailwind preset `@ordery/ui/tailwind-preset`, tokens in
`packages/ui/src/styles.css` (HSL CSS variables; terracotta primary, Sidi Bou Said blue secondary,
warm sand background; all text pairs ≥ 4.5:1).

| Export | Notes |
|---|---|
| `Button`, `buttonVariants` | `variant`: primary, secondary, outline, ghost, soft, destructive, link · `size`: sm, md, lg, xl (touch), icon, icon-sm · `asChild`, `loading` |
| `Input`, `Textarea`, `inputClasses`, `NativeSelect` | |
| `Select*` (Radix), `Checkbox`, `Switch` | |
| `Dialog*`, `Sheet*` | `SheetContent side="top|bottom|start|end"`, `closeLabel`, `hideClose` |
| `Tabs*`, `Tooltip` (`label` prop), `TooltipProvider`, `DropdownMenu*` | |
| `Card*`, `Badge` | Badge variants include `sponsored` — use it for every "Sponsorisé" label |
| `Table*`, `Skeleton`, `Spinner`, `EmptyState`, `ErrorState` | `EmptyState { icon?, title, description?, action? }` |
| `toast`, `dismissToast`, `Toaster` | |
| `MoneyInput`, `MoneyLocaleProvider` | `value: number | null` (millimes), `onValueChange`, `onCommit`, `suffix` (default: currency of the `MoneyLocaleProvider` locale — `DT` / `د.ت`; mounted in `<Providers>`), `max`, `onValidityChange`; mask `4,500` |
| `StarRating` | read-only (`value`) or input (`onChange`), keyboard accessible |
| `Label`, `FormField`, `FormError`, `firstFieldErrors` | `FormField { label, hint?, error?, required?, children }` wires ids / aria |
| `Pagination` | cursor prev / next |
| `cn` | class merge |

Add Tailwind classes used by new shared components to `packages/ui/src` (already in the web
`content` globs).

## 8. Environment variables read by the core

All documented in `.env.example`. Added by this package (the only change outside the owned
paths): `TRUSTED_ORIGINS`, `RATE_LIMIT_DISABLED`, `E2E`, `CLIENT_IP_HEADER`, `TRUSTED_PROXY_HOPS`, `IN_PROCESS_CRON`.
`src/instrumentation.ts` runs `assertProductionConfig()` (`@/server/env`) at start-up and the optional in-process daily
jobs timer (`@/server/cron`). `env.paymentMock` is false whenever dev tools are off. Also read when present: `TEST_NOW`,
`APP_VERSION`. Dependency added to `apps/web`: `postcss-import` (lockfile updated).

## 9. Dev pages

`/dev/mailbox` (emails, OTP codes — `data-testid="otp-code"`, pushes) and
`/dev/konnect/[paymentRef]`. Both 404 in production unless `E2E=1`.

## 10. Seed accounts (for manual checks and tests)

See `docs/contracts/db.md`. `admin@ordery.local` (admin), `owner1@ordery.local` (premium, business
`seed_business_1`), `owner2@` (pro), `owner3@` (free), `manager@` / `waiter@` / `editor@` (staff of
`seed_venue_01`), `customer1..5@`. Pending invitation: `/invite/seedinvite000000000001`.
