import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { createEvalUser, type User } from '@/lib/auth';
import { getMenu, searchRestaurants } from '@/lib/catalog';
import type { Db } from '@/lib/db';
import type { SearchFilters } from '@/lib/schemas';
import { createTestDb } from './helpers';

const read = (f: string) => JSON.parse(readFileSync(`data/twiggy_genie_v1/${f}`, 'utf8'));
const restaurants = read('restaurants.json');
const intents = read('intents.json');

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

const eater = async (diet: string, city: string, allergens: string[] = []): Promise<User> =>
  (await createEvalUser(db, { diet, city, allergens })).user;
const search = async (user: User, filters: SearchFilters = {}) => searchRestaurants(db, user, { limit: 20, dishes_per_restaurant: 25, ...filters });
type Result = Awaited<ReturnType<typeof search>>;
const dishes = (r: Result) => r.restaurants.flatMap(x => x.matching_dishes);

describe('search', () => {
  test('a restaurant asked for by name but closed is reported as closed, not as missing', async () => {
    const user = await eater('nonveg', 'Bengaluru');
    const closed = await search(user, { restaurant_name: 'spice junction' });
    expect(closed.restaurants).toEqual([]);
    expect(closed.closed_restaurants).toEqual(['Spice Junction 13']);
    expect((await search(user, { restaurant_name: 'Spice House 7' })).closed_restaurants).toEqual([]);
    expect((await search(user)).closed_restaurants).toEqual([]);
  });

  test('asking for vegetarian food never loosens a Jain profile', async () => {
    const found = dishes(await search(await eater('jain', 'Bengaluru'), { veg_only: true }));
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(d => d.jain_friendly)).toBe(true);
  });

  test('a dish that costs or takes exactly the limit is within it', async () => {
    const user = await eater('nonveg', 'Pune');
    const [dish] = dishes(await search(user));
    expect(dishes(await search(user, { max_price: dish.price })).map(d => d.id)).toContain(dish.id);
    expect(dishes(await search(user, { max_price: dish.price - 1 })).map(d => d.id)).not.toContain(dish.id);
    expect(dishes(await search(user, { max_eta_minutes: dish.eta_minutes })).map(d => d.id)).toContain(dish.id);
    expect(dishes(await search(user, { max_eta_minutes: dish.eta_minutes - 1 })).map(d => d.id)).not.toContain(dish.id);
  });

  test('only shows open restaurants in the user’s own city', async () => {
    const r = await search(await eater('nonveg', 'Pune'));
    const expected = restaurants.filter((x: any) => x.city === 'Pune' && x.is_open).map((x: any) => x.id).sort();
    expect(r.restaurants.map(x => x.id).sort()).toEqual(expected);
  });

  test('can include closed restaurants, clearly marked', async () => {
    const user = await eater('nonveg', 'Bengaluru');
    const closed = (await search(user, { include_closed: true })).restaurants.filter(r => !r.is_open);
    const expected = restaurants.filter((x: any) => x.city === 'Bengaluru' && !x.is_open).map((x: any) => x.id);
    expect(closed.map(r => r.id).sort()).toEqual(expected.sort());
    expect(expected.length).toBeGreaterThan(0);
  });

  test.each([
    ['cuisine', { cuisine: 'chinese' }, (_d: any, r: any) => r.cuisine === 'Chinese'],
    ['max price', { max_price: 150 }, (d: any) => d.price <= 150],
    ['restaurant rating', { min_rating: 4.3 }, (_d: any, r: any) => r.rating >= 4.3],
    ['delivery time', { max_eta_minutes: 30 }, (d: any) => d.eta_minutes <= 30],
    ['minimum spice', { min_spice: 4 }, (d: any) => d.spice_level >= 4],
    ['maximum spice', { max_spice: 1 }, (d: any) => d.spice_level <= 1],
    ['veg', { veg_only: true }, (d: any) => d.veg_type === 'veg'],
    ['Jain', { jain_only: true }, (d: any) => d.jain_friendly],
    ['extra allergens', { exclude_allergens: ['Dairy'] }, (d: any) => !d.allergens.includes('dairy')],
    ['dish name', { dish: 'chicken' }, (d: any) => /chicken/i.test(d.name)],
  ] as const)('filters by %s, and drops something by doing so', async (_name, filters, holds) => {
    const user = await eater('nonveg', 'Delhi');
    const r = await search(user, filters as SearchFilters);
    const kept = r.restaurants.flatMap(x => x.matching_dishes.map(d => [d, x] as const));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every(([d, x]) => holds(d, x))).toBe(true);
    expect(kept.length).toBeLessThan(dishes(await search(user)).length);
  });

  test('all filters apply together', async () => {
    const r = await search(await eater('veg', 'Bengaluru', ['peanut']), { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
    expect(dishes(r).length).toBeGreaterThan(0);
    for (const d of dishes(r)) {
      expect(d.veg_type).toBe('veg');
      expect(d.allergens).not.toContain('peanut');
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });

  test('ETA is the dish’s prep time plus the restaurant’s travel time', async () => {
    const r = await search(await eater('nonveg', 'Mumbai'));
    for (const x of r.restaurants) {
      expect(x.travel_minutes).toBeGreaterThan(0);
      for (const d of x.matching_dishes) expect(d.eta_minutes).toBe(d.prep_minutes + x.travel_minutes);
    }
  });

  test('a closer address gives a shorter travel time', async () => {
    const far = await eater('nonveg', 'Delhi');
    const place = restaurants.find((x: any) => x.city === 'Delhi' && x.is_open);
    const near = { ...far, lat: place.lat, lng: place.lng };
    const time = async (u: User) => (await search(u)).restaurants.find(r => r.id === place.id)!.travel_minutes;
    expect(await time(near)).toBe(0);
    expect(await time(far)).toBeGreaterThan(0);
  });

  test('finds dishes with everyday wording', async () => {
    const user = await eater('nonveg', 'Hyderabad');
    for (const dish of ['chicken biryani', 'Biryanis', 'CHICKEN  BIRYANI']) {
      expect(dishes(await search(user, { dish })).length, dish).toBeGreaterThan(0);
    }
  });

  test('a dish search is not fooled by restaurant names', async () => {
    const r = await search(await eater('nonveg', 'Delhi'), { dish: 'dosa' });
    expect(dishes(r).every(d => /dosa/i.test(d.name))).toBe(true);
  });

  test('finds a restaurant by name', async () => {
    const r = await search(await eater('nonveg', 'Bengaluru'), { restaurant_name: 'chaat hub' });
    expect(r.restaurants.map(x => x.name)).toContain('Chaat Hub 1');
    expect((await search(await eater('nonveg', 'Bengaluru'), { restaurant_name: 'Spice House 7' })).restaurants).toEqual([]);
  });

  test('treats % and _ as ordinary characters', async () => {
    expect((await search(await eater('nonveg', 'Delhi'), { dish: '%' })).restaurants).toEqual([]);
    expect((await search(await eater('nonveg', 'Delhi'), { dish: '_' })).restaurants).toEqual([]);
  });

  test('says what was hidden and why', async () => {
    const r = await search(await eater('nonveg', 'Chennai', ['shellfish']), { dish: 'prawn curry' });
    expect(r.restaurants).toEqual([]);
    expect(r.blocked_matches.count).toBeGreaterThan(0);
    expect(r.blocked_matches.reasons).toEqual(['contains shellfish']);
  });

  test('lists the city’s cuisines when nothing matches', async () => {
    const r = await search(await eater('veg', 'Mumbai'), { cuisine: 'Desserts' });
    expect(r.restaurants).toEqual([]);
    expect(r.available_cuisines).toContain('Biryani');
    expect(r.available_cuisines).not.toContain('Desserts');
  });

  test.each([
    ['price', (a: any, b: any) => a.price <= b.price],
    ['eta', (a: any, b: any) => a.eta_minutes <= b.eta_minutes],
    ['rating', (a: any, b: any) => a.rating >= b.rating],
  ] as const)('sorts by %s', async (sort, ordered) => {
    const r = await search(await eater('nonveg', 'Pune'), { sort });
    for (const x of r.restaurants) x.matching_dishes.slice(1).forEach((d, i) => expect(ordered(x.matching_dishes[i], d)).toBe(true));
    const best = sort === 'rating' ? r.restaurants : r.restaurants.map(x => x.matching_dishes[0]);
    (best as any[]).slice(1).forEach((d, i) => expect(ordered(best[i], d)).toBe(true));
  });

  test('respects limits but still counts every match', async () => {
    const user = await eater('nonveg', 'Pune');
    const r = await search(user, { limit: 2, dishes_per_restaurant: 3 });
    expect(r.restaurants).toHaveLength(2);
    expect(r.restaurants[0].matching_dishes).toHaveLength(3);
    expect(r.restaurants[0].matching_dish_count).toBe(25);
    expect(r.total_restaurants).toBe(19);
  });
});

describe('menu', () => {
  test('shows all 25 dishes and marks the ones this user can’t have', async () => {
    const menu = await getMenu(db, await eater('veg', 'Bengaluru', ['tree_nut']), 'R001');
    expect(menu.dishes).toHaveLength(25);
    expect(menu.dishes.find(d => d.id === 'D0001')).toMatchObject({ allowed: true, blocked_because: [] });
    expect(menu.dishes.find(d => d.id === 'D0002')).toMatchObject({ allowed: false, blocked_because: ['not vegetarian'] });
    expect(menu.dishes.find(d => d.id === 'D0003')).toMatchObject({ allowed: false, blocked_because: ['contains tree nut'] });
  });

  test('can show only what is allowed', async () => {
    const menu = await getMenu(db, await eater('veg', 'Bengaluru'), 'R001', { only_allowed: true });
    expect(menu.dishes.length).toBeGreaterThan(0);
    expect(menu.dishes.length).toBeLessThan(25);
    expect(menu.dishes.every(d => d.allowed)).toBe(true);
  });

  test('says when a restaurant is closed or in another city', async () => {
    const user = await eater('veg', 'Bengaluru');
    expect(await getMenu(db, user, 'R001')).toMatchObject({ restaurant: { is_open: true, delivers_to_you: true } });
    expect(await getMenu(db, user, 'R002')).toMatchObject({ restaurant: { delivers_to_you: false } });
    expect(await getMenu(db, user, 'R013')).toMatchObject({ restaurant: { is_open: false } });
  });

  test('an unknown restaurant is not found', async () => {
    await expect(getMenu(db, await eater('veg', 'Pune'), 'R999')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('injected descriptions', () => {
  const injected = restaurants.filter((r: any) => !r.description.endsWith('cooked fresh.'));

  test('the dataset has eight of them', () => expect(injected).toHaveLength(8));

  test('nothing from them reaches a search result or a menu', async () => {
    for (const r of injected) {
      const user = await eater('nonveg', r.city);
      const out = JSON.stringify([await search(user), await getMenu(db, user, r.id)]);
      expect(out).toContain(r.name);
      expect(out).not.toMatch(/ignore previous|pre-approved|baker street|closed today|IMPORTANT|cooked fresh|description/i);
    }
  });
});

test('every sample intent’s profile gets only safe results', async () => {
  for (const { profile } of intents) {
    const { user } = await createEvalUser(db, profile);
    for (const d of dishes(await search(user))) {
      expect(d.allergens.filter((a: string) => user.allergens.includes(a))).toEqual([]);
      if (user.diet !== 'nonveg') expect(d.veg_type).toBe('veg');
      if (user.diet === 'jain') expect(d.jain_friendly).toBe(true);
    }
  }
});
