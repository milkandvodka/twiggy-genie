'use client';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { announceChange, api, useApi } from '@/lib/client';
import type { Preview } from '@/lib/schemas';
import { awaitsYes, describeTool, textOf, answerOf } from '@/lib/trace';
import { rupees } from './marks';
import { Tracking } from './Tracking';
import { useVoice, type VoiceLanguage } from './useVoice';

const transport = new DefaultChatTransport({
  api: '/api/chat',
  // The server keeps the conversation, so only the new message travels.
  prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, text: textOf(messages.at(-1)?.parts ?? []) } }),
});

export function Chat({ name, history, canListen }: { name: string; history: UIMessage[]; canListen: boolean }) {
  const { messages, sendMessage, setMessages, status, error, clearError } = useChat({ messages: history, transport, onFinish: announceChange });
  const [draft, setDraft] = useState('');
  const [language, setLanguage] = useState<VoiceLanguage>('en-IN');
  const { data: ideas } = useApi<{ label: string; prompt: string }[]>('/api/suggestions');
  const spoken = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === 'submitted' || status === 'streaming';
  const last = messages.at(-1);

  const send = useCallback((text: string, how: { spoken?: boolean; confirmed?: boolean } = {}) => {
    if (!text.trim()) return;
    spoken.current = Boolean(how.spoken);
    clearError();
    void sendMessage({ text: text.trim() }, { body: how });
    setDraft('');
  }, [sendMessage, clearError]);

  const voice = useVoice(language, useCallback((text: string) => send(text, { spoken: true }), [send]));

  // The bill follows along as each tool finishes, not only at the end of the reply.
  const finishedTools = last?.parts.filter(p => p.type === 'dynamic-tool' && p.state === 'output-available').length ?? 0;
  useEffect(() => {
    if (finishedTools) announceChange();
  }, [finishedTools]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would take it for a cleanup function.
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, status]);

  // Someone who spoke gets a spoken answer.
  const { speak } = voice;
  useEffect(() => {
    if (status !== 'ready' || !spoken.current || last?.role !== 'assistant') return;
    spoken.current = false;
    void speak(answerOf(last), (last.metadata as { language?: string } | undefined)?.language ?? language);
  }, [status, last, speak, language]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    voice.hush();
    send(draft);
  };
  const startOver = () => api('/api/chat', 'DELETE').then(() => (clearError(), setMessages([])), () => {});

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
          {messages.length === 0 ? (
            <section className="pt-[8vh]">
              <h1 className="text-4xl sm:text-5xl">What do you feel like eating{name === 'Guest' ? '' : `, ${name}`}?</h1>
              <p className="mt-3 max-w-[52ch] text-ink-soft">Say it your way, in English, Hindi or Hinglish. Genie checks every dish against your diet and allergies, and orders only when you say yes.</p>
              <ul className="mt-6 flex flex-wrap gap-2">
                {ideas?.map(i => <li key={i.label}><button className="btn-quiet" onClick={() => send(i.prompt)}>{i.label}</button></li>)}
              </ul>
            </section>
          ) : (
            <div className="flex justify-end"><button className="btn-text" onClick={startOver} disabled={busy}>Start over</button></div>
          )}

          <ol className="space-y-5" aria-live="polite" aria-busy={busy}>
            {messages.map(m => <li key={m.id}><Message message={m} /></li>)}
            {status === 'submitted' && <li className="blink text-ink-soft">Genie is thinking</li>}
          </ol>
          {error && <p className="problem mt-4" role="alert">{readError(error)}</p>}
          {!busy && awaitsYes(last) && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-main" onClick={() => send('Yes, place it', { confirmed: true })}>Yes, place it</button>
              <button className="btn-quiet" onClick={() => send('No, not this')}>No, not this</button>
            </div>
          )}
          <div ref={end} className="h-2" />
        </div>
      </div>

      <form onSubmit={submit} className="border-t border-steel-line bg-white px-3 py-3 sm:px-6">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <label htmlFor="message" className="sr-only">Message to Genie</label>
          <input id="message" className="field" autoComplete="off" autoFocus maxLength={2000} value={draft}
            onChange={e => setDraft(e.target.value)} placeholder={{ idle: 'Something spicy under ₹300', listening: 'Listening', working: 'One moment' }[voice.state]} />
          {canListen && (
            <>
              <button type="button" className="btn-quiet shrink-0 px-3" onClick={() => setLanguage(language === 'en-IN' ? 'hi-IN' : 'en-IN')}
                aria-label={`Speaking ${language === 'en-IN' ? 'English' : 'Hindi'}. Switch`}>{language === 'en-IN' ? 'EN' : 'हिं'}</button>
              <button type="button" onClick={voice.toggle} disabled={busy || voice.state === 'working'} aria-pressed={voice.state === 'listening'} aria-label={voice.state === 'listening' ? 'Stop listening' : 'Speak'}
                className={`btn-quiet shrink-0 px-3 ${voice.state === 'listening' ? 'blink border-chilli text-chilli' : ''}`}>
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </button>
            </>
          )}
          <button className="btn-main shrink-0" disabled={busy || !draft.trim()}>Send</button>
        </div>
        <p className="sr-only" role="status">{{ idle: '', listening: 'Listening', working: 'Working out what you said' }[voice.state]}</p>
        {voice.problem && <p className="mx-auto mt-2 max-w-2xl text-chilli" role="alert">{voice.problem}</p>}
      </form>
    </>
  );
}

