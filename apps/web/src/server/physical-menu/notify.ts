/** In-app + email notification to the owner and managers at each step of a physical menu order. */
import { prisma, type PhysicalMenuStatus } from '@ordery/db';
import { createTranslator } from '@ordery/shared';
import { env } from '../env';
import { log } from '../logger';
import { notify, venueRecipients } from '../notifications';

export async function notifyStatus(orderId: string, status: PhysicalMenuStatus): Promise<void> {
  try {
    const order = await prisma.physicalMenuOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        kind: true,
        venueId: true,
        trackingNote: true,
        venue: { select: { name: true, slug: true } },
      },
    });
    if (!order) return;
    const recipients = await venueRecipients(order.venueId, ['manager']);
    const users = await prisma.user.findMany({
      where: { id: { in: recipients } },
      select: { id: true, locale: true },
    });
    const path = `/dashboard/physical-menu/${order.id}`;
    for (const user of users) {
      const t = createTranslator(user.locale);
      const statusLabel = t(`physicalMenu.statuses.${status}`);
      const title = t('notifications.physicalMenuStatus', { status: statusLabel });
      const what =
        order.kind === 'refill_kit' ? t('physicalMenu.notify.refillKit') : t('physicalMenu.notify.menu');
      const body = [
        t(`physicalMenu.notify.${status}`, { what, venue: order.venue.name }),
        ...(order.trackingNote && (status === 'shipped' || status === 'in_production')
          ? [t('physicalMenu.notify.trackingNote', { note: order.trackingNote })]
          : []),
      ];
      await notify(
        user.id,
        'physical_menu_status',
        {
          titleKey: 'notifications.physicalMenuStatus',
          params: { status: statusLabel },
          title,
          body: body[0],
          venueSlug: order.venue.slug,
          physicalMenuOrderId: order.id,
          url: path,
        },
        {
          push: status === 'shipped' || status === 'delivered',
          email: {
            subject: t('emails.physicalMenuStatusSubject', { status: statusLabel }),
            title,
            body,
            cta: { label: t('physicalMenu.notify.cta'), url: `${env.appUrl}${path}` },
          },
        },
      );
    }
  } catch (err) {
    log().warn({ err, orderId }, 'physical menu status notification failed');
  }
}
