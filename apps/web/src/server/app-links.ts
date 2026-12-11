/**
 * Domain association files that let iOS (Universal Links) and Android (verified App Links) open
 * `/v/<slug>` and `/q/<token>` in the mobile app instead of the browser. The app side is declared
 * in `apps/mobile/app.config.ts`; both must name the same application id.
 * The signing identities come from the environment: without them there is nothing valid to serve,
 * so the routes answer 404 rather than publishing (and letting Apple / Google cache) a broken file.
 */

/** `ios.bundleIdentifier` and `android.package` of `apps/mobile/app.config.ts`. */
export const MOBILE_APP_ID = 'com.ordery.app';

/** `/.well-known/apple-app-site-association`, or `null` when `IOS_TEAM_ID` is missing / invalid. */
export function appleAppSiteAssociation(teamId = process.env.IOS_TEAM_ID) {
  const id = teamId?.trim() ?? '';
  if (!/^[A-Z0-9]{10}$/.test(id)) return null;
  return {
    applinks: {
      details: [{ appIDs: [`${id}.${MOBILE_APP_ID}`], components: [{ '/': '/v/*' }, { '/': '/q/*' }] }],
    },
  };
}

/** `/.well-known/assetlinks.json`, or `null` when no valid `ANDROID_SHA256_CERT` is configured. */
export function androidAssetLinks(fingerprints = process.env.ANDROID_SHA256_CERT) {
  const certs = (fingerprints ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  if (certs.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: MOBILE_APP_ID, sha256_cert_fingerprints: certs },
    },
  ];
}

export function associationResponse(body: object | null): Response {
  if (!body) return new Response(null, { status: 404 });
  return Response.json(body, { headers: { 'cache-control': 'public, max-age=3600' } });
}
