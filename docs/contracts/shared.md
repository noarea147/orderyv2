# Contract — `@ordery/shared`

Pure TypeScript, consumed **as source** (no build). Everything is re-exported from the root:

```ts
import { formatTND, getOpenStatus, can, venueCreateSchema, translate } from '@ordery/shared';
```

Sub-paths (same code, smaller import graph): `@ordery/shared/constants`, `/money`, `/time`, `/geo`, `/ranking`,
`/price-level`, `/plans`, `/boosts`, `/physical-menu`, `/rbac`, `/profanity`, `/rrule`, `/qr`, `/text`, `/i18n`,
`/validation`, and the catalogs `/i18n/fr.json`, `/i18n/ar.json`, `/i18n/en.json`.

**Setup per consumer**

- Next.js: `transpilePackages: ['@ordery/shared']`.
- Expo: nothing special (Metro resolves `exports`; `main`/`react-native` fields also point at `src/index.ts`).
  Import `react-native-get-random-values` once before calling `generateQrToken`/`randomToken`.
- i18next: `interpolation: { prefix: '{', suffix: '}', escapeValue: false }`.
- Dependency: `"@ordery/shared": "workspace:*"`. Runtime dep: `zod ~3.24` (v3 API).

Scripts: `pnpm --filter @ordery/shared lint | typecheck | test` (Vitest, 137 tests).

Conventions: money = integer **millimes**; weekday **0 = Sunday**; times `HH:MM`; local dates `YYYY-MM-DD`
(Africa/Tunis); enum codes `snake_case`.

---

## constants (`src/constants`)

**domain.ts**

- `APP_NAME = 'Ordery'`, `APP_NAME_AR`, `APP_SCHEME = 'ordery'`, `CURRENCY = 'TND'`, `TIME_ZONE = 'Africa/Tunis'`
- `USER_ROLES` (`customer|admin`) → `UserRole`; `STAFF_ROLES` (`manager|waiter|editor`) → `StaffRole`
- `VENUE_STATUSES` (`draft|published|suspended`) → `VenueStatus`; `PRICE_LEVELS` → `PriceLevel` (1–4)
- `REVIEW_STATUSES` (`visible|hidden|flagged`), `REVIEW_MAX_PHOTOS = 5`, `REVIEW_MAX_TEXT_LENGTH = 2000`,
  `REVIEW_BURST_LIMIT = 3`, `REVIEW_BURST_WINDOW_MINUTES = 10`
- `EVENT_STATUSES` (`draft|published|cancelled|archived`) → `EventStatus`
- `ORDER_TYPES` (`dine_in|pickup`), `ORDER_STATUSES` (`pending|accepted|preparing|ready|served|cancelled|rejected`),
  `ORDER_BOARD_COLUMNS`, `ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]>`, `ORDER_ACTIVE_STATUSES`,
  `ORDER_FINAL_STATUSES`, `ORDER_CUSTOMER_CANCELLABLE`, `ORDER_MAX_ITEMS = 50`, `ORDER_MAX_QTY_PER_ITEM = 20`
  - `canTransitionOrder(from, to): boolean`, `nextOrderStatus(from): OrderStatus | null`
  - Transitions: pending→accepted|rejected|cancelled; accepted→preparing|ready|cancelled; preparing→ready|cancelled;
    ready→served|cancelled.
- `PAYMENT_METHODS` (`cash|konnect`), `PAYMENT_STATUSES` (`pending|paid|failed|refunded|cancelled`),
  `PAYMENT_PURPOSES` (`order|boost|subscription|physical_menu|banner`)
- `PLAN_CODES` (`free|pro|premium`) → `PlanCode`; `SUBSCRIPTION_STATUSES` (`active|past_due|cancelled|expired`)
- `BOOST_TYPES` (`featured_home|top_search|map_pin|event_highlight`), `BOOST_DURATIONS_DAYS` (`3|7|14|30`),
  `BOOST_STATUSES` (`pending_payment|active|ended|cancelled`), `AREA_SCOPE_KINDS` (`governorate|neighborhood`),
  `BANNER_PLACEMENTS` (`home_top|search_inline`),
  `BANNER_STATUSES` (`pending_review|approved|rejected|active|ended|cancelled`),
  `SPONSORED_LABEL` ({fr:'Sponsorisé', ar, en}), `TOP_SEARCH_MAX_PINNED = 2`
