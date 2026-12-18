/** Owner notifications of the growth area (boosts, banners, subscription), in the owner's locale. */
import { prisma, type NotificationType } from '@ordery/db';
import { createTranslator } from '@ordery/shared';
import { env } from '../env';
import { log } from '../logger';
import { notify } from '../notifications';

export interface OwnerNotice {
  businessId: string;
  type: NotificationType;
  /** Key under `growth.notify.*` for the title and `<key>Body` for the body. */
  key: string;
  params?: Record<string, string | number>;
  /** Dashboard path opened by the notification / email button. */
  url: string;
  venueSlug?: string;
  email?: boolean;
  push?: boolean;
}

/** Never throws: a failed notification must not break a payment hook or a cron run. */
export async function notifyOwner(notice: OwnerNotice): Promise<void> {
  try {
    const business = await prisma.business.findUnique({
      where: { id: notice.businessId },
      select: { owner: { select: { id: true, locale: true } } },
    });
    if (!business) return;
    const t = createTranslator(business.owner.locale);
    const params = notice.params ?? {};
    const title = t(`growth.notify.${notice.key}`, params);
    const body = t(`growth.notify.${notice.key}Body`, params);
    await notify(
      business.owner.id,
      notice.type,
      {
        titleKey: `growth.notify.${notice.key}`,
        params,
        title,
        body,
        url: notice.url,
        ...(notice.venueSlug ? { venueSlug: notice.venueSlug } : {}),
      },
      {
        push: notice.push ?? false,
        ...(notice.email
          ? {
              email: {
                subject: title,
                title,
                body: [body],
                cta: { label: t('growth.notify.cta'), url: `${env.appUrl}${notice.url}` },
              },
            }
          : {}),
      },
    );
  } catch (err) {
    log().warn({ err, notice: notice.key }, 'growth notification failed');
  }
}
