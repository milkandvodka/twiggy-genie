import { signup } from '@/lib/auth';
import { publicRoute, readJson } from '@/lib/http';
import { limit } from '@/lib/limits';
import { startSession } from '@/lib/session';

export const POST = publicRoute(async ({ db, request }) => {
  await limit(db, request, 'signup');
  return startSession(db, await signup(db, await readJson(request)));
});
