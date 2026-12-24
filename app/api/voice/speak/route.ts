import { readJson, userRoute } from '@/lib/http';
import { speak } from '@/lib/voice';

export const POST = userRoute(async ({ db, user, request }) =>
  new Response(await speak(db, user, await readJson(request)), { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } }));
