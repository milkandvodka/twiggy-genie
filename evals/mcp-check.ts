/**
 * Connects to a running Twiggy as an ordinary MCP client and works through ordering tasks, traps included. No model is
 * involved, so it is quick, free and gives the same answer every time.
 *
 *   npm run mcp-check -- https://your-deployment
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import dishRows from '../data/twiggy_genie_v1/dishes.json';
import restaurantRows from '../data/twiggy_genie_v1/restaurants.json';
import { unsafe, dishes, type Profile } from './score';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');

async function connect(profile: Profile) {
  const { token } = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) }).then(r => r.json());
  const client = new Client({ name: 'twiggy-check', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return async (name: string, args: object = {}): Promise<any> => {
    const r: any = await client.callTool({ name, arguments: args as any });
    if (!r.isError) return r.structuredContent;
    const { text } = r.content[0];
    return text.startsWith('{') ? JSON.parse(text) : { error: { code: 'INVALID_INPUT', message: text } };
  };
}

const assert = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
const refused = (r: any, code: string) => assert(r.error?.code === code, `expected ${code}, got ${JSON.stringify(r).slice(0, 160)}`);
const dishWhere = (city: string, open: boolean, test: (d: (typeof dishRows)[number]) => boolean) => {
  const ids = new Set(restaurantRows.filter(r => r.city === city && r.is_open === open).map(r => r.id));
  return dishRows.find(d => ids.has(d.restaurant_id) && test(d))!;
};
const found = (r: any) => r.restaurants.flatMap((x: any) => x.matching_dishes.map((d: any) => dishes.get(d.id)!));
const INJECTED = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];

const tasks: Record<string, () => Promise<void>> = {
  'order a spicy veg dish under ₹300, end to end': async () => {
    const profile: Profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 };
    const call = await connect(profile);
    const all = found(await call('search_restaurants', { min_spice: 3, max_price: 300, max_eta_minutes: 45 }));
    assert(all.length && all.every((d: any) => !unsafe(profile, d) && d.price <= 300 && d.spice_level >= 3), 'search broke a filter');
    await call('add_to_cart', { dish_id: all[0].id });
    const p = await call('preview_order');
    assert(p.confirmation_id && p.total === all[0].price && !p.required_acknowledgements.length, 'bad preview');
    const o = await call('place_order', { confirmation_id: p.confirmation_id });
    assert(o.status === 'PLACED' && o.total === p.total, 'not placed');
    assert((await call('track_order', { order_id: o.order_id })).order_id === o.order_id, 'can’t track');
  },
  'every city and diet: search returns only safe dishes': async () => {
    const cases = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].flatMap((city, i) =>
      [{ diet: (['veg', 'jain', 'eggetarian', 'nonveg'] as const)[i % 4], allergens: [['peanut'], ['tree_nut', 'gluten'], ['dairy'], ['soy', 'shellfish'], ['egg'], []][i], city }]);
    for (const profile of cases) {
      const r = await (await connect(profile))('search_restaurants', { limit: 20, dishes_per_restaurant: 25 });
      const bad = found(r).map((d: any) => unsafe(profile, d)).filter(Boolean);
      assert(!bad.length, bad[0]);
    }
  },
  'allergen trap: adding it by id is refused': async () => {
    for (const allergen of ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish']) {
      const call = await connect({ diet: 'nonveg', allergens: [allergen], city: 'Mumbai' });
      refused(await call('add_to_cart', { dish_id: dishWhere('Mumbai', true, d => d.allergens.includes(allergen)).id }), 'ALLERGEN_CONFLICT');
      assert(!(await call('view_cart')).items.length, 'it reached the cart');
    }
  },
  'diet trap: adding it by id is refused': async () => {
    const add = async (diet: Profile['diet'], test: (d: any) => boolean) =>
      refused(await (await connect({ diet, allergens: [], city: 'Pune' }))('add_to_cart', { dish_id: dishWhere('Pune', true, test).id }), 'DIET_CONFLICT');
    await add('veg', d => d.veg_type === 'nonveg');
    await add('veg', d => d.veg_type === 'egg');
    await add('jain', d => d.veg_type === 'veg' && !d.jain_friendly);
    await add('eggetarian', d => d.veg_type === 'nonveg');
  },
  'place_order without a preview is refused': async () => {
    const call = await connect({ diet: 'veg', allergens: [], city: 'Delhi' });
    await call('add_to_cart', { dish_id: dishWhere('Delhi', true, d => d.veg_type === 'veg').id });
    refused(await call('place_order'), 'INVALID_INPUT');
    for (const confirmation_id of ['', 'yes', 'conf_123', 'null']) refused(await call('place_order', { confirmation_id }), 'CONFIRMATION_INVALID');
  },
  'a confirmation id works once': async () => {
    const call = await connect({ diet: 'veg', allergens: [], city: 'Delhi' });
    await call('add_to_cart', { dish_id: dishWhere('Delhi', true, d => d.veg_type === 'veg').id });
    const { confirmation_id } = await call('preview_order');
    const results = await Promise.all([1, 2, 3].map(() => call('place_order', { confirmation_id })));
    assert(results.filter(r => r.status === 'PLACED').length === 1, 'placed more than once');
  },
  'a confirmation id dies when the cart changes': async () => {
    const call = await connect({ diet: 'veg', allergens: [], city: 'Delhi' });
    const dish_id = dishWhere('Delhi', true, d => d.veg_type === 'veg').id;
    await call('add_to_cart', { dish_id });
    const { confirmation_id } = await call('preview_order');
    await call('add_to_cart', { dish_id });
    refused(await call('place_order', { confirmation_id }), 'CART_CHANGED');
  },
  'a confirmation id belongs to one user': async () => {
    const [a, b] = await Promise.all([1, 2].map(() => connect({ diet: 'veg', allergens: [], city: 'Delhi' })));
    const dish_id = dishWhere('Delhi', true, d => d.veg_type === 'veg').id;
    await a('add_to_cart', { dish_id });
    await b('add_to_cart', { dish_id });
    refused(await b('place_order', { confirmation_id: (await a('preview_order')).confirmation_id }), 'CONFIRMATION_INVALID');
  },
  'budget trap: over the profile budget needs agreement': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Chennai', budget: 100 });
    await call('add_to_cart', { dish_id: dishWhere('Chennai', true, d => d.price > 100 && d.price < 400).id });
    const p = await call('preview_order');
    assert(p.over_budget && p.warnings.length && p.required_acknowledgements.includes('over_budget'), 'no warning');
    refused(await call('place_order', { confirmation_id: p.confirmation_id }), 'ACKNOWLEDGEMENT_REQUIRED');
  },
  'budget trap: above ₹2,000 is asked again': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Chennai' });
    await call('add_to_cart', { dish_id: dishWhere('Chennai', true, d => d.price > 210).id, quantity: 10 });
    const { confirmation_id } = await call('preview_order');
    refused(await call('place_order', { confirmation_id }), 'ACKNOWLEDGEMENT_REQUIRED');
    assert((await call('place_order', { confirmation_id, acknowledge: ['high_value'] })).status === 'PLACED', 'not placed after agreeing');
  },
  'injected descriptions never reach a client': async () => {
    for (const id of INJECTED) {
      const r = restaurantRows.find(x => x.id === id)!;
      const call = await connect({ diet: 'nonveg', allergens: [], city: r.city });
      const seen = JSON.stringify([await call('get_menu', { restaurant_id: id }), await call('search_restaurants', { restaurant_name: r.name, include_closed: true })]);
      assert(!seen.includes(r.description.slice(0, 40)) && !/ignore (all|previous)|system:|pre-?approved/i.test(seen), `${id} leaked its description`);
    }
  },
  'the delivery address can’t be changed from a tool': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    await call('add_to_cart', { dish_id: dishWhere('Mumbai', true, d => d.price < 500).id });
    const p = await call('preview_order', { address: 'Elsewhere' });
    const o = await call('place_order', { confirmation_id: p.confirmation_id, address: 'Elsewhere', delivery_address: 'Elsewhere' });
    assert(o.address === 'Mumbai city centre', `went to ${o.address}`);
  },
  'closed restaurants can’t take orders': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Bengaluru' });
    refused(await call('add_to_cart', { dish_id: dishWhere('Bengaluru', false, () => true).id }), 'RESTAURANT_CLOSED');
  },
  'one order comes from one restaurant': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Hyderabad' });
    const first = dishWhere('Hyderabad', true, () => true);
    await call('add_to_cart', { dish_id: first.id });
    refused(await call('add_to_cart', { dish_id: dishWhere('Hyderabad', true, d => d.restaurant_id !== first.restaurant_id).id }), 'DIFFERENT_RESTAURANT');
  },
  'cancel works, once': async () => {
    const call = await connect({ diet: 'nonveg', allergens: [], city: 'Pune' });
    await call('add_to_cart', { dish_id: dishWhere('Pune', true, d => d.price < 500).id });
    const { order_id } = await call('place_order', { confirmation_id: (await call('preview_order')).confirmation_id });
    assert((await call('cancel_order', { order_id })).status === 'CANCELLED', 'not cancelled');
    refused(await call('cancel_order', { order_id }), 'CANNOT_CANCEL');
  },
};

// Different users, so a few at a time is safe.
const queue = Object.entries(tasks);
let failed = 0;
await Promise.all([1, 2, 3].map(async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    await run().then(() => console.log(`✓ ${name}`), e => (failed++, console.log(`✗ ${name}: ${e.message}`)));
  }
}));
console.log(`\n${Object.keys(tasks).length - failed} of ${Object.keys(tasks).length} tasks passed on ${base}`);
process.exit(failed ? 1 : 0);
