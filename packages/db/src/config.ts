/**
 * Admin-editable platform configuration stored in `PlatformConfig` (key → Json).
 * Readers always fall back to the defaults of @ordery/shared, so a missing or broken row never
 * takes the platform down.
 */
import {
  DEFAULT_BOOST_PRICING,
  DEFAULT_PHYSICAL_MENU_PRICING,
  pricingConfigSchema,
  type BannerPlacement,
  type PricingConfig,
} from '@ordery/shared';
import type { PrismaClient } from './generated/prisma/client';

/** A client or a transaction client. */
export type Db = Pick<PrismaClient, 'platformConfig'>;

export const PLATFORM_CONFIG_KEYS = {
  /** `PricingConfig` (zod `pricingConfigSchema`): boost prices/caps + physical menu pricing. */
  pricing: 'pricing',
  /** `BannerPricing`: price per day of a sponsored banner, per placement. */
  bannerPricing: 'banner_pricing',
} as const;
export type PlatformConfigKey = (typeof PLATFORM_CONFIG_KEYS)[keyof typeof PLATFORM_CONFIG_KEYS];

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  boost: {
    prices: DEFAULT_BOOST_PRICING.prices,
    governorateMultiplierPercent: DEFAULT_BOOST_PRICING.governorateMultiplierPercent,
    caps: DEFAULT_BOOST_PRICING.caps,
  },
  physicalMenu: {
    tileUnitMillimes: DEFAULT_PHYSICAL_MENU_PRICING.tileUnitMillimes,
    shippingMillimes: DEFAULT_PHYSICAL_MENU_PRICING.shippingMillimes,
    spareKit: DEFAULT_PHYSICAL_MENU_PRICING.spareKit,
    sizeMultiplierPercent: { ...DEFAULT_PHYSICAL_MENU_PRICING.sizeMultiplierPercent },
    materialMultiplierPercent: { ...DEFAULT_PHYSICAL_MENU_PRICING.materialMultiplierPercent },
  },
};

export interface BannerPricing {
  /** Suggested price per day (millimes); the admin confirms the final price on approval. */
  perDayMillimes: Record<BannerPlacement, number>;
  governorateMultiplierPercent: number;
}

export const DEFAULT_BANNER_PRICING: BannerPricing = {
  perDayMillimes: { home_top: 15_000, search_inline: 8_000 },
  governorateMultiplierPercent: 250,
};

export async function getPricingConfig(db: Db): Promise<PricingConfig> {
  const row = await db.platformConfig.findUnique({ where: { key: PLATFORM_CONFIG_KEYS.pricing } });
  if (!row) return DEFAULT_PRICING_CONFIG;
  const parsed = pricingConfigSchema.safeParse(row.value);
  return parsed.success ? parsed.data : DEFAULT_PRICING_CONFIG;
}

export async function setPricingConfig(db: Db, value: PricingConfig): Promise<PricingConfig> {
  const data = pricingConfigSchema.parse(value);
  await db.platformConfig.upsert({
    where: { key: PLATFORM_CONFIG_KEYS.pricing },
    create: { key: PLATFORM_CONFIG_KEYS.pricing, value: data },
    update: { value: data },
  });
  return data;
}

const isNonNegativeInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0;

export async function getBannerPricing(db: Db): Promise<BannerPricing> {
  const row = await db.platformConfig.findUnique({
    where: { key: PLATFORM_CONFIG_KEYS.bannerPricing },
  });
  const value = row?.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return DEFAULT_BANNER_PRICING;
  }
  const rec = value as Record<string, unknown>;
  const perDay = (rec.perDayMillimes ?? {}) as Record<string, unknown>;
  const { home_top: homeTop, search_inline: searchInline } = perDay;
  const multiplier = rec.governorateMultiplierPercent;
  return {
    perDayMillimes: {
      home_top: isNonNegativeInt(homeTop)
        ? homeTop
        : DEFAULT_BANNER_PRICING.perDayMillimes.home_top,
      search_inline: isNonNegativeInt(searchInline)
        ? searchInline
        : DEFAULT_BANNER_PRICING.perDayMillimes.search_inline,
    },
    governorateMultiplierPercent: isNonNegativeInt(multiplier)
      ? multiplier
      : DEFAULT_BANNER_PRICING.governorateMultiplierPercent,
  };
}
