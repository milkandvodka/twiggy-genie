import { beforeAll, describe, expect, test, vi } from 'vitest';
import { createEvalUser, type User } from '@/lib/auth';
import { addToCart, clearCart, viewCart } from '@/lib/cart';
import type { Db } from '@/lib/db';
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from '@/lib/orders';
import { createTestDb } from './helpers';

// The one word these tests use that isn't among the tracked allergens.
vi.mock('@/lib/ask', () => ({ ask: async () => ({ answer: { words: [{ word: 'sesame', means: [] }] } }) }));

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

// Known dishes in Bengaluru: D0001 Mysore Masala Dosa, veg, no allergens, ₹343. D0005 Idli Sambar, veg, Jain, ₹286.
// D0002 Chettinad Chicken, nonveg, ₹286. D0003 Rava Upma, veg, gluten and tree nut, ₹343. All at R001.
const eater = async (over: Record<string, unknown> = {}): Promise<User> =>
  (await createEvalUser(db, { diet: 'veg', city: 'Bengaluru', allergens: [], ...over })).user;
const refused = (code: string) => expect.objectContaining({ code });
const dishAt = async (where: string) =>
  (await db.query(`select d.* from dishes d join restaurants r on r.id = d.restaurant_id where ${where} order by d.id limit 1`))[0];

async function ready(over: Record<string, unknown> = {}, quantity = 1) {
  const user = await eater(over);
  await addToCart(db, user, { dish_id: 'D0001', quantity });
  return { user, preview: await previewOrder(db, user) };
}

