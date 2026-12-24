/** The two OAuth endpoints that assistants call themselves: errors in OAuth's own form, and answers that nobody caches. */
import { getDb, type Db } from './db';
import { AppError } from './errors';
import { describe } from './mcp';
import { CORS } from './mcp-http';
import { OAuthError } from './oauth';

export function oauthRoute(handler: (db: Db, request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const response = await handler(getDb(), request).catch(error => {
      if (error instanceof OAuthError) return Response.json({ error: error.error, error_description: error.message }, { status: 400 });
      const { message } = describe(error);
      return error instanceof AppError
        ? Response.json({ error: error.code === 'RATE_LIMITED' ? 'temporarily_unavailable' : 'invalid_request', error_description: message }, { status: error.status })
        : Response.json({ error: 'server_error', error_description: message }, { status: 500 });
    });
    for (const [name, value] of Object.entries({ ...CORS, 'Cache-Control': 'no-store' })) response.headers.set(name, value);
    return response;
  };
}

export const oauthPreflight = () => new Response(null, { status: 204, headers: CORS });
