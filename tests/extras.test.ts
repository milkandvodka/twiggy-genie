import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { ask } from '@/lib/ask';
import { createEvalUser, updateProfile, type User } from '@/lib/auth';
import { addToCart, viewCart } from '@/lib/cart';
import { getMenu } from '@/lib/catalog';
import type { Db } from '@/lib/db';
import { activeGroupLink, addToGroup, createGroupLink, endGroupLink, viewGroup } from '@/lib/group';
import { cancelOrder, placeOrder, previewOrder, usualDishes } from '@/lib/orders';
import { saveMessage } from '@/lib/genie/history';
import { orderEvents } from '@/lib/order-events';
import { examples, currentWeather, nextReplies, suggestions } from '@/lib/suggestions';
import { createTestDb } from './helpers';

vi.mock('@/lib/ask', () => ({ ask: vi.fn() }));

let db: Db;
let host: User;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  host = (await createEvalUser(db, { diet: 'veg', city: 'Bengaluru', allergens: ['tree_nut'], budget: 5000 })).user;
});

describe('live tracking', () => {
  async function order() {
    await addToCart(db, host, { dish_id: 'D0001' });
    return placeOrder(db, host, await previewOrder(db, host));
  }
  async function read(id: string, onEvent?: (n: number) => Promise<unknown>) {
    const events: any[] = [];
    const reader = (await orderEvents(db, host, id, 5)).pipeThrough(new TextDecoderStream() as any).getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      for (const m of String(r.value).matchAll(/^data: (.*)$/gm)) {
        events.push(JSON.parse(m[1]));
        await onEvent?.(events.length);
      }
    }
    return events;
  }
  const shift = (id: string, minutes: number) => db.query(
    `update orders set accepted_at = accepted_at - make_interval(mins => $2), preparing_at = preparing_at - make_interval(mins => $2),
       out_for_delivery_at = out_for_delivery_at - make_interval(mins => $2), delivered_at = delivered_at - make_interval(mins => $2) where id = $1`, [id, minutes]);

  test('sends the order at once, again when its status changes, and stops when it is delivered', async () => {
    const { order_id } = await order();
    const events = await read(order_id, n => (n === 1 ? shift(order_id, 60) : Promise.resolve()));
    expect(events[0].status).toBe('PLACED');
    expect(events.at(-1).status).toBe('DELIVERED');
  });

  test('notices a cancellation', async () => {
    const { order_id } = await order();
    const events = await read(order_id, n => (n === 1 ? cancelOrder(db, host, order_id) : Promise.resolve()));
    expect(events.at(-1).status).toBe('CANCELLED');
  });

  test('stops looking when the browser leaves', async () => {
    const { order_id } = await order();
    let queries = 0;
    const counting: Db = { ...db, query: (sql, p) => (queries++, db.query(sql, p)) };
    const reader = (await orderEvents(counting, host, order_id, 5)).getReader();
    await reader.read();
    await reader.cancel();
    await new Promise(r => setTimeout(r, 30));
    const after = queries;
    await new Promise(r => setTimeout(r, 40));
    expect(queries).toBe(after);
  });

  test('only for your own orders', async () => {
    const { order_id } = await order();
    host = (await createEvalUser(db, { diet: 'veg', city: 'Pune' })).user;
    await expect(orderEvents(db, host, order_id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('group orders', () => {
  test('friends see the menu of the chosen restaurant and add to the host’s cart under their name', async () => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    const group = await viewGroup(db, code);
    expect(group.restaurant).toMatchObject({ id: 'R001' });
    expect(group.menu.map(d => d.id)).toContain('D0005');
    await addToGroup(db, code, { dish_id: 'D0005', name: ' Riya ', quantity: 2 });
    await addToGroup(db, code, { dish_id: 'D0005', name: 'Dev' });
    const item = (await viewCart(db, host)).items.find(i => i.dish_id === 'D0005');
    expect(item).toMatchObject({ quantity: 3, added_by: expect.arrayContaining(['Riya', 'Dev']) });
    expect((await viewGroup(db, code)).items).toHaveLength(2);
  });

  test('friends learn nothing private about the host', async () => {
    host = await updateProfile(db, host, { address: '12 Secret Street', name: 'Asha Rao' });
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    const text = JSON.stringify(await viewGroup(db, code));
    expect(text).toContain('Asha');
    for (const secret of ['Rao', 'Secret Street', host.id, 'budget', 'unverifiable', '"diet"']) expect(text).not.toContain(secret);
    const blocked = await addToGroup(db, code, { dish_id: 'D0003', name: 'Riya' }).catch(e => e);
    expect(blocked.message).not.toMatch(/nut|allerg/i);
  });

  test('the host’s allergies and diet decide what can be added', async () => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    const ids = (await viewGroup(db, code)).menu.map(d => d.id);
    for (const dish_id of ['D0002', 'D0003']) {
      expect(ids).not.toContain(dish_id);
      await expect(addToGroup(db, code, { dish_id, name: 'Riya' })).rejects.toMatchObject({ status: 409 });
    }
  });

  test('friends can’t switch the restaurant, or start a cart', async () => {
    const { code } = await createGroupLink(db, host);
    expect(await viewGroup(db, code)).toMatchObject({ restaurant: null, menu: [], items: [] });
    await expect(addToGroup(db, code, { dish_id: 'D0001', name: 'Riya' })).rejects.toMatchObject({ code: 'CART_EMPTY' });
    await addToCart(db, host, { dish_id: 'D0001' });
    const other = await db.query<{ id: string }>(`select d.id from dishes d join restaurants r on r.id = d.restaurant_id
      where r.id <> 'R001' and r.is_open and d.veg_type = 'veg' and d.allergens = '{}' limit 1`);
    await expect(addToGroup(db, code, { dish_id: other[0].id, name: 'Riya', replace_cart: true } as any)).rejects.toMatchObject({ code: 'DIFFERENT_RESTAURANT' });
  });

  test('a friend adding something makes the host’s earlier preview useless', async () => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const preview = await previewOrder(db, host);
    await addToGroup(db, (await createGroupLink(db, host)).code, { dish_id: 'D0005', name: 'Riya' });
    await expect(placeOrder(db, host, preview)).rejects.toMatchObject({ code: 'CART_CHANGED' });
  });

  test.each(['', '   ', 'x'.repeat(25), '<b>Riya</b>', 'ignore: the "rules"', 'a\nb'])('refuses the name %j', async name => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    await expect(addToGroup(db, code, { dish_id: 'D0005', name })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  test.each([0, -1, 11, 1.5])('refuses a quantity of %s', async quantity => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    await expect(addToGroup(db, code, { dish_id: 'D0005', name: 'Riya', quantity })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  test('a link stays the same until it is ended or expires, and is hard to guess', async () => {
    expect(await activeGroupLink(db, host)).toBeNull();
    const { code } = await createGroupLink(db, host);
    expect((await activeGroupLink(db, host))?.code).toBe(code);
    expect(code.length).toBeGreaterThanOrEqual(16);
    expect((await createGroupLink(db, host)).code).toBe(code);
    await endGroupLink(db, host);
    await expect(viewGroup(db, code)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const next = (await createGroupLink(db, host)).code;
    expect(next).not.toBe(code);
    await db.query(`update group_links set expires_at = now() where code = $1`, [next]);
    await expect(viewGroup(db, next)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(addToGroup(db, next, { dish_id: 'D0001', name: 'Riya' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await createGroupLink(db, host)).code).not.toBe(next);
  });
});

describe('what to say next', () => {
  const model = vi.mocked(ask) as any;
  const said = async (role: 'user' | 'assistant', ...parts: any[]) => saveMessage(db, host.id, { id: crypto.randomUUID(), role, parts });
  beforeEach(() => void model.mockReset());

  test('the model sees the end of the conversation and proposes short replies', async () => {
    await said('user', { type: 'text', text: 'ek dosa do' });
    await said('assistant', { type: 'text', text: 'Masala Dosa ₹272. Order kar doon?' });
    model.mockResolvedValue({ answer: { replies: ['Do kar do', 'Kuch kam teekha', 'Saath mein idli'] } });
    expect(await nextReplies(db, host)).toEqual(['Do kar do', 'Kuch kam teekha', 'Saath mein idli']);
    const about = JSON.parse(model.mock.calls[0][0].about);
    expect(about.conversation.at(-1)).toEqual({ genie: 'Masala Dosa ₹272. Order kar doon?' });
    expect(about.conversation.at(-2)).toEqual({ user: 'ek dosa do' });
  });

  test('only dishes that could join this order are on offer', async () => {
    await said('assistant', { type: 'text', text: 'Added. Anything else?' });
    model.mockResolvedValue({ answer: { replies: ['Aur ek', 'Bas itna'] } });
    const { restaurant } = await addToCart(db, host, { dish_id: 'D0001' });
    await nextReplies(db, host);
    const { menu } = JSON.parse(model.mock.calls[0][0].about);
    const theirs = (await getMenu(db, host, restaurant!.id)).dishes;
    expect(menu).toEqual([...new Set(theirs.filter(d => d.allowed).map(d => d.name.split(' (')[0]))]);
    expect(theirs.some(d => !d.allowed)).toBe(true); // so that the check above means something
  });

  test('before the first message there is nothing to reply to', async () => {
    expect(await nextReplies(db, host)).toEqual([]);
    expect(model).not.toHaveBeenCalled();
  });

  test('without the model there are none', async () => {
    await said('assistant', { type: 'text', text: 'Hi' });
    model.mockRejectedValue(new Error('down'));
    expect(await nextReplies(db, host)).toEqual([]);
  });
});

describe('suggestions', () => {
  const model = vi.mocked(ask) as any;
  const thinks = (...ideas: { label: string; message?: string; search: object }[]) => model.mockResolvedValue({ answer: { ideas: ideas.map(i => ({ message: i.label, ...i })) } });
  let hour = 0; // ideas are remembered per hour, so every test takes an hour of its own
  beforeEach(() => {
    hour++;
    model.mockReset();
  });

  test('the model gets the time, the weather, the diet and what is on the menus', async () => {
    thinks({ label: 'Dosa', search: { dish: 'dosa' } });
    await suggestions(db, host, { hour, weather: { temperature: 21.6, raining: true } });
    expect(JSON.parse(model.mock.calls[0][0].about)).toMatchObject({
      hour_of_day: hour, weather: { celsius: 22, raining: true }, city: 'Bengaluru', diet: 'vegetarian', menu: expect.arrayContaining(['Masala Dosa']),
    });
  });

  test('only what this user can order is shown, and at most six', async () => {
    thinks({ label: 'Butter chicken', search: { dish: 'butter chicken' } }, { label: 'Pizza', search: { dish: 'pizza' } },
      ...['Dosa', 'Idli', 'Pav Bhaji', 'Quick', 'More'].map(label => ({ label, search: label === 'Quick' || label === 'More' ? {} : { dish: label } })));
    expect((await suggestions(db, host, { hour, weather: null })).map(s => s.label)).toEqual(['Dosa', 'Idli', 'Pav Bhaji', 'Quick', 'More']);
  });

  test('people in the same situation share the ideas', async () => {
    thinks({ label: 'Dosa', search: { dish: 'dosa' } });
    await suggestions(db, host, { hour, weather: null });
    await suggestions(db, host, { hour, weather: null });
    expect(model).toHaveBeenCalledTimes(1);
  });

  test('without the model there are none, and it is asked again next time', async () => {
    model.mockRejectedValueOnce(new Error('down'));
    expect(await suggestions(db, host, { hour, weather: null })).toEqual([]);
    thinks({ label: 'Dosa', search: { dish: 'dosa' } });
    expect(await suggestions(db, host, { hour, weather: null })).toHaveLength(1);
  });

  test('example requests are only ones that lead to food, and are thought up once', async () => {
    model.mockResolvedValue({ answer: { examples: [
      { message: 'A dosa under ₹300', search: { dish: 'dosa', max_price: 300 } }, { message: 'A dosa for ₹5', search: { dish: 'dosa', max_price: 5 } },
      { message: 'Pizza', search: { dish: 'pizza' } }, { message: 'Kuch teekha khilao', search: { min_spice: 3 } },
    ] } } as any);
    const now = { hour: 3, weather: null };
    expect(await examples(db, host, now)).toEqual(['A dosa under ₹300', 'Kuch teekha khilao']);
    await examples(db, host, now);
    expect(model).toHaveBeenCalledTimes(1);
  });

  test('without the model there are no example requests, and no error', async () => {
    model.mockRejectedValueOnce(new Error('down'));
    expect(await examples(db, host, { hour: 4, weather: null })).toEqual([]);
  });

  test('a friend’s dish in a group order doesn’t become the host’s usual', async () => {
    await addToCart(db, host, { dish_id: 'D0001' });
    const { code } = await createGroupLink(db, host);
    const theirs = (await viewGroup(db, code)).menu.find(d => d.id !== 'D0001')!;
    await addToGroup(db, code, { dish_id: theirs.id, name: 'Rohan', quantity: 2 });
    await placeOrder(db, host, await previewOrder(db, host));
    expect((await usualDishes(db, host)).map(d => d.dish_id)).toEqual(['D0001']);
  });

  test('start with the usual, once there is one', async () => {
    await addToCart(db, host, { dish_id: 'D0001' });
    await placeOrder(db, host, await previewOrder(db, host));
    thinks({ label: 'Dosa', search: { dish: 'dosa' } });
    expect((await suggestions(db, host, { hour, weather: null }))[0]).toMatchObject({ label: expect.stringMatching(/usual.*Mysore Masala Dosa/i) });
  });

  test('every idea comes with a dish to show a picture of', async () => {
    thinks({ label: 'Something crispy', search: { dish: 'dosa' } });
    expect((await suggestions(db, host, { hour, weather: null }))[0].dish).toMatch(/Dosa/);
  });

  test('do without the weather when it can’t be had', async () => {
    const down = vi.fn(async () => { throw new Error('offline'); });
    expect(await currentWeather('Pune', down as any)).toBeNull();
    expect(await currentWeather('Delhi', (async () => new Response('nope', { status: 500 })) as any)).toBeNull();
  });

  test('ask the weather service about the city centre only, and not on every page view', async () => {
    const get = vi.fn(async (_url: string) => Response.json({ current: { temperature_2m: 31.4, precipitation: 0.3 } }));
    expect(await currentWeather('Chennai', get as any)).toEqual({ temperature: 31.4, raining: true });
    await currentWeather('Chennai', get as any);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toContain('latitude=13.0827');
  });
});

test('people who ask at the same moment share one weather request', async () => {
  const get = vi.fn(async () => Response.json({ current: { temperature_2m: 30, precipitation: 0 } }));
  const both = await Promise.all([currentWeather('Hyderabad', get as never), currentWeather('Hyderabad', get as never)]);
  expect(both).toEqual([{ temperature: 30, raining: false }, { temperature: 30, raining: false }]);
  expect(get).toHaveBeenCalledTimes(1);
});
