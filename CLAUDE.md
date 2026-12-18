# Ordery — Full App Specification (for Claude Code)
 
> Working name: **Ordery** (طاولة, "table"). Keep the name in one config constant (`APP_NAME`) so it can be changed later.
>
> **Instruction to Claude Code:** Build the complete system in this document in one pass. Follow the build order in §14, and do not stop at a scaffold. Every feature in §5–§9 must work end to end against a real database with seed data. When a detail is not specified, choose the simplest sensible option, write it in `DECISIONS.md`, and keep going. At the end, run every check in §15 and fix what fails.
 
---
 
## 1. Product summary
 
Ordery is a platform for **cafés and restaurants in Tunisia**. It has four parts:
 
1. **Business dashboard (web):** venues manage their digital menu, prices, opening hours/calendar, events, photos, tables, orders and reviews. They can also buy **boosts/ads** to rank higher in the customer app.
2. **Customer app (mobile, iOS + Android):** people discover nice cafés and restaurants nearby. They can see menus with prices, reviews, events and opening hours, scan a table QR code, and place an order.
3. **Physical menu shop:** businesses order a **printed physical menu** (wall board, table stand or sticker) generated from their digital menu. **Prices on the physical menu use swappable digit tiles**, so the owner can change a price by hand without reprinting. Each physical menu carries a QR code that opens the digital menu.
4. **Public web + admin:** a public SEO web page for each venue and a QR web menu (works with no app). There is also an admin back-office to run the platform: moderation, physical-order fulfilment and boosts.
 
**The key differentiator:** the physical menu with swappable price digits, plus the **"Swap Guide"**. When a price changes in the dashboard, the system tells the owner exactly which digit tiles to swap on which slot of their physical menu.
 
Market: Tunisia. Languages: **French (default), Arabic (RTL) and English**. Currency: **TND**.
 
---
 
## 2. Tech stack (mandatory)
 
TypeScript monorepo, **pnpm workspaces + Turborepo**.
 
```
/apps
  /web        Next.js 15 (App Router) — public site, QR web menu, business dashboard, admin, REST API (route handlers)
  /mobile     Expo (React Native, latest SDK, expo-router) — customer app
/packages
  /db         Prisma schema, migrations, seed
  /shared     zod schemas, types, money/time utils, i18n strings, constants
  /ui         shared web UI components (shadcn/ui + Tailwind)
  /pdf        physical menu PDF generator
```
 
- **DB:** PostgreSQL 16 + Prisma. Use PostGIS only if it is simple; otherwise use lat/lng columns and a Haversine query in raw SQL.
- **Auth:** Better Auth (email + password, Google OAuth, and phone OTP stub with a dev provider that logs the code to the console). Sessions are cookie-based on web and token-based for mobile (bearer token in SecureStore).
- **Validation:** zod in `packages/shared`, used by both the API and the clients.
- **API:** REST under `/api/v1/*` in Next.js route handlers, with an OpenAPI spec generated from the zod schemas (`zod-to-openapi`) and served at `/api/v1/openapi.json`. The mobile app uses a typed client generated from it, or written by hand on top of shared zod types.
- **Realtime:** Server-Sent Events for the order board and order status. Fallback is 5 s polling.
- **Files/images:** S3-compatible storage (Cloudflare R2 / MinIO in dev via docker-compose). Images are resized on upload with `sharp` to 3 sizes (thumb 200, card 600, full 1400) in WebP.
- **Maps:** OpenStreetMap. Use Leaflet on web and `react-native-maps` on mobile (default provider). No paid map API.
- **Payments:** a `PaymentProvider` interface with two implementations: `CashProvider` (pay at the counter) and `KonnectProvider` (Tunisian gateway, sandbox; uses env keys and can be mocked in dev). Use the same interface for boost purchases, subscriptions and physical menu orders.
- **PDF:** `@react-pdf/renderer` for print-ready physical menus (vector, A3/A4/A5 and custom sizes, 3 mm bleed, crop marks).
- **QR:** `qrcode` lib, output as SVG.
- **Email:** Resend or SMTP through an interface. In dev, log to the console and to the `/dev/mailbox` page.
- **Push notifications:** Expo Push.
- **i18n:** `next-intl` on web and `i18next` on mobile. All strings live in `packages/shared/i18n/{fr,ar,en}.json`. Arabic must flip layout to RTL.
- **Testing:** Vitest for unit/integration, Playwright for web e2e, plus a Jest + React Native Testing Library smoke test on mobile.
- **Infra:** `docker-compose.yml` with Postgres, MinIO and Mailpit. Include a `.env.example` and a one-command dev start (`pnpm dev`).
 
