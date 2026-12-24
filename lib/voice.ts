/**
 * Speech in (Azure) and out (Sarvam, made for Indian voices and mixed Hindi and English). Both run on the server, so
 * the keys never reach a browser, and both are counted, because every call uses paid or limited quota. The chat works
 * the same without them.
 */
import * as z from 'zod';
import type { User } from './auth';
import type { Db } from './db';
import { AppError } from './errors';
import { LANGUAGES } from './languages';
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
async function ask(get: typeof fetch, url: string, init: RequestInit, whenBusy: 'give up' | 'try again' = 'give up'): Promise<any> {
  const send = () => get(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  try {
    let response = await send();
    if (whenBusy === 'try again' && (response.status === 429 || response.status >= 500)) {
      await new Promise(r => setTimeout(r, 500));
      response = await send();
    }
    if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    return await response.json();
  } catch (error) {
    console.error(error);
    throw unavailable();
  }
}

// ---------------------------------------------------------------- listening

const MAX_AUDIO_BYTES = 1_000_000; // the page stops recording after 20 seconds, which is far less than this

const SOUND_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav'];

const recording = z.object({
  audio: z.instanceof(Uint8Array).refine(a => a.length > 0, 'Nothing was recorded').refine(a => a.length <= MAX_AUDIO_BYTES, 'That recording is too long'),
  type: z.string().refine(t => SOUND_TYPES.includes(t.split(';')[0]), 'Send a sound recording'),
  language: z.enum(['en-IN', 'hi-IN']),
});

/** Every kind of dish on the menus, so that "dabeli" isn't heard as "the belly". */
async function dishNames(db: Db): Promise<string[]> {
  const rows = await db.query<{ name: string }>(`select distinct split_part(name, ' (', 1) as name from dishes order by 1`);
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
  }, 'try again'); // Azure is sometimes busy for a moment, and the user shouldn't have to say it again
  return { text: heard.combinedPhrases?.[0]?.text?.trim() ?? '' };
}

// ---------------------------------------------------------------- speaking

const MAX_SPOKEN = 500;

/** As many whole sentences as fit. Genie writes spoken replies short, so this only guards the quota. */
function shorten(text: string, language: string): string {
  if (text.length <= MAX_SPOKEN) return text;
  let kept = '';
  for (const { segment } of new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text)) {
    if ((kept + segment).length > MAX_SPOKEN) break;
    kept += segment;
  }
  return kept.trim() || text.slice(0, MAX_SPOKEN);
}

const speech = z.object({ text: z.string().trim().min(1, 'There is nothing to say').max(5000), language: z.enum(LANGUAGES) });

/** Returns an MP3. The text was written to be heard, and the language is the one the user speaks. */
export async function speak(db: Db, user: User, input: unknown, get: typeof fetch = fetch): Promise<Uint8Array<ArrayBuffer>> {
  const { text, language } = parse(speech, input);
  if (!canSpeak()) throw unavailable();
  await count(db, user, 'speak');
  const spoken = await ask(get, 'https://api.sarvam.ai/text-to-speech', {
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY!, 'Content-Type': 'application/json' },
    // The language is sent under its current and its older name.
    body: JSON.stringify({ text: shorten(text, language), language_code: language, target_language_code: language, model: 'bulbul:v3', output_audio_codec: 'mp3' }),
  });
  if (!spoken.audios?.[0]) throw unavailable();
  return new Uint8Array(Buffer.from(spoken.audios[0], 'base64'));
}
