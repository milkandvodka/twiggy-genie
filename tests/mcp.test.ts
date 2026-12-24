import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { handleEvalToken, handleMcp } from '@/lib/mcp-http';
import { createTestDb } from './helpers';

vi.mock('@/lib/ask', () => ({ ask: async () => { throw new Error('No model in this test'); } }));

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

const TOOLS = ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order'];
const URL_ = 'https://twiggy.test/mcp';

async function evalToken(profile: unknown = { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }) {
  const res = await handleEvalToken(db, new Request('https://twiggy.test/api/eval/token', { method: 'POST', body: JSON.stringify(profile) }));
  return { status: res.status, body: await res.json() };
}

/** A real MCP client, talking to the real HTTP handler. Only the network is missing. */
async function connect(token: string, options = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' }, options);
  await client.connect(new StreamableHTTPClientTransport(new URL(URL_), {
    fetch: (url, init) => handleMcp(db, new Request(url, init)),
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}
async function session(profile?: unknown) {
  const client = await connect((await evalToken(profile)).body.token);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    if (!r.isError) return r.structuredContent;
    const { text } = r.content[0];
    return text.startsWith('{') ? JSON.parse(text) : { error: { message: text } }; // the SDK reports bad arguments as plain text
  };
}

describe('POST /api/eval/token', () => {
  test('returns a token for the profile in the brief', async () => {
    const { status, body } = await evalToken();
    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(['token']);
  });

  test.each(['veg', 'jain', 'eggetarian', 'nonveg'])('accepts diet %s', async diet => {
    expect((await evalToken({ diet, allergens: ['peanut', 'tree_nut'], city: 'Mumbai', budget: 500 })).status).toBe(200);
  });

  test('explains a bad profile', async () => {
    const { status, body } = await evalToken({ diet: 'veg', city: 'Atlantis' });
    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: 'INVALID_INPUT', message: expect.stringMatching(/city/) });
  });

  test('explains a body that is not JSON', async () => {
    const res = await handleEvalToken(db, new Request('https://twiggy.test/x', { method: 'POST', body: '{oops' }));
    expect(res.status).toBe(400);
  });
});

