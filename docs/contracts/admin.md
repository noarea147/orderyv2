# Contract — admin back-office (spec §10)

i18n namespace: `admin` (`nav`, `stats`, `purposes`, `dashboard`, `errors` — keyed by `details.reason`, `notify`,
`venues`, `owner`, `moderation`, `boosts`, `physical`, `plans`, `content`, `users`, `audit`). Money is integer millimes.
Every admin route is `auth: 'admin'` (guests 401, everyone else 403, banned admins 403) and calls `authorize(auth, <admin action>)`.
Every mutation writes an `AuditLog` row (`audit()`).

Physical-menu fulfilment (`/admin/physical-orders`, `/admin/templates`) belongs to the physical-menu area
(see `physical_menu.md`); the admin nav links to it.

## API (`/api/v1/admin/...`)

| Route | Body / query → response |
|---|---|
| `GET /stats` | `AdminDashboard { venues {total, published, draft, suspended, verified, unverifiedPublished}, users {total, customers, admins, banned, owners, newLast30Days}, orders {total, last30Days}, activeBoosts, activeBanners, physicalOrdersByStatus, revenueByPurpose, refundedByPurpose, revenueLast30Days (Record<PaymentPurpose, millimes>), monthly[6] {month 'YYYY-MM', ...purpose}, queues {pendingBanners, reportedReviews, flaggedReviews, physicalToFulfil, pendingCashPayments} }` — revenue = paid `Payment` rows |
| `GET /venues?q&status&verified&governorate&cursor&limit` | `{ items: AdminVenueRow[], nextCursor, total, countsByStatus }` (q: name, slug, area, business name, owner email) |
| `GET /venues/:venueId` | `AdminVenueOverview` — read-only owner view: venue (+ settings), counts, menus/sections/items with prices, hours, staff, recent orders / reviews, boosts, physical orders, `billing` (= `billingOverview`), venue audit trail |
| `PATCH /venues/:venueId` | `adminVenueUpdateSchema` (`verified?, status?, reason?`) + `venueUpdateSchema` core fields (`name, types, governorate, city, neighborhood, address, lat, lng, phone, whatsapp, instagram, facebook, amenities, priceLevelOverride`) → `AdminVenueRow`. `status: 'suspended'` requires `reason` (422). Owner notified (in-app + email) on verify / suspend / reinstate. Name / area change refreshes `searchText`; slug never changes |
| `GET /reviews?filter=open\|reported\|flagged\|hidden\|all&q&cursor&limit` | `{ items: ModerationReview[], nextCursor, counts {open, reported, flagged, hidden} }` — open = unresolved reports or `flagged` (profanity / burst) |
| `POST /reviews/:reviewId` | `adminReviewModerationSchema` `{ action: hide\|restore\|dismiss_reports, reason? }` → `{ id, status, resolvedReports }`; resolves open reports, recomputes the venue rating |
| `GET /users?q&role&banned&kind=owner\|staff\|customer&cursor&limit` | `{ items: AdminUserRow[], nextCursor, total }` |
| `GET /users/:userId` | `AdminUserDetail` (businesses, staff roles, sessions, sign-in methods, recent reviews, audit) |
| `PATCH /users/:userId` | `{ role?, banned?, banReason?, hideReviews? }` → `AdminUserDetail`. Ban revokes all sessions (sign-in refused by Better Auth); 409 `details.reason`: `self`, `is_admin` (ban/delete an admin), `last_admin`, `banned` (promote a banned user) |
| `DELETE /users/:userId` | GDPR delete via `deleteAccount` → `{ deleted: true }`; 409 `owns_business` / `is_admin` / `self` |
| `GET /users/:userId/export` | JSON download (`exportAccount`, same as `GET /me/export`) |
| `GET /boosts?status=live\|scheduled\|pending_payment\|ended\|cancelled&type&q&limit` | `{ items: AdminBoostRow[] (with payment), caps: CapUsageRow[] {type, scopeKey, governorate, neighborhood, live, scheduled, cap, full} }` |
| `POST /boosts/:boostId` | `adminBoostActionSchema` `{ action: cancel\|refund, reason? }` → `{ boostId, status, refunds: RefundOutcome[] }`. Cancel stops a live boost now (`endsAt = now`); refund also refunds paid payments. 409 when already over / nothing to refund |
| `GET /banners?status=` (default `pending_review`) | `{ items: BannerView[], counts }` |
| `POST /banners/:bannerId/review` | `bannerReviewSchema` → `BannerView` (growth `reviewBanner`: price > 0 → `approved` + pending Konnect payment; 0 → `active`; reject needs reason) |
| `POST /banners/:bannerId/cancel` | `{ refund?: boolean, reason? }` → `{ banner, refunds }` |
| `GET /config` | `AdminConfig { plans: AdminPlan[] (name, priceMillimesMonthly, limits, active, businesses), pricing, bannerPricing, defaults, known {sizes, materials} }` |
| `PUT /config/pricing` | full `PricingConfig` (`adminPricingSchema` = shared `pricingConfigSchema` + every known size / material, no unknown keys) |
| `PUT /config/banner-pricing` | `{ perDayMillimes {home_top, search_inline}, governorateMultiplierPercent }` |
| `PATCH /plans/:code` | `{ name?, priceMillimesMonthly?, limits? (full PlanLimits incl. physicalMenuDiscountPercent), active? }` → `AdminPlan`; free plan must stay 0 DT (422) and active (409) |
| `GET /content` | `Catalog` incl. inactive entries |
| `PATCH /content/items/:kind/:code` | kind `governorate\|amenity\|venue_type`; `{ label? {fr,ar,en}, active?, sortOrder? }`; unknown code → 404 |
| `POST /content/neighborhoods` (201) · `PATCH/DELETE /content/neighborhoods/:id` | `neighborhoodSuggestionSchema` (+ `active`); duplicate name in the governorate → 409 |
| `PUT /content/ramadan` · `DELETE /content/ramadan/:year` | `ramadanDatesSchema`; 28–31 days, dates in the year |
| `GET /audit?actorId&actor&action&entity&entityId&from&to&cursor&limit` | `{ items: AuditRow[], nextCursor, entities[{entity, count}] }`; `action` ending with `.` = prefix |

