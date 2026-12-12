/** Analytics, home feed, notifications, account, uploads and admin — inputs and DTOs. */
import { z } from 'zod';
import { ANALYTICS_MAX_BATCH } from '../constants/domain';
import { bannerDtoSchema } from './commerce';
import {
  analyticsEventTypeSchema,
  analyticsSourceSchema,
  dateTimeSchema,
  emailSchema,
  governorateSchema,
  idSchema,
  isoDateTimeSchema,
  localDateSchema,
  localeSchema,
  millimesSchema,
  notificationTypeSchema,
  optionalPhoneSchema,
  paginationQuerySchema,
  phoneSchema,
  queryBoolean,
  staffRoleSchema,
  userRoleSchema,
  venueStatusSchema,
} from './common';
import { eventDtoSchema } from './order';
import { venueCardSchema } from './venue';

// ── Analytics ────────────────────────────────────────────────────────────────
/** `meta` is flat (no nesting) and small: a few short keys with short scalar values. */
export const ANALYTICS_META_MAX_KEYS = 8;
export const ANALYTICS_META_MAX_KEY_LENGTH = 40;
export const analyticsEventSchema = z.object({
  venueId: idSchema,
  type: analyticsEventTypeSchema,
  source: analyticsSourceSchema,
  tableId: idSchema.nullish(),
  /** Small free-form context: `{ itemId }`, `{ boostId }`, `{ placement }`… */
  meta: z
    .record(z.string().max(ANALYTICS_META_MAX_KEY_LENGTH), z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))
    .refine((meta) => Object.keys(meta).length <= ANALYTICS_META_MAX_KEYS, { message: 'too_many_keys' })
    .optional(),
  /** Client timestamp; the server falls back to its own clock and rejects far-off values. */
  at: dateTimeSchema.optional(),
});
export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

/** `POST /analytics` (batched, write-only). */
export const analyticsBatchSchema = z.object({
  events: z.array(analyticsEventSchema).min(1).max(ANALYTICS_MAX_BATCH),
});
export type AnalyticsBatchInput = z.infer<typeof analyticsBatchSchema>;

export const analyticsQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => d === 7 || d === 30 || d === 90, { message: 'invalid_period' })
    .default(7),
});

const seriesPoint = z.object({ date: z.string(), value: z.number() });
/** `GET /biz/venues/:id/analytics` */
export const analyticsResponseSchema = z.object({
  days: z.number().int(),
  /** Period actually returned after applying the plan limit. */
  effectiveDays: z.number().int(),
  kpis: z.object({
    venueViews: z.number().int(),
    menuViews: z.number().int(),
    qrScans: z.number().int(),
    calls: z.number().int(),
    directions: z.number().int(),
    whatsapp: z.number().int(),
    orders: z.number().int(),
    revenueMillimes: z.number().int(),
    avgRating: z.number(),
    followers: z.number().int(),
    boostImpressions: z.number().int(),
    boostClicks: z.number().int(),
    ctrPercent: z.number(),
  }),
  series: z.object({
    venueViews: z.array(seriesPoint),
    menuViews: z.array(seriesPoint),
    qrScans: z.array(seriesPoint),
    orders: z.array(seriesPoint),
  }),
  scansByTable: z.array(
    z.object({ tableId: idSchema.nullable(), label: z.string(), scans: z.number().int() }),
  ),
  topViewedItems: z.array(
    z.object({ itemId: idSchema, name: z.string(), views: z.number().int() }),
  ),
  topOrderedItems: z.array(
    z.object({
      itemId: idSchema.nullable(),
      name: z.string(),
      qty: z.number().int(),
      revenueMillimes: z.number().int(),
    }),
  ),
});
export type AnalyticsResponse = z.infer<typeof analyticsResponseSchema>;

// ── Home feed ────────────────────────────────────────────────────────────────
/** `GET /home` */
export const homeFeedSchema = z.object({
  area: z.object({
    governorate: governorateSchema.nullable(),
    neighborhood: z.string().nullable(),
    label: z.string(),
  }),
  banner: bannerDtoSchema.nullable(),
  /** Boosted venues — every card has `sponsored: true`. */
  featured: z.array(venueCardSchema),
  openNow: z.array(venueCardSchema),
  eventsThisWeek: z.array(eventDtoSchema),
  topRated: z.array(venueCardSchema),
  newVenues: z.array(venueCardSchema),
});
export type HomeFeed = z.infer<typeof homeFeedSchema>;

// ── Account ──────────────────────────────────────────────────────────────────
export const meUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: optionalPhoneSchema,
  locale: localeSchema.optional(),
  avatar: z.string().trim().max(500).nullish(),
  notificationPrefs: z
    .object({ orders: z.boolean(), events: z.boolean(), replies: z.boolean() })
    .partial()
    .optional(),
});
export type MeUpdateInput = z.infer<typeof meUpdateSchema>;

/** `GET /me` */
export const meSchema = z.object({
  id: idSchema,
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  avatar: z.string().nullable(),
  locale: localeSchema,
  role: userRoleSchema,
  notificationPrefs: z.object({ orders: z.boolean(), events: z.boolean(), replies: z.boolean() }),
  businesses: z.array(z.object({ id: idSchema, displayName: z.string(), planCode: z.string() })),
  venues: z.array(
    z.object({
      id: idSchema,
      slug: z.string(),
      name: z.string(),
      businessId: idSchema,
      status: venueStatusSchema,
      /** `owner` or the staff sub-role. */
      role: z.union([z.literal('owner'), staffRoleSchema]),
    }),
  ),
});
export type Me = z.infer<typeof meSchema>;

