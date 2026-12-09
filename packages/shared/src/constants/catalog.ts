/** Catalog enums with trilingual labels: venue types, amenities, item tags, allergens, event categories. */

export interface Labels {
  fr: string;
  ar: string;
  en: string;
}

export type LabelLocale = keyof Labels;

// ── Venue types ──────────────────────────────────────────────────────────────
export const VENUE_TYPES = [
  'cafe',
  'coffee_shop',
  'salon_de_the',
  'restaurant',
  'fast_food',
  'patisserie',
  'lounge',
  'rooftop',
  'brunch',
] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

export const VENUE_TYPE_LABELS: Record<VenueType, Labels> = {
  cafe: { fr: 'Café', ar: 'مقهى', en: 'Café' },
  coffee_shop: { fr: 'Coffee shop', ar: 'كوفي شوب', en: 'Coffee shop' },
  salon_de_the: { fr: 'Salon de thé', ar: 'قاعة شاي', en: 'Tea room' },
  restaurant: { fr: 'Restaurant', ar: 'مطعم', en: 'Restaurant' },
  fast_food: { fr: 'Fast-food', ar: 'أكلات سريعة', en: 'Fast food' },
  patisserie: { fr: 'Pâtisserie', ar: 'حلويات', en: 'Pastry shop' },
  lounge: { fr: 'Lounge', ar: 'لاونج', en: 'Lounge' },
  rooftop: { fr: 'Rooftop', ar: 'روف توب', en: 'Rooftop' },
  brunch: { fr: 'Brunch', ar: 'برانش', en: 'Brunch spot' },
};

/** URL slugs used by SEO listing pages: `/<locale>/<type>/<governorate>/<neighborhood>`. */
export const VENUE_TYPE_SLUGS: Record<VenueType, string> = {
  cafe: 'cafe',
  coffee_shop: 'coffee-shop',
  salon_de_the: 'salon-de-the',
  restaurant: 'restaurant',
  fast_food: 'fast-food',
  patisserie: 'patisserie',
  lounge: 'lounge',
  rooftop: 'rooftop',
  brunch: 'brunch',
};

export function venueTypeFromSlug(slug: string): VenueType | undefined {
  return VENUE_TYPES.find((t) => VENUE_TYPE_SLUGS[t] === slug);
}

/** Venue types rendered as `Restaurant` in JSON-LD; the others are `CafeOrCoffeeShop` (or `Bakery`). */
export const SCHEMA_ORG_TYPE: Record<
  VenueType,
  'Restaurant' | 'CafeOrCoffeeShop' | 'Bakery' | 'BarOrPub'
> = {
  cafe: 'CafeOrCoffeeShop',
  coffee_shop: 'CafeOrCoffeeShop',
  salon_de_the: 'CafeOrCoffeeShop',
  restaurant: 'Restaurant',
  fast_food: 'Restaurant',
  patisserie: 'Bakery',
  lounge: 'CafeOrCoffeeShop',
  rooftop: 'Restaurant',
  brunch: 'Restaurant',
};

// ── Amenities ────────────────────────────────────────────────────────────────
export const AMENITIES = [
  'wifi',
  'terrace',
  'air_conditioning',
  'family_friendly',
  'work_friendly',
  'non_smoking_area',
  'smoking_area',
  'parking',
  'sea_view',
  'tv_screens',
  'card_payment',
  'delivery',
  'takeaway',
  'wheelchair_access',
  'prayer_room',
] as const;
export type Amenity = (typeof AMENITIES)[number];

export const AMENITY_LABELS: Record<Amenity, Labels> = {
  wifi: { fr: 'Wi-Fi', ar: 'واي فاي', en: 'Wi-Fi' },
  terrace: { fr: 'Terrasse', ar: 'تراس', en: 'Terrace' },
  air_conditioning: { fr: 'Climatisation', ar: 'مكيّف', en: 'Air conditioning' },
  family_friendly: { fr: 'Espace famille', ar: 'مناسب للعائلات', en: 'Family-friendly' },
  work_friendly: { fr: 'Idéal pour travailler', ar: 'مناسب للعمل', en: 'Work-friendly' },
  non_smoking_area: { fr: 'Espace non-fumeurs', ar: 'فضاء لغير المدخنين', en: 'Non-smoking area' },
  smoking_area: { fr: 'Espace fumeurs', ar: 'فضاء للمدخنين', en: 'Smoking area' },
  parking: { fr: 'Parking', ar: 'مأوى سيارات', en: 'Parking' },
  sea_view: { fr: 'Vue sur mer', ar: 'إطلالة على البحر', en: 'Sea view' },
  tv_screens: {
    fr: 'Matchs en direct / écrans',
    ar: 'شاشات ومباريات مباشرة',
    en: 'Live football / TV screens',
  },
  card_payment: { fr: 'Paiement par carte', ar: 'الدفع بالبطاقة', en: 'Card payment' },
  delivery: { fr: 'Livraison', ar: 'توصيل', en: 'Delivery' },
  takeaway: { fr: 'À emporter', ar: 'سفري', en: 'Takeaway' },
  wheelchair_access: {
    fr: 'Accès PMR',
    ar: 'ولوج لذوي الاحتياجات الخصوصية',
    en: 'Wheelchair access',
  },
  prayer_room: { fr: 'Salle de prière à proximité', ar: 'مصلّى قريب', en: 'Prayer room nearby' },
};

