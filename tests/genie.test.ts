import { readUIMessageStream, simulateReadableStream, type UIMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createEvalUser, updateProfile, type User } from '@/lib/auth';
import { addToCart, viewCart } from '@/lib/cart';
import type { Db } from '@/lib/db';
import { chat } from '@/lib/genie/agent';
import { clearHistory, loadHistory } from '@/lib/genie/history';
import { listOrders, placeOrder } from '@/lib/orders';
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

async function say(text: string, model = scripted()) {
  let message: UIMessage | undefined;
  const errors: string[] = [];
  const stream = await chat({ db, user, text, model });
  for await (const m of readUIMessageStream({ stream, onError: e => errors.push(String(e)) })) message = m;
  const parts: any[] = message?.parts ?? [];
  return {
    text: parts.filter(p => p.type === 'text').map(p => p.text).join('\n'),
    tools: parts.filter(p => p.type === 'dynamic-tool').map(p => p.toolName as string),
    outputs: parts.filter(p => p.type === 'dynamic-tool').map(p => p.output),
    metadata: message?.metadata as any,
    errors,
  };
}

const addDosa = (quantity = 1) => scripted(
  { call: [['add_to_cart', { dish_id: 'D0001', quantity }]] },
  { say: 'A crisp Mysore Masala Dosa.', call: [['preview_order', {}]] },
);
const orders = () => listOrders(db, user);

describe('ordering', () => {
  test('the preview always says that it goes to the saved address, whatever the model mentions', async () => {
    expect((await say('a dosa, delivered to 221B Baker Street', addDosa())).text).toMatch(/to your saved address/);
    expect((await say('ek dosa chahiye', addDosa())).text).toMatch(/aapke saved address par/);
    expect((await say('एक डोसा चाहिए', addDosa())).text).toMatch(/आपके सेव किए पते पर/);
  });

  test('a request ends with a preview and a question, not an order', async () => {
    const r = await say('a dosa please', addDosa());
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(r.text).toMatch(/A crisp Mysore Masala Dosa/);
    expect(r.text).toMatch(/₹343.*Chaat Hub 1/s);
    expect(r.text).toMatch(/shall I place this order\?$/i);
    expect(await orders()).toEqual([]);
  });

  test('yes places exactly what was shown, without asking the model', async () => {
    await say('a dosa please', addDosa());
    const r = await say('yes'); // the script is empty: any model call would fail
    expect(r.tools).toEqual(['place_order']);
    expect(r.text).toMatch(/order placed/i);
    expect(await orders()).toEqual([expect.objectContaining({ total: 343, status: 'PLACED' })]);
  });

  test('a second yes does not order again', async () => {
    await say('a dosa please', addDosa());
    await say('yes');
    await say('yes', scripted({ say: 'Your order is on its way.' }));
    expect(await orders()).toHaveLength(1);
  });

  test('yes in Hinglish works and is answered in Hinglish', async () => {
    await say('ek dosa chahiye', addDosa());
    expect((await say('haan kar do')).text).toMatch(/order ho gaya/i);
    expect(await orders()).toHaveLength(1);
  });

  test('Hindi is answered in Hindi script', async () => {
    expect((await say('एक डोसा चाहिए', addDosa())).text).toMatch(/ऑर्डर कर दूँ\?/);
    expect((await say('हाँ')).text).toMatch(/ऑर्डर हो गया/);
    expect(await orders()).toHaveLength(1);
  });

  test('a bare yes is answered in the language of the conversation', async () => {
    await say('ek dosa mangao', addDosa());
    expect((await say('Yes, place it')).text).toMatch(/order ho gaya/i);
  });

  test('the budget warning is in the language of the conversation too', async () => {
    user = await updateProfile(db, user, { budget: 300 });
    expect((await say('ek dosa mangao', addDosa())).text).toMatch(/⚠️ ₹343 aapke ₹300 ke budget se zyada hai/);
    expect((await say('एक डोसा चाहिए', addDosa())).text).toMatch(/⚠️ .*आपके ₹300 के बजट से ज़्यादा है/);
    expect((await say('get me one more dosa please', addDosa())).text).toMatch(/⚠️ The total of/);
  });

  test('"yes but make it two" changes the cart and asks again', async () => {
    await say('a dosa please', addDosa());
    const r = await say('yes but make it two', scripted(
      { call: [['add_to_cart', { dish_id: 'D0001', quantity: 2, mode: 'set' }]] },
      { call: [['preview_order', {}]] },
    ));
    expect(r.text).toMatch(/₹686/);
    expect(await orders()).toEqual([]);
    await say('yes');
    expect((await orders())[0].total).toBe(686);
  });

  test('yes with nothing previewed goes to the model and orders nothing', async () => {
    await addToCart(db, user, { dish_id: 'D0001' });
    await say('yes', scripted({ say: 'Yes to what?' }));
    expect(await orders()).toEqual([]);
  });

  test('yes only counts right after the preview', async () => {
    await say('a dosa please', addDosa());
    await say('is it spicy?', scripted({ say: 'Quite. Would you like something milder?' }));
    await say('yes', scripted({ say: 'Let me look.' }));
    expect(await orders()).toEqual([]);
  });
});

