# Contract — growth (boosts & ads, plans & billing, analytics — spec §6.8–6.10)

i18n namespace: `growth` (`payment`, `notify`, `boosts`, `banners`, `billing`, `analytics`); the older
`dashboard.{boosts,billing,analytics}` and `pricing.*` keys are reused. Money is always integer millimes.
Every route uses `ctx.now` (mock with header `x-ordery-now` when `ALLOW_TIME_MOCK=true`).

## Business API (`/api/v1/biz/...`, auth `user`, ownership via `requireVenueAccess` / `requireBusinessAccess`)

| Route | Access | Body / query → response |
|---|---|---|
| `GET /boosts/options?venueId` | `boost:read` | `{ venue {id,name,governorate,neighborhood,city,status}, prices[{type, cap, durations[{durationDays, neighborhoodMillimes, governorateMillimes}]}], freeMonthlyBoost {days, available}, events[{id,title,startsAt,recurring}] }` |
| `POST /boosts/quote` | `boost:read` | `boostQuoteSchema` (`venueId, type, scope {kind, governorate, neighborhood?}, durationDays 3\|7\|14\|30, startsAt?, eventId?` — required for `event_highlight`) → `BoostQuoteResult { scopeKey, startsAt, endsAt, basePriceMillimes, discountMillimes, priceMillimes, perDayMillimes, freePerkApplied, freeMonthlyBoostAvailable, freeMonthlyBoostDays, available, cap, concurrent, nextAvailableStart, estimatedReach {low, high}, reachBasis area_history\|type_history\|area_views\|none, event }`. The scope must be the venue's governorate (422) |
| `GET /boosts?venueId` | `boost:read` | `{ items: BoostView[] }` |
| `POST /boosts` | `boost:purchase` + plan feature `boosts`, venue published | `boostCreateSchema` → 201 `{ boost: BoostView, payment: PaymentDto \| null }`. Re-checks the cap under an advisory lock: 409 `BOOST_CAP_REACHED` `details {cap, concurrent, nextAvailableStart}`. Premium perk applied automatically (price 0 → boost `active` at once, `payment: null`) |
| `GET /boosts/:boostId` | `boost:read` | `BoostView` |
| `POST /boosts/:boostId/pay` | `boost:purchase` | `PaymentDto` (reuses the pending one) → init with `POST /payments/:id/init { returnUrl }` |
| `POST /boosts/:boostId/cancel` | `boost:purchase` | unpaid → cancelled (payment cancelled); scheduled & paid → cancelled + refunded; live → 409 |
| `GET /boosts/:boostId/results` | `boost:read` | `BoostResultsView { boost, ctrPercent, resultingVenueViews, previousVenueViews, venueViewsLiftPercent \| null, daily[{date, impressions, clicks, venueViews}] }` |
| `GET /banners?venueId` | `banner:read` | `{ items: BannerView[] }` |
| `POST /banners/quote` | user | `{placement, scopeKind, startsAt, endsAt}` → `{days, perDayMillimes, priceMillimes}` (suggested; from PlatformConfig `banner_pricing`) |
| `POST /banners` | `banner:submit` + plan feature `banners` | `bannerCreateSchema` (+ `venueId` required; image from `/uploads` kind `banner`; `targetVenueId` defaults to the venue when no `targetUrl`; max 60 days) → 201 `BannerView` status `pending_review` |
| `POST /banners/:bannerId/pay` | `banner:submit` | `PaymentDto` for an `approved` banner |
| `POST /banners/:bannerId/cancel` | `banner:submit` | pending_review / approved → cancelled |
| `GET /subscription?businessId?` | `subscription:read` | `BillingOverview { business, plan: PlanView, subscription {status, currentPeriodStart/End, cancelAtPeriodEnd, pendingPlanCode, renewalDue, graceEndsAt} \| null, usage {venues, perVenue[{venueId,name,menus,items,staff,acceptsOrders,publishedEvents}]}, plans: PlanOption[] {…PlanView, direction current\|upgrade\|downgrade, amountDueMillimes, creditMillimes, issues: DowngradeIssue[], canSwitch}, freeMonthlyBoost, pendingPayment }`. Plans come from the DB (`Plan`, active, sortOrder) |
| `POST /subscription` | `subscription:manage` | `{plan, businessId?}` → `ChangePlanResult`: `{action:'payment', payment, amountMillimes, creditMillimes}` (upgrade, prorated credit of the unused days) · `{action:'switched', plan}` · `{action:'scheduled', plan, effectiveAt}` (downgrade at period end) · `{action:'resumed'}`. Downgrade over the target limits → 402 `PLAN_LIMIT` `details {plan, issues}` |
| `POST /subscription/cancel` / `resume` | `subscription:manage` | cancel at period end (= scheduled `free`) / undo a scheduled change |
| `POST /subscription/renew` | `billing:manage` | renewal `PaymentDto` (past due, or within 7 days of the period end) |
| `GET /subscription/invoices?businessId?&cursor&limit` | `subscription:read` | `{ items: InvoiceView[] {id, number TWL-yyyymm-XXXXXX, purpose, refId, label, amountMillimes, status, provider, createdAt, paidAt}, nextCursor }` — all business payments except orders |
| `GET /subscription/invoices/:paymentId/invoice.pdf?locale=` | `subscription:read` | A4 PDF invoice; 409 unless the payment is paid / refunded, 404 for customer orders and other businesses |
| `GET /analytics?venueId&days=7\|30\|90` | `analytics:read` | `AnalyticsReport { days, effectiveDays (clamped to plan analyticsDays), planAnalyticsDays, csvExport, range {from,to,previousFrom,previousTo}, kpis {venueViews, menuViews, qrScans, itemViews, calls, directions, whatsapp, orders, revenueMillimes, avgOrderMillimes, periodRating, newReviews, newFollowers, boostImpressions, boostClicks, ctrPercent, avgRating, reviewCount, followers}, previous (same KPIs), series[{date, venueViews, menuViews, qrScans, orders, revenueMillimes}], scansByTable[{tableId\|null, label, zone, scans}], topViewedItems, topOrderedItems, sources {app,web,qr}, byHour[{hour, views, orders}] }` |
| `GET /analytics/export?venueId&days` | `analytics:read` + plan feature `csvExport` | `text/csv` (UTF-8 BOM, CRLF, revenue as `4.500`) |

