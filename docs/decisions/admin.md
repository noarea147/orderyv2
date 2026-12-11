# Decisions — admin back-office

- **Impersonation = read-only owner view, no session swap.** `/admin/venues/[venueId]` renders server-side, with the admin's own
  session, what the owner sees (profile, menu and prices, hours, staff, orders, reviews, boosts, physical menus, plan & billing).
  No owner session/token is ever minted, so no mutation can happen "as the owner"; admin actions sit in a separate, audited panel.
- **Suspension needs a reason** (422 otherwise). The reason goes to the audit log and to the owner (in-app + email,
  `admin.notify.*`); there is no extra column. Reinstating sets `published`.
- **Ban** = Better Auth `banned` + `banReason`, `banExpires = null`, and every session deleted at once (Better Auth refuses new
  sign-ins; `route()` already treats banned users as guests). Optional "hide all their reviews" for spam accounts. Admins must be
  demoted before being banned / deleted; nobody can ban, demote or delete themselves; the last admin cannot be demoted.
- **Refunds go through `PaymentProvider.refund` (new optional method).** Cash and real Konnect return `manual` (Konnect has no refund
  API: money is returned from the Konnect back-office / counter); the mock returns `refunded`. Either way the `Payment` becomes
  `refunded` and `meta.refund` keeps mode, reason and time.
- **Admin boost cancel** works on live boosts too (unlike the owner's): the window is cut at `now` so the slot frees immediately and
  the results page stays truthful. Cancel keeps the money; "Refund" cancels and refunds.
- **Revenue** on the dashboard = `Payment.status = paid` grouped by purpose (refunded shown separately), monthly buckets in Africa/Tunis.
- **Content codes are fixed.** Governorates, amenities and venue types are enums validated by the shared zod schemas and used in URLs and
  filters, so the admin edits labels / order / visibility only; neighborhoods are fully editable. `getCatalog()` merges DB rows over
  the shared constants (fallback when a table is empty or broken) and is published at `GET /api/v1/catalog`. Deleting a neighborhood
  never touches venues (their neighborhood is free text).
- **Ramadan dates** must span 28–31 days inside the given year; the `approximate` flag is shown to owners.
- **Pricing config** is replaced as a whole (`PUT`) and must list every known size and material — a partial object could silently
  drop a price. Plan limits are sent whole as well. The free plan stays at 0 DT and active.
- Physical orders and templates admin pages are owned by the physical-menu area; the admin nav only links to them.
- **The HTTP endpoints of Better Auth's admin plugin are disabled** (`ADMIN_PLUGIN_PATHS`); the plugin only provides
  the role / ban fields. Every admin action goes through `/api/v1/admin/*` (guards + audit log), and `route()` refuses
  non-GET requests of a session that carries `impersonatedBy`.
- **Who reads the catalog**: the venue form (onboarding, settings) and the `/explore` neighborhood filter through
  `useCatalog()` (`src/lib/use-catalog.ts`, falls back to the shared constants), the typeahead and the `neighborhood`
  filter of `GET /venues` through `getCatalog()`. A type / amenity the admin hides stays visible on venues that have it
  selected. Labels on public pages, the mobile area picker and the SEO listings still use the shared constants.
