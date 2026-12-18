# Contract — public web (`public_web`)

Public, SEO-facing pages of `apps/web` (spec §9). Everything lives in `src/app/(site)/**` (site header +
footer from web-core), `src/components/web/**` and `src/server/web/**`. Server components call the
public-API server modules directly (`@/server/public/*`, no self-HTTP); client components use the REST API
(`/api/v1/*`) through `api` of `@/lib/api-client`. i18n namespace: `web.*` (plus the existing `venue`,
`menu`, `review`, `search`, `filters`, `landing`, `pricing`, `legal` keys).

## 1. Pages

| Route | File | Notes |
|---|---|---|
| `/` | `(site)/page.tsx` | Landing. Hero with search (`GET /explore?q=`), quick categories, live stats (published venues, menu items, neighborhoods), hero cards (top rated). Sections from `homeFeed({ governorate: 'tunis' })`: featured (sponsored, labelled), open now, events this week, top rated. "Browse by neighborhood" links to listing pages. `#app` (store links from `NEXT_PUBLIC_IOS_APP_URL` / `NEXT_PUBLIC_ANDROID_APP_URL`, else "coming soon"), `#business` (features, animated physical-menu tile swap computed with the real `swapGuideDiff`, steps, plan cards from the `Plan` table, CTA `/signup?as=business`). |
| `/explore` | `(site)/explore/page.tsx` + `components/web/explore/*` | Server-rendered first page (`searchVenues`, 30 per page), URL-synced filters, list + Leaflet map. Filtered URLs are `noindex`. |
| `/v/[slug]` | `(site)/v/[slug]/page.tsx` | Venue page (see §3). |
| `/[locale]/v/[slug]` | `(site)/[locale]/v/[slug]/page.tsx` | Same page in an explicit language (hreflang alternates of `/v/[slug]`). |
| `/[locale]/[type]`, `/[locale]/[type]/[governorate]`, `/[locale]/[type]/[governorate]/[neighborhood]` | `(site)/[locale]/[type]/**` + `components/web/listing-page.tsx` | SEO listings, e.g. `/fr/cafe/tunis/la-marsa`, `/ar/restaurant/sousse`, `/en/rooftop`. Type = `VENUE_TYPE_SLUGS` value, governorate = `GOVERNORATES[].slug`, neighborhood = shared suggestion slug or slug of a free-text neighborhood used by a published venue. Invalid segments → not found. ItemList + BreadcrumbList JSON-LD, hreflang alternates, sibling areas / other types links. Empty combinations render with `noindex`. |
| `/business/pricing` | `(site)/business/pricing/page.tsx` | Plans (DB `Plan` rows, full comparison), physical menu price list (active `PhysicalMenuTemplate` × `getPricingConfig` multipliers → "from" price per copy, tile price, spare kit, shipping, plan discount), boost price table (`quoteBoost` with the DB config), FAQ. No hardcoded prices. |
| `/legal/terms`, `/legal/privacy`, `/legal/sponsored` | `(site)/legal/[doc]/page.tsx` | Content in `web.legal.<doc>.{title,intro,s<n>t,s<n>b}` (terms 8, privacy 9, sponsored 6 sections). Privacy cites loi organique 2004-63 and the INPDP. |
| `/account/delete` | `(site)/account/delete/page.tsx` | Public account-deletion page (Google Play URL). Copy in `accountDelete.*`; signed-in visitors delete via `DELETE /api/v1/me` (`components/account/delete-account-panel.tsx`). Listed in the sitemap, linked from the footer and `/legal/privacy`. |
| `/sitemap.xml` | `app/sitemap.ts` | Static pages, every published venue (+ `/fr|ar|en/v/<slug>` alternates), every listing combination with ≥ 1 published venue in the 3 languages. |
| `/robots.txt` | `app/robots.ts` | Allows `/` and `/api/files/`; disallows `/dashboard`, `/admin`, `/api/`, `/dev/`, `/q/`, auth pages. |
| OG images | `(site)/v/[slug]/opengraph-image.tsx`, `(site)/[locale]/v/[slug]/opengraph-image.tsx` | 1200×630 PNG: cover photo, name, type · area, rating (Cairo font from `packages/pdf/fonts`). Next generates the URL (`/v/<slug>/opengraph-image-<id>?<hash>`); do not hardcode it. |

## 2. Explore (`/explore`)

URL state (`components/web/explore/params.ts`): `q, types, amenities, openNow, priceLevel, minRating, sort, lat,
lng, radius, bbox, governorate, neighborhood` — same semantics as `GET /api/v1/venues`. Helpers:
`normalizeExploreParams(searchParams)`, `exploreQueryString(params)`, `toggleCsv`, `csvValues`,
`activeFilterCount`. Server: `parseExploreQuery(params, limit)` (drops invalid values one by one instead of
failing) and `runSearch(query, { locale, now })` in `@/server/web/explore`.

Client (`ExploreClient`): every filter change is a `router.replace` (RSC re-render, `useTransition`), "load more"
calls `GET /api/v1/venues?cursor=…&source=web`. Geolocation: "Use my location" button, or automatic when the
permission is already `granted`; coordinates are coarsened to 2 decimals (`coarsenCoordinates`) before going in
the URL. Map (`explore-map.tsx`, client only via `next/dynamic`): OSM tiles, supercluster clustering,
`highlightedPin` venues never clustered, bigger and labelled "Sponsorisé"; "Search this area" sets `bbox`
(`minLat,minLng,maxLat,maxLng`); selecting a pin shows the card over the map and scrolls the list.

