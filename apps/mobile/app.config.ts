import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** Read KEY=value pairs from the monorepo root `.env` (only keys not already set). */
function loadRootEnv(): void {
  const file = path.resolve(__dirname, '../../.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const key = match[1] as string;
    const value = (match[2] ?? '').replace(/^['"]|['"]$/g, '');
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadRootEnv();

const apiUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';
/** Public web origin used for universal / app links (`/v/<slug>`, `/q/<token>`). */
const appUrl = process.env.EXPO_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL || apiUrl;
/** A host name only: `applinks:` and Android's `<data android:host>` do not accept a port in it. */
const { hostname: appHost, port: appPort } = new URL(appUrl);
const linkTarget = { scheme: 'https', host: appHost, ...(appPort ? { port: appPort } : {}) };
/**
 * `react-native-maps` uses Google Maps SDK on Android and needs a key. Android builds without one use
 * the MapLibre/OpenFreeMap fallback in `src/components/map/MapLibreVenueMap.tsx`.
 */
const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined;
const googleServicesFile = path.join(__dirname, 'google-services.json');
const scheme = process.env.EXPO_PUBLIC_APP_SCHEME || 'ordery';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Ordery',
  slug: 'ordery',
  owner: process.env.EAS_OWNER || 'noarea147',
  scheme,
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#FFFAF5',
  ios: {
    bundleIdentifier: 'com.ordery.app',
    supportsTablet: true,
    associatedDomains: [`applinks:${appHost}`],
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        'Ordery uses your approximate location only on your phone to show nearby cafés and restaurants.',
      NSCameraUsageDescription: 'Ordery uses the camera only to scan table QR codes.',
      NSCalendarsUsageDescription: 'Ordery adds the events you choose to your calendar.',
      NSPhotoLibraryUsageDescription: 'Choose photos to add to your review.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.ordery.app',
    ...(fs.existsSync(googleServicesFile) ? { googleServicesFile: './google-services.json' } : {}),
    ...(androidMapsKey ? { config: { googleMaps: { apiKey: androidMapsKey } } } : {}),
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#FFFFFF' },
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'CAMERA',
      'READ_CALENDAR',
      'WRITE_CALENDAR',
      'POST_NOTIFICATIONS',
    ],
    // Added by libraries but unused: keep the Play listing's permission list honest and short.
    blockedPermissions: [
      'ACCESS_FINE_LOCATION',
      'RECORD_AUDIO',
      'SYSTEM_ALERT_WINDOW',
      'READ_EXTERNAL_STORAGE',
      'WRITE_EXTERNAL_STORAGE',
      'USE_BIOMETRIC',
      'USE_FINGERPRINT',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { ...linkTarget, pathPrefix: '/v/' },
          { ...linkTarget, pathPrefix: '/q/' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: { bundler: 'metro', output: 'single', favicon: './assets/icon.png' },
  plugins: [
    './plugins/with-workmanager-r8',
    '@maplibre/maplibre-react-native',
    '@react-native-google-signin/google-signin',
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#FFFAF5',
      },
    ],
    'expo-secure-store',
    'expo-localization',
    [
      'expo-camera',
      {
        cameraPermission: 'Ordery uses the camera only to scan table QR codes.',
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Ordery uses your approximate location only on your phone to show nearby cafés and restaurants.',
      },
    ],
    [
      'expo-image-picker',
      // The camera permission string must stay set: `false` here makes Expo strip android.permission.CAMERA,
      // which the QR scanner (expo-camera) needs. Reviews only pick from the library.
      {
        photosPermission: 'Choose photos to add to your review.',
        cameraPermission: 'Ordery uses the camera only to scan table QR codes.',
      },
    ],
    [
      'expo-calendar',
      { calendarPermission: 'Ordery adds the events you choose to your calendar.' },
    ],
    ['expo-notifications', { color: '#FA6310' }],
  ],
  experiments: {
    typedRoutes: false,
    // Host the web build under a sub-path (e.g. EXPO_BASE_URL=/app).
    ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}),
  },
  extra: {
    apiUrl,
    appUrl,
    googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '',
    androidMaps: !!androidMapsKey,
    // EAS project @noarea147/ordery (not a secret). EAS_PROJECT_ID overrides it for another account.
    eas: { projectId: process.env.EAS_PROJECT_ID || 'fb3782e4-7a19-4a26-8bf4-ba94d21551e3' },
  },
});
