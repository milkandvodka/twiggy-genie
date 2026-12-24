'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';

export type VoiceLanguage = 'en-IN' | 'hi-IN';

const RECORDS_AS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const TICK_MS = 100;
const QUIET_MS = 1500; // a pause this long after speaking means they are done
const NO_SPEECH_MS = 7000;
const LONGEST_MS = 20_000;

/** Speech in and out. The browser records and plays; our server turns speech into text and back. */
export function useVoice(language: VoiceLanguage, onHeard: (text: string) => void) {
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle');
  const [problem, setProblem] = useState('');
  const finish = useRef<(() => void) | null>(null);
  // Made on the first tap of the microphone, because browsers only allow sound that follows a tap.
  const audio = useRef<AudioContext | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0);

  const hush = useCallback(() => {
    turn.current++; // a clip that is still loading must not start later
    playing.current?.stop();
    playing.current = null;
    window.speechSynthesis?.cancel();
  }, []);
  useEffect(() => () => {
    finish.current?.();
    hush();
    void audio.current?.close();
  }, [hush]);

  const listen = useCallback(async () => {
    hush(); // so it doesn't hear itself
    setProblem('');
    const context = (audio.current ??= new AudioContext());
    void context.resume();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setProblem('Allow the microphone for this site to talk to Genie.');
    }
    const recorder = new MediaRecorder(stream, { mimeType: RECORDS_AS.find(t => MediaRecorder.isTypeSupported(t)) });
    const pieces: Blob[] = [];
    const isSpeech = loudness(context, stream);
    let [time, quiet, spoke, tapped] = [0, 0, false, false];
    const timer = setInterval(() => {
      time += TICK_MS;
      if (isSpeech()) [spoke, quiet] = [true, 0];
      else quiet += TICK_MS;
      if ((spoke && quiet >= QUIET_MS) || (!spoke && time >= NO_SPEECH_MS) || time >= LONGEST_MS) recorder.stop();
    }, TICK_MS);
    recorder.ondataavailable = e => pieces.push(e.data);
    recorder.onstop = async () => {
      clearInterval(timer);
      finish.current = null;
      stream.getTracks().forEach(t => t.stop());
      const nothing = 'I didn’t hear anything. Try again, or type it.';
      if (!spoke && !tapped) return setState('idle'), setProblem(nothing);
      setState('working');
      try {
        const { text } = await api<{ text: string }>(`/api/voice/listen?language=${language}`, 'POST', new Blob(pieces, { type: recorder.mimeType }));
        if (text) onHeard(text);
        else setProblem(nothing);
      } catch (e) {
        setProblem((e as Error).message);
      } finally {
        setState('idle');
      }
    };
    finish.current = () => {
      tapped = true;
      if (recorder.state !== 'inactive') recorder.stop();
    };
    recorder.start();
    setState('listening');
  }, [language, onHeard, hush]);

  const speak = useCallback(async (text: string) => {
    hush();
    const mine = turn.current;
    try {
      const response = await fetch('/api/voice/speak', { method: 'POST', body: JSON.stringify({ text }) });
      if (!response.ok) throw new Error(String(response.status));
      const clip = await audio.current!.decodeAudioData(await response.arrayBuffer());
      if (mine !== turn.current) return;
      const source = new AudioBufferSourceNode(audio.current!, { buffer: clip });
      source.connect(audio.current!.destination);
      source.start();
      playing.current = source;
    } catch {
      // The day's limit is used up, or the service is down: the browser's own voice is plainer but always there.
      if (mine !== turn.current || !window.speechSynthesis) return;
      const words = new SpeechSynthesisUtterance(text.replace(/[*_#×]|\p{Extended_Pictographic}/gu, '').replaceAll('₹', 'rupees '));
      words.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
      window.speechSynthesis.speak(words);
    }
  }, [hush]);

  return { state, problem, toggle: () => (finish.current ? finish.current() : void listen()), speak, hush };
}

/** Returns a check for whether someone is speaking right now: clearly louder than the quietest moment so far. */
function loudness(context: AudioContext, stream: MediaStream): () => boolean {
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let floor = Infinity;
  return () => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
    if (level > 0) floor = Math.min(floor, level);
    return level > Math.max(0.01, floor * 3);
  };
}
