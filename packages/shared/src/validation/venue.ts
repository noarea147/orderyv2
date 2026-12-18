/** Venues, businesses, opening hours, tables, staff, photos — inputs and public DTOs. */
import { z } from 'zod';
import { DEFAULT_SEARCH_RADIUS_KM, MAX_SEARCH_RADIUS_KM } from '../constants/domain';
import { isTimeHM, timeToMinutes } from '../time';
import {
  amenitySchema,
  csvArray,
  emailSchema,
  governorateSchema,
  hexColorSchema,
  idSchema,
  imageVariantsSchema,
  isoDateTimeSchema,
  latSchema,
  lngSchema,
  localDateSchema,
  localeSchema,
  millimesSchema,
  optionalPhoneSchema,
  optionalTranslationsSchema,
  paginationQuerySchema,
  phoneSchema,
  priceLevelSchema,
  queryBoolean,
  queryNumber,
  slugSchema,
  staffRoleSchema,
  timeHMSchema,
  venueSortSchema,
  venueStatusSchema,
  venueTypeSchema,
} from './common';

// ── Business ─────────────────────────────────────────────────────────────────
export const businessCreateSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  displayName: z.string().trim().min(2).max(120),
  taxId: z.string().trim().max(40).nullish(),
  phone: phoneSchema,
  email: emailSchema,
});
export const businessUpdateSchema = businessCreateSchema.partial();
export type BusinessCreateInput = z.infer<typeof businessCreateSchema>;
export type BusinessUpdateInput = z.infer<typeof businessUpdateSchema>;

// ── Venue ────────────────────────────────────────────────────────────────────
const socialHandle = z.string().trim().max(200).nullish();

const venueBaseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  types: z.array(venueTypeSchema).min(1).max(4),
  description: optionalTranslationsSchema.nullish(),
  governorate: governorateSchema,
  city: z.string().trim().min(2).max(80),
  neighborhood: z.string().trim().min(2).max(80),
  address: z.string().trim().min(3).max(300),
  lat: latSchema,
  lng: lngSchema,
  phone: optionalPhoneSchema,
  whatsapp: optionalPhoneSchema,
  instagram: socialHandle,
  facebook: socialHandle,
  amenities: z.array(amenitySchema).max(20).default([]),
});

export const venueCreateSchema = venueBaseSchema.extend({
  businessId: idSchema.optional(),
});
export type VenueCreateInput = z.infer<typeof venueCreateSchema>;

export const venueUpdateSchema = venueBaseSchema.partial().extend({
  priceLevelOverride: priceLevelSchema.nullish(),
  coverImage: imageVariantsSchema.nullish(),
  logo: imageVariantsSchema.nullish(),
});
export type VenueUpdateInput = z.infer<typeof venueUpdateSchema>;

/** Ordering + presentation settings (dashboard §6.12 and order-board toggles §6.6). */
export const venueSettingsSchema = z.object({
  acceptOrders: z.boolean().optional(),
  acceptDineIn: z.boolean().optional(),
  acceptPickup: z.boolean().optional(),
  taxServiceNote: z.string().trim().max(200).nullish(),
  minOrderMillimes: millimesSchema.optional(),
  pickupPrepMinutes: z.number().int().min(0).max(240).optional(),
  languages: z.array(localeSchema).min(1).max(3).optional(),
  themeColor: hexColorSchema.optional(),
  resetAvailabilityAtMidnight: z.boolean().optional(),
});
export type VenueSettingsInput = z.infer<typeof venueSettingsSchema>;

export const venuePublishSchema = z.object({ status: z.enum(['draft', 'published']) });

/** `GET /venues` query. Coordinates must already be coarsened by the client (≈1 km). */
export const venueSearchQuerySchema = paginationQuerySchema.extend({
  lat: queryNumber(latSchema),
  lng: queryNumber(lngSchema),
  radius: queryNumber(z.number().min(0.2).max(MAX_SEARCH_RADIUS_KM)).transform(
    (v) => v ?? DEFAULT_SEARCH_RADIUS_KM,
  ),
  q: z.string().trim().max(80).optional(),
  types: csvArray(venueTypeSchema),
  amenities: csvArray(amenitySchema),
  openNow: queryBoolean,
  priceLevel: csvArray(z.coerce.number().int().min(1).max(4), 4),
  minRating: queryNumber(z.number().min(0).max(5)),
  governorate: governorateSchema.optional(),
  neighborhood: z.string().trim().max(80).optional(),
  sort: venueSortSchema.default('recommended'),
  /** Map viewport ("Search this area"): `minLat,minLng,maxLat,maxLng`. */
  bbox: z
    .string()
    .regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/, 'invalid_bbox')
    .optional(),
});
export type VenueSearchQuery = z.infer<typeof venueSearchQuerySchema>;