## 3. Venue page (`/v/[slug]`)

- Data: `loadVenuePage(slug, locale)` (`@/server/web/site`, React-cached) = `getVenueDetail` + `getVenueMenu` +
  `listVenueReviews` (first page + summary + my review) + `listVenueEvents`. Unknown / unpublished venue →
  `notFound()` for everybody except owner/staff/admin, who see a "preview" banner (page `noindex`).
- Metadata: localized title/description, canonical, hreflang (`/fr|ar|en/v/<slug>`, `x-default` `/v/<slug>`),
  Open Graph + Twitter card, App Links (`ordery://venue/<slug>`).
- JSON-LD: `buildVenueJsonLd({ venue, menus, url, locale })` + `breadcrumbJsonLd(items)` serialized with
  `serializeJsonLd` (escapes `<`, `>`, `&`, U+2028/9). Type from `SCHEMA_ORG_TYPE[types[0]]`
  (`CafeOrCoffeeShop` / `Restaurant` / `Bakery`), address + geo, `openingHoursSpecification` (weekly ranges grouped,
  special days as `validFrom/validThrough`), `aggregateRating` (when reviews), `hasMenu` (≤ 150 items, `Offer` /
  `AggregateOffer` in TND, prices from `millimesToDecimal`), `sameAs`.
- UI: photo mosaic + lightbox, name/verified/types/price level/rating/open status ("Ouvert · ferme à 01:00",
  Africa/Tunis), "Menu mis à jour il y a X jours", ordering badges, actions (call, WhatsApp, directions menu
  Google Maps/Waze/Apple Maps, share, favorite/follow for signed-in users — guests are sent to `/login?next=`,
  "open in app" deep link on phones), tabs Menu / Infos / Événements / Avis / Photos (`?tab=` deep link, all
  panels server-rendered and kept in the DOM), sidebar with today's hours and the app card.
- Reviews tab: summary + distribution (click a bar to filter), sub-ratings, sort, "with photos", load more,
  helpful votes and report dialog (signed-in), my review form (stars, 4 sub-ratings, text, visit date ≤ today,
  ≤ 5 photos uploaded through `POST /uploads` kind `review`) → `POST /reviews` / `PATCH /reviews/:id`
  (falls back to PATCH on 409), delete; owner/staff of the venue get no form.
- Analytics (`trackWeb` of `@/lib/web-analytics`, batched `POST /api/v1/analytics`, `source: 'web'`):
  `venue_view` once per page load, `menu_view` the first time the menu tab is shown, `call_click`,
  `whatsapp_click`, `directions_click`, `boost_click` (sponsored cards, `meta.boostId`).

## 4. Reusable pieces (for other agents)

| Import | Use |
|---|---|
| `VenueCard`, `VenueCardSkeleton` — `@/components/web/venue-card` | Venue card (`layout="grid" \| "row"`), always shows the sponsored badge when `sponsored`, sends `boost_click`. |
| `statusLine(t, card)`, `typeLabel(s)`, `amenityLabel`, `formatRating`, `formatDay`, `formatTime`, `areaLabelOf(gov, name, locale)`, `socialUrl`, `whatsappNumber`, `intlLocale` — `@/components/web/format` | Display helpers (server + client). |
| `PlanCards`, `loadPublicPlans(locale)` — `@/components/web/plan-cards` | Plan cards from the DB (dashboard billing can reuse). |
| `MiniMap` — `@/components/web/venue/mini-map` | Lazy Leaflet map of one point. |
| `HoursTable` — `@/components/web/venue/info-panel` | Monday-first weekly hours with today highlighted. |
| `trackWeb(...events)` — `@/lib/web-analytics` | Browser analytics batching. |
| `buildVenueJsonLd`, `openingHoursSpecification`, `millimesToDecimal`, `serializeJsonLd`, `breadcrumbJsonLd` — `@/server/web/jsonld` | JSON-LD. |
| `parseListingParams`, `listingPath`, `listingAlternates`, `listingCombos`, `combosFromVenues`, `neighborhoodSlug`, `listingAreas`, `areaName` — `@/server/web/listing` | SEO listing URLs. |
| `absoluteUrl`, `pageLocale`, `loadVenue`, `loadVenuePage`, `menuAgeDays` — `@/server/web/site` | Page helpers. |

## 5. Dependencies added

`leaflet` ^1.9.4, `supercluster` ^8.0.1, dev `@types/leaflet`, `@types/supercluster` (in `apps/web`).

## 6. Verification

- `apps/web/test/public-web.test.ts` (15 tests): JSON-LD (decimal prices, type mapping, grouped hours with
  past-midnight + special days, rating/menu/address, Arabic localization + fallback, script-injection escaping,
  seeded main venue), listing params (valid / invalid / free-text neighborhoods, paths, alternates, combos from
  DB round-trip), explore query tolerance.
- Manual (dev server on :3104, own DB): `/`, `/explore`, `/v/cafe-jasmin-du-lac` (fr/ar/en; `<html lang="ar" dir="rtl">`
  with cookie `ordery_locale=ar`, one JSON-LD block), `/ar/v/<slug>`, listing pages, pricing, legal, sitemap (234
  URLs), robots, OG PNGs; filter chips update the URL and results; review edit through the UI saved; no
  horizontal overflow at 375 px.
