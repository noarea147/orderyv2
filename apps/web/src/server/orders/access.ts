/**
 * Who may read an order: the customer who placed it, whoever holds its guest `accessToken`
 * (QR web menu guests have no account), and the venue's owner / staff with `order:board`
 * (admins too). Everyone else gets the same 404 as for a missing order.
 */
import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@ordery/db';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { isAllowed } from '../rbac';
import { loadOrder, type OrderRow } from './dto';

export type OrderViewer = 'customer' | 'guest' | 'staff';

export function sameToken(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The guest token of a request: `?token=` or the `x-access-token` header. */
export function accessTokenOf(request: Request, url: URL): string | null {
  return url.searchParams.get('token') || request.headers.get('x-access-token') || null;
}

export function viewerOf(
  auth: AuthContext,
  order: Pick<OrderRow, 'venueId' | 'userId' | 'accessToken'>,
  businessId: string,
  token: string | null,
): OrderViewer | null {
  if (isAllowed(auth, 'order:board', { venueId: order.venueId, businessId })) return 'staff';
  if (auth.user && order.userId && order.userId === auth.user.id) return 'customer';
  if (sameToken(token, order.accessToken)) return 'guest';
  return null;
}

export async function loadOrderForViewer(
  auth: AuthContext,
  orderId: string,
  token: string | null,
): Promise<{ order: OrderRow; viewer: OrderViewer; businessId: string }> {
  const order = await loadOrder(orderId);
  if (!order) throw new ApiError('NOT_FOUND', 'Order not found');
  const venue = await prisma.venue.findUnique({
    where: { id: order.venueId },
    select: { businessId: true },
  });
  const businessId = venue?.businessId ?? '';
  const viewer = viewerOf(auth, order, businessId, token);
  if (!viewer) throw new ApiError('NOT_FOUND', 'Order not found');
  return { order, viewer, businessId };
}