- `PHYSICAL_MENU_FORMATS` (`wall_board|table_stand|sticker|tent_card`),
  `PHYSICAL_MENU_STATUSES` (`draft|proof_ready|approved|paid|in_production|shipped|delivered|cancelled`),
  `PHYSICAL_MENU_STATUS_TRANSITIONS`, `canTransitionPhysicalMenu(from, to)`, `PHYSICAL_MENU_SYNC_STATUSES`
  (paid…delivered — the menus the Swap Guide tracks), `PHYSICAL_MENU_ADMIN_STATUSES`,
  `PRICE_SLOT_FORMATS` (`full|short`) → `PriceSlotFormat`, `PHYSICAL_MENU_LANGUAGES` (`fr|ar|fr_ar`),
  `PHYSICAL_MENU_MATERIALS` (`pvc_forex|laminated_card|acrylic|vinyl_sticker`),
  `PHYSICAL_MENU_FONT_PAIRS` (`cairo_inter|tajawal_inter|amiri_playfair`),
  `PHYSICAL_MENU_LOGO_PLACEMENTS` (`top_center|top_left|none`), `PHYSICAL_MENU_SIZES` (`A1…A6|custom`),
  `PAPER_SIZES_MM`, `PRINT_BLEED_MM = 3`, `DEFAULT_SPARE_KIT = 3`, `PHYSICAL_MENU_QR_CAPTION` ({fr, ar, en})
- `ANALYTICS_EVENT_TYPES` (the 10 spec types), `ANALYTICS_SOURCES` (`app|web|qr`), `ANALYTICS_PERIODS_DAYS`
  (`7|30|90`), `ANALYTICS_MAX_BATCH = 50`
- `NOTIFICATION_TYPES` (`order_status|order_new|event_new|promo_new|review_reply|review_new|staff_invite|boost_started|
boost_ended|banner_reviewed|physical_menu_status|physical_menu_out_of_sync|venue_verified|system`)
- `IMAGE_SIZES = { thumb: 200, card: 600, full: 1400 }`, `IMAGE_MAX_BYTES` (8 MB), `IMAGE_ALLOWED_MIME`
- `DEFAULT_PAGE_SIZE = 20`, `MAX_PAGE_SIZE = 50`, `DEFAULT_SEARCH_RADIUS_KM = 10`, `MAX_SEARCH_RADIUS_KM = 100`,
  `VENUE_SORTS` (`recommended|distance|rating|price`), `REVIEW_SORTS` (`recent|helpful|rating_high|rating_low`)
- `QR_TOKEN_LENGTH = 22`
- `RAMADAN_DATES_APPROX: RamadanPeriod[]` (`{ year, start, end, approximate }`, 2025–2028)
- `API_ERROR_CODES` → `ApiErrorCode` (`BAD_REQUEST|VALIDATION_ERROR|UNAUTHORIZED|FORBIDDEN|NOT_FOUND|CONFLICT|
RATE_LIMITED|PLAN_LIMIT|PLAN_FEATURE|BOOST_CAP_REACHED|ORDERING_DISABLED|VENUE_CLOSED|ITEM_UNAVAILABLE|
INVALID_TRANSITION|SLOT_TOO_SMALL|SHORT_FORMAT_PRECISION|PAYMENT_FAILED|PROFANITY|INTERNAL_ERROR`)

Every `X_S` tuple has a matching union type (`OrderStatus`, `BoostType`, `PhysicalMenuStatus`, …).

**catalog.ts** — `Labels = { fr, ar, en }`, `labelOf(labels, locale): string`

- `VENUE_TYPES` (`cafe|coffee_shop|salon_de_the|restaurant|fast_food|patisserie|lounge|rooftop|brunch`),
  `VENUE_TYPE_LABELS`, `VENUE_TYPE_SLUGS`, `venueTypeFromSlug(slug)`, `SCHEMA_ORG_TYPE` (JSON-LD type per venue type)
- `AMENITIES` (15: `wifi|terrace|air_conditioning|family_friendly|work_friendly|non_smoking_area|smoking_area|parking|
sea_view|tv_screens|card_payment|delivery|takeaway|wheelchair_access|prayer_room`), `AMENITY_LABELS`
- `ITEM_TAGS` (`vegetarian|spicy|new|popular|homemade`), `ITEM_TAG_LABELS`
- `ALLERGENS` (12), `ALLERGEN_LABELS`
- `EVENT_CATEGORIES` (`live_music|football_match|dj|quiz|workshop|special_menu|other`), `EVENT_CATEGORY_LABELS`
- `HOME_QUICK_CATEGORIES` (Café, Brunch, Restaurant, Pâtisserie, Rooftop, Work-friendly)

