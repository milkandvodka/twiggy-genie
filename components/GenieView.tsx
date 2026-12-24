'use client';
import { useEffect, useRef, useState } from 'react';
import { loudness, useGenie } from './genie-state';
import type { Genie } from './world/genie';

/** Genie in 3D. A still picture stands in until it has loaded, and wherever 3D isn't available. */
export function GenieView({ className = '' }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const genie = useRef<Genie | null>(null);
  const [ready, setReady] = useState(false);
  const { mood, dish } = useGenie();

  useEffect(() => {
    let [gone, clean] = [false, () => {}];
    Promise.all([import('./world/genie'), import('./world/stage')]).then(([{ Genie }, { stage }]) => {
      if (gone) return;
      const actor = new Genie(['Masala Dosa', 'Hyderabadi Chicken Biryani', 'Gulab Jamun']);
      actor.level = () => loudness.now();
      const stop = stage(canvas.current!, actor);
      const look = (e: PointerEvent) => {
        const box = canvas.current!.getBoundingClientRect();
        actor.watch(((e.clientX - box.left - box.width / 2) / innerWidth) * 2, -((e.clientY - box.top - box.height / 2) / innerHeight) * 2);
      };
      window.addEventListener('pointermove', look);
      clean = () => (window.removeEventListener('pointermove', look), stop());
      genie.current = actor;
      setReady(true);
    }).catch(e => console.warn('No 3D here, so the picture stays.', e));
    return () => {
      gone = true;
      genie.current = null;
      clean();
    };
  }, []);

  useEffect(() => {
    if (!genie.current) return;
    genie.current.mood = mood;
    genie.current.hold(mood === 'offering' ? dish : '');
    if (mood === 'celebrating') genie.current.cheer();
  }, [mood, dish, ready]);

  return (
    <div className={`relative ${className}`} aria-hidden="true">
      <img src="/genie.webp" alt="" className={`absolute inset-0 size-full object-contain transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`} />
      <canvas ref={canvas} className={`absolute inset-0 size-full transition-opacity duration-500 ${ready ? '' : 'opacity-0'}`} />
    </div>
  );
}
