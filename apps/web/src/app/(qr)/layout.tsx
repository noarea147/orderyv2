import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { QR_MESSAGE_KEYS, pickMessages } from '@/i18n/messages';

/** QR web menu: only the message namespaces its client components use are sent to the browser. */
export default async function QrLayout({ children }: { children: ReactNode }) {
  const messages = pickMessages(await getMessages(), QR_MESSAGE_KEYS);
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
