import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createEvalUser, type User } from '@/lib/auth';
import type { Db } from '@/lib/db';
import { listen, speak } from '@/lib/voice';
import { createTestDb } from './helpers';

// The speech services are always stand-ins here: the tests never spend real quota.
let db: Db;
let user: User;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.query('delete from voice_usage');
  user = (await createEvalUser(db, { diet: 'veg', city: 'Bengaluru' })).user;
  vi.stubEnv('AZURE_SPEECH_KEY', 'azure-secret');
  vi.stubEnv('AZURE_SPEECH_REGION', 'westus2');
  vi.stubEnv('SARVAM_API_KEY', 'sarvam-secret');
});
afterEach(() => vi.unstubAllEnvs());

const clip = (bytes = 2000) => new Uint8Array(bytes);
const azure = (body: object, status = 200) => vi.fn(async (..._args: any[]) => Response.json(body, { status }));
const heard = (text: string) => azure({ combinedPhrases: [{ text }] });
const sarvam = () => vi.fn(async (..._args: any[]) => Response.json({ audios: [Buffer.from('mp3 bytes').toString('base64')] }));

describe('listening', () => {
  const say = (get: any, over = {}) => listen(db, user, { audio: clip(), type: 'audio/webm;codecs=opus', language: 'en-IN', ...over }, get);

  test('sends the recording and the chosen language, and returns the words', async () => {
    const get = heard('Something spicy under ₹300.');
    expect(await say(get, { language: 'hi-IN' })).toEqual({ text: 'Something spicy under ₹300.' });
    const [url, init] = get.mock.calls[0];
    expect(url).toMatch(/^https:\/\/westus2\.api\.cognitive\.microsoft\.com\/speechtotext\/transcriptions:transcribe\?/);
    expect(init.headers['Ocp-Apim-Subscription-Key']).toBe('azure-secret');
    const definition = JSON.parse(init.body.get('definition'));
    expect(definition.locales).toEqual(['hi-IN']);
    expect(definition.phraseList.phrases).toContain('Pav Bhaji');
    expect((init.body.get('audio') as Blob).size).toBe(2000);
  });

  test('silence is an empty text, not an error', async () => {
    expect(await say(azure({ combinedPhrases: [] }))).toEqual({ text: '' });
  });

  test.each([
    ['another kind of file', { type: 'text/html' }], ['no recording', { audio: clip(0) }], ['a huge recording', { audio: clip(1_000_001) }],
    ['a language we don’t offer', { language: 'fr-FR' }],
  ])('refuses %s without calling the service', async (_name, over) => {
    const get = heard('x');
    await expect(say(get, over)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(get).not.toHaveBeenCalled();
  });

  test.each([
    ['refuses', azure({ message: 'key azure-secret is over quota' }, 429)],
    ['is down', vi.fn(async () => { throw new Error('azure-secret'); })],
  ])('when the service %s, says so without the details', async (_name, get) => {
    const error = await say(get).catch(e => e);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', status: 503 });
    expect(error.message).not.toContain('secret');
  });

  test.each([429, 503])('a busy service (%i) gets the recording a second time, so nobody has to repeat themselves', async busy => {
    const get = heard('ek vada pav');
    get.mockResolvedValueOnce(Response.json({ code: 'TooManyRequests' }, { status: busy }));
    expect(await say(get)).toEqual({ text: 'ek vada pav' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  test('a refusal that will not change is not repeated', async () => {
    const get = azure({}, 401);
    await expect(say(get)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe('speaking', () => {
  const hi = { text: 'Shall I place this order?', language: 'en-IN' };

  test('returns audio', async () => {
    const get = sarvam();
    expect(Buffer.from(await speak(db, user, hi, get as any)).toString()).toBe('mp3 bytes');
    const [url, init] = get.mock.calls[0];
    expect(url).toBe('https://api.sarvam.ai/text-to-speech');
    expect(JSON.parse(init.body)).toMatchObject({ text: hi.text, language_code: 'en-IN', output_audio_codec: 'mp3' });
  });

  test('speaks the language it is told', async () => {
    const get = sarvam();
    await speak(db, user, { text: 'ஆர்டர் செய்யட்டுமா?', language: 'ta-IN' }, get as any);
    expect(JSON.parse(get.mock.calls[0][1].body).language_code).toBe('ta-IN');
  });

  test.each([['nothing', { text: '  ', language: 'en-IN' }], ['no text', { language: 'en-IN' }], ['no body', null], ['an unknown language', { text: 'Bonjour', language: 'fr-FR' }]])(
    'refuses %s without calling the service', async (_what, input) => {
      const get = sarvam();
      await expect(speak(db, user, input, get as any)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(get).not.toHaveBeenCalled();
    });

  test.each([['en-IN', 'This is a sentence. '], ['hi-IN', 'यह एक वाक्य है। ']])('a long reply in %s ends with a whole sentence', async (language, sentence) => {
    const get = sarvam();
    await speak(db, user, { text: sentence.repeat(60), language }, get as any);
    const { text } = JSON.parse(get.mock.calls[0][1].body);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text.length).toBeGreaterThan(400);
    expect(text.endsWith(sentence.trim())).toBe(true);
  });

  test('when the credits run out, says voice is unavailable and logs the reason for us', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const get = vi.fn(async () => Response.json({ error: { message: 'No credits available.', code: 'insufficient_quota_error' } }, { status: 402 }));
    const error = await speak(db, user, hi, get as any).catch(e => e);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', status: 503 });
    expect(error.message).toBe('Voice isn’t available right now. You can still type.');
    expect(get).toHaveBeenCalledTimes(1); // every call can cost credits
    expect(String(log.mock.calls[0][0])).toContain('api.sarvam.ai answered 402');
    expect(String(log.mock.calls[0][0])).not.toContain('secret');
    log.mockRestore();
  });
});

describe('limits', () => {
  const hi = { text: 'Hi', language: 'en-IN' };

  test('one person can’t use up the day', async () => {
    await db.query(`insert into voice_usage (user_id, kind) select $1, 'speak' from generate_series(1, 40)`, [user.id]);
    const get = sarvam();
    await expect(speak(db, user, hi, get as any)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(get).not.toHaveBeenCalled();
    const other = (await createEvalUser(db, { diet: 'veg', city: 'Pune' })).user;
    await speak(db, other, hi, get as any);
    expect((await listen(db, user, { audio: clip(), type: 'audio/mp4', language: 'en-IN' }, heard('hi') as any)).text).toBe('hi');
  });

  test('neither can many new accounts', async () => {
    const other = (await createEvalUser(db, { diet: 'veg', city: 'Pune' })).user;
    await db.query(`insert into voice_usage (user_id, kind) select $1, 'speak' from generate_series(1, 300)`, [other.id]);
    await expect(speak(db, user, hi, sarvam() as any)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  test('without keys, both say they are unavailable', async () => {
    vi.stubEnv('AZURE_SPEECH_KEY', '');
    vi.stubEnv('SARVAM_API_KEY', '');
    await expect(listen(db, user, { audio: clip(), type: 'audio/webm', language: 'en-IN' }, heard('x') as any)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(speak(db, user, hi, sarvam() as any)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
