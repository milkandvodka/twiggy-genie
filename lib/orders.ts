import { randomBytes } from 'node:crypto';
import type { User } from './auth';
import { assertOrderable, lockCart, rupees, viewCart } from './cart';
import type { Db } from './db';
import { AppError } from './errors';
import { parse } from './profile';
import type { DishFacts } from './rules';
import { placeInput, previewInput, STAGES, type Acknowledgement, type Order, type PlaceInput, type Preview } from './schemas';
import { schedule, simulationSpeed, statusAt, type Timeline } from './simulator';

/** Above this total, the user is asked a second time. */
export const HIGH_VALUE = 2000;
const CONFIRMATION_MINUTES = 10;

type OrderLine = DishFacts & { id: string; name: string; price: number; quantity: number; prep_minutes: number; added_by: string[]; restaurant_name: string; is_open: boolean };

/** Checks every dish in the cart again. The profile or the restaurant may have changed since it was added. */
async function assertCartOrderable(db: Db, user: User): Promise<OrderLine[]> {
  const lines = await db.query<OrderLine & { city: string }>(
    `select d.*, i.quantity, i.added_by, r.name as restaurant_name, r.is_open, r.city
     from cart_items i join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
     where i.user_id = $1 order by i.added_at, d.id`, [user.id],
  );
  if (!lines.length) throw new AppError('CART_EMPTY', 'The cart is empty.');
  for (const line of lines) assertOrderable(user, line);
  if (lines[0].city !== user.city) {
    throw new AppError('OUT_OF_DELIVERY_AREA', `${lines[0].restaurant_name} is in ${lines[0].city} and doesn't deliver to ${user.city}.`);
  }
  return lines;
}

export async function previewOrder(db: Db, user: User, input: { max_total?: number } = {}): Promise<Preview> {
  const { max_total } = parse(previewInput, input);
  return db.tx(async tx => {
    const { version } = await lockCart(tx, user.id);
    await assertCartOrderable(tx, user);
    const cart = await viewCart(tx, user, max_total);
    const required: Acknowledgement[] = [];
    if (cart.over_budget) required.push('over_budget');
    if (cart.total > HIGH_VALUE) required.push('high_value');

    const [row] = await tx.query<{ id: string; expires_at: Date }>(
      `insert into confirmations (id, user_id, cart_version, total, required_ack, expires_at)
       values ($1, $2, $3, $4, $5, now() + make_interval(mins => $6)) returning id, expires_at`,
      [`conf_${randomBytes(18).toString('base64url')}`, user.id, version, cart.total, required, CONFIRMATION_MINUTES],
    );
    return {
      ...cart,
      confirmation_id: row.id,
      expires_at: row.expires_at.toISOString(),
      address: user.address,
      required_acknowledgements: required,
    };
  });
}

interface Confirmation {
  id: string;
  cart_version: number;
  total: number;
  required_ack: Acknowledgement[];
  used_at: Date | null;
  expired: boolean;
}

export async function placeOrder(db: Db, user: User, input: PlaceInput): Promise<Order> {
  const { confirmation_id, acknowledge } = parse(placeInput, input);
  const orderId = await db.tx(async tx => {
    // The row lock makes simultaneous calls with one id take turns; the later ones then find it used.
    const [confirmation] = await tx.query<Confirmation>(
      `select id, cart_version, total, required_ack, used_at, expires_at <= now() as expired
       from confirmations where id = $1 and user_id = $2 for update`, [confirmation_id, user.id],
    );
    if (!confirmation) {
      throw new AppError('CONFIRMATION_INVALID', 'That confirmation id is not valid. Call preview_order, show the user the preview, and use the id it returns.');
    }
    if (confirmation.used_at) {
      const [order] = await tx.query('select id from orders where confirmation_id = $1', [confirmation_id]);
      throw new AppError('CONFIRMATION_USED', `This confirmation was already used for order ${order.id}. No new order was placed.`, { order_id: order.id });
    }
    if (confirmation.expired) throw new AppError('CONFIRMATION_EXPIRED', 'That preview has expired. Show the user a new one with preview_order.');

    const cart = await lockCart(tx, user.id);
    const changed = new AppError('CART_CHANGED', 'The cart changed after that preview. Show the user a new one with preview_order.');
    if (cart.version !== confirmation.cart_version) throw changed;
    const lines = await assertCartOrderable(tx, user);
    const total = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
    if (total !== confirmation.total) throw changed;

    const missing = confirmation.required_ack.filter(a => !acknowledge.includes(a));
    if (missing.length) throw askAgain(missing, total);
    return createOrder(tx, user, confirmation, lines);
  });
  return trackOrder(db, user, orderId);
}

function askAgain(missing: Acknowledgement[], total: number): AppError {
  const why = {
    over_budget: 'it is over the user’s budget',
    high_value: `it is above ${rupees(HIGH_VALUE)}`,
  };
  return new AppError('ACKNOWLEDGEMENT_REQUIRED',
    `Not placed. The total is ${rupees(total)} and ${missing.map(m => why[m]).join(', and ')}. Ask the user again. If they agree, call place_order with the same confirmation_id and acknowledge: ${JSON.stringify(missing)}.`,
    { missing });
}

