/** Boosts, banners, plans/subscriptions, payments and physical menus — inputs and DTOs. */
import { z } from 'zod';
import { TILE_CHARS } from '../physicalMenu';
import {
  areaScopeSchema,
  bannerPlacementSchema,
  bannerStatusSchema,
  boostDurationSchema,
  boostStatusSchema,
  boostTypeSchema,
  dateTimeSchema,
  hexColorSchema,
  idSchema,
  imageVariantsSchema,
  isoDateTimeSchema,
  millimesSchema,
  optionalUrlSchema,
  paymentMethodSchema,
  paymentPurposeSchema,
  paymentStatusSchema,
  physicalMenuFontPairSchema,
  physicalMenuFormatSchema,
  physicalMenuLanguageSchema,
  physicalMenuLogoPlacementSchema,
  physicalMenuMaterialSchema,
  physicalMenuSizeSchema,
  physicalMenuStatusSchema,
  planCodeSchema,
  priceSlotFormatSchema,
  shippingAddressSchema,
  subscriptionStatusSchema,
} from './common';

// ── Boosts ───────────────────────────────────────────────────────────────────
const boostRequestBase = z.object({
  venueId: idSchema,
  type: boostTypeSchema,
  scope: areaScopeSchema,
  durationDays: boostDurationSchema,
  /** Defaults to now. */
  startsAt: dateTimeSchema.optional(),
  /** Required for `event_highlight`. */
  eventId: idSchema.nullish(),
});
const eventRequired = (v: { type: string; eventId?: string | null }): boolean =>
  v.type !== 'event_highlight' || !!v.eventId;

export const boostQuoteSchema = boostRequestBase.refine(eventRequired, {
  message: 'event_required',
  path: ['eventId'],
});
export type BoostQuoteInput = z.infer<typeof boostQuoteSchema>;

export const boostCreateSchema = boostRequestBase
  .extend({
    paymentMethod: z.literal('konnect').default('konnect'),
    /** Premium plan: spend the free monthly `featured_home` boost instead of paying. */
    useFreeMonthlyBoost: z.boolean().default(false),
  })
  .refine(eventRequired, { message: 'event_required', path: ['eventId'] });
export type BoostCreateInput = z.infer<typeof boostCreateSchema>;

export const boostQuoteResponseSchema = z.object({
  priceMillimes: z.number().int(),
  perDayMillimes: z.number().int(),
  durationDays: z.number().int(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  /** False when the cap for this placement + area is reached for the requested dates. */
  available: z.boolean(),
  cap: z.number().int(),
  concurrent: z.number().int(),
  nextAvailableStart: isoDateTimeSchema,
  estimatedReach: z.object({ low: z.number().int(), high: z.number().int() }),
  freeMonthlyBoostAvailable: z.boolean(),
});
export type BoostQuoteResponse = z.infer<typeof boostQuoteResponseSchema>;

export const boostDtoSchema = z.object({
  id: idSchema,
  venueId: idSchema,
  venueName: z.string().optional(),
  type: boostTypeSchema,
  scope: z.object({
    kind: z.string(),
    governorate: z.string(),
    neighborhood: z.string().nullish(),
  }),
  eventId: idSchema.nullable(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  priceMillimes: z.number().int(),
  status: boostStatusSchema,
  impressions: z.number().int(),
  clicks: z.number().int(),
  /** Present right after creation when a payment is required. */
  paymentId: idSchema.nullish(),
  paymentUrl: z.string().nullish(),
});
export type BoostDto = z.infer<typeof boostDtoSchema>;

export const boostResultsSchema = z.object({
  boost: boostDtoSchema,
  ctrPercent: z.number(),
  /** Venue page views attributed to boost clicks. */
  resultingVenueViews: z.number().int(),
  daily: z.array(
    z.object({ date: z.string(), impressions: z.number().int(), clicks: z.number().int() }),
  ),
});
export type BoostResults = z.infer<typeof boostResultsSchema>;

// ── Banners ──────────────────────────────────────────────────────────────────
export const bannerCreateSchema = z
  .object({
    venueId: idSchema.nullish(),
    image: imageVariantsSchema,
    /** Either an external URL or a venue to open. */
    targetUrl: optionalUrlSchema,
    targetVenueId: idSchema.nullish(),
    placement: bannerPlacementSchema,
    scope: areaScopeSchema,
    startsAt: dateTimeSchema,
    endsAt: dateTimeSchema,
  })
  .refine((b) => b.endsAt.getTime() > b.startsAt.getTime(), {
    message: 'ends_before_starts',
    path: ['endsAt'],
  })
  .refine((b) => !!b.targetUrl || !!b.targetVenueId || !!b.venueId, {
    message: 'target_required',
    path: ['targetUrl'],
  });
export type BannerCreateInput = z.infer<typeof bannerCreateSchema>;

export const bannerReviewSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(300).nullish(),
    /** Price set by the admin on approval. */
    priceMillimes: millimesSchema.optional(),
  })
  .refine((v) => v.decision !== 'reject' || !!v.reason, {
    message: 'reason_required',
    path: ['reason'],
  });
