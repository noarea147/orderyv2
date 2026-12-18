# Contract — public + customer REST API (`public_api`)

Base `/api/v1`, JSON, errors `{ error: { code, message, details? } }` (see web-core.md). Types are the
zod DTOs of `@ordery/shared` unless written out here. Money = integer millimes. Dates = ISO strings (UTC).
Server logic: `apps/web/src/server/public/*` (importable from server components — see §4).

**Common query params (all public GETs)**: `locale=fr|ar|en` (else cookie `ordery_locale` → user locale →
`Accept-Language` → `fr`; used for matched item names, "Deleted user", area labels),
`source=app|web|qr` (analytics source of server-side impressions; default `app` for bearer callers,
`web` otherwise). Time is `ctx.now` (mockable with `x-ordery-now` / cookie `ordery_now` outside prod).

Auth: **public** = guests allowed (a session/bearer adds viewer data) · **user** = signed in (401 otherwise).
Mobile sends `Authorization: Bearer <token>`.

## 1. Public

### `GET /venues` — search (rate limit `search`)

Query (`venueSearchQuerySchema`): `lat`, `lng`, `radius` (km, default 10, max 100), `q`, `types` (csv),
`amenities` (csv, all required), `openNow` (bool), `priceLevel` (csv 1–4), `minRating`, `governorate`,
`neighborhood` (display name **or** slug, e.g. `La Marsa` / `la-marsa`), `sort=recommended|distance|rating|price`,
`bbox`, `cursor`, `limit` (≤ 50, default 20).

- Location filter: `bbox` wins; else `lat/lng` + `radius` when no `governorate`/`neighborhood`; else the area.
  With an area *and* lat/lng, lat/lng only drive distances/ranking.
- `bbox` = `minLat,minLng,maxLat,maxLng` (shared schema order). The GeoJSON order
  `minLng,minLat,maxLng,maxLat` is also accepted (detected inside Tunisia). Map mode: cards with a live
  `map_pin` boost get `highlightedPin: true` **and** `sponsored: true` + `boostId`.
- `q`: accent/case-insensitive; every token must appear in the venue name/neighborhood/city, **or** in one
  menu item name (fr/ar/en), **or** the query names a venue type ("rooftop", "مقهى", "salon de thé").
- `sort=recommended`: shared `rankVenues` (relevance + distance decay + Bayesian rating + menu recency, plan
  priority tiebreak). Up to 2 live `top_search` boosts whose scope covers the searched area are pinned first
  with `sponsored: true`, `boostId`. Other sorts never pin. Area = explicit params, else derived from the
  coordinates (nearest neighborhood ≤ 2.5 km, else governorate); no area → no pin.
- Sponsored cards served are counted as `boost_impression` server-side (do not send them again).

Response:

```ts
{
  items: VenueCard[];          // see below
  nextCursor: string | null;   // opaque
  total: number;               // all pages
  area: { governorate: string | null; neighborhood: string | null };
}
```

`VenueCard` (shared `venueCardSchema`, fields added by this agent marked ★):

```ts
{ id, slug, name, types[], governorate, city, neighborhood, lat, lng,
  coverImage: {thumb,card,full} | null, logo, priceLevel: 1-4 | null, avgRating (1 decimal), reviewCount,
  verified, distanceMeters: number | null /* only when lat/lng given */,
  openStatus: { isOpen, closesAt, opensAt, reason, note },
  ★statusLabel: { key: 'venue.status.openUntil'|..., params: { time?, weekday? } },   // t(key, params); weekday → t('weekdays.long.'+weekday)
  sponsored: boolean, boostId: string | null, highlightedPin?: true,
  ★matchedItems?: { id, name /* locale */, priceMillimes /* base or cheapest variant */, hasVariants, available }[],  // ≤ 3, text queries only
  ★menuUpdatedAt: string | null }
```

Render matched items with `publicApi.matchedItem` / `publicApi.matchedItemFrom` (`{item} · {price}`, price via `formatTND`).
**Any card/event/banner with `sponsored: true` must show the "Sponsorisé" badge** (`Badge variant="sponsored"`).

