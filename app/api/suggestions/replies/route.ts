import { userRoute } from '@/lib/http';
import { nextReplies } from '@/lib/suggestions';

export const GET = userRoute(({ db, user }) => nextReplies(db, user));