export type BannerReviewInput = z.infer<typeof bannerReviewSchema>;

export const bannerDtoSchema = z.object({
  id: idSchema,
  venueId: idSchema.nullable(),
  image: imageVariantsSchema,
  targetUrl: z.string().nullable(),
  targetVenueSlug: z.string().nullable(),
  placement: bannerPlacementSchema,
  scope: z.object({
    kind: z.string(),
    governorate: z.string(),
    neighborhood: z.string().nullish(),
  }),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  status: bannerStatusSchema,
  impressions: z.number().int(),
  clicks: z.number().int(),
  /** Always true: banners are sponsored content and must be labelled. */
  sponsored: z.literal(true),
});
export type BannerDto = z.infer<typeof bannerDtoSchema>;

// ── Plans & subscriptions ────────────────────────────────────────────────────
export const subscriptionChangeSchema = z.object({
  plan: planCodeSchema,
  paymentMethod: z.literal('konnect').default('konnect'),
});
export type SubscriptionChangeInput = z.infer<typeof subscriptionChangeSchema>;

export const planFeaturesSchema = z.object({
  ordering: z.boolean(),
  events: z.boolean(),
  staff: z.boolean(),
  csvExport: z.boolean(),
  noBranding: z.boolean(),
  priorityListing: z.boolean(),
  boosts: z.boolean(),
  banners: z.boolean(),
});
export const planLimitsSchema = z.object({
  venues: z.number().int().min(0).nullable(),
  menus: z.number().int().min(0).nullable(),
  items: z.number().int().min(0).nullable(),
  staff: z.number().int().min(0).nullable(),
  analyticsDays: z.number().int().min(1).max(730),
  features: planFeaturesSchema,
  monthlyFreeFeaturedBoostDays: z.number().int().min(0).max(31),
  physicalMenuDiscountPercent: z.number().min(0).max(100),
  priority: z.number().int().min(0).max(10),
});
export const planDtoSchema = z.object({
  code: planCodeSchema,
  priceMillimesMonthly: z.number().int(),
  limits: planLimitsSchema,
});
export type PlanDto = z.infer<typeof planDtoSchema>;

export const planUpdateSchema = z.object({
  priceMillimesMonthly: millimesSchema.optional(),
  limits: planLimitsSchema.partial().optional(),
});

export const subscriptionDtoSchema = z.object({
  plan: planDtoSchema,
  status: subscriptionStatusSchema,
  currentPeriodEnd: isoDateTimeSchema.nullable(),
  usage: z.object({ venues: z.number().int(), items: z.number().int(), menus: z.number().int() }),
  paymentUrl: z.string().nullish(),
});
export type SubscriptionDto = z.infer<typeof subscriptionDtoSchema>;

// ── Payments ─────────────────────────────────────────────────────────────────
export const paymentInitSchema = z.object({
  /** Where Konnect sends the customer back. Must be a same-origin path or an app deep link. */
  returnUrl: z.string().trim().max(500).optional(),
});
export const paymentDtoSchema = z.object({
  id: idSchema,
  provider: paymentMethodSchema,
  purpose: paymentPurposeSchema,
  refId: z.string(),
  amountMillimes: z.number().int(),
  status: paymentStatusSchema,
  paymentUrl: z.string().nullish(),
  createdAt: isoDateTimeSchema,
});
export type PaymentDto = z.infer<typeof paymentDtoSchema>;

/** Konnect webhook: `GET/POST /payments/konnect/webhook?payment_ref=…` */
export const konnectWebhookSchema = z.object({
  payment_ref: z.string().trim().min(4).max(120),
});

// ── Physical menus ───────────────────────────────────────────────────────────
const tileCountsShape = Object.fromEntries(
  TILE_CHARS.map((ch) => [ch, z.number().int().min(0)]),
) as Record<(typeof TILE_CHARS)[number], z.ZodNumber>;
export const tileCountsSchema = z.object(tileCountsShape);

