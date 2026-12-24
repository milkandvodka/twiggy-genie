'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Bill } from './Bill';
import { useGenie } from './genie-state';
import { GenieView } from './GenieView';
import { BottomNav, Header } from './Header';
import { Cross } from './icons';

/** The two ordering screens. Genie and the bill stand on the left; on a phone Genie is on top and the bill slides up. */
export function Workspace({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { line, mood, talking } = useGenie();
  const chat = usePathname() === '/';
  useEffect(() => setOpen(new URLSearchParams(location.search).has('cart')), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-marigold">
      <Header />
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[25rem_1fr]">
        <aside className="flex min-h-0 shrink-0 flex-col lg:px-5 lg:pb-5">
          <div className={`relative flex shrink-0 items-center transition-[height] duration-500 lg:h-auto lg:min-h-56 lg:flex-1 lg:shrink lg:flex-col ${chat ? (talking ? 'h-24 px-3' : 'h-[27dvh] flex-col') : 'hidden lg:flex'}`}>
            <GenieView className={`shrink-0 lg:h-auto lg:min-h-0 lg:w-full lg:flex-1 ${talking ? 'h-full w-28' : 'min-h-0 w-full flex-1'}`} />
            <p key={line} role="status" className={`pop relative z-10 w-fit max-w-full rounded-3xl px-4 py-1.5 text-center font-display text-lg font-bold leading-tight lg:mb-4 ${talking ? '' : 'mb-3'} ${mood === 'listening' ? 'bg-rani text-white' : 'bg-white'}`}>{line}</p>
          </div>
          <div className={`${open ? 'sheet fixed inset-x-0 bottom-0 top-10 z-30 rounded-t-[2rem] bg-marigold p-4 pb-24' : 'hidden'} overflow-y-auto lg:relative lg:inset-auto lg:z-0 lg:block lg:max-h-[62%] lg:shrink-0 lg:animate-none lg:rounded-none lg:p-0`}>
            <div className="mb-3 flex justify-end lg:hidden"><button className="btn-quiet px-4" onClick={() => setOpen(false)}><Cross className="size-5" />Close</button></div>
            <Bill />
          </div>
        </aside>
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[2rem] bg-pista lg:rounded-tl-[2.5rem] lg:rounded-tr-none">{children}</main>
      </div>
      <BottomNav onCart={() => setOpen(o => !o)} cartOpen={open} />
    </div>
  );
}
