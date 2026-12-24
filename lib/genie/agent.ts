/**
 * Genie: the chat agent. It works through the same MCP server as any other client, with one difference: the model is
 * never given place_order. When the user answers a preview with a plain yes, this file places the order itself.
 */
import { createMCPClient } from '@ai-sdk/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import {
  convertToModelMessages, createUIMessageStream, generateId, isStepCount, streamText, toUIMessageStream,
  type LanguageModel, type StepResult, type ToolSet, type UIMessage, type UIMessageChunk,
} from 'ai';
import * as z from 'zod';
import type { User } from '../auth';
import type { Db } from '../db';
import { AppError, type ErrorCode } from '../errors';
import { buildServer } from '../mcp';
import { parse } from '../profile';
import type { Acknowledgement, Order, Preview } from '../schemas';
import { conversationLanguage, isPlainYes, type Language } from './confirm';
import { loadHistory, recentUserTexts, saveMessage } from './history';
import { genieModel, GENIE_OPTIONS } from './model';
import { buildInstructions } from './prompt';
import { MODEL_DOWN, placedText, previewText, secondAskText, STALE } from './replies';
import { withStated } from './stated';

const MAX_STEPS = 10;
const TURN_TIMEOUT_MS = 90_000;
const PER_USER_DAILY = 150;
/** Older turns keep their words but lose their tool results, which are long and out of date. */
const TURNS_WITH_TOOLS = 2;

const messageText = z.string().trim().min(1, 'Type a message first').max(2000, 'Please keep it under 2,000 characters');

/** What an MCP tool call returns. */
interface ToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
}
interface ToolError {
  code: ErrorCode;
  message: string;
  order_id?: string;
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
  /** Tests pass a scripted model. */
  model?: LanguageModel;
}

