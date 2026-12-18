/**
 * Order rows → `OrderDto` (shared) plus the few ordering-specific extras, and the SSE publishers
 * (customer channel `order:<id>` and board channel `venue:<id>:orders`).
 */
import { prisma, readOrderOptions, readTranslations, type Prisma } from '@ordery/db';
import { orderDtoSchema, type OrderDto } from '@ordery/shared';
import { z } from 'zod';
import { now as clockNow } from '../clock';
import { channels, publish } from '../sse';

export const ORDER_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  table: { select: { id: true, label: true, zone: true } },
  venue: { select: { name: true, slug: true, themeColor: true, pickupPrepMinutes: true } },
  user: { select: { name: true, phoneNumber: true } },
} satisfies Prisma.OrderInclude;

export type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

/** `OrderDto` + what the ordering screens need on top of the shared DTO. */
export const orderViewSchema = orderDtoSchema.extend({
  /** Payment row of the order (cash: confirmed at the counter; konnect: hosted page). */
  paymentId: z.string().nullable().optional(),
  /** Lines still served (unavailable lines excluded) — equals `totalMillimes`. */
  itemCount: z.number().int(),
  /** "As soon as possible" pickup being prepared: accepted time + the venue's preparation time. */
  readyBy: z.string().nullable().optional(),
  /** Staff only: when the order was accepted / became ready. */
  acceptedAt: z.string().nullable().optional(),
  readyAt: z.string().nullable().optional(),
});
export type OrderView = z.infer<typeof orderViewSchema>;

export interface DtoOptions {
  /** Include the guest capability token (only for the caller who created / holds it). */
  accessToken?: boolean;
  /** Staff view: customer phone + timings. */
  staff?: boolean;
  paymentUrl?: string | null;
  paymentId?: string | null;
}

/** Estimate for ASAP pickups only: scheduled ones have `pickupAt`, dine-in has no configured time. */
export function estimateReadyBy(
  order: Pick<OrderRow, 'type' | 'status' | 'pickupAt' | 'acceptedAt'> & { venue: { pickupPrepMinutes: number } },
): Date | null {
  if (order.type !== 'pickup' || order.pickupAt || !order.acceptedAt) return null;
  if (order.status !== 'accepted' && order.status !== 'preparing') return null;
  return new Date(order.acceptedAt.getTime() + order.venue.pickupPrepMinutes * 60_000);
}

export function toOrderDto(order: OrderRow, options: DtoOptions = {}): OrderView {
  const dto: OrderDto = {
    id: order.id,
    number: order.number,
    venueId: order.venueId,
    venueName: order.venue.name,
    venueSlug: order.venue.slug,
    type: order.type,
    status: order.status,
    table: order.table ? { id: order.table.id, label: order.table.label, zone: order.table.zone } : null,
    customerName: order.guestName ?? order.user?.name ?? null,
    note: order.note,
    rejectReason: order.rejectReason,
    pickupAt: order.pickupAt ? order.pickupAt.toISOString() : null,
    items: order.items.map((item) => ({
      id: item.id,
      itemId: item.itemId,
      variantId: item.variantId,
      nameSnapshot: item.nameSnapshot,
      nameTranslations: item.nameTranslations ? readTranslations(item.nameTranslations) : null,
      options: readOrderOptions(item.options),
      unitMillimes: item.unitMillimes,
      qty: item.qty,
      note: item.note,
      unavailable: item.unavailable,
    })),
    totalMillimes: order.totalMillimes,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    refundDueMillimes: order.refundDueMillimes,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
  if (options.staff) dto.customerPhone = order.guestPhone ?? order.user?.phoneNumber ?? null;
  if (options.accessToken) dto.accessToken = order.accessToken;
  if (options.paymentUrl !== undefined) dto.paymentUrl = options.paymentUrl;
  return {
    ...dto,
    paymentId: options.paymentId ?? null,
    readyBy: estimateReadyBy(order)?.toISOString() ?? null,
    itemCount: order.items.filter((i) => !i.unavailable).reduce((n, i) => n + i.qty, 0),
    ...(options.staff
      ? {
          acceptedAt: order.acceptedAt ? order.acceptedAt.toISOString() : null,
          readyAt: order.readyAt ? order.readyAt.toISOString() : null,
        }
      : {}),
  };
}

export async function loadOrder(id: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  return db.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
}

/** Latest payment row of an order (one per provider attempt). */
export async function paymentOf(orderId: string) {
  return prisma.payment.findFirst({
    where: { purpose: 'order', refId: orderId },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Should the order be on the board? Konnect orders appear once paid, so the kitchen never
 * prepares an order whose online payment was abandoned.
 */
export function isOnBoard(order: Pick<OrderRow, 'paymentMethod' | 'paymentStatus'>): boolean {
  return order.paymentMethod === 'cash' || order.paymentStatus === 'paid' || order.paymentStatus === 'refunded';
}

/** Prisma filter matching `isOnBoard`. */
export const ON_BOARD_WHERE: Prisma.OrderWhereInput = {
  OR: [{ paymentMethod: 'cash' }, { paymentStatus: { in: ['paid', 'refunded'] } }],
};

/**
 * Broadcasts an order change: the customer / guest tracking page (`order.updated`) and, when the
 * order is on the board, the venue board (`order.created` for a new card, `order.updated` otherwise).
 * The customer channel never carries the phone number or the access token.
 */
export function publishOrder(order: OrderRow, kind: 'created' | 'updated', paymentId?: string | null): void {
  const at = clockNow().toISOString();
  publish(channels.order(order.id), 'order.updated', {
    type: 'order.updated',
    order: toOrderDto(order, { paymentId }),
    at,
  });
  if (isOnBoard(order)) {
    publish(channels.venueOrders(order.venueId), `order.${kind}`, {
      type: `order.${kind}`,
      order: toOrderDto(order, { staff: true, paymentId }),
      at,
    });
  }
}