### `GET /venues/:slug` — profile

`VenueDetail` (shared) = card fields + `description {fr,ar?,en?} | null`, `address`, `phone`, `whatsapp`,
`instagram`, `facebook`, `amenities[]`, `photos: {id, image, caption}[]`, `hours: {weekday 0=Sun, opens, closes,
closesNextDay}[]`, `specialHours: {date YYYY-MM-DD, closed, opens, closes, note}[]` (yesterday → +30 rows),
`ramadan: {opens, closes, note, start, end} | null` (only when a Ramadan period is current or within 8 days),
`menuUpdatedAt`, `followerCount`, `ordering: {enabled /* venue toggle && plan has ordering && published */,
dineIn, pickup, minOrderMillimes, pickupPrepMinutes, taxServiceNote}`, `languages[]`, `themeColor`,
`showBranding` (free plan → "Powered by Ordery"), `status`, `viewer?: {favorited, following, hasReviewed}`
(signed-in only). Draft/suspended venues: 404 except for their owner/staff/admin (dashboard preview).
Not cached (viewer data). Count `venue_view` yourself via `POST /analytics`.

### `GET /venues/:slug/menu`

`VenueMenuResponse` (shared): `{ venueId, updatedAt, menus: MenuDto[] }`. Menus whose time window contains
now come first (`activeNow`), then the default. Empty sections are dropped. Every item is listed, sold-out ones
with `available: false` (grey them). Names are translation objects with `fr` always filled — use
`pickTranslation(name, locale)`; variants/options carry `name`, `nameAr`, `nameEn`. `Cache-Control: public, max-age=15, swr=60`.

### `GET /venues/:slug/reviews`

Query: `sort=recent|helpful|rating_high|rating_low`, `withPhotos`, `rating` (1–5), `cursor`, `limit`.

```ts
{ summary: ReviewSummary | null /* first page only: avgRating, reviewCount, distribution[1★..5★], subRatings */,
  myReview: ReviewDto | null /* signed-in: own review whatever its status (flagged = "under review") */,
  items: (ReviewDto & { markedHelpful?: boolean })[], nextCursor }
```

`ReviewDto.author` = `{ id, name: "Amira B." (first name + initial), avatar }`, or
`{ id: null, name: t('review.deletedUser'), avatar: null }` for deleted accounts. `reply` = owner reply.
Only `visible` reviews are listed.

### `GET /venues/:slug/events` → `{ upcoming: EventDto[] /* next 90 days, next occurrence */, past: EventDto[] /* ≤ 5 */ }`

### `GET /events` — nearby / this week

Query (`eventListQuerySchema`): `lat`, `lng`, `radius` (km, default 15), `governorate`, `neighborhood`,
`category` (csv), `from`, `to`, `cursor`, `limit`. Default window: now → end of the local week (Mon→Mon,
extended to 7 days when < 3 days remain). Each event appears once with its next occurrence in the window
(RRULE expanded). Live `event_highlight` boosts covering the area first (max 3, `sponsored: true`, `boostId`).
Response `{ items: EventDto[], nextCursor, area, from, to }`.

### `GET /events/:id` → `EventDto` (next occurrence within a year; archived events readable)

### `GET /home`

Query: `lat`, `lng` (coarse, 2 decimals), or `governorate` / `neighborhood`. Response `HomeFeed` (shared):

```ts
{ area: { governorate, neighborhood, label /* "Lac 1", "Tunis", t('publicApi.areaNearby'|'areaAll') */ },
  banner: BannerDto | null      // live home_top banner covering the area (status active|approved, in window), sponsored: true
  featured: VenueCard[]         // live featured_home boosts covering the area (any when area unknown; a governorate-only area also gets its neighborhoods' boosts), all sponsored, nearest first, ≤ 8
  openNow: VenueCard[]          // ≤ 10 nearest open venues (3 → 8 → 20 km rings, or the area)
  eventsThisWeek: EventDto[]    // ≤ 10, event_highlight first
  topRated: VenueCard[]         // ≤ 10, Bayesian average, area/nearby
  newVenues: VenueCard[] }      // published in the last 120 days (fallback: latest of the area)
```