---
 
## 3. Domain rules (important)
 
- **Money:** the TND has **3 decimals (millimes)**. Store all money as an **integer in millimes** (`4500` = 4,500 DT). Never use floats. Display it as `4,500 DT` in FR/EN and `4,500 د.ت` in AR. Put the helpers (`formatTND`, `parseTND`) in `packages/shared`.
- **Time zone:** `Africa/Tunis` for all opening-hours logic. Store timestamps in UTC.
- **Geography:** venues have a governorate (24 Tunisian governorates as an enum/seed), a city/delegation, a neighborhood (free text plus a suggestion list, e.g. Lac 1, Lac 2, La Marsa, Ennasr, Menzah, Manouba, Sousse Khezama…) and lat/lng.
- **Phone:** Tunisian format `+216 XX XXX XXX`, validated with a zod schema.
- **Venue types:** café, coffee shop, salon de thé, restaurant, fast-food, pâtisserie, lounge, rooftop, brunch spot. A venue can have several types.
- **Amenities (filters):** Wi-Fi, terrace, air conditioning, family-friendly, work-friendly (outlets/quiet), non-smoking area, smoking area, parking, sea view, live football/TV screens, card payment accepted, delivery, takeaway, wheelchair access, prayer room nearby (optional).
- **Price level:** derived automatically from the median item price per section (1–4 "DT" symbols). The owner can override it.
 
---
 
## 4. Roles & permissions
 
| Role | Can |
|---|---|
| **Guest** | Browse venues, menus, reviews and events; scan a QR code and view the menu |
| **Customer** | Everything a guest can, plus: favorites, write/edit own reviews, place orders, follow venues, get notifications |
| **Business owner** | Manage their business and all its venues, staff, plans, boosts and physical menu orders |
| **Staff** (per venue) | Sub-roles `manager` (everything except billing and deleting the venue), `waiter` (order board, mark items unavailable), `editor` (menu and events only) |
| **Admin** | Everything: moderation, venue verification, physical-order fulfilment, boost approval, plans, users, analytics |
 
Enforce RBAC in one middleware/helper (`can(user, action, resource)`) with unit tests for each role.
 
---
 
## 5. Data model (Prisma — at minimum)
 
