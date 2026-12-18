import { prisma } from '@ordery/db';
import { PHYSICAL_MENU_SYNC_STATUSES, idSchema, physicalMenuCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { isAllowed, requireVenueAccess, route } from '@/server/api';
import { ORDER_INCLUDE, createDraft, toOrderView } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Physical menus of a venue (newest first) with status, sync state ("Out of sync (n prices)") and refill kits. Waiters only see printed menus.',
  tags: ['biz:physical-menu'],
  auth: 'user',
  query: z.object({ venueId: idSchema }),
  handler: async ({ auth, query }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'physical_menu:swap_guide');
    const full = isAllowed(auth, 'physical_menu:read', { venueId: venue.id, businessId: venue.businessId });
    const rows = await prisma.physicalMenuOrder.findMany({
      where: {
        venueId: venue.id,
        ...(full ? {} : { kind: 'menu', status: { in: [...PHYSICAL_MENU_SYNC_STATUSES] } }),
      },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: rows.map((r) => toOrderView(r)), canOrder: full };
  },
});

export const POST = route({
  summary: 'Create a draft physical menu order (content, language, price format, style, material, quantity)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  body: physicalMenuCreateSchema,
  status: 201,
  handler: async ({ auth, body }) => createDraft(auth, body),
});
