/** Detail of a payment in the billing list and on its invoice. */

const TOKEN_KEYS: Record<string, string> = {
  featured_home: 'dashboard.boosts.types.featured_home',
  top_search: 'dashboard.boosts.types.top_search',
  map_pin: 'dashboard.boosts.types.map_pin',
  event_highlight: 'dashboard.boosts.types.event_highlight',
  home_top: 'dashboard.boosts.placements.home_top',
  search_inline: 'dashboard.boosts.placements.search_inline',
  free: 'pricing.plans.free',
  pro: 'pricing.plans.pro',
  premium: 'pricing.plans.premium',
  upgrade: 'growth.billing.invoiceKinds.upgrade',
  renewal: 'growth.billing.invoiceKinds.renewal',
  menu: 'growth.billing.invoiceKinds.menu',
  refill_kit: 'growth.billing.invoiceKinds.refill_kit',
};

/** Translates the server label tokens (`type · venue`, `plan · kind`); names stay as they are. */
export function invoiceLabelText(label: string | null, t: (key: string) => string): string {
  return (label ?? '')
    .split(' · ')
    .filter(Boolean)
    .map((token) => (Object.hasOwn(TOKEN_KEYS, token) ? t(TOKEN_KEYS[token] as string) : token))
    .join(' · ');
}

/** Only money that was received gets an invoice. */
export function hasInvoice(status: string): boolean {
  return status === 'paid' || status === 'refunded';
}
