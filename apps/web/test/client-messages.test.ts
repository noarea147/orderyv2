/**
 * The browser only gets part of the i18n catalogue (see `src/i18n/messages.ts`). This scans the
 * client components of each area for message keys / namespaces and checks they are all shipped.
 */
import { getMessages } from '@ordery/shared/i18n';
import type { AbstractIntlMessages } from 'next-intl';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BACK_OFFICE_MESSAGE_KEYS, QR_MESSAGE_KEYS, ROOT_MESSAGE_KEYS, omitMessages, pickMessages } from '@/i18n/messages';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const full = getMessages('fr') as AbstractIntlMessages;

const at = (messages: unknown, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), messages);

function sources(target: string): string[] {
  const abs = path.join(SRC, target);
  if (fs.statSync(abs).isFile()) return [abs];
  return fs.readdirSync(abs, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(abs, f));
}

/** Message paths a client file refers to: `'a.b.c'` literals, `a.b.${x}` prefixes, `useTranslations('ns')`. */
function usedKeys(file: string): string[] {
  const code = fs.readFileSync(file, 'utf8');
  // Server components translate on the server; helpers without a directive may run in the browser.
  if (/from 'next-intl\/server'/.test(code)) return [];
  const literals = [...code.matchAll(/'([a-zA-Z]\w*(?:\.\w+)+)'/g)].map((m) => m[1] as string);
  const prefixes = [...code.matchAll(/`([a-zA-Z]\w*(?:\.\w+)*)\.\$\{/g)].map((m) => m[1] as string);
  const namespaces = [...code.matchAll(/useTranslations\('([\w.]+)'\)/g)].map((m) => m[1] as string);
  return [...new Set([...literals, ...prefixes, ...namespaces])].filter((key) => at(full, key) !== undefined);
}

function missing(targets: string[], shipped: AbstractIntlMessages): string[] {
  return targets
    .flatMap(sources)
    .flatMap((file) => usedKeys(file).filter((key) => at(shipped, key) === undefined).map((key) => `${path.relative(SRC, file)}: ${key}`));
}

describe('client message subsets', () => {
  const qr = pickMessages(full, QR_MESSAGE_KEYS);

  it('QR web menu: every key its client components use is shipped', () => {
    const targets = ['app/(qr)', 'components/language-switcher.tsx'];
    expect(targets.flatMap(sources).flatMap(usedKeys).length).toBeGreaterThan(60);
    expect(missing(targets, qr)).toEqual([]);
    expect(at(qr, 'venue.status.openUntil')).toBeTypeOf('string'); // from describeOpenStatus()
  });

  it('QR web menu: a small fraction of the catalogue, no back-office strings', () => {
    expect(JSON.stringify(qr).length).toBeLessThan(JSON.stringify(full).length / 6);
    for (const ns of ['admin', 'physicalMenu', 'swapGuide', 'emails', 'bizApi', 'growth']) expect(qr).not.toHaveProperty(ns);
    expect(at(qr, 'dashboard.menu')).toBeUndefined();
  });

  it('root providers and error boundary', () => {
    expect(missing(['components/providers.tsx', 'app/error.tsx'], pickMessages(full, ROOT_MESSAGE_KEYS))).toEqual([]);
  });

  it('public site: no client component needs an omitted namespace', () => {
    const site = omitMessages(full, BACK_OFFICE_MESSAGE_KEYS);
    expect(
      missing(['app/(site)', 'components/auth', 'components/site', 'components/web', 'components/user-menu.tsx', 'components/language-switcher.tsx'], site),
    ).toEqual([]);
  });
});
