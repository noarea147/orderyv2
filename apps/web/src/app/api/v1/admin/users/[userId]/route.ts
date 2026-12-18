import { idSchema, userRoleSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { setUserBan } from '@/server/admin/moderation';
import { adminDeleteUser, adminUserDetail, setUserRole } from '@/server/admin/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ userId: idSchema });

export const GET = route({
  summary: 'User detail: profile, businesses, staff roles, sessions, recent reviews and audit trail',
  tags: ['admin'],
  auth: 'admin',
  params,
  handler: async ({ auth, params, now }) => {
    authorize(auth, 'user:read');
    return adminUserDetail(params.userId, now);
  },
});

export const PATCH = route({
  summary: 'Change the role and / or ban / unban a user (ban revokes sessions; optional hideReviews)',
  tags: ['admin'],
  auth: 'admin',
  params,
  body: z.object({
    role: userRoleSchema.optional(),
    banned: z.boolean().optional(),
    banReason: z.string().trim().max(300).nullish(),
    hideReviews: z.boolean().optional(),
  }),
  handler: async ({ auth, params, body, now, user }) => {
    if (body.role !== undefined) {
      authorize(auth, 'user:set_role');
      await setUserRole(params.userId, body.role, { actor: auth, actorUserId: user?.id ?? null });
    }
    if (body.banned !== undefined) {
      authorize(auth, 'user:ban');
      await setUserBan(
        params.userId,
        { banned: body.banned, reason: body.banReason, hideReviews: body.hideReviews },
        { actor: auth, actorUserId: user?.id ?? null, now },
      );
    }
    return adminUserDetail(params.userId, now);
  },
});

export const DELETE = route({
  summary: 'Delete a user (GDPR): personal data removed, reviews anonymized ("Deleted user"); 409 for business owners and admins',
  tags: ['admin'],
  auth: 'admin',
  params,
  handler: async ({ auth, params, now, user }) => {
    authorize(auth, 'user:delete');
    return adminDeleteUser(params.userId, { actor: auth, actorUserId: user?.id ?? null, now });
  },
});