**geography.ts**

- `GOVERNORATE_CODES` (24) → `GovernorateCode`; `GOVERNORATES: Governorate[]`
  (`{ code, slug, nameFr, nameAr, nameEn, lat, lng }`)
- `NEIGHBORHOODS: NeighborhoodSuggestion[]` (`{ governorate, city, name, nameAr, slug, lat, lng }`, ~78 entries; every
  governorate has at least one; approximate centers)
- `isGovernorateCode(v)`, `getGovernorate(code)`, `getGovernorateBySlug(slug)`, `governorateName(code, locale)`,
  `neighborhoodsOf(code)`, `getNeighborhoodBySlug(slug)`, `findNeighborhood(governorate, nameOrSlug)`
- `TUNISIA_BOUNDS`, `DEFAULT_MAP_CENTER` (Lac 1)

## money (`src/money.ts`)

- `type Millimes = number`; `MILLIMES_PER_DINAR = 1000`; `MAX_MILLIMES`
- `formatTND(millimes, locale = 'fr', { symbol = true, trimZeros = false }?): string` — `4500` → `"4,500 DT"` /
  `"4,500 د.ت"`; throws `TypeError` on non-integers
- `currencySymbol(locale)`, `toTNDInput(millimes)` → `"4,500"` (input mask value)
- `parseTND(input): Millimes | null` — accepts `"4,500"`, `"4.5"`, `"4,5"`, `"12"`, `"12 DT"`, `"4,500 د.ت"`,
  Arabic-Indic digits; `parseTNDOrThrow(input)`
- `isMillimes(v)`, `assertMillimes(v, label?)`
- `divRound(num, den)` (half away from zero), `percentToBasisPoints(percent)`
- `applyPercent(millimes, percent)`, `percentOf(millimes, percent)`
- `roundToMillimes(millimes, step: 100 | 500 | …)`
- `applyBulkPriceUpdate(millimes, { mode: 'percent' | 'amount', value, roundTo? }): Millimes` (never < 0)
- `sumMillimes(values)`, `lineTotal(unit, qty)`, `unitWithOptions({ unitMillimes, optionExtrasMillimes })`,
  `orderTotal(lines: PricedLine[])`, `medianMillimes(values): Millimes | null`

## time (`src/time.ts`)

Types: `TimeHM`, `LocalDate`, `TimeRange { opens, closes, closesNextDay? }`, `WeeklyRange extends TimeRange { weekday }`,
`SpecialDay { date: LocalDate | Date, closed, opens?, closes?, closesNextDay?, note? }`, `RamadanHours`,
`OpeningHoursInput { weekly, special?, ramadan?, ramadanPeriod?: { start, end }, now? }`,
`OpenReason = 'regular' | 'special_hours' | 'ramadan' | 'closed' | 'special_closed' | 'no_hours'`,
`OpenStatus { isOpen, closesAt: Date | null, opensAt: Date | null, reason, note? }`.

- `getOpenStatus(input): OpenStatus` — the engine
- `isOpenNow(input): boolean`, `nextOpening(input): Date | null`
- `describeOpenStatus(status, now?): { key: 'venue.status.*', params: { time?, weekday? } }` — feed to i18n; when
  `weekday` is present pass `day = t('weekdays.long.' + weekday)`
- `resolveDayRanges(input, localDate)`, `findRamadanPeriod(periods, date)`, `isWithinPeriod(date, period)`
- `groupWeeklyHours(weekly, weekStartsOn = 1): DaySchedule[]`, `findOverlappingDays(weekly): number[]`,
  `formatRange(range)`
- `isMenuActive(activeFrom, activeTo, now?)` — menu time windows (handles windows across midnight)
- Zone helpers: `getZonedParts(date, tz?)`, `zonedTimeToUtc(y, m, d, h?, min?, tz?)`, `toLocalDate(date)`,
  `localWeekday(date)`, `formatTimeHM(date)`, `addDaysToLocalDate(date, n)`, `localDayBounds(localDate)`,
  `localWeekBounds(now?)` (Mon→Mon, for "events this week"), `localDaysBetween(a, b)`
- Parsing: `isTimeHM(v)`, `isLocalDate(v)`, `timeToMinutes('HH:MM')`, `minutesToTime(n)`

To use with Prisma rows: pass `OpeningHours` rows as `weekly`, `SpecialHours` rows as `special` (a `Date` date column
is read in UTC), the venue's `RamadanSchedule` for the year as `ramadan`, and the admin Ramadan dates as
`ramadanPeriod`.

