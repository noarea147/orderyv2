#!/usr/bin/env node
/**
 * Smoke crawler — GETs every page route and every GET API route of a running Ordery web server as
 * each seeded role, and fails on anything that looks broken.
 *
 *   pnpm --filter @ordery/web build
 *   pnpm --filter @ordery/web start            # or `pnpm dev` (slower: pages compile on demand)
 *   pnpm db:seed                              # the crawler relies on the seed ids / credentials
 *   node apps/web/scripts/smoke-crawl.mjs     # SMOKE_BASE_URL=http://localhost:3000 by default
 *
 * Options (env):
 *   SMOKE_BASE_URL     server to crawl (default http://localhost:3000)
 *   SMOKE_CONCURRENCY  parallel requests (default 4)
 *   SMOKE_ROLES        comma list to restrict roles (guest,customer,owner,waiter,editor,admin)
 *   SMOKE_VERBOSE=1    print every request
 *
 * Roles: guest (no session), customer1, owner1 (premium, owns the demo venue), waiter, editor, admin.
 * Each page is fetched twice per role: default locale (fr) and with the `ordery_locale=ar` cookie.
 *
 * Fails (exit 1) on:
 *   - any 5xx;
 *   - HTML that contains a Next.js error page / "Application error" / a streamed server-error digest;
 *   - a page in Arabic without `<html … dir="rtl">`;
 *   - a 404 (or a streamed "soft" 404) for a route that must exist for that role, or any non-2xx
 *     for routes a role must be able to use (e.g. the owner on /dashboard/*, the admin on /admin/*);
 *   - signed-in non-admins on /admin/* not answering a real 404;
 *   - a GET operation of /api/v1/openapi.json whose path parameters the crawler cannot fill.
 *
 * GET routes with side effects are never called while signed in (`/logout`). The crawler is
 * read-only apart from analytics events and sessions created by sign-in.
 */

