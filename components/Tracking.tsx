'use client';
import { useEffect, useState } from 'react';
import { announceChange, api } from '@/lib/client';
import type { Order } from '@/lib/schemas';
import { rupees } from './marks';

const NOW: Record<Order['status'], string> = {
  PLACED: 'Waiting for the restaurant',
  ACCEPTED: 'Restaurant has accepted',
  PREPARING: 'Being cooked',
  OUT_FOR_DELIVERY: 'On the way to you',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

/** An order that updates itself. The server pushes every change. */
export function Tracking({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [problem, setProblem] = useState('');
  const finished = order.status === 'DELIVERED' || order.status === 'CANCELLED';

  useEffect(() => {
    if (finished) return;
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = e => setOrder(JSON.parse(e.data));
    return () => events.close();
  }, [initial.order_id, finished]);

  const cancel = () =>
    api<Order>(`/api/orders/${order.order_id}/cancel`, 'POST').then(o => (setOrder(o), announceChange()), e => setProblem(e.message));

  const done = order.timeline.filter(t => t.done).length;
  return (
    <section className="max-w-md rounded-xl border border-steel-line bg-white p-4" aria-label={`Order ${order.order_id}`}>
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-display text-xl font-bold" aria-live="polite">{NOW[order.status]}</p>
        {!finished && <p className="shrink-0 tabular-nums text-ink-soft">{order.arrives_in_minutes} min</p>}
      </div>
      {order.status !== 'CANCELLED' && (
        <div className="mt-3 flex gap-1.5" role="img" aria-label={`Step ${done} of 5`}>
          {order.timeline.map(t => (
            <span key={t.status} className={`h-2 flex-1 rounded-full transition-colors duration-500 ${t.done ? 'bg-leaf' : 'bg-steel-line'}`} />
          ))}
        </div>
      )}
      <p className="mt-3 text-ink-soft">
        {order.items.map(i => `${i.quantity} × ${i.name}`).join(', ')} from {order.restaurant.name}. {rupees(order.total)}, to {order.address}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-sm text-ink-soft">{order.order_id}</p>
        {order.can_cancel && <button className="btn-text" onClick={cancel}>Cancel order</button>}
      </div>
      {problem && <p className="problem mt-2" role="alert">{problem}</p>}
    </section>
  );
}