Featured / event / banner impressions are recorded server-side. Clicks: send `boost_click` with
`meta.boostId` (cards/events) or `meta.bannerId` (banner; `venueId` = `banner.venueId`) to `POST /analytics`.

### `GET /q/:qrToken` → `QrContext`

`{ venueId, venueSlug, venueName, table: {id, label, zone} | null, orderingEnabled, dineInEnabled,
pickupEnabled, showBranding }`. Table tokens and the venue's general token both work; unknown /
unpublished → 404. Records `qr_scan` (source `qr` for browsers, `app` for bearer callers, or `?source=`)
unless `?track=0`. Server components: `resolveQrToken(token)` from `@/server/public/qr` (no tracking).

### `POST /analytics` (rate limit `analytics`, 202)

Body `analyticsBatchSchema`: `{ events: { venueId, type, source, tableId?, meta?, at? }[] }` (1–50).
→ `{ accepted }`. No user id or location stored. `boost_impression|boost_click` with `meta.boostId` bump the
boost counters only if the boost belongs to `venueId`; with `meta.bannerId` they bump the banner counters.

### `GET /search/suggest?q=&lat=&lng=` (typeahead)

`{ venues: {id, slug, name, neighborhood, distanceMeters}[] ≤5, items: {name, venueCount}[] ≤5,
neighborhoods: {name, governorate, slug}[] ≤5 }`. Tapping an item → `GET /venues?q=<name>`.

## 2. Customer (auth `user`)

| Route | Body / query | Response |
|---|---|---|
| `GET /favorites` (= `GET /me/favorites`) | `cursor`, `limit`, `lat?`, `lng?` | `{ items: (VenueCard & {savedAt})[], nextCursor }` |
| `POST /favorites` | `{ venueId }` | `{ venueId, favorited: true }` (idempotent; 404 unpublished) |
| `DELETE /favorites/:venueId` | — | `{ venueId, favorited: false }` |
| `GET /follows` (= `GET /me/follows`) | as favorites | same shape |
| `POST /follows` | `{ venueId }` | `{ venueId, following: true, followerCount }` (idempotent, count exact) |
| `DELETE /follows/:venueId` | — | `{ venueId, following: false, followerCount }` |
| `POST /reviews` (rate limit `reviews`, 201) | `reviewUpsertSchema` + `venueId` | `{ review: ReviewDto, moderation: null \| 'profanity' \| 'burst' }` |
| `GET /reviews/:id` (public) | — | `ReviewDto` (visible, or own) |
| `PATCH /reviews/:id` | `reviewUpsertSchema` (full replacement) | `{ review, moderation }` |
| `DELETE /reviews/:id` | — | 204 |
| `POST /reviews/:id/helpful` | `{ helpful: boolean }` | `{ reviewId, helpful, helpfulCount }` (403 on own review) |
| `POST /reviews/:id/report` (201) | `{ reason }` (3–500 chars) | `{ reported: true, flagged }` (every report is queued for the moderators; 3 open reports from established accounts → back to moderation) |
| `GET /me/reviews` | `cursor`, `limit` | `{ items: (ReviewDto & { venue: {id, slug, name} })[], nextCursor }` (any status) |
| `GET /notifications` | `cursor`, `limit`, `unread?` | `{ items: NotificationDto[], nextCursor, unread }` (newest first) |
| `POST /notifications/read` | `{ ids?: string[] }` (omit = all) | `{ updated, unread }` |
| `GET /notifications/unread-count` | — | `{ unread }` |
| `POST /push-tokens` (201) | `{ token, platform: ios\|android\|web }` | `{ id, platform, registered: true }` (token moves to the caller) |
| `DELETE /push-tokens` | `{ token }` | `{ removed }` (call on logout) |
| `GET /me/export` | — | JSON download (`content-disposition: attachment`): profile, sign-in methods, sessions, reviews, favorites, follows, orders + items, notifications, devices (masked tokens), staff roles, businesses, reports, helpful votes |
| `DELETE /me` | `{ confirm: true }` | `{ deleted: true }`; 409 `details.reason = 'owns_business'` (show `publicApi.accountHasBusiness`) |

