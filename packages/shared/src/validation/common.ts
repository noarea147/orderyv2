/** Shared zod primitives: phone, money, time, translations, pagination, error envelope, enum schemas. */
import { z } from 'zod';
import {
  ALLERGENS,
  AMENITIES,
  EVENT_CATEGORIES,
  ITEM_TAGS,
  VENUE_TYPES,
} from '../constants/catalog';
import {
  ANALYTICS_EVENT_TYPES,
  ANALYTICS_SOURCES,
  API_ERROR_CODES,
  AREA_SCOPE_KINDS,
  BANNER_PLACEMENTS,
  BANNER_STATUSES,
  BOOST_STATUSES,
  BOOST_TYPES,
  DEFAULT_PAGE_SIZE,
  EVENT_STATUSES,
  MAX_PAGE_SIZE,
  NOTIFICATION_TYPES,
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
  PHYSICAL_MENU_FONT_PAIRS,
  PHYSICAL_MENU_FORMATS,
  PHYSICAL_MENU_LANGUAGES,
  PHYSICAL_MENU_LOGO_PLACEMENTS,
  PHYSICAL_MENU_MATERIALS,
  PHYSICAL_MENU_SIZES,
  PHYSICAL_MENU_STATUSES,
  PLAN_CODES,
  PRICE_SLOT_FORMATS,
  REVIEW_SORTS,
  REVIEW_STATUSES,
  STAFF_ROLES,
  SUBSCRIPTION_STATUSES,
  USER_ROLES,
  VENUE_SORTS,
  VENUE_STATUSES,
} from '../constants/domain';
import { GOVERNORATE_CODES } from '../constants/geography';
import { MAX_MILLIMES } from '../money';
import { isQrToken } from '../qr';
import { isLocalDate, isTimeHM } from '../time';

// ── Phone ────────────────────────────────────────────────────────────────────
/** Tunisian subscriber numbers have 8 digits and start with 2, 3, 4, 5, 7 or 9. */
const TN_LOCAL_RE = /^[234579]\d{7}$/;

/** Normalizes user input to E.164 (`+216XXXXXXXX`). Returns null when it is not a Tunisian number. */
export function normalizeTunisianPhone(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s().-]/g, '');
  if (digits.startsWith('+216')) digits = digits.slice(4);
  else if (digits.startsWith('00216')) digits = digits.slice(5);
  else if (digits.startsWith('216') && digits.length === 11) digits = digits.slice(3);
  if (!TN_LOCAL_RE.test(digits)) return null;
  return `+216${digits}`;
}

