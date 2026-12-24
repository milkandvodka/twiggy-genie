'use client';
import type { PushAudioInputStream } from 'microsoft-cognitiveservices-speech-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { roman } from '@/lib/roman';
import type { Hearing } from '@/lib/voice';

const LONGEST_MS = 60_000;
const NO_WORDS_MS = 10_000;
const QUIET_MS = 3000;
const LAST_WORDS_MS = 4000;

const speech = () => import('microsoft-cognitiveservices-speech-sdk');
let pass: { hearing: Promise<Hearing>; until: number } | null = null;
/** A pass works for ten minutes, so it is kept for eight. Fetched as soon as a finger or pointer reaches the microphone. */
export function getPass(): Promise<Hearing> {
  if (!pass || Date.now() > pass.until) {
    const hearing = api<Hearing>('/api/voice/listen', 'POST');
    pass = { hearing, until: Date.now() + 8 * 60_000 };
    hearing.catch(() => (pass = null));
  }
  return pass.hearing;
}

/**
 * Turns speech into text while it is being spoken, in whichever language. Hindi is written the way people type it. `onWords` gets everything heard so far, again
 * and again. Nothing is ever sent from here: the words are the user's to read, correct and send.
 */
export function useListening(onWords: (heard: string) => void) {
  const [state, setState] = useState<'off' | 'starting' | 'on' | 'finishing'>('off');
  const [problem, setProblem] = useState('');
  const session = useRef<{ stop: () => Promise<void> } | null>(null);
  const loudness = useRef<() => number>(() => 0);
  const heard = useRef(onWords);
  heard.current = onWords;

  const start = useCallback(async () => {
    if (session.current) return;
    let stop = () => {};
    const stopped = new Promise<void>(r => (stop = r));
    let finish = () => {};
    const finished = new Promise<void>(r => (finish = r));
    session.current = { stop: () => (stop(), finished) };
    setProblem('');
    setState('starting');
    let [stream, context]: [MediaStream | null, AudioContext | null] = [null, null];
    const quit = (why: string, e?: unknown) => (e && console.error(e), setProblem(why), stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .catch(() => { throw new Error('Allow the microphone for this site to talk to Genie.'); });
      const sdk = await speech();
      context = new AudioContext();
      await context.audioWorklet.addModule('/microphone.js');
      // Sound is kept from the first moment, so nobody has to wait for the connection before talking.
      const sound = sdk.AudioInputStream.createPushStream();
      const microphone = new AudioWorkletNode(context, 'microphone');
      microphone.port.onmessage = e => sound.write(e.data);
      const source = context.createMediaStreamSource(stream);
      source.connect(microphone);
      loudness.current = meter(context, source);
      setState('on');

      const talk = untilQuiet(spoke => (spoke ? stop() : quit('I didn’t hear anything. Try again, or type it.')));
      const all = transcribe(sdk, sound, words => (talk.heard(), heard.current(roman(words))))
        .catch(e => ((pass = null), quit('Voice stopped working. You can still type.', e)));
      const longest = setTimeout(stop, LONGEST_MS);
      await stopped;
      clearTimeout(longest);
      talk.cancel();
      setState('finishing');
      stream.getTracks().forEach(t => t.stop());
      source.disconnect();
      sound.close();
      await Promise.race([all, new Promise(r => setTimeout(r, LAST_WORDS_MS))]); // the last words are often still on their way
    } catch (e) {
      quit((e as Error).message, e);
    }
    stream?.getTracks().forEach(t => t.stop());
    void context?.close();
    loudness.current = () => 0;
    session.current = null;
    setState('off');
    finish();
  }, []);

  /** Resolves once the last words are in. */
  const stop = useCallback(async () => session.current?.stop(), []);
  useEffect(() => {
    void speech(); // so that the first tap on the microphone starts at once
    return () => void session.current?.stop();
  }, []);

  return { state, problem, start, stop, level: useCallback(() => loudness.current(), []) };
}

/** Calls back once nobody is talking any more, and says whether anyone ever was. */
export function untilQuiet(done: (spoke: boolean) => void) {
  let timer = setTimeout(() => done(false), NO_WORDS_MS);
  return {
    heard() {
      clearTimeout(timer);
      timer = setTimeout(() => done(true), QUIET_MS);
    },
    cancel: () => clearTimeout(timer),
  };
}

/** Reports everything heard so far, again and again, and ends when the sound does. */
async function transcribe(sdk: Awaited<ReturnType<typeof speech>>, sound: PushAudioInputStream, tell: (words: string) => void): Promise<void> {
  const { token, region, languages, phrases } = await getPass();
  const config = sdk.SpeechConfig.fromAuthorizationToken(token, region);
  config.setModel('azure-transcribe-streaming');
  sdk.Recognizer.enableTelemetry(false);
  const recognizer = sdk.SpeechRecognizer.FromConfig(config, sdk.AutoDetectSourceLanguageConfig.fromLanguages([...languages]), sdk.AudioConfig.fromStreamInput(sound));
  sdk.PhraseListGrammar.fromRecognizer(recognizer).addPhrases(phrases);
  const done: string[] = [];
  recognizer.recognizing = (_, e) => tell([...done, e.result.text].join(' '));
  recognizer.recognized = (_, e) => {
    if (e.result.text) tell((done.push(e.result.text), done.join(' ')));
  };
  try {
    await new Promise<void>((over, failed) => {
      recognizer.canceled = (_, e) => (e.reason === sdk.CancellationReason.Error ? failed(new Error(e.errorDetails)) : over());
      recognizer.sessionStopped = () => over();
      recognizer.startContinuousRecognitionAsync(undefined, e => failed(new Error(e)));
    });
  } finally {
    recognizer.close();
  }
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
