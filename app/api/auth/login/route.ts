import { login } from '@/lib/auth';
import { publicRoute, readJson } from '@/lib/http';
import { limit } from '@/lib/limits';
import { startSession } from '@/lib/session';

export const POST = publicRoute(async ({ db, request }) => {
  await limit(db, request, 'login');
  return startSession(db, await login(db, await readJson(request)));
});
