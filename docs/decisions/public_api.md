# Decisions — public + customer API

- **Search = SQL candidates + in-memory ranking.** Postgres filters (bbox / radius with a bounding-box
  prefilter + exact Haversine, area, types, amenities, price, rating, text) return at most 1 500 ids; open
  status, ranking and pinning use the shared pure functions so web, mobile and tests agree. Offset cursors
  (opaque) because the order is computed. No PostGIS, no pg_trgm: `LIKE` on the normalized `searchText`
  columns is accent-insensitive and stays < 70 ms p95 on the seed (≈ 1 100 items); revisit with a trigram
  index when the item table grows past ~100 k rows.
- **Text matching is token-AND**: every query token must appear in the venue text, in *one* menu item, or the
  query names a venue type. "ojja merguez" finds the dish, not venues that merely mention both words apart.
- **Matched items on cards** (≤ 3, best name match first, cheapest variant as a "from" price) — the
  "ojja · 6,500 DT" differentiator; added as optional fields of the shared `venueCardSchema` together with
  `statusLabel` (i18n key + params) and `menuUpdatedAt`.
- **Area for sponsored placements** = explicit `governorate`/`neighborhood`, else the nearest known
  neighborhood within 2.5 km of the coordinates, else the governorate. `top_search` never pins without an
  area; `featured_home` and banners fall back to any live one when the viewer gave no location (the home page
  must not be empty of the paid slots that were sold).
- **`map_pin` boosts** are flagged `sponsored` only in map mode (`bbox`), where the highlighted pin is the
  paid placement; list results keep their organic order and only carry `highlightedPin`.
- **Impressions are counted server-side** for every sponsored card/event/banner served (fire-and-forget
  `trackEvents`), clicks come from clients. Client-sent boost events are accepted only when the boost
  belongs to the event's venue, so one venue cannot inflate another's counters.
- **bbox order**: the shared schema documents `minLat,minLng,maxLat,maxLng`; GeoJSON order is detected and
  accepted too (Tunisian latitudes and longitudes never overlap).
- **"This week" events** run from now to the end of the local Mon→Mon week, extended to 7 days when fewer than
  3 days remain (a Sunday home page would otherwise be almost empty). A recurring event appears once.
- **Reviews**: profanity and burst reviews are stored `flagged` (not refused) so the author keeps their text
  and sees "under review"; only the profanity flag is lifted automatically when the text is cleaned. Every
  report reaches the moderation queue; a review is held automatically (`moderationNote = 'reports'`) only
  at three open reports from established accounts: verified email or phone, at least 7 days old, not banned,
  not on the venue's team. A report a moderator already handled is not re-opened by the same person.
  Owners and staff cannot review their own venue. Review photos must be the author's own uploads.
  Public author names are shortened to "First L." for privacy.
- **Rating aggregates** are recomputed from visible reviews inside the writing transaction (no incremental
  drift); `avgRating` is stored with 2 decimals, cards show 1.
- **Account deletion** keeps reviews (anonymized) and orders (for the venue's books) but strips every
  personal field; owners delete their business first (`DELETE /biz/businesses/:id`, the FK is `Restrict`).
  The audit row has no actor id (the user row is gone) and the user id as entity id; the person's audit
  rows are relabelled `deleted-user`, their email / phone is removed from audit details and invitations
  addressed to them are deleted.
- **DELETE /me requires `{ confirm: true }`** so a stray request cannot wipe an account.
- **Venue profile is not cached** (viewer flags); menu responses get a short public cache (15 s + SWR).
- **Tests use their own database** via the new `WEB_TEST_DATABASE` override of the web test setup, so
  concurrent agents/CI jobs do not reseed each other's database.
- **Whole-governorate home feed includes neighborhood boosts.** `GET /home` with a governorate and no
  neighborhood (the landing page's "À la une — Tunis") lists the live `featured_home` boosts of every
  neighborhood of that governorate; a neighborhood feed still only shows boosts covering it
  (`scopeCoversLocation` is unchanged). Before, the landing section was always empty.
