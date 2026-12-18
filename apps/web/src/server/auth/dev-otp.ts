/** In-memory list of the last OTP codes "sent" by the dev provider (shown on `/dev/mailbox`). */
export interface DevOtp {
  phone: string;
  code: string;
  purpose: 'verify' | 'reset';
  at: string;
}

const globalForOtp = globalThis as typeof globalThis & { __orderyDevOtps?: DevOtp[] };
const store: DevOtp[] = (globalForOtp.__orderyDevOtps ??= []);

export function recordDevOtp(phone: string, code: string, purpose: DevOtp['purpose']): void {
  if (process.env.NODE_ENV === 'production' && process.env.E2E !== '1') return;
  store.unshift({ phone, code, purpose, at: new Date().toISOString() });
  store.length = Math.min(store.length, 50);
}

export function listDevOtps(): DevOtp[] {
  return [...store];
}

/** Latest code sent to a phone number (e2e tests). */
export function latestDevOtp(phone: string): DevOtp | undefined {
  return store.find((entry) => entry.phone === phone);
}
