import { route } from '@/server/api';
import { onboardBusiness, onboardingSchema } from '@/server/admin/onboarding';

export const POST = route({
  summary: 'Create a pending business, venue and menu',
  tags: ['admin'],
  auth: 'admin',
  body: onboardingSchema,
  status: 201,
  rateLimit: { limit: 100, windowSec: 3600 },
  handler: ({ body, user, now }) => onboardBusiness(body, user, now),
});
