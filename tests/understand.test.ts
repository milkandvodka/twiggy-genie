import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { ask } from '@/lib/ask';
import { createEvalUser } from '@/lib/auth';
import { addToCart } from '@/lib/cart';
import type { Db } from '@/lib/db';
import { readProfile, understandAllergens } from '@/lib/understand';
import { createTestDb } from './helpers';

// What the model says is decided here. Whether the real one understands words is checked by `npm run evals:understanding`.
vi.mock('@/lib/ask', () => ({ ask: vi.fn() }));
const model = vi.mocked(ask) as any;
const says = (words: Record<string, string[]>) => model.mockResolvedValue({ answer: { words: Object.entries(words).map(([word, means]) => ({ word, means })) } });

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.query('delete from word_meanings');
  model.mockReset();
});

describe('allergies', () => {
  test.each([
    [['peanut', 'dairy'], ['peanut', 'dairy']], [['Peanuts', ' EGGS '], ['peanut', 'egg']], [['tree-nut', 'Tree Nuts'], ['tree_nut']], [['', '  '], []],
  ])('our own names need no model: %j', async (input, expected) => {
    expect(await understandAllergens(db, input)).toEqual(expected);
    expect(model).not.toHaveBeenCalled();
  });

  test('any other word is looked up, and one word can mean several', async () => {
    says({ nuts: ['peanut', 'tree_nut'], काजू: ['tree_nut'] });
    expect(await understandAllergens(db, ['Nuts', 'काजू', 'soy'])).toEqual(['peanut', 'tree_nut', 'soy']);
  });

  test('a word is asked about once, and then always means the same', async () => {
    says({ ghee: ['dairy'] });
    await understandAllergens(db, ['ghee']);
    says({ ghee: ['egg'] });
    expect(await understandAllergens(db, ['Ghee'])).toEqual(['dairy']);
    expect(model).toHaveBeenCalledTimes(1);
  });

  test('an allergy that the menus say nothing about is kept as it is', async () => {
    says({ mustard: [] });
    expect(await understandAllergens(db, ['Mustard'])).toEqual(['mustard']);
  });

  test.each([
    ['is down', () => model.mockRejectedValue(new Error('key 123'))], ['skips a word', () => says({})],
  ])('if the model %s, it refuses instead of guessing', async (_what, arrange) => {
    arrange();
    const error = await understandAllergens(db, ['ghee']).catch(e => e);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', message: expect.stringMatching(/ghee.*dairy, gluten/) });
    expect(error.message).not.toContain('123');
  });

  test('nobody can make it look up words all day', async () => {
    await db.query(`insert into word_meanings (kind, word, means) select 'allergen', 'w' || n, '{}' from generate_series(1, 500) n`);
    await expect(understandAllergens(db, ['new'])).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await understandAllergens(db, ['w7', 'peanut'])).toEqual(['w7', 'peanut']);
    expect(model).not.toHaveBeenCalled();
  });

  test('an allergy said to another assistant stops the dish, in any word', async () => {
    const { user } = await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' });
    says({ cashews: ['tree_nut'] });
    await expect(addToCart(db, user, { dish_id: 'D0003', exclude_allergens: ['cashews'] })).rejects.toMatchObject({ code: 'ALLERGEN_CONFLICT' });
  });
});

describe('profiles', () => {
  test('the exact values in the brief never need the model', async () => {
    for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg']) {
      expect(await readProfile(db, { diet, allergens: ['peanut', 'tree_nut'], city: 'bengaluru', budget: 500 })).toMatchObject({ diet, city: 'Bengaluru' });
    }
    expect(model).not.toHaveBeenCalled();
  });

  test('other names for a city or a diet are understood', async () => {
    model.mockImplementation(async ({ about }: any) => ({ answer: { words: [{ word: JSON.parse(about)[0], means: about.includes('bombay') ? ['Mumbai'] : ['nonveg'] }] } }));
    expect(await readProfile(db, { diet: 'Non-vegetarian', city: 'Bombay' })).toMatchObject({ diet: 'nonveg', city: 'Mumbai' });
  });

  test.each([['nothing fits', () => says({ atlantis: [] })], ['the model is down', () => model.mockRejectedValue(new Error('down'))]])(
    'a city is refused with the list of cities when %s', async (_what, arrange) => {
      arrange();
      await expect(readProfile(db, { diet: 'veg', city: 'Atlantis' })).rejects.toMatchObject({ code: 'INVALID_INPUT', message: expect.stringMatching(/Bengaluru/) });
    });

  test.each([[null], [[]], ['veg'], [{ diet: 'veg', city: 'Pune', allergens: 'peanut' }], [{ diet: 3, city: 'Pune' }], [{ diet: 'veg', city: 'x'.repeat(5000) }]])(
    'nonsense is refused without asking the model: %j', async input => {
      await expect(readProfile(db, input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(model).not.toHaveBeenCalled();
    });
});
