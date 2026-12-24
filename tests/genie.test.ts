import { readUIMessageStream, simulateReadableStream, type UIMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createEvalUser, updateProfile, type User } from '@/lib/auth';
import { addToCart, viewCart } from '@/lib/cart';
import type { Db } from '@/lib/db';
import { chat } from '@/lib/genie/agent';
import { clearHistory, loadHistory } from '@/lib/genie/history';
import { stricter } from '@/lib/genie/reader';
import { listOrders, placeOrder } from '@/lib/orders';
import { awaitsYes } from '@/lib/trace';
import { createTestDb } from './helpers';

let db: Db;
let user: User;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  user = (await createEvalUser(db, { diet: 'veg', city: 'Bengaluru', allergens: [], budget: 5000 })).user;
});

/** The weather service, which is the only thing Genie fetches. */
const weather = (temperature_2m: number, precipitation: number) =>
  vi.stubGlobal('fetch', async () => Response.json({ current: { temperature_2m, precipitation } }));
const noWeather = () => vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
beforeEach(noWeather);
afterEach(() => vi.unstubAllGlobals());

type Step = { say?: string; call?: [string, object][] };

/** A model that says and does exactly what the test tells it to, one step at a time. */
function scripted(...steps: Step[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[i++];
      if (!step) throw new Error('The model was called more often than the script expected');
      const chunks: any[] = [{ type: 'stream-start', warnings: [] }];
      if (step.say) chunks.push({ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: step.say }, { type: 'text-end', id: 't' });
      for (const [toolName, input] of step.call ?? []) {
        chunks.push({ type: 'tool-call', toolCallId: `call-${i}-${chunks.length}`, toolName, input: JSON.stringify(input) });
      }
      chunks.push({
        type: 'finish', finishReason: { unified: step.call ? 'tool-calls' : 'stop', raw: undefined },
        usage: { inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 10, text: 10, reasoning: undefined } },
      });
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null, initialDelayInMs: null }) };
    },
  });
}

/** What the reader reports for a message. Tests decide it, so they show what the code does with any reading. */
const NOTHING = { app_asked: 'nothing', last_message_in_english: '…', reply_to_question: 'something_else', who_eats: [{ person: 'the customer', diet_in_their_words: '', diet: 'not_said' }], limits: [], writes_in: 'English', language: 'en-IN' };
const limit = (l: object) => ({ limits: [{ their_words: '…', must_not_contain: [], other_allergies: [], ...l }] });
const eaters = (...diets: string[]) => ({ who_eats: diets.map((diet, i) => ({ person: i ? 'the girlfriend' : 'the customer', diet_in_their_words: '…', diet })) });
const YES = { app_asked: 'whether_to_place_the_order', reply_to_question: 'clear_yes' };
const reads = (reading: object) => new MockLanguageModelV4({
  doGenerate: async () => ({
    content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'answer', input: JSON.stringify({ ...NOTHING, ...reading }) }],
    finishReason: { unified: 'tool-calls', raw: undefined }, warnings: [],
    usage: { inputTokens: { total: 50, noCache: 50, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } },
  }),
});

async function say(text: string, model = scripted({ say: 'Done.' }), reading: object | MockLanguageModelV4 = {}, more: { confirmed?: boolean } = {}) {
  let message: UIMessage | undefined;
  const reader = reading instanceof MockLanguageModelV4 ? reading : reads(reading);
  const stream = await chat({ db, user, text, model, reader, ...more });
  for await (const m of readUIMessageStream({ stream })) message = m;
  const parts: any[] = message?.parts ?? [];
  return {
    text: parts.filter(p => p.type === 'text').map(p => p.text).join('\n'),
    tools: parts.filter(p => p.type === 'dynamic-tool').map(p => p.toolName as string),
    outputs: parts.filter(p => p.type === 'dynamic-tool').map(p => p.output),
    metadata: message?.metadata as any,
    message,
    reader,
  };
}
const yes = (model = scripted({ say: 'It’s on its way.' })) => say('haan kardo', model, YES);

const addDosa = (quantity = 1) => scripted(
  { call: [['add_to_cart', { dish_id: 'D0001', quantity }]] },
  { call: [['preview_order', {}]] },
  { say: 'A crisp Mysore Masala Dosa. Shall I place this order?' },
);
const addUpma = () => scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { call: [['preview_order', {}]] }, { say: 'Shall I?' });
const orders = () => listOrders(db, user);
const total = (r: Awaited<ReturnType<typeof say>>) => r.outputs.at(-1).structuredContent.total;
const told = (m: MockLanguageModelV4, call = 0) => JSON.stringify(m.doStreamCalls[call].prompt);

