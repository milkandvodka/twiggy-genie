'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useApi } from '@/lib/client';
import type { Cart } from '@/lib/schemas';
import { Bill } from './Bill';
import { Header } from './Header';
import { rupees } from './marks';

/** The two ordering screens: something to do on the left, the bill on the right. On a phone the bill opens over it. */
export function Workspace({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { data: cart } = useApi<Cart>('/api/cart');
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;

  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_25rem]">
        <main className="flex min-h-0 flex-col">
          {children}
          <button className="flex min-h-14 items-center justify-between bg-leaf px-5 font-semibold text-white lg:hidden" onClick={() => setOpen(true)} aria-expanded={open}>
            <span>View cart</span><span className="tabular-nums">{count ? `${count} for ${rupees(cart!.total)}` : 'Empty'}</span>
          </button>
        </main>
        <aside className={`${open ? 'fixed inset-0 z-20' : 'hidden'} overflow-y-auto bg-leaf-deep p-5 lg:static lg:block`}>
          <button className="mb-3 min-h-11 font-semibold text-white underline underline-offset-4 lg:hidden" onClick={() => setOpen(false)}>Back</button>
          <Bill />
        </aside>
      </div>
    </div>
  );
}
