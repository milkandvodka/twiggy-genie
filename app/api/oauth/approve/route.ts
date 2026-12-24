import { readJson, userRoute } from '@/lib/http';
import { approve } from '@/lib/oauth';

/** Only from our own page, with the login cookie: an MCP token can't approve further access. */
export const POST = userRoute(async ({ db, user, request }) => ({ to: await approve(db, new URL(request.url).origin, user, await readJson(request)) }), 'session');
