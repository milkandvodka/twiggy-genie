import { userRoute } from '@/lib/http';
import { orderEvents } from '@/lib/order-events';

/** The browser reconnects by itself if this ends before the order does. */
export const maxDuration = 300;

export const GET = userRoute(async ({ db, user, params }) =>
  new Response(await orderEvents(db, user, params.id), {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' },
  }));
