import {
  ANALYTICS_EVENT_TYPES,
  ANALYTICS_SOURCES,
  AREA_SCOPE_KINDS,
  BANNER_PLACEMENTS,
  BANNER_STATUSES,
  BOOST_STATUSES,
  BOOST_TYPES,
  EVENT_CATEGORIES,
  EVENT_STATUSES,
  GOVERNORATE_CODES,
  NOTIFICATION_TYPES,
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
  PHYSICAL_MENU_FORMATS,
  PHYSICAL_MENU_LANGUAGES,
  PHYSICAL_MENU_STATUSES,
  PLAN_CODES,
  PRICE_SLOT_FORMATS,
  REVIEW_STATUSES,
  STAFF_ROLES,
  SUBSCRIPTION_STATUSES,
  VENUE_STATUSES,
  checkPlanLimit,
  containsProfanity,
  findNeighborhood,
  getOpenStatus,
  haversineKm,
  isBoostLive,
  isInTunisia,
  isQrToken,
  isValidRRule,
  planSwapGuide,
  resolvePlanLimits,
  shippingAddressSchema,
  templateLayoutSchema,
  tilesToMillimes,
  type GovernorateCode,
} from '@ordery/shared';
import { verifyPassword } from 'better-auth/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  $Enums,
  createPrismaClient,
  getPricingConfig,
  itemSearchText,
  readDigitSlots,
  readImage,
  readTileCounts,
  readTranslations,
  venueSearchText,
  type PrismaClient,
} from '../src/index';
import {
  SEED_ADMIN,
  SEED_COUNTS,
  SEED_CUSTOMERS,
  SEED_FREE_VENUE,
  SEED_MAIN_VENUE,
  SEED_OUT_OF_SYNC_CHANGES,
  SEED_OWNERS,
  SEED_PASSWORDS,
  SEED_PHYSICAL_ORDER_IN_PRODUCTION,
  SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
  SEED_PRO_VENUE,
  SEED_STAFF,
  SEED_STAFF_INVITE,
  runSeed,
} from '../prisma/seed/index';
import { SEED_NOW, testDatabaseUrl } from './global-setup';

let prisma: PrismaClient;

