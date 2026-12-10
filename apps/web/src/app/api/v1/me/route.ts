import { prisma, type Prisma } from '@tawla/db';
import { meSchema, meUpdateSchema, type Me } from '@tawla/shared';
import { z } from 'zod';
import { ApiError, loadMemberships, route, type AuthContext } from '@/server/api';
import { deleteAccount } from '@/server/public/account';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function readPrefs(json: unknown): Me['notificationPrefs'] {
  const prefs = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  return {
    orders: prefs.orders !== false,
    events: prefs.events !== false,
    replies: prefs.replies !== false,
  };
}

async function buildMe(auth: AuthContext): Promise<Me> {
  const user = auth.user;
  if (!user) throw new ApiError('UNAUTHORIZED');
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { notificationPrefs: true },
  });
  return {
    id: user.id,
    name: user.name,
    // Phone-only accounts carry a placeholder address: do not show it.
    email: user.email.endsWith('@phone.tawla.local') ? null : user.email,
    phone: user.phone,
    avatar: user.avatar,
    locale: user.locale,
    role: user.role,
    notificationPrefs: readPrefs(row?.notificationPrefs),
    businesses: auth.memberships.businesses.map((b) => ({
      id: b.id,
      displayName: b.displayName,
      planCode: b.planCode,
    })),
    venues: auth.memberships.venues,
  };
}

export const GET = route({
  summary: 'Current user, owned businesses and venues they can manage',
  tags: ['account'],
  auth: 'user',
  response: meSchema,
  handler: ({ auth }) => buildMe(auth),
});

export const PATCH = route({
  summary: 'Update the profile (name, phone, locale, avatar, notification preferences)',
  tags: ['account'],
  auth: 'user',
  body: meUpdateSchema,
  response: meSchema,
  handler: async ({ auth, user, body }) => {
    const data: Prisma.UserUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.locale !== undefined) data.locale = body.locale;
    if (body.avatar !== undefined) data.image = body.avatar ?? null;
    if (body.phone !== undefined && (body.phone ?? null) !== user.phone) {
      data.phoneNumber = body.phone ?? null;
      // A changed number is unverified until an OTP confirms it.
      data.phoneNumberVerified = false;
    }
    if (body.notificationPrefs) {
      const current = await prisma.user.findUnique({
        where: { id: user.id },
        select: { notificationPrefs: true },
      });
      data.notificationPrefs = {
        ...readPrefs(current?.notificationPrefs),
        ...body.notificationPrefs,
      };
    }
    const updated = await prisma.user.update({ where: { id: user.id }, data });
    return buildMe({
      ...auth,
      user: {
        ...user,
        name: updated.name,
        phone: updated.phoneNumber,
        avatar: updated.image,
        locale: body.locale ?? user.locale,
      },
      memberships: await loadMemberships(user.id),
    });
  },
});

export const DELETE = route({
  summary:
    'Delete my account (reviews stay, anonymized as "Deleted user"; personal data is removed)',
  description:
    'Body `{ "confirm": true }`. 409 `CONFLICT` (details.reason `owns_business`) while the user still owns a business.',
  tags: ['account'],
  auth: 'user',
  body: z.object({ confirm: z.literal(true) }),
  rateLimit: { name: 'account-delete', limit: 5, windowSec: 3600, by: 'user' },
  handler: ({ user, now }) => deleteAccount(user.id, now),
});
