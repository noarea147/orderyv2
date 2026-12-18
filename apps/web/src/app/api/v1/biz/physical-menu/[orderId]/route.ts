import { idSchema, physicalMenuCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, route } from '@/server/api';
import { orderDetail } from '@/server/physical-menu/detail';
import { requireOrder, updateDraft } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ orderId: idSchema });

export const GET = route({
  summary: 'Physical menu order: configuration, digit kit, price, payment, tracking timeline, refill kits',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireOrder(auth, params.orderId, 'physical_menu:read');
    return orderDetail(params.orderId);
  },
});

export const PUT = route({
  summary: 'Change a draft (or a proof, which goes back to draft)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params,
  body: physicalMenuCreateSchema,
  handler: async ({ auth, params, body }) => {
    const order = await requireOrder(auth, params.orderId, 'physical_menu:order');
    if (body.venueId !== order.venueId) throw new ApiError('BAD_REQUEST', 'venueId does not match the order');
    const { venueId: _venueId, ...config } = body;
    void _venueId;
    return updateDraft(auth, params.orderId, config);
  },
});
