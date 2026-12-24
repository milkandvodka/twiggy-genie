'use client';
import { useEffect, useRef } from 'react';
import { Mic, Muted, Send, Speaker, Spinner, Stop } from './icons';
import { getPass, type useListening } from './useListening';
import type { useSpeaking } from './useSpeaking';

interface Props {
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  busy: boolean;
  canListen: boolean;
  listening: ReturnType<typeof useListening>;
  onTalk: () => void;
  voice: ReturnType<typeof useSpeaking>;
  /** Missing while there is nothing to start over from. */
  onNewChat?: () => void;
}

/** Where a message is written, by hand or by voice. Spoken words land in the same box, and only Send sends them. */
export function Composer({ draft, onDraft, onSend, busy, canListen, listening, onTalk, voice, onNewChat }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const hearing = listening.state !== 'off';
  useEffect(() => {
    const b = box.current!;
    b.style.height = 'auto';
    b.style.height = `${Math.min(b.scrollHeight, 160)}px`;
    if (hearing) b.scrollTop = b.scrollHeight;
  }, [draft, hearing]);
  // After talking or tapping, the cursor goes to the box, so that Enter sends. Not on phones, where the keyboard would pop up.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current && matchMedia('(pointer: fine)').matches) {
      box.current!.focus({ preventScroll: true });
      box.current!.setSelectionRange(box.current!.value.length, box.current!.value.length);
    }
  }, [hearing]);
  useEffect(() => {
    if (opened.current && busy && matchMedia('(pointer: fine)').matches) box.current!.focus({ preventScroll: true });
    opened.current = true;
  }, [busy]);
  const ready = draft.trim() && !busy;

  return (
    <form onSubmit={e => (e.preventDefault(), ready && onSend())} className="shrink-0 px-3 pb-2 pt-2 sm:px-8 lg:pb-4">
      <div className="mx-auto max-w-3xl">
        <div className={`flex items-end gap-2 rounded-[1.9rem] border-2 bg-white p-1.5 transition-colors ${hearing ? 'border-rani' : 'border-line focus-within:border-rani'}`}>
          {canListen && (
            <button type="button" onPointerEnter={() => void getPass().catch(() => {})} onClick={hearing ? () => void listening.stop() : onTalk} disabled={busy || listening.state === 'finishing'}
              className={`flex h-12 shrink-0 items-center gap-2 rounded-full px-3.5 font-display text-lg font-bold transition-colors disabled:opacity-40 ${hearing ? 'bg-ink text-white' : 'bg-marigold text-ink hover:bg-marigold-soft'} ${listening.state === 'on' ? 'ripple' : ''}`}>
              {listening.state === 'on' ? <><Stop /><Bars level={listening.level} /><span className="sr-only sm:not-sr-only">Stop</span></>
                : hearing ? <><Spinner /><span className="sr-only sm:not-sr-only">{listening.state === 'starting' ? 'Starting' : 'Finishing'}</span></>
                : <><Mic /><span className="sr-only sm:not-sr-only">Talk</span></>}
            </button>
          )}
          <label htmlFor="message" className="sr-only">Message to Genie</label>
          <textarea ref={box} id="message" rows={1} autoComplete="off" maxLength={2000} value={draft} readOnly={hearing}
            className="min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-lg placeholder:text-ink-soft/80 focus:outline-none"
            onChange={e => onDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (ready) onSend();
            }}
            placeholder={hearing ? 'Your words appear here' : 'Type what you want to eat'} />
          <button className={`btn-main h-12 px-4 sm:px-5 ${ready ? '' : '!bg-line !text-ink-soft [--edge:0px]'}`} disabled={!ready}><span className="sr-only sm:not-sr-only">Send</span><Send /></button>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 px-2">
          <button type="button" role="switch" aria-checked={voice.on} onClick={voice.toggle} className="flex min-h-11 items-center gap-2 font-semibold text-ink-soft hover:text-ink">
            {voice.on ? <Speaker className="size-5" /> : <Muted className="size-5" />}Read replies aloud<span className="switch" />
          </button>
          {voice.state !== 'quiet' && (
            <button type="button" onClick={voice.hush} className="pop flex min-h-9 items-center gap-2 rounded-full bg-leaf px-3 font-semibold text-white">
              {voice.state === 'preparing' ? <><Spinner className="size-5" />Voice is coming</> : <><Bars level={voice.level} />Stop reading</>}
            </button>
          )}
          {hearing ? <p className="text-ink-soft max-sm:hidden">Nothing is sent until you press Send or Enter</p>
            : onNewChat && <button type="button" onClick={onNewChat} disabled={busy} className={`btn-text ${voice.state === 'quiet' ? '' : 'max-sm:hidden'}`}>New chat</button>}
        </div>
        {listening.problem && <p className="problem mb-2" role="alert">{listening.problem}</p>}
      </div>
    </form>
  );
}

/** Five bars that move with the sound. */
function Bars({ level }: { level: () => number }) {
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = (now: number) => {
      const loud = level();
      [...bars.current!.children].forEach((b, i) => ((b as HTMLElement).style.transform = `scaleY(${0.18 + loud * (0.55 + 0.45 * Math.sin(now / 90 + i * 1.7))})`));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return <span ref={bars} className="flex h-6 items-center gap-0.5" aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <span key={i} className="h-full w-1 rounded-full bg-current" />)}</span>;
}
