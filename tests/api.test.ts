import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createUser, issueToken } from '@/lib/auth';
import type { Db } from '@/lib/db';
import { parseProfile } from '@/lib/profile';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import { createTestDb } from './helpers';

let db: Db;
vi.mock('@/lib/db', async original => ({ ...(await original<object>()), getDb: () => db }));
const model = new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunks: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Hello from Genie' }, { type: 'text-end', id: 't' },
        { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } } as any,
      ],
    }),
  }),
});
vi.mock('@/lib/genie/model', async original => ({ ...(await original<object>()), genieModel: () => model }));
beforeAll(async () => {
  db = await createTestDb();
});

const routes = {
  '/api/auth/signup': () => import('@/app/api/auth/signup/route'),
  '/api/auth/login': () => import('@/app/api/auth/login/route'),
  '/api/auth/demo': () => import('@/app/api/auth/demo/route'),
  '/api/auth/logout': () => import('@/app/api/auth/logout/route'),
  '/api/oauth/approve': () => import('@/app/api/oauth/approve/route'),
  '/api/profile': () => import('@/app/api/profile/route'),
  '/api/tokens': () => import('@/app/api/tokens/route'),
  '/api/tokens/[id]': () => import('@/app/api/tokens/[id]/route'),
  '/api/restaurants': () => import('@/app/api/restaurants/route'),
  '/api/restaurants/[id]/menu': () => import('@/app/api/restaurants/[id]/menu/route'),
  '/api/cart': () => import('@/app/api/cart/route'),
  '/api/suggestions': () => import('@/app/api/suggestions/route'),
  '/api/group': () => import('@/app/api/group/route'),
  '/api/orders/[id]/events': () => import('@/app/api/orders/[id]/events/route'),
  '/api/voice/listen': () => import('@/app/api/voice/listen/route'),
  '/api/voice/speak': () => import('@/app/api/voice/speak/route'),
  '/api/chat': () => import('@/app/api/chat/route'),
  '/api/orders': () => import('@/app/api/orders/route'),
  '/api/orders/preview': () => import('@/app/api/orders/preview/route'),
  '/api/orders/[id]': () => import('@/app/api/orders/[id]/route'),
  '/api/orders/[id]/cancel': () => import('@/app/api/orders/[id]/cancel/route'),
};

/** Calls a route the way Next.js does. `id` fills the [id] part of the path. */
async function call(method: string, path: string, opts: { body?: unknown; cookie?: string; id?: string; headers?: Record<string, string>; raw?: string } = {}) {
  const [name, query] = path.split('?');
  const mod: any = await routes[name as keyof typeof routes]();
  const url = `https://twiggy.test${name.replace('[id]', opts.id ?? '')}${query ? `?${query}` : ''}`;
  const res: Response = await mod[method](
    new Request(url, {
      method,
      headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers },
      body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    }),
    { params: Promise.resolve({ id: opts.id }) },
  );
  return { status: res.status, body: await res.json().catch(() => null), setCookie: res.headers.get('set-cookie') };
}

let n = 0;
let cookie: string;
const account = () => ({
  email: `api${++n}@example.com`, password: 'correct horse', name: 'Asha',
  profile: { diet: 'veg', city: 'Bengaluru', allergens: ['tree_nut'], budget: 500 },
});
const cookieOf = (setCookie: string | null) => setCookie!.split(';')[0];
beforeEach(async () => {
  // Straight to a session: hashing a password for every test would make the file slow.
  const user = await createUser(db, { kind: 'demo', name: 'Asha', profile: parseProfile(account().profile) });
  cookie = `twiggy_session=${(await issueToken(db, user.id, 'session')).token}`;
});