export const homeQuerySchema = z.object({
  lat: queryNumber(latSchema),
  lng: queryNumber(lngSchema),
  governorate: governorateSchema.optional(),
  neighborhood: z.string().trim().max(80).optional(),
});
export type HomeQuery = z.infer<typeof homeQuerySchema>;

// ── Opening hours ────────────────────────────────────────────────────────────
export const openingRangeSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    opens: timeHMSchema,
    closes: timeHMSchema,
    closesNextDay: z.boolean().default(false),
  })
  .refine(
    (r) =>
      // malformed times are already reported by `timeHMSchema`
      !isTimeHM(r.opens) ||
      !isTimeHM(r.closes) ||
      r.closesNextDay ||
      timeToMinutes(r.closes) > timeToMinutes(r.opens),
    {
      message: 'closes_before_opens',
      path: ['closes'],
    },
  );
export type OpeningRangeInput = z.infer<typeof openingRangeSchema>;

/** `PUT /biz/venues/:id/hours` replaces the whole weekly grid. */
export const weeklyHoursSchema = z.object({
  ranges: z.array(openingRangeSchema).max(42),
});
export type WeeklyHoursInput = z.infer<typeof weeklyHoursSchema>;

export const specialHoursSchema = z
  .object({
    date: localDateSchema,
    closed: z.boolean(),
    opens: timeHMSchema.nullish(),
    closes: timeHMSchema.nullish(),
    note: z.string().trim().max(160).nullish(),
  })
  .refine((s) => s.closed || (!!s.opens && !!s.closes), {
    message: 'hours_required_when_open',
    path: ['opens'],
  });
export type SpecialHoursInput = z.infer<typeof specialHoursSchema>;

export const ramadanScheduleSchema = z.object({
  year: z.number().int().min(2024).max(2100),
  opens: timeHMSchema,
  closes: timeHMSchema,
  note: z.string().trim().max(160).nullish(),
});
export type RamadanScheduleInput = z.infer<typeof ramadanScheduleSchema>;

// ── Tables ───────────────────────────────────────────────────────────────────
export const tableCreateSchema = z.object({
  label: z.string().trim().min(1).max(20),
  zone: z.string().trim().max(60).nullish(),
});
export const tableUpdateSchema = tableCreateSchema.partial();
/** Bulk creation, e.g. prefix `T`, from 1 to 30 → T1…T30. */
export const tableBulkCreateSchema = z
  .object({
    prefix: z.string().trim().max(10).default('T'),
    from: z.number().int().min(0).max(999),
    to: z.number().int().min(0).max(999),
    zone: z.string().trim().max(60).nullish(),
  })
  .refine((v) => v.to >= v.from, { message: 'invalid_range', path: ['to'] })
  .refine((v) => v.to - v.from < 200, { message: 'too_many_tables', path: ['to'] });
export type TableCreateInput = z.infer<typeof tableCreateSchema>;
export type TableBulkCreateInput = z.infer<typeof tableBulkCreateSchema>;

// ── Staff ────────────────────────────────────────────────────────────────────
export const staffInviteSchema = z
  .object({
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    role: staffRoleSchema,
  })
  .refine((v) => !!v.email || !!v.phone, { message: 'email_or_phone_required', path: ['email'] });
export const staffUpdateSchema = z.object({ role: staffRoleSchema });
export const staffAcceptSchema = z.object({ token: z.string().trim().min(10).max(200) });
export type StaffInviteInput = z.infer<typeof staffInviteSchema>;

// ── Photos ───────────────────────────────────────────────────────────────────
export const photoCreateSchema = z.object({
  image: imageVariantsSchema,
  caption: z.string().trim().max(160).nullish(),
});
export const photoUpdateSchema = z.object({ caption: z.string().trim().max(160).nullish() });
export const reorderSchema = z.object({ ids: z.array(idSchema).min(1).max(500) });
export type ReorderInput = z.infer<typeof reorderSchema>;

