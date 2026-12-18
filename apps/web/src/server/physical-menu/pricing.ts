/**
 * Server-side prices of physical menus and refill kits. Everything comes from the admin pricing
 * config (`PlatformConfig.pricing.physicalMenu`), the template base price and the business plan
 * discount — the client never sends a price.
 */
import { getPricingConfig, prisma, type PhysicalMenuTemplate } from '@ordery/db';
import {
  PAPER_SIZES_MM,
  computePhysicalMenuPrice,
  type PhysicalMenuPrice,
  type PhysicalMenuSize,
  type PricingConfig,
} from '@ordery/shared';
import { getBusinessPlan } from '../plan';

export type PhysicalMenuPricing = PricingConfig['physicalMenu'];

export async function physicalMenuPricing(): Promise<PhysicalMenuPricing> {
  return (await getPricingConfig(prisma)).physicalMenu;
}

const STANDARD_SIZES = (Object.keys(PAPER_SIZES_MM) as Exclude<PhysicalMenuSize, 'custom'>[]).sort(
  (a, b) => PAPER_SIZES_MM[a].width * PAPER_SIZES_MM[a].height - PAPER_SIZES_MM[b].width * PAPER_SIZES_MM[b].height,
);

/**
 * Size multiplier (percent). Standard sizes read the config. A custom size is priced like the
 * smallest standard size that covers its area; beyond A1 the A1 price grows with the area.
 */
export function sizeMultiplierPercent(
  pricing: PhysicalMenuPricing,
  size: string,
  customSizeMm?: { width: number; height: number } | null,
): number {
  const table = pricing.sizeMultiplierPercent;
  if (size !== 'custom') return table[size] ?? 100;
  if (!customSizeMm) return table.custom ?? 100;
  const area = customSizeMm.width * customSizeMm.height;
  for (const code of STANDARD_SIZES) {
    const paper = PAPER_SIZES_MM[code];
    if (area <= paper.width * paper.height) return table[code] ?? 100;
  }
  const a1 = PAPER_SIZES_MM.A1;
  return Math.round(((table.A1 ?? 420) * area) / (a1.width * a1.height));
}

export function materialMultiplierPercent(pricing: PhysicalMenuPricing, material: string): number {
  return pricing.materialMultiplierPercent[material] ?? 100;
}

export async function planDiscountPercent(businessId: string): Promise<number> {
  const plan = await getBusinessPlan(businessId);
  return plan.limits.physicalMenuDiscountPercent ?? 0;
}

export interface MenuPriceInput {
  template: Pick<PhysicalMenuTemplate, 'basePriceMillimes'>;
  size: string;
  customSizeMm?: { width: number; height: number } | null;
  material: string;
  quantity: number;
  /** Tiles of the digit kit (needed + spares). */
  tileCount: number;
  discountPercent: number;
  pricing: PhysicalMenuPricing;
}

export function menuPrice(input: MenuPriceInput): PhysicalMenuPrice {
  return computePhysicalMenuPrice({
    basePriceMillimes: input.template.basePriceMillimes,
    sizeMultiplierPercent: sizeMultiplierPercent(input.pricing, input.size, input.customSizeMm),
    materialMultiplierPercent: materialMultiplierPercent(input.pricing, input.material),
    quantity: input.quantity,
    tileCount: input.tileCount,
    tileUnitMillimes: input.pricing.tileUnitMillimes,
    discountPercent: input.discountPercent,
    shippingMillimes: input.pricing.shippingMillimes,
  });
}

/** Refill kit: tiles × tile price − plan discount + shipping. */
export function refillPrice(
  tileCount: number,
  pricing: PhysicalMenuPricing,
  discountPercent: number,
): PhysicalMenuPrice {
  return computePhysicalMenuPrice({
    basePriceMillimes: 0,
    quantity: 1,
    tileCount,
    tileUnitMillimes: pricing.tileUnitMillimes,
    discountPercent,
    shippingMillimes: pricing.shippingMillimes,
  });
}
