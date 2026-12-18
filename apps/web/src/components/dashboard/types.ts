/**
 * Wire types of the business API (docs/contracts/biz_api.md) as the dashboard UI consumes them.
 * Dates are ISO strings, money is integer millimes, translations are `{ fr, ar?, en? }`.
 */
import type { Locale } from '@ordery/shared';

export interface ImageVariants {
  thumb: string;
  card: string;
  full: string;
}

export interface TranslationsDto {
  fr?: string | null;
  ar?: string | null;
  en?: string | null;
}

export interface SettingsDto {
  acceptOrders: boolean;
  acceptDineIn: boolean;
  acceptPickup: boolean;
  minOrderMillimes: number;
  pickupPrepMinutes: number;
  taxServiceNote: string | null;
  languages: Locale[];
  themeColor: string;
  resetAvailabilityAtMidnight: boolean;
}

export interface BizVenueDto {
  id: string;
  businessId: string;
  slug: string;
  name: string;
  types: string[];
  description: TranslationsDto | null;
  governorate: string;
  city: string;
  neighborhood: string;
  address: string;
  lat: number;
  lng: number;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  coverImage: ImageVariants | null;
  logo: ImageVariants | null;
  amenities: string[];
  priceLevel: number | null;
  priceLevelDerived: number | null;
  priceLevelOverride: number | null;
  status: 'draft' | 'published' | 'suspended';
  verified: boolean;
  avgRating: number;
  reviewCount: number;
  followerCount: number;
  qrToken: string;
  qrUrl: string;
  publicUrl: string;
  settings: SettingsDto;
  menuUpdatedAt: string | null;
  publishedAt: string | null;
  role: string | null;
}

export type ChecklistKey =
  | 'profile'
  | 'contact'
  | 'hours'
  | 'menu'
  | 'cover'
  | 'logo'
  | 'photos'
  | 'description'
  | 'amenities';

export interface ChecklistDto {
  venueId: string;
  status: string;
  ready: boolean;
  missing: ChecklistKey[];
  recommended: ChecklistKey[];
  score: number;
  items: { key: ChecklistKey; done: boolean; required: boolean; href: string; labelKey: string }[];
}

export interface BusinessDto {
  id: string;
  legalName: string;
  displayName: string;
  taxId: string | null;
  phone: string;
  email: string;
  verified: boolean;
  venueCount: number;
  plan: { code: string; limits: { venues: number | null; items: number | null } };
}

export interface PhotoDto {
  id: string;
  image: ImageVariants;
  caption: string | null;
  order: number;
}

export interface VariantDto {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  priceMillimes: number;
  order: number;
}

export interface OptionDto {
  id: string;
  group: string;
  groupAr: string | null;
  groupEn: string | null;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  extraMillimes: number;
  maxSelectable: number;
  order: number;
}

export interface ItemDto {
  id: string;
  sectionId: string;
  name: { fr: string; ar: string | null; en: string | null };
  description: { fr: string | null; ar: string | null; en: string | null } | null;
  priceMillimes: number;
  photo: ImageVariants | null;
  tags: string[];
  allergens: string[];
  available: boolean;
  order: number;
  variants: VariantDto[];
  options: OptionDto[];
}

export interface SectionDto {
  id: string;
  menuId: string;
  name: { fr: string; ar: string | null; en: string | null };
  order: number;
  items: ItemDto[];
}

export interface MenuDto {
  id: string;
  name: string;
  isDefault: boolean;
  activeFrom: string | null;
  activeTo: string | null;
  activeNow: boolean;
  order: number;
  sections: SectionDto[];
}

export interface MenuTreeDto {
  venueId: string;
  updatedAt: string | null;
  usage: { menus: { count: number; limit: number | null }; items: { count: number; limit: number | null } };
  menus: MenuDto[];
}

export interface BulkPriceResult {
  preview: boolean;
  rows: { itemId: string; variantId: string | null; name: string; oldMillimes: number; newMillimes: number }[];
  changed: number;
  physicalMenusAffected: number;
}

export interface PhysicalSyncDto {
  menusOutOfSync: number;
  pricesOutOfSync: number;
  layoutChanged: boolean;
  firstOrderId: string | null;
  activeMenus: number;
}

