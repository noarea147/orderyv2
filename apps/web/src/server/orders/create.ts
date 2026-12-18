/**
 * `POST /orders` — places an order from the QR web menu (guest or signed in) or the mobile app.
 *
 * Every rule is enforced here, never trusted from the client: venue published + plan has ordering
 * + venue toggle + mode toggle, table from the QR token for dine-in, opening hours (now for dine-in
 * and ASAP pickup, at the requested time for scheduled pickup, which must also respect the prep
 * time), item / variant / option validation and price recomputation, minimum order, idempotency.
 */
import { createHash } from 'node:crypto';
import { prisma, type Prisma } from '@ordery/db';
import {
  getZonedParts,
  localDayBounds,
  randomToken,
  toLocalDate,
  type OrderCreateInput,
} from '@ordery/shared';
import { trackEvent } from '../analytics';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { log } from '../logger';
import { createPayment, initPayment, settlePayment } from '../payments';
import { loadHours, openStatusOf } from '../public/hours';
import { planHasOrdering } from '../public/venue';
import { loadOrder, publishOrder, toOrderDto, type OrderRow, type OrderView } from './dto';
import { notifyStaffNewOrder } from './notify';
import { priceOrder, type CatalogItem } from './pricing';

/** Scheduled pickup may be at most this far ahead. */
export const MAX_PICKUP_AHEAD_MS = 24 * 3600_000;
/** Clock skew tolerated between the client's pickup slot and the server's "now + prep time". */
const PICKUP_TOLERANCE_MS = 2 * 60_000;

export interface CreateOrderContext {
  /** Set only by the authorized business endpoint. Staff are never the customer. */
  staffEntry?: boolean;
  auth: AuthContext;
  now: Date;
  /** `https://host` the request came in on (Konnect return / webhook URLs). */
  origin: string;
  idempotencyKey?: string | null;
  /** May contain `{orderId}` and `{accessToken}`: the client cannot know them before the order exists. */
  returnUrl?: string | null;
}

export interface CreateOrderResult {
  order: OrderView;
  /** False when an earlier request with the same idempotency key already created it. */
  created: boolean;
}

function fieldError(field: string, message: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Please check the highlighted fields', {
    details: { fieldErrors: { [field]: [message] } },
  });
}

/** Loads the orderable catalog for the requested item ids (only items of this venue's menus). */
export async function loadCatalog(venueId: string, itemIds: string[]): Promise<Map<string, CatalogItem>> {
  const rows = await prisma.menuItem.findMany({
    where: { id: { in: [...new Set(itemIds)] }, section: { menu: { venueId } } },
    select: {
      id: true,
      name: true,
      priceMillimes: true,
      available: true,
      section: { select: { menu: { select: { activeFrom: true, activeTo: true } } } },
      variants: { select: { id: true, name: true, nameAr: true, nameEn: true, priceMillimes: true } },
      options: {
        select: {
          id: true,
          group: true,
          groupAr: true,
          groupEn: true,
          name: true,
          nameAr: true,
          nameEn: true,
          extraMillimes: true,
          maxSelectable: true,
        },
      },
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        name: row.name,
        priceMillimes: row.priceMillimes,
        available: row.available,
        menuActiveFrom: row.section.menu.activeFrom,
        menuActiveTo: row.section.menu.activeTo,
        variants: row.variants,
        options: row.options,
      },
    ]),
  );
}

/** Daily order number: a letter that changes every day + a counter ("C07"). */
function orderNumber(now: Date, countToday: number): string {
  const p = getZonedParts(now);
  const dayOfYear = Math.floor(
    (Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(p.year, 0, 1)) / 86_400_000,
  );
  const letter = String.fromCharCode(65 + (dayOfYear % 26));
  return `${letter}${String(countToday + 1).padStart(2, '0')}`;
}

