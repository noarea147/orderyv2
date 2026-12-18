/**
 * @ordery/db — Prisma client, generated types and small data helpers.
 *
 *   import { prisma, Prisma, type Venue, OrderStatus } from '@ordery/db';
 */
export { prisma, createPrismaClient, PrismaClient, DEFAULT_DATABASE_URL } from './client';
export type { CreatePrismaOptions } from './client';

// Model types (`User`, `Venue`, …), enums (`OrderStatus`, …) and the `Prisma` namespace
// (`Prisma.VenueWhereInput`, `Prisma.TransactionClient`, `Prisma.sql`, …).
export * from './generated/prisma/client';

export {
  readTranslations,
  readImage,
  readImageList,
  readOrderOptions,
  readTileCounts,
  readDigitSlots,
  venueSearchText,
  itemSearchText,
} from './json';
export type { OrderOptionSnapshot, DigitSlotSnapshot } from './json';

export {
  PLATFORM_CONFIG_KEYS,
  DEFAULT_PRICING_CONFIG,
  DEFAULT_BANNER_PRICING,
  getPricingConfig,
  setPricingConfig,
  getBannerPricing,
} from './config';
export type { PlatformConfigKey, BannerPricing, Db } from './config';
