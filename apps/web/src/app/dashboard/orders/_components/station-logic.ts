import type { OrderView } from '@/server/orders/dto';

export type StationMode = 'waiter' | 'pos' | 'prep';
export type Table = { id: string; label: string; zone: string | null; qrToken: string };

export function due(order: OrderView) {
  return (
    order.paymentMethod === 'cash' &&
    order.paymentStatus === 'pending' &&
    order.status !== 'cancelled' &&
    order.status !== 'rejected'
  );
}

export function stationTickets(orders: OrderView[], mode: StationMode) {
  return orders
    .filter((order) => {
      if (order.status === 'cancelled' || order.status === 'rejected') return false;
      if (mode === 'prep') return ['pending', 'accepted', 'preparing'].includes(order.status);
      if (mode === 'waiter') return !!order.table && (order.status !== 'served' || due(order));
      return true;
    })
    .sort((a, b) => {
      if (mode === 'pos') {
        const payment = Number(due(b)) - Number(due(a));
        if (payment) return payment;
        if (!due(a)) return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }
      if (mode === 'waiter') {
        const priority = Number(b.status === 'ready') - Number(a.status === 'ready');
        if (priority) return priority;
      }
      return Date.parse(a.createdAt) - Date.parse(b.createdAt);
    });
}

// A ticket is the unit of readiness. Never hide the other items of a mixed order.
export function sectionMatch(order: OrderView, ids: Set<string>) {
  const items = order.items.filter((i) => !i.unavailable);
  const matches = items.filter((i) => i.itemId && ids.has(i.itemId)).length;
  return { matches: matches > 0, mixed: matches > 0 && matches < items.length };
}

// Distribute the remainder one millime at a time. No fractional currency.
export function splitAmounts(total: number, people: number) {
  const amount = Math.floor(total / people);
  const extra = total % people;
  return [
    { count: people - extra, amount },
    { count: extra, amount: amount + 1 },
  ].filter((p) => p.count);
}
