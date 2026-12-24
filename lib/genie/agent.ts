/**
 * Genie: the chat agent. It works through the same MCP server as any other client, with one difference: the model is
 * never given place_order. A separate reader decides whether the user agreed to the preview, and this file places the order.
 */
import { createMCPClient } from '@ai-sdk/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import {
  convertToModelMessages, createUIMessageStream, generateId, isStepCount, streamText, toUIMessageStream,
  type LanguageModel, type LanguageModelUsage, type ModelMessage, type StepResult, type ToolSet, type UIMessage, type UIMessageChunk,
} from 'ai';
import * as z from 'zod';
import type { User } from '../auth';
import type { Db } from '../db';
import { AppError, type ErrorCode } from '../errors';
import { buildServer } from '../mcp';
import { parse } from '../profile';
import type { Acknowledgement, Preview } from '../schemas';
import { currentWeather } from '../suggestions';
import { answerOf, describeTool } from '../trace';
import { loadHistory, recentUserTexts, saveMessage } from './history';
import { genieModel, GENIE_OPTIONS } from './model';
import { buildInstructions } from './prompt';
import { read, stricter, type Reading } from './reader';

const MAX_STEPS = 10;
const TURN_TIMEOUT_MS = 90_000;
const PER_USER_DAILY = 150;
/** Older turns keep their words but lose their tool results, which are long and out of date. */
const TURNS_WITH_TOOLS = 2;

const MODEL_DOWN =
  'I’m having trouble thinking right now, so I can’t help by chat. Nothing was ordered. You can still browse menus, change your cart and order from the cart panel, or try me again in a minute.';

const messageText = z.string().trim().min(1, 'Type a message first').max(2000, 'Please keep it under 2,000 characters');

/** What an MCP tool call returns. */
interface ToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
}
/** A tool call that has been made. */
interface Done {
  toolName: string;
  input: Record<string, unknown>;
  output: ToolResult;
}
interface ToolError {
  code: ErrorCode;
  message: string;
}

function errorOf(result: ToolResult): ToolError | null {
  if (!result.isError) return null;
  const text = result.content?.[0]?.text ?? '';
  try {
    return JSON.parse(text).error;
  } catch {
    return { code: 'INVALID_INPUT', message: text };
  }
}

interface ChatInput {
  db: Db;
  user: User;
  text: string;
  /** The user pressed the button that places the order they were shown. There is nothing to interpret then. */
  confirmed?: boolean;
  /** The user spoke, so the reply will be read aloud. */
  spoken?: boolean;
  /** Tests pass a scripted model, and one that reads. */
  model?: LanguageModel;
  reader?: LanguageModel;
}

/** Answers one message. The reply streams out, and is saved once it is complete. */
export async function chat({ db, user, text: input, confirmed, spoken = false, model, reader }: ChatInput): Promise<ReadableStream<UIMessageChunk>> {
  const text = parse(messageText, input);
  const started = Date.now();
  void currentWeather(user.city); // needed further on; it can load while the message is being read
  const [history, earlier] = await Promise.all([loadHistory(db, user.id), recentUserTexts(db, user.id), checkLimits(db, user)]);
  const message: UIMessage = { id: generateId(), role: 'user', parts: [{ type: 'text', text }] };
  await saveMessage(db, user.id, message);
  const pending = pendingConfirmation(history);

  return createUIMessageStream({
    generateId,
    originalMessages: [message],
    onError: error => (console.error(error), 'Something went wrong. Nothing was ordered.'),
    onEnd: ({ responseMessage }) => saveMessage(db, user.id, responseMessage),
    execute: async ({ writer }) => {
      // First understand, then act. If reading fails, nothing counts as a yes and the profile still applies.
      const reading = await read([...earlier, text], pending && answerOf(history.at(-1)!), reader).catch(error => (console.error(error), null));
      // From here on "I'm allergic to soy" counts like the profile, in every tool.
      const eater = reading ? stricter(user, reading.limits) : user;
      const handler = createMcpHandler(() => buildServer(db, eater));
      const client = await createMCPClient({
        transport: { type: 'http', url: 'http://twiggy.internal/mcp', fetch: (url, init) => handler.fetch(new Request(url, init)) },
      });
      try {
        const turn = new Turn({ db, user: eater, spoken, reading, messages: [...history, message], writer: c => writer.write(c), client, model });
        if (pending && (confirmed || reading?.agrees)) await turn.placeOrder(pending);
        else await turn.think();
        writer.write({ type: 'message-metadata', messageMetadata: { ...turn.usage(), language: reading?.language, limits: reading?.limits, failed: turn.failed, ms: Date.now() - started } });
      } finally {
        await client.close();
      }
    },
  });
}

