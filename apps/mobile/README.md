# @ordery/mobile — Ordery customer app (Expo)

Expo SDK 58 · expo-router · TypeScript strict · TanStack Query (persisted) · i18next (FR / AR RTL / EN).
Talks to the Next.js REST API (`/api/v1`) of `apps/web` with a Better Auth **bearer token** kept in
`expo-secure-store`.

## Run it

```bash
# repo root: database + web API first
pnpm db:local:start            # or: docker compose up -d
pnpm db:migrate && pnpm db:seed
pnpm --filter @ordery/web dev   # http://localhost:3000

# the app
pnpm --filter @ordery/mobile dev        # Expo dev server (QR code for Expo Go / dev build)
pnpm --filter @ordery/mobile android    # opens an Android emulator
pnpm --filter @ordery/mobile ios        # iOS simulator (macOS)
```

**On a phone or emulator, `localhost` is the device itself.** Set `EXPO_PUBLIC_API_URL` in the root
`.env` (read by `app.config.ts`) to your computer's LAN address, e.g. `EXPO_PUBLIC_API_URL=http://192.168.1.20:3000`
(Android emulator: `http://10.0.2.2:3000`), and add that origin to `TRUSTED_ORIGINS` of the web app.

Seed accounts (same as the web): `customer1@ordery.local` / `Customer1234!` … `customer5`, owners
`owner1..3@ordery.local` / `Owner1234!`. Phone OTP: the dev provider prints the code in the web console.
Demo table QR: `ordery://q/seedtable00000000000T1` (Café Jasmin du Lac, table T1 — Terrasse).

## Scripts

| Script | |
|---|---|
| `dev` / `start` | `expo start` |
| `android` / `ios` / `web` | `expo start --android` / `--ios` / `--web` |
| `export:android` | `expo export --platform android` (bundles the JS, no native build) |
| `test` | Jest + React Native Testing Library (`jest-expo` preset) |
| `typecheck` / `lint` | `tsc --noEmit` / ESLint (root config + react-hooks) |
| `doctor` | `expo-doctor` |

`test` goes through `scripts/with-vcruntime.mjs`, which puts the repo's portable Visual C++ runtime
(`.tools/vcruntime`, see `docs/decisions/db.md`) on `PATH` for machines without `vcruntime140.dll`
(Jest 30's resolver is a native module).

## Environment

| Variable | Use |
|---|---|
| `EXPO_PUBLIC_API_URL` | Origin of the web API (no `/api/v1`). Default `http://localhost:3000`. |
| `EXPO_PUBLIC_APP_URL` | Public web origin: share links (`/v/<slug>`), "List your café", universal / app links host. Default `NEXT_PUBLIC_APP_URL`. |
| `EXPO_PUBLIC_APP_SCHEME` | Deep-link scheme (default `ordery`). |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Google web OAuth client ID used as the Android sign-in server audience. The Android OAuth client must also match `com.ordery.app` and the build's signing SHA-1 in Google Cloud. |
| `EAS_PROJECT_ID` | Needed for Expo push tokens on real builds. |
| `GOOGLE_MAPS_ANDROID_API_KEY` | "Maps SDK for Android" key for Android builds. Empty = lists instead of maps. |
| `EXPO_BASE_URL` | Optional sub-path for the web build. |

## Builds (EAS)

`eas.json` has three profiles, each reading the EAS environment of the same name: `development` (internal APK, LAN API URL), `preview` (internal APK,
`https://staging.ordery.app`) and `production` (store builds, `https://ordery.app`, auto-increment).

```bash
npm i -g eas-cli && eas login
eas init                              # writes the project id → set EAS_PROJECT_ID
eas build -p android --profile preview
eas build -p ios --profile production && eas submit -p ios
```

Universal links: `app.config.ts` declares `applinks:<APP host>` (iOS) and verified Android intent filters for
`https://<APP host>/v/*` and `/q/*`. The web app serves `/.well-known/apple-app-site-association` and
`/.well-known/assetlinks.json` for `com.ordery.app` once `IOS_TEAM_ID` and `ANDROID_SHA256_CERT` are set on the web
deployment (404 until then).

Maps: `react-native-maps` with the default provider. iOS uses Apple Maps; on Android the map draws
OpenStreetMap tiles (`UrlTile`, `mapType="none"`), but the view itself is the Google Maps SDK, which crashes
without an API key. Create a "Maps SDK for Android" key (no charge for native maps), restrict it to `com.ordery.app`
and the signing SHA-1, and give it to the build:
`eas env:create --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --environment production` (and `preview`,
`development`). `app.config.ts` puts it in `android.config.googleMaps.apiKey`. Builds without a key do not crash: the
map tab lists the venues and the Info tab hides its small map. Expo Go has its own key.

## Structure

```
app/                 expo-router screens (tabs: index=Home, map, scan, favorites, profile)
  venue/[slug]/      venue page, item/[itemId] modal, review form
  cart · order/[id] · event/[id] · search · area · login · notifications · orders · my-reviews · settings
  q/[token] · v/[slug]   deep / universal link entry points
src/api              typed client (bearer, error envelope) + endpoints
src/lib              auth, i18n/RTL, location, cart, table (QR) context, analytics batcher, SSE, push, calendar
src/components       UI kit, venue cards, map (native + web fallback), venue tabs
test/                Jest smoke tests (home feed, venue menu, cart math)
```
