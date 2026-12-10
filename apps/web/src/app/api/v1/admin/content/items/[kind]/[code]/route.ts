import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { CONTENT_KINDS, updateContentItem } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const label = z.object({
  fr: z.string().trim().min(1).max(80),
  ar: z.string().trim().min(1).max(80),
  en: z.string().trim().min(1).max(80),
});

export const PATCH = route({
  summary: 'Edit the labels, order or visibility of a governorate / amenity / venue type (codes are fixed)',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ kind: z.enum(CONTENT_KINDS), code: z.string().trim().min(1).max(40) }),
  body: z.object({
    label: label.optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  }),
  handler: async ({ auth, params, body }) => {
    authorize(auth, 'content:manage');
    return updateContentItem(params.kind, params.code, body, auth);
  },
});