## text (`src/text.ts`)

`normalizeText(s)` (lowercase, strip accents + Arabic diacritics, unify alef/ya/ta-marbuta), `tokenize(s)`,
`slugify(s, maxLength = 60)`, `uniqueSlug(base, exists, fallback = 'venue'): Promise<string>`, `truncate(s, max)`.

## geo (`src/geo.ts`)

`LatLng`, `haversineMeters(a, b)`, `haversineKm(a, b)`, `coarsenCoordinates(point, decimals = 2)` (≈1 km — clients
must call it before sending a location), `isValidLatLng(p)`, `isInTunisia(p)`, `boundingBox(center, radiusKm)`,
`formatDistance(meters, locale)`, `directionsUrl(dest, 'google' | 'waze' | 'apple')`.

## ranking (`src/ranking.ts`)

- `RankableVenue { id, name, neighborhood?, city?, types?, itemNames?, lat, lng, avgRating, reviewCount,
menuUpdatedAt?, priceLevel?, hasTopSearchBoost?, planPriority? }`
- `RankingContext { query?, origin?: LatLng, now?, weights?, maxPinned? }`
- `RankedVenue<T> { venue: T, score, components, distanceKm, sponsored }`
- `bayesianAverage(avg, count, priorMean = 3.8, priorWeight = 8)`
- `textRelevance(query, venue)` → [0, 1], `distanceDecay(km, halfLifeKm = 3)`, `recencyScore(date, now, halfLifeDays = 45)`
- `scoreVenue(venue, ctx)`, `rankVenues(venues, ctx): RankedVenue[]` (recommended, pins ≤ 2 boosted),
  `sortVenues(venues, sort: VenueSort, ctx)`
- `DEFAULT_RANKING_WEIGHTS`, `RATING_PRIOR_MEAN`, `RATING_PRIOR_WEIGHT`, `DISTANCE_HALF_LIFE_KM`,
  `RECENCY_HALF_LIFE_DAYS`

Only set `hasTopSearchBoost` for venues whose live `top_search` boost covers the searched area/category.

## priceLevel (`src/priceLevel.ts`)

`derivePriceLevel(sections: { itemPricesMillimes: number[] }[], thresholds?): 1 | 2 | 3 | 4 | null`,
`effectivePriceLevel(derived, override)`, `priceLevelSymbols(level, locale)`, `PRICE_LEVEL_THRESHOLDS`.

## plans (`src/plans.ts`)

- `PlanResource = 'venues' | 'menus' | 'items' | 'staff'`
- `PlanFeature = 'ordering' | 'events' | 'staff' | 'csvExport' | 'noBranding' | 'priorityListing' | 'boosts' | 'banners'`
- `PlanLimits { venues, menus, items, staff (number | null = unlimited), analyticsDays, features,
monthlyFreeFeaturedBoostDays, physicalMenuDiscountPercent, priority }`
- `DEFAULT_PLAN_LIMITS: Record<PlanCode, PlanLimits>`, `DEFAULT_PLAN_PRICES_MILLIMES` (0 / 39 000 / 89 000) — seed
  values for the `Plan` table
- `checkPlanLimit(limits, resource, currentCount, adding = 1)` →
  `{ ok: true, remaining } | { ok: false, code: 'PLAN_LIMIT', resource, limit, current, message }`
- `hasFeature(limits, feature)`, `checkPlanFeature(limits, feature)` →
  `{ ok: true } | { ok: false, code: 'PLAN_FEATURE', feature, message }`
- `clampAnalyticsDays(limits, requested)`, `resolvePlanLimits(code, json): PlanLimits` (defensive read of `Plan.limits`)

`venues` is per business; `menus`, `items`, `staff` are per venue. The server `assertPlanLimit()` should load the
plan, call `resolvePlanLimits` + `checkPlanLimit` and throw an API error with the returned `code`.

## boosts (`src/boosts.ts`)

- `AreaScope { kind, governorate, neighborhood? }`, `areaScopeKey(scope)` (`gov:tunis` / `hood:tunis:la marsa`),
  `scopeCoversLocation(scope, { governorate, neighborhood })`
- `BoostWindow { startsAt, endsAt, status? }`, `isBoostLive(boost, now?)`, `occupiesSlot(boost)`,
  `boostEnd(startsAt, durationDays)`
