'use client';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { announceChange, api, useApi } from '@/lib/client';
import type { Preview } from '@/lib/schemas';
import { answerOf, awaitsYes, describeTool, textOf } from '@/lib/trace';
import { Composer } from './Composer';
import { loudness, tellGenie } from './genie-state';
import { Check, Cross, Muted, Shuffle, Spinner } from './icons';
import { DishImage, rupees } from './marks';
import { Tracking } from './Tracking';
import { useListening } from './useListening';
import { useSpeaking } from './useSpeaking';

const transport = new DefaultChatTransport({
  api: '/api/chat',
  // The server keeps the conversation, so only the new message travels.
  prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, text: textOf(messages.at(-1)?.parts ?? []) } }),
});

type Part = UIMessage['parts'][number];
type ToolPart = Extract<Part, { type: 'dynamic-tool' }>;
const toolsOf = (m?: UIMessage) => (m?.role === 'assistant' ? m.parts.filter((p): p is ToolPart => p.type === 'dynamic-tool') : []);
const resultOf = (part?: ToolPart): any => (part?.state === 'output-available' && !(part.output as any).isError ? (part.output as any).structuredContent : null);

export function Chat({ name, history, canListen }: { name: string; history: UIMessage[]; canListen: boolean }) {
  const { messages, sendMessage, setMessages, status, error, clearError } = useChat({ messages: history, transport, onFinish: announceChange });
  const [draft, setDraft] = useState('');
  const voice = useSpeaking();
  const before = useRef('');
  const listening = useListening(useCallback((heard: string) => setDraft([before.current, heard].filter(Boolean).join(' ')), []));
  const scroller = useRef<HTMLDivElement>(null);
  const busy = status === 'submitted' || status === 'streaming';
  const last = messages.at(-1);
  const tools = toolsOf(last);
  const talking = messages.length > 0;
  const waitsForYes = !busy && awaitsYes(last);
  const replies = useReplies(!busy && last?.role === 'assistant' ? last.id : null);

  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const { on, unlock, hush, say } = voice;
  const send = useCallback((text: string, how: { confirmed?: boolean } = {}) => {
    if (!text.trim()) return;
    hush();
    if (on) unlock();
    clearError();
    void sendMessage({ text: text.trim() }, { body: how });
    setDraft('');
  }, [sendMessage, clearError, hush, unlock, on]);

  const { stop } = listening;
  /** The only way a message leaves. Someone still talking gets their last words in first. */
  const submit = async () => {
    if (on) unlock(); // while this still counts as a tap
    await stop();
    send(latestDraft.current);
  };
  const talk = () => {
    hush();
    before.current = draft.trim();
    void listening.start();
  };
  const tap = async (text: string, how?: { confirmed?: boolean }) => {
    if (on) unlock();
    await stop();
    send(text, how);
  };

  // The bill follows along as each tool finishes, not only at the end of the reply.
  const finishedTools = tools.filter(p => p.state === 'output-available').length;
  useEffect(() => {
    if (finishedTools) announceChange();
  }, [finishedTools]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: talking ? scroller.current.scrollHeight : 0 });
  }, [talking, messages, status, replies, voice.note]);

  // A new reply is read aloud if the switch is on. The ones from before the page opened are not.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) return void (wasBusy.current = true);
    if (!wasBusy.current) return;
    wasBusy.current = false;
    if (on && status === 'ready' && last?.role === 'assistant') void say(answerOf(last), (last.metadata as { language?: string } | undefined)?.language ?? 'en-IN');
  }, [busy, status, on, last, say]);

  // Genie acts out what is going on.
  const placed = !busy && tools.some(p => p.toolName === 'place_order' && resultOf(p));
  const [cheering, setCheering] = useState(false);
  const justPlaced = useRef(messages.length);
  useEffect(() => {
    if (!placed || messages.length === justPlaced.current) return;
    justPlaced.current = messages.length;
    setCheering(true);
    const timer = setTimeout(() => setCheering(false), 6000);
    return () => clearTimeout(timer);
  }, [placed, messages.length]);
  const current = tools.at(-1);
  const offered = resultOf(tools.findLast(p => p.toolName === 'preview_order')) as Preview | null;
  const [mood, line] =
    listening.state === 'on' ? ['listening', 'I’m listening. Tap Send when you’re done'] as const
    : listening.state === 'starting' ? ['listening', 'Opening the microphone'] as const
    : listening.state === 'finishing' ? ['listening', 'Got it'] as const
    : busy ? ['thinking', current?.state === 'input-available' ? describeTool(current.toolName, current.input) : 'Let me think'] as const
    : cheering ? ['celebrating', 'Ordered! Watch it come'] as const
    : voice.state === 'speaking' ? ['speaking', 'Reading it to you'] as const
    : waitsForYes ? ['offering', 'Shall I order this?'] as const
    : ['idle', messages.length ? 'What next?' : 'Hungry? Tell me'] as const;
  const dish = offered?.items[0]?.name ?? '';
  useEffect(() => tellGenie({ mood, line, dish, talking }), [mood, line, dish, talking]);
  const { level: heardLevel } = listening;
  const { level: spokenLevel } = voice;
  useEffect(() => {
    loudness.now = mood === 'listening' ? heardLevel : spokenLevel;
  }, [mood, heardLevel, spokenLevel]);

  const startOver = () => (hush(), api('/api/chat', 'DELETE').then(() => (clearError(), setMessages([])), () => {}));
  const lastOrder = messages.flatMap(toolsOf).findLast(p => p.toolName === 'place_order' && resultOf(p));

  return (
    <>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto scroll-smooth">
        <div className="mx-auto max-w-3xl px-4 py-5 sm:px-8">
          {!talking && <Welcome name={name} onTap={tap} />}
          <ol className="space-y-5" aria-live="polite" aria-busy={busy}>
            {messages.map(m => <li key={m.id}><Message message={m} lastOrder={lastOrder} /></li>)}
            {status === 'submitted' && <li className="pop flex items-center gap-2 text-ink-soft"><Spinner className="size-5 text-rani" />Reading your message</li>}
          </ol>
          {error && <p className="problem mt-4" role="alert">{readError(error)}</p>}
          {waitsForYes && (
            <div className="pop mt-4 flex flex-wrap gap-3">
              <button className="btn-main px-8" onClick={() => tap('Yes, place it', { confirmed: true })}><Check />Yes, place it</button>
              <button className="btn-quiet" onClick={() => tap('No, not this')}>No, not this</button>
            </div>
          )}
          {voice.note && !busy && <p className="pop mt-4 flex w-fit items-center gap-2 rounded-2xl bg-marigold-soft px-4 py-2" role="status"><Muted className="size-5 shrink-0" />{voice.note}</p>}
          {talking && !busy && <Replies replies={replies} onTap={tap} />}
        </div>
      </div>
      {/* In a conversation the replies to tap take over. */}
      {!busy && (!talking || replies?.length === 0) && <Examples onTap={tap} />}
      <Composer draft={draft} onDraft={setDraft} busy={busy} onSend={submit} canListen={canListen} listening={listening} onTalk={talk} voice={voice} onNewChat={talking ? startOver : undefined} />
    </>
  );
}

