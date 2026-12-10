/**
 * What goes on a physical menu: the digital-menu selection (menu → sections → items → variants)
 * turned into price slots, and the `@tawla/pdf` input built from it.
 */
import { prisma, readImage, readTranslations, type PhysicalMenuTemplate } from '@tawla/db';
import {
  fitsTemplate,
  measureMenuLayout,
  type LocalizedText,
  type MenuPdfSection,
  type MenuQrInput,
  type PdfImage,
  type PhysicalMenuPdfInput,
} from '@tawla/pdf';
import {
  canUseShortFormat,
  computeSlotWidth,
  isPhysicalMenuError,
  qrUrl,
  type PhysicalMenuFontPair,
  type PhysicalMenuLanguage,
  type PhysicalMenuLogoPlacement,
  type PriceSlotFormat,
} from '@tawla/shared';
import { env } from '../env';
import { ApiError } from '../errors';
import { log } from '../logger';
import { physicalSlotLabel } from '../physical-menu-sync';
import { getStorage, keyFromUrl } from '../storage';
import { sizeInputOf, templateLayout, toPdfTemplate } from './templates';

export interface ContentSelection {
  menuId?: string | null;
  sectionsIncluded?: readonly string[];
  itemsIncluded?: readonly string[];
}

export interface ContentSlot {
  itemId: string;
  variantId: string | null;
  label: { fr: string; ar?: string; en?: string };
  priceMillimes: number;
}

export interface ContentItem {
  id: string;
  name: LocalizedText;
  description: LocalizedText | null;
  variants: { id: string; label: LocalizedText; priceMillimes: number }[];
  priceMillimes: number;
}

export interface ResolvedContent {
  menuId: string;
  menuName: string;
  sectionIds: string[];
  itemIds: string[];
  sections: { id: string; name: LocalizedText; items: ContentItem[] }[];
  /** Slots in print order (index = slotIndex). */
  slots: ContentSlot[];
}

const text = (json: unknown): LocalizedText => {
  const t = readTranslations(json);
  return { fr: t.fr ?? null, ar: t.ar ?? null, en: t.en ?? null };
};

/**
 * Resolves a selection against the venue's digital menu. Empty `sectionsIncluded` = every section
 * of the menu; empty `itemsIncluded` = every item of the included sections. Unknown ids → 422.
 */
