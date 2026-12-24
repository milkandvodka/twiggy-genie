/** Shared by every HTTP route: who is calling, reading the body, and turning failures into JSON. */
import { userFromToken, type Identity, type TokenKind, type User } from './auth';
import { getDb, type Db } from './db';
import { AppError } from './errors';
import { describe } from './mcp';

export const SESSION_COOKIE = 'twiggy_session';

export function errorResponse(error: unknown): Response {
  return Response.json({ error: describe(error) }, { status: error instanceof AppError ? error.status : 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError('INVALID_INPUT', 'The request body is not valid JSON.');
  }
}

export function bearerToken(request: Request): string | null {
  const [scheme, token] = (request.headers.get('authorization') ?? '').split(' ').filter(Boolean);
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

function sessionToken(request: Request): string | null {
  // SameSite=Lax already keeps the cookie off cross-site POSTs. This refuses them even if a browser sends it.
  if (request.method !== 'GET' && request.headers.get('sec-fetch-site') === 'cross-site') return null;
  const cookies = (request.headers.get('cookie') ?? '').split(';').map(c => c.trim());
  return cookies.find(c => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) || null;
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  // Browsers treat http://localhost as secure, so the Secure flag works in development too.
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export interface Context {
  db: Db;
  user: User;
  identity: Identity;
  request: Request;
  /** The [id] or [code] part of the path. */
  params: Record<string, string>;
}

type NextContext = { params: Promise<Record<string, string>> };

/** A route for signed-in users. Accepts the session cookie or a bearer token, unless `only` narrows it. */
export function userRoute(handler: (ctx: Context) => Promise<unknown>, only?: TokenKind) {
  return async (request: Request, { params }: NextContext): Promise<Response> => {
    try {
      const db = getDb();
      const token = bearerToken(request) ?? sessionToken(request);
      const identity = token ? await userFromToken(db, token) : null;
      if (!identity || (only && identity.kind !== only)) throw new AppError('UNAUTHORIZED', 'Please log in.');
      const result = await handler({ db, user: identity.user, identity, request, params: await params });
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** A route anyone can call. */
export function publicRoute(handler: (ctx: Pick<Context, 'db' | 'request' | 'params'>) => Promise<unknown>) {
  return async (request: Request, { params }: NextContext): Promise<Response> => {
    try {
      const result = await handler({ db: getDb(), request, params: await params });
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
