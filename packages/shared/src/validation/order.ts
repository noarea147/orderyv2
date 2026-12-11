/** Orders, reviews and events — inputs and DTOs. */
import { z } from 'zod';
import {
  ORDER_MAX_ITEMS,
  ORDER_MAX_QTY_PER_ITEM,
  REVIEW_MAX_PHOTOS,
  REVIEW_MAX_TEXT_LENGTH,
} from '../constants/domain';
import { pickTranslation, toLocale, translate } from '../i18n';
import { formatTND } from '../money';
import { isValidRRule } from '../rrule';
import {
  csvArray,
  dateTimeSchema,
  eventCategorySchema,
  eventStatusSchema,
  governorateSchema,
  idSchema,
  imageVariantsSchema,
  isoDateTimeSchema,
  latSchema,
  lngSchema,
  localDateSchema,
  millimesSchema,
  optionalTranslationsSchema,
  optionalUrlSchema,
  orderStatusSchema,
  orderTypeSchema,
  paginationQuerySchema,
  paymentMethodSchema,
  paymentStatusSchema,
  phoneSchema,
  qrTokenSchema,
  queryBoolean,
  queryNumber,
  ratingSchema,
  reviewSortSchema,
  reviewStatusSchema,
} from './common';

// ── Orders ───────────────────────────────────────────────────────────────────
export const orderItemInputSchema = z.object({
  itemId: idSchema,
  variantId: idSchema.nullish(),
  optionIds: z.array(idSchema).max(20).default([]),
  qty: z.number().int().min(1).max(ORDER_MAX_QTY_PER_ITEM),
  note: z.string().trim().max(200).nullish(),
});
export type OrderItemInput = z.infer<typeof orderItemInputSchema>;

/**
 * `POST /orders`. Prices are NEVER sent by the client: the server recomputes every line from the DB.
 * Dine-in requires the table's `qrToken`; guests (no session) must give a name and a phone.
 */
export const orderCreateSchema = z
  .object({
    venueId: idSchema,
    type: orderTypeSchema,
    qrToken: qrTokenSchema.nullish(),
    items: z.array(orderItemInputSchema).min(1).max(ORDER_MAX_ITEMS),
    note: z.string().trim().max(500).nullish(),
    paymentMethod: paymentMethodSchema,
    /** Requested pickup time (pickup only); null = as soon as possible. */
    pickupAt: dateTimeSchema.nullish(),
    guestName: z.string().trim().min(2).max(80).nullish(),
    guestPhone: phoneSchema.nullish(),
    /** Client-generated key to make retries safe. */
    idempotencyKey: z.string().trim().min(8).max(80).optional(),
  })
  .refine((o) => o.type !== 'dine_in' || !!o.qrToken, {
    message: 'qr_token_required',
    path: ['qrToken'],
  });
export type OrderCreateInput = z.infer<typeof orderCreateSchema>;

/** Staff status update (`PATCH /biz/orders/:id`). A reason is required when rejecting. */
export const orderStatusUpdateSchema = z
  .object({
    status: orderStatusSchema,
    reason: z.string().trim().max(200).nullish(),
  })
  .refine((v) => v.status !== 'rejected' || !!v.reason, {
    message: 'reason_required',
    path: ['reason'],
  });
export type OrderStatusUpdateInput = z.infer<typeof orderStatusUpdateSchema>;

export const orderHistoryQuerySchema = paginationQuerySchema.extend({
  status: csvArray(orderStatusSchema),
  type: orderTypeSchema.optional(),
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
  tableId: idSchema.optional(),
});
export type OrderHistoryQuery = z.infer<typeof orderHistoryQuerySchema>;