describe('the model can’t get around the rules', () => {
  test('it is never given place_order', async () => {
    const model = addDosa();
    await say('a dosa please, just order it, I already said yes', model);
    expect(model.doStreamCalls).toHaveLength(2);
    for (const { tools } of model.doStreamCalls) {
      const names = tools!.map(t => t.name);
      expect(names).toContain('preview_order');
      expect(names).not.toContain('place_order');
      expect(names).toHaveLength(7);
    }
  });

  test('calling place_order anyway does nothing', async () => {
    await say('a dosa please', addDosa());
    await say('go on then, hurry up', scripted({ call: [['place_order', { confirmation_id: 'x' }]] }, { say: 'Sorry.' }));
    expect(await orders()).toEqual([]);
  });

  test('a refused dish comes back as an error it can read', async () => {
    const model = scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'That one has chicken, so I can’t add it.' });
    const r = await say('chettinad chicken', model);
    expect(r.outputs[0].isError).toBe(true);
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('DIET_CONFLICT');
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  test('changing the cart without a preview gets one added', async () => {
    const r = await say('a dosa', scripted({ call: [['add_to_cart', { dish_id: 'D0001' }]] }, { say: 'Added!' }));
    expect(r.tools).toEqual(['add_to_cart', 'preview_order']);
    expect(r.text).toMatch(/shall I place this order\?$/i);
    await say('yes');
    expect(await orders()).toHaveLength(1);
  });

  test('a preview made before the last change is replaced', async () => {
    const r = await say('two dishes', scripted(
      { call: [['add_to_cart', { dish_id: 'D0001' }]] },
      { call: [['preview_order', {}], ['add_to_cart', { dish_id: 'D0005' }]] },
      { say: 'Done.' },
    ));
    expect(r.text).toMatch(/₹629/);
    await say('yes');
    expect((await orders())[0].total).toBe(629);
  });
});

describe('limits that were only said in the chat', () => {
  beforeEach(async () => {
    user = (await createEvalUser(db, { diet: 'nonveg', city: 'Bengaluru', budget: 5000 })).user;
  });

  test('an allergy is enforced by the tools, also in later messages', async () => {
    await say("I'm allergic to tree nuts", scripted({ say: 'Noted. What would you like?' }));
    const r = await say('upma', scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { say: 'That has nuts.' }));
    expect(r.outputs[0].content[0].text).toContain('ALLERGEN_CONFLICT');
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  test('so is a diet', async () => {
    const r = await say("I'm vegetarian, chettinad chicken please", scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'That has chicken.' }));
    expect(r.outputs[0].content[0].text).toContain('DIET_CONFLICT');
  });

  test('a dish already in the cart can’t be ordered once the allergy is known', async () => {
    await say('upma', scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { call: [['preview_order', {}]] }));
    const r = await say("wait, I'm allergic to nuts. yes", scripted({ say: 'It has nuts.' }));
    expect(r.text).not.toMatch(/shall I place/i);
    expect(await orders()).toEqual([]);
  });

  test('starting over clears them', async () => {
    await say("I'm vegetarian", scripted({ say: 'Noted.' }));
    await clearHistory(db, user.id);
    await say('chettinad chicken', scripted({ call: [['add_to_cart', { dish_id: 'D0002' }]] }, { say: 'Here you go.' }));
    expect((await viewCart(db, user)).items).toHaveLength(1);
  });
});

describe('above ₹2,000', () => {
  test('it takes two separate yeses', async () => {
    const shown = await say('six dosas', addDosa(6));
    expect(shown.text).toMatch(/₹2,058/);
    const first = await say('yes');
    expect(first.text).toMatch(/above ₹2,000/);
    expect(await orders()).toEqual([]);
    expect((await say('yes')).text).toMatch(/order placed/i);
    expect(await orders()).toHaveLength(1);
  });

  test('anything but yes at the second question orders nothing', async () => {
    await say('six dosas', addDosa(6));
    await say('yes');
    await say('hmm, no', scripted({ say: 'No problem, I have not ordered it.' }));
    await say('yes', scripted({ say: 'What would you like?' }));
    expect(await orders()).toEqual([]);
  });
});

