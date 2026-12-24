/** The two endpoints the automated tests use: POST /api/eval/token and /mcp. */
import { createMcpHandler, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/server';
import { createEvalUser, userFromToken } from './auth';
import type { Db } from './db';
import { AppError } from './errors';
import { bearerToken, errorResponse, readJson } from './http';
import { limit } from './limits';
import { buildServer } from './mcp';

export async function handleEvalToken(db: Db, request: Request): Promise<Response> {
  try {
    await limit(db, request, 'eval_token');
    const { token } = await createEvalUser(db, await readJson(request));
    return Response.json({ token });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Browser-based MCP clients need these. Safe for any origin: access takes a bearer token, never a cookie. */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*, Authorization',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version',
};

/** Streamable HTTP. Stateless: the bearer token says who is calling, and a server is built for that user alone. */
export async function handleMcp(db: Db, request: Request): Promise<Response> {
  let response: Response;
  try {
    const token = bearerToken(request);
    const identity = token ? await userFromToken(db, token) : null;
    if (identity?.kind !== 'mcp') {
      response = errorResponse(new AppError('UNAUTHORIZED', 'Send a Twiggy MCP token as "Authorization: Bearer <token>". Get one from your profile page or POST /api/eval/token.'));
      // Assistants that can log in by themselves follow this address and find the rest.
      const start = getOAuthProtectedResourceMetadataUrl(new URL('/mcp', request.url));
      response.headers.set('WWW-Authenticate', `Bearer error="invalid_token", resource_metadata="${start}"`);
    } else {
      const { user } = identity;
      response = await createMcpHandler(() => buildServer(db, user)).fetch(request);
    }
  } catch (error) {
    response = errorResponse(error);
  }
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}