/** What someone could say next, written for this exact reply. Null while it is being written. */
function useReplies(messageId: string | null): string[] | null {
  const [found, setFound] = useState<{ id: string; replies: string[] } | null>(null);
  useEffect(() => {
    if (!messageId) return;
    let current = true;
    api<string[]>('/api/suggestions/replies').catch(() => []).then(replies => current && setFound({ id: messageId, replies }));
    return () => void (current = false);
  }, [messageId]);
  return found && found.id === messageId ? found.replies : null;
}

function Replies({ replies, onTap }: { replies: string[] | null; onTap: (text: string) => void }) {
  if (replies?.length === 0) return null;
  return (
    <div className="mt-5">
      <p className="text-ink-soft">Tap to reply</p>
      <ul className="mt-1.5 flex flex-wrap gap-2" aria-busy={!replies}>
        {replies
          ? replies.map((r, i) => <li key={r} className="pop" style={{ '--i': i } as React.CSSProperties}><button className="min-h-12 rounded-full border-2 border-rani bg-white px-5 font-semibold text-rani-deep transition-colors hover:bg-rani hover:text-white" onClick={() => onTap(r)}>{r}</button></li>)
          : [9, 12, 8].map(w => <li key={w} className="waiting h-12 rounded-full" style={{ width: `${w}rem` }} />)}
      </ul>
    </div>
  );
}

