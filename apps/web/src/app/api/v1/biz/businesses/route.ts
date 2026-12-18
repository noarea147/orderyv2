import { prisma } from '@ordery/db';
import { businessCreateSchema } from '@ordery/shared';
import { ApiError, audit, authorize, route } from '@/server/api';
import { toBusinessDto } from '@/server/biz/business';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Businesses owned by the caller (with plan and venue count)',
  tags: ['biz:business'],
  auth: 'user',
  handler: async ({ user }) => {
    const rows = await prisma.business.findMany({
      where: { ownerId: user.id },
      include: { plan: true, subscription: true, _count: { select: { venues: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return { items: rows.map(toBusinessDto) };
  },
});

export const POST = route({
  summary: 'Create the business of the caller (onboarding step 2); starts on the free plan',
  tags: ['biz:business'],
  auth: 'user',
  body: businessCreateSchema,
  status: 201,
  rateLimit: { limit: 10, windowSec: 3600 },
  handler: async ({ auth, user, body, now }) => {
    authorize(auth, 'business:create');
    const existing = await prisma.business.findFirst({
      where: { ownerId: user.id },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError('CONFLICT', 'You already have a business', {
        details: { businessId: existing.id },
      });
    }
    const free = await prisma.plan.findUnique({ where: { code: 'free' } });
    if (!free) throw new ApiError('INTERNAL_ERROR', 'Free plan missing');
    const business = await prisma.$transaction(async (tx) => {
      const created = await tx.business.create({
        data: {
          ownerId: user.id,
          legalName: body.legalName,
          displayName: body.displayName,
          taxId: body.taxId ?? null,
          phone: body.phone,
          email: body.email,
          planId: free.id,
          createdAt: now,
        },
      });
      await tx.subscription.create({
        data: {
          businessId: created.id,
          planId: free.id,
          status: 'active',
          currentPeriodStart: now,
          currentPeriodEnd: new Date(now.getTime() + 3650 * 86_400_000),
        },
      });
      await audit(user, 'business.create', 'business', created.id, body, tx);
      return tx.business.findUniqueOrThrow({
        where: { id: created.id },
        include: { plan: true, subscription: true, _count: { select: { venues: true } } },
      });
    });
    return toBusinessDto(business);
  },
});