// ── Public DTOs ──────────────────────────────────────────────────────────────
export const openStatusDtoSchema = z.object({
  isOpen: z.boolean(),
  closesAt: isoDateTimeSchema.nullable(),
  opensAt: isoDateTimeSchema.nullable(),
  reason: z.enum(['regular', 'special_hours', 'ramadan', 'closed', 'special_closed', 'no_hours']),
  note: z.string().nullish(),
});
export type OpenStatusDto = z.infer<typeof openStatusDtoSchema>;

/** Card shown in lists, carousels and map previews. */
export const venueCardSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
  types: z.array(venueTypeSchema),
  governorate: governorateSchema,
  city: z.string(),
  neighborhood: z.string(),
  lat: z.number(),
  lng: z.number(),
  coverImage: imageVariantsSchema.nullable(),
  logo: imageVariantsSchema.nullable(),
  priceLevel: priceLevelSchema.nullable(),
  avgRating: z.number(),
  reviewCount: z.number().int(),
  verified: z.boolean(),
  openStatus: openStatusDtoSchema,
  distanceMeters: z.number().nullable(),
  /** True when the card is shown because of a paid boost — the UI must label it "Sponsorisé". */
  sponsored: z.boolean(),
  /** Boost to credit for impressions/clicks when `sponsored`. */
  boostId: idSchema.nullish(),
  /** Highlighted pin on the map (`map_pin` boost). */
  highlightedPin: z.boolean().optional(),
  /** Ready-to-translate status line ("Open · closes 01:00"): `t(statusLabel.key, statusLabel.params)`. */
  statusLabel: z
    .object({
      key: z.string(),
      params: z.object({ time: z.string().optional(), weekday: z.number().int().optional() }),
    })
    .optional(),
  /** Menu items that matched the text query ("ojja · 6,500 DT"), best first, max 3. */
  matchedItems: z
    .array(
      z.object({
        id: idSchema,
        name: z.string(),
        /** Base price, or the cheapest variant ("from"). */
        priceMillimes: z.number().int(),
        hasVariants: z.boolean(),
        available: z.boolean(),
      }),
    )
    .optional(),
  /** Menu last updated (trust signal on cards). */
  menuUpdatedAt: isoDateTimeSchema.nullish(),
});
export type VenueCard = z.infer<typeof venueCardSchema>;

export const openingRangeDtoSchema = z.object({
  weekday: z.number().int(),
  opens: z.string(),
  closes: z.string(),
  closesNextDay: z.boolean(),
});
export const specialHoursDtoSchema = z.object({
  date: z.string(),
  closed: z.boolean(),
  opens: z.string().nullable(),
  closes: z.string().nullable(),
  note: z.string().nullable(),
});
export const photoDtoSchema = z.object({
  id: idSchema,
  image: imageVariantsSchema,
  caption: z.string().nullable(),
});

export const venueDetailSchema = venueCardSchema.extend({
  description: optionalTranslationsSchema.nullable(),
  address: z.string(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  instagram: z.string().nullable(),
  facebook: z.string().nullable(),
  amenities: z.array(amenitySchema),
  photos: z.array(photoDtoSchema),
  hours: z.array(openingRangeDtoSchema),
  specialHours: z.array(specialHoursDtoSchema),
  ramadan: z
    .object({
      opens: z.string(),
      closes: z.string(),
      note: z.string().nullable(),
      start: z.string(),
      end: z.string(),
    })
    .nullable(),
  menuUpdatedAt: isoDateTimeSchema.nullable(),
  followerCount: z.number().int(),
  ordering: z.object({
    enabled: z.boolean(),
    dineIn: z.boolean(),
    pickup: z.boolean(),
    minOrderMillimes: z.number().int(),
    pickupPrepMinutes: z.number().int(),
    taxServiceNote: z.string().nullable(),
  }),
  languages: z.array(localeSchema),
  themeColor: z.string(),
  /** Free-plan venues show "Powered by Ordery" on the QR menu. */
  showBranding: z.boolean(),
  status: venueStatusSchema,
  /** Present for signed-in users. */
  viewer: z
    .object({ favorited: z.boolean(), following: z.boolean(), hasReviewed: z.boolean() })
    .optional(),
});
export type VenueDetail = z.infer<typeof venueDetailSchema>;

export const tableDtoSchema = z.object({
  id: idSchema,
  label: z.string(),
  zone: z.string().nullable(),
  qrToken: z.string(),
});
export type TableDto = z.infer<typeof tableDtoSchema>;