const physicalMenuConfigBase = z.object({
  venueId: idSchema,
  templateId: idSchema,
  size: physicalMenuSizeSchema,
  /** Required when `size` is `custom` (millimetres). */
  customSizeMm: z
    .object({
      width: z.number().int().min(50).max(2000),
      height: z.number().int().min(50).max(3000),
    })
    .nullish(),
  material: physicalMenuMaterialSchema,
  quantity: z.number().int().min(1).max(200),
  /** Empty = all sections of the chosen menu. */
  menuId: idSchema.nullish(),
  sectionsIncluded: z.array(idSchema).max(100).default([]),
  /** Empty = all items of the included sections. */
  itemsIncluded: z.array(idSchema).max(500).default([]),
  language: physicalMenuLanguageSchema.default('fr'),
  priceFormat: priceSlotFormatSchema.default('full'),
  /** Keep at least 2 dinar digits per slot so prices can pass 10 DT without a reprint. */
  headroom: z.boolean().default(false),
});
const customSizeOk = (v: { size: string; customSizeMm?: unknown }): boolean =>
  v.size !== 'custom' || !!v.customSizeMm;

/** `POST /biz/physical-menu/quote` */
export const physicalMenuQuoteSchema = physicalMenuConfigBase.refine(customSizeOk, {
  message: 'custom_size_required',
  path: ['customSizeMm'],
});
export type PhysicalMenuQuoteInput = z.infer<typeof physicalMenuQuoteSchema>;

/** `POST /biz/physical-menu` — creates a draft order. */
export const physicalMenuCreateSchema = physicalMenuConfigBase
  .extend({
    colorTheme: hexColorSchema.optional(),
    logoPlacement: physicalMenuLogoPlacementSchema.default('top_center'),
    fontPair: physicalMenuFontPairSchema.default('cairo_inter'),
  })
  .refine(customSizeOk, { message: 'custom_size_required', path: ['customSizeMm'] });
export type PhysicalMenuCreateInput = z.infer<typeof physicalMenuCreateSchema>;

/** `POST /biz/physical-menu/:id/pay` */
export const physicalMenuPaySchema = z.object({
  shippingAddress: shippingAddressSchema,
  /** `cash` = cash on delivery. */
  paymentMethod: paymentMethodSchema,
});
export type PhysicalMenuPayInput = z.infer<typeof physicalMenuPaySchema>;

/** `POST /biz/physical-menu/:id/mark-synced` — omit `slotIds` to sync every out-of-sync slot. */
export const markSyncedSchema = z.object({
  slotIds: z.array(idSchema).max(1000).optional(),
});
export type MarkSyncedInput = z.infer<typeof markSyncedSchema>;

/** `POST /biz/physical-menu/:id/refill-kit` */
export const refillKitSchema = z.object({
  /** Tiles to order; defaults to the suggested refill (shortfall + spares). */
  tiles: tileCountsSchema.partial().optional(),
  shippingAddress: shippingAddressSchema.optional(),
  paymentMethod: paymentMethodSchema.default('cash'),
});
export type RefillKitInput = z.infer<typeof refillKitSchema>;

/** Admin fulfilment update. */
export const physicalMenuAdminUpdateSchema = z.object({
  status: physicalMenuStatusSchema.optional(),
  trackingNote: z.string().trim().max(500).nullish(),
});
export type PhysicalMenuAdminUpdateInput = z.infer<typeof physicalMenuAdminUpdateSchema>;

/** Layout config JSON of a template (consumed by `@ordery/pdf`). */
export const templateLayoutSchema = z.object({
  columns: z.number().int().min(1).max(4),
  /** Max items the template can hold at its reference size. */
  capacity: z.number().int().min(1).max(400),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  /** Tile size in millimetres (width × height) at the reference size. */
  tileMm: z.object({ width: z.number().min(4).max(80), height: z.number().min(6).max(120) }),
  showDescriptions: z.boolean().default(true),
  qr: z.enum(['venue', 'per_table', 'none']).default('venue'),
});
export type TemplateLayout = z.infer<typeof templateLayoutSchema>;

export const physicalMenuTemplateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/, 'invalid_code'),
  name: z.string().trim().min(2).max(80),
  format: physicalMenuFormatSchema,
  sizes: z.array(physicalMenuSizeSchema).min(1),
  materials: z.array(physicalMenuMaterialSchema).min(1),
  basePriceMillimes: millimesSchema,
  previewImage: z.string().trim().max(500).nullish(),
  layout: templateLayoutSchema,
  active: z.boolean().default(true),
});
export type PhysicalMenuTemplateInput = z.infer<typeof physicalMenuTemplateSchema>;
export const physicalMenuTemplateDtoSchema = physicalMenuTemplateSchema.extend({ id: idSchema });
export type PhysicalMenuTemplateDto = z.infer<typeof physicalMenuTemplateDtoSchema>;

export const digitKitDtoSchema = z.object({
  format: priceSlotFormatSchema,
  width: z.number().int(),
  needed: tileCountsSchema,
  spares: tileCountsSchema,
  total: tileCountsSchema,
  slotCount: z.number().int(),
  totalTiles: z.number().int(),
});

