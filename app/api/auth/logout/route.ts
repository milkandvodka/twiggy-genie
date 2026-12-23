import { revokeToken } from '@/lib/auth';
import { sessionCookie, userRoute } from '@/lib/http';

export const POST = userRoute(async ({ db, user, identity }) => {
  await revokeToken(db, user.id, identity.tokenId);
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie('', 0) } });
}, 'session');
