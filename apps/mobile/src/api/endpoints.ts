import {
  type AnalyticsEventInput,
  type EventDto,
  type HomeFeed,
  type Me,
  type MeUpdateInput,
  type OrderCreateInput,
  type QrContext,
  type ReorderResponse,
  type ReviewDto,
  type ReviewUpsertInput,
  type VenueDetail,
  type VenueMenuResponse,
  homeFeedSchema,
  meSchema,
  qrContextSchema,
  reorderResponseSchema,
  venueDetailSchema,
  venueMenuResponseSchema,
} from '@ordery/shared';

import { api, authRequest, request, type Query } from './client';
import type {
  EventsResponse,
  MyReview,
  NotificationsResponse,
  OrderView,
  Paginated,
  PaymentDto,
  ReviewsResponse,
  SavedVenue,
  ServiceRequestDto,
  SuggestResponse,
  VenueEventsResponse,
  VenueSearchResponse,
} from './types';

export interface Coords {
  lat: number;
  lng: number;
}

export interface VenueSearchParams {
  lat?: number;
  lng?: number;
  radius?: number;
  q?: string;
  types?: string[];
  amenities?: string[];
  openNow?: boolean;
  priceLevel?: number[];
  minRating?: number;
  governorate?: string;
  neighborhood?: string;
  sort?: 'recommended' | 'distance' | 'rating' | 'price';
  bbox?: string;
  cursor?: string | null;
  limit?: number;
}

const enc = encodeURIComponent;