beforeAll(() => {
  prisma = createPrismaClient({ url: testDatabaseUrl() });
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('schema', () => {
  it('keeps Prisma enums in sync with @ordery/shared', () => {
    const pairs: [Record<string, string>, readonly string[]][] = [
      [$Enums.StaffRole, STAFF_ROLES],
      [$Enums.VenueStatus, VENUE_STATUSES],
      [$Enums.ReviewStatus, REVIEW_STATUSES],
      [$Enums.EventStatus, EVENT_STATUSES],
      [$Enums.EventCategory, EVENT_CATEGORIES],
      [$Enums.OrderType, ORDER_TYPES],
      [$Enums.OrderStatus, ORDER_STATUSES],
      [$Enums.PaymentMethod, PAYMENT_METHODS],
      [$Enums.PaymentStatus, PAYMENT_STATUSES],
      [$Enums.PaymentPurpose, PAYMENT_PURPOSES],
      [$Enums.PlanCode, PLAN_CODES],
      [$Enums.SubscriptionStatus, SUBSCRIPTION_STATUSES],
      [$Enums.BoostType, BOOST_TYPES],
      [$Enums.BoostStatus, BOOST_STATUSES],
      [$Enums.AreaScopeKind, AREA_SCOPE_KINDS],
      [$Enums.BannerPlacement, BANNER_PLACEMENTS],
      [$Enums.BannerStatus, BANNER_STATUSES],
      [$Enums.PhysicalMenuFormat, PHYSICAL_MENU_FORMATS],
      [$Enums.PhysicalMenuStatus, PHYSICAL_MENU_STATUSES],
      [$Enums.PriceSlotFormat, PRICE_SLOT_FORMATS],
      [$Enums.PhysicalMenuLanguage, PHYSICAL_MENU_LANGUAGES],
      [$Enums.AnalyticsEventType, ANALYTICS_EVENT_TYPES],
      [$Enums.AnalyticsSource, ANALYTICS_SOURCES],
      [$Enums.NotificationType, NOTIFICATION_TYPES],
    ];
    for (const [prismaEnum, shared] of pairs) {
      expect(Object.values(prismaEnum).sort()).toEqual([...shared].sort());
    }
  });

  it('stores every money column as a 4-byte integer (millimes) and has no float money', async () => {
    const columns = await prisma.$queryRaw<
      { table_name: string; column_name: string; data_type: string }[]
    >`
      SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name <> '_prisma_migrations'`;
    const money = columns.filter((c) => /millimes/i.test(c.column_name));
    expect(money.length).toBeGreaterThanOrEqual(15);
    for (const c of money)
      expect(`${c.table_name}.${c.column_name}:${c.data_type}`).toMatch(/:integer$/);

    // The only non-integer numbers in the whole schema are coordinates and the rating average.
    const fractional = columns
      .filter((c) => ['double precision', 'real', 'numeric'].includes(c.data_type))
      .map((c) => `${c.table_name}.${c.column_name}`)
      .sort();
    expect(fractional).toEqual([
      'Neighborhood.lat',
      'Neighborhood.lng',
      'Venue.avgRating',
      'Venue.lat',
      'Venue.lng',
    ]);
  });

  it('has the indexes the spec asks for', async () => {
    const rows = await prisma.$queryRaw<{ tablename: string; indexdef: string }[]>`
      SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = current_schema()`;
    const has = (table: string, columns: string): boolean =>
      rows.some(
        (r) => r.tablename === table && r.indexdef.replace(/"/g, '').includes(`(${columns})`),
      );
    expect(has('Venue', 'slug')).toBe(true);
    expect(has('Venue', 'governorate, neighborhood')).toBe(true);
    expect(has('Venue', 'lat, lng')).toBe(true);
    expect(has('Venue', 'status')).toBe(true);
    expect(has('MenuItem', 'sectionId, order')).toBe(true);
    expect(has('Order', 'venueId, status, createdAt')).toBe(true);
    expect(has('Event', 'startsAt')).toBe(true);
    expect(has('Table', 'qrToken')).toBe(true);
  });
});

describe('seed — counts (spec §13)', () => {
  it('creates the expected number of rows', async () => {
    expect(await prisma.venue.count()).toBe(SEED_COUNTS.venues);
    expect(await prisma.venue.count({ where: { status: 'published' } })).toBe(30);
    expect(await prisma.review.count()).toBe(SEED_COUNTS.reviews);
    expect(await prisma.boost.count({ where: { status: 'active' } })).toBe(
      SEED_COUNTS.activeBoosts,
    );
    expect(await prisma.banner.count({ where: { status: 'active' } })).toBe(SEED_COUNTS.banners);
    expect(await prisma.physicalMenuTemplate.count()).toBe(SEED_COUNTS.physicalMenuTemplates);
    expect(await prisma.physicalMenuOrder.count()).toBe(SEED_COUNTS.physicalMenuOrders);
    expect(await prisma.plan.count()).toBe(3);
    expect(await prisma.business.count()).toBe(SEED_COUNTS.owners);
    expect(await prisma.user.count({ where: { role: 'admin' } })).toBe(1);
    expect(await prisma.user.count()).toBe(1 + 3 + 3 + 5);
    expect(await prisma.contentItem.count({ where: { kind: 'governorate' } })).toBe(24);
    expect(await prisma.ramadanPeriod.count({ where: { approximate: true } })).toBe(2);
    expect(await prisma.order.count()).toBeGreaterThan(100);
    expect(
      await prisma.serviceRequest.count({ where: { venueId: 'seed_venue_01', status: 'open' } }),
    ).toBe(2);
    const subs = await prisma.subscription.findMany({
      where: { status: 'active' },
      select: { plan: { select: { code: true } } },
    });
    expect(new Set(subs.map((s) => s.plan.code))).toEqual(new Set(['free', 'pro', 'premium']));
    expect(await prisma.event.count({ where: { status: 'published' } })).toBeGreaterThanOrEqual(15);
    expect(await prisma.analyticsEvent.count()).toBeGreaterThan(5000);
    expect(await prisma.notification.count()).toBeGreaterThan(10);
    expect(await prisma.auditLog.count()).toBeGreaterThan(10);
  });

  it('covers the areas listed in the spec', async () => {
    const groups = await prisma.venue.groupBy({
      by: ['governorate', 'neighborhood'],
      _count: true,
    });
    const names = groups.map((g) => g.neighborhood);
    for (const area of [
      'Lac 1',
      'Lac 2',
      'La Marsa',
      'Sidi Bou Said',
      'Ennasr',
      'Menzah',
      'Centre-ville',
      'Manouba',
      'Sousse Khezama',
    ]) {
      expect(names).toContain(area);
    }
    const governorates = new Set(groups.map((g) => g.governorate));
    expect([...governorates].sort()).toEqual(['ariana', 'manouba', 'sousse', 'tunis']);
  });

  it('has two physical orders in different statuses', async () => {
    const orders = await prisma.physicalMenuOrder.findMany({ orderBy: { id: 'asc' } });
    expect(orders.map((o) => [o.id, o.status])).toEqual([
      [SEED_PHYSICAL_ORDER_OUT_OF_SYNC, 'delivered'],
      [SEED_PHYSICAL_ORDER_IN_PRODUCTION, 'in_production'],
    ]);
  });
});

describe('seed — users & auth', () => {
  it('creates credential accounts whose hashes Better Auth accepts', async () => {
    const cases = [
      { email: SEED_ADMIN.email, password: SEED_PASSWORDS.admin },
      { email: SEED_OWNERS[0].email, password: SEED_PASSWORDS.owner },
      { email: SEED_STAFF[1].email, password: SEED_PASSWORDS.staff },
      { email: SEED_CUSTOMERS[0].email, password: SEED_PASSWORDS.customer },
    ];
    for (const c of cases) {
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: c.email },
        include: { accounts: true },
      });
      expect(user.emailVerified).toBe(true);
      const account = user.accounts.find((a) => a.providerId === 'credential');
      expect(account?.accountId).toBe(user.id);
      expect(await verifyPassword({ hash: account?.password ?? '', password: c.password })).toBe(
        true,
      );
      expect(
        await verifyPassword({ hash: account?.password ?? '', password: 'wrong-password' }),
      ).toBe(false);
    }
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SEED_ADMIN.email } });
    expect(admin.role).toBe('admin');
  });

  it('respects plan limits (free: 1 venue, ≤ 60 items, 1 menu, no ordering)', async () => {
    const businesses = await prisma.business.findMany({
      include: {
        plan: true,
        venues: {
          include: {
            menus: { include: { sections: { include: { _count: { select: { items: true } } } } } },
          },
        },
      },
    });
    expect(businesses.map((b) => b.plan.code).sort()).toEqual(['free', 'premium', 'pro']);
    for (const b of businesses) {
      const limits = resolvePlanLimits(b.plan.code, b.plan.limits);
      expect(checkPlanLimit(limits, 'venues', b.venues.length, 0).ok).toBe(true);
      for (const v of b.venues) {
        const itemCount = v.menus
          .flatMap((m) => m.sections)
          .reduce((n, s) => n + s._count.items, 0);
        expect(checkPlanLimit(limits, 'menus', v.menus.length, 0).ok).toBe(true);
        expect(checkPlanLimit(limits, 'items', itemCount, 0).ok).toBe(true);
        if (!limits.features.ordering) expect(v.acceptOrders).toBe(false);
      }
    }
    const free = await prisma.venue.findUniqueOrThrow({ where: { slug: SEED_FREE_VENUE.slug } });
    expect(free.id).toBe(SEED_FREE_VENUE.id);
    expect(free.acceptOrders).toBe(false);
    const pro = await prisma.venue.findUniqueOrThrow({ where: { slug: SEED_PRO_VENUE.slug } });
    expect(pro.id).toBe(SEED_PRO_VENUE.id);
    expect(pro.acceptOrders).toBe(true);
  });

  it('gives staff their venue roles and a pending invite', async () => {
    const staff = await prisma.venueStaff.findMany({ where: { venueId: SEED_MAIN_VENUE.id } });
    expect(staff.map((s) => s.role).sort()).toEqual(['editor', 'manager', 'waiter']);
    const invite = await prisma.staffInvite.findUniqueOrThrow({
      where: { token: SEED_STAFF_INVITE.token },
    });
    expect(invite.acceptedAt).toBeNull();
    expect(invite.expiresAt.getTime()).toBeGreaterThan(SEED_NOW.getTime());
  });
});

