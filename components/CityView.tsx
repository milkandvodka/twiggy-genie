'use client';
import { useEffect, useRef, useState } from 'react';
import type { Order } from '@/lib/schemas';
import type { City } from './world/city';

/** The order on its way through a small city. The scooter is where the real order is. */
export function CityView({ order }: { order: Order }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(order);
  now.current = order;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let [gone, clean] = [false, () => {}];
    Promise.all([import('./world/city'), import('./world/stage')]).then(([world, { stage }]) => {
      if (gone) return;
      const city: City = new world.City();
      const follow = () => {
        const { status, timeline } = now.current;
        const at = (s: string) => Date.parse(timeline.find(t => t.status === s)!.at);
        city.step = status;
        city.share = Math.min(1, Math.max(0, (Date.now() - at('OUT_FOR_DELIVERY')) / (at('DELIVERED') - at('OUT_FOR_DELIVERY'))));
      };
      follow();
      const timer = setInterval(follow, 200);
      const stop = stage(canvas.current!, city, { shadow: 7 });
      clean = () => (clearInterval(timer), stop());
    }).catch(e => (console.warn('No 3D here, so the steps are shown without it.', e), setFailed(true)));
    return () => ((gone = true), clean());
  }, []);

  if (failed) return null;
  return <canvas ref={canvas} className="aspect-[2/1] w-full bg-gradient-to-b from-[#bfe6f2] to-[#eaf7f0]" aria-hidden="true" />;
}