// ── Menu item tags & allergens ───────────────────────────────────────────────
export const ITEM_TAGS = ['vegetarian', 'spicy', 'new', 'popular', 'homemade'] as const;
export type ItemTag = (typeof ITEM_TAGS)[number];

export const ITEM_TAG_LABELS: Record<ItemTag, Labels> = {
  vegetarian: { fr: 'Végétarien', ar: 'نباتي', en: 'Vegetarian' },
  spicy: { fr: 'Épicé', ar: 'حار', en: 'Spicy' },
  new: { fr: 'Nouveau', ar: 'جديد', en: 'New' },
  popular: { fr: 'Populaire', ar: 'الأكثر طلبًا', en: 'Popular' },
  homemade: { fr: 'Fait maison', ar: 'صنع منزلي', en: 'Homemade' },
};

export const ALLERGENS = [
  'gluten',
  'milk',
  'eggs',
  'nuts',
  'peanuts',
  'sesame',
  'soy',
  'fish',
  'shellfish',
  'mustard',
  'celery',
  'sulphites',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Record<Allergen, Labels> = {
  gluten: { fr: 'Gluten', ar: 'غلوتين', en: 'Gluten' },
  milk: { fr: 'Lait', ar: 'حليب', en: 'Milk' },
  eggs: { fr: 'Œufs', ar: 'بيض', en: 'Eggs' },
  nuts: { fr: 'Fruits à coque', ar: 'مكسرات', en: 'Tree nuts' },
  peanuts: { fr: 'Arachides', ar: 'فول سوداني', en: 'Peanuts' },
  sesame: { fr: 'Sésame', ar: 'سمسم', en: 'Sesame' },
  soy: { fr: 'Soja', ar: 'صويا', en: 'Soy' },
  fish: { fr: 'Poisson', ar: 'سمك', en: 'Fish' },
  shellfish: { fr: 'Fruits de mer', ar: 'غلال البحر', en: 'Shellfish' },
  mustard: { fr: 'Moutarde', ar: 'خردل', en: 'Mustard' },
  celery: { fr: 'Céleri', ar: 'كرفس', en: 'Celery' },
  sulphites: { fr: 'Sulfites', ar: 'كبريتات', en: 'Sulphites' },
};

// ── Events ───────────────────────────────────────────────────────────────────
export const EVENT_CATEGORIES = [
  'live_music',
  'football_match',
  'dj',
  'quiz',
  'workshop',
  'special_menu',
  'other',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, Labels> = {
  live_music: { fr: 'Musique live', ar: 'موسيقى حية', en: 'Live music' },
  football_match: { fr: 'Match de foot', ar: 'مباراة كرة قدم', en: 'Football match' },
  dj: { fr: 'DJ', ar: 'دي جي', en: 'DJ' },
  quiz: { fr: 'Quiz', ar: 'مسابقة', en: 'Quiz' },
  workshop: { fr: 'Atelier', ar: 'ورشة', en: 'Workshop' },
  special_menu: { fr: 'Menu spécial', ar: 'قائمة خاصة', en: 'Special menu' },
  other: { fr: 'Autre', ar: 'أخرى', en: 'Other' },
};

/** Picks the label for a locale, falling back to French. */
export function labelOf(labels: Labels, locale: string): string {
  if (locale === 'ar') return labels.ar;
  if (locale === 'en') return labels.en;
  return labels.fr;
}

/** Quick category chips on the mobile/web home (spec §7.2). */
export const HOME_QUICK_CATEGORIES: readonly (
  { kind: 'type'; value: VenueType } | { kind: 'amenity'; value: Amenity }
)[] = [
  { kind: 'type', value: 'cafe' },
  { kind: 'type', value: 'brunch' },
  { kind: 'type', value: 'restaurant' },
  { kind: 'type', value: 'patisserie' },
  { kind: 'type', value: 'rooftop' },
  { kind: 'amenity', value: 'work_friendly' },
];
