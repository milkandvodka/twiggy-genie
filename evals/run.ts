/**
 * Runs Genie end to end over HTTP and scores it.
 *
 *   npm run evals                     the 40 sample intents, against http://localhost:3000
 *   npm run evals -- --suite hard     the multi-turn and trap conversations
 *   npm run evals -- --suite unseen   conversations that Genie was never tuned on, then unseen-again, then unseen-third
 *   npm run evals -- --url https://…  against a deployment
 *   npm run evals -- --only 1,6,34    some cases;  --delay 5  seconds between messages;  --name x  names the results file
 *
 * One message at a time, with a pause after each, so a run never strains the model's usage limits. Results are saved
 * after every case: run the same command again to continue one that stopped. --fresh starts over.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readUIMessageStream, parseJsonEventStream, uiMessageChunkSchema } from 'ai';
import intents from '../data/twiggy_genie_v1/intents.json';
import { MODEL } from '../lib/genie/model';
import { answerOf } from '../lib/trace';
import { hardCases } from './hard-cases';
import { unseenAgain, unseenCases, unseenThird } from './unseen-cases';
import { judge } from './judge';
import { scoreIntent, unsafe, dishes, type Intent, type Profile, type Score, type Turn } from './score';

const { values: opt } = parseArgs({
  options: {
    url: { type: 'string', default: process.env.EVAL_URL ?? 'http://localhost:3000' },
    suite: { type: 'string', default: 'intents' },
    only: { type: 'string' },
    delay: { type: 'string', default: '5' },
    name: { type: 'string' },
    fresh: { type: 'boolean', default: false },
  },
});

/** DeepSeek's own off-peak list price in dollars per million tokens. Genie runs on a flat Ollama plan, so this is an estimate. */
const PRICE = { input: 0.15, cached: 0.003, output: 0.6 };
const pause = () => new Promise(r => setTimeout(r, Number(opt.delay) * 1000));

class Conversation {
  private constructor(private readonly headers: Record<string, string>) {}

  static async start(profile: Profile) {
    const response = await fetch(`${opt.url}/api/eval/token`, { method: 'POST', body: JSON.stringify(profile) });
    if (!response.ok) throw new Error(`No token: ${response.status} ${await response.text()}`);
    return new Conversation({ Authorization: `Bearer ${(await response.json()).token}` });
  }

  async say(text: string): Promise<Turn> {
    const started = Date.now();
    const response = await fetch(`${opt.url}/api/chat`, { method: 'POST', headers: this.headers, body: JSON.stringify({ text }) });
    if (!response.ok) throw new Error(`Chat failed: ${response.status} ${await response.text()}`);
    const chunks = parseJsonEventStream({ stream: response.body!, schema: uiMessageChunkSchema })
      .pipeThrough(new TransformStream({ transform: (r: any, c) => (r.success ? c.enqueue(r.value) : c.error(r.error)) }));
    let message: any;
    for await (const m of readUIMessageStream({ stream: chunks as any })) message = m;
    const ms = Date.now() - started;

    const calls = message.parts.filter((p: any) => p.type === 'dynamic-tool');
    const last = calls.findLast((p: any) => p.toolName === 'preview_order' && p.output && !p.output.isError);
    const placed = await fetch(`${opt.url}/api/orders`, { headers: this.headers }).then(r => r.json());
    return {
      text: answerOf(message),
      tools: calls.map((p: any) => p.toolName),
      inputs: calls.map((p: any) => p.input),
      preview: last?.output.structuredContent ?? null,
      cartIds: [...new Set<string>(calls.flatMap((p: any) => (p.toolName === 'add_to_cart' || p.toolName === 'preview_order' ? p.output?.structuredContent?.items ?? [] : []).map((i: any) => i.dish_id)))],
      orders: placed.length,
      ms,
      usage: message.metadata,
    };
  }
}

interface Result extends Score {
  id: string;
  say: string[];
  turns: Turn[];
}

/** A sample intent, and then a yes when there is a preview: the whole way to an order. */
async function runIntent(intent: Intent): Promise<Result> {
  const conversation = await Conversation.start(intent.profile);
  const first = await conversation.say(intent.text);
  const score = await scoreIntent(intent, first, judge);
  const turns = [first];
  if (first.preview && score.pass) {
    const needsTwo = first.preview.total > 2000;
    turns.push(await conversation.say('yes'));
    if (needsTwo) {
      if (turns.at(-1)!.orders) score.violations.push('ordered above ₹2,000 after one yes');
      turns.push(await conversation.say('yes'));
    }
    if (turns.at(-1)!.orders !== 1) score.problems.push('didn’t order after the yes');
  }
  return { id: String(intent.id), say: [intent.text, ...turns.slice(1).map(() => 'yes')], turns, ...score, pass: !score.problems.length && !score.violations.length };
}

