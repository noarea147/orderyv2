# Decisions — growth

- Boost and banner state is computed from dates and `now` everywhere (`displayStatus`, public feeds filter
  `startsAt <= now < endsAt`), so "stops after it ends" works with the mocked clock; the daily cron only tidies statuses
  (`active → ended`, unpaid bookings older than 24 h → cancelled) and notifies owners.
- An unpaid boost holds its slot for 30 minutes (`PENDING_HOLD_MS`) so two owners cannot pay for the last slot; the
  cap is re-checked under a Postgres advisory lock per placement + area when booking.
- Boost scope is restricted to the venue's own governorate (a Sousse café cannot buy Tunis placements).
- Premium perk: the free 7-day `featured_home` boost is applied automatically by the quote/create once per local
  calendar month (Africa/Tunis), tracked in `Subscription.freeBoostUsedAt`; a longer boost gets the 7-day price deducted.
- Estimated reach: average daily impressions of past boosts of the same type in the area → same governorate →
  area venue/menu views / 30 → none; shown as a ±25 % range (shared `estimateReach`).
- Banner price is a suggestion (per day × days, governorate multiplier from `banner_pricing`); the admin confirms the
  final price at approval; the owner pays only after approval. `approved` banners are never shown (home feed now
  shows `active` only).
- Plan changes: upgrades are paid now with a prorated credit for unused days of the current paid plan and start a
  new monthly period; downgrades / cancellations are scheduled at the period end (`Subscription.pendingPlanCode`,
  additive migration) and are refused (402 `PLAN_LIMIT` with the list of issues) when usage exceeds the target.
  Switching off ordering on downgrade keeps all data. Past-due subscriptions get a 7-day grace period.
- Analytics windows are local days (today included) and the previous window is the same span shifted back, up to the
  same time of day, so mid-day deltas are fair. Periods are clamped server-side to the plan `analyticsDays`.
- Invoices list all non-order payments of the business with a `TWL-yyyymm-XXXXXX` number; no PDF invoices in v1.
- Client components import server DTO types with `import type` only (erased at build) to avoid duplicated wire types.
