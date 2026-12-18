import { idSchema, physicalMenuAdminUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { adminUpdateOrder } from '@/server/physical-menu/admin';
import { orderDetail } from '@/server/physical-menu/detail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ orderId: idSchema });

export const GET = route({
  summary: 'Physical menu order for fulfilment (files, digit kit, shipping, payment, timeline)',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params,
  handler: async ({ auth, params }) => {
    authorize(auth, 'physical_menu:fulfil');
    return orderDetail(params.orderId);
  },
});

export const PATCH = route({
  summary:
    'Change the status (in_production → shipped → delivered, or cancelled; validated transitions) and/or the tracking note. The owner is notified.',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params,
  body: physicalMenuAdminUpdateSchema,
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'physical_menu:fulfil');
    await adminUpdateOrder(auth, params.orderId, body, now);
    return orderDetail(params.orderId);
  },
});