Notification preferences stay on `PATCH /me` (`notificationPrefs: { orders, events, replies }`, core route).

**Review rules**: one per user per venue (409 `CONFLICT`, `details.reviewId` → switch to edit); rating 1–5,
optional `food|service|ambiance|value` 1–5, `text` ≤ 2000, `photos` ≤ 5 image-variant objects **uploaded
through `POST /uploads` (kind `review`)** (422 `photo_not_uploaded` otherwise; existing photos are kept on
edit), `visitDate` YYYY-MM-DD not in the future. Owners/staff cannot review their own venue (403).
Profanity (shared FR/AR/EN/Derja list) → `flagged` + `moderation: 'profanity'` (show `review.profanity` /
`review.underReview`); editing to clean text re-publishes it. More than 3 reviews from one account within
10 minutes → the 4th+ is `flagged`, `moderation: 'burst'`. Admin-hidden reviews stay hidden on edit.
`Venue.avgRating` / `reviewCount` are recomputed (visible reviews only) in the same transaction as every
write. A visible new review notifies the owner + managers (`review_new`).

**Account deletion**: reviews stay with `userId = null` ("Deleted user"), orders lose `userId`,
`guestName`, `guestPhone`; sessions, accounts, push tokens, favorites, follows (follower counts decremented),
notifications, helpful votes (counts recomputed), staff roles and pending verifications are deleted; an
audit row `account.delete` is written.

## 3. Pages / components

None (API only). The public web agent renders these DTOs; the mobile app consumes them directly.

## 4. Server modules (for server components of other agents)

| Import | Use |
|---|---|
| `searchVenues(query, { now, locale, source })` — `@/server/public/search` | same result as `GET /venues` (parse the query with `venueSearchQuerySchema` first) |
| `getVenueDetail(slug, { auth, now })`, `getVenueMenu(venueId, { now, locale, menuUpdatedAt })`, `findPublicVenue(slug, auth?)`, `orderingAvailability(venueId)`, `planHasOrdering(plan)` — `@/server/public/venue` | SSR venue page / QR menu |
| `listVenueReviews(venueId, query, { locale, viewerId, withSummary })`, `reviewSummary(venueId)`, `recomputeVenueRating(venueId, tx?)`, `toReviewDto`, `shortName` — `@/server/public/reviews` | SSR reviews, moderation (call `recomputeVenueRating` after hide/restore) |
| `listEvents(query, opts)`, `listVenueEvents(venueId, now)`, `getEvent(id, now)`, `thisWeekWindow(now)` — `@/server/public/events` | |
| `homeFeed(query, opts)` — `@/server/public/home` | landing page |
| `resolveQrToken(token)` — `@/server/public/qr` | QR web menu (does not track) |
| `loadHours(ids, now)` + `openStatusOf(id, bundle)`, `ramadanPeriods()` — `@/server/public/hours` | open status for many venues in 3 queries |
| `cardsFor(ids, { now, origin? })`, `toCard`, `CARD_SELECT` — `@/server/public/cards` | venue cards anywhere |
| `resolveArea`, `areaOfPoint`, `resolveNeighborhood`, `areaLabel`, `requestLocale`, `requestSource` — `@/server/public/context` | |
| `liveBoosts(type, now, { venueIds?, eventIds? })`, `boostsForArea`, `recordImpressions` — `@/server/public/boosts` | |

## 5. Verification

`apps/web/test/public-api.test.ts` (22 tests): item search + matched items, accent-insensitive name search,
openNow at 00:30 Tunis, top_search pinning / no pin for other sorts / expiry, cursor paging, bbox orders,
home featured + banner + impressions + expiry, venue profile, QR tokens, analytics boost-ownership check and
batch cap, review rules (409 duplicate, recompute, profanity → flagged → cleaned, burst, upload-only photos,
owner refusal), account deletion anonymization + follower counts + owner refusal, events window, inbox,
push tokens, helpful votes, OpenAPI coverage. p95 on seed data (dev server, 20 calls each): all routes
< 115 ms.
