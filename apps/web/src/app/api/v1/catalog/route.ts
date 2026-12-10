import { route } from '@/server/api';
import { getCatalog } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Public catalog (admin-editable, active entries only): governorates, neighborhoods, amenities, venue types with FR/AR/EN labels, Ramadan dates',
  tags: ['public'],
  auth: 'public',
  cacheControl: 'public, max-age=300, stale-while-revalidate=3600',
  handler: async () => getCatalog({ activeOnly: true }),
});
