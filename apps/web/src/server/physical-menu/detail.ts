/** Full order detail for the dashboard / admin views. */
import { prisma } from '@ordery/db';
import { ApiError } from '../errors';
import { toPaymentDto } from '../payments';
import {
  ORDER_INCLUDE,
  latestPayment,
  loadOrderRow,
  orderTimeline,
  toOrderView,
  type PhysicalMenuOrderView,
  type TimelineStep,
} from './orders';

export interface PhysicalMenuOrderDetail extends PhysicalMenuOrderView {
  timeline: TimelineStep[];
  payment: ReturnType<typeof toPaymentDto> | null;
  refills: PhysicalMenuOrderView[];
  parent: { id: string; templateName: string | null; size: string } | null;
}

export async function orderDetail(id: string): Promise<PhysicalMenuOrderDetail> {
  const row = await loadOrderRow(id);
  if (!row) throw new ApiError('NOT_FOUND', 'Physical menu order not found');
  const [payment, timeline, refills, parent] = await Promise.all([
    latestPayment(id),
    orderTimeline(row),
    prisma.physicalMenuOrder.findMany({
      where: { parentOrderId: id },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    }),
    row.parentOrderId
      ? prisma.physicalMenuOrder.findUnique({
          where: { id: row.parentOrderId },
          select: { id: true, size: true, template: { select: { name: true } } },
        })
      : Promise.resolve(null),
  ]);
  return {
    ...toOrderView(row, payment),
    timeline,
    payment: payment ? toPaymentDto(payment) : null,
    refills: refills.map((r) => toOrderView(r)),
    parent: parent ? { id: parent.id, templateName: parent.template?.name ?? null, size: parent.size } : null,
  };
}
