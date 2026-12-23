'use client';
import { useState, type FormEvent } from 'react';
import { announceChange, api, useApi } from '@/lib/client';
import type { Menu, SearchResult } from '@/lib/schemas';
import { DishRow } from './DishRow';

const CUISINES = ['Biryani', 'Chinese', 'Desserts', 'Healthy', 'North Indian', 'Seafood', 'South Indian', 'Street Food'];

export function Browse() {
  const [query, setQuery] = useState('limit=20&dishes_per_restaurant=3');
  const { data, error } = useApi<SearchResult>(`/api/restaurants?${query}`);
  const [openId, setOpenId] = useState('');

  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const filled = [...new FormData(e.currentTarget)].filter(([, v]) => String(v).trim()) as [string, string][];
    setOpenId('');
    setQuery(new URLSearchParams([...filled, ['limit', '20'], ['dishes_per_restaurant', '3']]).toString());
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <h1 className="text-3xl">Browse {data?.city}</h1>
        <form onSubmit={search} className="mt-4 grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
          <div className="col-span-2"><label className="label" htmlFor="dish">Dish</label><input className="field" id="dish" name="dish" placeholder="Paneer biryani" /></div>
          <div className="col-span-2"><label className="label" htmlFor="cuisine">Cuisine</label>
            <select className="field" id="cuisine" name="cuisine"><option value="">Any</option>{CUISINES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div><label className="label" htmlFor="max_price">Up to ₹</label><input className="field" id="max_price" name="max_price" type="number" min={1} inputMode="numeric" /></div>
          <div><label className="label" htmlFor="max_eta_minutes">Within, min</label><input className="field" id="max_eta_minutes" name="max_eta_minutes" type="number" min={1} inputMode="numeric" /></div>
          <div><label className="label" htmlFor="min_rating">Rated at least</label>
            <select className="field" id="min_rating" name="min_rating"><option value="">Any</option><option>3.5</option><option>4</option><option>4.5</option></select></div>
          <div><label className="label" htmlFor="sort">First</label>
            <select className="field" id="sort" name="sort"><option value="rating">Best rated</option><option value="price">Cheapest</option><option value="eta">Fastest</option></select></div>
          <label className="col-span-2 flex min-h-11 items-center gap-2"><input type="checkbox" name="veg_only" value="true" className="size-5 accent-leaf" />Vegetarian only</label>
          <button className="btn-main col-span-2">Search</button>
        </form>

        {error && <p className="problem mt-6" role="alert">{error}</p>}
        {!data && !error && <p className="mt-6 text-ink-soft" role="status">Finding what’s open near you</p>}
        {data && (
          <p className="mt-6 text-ink-soft" role="status">
            {data.total_restaurants ? `${data.total_restaurants} open ${data.total_restaurants === 1 ? 'restaurant has' : 'restaurants have'} something for you.` : 'Nothing matches. Try a higher price or more time.'}
            {data.blocked_matches.count > 0 && ` ${data.blocked_matches.count} dishes are left out because of your diet or allergies.`}
          </p>
        )}
        <ul className="mt-2 divide-y divide-steel-line border-y border-steel-line">
          {data?.restaurants.map(r => (
            <li key={r.id} className="py-4">
              <h2 className="text-xl">{r.name}</h2>
              <p className="text-ink-soft">{r.cuisine}, rated {r.rating}, {r.travel_minutes} min away, open {r.open_hours}</p>
              {openId === r.id ? <FullMenu id={r.id} /> : <Dishes dishes={r.matching_dishes} />}
              <button className="btn-text" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? '' : r.id)}>
                {openId === r.id ? 'Close menu' : r.matching_dish_count > r.matching_dishes.length ? `Full menu, ${r.matching_dish_count} matches` : 'Full menu'}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function FullMenu({ id }: { id: string }) {
  const { data, error } = useApi<Menu>(`/api/restaurants/${id}/menu`);
  if (error) return <p className="problem my-2" role="alert">{error}</p>;
  return data ? <Dishes dishes={data.dishes} /> : <p className="py-2 text-ink-soft">Opening the menu</p>;
}

function Dishes({ dishes }: { dishes: (SearchResult['restaurants'][number]['matching_dishes'][number] & { blocked_because?: string[] })[] }) {
  const [problem, setProblem] = useState('');
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = (dish_id: string, replace_cart = false) => {
    setBusy(true);
    setProblem('');
    setElsewhere(null);
    return api('/api/cart', 'POST', { dish_id, replace_cart })
      .then(announceChange, e => (e.code === 'DIFFERENT_RESTAURANT' ? setElsewhere(dish_id) : setProblem(e.message)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <ul className="mt-1">{dishes.map(d => <DishRow key={d.id} dish={d} blocked={d.blocked_because} busy={busy} onAdd={() => add(d.id)} />)}</ul>
      {elsewhere && (
        <div className="my-2 rounded-lg bg-turmeric-soft p-3" role="alert">
          <p>Your cart is from another restaurant. One order comes from one place.</p>
          <button className="btn-text mr-5" onClick={() => add(elsewhere, true)}>Empty the cart and add this</button>
          <button className="btn-text" onClick={() => setElsewhere(null)}>Keep my cart</button>
        </div>
      )}
      {problem && <p className="problem my-2" role="alert">{problem}</p>}
    </>
  );
}
