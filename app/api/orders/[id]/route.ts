import { userRoute } from '@/lib/http';
import { trackOrder } from '@/lib/orders';

export const GET = userRoute(({ db, user, params }) => trackOrder(db, user, params.id));