export const endpoints = {
  // ── Public ────────────────────────────────────────────────────────────────
  home: (q: { lat?: number; lng?: number; governorate?: string; neighborhood?: string }) =>
    request<HomeFeed>('GET', '/home', { query: { ...q, source: 'app' }, schema: homeFeedSchema }),
  searchVenues: (params: VenueSearchParams) =>
    api.get<VenueSearchResponse>('/venues', { ...(params as Query), source: 'app' }),
  suggest: (q: string, coords?: Coords | null) =>
    api.get<SuggestResponse>('/search/suggest', { q, lat: coords?.lat, lng: coords?.lng }),
  venue: (slug: string, coords?: Coords | null) =>
    request<VenueDetail>('GET', `/venues/${enc(slug)}`, {
      query: { lat: coords?.lat, lng: coords?.lng, source: 'app' },
      schema: venueDetailSchema,
    }),
  venueMenu: (slug: string) =>
    request<VenueMenuResponse>('GET', `/venues/${enc(slug)}/menu`, {
      schema: venueMenuResponseSchema,
    }),
  venueReviews: (
    slug: string,
    q: { sort?: string; withPhotos?: boolean; cursor?: string | null; limit?: number },
  ) => api.get<ReviewsResponse>(`/venues/${enc(slug)}/reviews`, q as Query),
  venueEvents: (slug: string) => api.get<VenueEventsResponse>(`/venues/${enc(slug)}/events`),
  events: (q: { lat?: number; lng?: number; governorate?: string; neighborhood?: string }) =>
    api.get<EventsResponse>('/events', q),
  event: (id: string) => api.get<EventDto>(`/events/${enc(id)}`),
  qr: (token: string) =>
    request<QrContext>('GET', `/q/${enc(token)}`, {
      query: { source: 'app' },
      schema: qrContextSchema,
    }),
  analytics: (events: AnalyticsEventInput[]) =>
    api.post<{ accepted: number }>('/analytics', { events }),

  // ── Account ───────────────────────────────────────────────────────────────
  me: () => request<Me>('GET', '/me', { schema: meSchema }),
  updateMe: (body: MeUpdateInput) => api.patch<Me>('/me', body),
  deleteMe: () => api.del<{ deleted: true }>('/me', { confirm: true }),
  signIn: (email: string, password: string) =>
    authRequest<{ user?: { id: string } }>('/sign-in/email', { email, password }),
  signUp: (name: string, email: string, password: string, locale: string) =>
    authRequest<{ user?: { id: string } }>('/sign-up/email', { name, email, password, locale }),
  signInGoogle: (idToken: string) =>
    authRequest<{ user?: { id: string } }>('/sign-in/social', {
      provider: 'google',
      idToken: { token: idToken },
    }),
  sendOtp: (phoneNumber: string) =>
    authRequest<{ status?: boolean }>('/phone-number/send-otp', { phoneNumber }),
  verifyOtp: (phoneNumber: string, code: string) =>
    authRequest<{ status?: boolean }>('/phone-number/verify', { phoneNumber, code }),
  signOut: () => authRequest<{ success?: boolean }>('/sign-out', {}),

  // ── Favorites / follows ───────────────────────────────────────────────────
  favorites: (coords?: Coords | null, cursor?: string | null) =>
    api.get<Paginated<SavedVenue>>('/favorites', {
      lat: coords?.lat,
      lng: coords?.lng,
      cursor,
      limit: 50,
    }),
  addFavorite: (venueId: string) => api.post<{ favorited: boolean }>('/favorites', { venueId }),
  removeFavorite: (venueId: string) => api.del<{ favorited: boolean }>(`/favorites/${enc(venueId)}`),
  follows: (coords?: Coords | null, cursor?: string | null) =>
    api.get<Paginated<SavedVenue>>('/follows', {
      lat: coords?.lat,
      lng: coords?.lng,
      cursor,
      limit: 50,
    }),
  follow: (venueId: string) =>
    api.post<{ following: boolean; followerCount: number }>('/follows', { venueId }),
  unfollow: (venueId: string) =>
    api.del<{ following: boolean; followerCount: number }>(`/follows/${enc(venueId)}`),

  // ── Reviews ───────────────────────────────────────────────────────────────
  createReview: (venueId: string, body: ReviewUpsertInput) =>
    api.post<{ review: ReviewDto; moderation: 'profanity' | 'burst' | null }>('/reviews', {
      ...body,
      venueId,
    }),
  updateReview: (id: string, body: ReviewUpsertInput) =>
    api.patch<{ review: ReviewDto; moderation: 'profanity' | 'burst' | null }>(
      `/reviews/${enc(id)}`,
      body,
    ),
  deleteReview: (id: string) => api.del<void>(`/reviews/${enc(id)}`),
  markHelpful: (id: string, helpful: boolean) =>
    api.post<{ helpful: boolean; helpfulCount: number }>(`/reviews/${enc(id)}/helpful`, {
      helpful,
    }),
  reportReview: (id: string, reason: string) =>
    api.post<{ reported: true }>(`/reviews/${enc(id)}/report`, { reason }),
  myReviews: (cursor?: string | null) =>
    api.get<Paginated<MyReview>>('/me/reviews', { cursor, limit: 20 }),

  // ── Orders ────────────────────────────────────────────────────────────────
  createOrder: (body: OrderCreateInput & { returnUrl?: string }, idempotencyKey: string) =>
    api.post<OrderView & { paymentUrl?: string | null; accessToken?: string }>('/orders', body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  order: (id: string, token?: string | null) =>
    api.get<OrderView>(`/orders/${enc(id)}`, { token: token ?? undefined }),
  cancelOrder: (id: string, token?: string | null) =>
    api.post<OrderView>(`/orders/${enc(id)}/cancel${token ? `?token=${enc(token)}` : ''}`),
  /** "Order again": what can still be ordered from a past order, re-priced, and what changed. */
  reorder: (id: string, token?: string | null) =>
    request<ReorderResponse>('GET', `/orders/${enc(id)}/reorder`, {
      query: { token: token ?? undefined },
      schema: reorderResponseSchema,
    }),
  myOrders: (cursor?: string | null) =>
    api.get<Paginated<OrderView>>('/me/orders', { cursor, limit: 20 }),
  initPayment: (paymentId: string, returnUrl: string, token?: string | null) =>
    api.post<PaymentDto>(
      `/payments/${enc(paymentId)}/init${token ? `?token=${enc(token)}` : ''}`,
      { returnUrl },
    ),
  payment: (paymentId: string, token?: string | null) =>
    api.get<PaymentDto>(`/payments/${enc(paymentId)}`, { token: token ?? undefined }),
  serviceRequest: (body: {
    qrToken: string;
    type: 'call_waiter' | 'bill';
    paymentPreference?: 'cash' | 'card';
    note?: string;
  }) => api.post<ServiceRequestDto>('/service-requests', body),
  serviceRequestStatus: (id: string, qrToken: string) =>
    api.get<ServiceRequestDto>(`/service-requests/${enc(id)}`, { qrToken }),

  // ── Notifications / push ──────────────────────────────────────────────────
  notifications: (cursor?: string | null) =>
    api.get<NotificationsResponse>('/notifications', { cursor, limit: 30 }),
  unreadCount: () => api.get<{ unread: number }>('/notifications/unread-count'),
  markRead: (ids?: string[]) =>
    api.post<{ updated: number; unread: number }>('/notifications/read', ids ? { ids } : {}),
  registerPushToken: (token: string, platform: 'ios' | 'android' | 'web') =>
    api.post<{ id: string }>('/push-tokens', { token, platform }),
  removePushToken: (token: string) => api.del<{ removed: number }>('/push-tokens', { token }),
};
