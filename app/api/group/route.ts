import { createGroupLink, endGroupLink } from '@/lib/group';
import { userRoute } from '@/lib/http';

/** For the host: start and end sharing. */
export const POST = userRoute(({ db, user }) => createGroupLink(db, user));
export const DELETE = userRoute(async ({ db, user }) => {
  await endGroupLink(db, user);
  return { ok: true };
});
