import { prisma, Prisma } from '@ordery/db';
import { z } from 'zod';
import { loyaltyPassId } from '@/server/loyalty-pass';
import { route, requireVenueAccess, conflict, forbidden } from '@/server/api';

export const PUT = route({
  summary: 'Set the visit goal and reward for a cafe',
  auth: 'user',
  body: z.object({ venueId: z.string().min(1), visits: z.number().int().min(2).max(50), reward: z.string().trim().min(1).max(100) }),
  handler: async ({ auth, body: { venueId, ...program } }) => {
    await requireVenueAccess(auth, venueId, 'venue:settings');
    if (!auth.memberships.venues.some((venue) => venue.id === venueId && venue.role === 'owner')) throw forbidden();
    return prisma.loyaltyProgram.upsert({
      where: { venueId },
      create: { venueId, ...program },
      update: program,
    });
  },
});

export const POST = route({
  summary: 'Stamp a visit or redeem a reward using a customer pass',
  rateLimit: { name: 'loyalty-scan', limit: 60, windowSec: 60, by: 'user' },
  auth: 'user',
  body: z.object({
    venueId: z.string().min(1),
    token: z.string().regex(/^ordery-loyalty:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    action: z.enum(['stamp', 'redeem']),
  }),
  handler: async ({ auth, body: { venueId, token, action } }) => {
    const venue = await requireVenueAccess(auth, venueId, 'order:board');
    const id = loyaltyPassId(token);
    return prisma.$transaction(async (tx) => {
      const program = await tx.loyaltyProgram.findUnique({ where: { venueId } });
      if (!program) throw conflict('Configurez une recompense avant de scanner.');
      const pass = await tx.loyaltyPass.findUnique({ where: { token: id } });
      if (!pass) throw conflict('Ce code a expire. Demandez un nouveau QR.');
      // Claim the pass before touching the balance. Any failure rolls back the claim.
      const claim = await tx.loyaltyPass.updateMany({
        where: { token: id, expiresAt: { gt: new Date() }, result: { equals: Prisma.DbNull } },
        data: { result: {} },
      });
      if (!claim.count) throw conflict('Ce code est expire ou deja utilise.');
      const key = { venueId, userId: pass.userId };
      const where = { venueId_userId: key };
      if (action === 'redeem') {
        const claimed = await tx.loyaltyCard.updateMany({
          where: { ...key, balance: { gte: program.visits } },
          data: { balance: { decrement: program.visits } },
        });
        if (!claimed.count) throw conflict('Ce client ne compte pas encore assez de visites.');
      } else {
        await tx.loyaltyCard.upsert({
          where,
          create: { ...key, balance: 1 },
          update: { balance: { increment: 1 } },
        });
      }
      const { balance } = await tx.loyaltyCard.findUniqueOrThrow({ where });
      const result = { id, action, balance, visits: program.visits, reward: program.reward, venue: venue.name };
      await tx.loyaltyPass.update({ where: { token: id }, data: { result } });
      return result;
    });
  },
});
