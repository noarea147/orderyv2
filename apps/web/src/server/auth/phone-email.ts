/** Keep phone-only accounts private across changes to the app's internal domain. */
export function isPhoneEmail(email: string): boolean {
  return /@phone\.[a-z0-9-]+\.local$/i.test(email);
}

export function phoneEmail(phone: string): string {
  return `${phone.replace(/\D/g, '')}@phone.ordery.local`;
}
