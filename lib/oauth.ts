/**
 * OAuth 2.1 for assistants that connect by themselves, such as Claude and ChatGPT: they register, send the user here
 * to log in and approve, and swap the resulting code for the same kind of MCP token that the profile page creates.
 * Codes last minutes, work once, and are useless without the PKCE secret that only the assistant has.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as z from 'zod';
import { issueToken, type User } from './auth';
import type { Db } from './db';
import { AppError } from './errors';
import { parse } from './profile';

const CODE_MINUTES = 5;
/** Links that open an installed app. Anything else, such as javascript:, could run code instead of going somewhere. */
const APP_LINKS = ['cursor:', 'vscode:', 'vscode-insiders:', 'claude:'];
const THIS_COMPUTER = ['localhost', '127.0.0.1', '[::1]'];

/** An error in the form that OAuth clients expect. */
export class OAuthError extends Error {
  constructor(readonly error: string, message: string) {
    super(message);
  }
}

const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** Where everything is, for clients that find their own way (RFC 9728 and RFC 8414). */
export function metadata(origin: string) {
  return {
    resource: { resource: `${origin}/mcp`, resource_name: 'Twiggy', authorization_servers: [origin], bearer_methods_supported: ['header'] },
    server: {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    },
  };
}

function isAllowedRedirect(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const { protocol, hostname, hash } = new URL(uri);
  if (hash) return false;
  return protocol === 'https:' || APP_LINKS.includes(protocol) || (protocol === 'http:' && THIS_COMPUTER.includes(hostname));
}

const registration = z.object({
  client_name: z.string().trim().max(60).optional().catch(undefined),
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
});

/** Dynamic client registration (RFC 7591). Registering gives no access to anything; the user's approval does. */
export async function register(db: Db, input: unknown) {
  const parsed = registration.safeParse(input);
  if (!parsed.success || !parsed.data.redirect_uris.every(isAllowedRedirect)) {
    throw new OAuthError('invalid_redirect_uri', 'Send redirect_uris that start with https://, or http:// on this computer.');
  }
  const { client_name, redirect_uris } = parsed.data;
  const client_id = `client_${randomBytes(16).toString('base64url')}`;
  const name = client_name || 'An assistant';
  await db.query('insert into oauth_clients (id, name, redirect_uris) values ($1, $2, $3)', [client_id, name, redirect_uris]);
  return {
    client_id, client_name: name, redirect_uris,
    grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none',
  };
}

/** Exactly as registered, except that an app on the user's own computer may use any free port (RFC 8252). */
function sameRedirect(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  if (!URL.canParse(asked)) return false;
  const [a, b] = [new URL(registered), new URL(asked)];
  if (a.protocol !== 'http:' || !THIS_COMPUTER.includes(a.hostname)) return false;
  a.port = b.port;
  return a.href === b.href;
}

const authorization = z.object({
  response_type: z.literal('code'),
  client_id: z.string(),
  redirect_uri: z.string().max(500),
  code_challenge: z.base64url().length(43),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2000).optional(),
  resource: z.string().optional(),
});

/** Checks what an assistant asks for. Fails here, and not by redirecting, so a bad link can't send the user anywhere. */
export async function authorizationRequest(db: Db, origin: string, params: unknown) {
  const request = parse(authorization, params);
  const [client] = await db.query<{ id: string; name: string; redirect_uris: string[] }>('select id, name, redirect_uris from oauth_clients where id = $1', [request.client_id]);
  if (!client) throw new AppError('INVALID_INPUT', 'Twiggy doesn’t know this assistant. Remove the connection there and add it again.');
  if (!client.redirect_uris.some(uri => sameRedirect(uri, request.redirect_uri))) {
    throw new AppError('INVALID_INPUT', 'This link would send you to an address that the assistant never registered.');
  }
  if (request.resource && request.resource !== `${origin}/mcp` && request.resource !== origin && request.resource !== `${origin}/`) {
    throw new AppError('INVALID_INPUT', 'This link asks for access to something other than Twiggy.');
  }
  return { client, request };
}

function backTo({ redirect_uri, state }: { redirect_uri: string; state?: string }, origin: string, answer: Record<string, string>): string {
  const url = new URL(redirect_uri);
  for (const [key, value] of Object.entries({ ...answer, ...(state === undefined ? {} : { state }), iss: origin })) url.searchParams.set(key, value);
  return url.href;
}

/** The user pressed Allow. Returns the address to send them back to. */
export async function approve(db: Db, origin: string, user: User, params: unknown): Promise<string> {
  const { client, request } = await authorizationRequest(db, origin, params);
  const code = randomBytes(32).toString('base64url');
  await db.query('delete from oauth_codes where expires_at < now()');
  await db.query(
    `insert into oauth_codes (hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
     values ($1, $2, $3, $4, $5, now() + make_interval(mins => $6))`,
    [sha256(code).toString('hex'), client.id, user.id, request.redirect_uri, request.code_challenge, CODE_MINUTES],
  );
  return backTo(request, origin, { code });
}

/** Where No leads. */
export async function denial(db: Db, origin: string, params: unknown): Promise<string> {
  const { request } = await authorizationRequest(db, origin, params);
  return backTo(request, origin, { error: 'access_denied' });
}

const tokenRequest = z.object({ code: z.string(), client_id: z.string(), redirect_uri: z.string(), code_verifier: z.string().min(43).max(128) });

/** Swaps a code for an MCP token. The first attempt uses the code up, right or wrong. */
export async function exchange(db: Db, input: Record<string, unknown>) {
  if (input.grant_type !== 'authorization_code') throw new OAuthError('unsupported_grant_type', 'Only authorization_code is supported.');
  const parsed = tokenRequest.safeParse(input);
  if (!parsed.success) throw new OAuthError('invalid_request', 'Send code, client_id, redirect_uri and code_verifier.');
  const { code, client_id, redirect_uri, code_verifier } = parsed.data;
  const [grant] = await db.query(
    `delete from oauth_codes o using oauth_clients c where o.hash = $1 and c.id = o.client_id
     returning o.user_id, o.client_id, o.redirect_uri, o.code_challenge, o.expires_at > now() as valid, c.name`, [sha256(code).toString('hex')],
  );
  const proven = grant && timingSafeEqual(sha256(code_verifier), Buffer.from(grant.code_challenge, 'base64url'));
  if (!proven || !grant.valid || grant.client_id !== client_id || grant.redirect_uri !== redirect_uri) {
    throw new OAuthError('invalid_grant', 'This code is wrong, expired or already used. Connect again.');
  }
  const { token, expiresAt } = await issueToken(db, grant.user_id, 'mcp', grant.name);
  return { access_token: token, token_type: 'Bearer', expires_in: Math.floor((expiresAt.getTime() - Date.now()) / 1000) };
}