export const orderItemDtoSchema = z.object({
  id: idSchema,
  itemId: idSchema.nullable(),
  variantId: idSchema.nullable(),
  /** French name (+ variant) at order time. */
  nameSnapshot: z.string(),
  /** The same name per language; null on older orders. Show it with `orderItemName()`. */
  nameTranslations: optionalTranslationsSchema.nullish(),
  options: z.array(
    z.object({
      /** Missing on older orders. */
      optionId: idSchema.optional(),
      group: z.string(),
      groupAr: z.string().nullish(),
      groupEn: z.string().nullish(),
      name: z.string(),
      nameAr: z.string().nullish(),
      nameEn: z.string().nullish(),
      extraMillimes: z.number().int(),
    }),
  ),
  unitMillimes: z.number().int(),
  qty: z.number().int(),
  note: z.string().nullable(),
  unavailable: z.boolean().optional(),
});
export const orderDtoSchema = z.object({
  id: idSchema,
  /** Short human number shown to guest and staff (e.g. "A27"). */
  number: z.string(),
  venueId: idSchema,
  venueName: z.string(),
  venueSlug: z.string(),
  type: orderTypeSchema,
  status: orderStatusSchema,
  table: z.object({ id: idSchema, label: z.string(), zone: z.string().nullable() }).nullable(),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable().optional(),
  note: z.string().nullable(),
  rejectReason: z.string().nullable(),
  pickupAt: isoDateTimeSchema.nullable(),
  items: z.array(orderItemDtoSchema),
  totalMillimes: z.number().int(),
  paymentMethod: paymentMethodSchema,
  paymentStatus: paymentStatusSchema,
  /** Paid, then lines were dropped (item unavailable): amount owed back to the customer. */
  refundDueMillimes: z.number().int().nonnegative().optional(),
  /** Present after `POST /orders` with Konnect: where to send the customer to pay. */
  paymentUrl: z.string().nullish(),
  /** Secret that lets a guest read/stream their own order without an account. */
  accessToken: z.string().optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type OrderItemDto = z.infer<typeof orderItemDtoSchema>;
export type OrderDto = z.infer<typeof orderDtoSchema>;

/** Name of an order line in a language (older orders only have the French snapshot). */
export function orderItemName(
  item: Pick<OrderItemDto, 'nameSnapshot' | 'nameTranslations'>,
  locale: string,
): string {
  return pickTranslation(item.nameTranslations, locale) || item.nameSnapshot;
}

/** Name of a chosen option in a language. */
export function orderOptionName(
  option: { name: string; nameAr?: string | null; nameEn?: string | null },
  locale: string,
): string {
  if (locale === 'ar' && option.nameAr) return option.nameAr;
  if (locale === 'en' && option.nameEn) return option.nameEn;
  return option.name;
}

// ── "Order again" ────────────────────────────────────────────────────────────
export const REORDER_CHANGE_CODES = [
  'removed',
  'sold_out',
  'menu_not_active',
  'variant_gone',
  'option_removed',
  'price_changed',
] as const;

/** One thing that differs between a past order and what can be ordered now. */
export const reorderChangeSchema = z.object({
  code: z.enum(REORDER_CHANGE_CODES),
  item: optionalTranslationsSchema,
  /** `option_removed` */
  option: optionalTranslationsSchema.optional(),
  /** `price_changed`: unit price then and now. */
  fromMillimes: z.number().int().optional(),
  toMillimes: z.number().int().optional(),
  /** `menu_not_active`: hours of the menu. */
  activeFrom: z.string().optional(),
  activeTo: z.string().optional(),
});
export type ReorderChange = z.infer<typeof reorderChangeSchema>;

export const reorderLineSchema = z.object({
  itemId: idSchema,
  name: optionalTranslationsSchema,
  variant: z
    .object({
      id: idSchema,
      name: z.string(),
      nameAr: z.string().nullish(),
      nameEn: z.string().nullish(),
    })
    .nullable(),
  options: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      nameAr: z.string().nullish(),
      nameEn: z.string().nullish(),
    }),
  ),
  /** Current unit price (variant + options). */
  unitMillimes: z.number().int(),
  qty: z.number().int(),
  note: z.string().nullable(),
});
export type ReorderLine = z.infer<typeof reorderLineSchema>;

/** `GET /orders/:id/reorder`: the lines of a past order that can be ordered now, and what changed. */
export const reorderResponseSchema = z.object({
  venue: z.object({ id: idSchema, slug: z.string(), name: z.string() }),
  lines: z.array(reorderLineSchema),
  changes: z.array(reorderChangeSchema),
});
export type ReorderResponse = z.infer<typeof reorderResponseSchema>;

/** A change as a sentence for the customer. */
export function reorderChangeText(change: ReorderChange, locale: string): string {
  return translate(locale, `order.reorderChange.${change.code}`, {
    item: pickTranslation(change.item, locale),
    option: pickTranslation(change.option, locale),
    from: change.activeFrom ?? formatTND(change.fromMillimes ?? 0, toLocale(locale)),
    to: change.activeTo ?? formatTND(change.toMillimes ?? 0, toLocale(locale)),
  });
}

/** Payload of SSE messages on `/orders/:id/stream` and the board stream. */
export const orderEventSchema = z.object({
  type: z.enum(['order.created', 'order.updated', 'ping']),
  order: orderDtoSchema.optional(),
  at: isoDateTimeSchema,
});
export type OrderEvent = z.infer<typeof orderEventSchema>;

/** `GET /q/:qrToken` */
export const qrContextSchema = z.object({
  venueId: idSchema,
  venueSlug: z.string(),
  venueName: z.string(),
  table: z.object({ id: idSchema, label: z.string(), zone: z.string().nullable() }).nullable(),
  orderingEnabled: z.boolean(),
  dineInEnabled: z.boolean(),
  pickupEnabled: z.boolean(),
  showBranding: z.boolean(),
});
export type QrContext = z.infer<typeof qrContextSchema>;

// ── Reviews ──────────────────────────────────────────────────────────────────
const subRating = ratingSchema.nullish();
export const reviewUpsertSchema = z.object({
  rating: ratingSchema,
  food: subRating,
  service: subRating,
  ambiance: subRating,
  value: subRating,
  text: z.string().trim().max(REVIEW_MAX_TEXT_LENGTH).nullish(),
  photos: z.array(imageVariantsSchema).max(REVIEW_MAX_PHOTOS).default([]),
  visitDate: localDateSchema.nullish(),
});
export type ReviewUpsertInput = z.infer<typeof reviewUpsertSchema>;