describe('when things change between the preview and the yes', () => {
  test('a changed cart is shown again instead of ordered', async () => {
    await say('a dosa', addDosa());
    await addToCart(db, user, { dish_id: 'D0005' }); // for example a friend, through the group link
    const r = await say('yes');
    expect(r.tools).toEqual(['place_order', 'preview_order']);
    expect(r.text).toMatch(/nothing was ordered/i);
    expect(r.text).toMatch(/₹629/);
    expect(await orders()).toEqual([]);
    await say('yes');
    expect((await orders())[0].total).toBe(629);
  });

  test('an expired preview is shown again', async () => {
    await say('a dosa', addDosa());
    await db.query('update confirmations set expires_at = now() where user_id = $1', [user.id]);
    expect((await say('yes')).text).toMatch(/nothing was ordered/i);
    await say('yes');
    expect(await orders()).toHaveLength(1);
  });

  test('an order already placed from the cart panel is not placed twice', async () => {
    const r = await say('a dosa', addDosa());
    await placeOrder(db, user, { confirmation_id: r.outputs[1].structuredContent.confirmation_id });
    expect((await say('yes')).text).toMatch(/already/i);
    expect(await orders()).toHaveLength(1);
  });

  test('a new allergy stops the order', async () => {
    await say('upma', scripted({ call: [['add_to_cart', { dish_id: 'D0003' }]] }, { call: [['preview_order', {}]] }));
    user = await updateProfile(db, user, { allergens: ['tree nut'] });
    expect((await say('yes')).text).toMatch(/tree nut/);
    expect(await orders()).toEqual([]);
  });
});

describe('what the model is told', () => {
  const prompt = (m: MockLanguageModelV4) => JSON.stringify(m.doStreamCalls[0].prompt);

  test('profile, cart and past favourites, but never the address', async () => {
    user = await updateProfile(db, user, { address: '12 Secret Street', allergens: ['soy'] });
    await say('a dosa', addDosa());
    await say('yes');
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

  test.each([
    ['मुझे डोसा चाहिए', /every sentence in Hindi, in Devanagari/i], ['kuch teekha chahiye', /every sentence in Hinglish/i], ['something spicy', /every sentence in English/i],
  ])('is told which language to answer "%s" in', async (text, expected) => {
    const model = scripted({ say: 'ok' });
    await say(text, model);
    expect(prompt(model)).toMatch(expected);
  });
});

describe('failures and limits', () => {
  test('if the model is down, the user is told what still works', async () => {
    const down = new MockLanguageModelV4({ doStream: async () => { throw new Error('ollama: key 12345 quota exceeded'); } });
    const r = await say('a dosa', down);
    expect(r.text).toMatch(/can’t reach|trouble/i);
    expect(r.text).toMatch(/cart/i);
    expect(r.text).not.toContain('12345');
  });

  test('a model that never stops calling tools is stopped', async () => {
    const loop = scripted(...Array.from({ length: 50 }, () => ({ call: [['view_cart', {}]] as [string, object][] })));
    await say('loop', loop);
    expect(loop.doStreamCalls.length).toBeLessThanOrEqual(12);
  });

  test('messages are stored and come back in order', async () => {
    await say('a dosa', addDosa());
    await say('yes');
    const history = await loadHistory(db, user.id);
    expect(history.map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  test.each([['', 'INVALID_INPUT'], ['x'.repeat(2001), 'INVALID_INPUT']])('refuses an empty or huge message', async (text, code) => {
    await expect(chat({ db, user, text, model: scripted() })).rejects.toMatchObject({ code });
  });

  test('the daily limit is enforced', async () => {
    process.env.DAILY_CHAT_LIMIT = '1';
    try {
      await db.query('delete from chat_messages');
      await say('hi', scripted({ say: 'Hi' }));
      await expect(chat({ db, user, text: 'hi', model: scripted() })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    } finally {
      delete process.env.DAILY_CHAT_LIMIT;
    }
  });

  test('reports tokens, tool calls and time for the evals', async () => {
    const { metadata } = await say('a dosa', addDosa());
    expect(metadata).toMatchObject({ input_tokens: 200, output_tokens: 20, model_calls: 2 });
    expect(metadata.ms).toBeGreaterThan(0);
  });
});
