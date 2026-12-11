import { androidAssetLinks, associationResponse } from '@/server/app-links';

export const dynamic = 'force-dynamic';

/** Android App Links verification file. */
export function GET(): Response {
  return associationResponse(androidAssetLinks());
}
