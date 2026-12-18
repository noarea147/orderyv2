import { computeDigitKit, computeSlotWidth, priceToTiles } from '@ordery/shared';
import type {
  InvoicePdfInput,
  MenuPdfSection,
  PdfTemplate,
  PhysicalMenuPdfInput,
  SwapGuidePdfInput,
} from '../src/index';

export const TEMPLATES = {
  wall_board: {
    code: 'wall_classic',
    name: 'Wall board',
    format: 'wall_board',
    sizes: ['A2', 'A1', 'custom'],
    layout: {
      columns: 2,
      capacity: 40,
      orientation: 'portrait',
      tileMm: { width: 14, height: 21 },
      showDescriptions: true,
      qr: 'venue',
    },
  },
  table_stand: {
    code: 'stand_a5',
    name: 'Table stand',
    format: 'table_stand',
    sizes: ['A5'],
    layout: {
      columns: 1,
      capacity: 14,
      orientation: 'portrait',
      tileMm: { width: 6, height: 9 },
      showDescriptions: true,
      qr: 'per_table',
    },
  },
  tent_card: {
    code: 'tent_a5',
    name: 'Tent card',
    format: 'tent_card',
    sizes: ['A5'],
    layout: {
      columns: 1,
      capacity: 6,
      orientation: 'portrait',
      tileMm: { width: 5, height: 7.5 },
      showDescriptions: false,
      qr: 'venue',
    },
  },
  sticker: {
    code: 'sticker_a6',
    name: 'Sticker',
    format: 'sticker',
    sizes: ['A6', 'A5'],
    layout: {
      columns: 1,
      capacity: 8,
      orientation: 'portrait',
      tileMm: { width: 5, height: 7.5 },
      showDescriptions: false,
      qr: 'venue',
    },
  },
} as const satisfies Record<string, PdfTemplate>;

interface Priced {
  fr: string;
  ar: string;
  descFr?: string;
  descAr?: string;
  prices: number[];
  labels?: { fr: string; ar: string }[];
}

const RAW: { fr: string; ar: string; items: Priced[] }[] = [
  {
    fr: 'Cafés',
    ar: 'القهوة',
    items: [
      {
        fr: 'Express',
        ar: 'إكسبريس',
        descFr: 'Arabica torréfié maison',
        descAr: 'أرابيكا محمّصة',
        prices: [2500],
      },
      {
        fr: 'Capucin',
        ar: 'كابوسان',
        descFr: 'Express, nuage de lait',
        descAr: 'قهوة مع قليل من الحليب',
        prices: [2800],
      },
      {
        fr: 'Direct',
        ar: 'ديراكت',
        descFr: 'Café au lait',
        descAr: 'قهوة بالحليب',
        prices: [3200],
      },
      {
        fr: 'Cappuccino',
        ar: 'كابتشينو',
        prices: [4500, 5500],
        labels: [
          { fr: 'Petit', ar: 'صغير' },
          { fr: 'Grand', ar: 'كبير' },
        ],
      },
    ],
  },
  {
    fr: 'Thés & boissons',
    ar: 'الشاي والمشروبات',
    items: [
      { fr: 'Thé à la menthe', ar: 'شاي بالنعناع', prices: [2000] },
      {
        fr: 'Thé aux pignons',
        ar: 'شاي بالبندق',
        descFr: 'Pignons de pin grillés',
        descAr: 'بندق محمّص',
        prices: [6000],
      },
      {
        fr: 'Citronnade',
        ar: 'عصير ليمون',
        descFr: 'Citron pressé, menthe fraîche',
        descAr: 'ليمون ونعناع',
        prices: [4500],
      },
      { fr: "Jus d'orange", ar: 'عصير برتقال', prices: [5000] },
    ],
  },
  {
    fr: 'Plats',
    ar: 'الأطباق',
    items: [
      {
        fr: 'Ojja merguez',
        ar: 'عجّة بالمرقاز',
        descFr: 'Œufs, tomate, harissa',
        descAr: 'بيض وطماطم وهريسة',
        prices: [12000],
      },
      {
        fr: 'Lablabi',
        ar: 'لبلابي',
        descFr: 'Pois chiches, cumin, œuf',
        descAr: 'حمص وكمون وبيضة',
        prices: [6500],
      },
      { fr: 'Chapati thon', ar: 'شاباتي بالتن', prices: [7500] },
      { fr: 'Brik à l’œuf', ar: 'بريك بالعظم', prices: [3500] },
    ],
  },
];

