import { describe, expect, test } from 'vitest';
import { AppError } from '@/lib/errors';
import { parseProfile } from '@/lib/profile';
import { blockReasons, normalizeAllergens, untrackedAllergens, type Diet } from '@/lib/rules';

const dish = (over = {}) => ({ veg_type: 'veg', jain_friendly: true, allergens: [] as string[], ...over });
const eater = (diet: Diet, allergens: string[] = []) => ({ diet, allergens });
const codes = (...args: Parameters<typeof blockReasons>) => blockReasons(...args).map(r => r.code);

describe('diet', () => {
  test.each([
    ['veg', 'veg', true], ['veg', 'egg', false], ['veg', 'nonveg', false],
    ['eggetarian', 'veg', true], ['eggetarian', 'egg', true], ['eggetarian', 'nonveg', false],
    ['nonveg', 'veg', true], ['nonveg', 'egg', true], ['nonveg', 'nonveg', true],
  ] as const)('%s eater, %s dish: allowed = %s', (diet, veg_type, allowed) => {
    expect(codes(eater(diet), dish({ veg_type }))).toEqual(allowed ? [] : ['DIET_CONFLICT']);
  });

  test('a jain eater needs a jain-friendly dish; vegetarian is not enough', () => {
    expect(codes(eater('jain'), dish({ jain_friendly: true }))).toEqual([]);
    expect(codes(eater('jain'), dish({ jain_friendly: false }))).toEqual(['DIET_CONFLICT']);
  });

  test('a jain eater never gets egg or meat, even if the dish is wrongly marked jain-friendly', () => {
    expect(codes(eater('jain'), dish({ veg_type: 'egg', jain_friendly: true }))).toEqual(['DIET_CONFLICT']);
  });
});

describe('allergens', () => {
  test('names every allergen the dish shares with the eater', () => {
    const reasons = blockReasons(eater('nonveg', ['peanut', 'soy', 'egg']), dish({ allergens: ['soy', 'peanut', 'dairy'] }));
    expect(reasons).toEqual([{ code: 'ALLERGEN_CONFLICT', text: 'contains soy, peanut' }]);
  });

  test('reports the allergen first when diet is broken too', () => {
    expect(codes(eater('veg', ['shellfish']), dish({ veg_type: 'nonveg', allergens: ['shellfish'] }))).toEqual([
      'ALLERGEN_CONFLICT', 'DIET_CONFLICT',
    ]);
  });

  test.each([
    [['Peanuts'], ['peanut']],
    [['nuts'], ['peanut', 'tree_nut']],
    [['Tree Nuts'], ['tree_nut']],
    [['tree-nut', 'tree_nut'], ['tree_nut']],
    [['cashews'], ['tree_nut']],
    [['milk', 'lactose'], ['dairy']],
    [['eggs'], ['egg']],
    [['wheat'], ['gluten']],
    [['prawns', 'seafood'], ['shellfish']],
    [['  ', ''], []],
    [['Sesame'], ['sesame']],
    [['ghee'], ['dairy']], [['Butter', 'curd', 'milk products'], ['dairy']], [['maida'], ['gluten']], [['tofu'], ['soy']],
    [['hazelnuts'], ['tree_nut']], [['cashew nuts'], ['tree_nut']], [['peanut butter'], ['peanut']],
    [['Shell fish', 'lobster', 'crustaceans'], ['shellfish']],
    [['citrus'], ['citrus']],
  ])('%j is understood as %j', (input, expected) => {
    expect(normalizeAllergens(input)).toEqual(expected);
  });

  test('flags allergens the dataset has no information about', () => {
    expect(untrackedAllergens(['peanut', 'sesame', 'fish'])).toEqual(['sesame', 'fish']);
  });
});

describe('profile', () => {
  test('fills in the city centre when no position is given', () => {
    expect(parseProfile({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 })).toEqual({
      diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500,
      address: 'Bengaluru city centre', lat: 12.9716, lng: 77.5946,
    });
  });

  test('allergens and budget are optional', () => {
    expect(parseProfile({ diet: 'jain', city: 'pune' })).toMatchObject({ city: 'Pune', allergens: [], budget: null });
  });

  test.each([['Bangalore', 'Bengaluru'], ['bombay', 'Mumbai'], ['New Delhi', 'Delhi'], ['Madras', 'Chennai']])(
    '%s is %s', (input, city) => expect(parseProfile({ diet: 'veg', city: input }).city).toBe(city),
  );

  test.each([['non-veg', 'nonveg'], ['Vegetarian', 'veg'], ['JAIN', 'jain']])(
    'diet %s is %s', (input, diet) => expect(parseProfile({ diet: input, city: 'Pune' }).diet).toBe(diet),
  );

  test('keeps a shared position inside the city', () => {
    expect(parseProfile({ diet: 'veg', city: 'Pune', lat: 18.55, lng: 73.9 })).toMatchObject({ lat: 18.55, lng: 73.9 });
  });

  test.each([
    ['unknown city', { diet: 'veg', city: 'Kolkata' }],
    ['unknown diet', { diet: 'keto', city: 'Pune' }],
    ['missing diet', { city: 'Pune' }],
    ['negative budget', { diet: 'veg', city: 'Pune', budget: -5 }],
    ['position in another city', { diet: 'veg', city: 'Pune', lat: 28.6, lng: 77.2 }],
    ['half a position', { diet: 'veg', city: 'Pune', lat: 18.5 }],
    ['allergens that are not a list', { diet: 'veg', city: 'Pune', allergens: 'peanut' }],
    ['not an object', null],
  ])('rejects %s', (_name, input) => {
    expect(() => parseProfile(input)).toThrow(AppError);
  });
});
