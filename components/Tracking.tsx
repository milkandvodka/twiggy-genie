'use client';
import { useEffect, useState } from 'react';
import { announceChange, api } from '@/lib/client';
import type { Order } from '@/lib/schemas';
import { CityView } from './CityView';
import { Check } from './icons';
import { DishImage, rupees } from './marks';

const NOW: Record<Order['status'], string> = {
  PLACED: 'Waiting for the restaurant',
  ACCEPTED: 'Restaurant has accepted',
  PREPARING: 'Being cooked',
  OUT_FOR_DELIVERY: 'On the way to you',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const STEP = { PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Cooking', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Here' };

/** An order that updates itself. The server pushes every change. With `city`, it can be watched on its way. */
export function Tracking({ initial, city = false }: { initial: Order; city?: boolean }) {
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
    <section className="card max-w-xl overflow-hidden" aria-label={`Order ${order.order_id}`}>
      {city && order.status !== 'CANCELLED' && <CityView order={order} />}
      <div className="px-5 pb-2 pt-4">
        <div className="flex items-baseline justify-between gap-4">
          <p key={order.status} className="pop font-display text-2xl font-extrabold" aria-live="polite">{NOW[order.status]}</p>
          {!finished && <p className="shrink-0 font-display text-2xl font-extrabold tabular-nums text-rani">{order.arrives_in_minutes} min</p>}
        </div>
        {!finished && (
          <ol className="mt-4 flex" aria-label={`Step ${done} of 5`}>
            {order.timeline.map((t, i) => (
              <li key={t.status} className="flex-1 text-center text-sm">
                <span className="flex items-center" aria-hidden="true">
                  <span className={`h-1.5 flex-1 transition-colors duration-500 ${i === 0 ? 'opacity-0' : t.done ? 'bg-leaf' : 'bg-line'}`} />
                  <span className={`grid size-7 place-items-center rounded-full transition-colors duration-500 ${t.done ? 'bg-leaf text-white' : 'bg-line'} ${i === done - 1 ? 'ripple' : ''}`}>{t.done && <Check className="size-4" strokeWidth={3.6} />}</span>
                  <span className={`h-1.5 flex-1 transition-colors duration-500 ${i === 4 ? 'opacity-0' : order.timeline[i + 1].done ? 'bg-leaf' : 'bg-line'}`} />
                </span>
                <span className={t.done ? 'font-semibold' : 'text-ink-soft'}>{STEP[t.status]}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-1 flex items-center gap-4">
          <div className="flex -space-x-7">{order.items.slice(0, 3).map(i => <DishImage key={i.dish_id} name={i.name} className="size-20" />)}</div>
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <strong>{order.items.map(i => `${i.quantity} × ${i.name}`).join(', ')}</strong><br />
            <span className="text-ink-soft">{order.restaurant.name}, {rupees(order.total)}, to {order.address}</span>
          </p>
        </div>
        <div className="flex min-h-11 items-center justify-between gap-4"><p className="text-ink-soft">{order.order_id}</p>{order.can_cancel && <button className="btn-text" onClick={cancel}>Cancel order</button>}</div>
        {problem && <p className="problem mt-2" role="alert">{problem}</p>}
      </div>
    </section>
  );
}