export async function resolveContent(
  venueId: string,
  selection: ContentSelection,
): Promise<ResolvedContent> {
  const menu = selection.menuId
    ? await prisma.menu.findFirst({ where: { id: selection.menuId, venueId } })
    : // Default menu first, skipping empty menus (a new venue starts with an empty one).
      ((await prisma.menu.findFirst({
        where: { venueId, sections: { some: { items: { some: {} } } } },
        orderBy: [{ isDefault: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      })) ??
      (await prisma.menu.findFirst({
        where: { venueId },
        orderBy: [{ isDefault: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      })));
  if (!menu) {
    throw new ApiError('VALIDATION_ERROR', 'This place has no menu yet', {
      details: { fieldErrors: { menuId: ['no_menu'] } },
    });
  }
  const sections = await prisma.menuSection.findMany({
    where: { menuId: menu.id },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    include: {
      items: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
        include: { variants: { orderBy: [{ order: 'asc' }, { id: 'asc' }] } },
      },
    },
  });
  const wantedSections = new Set(selection.sectionsIncluded ?? []);
  const unknownSection = [...wantedSections].find((id) => !sections.some((s) => s.id === id));
  if (unknownSection) {
    throw new ApiError('VALIDATION_ERROR', 'Unknown section', {
      details: { fieldErrors: { sectionsIncluded: ['unknown_section'] } },
    });
  }
  const chosenSections =
    wantedSections.size > 0 ? sections.filter((s) => wantedSections.has(s.id)) : sections;
  const wantedItems = new Set(selection.itemsIncluded ?? []);
  if (wantedItems.size > 0) {
    const known = new Set(chosenSections.flatMap((s) => s.items.map((i) => i.id)));
    if ([...wantedItems].some((id) => !known.has(id))) {
      throw new ApiError('VALIDATION_ERROR', 'Unknown item', {
        details: { fieldErrors: { itemsIncluded: ['unknown_item'] } },
      });
    }
  }

  const out: ResolvedContent = {
    menuId: menu.id,
    menuName: menu.name,
    sectionIds: chosenSections.map((s) => s.id),
    itemIds: [],
    sections: [],
    slots: [],
  };
  for (const section of chosenSections) {
    const items = section.items.filter((i) => wantedItems.size === 0 || wantedItems.has(i.id));
    if (items.length === 0) continue;
    const contentItems: ContentItem[] = [];
    for (const item of items) {
      out.itemIds.push(item.id);
      contentItems.push({
        id: item.id,
        name: text(item.name),
        description: item.description ? text(item.description) : null,
        priceMillimes: item.priceMillimes,
        variants: item.variants.map((v) => ({
          id: v.id,
          label: { fr: v.name, ar: v.nameAr ?? null, en: v.nameEn ?? null },
          priceMillimes: v.priceMillimes,
        })),
      });
      if (item.variants.length === 0) {
        out.slots.push({
          itemId: item.id,
          variantId: null,
          label: physicalSlotLabel(item.name),
          priceMillimes: item.priceMillimes,
        });
      } else {
        for (const v of item.variants) {
          out.slots.push({
            itemId: item.id,
            variantId: v.id,
            label: physicalSlotLabel(item.name, v),
            priceMillimes: v.priceMillimes,
          });
        }
      }
    }
    out.sections.push({ id: section.id, name: text(section.name), items: contentItems });
  }
  if (out.slots.length === 0) {
    throw new ApiError('VALIDATION_ERROR', 'Select at least one item', {
      details: { fieldErrors: { itemsIncluded: ['empty_selection'] } },
    });
  }
  return out;
}

/** PDF sections from resolved content; `slotIndex` follows the order of `content.slots`. */
export function pdfSections(content: ResolvedContent): MenuPdfSection[] {
  let index = 0;
  return content.sections.map((section) => ({
    name: section.name,
    items: section.items.map((item) => {
      if (item.variants.length === 0) {
        index += 1;
        return { name: item.name, description: item.description, slots: [{ slotIndex: index }] };
      }
      return {
        name: item.name,
        description: item.description,
        slots: item.variants.map((v) => {
          index += 1;
          return { label: v.label, slotIndex: index };
        }),
      };
    }),
  }));
}

/**
 * Slot width (dinar digits) for these prices; validates the short format.
 * Throws 422 `SHORT_FORMAT_PRECISION` when a price is not a multiple of 0,100 DT.
 */
export function slotWidthFor(prices: number[], format: PriceSlotFormat, headroom: boolean): number {
  if (format === 'short' && !canUseShortFormat(prices)) {
    throw new ApiError(
      'SHORT_FORMAT_PRECISION',
      'Some prices are not multiples of 0,100 DT: the short format cannot show them',
      { details: { fieldErrors: { priceFormat: ['short_not_possible'] } } },
    );
  }
  try {
    return computeSlotWidth(prices, format, { minDinarDigits: headroom ? 2 : 1 });
  } catch (err) {
    if (isPhysicalMenuError(err)) {
      throw new ApiError('VALIDATION_ERROR', err.message, { details: { reason: err.code } });
    }
    throw err;
  }
}

export interface VenueForPdf {
  id: string;
  name: string;
  logo: unknown;
  qrToken: string;
  themeColor: string | null;
}

/** QR block of a template: general venue QR, one per table (first `copies` tables) or none. */
export async function qrInputFor(
  template: PhysicalMenuTemplate,
  venue: VenueForPdf,
  copies: number,
): Promise<MenuQrInput> {
  const mode = templateLayout(template).qr;
  if (mode === 'none') return { mode: 'none' };
  const venueQr = qrUrl(env.appUrl, venue.qrToken);
  if (mode === 'per_table') {
    const tables = await prisma.table.findMany({
      where: { venueId: venue.id },
      orderBy: [{ order: 'asc' }, { label: 'asc' }],
      take: copies,
    });
    tables.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'fr', { numeric: true }));
    if (tables.length === 0) return { mode: 'venue', url: venueQr };
    return {
      mode: 'per_table',
      tables: tables.map((t) => ({ label: t.label, zone: t.zone, url: qrUrl(env.appUrl, t.qrToken) })),
    };
  }
  return { mode: 'venue', url: venueQr };
}

/** Loads a stored image as PNG for the PDF renderer (it does not read WebP). */
export async function logoForPdf(json: unknown): Promise<PdfImage | null> {
  const image = readImage(json);
  if (!image) return null;
  try {
    let bytes: Buffer | null = null;
    const key = keyFromUrl(image.card);
    if (key) {
      bytes = (await getStorage().get(key))?.body ?? null;
    } else if (/^https?:\/\//.test(image.card)) {
      const response = await fetch(image.card, { signal: AbortSignal.timeout(4000) });
      if (response.ok) bytes = Buffer.from(await response.arrayBuffer());
    }
    if (!bytes) return null;
    const { default: sharp } = await import('sharp');
    return {
      data: await sharp(bytes).resize(400, 400, { fit: 'inside' }).png().toBuffer(),
      format: 'png',
    };
  } catch (err) {
    log().warn({ err }, 'logo could not be loaded for the physical menu');
    return null;
  }
}

export interface MenuPdfOptions {
  template: PhysicalMenuTemplate;
  size: string;
  customSizeMm?: unknown;
  venue: VenueForPdf;
  sections: MenuPdfSection[];
  language: PhysicalMenuLanguage;
  priceFormat: PriceSlotFormat;
  slotWidth: number;
  fontPair?: PhysicalMenuFontPair | string | null;
  colorTheme?: string | null;
  logoPlacement?: PhysicalMenuLogoPlacement | string | null;
  qr: MenuQrInput;
  logo?: PdfImage | null;
}

export function menuPdfInput(options: MenuPdfOptions): PhysicalMenuPdfInput {
  return {
    template: toPdfTemplate(options.template),
    size: sizeInputOf(options.size, options.customSizeMm),
    venue: { name: options.venue.name, logo: options.logo ?? null },
    sections: options.sections,
    language: options.language,
    priceFormat: options.priceFormat,
    slotWidth: options.slotWidth,
    fontPair: (options.fontPair ?? 'cairo_inter') as PhysicalMenuFontPair,
    colorTheme: options.colorTheme ?? options.venue.themeColor ?? null,
    logoPlacement: (options.logoPlacement ?? 'top_center') as PhysicalMenuLogoPlacement,
    qr: options.qr,
  };
}

export interface FitInfo {
  fits: boolean;
  /** Price rows on the menu. */
  itemCount: number;
  /** Price rows one sheet can hold with this content (estimate when it does not fit). */
  capacity: number;
  sheets: number;
  sectionCount: number;
}

/** Exact "fits / too many items" check of real content (no rendering) + the template's capacity. */
export function measureFit(input: PhysicalMenuPdfInput, itemCount: number): FitInfo {
  const info = measureMenuLayout(input);
  const qr = input.qr ?? { mode: 'none' };
  const estimate = fitsTemplate(input.template, input.size, itemCount, input.sections.length, {
    priceFormat: input.priceFormat,
    slotWidth: input.slotWidth,
    hasQr: qr.mode !== 'none',
  });
  // The estimate assumes evenly filled sections; the exact measure wins when they disagree.
  const capacity = info.fits ? Math.max(itemCount, estimate.capacity) : Math.min(estimate.capacity, itemCount - 1);
  return {
    fits: info.fits,
    itemCount,
    capacity: Math.max(1, capacity),
    sheets: info.sheets,
    sectionCount: input.sections.length,
  };
}
