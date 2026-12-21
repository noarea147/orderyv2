/** Price level (1–4) derived from the median item price per section. */
import type { PriceLevel } from './constants/domain';
import { medianMillimes, type Millimes } from './money';

/**
 * Upper bounds (exclusive, in millimes) of levels 1, 2 and 3. Level 4 is everything above.
 * Tuned for Tunisia: express ≈ 2–3 DT, sandwiches ≈ 6–10 DT, restaurant mains ≈ 18–35 DT.
 */
export const PRICE_LEVEL_THRESHOLDS: readonly [Millimes, Millimes, Millimes] = [
  6_000, 14_000, 28_000,
];

export interface PriceLevelSection {
  /** Prices of the items in the section (base price, or cheapest variant), in millimes. */
  itemPricesMillimes: readonly Millimes[];
}

/**
 * Median of each section's median price → level 1–4. Using per-section medians keeps a long
 * drinks list from hiding expensive mains (and the reverse). Returns null when there is no priced item.
 */
export function derivePriceLevel(
  sections: readonly PriceLevelSection[],
  thresholds: readonly [Millimes, Millimes, Millimes] = PRICE_LEVEL_THRESHOLDS,
): PriceLevel | null {
  const medians: Millimes[] = [];
  for (const section of sections) {
    const prices = section.itemPricesMillimes.filter((p) => Number.isSafeInteger(p) && p > 0);
    const m = medianMillimes(prices);
    if (m !== null) medians.push(m);
  }
  const overall = medianMillimes(medians);
  if (overall === null) return null;
  if (overall < thresholds[0]) return 1;
  if (overall < thresholds[1]) return 2;
  if (overall < thresholds[2]) return 3;
  return 4;
}

/** The owner's override wins over the derived level. */
export function effectivePriceLevel(
  derived: PriceLevel | number | null | undefined,
  override: PriceLevel | number | null | undefined,
): PriceLevel | null {
  const pick = override ?? derived;
  if (pick === 1 || pick === 2 || pick === 3 || pick === 4) return pick;
  return null;
}

const priceLabels = {
  fr: { 1: 'Économique', 2: 'Modéré', 3: 'Élevé', 4: 'Très élevé' },
  en: { 1: 'Budget', 2: 'Moderate', 3: 'Expensive', 4: 'Very expensive' },
  ar: { 1: 'اقتصادي', 2: 'متوسط', 3: 'مرتفع', 4: 'مرتفع جدًا' },
} as const;

/** A price category is distinct from an amount in dinars. */
export function priceLevelLabel(level: number | null | undefined, locale = 'fr'): string {
  const valid = effectivePriceLevel(level, null);
  const labels = priceLabels[locale === 'ar' || locale === 'en' ? locale : 'fr'];
  return valid ? labels[valid] : '';
}
