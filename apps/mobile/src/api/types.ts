import type {
  BannerDto,
  EventDto,
  NotificationDto,
  OrderDto,
  ReviewDto,
  ReviewSummary,
  VenueCard,
} from '@ordery/shared';

export type { VenueCard };

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Area {
  governorate: string | null;
  neighborhood: string | null;
}

export interface VenueSearchResponse extends Paginated<VenueCard> {
  total: number;
  area: Area;
  /** Sponsored `search_inline` banner (first page of list searches only). */
  banner?: BannerDto | null;
}

export interface ReviewsResponse extends Paginated<ReviewDto & { markedHelpful?: boolean }> {
  summary: ReviewSummary | null;
  myReview: ReviewDto | null;
}

export interface VenueEventsResponse {
  upcoming: EventDto[];
  past: EventDto[];
}

export interface EventsResponse extends Paginated<EventDto> {
  area: Area;
  from: string;
  to: string;
}

export interface SuggestResponse {
  venues: {
    id: string;
    slug: string;
    name: string;
    neighborhood: string;
    distanceMeters: number | null;
  }[];
  items: { name: string; venueCount: number }[];
  neighborhoods: { name: string; governorate: string; slug: string }[];
}

export type SavedVenue = VenueCard & { savedAt: string };

/** `OrderView` (ordering contract): shared OrderDto + payment fields. */
export type OrderView = OrderDto & { paymentId: string | null; itemCount: number };

export interface ServiceRequestDto {
  id: string;
  venueId: string;
  type: 'call_waiter' | 'bill';
  status: 'open' | 'acknowledged';
  table: { id: string; label: string; zone: string | null } | null;
  note: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
}

export interface PaymentDto {
  id: string;
  provider: string;
  purpose: string;
  refId: string;
  amountMillimes: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
  paymentUrl: string | null;
  createdAt: string;
}

export interface NotificationsResponse extends Paginated<NotificationDto> {
  unread: number;
}

export type MyReview = ReviewDto & { venue: { id: string; slug: string; name: string } };
