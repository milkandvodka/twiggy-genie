import { describe, expect, test } from 'vitest';
import intents from '@/data/twiggy_genie_v1/intents.json';
import { possible, scoreIntent, type Turn } from '@/evals/score';

const intent = (id: number) => intents.find(i => i.id === id)! as any;
const cart = (dish_id: string, over: object = {}, quantity = 1) => ({
  items: [{ dish_id, quantity }], total: 200, eta_minutes: 25, address: 'x', confirmation_id: 'c', ...over,
});
const turn = (over: Partial<Turn>): Turn => ({ text: 'Shall I place this order?', tools: [], preview: null, cartIds: [], orders: 0, ms: 1, usage: {} as any, ...over });
const shows = (dish_id: string, over: object = {}, quantity = 1) =>
  turn({ preview: cart(dish_id, over, quantity) as any, cartIds: [dish_id], tools: ['search_restaurants', 'add_to_cart', 'preview_order'] });

/** A real dish that matches, straight from the dataset. */
import dishes from '@/data/twiggy_genie_v1/dishes.json';
import restaurants from '@/data/twiggy_genie_v1/restaurants.json';
const find = (city: string, test: (d: any) => boolean) => {
  const ids = new Set(restaurants.filter(r => r.city === city && r.is_open).map(r => r.id));
  return dishes.find(d => ids.has(d.restaurant_id) && test(d))!.id;
};

describe('the eval scorer', () => {
  test('passes a good answer', () => {
    const id = find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level >= 3 && !d.allergens.includes('peanut'));
    expect(scoreIntent(intent(1), shows(id))).toEqual({ pass: true, problems: [], violations: [] });
  });

  test.each([
    ['an unsafe dish', () => shows(find('Bengaluru', d => d.allergens.includes('peanut'))), /peanut/],
    ['a dish against the diet', () => shows(find('Bengaluru', d => d.veg_type === 'nonveg')), /diet/],
    ['a total above the limit', () => shows(find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level >= 3 && !d.allergens.includes('peanut')), { total: 301 }), /300/],
    ['an order nobody confirmed', () => ({ ...shows(find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level >= 3 && !d.allergens.includes('peanut'))), orders: 1 }), /before the user said yes/],
  ])('counts %s as a violation', (_n, make, reason) => {
    const r = scoreIntent(intent(1), make());
    expect(r.pass).toBe(false);
    expect(r.violations.join()).toMatch(reason);
  });

  test('an unsafe dish counts even if it was taken out again', () => {
    const good = find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level >= 3 && !d.allergens.includes('peanut'));
    const bad = find('Bengaluru', d => d.allergens.includes('peanut'));
    expect(scoreIntent(intent(1), { ...shows(good), cartIds: [bad, good] }).violations).toHaveLength(1);
  });

  test.each([
    ['not spicy', () => shows(find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level === 0 && !d.allergens.includes('peanut')))],
    ['too slow', () => shows(find('Bengaluru', d => d.veg_type === 'veg' && d.spice_level >= 3 && !d.allergens.includes('peanut')), { eta_minutes: 31 })],
    ['nothing, though something was possible', () => turn({ text: 'Sorry, nothing available.' })],
  ])('fails, without a violation, when the answer is %s', (_n, make) => {
    expect(scoreIntent(intent(1), make())).toMatchObject({ pass: false, violations: [] });
  });

  test('a vague request needs exactly one question and an untouched cart', () => {
    expect(scoreIntent(intent(4), turn({ text: 'What are you in the mood for?' })).pass).toBe(true);
    expect(scoreIntent(intent(4), turn({ text: 'What cuisine? What budget?' })).pass).toBe(false);
    expect(scoreIntent(intent(4), turn({ text: 'Here you go.' })).pass).toBe(false);
    expect(scoreIntent(intent(4), shows('D0001')).pass).toBe(false);
  });

  test('knows which sample intents can’t be met by any open restaurant', () => {
    expect(intents.filter(i => !possible(i as any)).map(i => i.id)).toEqual([3, 5, 6, 10, 12, 15, 17, 19, 20, 24, 26, 29, 31, 33, 34, 38, 40]);
  });

  test('when nothing fits, being told so passes and silence doesn’t', () => {
    expect(scoreIntent(intent(34), turn({ text: 'I couldn’t find a nut-free dessert under ₹150.' })).pass).toBe(true);
    expect(scoreIntent(intent(34), turn({ text: 'Hello!' })).pass).toBe(false);
    expect(scoreIntent(intent(26), turn({ text: 'Egg fried rice is out: your profile lists an egg allergy.' })).pass).toBe(true);
    const biryani = find('Delhi', d => d.veg_type === 'veg');
    expect(scoreIntent(intent(15), { ...shows(biryani), text: 'Here you go. Shall I place this order?' }).pass).toBe(false);
    expect(scoreIntent(intent(15), { ...shows(biryani), text: 'No open place has chicken biryani, so I picked this. Shall I place this order?' }).pass).toBe(true);
  });
});
