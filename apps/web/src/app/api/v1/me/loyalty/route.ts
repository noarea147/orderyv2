import { randomUUID } from 'node:crypto';
import { prisma, Prisma } from '@ordery/db';
import QRCode from 'qrcode';
import { LOYALTY_PASS_PREFIX, loyaltyPassId } from '@/server/loyalty-pass';
import { route, requireAuthUser } from '@/server/api';

export const GET = route({
  summary: 'Read loyalty cards and the last scan result',
  auth: 'user',
  handler: async ({ auth }) => {
    const user = requireAuthUser(auth);
    const [cards, pass] = await Promise.all([
      prisma.loyaltyCard.findMany({
        where: { userId: user.id },
        select: { balance: true, program: { select: { venueId: true, visits: true, reward: true, venue: { select: { name: true } } } } },
      }),
      prisma.loyaltyPass.findUnique({ where: { userId: user.id }, select: { result: true } }),
    ]);
    return { cards, result: pass?.result ?? null };
  },
});

export const POST = route({
  summary: 'Issue a single-use loyalty QR pass',
  rateLimit: { name: 'loyalty-pass', limit: 20, windowSec: 60, by: 'user' },
  auth: 'user',
  handler: async ({ auth }) => {
    const { id: userId } = requireAuthUser(auth);
    const token = LOYALTY_PASS_PREFIX + randomUUID();
    const id = loyaltyPassId(token);
    const expiresAt = new Date(Date.now() + 120_000);
    const qr = await QRCode.toDataURL(token, { width: 500, margin: 4 });
    await prisma.loyaltyPass.upsert({
      where: { userId },
      create: { userId, token: id, expiresAt },
      update: { token: id, expiresAt, result: Prisma.DbNull },
    });
    return { id, qr, expiresAt: expiresAt.toISOString() };
  },
});
