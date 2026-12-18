import { createHash } from 'node:crypto';

export const LOYALTY_PASS_PREFIX = 'ordery-loyalty:';

export function loyaltyPassId(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
