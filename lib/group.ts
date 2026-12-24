/**
 * Group orders. The host shares a link; anyone with it can add dishes to the host's cart, under the host's rules, and
 * nothing else. They can't remove, order, or see anything about the host beyond a first name.
 */
import { randomBytes } from 'node:crypto';
import * as z from 'zod';
import { USER_COLUMNS, type User } from './auth';
import { addToCart, viewCart } from './cart';
import { getMenu } from './catalog';
import type { Db } from './db';
import { AppError } from './errors';
import { parse } from './profile';

export async function createGroupLink(db: Db, host: User): Promise<{ code: string; expires_at: Date }> {
  // Keeps a link that still works; replaces one that has expired.
  const [link] = await db.query<{ code: string; expires_at: Date }>(
    `insert into group_links as g (code, user_id, expires_at) values ($1, $2, now() + interval '24 hours')
     on conflict (user_id) do update set
       code = case when g.expires_at > now() then g.code else excluded.code end,
       expires_at = case when g.expires_at > now() then g.expires_at else excluded.expires_at end
     returning code, expires_at`, [randomBytes(12).toString('base64url'), host.id],
  );
  return link;
}

/** The link that works right now, if there is one. */
export async function activeGroupLink(db: Db, host: User): Promise<{ code: string; expires_at: Date } | null> {
  const [link] = await db.query<{ code: string; expires_at: Date }>(
    'select code, expires_at from group_links where user_id = $1 and expires_at > now()', [host.id],
  );
  return link ?? null;
}

export async function endGroupLink(db: Db, host: User): Promise<void> {
  await db.query('delete from group_links where user_id = $1', [host.id]);
}

async function hostOf(db: Db, code: string): Promise<User> {
  const [host] = await db.query<User>(
    `select ${USER_COLUMNS} from users where id = (select user_id from group_links where code = $1 and expires_at > now())`, [code],
  );
  if (!host) throw new AppError('NOT_FOUND', 'This group link has ended. Ask for a new one.');
  return host;
}

export async function viewGroup(db: Db, code: string) {
  const host = await hostOf(db, code);
  const cart = await viewCart(db, host);
  const menu = cart.restaurant ? (await getMenu(db, host, cart.restaurant.id, { only_allowed: true })).dishes : [];
  return {
    host: host.name.split(' ')[0],
    restaurant: cart.restaurant && { id: cart.restaurant.id, name: cart.restaurant.name, cuisine: cart.restaurant.cuisine },
    items: cart.items.map(i => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity, line_total: i.line_total, added_by: i.added_by })),
    total: cart.total,
    // Only dishes that fit the host's diet and allergies, without saying that others were left out.
    menu: menu.map(d => ({ id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens, eta_minutes: d.eta_minutes, rating: d.rating })),
  };
}
export type Group = Awaited<ReturnType<typeof viewGroup>>;

const friendInput = z.object({
  dish_id: z.string().max(20),
  // Typed by strangers, shown to the host and read by AI assistants: only the characters that a name needs.
  name: z.string().trim().regex(/^[\p{L}\p{M}\d .'’-]{1,24}$/u, 'Use up to 24 letters for your name.'),
  quantity: z.number().int().min(1).max(10).default(1),
});

export async function addToGroup(db: Db, code: string, input: z.input<typeof friendInput>): Promise<void> {
  const { dish_id, name, quantity } = parse(friendInput, input);
  const host = await hostOf(db, code);
  if (!(await viewCart(db, host)).restaurant) {
    throw new AppError('CART_EMPTY', `${host.name.split(' ')[0]} hasn’t picked a restaurant yet.`);
  }
  try {
    await addToCart(db, host, { dish_id, quantity }, name);
  } catch (error) {
    if (error instanceof AppError && ['ALLERGEN_CONFLICT', 'DIET_CONFLICT'].includes(error.code)) {
      throw new AppError('DIET_CONFLICT', 'That dish isn’t available for this group order.'); // the reason is the host's business
    }
    throw error;
  }
}
