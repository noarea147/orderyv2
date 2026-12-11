/** Menus, sections, items, variants, options, bulk price, imports — inputs and public DTOs. */
import { z } from 'zod';
import {
  allergenSchema,
  idSchema,
  imageVariantsSchema,
  isoDateTimeSchema,
  itemTagSchema,
  localeSchema,
  millimesSchema,
  nameTranslationsSchema,
  optionalTranslationsSchema,
  signedMillimesSchema,
  timeHMSchema,
} from './common';

// ── Menu ─────────────────────────────────────────────────────────────────────
export const menuCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    isDefault: z.boolean().default(false),
    /** Daily time window, e.g. Breakfast 07:00–11:00. Both or neither. */
    activeFrom: timeHMSchema.nullish(),
    activeTo: timeHMSchema.nullish(),
  })
  .refine((m) => (!m.activeFrom && !m.activeTo) || (!!m.activeFrom && !!m.activeTo), {
    message: 'time_window_incomplete',
    path: ['activeTo'],
  });
export const menuUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    isDefault: z.boolean().optional(),
    activeFrom: timeHMSchema.nullish(),
    activeTo: timeHMSchema.nullish(),
  })
  .refine((m) => (m.activeFrom == null) === (m.activeTo == null), {
    message: 'time_window_incomplete',
    path: ['activeTo'],
  });
export type MenuCreateInput = z.infer<typeof menuCreateSchema>;
export type MenuUpdateInput = z.infer<typeof menuUpdateSchema>;

// ── Section ──────────────────────────────────────────────────────────────────
export const sectionCreateSchema = z.object({ name: nameTranslationsSchema });
export const sectionUpdateSchema = z.object({ name: nameTranslationsSchema.optional() });
export type SectionCreateInput = z.infer<typeof sectionCreateSchema>;

// ── Variants & options ───────────────────────────────────────────────────────
export const variantInputSchema = z.object({
  id: idSchema.optional(),
  /** e.g. "Small" / "Large" (free text; translations optional). */
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullish(),
  nameEn: z.string().trim().max(60).nullish(),
  priceMillimes: millimesSchema,
});
export type VariantInput = z.infer<typeof variantInputSchema>;

export const optionInputSchema = z.object({
  id: idSchema.optional(),
  /** Option group, e.g. "Lait" (French; also the key that groups the options). */
  group: z.string().trim().min(1).max(60),
  /** Group name in Arabic / English (null = the French name is shown). */
  groupAr: z.string().trim().max(60).nullish(),
  groupEn: z.string().trim().max(60).nullish(),
  /** e.g. "Oat milk". */
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullish(),
  nameEn: z.string().trim().max(60).nullish(),
  extraMillimes: millimesSchema.default(0),
  /** Max options selectable in this group (applies per group; the highest value of the group wins). */
  maxSelectable: z.number().int().min(1).max(10).default(1),
});
export type OptionInput = z.infer<typeof optionInputSchema>;

// ── Item ─────────────────────────────────────────────────────────────────────
export const itemCreateSchema = z.object({
  sectionId: idSchema,
  name: nameTranslationsSchema,
  description: optionalTranslationsSchema.nullish(),
  priceMillimes: millimesSchema,
  photo: imageVariantsSchema.nullish(),
  tags: z.array(itemTagSchema).max(5).default([]),
  allergens: z.array(allergenSchema).max(12).default([]),
  available: z.boolean().default(true),
  variants: z.array(variantInputSchema).max(10).default([]),
  options: z.array(optionInputSchema).max(40).default([]),
});
export type ItemCreateInput = z.infer<typeof itemCreateSchema>;

