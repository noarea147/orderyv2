/**
 * Email behind an interface. `EMAIL_DRIVER=console` (default: logged + shown on `/dev/mailbox`),
 * `smtp` (nodemailer; Mailpit in docker-compose) or `resend` (HTTP API).
 * Outside production every message is also copied to the dev mailbox, whatever the driver.
 */
import { randomUUID } from 'node:crypto';
import type { Transporter } from 'nodemailer';
import { env } from '../env';
import { log } from '../logger';

export interface EmailMessage {
  to: string | string[];
  subject: string;
  html: string;
  /** Plain-text alternative (recommended; `renderEmail()` produces both). */
  text?: string;
  replyTo?: string;
}

export interface EmailDriver {
  readonly name: string;
  send(message: EmailMessage & { from: string }): Promise<{ id?: string }>;
}

export interface MailboxEntry extends EmailMessage {
  id: string;
  from: string;
  sentAt: string;
  driver: string;
}

// ── Dev mailbox (in memory, newest first, capped) ─────────────────────────────
const MAILBOX_LIMIT = 200;
const globalForMail = globalThis as typeof globalThis & {
  __orderyMailbox?: MailboxEntry[];
  __orderyEmailDriver?: EmailDriver;
};
const mailbox: MailboxEntry[] = (globalForMail.__orderyMailbox ??= []);

export function listMailbox(): MailboxEntry[] {
  return [...mailbox];
}

export function clearMailbox(): void {
  mailbox.length = 0;
}

/** Newest message sent to an address (tests). */
export function latestEmailTo(address: string): MailboxEntry | undefined {
  const wanted = address.toLowerCase();
  return mailbox.find((m) => (Array.isArray(m.to) ? m.to : [m.to]).some((to) => to.toLowerCase() === wanted));
}

// ── Drivers ───────────────────────────────────────────────────────────────────
export class ConsoleEmailDriver implements EmailDriver {
  readonly name = 'console';
  async send(message: EmailMessage & { from: string }): Promise<{ id?: string }> {
    log().info(
      { to: message.to, subject: message.subject, preview: message.text?.includes('/claim-business/') ? '[invitation]' : (message.text ?? '').slice(0, 280) },
      'email (console driver, see /dev/mailbox)',
    );
    return {};
  }
}

export class SmtpEmailDriver implements EmailDriver {
  readonly name = 'smtp';
  private transporter: Transporter | null = null;

  constructor(private readonly config = env.smtp) {}

  async send(message: EmailMessage & { from: string }): Promise<{ id?: string }> {
    if (!this.transporter) {
      const nodemailer = await import('nodemailer');
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        auth: this.config.user ? { user: this.config.user, pass: this.config.password } : undefined,
      });
    }
    const info = (await this.transporter.sendMail({
      from: message.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: message.replyTo,
    })) as { messageId?: string };
    return { id: info.messageId };
  }
}

export class ResendEmailDriver implements EmailDriver {
  readonly name = 'resend';
  constructor(
    private readonly apiKey = env.resendApiKey,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage & { from: string }): Promise<{ id?: string }> {
    const res = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: message.from,
        to: Array.isArray(message.to) ? message.to : [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        reply_to: message.replyTo,
      }),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { id?: string };
    return { id: data.id };
  }
}

export function getEmailDriver(): EmailDriver {
  const wanted = env.emailDriver;
  const cached = globalForMail.__orderyEmailDriver;
  if (cached && cached.name === wanted) return cached;
  let driver: EmailDriver;
  if (wanted === 'smtp') driver = new SmtpEmailDriver();
  else if (wanted === 'resend' && env.resendApiKey) driver = new ResendEmailDriver();
  else driver = new ConsoleEmailDriver();
  globalForMail.__orderyEmailDriver = driver;
  return driver;
}

/** Replaces the driver (tests). Pass `null` to go back to the configured one. */
export function setEmailDriver(driver: EmailDriver | null): void {
  globalForMail.__orderyEmailDriver = driver ?? undefined;
}

/**
 * Sends an email. Never throws: delivery problems are logged and reported as `{ ok: false }`, so
 * a mail outage cannot fail the request that triggered it.
 *
 *   await sendEmail({ to: user.email, subject, ...renderEmail({ locale, title, body: [..], cta }) });
 */
export async function sendEmail(message: EmailMessage): Promise<{ ok: boolean; id?: string }> {
  const driver = getEmailDriver();
  const full = { ...message, from: env.emailFrom };
  if (env.devToolsEnabled) {
    mailbox.unshift({ ...full, id: randomUUID(), sentAt: new Date().toISOString(), driver: driver.name });
    mailbox.length = Math.min(mailbox.length, MAILBOX_LIMIT);
  }
  try {
    const { id } = await driver.send(full);
    return { ok: true, id };
  } catch (error) {
    log().error({ err: error, to: message.to, subject: message.subject, driver: driver.name }, 'email failed');
    return { ok: false };
  }
}
