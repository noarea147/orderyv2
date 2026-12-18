# Contract — customer mobile app (`mobile`)

`apps/mobile` (`@ordery/mobile`), Expo SDK 58 + expo-router. Consumes the public / customer / ordering APIs
(`public_api.md`, `ordering.md`, `web-core.md`); it adds **no server routes**. Money = integer millimes
(`formatTND`), every string from `@ordery/shared/i18n` (namespace `mobile` + shared ones).

## Routes (expo-router) and deep links

| Path | Screen |
|---|---|
| `/` (tab) | Home: area picker header, search bar, quick categories, sponsored banner, Featured (Sponsorisé), Open now, Events this week, Top rated in <area>, New on Ordery, active-table banner |
| `/map` (tab) | Map of `GET /venues?bbox=` (≤ 50), clustering, `map_pin` boosts highlighted, bottom-sheet preview, "Search this area" |
| `/scan` (tab) | Camera QR scanner → `parseOrderyLink` → `GET /q/:token` → venue with table context |
| `/favorites` (tab) | Saved / Following (`GET /favorites`, `GET /follows`) |
| `/profile` (tab) | Account, language, my orders / reviews, notifications, settings, "Own a café?" (`<APP_URL>/signup?as=business`), logout, delete account |
| `/onboarding` | Language → location rationale → login or skip (first launch) |
| `/search?q=&types=&amenities=&openNow=1&sort=` | Search + filters modal + list/map toggle, dish matches with prices, suggestions, recent searches |
| `/area` | Area picker (use my location, neighborhoods, governorates) |
| `/venue/<slug>` | Venue page (carousel, actions Call / WhatsApp / Directions chooser / Share / Favorite / Follow, tabs Menu / Info / Events / Reviews / Photos, table banner + Call waiter / Request bill, cart bar) |
| `/venue/<slug>/item/<itemId>` | Item modal: variants, option groups (max), qty, note, "Add to order" only when ordering is allowed |
| `/venue/<slug>/review` | Write / edit / delete own review (stars, sub-ratings, text, ≤ 5 photos via `POST /uploads` kind `review`, client profanity check) |
| `/cart` | Checkout: dine-in (table from QR) or pickup (ASAP / 15-min slots), guest name + phone, note, cash or Konnect |
| `/order/<id>?t=<accessToken>&payment=` | Live tracking (SSE `GET /orders/:id/stream`, 5 s polling fallback), pay / cancel |
| `/event/<id>` | Event: add to calendar, book, share, venue link |
| `/login?next=` | Email login / sign-up / phone OTP (modal) |
| `/notifications`, `/orders`, `/my-reviews`, `/settings` | Inbox (marks read), order history (guests: this device), my reviews, notification prefs + push opt-in |
| `/q/<token>`, `/v/<slug>` | Deep-link entry points |

Deep links: `ordery://venue/<slug>`, `ordery://q/<qrToken>`, `ordery://order/<id>?t=` (Konnect return URL);
universal / app links `https://<EXPO_PUBLIC_APP_URL host>/v/<slug>` and `/q/<token>`.

## API usage (all under `${EXPO_PUBLIC_API_URL}/api/v1`)

- Every request: `Accept-Language: <locale>`, `Authorization: Bearer <token>` when signed in. Public GETs add
  `source=app`. Locations are sent coarsened to 2 decimals (`coarsenCoordinates`) and never stored.