async function createOrder(tx: Db, user: User, confirmation: Confirmation, lines: OrderLine[]): Promise<string> {
  const { restaurant, eta_minutes } = await viewCart(tx, user);
  const prep = Math.max(...lines.map(l => l.prep_minutes));
  const t = schedule(new Date(), { prep, travel: restaurant!.travel_minutes }, simulationSpeed());
  const id = `ORD-${randomBytes(5).toString('hex').toUpperCase()}`;
  await tx.query(
    `insert into orders (id, user_id, confirmation_id, restaurant_id, total, address, eta_minutes,
                         placed_at, accepted_at, preparing_at, out_for_delivery_at, delivered_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, user.id, confirmation.id, restaurant!.id, confirmation.total, user.address, eta_minutes,
      t.placed_at, t.accepted_at, t.preparing_at, t.out_for_delivery_at, t.delivered_at],
  );
  await tx.query(
    `insert into order_items (order_id, dish_id, name, price, quantity, added_by)
     select $1, d.id, d.name, d.price, i.quantity, i.added_by
     from cart_items i join dishes d on d.id = i.dish_id where i.user_id = $2`, [id, user.id],
  );
  await tx.query('update confirmations set used_at = now() where id = $1', [confirmation.id]);
  await tx.query('delete from cart_items where user_id = $1', [user.id]);
  await tx.query('update carts set version = version + 1, restaurant_id = null where user_id = $1', [user.id]);
  return id;
}

// ---------------------------------------------------------------- after ordering

const ORDER_SELECT = `
  select o.*, r.name as restaurant_name,
    (select jsonb_agg(jsonb_build_object('dish_id', i.dish_id, 'name', i.name, 'quantity', i.quantity, 'price', i.price,
                                         'added_by', to_jsonb(i.added_by)) order by i.dish_id)
     from order_items i where i.order_id = o.id) as items
  from orders o join restaurants r on r.id = o.restaurant_id`;

type OrderRow = Timeline & Record<string, any> & { cancelled_at: Date | null };

function toOrder(row: OrderRow, now = new Date()): Order {
  const status = statusAt(row, now);
  const times = [row.placed_at, row.accepted_at, row.preparing_at, row.out_for_delivery_at, row.delivered_at];
  const left = ((row.delivered_at.getTime() - now.getTime()) / 60_000) * simulationSpeed();
  return {
    order_id: row.id,
    status,
    restaurant: { id: row.restaurant_id, name: row.restaurant_name },
    items: row.items,
    total: row.total,
    address: row.address,
    eta_minutes: row.eta_minutes,
    arrives_in_minutes: status === 'CANCELLED' ? null : Math.max(0, Math.ceil(left)),
    can_cancel: status !== 'CANCELLED' && now < row.out_for_delivery_at,
    placed_at: row.placed_at.toISOString(),
    timeline: STAGES.map((stage, i) => ({ status: stage, at: times[i].toISOString(), done: times[i] <= (row.cancelled_at ?? now) })),
  };
}

export async function trackOrder(db: Db, user: User, orderId?: string): Promise<Order> {
  const [row] = await db.query<OrderRow>(
    `${ORDER_SELECT} where o.user_id = $1 and ($2::text is null or o.id = $2) order by o.placed_at desc limit 1`, [user.id, orderId ?? null],
  );
  if (!row) throw new AppError('NOT_FOUND', orderId ? `You have no order ${orderId}.` : 'You have no orders yet.');
  return toOrder(row);
}

export async function listOrders(db: Db, user: User, limit = 20): Promise<Order[]> {
  const rows = await db.query<OrderRow>(`${ORDER_SELECT} where o.user_id = $1 order by o.placed_at desc limit $2`, [user.id, limit]);
  return rows.map(r => toOrder(r));
}

export async function cancelOrder(db: Db, user: User, orderId: string): Promise<Order> {
  // The conditions are in the update itself, so an order can't leave the kitchen between a check and the write.
  const done = await db.query(
    `update orders set cancelled_at = now()
     where id = $1 and user_id = $2 and cancelled_at is null and out_for_delivery_at > now() returning id`, [orderId, user.id],
  );
  const order = await trackOrder(db, user, orderId);
  if (!done.length) {
    throw new AppError('CANNOT_CANCEL', order.status === 'CANCELLED'
      ? `Order ${orderId} is already cancelled.`
      : `Order ${orderId} is ${order.status.replaceAll('_', ' ').toLowerCase()} and can no longer be cancelled.`);
  }
  return order;
}

/** What this user orders most, for "my usual". Dishes that friends added to a group order are theirs, not the user's. */
export async function usualDishes(db: Db, user: User) {
  return db.query<{ dish_id: string; name: string; restaurant_name: string; times: number }>(
    `select i.dish_id, i.name, r.name as restaurant_name, count(*)::int as times
     from orders o join order_items i on i.order_id = o.id join restaurants r on r.id = o.restaurant_id
     where o.user_id = $1 and o.cancelled_at is null and r.city = $2 and i.added_by = '{}'
     group by i.dish_id, i.name, r.name order by times desc, max(o.placed_at) desc limit 5`, [user.id, user.city],
  );
}
