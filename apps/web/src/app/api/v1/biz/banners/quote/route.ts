import { areaScopeKindSchema, bannerPlacementSchema, dateTimeSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { quoteBanner } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Suggested banner price (per day × days, governorate multiplier); the admin confirms it on approval',
  tags: ['biz:banners'],
  auth: 'user',
  body: z
    .object({ placement: bannerPlacementSchema, scopeKind: areaScopeKindSchema, startsAt: dateTimeSchema, endsAt: dateTimeSchema })
    .refine((v) => v.endsAt.getTime() > v.startsAt.getTime(), { message: 'ends_before_starts', path: ['endsAt'] }),
  handler: async ({ body }) => quoteBanner(body),
});