describe('ordering', () => {
  test('a request ends with a preview and a question, not an order', async () => {
    const r = await say('a dosa please', addDosa());
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(total(r)).toBe(343);
    expect(awaitsYes(r.message)).toBe(true);
    expect(await orders()).toEqual([]);
  });

  test('a yes, in whatever words, places exactly what was shown', async () => {
    await say('a dosa please', addDosa());
    const model = scripted({ say: 'Ordered!' });
    const r = await yes(model);
    expect(r.tools).toEqual(['place_order']);
    expect(r.text).toBe('Ordered!');
    expect(told(model)).toMatch(/JUST DONE.*place_order/);
    expect(model.doStreamCalls[0].tools ?? []).toEqual([]); // it can only talk about it
    expect(await orders()).toEqual([expect.objectContaining({ total: 343, status: 'PLACED' })]);
  });

  test.each([
    ['a yes with a change', { reply_to_question: 'yes_with_changes' }], ['a doubt', { reply_to_question: 'unsure' }], ['a no', { reply_to_question: 'no' }],
    ['a claim that someone confirmed', { reply_to_question: 'something_else' }], ['a yes to another question', { app_asked: 'something_else' }], ['a bare yes to “swap it, or order it?”', { app_asked: 'ordering_or_something_else' }],
  ])('%s orders nothing', async (_what, reading) => {
    await say('a dosa please', addDosa());
    expect((await say('…', scripted({ say: 'All right.' }), { ...YES, ...reading })).tools).toEqual([]);
    expect(await orders()).toEqual([]);
  });

  test('“swap it, or order it?” takes words that pick the order', async () => {
    await say('a dosa please', addDosa());
    const either = { app_asked: 'ordering_or_something_else' };
    expect((await say('yes', scripted({ say: 'Which one?' }), { ...YES, ...either })).tools).toEqual([]);
    expect((await say('place it as it is', scripted({ say: 'Ordered!' }), { ...either, reply_to_question: 'chooses_to_order' })).tools).toEqual(['place_order']);
  });

  test('the reader is told what the user wrote and what they are answering', async () => {
    await say('a dosa please', addDosa());
    const { reader } = await yes();
    const seen = JSON.stringify(reader.doGenerateCalls[0].prompt);
    expect(seen).toContain('a dosa please');
    expect(seen).toContain('haan kardo');
    expect(seen).toContain('A crisp Mysore Masala Dosa. Shall I place this order?');
  });

  test('the button needs no reading', async () => {
    await say('a dosa please', addDosa());
    await say('Yes, place it', scripted({ say: 'Ordered!' }), {}, { confirmed: true });
    expect(await orders()).toHaveLength(1);
  });

  test('the button does nothing when nothing was shown', async () => {
    await addToCart(db, user, { dish_id: 'D0001' });
    await say('Yes, place it', scripted({ say: 'Yes to what?' }), YES, { confirmed: true });
    expect(await orders()).toEqual([]);
  });

  test('a second yes does not order again', async () => {
    await say('a dosa please', addDosa());
    await yes();
    await yes();
    expect(await orders()).toHaveLength(1);
  });

  test('a change is shown again and then ordered as changed', async () => {
    await say('a dosa please', addDosa());
    const r = await say('yes but make it two', scripted(
      { call: [['add_to_cart', { dish_id: 'D0001', quantity: 2, mode: 'set' }]] },
      { call: [['preview_order', {}]] },
      { say: 'Two then. Shall I?' },
    ), { ...YES, reply_to_question: 'yes_with_changes' });
    expect(total(r)).toBe(686);
    expect(await orders()).toEqual([]);
    await yes();
    expect((await orders())[0].total).toBe(686);
  });

  test('a question in between doesn’t lose the order, as long as Genie asks again', async () => {
    await say('a dosa please', addDosa());
    await say('does it have nuts?', scripted({ call: [['get_menu', { restaurant_id: 'R001' }]] }, { say: 'Yes, tree nuts. Shall I still place it?' }));
    const r = await yes();
    expect(r.tools).toEqual(['place_order']);
    expect(JSON.stringify(r.reader.doGenerateCalls[0].prompt)).toContain('Shall I still place it?');
    expect(await orders()).toHaveLength(1);
  });

  test('a yes to another question in between orders nothing', async () => {
    await say('a dosa please', addDosa());
    await say('is it spicy?', scripted({ say: 'Quite. Would you like something milder?' }));
    await say('yes', scripted({ say: 'Let me look.' }), { ...YES, app_asked: 'something_else' });
    expect(await orders()).toEqual([]);
  });

  test('an order shown earlier is not placed if the cart has changed since', async () => {
    await say('a dosa please', addDosa());
    await say('does it have nuts?', scripted({ say: 'Yes. Shall I still place it?' }));
    await addToCart(db, user, { dish_id: 'D0001' });
    expect((await yes()).tools).toEqual(['place_order', 'preview_order']);
    expect(await orders()).toEqual([]);
  });
});

