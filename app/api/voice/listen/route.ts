import { userRoute } from '@/lib/http';
import { listen } from '@/lib/voice';

export const POST = userRoute(({ db, user }) => listen(db, user));