- `maxConcurrentBoosts(existing, start, end)`
- `checkBoostCap(existing, cap, requestedStart, durationDays)` → `{ ok, concurrent, cap, nextAvailableStart }`
- `nextAvailableStart(existing, cap, requestedStart, durationDays): Date`
  — `existing` must be pre-filtered to the same boost type + `areaScopeKey`
- `BoostPricingConfig { prices[type][duration], governorateMultiplierPercent, caps[type] }`, `DEFAULT_BOOST_PRICING`
- `quoteBoost({ type, scopeKind, durationDays }, config?)` → `{ priceMillimes, perDayMillimes, durationDays }`
  (input type is `BoostQuoteParams`)
- `estimateReach(avgDailyImpressions, durationDays)` → `{ low, high }`, `ctrPercent(clicks, impressions)`

## physicalMenu (`src/physicalMenu.ts`)

Tiles string = slot content **with the fixed comma**, blank = `_`: `"4,500"`, `"_4,500"`, `"12,0"` (short).
`width` = dinar digits (1–3). Positions are 1-based and count the comma.

- `BLANK_TILE = '_'`, `TILE_CHARS` (`'0'…'9','_'`), `TileChar`, `TileCounts = Record<TileChar, number>`
- `PhysicalMenuError` (`.code: 'SLOT_TOO_SMALL' | 'SHORT_FORMAT_PRECISION' | 'PRICE_TOO_LARGE' | 'INVALID_PRICE' |
'INVALID_TILES'`), `isPhysicalMenuError(e)`, `PHYSICAL_MENU_ERROR_MESSAGES`
  (`SLOT_TOO_SMALL` → `"slot too small, reprint needed"`)
- `computeSlotWidth(prices, format, { minDinarDigits = 1 }?): number`
- `canUseShortFormat(prices): boolean`
- `priceToTiles(millimes, format, width): string` (throws) / `tryPriceToTiles(...)` → `{ ok, value } | { ok: false, code, message }`
- `isValidTiles(tiles, format, width)`, `tilesToMillimes(tiles, format)`, `tilesToDisplay(tiles)`
- `fractionDigits(format)`, `slotTileCount(format, width)`, `slotStringLength(format, width)`
- `emptyTileCounts()`, `countTiles(tiles, into?)`, `addTileCounts(a, b)`, `totalTiles(counts)`, `parseTileCounts(json)`
- `computeDigitKit(prices, format, spare = 3, { width?, copies?, spareBlanks? }?)` →
  `DigitKit { format, width, needed, spares, total, slotCount, totalTiles }`
- `swapGuideDiff(currentTiles, newMillimes, format, width)` →
  `SwapDiff { currentTiles, newTiles, newMillimes, swaps: { position, remove, add }[], changed }` (throws) /
  `trySwapGuideDiff(...)`
- `planSwapGuide(slots: { slotId, currentTiles, newMillimes, copies? }[], format, width, spareInventory)` →
  `SwapPlan { slots: ({ slot, ok: true, diff } | { slot, ok: false, code, message })[], outOfSyncCount, errorCount,
tilesNeeded, tilesReleased, remainingSpares, shortfall, needsRefill }`
- `suggestRefillKit(shortfall, spare = 3): TileCounts`
- `detectLayoutChange(printedKeys, currentKeys)` → `{ added, removed, changed }`; `slotKey(itemId, variantId?)`
- `computePhysicalMenuPrice({ basePriceMillimes, sizeMultiplierPercent?, materialMultiplierPercent?, quantity,
tileCount?, tileUnitMillimes?, discountPercent?, shippingMillimes? })` →
  `{ unitMillimes, printMillimes, tilesMillimes, subtotalMillimes, discountMillimes, shippingMillimes, totalMillimes }`
- `DEFAULT_PHYSICAL_MENU_PRICING` (tile unit price, shipping, size/material multipliers, spare kit) — seed defaults

Swap Guide flow: on order creation store `priceToTiles(price)` in `PhysicalMenuSlot.currentTiles` and
`kit.spares` as the spare inventory. To show the guide: `planSwapGuide(slots with current DB prices, …)`.
On "mark synced": set `currentTiles = diff.newTiles` for the slots and replace the inventory with
`plan.remainingSpares`.

## rbac (`src/rbac.ts`)