- `User` (id, name, email, phone, avatar, locale, role[customer|admin], createdAt)
- `Business` (id, ownerId, legalName, displayName, taxId optional, phone, email, planId, verified)
- `Venue` (id, businessId, slug unique, name, types[], description (translations), governorate, city, neighborhood, address, lat, lng, phone, whatsapp, instagram, facebook, coverImage, logo, amenities[], priceLevel, priceLevelOverride, status[draft|published|suspended], verified, avgRating, reviewCount, createdAt)
- `VenueStaff` (venueId, userId, role[manager|waiter|editor])
- `Photo` (venueId, url variants, caption, order)
- `OpeningHours` (venueId, weekday 0–6, opens, closes, closesNextDay bool). Multiple ranges per day are allowed.
- `SpecialHours` (venueId, date, closed bool, opens, closes, note). Used for holidays and Ramadan.
- `RamadanSchedule` (venueId, year, opens, closes, note). Optional; when it is set, it overrides normal hours during Ramadan dates. Admin seeds the Ramadan dates each year.
- `Menu` (venueId, name, isDefault, activeFrom/To time window, e.g. "Breakfast 7–11")
- `MenuSection` (menuId, name translations, order)
- `MenuItem` (sectionId, name translations, description translations, priceMillimes, photo, tags[vegetarian|spicy|new|popular|homemade], allergens[], available bool, order)
- `ItemVariant` (itemId, name e.g. "Small/Large", priceMillimes)
- `ItemOption` (itemId, group e.g. "Milk", name e.g. "Oat milk", extraMillimes, max selectable)
- `PriceChange` (itemId or variantId, oldMillimes, newMillimes, changedBy, changedAt). Every price change is logged.
- `Table` (venueId, label e.g. "T12", zone e.g. "Terrasse", qrToken unique)
- `Event` (venueId, title, description, coverImage, startsAt, endsAt, recurrence rule optional (RRULE), category[live music|football match|DJ|quiz|workshop|special menu|other], price optional, bookingUrl optional, status)
- `Review` (venueId, userId, rating 1–5, sub-ratings optional: food/service/ambiance/value, text, photos[], visitDate, status[visible|hidden|flagged], createdAt). One review per user per venue; users can edit theirs.
- `ReviewReply` (reviewId, authorUserId, text)
- `ReviewReport` (reviewId, reporterId, reason)
- `Favorite` (userId, venueId)
- `Follow` (userId, venueId). Followers get notified about new events and promos.
- `Order` (id, venueId, tableId nullable, userId nullable, type[dine_in|pickup], status[pending|accepted|preparing|ready|served|cancelled|rejected], note, totalMillimes, paymentMethod[cash|konnect], paymentStatus, createdAt)
- `OrderItem` (orderId, itemId, variantId, options snapshot JSON, nameSnapshot, unitMillimes, qty)
- `Plan` (code[free|pro|premium], priceMillimesMonthly, limits JSON)
- `Subscription` (businessId, planId, status, currentPeriodEnd)
- `Boost` (venueId, type[featured_home|top_search|map_pin|event_highlight], area scope (governorate/neighborhood), startsAt, endsAt, priceMillimes, status[pending_payment|active|ended|cancelled], impressions, clicks)
- `Banner` (sponsored banner ad: venueId nullable for admin promos, image, targetUrl/venueId, placement[home_top|search_inline], scope area, dates, status, impressions, clicks)
- `PhysicalMenuTemplate` (code, name, format[wall_board|table_stand|sticker|tent_card], sizes[], material options, basePriceMillimes, preview image, layout config JSON)
- `PhysicalMenuOrder` (id, venueId, templateId, size, material, colorTheme, quantity, sectionsIncluded[], itemsIncluded[], language(s), digitSlots JSON, digitKit JSON, pdfUrl, proofApprovedAt, priceMillimes, shippingAddress, status[draft|proof_ready|approved|paid|in_production|shipped|delivered|cancelled], trackingNote)
- `PhysicalMenuSlot` (physicalMenuOrderId, itemId/variantId, slotIndex, printedMillimes, currentTiles string). This is the source of truth for the Swap Guide.
- `Payment` (id, provider, purpose[order|boost|subscription|physical_menu|banner], refId, amountMillimes, status, providerRef, raw JSON)
- `Notification` (userId, type, payload, readAt)
- `AnalyticsEvent` (venueId, type[venue_view|menu_view|qr_scan|item_view|call_click|directions_click|whatsapp_click|boost_impression|boost_click|order_placed], source[app|web|qr], tableId nullable, meta, createdAt). Write-only and batched.
- `AuditLog` (actor, action, entity, entityId, diff, createdAt) for admin and owner actions.
 
Add indexes for: venue slug, (governorate, neighborhood), lat/lng, published status, menu items by section, orders by venue+status+createdAt, and events by startsAt.
 
---
 
## 6. Business dashboard (web, `/dashboard`)
 
### 6.1 Onboarding wizard
1. Create an account (owner).
2. Business info.
3. First venue: name, types, address with a **map pin picker**, phone, WhatsApp, socials, amenities.
4. Opening hours: a weekly grid with "copy to all days" and "closes after midnight".
5. Menu: three ways to start.
   - Manual editor.
   - **Import from a photo** (optional AI: if `ANTHROPIC_API_KEY` is set, send the menu photo to the Claude API with vision and return structured sections, items and prices for the owner to review. If the key is not set, hide the option).
   - Import CSV (with a template to download).
6. Upload logo, cover and photos.
7. Preview, then publish. Show a checklist of what is still missing.
 
