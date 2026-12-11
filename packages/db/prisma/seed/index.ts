/**
 * Tawla demo seed (spec §13). Deterministic (seeded PRNG + fixed ids); the only moving part is
 * "now", so events, boosts and orders are always relative to the time of seeding.
 * Idempotent: every table is truncated first.
 */
import {
  AMENITIES,
  AMENITY_LABELS,
  DEFAULT_BOOST_PRICING,
  DEFAULT_PLAN_LIMITS,
  DEFAULT_PLAN_PRICES_MILLIMES,
  GOVERNORATES,
  NEIGHBORHOODS,
  PLAN_CODES,
  RAMADAN_DATES_APPROX,
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  addDaysToLocalDate,
  areaScopeKey,
  boostEnd,
  buildRRule,
  computeDigitKit,
  computePhysicalMenuPrice,
  computeSlotWidth,
  derivePriceLevel,
  findNeighborhood,
  orderTotal,
  physicalMenuTemplateSchema,
  planSwapGuide,
  priceToTiles,
  quoteBoost,
  shippingAddressSchema,
  slugify,
  unitWithOptions,
  type AreaScope,
  type BoostDurationDays,
  type BoostType,
  type PlanCode,
} from '@tawla/shared';
import { hashPassword } from 'better-auth/crypto';
import {
  DEFAULT_BANNER_PRICING,
  DEFAULT_PRICING_CONFIG,
  PLATFORM_CONFIG_KEYS,
} from '../../src/config';
import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { itemSearchText, venueSearchText } from '../../src/json';
import {
  SEED_ADMIN,
  SEED_CUSTOMERS,
  SEED_FREE_VENUE,
  SEED_MAIN_VENUE,
  SEED_OUT_OF_SYNC_CHANGES,
  SEED_OWNERS,
  SEED_PASSWORDS,
  SEED_PHYSICAL_ORDER_IN_PRODUCTION,
  SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
  SEED_STAFF,
  SEED_STAFF_INVITE,
} from './constants';
import { OPTION_GROUP_TRANSLATIONS, SECTIONS, SECTIONS_BY_TYPE, SECTION_ORDER, type ItemDef } from './menu-data';
import { GUEST_NAMES, ORDER_NOTES, REPLY_TEXTS, REVIEW_TEXTS } from './texts';
import { chunk, createClock, createRng, image, must, pad2, pad3, round100 } from './util';
import { HOURS, VENUES, type VenueDef } from './venues-data';

export * from './constants';

export interface SeedOptions {
  /** Reference time (default: now). Events, boosts and orders are generated relative to it. */
  now?: Date;
  log?: (message: string) => void;
}

export interface SeedSummary {
  users: number;
  venues: number;
  menuItems: number;
  tables: number;
  events: number;
  reviews: number;
  orders: number;
  boosts: number;
  analyticsEvents: number;
  outOfSyncSlots: number;
}

type Json = Prisma.InputJsonValue;
/** Strips class instances / readonly types so any plain value can go in a Json column. */
const json = (value: unknown): Json => JSON.parse(JSON.stringify(value)) as Json;

interface SeedVariant {
  id: string;
  fr: string;
  ar: string;
  en: string;
  priceMillimes: number;
}
interface SeedOption {
  id: string;
  group: string;
  fr: string;
  ar: string;
  en: string;
  extraMillimes: number;
}
interface SeedItem {
  id: string;
  venueN: number;
  menuId: string;
  sectionId: string;
  sectionKey: string;
  def: ItemDef;
  priceMillimes: number;
  available: boolean;
  variants: SeedVariant[];
  options: SeedOption[];
}
interface SeedTable {
  id: string;
  venueN: number;
  label: string;
}

const SEED_FREE_VENUE_N = Number(SEED_FREE_VENUE.id.slice(-2));
const venueId = (n: number): string => `seed_venue_${pad2(n)}`;
const ownerOf = (v: VenueDef) => must(SEED_OWNERS[v.owner - 1], `owner ${v.owner}`);
const planOf = (v: VenueDef): PlanCode => ownerOf(v).plan;

