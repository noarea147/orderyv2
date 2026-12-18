import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@ordery/ui';
import { revalidatePath } from 'next/cache';
import { listDevOtps } from '@/server/auth/dev-otp';
import { clearMailbox, listMailbox } from '@/server/email';
import { env } from '@/server/env';
import { listSentPushes } from '@/server/push';

async function clearAction(): Promise<void> {
  'use server';
  if (!env.devToolsEnabled) return;
  clearMailbox();
  revalidatePath('/dev/mailbox');
}

function time(iso: string): string {
  return new Date(iso).toLocaleString('fr-TN', { timeZone: 'Africa/Tunis', hour12: false });
}

/**
 * Dev mailbox: every email "sent" by the app (whatever the driver), the OTP codes of the console
 * SMS provider and the pushes of the console push driver. In memory: cleared on server restart.
 */
export default function DevMailboxPage() {
  const emails = listMailbox();
  const otps = listDevOtps();
  const pushes = listSentPushes();

  return (
    <div className="space-y-8" dir="ltr">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Dev mailbox</h1>
          <p className="page-subtitle">
            Driver: <code>{env.emailDriver}</code> · {emails.length} email(s) · {otps.length} OTP code(s) ·{' '}
            {pushes.length} push(es)
          </p>
        </div>
        <form action={clearAction}>
          <Button type="submit" variant="outline" size="sm">
            Clear emails
          </Button>
        </form>
      </div>

      <section className="space-y-3" aria-labelledby="otp-title">
        <h2 id="otp-title" className="text-lg font-bold">
          Phone OTP codes
        </h2>
        {otps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No code sent yet.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {otps.map((otp) => (
              <li key={`${otp.phone}-${otp.at}`} className="flex items-center justify-between rounded-xl border bg-card px-4 py-3">
                <span className="ltr-nums text-sm">{otp.phone}</span>
                <span className="flex items-center gap-2">
                  <Badge variant="neutral">{otp.purpose}</Badge>
                  <code data-testid="otp-code" className="text-lg font-bold tracking-widest">
                    {otp.code}
                  </code>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="mail-title">
        <h2 id="mail-title" className="text-lg font-bold">
          Emails
        </h2>
        {emails.length === 0 ? (
          <EmptyState title="No email yet" description="Emails sent by the app will show up here." />
        ) : (
          emails.map((mail) => (
            <Card key={mail.id} data-testid="dev-email">
              <CardHeader>
                <CardTitle className="text-base">{mail.subject}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  To <strong>{Array.isArray(mail.to) ? mail.to.join(', ') : mail.to}</strong> · from {mail.from} ·{' '}
                  {time(mail.sentAt)} · <Badge variant="neutral">{mail.driver}</Badge>
                </p>
              </CardHeader>
              <CardContent>
                {/* Sandboxed: email HTML can never run scripts or touch this origin. */}
                <iframe
                  title={mail.subject}
                  sandbox=""
                  srcDoc={mail.html}
                  className="h-80 w-full rounded-lg border bg-white"
                />
                {mail.text ? (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer font-semibold">Plain text</summary>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{mail.text}</pre>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ))
        )}
      </section>

      <section className="space-y-3" aria-labelledby="push-title">
        <h2 id="push-title" className="text-lg font-bold">
          Push notifications (console driver)
        </h2>
        {pushes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No push sent yet.</p>
        ) : (
          <ul className="space-y-2">
            {pushes.map((push, index) => (
              <li key={`${push.at}-${index}`} className="rounded-xl border bg-card px-4 py-3 text-sm">
                <p className="font-semibold">{push.title}</p>
                <p className="text-muted-foreground">{push.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {time(push.at)} · {push.tokens.length} device(s)
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
