/** Domain enums, state machines and platform-wide defaults. */

/** Product name. Change it here only. */
export const APP_NAME = 'Ordery';
export const APP_NAME_AR = 'أوردري';
/** Public support address (account deletion requests, help). */
export const SUPPORT_EMAIL = 'support@ordery.app';
export const APP_SCHEME = 'tawla';
export const CURRENCY = 'TND';
export const TIME_ZONE = 'Africa/Tunis';

// ── Users & roles ────────────────────────────────────────────────────────────
export const USER_ROLES = ['customer', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES = ['manager', 'waiter', 'editor'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

// ── Venues ───────────────────────────────────────────────────────────────────
export const VENUE_STATUSES = ['draft', 'published', 'suspended'] as const;
export type VenueStatus = (typeof VENUE_STATUSES)[number];

export const PRICE_LEVELS = [1, 2, 3, 4] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];

// ── Reviews ──────────────────────────────────────────────────────────────────
export const REVIEW_STATUSES = ['visible', 'hidden', 'flagged'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const REVIEW_MAX_PHOTOS = 5;
export const REVIEW_MAX_TEXT_LENGTH = 2000;
/** Auto-flag when one account posts more than this many reviews within the window (spec §10). */
export const REVIEW_BURST_LIMIT = 3;
export const REVIEW_BURST_WINDOW_MINUTES = 10;

// ── Events ───────────────────────────────────────────────────────────────────
export const EVENT_STATUSES = ['draft', 'published', 'cancelled', 'archived'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

// ── Orders ───────────────────────────────────────────────────────────────────
export const ORDER_TYPES = ['dine_in', 'pickup'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'served',
  'cancelled',
  'rejected',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Columns of the order board, in order. */
export const ORDER_BOARD_COLUMNS = ['pending', 'accepted', 'preparing', 'ready', 'served'] as const;

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'ready', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: [],
  rejected: [],
};

export const ORDER_ACTIVE_STATUSES: readonly OrderStatus[] = [
  'pending',
  'accepted',
  'preparing',
  'ready',
];
export const ORDER_FINAL_STATUSES: readonly OrderStatus[] = ['served', 'cancelled', 'rejected'];
/** A customer may cancel only while the venue has not accepted yet. */
export const ORDER_CUSTOMER_CANCELLABLE: readonly OrderStatus[] = ['pending'];

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export function nextOrderStatus(from: OrderStatus): OrderStatus | null {
  const idx = (ORDER_BOARD_COLUMNS as readonly OrderStatus[]).indexOf(from);
  if (idx < 0 || idx >= ORDER_BOARD_COLUMNS.length - 1) return null;
  return ORDER_BOARD_COLUMNS[idx + 1] ?? null;
}

export const ORDER_MAX_ITEMS = 50;
export const ORDER_MAX_QTY_PER_ITEM = 20;

// ── Payments ─────────────────────────────────────────────────────────────────
export const PAYMENT_METHODS = ['cash', 'konnect'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PURPOSES = [
  'order',
  'boost',
  'subscription',
  'physical_menu',
  'banner',
] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

// ── Plans ────────────────────────────────────────────────────────────────────
export const PLAN_CODES = ['free', 'pro', 'premium'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'cancelled', 'expired'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

// ── Boosts & banners ─────────────────────────────────────────────────────────
export const BOOST_TYPES = ['featured_home', 'top_search', 'map_pin', 'event_highlight'] as const;
export type BoostType = (typeof BOOST_TYPES)[number];

export const BOOST_DURATIONS_DAYS = [3, 7, 14, 30] as const;
export type BoostDurationDays = (typeof BOOST_DURATIONS_DAYS)[number];

export const BOOST_STATUSES = ['pending_payment', 'active', 'ended', 'cancelled'] as const;
export type BoostStatus = (typeof BOOST_STATUSES)[number];

export const AREA_SCOPE_KINDS = ['governorate', 'neighborhood'] as const;
export type AreaScopeKind = (typeof AREA_SCOPE_KINDS)[number];

export const BANNER_PLACEMENTS = ['home_top', 'search_inline'] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];

export const BANNER_STATUSES = [
  'pending_review',
  'approved',
  'rejected',
  'active',
  'ended',
  'cancelled',
] as const;
export type BannerStatus = (typeof BANNER_STATUSES)[number];

/** Label shown on every piece of sponsored content (never translated away). */
export const SPONSORED_LABEL = { fr: 'Sponsorisé', ar: 'إعلان مموّل', en: 'Sponsored' } as const;

/** Max number of `top_search` boosts pinned on top of a result list. */
export const TOP_SEARCH_MAX_PINNED = 2;

// ── Physical menus ───────────────────────────────────────────────────────────
export const PHYSICAL_MENU_FORMATS = ['wall_board', 'table_stand', 'sticker', 'tent_card'] as const;
export type PhysicalMenuFormat = (typeof PHYSICAL_MENU_FORMATS)[number];

export const PHYSICAL_MENU_STATUSES = [
  'draft',
  'proof_ready',
  'approved',
  'paid',
  'in_production',
  'shipped',
  'delivered',
  'cancelled',
] as const;
export type PhysicalMenuStatus = (typeof PHYSICAL_MENU_STATUSES)[number];

export const PHYSICAL_MENU_STATUS_TRANSITIONS: Record<
  PhysicalMenuStatus,
  readonly PhysicalMenuStatus[]
> = {
  draft: ['proof_ready', 'cancelled'],
  proof_ready: ['approved', 'draft', 'cancelled'],
  approved: ['paid', 'proof_ready', 'cancelled'],
  paid: ['in_production', 'cancelled'],
  in_production: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function canTransitionPhysicalMenu(
  from: PhysicalMenuStatus,
  to: PhysicalMenuStatus,
): boolean {
  return PHYSICAL_MENU_STATUS_TRANSITIONS[from].includes(to);
}

/** Statuses from which a physical menu physically exists (or will) and must be kept in sync (Swap Guide). */
export const PHYSICAL_MENU_SYNC_STATUSES: readonly PhysicalMenuStatus[] = [
  'paid',
  'in_production',
  'shipped',
  'delivered',
];

/** Statuses the admin fulfilment queue may set. */
export const PHYSICAL_MENU_ADMIN_STATUSES: readonly PhysicalMenuStatus[] = [
  'in_production',
  'shipped',
  'delivered',
  'cancelled',
];

export const PRICE_SLOT_FORMATS = ['full', 'short'] as const;
/** `full` = `DD,MMM` (12,500) · `short` = `DD,M` (4,5 meaning 4,500 DT). */
export type PriceSlotFormat = (typeof PRICE_SLOT_FORMATS)[number];

export const PHYSICAL_MENU_LANGUAGES = ['fr', 'ar', 'fr_ar'] as const;
export type PhysicalMenuLanguage = (typeof PHYSICAL_MENU_LANGUAGES)[number];

export const PHYSICAL_MENU_MATERIALS = [
  'pvc_forex',
  'laminated_card',
  'acrylic',
  'vinyl_sticker',
] as const;
export type PhysicalMenuMaterial = (typeof PHYSICAL_MENU_MATERIALS)[number];

export const PHYSICAL_MENU_FONT_PAIRS = ['cairo_inter', 'tajawal_inter', 'amiri_playfair'] as const;
export type PhysicalMenuFontPair = (typeof PHYSICAL_MENU_FONT_PAIRS)[number];

export const PHYSICAL_MENU_LOGO_PLACEMENTS = ['top_center', 'top_left', 'none'] as const;
export type PhysicalMenuLogoPlacement = (typeof PHYSICAL_MENU_LOGO_PLACEMENTS)[number];

export const PHYSICAL_MENU_SIZES = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'custom'] as const;
export type PhysicalMenuSize = (typeof PHYSICAL_MENU_SIZES)[number];

/** Paper sizes in millimetres (portrait). */
export const PAPER_SIZES_MM: Record<
  Exclude<PhysicalMenuSize, 'custom'>,
  { width: number; height: number }
> = {
  A1: { width: 594, height: 841 },
  A2: { width: 420, height: 594 },
  A3: { width: 297, height: 420 },
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  A6: { width: 105, height: 148 },
};

export const PRINT_BLEED_MM = 3;
/** Default number of spare tiles per digit shipped with a physical menu (admin-configurable). */
export const DEFAULT_SPARE_KIT = 3;
export const PHYSICAL_MENU_QR_CAPTION = {
  fr: 'Scannez pour les photos, les prix en direct et la commande',
  ar: 'امسح الرمز لمشاهدة الصور والأسعار المحيّنة والطلب',
  en: 'Scan for photos, live prices & ordering',
} as const;

// ── Analytics ────────────────────────────────────────────────────────────────
export const ANALYTICS_EVENT_TYPES = [
  'venue_view',
  'menu_view',
  'qr_scan',
  'item_view',
  'call_click',
  'directions_click',
  'whatsapp_click',
  'boost_impression',
  'boost_click',
  'order_placed',
] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

export const ANALYTICS_SOURCES = ['app', 'web', 'qr'] as const;
export type AnalyticsSource = (typeof ANALYTICS_SOURCES)[number];

export const ANALYTICS_PERIODS_DAYS = [7, 30, 90] as const;
export type AnalyticsPeriodDays = (typeof ANALYTICS_PERIODS_DAYS)[number];
export const ANALYTICS_MAX_BATCH = 50;

// ── Notifications ────────────────────────────────────────────────────────────
export const NOTIFICATION_TYPES = [
  'order_status',
  'order_new',
  'event_new',
  'promo_new',
  'review_reply',
  'review_new',
  'staff_invite',
  'boost_started',
  'boost_ended',
  'banner_reviewed',
  'physical_menu_status',
  'physical_menu_out_of_sync',
  'venue_verified',
  'system',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

// ── Media ────────────────────────────────────────────────────────────────────
export const IMAGE_SIZES = { thumb: 200, card: 600, full: 1400 } as const;
export type ImageSizeName = keyof typeof IMAGE_SIZES;
export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const IMAGE_ALLOWED_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;

// ── Pagination & search ──────────────────────────────────────────────────────
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;
export const DEFAULT_SEARCH_RADIUS_KM = 10;
export const MAX_SEARCH_RADIUS_KM = 100;
export const VENUE_SORTS = ['recommended', 'distance', 'rating', 'price'] as const;
export type VenueSort = (typeof VENUE_SORTS)[number];
export const REVIEW_SORTS = ['recent', 'helpful', 'rating_high', 'rating_low'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

// ── QR ───────────────────────────────────────────────────────────────────────
export const QR_TOKEN_LENGTH = 22;

// ── Ramadan (APPROXIMATE — depends on moon sighting; admin edits them each year) ─
export interface RamadanPeriod {
  year: number;
  /** First day, local date `YYYY-MM-DD` (inclusive). */
  start: string;
  /** Last day, local date `YYYY-MM-DD` (inclusive). */
  end: string;
  approximate?: boolean;
}

export const RAMADAN_DATES_APPROX: readonly RamadanPeriod[] = [
  { year: 2025, start: '2025-03-01', end: '2025-03-30', approximate: true },
  { year: 2026, start: '2026-02-18', end: '2026-03-19', approximate: true },
  { year: 2027, start: '2027-02-08', end: '2027-03-09', approximate: true },
  { year: 2028, start: '2028-01-28', end: '2028-02-25', approximate: true },
];

// ── Audit ────────────────────────────────────────────────────────────────────
export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PLAN_LIMIT',
  'PLAN_FEATURE',
  'BOOST_CAP_REACHED',
  'ORDERING_DISABLED',
  'VENUE_CLOSED',
  'ITEM_UNAVAILABLE',
  'INVALID_TRANSITION',
  'SLOT_TOO_SMALL',
  'SHORT_FORMAT_PRECISION',
  'PAYMENT_FAILED',
  'PROFANITY',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
