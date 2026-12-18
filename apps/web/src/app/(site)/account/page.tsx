import { prisma } from '@ordery/db';
import { requireUser } from '@/server/auth/session';
import { isPhoneEmail } from '@/server/auth/phone-email';
import { Settings } from '@/components/account/settings';

export default async function AccountPage() {
  const { user } = await requireUser('/account');
  const { contactPhone } = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { contactPhone: true },
  });
  return <Settings name={user.name} email={isPhoneEmail(user.email) ? '' : user.email} phone={contactPhone} loginPhone={user.phone} />;
}
