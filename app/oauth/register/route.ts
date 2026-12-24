import { readJson } from '@/lib/http';
import { limit } from '@/lib/limits';
import { oauthPreflight, oauthRoute } from '@/lib/oauth-http';
import { register } from '@/lib/oauth';

export const POST = oauthRoute(async (db, request) => {
  await limit(db, request, 'oauth_register');
  return Response.json(await register(db, await readJson(request)), { status: 201 });
});
export const OPTIONS = oauthPreflight;