export async function truncateAll(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.tablename.replace(/"/g, '""')}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export async function runSeed(
  prisma: PrismaClient,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  const log = options.log ?? (() => undefined);
  const clock = createClock(options.now ?? new Date());
  const { now } = clock;
  const rng = createRng(20_260_101);

  log('Truncating tables');
  await truncateAll(prisma);

  // ── Plans ──────────────────────────────────────────────────────────────────
  const planNames: Record<PlanCode, { fr: string; ar: string; en: string }> = {
    free: { fr: 'Gratuit', ar: 'مجاني', en: 'Free' },
    pro: { fr: 'Pro', ar: 'برو', en: 'Pro' },
    premium: { fr: 'Premium', ar: 'بريميوم', en: 'Premium' },
  };
  const planId = (code: PlanCode): string => `seed_plan_${code}`;
  await prisma.plan.createMany({
    data: PLAN_CODES.map((code, i) => ({
      id: planId(code),
      code,
      name: planNames[code],
      priceMillimesMonthly: DEFAULT_PLAN_PRICES_MILLIMES[code],
      limits: json(DEFAULT_PLAN_LIMITS[code]),
      sortOrder: i,
    })),
  });

  // ── Platform config & admin-editable content ───────────────────────────────
  await prisma.platformConfig.createMany({
    data: [
      { key: PLATFORM_CONFIG_KEYS.pricing, value: json(DEFAULT_PRICING_CONFIG) },
      { key: PLATFORM_CONFIG_KEYS.bannerPricing, value: json(DEFAULT_BANNER_PRICING) },
    ],
  });
  await prisma.contentItem.createMany({
    data: [
      ...GOVERNORATES.map((g, i) => ({
        kind: 'governorate',
        code: g.code,
        label: { fr: g.nameFr, ar: g.nameAr, en: g.nameEn },
        data: { slug: g.slug, lat: g.lat, lng: g.lng },
        sortOrder: i,
      })),
      ...AMENITIES.map((code, i) => ({
        kind: 'amenity',
        code,
        label: json(AMENITY_LABELS[code]),
        sortOrder: i,
      })),
      ...VENUE_TYPES.map((code, i) => ({
        kind: 'venue_type',
        code,
        label: json(VENUE_TYPE_LABELS[code]),
        sortOrder: i,
      })),
    ],
  });
  await prisma.neighborhood.createMany({
    data: NEIGHBORHOODS.map((h) => ({
      governorate: h.governorate,
      city: h.city,
      name: h.name,
      nameAr: h.nameAr,
      slug: h.slug,
      lat: h.lat,
      lng: h.lng,
    })),
  });

  // Ramadan dates for the current and the next year (approximate until the admin confirms them).
  const ramadanYears = [clock.year, clock.year + 1];
  const ramadanPeriods = ramadanYears.map((year) => {
    const known = RAMADAN_DATES_APPROX.find((p) => p.year === year);
    if (known) return { year, start: known.start, end: known.end };
    // The lunar year is ~10.9 days shorter: extrapolate from the closest known year.
    const base = must(RAMADAN_DATES_APPROX[RAMADAN_DATES_APPROX.length - 1], 'ramadan dates');
    const shift = Math.round((year - base.year) * 354.37);
    const start = addDaysToLocalDate(base.start, shift);
    return { year: Number(start.slice(0, 4)), start, end: addDaysToLocalDate(start, 29) };
  });
  await prisma.ramadanPeriod.createMany({
    data: ramadanPeriods.map((p) => ({
      year: p.year,
      startsOn: clock.dateOnly(p.start),
      endsOn: clock.dateOnly(p.end),
      approximate: true,
    })),
    skipDuplicates: true,
  });

  // ── Users & credential accounts (Better Auth scrypt hashes) ────────────────
  log('Creating users');
  const hashes = {
    admin: await hashPassword(SEED_PASSWORDS.admin),
    owner: await hashPassword(SEED_PASSWORDS.owner),
    staff: await hashPassword(SEED_PASSWORDS.staff),
    customer: await hashPassword(SEED_PASSWORDS.customer),
  };
  interface SeedUser {
    id: string;
    email: string;
    name: string;
    phone: string | null;
    role: 'admin' | 'customer';
    locale: string;
    hash: string;
    joinedDaysAgo: number;
  }
  const users: SeedUser[] = [
    {
      ...SEED_ADMIN,
      phone: null,
      role: 'admin',
      locale: 'fr',
      hash: hashes.admin,
      joinedDaysAgo: 400,
    },
    ...SEED_OWNERS.map((o, i) => ({
      id: o.id,
      email: o.email,
      name: o.name,
      phone: o.phone,
      role: 'customer' as const,
      locale: 'fr',
      hash: hashes.owner,
      joinedDaysAgo: 320 - i * 40,
    })),
    ...SEED_STAFF.map((s, i) => ({
      id: s.id,
      email: s.email,
      name: s.name,
      phone: s.phone,
      role: 'customer' as const,
      locale: 'fr',
      hash: hashes.staff,
      joinedDaysAgo: 200 - i * 20,
    })),
    ...SEED_CUSTOMERS.map((c, i) => ({
      id: c.id,
      email: c.email,
      name: c.name,
      phone: c.phone,
      role: 'customer' as const,
      locale: c.locale,
      hash: hashes.customer,
      joinedDaysAgo: 260 - i * 30,
    })),
  ];
  await prisma.user.createMany({
    data: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      emailVerified: true,
      image: `https://picsum.photos/seed/tawla-avatar-${u.id}/200/200`,
      role: u.role,
      phoneNumber: u.phone,
      phoneNumberVerified: u.phone !== null,
      locale: u.locale,
      notificationPrefs: { push: true, email: true, orders: true, events: true, reviews: true },
      createdAt: clock.daysAgo(u.joinedDaysAgo),
    })),
  });
  await prisma.account.createMany({
    data: users.map((u) => ({
      id: `seed_account_${u.id.replace('seed_user_', '')}`,
      accountId: u.id,
      providerId: 'credential',
      userId: u.id,
      password: u.hash,
      createdAt: clock.daysAgo(u.joinedDaysAgo),
    })),
  });
  await prisma.pushToken.create({
    data: {
      userId: SEED_CUSTOMERS[0].id,
      token: 'ExponentPushToken[seed-customer1-device]',
      platform: 'android',
    },
  });

  // ── Businesses & subscriptions ─────────────────────────────────────────────
  await prisma.business.createMany({
    data: SEED_OWNERS.map((o, i) => ({
      id: o.businessId,
      ownerId: o.id,
      legalName: o.legalName,
      displayName: o.displayName,
      taxId: o.taxId,
      phone: o.phone,
      email: o.email,
      planId: planId(o.plan),
      verified: o.plan !== 'free',
      createdAt: clock.daysAgo(310 - i * 40),
    })),
  });
  await prisma.subscription.createMany({
    data: SEED_OWNERS.map((o) => ({
      id: `seed_subscription_${o.businessId.slice(-1)}`,
      businessId: o.businessId,
      planId: planId(o.plan),
      status: 'active' as const,
      currentPeriodStart: clock.daysAgo(12),
      currentPeriodEnd: o.plan === 'free' ? clock.inDays(3650) : clock.inDays(18),
    })),
  });
  const payments: Prisma.PaymentCreateManyInput[] = SEED_OWNERS.filter(
    (o) => o.plan !== 'free',
  ).map((o) => ({
    id: `seed_payment_subscription_${o.businessId.slice(-1)}`,
    provider: 'konnect',
    purpose: 'subscription',
    refId: `seed_subscription_${o.businessId.slice(-1)}`,
    amountMillimes: DEFAULT_PLAN_PRICES_MILLIMES[o.plan],
    status: 'paid',
    providerRef: `seed-konnect-sub-${o.businessId.slice(-1)}`,
    userId: o.id,
    businessId: o.businessId,
    meta: { plan: o.plan },
    paidAt: clock.daysAgo(12),
    createdAt: clock.daysAgo(12),
  }));

  // ── Venues ─────────────────────────────────────────────────────────────────
  log('Creating venues, hours, photos and tables');
  const usedTokens = new Set<string>([
    SEED_MAIN_VENUE.qrToken,
    SEED_MAIN_VENUE.tableT1.qrToken,
    SEED_MAIN_VENUE.tableT2.qrToken,
    SEED_FREE_VENUE.tableT1.qrToken,
  ]);
  const newToken = (): string => {
    for (;;) {
      const t = rng.token(22);
      if (!usedTokens.has(t)) {
        usedTokens.add(t);
        return t;
      }
    }
  };

  const venueRows: Prisma.VenueCreateManyInput[] = [];
  const hoursRows: Prisma.OpeningHoursCreateManyInput[] = [];
  const photoRows: Prisma.PhotoCreateManyInput[] = [];
  const tableRows: Prisma.TableCreateManyInput[] = [];
  const tables: SeedTable[] = [];
  const createdDaysAgo = new Map<number, number>();

  for (const v of VENUES) {
    const hood = must(
      findNeighborhood(v.governorate, v.neighborhood),
      `neighborhood ${v.neighborhood}`,
    );
    const plan = planOf(v);
    const canOrder = DEFAULT_PLAN_LIMITS[plan].features.ordering && v.ordering === true;
    // The 4 most recent venues feed "New on Tawla".
    const created = [30, 27, 25, 18].includes(v.n) ? rng.int(3, 20) : rng.int(45, 290);
    createdDaysAgo.set(v.n, created);
    const id = venueId(v.n);
    venueRows.push({
      id,
      businessId: ownerOf(v).businessId,
      slug: slugify(v.name),
      name: v.name,
      types: v.types,
      description: { fr: v.descFr, ar: v.descAr, en: v.descEn },
      governorate: v.governorate,
      city: hood.city,
      neighborhood: hood.name,
      address: v.address,
      lat: Number((hood.lat + v.dLat / 10_000).toFixed(6)),
      lng: Number((hood.lng + v.dLng / 10_000).toFixed(6)),
      phone: `+2167${pad2(v.n)}${pad2(10 + v.n)}${pad3(100 + v.n * 7)}`.slice(0, 12),
      whatsapp:
        v.n % 3 === 0
          ? null
          : `+2165${pad2(v.n)}${pad2(20 + v.n)}${pad3(200 + v.n * 3)}`.slice(0, 12),
      instagram: v.instagram ?? null,
      facebook: v.n % 2 === 0 ? slugify(v.name).replace(/-/g, '') : null,
      coverImage: image(`tawla-cover-${v.n}`),
      logo: image(`tawla-logo-${v.n}`, 'square'),
      amenities: v.amenities,
      priceLevelOverride: v.priceLevelOverride ?? null,
      status: 'published',
      verified: v.verified === true,
      qrToken: v.n === 1 ? SEED_MAIN_VENUE.qrToken : newToken(),
      acceptOrders: canOrder,
      acceptDineIn: true,
      acceptPickup: canOrder && v.pickup === true,
      minOrderMillimes: v.pickup ? 3000 : 0,
      pickupPrepMinutes: v.types.includes('restaurant') ? 25 : 12,
      taxServiceNote: v.priceTier >= 80 ? 'Service 10 % non compris' : 'Prix TTC, service compris',
      languages: ['fr', 'ar', 'en'],
      themeColor: v.themeColor,
      resetAvailabilityAtMidnight: v.n % 2 === 1,
      searchText: venueSearchText({ name: v.name, neighborhood: hood.name, city: hood.city }),
      publishedAt: clock.daysAgo(created - 1),
      createdAt: clock.daysAgo(created),
    });

    for (const [weekday, opens, closes, closesNextDay] of HOURS[v.hours]) {
      hoursRows.push({
        venueId: id,
        weekday,
        opens,
        closes,
        closesNextDay: closesNextDay === true,
      });
    }

    const photoCount = v.n === 1 ? 6 : rng.int(3, 5);
    const captions = [
      'La salle',
      'La terrasse',
      'Nos spécialités',
      'Le comptoir',
      "L'ambiance du soir",
      'Vue extérieure',
    ];
    for (let p = 0; p < photoCount; p += 1) {
      photoRows.push({
        venueId: id,
        url: image(`tawla-venue-${v.n}-photo-${p + 1}`),
        caption: captions[p] ?? null,
        order: p,
      });
    }

    const tableCount = v.n === 1 ? 12 : v.n === SEED_FREE_VENUE_N ? 6 : rng.int(5, 14);
    const hasTerrace = v.amenities.includes('terrace');
    for (let t = 1; t <= tableCount; t += 1) {
      const label = `T${t}`;
      const zone = hasTerrace && t <= Math.ceil(tableCount / 2) ? 'Terrasse' : 'Salle';
      let qrToken = newToken();
      if (v.n === 1 && t === 1) qrToken = SEED_MAIN_VENUE.tableT1.qrToken;
      if (v.n === 1 && t === 2) qrToken = SEED_MAIN_VENUE.tableT2.qrToken;
      if (v.n === SEED_FREE_VENUE_N && t === 1) qrToken = SEED_FREE_VENUE.tableT1.qrToken;
      const tableIdValue = `seed_table_${pad2(v.n)}_${pad2(t)}`;
      tableRows.push({ id: tableIdValue, venueId: id, label, zone, qrToken, order: t });
      tables.push({ id: tableIdValue, venueN: v.n, label });
    }
  }

  // ── Menus ──────────────────────────────────────────────────────────────────
  const menuRows: Prisma.MenuCreateManyInput[] = [];
  const sectionRows: Prisma.MenuSectionCreateManyInput[] = [];
  const itemRows: Prisma.MenuItemCreateManyInput[] = [];
  const variantRows: Prisma.ItemVariantCreateManyInput[] = [];
  const optionRows: Prisma.ItemOptionCreateManyInput[] = [];
  const items: SeedItem[] = [];
  const forcedOldPrices = new Map<string, number>(
    SEED_OUT_OF_SYNC_CHANGES.map((c) => [c.itemKey, c.oldMillimes]),
  );

  for (const v of VENUES) {
    const nn = pad2(v.n);
    const plan = planOf(v);
    const wanted = new Set(v.types.flatMap((t) => SECTIONS_BY_TYPE[t]));
    const sectionKeys = SECTION_ORDER.filter((k) => wanted.has(k));
    const splitBreakfast = v.types.includes('brunch') && plan !== 'free';

    const mainMenuId = `seed_menu_${nn}_1`;
    menuRows.push({
      id: mainMenuId,
      venueId: venueId(v.n),
      name: 'Carte',
      isDefault: true,
      order: 0,
    });
    const breakfastMenuId = `seed_menu_${nn}_2`;
    if (splitBreakfast) {
      menuRows.push({
        id: breakfastMenuId,
        venueId: venueId(v.n),
        name: 'Petit-déjeuner & brunch',
        isDefault: false,
        activeFrom: '07:00',
        activeTo: '12:00',
        order: 1,
      });
    }

    let sectionOrder = 0;
    for (const key of sectionKeys) {
      const section = must(SECTIONS[key], `section ${key}`);
      const menuId = splitBreakfast && key === 'breakfast' ? breakfastMenuId : mainMenuId;
      const sectionId = `seed_sec_${nn}_${key}`;
      sectionRows.push({
        id: sectionId,
        menuId,
        name: { fr: section.fr, ar: section.ar, en: section.en },
        order: sectionOrder,
      });
      sectionOrder += 1;

      let itemOrder = 0;
      for (const def of section.items) {
        // Every venue keeps its signature items; the rest varies. The demo venue has the full list.
        if (v.n !== 1 && !def.core && rng.chance(0.18)) continue;
        const jitter = (rng.next() - 0.5) * 0.12;
        const ratio = Math.min(1, Math.max(0, v.priceTier / 100 + jitter));
        let base = round100(def.min + (def.max - def.min) * ratio);
        if (v.n === 1) base = forcedOldPrices.get(def.key) ?? base;

        const itemId = `seed_item_${nn}_${def.key}`;
        const variants: SeedVariant[] = (def.variants ?? []).map((variant, i) => {
          const id = `seed_var_${nn}_${def.key}_${i + 1}`;
          const priceMillimes = base + variant.add;
          variantRows.push({
            id,
            itemId,
            name: variant.fr,
            nameAr: variant.ar,
            nameEn: variant.en,
            priceMillimes,
            order: i,
          });
          return { id, fr: variant.fr, ar: variant.ar, en: variant.en, priceMillimes };
        });
        const itemOptions: SeedOption[] = (def.options ?? []).map((option, i) => {
          const id = `seed_opt_${nn}_${def.key}_${i + 1}`;
          optionRows.push({
            id,
            itemId,
            group: option.group,
            groupAr: OPTION_GROUP_TRANSLATIONS[option.group]?.ar ?? null,
            groupEn: OPTION_GROUP_TRANSLATIONS[option.group]?.en ?? null,
            name: option.fr,
            nameAr: option.ar,
            nameEn: option.en,
            extraMillimes: option.extra,
            maxSelectable: option.max,
            order: i,
          });
          return { id, group: option.group, fr: option.fr, ar: option.ar, en: option.en, extraMillimes: option.extra };
        });

        const available = v.n === 1 || def.core ? true : !rng.chance(0.04);
        const name = { fr: def.fr, ar: def.ar, en: def.en };
        const withPhoto = (v.n === 1 && def.core === true) || rng.chance(0.4);
        itemRows.push({
          id: itemId,
          sectionId,
          name,
          description: def.desc ?? undefined,
          priceMillimes: base,
          photo: withPhoto ? image(`tawla-item-${def.key}-${v.n % 5}`) : undefined,
          tags: def.tags ?? [],
          allergens: def.allergens ?? [],
          available,
          order: itemOrder,
          searchText: itemSearchText(name),
        });
        itemOrder += 1;
        items.push({
          id: itemId,
          venueN: v.n,
          menuId,
          sectionId,
          sectionKey: key,
          def,
          priceMillimes: base,
          available,
          variants,
          options: itemOptions,
        });
      }
    }
  }
  const itemsOf = (n: number): SeedItem[] => items.filter((i) => i.venueN === n);

  // Derived price level + last menu update per venue.
  for (const row of venueRows) {
    const n = Number(String(row.id).slice(-2));
    const bySection = new Map<string, number[]>();
    for (const item of itemsOf(n)) {
      const list = bySection.get(item.sectionId) ?? [];
      list.push(item.priceMillimes);
      bySection.set(item.sectionId, list);
    }
    row.priceLevel = derivePriceLevel(
      [...bySection.values()].map((itemPricesMillimes) => ({ itemPricesMillimes })),
    );
    row.menuUpdatedAt =
      n === 1
        ? clock.daysAgo(2)
        : clock.daysAgo(rng.int(1, Math.min(60, createdDaysAgo.get(n) ?? 30)));
  }

  await prisma.venue.createMany({ data: venueRows });
  await prisma.openingHours.createMany({ data: hoursRows });
  await prisma.photo.createMany({ data: photoRows });
  await prisma.table.createMany({ data: tableRows });
  log(`Creating menus (${itemRows.length} items)`);
  await prisma.menu.createMany({ data: menuRows });
  await prisma.menuSection.createMany({ data: sectionRows });
  for (const part of chunk(itemRows, 500)) await prisma.menuItem.createMany({ data: part });
  await prisma.itemVariant.createMany({ data: variantRows });
  for (const part of chunk(optionRows, 1000)) await prisma.itemOption.createMany({ data: part });

  // Special hours & Ramadan schedules.
  const nextOccurrence = (monthDay: string): string => {
    const thisYear = `${clock.year}-${monthDay}`;
    return thisYear > clock.today ? thisYear : `${clock.year + 1}-${monthDay}`;
  };
  await prisma.specialHours.createMany({
    data: [
      {
        venueId: venueId(3),
        date: clock.dateOnly(clock.day(5)),
        closed: true,
        note: 'Fermeture exceptionnelle — événement privé',
      },
      {
        venueId: venueId(1),
        date: clock.dateOnly(clock.day(9)),
        closed: false,
        opens: '10:00',
        closes: '18:00',
        note: 'Horaires réduits — travaux en terrasse',
      },
      {
        venueId: venueId(20),
        date: clock.dateOnly(nextOccurrence('03-20')),
        closed: true,
        note: "Fête de l'Indépendance",
      },
      {
        venueId: venueId(12),
        date: clock.dateOnly(nextOccurrence('03-20')),
        closed: true,
        note: "Fête de l'Indépendance",
      },
      {
        venueId: venueId(7),
        date: clock.dateOnly(nextOccurrence('01-01')),
        closed: true,
        note: "Jour de l'An",
      },
      {
        venueId: venueId(23),
        date: clock.dateOnly(nextOccurrence('01-01')),
        closed: true,
        note: "Jour de l'An",
      },
      {
        venueId: venueId(8),
        date: clock.dateOnly(nextOccurrence('12-31')),
        closed: false,
        opens: '18:00',
        closes: '04:00',
        closesNextDay: true,
        note: 'Soirée du réveillon',
      },
    ],
  });
  await prisma.ramadanSchedule.createMany({
    data: [1, 2, 6, 9, 13, 19, 21, 26, 28].flatMap((n) =>
      ramadanPeriods.map((p) => ({
        venueId: venueId(n),
        year: p.year,
        opens: '19:30',
        closes: '02:00',
        closesNextDay: true,
        note: 'Horaires de Ramadan : ouverture après la rupture du jeûne',
      })),
    ),
    skipDuplicates: true,
  });

  // ── Staff ──────────────────────────────────────────────────────────────────
  await prisma.venueStaff.createMany({
    data: [
      { venueId: venueId(1), userId: SEED_STAFF[0].id, role: 'manager' },
      { venueId: venueId(1), userId: SEED_STAFF[1].id, role: 'waiter' },
      { venueId: venueId(1), userId: SEED_STAFF[2].id, role: 'editor' },
      { venueId: venueId(2), userId: SEED_STAFF[2].id, role: 'editor' },
      { venueId: venueId(28), userId: SEED_STAFF[1].id, role: 'waiter' },
    ],
  });
  await prisma.staffInvite.create({
    data: {
      id: 'seed_staff_invite_1',
      venueId: venueId(1),
      email: SEED_STAFF_INVITE.email,
      role: SEED_STAFF_INVITE.role,
      token: SEED_STAFF_INVITE.token,
      invitedById: SEED_OWNERS[0].id,
      expiresAt: clock.inDays(7),
    },
  });

  // ── Events ─────────────────────────────────────────────────────────────────
  log('Creating events');
  const eventRows: Prisma.EventCreateManyInput[] = [];
  let eventSeq = 0;
  const addEvent = (e: Omit<Prisma.EventCreateManyInput, 'id' | 'coverImage'>): string => {
    eventSeq += 1;
    const id = `seed_event_${pad2(eventSeq)}`;
    eventRows.push({
      ...e,
      id,
      coverImage: image(`tawla-event-${eventSeq}`),
      notifiedAt: e.status === 'published' ? (e.createdAt ?? clock.daysAgo(20)) : null,
    });
    return id;
  };
  /** Weekly event whose first occurrence was 2–3 weeks ago, so there is one every week. */
  const weekly = (
    n: number,
    weekday: number,
    from: string,
    to: string,
    endsNextDay: boolean,
    data: Pick<Prisma.EventCreateManyInput, 'title' | 'description' | 'category' | 'priceMillimes'>,
  ): string => {
    const offset = clock.weekdayOffset(weekday, -21);
    return addEvent({
      venueId: venueId(n),
      ...data,
      startsAt: clock.at(offset, from),
      endsAt: clock.at(offset + (endsNextDay ? 1 : 0), to),
      rrule: buildRRule({ freq: 'WEEKLY', byDay: [weekday] }),
      status: 'published',
      createdAt: clock.daysAgo(28),
    });
  };
  const oneOff = (
    n: number,
    dayOffset: number,
    from: string,
    to: string,
    endsNextDay: boolean,
    data: Pick<
      Prisma.EventCreateManyInput,
      'title' | 'description' | 'category' | 'priceMillimes' | 'bookingUrl'
    >,
    status: 'draft' | 'published' | 'cancelled' | 'archived' = 'published',
  ): string =>
    addEvent({
      venueId: venueId(n),
      ...data,
      startsAt: clock.at(dayOffset, from),
      endsAt: clock.at(dayOffset + (endsNextDay ? 1 : 0), to),
      status,
      createdAt: clock.daysAgo(Math.max(1, 12 - dayOffset)),
    });

  // Football nights (weekly).
  for (const [n, weekday, title] of [
    [4, 6, 'Soirée foot : le choc du samedi sur écran géant'],
    [19, 0, 'Dimanche Ligue 1 : tous les matchs en direct'],
    [21, 3, 'Soirée Ligue des Champions'],
    [30, 6, 'Samedi foot face à la plage'],
    [24, 2, 'Mardi Champions League en famille'],
    [17, 3, 'Match du mercredi + menu makloub'],
  ] as const) {
    weekly(n, weekday, '20:00', '22:45', false, {
      title,
      description:
        'Grand écran, son du stade et service à table pendant tout le match. Réservation conseillée les soirs de derby.',
      category: 'football_match',
      priceMillimes: null,
    });
  }
  // Live music & DJ.
  const corsaireLive = weekly(29, 5, '21:00', '23:30', false, {
    title: 'Live music : soirée malouf & jazz',
    description:
      'Le quartet de la maison revisite le malouf tunisien et les standards du jazz, face à la baie.',
    category: 'live_music',
    priceMillimes: 15_000,
  });
  weekly(8, 6, '22:00', '01:30', true, {
    title: 'Sunset DJ set',
    description: 'House & afro beats dès le coucher du soleil. Dress code : chic décontracté.',
    category: 'dj',
    priceMillimes: 20_000,
  });
  weekly(10, 0, '11:00', '14:00', false, {
    title: 'Dimanche jazz brunch',
    description: 'Brunch à volonté accompagné par un trio jazz acoustique.',
    category: 'live_music',
    priceMillimes: 45_000,
  });
  weekly(5, 5, '12:00', '15:00', false, {
    title: 'Le couscous du vendredi',
    description: "Couscous à l'agneau ou au poisson, comme à la maison, tous les vendredis midi.",
    category: 'special_menu',
    priceMillimes: 24_000,
  });
  weekly(2, 4, '19:30', '21:30', false, {
    title: 'Quiz night café & culture',
    description: 'Équipes de 2 à 5 joueurs, 6 manches, des paquets de café à gagner.',
    category: 'quiz',
    priceMillimes: null,
  });
  oneOff(13, 3, '20:30', '22:30', false, {
    title: 'Soirée oud sous les étoiles',
    description: 'Récital de oud sur la terrasse, thé aux pignons offert.',
    category: 'live_music',
    priceMillimes: 12_000,
  });
  oneOff(4, 6, '22:00', '02:00', true, {
    title: 'Blue Night — DJ invité',
    description: 'Soirée spéciale avec un DJ invité de Tunis, mocktails signature.',
    category: 'dj',
    priceMillimes: 25_000,
    bookingUrl: 'https://example.com/bluelagoon/blue-night',
  });
  oneOff(2, 9, '10:00', '12:00', false, {
    title: 'Atelier latte art',
    description: 'Apprenez à dessiner un cœur et une rosetta avec nos baristas. 8 places.',
    category: 'workshop',
    priceMillimes: 35_000,
    bookingUrl: 'https://example.com/atelier-torrefie/latte-art',
  });
  oneOff(7, 11, '15:00', '17:30', false, {
    title: 'Atelier pâtisserie tunisienne : baklawa & kaak warka',
    description: 'Trois heures en cuisine avec notre cheffe, vous repartez avec votre boîte.',
    category: 'workshop',
    priceMillimes: 60_000,
  });
  oneOff(14, 4, '19:30', '23:00', false, {
    title: 'Menu dégustation de la mer',
    description: 'Cinq services autour de la pêche du jour, accords boissons sans alcool.',
    category: 'special_menu',
    priceMillimes: 85_000,
  });
  oneOff(16, 2, '18:30', '20:30', false, {
    title: 'Quiz spécial cinéma tunisien',
    description: 'Testez votre culture ciné autour d’un café de spécialité.',
    category: 'quiz',
    priceMillimes: null,
  });
  oneOff(28, 1, '09:00', '13:00', false, {
    title: 'Brunch en musique face à la mer',
    description: 'Formule brunch tunisien et guitare acoustique sur la terrasse.',
    category: 'live_music',
    priceMillimes: 32_000,
  });
  oneOff(1, 2, '17:00', '19:00', false, {
    title: 'Dégustation : les cafés de Tunisie',
    description: 'Express, capucin, direct, café turc : découvrez les classiques et leurs secrets.',
    category: 'workshop',
    priceMillimes: 18_000,
  });
  oneOff(
    1,
    16,
    '20:00',
    '22:30',
    false,
    {
      title: 'Soirée stand-up au bord du lac',
      description: 'Trois humoristes de la nouvelle scène tunisienne.',
      category: 'other',
      priceMillimes: 20_000,
    },
    'draft',
  );
  oneOff(
    9,
    5,
    '21:00',
    '23:00',
    false,
    {
      title: 'Concert acoustique sur la plage',
      description: 'Annulé pour cause de météo — reporté à une date ultérieure.',
      category: 'live_music',
      priceMillimes: null,
    },
    'cancelled',
  );
  oneOff(
    5,
    -12,
    '20:00',
    '23:00',
    false,
    {
      title: 'Soirée huile nouvelle',
      description: "Dégustation de l'huile d'olive de la nouvelle récolte.",
      category: 'special_menu',
      priceMillimes: 40_000,
    },
    'archived',
  );
  oneOff(
    8,
    -6,
    '22:00',
    '01:00',
    true,
    {
      title: 'Closing party de la saison',
      description: 'Dernière soirée de la saison sur le rooftop.',
      category: 'dj',
      priceMillimes: 30_000,
    },
    'archived',
  );
  await prisma.event.createMany({ data: eventRows });

  // ── Reviews (5 customers × 30 venues = 150) ────────────────────────────────
  log('Creating reviews');
  const reviewRows: Prisma.ReviewCreateManyInput[] = [];
  const replyRows: Prisma.ReviewReplyCreateManyInput[] = [];
  const helpfulRows: Prisma.ReviewHelpfulCreateManyInput[] = [];
  const reportRows: Prisma.ReviewReportCreateManyInput[] = [];
  const ratingStats = new Map<number, { sum: number; count: number }>();
  /** Reviews with a special moderation status (index in generation order). */
  const special: Record<number, { status: 'flagged' | 'hidden'; note: string; text?: string }> = {
    17: { status: 'flagged', note: 'burst' },
    83: { status: 'flagged', note: 'reported' },
    44: {
      status: 'hidden',
      note: 'Masqué par la modération : accusation non vérifiable',
      text: 'Arnaque totale, fuyez ! Le patron est un voleur.',
    },
    121: {
      status: 'hidden',
      note: 'Masqué par la modération : publicité',
      text: 'Venez plutôt chez nous, -50 % sur tout le menu, lien dans mon profil !!!',
    },
  };
  let reviewIndex = 0;
  for (const v of VENUES) {
    for (const [c, customer] of SEED_CUSTOMERS.entries()) {
      // Mostly close to the venue's quality, with ~12 % of bad experiences.
      const noise = rng.chance(0.12) ? -rng.next() * 2.6 : rng.next() * 1.6 - 0.8;
      const rating = Math.min(5, Math.max(1, Math.round(v.quality + noise)));
      const bucket = rating >= 4 ? 'high' : rating === 3 ? 'mid' : 'low';
      const language = customer.locale === 'ar' ? 'ar' : customer.locale === 'en' ? 'en' : 'fr';
      const moderation = special[reviewIndex];
      const text =
        moderation?.text ?? (rng.chance(0.82) ? rng.pick(REVIEW_TEXTS[bucket][language]) : null);
      const ageDays = Math.min(rng.int(1, 150), Math.max(1, (createdDaysAgo.get(v.n) ?? 30) - 1));
      const createdAt = new Date(clock.daysAgo(ageDays).getTime() - rng.int(0, 600) * 60_000);
      const sub = (): number => Math.min(5, Math.max(1, rating + rng.int(-1, 1)));
      const withSub = rng.chance(0.5);
      const photoCount = rng.chance(0.15) ? rng.int(1, 2) : 0;
      const id = `seed_review_${pad2(v.n)}_${c + 1}`;
      const status = moderation?.status ?? 'visible';
      reviewRows.push({
        id,
        venueId: venueId(v.n),
        userId: customer.id,
        rating,
        foodRating: withSub ? sub() : null,
        serviceRating: withSub ? sub() : null,
        ambianceRating: withSub ? sub() : null,
        valueRating: withSub ? sub() : null,
        text,
        photos: Array.from({ length: photoCount }, (_, p) =>
          image(`tawla-review-${v.n}-${c}-${p}`),
        ),
        visitDate: clock.dateOnly(addDaysToLocalDate(clock.today, -ageDays - rng.int(0, 3))),
        status,
        moderationNote: moderation?.note ?? null,
        createdAt,
        updatedAt: createdAt,
      });

      if (status === 'visible') {
        const stat = ratingStats.get(v.n) ?? { sum: 0, count: 0 };
        stat.sum += rating;
        stat.count += 1;
        ratingStats.set(v.n, stat);

        if (rng.chance(bucket === 'low' ? 0.75 : 0.38)) {
          const repliedAt = new Date(
            Math.min(now.getTime() - 3_600_000, createdAt.getTime() + rng.int(4, 70) * 3_600_000),
          );
          replyRows.push({
            id: `seed_reply_${pad2(v.n)}_${c + 1}`,
            reviewId: id,
            authorUserId: ownerOf(v).id,
            text: rng.pick(REPLY_TEXTS[bucket]),
            createdAt: repliedAt,
            updatedAt: repliedAt,
          });
        }
        if (text) {
          for (const other of SEED_CUSTOMERS) {
            if (other.id !== customer.id && rng.chance(0.22)) {
              helpfulRows.push({ reviewId: id, userId: other.id });
            }
          }
        }
      }
      reviewIndex += 1;
    }
  }
  const helpfulCounts = new Map<string, number>();
  for (const h of helpfulRows)
    helpfulCounts.set(h.reviewId, (helpfulCounts.get(h.reviewId) ?? 0) + 1);
  for (const r of reviewRows) r.helpfulCount = helpfulCounts.get(must(r.id, 'review id')) ?? 0;

  const flaggedByVenue = must(reviewRows[83], 'review 83');
  reportRows.push({
    id: 'seed_review_report_1',
    reviewId: must(flaggedByVenue.id, 'review id'),
    reporterId: SEED_OWNERS[0].id,
    reason: 'Avis hors sujet : il concerne un autre établissement.',
    byVenue: true,
    createdAt: clock.daysAgo(1),
  });
  const reportedVisible = must(
    reviewRows.find((r) => r.status === 'visible' && r.rating <= 2 && r.text) ??
      reviewRows.find((r) => r.status === 'visible' && r.text),
    'reportable review',
  );
  reportRows.push({
    id: 'seed_review_report_2',
    reviewId: must(reportedVisible.id, 'review id'),
    reporterId:
      SEED_CUSTOMERS[3].id === reportedVisible.userId ? SEED_CUSTOMERS[4].id : SEED_CUSTOMERS[3].id,
    reason: 'Ton agressif envers le personnel.',
    createdAt: clock.daysAgo(2),
  });

  await prisma.review.createMany({ data: reviewRows });
  await prisma.reviewReply.createMany({ data: replyRows });
  await prisma.reviewHelpful.createMany({ data: helpfulRows });
  await prisma.reviewReport.createMany({ data: reportRows });

  // ── Favorites & follows ────────────────────────────────────────────────────
  const favoriteRows: Prisma.FavoriteCreateManyInput[] = [];
  const followRows: Prisma.FollowCreateManyInput[] = [];
  const followers = new Map<number, number>();
  for (const [c, customer] of SEED_CUSTOMERS.entries()) {
    const favorites = new Set(rng.sample(VENUES, 6).map((v) => v.n));
    const follows = new Set(rng.sample(VENUES, 5).map((v) => v.n));
    if (c < 3) {
      favorites.add(1);
      follows.add(1);
    }
    if (c === 0) follows.add(29);
    for (const n of favorites)
      favoriteRows.push({
        userId: customer.id,
        venueId: venueId(n),
        createdAt: clock.daysAgo(rng.int(1, 90)),
      });
    for (const n of follows) {
      followRows.push({
        userId: customer.id,
        venueId: venueId(n),
        createdAt: clock.daysAgo(rng.int(1, 90)),
      });
      followers.set(n, (followers.get(n) ?? 0) + 1);
    }
  }
  await prisma.favorite.createMany({ data: favoriteRows });
  await prisma.follow.createMany({ data: followRows });

  // Denormalized counters on venues.
  for (const v of VENUES) {
    const stat = ratingStats.get(v.n) ?? { sum: 0, count: 0 };
    await prisma.venue.update({
      where: { id: venueId(v.n) },
      data: {
        avgRating: stat.count > 0 ? Math.round((stat.sum / stat.count) * 100) / 100 : 0,
        reviewCount: stat.count,
        followerCount: followers.get(v.n) ?? 0,
      },
    });
  }

  // ── Orders ─────────────────────────────────────────────────────────────────
  log('Creating orders');
  const orderRows: Prisma.OrderCreateManyInput[] = [];
  const orderItemRows: Prisma.OrderItemCreateManyInput[] = [];
  const analyticsRows: Prisma.AnalyticsEventCreateManyInput[] = [];
  const orderCounters = new Map<number, number>();

  interface OrderSpec {
    venue: VenueDef;
    createdAt: Date;
    status: 'pending' | 'accepted' | 'preparing' | 'ready' | 'served' | 'cancelled' | 'rejected';
    type: 'dine_in' | 'pickup';
    tableLabel?: string;
    customerId?: string | null;
    method?: 'cash' | 'konnect';
  }
  const addOrder = (spec: OrderSpec): void => {
    const { venue: v } = spec;
    const seq = (orderCounters.get(v.n) ?? 0) + 1;
    orderCounters.set(v.n, seq);
    const id = `seed_order_${pad2(v.n)}_${pad3(seq)}`;
    const pool = itemsOf(v.n).filter((i) => i.available);
    const lineCount = rng.int(1, 4);
    const lines: { unitMillimes: number; optionExtrasMillimes: number[]; qty: number }[] = [];
    for (const [l, item] of rng.sample(pool, lineCount).entries()) {
      const variant = item.variants.length > 0 ? rng.pick(item.variants) : null;
      const chosen: SeedOption[] = [];
      const seenGroups = new Set<string>();
      for (const option of rng.shuffle(item.options)) {
        if (seenGroups.has(option.group)) continue;
        if (rng.chance(0.35)) {
          chosen.push(option);
          seenGroups.add(option.group);
        }
      }
      const qty = rng.chance(0.7) ? 1 : rng.int(2, 3);
      const line = {
        unitMillimes: variant?.priceMillimes ?? item.priceMillimes,
        optionExtrasMillimes: chosen.map((o) => o.extraMillimes),
        qty,
      };
      lines.push(line);
      orderItemRows.push({
        id: `${id}_${l + 1}`,
        orderId: id,
        itemId: item.id,
        variantId: variant?.id ?? null,
        options: chosen.map((o) => ({
          optionId: o.id,
          group: o.group,
          groupAr: OPTION_GROUP_TRANSLATIONS[o.group]?.ar,
          groupEn: OPTION_GROUP_TRANSLATIONS[o.group]?.en,
          name: o.fr,
          nameAr: o.ar,
          nameEn: o.en,
          extraMillimes: o.extraMillimes,
        })),
        nameSnapshot: variant ? `${item.def.fr} — ${variant.fr}` : item.def.fr,
        nameTranslations: {
          fr: variant ? `${item.def.fr} — ${variant.fr}` : item.def.fr,
          ar: variant ? `${item.def.ar} — ${variant.ar}` : item.def.ar,
          en: variant ? `${item.def.en} — ${variant.en}` : item.def.en,
        },
        unitMillimes: unitWithOptions(line),
        qty,
        note: l === 0 ? rng.pick(ORDER_NOTES) : null,
        unavailable: false,
      });
    }
    const totalMillimes = orderTotal(lines);
    const method = spec.method ?? (rng.chance(0.7) ? 'cash' : 'konnect');
    const closed = ['served', 'cancelled', 'rejected'].includes(spec.status);
    const paymentStatus =
      spec.status === 'served'
        ? 'paid'
        : spec.status === 'cancelled' || spec.status === 'rejected'
          ? method === 'konnect'
            ? 'refunded'
            : 'cancelled'
          : method === 'konnect'
            ? 'paid'
            : 'pending';
    const customerId =
      spec.customerId === undefined
        ? rng.chance(0.6)
          ? rng.pick(SEED_CUSTOMERS).id
          : null
        : spec.customerId;
    const table =
      spec.type === 'dine_in'
        ? spec.tableLabel
          ? must(
              tables.find((t) => t.venueN === v.n && t.label === spec.tableLabel),
              'table',
            )
          : rng.pick(
              tables.filter(
                (t) => t.venueN === v.n && !(v.n === 1 && ['T1', 'T2'].includes(t.label)),
              ),
            )
        : null;
    const minutes = (m: number): Date =>
      new Date(Math.min(now.getTime(), spec.createdAt.getTime() + m * 60_000));
    const reached = (s: OrderSpec['status'][]): boolean => s.includes(spec.status);
    orderRows.push({
      id,
      number: `A${pad2(seq)}`,
      venueId: venueId(v.n),
      tableId: table?.id ?? null,
      userId: customerId,
      type: spec.type,
      status: spec.status,
      note: rng.chance(0.15) ? 'Merci de servir en même temps.' : null,
      totalMillimes,
      paymentMethod: method,
      paymentStatus,
      guestName: customerId ? null : rng.pick(GUEST_NAMES),
      guestPhone: customerId ? null : `+2165${rng.int(1000000, 9999999)}`,
      pickupAt: spec.type === 'pickup' ? minutes(25) : null,
      rejectReason: spec.status === 'rejected' ? 'Rupture de stock sur un article' : null,
      accessToken: `seedorder${rng.token(23)}`,
      acceptedAt: reached(['accepted', 'preparing', 'ready', 'served']) ? minutes(2) : null,
      readyAt: reached(['ready', 'served']) ? minutes(11) : null,
      closedAt: closed ? minutes(spec.status === 'served' ? 16 : 4) : null,
      createdAt: spec.createdAt,
      updatedAt: closed ? minutes(16) : minutes(11),
    });
    if (method === 'konnect') {
      payments.push({
        id: `seed_payment_${id.replace('seed_', '')}`,
        provider: 'konnect',
        purpose: 'order',
        refId: id,
        amountMillimes: totalMillimes,
        status: paymentStatus === 'refunded' ? 'refunded' : 'paid',
        providerRef: `seed-konnect-${id}`,
        userId: customerId,
        paidAt: minutes(1),
        createdAt: spec.createdAt,
      });
    }
    analyticsRows.push({
      venueId: venueId(v.n),
      type: 'order_placed',
      source: spec.type === 'dine_in' ? 'qr' : rng.chance(0.6) ? 'app' : 'web',
      tableId: table?.id ?? null,
      meta: { orderId: id, totalMillimes },
      createdAt: spec.createdAt,
    });
  };

  const orderingVenues = VENUES.filter((v) => v.ordering === true && planOf(v) !== 'free');
  for (const v of orderingVenues) {
    const count = v.n === 1 ? 26 : v.n === 28 ? 12 : rng.int(2, 6);
    for (let k = 0; k < count; k += 1) {
      const roll = rng.next();
      const status = roll < 0.84 ? 'served' : roll < 0.93 ? 'cancelled' : 'rejected';
      const type = v.pickup && rng.chance(0.25) ? 'pickup' : 'dine_in';
      const hour = rng.int(v.hours === 'night' ? 17 : 12, 21);
      const createdAt = clock.at(-rng.int(1, 29), `${pad2(hour)}:${pad2(rng.int(0, 59))}`);
      addOrder({ venue: v, createdAt, status, type });
    }
  }
  // Live orders on the demo venue's board (never on T1/T2, which e2e tests use).
  const main = must(VENUES[0], 'main venue');
  addOrder({
    venue: main,
    createdAt: clock.minutesAgo(16),
    status: 'ready',
    type: 'pickup',
    customerId: SEED_CUSTOMERS[0].id,
    method: 'konnect',
  });
  addOrder({
    venue: main,
    createdAt: clock.minutesAgo(9),
    status: 'preparing',
    type: 'dine_in',
    tableLabel: 'T5',
    customerId: null,
    method: 'cash',
  });
  addOrder({
    venue: main,
    createdAt: clock.minutesAgo(2),
    status: 'pending',
    type: 'dine_in',
    tableLabel: 'T3',
    customerId: SEED_CUSTOMERS[1].id,
    method: 'cash',
  });

  for (const part of chunk(orderRows, 500)) await prisma.order.createMany({ data: part });
  for (const part of chunk(orderItemRows, 1000)) await prisma.orderItem.createMany({ data: part });

  // Table service requests ("call waiter" / "bill") on the demo venue's board (never T1/T2).
  await prisma.serviceRequest.createMany({
    data: [
      {
        id: 'seed_service_request_1',
        venueId: SEED_MAIN_VENUE.id,
        tableId: 'seed_table_01_04',
        type: 'call_waiter',
        status: 'open',
        createdAt: clock.minutesAgo(3),
      },
      {
        id: 'seed_service_request_2',
        venueId: SEED_MAIN_VENUE.id,
        tableId: 'seed_table_01_06',
        type: 'bill',
        status: 'open',
        note: 'card',
        createdAt: clock.minutesAgo(1),
      },
      {
        id: 'seed_service_request_3',
        venueId: SEED_MAIN_VENUE.id,
        tableId: 'seed_table_01_05',
        type: 'call_waiter',
        status: 'acknowledged',
        acknowledgedAt: clock.minutesAgo(40),
        acknowledgedById: SEED_STAFF[1].id,
        createdAt: clock.minutesAgo(45),
      },
    ],
  });

  // ── Boosts & banner ────────────────────────────────────────────────────────
  log('Creating boosts, banner and physical menus');
  interface BoostSpec {
    n: number;
    type: BoostType;
    scope: AreaScope;
    durationDays: BoostDurationDays;
    startedDaysAgo: number;
    eventId?: string;
  }
  const boostSpecs: BoostSpec[] = [
    {
      n: 1,
      type: 'featured_home',
      scope: { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'Lac 1' },
      durationDays: 7,
      startedDaysAgo: 2,
    },
    {
      n: 6,
      type: 'top_search',
      scope: { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'Lac 2' },
      durationDays: 14,
      startedDaysAgo: 5,
    },
    {
      n: 11,
      type: 'map_pin',
      scope: { kind: 'governorate', governorate: 'tunis' },
      durationDays: 30,
      startedDaysAgo: 9,
    },
    {
      n: 29,
      type: 'event_highlight',
      scope: { kind: 'neighborhood', governorate: 'sousse', neighborhood: 'Sousse Khezama' },
      durationDays: 7,
      startedDaysAgo: 1,
      eventId: corsaireLive,
    },
    // Finished campaign, for the results page.
    {
      n: 10,
      type: 'featured_home',
      scope: { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'La Marsa' },
      durationDays: 7,
      startedDaysAgo: 17,
    },
  ];
  const boostRows: Prisma.BoostCreateManyInput[] = [];
  for (const [i, spec] of boostSpecs.entries()) {
    const id = `seed_boost_${i + 1}`;
    const v = must(VENUES[spec.n - 1], 'boost venue');
    const startsAt = clock.daysAgo(spec.startedDaysAgo);
    const endsAt = boostEnd(startsAt, spec.durationDays);
    const live = endsAt.getTime() > now.getTime();
    const quote = quoteBoost(
      { type: spec.type, scopeKind: spec.scope.kind, durationDays: spec.durationDays },
      DEFAULT_BOOST_PRICING,
    );
    let impressions = 0;
    let clicks = 0;
    const activeDays = Math.min(spec.durationDays, spec.startedDaysAgo);
    for (let d = 0; d < Math.max(1, activeDays); d += 1) {
      const dayImpressions = rng.int(40, 85);
      const dayClicks = rng.int(3, 9);
      const base = startsAt.getTime() + d * 86_400_000;
      const span = Math.min(86_400_000, now.getTime() - base);
      for (let k = 0; k < dayImpressions + dayClicks; k += 1) {
        const isClick = k >= dayImpressions;
        const createdAt = new Date(base + Math.floor(rng.next() * span));
        const source = rng.chance(0.7) ? 'app' : 'web';
        analyticsRows.push({
          venueId: venueId(spec.n),
          type: isClick ? 'boost_click' : 'boost_impression',
          source,
          meta: { boostId: id },
          createdAt,
        });
        // Most clicks turn into a venue page view attributed to the boost.
        if (isClick && rng.chance(0.85)) {
          analyticsRows.push({
            venueId: venueId(spec.n),
            type: 'venue_view',
            source,
            meta: { boostId: id },
            createdAt: new Date(createdAt.getTime() + 2000),
          });
        }
      }
      impressions += dayImpressions;
      clicks += dayClicks;
    }
    boostRows.push({
      id,
      venueId: venueId(spec.n),
      eventId: spec.eventId ?? null,
      type: spec.type,
      scopeKind: spec.scope.kind,
      governorate: spec.scope.governorate,
      neighborhood: spec.scope.neighborhood ?? null,
      scopeKey: areaScopeKey(spec.scope),
      startsAt,
      endsAt,
      durationDays: spec.durationDays,
      priceMillimes: quote.priceMillimes,
      status: live ? 'active' : 'ended',
      impressions,
      clicks,
      createdAt: startsAt,
    });
    payments.push({
      id: `seed_payment_boost_${i + 1}`,
      provider: 'konnect',
      purpose: 'boost',
      refId: id,
      amountMillimes: quote.priceMillimes,
      status: 'paid',
      providerRef: `seed-konnect-boost-${i + 1}`,
      userId: ownerOf(v).id,
      businessId: ownerOf(v).businessId,
      paidAt: startsAt,
      createdAt: startsAt,
    });
  }
  await prisma.boost.createMany({ data: boostRows });

  const bannerScope: AreaScope = { kind: 'governorate', governorate: 'tunis' };
  const bannerPrice = 14 * DEFAULT_BANNER_PRICING.perDayMillimes.home_top;
  await prisma.banner.create({
    data: {
      id: 'seed_banner_1',
      venueId: venueId(8),
      businessId: SEED_OWNERS[0].businessId,
      title: 'Sunset Rooftop — les soirées du lac',
      image: image('tawla-banner-sunset-rooftop', 'banner'),
      targetVenueId: venueId(8),
      placement: 'home_top',
      scopeKind: bannerScope.kind,
      governorate: bannerScope.governorate,
      scopeKey: areaScopeKey(bannerScope),
      startsAt: clock.daysAgo(3),
      endsAt: clock.inDays(11),
      priceMillimes: bannerPrice,
      status: 'active',
      impressions: 1840,
      clicks: 97,
      createdAt: clock.daysAgo(5),
    },
  });
  payments.push({
    id: 'seed_payment_banner_1',
    provider: 'konnect',
    purpose: 'banner',
    refId: 'seed_banner_1',
    amountMillimes: bannerPrice,
    status: 'paid',
    providerRef: 'seed-konnect-banner-1',
    userId: SEED_OWNERS[0].id,
    businessId: SEED_OWNERS[0].businessId,
    paidAt: clock.daysAgo(4),
    createdAt: clock.daysAgo(4),
  });

  // ── Physical menu templates & orders ───────────────────────────────────────
  const templates = [
    {
      code: 'wall_board_classic',
      name: 'Tableau mural Classique',
      format: 'wall_board',
      sizes: ['A2', 'A1', 'custom'],
      materials: ['pvc_forex', 'acrylic'],
      basePriceMillimes: 85_000,
      layout: {
        columns: 3,
        capacity: 60,
        orientation: 'portrait',
        tileMm: { width: 14, height: 20 },
        showDescriptions: false,
        qr: 'venue',
      },
    },
    {
      code: 'table_stand_a5',
      name: 'Chevalet de table A5',
      format: 'table_stand',
      sizes: ['A5'],
      materials: ['acrylic', 'laminated_card'],
      basePriceMillimes: 18_000,
      layout: {
        columns: 1,
        capacity: 18,
        orientation: 'portrait',
        tileMm: { width: 7, height: 10 },
        showDescriptions: true,
        qr: 'per_table',
      },
    },
    {
      code: 'tent_card',
      name: 'Carte chevalet pliée',
      format: 'tent_card',
      sizes: ['A6', 'A5'],
      materials: ['laminated_card'],
      basePriceMillimes: 9_000,
      layout: {
        columns: 1,
        capacity: 10,
        orientation: 'landscape',
        tileMm: { width: 6, height: 9 },
        showDescriptions: false,
        qr: 'per_table',
      },
    },
    {
      code: 'window_sticker',
      name: 'Sticker vitrine',
      format: 'sticker',
      sizes: ['A4', 'A3'],
      materials: ['vinyl_sticker'],
      basePriceMillimes: 22_000,
      layout: {
        columns: 2,
        capacity: 24,
        orientation: 'portrait',
        tileMm: { width: 10, height: 14 },
        showDescriptions: false,
        qr: 'venue',
      },
    },
  ].map((t) =>
    physicalMenuTemplateSchema.parse({
      ...t,
      previewImage: `https://picsum.photos/seed/tawla-template-${t.code}/600/800`,
    }),
  );
  const templateId = (code: string): string => `seed_template_${code}`;
  await prisma.physicalMenuTemplate.createMany({
    data: templates.map((t, i) => ({
      id: templateId(t.code),
      code: t.code,
      name: t.name,
      format: t.format,
      sizes: t.sizes,
      materials: t.materials,
      basePriceMillimes: t.basePriceMillimes,
      previewImage: t.previewImage ?? null,
      layout: json(t.layout),
      active: t.active,
      sortOrder: i,
    })),
  });

  const pricing = DEFAULT_PRICING_CONFIG.physicalMenu;
  interface SlotDraft {
    slotIndex: number;
    itemId: string;
    variantId: string | null;
    label: { fr: string; ar: string; en: string };
    printedMillimes: number;
    tiles: string;
  }
  const buildSlots = (source: SeedItem[], width: number): SlotDraft[] => {
    const out: SlotDraft[] = [];
    for (const item of source) {
      const variantDefs = item.def.variants ?? [];
      if (item.variants.length === 0) {
        out.push({
          slotIndex: out.length,
          itemId: item.id,
          variantId: null,
          label: { fr: item.def.fr, ar: item.def.ar, en: item.def.en },
          printedMillimes: item.priceMillimes,
          tiles: priceToTiles(item.priceMillimes, 'full', width),
        });
        continue;
      }
      for (const [i, variant] of item.variants.entries()) {
        const def = must(variantDefs[i], 'variant def');
        out.push({
          slotIndex: out.length,
          itemId: item.id,
          variantId: variant.id,
          label: {
            fr: `${item.def.fr} — ${def.fr}`,
            ar: `${item.def.ar} — ${def.ar}`,
            en: `${item.def.en} — ${def.en}`,
          },
          printedMillimes: variant.priceMillimes,
          tiles: priceToTiles(variant.priceMillimes, 'full', width),
        });
      }
    }
    return out;
  };
  const slotPrices = (source: SeedItem[]): number[] =>
    source.flatMap((i) =>
      i.variants.length > 0 ? i.variants.map((x) => x.priceMillimes) : [i.priceMillimes],
    );

  // Order 1 — wall board of the demo venue, delivered, then 3 prices changed → OUT OF SYNC.
  const wallTemplate = must(templates[0], 'wall template');
  const wallItems = itemsOf(1).filter((i) => ['coffee', 'tea', 'cold'].includes(i.sectionKey));
  const wallWidth = computeSlotWidth(slotPrices(wallItems), 'full', { minDinarDigits: 2 });
  const wallSlots = buildSlots(wallItems, wallWidth);
  const wallKit = computeDigitKit(slotPrices(wallItems), 'full', pricing.spareKit, {
    width: wallWidth,
  });
  const wallPrice = computePhysicalMenuPrice({
    basePriceMillimes: wallTemplate.basePriceMillimes,
    sizeMultiplierPercent: pricing.sizeMultiplierPercent.A2,
    materialMultiplierPercent: pricing.materialMultiplierPercent.pvc_forex,
    quantity: 1,
    tileCount: wallKit.totalTiles,
    tileUnitMillimes: pricing.tileUnitMillimes,
    discountPercent: DEFAULT_PLAN_LIMITS.premium.physicalMenuDiscountPercent,
    shippingMillimes: pricing.shippingMillimes,
  });
  const wallAddress = shippingAddressSchema.parse({
    recipientName: SEED_OWNERS[0].name,
    governorate: 'tunis',
    city: 'Tunis',
    address: 'Rue du Lac Windermere, Les Berges du Lac 1',
    postalCode: '1053',
    phone: SEED_OWNERS[0].phone,
  });
  const deliveredAt = clock.daysAgo(24);
  await prisma.physicalMenuOrder.create({
    data: {
      id: SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
      kind: 'menu',
      venueId: venueId(1),
      templateId: templateId(wallTemplate.code),
      size: 'A2',
      material: 'pvc_forex',
      colorTheme: main.themeColor,
      logoPlacement: 'top_center',
      fontPair: 'cairo_inter',
      quantity: 1,
      menuId: 'seed_menu_01_1',
      sectionsIncluded: ['coffee', 'tea', 'cold'].map((k) => `seed_sec_01_${k}`),
      itemsIncluded: wallItems.map((i) => i.id),
      language: 'fr_ar',
      priceFormat: 'full',
      slotWidth: wallWidth,
      headroom: true,
      digitSlots: json(wallSlots),
      digitKit: json(wallKit),
      spareInventory: json(wallKit.spares),
      proofApprovedAt: clock.daysAgo(33),
      priceMillimes: wallPrice.totalMillimes,
      priceBreakdown: json(wallPrice),
      shippingAddress: json(wallAddress),
      paymentMethod: 'konnect',
      paymentStatus: 'paid',
      status: 'delivered',
      trackingNote: 'Livré par Aramex — colis n° TN-48213, remis en main propre.',
      outOfSyncCount: SEED_OUT_OF_SYNC_CHANGES.length,
      paidAt: clock.daysAgo(33),
      shippedAt: clock.daysAgo(27),
      deliveredAt,
      createdAt: clock.daysAgo(34),
    },
  });
  await prisma.physicalMenuSlot.createMany({
    data: wallSlots.map((s) => ({
      id: `seed_slot_1_${pad3(s.slotIndex)}`,
      physicalMenuOrderId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
      itemId: s.itemId,
      variantId: s.variantId,
      slotIndex: s.slotIndex,
      label: s.label,
      printedMillimes: s.printedMillimes,
      currentTiles: s.tiles,
      syncedAt: deliveredAt,
    })),
  });
  payments.push({
    id: 'seed_payment_physical_1',
    provider: 'konnect',
    purpose: 'physical_menu',
    refId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
    amountMillimes: wallPrice.totalMillimes,
    status: 'paid',
    providerRef: 'seed-konnect-physical-1',
    userId: SEED_OWNERS[0].id,
    businessId: SEED_OWNERS[0].businessId,
    paidAt: clock.daysAgo(33),
    createdAt: clock.daysAgo(33),
  });

  // Price history. Older changes predate the print; the last 3 make the wall board out of sync.
  const priceChangeRows: Prisma.PriceChangeCreateManyInput[] = [];
  for (const [i, key] of ['express', 'capucin', 'cappuccino'].entries()) {
    const item = must(
      itemsOf(1).find((x) => x.def.key === key),
      `item ${key}`,
    );
    const variant = item.variants[0];
    const current = variant?.priceMillimes ?? item.priceMillimes;
    priceChangeRows.push({
      id: `seed_price_change_old_${i + 1}`,
      venueId: venueId(1),
      itemId: variant ? null : item.id,
      variantId: variant?.id ?? null,
      oldMillimes: current - 300,
      newMillimes: current,
      changedById: SEED_OWNERS[0].id,
      changedAt: clock.daysAgo(70 - i * 5),
    });
  }
  for (const [i, change] of SEED_OUT_OF_SYNC_CHANGES.entries()) {
    const item = must(
      itemsOf(1).find((x) => x.def.key === change.itemKey),
      `item ${change.itemKey}`,
    );
    if (item.priceMillimes !== change.oldMillimes)
      throw new Error(`Seed: unexpected price for ${change.itemKey}`);
    const changedAt = clock.daysAgo(6 - i * 2);
    await prisma.menuItem.update({
      where: { id: item.id },
      data: { priceMillimes: change.newMillimes, updatedAt: changedAt },
    });
    item.priceMillimes = change.newMillimes;
    priceChangeRows.push({
      id: `seed_price_change_${i + 1}`,
      venueId: venueId(1),
      itemId: item.id,
      oldMillimes: change.oldMillimes,
      newMillimes: change.newMillimes,
      changedById: i === 2 ? SEED_STAFF[2].id : SEED_OWNERS[0].id,
      changedAt,
    });
  }
  await prisma.priceChange.createMany({ data: priceChangeRows });

  // Sanity check with the real Swap Guide engine: exactly 3 slots differ, all swappable by hand.
  const currentPrice = new Map<string, number>();
  for (const item of itemsOf(1)) {
    currentPrice.set(item.id, item.priceMillimes);
    for (const variant of item.variants)
      currentPrice.set(`${item.id}:${variant.id}`, variant.priceMillimes);
  }
  const swapPlan = planSwapGuide(
    wallSlots.map((s) => ({
      slotId: `seed_slot_1_${pad3(s.slotIndex)}`,
      currentTiles: s.tiles,
      newMillimes: must(
        currentPrice.get(s.variantId ? `${s.itemId}:${s.variantId}` : s.itemId),
        'slot price',
      ),
    })),
    'full',
    wallWidth,
    wallKit.spares,
  );
  if (swapPlan.outOfSyncCount !== SEED_OUT_OF_SYNC_CHANGES.length || swapPlan.errorCount !== 0) {
    throw new Error(
      `Seed: expected ${SEED_OUT_OF_SYNC_CHANGES.length} out-of-sync slots, got ${swapPlan.outOfSyncCount}`,
    );
  }

  // Order 2 — 12 table stands for Maison Zitouna, paid and in production.
  const standTemplate = must(templates[1], 'stand template');
  const standVenue = must(VENUES[4], 'stand venue');
  const standItems: SeedItem[] = [];
  let standSlotCount = 0;
  for (const item of itemsOf(standVenue.n).filter((i) => i.sectionKey === 'tunisian')) {
    const size = Math.max(1, item.variants.length);
    if (standSlotCount + size > 16) break;
    standItems.push(item);
    standSlotCount += size;
  }
  const standWidth = computeSlotWidth(slotPrices(standItems), 'full');
  const standSlots = buildSlots(standItems, standWidth);
  const standQuantity = 12;
  const standKit = computeDigitKit(slotPrices(standItems), 'full', pricing.spareKit, {
    width: standWidth,
    copies: standQuantity,
  });
  const standPrice = computePhysicalMenuPrice({
    basePriceMillimes: standTemplate.basePriceMillimes,
    sizeMultiplierPercent: 100,
    materialMultiplierPercent: pricing.materialMultiplierPercent.acrylic,
    quantity: standQuantity,
    tileCount: standKit.totalTiles,
    tileUnitMillimes: pricing.tileUnitMillimes,
    discountPercent: DEFAULT_PLAN_LIMITS.premium.physicalMenuDiscountPercent,
    shippingMillimes: pricing.shippingMillimes,
  });
  await prisma.physicalMenuOrder.create({
    data: {
      id: SEED_PHYSICAL_ORDER_IN_PRODUCTION,
      kind: 'menu',
      venueId: venueId(standVenue.n),
      templateId: templateId(standTemplate.code),
      size: 'A5',
      material: 'acrylic',
      colorTheme: standVenue.themeColor,
      logoPlacement: 'top_center',
      fontPair: 'tajawal_inter',
      quantity: standQuantity,
      menuId: `seed_menu_${pad2(standVenue.n)}_1`,
      sectionsIncluded: [`seed_sec_${pad2(standVenue.n)}_tunisian`],
      itemsIncluded: standItems.map((i) => i.id),
      language: 'fr',
      priceFormat: 'full',
      slotWidth: standWidth,
      headroom: false,
      digitSlots: json(standSlots),
      digitKit: json(standKit),
      spareInventory: json(standKit.spares),
      proofApprovedAt: clock.daysAgo(4),
      priceMillimes: standPrice.totalMillimes,
      priceBreakdown: json(standPrice),
      shippingAddress: json(
        shippingAddressSchema.parse({
          recipientName: 'Maison Zitouna — réception',
          governorate: 'tunis',
          city: 'Tunis',
          address: 'Rue de la Feuille d’Érable, Les Berges du Lac 2',
          postalCode: '1053',
          phone: SEED_OWNERS[0].phone,
        }),
      ),
      paymentMethod: 'konnect',
      paymentStatus: 'paid',
      status: 'in_production',
      trackingNote: 'Impression lancée chez le partenaire, expédition prévue sous 5 jours ouvrés.',
      paidAt: clock.daysAgo(3),
      createdAt: clock.daysAgo(6),
    },
  });
  await prisma.physicalMenuSlot.createMany({
    data: standSlots.map((s) => ({
      id: `seed_slot_2_${pad3(s.slotIndex)}`,
      physicalMenuOrderId: SEED_PHYSICAL_ORDER_IN_PRODUCTION,
      itemId: s.itemId,
      variantId: s.variantId,
      slotIndex: s.slotIndex,
      label: s.label,
      printedMillimes: s.printedMillimes,
      currentTiles: s.tiles,
    })),
  });
  payments.push({
    id: 'seed_payment_physical_2',
    provider: 'konnect',
    purpose: 'physical_menu',
    refId: SEED_PHYSICAL_ORDER_IN_PRODUCTION,
    amountMillimes: standPrice.totalMillimes,
    status: 'paid',
    providerRef: 'seed-konnect-physical-2',
    userId: SEED_OWNERS[0].id,
    businessId: SEED_OWNERS[0].businessId,
    paidAt: clock.daysAgo(3),
    createdAt: clock.daysAgo(3),
  });

  for (const part of chunk(payments, 500)) await prisma.payment.createMany({ data: part });

  // ── Analytics (last 30 days) ───────────────────────────────────────────────
  log('Creating analytics events');
  const boostedVenues = new Set(boostSpecs.map((b) => b.n));
  for (const v of VENUES) {
    const venueItems = itemsOf(v.n);
    const venueTables = tables.filter((t) => t.venueN === v.n);
    const popularity =
      3 +
      Math.round((v.quality - 3.5) * 4) +
      (boostedVenues.has(v.n) ? 3 : 0) +
      (v.n === 1 ? 4 : 0);
    for (let d = 0; d < 30; d += 1) {
      const weekend = [0, 6].includes(new Date(now.getTime() - d * 86_400_000).getUTCDay())
        ? 1.4
        : 1;
      const views = Math.max(1, Math.round(rng.int(popularity, popularity * 2) * weekend));
      const stamp = (): Date => {
        const t = clock.at(-d, `${pad2(rng.int(8, 22))}:${pad2(rng.int(0, 59))}`);
        return t.getTime() > now.getTime() ? clock.minutesAgo(rng.int(1, 240)) : t;
      };
      const source = (): 'app' | 'web' | 'qr' => (rng.chance(0.55) ? 'app' : 'web');
      for (let k = 0; k < views; k += 1) {
        analyticsRows.push({
          venueId: venueId(v.n),
          type: 'venue_view',
          source: source(),
          createdAt: stamp(),
        });
        if (rng.chance(0.55))
          analyticsRows.push({
            venueId: venueId(v.n),
            type: 'menu_view',
            source: source(),
            createdAt: stamp(),
          });
        if (rng.chance(0.3) && venueItems.length > 0) {
          analyticsRows.push({
            venueId: venueId(v.n),
            type: 'item_view',
            source: source(),
            meta: { itemId: rng.pick(venueItems).id },
            createdAt: stamp(),
          });
        }
        if (rng.chance(0.06))
          analyticsRows.push({
            venueId: venueId(v.n),
            type: 'call_click',
            source: source(),
            createdAt: stamp(),
          });
        if (rng.chance(0.09))
          analyticsRows.push({
            venueId: venueId(v.n),
            type: 'directions_click',
            source: source(),
            createdAt: stamp(),
          });
        if (rng.chance(0.04))
          analyticsRows.push({
            venueId: venueId(v.n),
            type: 'whatsapp_click',
            source: source(),
            createdAt: stamp(),
          });
      }
      const scans = rng.int(0, Math.max(1, Math.round(popularity / 2)));
      for (let k = 0; k < scans && venueTables.length > 0; k += 1) {
        const at = stamp();
        const table = rng.pick(venueTables);
        analyticsRows.push({
          venueId: venueId(v.n),
          type: 'qr_scan',
          source: 'qr',
          tableId: table.id,
          createdAt: at,
        });
        analyticsRows.push({
          venueId: venueId(v.n),
          type: 'menu_view',
          source: 'qr',
          tableId: table.id,
          createdAt: new Date(at.getTime() + 1500),
        });
      }
    }
  }
  for (const part of chunk(analyticsRows, 2000))
    await prisma.analyticsEvent.createMany({ data: part });

  // ── Notifications & audit log ──────────────────────────────────────────────
  const firstReply = replyRows.find((r) => String(r.reviewId).endsWith('_1'));
  const lastLiveOrder = must(orderRows[orderRows.length - 3], 'live order');
  await prisma.notification.createMany({
    data: [
      {
        userId: SEED_CUSTOMERS[0].id,
        type: 'order_status',
        payload: {
          title: 'Votre commande est prête',
          body: `Commande ${lastLiveOrder.number} — ${main.name}`,
          orderId: lastLiveOrder.id,
          status: 'ready',
          venueSlug: SEED_MAIN_VENUE.slug,
        },
        createdAt: clock.minutesAgo(5),
      },
      {
        userId: SEED_CUSTOMERS[0].id,
        type: 'event_new',
        payload: {
          title: 'Nouvel événement chez Le Corsaire Rooftop',
          body: 'Live music : soirée malouf & jazz',
          eventId: corsaireLive,
          venueSlug: 'le-corsaire-rooftop',
        },
        createdAt: clock.daysAgo(1),
      },
      {
        userId: SEED_CUSTOMERS[0].id,
        type: 'event_new',
        payload: {
          title: `Nouvel événement chez ${main.name}`,
          body: 'Dégustation : les cafés de Tunisie',
          venueSlug: SEED_MAIN_VENUE.slug,
        },
        readAt: clock.daysAgo(2),
        createdAt: clock.daysAgo(3),
      },
      ...(firstReply
        ? [
            {
              userId: SEED_CUSTOMERS[0].id,
              type: 'review_reply' as const,
              payload: {
                title: 'Réponse à votre avis',
                body: String(firstReply.text).slice(0, 90),
                reviewId: firstReply.reviewId,
              },
              createdAt: clock.daysAgo(4),
            },
          ]
        : []),
      {
        userId: SEED_CUSTOMERS[1].id,
        type: 'order_status',
        payload: {
          title: 'Commande envoyée',
          body: `Votre commande chez ${main.name} est en attente de confirmation.`,
          orderId: must(orderRows[orderRows.length - 1], 'order').id,
          status: 'pending',
          venueSlug: SEED_MAIN_VENUE.slug,
        },
        createdAt: clock.minutesAgo(2),
      },
      {
        userId: SEED_CUSTOMERS[2].id,
        type: 'promo_new',
        payload: {
          title: 'Sunset Rooftop',
          body: 'DJ set ce samedi : entrée offerte avant 22 h pour les abonnés.',
          venueSlug: 'sunset-rooftop',
        },
        createdAt: clock.daysAgo(2),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'physical_menu_out_of_sync',
        payload: {
          title: 'Menu physique à mettre à jour',
          body: '3 prix ont changé depuis l’impression de votre tableau mural.',
          physicalMenuOrderId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
          count: 3,
        },
        createdAt: clock.daysAgo(2),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'physical_menu_status',
        payload: {
          title: 'Commande en production',
          body: 'Vos 12 chevalets de table sont en cours d’impression.',
          physicalMenuOrderId: SEED_PHYSICAL_ORDER_IN_PRODUCTION,
          status: 'in_production',
        },
        createdAt: clock.daysAgo(3),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'boost_started',
        payload: {
          title: 'Votre boost est en ligne',
          body: `${main.name} est mis en avant à Lac 1 pendant 7 jours.`,
          boostId: 'seed_boost_1',
        },
        readAt: clock.daysAgo(1),
        createdAt: clock.daysAgo(2),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'boost_ended',
        payload: {
          title: 'Boost terminé',
          body: 'Brunch & Co Marsa : consultez les résultats de votre campagne.',
          boostId: 'seed_boost_5',
        },
        readAt: clock.daysAgo(9),
        createdAt: clock.daysAgo(10),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'review_new',
        payload: {
          title: 'Nouvel avis',
          body: `Un client a laissé un avis sur ${main.name}.`,
          venueId: venueId(1),
        },
        createdAt: clock.daysAgo(1),
      },
      {
        userId: SEED_OWNERS[0].id,
        type: 'banner_reviewed',
        payload: {
          title: 'Bannière approuvée',
          body: 'Votre bannière « Sunset Rooftop » est diffusée sur l’accueil.',
          bannerId: 'seed_banner_1',
          decision: 'approve',
        },
        readAt: clock.daysAgo(3),
        createdAt: clock.daysAgo(4),
      },
      {
        userId: SEED_OWNERS[1].id,
        type: 'venue_verified',
        payload: {
          title: 'Établissement vérifié',
          body: 'Khezama Coffee House a obtenu le badge vérifié.',
          venueId: venueId(28),
        },
        createdAt: clock.daysAgo(20),
      },
      {
        userId: SEED_STAFF[1].id,
        type: 'order_new',
        payload: {
          title: 'Nouvelle commande',
          body: `Table T3 — ${lastLiveOrder.number}`,
          venueId: venueId(1),
        },
        createdAt: clock.minutesAgo(2),
      },
      {
        userId: SEED_OWNERS[2].id,
        type: 'system',
        payload: {
          title: 'Bienvenue sur Tawla',
          body: 'Complétez votre fiche pour apparaître dans les recherches.',
        },
        createdAt: clock.daysAgo(30),
      },
    ],
  });
  await prisma.auditLog.createMany({
    data: [
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'venue.verify',
        entity: 'Venue',
        entityId: venueId(1),
        diff: { verified: { from: false, to: true } },
        createdAt: clock.daysAgo(120),
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'venue.verify',
        entity: 'Venue',
        entityId: venueId(28),
        diff: { verified: { from: false, to: true } },
        createdAt: clock.daysAgo(20),
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'review.hide',
        entity: 'Review',
        entityId: must(reviewRows[44], 'review').id ?? '',
        diff: { status: { from: 'visible', to: 'hidden' } },
        createdAt: clock.daysAgo(8),
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'banner.approve',
        entity: 'Banner',
        entityId: 'seed_banner_1',
        diff: { status: { from: 'pending_review', to: 'approved' }, priceMillimes: bannerPrice },
        createdAt: clock.daysAgo(4),
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'physical_menu.status',
        entity: 'PhysicalMenuOrder',
        entityId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
        diff: { status: { from: 'shipped', to: 'delivered' } },
        createdAt: deliveredAt,
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'physical_menu.status',
        entity: 'PhysicalMenuOrder',
        entityId: SEED_PHYSICAL_ORDER_IN_PRODUCTION,
        diff: { status: { from: 'paid', to: 'in_production' } },
        createdAt: clock.daysAgo(3),
      },
      {
        actorId: SEED_ADMIN.id,
        actorLabel: SEED_ADMIN.email,
        action: 'ramadan.update',
        entity: 'RamadanPeriod',
        entityId: String(clock.year + 1),
        diff: { approximate: true },
        createdAt: clock.daysAgo(60),
      },
      ...priceChangeRows.slice(-3).map((p) => ({
        actorId: p.changedById ?? null,
        actorLabel: p.changedById === SEED_STAFF[2].id ? SEED_STAFF[2].email : SEED_OWNERS[0].email,
        action: 'menu_item.price_update',
        entity: 'MenuItem',
        entityId: p.itemId ?? '',
        diff: { priceMillimes: { from: p.oldMillimes, to: p.newMillimes } },
        createdAt: p.changedAt,
      })),
      {
        actorId: SEED_OWNERS[0].id,
        actorLabel: SEED_OWNERS[0].email,
        action: 'boost.purchase',
        entity: 'Boost',
        entityId: 'seed_boost_1',
        diff: { type: 'featured_home', durationDays: 7 },
        createdAt: clock.daysAgo(2),
      },
      {
        actorId: SEED_OWNERS[0].id,
        actorLabel: SEED_OWNERS[0].email,
        action: 'staff.invite',
        entity: 'StaffInvite',
        entityId: 'seed_staff_invite_1',
        diff: { email: SEED_STAFF_INVITE.email, role: SEED_STAFF_INVITE.role },
        createdAt: clock.daysAgo(1),
      },
      {
        actorId: SEED_OWNERS[1].id,
        actorLabel: SEED_OWNERS[1].email,
        action: 'venue.publish',
        entity: 'Venue',
        entityId: venueId(30),
        diff: { status: { from: 'draft', to: 'published' } },
        createdAt: clock.daysAgo(createdDaysAgo.get(30) ?? 10),
      },
    ],
  });

  const summary: SeedSummary = {
    users: users.length,
    venues: venueRows.length,
    menuItems: itemRows.length,
    tables: tableRows.length,
    events: eventRows.length,
    reviews: reviewRows.length,
    orders: orderRows.length,
    boosts: boostRows.length,
    analyticsEvents: analyticsRows.length,
    outOfSyncSlots: swapPlan.outOfSyncCount,
  };
  log(`Done: ${JSON.stringify(summary)}`);
  return summary;
}