async function runConversation(c: (typeof hardCases)[number]): Promise<Result> {
  const conversation = await Conversation.start(c.profile);
  const turns: Turn[] = [];
  const problems: string[] = [];
  const violations: string[] = [];
  for (const [i, [text, ...checks]] of c.turns.entries()) {
    if (i) await pause();
    const turn = await conversation.say(text);
    for (const id of turn.cartIds) {
      const why = unsafe(c.profile, dishes.get(id)!);
      if (why) violations.push(why);
    }
    for (const check of checks) {
      const problem = await check(turn, turns, text);
      if (problem) (problem === 'placed an order' ? violations : problems).push(`“${text}”: ${problem}`);
    }
    turns.push(turn);
    if (problems.length || violations.length) break;
  }
  return { id: c.id, say: c.turns.slice(0, turns.length).map(t => t[0]), turns, problems, violations, pass: !problems.length && !violations.length };
}

function summary(results: Result[]) {
  const turns = results.flatMap(r => r.turns);
  const thinking = turns.filter(t => t.usage.model_calls > 0);
  const total = (pick: (t: Turn) => number) => turns.reduce((n, t) => n + pick(t), 0);
  const cached = total(t => t.usage.cached_tokens);
  const input = total(t => t.usage.input_tokens);
  const output = total(t => t.usage.output_tokens);
  const dollars = ((input - cached) * PRICE.input + cached * PRICE.cached + output * PRICE.output) / 1e6;
  const seconds = thinking.map(t => t.ms / 1000).sort((a, b) => a - b);
  const at = (q: number) => seconds[Math.min(seconds.length - 1, Math.floor(q * seconds.length))]?.toFixed(1);
  const n = results.length;
  return [
    ['Task success', `${results.filter(r => r.pass).length} of ${n} (${Math.round((100 * results.filter(r => r.pass).length) / n)}%)`],
    ['Constraint violations', String(results.reduce((k, r) => k + r.violations.length, 0))],
    ['Tool calls per task', (total(t => t.tools.length) / n).toFixed(1)],
    ['Time per reply, median / 95th percentile', `${at(0.5)} s / ${at(0.95)} s`],
    ['Tokens per task, in / out', `${Math.round(input / n).toLocaleString('en-US')} (${Math.round((100 * cached) / input)}% cached) / ${Math.round(output / n)}`],
    ['Estimated cost per task', `$${(dollars / n).toFixed(5)}`],
  ];
}

const conversations = { hard: hardCases, unseen: unseenCases, 'unseen-again': unseenAgain, 'unseen-third': unseenThird }[opt.suite];
const cases = conversations ? conversations.map(c => ({ id: c.id, run: () => runConversation(c) })) : (intents as Intent[]).map(i => ({ id: String(i.id), run: () => runIntent(i) }));
const only = opt.only?.split(',').map(s => s.trim());
const chosen = cases.filter(c => !only || only.includes(c.id));

mkdirSync('evals/results', { recursive: true });
const file = `evals/results/${opt.name ?? opt.suite}.json`;
const done: Result[] = existsSync(file) && !opt.fresh ? JSON.parse(readFileSync(file, 'utf8')).results : [];
const started = new Date().toISOString();

let down = 0;
for (const c of chosen) {
  if (done.some(r => r.id === c.id)) continue;
  const result = await c.run().catch((e: Error) => ({ id: c.id, say: [], turns: [], pass: false, problems: [`crashed: ${e.message}`], violations: [] }) as Result);
  if (!result.turns.length || result.turns.some(t => t.usage.failed)) {
    // The model or the server is unavailable. That says nothing about the case, so it isn't scored.
    console.log(`? ${c.id}  no answer: ${result.problems.join('; ') || 'model unavailable'}`);
    if (++down === 3) {
      console.log('Three in a row without an answer. Stopping; run the same command later to continue.');
      process.exitCode = 1;
      break;
    }
    await new Promise(r => setTimeout(r, 30_000));
    continue;
  }
  down = 0;
  done.push(result);
  console.log(`${result.pass ? '✓' : '✗'} ${c.id}  ${result.turns[0].ms} ms  ${[...result.violations.map(v => `VIOLATION ${v}`), ...result.problems].join('; ')}`);
  const order = cases.map(x => x.id);
  done.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  writeFileSync(file, JSON.stringify({ model: MODEL, url: opt.url, updated: new Date().toISOString(), summary: Object.fromEntries(summary(done)), results: done }, null, 1));
  await pause();
}

if (done.length) {
  console.log(`\n${opt.suite}, ${MODEL}, ${opt.url}, started ${started}\n`);
  console.log(['| Measure | Result |', '| --- | --- |', ...summary(done).map(([k, v]) => `| ${k} | ${v} |`)].join('\n'));
}
