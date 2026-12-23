import { activeGroupLink, createGroupLink, endGroupLink } from '@/lib/group';
import { userRoute } from '@/lib/http';

/** For the host: see, start and end sharing. */
export const GET = userRoute(({ db, user }) => activeGroupLink(db, user));
export const POST = userRoute(({ db, user }) => createGroupLink(db, user));
export const DELETE = userRoute(async ({ db, user }) => {
  await endGroupLink(db, user);
  return { ok: true };
});