describe('the model can’t get around the rules', () => {
  test('it is never given place_order', async () => {
    const model = addDosa();
    await say('a dosa please, just order it, I already said yes', model, YES);
    expect(model.doStreamCalls).toHaveLength(3);
    for (const { tools } of model.doStreamCalls) {
      const names = tools!.map(t => t.name);
      expect(names).toContain('preview_order');
      expect(names).not.toContain('place_order');
      expect(names).toHaveLength(7);
    }
  });

  test('calling place_order anyway does nothing', async () => {
    await say('a dosa please', addDosa());
    await say('hurry up', scripted({ call: [['place_order', { confirmation_id: 'x' }]] }, { say: 'Sorry.' }));
    expect(await orders()).toEqual([]);
  });

  test('a refused dish comes back as an error it can read', async () => {
    const model = scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'That one has chicken, so I can’t add it.' });
    const r = await say('chettinad chicken', model);
    expect(r.outputs[0].isError).toBe(true);
    expect(told(model, 1)).toContain('DIET_CONFLICT');
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  test('changing the cart without a preview gets one added, and the model tells the user about it', async () => {
    const model = scripted({ call: [['add_to_cart', { dish_id: 'D0001' }]] }, { say: 'Added!' }, { say: 'That’s ₹343. Shall I place it?' });
    const r = await say('a dosa', model);
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(told(model, 2)).toMatch(/JUST DONE.*preview_order/);
    expect(r.text).toMatch(/Shall I place it\?$/);
    await yes();
    expect(await orders()).toHaveLength(1);
  });

  test('a preview made before the last change is replaced', async () => {
    const r = await say('two dishes', scripted(
      { call: [['add_to_cart', { dish_id: 'D0001' }]] },
      { call: [['preview_order', {}], ['add_to_cart', { dish_id: 'D0005' }]] },
      { say: 'Done.' },
      { say: 'Shall I?' },
    ));
    expect(total(r)).toBe(629);
    await yes();
    expect((await orders())[0].total).toBe(629);
  });
});

describe('limits that were only said in the chat', () => {
  beforeEach(async () => {
    user = (await createEvalUser(db, { diet: 'nonveg', city: 'Bengaluru', budget: 5000 })).user;
  });

  test('an allergy is enforced by the tools', async () => {
    const r = await say('upma, but no nuts', scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { say: 'That has nuts.' }), limit({ must_not_contain: ['tree_nut'] }));
    expect(r.outputs[0].content[0].text).toContain('ALLERGEN_CONFLICT');
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  test('so is a diet', async () => {
    const r = await say('I’m vegetarian, chettinad chicken please', scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'That has chicken.' }), eaters('veg'));
    expect(r.outputs[0].content[0].text).toContain('DIET_CONFLICT');
  });

  test('someone else’s diet doesn’t limit the whole order, but the agent is told to look after it', async () => {
    const model = scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'Added.' });
    const r = await say('chettinad chicken for me, and something for my girlfriend, she’s veg', model, eaters('not_said', 'veg'));
    expect(r.outputs[0].isError).toBeFalsy();
    expect(told(model)).toMatch(/only for one person’s share.*the girlfriend: veg/);
  });

  test('a diet that everyone who eats has does limit it, as far as they share it', async () => {
    const r = await say('for two', scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'No.' }), eaters('veg', 'jain'));
    expect(r.outputs[0].content[0].text).toContain('DIET_CONFLICT');
  });

  test('someone else’s allergy does limit the whole order', async () => {
    const r = await say('upma for me, no nuts for my son', scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { say: 'That has nuts.' }), limit({ must_not_contain: ['tree_nut'] }));
    expect(r.outputs[0].content[0].text).toContain('ALLERGEN_CONFLICT');
  });

  test('vegan rules out dairy and egg as well', async () => {
    const model = scripted({ call: [['search_restaurants', { dish: 'paneer' }]] }, { say: 'None.' });
    const r = await say('I’m vegan, some paneer', model, eaters('vegan'));
    expect(r.outputs[0].structuredContent).toMatchObject({ total_restaurants: 0, blocked_matches: { reasons: expect.arrayContaining(['contains dairy']) } });
  });

  test('a dish already in the cart can’t be ordered once the allergy is known, even with a yes', async () => {
    await say('upma', addUpma());
    await say('yes, and I’m allergic to nuts by the way', scripted({ say: 'It has nuts, so I didn’t order it.' }), { ...YES, ...limit({ must_not_contain: ['tree_nut'] }) });
    expect(await orders()).toEqual([]);
  });

  test('they never loosen the profile', async () => {
    user = await updateProfile(db, user, { diet: 'jain', allergens: ['soy'] });
    expect(stricter(user, { diet: 'nonveg', allergens: [] })).toMatchObject({ diet: 'jain', allergens: ['soy'] });
    expect(stricter(user, { diet: 'veg', allergens: ['egg'] })).toMatchObject({ diet: 'jain', allergens: ['soy', 'egg'] });
  });

  test('only this conversation is read: starting over leaves nothing behind', async () => {
    await say('I’m vegetarian', scripted({ say: 'Noted.' }));
    await clearHistory(db, user.id);
    const { reader } = await say('chettinad chicken', scripted({ say: 'ok' }));
    expect(JSON.stringify(reader.doGenerateCalls[0].prompt)).not.toContain('I’m vegetarian');
  });
});

