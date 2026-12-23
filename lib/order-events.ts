import type { User } from './auth';
import type { Db } from './db';
import { trackOrder } from './orders';

/**
 * Server-sent events for one order: its state now, then again whenever the status or the minutes left change.
 * ponytail: one small query every 2 s per open page. Postgres LISTEN/NOTIFY if thousands of people watch at once.
 */
export async function orderEvents(db: Db, user: User, orderId: string, pollMs = 2000): Promise<ReadableStream<Uint8Array>> {
  let order = await trackOrder(db, user, orderId); // before the stream starts, so someone else's order is a plain 404
  let open = true;
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
      try {
        send();
        while (open && order.status !== 'DELIVERED' && order.status !== 'CANCELLED') {
          await new Promise(resolve => setTimeout(resolve, pollMs));
          if (!open) return;
          const next = await trackOrder(db, user, orderId);
          const changed = next.status !== order.status || next.arrives_in_minutes !== order.arrives_in_minutes;
          order = next;
          if (changed && open) send();
        }
        if (open) controller.close();
      } catch (error) {
        if (open) controller.error(error);
      }
    },
    cancel() {
      open = false;
    },
  });
}