/** Answers one message. The reply streams out, and is saved once it is complete. */
export async function chat({ db, user: saved, text: input, model }: ChatInput): Promise<ReadableStream<UIMessageChunk>> {
  const text = parse(messageText, input);
  await checkLimits(db, saved);
  const started = Date.now();
  const history = await loadHistory(db, saved.id);
  const message: UIMessage = { id: generateId(), role: 'user', parts: [{ type: 'text', text }] };
  await saveMessage(db, saved.id, message);
  const said = await recentUserTexts(db, saved.id);
  // Everything below, the tools included, works for this stricter user: "I'm allergic to soy" counts once it is said.
  const user = withStated(saved, said);
  const language = conversationLanguage(said);

  return createUIMessageStream({
    generateId,
    originalMessages: [message],
    onError: error => (console.error(error), 'Something went wrong. Nothing was ordered.'),
    onEnd: ({ responseMessage }) => saveMessage(db, user.id, responseMessage),
    execute: async ({ writer }) => {
      const handler = createMcpHandler(() => buildServer(db, user));
      const client = await createMCPClient({
        transport: { type: 'http', url: 'http://twiggy.internal/mcp', fetch: (url, init) => handler.fetch(new Request(url, init)) },
      });
      try {
        const turn = new Turn({ db, user, language, writer: c => writer.write(c), client, model });
        const pending = isPlainYes(text) ? pendingConfirmation(history.at(-1)) : null;
        const usage = pending ? await turn.placeOrder(pending) : await turn.think([...history, message]);
        writer.write({ type: 'message-metadata', messageMetadata: { ...usage, ms: Date.now() - started } });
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
 * What a yes would agree to: whatever the previous reply ended by showing. Anything said in between makes it null.
 * The preview shows the budget warning, so one yes covers that. Above ₹2,000 the order comes back with a second
 * question, and only a yes to that question covers it.
 */
function pendingConfirmation(last: UIMessage | undefined): Pending | null {
  const part = last?.role === 'assistant' ? last.parts.findLast(p => p.type === 'dynamic-tool') : undefined;
  if (part?.type !== 'dynamic-tool' || part.state !== 'output-available') return null;
  const result = part.output as ToolResult;
  if (part.toolName === 'preview_order' && !result.isError) {
    return { confirmation_id: (result.structuredContent as Preview).confirmation_id, acknowledge: ['over_budget'] };
  }
  if (part.toolName === 'place_order' && errorOf(result)?.code === 'ACKNOWLEDGEMENT_REQUIRED') {
    return { confirmation_id: (part.input as Pending).confirmation_id, acknowledge: ['over_budget', 'high_value'] };
  }
  return null;
}

type Client = Awaited<ReturnType<typeof createMCPClient>>;
interface Usage {
  model_calls: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
}

/** One reply in progress. */
class Turn {
  constructor(private readonly o: { db: Db; user: User; language: Language; writer: (chunk: UIMessageChunk) => void; client: Client; model?: LanguageModel }) {}

  private say(text: string): void {
    const id = generateId();
    this.o.writer({ type: 'start-step' });
    this.o.writer({ type: 'text-start', id });
    this.o.writer({ type: 'text-delta', id, delta: text });
    this.o.writer({ type: 'text-end', id });
  }

  /** Calls a tool ourselves, visibly, exactly as if the model had. */
  private async call(toolName: string, input: Record<string, unknown>): Promise<ToolResult> {
    const toolCallId = generateId();
    this.o.writer({ type: 'start-step' });
    this.o.writer({ type: 'tool-input-available', toolCallId, toolName, input, dynamic: true });
    const output = (await this.o.client.callTool({ name: toolName, arguments: input })) as ToolResult;
    this.o.writer({ type: 'tool-output-available', toolCallId, output, dynamic: true });
    return output;
  }

  /** The user said yes. No model is involved, so nothing can be misread or talked into. */
  async placeOrder(pending: Pending): Promise<Usage> {
    const result = await this.call('place_order', { ...pending });
    const error = errorOf(result);
    if (!error) {
      this.say(placedText(result.structuredContent as Order, this.o.language));
    } else if (error.code === 'ACKNOWLEDGEMENT_REQUIRED') {
      const [{ total }] = await this.o.db.query<{ total: number }>('select total from confirmations where id = $1', [pending.confirmation_id]);
      this.say(secondAskText(total, this.o.language));
    } else if (error.code === 'CONFIRMATION_USED') {
      this.say(`That order is already placed (${error.order_id}), so I haven’t ordered it again.`);
    } else if (STALE[error.code]) {
      this.say(STALE[error.code]!);
      await this.preview();
    } else {
      this.say(`Nothing was ordered. ${error.message}`);
    }
    return { model_calls: 0, input_tokens: 0, cached_tokens: 0, output_tokens: 0 };
  }

  private async preview(): Promise<void> {
    const result = await this.call('preview_order', {});
    const error = errorOf(result);
    this.say(error ? `This can’t be ordered as it is. ${error.message}` : previewText(result.structuredContent as Preview, this.o.language));
  }

  /** Lets the model work on the request, then makes sure that a changed cart always ends in an up-to-date preview. */
  async think(messages: UIMessage[]): Promise<Usage> {
    const { db, user, writer } = this.o;
    const versionBefore = await this.cartVersion();
    const { place_order: _withheld, ...mcpTools } = await this.o.client.tools();
    const tools = forModel(mcpTools as ToolSet);

    let steps: StepResult<ToolSet, any>[] = [];
    let failed = false;
    const result = streamText({
      model: this.o.model ?? genieModel(),
      ...GENIE_OPTIONS,
      instructions: await buildInstructions(db, user, this.o.language),
      messages: await convertToModelMessages(trim(messages), { tools, ignoreIncompleteToolCalls: true }),
      tools,
      // A lone, successful preview is the end of the turn: what follows is ours to say, and waiting for the model would only be slower.
      stopWhen: [isStepCount(MAX_STEPS), ({ steps }) => {
        const [only, ...others] = steps.at(-1)!.toolResults;
        return !others.length && only?.toolName === 'preview_order' && !(only.output as ToolResult).isError;
      }],
      abortSignal: AbortSignal.timeout(TURN_TIMEOUT_MS),
      onError: ({ error }) => console.error(error),
      onStepEnd: step => void (steps = [...steps, step]),
    });
    for await (const chunk of toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false })) {
      if (chunk.type === 'error' || chunk.type === 'abort') failed = true;
      else writer(chunk);
    }

    const shown = steps.flatMap(s => s.toolResults).findLast(r => r.toolName === 'preview_order' && !(r.output as ToolResult).isError);
    const preview = shown && ((shown.output as ToolResult).structuredContent as Preview);
    if (failed) this.say(MODEL_DOWN);
    if (preview && (await this.isCurrent(preview.confirmation_id))) {
      this.say(previewText(preview, this.o.language));
    } else if ((await this.cartVersion()) !== versionBefore && (await this.cartHasItems())) {
      await this.preview();
    } else if (!failed && !steps.some(s => s.text.trim())) {
      this.say('Sorry, I got stuck on that one. Could you put it another way?');
    }

    const sum = (pick: (s: StepResult<ToolSet, any>) => number | undefined) => steps.reduce((n, s) => n + (pick(s) ?? 0), 0);
    return {
      model_calls: steps.length,
      input_tokens: sum(s => s.usage.inputTokens),
      cached_tokens: sum(s => s.usage.inputTokenDetails.cacheReadTokens),
      output_tokens: sum(s => s.usage.outputTokens),
    };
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

/**
 * Two adjustments to the MCP tools. Calls made together run one after another, so "remove this, add that" happens in
 * that order. And the user's address is taken out of what the model reads: it has no use for it.
 */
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
      toModelOutput: ({ output }: { output: unknown }) => {
        const { isError, structuredContent, content } = output as ToolResult;
        return isError
          ? { type: 'error-text', value: content?.[0]?.text ?? 'The tool failed.' }
          : { type: 'text', value: JSON.stringify(structuredContent, (key, value) => (key === 'address' ? undefined : value)) };
      },
    }]),
  ) as ToolSet;
}
