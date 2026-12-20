import type { ExpoConfig } from 'expo/config';

const realEnv = process.env;

function load(env: Record<string, string>): ExpoConfig {
  process.env = { ...realEnv, EXPO_PUBLIC_APP_URL: '', GOOGLE_MAPS_ANDROID_API_KEY: '', ...env };
  let config: ExpoConfig | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../app.config') as { default: (ctx: { config: object }) => ExpoConfig };
    config = mod.default({ config: {} });
  });
  return config as ExpoConfig;
}

const linkData = (c: ExpoConfig) => c.android?.intentFilters?.[0]?.data as Record<string, string>[];

describe('app.config', () => {
  afterEach(() => {
    process.env = realEnv;
  });

  it('declares universal / app links on the bare host', () => {
    const c = load({ EXPO_PUBLIC_APP_URL: 'https://ordery.app' });
    expect(c.ios?.associatedDomains).toEqual(['applinks:ordery.app']);
    expect(linkData(c)).toEqual([
      { scheme: 'https', host: 'ordery.app', pathPrefix: '/v/' },
      { scheme: 'https', host: 'ordery.app', pathPrefix: '/q/' },
    ]);
  });

  it('never puts the port in the host (LAN builds)', () => {
    const c = load({ EXPO_PUBLIC_APP_URL: 'http://192.168.1.10:3000' });
    expect(c.ios?.associatedDomains).toEqual(['applinks:192.168.1.10']);
    expect(linkData(c)[0]).toMatchObject({ host: '192.168.1.10', port: '3000' });
  });

  it('wires the Android Maps key, and tells the app when there is none', () => {
    const withKey = load({ GOOGLE_MAPS_ANDROID_API_KEY: 'test-key' });
    expect(withKey.android?.config?.googleMaps?.apiKey).toBe('test-key');
    expect(withKey.extra?.androidMaps).toBe(true);
    const without = load({});
    expect(without.android?.config).toBeUndefined();
    expect(without.extra?.androidMaps).toBe(false);
  });

  it('includes the Firebase Android config when it is available', () => {
    const c = load({});
    expect(c.android?.googleServicesFile).toBe('./google-services.json');
  });

  it('passes the Google web OAuth client ID to the native app without exposing a secret', () => {
    const c = load({ EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-client.apps.googleusercontent.com' });
    expect(c.extra?.googleWebClientId).toBe('web-client.apps.googleusercontent.com');
  });
});