const BASE = (process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const CONCURRENCY = Number(process.env.SMOKE_CONCURRENCY ?? 4);
const VERBOSE = process.env.SMOKE_VERBOSE === '1';
const TIMEOUT_MS = 90_000;

// ── Seed data (packages/db/prisma/seed/constants.ts, docs/contracts/db.md) ───────────────────
const SEED = {
  venueId: 'seed_venue_01',
  slug: 'cafe-jasmin-du-lac',
  freeSlug: 'cafe-el-fell',
  venueQr: 'seedvenue0000000000001',
  tableT1: 'seedtable00000000000T1',
  tableT1Id: 'seed_table_01_01',
  freeTableT1: 'seedfree000000000000T1',
  businessId: 'seed_business_1',
  boostId: 'seed_boost_1',
  physicalOrder: 'seed_physical_order_1',
  physicalOrder2: 'seed_physical_order_2',
  templateId: 'seed_template_wall_board_classic',
  itemId: 'seed_item_01_cappuccino',
  bizOrderId: 'seed_order_01_001',
  userId: 'seed_user_customer1',
  invite: 'seedinvite000000000001',
  serviceRequest: 'seed_service_request_1',
};

const ACCOUNTS = {
  customer: ['customer1@ordery.local', 'Customer1234!'],
  owner: ['owner1@ordery.local', 'Owner1234!'],
  waiter: ['waiter@ordery.local', 'Staff1234!'],
  editor: ['editor@ordery.local', 'Staff1234!'],
  admin: ['admin@ordery.local', 'Admin1234!'],
};
const ALL_ROLES = ['guest', 'customer', 'owner', 'waiter', 'editor', 'admin'];
const ROLES = process.env.SMOKE_ROLES
  ? process.env.SMOKE_ROLES.split(',').map((r) => r.trim())
  : ALL_ROLES;

// ── HTTP helpers ───────────────────────────────────────────────────────────────────────────────
const sessions = { guest: '' };

async function signIn(role) {
  const [email, password] = ACCOUNTS[role];
  const res = await fetch(`${BASE}/api/v1/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`sign-in ${role} failed: ${res.status} ${await res.text()}`);
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  const session = cookies.find((c) => c.includes('session_token='));
  if (!session) throw new Error(`sign-in ${role}: no session cookie`);
  return session;
}

function cookieHeader(role, locale) {
  const parts = [];
  if (sessions[role]) parts.push(sessions[role]);
  if (role !== 'guest' && role !== 'customer' && role !== 'admin') {
    parts.push(`ordery_venue=${SEED.venueId}`);
  }
  if (locale) parts.push(`ordery_locale=${locale}`);
  return parts.join('; ');
}

async function get(path, { role, locale, stream = false }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { cookie: cookieHeader(role, locale), accept: stream ? 'text/event-stream' : '*/*' },
    });
    const type = res.headers.get('content-type') ?? '';
    let body = '';
    if (stream || type.includes('text/event-stream')) {
      controller.abort();
    } else if (type.includes('text/') || type.includes('json') || type.includes('xml')) {
      body = await res.text();
    } else {
      await res.arrayBuffer();
    }
    return {
      status: res.status,
      type,
      body,
      location: res.headers.get('location'),
      ms: Date.now() - started,
    };
  } catch (error) {
    if (error?.name === 'AbortError' && stream)
      return { status: 200, type: 'text/event-stream', body: '' };
    return { status: 0, type: '', body: String(error?.message ?? error), ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(path, role) {
  const res = await get(path, { role });
  if (res.status !== 200)
    throw new Error(`discovery ${path} as ${role}: ${res.status} ${res.body.slice(0, 200)}`);
  return JSON.parse(res.body);
}

// ── Checks ─────────────────────────────────────────────────────────────────────────────────────
const failures = [];
let checked = 0;

/** Streamed (status 200) not-found / error pages rendered under a Suspense / loading boundary. */
function htmlProblems(body, status) {
  const problems = [];
  // Next renders real 404s and redirects with the `__next_error__` document too: only suspicious on 2xx.
  if (/Application error: a (server|client)-side exception/i.test(body))
    problems.push('Application error');
  if (status < 300 && /<html[^>]*id="__next_error__"/.test(body))
    problems.push('Next.js error document');
  if (/Internal Server Error/.test(body) && !/NEXT_HTTP_ERROR_FALLBACK/.test(body))
    problems.push('Internal Server Error text');
  for (const m of body.matchAll(/data-dgst="([^"]*)"/g)) {
    const digest = m[1];
    // BAILOUT_TO_CLIENT_SIDE_RENDERING = a next/dynamic({ ssr: false }) island (maps), not an error.
    if (
      !/^(NEXT_HTTP_ERROR_FALLBACK|NEXT_REDIRECT|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest)
    ) {
      problems.push(`server error digest ${digest}`);
    }
  }
  return problems;
}
const isSoft404 = (body) =>
  /NEXT_HTTP_ERROR_FALLBACK;404/.test(body) ||
  /<meta name="next-error" content="not-found"/.test(body);

function record(ok, role, locale, path, res, message) {
  checked += 1;
  const tag = `${role}${locale ? `/${locale}` : ''}`;
  if (!ok) failures.push(`${tag.padEnd(12)} ${res.status} ${path} — ${message}`);
  if (VERBOSE || !ok) {
    console.info(
      `${ok ? 'ok  ' : 'FAIL'} ${tag.padEnd(12)} ${String(res.status).padEnd(3)} ${String(res.ms ?? '').padStart(5)}ms ${path}${ok ? '' : ` — ${message}`}`,
    );
  }
}

/**
 * expect: 'ok' (must be 2xx), 'ok-or-redirect' (2xx/3xx), 'notfound' (real 404), 'login' (redirect to
 * /login), 'denied' (4xx), 'any' (anything but 5xx / broken HTML).
 */
function evaluate(entry, role, locale, res) {
  const { path, kind } = entry;
  const expect = entry.expect(role);
  if (res.status === 0)
    return record(false, role, locale, path, res, `request failed: ${res.body}`);
  if (res.status >= 500)
    return record(false, role, locale, path, res, `server error ${res.body.slice(0, 160)}`);
  const html = res.type.includes('text/html');
  if (html) {
    const problems = htmlProblems(res.body, res.status);
    if (problems.length) return record(false, role, locale, path, res, problems.join(', '));
  }
  const soft404 = html && res.status === 200 && isSoft404(res.body);
  if (soft404 && expect !== 'notfound' && expect !== 'any') {
    return record(false, role, locale, path, res, 'streamed not-found page (status 200)');
  }
  if (soft404 && expect === 'notfound') {
    return record(
      false,
      role,
      locale,
      path,
      res,
      'not-found page answered with status 200 instead of 404',
    );
  }
  if (
    kind === 'page' &&
    html &&
    locale === 'ar' &&
    res.status === 200 &&
    !soft404 &&
    entry.rtl !== false
  ) {
    if (!/<html[^>]*\bdir="rtl"/.test(res.body))
      return record(false, role, locale, path, res, 'missing <html dir="rtl">');
  }
  const s = res.status;
  switch (expect) {
    case 'ok':
      return record(
        s >= 200 && s < 300,
        role,
        locale,
        path,
        res,
        `expected 2xx${res.location ? ` (→ ${res.location})` : ''}`,
      );
    case 'ok-or-redirect':
      return record(s >= 200 && s < 400, role, locale, path, res, 'expected 2xx/3xx');
    case 'notfound':
      return record(s === 404, role, locale, path, res, 'expected a real 404');
    case 'login':
      return record(
        s >= 300 && s < 400 && /\/login/.test(res.location ?? ''),
        role,
        locale,
        path,
        res,
        'expected a redirect to /login',
      );
    case 'denied':
      return record(s >= 400 && s < 500, role, locale, path, res, 'expected 4xx');
    default:
      return record(true, role, locale, path, res, '');
  }
}

async function pool(tasks, size) {
  let i = 0;
  const workers = Array.from({ length: size }, async () => {
    while (i < tasks.length) {
      const task = tasks[i++];
      await task();
    }
  });
  await Promise.all(workers);
}

// ── Route catalogue ────────────────────────────────────────────────────────────────────────────
const everyone = () => 'ok';

function pageEntries(ctx) {
  const pub = (path, extra = {}) => ({ kind: 'page', path, expect: everyone, ...extra });
  const dash = (path, allowed = ['owner']) => ({
    kind: 'page',
    path,
    expect: (role) => (role === 'guest' ? 'login' : allowed.includes(role) ? 'ok' : 'any'),
  });
  const admin = (path) => ({
    kind: 'page',
    path,
    expect: (role) => (role === 'guest' ? 'login' : role === 'admin' ? 'ok' : 'notfound'),
  });
  return [
    pub('/'),
    pub('/explore'),
    pub('/explore?q=cafe&openNow=1'),
    pub('/business/pricing'),
    pub('/legal/terms'),
    pub('/legal/privacy'),
    pub('/legal/sponsored'),
    { kind: 'page', path: '/legal/unknown-doc', expect: () => 'notfound' },
    pub('/login', { expect: (r) => (r === 'guest' ? 'ok' : 'ok-or-redirect') }),
    pub('/signup', { expect: (r) => (r === 'guest' ? 'ok' : 'ok-or-redirect') }),
    pub('/logout/confirm', { expect: () => 'ok-or-redirect' }),
    pub(`/v/${SEED.slug}`),
    pub(`/v/${SEED.freeSlug}`),
    { kind: 'page', path: '/v/this-venue-does-not-exist', expect: () => 'notfound' },
    pub(`/fr/v/${SEED.slug}`, { rtl: false }),
    pub(`/ar/v/${SEED.slug}`),
    pub(`/en/v/${SEED.slug}`, { rtl: false }),
    ...ctx.listingPaths.map((p) => pub(p, { rtl: p.startsWith('/ar/') ? undefined : false })),
    { kind: 'page', path: '/fr/not-a-type', expect: () => 'notfound' },
    pub(`/q/${SEED.tableT1}`),
    pub(`/q/${SEED.venueQr}`),
    pub(`/q/${SEED.freeTableT1}`),
    { kind: 'page', path: '/q/unknowntoken000000000', expect: () => 'notfound' },
    {
      kind: 'page',
      path: `/q/${SEED.venueQr}/order/${ctx.customerOrderId}`,
      expect: (role) => (role === 'customer' ? 'ok' : 'any'),
    },
    pub(`/invite/${SEED.invite}`),
    pub('/invite/unknown-invite-token'),
    { kind: 'page', path: '/dev/mailbox', expect: () => 'any' },
    { kind: 'page', path: '/robots.txt', expect: everyone, rtl: false },
    { kind: 'page', path: '/sitemap.xml', expect: everyone, rtl: false },
    ...(ctx.ogImage ? [{ kind: 'page', path: ctx.ogImage, expect: everyone, rtl: false }] : []),
    // Business dashboard
    dash('/dashboard', ['owner', 'waiter', 'editor']),
    dash('/dashboard/onboarding', ['owner']),
    dash('/dashboard/menu', ['owner', 'editor']),
    dash('/dashboard/hours'),
    dash('/dashboard/events', ['owner', 'editor']),
    dash('/dashboard/tables'),
    dash('/dashboard/orders', ['owner', 'waiter']),
    dash('/dashboard/reviews'),
    dash('/dashboard/analytics'),
    dash('/dashboard/boosts'),
    dash(`/dashboard/boosts/${SEED.boostId}`),
    dash('/dashboard/billing'),
    dash('/dashboard/staff'),
    dash('/dashboard/settings'),
    dash('/dashboard/physical-menu'),
    dash('/dashboard/physical-menu/new'),
    dash(`/dashboard/physical-menu/${SEED.physicalOrder}`),
    dash(`/dashboard/physical-menu/${SEED.physicalOrder}/swap-guide`),
    // Admin back-office
    admin('/admin'),
    admin('/admin/venues'),
    admin(`/admin/venues/${SEED.venueId}`),
    admin('/admin/moderation'),
    admin('/admin/boosts'),
    admin('/admin/physical-orders'),
    admin(`/admin/physical-orders/${SEED.physicalOrder}`),
    admin('/admin/templates'),
    admin('/admin/plans'),
    admin('/admin/content'),
    admin('/admin/users'),
    admin('/admin/audit'),
  ];
}

/** Path parameter values per OpenAPI path (most specific prefix first). */
function pathParam(path, name, ctx) {
  const by = {
    venueId: SEED.venueId,
    slug: SEED.slug,
    qrToken: SEED.tableT1,
    boostId: SEED.boostId,
    businessId: SEED.businessId,
    eventId: ctx.bizEventId,
    itemId: SEED.itemId,
    tableId: SEED.tableT1Id,
    userId: SEED.userId,
    templateId: SEED.templateId,
    requestId: SEED.serviceRequest,
  };
  if (name === 'orderId') {
    if (path.includes('physical')) return SEED.physicalOrder;
    if (path.startsWith('/api/v1/biz/orders')) return SEED.bizOrderId;
    return ctx.customerOrderId;
  }
  // Seeded paid subscription payment of the crawled owner's business (invoice PDF).
  if (name === 'paymentId') return ctx.paymentId;
  if (name === 'id') {
    if (path.startsWith('/api/v1/events')) return ctx.eventId;
    if (path.startsWith('/api/v1/reviews')) return ctx.reviewId;
    if (path.startsWith('/api/v1/payments')) return ctx.paymentId;
  }
  return by[name];
}

function queryParams(path, op, ctx) {
  const q = new URLSearchParams();
  for (const p of op.parameters ?? []) {
    if (p.in !== 'query' || !p.required) continue;
    if (p.name === 'venueId') q.set('venueId', SEED.venueId);
    else if (p.name === 'q') q.set('q', 'cafe');
    else if (p.name === 'qrToken') q.set('qrToken', ctx.serviceRequestQr);
    else if (p.name === 'payment_ref') q.set('payment_ref', 'smoke-unknown-ref');
    else q.set(p.name, 'x');
  }
  return q;
}

function apiExpect(path) {
  if (path === '/api/v1/payments/konnect/webhook') return () => 'any';
  if (path.startsWith('/api/v1/payments/')) return () => 'any';
  if (path.endsWith('/preview.svg')) return everyone; // public template previews (pricing page)
  if (path.startsWith('/api/v1/admin/')) return (role) => (role === 'admin' ? 'ok' : 'denied');
  if (path === '/api/v1/biz/ai/status') return (role) => (role === 'guest' ? 'denied' : 'any');
  if (/\/orders\/(board|stream)$/.test(path)) {
    return (role) =>
      ['owner', 'waiter'].includes(role) ? 'ok' : role === 'guest' ? 'denied' : 'any';
  }
  if (
    path.startsWith('/api/v1/biz/venues/{venueId}/menus') ||
    path.startsWith('/api/v1/biz/items/')
  ) {
    return (role) =>
      ['owner', 'editor'].includes(role) ? 'ok' : role === 'guest' ? 'denied' : 'any';
  }
  if (path.startsWith('/api/v1/biz/'))
    return (role) => (role === 'owner' ? 'ok' : role === 'guest' ? 'denied' : 'any');
  // The crawled order belongs to the customer; other viewers may get its venue's view or a 404.
  if (/^\/api\/v1\/orders\/\{orderId\}(\/(stream|reorder))?$/.test(path)) {
    return (role) => (role === 'customer' ? 'ok' : 'any');
  }
  if (/^\/api\/v1\/(me|favorites|follows|notifications)(\/|$)/.test(path)) {
    return (role) => (role === 'guest' ? 'denied' : 'ok');
  }
  return everyone;
}

function apiEntries(openapi, ctx) {
  const entries = [];
  for (const [path, ops] of Object.entries(openapi.paths ?? {})) {
    const op = ops.get;
    if (!op) continue;
    let url = path;
    let unresolved = null;
    url = url.replace(/\{(\w+)\}/g, (_, name) => {
      const value = pathParam(path, name, ctx);
      if (!value) unresolved = name;
      return encodeURIComponent(value ?? '');
    });
    if (unresolved) {
      failures.push(`openapi    ${path} — no value for path parameter {${unresolved}}`);
      continue;
    }
    const q = queryParams(path, op, ctx);
    const full = q.size ? `${url}?${q}` : url;
    entries.push({
      kind: 'api',
      path: full,
      expect: apiExpect(path),
      stream: path.endsWith('/stream'),
    });
  }
  // A few useful variants of the public search / feed endpoints.
  const lacGeo = 'lat=36.8326&lng=10.2321';
  for (const extra of [
    `/api/v1/venues?${lacGeo}&radius=5&sort=distance`,
    `/api/v1/venues?${lacGeo}&openNow=true&sort=rating`,
    `/api/v1/venues?q=ojja&types=restaurant&minRating=3`,
    `/api/v1/venues?governorate=tunis&neighborhood=La%20Marsa&sort=price`,
    `/api/v1/home?${lacGeo}`,
    `/api/v1/home?governorate=sousse`,
    `/api/v1/events?${lacGeo}&radius=20`,
    `/api/v1/q/${SEED.venueQr}`,
    `/api/v1/q/${SEED.freeTableT1}`,
    `/api/v1/venues/${SEED.freeSlug}/menu`,
  ]) {
    entries.push({ kind: 'api', path: extra, expect: everyone });
  }
  entries.push({ kind: 'api', path: '/api/health', expect: everyone });
  entries.push({ kind: 'api', path: '/api/v1/openapi.json', expect: everyone });
  return entries;
}

// ── Main ───────────────────────────────────────────────────────────────────────────────────────
async function discover() {
  // Discovery always needs the customer and owner sessions, whatever SMOKE_ROLES says.
  for (const role of new Set([...ROLES, 'customer', 'owner'])) {
    if (role !== 'guest') sessions[role] = await signIn(role);
  }

  const myOrders = await getJson('/api/v1/me/orders?limit=5', 'customer');
  const customerOrderId = myOrders.items?.[0]?.id;
  const reviews = await getJson(`/api/v1/venues/${SEED.slug}/reviews?limit=1`, 'guest');
  const events = await getJson('/api/v1/events?limit=1', 'guest');
  const bizEvents = await getJson(
    `/api/v1/biz/venues/${SEED.venueId}/events?limit=1&scope=all`,
    'owner',
  );
  const tables = await getJson(`/api/v1/biz/venues/${SEED.venueId}/tables`, 'owner');
  const t4 = tables.items?.find((t) => t.id === 'seed_table_01_04');
  const sitemap = (await get('/sitemap.xml', { role: 'guest' })).body;
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  const listing = locs.filter((p) => /^\/(fr|ar|en)\/(?!v\/)[^/]+(\/[^/]+){0,2}$/.test(p));
  const pick = (re) => listing.filter((p) => re.test(p)).slice(0, 3);
  const listingPaths = [
    ...new Set([
      ...pick(/^\/fr\/[^/]+$/),
      ...pick(/^\/ar\/[^/]+\/[^/]+$/),
      ...pick(/^\/en\/[^/]+\/[^/]+\/[^/]+$/),
      ...pick(/^\/fr\/[^/]+\/[^/]+\/[^/]+$/),
      '/fr/cafe/tunis/la-marsa',
    ]),
  ];
  const venueHtml = (await get(`/v/${SEED.slug}`, { role: 'guest' })).body;
  const og = venueHtml.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  const ctx = {
    customerOrderId,
    reviewId: reviews.items?.[0]?.id,
    eventId: events.items?.[0]?.id,
    bizEventId: bizEvents.items?.[0]?.id,
    paymentId: 'seed_payment_subscription_1',
    serviceRequestQr: t4?.qrToken ?? SEED.tableT1,
    listingPaths,
    ogImage: og ? new URL(og, BASE).pathname + new URL(og, BASE).search : null,
  };
  for (const [k, v] of Object.entries(ctx)) {
    if (v === undefined || v === null) console.warn(`[smoke] discovery: ${k} not found`);
  }
  return ctx;
}

async function main() {
  const health = await get('/api/health', { role: 'guest' }).catch(() => ({ status: 0 }));
  if (health.status !== 200) {
    console.error(`[smoke] ${BASE}/api/health is not answering 200 — start the server first.`);
    process.exit(2);
  }
  const ctx = await discover();
  const openapi = await getJson('/api/v1/openapi.json', 'guest');
  const pages = pageEntries(ctx);
  const apis = apiEntries(openapi, ctx);

  const tasks = [];
  for (const role of ROLES) {
    for (const entry of pages) {
      for (const locale of [null, 'ar']) {
        tasks.push(async () =>
          evaluate(entry, role, locale, await get(entry.path, { role, locale })),
        );
      }
    }
    for (const entry of apis) {
      tasks.push(async () =>
        evaluate(entry, role, null, await get(entry.path, { role, stream: entry.stream })),
      );
    }
  }
  // Sign-out route last, as a guest only (GET /logout ends the session it is given).
  const started = Date.now();
  await pool(tasks, CONCURRENCY);
  const logout = await get('/logout', { role: 'guest' });
  evaluate(
    { kind: 'page', path: '/logout', expect: () => 'ok-or-redirect' },
    'guest',
    null,
    logout,
  );

  console.info(
    `\n[smoke] ${checked} checks (${pages.length} pages × 2 locales + ${apis.length} API GETs, roles: ${ROLES.join(', ')}) in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
  if (failures.length) {
    console.info(`[smoke] ${failures.length} failure(s):`);
    for (const f of failures) console.info(`  - ${f}`);
    process.exit(1);
  }
  console.info('[smoke] all good');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