export const physicalMenuQuoteResponseSchema = z.object({
  itemCount: z.number().int(),
  capacity: z.number().int(),
  fits: z.boolean(),
  shortFormatPossible: z.boolean(),
  digitKit: digitKitDtoSchema,
  price: z.object({
    unitMillimes: z.number().int(),
    printMillimes: z.number().int(),
    tilesMillimes: z.number().int(),
    subtotalMillimes: z.number().int(),
    discountMillimes: z.number().int(),
    shippingMillimes: z.number().int(),
    totalMillimes: z.number().int(),
  }),
});
export type PhysicalMenuQuoteResponse = z.infer<typeof physicalMenuQuoteResponseSchema>;

export const physicalMenuOrderDtoSchema = z.object({
  id: idSchema,
  venueId: idSchema,
  venueName: z.string().optional(),
  template: z.object({
    id: idSchema,
    code: z.string(),
    name: z.string(),
    format: physicalMenuFormatSchema,
  }),
  size: physicalMenuSizeSchema,
  material: physicalMenuMaterialSchema,
  colorTheme: z.string().nullable(),
  quantity: z.number().int(),
  language: physicalMenuLanguageSchema,
  priceFormat: priceSlotFormatSchema,
  slotWidth: z.number().int(),
  digitKit: digitKitDtoSchema.nullable(),
  /** Spare tiles the owner currently holds. */
  spareInventory: tileCountsSchema.nullable(),
  pdfUrl: z.string().nullable(),
  tileSheetPdfUrl: z.string().nullable(),
  proofApprovedAt: isoDateTimeSchema.nullable(),
  priceMillimes: z.number().int(),
  shippingAddress: shippingAddressSchema.nullable(),
  status: physicalMenuStatusSchema,
  paymentStatus: paymentStatusSchema.nullable(),
  paymentUrl: z.string().nullish(),
  trackingNote: z.string().nullable(),
  /** Number of slots whose tiles differ from the digital price. */
  outOfSyncCount: z.number().int(),
  layoutChanged: z.boolean(),
  createdAt: isoDateTimeSchema,
});
export type PhysicalMenuOrderDto = z.infer<typeof physicalMenuOrderDtoSchema>;

export const swapGuideSlotSchema = z.object({
  slotId: idSchema,
  slotIndex: z.number().int(),
  itemName: z.string(),
  variantName: z.string().nullable(),
  currentTiles: z.string(),
  newTiles: z.string().nullable(),
  oldMillimes: z.number().int(),
  newMillimes: z.number().int(),
  swaps: z.array(z.object({ position: z.number().int(), remove: z.string(), add: z.string() })),
  /** Set when the slot cannot be updated by hand (`SLOT_TOO_SMALL`, `SHORT_FORMAT_PRECISION`). */
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
/** `GET /biz/physical-menu/:id/swap-guide` */
export const swapGuideResponseSchema = z.object({
  orderId: idSchema,
  format: priceSlotFormatSchema,
  width: z.number().int(),
  slots: z.array(swapGuideSlotSchema),
  outOfSyncCount: z.number().int(),
  errorCount: z.number().int(),
  tilesNeeded: tileCountsSchema,
  tilesReleased: tileCountsSchema,
  remainingSpares: tileCountsSchema,
  shortfall: tileCountsSchema,
  needsRefill: z.boolean(),
  suggestedRefill: tileCountsSchema,
  layoutChanged: z.boolean(),
  layoutAdded: z.array(z.string()),
  layoutRemoved: z.array(z.string()),
});
export type SwapGuideSlot = z.infer<typeof swapGuideSlotSchema>;
export type SwapGuideResponse = z.infer<typeof swapGuideResponseSchema>;

/** JSON spec bundled in the partner export ZIP. */
export const partnerSpecSchema = z.object({
  orderId: idSchema,
  venueName: z.string(),
  template: z.string(),
  format: physicalMenuFormatSchema,
  size: z.string(),
  sizeMm: z.object({ width: z.number(), height: z.number() }),
  bleedMm: z.number(),
  material: physicalMenuMaterialSchema,
  quantity: z.number().int(),
  priceFormat: priceSlotFormatSchema,
  slotWidth: z.number().int(),
  slotCount: z.number().int(),
  tileMm: z.object({ width: z.number(), height: z.number() }),
  tileCounts: tileCountsSchema,
  shippingAddress: shippingAddressSchema.nullable(),
  files: z.object({ menuPdf: z.string(), tileSheetPdf: z.string() }),
});
export type PartnerSpec = z.infer<typeof partnerSpecSchema>;