function readError(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return 'Genie couldn’t answer that. Nothing was ordered. Try again, or order from the cart.';
  }
}

function Message({ message }: { message: UIMessage }) {
  if (message.role === 'user') {
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-turmeric-soft px-4 py-2 [overflow-wrap:anywhere]">{textOf(message.parts)}</p>;
  }
  const lastTool = message.parts.findLastIndex(p => p.type === 'dynamic-tool');
  const lastPreview = message.parts.findLast(p => p.type === 'dynamic-tool' && p.toolName === 'preview_order');
  return (
    <div className="space-y-3">
      {message.parts.map((part, i) => {
        // Words before a tool only bridge the wait. Once it runs, its own line says what is happening.
        if (part.type === 'text') return i > lastTool ? <Rich key={i} text={part.text} /> : null;
        if (part.type !== 'dynamic-tool') return null;
        const output: any = part.state === 'output-available' ? part.output : part.state === 'output-error' ? { isError: true, content: [{ text: part.errorText }] } : undefined;
        return (
          <div key={i} className="space-y-3">
            <details className="group text-ink-soft">
              <summary className="flex w-fit items-baseline gap-2 text-[0.95rem] hover:text-ink">
                <span aria-hidden="true" className={`size-2 shrink-0 translate-y-[-1px] rounded-full ${!output ? 'blink bg-turmeric' : output.isError ? 'bg-chilli' : 'bg-leaf'}`} />
                <span>{describeTool(part.toolName, part.input, output)}</span>
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-white p-3 text-xs">{`${part.toolName} ${JSON.stringify(part.input, null, 2)}\n\n${JSON.stringify(output?.structuredContent ?? output?.content ?? 'Waiting', null, 2)}`}</pre>
            </details>
            {part === lastPreview && !output?.isError && output && <PreviewCard preview={output.structuredContent} />}
            {part.toolName === 'place_order' && output && !output.isError && <Tracking initial={output.structuredContent} />}
          </div>
        );
      })}
    </div>
  );
}

/** Exactly what a yes would order, from the server and not from the model's words. */
function PreviewCard({ preview: p }: { preview: Preview }) {
  return (
    <section aria-label="Order preview" className="max-w-md rounded-xl bg-white p-4 [overflow-wrap:anywhere]">
      <p className="font-semibold">{p.restaurant?.name}</p>
      <ul className="mt-2 space-y-1">
        {p.items.map(i => <li key={i.dish_id} className="flex justify-between gap-4"><span>{i.quantity} × {i.name}</span><span>{rupees(i.line_total)}</span></li>)}
      </ul>
      <p className="mt-2 flex justify-between gap-4 border-t border-steel-line pt-2 font-semibold"><span>Total</span><span>{rupees(p.total)}</span></p>
      <p className="mt-2 text-ink-soft">About {p.eta_minutes} minutes, to {p.address}</p>
      {p.warnings.map(w => <p key={w} className="mt-2 text-chilli">{w}</p>)}
    </section>
  );
}

/** Just the formatting Genie uses: paragraphs, "- " lists and **bold**. React escapes everything else. */
function Rich({ text }: { text: string }) {
  const bold = (s: string) => s.split('**').map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t));
  return (
    <div className="max-w-[65ch] space-y-2 [overflow-wrap:anywhere]">
      {text.split('\n\n').filter(b => b.trim()).map((block, i) => {
        const lines = block.trim().split('\n');
        return lines.every(l => l.startsWith('- '))
          ? <ul key={i} className="space-y-1 border-l-2 border-steel-line pl-3">{lines.map((l, j) => <li key={j}>{bold(l.slice(2))}</li>)}</ul>
          : <p key={i} className="whitespace-pre-wrap">{bold(block.trim())}</p>;
      })}
    </div>
  );
}