export const itemUpdateSchema = z.object({
  sectionId: idSchema.optional(),
  name: nameTranslationsSchema.optional(),
  description: optionalTranslationsSchema.nullish(),
  priceMillimes: millimesSchema.optional(),
  photo: imageVariantsSchema.nullish(),
  tags: z.array(itemTagSchema).max(5).optional(),
  allergens: z.array(allergenSchema).max(12).optional(),
  available: z.boolean().optional(),
  /** When provided, replaces the item's variants (matched by id; missing ones are deleted). */
  variants: z.array(variantInputSchema).max(10).optional(),
  /** When provided, replaces the item's options. */
  options: z.array(optionInputSchema).max(40).optional(),
});
export type ItemUpdateInput = z.infer<typeof itemUpdateSchema>;

export const itemAvailabilitySchema = z.object({ available: z.boolean() });
export const priceUpdateSchema = z.object({ priceMillimes: millimesSchema });

/** Reorder sections of a menu, or items of a section (optionally moving items across sections). */
export const menuReorderSchema = z.object({
  ids: z.array(idSchema).min(1).max(500),
  /** For items: the destination section when dragging across sections. */
  sectionId: idSchema.optional(),
});
export type MenuReorderInput = z.infer<typeof menuReorderSchema>;

// ── Bulk price update ────────────────────────────────────────────────────────
export const bulkPriceSchema = z
  .object({
    itemIds: z.array(idSchema).min(1).max(500),
    /** Also update the variants of the selected items. Default true. */
    includeVariants: z.boolean().default(true),
    mode: z.enum(['percent', 'amount']),
    /** Percent (−90…+500, up to 2 decimals) or signed millimes. */
    value: z.number(),
    roundTo: z.union([z.literal(100), z.literal(500)]).nullish(),
    /** `true` returns the preview without saving. */
    preview: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.mode === 'percent') {
      if (v.value < -90 || v.value > 500) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'percent_out_of_range',
          path: ['value'],
        });
      }
    } else if (!signedMillimesSchema.safeParse(v.value).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'amount_must_be_integer_millimes',
        path: ['value'],
      });
    }
  });
export type BulkPriceInput = z.infer<typeof bulkPriceSchema>;

export const bulkPricePreviewRowSchema = z.object({
  itemId: idSchema,
  variantId: idSchema.nullable(),
  name: z.string(),
  oldMillimes: z.number().int(),
  newMillimes: z.number().int(),
});
export const bulkPriceResultSchema = z.object({
  preview: z.boolean(),
  rows: z.array(bulkPricePreviewRowSchema),
  /** Physical menus flagged out of sync by this change. */
  physicalMenusAffected: z.number().int(),
});
export type BulkPriceResult = z.infer<typeof bulkPriceResultSchema>;

// ── Imports (CSV / photo AI) & translation ───────────────────────────────────
/** Normalized menu structure returned by CSV parsing and AI photo import, reviewed by the owner before saving. */
export const importedMenuSchema = z.object({
  sections: z
    .array(
      z.object({
        name: nameTranslationsSchema,
        items: z
          .array(
            z.object({
              name: nameTranslationsSchema,
              description: optionalTranslationsSchema.nullish(),
              priceMillimes: millimesSchema,
              tags: z.array(itemTagSchema).max(5).default([]),
              variants: z
                .array(
                  z.object({
                    name: z.string().trim().min(1).max(60),
                    priceMillimes: millimesSchema,
                  }),
                )
                .max(10)
                .default([]),
            }),
          )
          .max(300),
      }),
    )
    .min(1)
    .max(60),
});
export type ImportedMenu = z.infer<typeof importedMenuSchema>;

export const menuImportCommitSchema = z.object({
  /** Target menu; a new default menu is created when omitted. */
  menuId: idSchema.optional(),
  menu: importedMenuSchema,
  mode: z.enum(['append', 'replace']).default('append'),
});
export type MenuImportCommitInput = z.infer<typeof menuImportCommitSchema>;

/** CSV columns of the downloadable template. */
export const MENU_CSV_COLUMNS = [
  'section_fr',
  'section_ar',
  'section_en',
  'name_fr',
  'name_ar',
  'name_en',
  'description_fr',
  'description_ar',
  'description_en',
  'price',
  'variant',
  'tags',
] as const;