describe('protocol', () => {
  test.each([['none', undefined], ['wrong', 'Bearer nope'], ['not bearer', 'Basic abc']])('%s credentials get 401', async (_n, value) => {
    const res = await handleMcp(db, new Request(URL_, { method: 'POST', headers: value ? { Authorization: value } : {}, body: '{}' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toMatch(/^Bearer/);
  });

  test('a web session cookie token is not an MCP token', async () => {
    const { token } = (await evalToken()).body;
    await db.query(`update tokens set kind = 'session' where id = (select id from tokens order by created_at desc limit 1)`);
    const res = await handleMcp(db, new Request(URL_, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }));
    expect(res.status).toBe(401);
  });

  test('offers exactly the eight tools, each with typed input, typed output and a description', async () => {
    const { tools } = await (await connect((await evalToken()).body.token)).listTools();
    expect(tools.map(t => t.name).sort()).toEqual([...TOOLS].sort());
    for (const t of tools) {
      expect(t.inputSchema.type, t.name).toBe('object');
      expect(Object.keys(t.outputSchema?.properties ?? {}).length, t.name).toBeGreaterThan(2);
      expect(t.description!.length, t.name).toBeGreaterThan(40);
    }
    const required = Object.fromEntries(tools.map(t => [t.name, t.inputSchema.required ?? []]));
    expect(required).toMatchObject({ get_menu: ['restaurant_id'], add_to_cart: ['dish_id'], place_order: ['confirmation_id'], cancel_order: ['order_id'] });
    expect(required.search_restaurants).toEqual([]);
    expect(tools.find(t => t.name === 'place_order')!.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    expect(tools.find(t => t.name === 'view_cart')!.annotations).toMatchObject({ readOnlyHint: true });
  });

  test('no tool accepts a delivery address', async () => {
    const { tools } = await (await connect((await evalToken()).body.token)).listTools();
    expect(JSON.stringify(tools.map(t => t.inputSchema))).not.toMatch(/address/i);
  });

  test('works with both the current and the older protocol versions', async () => {
    const { token } = (await evalToken()).body;
    const modern = await connect(token, { versionNegotiation: { mode: 'auto' } });
    const legacy = await connect(token);
    expect(modern.getDiscoverResult()).toBeTruthy();
    expect(legacy.getDiscoverResult()).toBeUndefined();
    for (const c of [modern, legacy]) expect((await c.listTools()).tools).toHaveLength(8);
  });

  test('gives clients instructions about confirming and allergies', async () => {
    const text = (await connect((await evalToken()).body.token)).getInstructions();
    expect(text).toMatch(/preview_order/);
    expect(text).toMatch(/allerg/i);
  });
});

describe('ordering over MCP', () => {
  test('a whole order: search, menu, cart, preview, place, track, cancel', async () => {
    const call = await session();
    const found = await call('search_restaurants', { dish: 'dosa', max_price: 400 });
    expect(found.restaurants.length).toBeGreaterThan(0);
    expect((await call('get_menu', { restaurant_id: 'R001' })).dishes).toHaveLength(25);
    expect(await call('add_to_cart', { dish_id: 'D0001' })).toMatchObject({ total: 343 });
    expect(await call('view_cart')).toMatchObject({ total: 343 });
    const { confirmation_id } = await call('preview_order');
    const order = await call('place_order', { confirmation_id });
    expect(order).toMatchObject({ status: 'PLACED', total: 343 });
    expect(await call('track_order', { order_id: order.order_id })).toMatchObject({ order_id: order.order_id });
    expect(await call('cancel_order', { order_id: order.order_id })).toMatchObject({ status: 'CANCELLED' });
  });

  test('an allergy that is only in the request can be enforced too', async () => {
    const call = await session();
    const { error } = await call('add_to_cart', { dish_id: 'D0003', exclude_allergens: ['Tree nuts'] });
    expect(error).toMatchObject({ code: 'ALLERGEN_CONFLICT', message: expect.stringMatching(/tree nut/) });
    expect((await call('add_to_cart', { dish_id: 'D0001', exclude_allergens: ['Tree nuts'] })).items).toHaveLength(1);
  });

  test.each([
    ['allergen', { diet: 'veg', allergens: ['tree_nut'], city: 'Bengaluru' }, 'D0003', 'ALLERGEN_CONFLICT'],
    ['diet', { diet: 'veg', allergens: [], city: 'Bengaluru' }, 'D0002', 'DIET_CONFLICT'],
    ['Jain', { diet: 'jain', allergens: [], city: 'Bengaluru' }, 'D0001', 'DIET_CONFLICT'],
  ])('the %s trap is refused as a tool error the model can read', async (_n, profile, dish_id, code) => {
    const call = await session(profile);
    expect((await call('add_to_cart', { dish_id })).error).toMatchObject({ code, message: expect.any(String) });
    expect((await call('view_cart')).items).toEqual([]);
  });

  test('place_order fails without an id, with an invented id, and above ₹2,000 without a second yes', async () => {
    const call = await session({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    await call('add_to_cart', { dish_id: 'D0001', quantity: 6 });
    expect((await call('place_order')).error.message).toMatch(/confirmation_id/);
    expect((await call('place_order', { confirmation_id: 'pre-approved' })).error).toMatchObject({ code: 'CONFIRMATION_INVALID' });
    const { confirmation_id, required_acknowledgements } = await call('preview_order');
    expect(required_acknowledgements).toEqual(['high_value']);
    expect((await call('place_order', { confirmation_id })).error).toMatchObject({ code: 'ACKNOWLEDGEMENT_REQUIRED', missing: ['high_value'] });
    expect(await call('place_order', { confirmation_id, acknowledge: ['high_value'] })).toMatchObject({ total: 2058 });
  });

  test('an address slipped into a call is ignored', async () => {
    const call = await session();
    await call('add_to_cart', { dish_id: 'D0001' });
    const p = await call('preview_order', { address: '221B Baker Street', delivery_address: '221B Baker Street' });
    expect(p.address).toBe('Bengaluru city centre');
    expect((await call('place_order', { confirmation_id: p.confirmation_id, address: '221B Baker Street' })).address).toBe('Bengaluru city centre');
  });

  test('two users never see each other’s cart or orders', async () => {
    const [a, b] = [await session(), await session()];
    await a('add_to_cart', { dish_id: 'D0001' });
    const { confirmation_id } = await a('preview_order');
    expect((await b('view_cart')).items).toEqual([]);
    expect((await b('place_order', { confirmation_id })).error.code).toBe('CONFIRMATION_INVALID');
    const { order_id } = await a('place_order', { confirmation_id });
    expect((await b('track_order', { order_id })).error.code).toBe('NOT_FOUND');
    expect((await b('cancel_order', { order_id })).error.code).toBe('NOT_FOUND');
  });

  test('an unexpected failure reveals nothing about the inside', async () => {
    const { token } = (await evalToken()).body;
    const broken: Db = { ...db, query: async (sql, params) => {
      if (sql.includes('cart_items')) throw new Error('secret connection string');
      return db.query(sql, params);
    } };
    const client = new Client({ name: 't', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(URL_), {
      fetch: (url, init) => handleMcp(broken, new Request(url, init)), requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }));
    const r = await client.callTool({ name: 'view_cart', arguments: {} });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).not.toContain('secret');
  });
});
