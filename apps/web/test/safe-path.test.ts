import { describe, expect, it } from 'vitest';
import { safeNextPath } from '@/lib/auth-client';
import { sameOriginPath } from '@/lib/safe-path';
import { safeReturnUrl } from '@/server/payments';

describe('same-origin redirect targets (no open redirect)', () => {
  it('accepts plain same-origin paths', () => {
    expect(sameOriginPath('/dashboard')).toBe('/dashboard');
    expect(sameOriginPath('/q/abc?x=1#top')).toBe('/q/abc?x=1#top');
    expect(safeNextPath('/dashboard/menu')).toBe('/dashboard/menu');
  });

  it.each([
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/\r//evil.com',
    '/ /evil.com',
    '/..//evil.com',
    '/.//evil.com',
    '/a/..//evil.com',
    '/%2e%2e//evil.com',
    'https://evil.com',
    'evil.com',
    '',
    '/\u0000/evil.com',
  ])('rejects %j', (value) => {
    expect(sameOriginPath(value)).toBeNull();
    expect(safeNextPath(value, '/fallback')).toBe('/fallback');
    expect(safeReturnUrl(value)).toBe('/');
  });

  it('a decoded `?next=%2F%09%2Fevil.com` would have resolved off-origin', () => {
    const next = decodeURIComponent('%2F%09%2Fevil.com');
    expect(new URL(next, 'https://ordery.app').origin).toBe('https://evil.com');
    expect(safeNextPath(next)).toBe('/');
  });
});
