/**
 * The order-status simulator. An order's whole timeline is worked out when it is placed; its status is then just
 * a question of what time it is. Nothing runs in the background, so nothing can crash, lag or be lost.
 */
import type { Order } from './schemas';

export interface Timeline {
  placed_at: Date;
  accepted_at: Date;
  preparing_at: Date;
  out_for_delivery_at: Date;
  delivered_at: Date;
}

const MINUTE = 60_000;

/** How many times faster than real time orders move. At 15, a 35-minute delivery takes 2 minutes 20 seconds. */
export const simulationSpeed = () => Number(process.env.ORDER_SIM_SPEED) || 15;

export function schedule(placedAt: Date, minutes: { prep: number; travel: number }, speed: number): Timeline {
  const after = (m: number) => new Date(placedAt.getTime() + (m * MINUTE) / speed);
  return {
    placed_at: placedAt,
    accepted_at: after(1),
    preparing_at: after(2),
    out_for_delivery_at: after(minutes.prep),
    delivered_at: after(minutes.prep + minutes.travel),
  };
}

export function statusAt(order: Timeline & { cancelled_at: Date | null }, now: Date): Order['status'] {
  if (order.cancelled_at) return 'CANCELLED';
  if (now >= order.delivered_at) return 'DELIVERED';
  if (now >= order.out_for_delivery_at) return 'OUT_FOR_DELIVERY';
  if (now >= order.preparing_at) return 'PREPARING';
  if (now >= order.accepted_at) return 'ACCEPTED';
  return 'PLACED';
}
