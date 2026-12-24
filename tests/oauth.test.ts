import { createHash, randomBytes } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createEvalUser, listTokens, userFromToken, type User } from '@/lib/auth';
import type { Db } from '@/lib/db';
import { approve, authorizationRequest, denial, exchange, metadata, register } from '@/lib/oauth';
import { handleMcp } from '@/lib/mcp-http';
import { createTestDb } from './helpers';

const ORIGIN = 'https://twiggy.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
let db: Db;
let user: User;
let verifier: string;
let request: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  ({ user } = await createEvalUser(db, { diet: 'veg', allergens: ['peanut'], city: 'Pune' }));
  const client = await register(db, { client_name: 'Claude', redirect_uris: [CALLBACK] });
  verifier = randomBytes(32).toString('base64url');
  request = {
    response_type: 'code', client_id: client.client_id, redirect_uri: CALLBACK, state: 'xyz', resource: `${ORIGIN}/mcp`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  };
});

const codeFrom = (url: string) => new URL(url).searchParams.get('code')!;
const swap = (code: string, over: Record<string, string> = {}) =>
  exchange(db, { grant_type: 'authorization_code', code, client_id: request.client_id, redirect_uri: CALLBACK, code_verifier: verifier, ...over });

describe('connecting an assistant', () => {
  test('approval leads to a token for exactly this user, listed under the assistant’s name', async () => {
    const back = await approve(db, ORIGIN, user, request);
    expect(back.startsWith(`${CALLBACK}?`)).toBe(true);
    expect(new URL(back).searchParams.get('state')).toBe('xyz');
    expect(new URL(back).searchParams.get('iss')).toBe(ORIGIN);
    const { access_token, token_type, expires_in } = await swap(codeFrom(back));
    expect(token_type).toBe('Bearer');
    expect(expires_in).toBeGreaterThan(3600);
    expect(await userFromToken(db, access_token)).toMatchObject({ kind: 'mcp', user: { id: user.id } });
    expect((await listTokens(db, user.id)).map(t => t.label)).toContain('Claude');
  });

  test('a code works once, even when it is tried twice at the same moment', async () => {
    const code = codeFrom(await approve(db, ORIGIN, user, request));
    const results = await Promise.allSettled([swap(code), swap(code)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  });

  test.each([
    ['the wrong verifier', { code_verifier: 'x'.repeat(43) }],
    ['another redirect address', { redirect_uri: 'https://evil.example/cb' }],
    ['another client', { client_id: 'someone-else' }],
  ])('a stolen code is useless with %s', async (_name, over) => {
    const code = codeFrom(await approve(db, ORIGIN, user, request));
    await expect(swap(code, over)).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  test('a challenge that no hash could match is refused, not a crash', async () => {
    const back = await approve(db, ORIGIN, user, { ...request, code_challenge: '!'.repeat(43) }).catch(e => e);
    if (typeof back === 'string') await expect(swap(codeFrom(back))).rejects.toMatchObject({ error: 'invalid_grant' });
    else expect(back.code).toBe('INVALID_INPUT');
  });

  test('saying no sends the user back without a code', async () => {
    const back = new URL(await denial(db, ORIGIN, request));
    expect(back.origin + back.pathname).toBe(CALLBACK);
    expect(Object.fromEntries(back.searchParams)).toEqual({ error: 'access_denied', state: 'xyz', iss: ORIGIN });
  });

  test('a code expires', async () => {
    const code = codeFrom(await approve(db, ORIGIN, user, request));
    await db.query('update oauth_codes set expires_at = now() where user_id = $1', [user.id]);
    await expect(swap(code)).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  test('the database never holds a usable code', async () => {
    const code = codeFrom(await approve(db, ORIGIN, user, request));
    expect(JSON.stringify(await db.query('select * from oauth_codes'))).not.toContain(code);
  });
});

describe('what is refused before the user is asked', () => {
  test.each([
    ['an unknown client', { client_id: 'nobody' }],
    ['a redirect address the client never registered', { redirect_uri: 'https://claude.ai.evil.example/cb' }],
    ['no PKCE', { code_challenge: '' }],
    ['the weak kind of PKCE', { code_challenge_method: 'plain' }],
    ['a token for some other server', { resource: 'https://other.example/mcp' }],
  ])('%s', async (_name, over) => {
    await expect(authorizationRequest(db, ORIGIN, { ...request, ...over })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(approve(db, ORIGIN, user, { ...request, ...over })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  test.each(['javascript:alert(1)', 'data:text/html,hi', 'http://evil.example/cb', 'https://ok.example/cb#fragment', 'nonsense'])(
    'registering with %s', async uri => {
      await expect(register(db, { client_name: 'x', redirect_uris: [uri] })).rejects.toMatchObject({ error: 'invalid_redirect_uri' });
    });

  test('desktop apps may use this computer, on any port, or their own link', async () => {
    const { client_id } = await register(db, { redirect_uris: ['http://localhost:3118/callback', 'http://127.0.0.1/cb', 'cursor://anysphere.cursor-mcp/oauth/callback'] });
    const ask = (redirect_uri: string) => authorizationRequest(db, ORIGIN, { ...request, client_id, redirect_uri });
    expect((await ask('http://localhost:3118/callback')).client.name).toBe('An assistant');
    await ask('http://127.0.0.1:52011/cb');
    await ask('cursor://anysphere.cursor-mcp/oauth/callback');
    await expect(ask('http://127.0.0.1:52011/other')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

test('a client without a token is told where to start', async () => {
  const r = await handleMcp(db, new Request(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' }));
  expect(r.status).toBe(401);
  expect(r.headers.get('www-authenticate')).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
});

test('the metadata names every endpoint', () => {
  const { resource, server } = metadata(ORIGIN);
  expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
  expect(server).toMatchObject({
    issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/oauth/authorize`, token_endpoint: `${ORIGIN}/oauth/token`,
    registration_endpoint: `${ORIGIN}/oauth/register`, code_challenge_methods_supported: ['S256'],
  });
});