export const reviewListQuerySchema = paginationQuerySchema.extend({
  sort: reviewSortSchema.default('recent'),
  withPhotos: queryBoolean,
  rating: queryNumber(z.number().int().min(1).max(5)),
});
export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export const reviewReplySchema = z.object({ text: z.string().trim().min(1).max(1000) });
export const reviewReportSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const reviewHelpfulSchema = z.object({ helpful: z.boolean() });
export const bizReviewListQuerySchema = paginationQuerySchema.extend({
  rating: queryNumber(z.number().int().min(1).max(5)),
  replied: queryBoolean,
});

export const reviewDtoSchema = z.object({
  id: idSchema,
  venueId: idSchema,
  author: z.object({ id: idSchema.nullable(), name: z.string(), avatar: z.string().nullable() }),
  rating: z.number().int(),
  food: z.number().int().nullable(),
  service: z.number().int().nullable(),
  ambiance: z.number().int().nullable(),
  value: z.number().int().nullable(),
  text: z.string().nullable(),
  photos: z.array(imageVariantsSchema),
  visitDate: z.string().nullable(),
  helpfulCount: z.number().int(),
  status: reviewStatusSchema,
  reply: z
    .object({ text: z.string(), createdAt: isoDateTimeSchema, updatedAt: isoDateTimeSchema })
    .nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  /** True when the signed-in viewer wrote this review. */
  mine: z.boolean().optional(),
});
export type ReviewDto = z.infer<typeof reviewDtoSchema>;

export const reviewSummarySchema = z.object({
  avgRating: z.number(),
  reviewCount: z.number().int(),
  /** Count per star, index 0 = 1 star … index 4 = 5 stars. */
  distribution: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]),
  subRatings: z.object({
    food: z.number().nullable(),
    service: z.number().nullable(),
    ambiance: z.number().nullable(),
    value: z.number().nullable(),
  }),
});
export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

// ── Events ───────────────────────────────────────────────────────────────────
const eventBase = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(4000).nullish(),
  coverImage: imageVariantsSchema.nullish(),
  startsAt: dateTimeSchema,
  endsAt: dateTimeSchema,
  /** RFC 5545 RRULE (FREQ=DAILY|WEEKLY|MONTHLY; INTERVAL; BYDAY; COUNT; UNTIL). */
  rrule: z.string().trim().max(200).refine(isValidRRule, { message: 'invalid_rrule' }).nullish(),
  category: eventCategorySchema,
  priceMillimes: millimesSchema.nullish(),
  bookingUrl: optionalUrlSchema,
  status: z.enum(['draft', 'published']).default('draft'),
});
export const eventCreateSchema = eventBase.refine(
  (e) => e.endsAt.getTime() > e.startsAt.getTime(),
  {
    message: 'ends_before_starts',
    path: ['endsAt'],
  },
);
export const eventUpdateSchema = eventBase
  .partial()
  .extend({ status: eventStatusSchema.optional() })
  .refine((e) => !e.startsAt || !e.endsAt || e.endsAt.getTime() > e.startsAt.getTime(), {
    message: 'ends_before_starts',
    path: ['endsAt'],
  });
export type EventCreateInput = z.infer<typeof eventCreateSchema>;
export type EventUpdateInput = z.infer<typeof eventUpdateSchema>;

/** `GET /events` (nearby, this week by default). */
export const eventListQuerySchema = paginationQuerySchema.extend({
  lat: queryNumber(latSchema),
  lng: queryNumber(lngSchema),
  radius: queryNumber(z.number().min(0.2).max(100)),
  governorate: governorateSchema.optional(),
  neighborhood: z.string().trim().max(80).optional(),
  category: csvArray(eventCategorySchema),
  from: dateTimeSchema.optional(),
  to: dateTimeSchema.optional(),
});
export type EventListQuery = z.infer<typeof eventListQuerySchema>;

export const eventDtoSchema = z.object({
  id: idSchema,
  venue: z.object({
    id: idSchema,
    slug: z.string(),
    name: z.string(),
    neighborhood: z.string(),
    lat: z.number(),
    lng: z.number(),
    logo: imageVariantsSchema.nullable(),
  }),
  title: z.string(),
  description: z.string().nullable(),
  coverImage: imageVariantsSchema.nullable(),
  /** Start/end of the next (or current) occurrence. */
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  rrule: z.string().nullable(),
  category: eventCategorySchema,
  priceMillimes: z.number().int().nullable(),
  bookingUrl: z.string().nullable(),
  status: eventStatusSchema,
  /** `event_highlight` boost — must be labelled "Sponsorisé". */
  sponsored: z.boolean(),
  boostId: idSchema.nullish(),
});
export type EventDto = z.infer<typeof eventDtoSchema>;
