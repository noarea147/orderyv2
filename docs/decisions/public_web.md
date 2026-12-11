# Decisions — public web

- **Server components call the server modules directly** (`searchVenues`, `getVenueDetail`, `homeFeed`, …): no
  HTTP round-trip to our own API during SSR. Client interactions (load more, reviews, favorites, analytics) use the
  public REST API so mobile and web exercise the same endpoints.
- **Explore state lives in the URL** and each change is an RSC re-render (`router.replace` in a transition) instead
  of a client-side data layer: shareable links, working back button, first page server-rendered. Only "load more"
  fetches from the client. Filtered explore URLs are `noindex` (the listing pages are the indexable entry points).
- **Map clustering with `supercluster` + plain Leaflet** (not `leaflet.markercluster`, which relies on a global
  `L` and breaks under bundlers). Pins are `divIcon`s styled with the design tokens; boosted `map_pin` venues are
  kept out of clusters so a paid highlight is never hidden, and always carry the "Sponsorisé" label. The map
  container is forced `dir="ltr"` so Leaflet controls are not mirrored in Arabic.
- **Geolocation is opt-in and coarse**: used automatically only when the permission is already granted (checked
  once per session), rounded to 2 decimals (~1 km) before it reaches the URL/API, never stored.
- **Venue tabs keep every panel in the DOM** (Radix `forceMount`, inactive panels hidden) so menu, hours and
  reviews are crawlable; `?tab=` deep-links a tab.
- **Locale-prefixed venue URLs** (`/ar/v/<slug>`) exist only to give search engines hreflang alternates; `/v/<slug>`
  stays the canonical link everywhere (QR codes, app, sharing) and follows the visitor's language cookie.
- **Unpublished venues**: 404 for the public, but the owner/staff/admin get a `noindex` preview (useful from the
  onboarding "Preview, then publish" step).
- **Not-found status code**: pages call `notFound()`, which renders the 404 page with `<meta name="robots"
  content="noindex">`. There is no root `app/loading.tsx` (moved to `dashboard/` and `admin/` in the
  integration phase), so public pages answer a **real 404 status** (no streamed shell before `notFound()`).
- **JSON-LD type** comes from the first venue type through the shared `SCHEMA_ORG_TYPE` (patisseries are `Bakery`,
  a `FoodEstablishment` subtype). Menu items are capped at 150 in `hasMenu`; prices use integer arithmetic only.
- **Listing combinations** are derived from published venues (type × governorate × neighborhood); free-text
  neighborhoods get `slugify(name)` and are accepted only when a published venue uses them. Empty combinations
  render (useful links) but are `noindex` and not in the sitemap.
- **Prices are never hardcoded**: plan cards read the `Plan` table, the physical-menu list uses the templates and
  the admin pricing config (cheapest size × material = "from" price per copy), boosts use `quoteBoost` with the DB
  config.
- **Landing tile-swap illustration** is pure CSS (no JS), computed with the real `priceToTiles` / `swapGuideDiff`,
  static under `prefers-reduced-motion`.
- **OG images** are rendered with `next/og` using the Cairo TTF shipped in `packages/pdf/fonts`; the cover is fetched
  with a 3 s timeout and skipped if slow or WebP (satori cannot decode WebP), falling back to a brand gradient.
- **App store links** come from `NEXT_PUBLIC_IOS_APP_URL` / `NEXT_PUBLIC_ANDROID_APP_URL`; when unset the landing
  says "coming soon" and points to the web instead of linking nowhere.
- **Neighborhood names in Arabic** use the shared suggestion's `nameAr` when the stored name matches one
  (`areaLabelOf`); other free-text names stay as typed.
- **Legal texts** are real, short documents in the 3 languages under `web.legal.*` (terms, privacy with loi
  organique 2004-63 and INPDP contact, sponsored-content policy matching the boost caps).
- **Account deletion page** (`/account/delete`, the Google Play "delete account" URL): public, no login needed
  to read it; linked from the footer, the privacy policy and the sitemap. What it says is deleted and kept mirrors
  `deleteAccount` (`server/public/account.ts`); change both together. Signed-in visitors delete there (inline
  confirmation step, then `DELETE /api/v1/me` with `{ confirm: true }`); signed-out visitors get
  `/login?next=/account/delete`. Owners of a business get the existing `owns_business` refusal.
- **Support address**: no support/contact address existed under the new brand (the legal pages still say
  `legal@tawla.tn`, from the old name), so the page uses `SUPPORT_EMAIL = 'support@ordery.app'`
  (`packages/shared/src/constants/domain.ts`) for people who cannot sign in. The mailbox must exist before
  the URL is given to Google Play; the legal pages' address should move to the same domain.