- `Actor { id: string | null, role: 'guest' | 'customer' | 'admin', ownedBusinessIds?, staff?: { venueId, role }[],
banned? }`, `GUEST`
- `ResourceRef { businessId?, venueId?, userId? }`
- `can(actor, action, resource?): boolean`, `assertCan(...)` (throws `ForbiddenError`, `.code = 'FORBIDDEN'`),
  `allowedActions(actor, resource?)`, `scopedRole(actor, resource?)` (`admin|owner|manager|waiter|editor|customer|guest`),
  `isOwnerOf(actor, resource)`, `staffRoleAt(actor, venueId)`, `hasDashboardAccess(actor)`, `ALL_ACTIONS`
- `Action` union:
  - public: `venue:read`, `menu:read`, `review:read`, `event:read`, `qr:scan`, `analytics:track`, `order:create`
  - signed-in: `favorite:manage`, `follow:manage`, `review:create`, `review:report`, `notification:read`,
    `push_token:register`, `business:create`, `staff_invite:accept`
  - own resource (`resource.userId === actor.id`): `review:update_own`, `review:delete_own`, `order:read_own`,
    `order:cancel_own`, `account:read`, `account:update`, `account:delete`
  - business (owner always; staff as listed) — pass `{ businessId, venueId }`:
    - owner only: `business:update`, `business:delete`, `venue:create`, `venue:delete`, `subscription:read`,
      `subscription:manage`, `billing:manage`, `boost:purchase`, `banner:submit`, `physical_menu:pay`
    - - manager: `business:read`, `venue:update`, `venue:publish`, `venue:settings`, `hours:write`, `table:write`,
        `order:settings`, `order:export`, `review:reply`, `review:report_as_venue`, `analytics:read`, `staff:read`,
        `staff:manage`, `boost:read`, `banner:read`, `physical_menu:order`, `physical_menu:approve_proof`
    - - manager, editor: `menu:write`, `menu:import`, `menu:translate`, `menu:bulk_price`, `event:write`,
        `photo:write`, `physical_menu:read`, `physical_menu:mark_synced`
    - - manager, waiter: `table:read`, `order:board`, `order:update_status`, `order:history`
    - - manager, editor, waiter: `venue:read_private`, `menu:availability`, `physical_menu:swap_guide`
  - admin only: `admin:access`, `admin:dashboard`, `venue:verify`, `venue:suspend`, `venue:impersonate`,
    `review:moderate`, `user:read`, `user:ban`, `user:set_role`, `user:export`, `user:delete`, `boost:admin`,
    `banner:approve`, `physical_menu:fulfil`, `physical_menu_template:manage`, `plan:manage`, `pricing:manage`,
    `content:manage`, `audit:read`

## profanity (`src/profanity.ts`)

`containsProfanity(text): boolean`, `findProfanity(text): string[]`, `maskProfanity(text): string`,
`PROFANITY_WORDS` (FR / EN / AR / Derja incl. arabizi).

## rrule (`src/rrule.ts`)

`parseRRule(rule): ParsedRRule | null`, `isValidRRule(rule)`, `buildRRule({ freq, interval?, byDay?, count?, until? })`,
`expandOccurrences({ startsAt, endsAt, rrule? }, windowStart, windowEnd, max = 100): { startsAt, endsAt }[]`,
`nextOccurrence(event, after?, horizonDays = 370)`, `isEventPast(event, now?)` (for auto-archiving), `RRULE_DAYS`.

## qr (`src/qr.ts`)

`generateQrToken(): string` (22 URL-safe chars, 128 random bits), `isQrToken(v)`, `randomToken(byteLength = 16)`,
`bytesToBase64Url(bytes)`, `qrUrl(baseUrl, token)` → `https://…/q/<token>`, `venueUrl(baseUrl, slug)`,
`deepLinks.venue(slug)` / `deepLinks.qr(token)`,
`parseOrderyLink(input): { kind: 'qr', qrToken } | { kind: 'venue', slug } | null` (app scanner + deep links;
accepts `ordery://…`, `https://<host>/q/<token>`, `/v/<slug>`, optional locale prefix).

## i18n (`src/i18n.ts` + `i18n/{fr,ar,en}.json`)

- `LOCALES = ['fr', 'ar', 'en']`, `Locale`, `DEFAULT_LOCALE = 'fr'`, `RTL_LOCALES`, `HREFLANG`
- `messages: Record<Locale, Messages>`, `getMessages(locale)`, `Messages` (type of the catalog), `MessageKey`
- `isLocale(v)`, `toLocale(v)`, `isRtl(locale)`, `dirOf(locale)`, `localeFromAcceptLanguage(header)`
- `translate(locale, key, params?)`, `createTranslator(locale)`, `interpolate(template, params)` — for server code,
  emails, push, PDFs