### 6.2 Menu editor
- Sections and items with drag-and-drop ordering.
- Inline price editing with a TND input mask (`4,500`).
- Variants and options; photo per item; tags and allergens.
- A **translation tab** with FR/AR/EN fields side by side and an optional "auto-translate" button (Claude API if the key is set).
- An **availability toggle** (sold out today), with a "reset all at midnight" option.
- **Bulk price update:** select items, then apply +X% or +X DT and round to the nearest 100/500 millimes. Show a preview before saving.
- Multiple menus with time windows (Breakfast/Lunch/Dinner).
- Every price change creates a `PriceChange` row and flags any affected physical menus as **"out of sync"** (see §8.4).
 
### 6.3 Calendar & hours
- Weekly hours, special dates (holidays, exceptional closures) and Ramadan hours.
- **Calendar view** (month/week) showing special hours plus events.
- "Open now / closes at / opens at" logic lives in `packages/shared` and is unit-tested, including the past-midnight and Ramadan cases.
 
### 6.4 Events
- CRUD with cover image, date/time, recurrence (weekly football night, etc.), category and price.
- Publishing an event notifies followers by push.
- Past events are archived automatically.
 
### 6.5 Tables & QR codes
- Create tables (single or bulk, e.g. T1–T30) with zones.
- Each table has a unique `qrToken`. The QR URL is `https://<domain>/q/<qrToken>`, which opens the QR web menu for that venue and table, or the app via a universal/deep link if it is installed.
- Download all QR codes as a print-ready PDF (A4 grid with table labels and venue branding) or as individual SVGs.
- There is also a general venue QR code with no table.
 
### 6.6 Orders (order board)
- Realtime board with columns: Pending → Accepted → Preparing → Ready → Served. Use big touch-friendly cards (tablet use) that show table/pickup, items, options, notes and time elapsed.
- Play a sound and show a browser notification on a new order.
- Accept/reject (with a reason) and per-item "unavailable".
- Toggles: "Accept orders" on/off globally, and per mode (dine-in, pickup).
- Order history with filters and a CSV export.
 
### 6.7 Reviews
- List with filters (rating, replied/unreplied).
- Reply publicly (one reply per review; editable).
- Report a review to the admin.
- Rating summary and trend chart.
 
### 6.8 Analytics
- KPIs by period (7/30/90 days): venue views, menu views, QR scans (by table), calls, directions clicks, orders and revenue from orders, average rating, followers, boost impressions/clicks and CTR.
- Top viewed items and top ordered items.
- Charts with a simple chart lib (Recharts).
 
### 6.9 Boost & ads (monetization)
- **Boost types:**
  - `featured_home`: a slot in the "Featured near you" carousel.
  - `top_search`: pinned to the top of search results for its area and category.
  - `map_pin`: a highlighted pin on the map.
  - `event_highlight`: the event is featured in "This week" on home.
- The owner picks a type, an area scope (neighborhood or governorate) and a duration (3/7/14/30 days). Show the price and the estimated reach (based on past impressions in that area), then pay.
- **Rules:** a cap on the number of active boosts per placement per area (e.g. max 5 featured per neighborhood). If the cap is full, show the next available start date. Boosted items are always labelled **"Sponsorisé"**.
- Sponsored banner campaigns (image + target): the owner submits and the admin approves.
- A results page per boost with impressions, clicks, CTR and resulting venue views.
 
### 6.10 Plans & billing
- `free`: 1 venue, 1 menu, 60 items, basic analytics (7 days), no ordering, Ordery branding on the QR menu.
- `pro`: 3 venues, unlimited menus and items, ordering, 90-day analytics, events, staff accounts, no branding, priority listing tiebreak.
- `premium`: unlimited venues, everything in pro, 1 free `featured_home` boost (7 days) per month, CSV exports, and a discount on physical menus.
- Limits are enforced server-side through a single `assertPlanLimit()` helper.
- Prices are in seed/admin config (e.g. pro 39 DT/month, premium 89 DT/month), never hardcoded in the UI.
 
### 6.11 Staff
- Invite by email or phone with a role; they accept through a link. The owner can remove staff.
 
### 6.12 Settings
- Venue profile, amenities, socials, ordering settings (tax/service note, min order, pickup prep time), languages shown, and theme color for the QR menu.
 
---
 
