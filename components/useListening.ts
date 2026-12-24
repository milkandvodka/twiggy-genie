'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import type { Hearing } from '@/lib/voice';

const LONGEST_MS = 60_000;
const NO_WORDS_MS = 12_000;
const LAST_WORDS_MS = 2000;

const speech = () => import('microsoft-cognitiveservices-speech-sdk');
let pass: { hearing: Promise<Hearing>; until: number } | null = null;
/** A pass works for ten minutes, so it is kept for eight. */
function getPass(): Promise<Hearing> {
  if (!pass || Date.now() > pass.until) {
    const hearing = api<Hearing>('/api/voice/listen', 'POST');
    pass = { hearing, until: Date.now() + 8 * 60_000 };
    hearing.catch(() => (pass = null));
  }
  return pass.hearing;
}

/**
 * Turns speech into text while it is being spoken, in whichever language. `onWords` gets everything heard so far, again
 * and again. Nothing is ever sent from here: the words are the user's to read, correct and send.
 */
export function useListening(onWords: (heard: string) => void) {
  const [state, setState] = useState<'off' | 'starting' | 'on'>('off');
  const [problem, setProblem] = useState('');
  const session = useRef<{ stop: () => Promise<void> } | null>(null);
  const loudness = useRef<() => number>(() => 0);
  const heard = useRef(onWords);
  heard.current = onWords;

  const start = useCallback(async () => {
    if (session.current) return;
    setProblem('');
    setState('starting');
    let given: (() => Promise<void>) | null = null;
    let over = false;
    session.current = { stop: async () => ((over = true), await given?.()) };
    const finish = () => {
      session.current = null;
      loudness.current = () => 0;
      setState('off');
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setProblem('Allow the microphone for this site to talk to Genie.');
      return finish();
    }
    const release = () => stream.getTracks().forEach(t => t.stop());
    try {
      const [sdk, { token, region, languages, phrases }] = await Promise.all([speech(), getPass()]);
      if (over) return release(), finish();
      const config = sdk.SpeechConfig.fromAuthorizationToken(token, region);
      config.setModel('azure-transcribe-streaming');
      sdk.Recognizer.enableTelemetry(false);
      const recognizer = sdk.SpeechRecognizer.FromConfig(config, sdk.AutoDetectSourceLanguageConfig.fromLanguages([...languages]), sdk.AudioConfig.fromStreamInput(stream));
      sdk.PhraseListGrammar.fromRecognizer(recognizer).addPhrases(phrases);

      const done: string[] = [];
      const tell = (latest = '') => heard.current([...done, latest].filter(Boolean).join(' '));
      let anything = false;
      recognizer.recognizing = (_, e) => ((anything = true), tell(e.result.text));
      recognizer.recognized = (_, e) => e.result.text && (done.push(e.result.text), tell());
      recognizer.canceled = (_, e) => {
        if (e.reason !== sdk.CancellationReason.Error) return;
        console.error(e.errorDetails);
        pass = null;
        setProblem('Voice stopped working. You can still type.');
        void session.current?.stop();
      };

      const context = new AudioContext();
      loudness.current = meter(context, context.createMediaStreamSource(stream));
      const timers = [
        setTimeout(() => session.current?.stop(), LONGEST_MS),
        setTimeout(() => {
          if (anything) return;
          setProblem('I didn’t hear anything. Try again, or type it.');
          void session.current?.stop();
        }, NO_WORDS_MS),
      ];
      let ending: Promise<void> | null = null;
      given = () => (ending ??= (async () => {
        timers.forEach(clearTimeout);
        // The last words are often still on their way.
        await Promise.race([new Promise<void>(r => recognizer.stopContinuousRecognitionAsync(r, () => r())), new Promise(r => setTimeout(r, LAST_WORDS_MS))]);
        recognizer.close();
        release();
        void context.close();
        finish();
      })());
      await new Promise<void>((ready, failed) => recognizer.startContinuousRecognitionAsync(ready, failed));
      if (over) return given();
      setState('on');
    } catch (e) {
      console.error(e);
      setProblem((e as Error).message ?? 'Voice isn’t available right now. You can still type.');
      given ? await given() : (release(), finish());
    }
  }, []);

  /** Resolves once the last words are in. */
  const stop = useCallback(async () => session.current?.stop(), []);
  useEffect(() => {
    void speech(); // so that the first tap on the microphone starts at once
    return () => void session.current?.stop();
  }, []);

  return { state, problem, start, stop, level: useCallback(() => loudness.current(), []) };
}

/** How loud a sound is right now, from 0 to 1. */
export function meter(context: AudioContext, source: AudioNode): () => number {
  const analyser = context.createAnalyser();
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return () => {
    analyser.getFloatTimeDomainData(samples);
    return Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) * 7);
  };
}
