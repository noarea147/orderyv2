/**
 * Helpers for the business-API tests: a fresh owner with their own business and venue, so tests
 * that mutate data never disturb the seeded demo venues other test files rely on.
 */
import { randomUUID } from 'node:crypto';
import { prisma, type PlanCode } from '@ordery/db';
import { POST as createBusiness } from '@/app/api/v1/biz/businesses/route';
import { POST as createVenue } from '@/app/api/v1/biz/venues/route';
import { auth } from '@/server/auth/auth';
import { call, type CallOptions } from './helpers';

export interface TestOwner {
  userId: string;
  email: string;
  token: string;
  businessId: string;
  venueId: string;
  /** `call()` options signed in as this owner. */
  as: (options?: Omit<CallOptions, 'as'>) => CallOptions;
}

export async function signUp(
  name = 'Test Owner',
): Promise<{ userId: string; email: string; token: string }> {
  const email = `owner-${randomUUID().slice(0, 8)}@test.ordery.local`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: 'Owner1234!' } });
  if (!result.token) throw new Error('sign-up returned no token');
  return { userId: result.user.id, email, token: result.token };
}

export function bearer(token: string) {
  return (options: Omit<CallOptions, 'as'> = {}): CallOptions => ({
    ...options,
    headers: { ...(options.headers ?? {}), authorization: `Bearer ${token}` },
  });
}

export const VENUE_INPUT = {
  name: 'Café Test Bizerte',
  types: ['cafe'],
  governorate: 'tunis',
  city: 'La Marsa',
  neighborhood: 'La Marsa',
  address: 'Avenue Habib Bourguiba, La Marsa',
  lat: 36.878,
  lng: 10.324,
  phone: '+216 71 234 567',
  amenities: ['wifi', 'terrace'],
};

/** Signs up a new user, creates their business (on `plan`) and a draft venue. */
export async function newOwner(
  plan: PlanCode = 'premium',
  venueName = VENUE_INPUT.name,
): Promise<TestOwner> {
  const user = await signUp();
  const as = bearer(user.token);
  const business = await call<{ id: string }>(
    createBusiness,
    '/api/v1/biz/businesses',
    as({
      method: 'POST',
      body: {
        legalName: 'Test SARL',
        displayName: 'Test Business',
        phone: '+216 98 765 432',
        email: user.email,
      },
    }),
  );
  if (business.status !== 201)
    throw new Error(`business: ${business.status} ${JSON.stringify(business.body)}`);
  if (plan !== 'free') {
    const planRow = await prisma.plan.findUniqueOrThrow({ where: { code: plan } });
    await prisma.business.update({ where: { id: business.body.id }, data: { planId: planRow.id } });
  }
  // A new token so the memberships include the business.
  const venue = await call<{ id: string }>(
    createVenue,
    '/api/v1/biz/venues',
    as({
      method: 'POST',
      body: { ...VENUE_INPUT, name: venueName },
    }),
  );
  if (venue.status !== 201) throw new Error(`venue: ${venue.status} ${JSON.stringify(venue.body)}`);
  return { ...user, businessId: business.body.id, venueId: venue.body.id, as };
}
