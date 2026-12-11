/**
 * Client side of `POST /orders` idempotency: the key is kept for an identical retry (lost answer,
 * double tap) and replaced as soon as the request changes or the server gave a final answer.
 */
export interface IdempotencySlot {
  key: string;
  /** Short digest of the request body the key was made for (never the body itself). */
  body: string;
}

function digest(text: string): string {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = (a * 33) ^ c;
    b = (b * 33) ^ c;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** The slot to use for this request body: the current one when the body is the same, else a new key. */
export function idempotencySlotFor(
  slot: IdempotencySlot | null | undefined,
  body: unknown,
  newKey: () => string,
): IdempotencySlot {
  const fingerprint = digest(JSON.stringify(body));
  return slot && slot.key && slot.body === fingerprint ? slot : { key: newKey(), body: fingerprint };
}

/**
 * After a failed `POST /orders`: must the next attempt be a new order (new key)? Yes for a final
 * refusal (4xx, except "too many requests") and when the online payment could not be started (the
 * server closed that order). No for network errors and other 5xx: the order may exist, so the same
 * key must find it again.
 */
export function orderErrorNeedsNewKey(error: { status?: number; code?: string }): boolean {
  if (error.code === 'PAYMENT_FAILED') return true;
  if (error.code === 'RATE_LIMITED') return false;
  const status = error.status ?? 0;
  return status >= 400 && status < 500;
}