describe('seed — venues, menus, tables', () => {
  it('places every venue inside Tunisia, close to its neighborhood', async () => {
    const venues = await prisma.venue.findMany();
    for (const v of venues) {
      expect(isInTunisia(v)).toBe(true);
      const hood = findNeighborhood(v.governorate as GovernorateCode, v.neighborhood);
      expect(hood, `${v.name} → ${v.neighborhood}`).toBeDefined();
      if (hood) expect(haversineKm(v, hood)).toBeLessThan(1);
      expect(GOVERNORATE_CODES).toContain(v.governorate);
      expect(v.searchText).toBe(venueSearchText(v));
      expect(readImage(v.coverImage)).not.toBeNull();
      expect(readTranslations(v.description).ar).toBeTruthy();
      expect(v.priceLevel).toBeGreaterThanOrEqual(1);
      expect(v.priceLevel).toBeLessThanOrEqual(4);
    }
    // Effective level = owner override ?? derived level: the seed spans all four.
    expect([...new Set(venues.map((v) => v.priceLevelOverride ?? v.priceLevel))].sort()).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it('gives every venue opening hours, some past midnight, and computes an open status', async () => {
    const venues = await prisma.venue.findMany({
      include: { openingHours: true, specialHours: true },
    });
    let pastMidnight = 0;
    for (const v of venues) {
      expect(v.openingHours.length).toBeGreaterThanOrEqual(6);
      if (v.openingHours.some((h) => h.closesNextDay)) pastMidnight += 1;
      const status = getOpenStatus({
        weekly: v.openingHours,
        special: v.specialHours.map((s) => ({
          date: s.date,
          closed: s.closed,
          opens: s.opens ?? undefined,
          closes: s.closes ?? undefined,
          closesNextDay: s.closesNextDay,
        })),
        now: SEED_NOW,
      });
      expect(typeof status.isOpen).toBe('boolean');
    }
    expect(pastMidnight).toBeGreaterThanOrEqual(8);
  });

  it('builds bilingual menus with integer prices in the spec ranges', async () => {
    const items = await prisma.menuItem.findMany({ include: { variants: true, options: true } });
    expect(items.length).toBeGreaterThan(900);
    for (const item of items) {
      const name = readTranslations(item.name);
      expect(name.fr && name.ar && name.en).toBeTruthy();
      expect(Number.isInteger(item.priceMillimes)).toBe(true);
      expect(item.priceMillimes % 100).toBe(0);
      expect(item.priceMillimes).toBeGreaterThan(0);
      expect(item.searchText).toBe(itemSearchText(item.name));
    }
    const express = items.filter((i) => readTranslations(i.name).fr === 'Express');
    expect(express.length).toBeGreaterThan(10);
    for (const e of express) {
      expect(e.priceMillimes).toBeGreaterThanOrEqual(1800);
      expect(e.priceMillimes).toBeLessThanOrEqual(3500);
    }
    expect(items.some((i) => i.variants.length > 0)).toBe(true);
    expect(items.some((i) => i.options.length > 0)).toBe(true);
    for (const dish of [
      'Ojja merguez',
      'Lablabi',
      'Chapati',
      'Makloub',
      'Kafteji',
      "Brik à l'œuf",
      'Bambalouni',
      'Citronnade',
      'Thé aux pignons',
    ]) {
      expect(
        items.some((i) => readTranslations(i.name).fr === dish),
        dish,
      ).toBe(true);
    }
    expect(
      await prisma.menu.count({ where: { activeFrom: { not: null } } }),
    ).toBeGreaterThanOrEqual(2);
  });

  it('uses random 22-char QR tokens, plus the documented fixed ones', async () => {
    const tables = await prisma.table.findMany();
    const venues = await prisma.venue.findMany({ select: { qrToken: true } });
    const tokens = [...tables.map((t) => t.qrToken), ...venues.map((v) => v.qrToken)];
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const token of tokens) expect(isQrToken(token), token).toBe(true);

    const t1 = await prisma.table.findUniqueOrThrow({
      where: { qrToken: SEED_MAIN_VENUE.tableT1.qrToken },
      include: { venue: true },
    });
    expect(t1.id).toBe(SEED_MAIN_VENUE.tableT1.id);
    expect(t1.label).toBe('T1');
    expect(t1.zone).toBe('Terrasse');
    expect(t1.venue.slug).toBe(SEED_MAIN_VENUE.slug);
    expect(t1.venue.acceptOrders).toBe(true);
    const t2 = await prisma.table.findUniqueOrThrow({
      where: { qrToken: SEED_MAIN_VENUE.tableT2.qrToken },
    });
    expect(t2.label).toBe('T2');
    const freeT1 = await prisma.table.findUniqueOrThrow({
      where: { qrToken: SEED_FREE_VENUE.tableT1.qrToken },
    });
    expect(freeT1.venueId).toBe(SEED_FREE_VENUE.id);
    const main = await prisma.venue.findUniqueOrThrow({
      where: { qrToken: SEED_MAIN_VENUE.qrToken },
    });
    expect(main.id).toBe(SEED_MAIN_VENUE.id);
    // No seeded order sits on the tables reserved for e2e tests.
    expect(await prisma.order.count({ where: { tableId: { in: [t1.id, t2.id] } } })).toBe(0);
  });
});

describe('seed — reviews, orders, events', () => {
  it('keeps avgRating / reviewCount / followerCount / helpfulCount consistent', async () => {
    const venues = await prisma.venue.findMany({
      include: { reviews: true, _count: { select: { follows: true } } },
    });
    for (const v of venues) {
      const visible = v.reviews.filter((r) => r.status === 'visible');
      expect(v.reviewCount).toBe(visible.length);
      const avg = visible.reduce((s, r) => s + r.rating, 0) / visible.length;
      expect(v.avgRating).toBeCloseTo(avg, 2);
      expect(v.followerCount).toBe(v._count.follows);
    }
    const reviews = await prisma.review.findMany({
      include: { _count: { select: { helpfuls: true } }, reply: true },
    });
    for (const r of reviews) {
      expect(r.helpfulCount).toBe(r._count.helpfuls);
      expect(r.rating).toBeGreaterThanOrEqual(1);
      expect(r.rating).toBeLessThanOrEqual(5);
      if (r.status === 'visible' && r.text) expect(containsProfanity(r.text), r.text).toBe(false);
      if (r.reply) expect(r.reply.createdAt.getTime()).toBeGreaterThan(r.createdAt.getTime());
    }
    expect(reviews.filter((r) => r.reply).length).toBeGreaterThan(30);
    expect(reviews.filter((r) => r.status === 'flagged').length).toBe(2);
    expect(reviews.filter((r) => r.status === 'hidden').length).toBe(2);
    expect(new Set(reviews.map((r) => r.rating)).size).toBeGreaterThanOrEqual(4);
    expect(await prisma.reviewReport.count({ where: { resolvedAt: null } })).toBe(2);
  });

  it('creates past orders whose totals match their lines, and 3 live orders on the demo venue', async () => {
    const orders = await prisma.order.findMany({ include: { items: true } });
    for (const o of orders) {
      const total = o.items.reduce((s, i) => s + i.unitMillimes * i.qty, 0);
      expect(o.totalMillimes).toBe(total);
      expect(o.items.length).toBeGreaterThan(0);
      expect(o.createdAt.getTime()).toBeLessThanOrEqual(SEED_NOW.getTime());
      if (!o.userId) expect(o.guestName && o.guestPhone).toBeTruthy();
      if (o.type === 'dine_in') expect(o.tableId).not.toBeNull();
    }
    const live = orders.filter((o) =>
      ['pending', 'accepted', 'preparing', 'ready'].includes(o.status),
    );
    expect(live.map((o) => o.status).sort()).toEqual(['pending', 'preparing', 'ready']);
    expect(live.every((o) => o.venueId === SEED_MAIN_VENUE.id)).toBe(true);
    const konnect = orders.filter((o) => o.paymentMethod === 'konnect');
    expect(await prisma.payment.count({ where: { purpose: 'order' } })).toBe(konnect.length);
  });

  it('schedules upcoming events, including weekly football nights with a valid RRULE', async () => {
    const events = await prisma.event.findMany();
    const football = events.filter((e) => e.category === 'football_match');
    expect(football.length).toBeGreaterThanOrEqual(4);
    for (const e of football) expect(e.rrule && isValidRRule(e.rrule)).toBe(true);
    expect(events.some((e) => e.category === 'live_music')).toBe(true);
    const upcoming = events.filter(
      (e) => e.status === 'published' && (e.rrule || e.startsAt.getTime() > SEED_NOW.getTime()),
    );
    expect(upcoming.length).toBeGreaterThanOrEqual(15);
    for (const e of events) expect(e.endsAt.getTime()).toBeGreaterThan(e.startsAt.getTime());
    expect(
      events
        .filter((e) => e.status === 'archived')
        .every((e) => e.endsAt.getTime() < SEED_NOW.getTime()),
    ).toBe(true);
  });
});

describe('seed — monetization', () => {
  it('has 4 live boosts (one per type) with paid payments and consistent counters', async () => {
    const boosts = await prisma.boost.findMany({ where: { status: 'active' } });
    expect(boosts.map((b) => b.type).sort()).toEqual([
      'event_highlight',
      'featured_home',
      'map_pin',
      'top_search',
    ]);
    for (const b of boosts) {
      expect(isBoostLive(b, SEED_NOW)).toBe(true);
      const payment = await prisma.payment.findFirstOrThrow({
        where: { purpose: 'boost', refId: b.id },
      });
      expect(payment.status).toBe('paid');
      expect(payment.amountMillimes).toBe(b.priceMillimes);
      const impressions = await prisma.analyticsEvent.count({
        where: { type: 'boost_impression', meta: { path: ['boostId'], equals: b.id } },
      });
      const clicks = await prisma.analyticsEvent.count({
        where: { type: 'boost_click', meta: { path: ['boostId'], equals: b.id } },
      });
      expect(b.impressions).toBe(impressions);
      expect(b.clicks).toBe(clicks);
    }
    const highlight = boosts.find((b) => b.type === 'event_highlight');
    expect(highlight?.eventId).toBeTruthy();
    const main = boosts.find((b) => b.type === 'featured_home');
    expect(main?.venueId).toBe(SEED_MAIN_VENUE.id);
    expect(main?.scopeKey).toBe('hood:tunis:lac 1');
  });

  it('has one live banner', async () => {
    const banner = await prisma.banner.findFirstOrThrow({ where: { status: 'active' } });
    expect(banner.startsAt.getTime()).toBeLessThan(SEED_NOW.getTime());
    expect(banner.endsAt.getTime()).toBeGreaterThan(SEED_NOW.getTime());
    expect(readImage(banner.image)).not.toBeNull();
  });

  it('stores a valid pricing config', async () => {
    const pricing = await getPricingConfig(prisma);
    expect(pricing.boost.prices.featured_home[7]).toBe(29_000);
    expect(pricing.physicalMenu.spareKit).toBe(3);
    const plans = await prisma.plan.findMany();
    const price = Object.fromEntries(plans.map((p) => [p.code, p.priceMillimesMonthly]));
    expect(price).toEqual({ free: 0, pro: 39_000, premium: 89_000 });
  });
});

describe('seed — physical menus & Swap Guide', () => {
  it('has 4 templates with valid layouts', async () => {
    const templates = await prisma.physicalMenuTemplate.findMany();
    expect(templates.map((t) => t.format).sort()).toEqual([
      'sticker',
      'table_stand',
      'tent_card',
      'wall_board',
    ]);
    for (const t of templates) expect(templateLayoutSchema.safeParse(t.layout).success).toBe(true);
  });

  it('marks the delivered wall board out of sync with exactly 3 price changes', async () => {
    const order = await prisma.physicalMenuOrder.findUniqueOrThrow({
      where: { id: SEED_PHYSICAL_ORDER_OUT_OF_SYNC },
      include: { slots: { include: { item: true, variant: true }, orderBy: { slotIndex: 'asc' } } },
    });
    expect(order.venueId).toBe(SEED_MAIN_VENUE.id);
    expect(order.status).toBe('delivered');
    expect(order.outOfSyncCount).toBe(SEED_COUNTS.outOfSyncSlots);
    expect(order.layoutChanged).toBe(false);
    expect(shippingAddressSchema.safeParse(order.shippingAddress).success).toBe(true);
    expect(readDigitSlots(order.digitSlots)).toHaveLength(order.slots.length);

    // Slots still show the printed (old) prices…
    for (const slot of order.slots) {
      expect(tilesToMillimes(slot.currentTiles, order.priceFormat)).toBe(slot.printedMillimes);
    }
    // …and the real Swap Guide engine finds exactly the 3 changed prices.
    const plan = planSwapGuide(
      order.slots.map((s) => ({
        slotId: s.id,
        currentTiles: s.currentTiles,
        newMillimes: s.variant?.priceMillimes ?? s.item?.priceMillimes ?? -1,
      })),
      order.priceFormat,
      order.slotWidth,
      readTileCounts(order.spareInventory),
    );
    expect(plan.outOfSyncCount).toBe(3);
    expect(plan.errorCount).toBe(0);
    expect(plan.needsRefill).toBe(false);
    const changed = plan.slots.filter((s) => s.ok && s.diff.changed);
    const summary = changed
      .map((s) => (s.ok ? `${s.diff.currentTiles}→${s.diff.newTiles}` : ''))
      .sort();
    expect(summary).toEqual(['_4,500→_5,000', '_5,000→_5,500', '_9,500→10,500']);

    // The matching PriceChange rows were logged after the delivery.
    const changes = await prisma.priceChange.findMany({
      where: { venueId: SEED_MAIN_VENUE.id, changedAt: { gt: order.deliveredAt ?? new Date(0) } },
      orderBy: { changedAt: 'asc' },
    });
    expect(changes.map((c) => [c.oldMillimes, c.newMillimes])).toEqual(
      SEED_OUT_OF_SYNC_CHANGES.map((c) => [c.oldMillimes, c.newMillimes]),
    );
    for (const c of changes) {
      const item = await prisma.menuItem.findUniqueOrThrow({ where: { id: c.itemId ?? '' } });
      expect(item.priceMillimes).toBe(c.newMillimes);
    }
    const sqlCount = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM "PhysicalMenuSlot" s
      LEFT JOIN "MenuItem" i ON i.id = s."itemId"
      LEFT JOIN "ItemVariant" v ON v.id = s."variantId"
      WHERE s."physicalMenuOrderId" = ${SEED_PHYSICAL_ORDER_OUT_OF_SYNC}
        AND COALESCE(v."priceMillimes", i."priceMillimes") <> s."printedMillimes"`;
    expect(sqlCount[0]?.n).toBe(3);
  });

  it('keeps the in-production table stands in sync', async () => {
    const order = await prisma.physicalMenuOrder.findUniqueOrThrow({
      where: { id: SEED_PHYSICAL_ORDER_IN_PRODUCTION },
      include: { slots: { include: { item: true, variant: true } }, template: true },
    });
    expect(order.template?.format).toBe('table_stand');
    expect(order.quantity).toBe(12);
    expect(order.paymentStatus).toBe('paid');
    expect(order.slots.length).toBeGreaterThan(5);
    expect(order.slots.length).toBeLessThanOrEqual(18);
    for (const s of order.slots) {
      expect(s.variant?.priceMillimes ?? s.item?.priceMillimes).toBe(s.printedMillimes);
    }
    const payments = await prisma.payment.findMany({ where: { purpose: 'physical_menu' } });
    expect(payments).toHaveLength(2);
    expect(payments.every((p) => p.status === 'paid')).toBe(true);
  });
});

describe('seed — idempotency', () => {
  it('can run again and produce the same data', async () => {
    const before = {
      venues: await prisma.venue.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, slug: true, avgRating: true, qrToken: true, priceLevel: true },
      }),
      items: await prisma.menuItem.count(),
      orders: await prisma.order.aggregate({ _sum: { totalMillimes: true }, _count: true }),
      analytics: await prisma.analyticsEvent.count(),
    };
    await runSeed(prisma, { now: SEED_NOW });
    const after = {
      venues: await prisma.venue.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, slug: true, avgRating: true, qrToken: true, priceLevel: true },
      }),
      items: await prisma.menuItem.count(),
      orders: await prisma.order.aggregate({ _sum: { totalMillimes: true }, _count: true }),
      analytics: await prisma.analyticsEvent.count(),
    };
    expect(after).toEqual(before);
    expect(await prisma.user.count()).toBe(12);
  });
});
