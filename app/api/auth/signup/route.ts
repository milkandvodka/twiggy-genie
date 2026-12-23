import { signup } from '@/lib/auth';
import { publicRoute, readJson } from '@/lib/http';
import { startSession } from '@/lib/session';

export const POST = publicRoute(async ({ db, request }) => startSession(db, await signup(db, await readJson(request))));
