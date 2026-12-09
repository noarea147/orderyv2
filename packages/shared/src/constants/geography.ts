/** Tunisian geography: 24 governorates and neighborhood suggestions. Coordinates are approximate centers. */

export const GOVERNORATE_CODES = [
  'tunis',
  'ariana',
  'ben_arous',
  'manouba',
  'nabeul',
  'zaghouan',
  'bizerte',
  'beja',
  'jendouba',
  'kef',
  'siliana',
  'sousse',
  'monastir',
  'mahdia',
  'sfax',
  'kairouan',
  'kasserine',
  'sidi_bouzid',
  'gabes',
  'medenine',
  'tataouine',
  'gafsa',
  'tozeur',
  'kebili',
] as const;

export type GovernorateCode = (typeof GOVERNORATE_CODES)[number];

export interface Governorate {
  code: GovernorateCode;
  /** URL slug, e.g. `ben-arous`. */
  slug: string;
  nameFr: string;
  nameAr: string;
  /** English uses the common Latin spelling. */
  nameEn: string;
  lat: number;
  lng: number;
}

export const GOVERNORATES: readonly Governorate[] = [
  {
    code: 'tunis',
    slug: 'tunis',
    nameFr: 'Tunis',
    nameAr: 'تونس',
    nameEn: 'Tunis',
    lat: 36.8065,
    lng: 10.1815,
  },
  {
    code: 'ariana',
    slug: 'ariana',
    nameFr: 'Ariana',
    nameAr: 'أريانة',
    nameEn: 'Ariana',
    lat: 36.8625,
    lng: 10.1956,
  },
  {
    code: 'ben_arous',
    slug: 'ben-arous',
    nameFr: 'Ben Arous',
    nameAr: 'بن عروس',
    nameEn: 'Ben Arous',
    lat: 36.7531,
    lng: 10.2189,
  },
  {
    code: 'manouba',
    slug: 'manouba',
    nameFr: 'La Manouba',
    nameAr: 'منوبة',
    nameEn: 'Manouba',
    lat: 36.8081,
    lng: 10.0972,
  },
  {
    code: 'nabeul',
    slug: 'nabeul',
    nameFr: 'Nabeul',
    nameAr: 'نابل',
    nameEn: 'Nabeul',
    lat: 36.4561,
    lng: 10.7376,
  },
  {
    code: 'zaghouan',
    slug: 'zaghouan',
    nameFr: 'Zaghouan',
    nameAr: 'زغوان',
    nameEn: 'Zaghouan',
    lat: 36.4029,
    lng: 10.1429,
  },
  {
    code: 'bizerte',
    slug: 'bizerte',
    nameFr: 'Bizerte',
    nameAr: 'بنزرت',
    nameEn: 'Bizerte',
    lat: 37.2744,
    lng: 9.8739,
  },
  {
    code: 'beja',
    slug: 'beja',
    nameFr: 'Béja',
    nameAr: 'باجة',
    nameEn: 'Beja',
    lat: 36.7256,
    lng: 9.1817,
  },
  {
    code: 'jendouba',
    slug: 'jendouba',
    nameFr: 'Jendouba',
    nameAr: 'جندوبة',
    nameEn: 'Jendouba',
    lat: 36.5011,
    lng: 8.7802,
  },
  {
    code: 'kef',
    slug: 'le-kef',
    nameFr: 'Le Kef',
    nameAr: 'الكاف',
    nameEn: 'El Kef',
    lat: 36.1742,
    lng: 8.7049,
  },
  {
    code: 'siliana',
    slug: 'siliana',
    nameFr: 'Siliana',
    nameAr: 'سليانة',
    nameEn: 'Siliana',
    lat: 36.0849,
    lng: 9.3708,
  },
  {
    code: 'sousse',
    slug: 'sousse',
    nameFr: 'Sousse',
    nameAr: 'سوسة',
    nameEn: 'Sousse',
    lat: 35.8256,
    lng: 10.6369,
  },
  {
    code: 'monastir',
    slug: 'monastir',
    nameFr: 'Monastir',
    nameAr: 'المنستير',
    nameEn: 'Monastir',
    lat: 35.7643,
    lng: 10.8113,
  },
  {
    code: 'mahdia',
    slug: 'mahdia',
    nameFr: 'Mahdia',
    nameAr: 'المهدية',
    nameEn: 'Mahdia',
    lat: 35.5047,
    lng: 11.0622,
  },
  {
    code: 'sfax',
    slug: 'sfax',
    nameFr: 'Sfax',
    nameAr: 'صفاقس',
    nameEn: 'Sfax',
    lat: 34.7406,
    lng: 10.7603,
  },
  {
    code: 'kairouan',
    slug: 'kairouan',
    nameFr: 'Kairouan',
    nameAr: 'القيروان',
    nameEn: 'Kairouan',
    lat: 35.6781,
    lng: 10.0963,
  },
  {
    code: 'kasserine',
    slug: 'kasserine',
    nameFr: 'Kasserine',
    nameAr: 'القصرين',
    nameEn: 'Kasserine',
    lat: 35.1676,
    lng: 8.8365,
  },
  {
    code: 'sidi_bouzid',
    slug: 'sidi-bouzid',
    nameFr: 'Sidi Bouzid',
    nameAr: 'سيدي بوزيد',
    nameEn: 'Sidi Bouzid',
    lat: 35.0382,
    lng: 9.4849,
  },
  {
    code: 'gabes',
    slug: 'gabes',
    nameFr: 'Gabès',
    nameAr: 'قابس',
    nameEn: 'Gabes',
    lat: 33.8815,
    lng: 10.0982,
  },
  {
    code: 'medenine',
    slug: 'medenine',
    nameFr: 'Médenine',
    nameAr: 'مدنين',
    nameEn: 'Medenine',
    lat: 33.3549,
    lng: 10.5055,
  },
  {
    code: 'tataouine',
    slug: 'tataouine',
    nameFr: 'Tataouine',
    nameAr: 'تطاوين',
    nameEn: 'Tataouine',
    lat: 32.9297,
    lng: 10.4518,
  },
  {
    code: 'gafsa',
    slug: 'gafsa',
    nameFr: 'Gafsa',
    nameAr: 'قفصة',
    nameEn: 'Gafsa',
    lat: 34.425,
    lng: 8.7842,
  },
  {
    code: 'tozeur',
    slug: 'tozeur',
    nameFr: 'Tozeur',
    nameAr: 'توزر',
    nameEn: 'Tozeur',
    lat: 33.9197,
    lng: 8.1335,
  },
  {
    code: 'kebili',
    slug: 'kebili',
    nameFr: 'Kébili',
    nameAr: 'قبلي',
    nameEn: 'Kebili',
    lat: 33.7044,
    lng: 8.969,
  },
];

