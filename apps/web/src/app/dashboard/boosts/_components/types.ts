import type { BoostQuoteResult, BoostResultsView, BoostView } from '@/server/boosts/service';
import type { BannerView } from '@/server/boosts/banners';

export type { BannerView, BoostQuoteResult, BoostResultsView, BoostView };

/** `GET /biz/boosts/options`. */
export interface BoostOptions {
  venue: { id: string; name: string; governorate: string; neighborhood: string; city: string; status: string };
  prices: {
    type: BoostType;
    cap: number;
    durations: { durationDays: BoostDuration; neighborhoodMillimes: number; governorateMillimes: number }[];
  }[];
  freeMonthlyBoost: { days: number; available: boolean };
  events: { id: string; title: string; startsAt: string; recurring: boolean }[];
}

export type BoostType = 'featured_home' | 'top_search' | 'map_pin' | 'event_highlight';
export type BoostDuration = 3 | 7 | 14 | 30;
export const BOOST_TYPE_LIST: BoostType[] = ['featured_home', 'top_search', 'map_pin', 'event_highlight'];
export const BOOST_DURATION_LIST: BoostDuration[] = [3, 7, 14, 30];

export const growthKeys = {
  boostOptions: (venueId: string) => ['growth', venueId, 'boost-options'] as const,
  boosts: (venueId: string) => ['growth', venueId, 'boosts'] as const,
  boostQuote: (venueId: string, params: unknown) => ['growth', venueId, 'boost-quote', params] as const,
  boostResults: (boostId: string) => ['growth', 'boost-results', boostId] as const,
  banners: (venueId: string) => ['growth', venueId, 'banners'] as const,
  bannerQuote: (params: unknown) => ['growth', 'banner-quote', params] as const,
};
