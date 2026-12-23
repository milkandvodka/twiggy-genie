import { revokeToken } from '@/lib/auth';
import { userRoute } from '@/lib/http';

export const DELETE = userRoute(async ({ db, user, params }) => {
  await revokeToken(db, user.id, params.id);
  return { ok: true };
}, 'session');
