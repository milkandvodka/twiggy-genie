'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { meter } from './useListening';

const KEY = 'twiggy-voice';

/** The opening sentence and the rest. The opening is short, so its sound is ready sooner, and the rest is made meanwhile. */
export function inTwo(text: string, language: string): string[] {
  const plain = text.replaceAll('**', '').split('\n').map(l => (l.startsWith('- ') ? l.slice(2) : l)).join(' ').trim();
  let opening = '';
  for (const { segment } of new Intl.Segmenter(language, { granularity: 'sentence' }).segment(plain)) {
    opening += segment;
    if (opening.trim().length >= 24) break;
  }
  return [opening.trim(), plain.slice(opening.length).trim()].filter(Boolean);
}

/** Reads replies aloud, but only for someone who has switched that on. */
export function useSpeaking() {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<'quiet' | 'preparing' | 'speaking'>('quiet');
  const [note, setNote] = useState('');
  const audio = useRef<{ context: AudioContext; out: GainNode; level: () => number } | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0);
  const loudness = useRef<() => number>(() => 0);
  useEffect(() => setOn(localStorage.getItem(KEY) === 'on'), []);

  /** Browsers only allow sound that follows a tap, so this has to be called from one. */
  const unlock = useCallback(() => {
    if (!audio.current) {
      const context = new AudioContext();
      const out = context.createGain();
      out.connect(context.destination);
      audio.current = { context, out, level: meter(context, out) };
    }
    void audio.current.context.resume();
  }, []);

  const hush = useCallback(() => {
    turn.current++; // a clip that is still loading must not start later
    playing.current?.stop();
    playing.current = null;
    window.speechSynthesis?.cancel();
    setState('quiet');
  }, []);
  useEffect(() => () => {
    hush();
    void audio.current?.context.close();
    audio.current = null;
  }, [hush]);

  const toggle = useCallback(() => {
    setNote('');
    setOn(was => {
      localStorage.setItem(KEY, was ? 'off' : 'on');
      return !was;
    });
    unlock();
    hush();
  }, [unlock, hush]);

  const say = useCallback(async (text: string, language: string) => {
    hush();
    setNote('');
    const mine = turn.current;
    const current = () => mine === turn.current;
    unlock();
    setState('preparing');
    const { context, out, level } = audio.current!;
    const clips = inTwo(text, language).map(async part => {
      const response = await fetch('/api/voice/speak', { method: 'POST', body: JSON.stringify({ text: part, language }) });
      if (!response.ok) throw new Error(String(response.status));
      return context.decodeAudioData(await response.arrayBuffer());
    });
    clips.forEach(c => c.catch(() => {})); // each one is waited for below
    let left = text;
    try {
      for (const [i, clip] of clips.entries()) {
        const buffer = await clip;
        if (!current()) return;
        const source = new AudioBufferSourceNode(context, { buffer });
        source.connect(out);
        playing.current = source;
        loudness.current = level;
        setState('speaking');
        source.start();
        await new Promise(r => (source.onended = r));
        if (!current()) return;
        left = inTwo(text, language).slice(i + 1).join(' ');
      }
      setState('quiet');
    } catch {
      // The day's limit or the credits are used up, or the service is down. The browser's own voice is plainer but free.
      if (!current()) return;
      const voices = window.speechSynthesis?.getVoices() ?? [];
      const voice = voices.find(v => v.lang === language) ?? voices.find(v => v.lang.startsWith(language.slice(0, 2)));
      if (!voice || !left) {
        setState('quiet');
        return setNote('Genie’s voice isn’t available right now. The reply is written above.');
      }
      setNote('Genie’s voice isn’t available right now, so your browser is reading this.');
      const words = Object.assign(new SpeechSynthesisUtterance(left), { lang: language, voice });
      words.onend = words.onerror = () => current() && setState('quiet');
      loudness.current = () => 0.35 + 0.35 * Math.sin(performance.now() / 70);
      setState('speaking');
      window.speechSynthesis.speak(words);
    }
  }, [hush, unlock]);

  return { on, toggle, state, note, say, hush, unlock, level: useCallback(() => loudness.current(), []) };
}