## 7. Customer mobile app (Expo, `apps/mobile`)
 
### 7.1 Navigation (bottom tabs)
**Home · Map · Scan · Favorites · Profile**
 
### 7.2 Screens
- **Onboarding:** language choice (FR/AR/EN), location permission (explain why) and skippable login.
- **Home:**
  - Location header (current area, tap to change).
  - Search bar.
  - Quick category chips (Café, Brunch, Restaurant, Pâtisserie, Rooftop, Work-friendly).
  - **Sponsored banner** (if any for the area).
  - **"Featured near you"** (boosted, labelled Sponsorisé).
  - **"Open now near you"** and **"Events this week"**.
  - "Top rated in <neighborhood>" and "New on Ordery".
- **Search & filters:**
  - Text search on venue names, item names (e.g. "matcha", "ojja") and neighborhoods.
  - Filters: open now, distance, price level, rating ≥, types and amenities.
  - Sort: recommended (default), distance, rating, price.
  - **Recommended ranking** = relevance + distance decay + rating (Bayesian average) + recency of menu update, with `top_search` boosts pinned on top (max 2, labelled).
  - Results can be viewed as a list or on the map.
- **Map:** venue pins with clustering and highlighted boosted pins. Tapping a pin shows a bottom sheet preview; "Search this area" button.
- **Venue page:**
  - Cover/photos carousel, name, types, rating, price level, open status ("Open · closes 01:00"), distance.
  - Action buttons: Call, WhatsApp, Directions (opens Google Maps/Waze/Apple Maps), Share, Favorite, Follow.
  - Tabs: **Menu** (sections, item cards with photo, price and tags, search within the menu, sold-out greyed), **Info** (hours with today highlighted, special hours, amenities, address and mini map), **Events**, **Reviews** (summary, distribution bars, sort by recent/helpful, photo reviews, owner replies) and **Photos**.
  - "Menu last updated X days ago" is a trust signal.
- **Item detail:** photo, description, variants/options picker and "Add to order" (only if the venue accepts orders and the user is at the venue via QR, or pickup is enabled).
- **Scan:** a camera QR scanner. A Ordery QR opens the venue with its table context, and a banner reads "You are at T12 — Terrasse".
- **Cart & checkout:** items, options and notes, plus dine-in (table pre-filled from QR) or pickup (pickup time). Pay with **cash at counter** or **Konnect** (card/e-wallet). Place the order.
- **Order tracking:** live status (SSE/poll), with a push notification when it is "Ready". Order history is in the profile.
- **Write review:** stars, optional sub-ratings, text and up to 5 photos. Requires login. One per venue (editable). Basic profanity filter (FR/AR/EN/Derja word list in shared).
- **Event page:** details, add to calendar (expo-calendar), share and the venue link.
- **Favorites:** saved venues and followed venues.
- **Profile:** account, language, notification settings, my reviews, my orders, "Own a café? List it on Ordery" (opens the web onboarding) and logout/delete account.
- **Notifications:** inbox for order updates, new events from followed venues and replies to my reviews.
 
### 7.3 Mobile requirements
- Full RTL support when Arabic is selected (use `I18nManager`, with a reload prompt).
- Offline: cache the last-viewed venues and menus (React Query persistence + MMKV/AsyncStorage).
- Deep links: `ordery://venue/<slug>`, `ordery://q/<qrToken>` and https universal links for `/v/<slug>` and `/q/<token>`.
- Skeleton loaders, pull-to-refresh, image caching (expo-image) and accessible tap targets.
- Analytics events are batched to `/api/v1/analytics`.
 
---
 
## 8. Physical menu shop (key feature)
 
### 8.1 Concept
A business orders a printed menu built from its digital menu. The menu lists item names and descriptions; instead of printed numbers, **every price is a slot that holds removable digit tiles** (magnetic or slide-in tiles, physically made by the print partner). The digital menu stays the source of truth, and the physical menu can be updated by hand by swapping tiles.
 
