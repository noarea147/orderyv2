/** Physical menu templates: DTOs, layout parsing and the generated SVG previews. */
import { prisma, type PhysicalMenuTemplate } from '@ordery/db';
import type { PdfTemplate, SizeInput } from '@ordery/pdf';
import {
  PAPER_SIZES_MM,
  templateLayoutSchema,
  type PhysicalMenuFormat,
  type PhysicalMenuMaterial,
  type PhysicalMenuSize,
  type TemplateLayout,
} from '@ordery/shared';
import { ApiError } from '../errors';

export interface TemplateDto {
  id: string;
  code: string;
  name: string;
  format: PhysicalMenuFormat;
  sizes: PhysicalMenuSize[];
  materials: PhysicalMenuMaterial[];
  basePriceMillimes: number;
  /** Image set by the admin (optional). */
  previewImage: string | null;
  /** Generated vector preview of the layout (always available). */
  previewUrl: string;
  layout: TemplateLayout;
  active: boolean;
  sortOrder: number;
}

/** Parses the layout JSON of a template row (falls back to a safe single-column layout). */
export function templateLayout(row: Pick<PhysicalMenuTemplate, 'layout'>): TemplateLayout {
  const parsed = templateLayoutSchema.safeParse(row.layout);
  if (parsed.success) return parsed.data;
  return templateLayoutSchema.parse({ columns: 1, capacity: 20, tileMm: { width: 10, height: 14 } });
}

export function toPdfTemplate(row: PhysicalMenuTemplate): PdfTemplate {
  return {
    code: row.code,
    name: row.name,
    format: row.format,
    sizes: row.sizes as PhysicalMenuSize[],
    layout: templateLayout(row),
  };
}

export function toTemplateDto(row: PhysicalMenuTemplate): TemplateDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    format: row.format,
    sizes: row.sizes as PhysicalMenuSize[],
    materials: row.materials as PhysicalMenuMaterial[],
    basePriceMillimes: row.basePriceMillimes,
    previewImage: row.previewImage,
    previewUrl: `/api/v1/biz/physical-menu/templates/${row.id}/preview.svg`,
    layout: templateLayout(row),
    active: row.active,
    sortOrder: row.sortOrder,
  };
}

export async function loadTemplate(id: string, options: { activeOnly?: boolean } = {}) {
  const row = await prisma.physicalMenuTemplate.findUnique({ where: { id } });
  if (!row || (options.activeOnly && !row.active)) throw new ApiError('NOT_FOUND', 'Template not found');
  return row;
}

/** `SizeInput` of `@ordery/pdf` for an order's size. */
export function sizeInputOf(size: string, customSizeMm: unknown): SizeInput {
  if (size === 'custom') {
    const c = customSizeMm as { width?: unknown; height?: unknown } | null | undefined;
    if (c && typeof c.width === 'number' && typeof c.height === 'number') {
      return { widthMm: c.width, heightMm: c.height };
    }
  }
  return size as PhysicalMenuSize;
}

