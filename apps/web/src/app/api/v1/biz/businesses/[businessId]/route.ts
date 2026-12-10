import { prisma } from '@tawla/db';
import { businessUpdateSchema, idSchema } from '@tawla/shared';
import { z } from 'zod';
import { audit, diffOf, requireBusinessAccess, route } from '@/server/api';
import { toBusinessDto } from '@/server/biz/business';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ businessId: idSchema });
const include = { plan: true, subscription: true, _count: { select: { venues: true } } } as const;

export const GET = route({
  summary: 'A business of the caller',
  tags: ['biz:business'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireBusinessAccess(auth, params.businessId, 'business:read');
    return toBusinessDto(
      await prisma.business.findUniqueOrThrow({ where: { id: params.businessId }, include }),
    );
  },
});

export const PATCH = route({
  summary: 'Update business info (owner)',
  tags: ['biz:business'],
  auth: 'user',
  params,
  body: businessUpdateSchema,
  handler: async ({ auth, params, body }) => {
    await requireBusinessAccess(auth, params.businessId, 'business:update');
    const before = await prisma.business.findUniqueOrThrow({ where: { id: params.businessId } });
    const updated = await prisma.business.update({
      where: { id: params.businessId },
      data: {
        ...(body.legalName !== undefined ? { legalName: body.legalName } : {}),
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.taxId !== undefined ? { taxId: body.taxId ?? null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
      },
      include,
    });
    await audit(auth, 'business.update', 'business', updated.id, diffOf(before, body));
    return toBusinessDto(updated);
  },
});
