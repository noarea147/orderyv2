/** Admin fulfilment of physical menu orders (spec §8.6) and template management. */
import { prisma, type PhysicalMenuStatus, type Prisma } from '@ordery/db';
import { buildPartnerSpec } from '@ordery/pdf';
import {
  PHYSICAL_MENU_ADMIN_STATUSES,
  canTransitionPhysicalMenu,
  partnerSpecSchema,
  type ShippingAddress,
} from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { confirmCashPayment, markRefunded } from '../payments';
import { log } from '../logger';
import { notifyStatus } from './notify';
import { loadOrderRow, orderFile, readKit, type OrderRow } from './orders';
import { creditRefillTiles } from './swap';
import { sizeInputOf, toPdfTemplate } from './templates';
import { createZip } from './zip';

/**
 * Admin status change, validated against `PHYSICAL_MENU_STATUS_TRANSITIONS` and limited to
 * production / shipping / delivery / cancellation. Side effects: shipped/delivered dates, cash
 * on delivery confirmed at delivery, refill tiles credited to the menu's spare kit, Konnect
 * payment marked refunded when a paid order is cancelled; owner notified (in-app + email).
 */
export async function adminUpdateOrder(
  auth: AuthContext,
  id: string,
  input: { status?: PhysicalMenuStatus; trackingNote?: string | null },
  at: Date,
): Promise<OrderRow> {
  const order = await loadOrderRow(id);
  if (!order) throw new ApiError('NOT_FOUND', 'Physical menu order not found');
  const to = input.status && input.status !== order.status ? input.status : null;
  if (to) {
    if (!PHYSICAL_MENU_ADMIN_STATUSES.includes(to) || !canTransitionPhysicalMenu(order.status, to)) {
      throw new ApiError('INVALID_TRANSITION', `Cannot go from ${order.status} to ${to}`, {
        details: { from: order.status, to },
      });
    }
  }
  const data: Prisma.PhysicalMenuOrderUpdateInput = {};
  if (input.trackingNote !== undefined) data.trackingNote = input.trackingNote?.trim() || null;
  if (to) {
    data.status = to;
    if (to === 'shipped') data.shippedAt = at;
    if (to === 'delivered') data.deliveredAt = at;
  }
  if (Object.keys(data).length === 0) return order;
  const updated = await prisma.physicalMenuOrder.updateMany({
    where: { id, status: order.status },
    data: data as Prisma.PhysicalMenuOrderUpdateManyMutationInput,
  });
  if (updated.count === 0) throw new ApiError('CONFLICT', 'The order changed meanwhile, reload it');
  await audit(auth, to ? 'physical_menu.status' : 'physical_menu.tracking_note', 'physical_menu_order', id, {
    ...(to ? { status: { from: order.status, to } } : {}),
    ...(input.trackingNote !== undefined ? { trackingNote: { from: order.trackingNote, to: data.trackingNote } } : {}),
  });
  if (to) {
    const payments = await prisma.payment.findMany({
      where: { purpose: 'physical_menu', refId: id },
      orderBy: { createdAt: 'desc' },
    });
    if (to === 'delivered') {
      const cash = payments.find((p) => p.provider === 'cash' && p.status === 'pending');
      if (cash) await confirmCashPayment(cash.id);
      if (order.kind === 'refill_kit') await creditRefillTiles(id);
    }
    if (to === 'cancelled') {
      for (const p of payments) {
        if (p.status === 'pending') await prisma.payment.update({ where: { id: p.id }, data: { status: 'cancelled' } });
        else if (p.status === 'paid') {
          try {
            await markRefunded(p.id);
          } catch (err) {
            log().warn({ err, paymentId: p.id }, 'refund bookkeeping failed');
          }
        }
      }
      await prisma.physicalMenuOrder.update({
        where: { id },
        data: { paymentStatus: payments.some((p) => p.status === 'paid') ? 'refunded' : 'cancelled' },
      });
    }
    await notifyStatus(id, to);
  }
  return (await loadOrderRow(id)) as OrderRow;
}

export function safeName(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'order'
  );
}

/** Partner export: print PDF + tile sheet PDF + JSON spec, zipped. */
export async function partnerExport(order: OrderRow): Promise<{ zip: Buffer; filename: string }> {
  const kit = readKit(order.digitKit);
  if (!kit) throw new ApiError('CONFLICT', 'This order has no digit kit yet');
  const ref = order.id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
  const base = `ordery-${safeName(order.venue.name)}-${ref}`;
  const address = (order.shippingAddress as ShippingAddress | null) ?? null;
  const tiles = await orderFile(order, 'tiles');
  const entries: { name: string; data: Buffer | string }[] = [];
  if (order.kind === 'menu' && order.template) {
    const menu = await orderFile(order, 'menu');
    const spec = buildPartnerSpec({
      orderId: order.id,
      venueName: order.venue.name,
      template: toPdfTemplate(order.template),
      size: sizeInputOf(order.size, order.customSizeMm),
      material: order.material as 'pvc_forex',
      quantity: order.quantity,
      digitKit: kit,
      shippingAddress: address,
      files: { menuPdf: 'menu.pdf', tileSheetPdf: 'tiles.pdf' },
    });
    partnerSpecSchema.parse(spec);
    entries.push({ name: 'menu.pdf', data: menu }, { name: 'tiles.pdf', data: tiles });
    entries.push({ name: 'spec.json', data: JSON.stringify({ kind: 'menu', ...spec }, null, 2) });
  } else {
    const tileMm = order.template ? toPdfTemplate(order.template).layout.tileMm : null;
    entries.push({ name: 'tiles.pdf', data: tiles });
    entries.push({
      name: 'spec.json',
      data: JSON.stringify(
        {
          kind: 'refill_kit',
          orderId: order.id,
          parentOrderId: order.parentOrderId,
          venueName: order.venue.name,
          tileMm,
          tileCounts: kit.total,
          totalTiles: kit.totalTiles,
          shippingAddress: address,
          files: { tileSheetPdf: 'tiles.pdf' },
        },
        null,
        2,
      ),
    });
  }
  return { zip: createZip(entries.map((e) => ({ name: `${base}/${e.name}`, data: e.data }))), filename: `${base}.zip` };
}