async function assertOpenAt(venueId: string, at: Date, reason: 'now' | 'pickup'): Promise<void> {
  const bundle = await loadHours([venueId], at);
  const status = openStatusOf(venueId, bundle);
  // A venue that has not entered any hours yet is not blocked (its staff controls the toggle).
  if (status.isOpen || status.reason === 'no_hours') return;
  throw new ApiError(
    'VENUE_CLOSED',
    reason === 'now' ? 'This venue is closed right now' : 'The venue is closed at this pickup time',
    {
      details: {
        reason: reason === 'now' ? 'closed_now' : 'closed_at_pickup',
        opensAt: status.opensAt ? status.opensAt.toISOString() : null,
      },
    },
  );
}

/**
 * What makes two requests "the same order": a retry with the same key but another cart, mode or
 * payment method is a new order, never answered with the earlier one.
 */
function requestFingerprint(input: OrderCreateInput): string {
  const payload = [
    input.type,
    input.qrToken ?? null,
    input.paymentMethod,
    input.pickupAt ? input.pickupAt.toISOString() : null,
    input.note?.trim() || null,
    input.guestName?.trim() || null,
    input.guestPhone ?? null,
    input.items.map((i) => [i.itemId, i.variantId ?? null, [...(i.optionIds ?? [])].sort(), i.qty, i.note?.trim() || null]),
  ];
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

/**
 * Opens the Konnect page of an order that is not paid yet. When the gateway cannot be reached the
 * order is closed again (the venue never saw it) and its idempotency key released, so the customer
 * can try again or choose cash; the error is passed on.
 */
async function startOnlinePayment(
  order: OrderRow,
  paymentId: string,
  ctx: CreateOrderContext,
  qrToken: string | null | undefined,
): Promise<string | null> {
  const user = ctx.auth.user;
  try {
    let template = ctx.returnUrl;
    if (!template) {
      const token =
        qrToken ??
        (await prisma.venue.findUnique({ where: { id: order.venueId }, select: { qrToken: true } }))?.qrToken ??
        '';
      template = `/q/${token}/order/{orderId}?t={accessToken}`;
    }
    const payment = await initPayment(paymentId, {
      origin: ctx.origin,
      returnUrl: template
        .replaceAll('{orderId}', encodeURIComponent(order.id))
        .replaceAll('{accessToken}', encodeURIComponent(order.accessToken)),
      payer: {
        name: order.guestName ?? user?.name ?? null,
        email: user?.email ?? null,
        phone: order.guestPhone ?? user?.phone ?? null,
      },
    });
    return payment.paymentUrl;
  } catch (error) {
    try {
      // The order payment hook cancels the (still unseen) order.
      await settlePayment(paymentId, 'cancelled', { reason: 'init_failed' });
      await prisma.order.updateMany({
        where: { id: order.id, paymentStatus: { not: 'paid' } },
        data: { idempotencyKey: null },
      });
    } catch (cleanupError) {
      log().error({ err: cleanupError, orderId: order.id }, 'could not close an order whose payment page failed');
    }
    throw error;
  }
}

async function replay(
  key: string,
  ctx: CreateOrderContext,
  qrToken: string | null | undefined,
): Promise<CreateOrderResult | null> {
  const { auth } = ctx;
  const existing = await prisma.order.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
  if (!existing) return null;
  const order = await loadOrder(existing.id);
  if (!order) return null;
  // The key is a client secret; only refuse when a different signed-in user replays it.
  if (order.userId && auth.user && order.userId !== auth.user.id) {
    throw new ApiError('CONFLICT', 'This idempotency key was already used');
  }
  const payment = await prisma.payment.findFirst({
    where: { purpose: 'order', refId: order.id },
    orderBy: { createdAt: 'desc' },
  });
  let paymentUrl = payment?.status === 'pending' ? payment.paymentUrl : null;
  // The first attempt stopped between saving the order and opening its payment page.
  if (payment?.status === 'pending' && payment.provider === 'konnect' && !paymentUrl && order.status === 'pending') {
    paymentUrl = await startOnlinePayment(order, payment.id, ctx, qrToken);
  }
  return {
    order: toOrderDto(order, { accessToken: true, paymentId: payment?.id ?? null, paymentUrl }),
    created: false,
  };
}

export async function createOrder(input: OrderCreateInput, ctx: CreateOrderContext): Promise<CreateOrderResult> {
  const { auth, now } = ctx;
  const user = ctx.staffEntry ? null : auth.user;
  if (auth.user?.banned) throw new ApiError('FORBIDDEN', 'This account cannot place orders');

  const rawKey = (ctx.idempotencyKey ?? input.idempotencyKey ?? '').trim();
  if (rawKey && (rawKey.length < 8 || rawKey.length > 80)) throw fieldError('idempotencyKey', 'invalid');
  const scope = ctx.staffEntry ? `staff:${auth.user?.id}:` : '';
  const key = rawKey ? `${scope}${input.venueId}:${rawKey}:${requestFingerprint(input)}` : null;
  if (key) {
    const previous = await replay(key, ctx, input.qrToken);
    if (previous) return previous;
  }

  const venue = await prisma.venue.findUnique({
    where: { id: input.venueId },
    select: {
      id: true,
      status: true,
      qrToken: true,
      acceptOrders: true,
      acceptDineIn: true,
      acceptPickup: true,
      minOrderMillimes: true,
      pickupPrepMinutes: true,
      businessId: true,
      business: { select: { plan: { select: { code: true, limits: true } } } },
    },
  });
  if (!venue || venue.status !== 'published') throw new ApiError('NOT_FOUND', 'Venue not found');
  if (!planHasOrdering(venue.business.plan)) {
    throw new ApiError('ORDERING_DISABLED', 'This venue does not take orders online', {
      details: { reason: 'plan' },
    });
  }
  if (!venue.acceptOrders) {
    throw new ApiError('ORDERING_DISABLED', 'This venue is not taking orders right now', {
      details: { reason: 'paused' },
    });
  }
  if (input.type === 'dine_in' && !venue.acceptDineIn) {
    throw new ApiError('ORDERING_DISABLED', 'Table ordering is off right now', {
      details: { reason: 'dine_in_off' },
    });
  }
  if (input.type === 'pickup' && !venue.acceptPickup) {
    throw new ApiError('ORDERING_DISABLED', 'Pickup ordering is off right now', {
      details: { reason: 'pickup_off' },
    });
  }

  // Table: dine-in needs a table QR of this venue (the general venue QR has no table).
  let tableId: string | null = null;
  if (input.type === 'dine_in') {
    const table = input.qrToken
      ? await prisma.table.findUnique({ where: { qrToken: input.qrToken }, select: { id: true, venueId: true } })
      : null;
    if (!table || table.venueId !== venue.id) {
      throw new ApiError('BAD_REQUEST', 'Scan the QR code on your table to order at the table', {
        details: { reason: 'table_required', fieldErrors: { qrToken: ['table_required'] } },
      });
    }
    tableId = table.id;
  }

  // The validated table QR identifies where to serve a dine-in guest.
  if (input.type === 'pickup' && !user && !ctx.staffEntry) {
    if (!input.guestName) throw fieldError('guestName', 'required');
    if (!input.guestPhone) throw fieldError('guestPhone', 'required');
  }

  // Hours and pickup time.
  let pickupAt: Date | null = null;
  if (input.type === 'pickup' && input.pickupAt) {
    pickupAt = input.pickupAt;
    const earliest = now.getTime() + venue.pickupPrepMinutes * 60_000 - PICKUP_TOLERANCE_MS;
    if (pickupAt.getTime() < earliest) {
      throw new ApiError('VALIDATION_ERROR', 'This pickup time is too early', {
        details: {
          fieldErrors: { pickupAt: ['too_early'] },
          earliest: new Date(earliest + PICKUP_TOLERANCE_MS).toISOString(),
        },
      });
    }
    if (pickupAt.getTime() > now.getTime() + MAX_PICKUP_AHEAD_MS) {
      throw fieldError('pickupAt', 'too_late');
    }
    await assertOpenAt(venue.id, pickupAt, 'pickup');
  } else {
    await assertOpenAt(venue.id, now, 'now');
  }

  // Prices: recomputed from the menu, never taken from the client.
  const catalog = await loadCatalog(venue.id, input.items.map((i) => i.itemId));
  // A scheduled pickup is served at its pickup time: that is when its menu must be on.
  const priced = priceOrder(catalog, input.items, pickupAt ?? now);
  if (priced.totalMillimes < venue.minOrderMillimes) {
    throw new ApiError('BAD_REQUEST', 'The minimum order is not reached', {
      details: { reason: 'min_order', minOrderMillimes: venue.minOrderMillimes, totalMillimes: priced.totalMillimes },
    });
  }

  const dayBounds = localDayBounds(toLocalDate(now));
  let created: { orderId: string; paymentId: string | null; replayed: boolean };
  try {
    created = await prisma.$transaction(async (tx) => {
      // One writer per venue at a time: daily numbers stay unique and idempotent retries serialize.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${venue.id}))`;
      if (key) {
        const dup = await tx.order.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
        if (dup) return { orderId: dup.id, paymentId: null, replayed: true };
      }
      const countToday = await tx.order.count({
        where: { venueId: venue.id, createdAt: { gte: dayBounds.start, lt: dayBounds.end } },
      });
      const order = await tx.order.create({
        data: {
          number: orderNumber(now, countToday),
          venueId: venue.id,
          tableId,
          userId: user?.id ?? null,
          type: input.type,
          note: input.note?.trim() || null,
          totalMillimes: priced.totalMillimes,
          paymentMethod: input.paymentMethod,
          paymentStatus: priced.totalMillimes === 0 ? 'paid' : 'pending',
          guestName: input.guestName?.trim() || null,
          guestPhone: input.guestPhone ?? null,
          pickupAt,
          accessToken: randomToken(24),
          idempotencyKey: key,
          createdAt: now,
          items: {
            create: priced.lines.map((line) => ({
              itemId: line.itemId,
              variantId: line.variantId,
              nameSnapshot: line.nameSnapshot,
              nameTranslations: line.nameTranslations as Prisma.InputJsonValue,
              options: line.options as unknown as Prisma.InputJsonValue,
              unitMillimes: line.unitMillimes,
              qty: line.qty,
              note: line.note,
            })),
          },
        },
        select: { id: true },
      });
      let paymentId: string | null = null;
      if (priced.totalMillimes > 0) {
        const payment = await createPayment({
          purpose: 'order',
          refId: order.id,
          amountMillimes: priced.totalMillimes,
          provider: input.paymentMethod,
          userId: user?.id ?? null,
          businessId: venue.businessId,
          db: tx,
        });
        paymentId = payment.id;
      }
      return { orderId: order.id, paymentId, replayed: false };
    });
  } catch (error) {
    // Two concurrent first attempts with the same key: the loser returns the winner's order.
    if (key && (error as { code?: string }).code === 'P2002') {
      const previous = await replay(key, ctx, input.qrToken);
      if (previous) return previous;
    }
    throw error;
  }

  if (created.replayed && key) {
    // A concurrent retry with the same key created it while we waited for the lock.
    const previous = await replay(key, ctx, input.qrToken);
    if (previous) return previous;
  }
  const order = (await loadOrder(created.orderId)) as OrderRow;

  let paymentUrl: string | null = null;
  if (created.paymentId && input.paymentMethod === 'konnect') {
    paymentUrl = await startOnlinePayment(order, created.paymentId, ctx, input.qrToken ?? venue.qrToken);
  }

  trackEvent({
    venueId: venue.id,
    type: 'order_placed',
    source: ctx.staffEntry ? 'web' : auth.via === 'bearer' ? 'app' : input.qrToken ? 'qr' : 'web',
    tableId,
    meta: { orderId: order.id, totalMillimes: order.totalMillimes },
    at: now,
  });

  publishOrder(order, 'created', created.paymentId);
  // Konnect orders reach the board (and the staff notification) once paid — see payment-hooks.
  if (input.paymentMethod === 'cash' || order.paymentStatus === 'paid') {
    await notifyStaffNewOrder(order);
  }

  return {
    order: toOrderDto(order, { accessToken: true, paymentId: created.paymentId, paymentUrl }),
    created: true,
  };
}