export interface NeighborhoodSuggestion {
  governorate: GovernorateCode;
  /** City / delegation the neighborhood belongs to. */
  city: string;
  /** Display name (also the value stored in `Venue.neighborhood`). */
  name: string;
  nameAr: string;
  slug: string;
  lat: number;
  lng: number;
}

function n(
  governorate: GovernorateCode,
  city: string,
  name: string,
  nameAr: string,
  slug: string,
  lat: number,
  lng: number,
): NeighborhoodSuggestion {
  return { governorate, city, name, nameAr, slug, lat, lng };
}

export const NEIGHBORHOODS: readonly NeighborhoodSuggestion[] = [
  // Tunis
  n('tunis', 'Tunis', 'Lac 1', 'البحيرة 1', 'lac-1', 36.8325, 10.2335),
  n('tunis', 'Tunis', 'Lac 2', 'البحيرة 2', 'lac-2', 36.8465, 10.272),
  n('tunis', 'La Marsa', 'La Marsa', 'المرسى', 'la-marsa', 36.8782, 10.3247),
  n('tunis', 'Carthage', 'Sidi Bou Said', 'سيدي بوسعيد', 'sidi-bou-said', 36.8707, 10.3413),
  n('tunis', 'Carthage', 'Carthage', 'قرطاج', 'carthage', 36.8528, 10.3233),
  n('tunis', 'La Marsa', 'Gammarth', 'قمرت', 'gammarth', 36.9102, 10.2885),
  n('tunis', 'La Goulette', 'La Goulette', 'حلق الوادي', 'la-goulette', 36.8183, 10.305),
  n('tunis', 'Le Kram', 'Le Kram', 'الكرم', 'le-kram', 36.8333, 10.3167),
  n(
    'tunis',
    'Le Kram',
    'Jardins de Carthage',
    'حدائق قرطاج',
    'jardins-de-carthage',
    36.8553,
    10.2952,
  ),
  n('tunis', 'La Marsa', 'Aouina', 'العوينة', 'aouina', 36.8527, 10.2573),
  n('tunis', 'Tunis', 'Menzah', 'المنزه', 'menzah', 36.8382, 10.1706),
  n('tunis', 'Tunis', 'El Manar', 'المنار', 'el-manar', 36.8383, 10.1502),
  n('tunis', 'Tunis', 'Mutuelleville', 'ميتيال فيل', 'mutuelleville', 36.8262, 10.1705),
  n(
    'tunis',
    'Tunis',
    'Centre Urbain Nord',
    'المركز العمراني الشمالي',
    'centre-urbain-nord',
    36.8463,
    10.1962,
  ),
  n('tunis', 'Tunis', 'Montplaisir', 'مونبليزير', 'montplaisir', 36.8203, 10.1932),
  n('tunis', 'Tunis', 'Lafayette', 'لافايات', 'lafayette', 36.8132, 10.1812),
  n('tunis', 'Tunis', 'Centre-ville', 'وسط المدينة', 'centre-ville', 36.8002, 10.1802),
  n('tunis', 'Tunis', 'Médina', 'المدينة العتيقة', 'medina', 36.7985, 10.1712),
  n('tunis', 'Le Bardo', 'Le Bardo', 'باردو', 'le-bardo', 36.8092, 10.1402),
  // Ariana
  n('ariana', 'Ariana', 'Ennasr', 'النصر', 'ennasr', 36.8602, 10.1652),
  n('ariana', 'Ariana', 'Ariana Ville', 'أريانة المدينة', 'ariana-ville', 36.8625, 10.1956),
  n('ariana', 'Ariana', 'Menzah 6', 'المنزه 6', 'menzah-6', 36.8502, 10.1682),
  n('ariana', 'Ariana', 'Riadh El Andalous', 'رياض الأندلس', 'riadh-el-andalous', 36.8782, 10.1802),
  n('ariana', 'La Soukra', 'La Soukra', 'سكرة', 'la-soukra', 36.8752, 10.2452),
  n('ariana', 'La Soukra', 'Borj Louzir', 'برج الوزير', 'borj-louzir', 36.8702, 10.2102),
  n('ariana', 'Raoued', 'Raoued', 'رواد', 'raoued', 36.9052, 10.1902),
  n(
    'ariana',
    'Ariana',
    'Jardins d’El Menzah',
    'حدائق المنزه',
    'jardins-el-menzah',
    36.8682,
    10.1402,
  ),
  // Ben Arous
  n(
    'ben_arous',
    'Ben Arous',
    'Ben Arous Ville',
    'بن عروس المدينة',
    'ben-arous-ville',
    36.7531,
    10.2282,
  ),
  n('ben_arous', 'Ezzahra', 'Ezzahra', 'الزهراء', 'ezzahra', 36.7442, 10.3082),
  n('ben_arous', 'Hammam Lif', 'Hammam Lif', 'حمام الأنف', 'hammam-lif', 36.7272, 10.3402),
  n('ben_arous', 'Radès', 'Radès', 'رادس', 'rades', 36.7682, 10.2752),
  n('ben_arous', 'Mégrine', 'Mégrine', 'مقرين', 'megrine', 36.7682, 10.2332),
  n('ben_arous', 'El Mourouj', 'El Mourouj', 'المروج', 'el-mourouj', 36.7352, 10.2052),
  n('ben_arous', 'Boumhel', 'Boumhel', 'بومهل', 'boumhel', 36.7282, 10.3002),
  // Manouba
  n('manouba', 'La Manouba', 'Manouba', 'منوبة', 'manouba', 36.8081, 10.0972),
  n('manouba', 'La Manouba', 'Denden', 'الدندان', 'denden', 36.8032, 10.1132),
  n('manouba', 'Oued Ellil', 'Oued Ellil', 'وادي الليل', 'oued-ellil', 36.8332, 10.0402),
  n('manouba', 'Douar Hicher', 'Douar Hicher', 'دوار هيشر', 'douar-hicher', 36.8272, 10.0852),
  // Nabeul
  n('nabeul', 'Nabeul', 'Nabeul Ville', 'نابل المدينة', 'nabeul-ville', 36.4561, 10.7376),
  n('nabeul', 'Hammamet', 'Hammamet', 'الحمامات', 'hammamet', 36.4002, 10.6162),
  n(
    'nabeul',
    'Hammamet',
    'Yasmine Hammamet',
    'ياسمين الحمامات',
    'yasmine-hammamet',
    36.3702,
    10.5402,
  ),
  n('nabeul', 'Kélibia', 'Kélibia', 'قليبية', 'kelibia', 36.8472, 11.0942),
  // Bizerte
  n('bizerte', 'Bizerte', 'Bizerte Ville', 'بنزرت المدينة', 'bizerte-ville', 37.2744, 9.8739),
  n('bizerte', 'Bizerte', 'Corniche', 'الكورنيش', 'corniche-bizerte', 37.3002, 9.8702),
  // Sousse
  n('sousse', 'Sousse', 'Sousse Khezama', 'سوسة خزامة', 'sousse-khezama', 35.8482, 10.6102),
  n('sousse', 'Sousse', 'Sousse Centre', 'سوسة وسط المدينة', 'sousse-centre', 35.8282, 10.6382),
  n('sousse', 'Sousse', 'Sahloul', 'سهلول', 'sahloul', 35.8372, 10.5902),
  n('sousse', 'Hammam Sousse', 'Hammam Sousse', 'حمام سوسة', 'hammam-sousse', 35.8602, 10.5952),
  n(
    'sousse',
    'Hammam Sousse',
    'Port El Kantaoui',
    'مرسى القنطاوي',
    'port-el-kantaoui',
    35.8932,
    10.5952,
  ),
  n('sousse', 'Akouda', 'Akouda', 'أكودة', 'akouda', 35.8702, 10.5652),
  // Monastir
  n(
    'monastir',
    'Monastir',
    'Monastir Ville',
    'المنستير المدينة',
    'monastir-ville',
    35.7772,
    10.8262,
  ),
  n('monastir', 'Monastir', 'Skanès', 'سقانص', 'skanes', 35.7702, 10.7702),
  n('monastir', 'Ksar Hellal', 'Ksar Hellal', 'قصر هلال', 'ksar-hellal', 35.6472, 10.8902),
  // Mahdia
  n('mahdia', 'Mahdia', 'Mahdia Ville', 'المهدية المدينة', 'mahdia-ville', 35.5047, 11.0622),
  n(
    'mahdia',
    'Mahdia',
    'Zone Touristique',
    'المنطقة السياحية',
    'mahdia-zone-touristique',
    35.5352,
    11.0352,
  ),
  // Sfax
  n('sfax', 'Sfax', 'Sfax Centre', 'صفاقس وسط المدينة', 'sfax-centre', 34.7406, 10.7603),
  n('sfax', 'Sfax', 'Sfax El Jadida', 'صفاقس الجديدة', 'sfax-el-jadida', 34.7452, 10.7552),
  n('sfax', 'Sakiet Ezzit', 'Sakiet Ezzit', 'ساقية الزيت', 'sakiet-ezzit', 34.8002, 10.7602),
  n('sfax', 'Sfax', 'Route de Tunis', 'طريق تونس', 'sfax-route-de-tunis', 34.7702, 10.7652),
  // Médenine (Djerba)
  n('medenine', 'Médenine', 'Médenine Ville', 'مدنين المدينة', 'medenine-ville', 33.3549, 10.5055),
  n('medenine', 'Djerba', 'Houmt Souk', 'حومة السوق', 'houmt-souk', 33.8762, 10.8582),
  n('medenine', 'Djerba', 'Midoun', 'ميدون', 'midoun', 33.8082, 10.9932),
  n('medenine', 'Zarzis', 'Zarzis', 'جرجيس', 'zarzis', 33.5042, 11.1122),
  // One entry per remaining governorate (main city)
  n('zaghouan', 'Zaghouan', 'Zaghouan Ville', 'زغوان المدينة', 'zaghouan-ville', 36.4029, 10.1429),
  n('beja', 'Béja', 'Béja Ville', 'باجة المدينة', 'beja-ville', 36.7256, 9.1817),
  n('jendouba', 'Jendouba', 'Jendouba Ville', 'جندوبة المدينة', 'jendouba-ville', 36.5011, 8.7802),
  n('jendouba', 'Tabarka', 'Tabarka', 'طبرقة', 'tabarka', 36.9542, 8.7582),
  n('kef', 'Le Kef', 'Le Kef Ville', 'الكاف المدينة', 'le-kef-ville', 36.1742, 8.7049),
  n('siliana', 'Siliana', 'Siliana Ville', 'سليانة المدينة', 'siliana-ville', 36.0849, 9.3708),
  n(
    'kairouan',
    'Kairouan',
    'Kairouan Ville',
    'القيروان المدينة',
    'kairouan-ville',
    35.6781,
    10.0963,
  ),
  n(
    'kasserine',
    'Kasserine',
    'Kasserine Ville',
    'القصرين المدينة',
    'kasserine-ville',
    35.1676,
    8.8365,
  ),
  n(
    'sidi_bouzid',
    'Sidi Bouzid',
    'Sidi Bouzid Ville',
    'سيدي بوزيد المدينة',
    'sidi-bouzid-ville',
    35.0382,
    9.4849,
  ),
  n('gabes', 'Gabès', 'Gabès Ville', 'قابس المدينة', 'gabes-ville', 33.8815, 10.0982),
  n(
    'tataouine',
    'Tataouine',
    'Tataouine Ville',
    'تطاوين المدينة',
    'tataouine-ville',
    32.9297,
    10.4518,
  ),
  n('gafsa', 'Gafsa', 'Gafsa Ville', 'قفصة المدينة', 'gafsa-ville', 34.425, 8.7842),
  n('tozeur', 'Tozeur', 'Tozeur Ville', 'توزر المدينة', 'tozeur-ville', 33.9197, 8.1335),
  n('kebili', 'Kébili', 'Kébili Ville', 'قبلي المدينة', 'kebili-ville', 33.7044, 8.969),
  n('kebili', 'Douz', 'Douz', 'دوز', 'douz', 33.4662, 9.0202),
];

