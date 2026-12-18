import { prisma } from '@ordery/db';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { isApiError } from '@/server/errors';
import { loadOrderForViewer } from '@/server/orders/access';
import { loadOrder, paymentOf, toOrderDto } from '@/server/orders/dto';
import { reconcilePayment } from '@/server/payments';
import { OrderTracker } from '../../../_components/order-tracker';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ token: string; orderId: string }>;
  searchParams: Promise<{ t?: string; payment?: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('order');
  return { title: t('trackTitle'), robots: { index: false, follow: false } };
}

export default async function OrderStatusPage({ params, searchParams }: Props) {
  const [{ token, orderId }, { t: accessToken, payment: paymentResult }] = await Promise.all([params, searchParams]);
  const auth = await getSession();
  let loaded;
  try {
    loaded = await loadOrderForViewer(auth, orderId, accessToken ?? null);
  } catch (error) {
    if (isApiError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
  let payment = await paymentOf(loaded.order.id);
  // Back from the Konnect page: make sure the payment state is final even if the webhook is late.
  if (payment && payment.status === 'pending' && payment.provider === 'konnect' && paymentResult) {
    payment = await reconcilePayment(payment.id).catch(() => payment);
  }
  const fresh = (await loadOrder(orderId)) ?? loaded.order;
  const venue = await prisma.venue.findUnique({ where: { id: fresh.venueId }, select: { themeColor: true } });

  return (
    <OrderTracker
      initial={toOrderDto(fresh, {
        paymentId: payment?.id ?? null,
        paymentUrl: payment?.status === 'pending' ? payment.paymentUrl : null,
      })}
      serverNow={(await serverNow()).toISOString()}
      accessToken={accessToken ?? null}
      qrToken={token}
      themeColor={venue?.themeColor ?? '#0F766E'}
      paymentResult={paymentResult === 'success' || paymentResult === 'failed' ? paymentResult : null}
    />
  );
}