async function checkLimits(db: Db, user: User): Promise<void> {
  const [sent] = await db.query<{ everyone: number; mine: number }>(
    `select count(*)::int as everyone, (count(*) filter (where user_id = $1))::int as mine
     from chat_messages where role = 'user' and created_at > now() - interval '1 day'`, [user.id],
  );
  if (sent.mine >= PER_USER_DAILY || sent.everyone >= (Number(process.env.DAILY_CHAT_LIMIT) || 2000)) {
    throw new AppError('RATE_LIMITED', 'Genie has reached today’s message limit. You can still order from the menus and the cart panel.');
  }
}

interface Pending {
  confirmation_id: string;
  acknowledge: Acknowledgement[];
}

/**
 * What a yes would agree to: the last order the user was shown. They may have asked something about it since; whether
 * the last reply asked for a yes, and whether this is one, is for the reader to say. The confirmation id still only
 * works for exactly that order. The preview shows the budget warning, so one yes covers that. Above ₹2,000 the order
 * comes back with a second question, and only an answer straight to that question covers it.
 */
function pendingConfirmation(history: UIMessage[]): Pending | null {
  const last = history.at(-1);
  if (last?.role !== 'assistant') return null;
  const isOrder = (p: UIMessage['parts'][number]) => p.type === 'dynamic-tool' && (p.toolName === 'preview_order' || p.toolName === 'place_order');
  const part = history.findLast(m => m.parts.some(isOrder))?.parts.findLast(isOrder);
  if (part?.type !== 'dynamic-tool' || part.state !== 'output-available') return null;
  const result = part.output as ToolResult;
  if (part.toolName === 'preview_order') return result.isError ? null : { confirmation_id: (result.structuredContent as Preview).confirmation_id, acknowledge: ['over_budget'] };
  if (errorOf(result)?.code !== 'ACKNOWLEDGEMENT_REQUIRED') return null;
  const justAsked = last.parts.includes(part);
  return { confirmation_id: (part.input as Pending).confirmation_id, acknowledge: justAsked ? ['over_budget', 'high_value'] : ['over_budget'] };
}

type Client = Awaited<ReturnType<typeof createMCPClient>>;

interface TurnInput {
  db: Db;
  user: User;
  spoken: boolean;
  reading: Reading | null;
  messages: UIMessage[];
  writer: (chunk: UIMessageChunk) => void;
  client: Client;
  model?: LanguageModel;
}

/** One reply in progress. */
class Turn {
  private used: LanguageModelUsage[] = [];
  /** The model couldn't be reached at some point, so this reply says little about how good Genie is. */
  failed: boolean;
  constructor(private readonly o: TurnInput) {
    this.failed = !o.reading;
    if (o.reading?.usage) this.used.push(o.reading.usage);
  }

  usage() {
    const sum = (pick: (u: LanguageModelUsage) => number | undefined) => this.used.reduce((n, u) => n + (pick(u) ?? 0), 0);
    return {
      model_calls: this.used.length,
      input_tokens: sum(u => u.inputTokens),
      cached_tokens: sum(u => u.inputTokenDetails.cacheReadTokens),
      output_tokens: sum(u => u.outputTokens),
    };
  }

  private say(text: string): void {
    const id = generateId();
    this.o.writer({ type: 'start-step' });
    this.o.writer({ type: 'text-start', id });
    this.o.writer({ type: 'text-delta', id, delta: text });
    this.o.writer({ type: 'text-end', id });
  }

  /** Calls a tool ourselves, visibly, exactly as if the model had. */
  private async call(toolName: string, input: Record<string, unknown>): Promise<Done> {
    const toolCallId = generateId();
    this.o.writer({ type: 'start-step' });
    this.o.writer({ type: 'tool-input-available', toolCallId, toolName, input, dynamic: true });
    const output = (await this.o.client.callTool({ name: toolName, arguments: input })) as ToolResult;
    this.o.writer({ type: 'tool-output-available', toolCallId, output, dynamic: true });
    return { toolName, input, output };
  }

  /** The user agreed. Code places the order; the model only puts the outcome into words. */
  async placeOrder(pending: Pending): Promise<void> {
    const placed = await this.call('place_order', { ...pending });
    const code = errorOf(placed.output)?.code;
    // Too late for that preview, so nothing was ordered: show what the cart is now.
    const again = code === 'CART_CHANGED' || code === 'CONFIRMATION_EXPIRED' ? [await this.call('preview_order', {})] : [];
    await this.conclude([placed, ...again]);
  }