describe('cart', () => {
  test('starts empty', async () => {
    expect(await viewCart(db, await eater())).toMatchObject({ restaurant: null, items: [], total: 0, eta_minutes: null });
  });

  test('adds up quantities, totals and the slowest dish', async () => {
    const user = await eater();
    await addToCart(db, user, { dish_id: 'D0001' });
    await addToCart(db, user, { dish_id: 'D0001', quantity: 2 });
    const cart = await addToCart(db, user, { dish_id: 'D0005' });
    expect(cart.items.map(i => [i.dish_id, i.quantity, i.line_total])).toEqual([['D0001', 3, 1029], ['D0005', 1, 286]]);
    expect(cart.total).toBe(1315);
    expect(cart.restaurant).toMatchObject({ id: 'R001', name: 'Chaat Hub 1' });
    expect(cart.eta_minutes).toBe(30 + cart.restaurant!.travel_minutes); // D0005 takes 30 minutes, D0001 takes 10
  });

  test('mode "set" replaces the quantity, and zero removes the dish', async () => {
    const user = await eater();
    await addToCart(db, user, { dish_id: 'D0001', quantity: 3 });
    expect((await addToCart(db, user, { dish_id: 'D0001', quantity: 2, mode: 'set' })).items[0].quantity).toBe(2);
    expect(await addToCart(db, user, { dish_id: 'D0001', quantity: 0, mode: 'set' })).toMatchObject({ items: [], restaurant: null });
  });

  test('refuses an allergen, by name, and adds nothing', async () => {
    const user = await eater({ allergens: ['tree_nut'] });
    const error = await addToCart(db, user, { dish_id: 'D0003' }).catch(e => e);
    expect(error).toMatchObject({ code: 'ALLERGEN_CONFLICT' });
    expect(error.message).toMatch(/Rava Upma.*tree nut/);
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  test.each([['veg', 'D0002'], ['eggetarian', 'D0002'], ['jain', 'D0001']])('a %s eater can’t add %s', async (diet, dish_id) => {
    await expect(addToCart(db, await eater({ diet }), { dish_id })).rejects.toEqual(refused('DIET_CONFLICT'));
  });

  test('refuses every closed restaurant', async () => {
    const closed = await db.query(`select distinct on (r.id) d.id, r.city from dishes d join restaurants r on r.id = d.restaurant_id where not r.is_open`);
    expect(closed).toHaveLength(9);
    for (const d of closed) {
      await expect(addToCart(db, await eater({ diet: 'nonveg', city: d.city }), { dish_id: d.id })).rejects.toEqual(refused('RESTAURANT_CLOSED'));
    }
  });

  test('keeps to one restaurant unless told to start over', async () => {
    const user = await eater();
    const other = await dishAt(`r.city = 'Bengaluru' and r.is_open and r.id <> 'R001' and d.veg_type = 'veg'`);
    await addToCart(db, user, { dish_id: 'D0001' });
    await expect(addToCart(db, user, { dish_id: other.id })).rejects.toEqual(refused('DIFFERENT_RESTAURANT'));
    expect((await viewCart(db, user)).items).toHaveLength(1);
    const cart = await addToCart(db, user, { dish_id: other.id, replace_cart: true });
    expect(cart.items.map(i => i.dish_id)).toEqual([other.id]);
    expect(cart.restaurant!.id).toBe(other.restaurant_id);
  });

  test('a refused dish does not empty the cart, even with replace_cart', async () => {
    const user = await eater();
    const meat = await dishAt(`r.city = 'Bengaluru' and r.is_open and r.id <> 'R001' and d.veg_type = 'nonveg'`);
    await addToCart(db, user, { dish_id: 'D0001' });
    await expect(addToCart(db, user, { dish_id: meat.id, replace_cart: true })).rejects.toEqual(refused('DIET_CONFLICT'));
    expect((await viewCart(db, user)).items).toHaveLength(1);
  });

  test.each([
    ['an unknown dish', { dish_id: 'D9999' }, 'NOT_FOUND'],
    ['a negative quantity', { dish_id: 'D0001', quantity: -1 }, 'INVALID_INPUT'],
    ['half a dish', { dish_id: 'D0001', quantity: 1.5 }, 'INVALID_INPUT'],
    ['adding zero', { dish_id: 'D0001', quantity: 0 }, 'INVALID_INPUT'],
    ['far too many', { dish_id: 'D0001', quantity: 1000 }, 'INVALID_INPUT'],
  ])('refuses %s', async (_name, input, code) => {
    await expect(addToCart(db, await eater(), input)).rejects.toEqual(refused(code));
  });

  test('repeated adds can’t pass the per-dish limit', async () => {
    const user = await eater();
    await addToCart(db, user, { dish_id: 'D0001', quantity: 50 });
    await expect(addToCart(db, user, { dish_id: 'D0001' })).rejects.toEqual(refused('QUANTITY_LIMIT'));
  });

  test('adds made at the same moment are all counted', async () => {
    const user = await eater();
    await Promise.all(Array.from({ length: 8 }, () => addToCart(db, user, { dish_id: 'D0001' })));
    expect((await viewCart(db, user)).items[0].quantity).toBe(8);
  });

  test('warns when the total passes the budget', async () => {
    const user = await eater({ budget: 500 });
    expect((await addToCart(db, user, { dish_id: 'D0001' })).over_budget).toBe(false);
    const cart = await addToCart(db, user, { dish_id: 'D0001' });
    expect(cart.over_budget).toBe(true);
    expect(cart.warnings.join()).toMatch(/₹686.*₹500/);
  });

  test('warns about allergies that can’t be checked', async () => {
    const cart = await addToCart(db, await eater({ allergens: ['sesame'] }), { dish_id: 'D0001' });
    expect(cart.warnings.join()).toMatch(/sesame/);
  });

  test('carts belong to one user', async () => {
    const [a, b] = [await eater(), await eater()];
    await addToCart(db, a, { dish_id: 'D0001' });
    expect((await viewCart(db, b)).items).toEqual([]);
    await clearCart(db, b);
    expect((await viewCart(db, a)).items).toHaveLength(1);
  });
});

describe('preview', () => {
  test('returns everything the user needs to decide, and a confirmation id', async () => {
    const { preview } = await ready();
    expect(preview).toMatchObject({ total: 343, address: 'Bengaluru city centre', required_acknowledgements: [] });
    expect(preview.confirmation_id).toMatch(/^conf_[\w-]{20,}$/);
    const minutes = (Date.parse(preview.expires_at) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);
  });

  test('an empty cart can’t be previewed', async () => {
    await expect(previewOrder(db, await eater())).rejects.toEqual(refused('CART_EMPTY'));
  });

  test('refuses a restaurant in another city', async () => {
    const user = await eater({ city: 'Mumbai' });
    await addToCart(db, user, { dish_id: 'D0001' });
    await expect(previewOrder(db, user)).rejects.toEqual(refused('OUT_OF_DELIVERY_AREA'));
  });

  test('refuses a dish that became unsafe after it was added', async () => {
    const user = await eater();
    await addToCart(db, user, { dish_id: 'D0003' });
    await expect(previewOrder(db, { ...user, allergens: ['gluten'] })).rejects.toEqual(refused('ALLERGEN_CONFLICT'));
    await expect(previewOrder(db, { ...user, diet: 'jain', allergens: [] })).resolves.toBeTruthy();
  });

  test.each([
    [5, 1715, []], [6, 2058, ['high_value']],
  ])('%d dishes, ₹%d, needs %j', async (quantity, total, needs) => {
    expect((await ready({}, quantity)).preview).toMatchObject({ total, required_acknowledgements: needs });
  });

  test('exactly ₹2,000 is not above ₹2,000', async () => {
    const [d] = await db.query(
      `insert into dishes select 'T2000', restaurant_id, 'Test Thali', veg_type, jain_friendly, spice_level, allergens, 1000, prep_minutes, rating
       from dishes where id = 'D0001' on conflict do nothing returning id`);
    const user = await eater();
    await addToCart(db, user, { dish_id: d.id, quantity: 2 });
    expect(await previewOrder(db, user)).toMatchObject({ total: 2000, required_acknowledgements: [] });
    await db.query(`delete from cart_items where dish_id = 'T2000'`);
    await db.query(`delete from dishes where id = 'T2000'`);
  });

  test('a stated limit counts as well as the profile budget; the lower one wins', async () => {
    const user = await eater({ budget: 500 });
    await addToCart(db, user, { dish_id: 'D0001' });
    expect((await previewOrder(db, user)).required_acknowledgements).toEqual([]);
    expect((await previewOrder(db, user, { max_total: 300 })).required_acknowledgements).toEqual(['over_budget']);
    await addToCart(db, user, { dish_id: 'D0001' }); // now ₹686: over the ₹500 budget, under a stated ₹900
    expect((await previewOrder(db, user, { max_total: 900 })).required_acknowledgements).toEqual(['over_budget']);
  });
});

describe('placing an order', () => {
  test('works once with a good confirmation id, and empties the cart', async () => {
    const { user, preview } = await ready();
    const order = await placeOrder(db, user, { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ status: 'PLACED', total: 343, eta_minutes: preview.eta_minutes, address: preview.address, can_cancel: true });
    expect(order.items).toEqual([expect.objectContaining({ dish_id: 'D0001', quantity: 1, price: 343 })]);
    expect((await viewCart(db, user)).items).toEqual([]);

    const again = await placeOrder(db, user, { confirmation_id: preview.confirmation_id }).catch(e => e);
    expect(again.toJSON()).toMatchObject({ code: 'CONFIRMATION_USED', order_id: order.order_id });
    expect(await listOrders(db, user)).toHaveLength(1);
  });

  test('the same id used many times at once makes exactly one order', async () => {
    const { user, preview } = await ready();
    const results = await Promise.all(Array.from({ length: 8 }, () => placeOrder(db, user, preview).then(() => 'ok', e => e.code)));
    expect(results.sort()).toEqual([...Array(7).fill('CONFIRMATION_USED'), 'ok']);
    expect(await listOrders(db, user)).toHaveLength(1);
  });

  test('two previews of one cart still make only one order', async () => {
    const { user, preview } = await ready();
    const second = await previewOrder(db, user);
    const results = await Promise.allSettled([placeOrder(db, user, preview), placeOrder(db, user, second)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  });

  test.each([['conf_made_up'], [''], ['yes'], ['D0001'], ["' or '1'='1"]])('refuses the invented id %j', async confirmation_id => {
    const { user } = await ready();
    await expect(placeOrder(db, user, { confirmation_id })).rejects.toEqual(refused('CONFIRMATION_INVALID'));
    expect(await listOrders(db, user)).toEqual([]);
  });

  test('refuses a missing id', async () => {
    const { user } = await ready();
    await expect(placeOrder(db, user, {} as any)).rejects.toEqual(refused('INVALID_INPUT'));
  });

  test('refuses an expired id', async () => {
    const { user, preview } = await ready();
    await db.query(`update confirmations set expires_at = now() where id = $1`, [preview.confirmation_id]);
    await expect(placeOrder(db, user, preview)).rejects.toEqual(refused('CONFIRMATION_EXPIRED'));
  });

  test('refuses another user’s id without saying it exists', async () => {
    const { preview } = await ready();
    const thief = await ready();
    await expect(placeOrder(db, thief.user, preview)).rejects.toEqual(refused('CONFIRMATION_INVALID'));
  });

  test('refuses if the cart changed after the preview, even back to the same contents', async () => {
    const { user, preview } = await ready();
    await addToCart(db, user, { dish_id: 'D0005' });
    await expect(placeOrder(db, user, preview)).rejects.toEqual(refused('CART_CHANGED'));
    await addToCart(db, user, { dish_id: 'D0005', quantity: 0, mode: 'set' });
    await expect(placeOrder(db, user, preview)).rejects.toEqual(refused('CART_CHANGED'));
  });

  test('refuses if the restaurant closed after the preview', async () => {
    const { user, preview } = await ready();
    await db.query(`update restaurants set is_open = false where id = 'R001'`);
    try {
      await expect(placeOrder(db, user, preview)).rejects.toEqual(refused('RESTAURANT_CLOSED'));
    } finally {
      await db.query(`update restaurants set is_open = true where id = 'R001'`);
    }
  });

  test('refuses if an allergy was added after the preview', async () => {
    const user = await eater();
    await addToCart(db, user, { dish_id: 'D0003' });
    const preview = await previewOrder(db, user);
    await db.query(`update users set allergens = '{tree_nut}' where id = $1`, [user.id]);
    await expect(placeOrder(db, { ...user, allergens: ['tree_nut'] }, preview)).rejects.toEqual(refused('ALLERGEN_CONFLICT'));
  });

  test('above ₹2,000 it asks again, then accepts the same id with an acknowledgement', async () => {
    const { user, preview } = await ready({}, 6);
    const error = await placeOrder(db, user, preview).catch(e => e);
    expect(error.toJSON()).toMatchObject({ code: 'ACKNOWLEDGEMENT_REQUIRED', missing: ['high_value'] });
    expect(error.message).toMatch(/₹2,058/);
    expect(await listOrders(db, user)).toEqual([]);
    expect(await placeOrder(db, user, { confirmation_id: preview.confirmation_id, acknowledge: ['high_value'] })).toMatchObject({ total: 2058 });
  });

  test('each reason needs its own acknowledgement', async () => {
    const { user, preview } = await ready({ budget: 500 }, 6);
    expect(preview.required_acknowledgements).toEqual(['over_budget', 'high_value']);
    const place = (acknowledge: any) => placeOrder(db, user, { confirmation_id: preview.confirmation_id, acknowledge });
    expect((await place(['high_value']).catch(e => e)).toJSON()).toMatchObject({ missing: ['over_budget'] });
    expect((await place(['over_budget']).catch(e => e)).toJSON()).toMatchObject({ missing: ['high_value'] });
    await expect(place(['over_budget', 'high_value'])).resolves.toBeTruthy();
  });

  test('later price changes don’t alter a placed order', async () => {
    const { user, preview } = await ready();
    const { order_id } = await placeOrder(db, user, preview);
    await db.query(`update dishes set price = 999 where id = 'D0001'`);
    try {
      expect((await trackOrder(db, user, order_id)).total).toBe(343);
      expect((await trackOrder(db, user, order_id)).items[0].price).toBe(343);
    } finally {
      await db.query(`update dishes set price = 343 where id = 'D0001'`);
    }
  });

  test('a price change after the preview needs a new preview', async () => {
    const { user, preview } = await ready();
    await db.query(`update dishes set price = 400 where id = 'D0001'`);
    try {
      await expect(placeOrder(db, user, preview)).rejects.toEqual(refused('CART_CHANGED'));
    } finally {
      await db.query(`update dishes set price = 343 where id = 'D0001'`);
    }
  });
});

describe('tracking and cancelling', () => {
  const placed = async () => {
    const { user, preview } = await ready();
    return { user, order: await placeOrder(db, user, preview) };
  };
  /** Moves an order's whole timeline into the past. */
  const age = (id: string, column: string) =>
    db.query(
      `update orders set placed_at = placed_at - s, accepted_at = accepted_at - s, preparing_at = preparing_at - s,
         out_for_delivery_at = out_for_delivery_at - s, delivered_at = delivered_at - s
       from (select ${column} - now() + interval '10 milliseconds' as s from orders where id = $1) x where id = $1`, [id]);

  test('moves through every stage in order', async () => {
    const { user, order } = await placed();
    for (const [column, status] of [
      ['accepted_at', 'ACCEPTED'], ['preparing_at', 'PREPARING'], ['out_for_delivery_at', 'OUT_FOR_DELIVERY'], ['delivered_at', 'DELIVERED'],
    ]) {
      await age(order.order_id, column);
      const now = await trackOrder(db, user, order.order_id);
      expect(now.status).toBe(status);
      expect(now.timeline.filter(s => s.done).at(-1)!.status).toBe(status);
    }
    expect(await trackOrder(db, user, order.order_id)).toMatchObject({ arrives_in_minutes: 0, can_cancel: false });
  });

  test('without an id, tracks the latest order', async () => {
    const { user, order } = await placed();
    expect((await trackOrder(db, user)).order_id).toBe(order.order_id);
    await expect(trackOrder(db, await eater())).rejects.toEqual(refused('NOT_FOUND'));
  });

  test('can be cancelled while it is being prepared', async () => {
    const { user, order } = await placed();
    await age(order.order_id, 'preparing_at');
    expect(await cancelOrder(db, user, order.order_id)).toMatchObject({ status: 'CANCELLED', can_cancel: false });
    expect((await trackOrder(db, user, order.order_id)).status).toBe('CANCELLED');
    await expect(cancelOrder(db, user, order.order_id)).rejects.toEqual(refused('CANNOT_CANCEL'));
  });

  test('can’t be cancelled once it is out for delivery', async () => {
    const { user, order } = await placed();
    await age(order.order_id, 'out_for_delivery_at');
    await expect(cancelOrder(db, user, order.order_id)).rejects.toEqual(refused('CANNOT_CANCEL'));
    expect((await trackOrder(db, user, order.order_id)).status).toBe('OUT_FOR_DELIVERY');
  });

  test('other users can neither see nor cancel an order', async () => {
    const { user: owner, order } = await placed();
    const stranger = await eater();
    await expect(trackOrder(db, stranger, order.order_id)).rejects.toEqual(refused('NOT_FOUND'));
    await expect(cancelOrder(db, stranger, order.order_id)).rejects.toEqual(refused('NOT_FOUND'));
    expect(await listOrders(db, stranger)).toEqual([]);
    expect((await listOrders(db, owner)).map(o => o.status)).not.toContain('CANCELLED');
  });
});