/** For when the ideas can't be fetched, so that nobody faces an empty page. */
const ANYTIME = [
  { label: 'Spicy, under ₹300', prompt: 'Something spicy under ₹300', dish: 'Chilli Paneer' },
  { label: 'Quick and light', prompt: 'Something light that arrives in 30 minutes', dish: 'Idli Sambar' },
  { label: 'Something sweet', prompt: 'I want something sweet', dish: 'Gulab Jamun' },
];

/** A few requests to try, right above the message box. Different ones on every visit, and more behind the button. */
function Examples({ onTap }: { onTap: (text: string) => void }) {
  const { data, error } = useApi<string[]>('/api/suggestions/examples');
  const [shuffled, setShuffled] = useState<string[] | null>(null);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (!data && !error) return;
    const all = data?.length ? data : ANYTIME.map(a => a.prompt);
    // The same list again, after the cart changed, must not move what someone is about to tap.
    setShuffled(old => (old && old.length === all.length && old.every(o => all.includes(o)) ? old : all.map(text => ({ text, at: Math.random() })).sort((a, b) => a.at - b.at).map(a => a.text)));
  }, [data, error]);
  const shown = shuffled && Array.from({ length: Math.min(3, shuffled.length) }, (_, i) => shuffled[(page * 3 + i) % shuffled.length]);
  return (
    <div className="shrink-0 px-3 pt-2 sm:px-8">
      <div className="mx-auto flex max-w-3xl items-center gap-2">
        <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] [scrollbar-width:none]" aria-label="Things to try" aria-busy={!shown}>
          {shown
            ? shown.map((text, i) => <li key={text} className="pop shrink-0" style={{ '--i': i } as React.CSSProperties}><button className="min-h-11 whitespace-nowrap rounded-full border-2 border-rani bg-white px-4 font-semibold text-rani-deep transition-colors hover:bg-rani hover:text-white" onClick={() => onTap(text)}>{text}</button></li>)
            : [11, 13, 10].map(w => <li key={w} className="waiting h-11 shrink-0 rounded-full" style={{ width: `${w}rem` }} />)}
        </ul>
        {shuffled && shuffled.length > 3 && <button className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-rani-deep transition-colors hover:bg-rani-soft" onClick={() => setPage(page + 1)} aria-label="Show other things to try" title="Show others"><Shuffle className="size-5" /></button>}
      </div>
    </div>
  );
}

function Welcome({ name, onTap }: { name: string; onTap: (text: string) => void }) {
  const { data, error } = useApi<typeof ANYTIME>('/api/suggestions');
  const ideas = error || data?.length === 0 ? ANYTIME : data;
  return (
    <section className="pt-2 lg:pt-[4vh]">
      <h1 className="text-[clamp(2rem,4.6vw,3.6rem)]">What do you feel like eating{name === 'Guest' ? '' : `, ${name}`}?</h1>
      <p className="mt-2 max-w-[54ch] text-lg text-ink-soft">Tap an idea, type, or talk in any language. Genie orders only after you say yes.</p>
      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4" aria-busy={!ideas}>
        {ideas
          ? ideas.map((idea, i) => (
              <li key={idea.label} className="pop" style={{ '--i': i } as React.CSSProperties}>
                <button className="group flex h-full w-full flex-col items-center rounded-3xl bg-white px-3 pb-4 pt-2 text-center transition-colors hover:bg-marigold-soft" onClick={() => onTap(idea.prompt)}>
                  <DishImage name={idea.dish} className="h-24 w-full sm:h-28" />
                  <span className="font-display text-lg font-bold leading-tight">{idea.label}</span>
                </button>
              </li>
            ))
          : Array.from({ length: 6 }, (_, i) => <li key={i} className="waiting h-40 rounded-3xl" />)}
      </ul>
    </section>
  );
}

function readError(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return 'Genie couldn’t answer that. Nothing was ordered. Try again, or order from the cart.';
  }
}

