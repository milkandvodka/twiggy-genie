import { readJson, userRoute } from '@/lib/http';
import { listOrders, placeOrder } from '@/lib/orders';
import type { PlaceInput } from '@/lib/schemas';

export const GET = userRoute(({ db, user }) => listOrders(db, user));
export const POST = userRoute(async ({ db, user, request }) => placeOrder(db, user, (await readJson(request)) as PlaceInput));