  /** Lets the agent work on the request, then makes sure that a changed cart always ends in an up-to-date preview. */
  async think(): Promise<void> {
    const [versionBefore, { place_order: _withheld, ...mcpTools }, instructions] = await Promise.all([this.cartVersion(), this.o.client.tools(), this.instructions()]);
    const { steps, failed } = await this.stream(instructions, forModel(mcpTools as ToolSet));

    const results = steps.flatMap(s => s.toolResults);
    const shown = results.findLast(r => r.toolName === 'preview_order' && !(r.output as ToolResult).isError);
    const changed = (await this.cartVersion()) !== versionBefore && (await this.cartHasItems());
    const upToDate = shown && (await this.isCurrent(((shown.output as ToolResult).structuredContent as Preview).confirmation_id));
    if (failed) this.say(MODEL_DOWN);
    // A yes counts for whatever tool came last, so that has to be the current preview.
    if (changed && !(upToDate && results.at(-1) === shown)) await this.conclude([await this.call('preview_order', {})]);
    else if (!failed && !steps.at(-1)?.text.trim()) await this.conclude(shown ? [{ toolName: 'preview_order', input: {}, output: shown.output as ToolResult }] : []);
  }

  /** Has the model tell the user what the app itself has just done. */
  private async conclude(done: Done[]): Promise<void> {
    const events = done.map(d => `${d.toolName}: ${forReading(d.output)}`).join('\n');
    const { steps, failed } = await this.stream(await this.instructions(), undefined, [{
      role: 'user',
      content: `[From the app, not from the user] JUST DONE:\n${events || 'Nothing.'}\n\nNow tell the user in one to three sentences. You have no tools now.`,
    }]);
    // The cards in the chat already show the facts, so this only has to be true, not eloquent.
    if (failed || !steps.some(s => s.text.trim())) this.say(done.map(d => `${describeTool(d.toolName, d.input, d.output)}.`).join(' ') || MODEL_DOWN);
  }

  private instructions(): Promise<string> {
    return buildInstructions(this.o.db, this.o.user, { spoken: this.o.spoken, writesIn: this.o.reading?.writesIn, meaning: this.o.reading?.meaning, oneShare: this.o.reading?.oneShare });
  }

  private async stream(instructions: string, tools?: ToolSet, then: ModelMessage[] = []) {
    const steps: StepResult<ToolSet, any>[] = [];
    let failed = false;
    const result = streamText({
      model: this.o.model ?? genieModel(),
      ...GENIE_OPTIONS,
      instructions,
      messages: [...(await convertToModelMessages(trim(this.o.messages), { tools, ignoreIncompleteToolCalls: true })), ...then],
      tools,
      stopWhen: isStepCount(tools ? MAX_STEPS : 1),
      abortSignal: AbortSignal.timeout(TURN_TIMEOUT_MS),
      onError: ({ error }) => console.error(error),
      onStepEnd: step => void (steps.push(step), this.used.push(step.usage)),
    });
    for await (const chunk of toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false })) {
      if (chunk.type === 'error' || chunk.type === 'abort') failed = true;
      else this.o.writer(chunk);
    }
    this.failed ||= failed;
    return { steps, failed };
  }

  private async cartVersion(): Promise<number> {
    const [cart] = await this.o.db.query<{ version: number }>('select version from carts where user_id = $1', [this.o.user.id]);
    return cart.version;
  }

  private async cartHasItems(): Promise<boolean> {
    return (await this.o.db.query('select 1 from cart_items where user_id = $1 limit 1', [this.o.user.id])).length > 0;
  }

  /** False if the cart changed after the preview was made. */
  private async isCurrent(confirmationId: string): Promise<boolean> {
    const rows = await this.o.db.query(
      'select 1 from confirmations f join carts c on c.user_id = f.user_id and c.version = f.cart_version where f.id = $1', [confirmationId],
    );
    return rows.length > 0;
  }
}

/** Drops tool results from older turns, and place_order everywhere: a model that sees calls to it tries to make its own. */
function trim(messages: UIMessage[]): UIMessage[] {
  const keepFrom = messages.filter(m => m.role === 'assistant').slice(-TURNS_WITH_TOOLS);
  return messages
    .map(m => ({ ...m, parts: m.parts.filter(p => p.type !== 'dynamic-tool' || (keepFrom.includes(m) && p.toolName !== 'place_order')) }))
    .filter(m => m.parts.some(p => p.type === 'text' || p.type === 'dynamic-tool'));
}

/** What the model reads of a tool's result. The user's address is taken out: it has no use for it. */
function forReading({ isError, structuredContent, content }: ToolResult): string {
  return isError ? (content?.[0]?.text ?? 'The tool failed.') : JSON.stringify(structuredContent, (key, value) => (key === 'address' ? undefined : value));
}

/** The MCP tools, except that calls made together run one after another, so "remove this, add that" happens in that order. */
function forModel(tools: ToolSet): ToolSet {
  let queue: Promise<unknown> = Promise.resolve();
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, {
      ...tool,
      execute: (input: unknown, options: any) => {
        const run = queue.then(() => tool.execute!(input as never, options));
        queue = run.catch(() => {});
        return run;
      },
      toModelOutput: ({ output }: { output: unknown }) => ({ type: (output as ToolResult).isError ? 'error-text' : 'text', value: forReading(output as ToolResult) }),
    }]),
  ) as ToolSet;
}
