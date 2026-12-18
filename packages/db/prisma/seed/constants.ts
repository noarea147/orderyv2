/**
 * Fixed values of the seed that other packages (e2e tests, README) can rely on.
 * Everything here is DEV/DEMO data — never use these credentials in production.
 */

export const SEED_PASSWORDS = {
  admin: 'Admin1234!',
  owner: 'Owner1234!',
  staff: 'Staff1234!',
  customer: 'Customer1234!',
} as const;

export const SEED_ADMIN = {
  id: 'seed_user_admin',
  email: 'admin@ordery.local',
  name: 'Admin Ordery',
  password: SEED_PASSWORDS.admin,
} as const;

export const SEED_OWNERS = [
  {
    id: 'seed_user_owner1',
    email: 'owner1@ordery.local',
    name: 'Sami Ben Youssef',
    phone: '+21620100101',
    businessId: 'seed_business_1',
    legalName: 'Groupe Jasmin Hospitality SARL',
    displayName: 'Groupe Jasmin',
    taxId: '1234567/A/M/000',
    plan: 'premium',
  },
  {
    id: 'seed_user_owner2',
    email: 'owner2@ordery.local',
    name: 'Rim Trabelsi',
    phone: '+21620100102',
    businessId: 'seed_business_2',
    legalName: 'Sahel Coffee Company SUARL',
    displayName: 'Sahel Coffee Co.',
    taxId: '7654321/B/M/000',
    plan: 'pro',
  },
  {
    id: 'seed_user_owner3',
    email: 'owner3@ordery.local',
    name: 'Hatem Gharbi',
    phone: '+21620100103',
    businessId: 'seed_business_3',
    legalName: 'Café El Fell',
    displayName: 'Café El Fell',
    taxId: null,
    plan: 'free',
  },
] as const;

export const SEED_STAFF = [
  {
    id: 'seed_user_manager',
    email: 'manager@ordery.local',
    name: 'Amine Jlassi',
    phone: '+21620100201',
    role: 'manager',
  },
  {
    id: 'seed_user_waiter',
    email: 'waiter@ordery.local',
    name: 'Youssef Mejri',
    phone: '+21620100202',
    role: 'waiter',
  },
  {
    id: 'seed_user_editor',
    email: 'editor@ordery.local',
    name: 'Ines Chaabane',
    phone: '+21620100203',
    role: 'editor',
  },
] as const;

export const SEED_CUSTOMERS = [
  {
    id: 'seed_user_customer1',
    email: 'customer1@ordery.local',
    name: 'Yasmine Bouazizi',
    phone: '+21650100301',
    locale: 'fr',
  },
  {
    id: 'seed_user_customer2',
    email: 'customer2@ordery.local',
    name: 'Mehdi Karoui',
    phone: '+21650100302',
    locale: 'fr',
  },
  {
    id: 'seed_user_customer3',
    email: 'customer3@ordery.local',
    name: 'Salma Hammami',
    phone: '+21650100303',
    locale: 'ar',
  },
  {
    id: 'seed_user_customer4',
    email: 'customer4@ordery.local',
    name: 'Karim Dridi',
    phone: '+21650100304',
    locale: 'en',
  },
  {
    id: 'seed_user_customer5',
    email: 'customer5@ordery.local',
    name: 'Nour Ben Amor',
    phone: '+21650100305',
    locale: 'fr',
  },
] as const;

/** The demo venue: premium plan, ordering on, tables, live orders, boost, physical menu. */
export const SEED_MAIN_VENUE = {
  id: 'seed_venue_01',
  slug: 'cafe-jasmin-du-lac',
  name: 'Café Jasmin du Lac',
  /** General venue QR (no table). */
  qrToken: 'seedvenue0000000000001',
  /** Table T1 — zone "Terrasse". Open `/q/seedtable00000000000T1`. */
  tableT1: {
    id: 'seed_table_01_01',
    label: 'T1',
    zone: 'Terrasse',
    qrToken: 'seedtable00000000000T1',
  },
  /** Table T2 — zone "Terrasse". */
  tableT2: {
    id: 'seed_table_01_02',
    label: 'T2',
    zone: 'Terrasse',
    qrToken: 'seedtable00000000000T2',
  },
} as const;

/** Pro-plan venue (owner2) with ordering enabled. */
export const SEED_PRO_VENUE = {
  id: 'seed_venue_28',
  slug: 'khezama-coffee-house',
  name: 'Khezama Coffee House',
} as const;

/** Free-plan venue (owner3): no ordering, shows "Powered by Ordery" on the QR menu. */
export const SEED_FREE_VENUE = {
  id: 'seed_venue_26',
  slug: 'cafe-el-fell',
  name: 'Café El Fell',
  tableT1: {
    id: 'seed_table_26_01',
    label: 'T1',
    zone: 'Salle',
    qrToken: 'seedfree000000000000T1',
  },
} as const;

/** Delivered wall board of the main venue, OUT OF SYNC with exactly 3 price changes. */
export const SEED_PHYSICAL_ORDER_OUT_OF_SYNC = 'seed_physical_order_1';
/** Table stands (x12) of another venue, paid and in production (admin fulfilment queue). */
export const SEED_PHYSICAL_ORDER_IN_PRODUCTION = 'seed_physical_order_2';

/** The 3 price changes made after the wall board was delivered (item keys of the menu catalog). */
export const SEED_OUT_OF_SYNC_CHANGES = [
  { itemKey: 'citronnade', variant: null, oldMillimes: 4_500, newMillimes: 5_000 },
  { itemKey: 'the_pignons', variant: null, oldMillimes: 5_000, newMillimes: 5_500 },
  { itemKey: 'mojito', variant: null, oldMillimes: 9_500, newMillimes: 10_500 },
] as const;

/** Pending staff invitation for the main venue (`/invite/<token>`). */
export const SEED_STAFF_INVITE = {
  token: 'seedinvite000000000001',
  email: 'nouveau.serveur@ordery.local',
  role: 'waiter',
} as const;

export const SEED_COUNTS = {
  venues: 30,
  reviews: 150,
  activeBoosts: 4,
  banners: 1,
  physicalMenuTemplates: 4,
  physicalMenuOrders: 2,
  outOfSyncSlots: 3,
  customers: 5,
  owners: 3,
} as const;
