# Decisions — business API (`biz_api`)

- **Flat ids for nested resources** (`/biz/items/:id`, `/biz/sections/:id`, `/biz/tables/:id`…): the venue is
  resolved from the entity (`requireAccessTo(kind, id, action)`), so a single ownership check covers every
  route and ids from another venue give 404, never 403.
- **One business per owner.** `POST /biz/businesses` returns 409 the second time; the owner adds venues to it.
  A new business starts on the free plan with an active free `Subscription` (period end +10 years).
- **A new venue gets an empty default menu "Menu"** so the editor and the CSV / AI import always have a target
  (it is the single menu the free plan allows).
- **Slugs never change after creation** (printed QR codes and SEO links stay valid). Collisions add the
  neighborhood (`cafe-x-la-marsa`) before a number; Arabic names are transliterated with Tunisian/French
  conventions (ش → ch, و → ou) instead of producing `venue`.
- **Publish checklist**: required = profile, phone/WhatsApp, weekly hours, ≥ 1 priced item, cover photo;
  recommended = logo, ≥ 3 photos, French description ≥ 20 chars, amenities. Publishing an incomplete venue is
  a 409 with `details.missing` so the UI can link to the right page.
- **Every price write goes through `recordPriceChanges()`** (PriceChange rows, unchanged prices skipped) which
  calls `markPhysicalMenusOutOfSync()`. That function recomputes all tracked physical menus of the venue rather
  than only the touched slots: a venue has a handful of them, and full recomputation also catches layout
  changes (items added to a printed section, deleted, renamed, variants added/removed).
- **"Layout changed" only counts items created after the order** in an included section: the owner may have
  deselected older items when ordering, so they must not trigger a reprint warning.
- **Rename detection compares the slot's French label** with `physicalSlotLabel(item, variant)`; the
  physical-menu area must build labels with the same helper.
- **Price level** is re-derived after every menu write; an item with variants counts with its cheapest variant
  (the price customers see first). The owner override wins when set.
- **Inline price edit, item PATCH, variant PATCH, bulk and import all share one transaction each**, so the
  PriceChange log, the item price and the physical-menu caches can never disagree.
- **Bulk price**: a separate `/preview` route plus `preview: true` on the apply route (same schema); rows list
  items and, by default, their variants; rounding to 100/500 millimes uses the shared helper.
- **Availability reset at midnight only resets items marked sold out before today's local midnight**
  (Africa/Tunis). A late or repeated cron run therefore never undoes a sold-out set today — the job is idempotent.
  The time is `MenuItem.soldOutAt` (not `updatedAt`, which any edit bumps).
- **One cron endpoint** `/api/cron/daily` (Bearer `CRON_SECRET`, the Vercel Cron convention) runs the
  availability reset and the event archiving; without a secret it only runs outside production.
- **Past events are archived** when `isEventPast()` says so (recurring events without COUNT/UNTIL never end);
  drafts are left alone so owners do not lose work.
- **Followers are notified once per event**: `notifiedAt` is claimed with a conditional `updateMany`, and only
  when the venue is published and the event not over. Publishing an event on a draft venue does not notify.
- **Tables do not require the ordering feature**: table QR codes are useful for the menu alone (free plan);
  ordering is enforced when orders are placed. Labels are unique per venue (case-insensitive in bulk), max 300
  tables. Deleting a table with orders in progress is refused.
- **QR sheet PDF**: the general venue QR is the first card by default; the venue logo (WebP) is converted to PNG
  for the PDF renderer; the small "Ordery" mark is printed on plans without `noBranding`.
- **Owner replies are checked with the profanity filter** (422 `PROFANITY`); the reviewer is notified on the first
  reply only, not on edits. Venue reports are `ReviewReport.byVenue = true` and never hide a review by
  themselves — moderators decide.
- **Staff invitations**: 7-day token links; a new invitation to the same email/phone revokes the previous one and
  does not take a second seat. Phone invitations are not sent by SMS in v1: the API returns the link and the
  dashboard offers to share it (WhatsApp is how Tunisian teams communicate). People who already have an account
  also get an in-app notification.
- **CSV format**: `;` separated with a UTF-8 BOM in the template, because Excel in French opens `,` CSVs in one
  column and drops Arabic without the BOM; the parser auto-detects `,` or `;`. Prices are dinars (`4,500`,
  `4.5`, `12 DT`); values above 1000 DT are rejected as "probably millimes typed as dinars". Duplicate items need a
  `variant` value. Re-importing an updated price list (`append`) updates items in place by French name and logs
  the price changes — owners can maintain prices in a spreadsheet.
- **AI (optional)**: `@anthropic-ai/sdk`, model `ANTHROPIC_MODEL` or `claude-opus-5-5`, structured outputs with a
  JSON schema (no free-text parsing) validated again with zod, server-side refusal fallbacks
  (`server-side-fallback-2026-07-01`, `fallbacks: "default"`), streaming for the long photo extraction. Photos that
  are HEIC or > 4.5 MB are converted to JPEG first. Routes answer 404 `ai_disabled` without a key and
  `GET /biz/ai/status` lets the UI hide the buttons. `translate-menu` fills only missing ar/en by default.
- **Test isolation**: business-API tests create their own owner / business / venue (`newOwner`) instead of
  mutating the demo venues other test files rely on; jobs run at the seed's reference time.
- **Option group names are translatable**: `ItemOption.groupAr` / `groupEn` (nullable; the French `group` stays the
  grouping key and the order snapshot). They are shared by every option of the group: the item sheet copies the
  group's names onto new options, the translation tab edits them for the whole group, and auto-translate fills
  missing group, variant and option names. Clients show `optionGroupName(option, locale)` (`@ordery/shared`).
