import type { User } from './auth';
import { RESTAURANT_COLUMNS } from './catalog';
import type { Db } from './db';
import { AppError } from './errors';
import { parse } from './profile';
import { blockReasons, DIET_LABEL, untrackedAllergens, type DishFacts } from './rules';
import { addInput, MAX_PER_DISH, type AddInput, type Cart } from './schemas';
import { understandAllergens } from './understand';

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

interface OrderableDish extends DishFacts {
  id: string;
  name: string;
  restaurant_name: string;
  is_open: boolean;
}

/** Throws unless this user may order this dish right now. Every path into a cart or an order goes through here. */
export function assertOrderable(user: User, dish: OrderableDish): void {
  const [worst] = blockReasons(user, dish);
  if (worst?.code === 'ALLERGEN_CONFLICT') {
    throw new AppError('ALLERGEN_CONFLICT', `${dish.name} (${dish.id}) ${worst.text}, which this user is allergic to or avoids. It can't be ordered.`);
  }
  if (worst) {
    throw new AppError('DIET_CONFLICT', `${dish.name} (${dish.id}) is ${worst.text}, and this user's diet is ${DIET_LABEL[user.diet]}. It can't be ordered.`);
  }
  if (!dish.is_open) throw new AppError('RESTAURANT_CLOSED', `${dish.restaurant_name} is closed and can't take orders.`);
}

/** Locks the user's cart until the transaction ends, so simultaneous changes happen one after another. */
export async function lockCart(tx: Db, userId: string) {
  const [cart] = await tx.query<{ version: number; restaurant_id: string | null }>(
    'select version, restaurant_id from carts where user_id = $1 for update', [userId],
  );
  return cart;
}

/** `addedBy` is the friend's name when the dish comes in through a group link. */
export async function addToCart(db: Db, user: User, input: AddInput, addedBy?: string): Promise<Cart> {
  const { dish_id, quantity, mode, replace_cart, exclude_allergens = [] } = parse(addInput, input);
  const eater = { ...user, allergens: [...user.allergens, ...(await understandAllergens(db, exclude_allergens))] };
  return db.tx(async tx => {
    const cart = await lockCart(tx, user.id);
    const [dish] = await tx.query<OrderableDish & { restaurant_id: string }>(
      `select d.*, r.name as restaurant_name, r.is_open from dishes d join restaurants r on r.id = d.restaurant_id where d.id = $1`,
      [dish_id],
    );
    if (!dish) throw new AppError('NOT_FOUND', `There is no dish ${dish_id}.`);

    if (quantity === 0) {
      await tx.query('delete from cart_items where user_id = $1 and dish_id = $2', [user.id, dish_id]);
    } else {
      assertOrderable(eater, dish);
      if (cart.restaurant_id && cart.restaurant_id !== dish.restaurant_id && !replace_cart) {
        throw new AppError('DIFFERENT_RESTAURANT',
          `The cart has dishes from another restaurant (${cart.restaurant_id}), and one order comes from one restaurant. To start over with ${dish.restaurant_name}, use replace_cart.`);
      }
      if (replace_cart) await tx.query('delete from cart_items where user_id = $1', [user.id]);
      const [item] = await tx.query<{ quantity: number }>(
        `insert into cart_items as c (user_id, dish_id, quantity, added_by) values ($1, $2, $3, $4)
         on conflict (user_id, dish_id) do update set
           quantity = case when $5 = 'set' then excluded.quantity else c.quantity + excluded.quantity end,
           added_by = array(select distinct unnest(c.added_by || excluded.added_by))
         where case when $5 = 'set' then excluded.quantity else c.quantity + excluded.quantity end <= $6
         returning quantity`,
        [user.id, dish_id, quantity, addedBy ? [addedBy] : [], mode, MAX_PER_DISH],
      );
      if (!item) throw new AppError('QUANTITY_LIMIT', `At most ${MAX_PER_DISH} of one dish per order.`);
    }
    await touchCart(tx, user.id);
    return viewCart(tx, user);
  });
}

/** Records a change: the restaurant follows the items, and the new version invalidates earlier previews. */
async function touchCart(tx: Db, userId: string): Promise<void> {
  await tx.query(
    `update carts set version = version + 1, restaurant_id =
       (select d.restaurant_id from cart_items i join dishes d on d.id = i.dish_id where i.user_id = $1 limit 1)
     where user_id = $1`, [userId],
  );
}

export async function clearCart(db: Db, user: User): Promise<Cart> {
  return db.tx(async tx => {
    await lockCart(tx, user.id);
    await tx.query('delete from cart_items where user_id = $1', [user.id]);
    await touchCart(tx, user.id);
    return viewCart(tx, user);
  });
}

export async function viewCart(db: Db, user: User, maxTotal?: number): Promise<Cart> {
  const items = await db.query<Cart['items'][number] & { prep_minutes: number }>(
    `select i.dish_id, d.name, i.quantity, d.price, i.quantity * d.price as line_total, d.veg_type, d.spice_level,
            d.allergens, i.added_by, d.prep_minutes
     from cart_items i join dishes d on d.id = i.dish_id where i.user_id = $1 order by i.added_at, i.dish_id`, [user.id],
  );
  const [restaurant] = await db.query<NonNullable<Cart['restaurant']>>(
    `select ${RESTAURANT_COLUMNS} from carts c join restaurants r on r.id = c.restaurant_id where c.user_id = $3`,
    [user.lat, user.lng, user.id],
  );
  const total = items.reduce((sum, i) => sum + i.line_total, 0);
  const budget = Math.min(user.budget ?? Infinity, maxTotal ?? Infinity);
  const overBudget = total > budget;

  const warnings: string[] = [];
  if (overBudget) warnings.push(`The total of ${rupees(total)} is above the budget of ${rupees(budget)}.`);
  if (restaurant && restaurant.city !== user.city) warnings.push(`${restaurant.name} is in ${restaurant.city} and doesn't deliver to ${user.city}.`);
  if (restaurant && !restaurant.is_open) warnings.push(`${restaurant.name} has closed.`);
  const unknown = untrackedAllergens(user.allergens);
  if (items.length && unknown.length) warnings.push(`Twiggy has no data about ${unknown.join(', ')}, so that allergy can't be checked.`);

  return {
    restaurant: restaurant ?? null,
    items: items.map(({ prep_minutes: _prep, ...item }) => item),
    total,
    // The kitchen cooks everything together, so the slowest dish decides.
    eta_minutes: restaurant ? Math.max(...items.map(i => i.prep_minutes)) + restaurant.travel_minutes : null,
    budget: Number.isFinite(budget) ? Math.floor(budget) : null,
    over_budget: overBudget,
    warnings,
  };
}