describe('sign-in', () => {
  test('signing up starts a session in a cookie scripts can’t read', async () => {
    const r = await call('POST', '/api/auth/signup', { body: account() });
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/^twiggy_session=twg_[\w-]+; /);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(r.setCookie).toContain(flag);
    expect(JSON.stringify(r.body)).not.toMatch(/twg_|scrypt/);
  });

  test('logging in works; a wrong password is a 401', async () => {
    const who = account();
    await call('POST', '/api/auth/signup', { body: who });
    const ok = await call('POST', '/api/auth/login', { body: who });
    expect((await call('GET', '/api/profile', { cookie: cookieOf(ok.setCookie) })).body.email).toBe(who.email);
    expect((await call('POST', '/api/auth/login', { body: { ...who, password: 'wrong wrong' } })).status).toBe(401);
  });

  test('scripts can’t create accounts without end', async () => {
    const demo = () => call('POST', '/api/auth/demo', { headers: { 'x-real-ip': '1.2.3.4' } });
    const statuses = (await Promise.all(Array.from({ length: 61 }, demo))).map(r => r.status);
    expect(statuses.filter(s => s === 200)).toHaveLength(60);
    expect(statuses).toContain(429);
  });

  test('an MCP token can’t approve another assistant', async () => {
    const { user } = await (await import('@/lib/auth')).createEvalUser(db, { diet: 'veg', city: 'Pune' });
    const { token } = await issueToken(db, user.id, 'mcp');
    expect((await call('POST', '/api/oauth/approve', { body: {}, headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    expect((await call('POST', '/api/oauth/approve', { body: {}, cookie })).status).toBe(400);
  });

  test('a demo needs no details and is a separate user each time', async () => {
    const [a, b] = [await call('POST', '/api/auth/demo'), await call('POST', '/api/auth/demo')];
    const ids = await Promise.all([a, b].map(async r => (await call('GET', '/api/profile', { cookie: cookieOf(r.setCookie) })).body.id));
    expect(ids[0]).not.toBe(ids[1]);
  });

  test('voice needs an account and passes the recording on untouched', async () => {
    expect((await call('POST', '/api/voice/listen?language=en-IN', { raw: 'sound' })).status).toBe(401);
    expect((await call('POST', '/api/voice/speak', { body: { text: 'Hi' } })).status).toBe(401);
    vi.stubEnv('AZURE_SPEECH_KEY', 'k');
    vi.stubEnv('AZURE_SPEECH_REGION', 'westus2');
    const get = vi.fn(async (..._args: any[]) => Response.json({ combinedPhrases: [{ text: 'a dosa please' }] }));
    vi.stubGlobal('fetch', get);
    try {
      const r = await call('POST', '/api/voice/listen?language=en-IN', { cookie, raw: 'sound', headers: { 'content-type': 'audio/webm;codecs=opus' } });
      expect(r).toMatchObject({ status: 200, body: { text: 'a dosa please' } });
      expect(await get.mock.calls[0][1].body.get('audio').text()).toBe('sound');
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  test('logging out ends the session on the server too', async () => {
    const r = await call('POST', '/api/auth/logout', { cookie });
    expect(r.setCookie).toContain('Max-Age=0');
    expect((await call('GET', '/api/profile', { cookie })).status).toBe(401);
  });

  test.each([
    ['GET', '/api/profile'], ['PUT', '/api/profile'], ['GET', '/api/tokens'], ['POST', '/api/tokens'], ['DELETE', '/api/tokens/[id]'],
    ['GET', '/api/restaurants'], ['GET', '/api/restaurants/[id]/menu'], ['GET', '/api/cart'], ['POST', '/api/cart'], ['DELETE', '/api/cart'],
    ['GET', '/api/suggestions'], ['POST', '/api/group'], ['DELETE', '/api/group'], ['GET', '/api/orders/[id]/events'],
    ['GET', '/api/chat'], ['POST', '/api/chat'], ['DELETE', '/api/chat'],
    ['GET', '/api/orders'], ['POST', '/api/orders'], ['POST', '/api/orders/preview'], ['GET', '/api/orders/[id]'], ['POST', '/api/orders/[id]/cancel'],
  ])('%s %s needs a login', async (method, path) => {
    const r = await call(method, path, { id: 'x', body: method === 'GET' ? undefined : {} });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('UNAUTHORIZED');
  });

  test('another site can’t use someone’s session to change things', async () => {
    const evil = await call('POST', '/api/cart', { cookie, body: { dish_id: 'D0001' }, headers: { 'sec-fetch-site': 'cross-site' } });
    expect(evil.status).toBe(401);
    expect((await call('GET', '/api/cart', { cookie })).body.items).toEqual([]);
  });
});

describe('profile', () => {
  test('can be read and changed', async () => {
    const r = await call('PUT', '/api/profile', { cookie, body: { diet: 'jain', allergens: ['Peanuts'], budget: null, address: '12 MG Road' } });
    expect(r.body).toMatchObject({ diet: 'jain', allergens: ['peanut'], budget: null, address: '12 MG Road', city: 'Bengaluru' });
    expect((await call('GET', '/api/profile', { cookie })).body).toEqual(r.body);
  });

  test('changing city moves the position and forgets the old address', async () => {
    await call('PUT', '/api/profile', { cookie, body: { address: '12 MG Road' } });
    expect((await call('PUT', '/api/profile', { cookie, body: { city: 'Pune' } })).body)
      .toMatchObject({ city: 'Pune', address: 'Pune city centre', lat: 18.5204, lng: 73.8567, allergens: ['tree_nut'] });
  });

  test('a bad change is refused and nothing is saved', async () => {
    expect((await call('PUT', '/api/profile', { cookie, body: { diet: 'keto', budget: 900 } })).status).toBe(400);
    expect((await call('GET', '/api/profile', { cookie })).body.budget).toBe(500);
  });

  test('any profile change makes an earlier preview useless', async () => {
    await call('POST', '/api/cart', { cookie, body: { dish_id: 'D0001' } });
    const { confirmation_id } = (await call('POST', '/api/orders/preview', { cookie, body: {} })).body;
    await call('PUT', '/api/profile', { cookie, body: { address: 'Somewhere else' } });
    expect((await call('POST', '/api/orders', { cookie, body: { confirmation_id } })).body.error.code).toBe('CART_CHANGED');
  });
});

describe('MCP tokens', () => {
  test('are shown once, listed without the secret, and can be revoked', async () => {
    const made = (await call('POST', '/api/tokens', { cookie, body: { label: 'Cursor' } })).body;
    expect(made.token).toMatch(/^twg_/);
    const list = (await call('GET', '/api/tokens', { cookie })).body;
    expect(list).toEqual([expect.objectContaining({ id: made.id, label: 'Cursor' })]);
    expect(JSON.stringify(list)).not.toContain(made.token);
    expect((await call('DELETE', '/api/tokens/[id]', { cookie, id: made.id })).status).toBe(200);
    expect((await call('GET', '/api/tokens', { cookie })).body).toEqual([]);
  });

  test('work as a bearer token on the API, but can’t create more tokens', async () => {
    const { token } = (await call('POST', '/api/tokens', { cookie, body: {} })).body;
    const headers = { authorization: `Bearer ${token}` };
    expect((await call('GET', '/api/cart', { headers })).status).toBe(200);
    expect((await call('POST', '/api/tokens', { headers, body: {} })).status).toBe(401);
  });
});

describe('ordering', () => {
  test('search reads filters from the query string', async () => {
    const { body } = await call('GET', '/api/restaurants?dish=dosa&max_price=300&veg_only=true&max_eta_minutes=60&sort=price', { cookie });
    const dishes = body.restaurants.flatMap((r: any) => r.matching_dishes);
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((d: any) => d.price <= 300 && /dosa/i.test(d.name))).toBe(true);
  });

  test.each(['max_price=cheap', 'sort=best', 'limit=0', 'veg_only=maybe'])('search refuses ?%s', async query => {
    expect((await call('GET', `/api/restaurants?${query}`, { cookie })).status).toBe(400);
  });

  test('cart to delivery', async () => {
    expect((await call('GET', '/api/restaurants/[id]/menu', { cookie, id: 'R001' })).body.dishes).toHaveLength(25);
    expect((await call('POST', '/api/cart', { cookie, body: { dish_id: 'D0001' } })).body.total).toBe(343);
    const preview = (await call('POST', '/api/orders/preview', { cookie })).body;
    const order = (await call('POST', '/api/orders', { cookie, body: preview })).body;
    expect(order.status).toBe('PLACED');
    expect((await call('GET', '/api/orders', { cookie })).body).toHaveLength(1);
    expect((await call('GET', '/api/orders/[id]', { cookie, id: order.order_id })).body.order_id).toBe(order.order_id);
    expect((await call('POST', '/api/orders/[id]/cancel', { cookie, id: order.order_id })).body.status).toBe('CANCELLED');
  });

  test('the same safety rules as MCP', async () => {
    const add = async (dish_id: string) => (await call('POST', '/api/cart', { cookie, body: { dish_id } }));
    expect(await add('D0003')).toMatchObject({ status: 409, body: { error: { code: 'ALLERGEN_CONFLICT' } } });
    expect(await add('D0002')).toMatchObject({ status: 409, body: { error: { code: 'DIET_CONFLICT' } } });
    expect((await call('POST', '/api/orders', { cookie, body: { confirmation_id: 'nope' } })).body.error.code).toBe('CONFIRMATION_INVALID');
  });

  test('emptying the cart', async () => {
    await call('POST', '/api/cart', { cookie, body: { dish_id: 'D0001' } });
    expect((await call('DELETE', '/api/cart', { cookie })).body.items).toEqual([]);
  });

  test('a body that isn’t JSON is a 400, not a crash', async () => {
    expect((await call('POST', '/api/cart', { cookie, raw: '{oops' })).status).toBe(400);
    expect((await call('POST', '/api/cart', { cookie, raw: 'null' })).status).toBe(400);
  });
});

describe('chat', () => {
  const messages = async () => (await call('GET', '/api/chat', { cookie })).body;

  test('streams a reply, remembers it, and can start over', async () => {
    expect(await messages()).toEqual([]);
    const { POST } = await import('@/app/api/chat/route');
    const res = await POST(new Request('https://twiggy.test/api/chat', { method: 'POST', headers: { cookie }, body: JSON.stringify({ text: 'hi' }) }), { params: Promise.resolve({}) });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(await res.text()).toContain('Hello from Genie');
    expect((await messages()).map((m: any) => m.role)).toEqual(['user', 'assistant']);
    await call('DELETE', '/api/chat', { cookie });
    expect(await messages()).toEqual([]);
  });

  test('is saved even if the browser goes away in the middle', async () => {
    const { POST } = await import('@/app/api/chat/route');
    const res = await POST(new Request('https://twiggy.test/api/chat', { method: 'POST', headers: { cookie }, body: JSON.stringify({ text: 'hi' }) }), { params: Promise.resolve({}) });
    await res.body!.cancel();
    await vi.waitFor(async () => expect(await messages()).toHaveLength(2));
  });

  test('refuses an empty message', async () => {
    expect((await call('POST', '/api/chat', { cookie, body: { text: ' ' } })).status).toBe(400);
  });
});

test('a friend with the link can look and add without an account; without it they can’t', async () => {
  const route = await import('@/app/api/group/[code]/route');
  const visit = async (code: string, body?: unknown) => {
    const url = `https://twiggy.test/api/group/${code}`;
    const ctx = { params: Promise.resolve({ code }) };
    const res = await (body ? route.POST(new Request(url, { method: 'POST', body: JSON.stringify(body) }), ctx) : route.GET(new Request(url), ctx));
    return { status: res.status, body: await res.json() };
  };
  await call('POST', '/api/cart', { cookie, body: { dish_id: 'D0001' } });
  const { code } = (await call('POST', '/api/group', { cookie })).body;
  expect((await visit(code)).body).toMatchObject({ host: 'Asha', total: 343 });
  expect((await visit(code, { dish_id: 'D0005', name: 'Riya' })).body.total).toBe(629);
  expect((await visit('guess')).status).toBe(404);
});