### 8.2 Price slot format
- Each slot shows a price as `DD,MMM` (e.g. `12,500`) or, if the venue chooses the "short" format, `DD,M` (e.g. `4,5` meaning 4,500 DT). The venue picks the format once per physical menu.
- The slot width is fixed by the max digits for that menu: dinars 1–2 digits (3 if any price ≥ 100 DT), plus a fixed comma, plus millimes digits.
- Show a leading blank tile when a number has fewer digits than the slot.
- The "DT" suffix is printed (not a tile).
 
### 8.3 Order flow (dashboard → `/dashboard/physical-menu`)
1. Choose a **template**: wall board (A2/A1/custom), table stand (A5), tent card or sticker. Show a visual preview of each.
2. Choose the **content**: which menu/sections/items (default all, with a limit based on the template's capacity; show a "fits / too many items" indicator), the language (FR, AR, bilingual FR+AR) and the price format.
3. Choose the **style**: color theme (from the venue's theme color), logo placement and font pair (3 options that support Arabic, e.g. Cairo / Tajawal + Inter).
4. Choose the **material and quantity**: e.g. PVC/forex board, laminated card, acrylic. The price is computed server-side from template + size + material + quantity + plan discount.
5. Read the **digit kit summary**. It is computed automatically: the count of each tile 0–9 plus blanks needed to show all current prices, plus a **spare kit** (default +3 of each digit, configurable). Example: "You need 14× '5', 9× '0'… plus spares".
6. **Proof:** generate the **print-ready PDF** with the slots drawn as empty tile frames (a dashed outline the size of one tile) and a separate **tile sheet PDF** (all digit tiles at the correct size for cutting, with crop marks). Show the proof in the browser, and require the owner to click "Approve proof".
7. Enter the shipping address (governorate, city, address, phone) and pay (Konnect or cash on delivery).
8. Track the status: paid → in production → shipped → delivered. Email and in-app notifications at each step.
 
### 8.4 Swap Guide (sync between digital and physical)
- When a price changes for an item on an active physical menu, the menu is marked **"Out of sync (n prices)"** in the dashboard.
- **Swap Guide page:** a list of slots, each showing item name → old tiles → new tiles, with the tiles to remove and add highlighted (e.g. `4,500 → 5,000`: swap tile 1 "4"→"5" and tile 3 "5"→"0"). Show a running count of tiles needed vs the spare kit left. If spares run out, offer "Order a refill kit" (a small physical order of digit tiles).
- The owner clicks **"I updated the physical menu"** to mark slots as synced (this updates `PhysicalMenuSlot.currentTiles`).
- A printable one-page Swap Guide PDF is available for the staff.
- If items are added or removed (not just prices), the menu shows "Layout changed — reorder or print an add-on sticker".
 
### 8.5 Physical menu QR
- Every physical menu prints the venue QR code (or table QR codes for table stands, one per table, numbered) and the text "Scan for photos, live prices & ordering".
 
### 8.6 Admin fulfilment
- Admin queue of physical orders with: download the print PDF and tile sheet PDF, change the status, add a tracking note and see payment status.
- Partner export: a ZIP of the PDFs plus a JSON spec (sizes, material, quantity, tile counts) for the print partner.
 
---
 
## 9. Public web (`apps/web`, public routes)
 
- `/` landing: two audiences, "Find your café" (app download links + web search) and "For businesses" (features, pricing, physical menu showcase, CTA to sign up).
- `/explore`: web search with the same filters as the app, plus a map.
- `/v/<slug>`: public venue page, **server-rendered for SEO** (title/meta in the locale, `Restaurant`/`CafeOrCoffeeShop` JSON-LD with `openingHoursSpecification`, `aggregateRating` and `menu`), plus Open Graph images.
- SEO listing pages: `/<locale>/<type>/<governorate>/<neighborhood>`, e.g. `/fr/cafe/tunis/la-marsa`. Include a sitemap.xml and robots.txt.
- `/q/<qrToken>`: the **QR web menu**, mobile-first and fast (target LCP < 2 s on 4G). It shows the menu with the table context, lets the visitor order as a guest (name + phone) if ordering is enabled, has a language switcher and a dismissible "Get the app" banner. Free-plan venues show "Powered by Ordery".
- `/business/pricing`: plans and the physical menu price list.
- Legal: terms, privacy (Tunisian data protection law — INPDP — mention) and a sponsored-content policy.
 
---
 
## 10. Admin back-office (`/admin`)
 
- Dashboard: counts of venues, users, orders, active boosts and physical orders by status, and revenue by purpose.
- **Venues:** list, search, verify (verified badge), suspend, edit and impersonate the owner view (read-only).
- **Moderation:** reported reviews, hide/restore, ban users. Auto-flag reviews with profanity or with more than 3 reviews from one account in 10 minutes.
- **Boosts & banners:** approve banners, see the active boosts per area and cap, and refund/cancel.
- **Physical menu orders:** the fulfilment queue (§8.6) and template management (CRUD, layout config, prices).
- **Plans & pricing config:** prices, limits, boost prices per type and duration, spare kit size and material prices.
- **Content:** governorates/neighborhoods list, amenities list, venue types and Ramadan dates per year.
- **Users:** search, roles and a GDPR-style export/delete.
- **Audit log** viewer.
 
---
 
## 11. API (summary — implement all)
 
Base: `/api/v1`. JSON. Error format `{ error: { code, message, details? } }`. Paginate with a cursor.
 
- Auth: `/auth/*` (Better Auth handlers) and `/me`.
- Public: `GET /venues` (query: lat, lng, radius, q, types, amenities, openNow, priceLevel, minRating, sort, cursor), `GET /venues/:slug`, `GET /venues/:slug/menu`, `GET /venues/:slug/reviews`, `GET /venues/:slug/events`, `GET /events` (nearby, this week), `GET /home` (aggregated home feed by location), `GET /q/:qrToken` and `POST /analytics` (batch).
- Customer: favorites, follows, reviews (CRUD own), `POST /orders`, `GET /orders/:id`, `GET /orders/:id/stream` (SSE), notifications and push token registration.
- Business: `/biz/venues/*` (CRUD), menu/sections/items/variants/options (CRUD + reorder + bulk price), hours/special hours, events, tables (+ QR PDF), orders (board, stream, status updates), reviews (reply, report), analytics, staff, boosts (quote, create, results), banners, subscription, physical-menu (templates, quote, create, proof PDFs, approve, pay, swap guide, mark synced, refill kit) and import (CSV, photo AI).
- Payments: `POST /payments/:id/init` and `POST /payments/konnect/webhook` (verify signature).
- Admin: `/admin/*` for everything in §10.
- Rate limiting on auth, reviews, orders and analytics (in-memory in dev; a Postgres-backed or Upstash adapter in prod behind an interface).
 
---
 
## 12. Non-functional requirements
 
- **Security:**
  - zod validation on every input and RBAC on every route.
  - Ownership checks (a business can only touch its own venues).
  - CSRF protection for cookie sessions.
  - Image upload type/size limits (≤ 8 MB, jpg/png/webp/heic converted to webp).
  - QR tokens are random 22-char URL-safe strings, never sequential.
- **Performance:** API p95 < 300 ms on seed data. QR web menu SSR with caching (revalidate on menu change through a tag). Images always served in responsive sizes.
- **Accessibility:** WCAG AA contrast, labels and keyboard navigation in the dashboard.
- **Observability:** structured logs (pino), a request ID and a `/api/health` endpoint.
- **Privacy:** location is used only on the client and sent as coarse coordinates for queries, never stored per user. Account deletion removes personal data and anonymizes reviews ("Deleted user").
- **Code quality:** strict TypeScript, ESLint + Prettier, no `any` in shared packages and a clear folder structure. README for each app.
 
---
 
## 13. Seed data (must exist after `pnpm db:seed`)
 
- 1 admin (`admin@ordery.local` / `Admin1234!`), 3 business owners, 5 customers and staff examples. Print all credentials in the README.
- **30 venues** spread across Tunis (Lac 1, Lac 2, La Marsa, Sidi Bou Said, Ennasr, Menzah, Centre-ville), Ariana, Manouba and Sousse, with realistic fictional names, coordinates, hours (some past midnight), amenities and photos (placeholder images generated locally or picsum-style URLs).
- Each venue has a realistic Tunisian menu (FR + AR names), e.g. express 1,800–3,500 DT, capucin, direct, citronnade, thé à la menthe/aux pignons, jus d'orange, ojja, lablabi, chapati, makloub, kafteji, brik, couscous, pizza, crêpes, bambalouni, gâteaux, brunch plates, with variants and options.
- Events (football nights, live music), 150 reviews with replies, past orders, 4 active boosts, 1 banner, physical menu templates (4), and 2 physical menu orders in different statuses (one "out of sync" with 3 price changes so the Swap Guide demo works).
- Ramadan dates for the current and next year (admin-editable; mark them as approximate).
 
---
 
## 14. Build order (follow it)
 
1. Monorepo scaffold, docker-compose, env, CI script (`pnpm lint && pnpm typecheck && pnpm test`).
2. `packages/shared`: money, time/opening-hours logic, zod schemas, i18n, plus unit tests.
3. `packages/db`: Prisma schema, migrations and seed.
4. Auth and RBAC with tests.
5. Public API (venues, menu, search with ranking, home feed, events, reviews).
6. Business dashboard: onboarding, menu editor, hours/calendar, events, tables/QR, settings.
7. Public web pages, QR web menu and SEO.
8. Ordering: API, order board (SSE), QR web ordering, payments (cash + Konnect mock).
9. Customer mobile app, all screens in §7.
10. Reviews, moderation and notifications (email + push).
11. Boosts, banners, plans and limits.
12. Physical menu: templates, PDF generator (menu + tile sheet), digit kit calculator, order flow, Swap Guide, admin fulfilment.
13. Analytics (events + dashboard charts).
14. Admin back-office.
15. AI import/translate (optional, behind env keys).
16. Polish: RTL check, empty states, error states, loading states. Write `README.md` and `DECISIONS.md`.
 
---
 
## 15. Acceptance criteria (verify all before finishing)
 
- [ ] `docker compose up -d && pnpm i && pnpm db:migrate && pnpm db:seed && pnpm dev` starts web on :3000 and Expo, with no manual steps.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` all pass. The Playwright e2e suite passes.
- [ ] Unit tests cover: `formatTND`/`parseTND`, `isOpenNow` (normal, past midnight, special day closed, Ramadan), the ranking function, plan limits, boost cap, **digit kit calculator** and **Swap Guide diff** (e.g. `4,500→5,000`, `12,000→9,500` with a leading blank, `9,500→10,000` overflowing the slot → error "slot too small, reprint needed").
- [ ] E2E: an owner signs up, creates a venue, adds a menu, publishes, and the venue appears in `/explore` and at `/v/<slug>`.
- [ ] E2E: a guest opens `/q/<token>`, sees the table banner, orders 2 items with options and pays cash. The order appears live on the board; staff move it to Ready and the guest page updates.
- [ ] E2E: a customer writes a review and the owner replies; it is visible on the public page.
- [ ] E2E: the owner buys a 7-day `featured_home` boost (Konnect mock). It shows with a "Sponsorisé" label on the home feed for that area and stops after it ends (time can be mocked).
- [ ] E2E: the owner orders a physical wall menu. The proof PDF and tile sheet PDF are generated and downloadable. The owner approves, pays, and the admin moves it to shipped. When an item price changes, the menu shows "Out of sync", the Swap Guide lists the correct tile swaps, and "mark synced" clears it.
- [ ] Arabic locale renders RTL correctly on web (dashboard + QR menu) and mobile.
- [ ] Mobile: home feed, search with filters, map, venue page with all tabs, QR scan → venue with table, cart → order → live status, favorites, review, profile, language switch.
- [ ] Every money value in the DB is an integer in millimes. No floats anywhere in money code.
- [ ] Sponsored content is always labelled.
- [ ] README documents the setup, all seed credentials, env vars, architecture and how to deploy (Vercel/Fly or VPS + Docker for web and EAS for mobile).
 
---
 
## 16. Out of scope (v1)
 
Delivery logistics and drivers, table reservations/booking engine, loyalty points, a POS integration, a native business app (the dashboard is responsive and works on a tablet), multi-currency and a real print-partner API (the export ZIP is enough).
 
## 17. Nice-to-have (only after everything above passes)
 
Loyalty stamps per venue, table reservations, "Who's going" to events, a WhatsApp order notification to the owner (through an interface), and AI review summaries per venue.
 