- Auth: `POST /auth/sign-in/email`, `/auth/sign-up/email`, `/auth/phone-number/send-otp|verify`, `/auth/sign-out`
  (token read from the `set-auth-token` header or `body.token`; the request carries `Origin: <API origin>` for
  Better Auth's origin check). A 401 on an authenticated call clears the token.
- Orders: `POST /orders` with `Idempotency-Key` (one UUID per checkout attempt), dine-in sends the table `qrToken`;
  Konnect → the order is created with `returnUrl = ordery://order/{orderId}?t={accessToken}` (filled in by the
  server) and its `paymentUrl` is opened with `WebBrowser.openAuthSessionAsync` (`src/lib/payment.ts`); "Pay now"
  calls `POST /payments/:id/init?token=`, which gives the same page back; on return `GET /payments/:id?token=` reconciles.
- Cookies are never sent or stored (`credentials: 'omit'`): the bearer token is the only credential.
- Push: the permission question is shown after an order is placed (guests too, for the local "ready" alert) and after
  following a venue; Settings can enable it later. `POST /push-tokens` (Expo token) when granted and signed in;
  `DELETE /push-tokens` on logout.
- Analytics: `venue_view`, `menu_view` (venue open), `item_view`, `call_click`, `directions_click`
  (`meta.provider`), `whatsapp_click`, `boost_click` (`meta.boostId` | `meta.bannerId`) — queued and sent to
  `POST /analytics` in batches (8 s / 50 events / app background). Impressions are server-side.

## Client modules (reusable)

| Module | Exports |
|---|---|
| `src/api/client.ts` | `request`, `api.get/post/patch/del`, `authRequest`, `uploadImage(uri, kind)`, `ApiError`, `isApiError`, `configureApiClient`, `apiUrl`, `buildQuery` |
| `src/api/endpoints.ts` | `endpoints.*` typed with `@ordery/shared` DTOs (dev-only zod shape check) |
| `src/lib/cart.ts` | `unitPrice`, `cartTotal`, `cartCount`, `addLine`, `setLineQty`, `lineKey`, `cartStore`, `useCart` |
| `src/lib/payment.ts` | `payOrder(order, token)`, `orderReturnUrl`, `NEW_ORDER_RETURN_URL` |
| `src/lib/maps.ts` | `nativeMapsAvailable()`: false in Android builds without `GOOGLE_MAPS_ANDROID_API_KEY` (lists instead) |
| `src/lib/venue.ts` | `useVenue`, `useVenueMenu`, `orderingModes(venue, tableCtx)` |
| `src/lib/table.ts` | QR table context store (4 h TTL): `setTableContext`, `useTableContext(venueId)` |
| `src/lib/sse.ts` | `subscribeSse(url, headers, onMessage, onState)` (expo/fetch streaming), `parseSse` |
| `src/lib/filters.ts` | search filter model ↔ `GET /venues` params |
| `src/lib/location.tsx` | `LocationProvider`, `useLocation`, `areaQuery` |

Storage keys (AsyncStorage): `ordery.locale`, `ordery.onboarded`, `ordery.area`, `ordery.cart`, `ordery.table`,
`ordery.recentSearches`, `ordery.guest`, `ordery.guestOrders`, `ordery.pushToken`, `ordery.queryCache` (persisted
React Query cache of `home`, `venue`, `menu`, `venueEvents`, `event` queries, 7 days); SecureStore `ordery.token`.

## Test ids (for future e2e, e.g. Maestro / Detox)

`venue-tile`, `venue-row`, `sponsored-badge`, `home-search`, `area-picker`, `category-<value>`, `search-input`,
`open-filters`, `apply-filters`, `view-list|view-map`, `search-this-area`, `menu-item`, `menu-search`,
`add-to-order`, `variant-<id>`, `option-<id>`, `view-cart`, `place-order`, `guest-name`, `guest-phone`,
`pay-cash|pay-konnect`, `mode-dine-in|mode-pickup`, `order-status`, `order-total`, `cancel-order`,
`table-banner`, `call-waiter`, `request-bill`, `write-review`, `submit-review`, `review-text`, `star-<n>`,
`action-call|whatsapp|directions|share|favorite|follow`, `tab-<menu|info|events|reviews|photos>`.

## i18n

Namespace `mobile` (`later`, `areaSearch`, `leaveTable`, `followers`, `helpful`, `underReview`, `orderFailed`,
`payNow`, `pushOff`, `reportReasons.*`, …); everything else reuses `home`, `search`, `filters`, `venue`, `menu`,
`cart`, `order`, `review`, `event`, `favorites`, `scan`, `profile`, `notifications`, `onboarding`, `auth`,
`ordering.qr`, `publicApi`, `errors`.

## Verification

`pnpm --filter @ordery/mobile typecheck | lint | test` (Jest: home feed render with Sponsorisé label,
venue menu render + search + sold out, cart math, cookie-less client, push permission, Konnect page, app config, map fallback), `expo export --platform android|web` bundle, `expo-doctor`
(19/20; the schema check needs network).
