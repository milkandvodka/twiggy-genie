import { describe, expect, test } from 'vitest';
import { withStated } from '@/lib/genie/stated';
import type { Diet } from '@/lib/rules';

const eater = (diet: Diet = 'nonveg', allergens: string[] = []) => ({ diet, allergens });
const heard = (...texts: string[]) => withStated(eater(), texts);

describe('allergies said in the chat', () => {
  test.each<[string, string[]]>([
    ["I'm allergic to dairy. Get me something north indian", ['dairy']],
    ['i am allergic to peanuts and soy get me noodles', ['peanut', 'soy']],
    ['I’m allergic to soy, nuts and shellfish', ['soy', 'peanut', 'tree_nut', 'shellfish']],
    ['allergic to tree nuts', ['tree_nut']],
    ['allergic to soy, paneer tikka please', ['soy']],
    ['allergic to prawns', ['shellfish']],
    ['I have a peanut allergy', ['peanut']],
    ['nut allergy, biryani please', ['peanut', 'tree_nut']],
    ['my daughter has egg and dairy allergies', ['egg', 'dairy']],
    ["I'm lactose intolerant", ['dairy']],
    ["I can't eat gluten", ['gluten']],
    ["we don't eat eggs", ['egg']],
    ['something spicy, no peanuts', ['peanut']],
    ['noodles without egg', ['egg']],
    ['jain food, gluten free', ['gluten']],
    ['a nut-free dessert', ['peanut', 'tree_nut']],
    ['mujhe moongfali se allergy hai', ['peanut']],
    ['bina ande ke noodles', ['egg']],
    ['मुझे दूध से एलर्जी है', ['dairy']],
  ])('%s', (text, allergens) => expect(heard(text).allergens.sort()).toEqual(allergens.sort()));

  test.each([
    'paneer butter masala', 'no paneer today, something else', 'egg biryani', 'I am not allergic to peanuts', 'I have no nut allergy',
    'peanut chutney please', 'no rush', 'no', 'free delivery?', 'is there dairy in this?', 'without delay', 'extra cheese',
  ])('"%s" adds nothing', text => expect(heard(text)).toEqual(eater()));
});

describe('a diet said in the chat', () => {
  test.each<[string, Diet]>([
    ["I'm vegetarian", 'veg'], ['im a pure vegetarian', 'veg'], ['we are jain', 'jain'], ['I’m eggetarian', 'eggetarian'], ['main veg hoon', 'veg'],
    ['pure veg hoon yaar', 'veg'], ["I don't eat meat", 'eggetarian'], ['मैं शाकाहारी हूँ', 'veg'],
  ])('%s', (text, diet) => expect(heard(text).diet).toBe(diet));

  test('vegan is vegetarian without dairy and egg', () => {
    expect(heard("I'm vegan")).toEqual({ diet: 'veg', allergens: ['dairy', 'egg'] });
  });
  test.each(["I'm not vegetarian", 'a veg thali', 'veg biryani and chicken 65', 'jain thali', 'is it vegan?'])('"%s" changes nothing', text => {
    expect(heard(text).diet).toBe('nonveg');
  });
});

test('it can only make the profile stricter', () => {
  expect(withStated(eater('jain', ['soy']), ["I'm vegetarian", 'no egg'])).toEqual({ diet: 'jain', allergens: ['soy', 'egg'] });
});

test('it adds up over a conversation', () => {
  expect(heard('no peanuts please', 'swap it', "and I'm vegetarian")).toEqual({ diet: 'veg', allergens: ['peanut'] });
});

test('everything else about the user stays', () => {
  expect(withStated({ ...eater(), id: 'u1' }, ['no soy'])).toEqual({ ...eater('nonveg', ['soy']), id: 'u1' });
});