const GOV_BY_CODE = new Map<string, Governorate>(GOVERNORATES.map((g) => [g.code, g]));
const GOV_BY_SLUG = new Map<string, Governorate>(GOVERNORATES.map((g) => [g.slug, g]));
const HOOD_BY_SLUG = new Map<string, NeighborhoodSuggestion>(NEIGHBORHOODS.map((h) => [h.slug, h]));

export function isGovernorateCode(value: unknown): value is GovernorateCode {
  return typeof value === 'string' && GOV_BY_CODE.has(value);
}

export function getGovernorate(code: GovernorateCode): Governorate {
  const g = GOV_BY_CODE.get(code);
  if (!g) throw new Error(`Unknown governorate: ${code}`);
  return g;
}

export function getGovernorateBySlug(slug: string): Governorate | undefined {
  return GOV_BY_SLUG.get(slug);
}

export function governorateName(code: GovernorateCode, locale: 'fr' | 'ar' | 'en'): string {
  const g = getGovernorate(code);
  return locale === 'ar' ? g.nameAr : locale === 'en' ? g.nameEn : g.nameFr;
}

export function neighborhoodsOf(governorate: GovernorateCode): NeighborhoodSuggestion[] {
  return NEIGHBORHOODS.filter((h) => h.governorate === governorate);
}

export function getNeighborhoodBySlug(slug: string): NeighborhoodSuggestion | undefined {
  return HOOD_BY_SLUG.get(slug);
}

/** Finds a suggestion by display name (case/diacritic-sensitive exact match first, then slug). */
export function findNeighborhood(
  governorate: GovernorateCode,
  nameOrSlug: string,
): NeighborhoodSuggestion | undefined {
  const needle = nameOrSlug.trim().toLowerCase();
  return NEIGHBORHOODS.find(
    (h) => h.governorate === governorate && (h.name.toLowerCase() === needle || h.slug === needle),
  );
}

/** Rough bounding box of Tunisia, for sanity-checking coordinates. */
export const TUNISIA_BOUNDS = { minLat: 30.2, maxLat: 37.6, minLng: 7.4, maxLng: 11.7 } as const;

/** Default map center (Tunis, Lac 1 area) used when no location is available. */
export const DEFAULT_MAP_CENTER = { lat: 36.8325, lng: 10.2335 } as const;
