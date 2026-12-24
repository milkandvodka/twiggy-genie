import type { User } from './auth';
import type { Db } from './db';
import { AppError } from './errors';
import { blockReasons, untrackedAllergens, type Diet, type Eater } from './rules';
import type { Dish, Menu, SearchFilters, SearchResult } from './schemas';
import { searchInput } from './schemas';
import { parse } from './profile';
import { understandAllergens } from './understand';

/**
 * What we select for a restaurant. `description` is deliberately missing: it is free text written by restaurants,
 * some of it tries to instruct AI assistants, and it says nothing that cuisine and city don't.
 * Expects the user's lat and lng as $1 and $2.
 */
export const RESTAURANT_COLUMNS = `r.id, r.name, r.city, r.cuisine, r.rating, r.price_band, r.open_hours, r.is_open,
  travel_minutes(r.lat, r.lng, $1, $2) as travel_minutes`;
const DISH_COLUMNS = `d.id, d.name, d.price, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.rating, d.prep_minutes`;

/** One ILIKE pattern per word, so spacing doesn't matter. Plurals lose their s, and % and _ are made literal. */
const patterns = (text = '') =>
  text.split(' ').filter(Boolean).map(w => {
    const word = w.length > 3 && w.toLowerCase().endsWith('s') ? w.slice(0, -1) : w;
    return `%${word.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
  });

/** The profile plus any stricter wishes in this search. Wishes can only narrow what the profile allows. */
async function strictest(db: Db, user: Eater, f: SearchFilters): Promise<Eater> {
  let diet: Diet = user.diet;
  if (f.jain_only) diet = 'jain';
  else if (f.veg_only && diet !== 'jain') diet = 'veg';
  return { diet, allergens: [...new Set([...user.allergens, ...(await understandAllergens(db, f.exclude_allergens ?? []))])] };
}

const compare: Record<string, (a: Dish, b: Dish) => number> = {
  rating: (a, b) => b.rating - a.rating || a.price - b.price,
  price: (a, b) => a.price - b.price || b.rating - a.rating,
  eta: (a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating,
};

export async function searchRestaurants(db: Db, user: User, filters: SearchFilters): Promise<SearchResult> {
  const f = parse(searchInput, filters);
  // A dish search also looks at the cuisine, so that "dessert" finds gulab jamun.
  const rows = await db.query(
    `select r.*, ${DISH_COLUMNS.split(', ').map(c => `${c} as dish_${c.slice(2)}`).join(', ')}
     from (select ${RESTAURANT_COLUMNS} from restaurants r
           where r.city = $3 and (r.is_open or $4) and r.rating >= $5
             and r.cuisine ilike all($6::text[]) and r.name ilike all($7::text[])) r
     join dishes d on d.restaurant_id = r.id
     where (d.name || ' ' || r.cuisine) ilike all($8::text[])
       and d.price <= $9 and d.spice_level between $10 and $11 and d.prep_minutes + r.travel_minutes <= $12`,
    [
      user.lat, user.lng, user.city, f.include_closed, f.min_rating ?? 0,
      patterns(f.cuisine), patterns(f.restaurant_name), patterns(f.dish),
      Math.floor(f.max_price ?? 1e9), f.min_spice ?? 0, f.max_spice ?? 5, Math.floor(f.max_eta_minutes ?? 1e9),
    ],
  );
  const eater = await strictest(db, user, f);
  const found = new Map<string, SearchResult['restaurants'][number]>();
  const blocked = { count: 0, reasons: new Set<string>() };
  for (const row of rows) {
    const { dish, restaurant } = split(row);
    const reasons = blockReasons(eater, dish);
    if (reasons.length) {
      blocked.count++;
      reasons.forEach(r => blocked.reasons.add(r.text));
      continue;
    }
    const entry = found.get(restaurant.id) ?? { ...restaurant, matching_dish_count: 0, matching_dishes: [] };
    entry.matching_dish_count++;
    entry.matching_dishes.push(dish);
    found.set(restaurant.id, entry);
  }

  const order = compare[f.sort];
  const restaurants = [...found.values()];
  for (const r of restaurants) r.matching_dishes = r.matching_dishes.sort(order).slice(0, f.dishes_per_restaurant);
  restaurants.sort((a, b) => (f.sort === 'rating' ? b.rating - a.rating : 0) || order(a.matching_dishes[0], b.matching_dishes[0]));

  const cuisines = await db.query<{ cuisine: string }>(
    'select distinct cuisine from restaurants where city = $1 and is_open order by cuisine', [user.city],
  );
  const closed = f.restaurant_name
    ? await db.query<{ name: string }>(
      'select name from restaurants where city = $1 and not is_open and name ilike all($2::text[]) order by name', [user.city, patterns(f.restaurant_name)],
    )
    : [];
  return {
    city: user.city,
    total_restaurants: restaurants.length,
    restaurants: restaurants.slice(0, f.limit),
    blocked_matches: { count: blocked.count, reasons: [...blocked.reasons].sort() },
    closed_restaurants: closed.map(r => r.name),
    available_cuisines: cuisines.map(c => c.cuisine),
    unverifiable_allergens: untrackedAllergens(eater.allergens),
  };
}

/** Separates a joined row into its restaurant and its dish (columns prefixed dish_). */
function split(row: Record<string, any>) {
  const restaurant: Record<string, any> = {};
  const dish: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('dish_')) dish[key.slice(5)] = value;
    else restaurant[key] = value;
  }
  dish.eta_minutes = dish.prep_minutes + restaurant.travel_minutes;
  return { dish: dish as Dish, restaurant: restaurant as Omit<SearchResult['restaurants'][number], 'matching_dish_count' | 'matching_dishes'> };
}

export async function getMenu(db: Db, user: User, restaurantId: string, opts: { only_allowed?: boolean } = {}): Promise<Menu> {
  const [r] = await db.query(`select ${RESTAURANT_COLUMNS} from restaurants r where r.id = $3`, [user.lat, user.lng, restaurantId]);
  if (!r) throw new AppError('NOT_FOUND', `There is no restaurant ${restaurantId}.`);
  const rows = await db.query<Dish>(`select ${DISH_COLUMNS} from dishes d where d.restaurant_id = $1 order by d.id`, [restaurantId]);
  const dishes = rows.map(d => {
    const reasons = blockReasons(user, d);
    return { ...d, eta_minutes: d.prep_minutes + r.travel_minutes, allowed: !reasons.length, blocked_because: reasons.map(x => x.text) };
  });
  return {
    restaurant: { ...(r as Menu['restaurant']), delivers_to_you: r.city === user.city },
    dishes: opts.only_allowed ? dishes.filter(d => d.allowed) : dishes,
    unverifiable_allergens: untrackedAllergens(user.allergens),
  };
}