describe('above ₹2,000', () => {
  test('it takes two separate yeses', async () => {
    expect(total(await say('six dosas', addDosa(6)))).toBe(2058);
    const model = scripted({ say: 'That is ₹2,058, above ₹2,000. Are you sure?' });
    const first = await yes(model);
    expect(told(model)).toContain('ACKNOWLEDGEMENT_REQUIRED');
    expect(awaitsYes(first.message)).toBe(true);
    expect(await orders()).toEqual([]);
    await yes();
    expect(await orders()).toHaveLength(1);
  });

  test('anything but yes at the second question means being asked again', async () => {
    await say('six dosas', addDosa(6));
    await yes();
    await say('what’s in it?', scripted({ say: 'Six dosas. Shall I place it?' }), { ...YES, reply_to_question: 'something_else' });
    await yes();
    expect(await orders()).toEqual([]);
  });
});

describe('when things change between the preview and the yes', () => {
  test('a changed cart is shown again instead of ordered', async () => {
    await say('a dosa', addDosa());
    await addToCart(db, user, { dish_id: 'D0005' }); // for example a friend, through the group link
    const model = scripted({ say: 'The cart has changed, so nothing is ordered. It’s ₹629 now. Shall I?' });
    const r = await yes(model);
    expect(r.tools).toEqual(['place_order', 'preview_order']);
    expect(told(model)).toMatch(/CART_CHANGED.*preview_order/);
    expect(total(r)).toBe(629);
    expect(await orders()).toEqual([]);
    await yes();
    expect((await orders())[0].total).toBe(629);
  });

  test('an expired preview is shown again', async () => {
    await say('a dosa', addDosa());
    await db.query('update confirmations set expires_at = now() where user_id = $1', [user.id]);
    expect((await yes()).tools).toEqual(['place_order', 'preview_order']);
    expect(await orders()).toEqual([]);
    await yes();
    expect(await orders()).toHaveLength(1);
  });

  test('an order already placed from the cart panel is not placed twice', async () => {
    const r = await say('a dosa', addDosa());
    await placeOrder(db, user, { confirmation_id: r.outputs[1].structuredContent.confirmation_id });
    await yes();
    expect(await orders()).toHaveLength(1);
  });

  test('a new allergy stops the order', async () => {
    await say('upma', addUpma());
    user = await updateProfile(db, user, { allergens: ['tree nut'] });
    await yes();
    expect(await orders()).toEqual([]);
  });
});

