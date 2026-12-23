import { userRoute } from '@/lib/http';
import { cancelOrder } from '@/lib/orders';

export const POST = userRoute(({ db, user, params }) => cancelOrder(db, user, params.id));
