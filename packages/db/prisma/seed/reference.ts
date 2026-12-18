/**
 * Reference data the platform cannot run without: plans, pricing, the admin-editable catalog,
 * neighborhoods, Ramadan dates and print templates. Used by the demo seed and, on a real platform,
 * by `pnpm db:bootstrap` (see `prisma/bootstrap.ts`).
 */
import {
  AMENITIES,
  AMENITY_LABELS,
  DEFAULT_PLAN_LIMITS,
  DEFAULT_PLAN_PRICES_MILLIMES,
  GOVERNORATES,
  NEIGHBORHOODS,
  PLAN_CODES,
  RAMADAN_DATES_APPROX,
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  addDaysToLocalDate,
  physicalMenuTemplateSchema,
  type PlanCode,
} from '@ordery/shared';
import {
  DEFAULT_BANNER_PRICING,
  DEFAULT_PRICING_CONFIG,
  PLATFORM_CONFIG_KEYS,
} from '../../src/config';
import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { createClock, must } from './util';

const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

const planId = (code: PlanCode): string => `seed_plan_${code}`;
const templateId = (code: string): string => `seed_template_${code}`;

const PLAN_NAMES: Record<PlanCode, { fr: string; ar: string; en: string }> = {
  free: { fr: 'Gratuit', ar: 'مجاني', en: 'Free' },
  pro: { fr: 'Pro', ar: 'برو', en: 'Pro' },
  premium: { fr: 'Premium', ar: 'بريميوم', en: 'Premium' },
};

const TEMPLATES = [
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
];

export interface ReferenceOptions {
  now: Date;
  /** Demo seed: placeholder photos as template previews. */
  demo?: boolean;
}

/**
 * Fills each reference table **that is empty** (so nothing an admin edited or deleted ever comes
 * back), and adds the missing Ramadan periods of the current and the next year. Safe to re-run.
 */
export async function seedReferenceData(prisma: PrismaClient, options: ReferenceOptions) {
  const clock = createClock(options.now);
  const filled: string[] = [];
  /** Runs `fill` when the table has no row yet. */
  const whenEmpty = async (
    name: string,
    count: () => Promise<number>,
    fill: () => Promise<unknown>,
  ): Promise<void> => {
    if ((await count()) > 0) return;
    await fill();
    filled.push(name);
  };

  await whenEmpty(
    'plan',
    () => prisma.plan.count(),
    () =>
      prisma.plan.createMany({
        data: PLAN_CODES.map((code, i) => ({
          id: planId(code),
          code,
          name: PLAN_NAMES[code],
          priceMillimesMonthly: DEFAULT_PLAN_PRICES_MILLIMES[code],
          limits: json(DEFAULT_PLAN_LIMITS[code]),
          sortOrder: i,
        })),
      }),
  );
  await whenEmpty(
    'platformConfig',
    () => prisma.platformConfig.count(),
    () =>
      prisma.platformConfig.createMany({
        data: [
          { key: PLATFORM_CONFIG_KEYS.pricing, value: json(DEFAULT_PRICING_CONFIG) },
          { key: PLATFORM_CONFIG_KEYS.bannerPricing, value: json(DEFAULT_BANNER_PRICING) },
        ],
      }),
  );
  await whenEmpty(
    'contentItem',
    () => prisma.contentItem.count(),
    () =>
      prisma.contentItem.createMany({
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
      }),
  );
  await whenEmpty(
    'neighborhood',
    () => prisma.neighborhood.count(),
    () =>
      prisma.neighborhood.createMany({
        data: NEIGHBORHOODS.map((h) => ({
          governorate: h.governorate,
          city: h.city,
          name: h.name,
          nameAr: h.nameAr,
          slug: h.slug,
          lat: h.lat,
          lng: h.lng,
        })),
      }),
  );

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

  const templates = TEMPLATES.map((t) =>
    physicalMenuTemplateSchema.parse({
      ...t,
      ...(options.demo
        ? { previewImage: `https://picsum.photos/seed/ordery-template-${t.code}/600/800` }
        : {}),
    }),
  );
  await whenEmpty(
    'physicalMenuTemplate',
    () => prisma.physicalMenuTemplate.count(),
    () =>
      prisma.physicalMenuTemplate.createMany({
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
      }),
  );
  return { templates, planId, templateId, ramadanPeriods, filled };
}