function Message({ message, lastOrder }: { message: UIMessage; lastOrder?: ToolPart }) {
  if (message.role === 'user') {
    return <p className="say ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-md bg-rani px-5 py-2.5 text-lg text-white [--from:18px] [overflow-wrap:anywhere]">{textOf(message.parts)}</p>;
  }
  const lastTool = message.parts.findLastIndex(p => p.type === 'dynamic-tool');
  const tools = toolsOf(message);
  const preview = resultOf(tools.findLast(p => p.toolName === 'preview_order'));
  const placed = tools.findLast(p => p.toolName === 'place_order' && resultOf(p));
  return (
    <div className="space-y-3">
      {message.parts.map((part, i) => {
        // Words before a tool only bridge the wait. Once it runs, its own line says what is happening.
        if (part.type === 'text') return i > lastTool && part.text.trim() ? <Rich key={i} text={part.text} /> : null;
        if (part.type !== 'dynamic-tool') return null;
        const output: any = part.state === 'output-available' ? part.output : part.state === 'output-error' ? { isError: true, content: [{ text: part.errorText }] } : undefined;
        const Mark = !output ? Spinner : output.isError ? Cross : Check;
        return (
            <details key={i} className="say text-ink-soft">
              <summary className="flex w-fit max-w-full list-none items-start gap-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${!output ? 'text-rani' : output.isError ? 'bg-ink-soft text-white' : 'bg-leaf text-white'}`}><Mark className={output ? 'size-3.5' : 'size-5'} strokeWidth={output ? 4 : 2.6} /></span>
                <span className="underline decoration-line decoration-2 underline-offset-4">{describeTool(part.toolName, part.input, output)}</span>
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-2xl bg-white p-4 text-xs text-ink">{`${part.toolName} ${JSON.stringify(part.input, null, 2)}\n\n${JSON.stringify(output?.structuredContent ?? output?.content ?? 'Waiting', null, 2)}`}</pre>
            </details>
        );
      })}
      {preview && !placed && <PreviewCard preview={preview} />}
      {placed && <Tracking initial={resultOf(placed)} city={placed === lastOrder} />}
    </div>
  );
}

/** Exactly what a yes would order, from the server and not from the model's words. */
function PreviewCard({ preview: p }: { preview: Preview }) {
  return (
    <div className="unroll max-w-md">
      <section aria-label="Order preview" className="bill [overflow-wrap:anywhere]">
        <h2 className="text-2xl">{p.restaurant?.name}</h2>
        <p className="pb-2 text-ink-soft">About {p.eta_minutes} minutes, to {p.address}</p>
        <ul className="bill-rule">
          {p.items.map(i => (
            <li key={i.dish_id} className="group flex items-center gap-3 py-1">
              <DishImage name={i.name} className="size-20 shrink-0" />
              <span className="flex-1">{i.quantity} × {i.name}</span><strong className="tabular-nums">{rupees(i.line_total)}</strong>
            </li>
          ))}
        </ul>
        <p className="bill-rule flex justify-between gap-4 pt-3 font-display text-2xl font-bold"><span>Total</span><span className="tabular-nums">{rupees(p.total)}</span></p>
        {p.warnings.map(w => <p key={w} className="problem mt-3">{w}</p>)}
      </section>
    </div>
  );
}

/** Just the formatting Genie uses: paragraphs, "- " lists and **bold**. React escapes everything else. */
function Rich({ text }: { text: string }) {
  const bold = (s: string) => s.split('**').map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t));
  return (
    <div className="say w-fit max-w-[62ch] space-y-2 rounded-3xl rounded-tl-md bg-white px-5 py-3 text-lg [overflow-wrap:anywhere]">
      {text.split('\n\n').filter(b => b.trim()).map((block, i) => {
        const lines = block.trim().split('\n');
        return lines.every(l => l.startsWith('- '))
          ? <ul key={i} className="list-disc space-y-1 pl-5 marker:text-rani">{lines.map((l, j) => <li key={j}>{bold(l.slice(2))}</li>)}</ul>
          : <p key={i} className="whitespace-pre-wrap">{bold(block.trim())}</p>;
      })}
    </div>
  );
}
