import { userRoute } from '@/lib/http';
import { previewOrder } from '@/lib/orders';

export const POST = userRoute(({ db, user }) => previewOrder(db, user));