Public: **`GET /api/v1/catalog`** (no auth, cached 5 min) → `Catalog` active entries only:
`{ governorates, amenities, venueTypes: CatalogEntry {code, label {fr,ar,en}, sortOrder, active, data?}[], neighborhoods: CatalogNeighborhood[], ramadan: {year, start, end, approximate}[] }`.
DB rows win; shared constants fill the gaps. Mobile / other areas should use it for pickers and filter labels.

## Server modules (`apps/web/src/server/admin/`)

| Module | Exports |
|---|---|
| `stats.ts` | `adminDashboard(now)` |
| `venues.ts` | `listAdminVenues`, `updateAdminVenue(id, input, {actor, now})`, `adminVenueOverview(id, now)`, types `AdminVenueRow`, `AdminVenueOverview` |
| `moderation.ts` | `moderationQueue`, `moderateReview`, `setUserBan(userId, {banned, reason, hideReviews}, {actor, actorUserId, now})` |
| `users.ts` | `listAdminUsers`, `adminUserDetail`, `setUserRole`, `adminExportUser`, `adminDeleteUser` |
| `boosts.ts` | `listAdminBoosts`, `boostCapUsage(now)`, `adminBoostAction`, `refundBannerPayments` |
| `refunds.ts` | `refundPayment(paymentId, {actor, reason, now})` → `{paymentId, amountMillimes, mode: 'refunded'\|'manual'}` — calls `PaymentProvider.refund` then `markRefunded`, stores `payment.meta.refund` |
| `config.ts` | `adminConfig`, `updatePlan`, `updatePricing`, `updateBannerPricing`, schemas `adminPricingSchema`, `bannerPricingSchema`, `adminPlanUpdateSchema` |
| `content.ts` | `getCatalog({activeOnly?, fresh?})` (60 s in-process cache, `invalidateCatalog()`), CRUD helpers, `CONTENT_KINDS` |
| `audit-log.ts` | `listAuditLog(query)` |

## Pages (`apps/web/src/app/admin/`)

`/admin` (KPIs, queues with links, revenue-by-purpose stacked bar chart — Recharts, table, physical orders by status),
`/admin/venues` (`?status&verified&q`), `/admin/venues/[venueId]` (read-only owner view + separate admin actions panel:
verify, suspend with reason, reinstate, edit dialog), `/admin/moderation` (`?filter=`), `/admin/users` (`?q`; detail sheet:
role, ban with "hide all reviews", export, delete), `/admin/boosts` (`?tab=banners|boosts|caps`), `/admin/plans`, `/admin/content`,
`/admin/audit` (`?entity&entityId&action&actor`). Shared client helpers in `_components/shared.tsx`
(`ConfirmDialog` with optional reason, `useErrorToast`, `useDebounced`), `_components/status.ts`, `_components/revenue-chart.tsx`.

## Changes outside the admin area

- `src/server/payments/provider.ts`: optional `PaymentProvider.refund?(input) → PaymentRefundResult { status: 'refunded' | 'manual' }`;
  `CashProvider` → `manual`, `KonnectProvider` → `refunded` in mock mode, `manual` with real keys (Konnect has no refund API).
- `packages/shared/i18n/*.json`: `admin` namespace rewritten / extended.

## Tests

`apps/web/test/admin.test.ts` (48): 401/403 on all 28 admin handlers for guest / owner / manager / customer, dashboard numbers,
venue search / suspend (reason, audit, owner notification) / reinstate / edit (+ searchText, invalid phone 422) / owner view,
moderation hide → rating recompute → restore, ban → sessions revoked, sign-in refused, old token rejected → unban, self/admin ban refused,
banner approve → pay → active → cancel + refund, reject reason required, free approval live, caps + boost refund through provider,
pricing / plan / banner pricing validation, neighborhoods CRUD + public catalog, amenity labels, Ramadan validation, user roles,
export + delete, audit filters. The file restores every seed row it changes.