export const autoTranslateSchema = z.object({
  texts: z.array(z.string().trim().min(1).max(2000)).min(1).max(100),
  from: localeSchema.default('fr'),
  to: z.array(localeSchema).min(1).max(2),
});
export type AutoTranslateInput = z.infer<typeof autoTranslateSchema>;

// ── Public DTOs ──────────────────────────────────────────────────────────────
export const variantDtoSchema = z.object({
  id: idSchema,
  name: z.string(),
  nameAr: z.string().nullish(),
  nameEn: z.string().nullish(),
  priceMillimes: z.number().int(),
});
export const optionDtoSchema = z.object({
  id: idSchema,
  group: z.string(),
  groupAr: z.string().nullish(),
  groupEn: z.string().nullish(),
  name: z.string(),
  nameAr: z.string().nullish(),
  nameEn: z.string().nullish(),
  extraMillimes: z.number().int(),
  maxSelectable: z.number().int(),
});
export const menuItemDtoSchema = z.object({
  id: idSchema,
  sectionId: idSchema,
  name: nameTranslationsSchema,
  description: optionalTranslationsSchema.nullable(),
  priceMillimes: z.number().int(),
  photo: imageVariantsSchema.nullable(),
  tags: z.array(itemTagSchema),
  allergens: z.array(allergenSchema),
  available: z.boolean(),
  order: z.number().int(),
  variants: z.array(variantDtoSchema),
  options: z.array(optionDtoSchema),
});
export const menuSectionDtoSchema = z.object({
  id: idSchema,
  name: nameTranslationsSchema,
  order: z.number().int(),
  items: z.array(menuItemDtoSchema),
});
export const menuDtoSchema = z.object({
  id: idSchema,
  name: z.string(),
  isDefault: z.boolean(),
  activeFrom: z.string().nullable(),
  activeTo: z.string().nullable(),
  /** Whether the time window contains "now" (Africa/Tunis). */
  activeNow: z.boolean(),
  sections: z.array(menuSectionDtoSchema),
});
/** `GET /venues/:slug/menu` */
export const venueMenuResponseSchema = z.object({
  venueId: idSchema,
  menus: z.array(menuDtoSchema),
  updatedAt: isoDateTimeSchema.nullable(),
});
export type VariantDto = z.infer<typeof variantDtoSchema>;
export type OptionDto = z.infer<typeof optionDtoSchema>;

/** Option group label in a locale (falls back to the French `group`, which stays the grouping key). */
export function optionGroupName(
  option: { group: string; groupAr?: string | null; groupEn?: string | null },
  locale: string,
): string {
  if (locale === 'ar' && option.groupAr) return option.groupAr;
  if (locale === 'en' && option.groupEn) return option.groupEn;
  return option.group;
}

/**
 * How many options of one group a customer may pick: the largest `maxSelectable` among the group's
 * options (they normally agree). The clients and the server's order pricing all use this rule.
 */
export function optionGroupMax(options: readonly { maxSelectable: number }[]): number {
  return Math.max(1, ...options.map((o) => o.maxSelectable));
}

/** Option groups of an item, in display order, with their selection limit. */
export function optionGroups<T extends { group: string; maxSelectable: number }>(
  options: readonly T[],
): { group: string; max: number; options: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const option of options) {
    const list = groups.get(option.group);
    if (list) list.push(option);
    else groups.set(option.group, [option]);
  }
  return [...groups.entries()].map(([group, list]) => ({ group, max: optionGroupMax(list), options: list }));
}
export type MenuItemDto = z.infer<typeof menuItemDtoSchema>;
export type MenuSectionDto = z.infer<typeof menuSectionDtoSchema>;
export type MenuDto = z.infer<typeof menuDtoSchema>;
export type VenueMenuResponse = z.infer<typeof venueMenuResponseSchema>;
