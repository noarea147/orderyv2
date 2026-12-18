# Decisions — mobile

- **Typed client by hand on the shared zod types** instead of a generated OpenAPI client: the DTO types
  already live in `@ordery/shared`; responses are cast to them and, in `__DEV__`, checked with `safeParse`
  (warning only) so a contract drift shows up in the console without breaking the app.
- **Bearer token in SecureStore**, read once into memory; any 401 on an authenticated call drops it. Auth calls
  send `Origin: <API origin>` because Better Auth checks the origin of requests.
- **No global state library**: a 30-line observable store (`useSyncExternalStore`) persisted to AsyncStorage for
  the cart, the QR table context, guest details and orders placed from the device.
- **Cart prices are display-only**; the server recomputes every price. Lines merge on item + variant + sorted
  options + note; quantities cap at `ORDER_MAX_QTY_PER_ITEM`; adding from another venue starts a new cart (with a
  confirmation).
- **Ordering rule**: dine-in only with a fresh (< 4 h) table QR of the same venue; pickup when the venue enables it;
  otherwise the menu is browse-only and the item sheet explains why ("Scan the QR code on your table").
- **SSE via `expo/fetch`** (streams on iOS / Android / web, React Native's fetch does not) with reconnect back-off;
  React Query polls every 5 s whenever the stream is not live, and stops at a final status.
- **"Ready" alert**: signed-in customers get the server push; guests (no push token tied to them) get a local
  notification + haptic when the tracked order turns ready while the screen is open.
- **Konnect** is opened with `WebBrowser.openAuthSessionAsync` and returns to `ordery://order/<id>`; the order
  screen reconciles the payment on return (`GET /payments/:id`).
- **Push permission** is asked when it explains itself (order placed, venue followed), not at launch or sign-in: iOS
  shows the question only once. After a refusal, Settings opens the system settings.
- **No cookies**: React Native would keep the web session cookie that sign-in sets and resend it after the token is
  gone, which fails the server's CSRF check. The client omits cookies; the server's CSRF rule is not relaxed.
- **Android maps key**: a build without `GOOGLE_MAPS_ANDROID_API_KEY` shows lists, because the SDK would crash the app.
- **Maps**: react-native-maps default provider (Apple Maps on iOS); on Android `mapType="none"` + OSM `UrlTile`
  (no paid tiles). Clustering with `supercluster` on the client; `map_pin` boosts get a larger terracotta star pin.
  Web builds use `.web.tsx` fallbacks (list instead of the map) because react-native-maps is native-only.
- **Location**: coarse (`Accuracy.Balanced`, coarsened to 2 decimals), device positions outside Tunisia (emulators)
  are ignored; a manually chosen area wins over GPS for the feed and distances.
- **Offline**: React Query persisted to AsyncStorage (7 days) for `home`, `venue`, `menu`, `venueEvents`, `event`
  — last viewed venues and menus open offline (`networkMode: 'offlineFirst'`).
- **RTL**: `I18nManager.forceRTL` + an alert offering `reloadAppAsync()` when switching between Arabic and a Latin
  language; layouts use `start`/`end`, directional icons are mirrored. Web sets `<html dir>`.
- **Calendar**: `expo-calendar/legacy` `createEventInCalendarAsync` (system sheet, no permission); falls back to
  writing into a writable calendar after asking permission.
- **Review photos** are uploaded one by one to `POST /uploads` (kind `review`) as soon as they are picked; the
  profanity check runs on the client with the shared word list (the server flags anyway).
- **Jest** uses an absolute `preset` path and runs through `scripts/with-vcruntime.mjs`: this Windows machine has
  no `vcruntime140.dll`, which Jest 30's native resolver (`unrs-resolver`) needs; the wrapper adds the repo's
  portable runtime (`.tools/vcruntime`) to `PATH`.
- **expo-doctor**: `typescript` is excluded from the SDK version check (`expo.install.exclude`) because the
  monorepo is pinned to TS 5.7; the config-schema check needs network access to the Expo API.
- **Root `.env`**: `app.config.ts` loads it (Expo only reads `.env` from the project folder) and exposes the API /
  app URLs through `extra` as a fallback for `process.env.EXPO_PUBLIC_*`.
- **No `expo-env.d.ts`**: `expo start` (SDK 58) deletes it and drops it from `tsconfig.json#include` on every
  start, which dirtied the git tree after each `pnpm dev`. It is removed from the repo; `tsc` passes without it.
