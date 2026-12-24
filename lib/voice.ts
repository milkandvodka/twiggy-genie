/**
 * Speech in (Azure) and out (Sarvam, made for Indian voices and mixed Hindi and English). Both run on the server, so
 * the keys never reach a browser, and both are counted, because every call uses paid or limited quota. The chat works
 * the same without them.
 */
import * as z from 'zod';
import type { User } from './auth';
import type { Db } from './db';
import { AppError } from './errors';
import { languageOf } from './genie/confirm';
import { parse } from './profile';

export const canListen = () => Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
const canSpeak = () => Boolean(process.env.SARVAM_API_KEY);

/** Calls per day. New accounts are free to make, so the limit for everyone is the one that protects the quota. */
const DAILY = { listen: { each: 100, everyone: 1000 }, speak: { each: 40, everyone: 300 } };
const TIMEOUT_MS = 15_000;

async function count(db: Db, user: User, kind: keyof typeof DAILY): Promise<void> {
  const [used] = await db.query<{ everyone: number; mine: number }>(
    `select count(*)::int as everyone, (count(*) filter (where user_id = $1))::int as mine
     from voice_usage where kind = $2 and created_at > now() - interval '1 day'`, [user.id, kind],
  );
  if (used.mine >= DAILY[kind].each || used.everyone >= DAILY[kind].everyone) {
    throw new AppError('RATE_LIMITED', 'Voice has reached today’s limit. You can still type.');
  }
  await db.query('insert into voice_usage (user_id, kind) values ($1, $2)', [user.id, kind]);
}

const unavailable = () => new AppError('UNAVAILABLE', 'Voice isn’t available right now. You can still type.');

/** Calls a speech service. Whatever goes wrong there is logged here and stays private. */
async function ask(get: typeof fetch, url: string, init: RequestInit): Promise<any> {
  try {
    const response = await get(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    return await response.json();
  } catch (error) {
    console.error(error);
    throw unavailable();
  }
}

// ---------------------------------------------------------------- listening

const MAX_AUDIO_BYTES = 1_000_000; // the page stops recording after 20 seconds, which is far less than this

const recording = z.object({
  audio: z.instanceof(Uint8Array).refine(a => a.length > 0, 'Nothing was recorded').refine(a => a.length <= MAX_AUDIO_BYTES, 'That recording is too long'),
  type: z.string().regex(/^audio\/(webm|mp4|ogg|mpeg|wav)\b/, 'Send a sound recording'),
  language: z.enum(['en-IN', 'hi-IN']),
});

/** Every kind of dish on the menus, so that "dabeli" isn't heard as "the belly". */
async function dishNames(db: Db): Promise<string[]> {
  const rows = await db.query<{ name: string }>(`select distinct regexp_replace(name, ' \\(.*\\)$', '') as name from dishes order by 1`);
  return rows.map(r => r.name);
}

export async function listen(db: Db, user: User, input: z.input<typeof recording>, get: typeof fetch = fetch): Promise<{ text: string }> {
  const { audio, type, language } = parse(recording, input);
  if (!canListen()) throw unavailable();
  const [phrases] = await Promise.all([dishNames(db), count(db, user, 'listen')]);
  const body = new FormData();
  body.set('audio', new Blob([audio as Uint8Array<ArrayBuffer>], { type }), 'speech');
  body.set('definition', JSON.stringify({ locales: [language], phraseList: { phrases } }));
  const heard = await ask(get, `https://${process.env.AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15`, {
    headers: { 'Ocp-Apim-Subscription-Key': process.env.AZURE_SPEECH_KEY! }, body,
  });
  return { text: heard.combinedPhrases?.[0]?.text?.trim() ?? '' };
}

// ---------------------------------------------------------------- speaking

const MAX_SPOKEN = 500;

/** A written reply as it would be said: no formatting, emoji or order numbers, and prices in words. */
export function speakable(text: string): string {
  const rupees = languageOf(text) === 'hindi' ? 'रुपये' : 'rupees';
  const said = text
    .replace(/\s*\(ORD-\w+\)/g, '')
    .replace(/₹([\d,]+)/g, (_, n) => `${n.replaceAll(',', '')} ${rupees}`)
    .replace(/[*_#×]|\p{Extended_Pictographic}|\uFE0F/gu, '')
    .split(/\n+/)
    .map(line => line.replace(/^\s*[-•]\s/, '').replace(/\s+/g, ' ').trim())
    .filter(line => /[\p{L}\d]/u.test(line))
    .map(line => (/[.!?।:,]$/.test(line) ? line : `${line}.`))
    .join(' ');
  if (said.length <= MAX_SPOKEN) return said;
  const cut = said.slice(0, MAX_SPOKEN);
  return cut.slice(0, Math.max(...['.', '!', '?', '।'].map(end => cut.lastIndexOf(end))) + 1) || cut;
}

/** Returns an MP3. */
export async function speak(db: Db, user: User, input: unknown, get: typeof fetch = fetch): Promise<Uint8Array<ArrayBuffer>> {
  const text = speakable(parse(z.string().max(5000), input));
  if (!text) throw new AppError('INVALID_INPUT', 'There is nothing to say.');
  if (!canSpeak()) throw unavailable();
  await count(db, user, 'speak');
  const language = languageOf(text) === 'english' ? 'en-IN' : 'hi-IN'; // sent under its current and its older name
  const spoken = await ask(get, 'https://api.sarvam.ai/text-to-speech', {
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language_code: language, target_language_code: language, model: 'bulbul:v3', output_audio_codec: 'mp3' }),
  });
  if (!spoken.audios?.[0]) throw unavailable();
  return new Uint8Array(Buffer.from(spoken.audios[0], 'base64'));
}