export const SECTIONS: MenuPdfSection[] = RAW.map((s) => ({
  name: { fr: s.fr, ar: s.ar },
  items: s.items.map((i) => ({
    name: { fr: i.fr, ar: i.ar },
    description: i.descFr ? { fr: i.descFr, ar: i.descAr } : null,
    slots: i.prices.map((_, k) => ({ label: i.labels?.[k] ?? null })),
  })),
}));

export const PRICES: number[] = RAW.flatMap((s) => s.items.flatMap((i) => i.prices));
export const SLOT_WIDTH = computeSlotWidth(PRICES, 'full');
export const DIGIT_KIT = computeDigitKit(PRICES, 'full', 3);

export function menuInput(overrides: Partial<PhysicalMenuPdfInput> = {}): PhysicalMenuPdfInput {
  return {
    template: TEMPLATES.wall_board,
    size: 'A2',
    venue: { name: 'Café El Marsa', tagline: 'La Marsa · depuis 1987' },
    sections: SECTIONS,
    language: 'fr',
    priceFormat: 'full',
    slotWidth: SLOT_WIDTH,
    colorTheme: '#0f766e',
    qr: { mode: 'venue', url: 'https://ordery.app/q/AbCdEfGhIjKlMnOpQrStUv' },
    ...overrides,
  };
}

export function manySections(sectionCount: number, itemsPerSection: number): MenuPdfSection[] {
  return Array.from({ length: sectionCount }, (_, s) => ({
    name: { fr: `Section ${s + 1}`, ar: `قسم ${s + 1}` },
    items: Array.from({ length: itemsPerSection }, (_, i) => ({
      name: { fr: `Article ${s + 1}.${i + 1}`, ar: `منتج ${s + 1}.${i + 1}` },
    })),
  }));
}

export function swapGuideInput(overrides: Partial<SwapGuidePdfInput> = {}): SwapGuidePdfInput {
  const names = RAW.flatMap((s) =>
    s.items.flatMap((i) => i.prices.map((_, k) => ({ name: i.fr, label: i.labels?.[k]?.fr }))),
  );
  const next = [...PRICES];
  next[0] = 3000; // 2,500 → 3,000
  next[8] = 9500; // 12,000 → 9,500 (leading blank)
  next[5] = 10000; // 2,000 → 10,000
  return {
    venueName: 'Café El Marsa',
    menuLabel: 'Panneau mural A2',
    locale: 'fr',
    priceFormat: 'full',
    slotWidth: SLOT_WIDTH,
    slots: PRICES.map((price, i) => ({
      slotIndex: i + 1,
      itemName: names[i]?.name ?? `Item ${i + 1}`,
      variantLabel: names[i]?.label ?? null,
      currentTiles: priceToTiles(price, 'full', SLOT_WIDTH),
      newMillimes: next[i] ?? price,
    })),
    spareInventory: DIGIT_KIT.spares,
    generatedAt: new Date('2026-03-01T10:00:00Z'),
    ...overrides,
  };
}

export const TABLES = Array.from({ length: 14 }, (_, i) => ({
  label: `T${i + 1}`,
  zone: i < 8 ? 'Terrasse' : 'Salle',
  url: `https://ordery.app/q/${'AbCdEfGhIjKlMnOpQrSt'}${String(i).padStart(2, '0')}`,
}));

export function invoiceInput(overrides: Partial<InvoicePdfInput> = {}): InvoicePdfInput {
  return {
    number: 'TWL-202612-AB12CD',
    issuer: { name: 'Ordery', lines: ['ordery.app'] },
    customer: {
      name: 'Société El Marsa SARL',
      lines: ['Café El Marsa', 'contact@example.tn', '+216 20 123 456'],
      taxId: '1234567/A/M/000',
    },
    paidAt: new Date('2026-12-10T23:30:00.000Z'),
    paymentMethod: 'konnect',
    items: [{ description: 'Abonnement', detail: 'Pro · renouvellement', amountMillimes: 39000 }],
    ...overrides,
  };
}
