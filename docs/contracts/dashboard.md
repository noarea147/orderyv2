# Contract — business dashboard UI (`/dashboard`, area `dashboard`)

Pages of spec §6.1–6.5, 6.7, 6.11, 6.12 built on the business API (`docs/contracts/biz_api.md`).
Orders, physical menu, boosts, analytics and billing pages belong to other areas (their links are
already in `src/app/dashboard/nav.ts`). i18n namespace: `dashboard` (new sub-keys `home`, `wizard`,
`ui`, `menuUi`, `hoursUi`, `eventsUi`, `tablesUi`, `reviewsUi`, `staffUi`, `settingsUi`; the older
`dashboard.{onboarding,menuEditor,hours,events,tables,reviews,staff,settings}` keys are reused).

## Pages

| Route | Permission (`can()`) | What |
|---|---|---|
| `/dashboard` | any member | Today's snapshot: open status, orders / pending / revenue today, unreplied reviews, views 7 d, QR scans today, followers, out-of-sync physical menus banner, profile completeness checklist, next best actions, shortcuts. Refreshes every 60 s. No venue → CTA to onboarding |
| `/dashboard/onboarding` (`?new=venue`, `?step=`) | signed in | Wizard: account → business → venue (map pin) → weekly hours → menu (manual / CSV / photo AI when `/biz/ai/status.photoImport`) → logo / cover / photos → preview + publish. Resumable: start step derived on the server from business / checklist |
| `/dashboard/menu` | `menu:availability` | Menu editor. Waiters: availability only. Editors / managers / owners: everything |
| `/dashboard/hours` | `hours:write` | Weekly grid, special dates (+ Tunisian fixed holidays shortcuts), Ramadan hours per year, month / week calendar |
| `/dashboard/events` | `event:write` (+ plan feature `events`) | Upcoming / past tabs, create / edit dialog with recurrence builder, publish & notify, cancel, delete |
| `/dashboard/tables` | `table:read` (edit: `table:write`) | Venue QR, single + bulk create, zones, QR previews, SVG / PDF downloads, copy link, regenerate token, edit, delete |
| `/dashboard/reviews` (`?replied=false`) | `review:reply` | Summary + 12-month trend chart (Recharts), filters, reply / edit / delete reply with templates, report to Ordery |
| `/dashboard/staff` | `staff:read` (manage: `staff:manage`, plan feature `staff`) | Invite by email or phone (WhatsApp share link), change role, remove, pending invites (copy / resend / revoke) |
| `/dashboard/settings` | `venue:settings` | Anchors `#publish`, `#profile`, `#amenities`, `#photos`, `#ordering`, `#display`; danger zone (owner only, `venue:delete`) |

Pages call `dashboardPage()` (`@/server/dashboard/page`) → `{ venueId, businessId, role, venue: BizVenueDto, can(action), feature(feature), planCode }`
and render `<Forbidden />` when the role lacks the page's action.

## API added by this area

| Route | Access | Response |
|---|---|---|
| `GET /api/v1/biz/venues/:venueId/overview` | `venue:read_private` | `DashboardOverview` (`@/server/dashboard/overview`): `{ venue, openStatus, today: { date, orders, pending, active, revenueMillimes, qrScans }, reviews: { unreplied, last7Days, avgRating, reviewCount }, views7d (0 without analytics:read), followers, soldOutItems, tables, upcomingEvents, physical: PhysicalSyncState, checklist, nextActions: { key, href, count?, item? }[], features: { ordering, events }, plan }` |
| `GET /api/v1/biz/venues/:venueId/physical-sync` | `physical_menu:swap_guide` | `PhysicalSyncState = { menusOutOfSync, pricesOutOfSync, layoutChanged, firstOrderId, activeMenus }` (menus paid → delivered) |
| `GET /api/v1/biz/items/:itemId/price-history` | `menu:write` | `{ items: { id, variantId, variantName, oldMillimes, newMillimes, changedAt, changedBy }[] }` newest first (max 50) |

`nextActions[].key` ∈ `publish | pendingOrders | outOfSync | replyReviews | soldOut | checklist | addTables | addEvent`
(labels `dashboard.home.actions.<key>`; `checklist` carries `item` = checklist key). Tests: `apps/web/test/dashboard.test.ts`.

## Reusable components (`src/components/dashboard/*`)

| Component / hook | Use |
|---|---|
| `types.ts` | Wire types of the biz API (`BizVenueDto`, `MenuTreeDto`, `ItemDto`, `HoursDto`, `EventDto`, `TableDto`, `ReviewDto`, `StaffDto`, `ChecklistDto`, …) |
| `hooks.ts` | `dashKeys` (TanStack query keys, venue-scoped), `useDashMutation({ mutationFn, invalidate, success, onMutate, onError })` (toasts + invalidation), `useErrorMessage()`, `useErrorToast()`, `useVenue(id, initial)`, `useAiStatus()` |
| `ImageUpload` | `{ value, onChange, kind, label, hint?, aspect? }` upload via `/uploads`, drop / pick, preview, replace, remove |
| `PhotoGallery` | `{ venueId }` multi-upload, captions, reorder, delete |
| `MapPinPicker` | `{ lat, lng, onChange, focusKey? }` Leaflet / OSM draggable pin + "use my location" + coordinate inputs |
| `VenueProfileFields` + `emptyVenueProfile`, `venueProfileFromDto`, `venueProfilePayload`, `validateVenueProfile` | Venue profile form (name, types, governorate / neighborhood suggestions / city, address, pin, phone, WhatsApp, socials, amenities, FR / AR / EN description) |
| `WeeklyHoursEditor` + `normalizeWeekly`, `weeklyIsValid`, `WEEK_ORDER` | Weekly grid, several ranges per day, after-midnight detection, copy to all days, overlap warning |
| `MenuImport` | `{ venueId, mode: 'csv' \| 'photo', menuId?, allowReplace?, onDone }` CSV / AI photo import with an editable review before commit |
| `QuickMenuBuilder` | Fast section + item entry (wizard) |
| `ToggleChips`, `ConfirmDialog`, `ChecklistCard`, `PageHeader`, `Forbidden` (server), `useOpenStatusText()` | Small building blocks |