export interface PriceHistoryRow {
  id: string;
  variantId: string | null;
  variantName: string | null;
  oldMillimes: number;
  newMillimes: number;
  changedAt: string;
  changedBy: string | null;
}

export interface RangeDto {
  id?: string;
  weekday: number;
  opens: string;
  closes: string;
  closesNextDay: boolean;
}

export interface SpecialDto {
  id: string;
  date: string;
  closed: boolean;
  opens: string | null;
  closes: string | null;
  closesNextDay: boolean;
  note: string | null;
}

export interface PeriodDto {
  year: number;
  start: string;
  end: string;
  approximate: boolean;
}

export interface RamadanDto {
  id: string;
  year: number;
  opens: string;
  closes: string;
  closesNextDay: boolean;
  note: string | null;
  period: PeriodDto | null;
}

export interface HoursDto {
  weekly: RangeDto[];
  special: SpecialDto[];
  ramadan: RamadanDto[];
  ramadanPeriods: PeriodDto[];
}

export interface CalendarFeedDto {
  from: string;
  to: string;
  specialHours: SpecialDto[];
  ramadan: (PeriodDto & { hours: { opens: string; closes: string; note: string | null } | null })[];
  events: {
    eventId: string;
    title: string;
    category: string;
    status: string;
    recurring: boolean;
    startsAt: string;
    endsAt: string;
  }[];
}

export interface EventDto {
  id: string;
  venueId: string;
  title: string;
  description: string | null;
  coverImage: ImageVariants | null;
  startsAt: string;
  endsAt: string;
  rrule: string | null;
  category: string;
  priceMillimes: number | null;
  bookingUrl: string | null;
  status: 'draft' | 'published' | 'cancelled' | 'archived';
  nextOccurrence: { startsAt: string; endsAt: string } | null;
  isPast: boolean;
  notifiedAt: string | null;
}

export interface TableDto {
  id: string;
  venueId: string;
  label: string;
  zone: string | null;
  qrToken: string;
  qrUrl: string;
  order: number;
}

export interface ReviewDto {
  id: string;
  venueId: string;
  author: { id: string | null; name: string; avatar: string | null };
  rating: number;
  food: number | null;
  service: number | null;
  ambiance: number | null;
  value: number | null;
  text: string | null;
  photos: ImageVariants[];
  visitDate: string | null;
  helpfulCount: number;
  status: 'visible' | 'hidden' | 'flagged';
  reply: { text: string; createdAt: string; updatedAt: string } | null;
  createdAt: string;
  reportedByVenue: boolean;
}

export interface ReviewSummaryDto {
  avgRating: number;
  reviewCount: number;
  distribution: [number, number, number, number, number];
  subRatings: { food: number | null; service: number | null; ambiance: number | null; value: number | null };
  trend: { month: string; count: number; avgRating: number | null }[];
  replies: { replied: number; unreplied: number; rate: number; medianHours: number | null };
  hiddenOrFlagged: number;
}

export interface StaffMemberDto {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatar: string | null;
  role: 'manager' | 'waiter' | 'editor';
  createdAt: string;
}

export interface InviteDto {
  id: string;
  email: string | null;
  phone: string | null;
  role: 'manager' | 'waiter' | 'editor';
  state: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  url: string;
}

export interface StaffDto {
  owner: { userId: string; name: string; email: string | null; phone: string | null; avatar: string | null } | null;
  members: StaffMemberDto[];
  invites: InviteDto[];
  seats: { used: number; limit: number | null };
}

export interface ImportedMenuDto {
  sections: {
    name: TranslationsDto & { fr: string };
    items: {
      name: TranslationsDto & { fr: string };
      description?: TranslationsDto | null;
      priceMillimes: number;
      tags?: string[];
      variants?: { name: string; priceMillimes: number }[];
    }[];
  }[];
}

export interface CsvPreviewDto {
  menu: ImportedMenuDto | null;
  rows: number;
  validRows: number;
  stats: { sections: number; items: number; variants: number };
  errors: { row: number; field: string; code: string; message: string }[];
}

export interface AiStatusDto {
  enabled: boolean;
  photoImport: boolean;
  translate: boolean;
}