/** `+21620123456` → `+216 20 123 456`. Returns the input unchanged when it is not a Tunisian number. */
export function formatTunisianPhone(input: string): string {
  const e164 = normalizeTunisianPhone(input);
  if (!e164) return input;
  const d = e164.slice(4);
  return `+216 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
}

export function isTunisianPhone(input: unknown): boolean {
  return typeof input === 'string' && normalizeTunisianPhone(input) !== null;
}

/** Accepts `+216 XX XXX XXX` (spaces optional, `00216` or bare 8 digits too) and outputs `+216XXXXXXXX`. */
export const phoneSchema = z
  .string()
  .trim()
  .min(8)
  .max(20)
  .refine(isTunisianPhone, { message: 'invalid_phone' })
  .transform((v) => normalizeTunisianPhone(v) as string);

export const optionalPhoneSchema = z
  .union([phoneSchema, z.literal('').transform(() => null), z.null()])
  .optional();

// ── Primitives ───────────────────────────────────────────────────────────────
export const idSchema = z.string().trim().min(1).max(64);
export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'invalid_slug');
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const urlSchema = z.string().trim().url().max(2048);
export const optionalUrlSchema = z
  .union([urlSchema, z.literal('').transform(() => null), z.null()])
  .optional();
export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'invalid_color');

/** Integer millimes, ≥ 0. */
export const millimesSchema = z.number().int().min(0).max(MAX_MILLIMES);
/** Integer millimes that may be negative (bulk decrease). */
export const signedMillimesSchema = z.number().int().min(-MAX_MILLIMES).max(MAX_MILLIMES);

export const timeHMSchema = z.string().refine(isTimeHM, { message: 'invalid_time' });
export const localDateSchema = z.string().refine(isLocalDate, { message: 'invalid_date' });
/** ISO 8601 instant; outputs a `Date`. */
export const dateTimeSchema = z.coerce.date();
/** ISO 8601 instant as returned by the API. */
export const isoDateTimeSchema = z.string().datetime({ offset: true });

export const latSchema = z.number().min(-90).max(90);
export const lngSchema = z.number().min(-180).max(180);
export const latLngSchema = z.object({ lat: latSchema, lng: lngSchema });

export const localeSchema = z.enum(['fr', 'ar', 'en']);
export const qrTokenSchema = z.string().refine(isQrToken, { message: 'invalid_qr_token' });

/** Translated text. French is required (base language); Arabic and English are optional. */
export const translationsSchema = z.object({
  fr: z.string().trim().min(1).max(2000),
  ar: z.string().trim().max(2000).nullish(),
  en: z.string().trim().max(2000).nullish(),
});
/** Same, but every language optional (descriptions). */
export const optionalTranslationsSchema = z.object({
  fr: z.string().trim().max(4000).nullish(),
  ar: z.string().trim().max(4000).nullish(),
  en: z.string().trim().max(4000).nullish(),
});
export type TranslationsInput = z.infer<typeof translationsSchema>;

function nameTranslations(max: number) {
  return z.object({
    fr: z.string().trim().min(1).max(max),
    ar: z.string().trim().max(max).nullish(),
    en: z.string().trim().max(max).nullish(),
  });
}
export const nameTranslationsSchema = nameTranslations(120);

// ── Enums ────────────────────────────────────────────────────────────────────
export const governorateSchema = z.enum(GOVERNORATE_CODES);
export const venueTypeSchema = z.enum(VENUE_TYPES);
export const amenitySchema = z.enum(AMENITIES);
export const itemTagSchema = z.enum(ITEM_TAGS);
export const allergenSchema = z.enum(ALLERGENS);
export const eventCategorySchema = z.enum(EVENT_CATEGORIES);
export const eventStatusSchema = z.enum(EVENT_STATUSES);
export const venueStatusSchema = z.enum(VENUE_STATUSES);
export const venueSortSchema = z.enum(VENUE_SORTS);
export const reviewSortSchema = z.enum(REVIEW_SORTS);
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);
export const userRoleSchema = z.enum(USER_ROLES);
export const staffRoleSchema = z.enum(STAFF_ROLES);
export const orderTypeSchema = z.enum(ORDER_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const paymentPurposeSchema = z.enum(PAYMENT_PURPOSES);
export const planCodeSchema = z.enum(PLAN_CODES);
export const subscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);
export const boostTypeSchema = z.enum(BOOST_TYPES);
export const boostStatusSchema = z.enum(BOOST_STATUSES);
export const boostDurationSchema = z.union([
  z.literal(3),
  z.literal(7),
  z.literal(14),
  z.literal(30),
]);
export const areaScopeKindSchema = z.enum(AREA_SCOPE_KINDS);
export const bannerPlacementSchema = z.enum(BANNER_PLACEMENTS);
export const bannerStatusSchema = z.enum(BANNER_STATUSES);
export const physicalMenuFormatSchema = z.enum(PHYSICAL_MENU_FORMATS);
export const physicalMenuStatusSchema = z.enum(PHYSICAL_MENU_STATUSES);
export const physicalMenuLanguageSchema = z.enum(PHYSICAL_MENU_LANGUAGES);
export const physicalMenuMaterialSchema = z.enum(PHYSICAL_MENU_MATERIALS);
export const physicalMenuFontPairSchema = z.enum(PHYSICAL_MENU_FONT_PAIRS);
export const physicalMenuLogoPlacementSchema = z.enum(PHYSICAL_MENU_LOGO_PLACEMENTS);
export const physicalMenuSizeSchema = z.enum(PHYSICAL_MENU_SIZES);
export const priceSlotFormatSchema = z.enum(PRICE_SLOT_FORMATS);
export const analyticsEventTypeSchema = z.enum(ANALYTICS_EVENT_TYPES);
export const analyticsSourceSchema = z.enum(ANALYTICS_SOURCES);
export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export const priceLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export const ratingSchema = z.number().int().min(1).max(5);

// ── Query-string helpers ─────────────────────────────────────────────────────
/** `"a,b,c"` (or repeated params) → `["a","b","c"]`, validated item by item. */
export function csvArray<T extends z.ZodTypeAny>(item: T, max = 30) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (Array.isArray(value))
      return value.flatMap((v) => String(v).split(',')).filter((v) => v !== '');
    return String(value)
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v !== '');
  }, z.array(item).max(max).optional());
}

/** `"true" | "1" | "false" | "0"` → boolean. */
export const queryBoolean = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  const s = String(value).toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return value;
}, z.boolean().optional());

/** Optional number from a query string (empty string → undefined). */
export function queryNumber(schema: z.ZodNumber) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    return typeof value === 'number' ? value : Number(value);
  }, schema.optional());
}

// ── Pagination ───────────────────────────────────────────────────────────────
export const cursorSchema = z.string().trim().min(1).max(300);

export const paginationQuerySchema = z.object({
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** `{ items, nextCursor }` envelope for cursor-paginated lists. */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}
export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

// ── Error envelope ───────────────────────────────────────────────────────────
export const apiErrorCodeSchema = z.enum(API_ERROR_CODES);
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const okSchema = z.object({ ok: z.literal(true) });

/** Builds the standard error body `{ error: { code, message, details? } }`. */
export function errorBody(code: string, message: string, details?: unknown): ErrorEnvelope {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

// ── Area scope & shipping address ────────────────────────────────────────────
export const areaScopeSchema = z
  .object({
    kind: areaScopeKindSchema,
    governorate: governorateSchema,
    neighborhood: z.string().trim().min(1).max(80).nullish(),
  })
  .refine((v) => v.kind === 'governorate' || !!v.neighborhood, {
    message: 'neighborhood_required',
    path: ['neighborhood'],
  });
export type AreaScopeInput = z.infer<typeof areaScopeSchema>;

export const shippingAddressSchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  governorate: governorateSchema,
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(300),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'invalid_postal_code')
    .nullish(),
  phone: phoneSchema,
  note: z.string().trim().max(300).nullish(),
});
export type ShippingAddress = z.infer<typeof shippingAddressSchema>;

/** Image variants produced on upload (thumb 200 / card 600 / full 1400, WebP). */
export const imageVariantsSchema = z.object({
  thumb: z.string(),
  card: z.string(),
  full: z.string(),
});
export type ImageVariants = z.infer<typeof imageVariantsSchema>;