- `Translations { fr?, ar?, en? }`, `pickTranslation(value, locale)` — for translated DB JSON (falls back to French)
- `flattenKeys(catalog)`

Catalog namespaces (≈ 760 keys, identical in the 3 languages): `common`, `weekdays.long|short.0…6`, `nav`, `auth`,
`onboarding`, `home`, `search`, `filters`, `venue` (+ `venue.status.*`, `venue.tabs.*`), `menu`, `cart`, `order`
(+ `order.status.<status>`, `order.type.<type>`), `review`, `event`, `favorites`, `scan`, `profile`, `notifications`,
`qrMenu`, `landing`, `pricing`, `dashboard.{nav,overview,onboarding,menuEditor,hours,events,tables,orders,reviews,
analytics,boosts,billing,staff,settings}`, `physicalMenu` (+ `statuses`, `formats`, `materials`, `languages`),
`swapGuide`, `admin.{nav,stats,venues,moderation,boosts,physical,plans,content,users,audit}`, `errors`, `legal`,
`emails`. Add keys to **all three** files (a test fails otherwise).

## validation (`src/validation/*`, zod v3)

Each schema has an inferred type next to it (`VenueCreateInput`, `OrderDto`, …).

**common** — `phoneSchema` (→ `+216XXXXXXXX`), `optionalPhoneSchema`, `normalizeTunisianPhone(s)`,
`formatTunisianPhone(s)` (`+216 XX XXX XXX`), `isTunisianPhone(s)`; `idSchema`, `slugSchema`, `emailSchema`,
`urlSchema`, `optionalUrlSchema`, `hexColorSchema`, `millimesSchema`, `signedMillimesSchema`, `timeHMSchema`,
`localDateSchema`, `dateTimeSchema` (coerces to `Date`), `isoDateTimeSchema`, `latSchema`, `lngSchema`,
`latLngSchema`, `localeSchema`, `qrTokenSchema`, `translationsSchema`, `optionalTranslationsSchema`,
`nameTranslationsSchema`, `ratingSchema`, `priceLevelSchema`; one enum schema per constant list
(`governorateSchema`, `venueTypeSchema`, `amenitySchema`, `itemTagSchema`, `allergenSchema`, `eventCategorySchema`,
`eventStatusSchema`, `venueStatusSchema`, `venueSortSchema`, `reviewSortSchema`, `reviewStatusSchema`,
`userRoleSchema`, `staffRoleSchema`, `orderTypeSchema`, `orderStatusSchema`, `paymentMethodSchema`,
`paymentStatusSchema`, `paymentPurposeSchema`, `planCodeSchema`, `subscriptionStatusSchema`, `boostTypeSchema`,
`boostStatusSchema`, `boostDurationSchema`, `areaScopeKindSchema`, `bannerPlacementSchema`, `bannerStatusSchema`,
`physicalMenu{Format,Status,Language,Material,FontPair,LogoPlacement,Size}Schema`, `priceSlotFormatSchema`,
`analyticsEventTypeSchema`, `analyticsSourceSchema`, `notificationTypeSchema`); query helpers `csvArray(item, max)`,
`queryBoolean`, `queryNumber(schema)`; `cursorSchema`, `paginationQuerySchema` (`{ cursor?, limit = 20 ≤ 50 }`),
`paginatedSchema(item)` / `Paginated<T>` (`{ items, nextCursor }`); `errorEnvelopeSchema`, `errorBody(code, message,
details?)`, `apiErrorCodeSchema`, `okSchema`; `areaScopeSchema`, `shippingAddressSchema`, `imageVariantsSchema`
(`{ thumb, card, full }`).

**venue** — `businessCreateSchema`, `businessUpdateSchema`, `venueCreateSchema`, `venueUpdateSchema`,
`venueSettingsSchema` (accept orders / dine-in / pickup toggles, tax note, min order, prep time, languages, theme
color, reset-at-midnight), `venuePublishSchema`, `venueSearchQuerySchema` (`GET /venues`), `homeQuerySchema`,
`openingRangeSchema`, `weeklyHoursSchema` (`{ ranges }`), `specialHoursSchema`, `ramadanScheduleSchema`,
`tableCreateSchema`, `tableUpdateSchema`, `tableBulkCreateSchema`, `staffInviteSchema`, `staffUpdateSchema`,
`staffAcceptSchema`, `photoCreateSchema`, `photoUpdateSchema`, `reorderSchema`; DTOs `openStatusDtoSchema`,
`venueCardSchema` (optional `statusLabel`, `matchedItems`, `menuUpdatedAt` added by the public API — see public_api.md), `venueDetailSchema`, `openingRangeDtoSchema`, `specialHoursDtoSchema`, `photoDtoSchema`,
`tableDtoSchema`.

