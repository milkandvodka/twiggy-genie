import { addToGroup, viewGroup } from '@/lib/group';
import { publicRoute, readJson } from '@/lib/http';

/** For friends: no account needed, the code in the link is the permission. */
export const GET = publicRoute(({ db, params }) => viewGroup(db, params.code));
export const POST = publicRoute(async ({ db, params, request }) => {
  await addToGroup(db, params.code, (await readJson(request)) as Parameters<typeof addToGroup>[2]);
  return viewGroup(db, params.code);
});
