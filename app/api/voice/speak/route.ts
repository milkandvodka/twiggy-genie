import { readJson, userRoute } from '@/lib/http';
import { speak } from '@/lib/voice';

export const POST = userRoute(async ({ db, user, request }) => {
  const body = (await readJson(request)) as { text?: unknown } | null;
  return new Response(await speak(db, user, body?.text), { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
});
