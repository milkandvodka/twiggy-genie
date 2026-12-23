import { updateProfile } from '@/lib/auth';
import { readJson, userRoute } from '@/lib/http';

export const GET = userRoute(async ({ user }) => user);
export const PUT = userRoute(async ({ db, user, request }) => updateProfile(db, user, await readJson(request)), 'session');