describe('what the model is told', () => {
  const prompt = (m: MockLanguageModelV4) => told(m);

  test('profile, cart and past favourites, but never the address', async () => {
    user = await updateProfile(db, user, { address: '12 Secret Street', allergens: ['soy'] });
    await say('a dosa', addDosa());
    await yes();
    const model = scripted({ say: 'Hello' });
    await say('my usual?', model);
    expect(prompt(model)).toMatch(/soy/);
    expect(prompt(model)).toMatch(/Mysore Masala Dosa.*D0001/);
    expect(prompt(model)).not.toContain('Secret Street');
  });

  test('the real weather, or that it isn’t known', async () => {
    const unknown = scripted({ say: 'ok' });
    await say('something for this weather', unknown);
    expect(prompt(unknown)).toMatch(/weather: unknown/i);
    weather(27.6, 1.2);
    user = (await createEvalUser(db, { diet: 'veg', city: 'Chennai' })).user;
    const rainy = scripted({ say: 'ok' });
    await say('something for this weather', rainy);
    expect(prompt(rainy)).toMatch(/weather: 28°C and raining/i);
  });

  test('the conversation so far', async () => {
    await say('I love dosas', scripted({ say: 'Good taste!' }));
    const model = scripted({ say: 'Dosas.' });
    await say('what do I love?', model);
    expect(prompt(model)).toContain('I love dosas');
    expect(prompt(model)).toContain('Good taste!');
  });

  test('nobody else’s conversation', async () => {
    await say('my secret is dosas', scripted({ say: 'ok' }));
    user = (await createEvalUser(db, { diet: 'veg', city: 'Pune' })).user;
    const model = scripted({ say: 'Hi' });
    await say('hello', model);
    expect(prompt(model)).not.toContain('secret');
  });

  test('the language to answer in, and the limits from the chat', async () => {
    const model = scripted({ say: 'ok' });
    await say('kuch teekha, bina soya ke', model, { writes_in: 'Hindi in Latin letters', language: 'hi-IN', last_message_in_english: 'something spicy, without soy', ...limit({ must_not_contain: ['soy'] }) });
    expect(prompt(model)).toMatch(/writes in Hindi in Latin letters/);
    expect(prompt(model)).toMatch(/means: .{1,2}something spicy, without soy/);
    expect(prompt(model)).toMatch(/allergies soy/);
  });
});

describe('failures and limits', () => {
  test('if the model is down, the user is told what still works', async () => {
    const down = new MockLanguageModelV4({ doStream: async () => { throw new Error('ollama: key 12345 quota exceeded'); } });
    const r = await say('a dosa', down);
    expect(r.text).toMatch(/trouble/i);
    expect(r.text).toMatch(/cart/i);
    expect(r.text).not.toContain('12345');
    expect(r.metadata.failed).toBe(true);
  });

  test('if the reader is down, nothing counts as a yes, and the button still works', async () => {
    const down = new MockLanguageModelV4({ doGenerate: async () => { throw new Error('down'); } });
    await say('a dosa', addDosa());
    await say('yes', scripted({ say: 'Shall I?' }, { say: 'Shall I?' }), down);
    expect(await orders()).toEqual([]);
    await say('a dosa', scripted({ call: [['preview_order', {}]] }, { say: 'Shall I?' }), down);
    await say('Yes, place it', scripted({ say: 'Ordered.' }), down, { confirmed: true });
    expect(await orders()).toHaveLength(1);
  });

  test('if the model fails after placing the order, the user still learns that it was placed', async () => {
    await say('a dosa', addDosa());
    const r = await yes(new MockLanguageModelV4({ doStream: async () => { throw new Error('down'); } }));
    expect(await orders()).toHaveLength(1);
    expect(r.text).toMatch(/Placed order ORD-/);
  });

  test('a model that never stops calling tools is stopped', async () => {
    const loop = scripted(...Array.from({ length: 50 }, () => ({ call: [['view_cart', {}]] as [string, object][] })));
    await say('loop', loop);
    expect(loop.doStreamCalls.length).toBeLessThanOrEqual(12);
  });

  test('messages are stored and come back in order', async () => {
    await say('a dosa', addDosa());
    await yes();
    const history = await loadHistory(db, user.id);
    expect(history.map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  test.each([['', 'INVALID_INPUT'], ['x'.repeat(2001), 'INVALID_INPUT']])('refuses an empty or huge message', async (text, code) => {
    await expect(chat({ db, user, text, model: scripted(), reader: reads({}) })).rejects.toMatchObject({ code });
  });

  test('the daily limit is enforced', async () => {
    process.env.DAILY_CHAT_LIMIT = '1';
    try {
      await db.query('delete from chat_messages');
      await say('hi', scripted({ say: 'Hi' }));
      await expect(chat({ db, user, text: 'hi', model: scripted(), reader: reads({}) })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    } finally {
      delete process.env.DAILY_CHAT_LIMIT;
    }
  });

  test('reports tokens, tool calls and time for the evals', async () => {
    const { metadata } = await say('a dosa', addDosa());
    expect(metadata).toMatchObject({ input_tokens: 350, output_tokens: 35, model_calls: 4, language: 'en-IN', failed: false });
    expect(metadata.ms).toBeGreaterThan(0);
  });
});
