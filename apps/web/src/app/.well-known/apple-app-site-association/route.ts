import { appleAppSiteAssociation, associationResponse } from '@/server/app-links';

export const dynamic = 'force-dynamic';

/** iOS Universal Links association (no extension, `application/json`). */
export function GET(): Response {
  return associationResponse(appleAppSiteAssociation());
}
