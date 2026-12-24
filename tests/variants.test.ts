import { expect, test } from 'vitest';
import { oneCardPerDish } from '@/lib/variants';
import dishes from '../data/twiggy_genie_v1/dishes.json';

const dish = (id: string, name: string, over: object = {}) => ({ id, name, price: 272, spice_level: 2, eta_minutes: 20, rating: 4, ...over });

test('the versions of a dish share one card, in the order they came', () => {
  const cards = oneCardPerDish([
    dish('1', 'Masala Dosa (Large)'), dish('2', 'Medu Vada'), dish('3', 'Masala Dosa', { price: 200 }), dish('4', 'Mysore Masala Dosa'), dish('5', 'Prawn Curry (Coastal) (Large)'),
  ]);
  expect(cards.map(c => [c.name, c.options.map(o => [o.id, o.label])])).toEqual([
    ['Masala Dosa', [['3', 'Standard'], ['1', 'Large']]],
    ['Medu Vada', [['2', 'Standard']]],
    ['Mysore Masala Dosa', [['4', 'Standard']]],
    ['Prawn Curry', [['5', 'Coastal, Large']]],
  ]);
});

test('options go from cheap to expensive, and the best match is picked beforehand', () => {
  const [card] = oneCardPerDish([dish('best', 'Dosa (Special)', { price: 300 }), dish('cheap', 'Dosa', { price: 100 })]);
  expect(card.options.map(o => o.id)).toEqual(['cheap', 'best']);
  expect(card.pick).toBe('best');
});

test('options nobody could tell apart are shown once, the better rated one', () => {
  const [card] = oneCardPerDish([dish('worse', 'Dosa', { rating: 3 }), dish('better', 'Dosa', { rating: 5 }), dish('hotter', 'Dosa', { spice_level: 4, rating: 1 })]);
  expect(card.options.map(o => o.id).sort()).toEqual(['better', 'hotter']);
  expect(card.pick).toBe('better');
});

test('in the real menus, versions of a dish never differ in what they contain', () => {
  const byRestaurant = Map.groupBy(dishes, d => d.restaurant_id);
  for (const menu of byRestaurant.values()) {
    for (const card of oneCardPerDish(menu)) {
      expect(new Set(card.options.map(o => JSON.stringify([o.allergens, o.veg_type, o.jain_friendly]))).size).toBe(1);
    }
  }
});