**menu** — `menuCreateSchema`, `menuUpdateSchema`, `sectionCreateSchema`, `sectionUpdateSchema`,
`variantInputSchema`, `optionInputSchema`, `itemCreateSchema`, `itemUpdateSchema`, `itemAvailabilitySchema`,
`priceUpdateSchema`, `menuReorderSchema`, `bulkPriceSchema` (+ `bulkPricePreviewRowSchema`, `bulkPriceResultSchema`),
`importedMenuSchema` (CSV / AI import result), `menuImportCommitSchema`, `MENU_CSV_COLUMNS`, `autoTranslateSchema`;
DTOs `variantDtoSchema`, `optionDtoSchema`, `menuItemDtoSchema`, `menuSectionDtoSchema`, `menuDtoSchema`,
`venueMenuResponseSchema`.

**order** — `orderItemInputSchema`, `orderCreateSchema`, `orderStatusUpdateSchema`, `orderHistoryQuerySchema`,
`orderItemDtoSchema`, `orderDtoSchema`, `orderEventSchema` (SSE payload), `qrContextSchema` (`GET /q/:qrToken`);
`reviewUpsertSchema`, `reviewListQuerySchema`, `reviewReplySchema`, `reviewReportSchema`, `reviewHelpfulSchema`,
`bizReviewListQuerySchema`, `reviewDtoSchema`, `reviewSummarySchema`; `eventCreateSchema`, `eventUpdateSchema`,
`eventListQuerySchema`, `eventDtoSchema`.

**commerce** — `boostQuoteSchema`, `boostCreateSchema`, `boostQuoteResponseSchema`, `boostDtoSchema`,
`boostResultsSchema`; `bannerCreateSchema`, `bannerReviewSchema`, `bannerDtoSchema`; `subscriptionChangeSchema`,
`planFeaturesSchema`, `planLimitsSchema`, `planDtoSchema`, `planUpdateSchema`, `subscriptionDtoSchema`;
`paymentInitSchema`, `paymentDtoSchema`, `konnectWebhookSchema`; `tileCountsSchema`, `physicalMenuQuoteSchema`,
`physicalMenuCreateSchema`, `physicalMenuPaySchema`, `markSyncedSchema`, `refillKitSchema`,
`physicalMenuAdminUpdateSchema`, `templateLayoutSchema` (template layout JSON: columns, capacity, orientation, tile
size, QR mode), `physicalMenuTemplateSchema`, `physicalMenuTemplateDtoSchema`, `digitKitDtoSchema`,
`physicalMenuQuoteResponseSchema`, `physicalMenuOrderDtoSchema`, `swapGuideSlotSchema`, `swapGuideResponseSchema`,
`partnerSpecSchema` (JSON in the partner ZIP).

**misc** — `analyticsEventSchema`, `analyticsBatchSchema`, `analyticsQuerySchema`, `analyticsResponseSchema`;
`homeFeedSchema` (`GET /home`); `meUpdateSchema`, `meSchema`, `pushTokenSchema`, `signUpSchema`, `signInSchema`,
`otpRequestSchema`; `notificationDtoSchema`, `notificationListQuerySchema`, `notificationReadSchema`;
`uploadKindSchema`; admin: `adminVenueUpdateSchema`, `adminVenueListQuerySchema`, `adminReviewModerationSchema`,
`adminUserUpdateSchema`, `adminUserListQuerySchema`, `adminBoostActionSchema`, `pricingConfigSchema`,
`ramadanDatesSchema`, `neighborhoodSuggestionSchema`, `auditLogQuerySchema`, `auditLogDtoSchema`,
`adminStatsSchema`, `healthSchema`.

Notes for API authors:

- Refined object schemas (`orderCreateSchema`, `eventCreateSchema`, `boostQuoteSchema`, …) are `ZodEffects`: they
  cannot be `.extend()`ed; build on the exported input types instead.
- DTO date fields are ISO strings (`isoDateTimeSchema`); input date fields (`dateTimeSchema`) parse to `Date`.
- DTO schemas describe the intended wire shape; if a route returns something different, update the schema here so
  the mobile client and OpenAPI stay in sync.
