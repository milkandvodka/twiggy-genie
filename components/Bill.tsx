'use client';
import { useEffect, useState } from 'react';
import { announceChange, api, useApi } from '@/lib/client';
import type { Cart, Order, Preview } from '@/lib/schemas';
import { rupees, VegMark } from './marks';
import { Tracking } from './Tracking';

/** The live cart, drawn as a restaurant bill. It works on its own, so ordering never depends on the chat. */
export function Bill() {
  const link = useApi<{ code: string } | null>('/api/group');
  // Friends change the cart from their own phones, so look more often while a link is open.
  const { data: cart, error, setData } = useApi<Cart>('/api/cart', link.data ? 4000 : 30_000);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [asking, setAsking] = useState(false);
  const [placed, setPlaced] = useState<Order | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  // A preview is for one exact cart. When the cart changes, it has to be reviewed again.
  const contents = cart?.items.map(i => `${i.dish_id}:${i.quantity}`).join();
  useEffect(() => {
    setPreview(null);
    setAsking(false);
  }, [contents]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    await action().catch(e => setProblem(e.message));
    setBusy(false);
  }
  const change = (dish_id: string, quantity: number) =>
    run(async () => (setData(await api('/api/cart', 'POST', { dish_id, quantity, mode: 'set' })), announceChange()));
  const clear = () => run(async () => (setData(await api('/api/cart', 'DELETE')), announceChange()));
  const review = () => run(async () => setPreview(await api('/api/orders/preview', 'POST')));

  const place = (acknowledge: string[]) => run(async () => {
    try {
      setPlaced(await api('/api/orders', 'POST', { confirmation_id: preview!.confirmation_id, acknowledge }));
      setPreview(null);
      announceChange();
    } catch (e: any) {
      if (e.code !== 'ACKNOWLEDGEMENT_REQUIRED') {
        setPreview(null);
        throw e;
      }
      setAsking(true);
    }
  });

  if (!cart) return <div className="bill min-h-60" aria-busy={!error}>{error && <p className="problem">{error}</p>}</div>;
  return (
    <div className="space-y-4">
      <section className="bill" aria-label="Your cart">
        <header className="flex items-start justify-between gap-3 pb-3">
          <div>
            <h2 className="text-2xl">{cart.restaurant?.name ?? 'Your cart'}</h2>
            {cart.restaurant && <p className="text-ink-soft">{cart.restaurant.cuisine}, arrives in about {cart.eta_minutes} min</p>}
          </div>
          {cart.items.length > 0 && <button className="btn-text -mt-2" onClick={clear} disabled={busy}>Empty</button>}
        </header>

        {cart.items.length === 0 ? (
          <p className="bill-rule pt-4 text-ink-soft">Nothing here yet. Tell Genie what you feel like, or browse the menus.</p>
        ) : (
          <>
            <ul className="bill-rule">
              {cart.items.map(i => (
                <li key={i.dish_id} className="grid grid-cols-[1fr_auto] gap-x-3 border-b border-steel py-2.5">
                  <div>
                    <span className="mr-1.5 align-[-2px]"><VegMark type={i.veg_type} /></span>{i.name}
                    {i.added_by.length > 0 && <p className="text-sm text-ink-soft">Added by {i.added_by.join(', ')}</p>}
                  </div>
                  <p className="text-right font-semibold tabular-nums">{rupees(i.line_total)}</p>
                  <div className="col-span-2 mt-1 flex items-center">
                    <button className="grid size-9 place-items-center rounded-md border border-steel-line text-lg hover:border-leaf" disabled={busy}
                      onClick={() => change(i.dish_id, i.quantity - 1)} aria-label={i.quantity === 1 ? `Remove ${i.name}` : `One less ${i.name}`}>−</button>
                    <span className="w-9 text-center tabular-nums">{i.quantity}</span>
                    <button className="grid size-9 place-items-center rounded-md border border-steel-line text-lg hover:border-leaf" disabled={busy}
                      onClick={() => change(i.dish_id, i.quantity + 1)} aria-label={`One more ${i.name}`}>+</button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="flex items-baseline justify-between py-3 font-display text-2xl font-bold">
              <span>Total</span><span className="tabular-nums">{rupees(cart.total)}</span>
            </p>
            {cart.warnings.map(w => <p key={w} className="mb-3 border-l-4 border-chilli pl-3 text-chilli">{w}</p>)}

            {!preview && <button className="btn-main w-full" onClick={review} disabled={busy}>Review order</button>}
            {preview && !asking && (
              <div className="bill-rule space-y-3 pt-3">
                <p>To <strong>{preview.address}</strong>, in about {preview.eta_minutes} minutes.</p>
                <button className="btn-main w-full" onClick={() => place(['over_budget'])} disabled={busy}>Place order, {rupees(preview.total)}</button>
              </div>
            )}
            {preview && asking && (
              <div className="bill-rule space-y-3 pt-3" role="alert">
                <p><strong>{rupees(preview.total)} is above ₹2,000.</strong> Do you want to place this order?</p>
                <div className="flex gap-2">
                  <button className="btn-main flex-1" onClick={() => place(['over_budget', 'high_value'])} disabled={busy}>Yes, place it</button>
                  <button className="btn-quiet" onClick={() => (setPreview(null), setAsking(false))}>Not now</button>
                </div>
              </div>
            )}
          </>
        )}
        {problem && <p className="problem mt-3" role="alert">{problem}</p>}
      </section>
      {placed && <Tracking key={placed.order_id} initial={placed} />}
      <GroupLink code={link.data?.code} onChange={link.reload} />
    </div>
  );
}

function GroupLink({ code, onChange }: { code?: string; onChange: () => void }) {
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (method: 'POST' | 'DELETE') => api('/api/group', method).then(onChange, e => setProblem(e.message));
  if (!code) {
    return (
      <div className="text-white">
        <button className="min-h-11 font-semibold underline underline-offset-4 hover:text-turmeric" onClick={() => set('POST')}>Order with friends</button>
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
    );
  }
  const url = `${location.origin}/g/${code}`;
  return (
    <div className="space-y-2 text-white">
      <label htmlFor="group-link" className="block font-semibold">Friends can add dishes with this link</label>
      <div className="flex gap-2">
        <input id="group-link" className="field min-w-0" readOnly value={url} onFocus={e => e.target.select()} />
        <button className="btn-main shrink-0" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setProblem('Select the link and copy it by hand.'))}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="text-white/85">Your diet and allergies still apply, and only you can place the order.</p>
      <button className="min-h-11 font-semibold underline underline-offset-4 hover:text-turmeric" onClick={() => set('DELETE')}>Stop sharing</button>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
