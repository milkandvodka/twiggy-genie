import { describe, expect, test } from 'vitest';
import { awaitsYes, describeTool, worthSaying } from '@/lib/trace';

const ok = (structuredContent: unknown) => ({ structuredContent });
const failed = (message: string) => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code: 'X', message } }) }] });

test.each([
  ['search_restaurants', { dish: 'dosa', max_price: 300, min_spice: 3, max_eta_minutes: 30 }, undefined, 'Looking for dosa, spicy, under ₹300, within 30 min'],
  ['search_restaurants', { dish: 'dosa' }, ok({ total_restaurants: 11 }), 'Looked for dosa. 11 places match'],
  ['search_restaurants', { cuisine: 'Chinese' }, ok({ total_restaurants: 1 }), 'Looked for Chinese. 1 place matches'],
  ['search_restaurants', {}, ok({ total_restaurants: 0 }), 'Looked for anything nearby. Nothing matches'],
  ['get_menu', { restaurant_id: 'R001' }, ok({ restaurant: { name: 'Chaat Hub 1' }, dishes: [{ allowed: true }, { allowed: false }] }), 'Read the menu of Chaat Hub 1. 1 of 2 dishes suit you'],
  ['add_to_cart', { dish_id: 'D1', quantity: 2, mode: 'set' }, ok({ items: [{ dish_id: 'D1', name: 'Masala Dosa', quantity: 2 }] }), 'Put 2 × Masala Dosa in the cart'],
  ['add_to_cart', { dish_id: 'D1', quantity: 0, mode: 'set' }, ok({ items: [] }), 'Took a dish out of the cart'],
  ['add_to_cart', { dish_id: 'D3' }, failed('Rava Upma contains tree nut.'), 'Not allowed: Rava Upma contains tree nut.'],
  ['view_cart', {}, ok({ items: [{}] }), 'Checked the cart'],
  ['preview_order', {}, ok({ total: 2058 }), 'Prepared the preview, ₹2,058'],
  ['place_order', { confirmation_id: 'c' }, undefined, 'Placing the order'],
  ['place_order', { confirmation_id: 'c' }, ok({ order_id: 'ORD-1' }), 'Placed order ORD-1'],
  ['track_order', {}, ok({ status: 'OUT_FOR_DELIVERY' }), 'Checked the order: out for delivery'],
  ['cancel_order', { order_id: 'ORD-1' }, ok({ order_id: 'ORD-1' }), 'Cancelled order ORD-1'],
  ['something_new', {}, ok({}), 'something new'],
])('%s %j', (name, input, output, expected) => expect(describeTool(name, input, output)).toBe(expected));

test('survives a half-streamed or malformed call', () => {
  for (const name of ['search_restaurants', 'get_menu', 'add_to_cart', 'preview_order', 'track_order']) {
    for (const [i, o] of [[undefined, undefined], [null, {}], [{}, { structuredContent: null }], [{}, { isError: true }]] as const) {
      expect(typeof describeTool(name, i, o)).toBe('string');
    }
  }
});

describe('the yes button', () => {
  const reply = (toolName: string, output: unknown, state = 'output-available'): any =>
    ({ role: 'assistant', parts: [{ type: 'dynamic-tool', toolName, state, output }, { type: 'text', text: 'पक्का कर दूँ?' }] });
  const failed = (code: string) => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code } }) }] });

  test.each([
    ['a preview', reply('preview_order', { structuredContent: {} }), true],
    ['a preview that failed', reply('preview_order', failed('CART_EMPTY')), false],
    ['a preview still loading', reply('preview_order', undefined, 'input-available'), false],
    ['the second question above ₹2,000, in any language', reply('place_order', failed('ACKNOWLEDGEMENT_REQUIRED')), true],
    ['an order that failed otherwise', reply('place_order', failed('RESTAURANT_CLOSED')), false],
    ['an order placed', reply('place_order', { structuredContent: {} }), false],
    ['a search', reply('search_restaurants', { structuredContent: {} }), false],
    ['nothing', undefined, false],
    ['the user’s own message', { role: 'user', parts: [] }, false],
  ])('after %s: %s', (_what, message, expected) => expect(awaitsYes(message as any)).toBe(expected));
});

describe('what is read aloud', () => {
  const text = (t: string) => ({ type: 'text', text: t });
  const tool = { type: 'dynamic-tool', toolName: 'search_restaurants' };
  test.each([
    ['the answer, without the "let me look" before it', [text('Let me look.'), tool, text('A crisp dosa.'), tool, text('Shall I place this order?')], 'A crisp dosa.\nShall I place this order?'],
    ['everything when no tool was used', [text('What are you in the mood for?')], 'What are you in the mood for?'],
    ['everything when nothing follows the tools', [text('Here you go.'), tool], 'Here you go.'],
  ])('%s', (_name, parts, expected) => expect(worthSaying({ id: 'm', role: 'assistant', parts } as any)).toBe(expected));
});
