import { expect, it } from 'vitest';
import { prisma } from '@ordery/db';
import { auth } from '@/server/auth/auth';

it('updates the profile, keeps email pending verification and checks the current password', async () => {
  const email = 'settings-test@example.com';
  const password = 'Settings123!';
  const res = await auth.api.signUpEmail({ body: { email, password, name: 'Leila' }, asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') });
  await auth.api.updateUser({ headers, body: { name: 'Leila A' } });
  await auth.api.changeEmail({ headers, body: { newEmail: 'changed-settings@example.com' } });
  expect(await prisma.user.findUnique({ where: { email } })).toMatchObject({ name: 'Leila A' });
  const newPassword = 'Another123!';
  await expect(auth.api.changePassword({ headers, body: { currentPassword: 'incorrect', newPassword } })).rejects.toThrow();
  await auth.api.changePassword({ headers, body: { currentPassword: password, newPassword, revokeOtherSessions: true } });
  expect((await auth.api.signInEmail({ body: { email, password: newPassword } })).user.email).toBe(email);
});

it('validates and clears a contact phone without changing the sign-in identity', async () => {
  const email = 'contact-test@example.com';
  const res = await auth.api.signUpEmail({ body: { email, password: 'Settings123!', name: 'Ali' }, asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') });
  const read = () => prisma.user.findUniqueOrThrow({ where: { email } });
  await expect(auth.api.updateUser({ headers: new Headers(), body: { contactPhone: '20123456' } })).rejects.toThrow();
  await auth.api.updateUser({ headers, body: { contactPhone: '20 123 456' } });
  await expect(auth.api.updateUser({ headers, body: { contactPhone: 'bad' } })).rejects.toThrow();
  expect(await read()).toMatchObject({ contactPhone: '+21620123456', phoneNumber: null, phoneNumberVerified: false });
  await auth.api.updateUser({ headers, body: { contactPhone: null } });
  expect((await read()).contactPhone).toBeNull();
});
