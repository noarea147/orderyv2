/**
 * Push notifications behind an interface. `PUSH_DRIVER=console` (default: logged, kept for tests)
 * or `expo` (Expo Push API). Tokens are the `PushToken` rows registered by the mobile app.
 */
import { prisma } from '@ordery/db';
import { env } from './env';
import { log } from './logger';

export interface PushMessage {
  title: string;
  body: string;
  /** Delivered to the app; used for deep linking (`{ url: 'ordery://venue/…' }`, `{ orderId }`). */
  data?: Record<string, string | number | boolean | null>;
  /** Android channel (default `default`). */
  channelId?: string;
}

export interface PushTicket {
  token: string;
  ok: boolean;
  /** Expo error code, e.g. `DeviceNotRegistered`. */
  error?: string;
}

export interface PushDriver {
  readonly name: string;
  send(tokens: string[], message: PushMessage): Promise<PushTicket[]>;
}

export interface SentPush extends PushMessage {
  tokens: string[];
  at: string;
}

const globalForPush = globalThis as typeof globalThis & {
  __orderyPushLog?: SentPush[];
  __orderyPushDriver?: PushDriver;
};
const pushLog: SentPush[] = (globalForPush.__orderyPushLog ??= []);

/** Pushes "sent" by the console driver, newest first (dev mailbox page, tests). */
export function listSentPushes(): SentPush[] {
  return [...pushLog];
}

export class ConsolePushDriver implements PushDriver {
  readonly name = 'console';
  async send(tokens: string[], message: PushMessage): Promise<PushTicket[]> {
    pushLog.unshift({ ...message, tokens, at: new Date().toISOString() });
    pushLog.length = Math.min(pushLog.length, 100);
    log().info({ tokens: tokens.length, title: message.title, body: message.body }, 'push (console driver)');
    return tokens.map((token) => ({ token, ok: true }));
  }
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_CHUNK = 100;

export class ExpoPushDriver implements PushDriver {
  readonly name = 'expo';
  constructor(
    private readonly accessToken = env.expoAccessToken,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(tokens: string[], message: PushMessage): Promise<PushTicket[]> {
    const tickets: PushTicket[] = [];
    for (let i = 0; i < tokens.length; i += EXPO_CHUNK) {
      const chunk = tokens.slice(i, i + EXPO_CHUNK);
      const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
      if (this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;
      try {
        const res = await this.fetchImpl(EXPO_PUSH_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify(
            chunk.map((to) => ({
              to,
              title: message.title,
              body: message.body,
              data: message.data ?? {},
              sound: 'default',
              channelId: message.channelId ?? 'default',
            })),
          ),
        });
        const json = (await res.json().catch(() => null)) as {
          data?: { status?: string; details?: { error?: string }; message?: string }[];
        } | null;
        chunk.forEach((token, index) => {
          const ticket = json?.data?.[index];
          const ok = res.ok && ticket?.status === 'ok';
          tickets.push({ token, ok, error: ok ? undefined : (ticket?.details?.error ?? ticket?.message ?? `http_${res.status}`) });
        });
      } catch (error) {
        log().error({ err: error }, 'expo push request failed');
        for (const token of chunk) tickets.push({ token, ok: false, error: 'network_error' });
      }
    }
    return tickets;
  }
}

export function getPushDriver(): PushDriver {
  const wanted = env.pushDriver;
  const cached = globalForPush.__orderyPushDriver;
  if (cached && cached.name === wanted) return cached;
  const driver = wanted === 'expo' ? new ExpoPushDriver() : new ConsolePushDriver();
  globalForPush.__orderyPushDriver = driver;
  return driver;
}

/** Replaces the driver (tests). Pass `null` to go back to the configured one. */
export function setPushDriver(driver: PushDriver | null): void {
  globalForPush.__orderyPushDriver = driver ?? undefined;
}

/**
 * Sends a push to every device of the given users. Never throws. Tokens Expo reports as
 * `DeviceNotRegistered` are deleted. Returns how many devices accepted the message.
 */
export async function sendPush(userIds: string | string[], message: PushMessage): Promise<{ sent: number }> {
  const ids = Array.isArray(userIds) ? userIds : [userIds];
  if (ids.length === 0) return { sent: 0 };
  try {
    const rows = await prisma.pushToken.findMany({ where: { userId: { in: ids } }, select: { token: true } });
    const tokens = [...new Set(rows.map((row) => row.token))];
    if (tokens.length === 0) return { sent: 0 };
    const tickets = await getPushDriver().send(tokens, message);
    const dead = tickets.filter((t) => t.error === 'DeviceNotRegistered').map((t) => t.token);
    if (dead.length > 0) await prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
    return { sent: tickets.filter((t) => t.ok).length };
  } catch (error) {
    log().error({ err: error }, 'push failed');
    return { sent: 0 };
  }
}
