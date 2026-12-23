import { addToCart, clearCart, viewCart } from '@/lib/cart';
import { readJson, userRoute } from '@/lib/http';
import type { AddInput } from '@/lib/schemas';

export const GET = userRoute(({ db, user }) => viewCart(db, user));
export const POST = userRoute(async ({ db, user, request }) => addToCart(db, user, (await readJson(request)) as AddInput));
export const DELETE = userRoute(({ db, user }) => clearCart(db, user));