/** Validates that a template offers this size and material. */
export function assertTemplateOptions(
  template: Pick<PhysicalMenuTemplate, 'sizes' | 'materials'>,
  size: string,
  material: string,
): void {
  if (!template.sizes.includes(size)) {
    throw new ApiError('VALIDATION_ERROR', 'This template is not available in that size', {
      details: { fieldErrors: { size: ['size_not_offered'] } },
    });
  }
  if (!template.materials.includes(material)) {
    throw new ApiError('VALIDATION_ERROR', 'This template is not available in that material', {
      details: { fieldErrors: { material: ['material_not_offered'] } },
    });
  }
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Vector preview of a template: proportions of its reference size, header with the theme colour,
 * columns of item lines each ending with dashed tile frames, and the QR block. It is drawn from
 * the real layout config, so the admin sees the effect of a layout change immediately.
 */
export function templatePreviewSvg(
  template: Pick<PhysicalMenuTemplate, 'format' | 'sizes' | 'name'> & { layout: unknown },
  color = '#c2410c',
): string {
  const layout = templateLayout({ layout: template.layout as PhysicalMenuTemplate['layout'] });
  const ref = (template.sizes.find((s) => s !== 'custom') ?? 'A4') as Exclude<PhysicalMenuSize, 'custom'>;
  const paper = PAPER_SIZES_MM[ref] ?? PAPER_SIZES_MM.A4;
  const landscape = layout.orientation === 'landscape';
  const ratio = landscape ? paper.height / paper.width : paper.width / paper.height;
  const H = 400;
  const W = Math.round(H * ratio);
  const pad = 16;
  const theme = /^#[0-9a-f]{6}$/i.test(color) ? color : '#c2410c';
  const parts: string[] = [];
  const radius = template.format === 'sticker' ? 22 : 6;
  parts.push(
    `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="${radius}" fill="#fffaf3" stroke="#d6c9b8" stroke-width="2"/>`,
  );
  let top = pad;
  const bottomLimit = H - pad;
  if (template.format === 'tent_card') {
    // Two faces: the upper one is printed upside down.
    parts.push(
      `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#9a8f80" stroke-dasharray="6 5" stroke-width="1.5"/>`,
    );
    top = H / 2 + pad / 2;
    parts.push(
      `<g transform="rotate(180 ${W / 2} ${H / 4})" opacity="0.35"><rect x="${pad}" y="${pad}" width="${W - 2 * pad}" height="22" rx="4" fill="${theme}"/></g>`,
    );
  }
  // Header band + logo dot + title line.
  parts.push(`<rect x="${pad}" y="${top}" width="${W - 2 * pad}" height="34" rx="5" fill="${theme}"/>`);
  parts.push(`<circle cx="${pad + 20}" cy="${top + 17}" r="10" fill="#ffffff" opacity="0.9"/>`);
  parts.push(
    `<rect x="${pad + 38}" y="${top + 12}" width="${Math.max(30, (W - 2 * pad) * 0.4)}" height="10" rx="5" fill="#ffffff" opacity="0.85"/>`,
  );
  top += 46;
  const hasQr = layout.qr !== 'none';
  const qrSize = Math.min(58, W * 0.22);
  const contentBottom = hasQr ? bottomLimit - qrSize - 10 : bottomLimit;
  const columns = Math.max(1, Math.min(layout.columns, 4));
  const gap = 10;
  const colWidth = (W - 2 * pad - gap * (columns - 1)) / columns;
  const tileW = Math.max(4, Math.min(9, colWidth / 14));
  const tileH = tileW * 1.4;
  const rowH = tileH + 7;
  const tilesPerSlot = 5; // `D` `D` `,` `M` `M` `M` → 2 dinar digits + 3 millimes (comma drawn)
  for (let c = 0; c < columns; c += 1) {
    const x = pad + c * (colWidth + gap);
    let y = top;
    let row = 0;
    while (y + rowH <= contentBottom) {
      if (row % 6 === 0) {
        parts.push(`<rect x="${x}" y="${y + 2}" width="${colWidth * 0.5}" height="7" rx="3" fill="${theme}" opacity="0.8"/>`);
        y += rowH;
        row += 1;
        continue;
      }
      const slotWidth = tilesPerSlot * (tileW + 1.5) + 4;
      const textWidth = Math.max(10, colWidth - slotWidth - 8);
      parts.push(
        `<rect x="${x}" y="${y + tileH / 2 - 2}" width="${textWidth * (0.55 + ((row * 37) % 40) / 100)}" height="4" rx="2" fill="#5b5047" opacity="0.7"/>`,
      );
      let tx = x + colWidth - slotWidth;
      for (let t = 0; t < tilesPerSlot; t += 1) {
        if (t === 2) {
          parts.push(`<circle cx="${tx + 1}" cy="${y + tileH - 1}" r="1.2" fill="#5b5047"/>`);
          tx += 4;
        }
        parts.push(
          `<rect x="${tx}" y="${y}" width="${tileW}" height="${tileH}" rx="1" fill="none" stroke="#5b5047" stroke-width="0.8" stroke-dasharray="2 1.5"/>`,
        );
        tx += tileW + 1.5;
      }
      y += rowH;
      row += 1;
    }
  }
  if (hasQr) {
    const qx = W / 2 - qrSize / 2;
    const qy = bottomLimit - qrSize;
    parts.push(`<rect x="${qx}" y="${qy}" width="${qrSize}" height="${qrSize}" rx="3" fill="#ffffff" stroke="#2b2420" stroke-width="2"/>`);
    const m = qrSize / 7;
    for (const [dx, dy] of [
      [1, 1],
      [4, 1],
      [1, 4],
    ] as const) {
      parts.push(`<rect x="${qx + dx * m - m / 2}" y="${qy + dy * m - m / 2}" width="${m * 2}" height="${m * 2}" fill="#2b2420"/>`);
    }
    parts.push(`<rect x="${qx + 4 * m}" y="${qy + 4 * m}" width="${m}" height="${m}" fill="#2b2420"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(template.name)}">${parts.join('')}</svg>`;
}