export const pushTokenSchema = z.object({
  token: z.string().trim().min(10).max(300),
  platform: z.enum(['ios', 'android', 'web']),
});
export type PushTokenInput = z.infer<typeof pushTokenSchema>;

export const passwordSchema = z.string().min(8).max(128);
export const signUpSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
  locale: localeSchema.optional(),
});
export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const otpRequestSchema = z.object({ phone: phoneSchema });
export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;

// ── Notifications ────────────────────────────────────────────────────────────
export const notificationDtoSchema = z.object({
  id: idSchema,
  type: notificationTypeSchema,
  /** i18n key + params so each client renders it in its own locale. */
  payload: z.object({
    titleKey: z.string().optional(),
    params: z.record(z.union([z.string(), z.number()])).optional(),
    venueSlug: z.string().optional(),
    orderId: z.string().optional(),
    eventId: z.string().optional(),
    reviewId: z.string().optional(),
    physicalMenuOrderId: z.string().optional(),
    url: z.string().optional(),
  }),
  readAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type NotificationDto = z.infer<typeof notificationDtoSchema>;
export const notificationListQuerySchema = paginationQuerySchema.extend({ unread: queryBoolean });
export const notificationReadSchema = z.object({
  /** Omit to mark everything as read. */
  ids: z.array(idSchema).max(200).optional(),
});

// ── Uploads ──────────────────────────────────────────────────────────────────
export const uploadKindSchema = z.enum([
  'cover',
  'logo',
  'photo',
  'item',
  'event',
  'review',
  'banner',
  'avatar',
  'menu_import',
]);
export type UploadKind = z.infer<typeof uploadKindSchema>;

// ── Admin ────────────────────────────────────────────────────────────────────
export const adminVenueUpdateSchema = z.object({
  verified: z.boolean().optional(),
  status: venueStatusSchema.optional(),
  reason: z.string().trim().max(300).nullish(),
});
export const adminVenueListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  status: venueStatusSchema.optional(),
  verified: queryBoolean,
  governorate: governorateSchema.optional(),
});
export const adminReviewModerationSchema = z.object({
  action: z.enum(['hide', 'restore', 'dismiss_reports']),
  reason: z.string().trim().max(300).nullish(),
});
export const adminUserUpdateSchema = z.object({
  role: userRoleSchema.optional(),
  banned: z.boolean().optional(),
  banReason: z.string().trim().max(300).nullish(),
});
export const adminUserListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  role: userRoleSchema.optional(),
  banned: queryBoolean,
});
export const adminBoostActionSchema = z.object({
  action: z.enum(['cancel', 'refund']),
  reason: z.string().trim().max(300).nullish(),
});

const durationPrices = z.object({
  3: millimesSchema,
  7: millimesSchema,
  14: millimesSchema,
  30: millimesSchema,
});
const perBoostType = <T extends z.ZodTypeAny>(value: T) =>
  z.object({ featured_home: value, top_search: value, map_pin: value, event_highlight: value });

/** Admin "Plans & pricing config" (boost prices per type and duration, caps, physical menu pricing). */
export const pricingConfigSchema = z.object({
  boost: z.object({
    prices: perBoostType(durationPrices),
    governorateMultiplierPercent: z.number().int().min(100).max(1000),
    caps: perBoostType(z.number().int().min(1).max(100)),
  }),
  physicalMenu: z.object({
    tileUnitMillimes: millimesSchema,
    shippingMillimes: millimesSchema,
    spareKit: z.number().int().min(0).max(20),
    sizeMultiplierPercent: z.record(z.number().int().min(1).max(5000)),
    materialMultiplierPercent: z.record(z.number().int().min(1).max(5000)),
  }),
});
export type PricingConfig = z.infer<typeof pricingConfigSchema>;

export const ramadanDatesSchema = z
  .object({
    year: z.number().int().min(2024).max(2100),
    start: localDateSchema,
    end: localDateSchema,
    approximate: z.boolean().default(true),
  })
  .refine((v) => v.end >= v.start, { message: 'ends_before_starts', path: ['end'] });
export type RamadanDatesInput = z.infer<typeof ramadanDatesSchema>;

export const neighborhoodSuggestionSchema = z.object({
  governorate: governorateSchema,
  city: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  nameAr: z.string().trim().max(80).nullish(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const auditLogQuerySchema = paginationQuerySchema.extend({
  actorId: idSchema.optional(),
  entity: z.string().trim().max(60).optional(),
  entityId: idSchema.optional(),
  action: z.string().trim().max(80).optional(),
});
export const auditLogDtoSchema = z.object({
  id: idSchema,
  actor: z.object({ id: idSchema.nullable(), name: z.string() }),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  diff: z.unknown().nullable(),
  createdAt: isoDateTimeSchema,
});

export const adminStatsSchema = z.object({
  venues: z.object({
    total: z.number().int(),
    published: z.number().int(),
    verified: z.number().int(),
  }),
  users: z.number().int(),
  orders: z.number().int(),
  activeBoosts: z.number().int(),
  physicalOrdersByStatus: z.record(z.number().int()),
  revenueByPurpose: z.record(z.number().int()),
  pendingBanners: z.number().int(),
  reportedReviews: z.number().int(),
});
export type AdminStats = z.infer<typeof adminStatsSchema>;

/** `/api/health` */
export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.boolean(),
  time: isoDateTimeSchema,
  version: z.string().optional(),
});
