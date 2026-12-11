/**
 * Message subsets sent to the browser. The root layout only ships what its own client components
 * need (error boundary, toasts); each route group then provides its own catalogue: the full one for
 * the dashboard, admin and dev tools, everything but the back-office namespaces for the public site,
 * and a small subset for the QR web menu, which must stay light (LCP target < 2 s on 4G).
 * `test/client-messages.test.ts` checks that client components only use what they are given.
 */
import type { AbstractIntlMessages } from 'next-intl';

/** Needed by components rendered directly under the root layout (Providers, error.tsx). */
export const ROOT_MESSAGE_KEYS = ['common', 'errors', 'nav'] as const;

/** Everything the QR web menu's client components (`app/(qr)/q/_components`) translate. */
export const QR_MESSAGE_KEYS = [
  ...ROOT_MESSAGE_KEYS,
  'cart',
  'menu',
  'order',
  'ordering',
  'qrMenu',
  'venue.status',
  'dashboard.orders.columns',
  'dashboard.orders.reconnecting',
] as const;

/** Namespaces no client component of the public site uses (server components still see them all). */
export const BACK_OFFICE_MESSAGE_KEYS = [
  'admin',
  'bizApi',
  'dashboard',
  'emails',
  'growth',
  'ordering',
  'physicalMenu',
  'swapGuide',
] as const;

export function omitMessages(messages: AbstractIntlMessages, namespaces: readonly string[]): AbstractIntlMessages {
  return Object.fromEntries(Object.entries(messages).filter(([key]) => !namespaces.includes(key)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Copies the given (dotted) message paths out of a catalogue; missing paths are skipped. */
export function pickMessages(messages: AbstractIntlMessages, paths: readonly string[]): AbstractIntlMessages {
  const out: Record<string, unknown> = {};
  for (const path of paths) {
    const parts = path.split('.');
    let source: unknown = messages;
    for (const part of parts) source = isRecord(source) ? source[part] : undefined;
    if (source === undefined) continue;
    let target = out;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        target[part] = source;
      } else {
        if (!isRecord(target[part])) target[part] = {};
        target = target[part] as Record<string, unknown>;
      }
    });
  }
  return out as AbstractIntlMessages;
}
