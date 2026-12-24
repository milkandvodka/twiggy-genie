import { exchange } from '@/lib/oauth';
import { oauthPreflight, oauthRoute } from '@/lib/oauth-http';

export const POST = oauthRoute(async (db, request) => Response.json(await exchange(db, Object.fromEntries(new URLSearchParams(await request.text())))));
export const OPTIONS = oauthPreflight;
