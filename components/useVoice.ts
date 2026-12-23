'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceLanguage = 'en-IN' | 'hi-IN';

/** Speech in and out, using what the browser already has. Chrome, Edge and Safari can listen; others hide the button. */
export function useVoice(language: VoiceLanguage, onHeard: (text: string) => void) {
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState('');
  const recognition = useRef<any>(null);
  useEffect(() => {
    const w = window as any;
    setCanListen(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const toggle = useCallback(() => {
    if (recognition.current) return recognition.current.stop();
    window.speechSynthesis?.cancel(); // so it doesn't hear itself
    const w = window as any;
    const r = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    let text = '';
    r.lang = language;
    r.interimResults = true;
    r.onresult = (e: any) => {
      text = [...e.results].map((x: any) => x[0].transcript).join('');
      setHeard(text);
    };
    r.onerror = (e: any) => {
      if (e.error === 'not-allowed') setProblem('Allow the microphone for this site to talk to Genie.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setProblem('That couldn’t be heard. Try again, or type it.');
    };
    r.onend = () => {
      recognition.current = null;
      setListening(false);
      setHeard('');
      if (text.trim()) onHeard(text.trim());
    };
    recognition.current = r;
    setProblem('');
    setListening(true);
    r.start();
  }, [language, onHeard]);

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis) return;
    const words = new SpeechSynthesisUtterance(text.replace(/[*_#]|\p{Extended_Pictographic}/gu, '').replaceAll('₹', 'rupees ').replaceAll('×', ''));
    words.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : language;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(words);
  }, [language]);

  return { canListen, listening, heard, problem, toggle, speak };
}
