import * as WebBrowser from 'expo-web-browser';

import { endpoints } from '@/api/endpoints';

import { APP_SCHEME } from './config';

/** Return page for `POST /orders`: the server fills in the id and token of the order it creates. */
export const NEW_ORDER_RETURN_URL = `${APP_SCHEME}://order/{orderId}?t={accessToken}`;

export function orderReturnUrl(orderId: string, token: string | null): string {
  return `${APP_SCHEME}://order/${orderId}${token ? `?t=${encodeURIComponent(token)}` : ''}`;
}

/**
 * Opens the hosted Konnect page of an order and, once it closes, asks the server to check the
 * payment. `paymentUrl` is the page `POST /orders` already opened; without it the server starts one,
 * or gives the current one back. Throws when the page cannot be obtained.
 */
export async function payOrder(
  order: { id: string; paymentId: string; paymentUrl?: string | null },
  token: string | null,
): Promise<void> {
  const returnUrl = orderReturnUrl(order.id, token);
  const url =
    order.paymentUrl ?? (await endpoints.initPayment(order.paymentId, returnUrl, token)).paymentUrl;
  if (url) await WebBrowser.openAuthSessionAsync(url, returnUrl);
  await endpoints.payment(order.paymentId, token).catch(() => undefined);
}