Types: `BoostView`, `BoostQuoteResult`, `BoostResultsView` (`@/server/boosts/service`), `BannerView` (`@/server/boosts/banners`),
`BillingOverview`, `PlanOption`, `ChangePlanResult`, `InvoiceView` (`@/server/billing/service`), `AnalyticsReport` (`@/server/analytics/report`).
`BoostView.displayStatus` = `pending_payment | scheduled | live | ended | cancelled` computed from `status` + dates + `now`.
`BannerView.displayStatus` adds `scheduled | live` for active banners; `sponsored: true` always.

## Service functions for other areas

| Function | Use |
|---|---|
| `approveBanner(bannerId, { priceMillimes?, actor, now })` (`@/server/boosts/banners`) | Admin approval. Price > 0 with a business → `approved` + pending Konnect payment + owner notified; 0 / admin promo → `active` |
| `rejectBanner(bannerId, { reason, actor, now })` | → `rejected` with reason, owner notified |
| `reviewBanner(bannerId, bannerReviewSchema body, actor, now)` | approve / reject dispatcher |
| `listBannersForReview(now, status = 'pending_review')` | Admin queue |
| `cancelBanner(bannerId, actor, now, { admin: true })` | Admin cancel / refund |
| `cancelBoost(boostId, auth, now)`, `listBoosts(venueId, now)`, `boostResults(id, now)` (`@/server/boosts/service`) | |
| `expireBoosts(now)`, `expireBanners(now)`, `runSubscriptionRenewals(now)` → `runGrowthJobs(now)` (`@/server/billing/jobs`) | Called by `runDailyJobs` (`/api/cron/daily`). Feeds never depend on it: they filter by time |
| `billingOverview(businessId, now)`, `changePlan(...)`, `listPlans()`, `businessUsage()`, `downgradeIssues(usage, limits)` | Admin plan tools |
| `venueAnalytics(venueId, days, limits, { now, locale, generalQrLabel, topLimit })`, `analyticsCsv(report)`, `analyticsWindow(days, now)` | Analytics (windows are local days in Africa/Tunis) |
| `notifyOwner({ businessId, type, key, params, url, email?, push? })` (`@/server/billing/notify`) | Owner notification with `growth.notify.<key>` / `<key>Body`; never throws |

Payment hooks (registered in `src/server/payments/hooks.ts`): `boost` → `activatePaidBoost` (status `active`;
if the booked start passed while unpaid, the window starts at payment), cancelled payment → slot released;
`banner` → `activatePaidBanner`; `subscription` → `fulfilSubscriptionPayment` (plan applied, `Business.planId`,
period +1 month, idempotent).

## Dashboard pages

| Route | Permission | What |
|---|---|---|
| `/dashboard/boosts` (`?tab=banners`) | `boost:read` (buy: `boost:purchase` + feature) | Buy flow: 4 placement cards with a phone sketch of where it shows, area (neighborhood / governorate), duration grid with prices, start date, live quote (price, free perk, reach, slots left / cap full + "start on next date"), Konnect pay. List with status, counters, pay / cancel / results. Banners tab: submit dialog (image 3:1, placement, area, target venue or URL, dates, suggested price), list with review status, pay when approved, cancel |
| `/dashboard/boosts/[boostId]` | `boost:read` | KPIs (impressions, clicks, CTR, venue views vs window before), daily line chart, cost per click |
| `/dashboard/billing` | `subscription:read` (manage: `subscription:manage`) | Current plan + status, scheduled change / past due / pending payment notices, renew / resume / cancel; usage bars; plan comparison from the DB with blockers; invoices table |
| `/dashboard/analytics` (`?days=`) | `analytics:read` | Period 7/30/90 (locked over the plan), KPI cards with deltas vs previous period, traffic / orders / busiest hours charts (Recharts), QR scans by table, top viewed / ordered items, sources, CSV export (premium) |

Client helpers: `useGrowthFormat()`, `useStartPayment()`, `deltaPercent()` (`@/components/growth/format`),
`<PaymentReturnNotice invalidate>` (`@/components/growth/payment-return`, handles `?payment=success|failed` after Konnect).

Tests: `apps/web/test/growth.test.ts` (quote, cap + next start + 409, scope check, premium perk monthly, payment activation,
home feed Sponsorisé + ended by mocked time + daily job, results, cancel, banner submit → approve → pay, subscription
upgrade via payment + downgrade blockers + scheduled downgrade + invoices, analytics aggregation on fixed data, plan clamp, CSV gating).
