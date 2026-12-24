'use client';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/client';
import type { Group } from '@/lib/group';
import { DishCard, Dishes } from './DishCard';
import { DishImage, rupees } from './marks';

/** What a friend sees after opening a group link. */
export function GroupTable({ code }: { code: string }) {
  const { data, error, setData } = useApi<Group>(`/api/group/${code}`, 4000);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(localStorage.getItem('twiggy-name') ?? ''), []);

  const add = (dish: Group['menu'][number]) => {
    if (!name.trim()) {
      document.getElementById('friend-name')?.focus();
      return setProblem('Tell us your name first, so your friend knows who added what.');
    }
    setBusy(true);
    setProblem('');
    localStorage.setItem('twiggy-name', name);
    void api<Group>(`/api/group/${code}`, 'POST', { dish_id: dish.id, name })
      .then(g => (setData(g), setAdded(`Added ${dish.name}.`)), e => setProblem(e.message))
      .finally(() => setBusy(false));
  };

  if (!data) return <main className="mx-auto max-w-2xl px-4 py-10">{error ? <p className="problem" role="alert">{error}</p> : <p className="text-ink-soft">Opening the group order</p>}</main>;
  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 lg:grid-cols-[1fr_22rem]">
      <div>
        <h1 className="text-4xl">{data.host} is ordering{data.restaurant && ` from ${data.restaurant.name}`}</h1>
        {data.restaurant ? (
          <>
            <p className="mt-2 text-ink-soft">Add what you’d like. {data.host} checks the cart and places the order.</p>
            <div className="mt-5 max-w-xs"><label className="label" htmlFor="friend-name">Your name</label>
              <input className="field" id="friend-name" value={name} maxLength={24} autoComplete="given-name" onChange={e => setName(e.target.value)} /></div>
            {problem && <p className="problem mt-3" role="alert">{problem}</p>}
            <p className="mt-3 min-h-6 font-semibold text-leaf" role="status">{added}</p>
            <Dishes>{data.menu.map(d => <DishCard key={d.id} dish={d} busy={busy} onAdd={() => add(d)} />)}</Dishes>
          </>
        ) : <p className="mt-2 text-ink-soft" role="status">No restaurant yet. The menu will appear here once {data.host} adds a first dish.</p>}
      </div>
      <aside>
        <section className="bill lg:sticky lg:top-6" aria-label="Group cart">
          <h2 className="pb-3 text-2xl">So far</h2>
          <ul className="bill-rule">
            {data.items.map(i => (
              <li key={i.dish_id} className="pop flex items-center gap-3 border-b border-pista py-1.5">
                <DishImage name={i.name} className="size-14" />
                <div className="flex-1">{i.quantity} × {i.name}{i.added_by.length > 0 && <p className="text-sm text-ink-soft">Added by {i.added_by.join(', ')}</p>}</div>
                <p className="font-semibold tabular-nums">{rupees(i.line_total)}</p>
              </li>
            ))}
          </ul>
          <p className="flex justify-between pt-3 font-display text-2xl font-bold"><span>Total</span><span className="tabular-nums">{rupees(data.total)}</span></p>
        </section>
      </aside>
    </main>
  );
}
