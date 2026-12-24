'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { announceChange, api, useApi } from '@/lib/client';
import type { Menu, SearchResult } from '@/lib/schemas';
import { Dishes } from './DishCard';
import { tellGenie } from './genie-state';
import { Clock, Pot, Scooter, Search } from './icons';
import { DishImage, Fact, openHours, Rating } from './marks';

/** What each kitchen is best known by, for its picture. */
const CUISINES = [['', 'Everything', 'Veg Thali'], ['Biryani', 'Biryani', 'Hyderabadi Chicken Biryani'], ['South Indian', 'South Indian', 'Masala Dosa'], ['North Indian', 'North Indian', 'Dal Makhani'],
  ['Street Food', 'Street food', 'Pani Puri'], ['Chinese', 'Chinese', 'Veg Hakka Noodles'], ['Seafood', 'Seafood', 'Prawn Curry'], ['Healthy', 'Healthy', 'Quinoa Salad'], ['Desserts', 'Desserts', 'Gulab Jamun']];
const PRICES = [['', 'Any price'], ['200', 'Under ₹200'], ['300', 'Under ₹300'], ['500', 'Under ₹500']];
const TIMES = [['', 'Any time'], ['20', 'In 20 min'], ['30', 'In 30 min'], ['45', 'In 45 min']];
const RATINGS = [['', 'Any rating'], ['3.5', 'Rated 3.5+'], ['4', 'Rated 4+'], ['4.5', 'Rated 4.5+']];
const ORDERS = [['rating', 'Best rated'], ['price', 'Cheapest'], ['eta', 'Fastest']];
const ALWAYS = { limit: '20', dishes_per_restaurant: '25' }; // all of them, because several can share a card

export function Browse() {
  const [query, setQuery] = useState(new URLSearchParams(ALWAYS).toString());
  const { data, error, reload } = useApi<SearchResult>(`/api/restaurants?${query}`);
  const [openId, setOpenId] = useState('');
  useEffect(() => tellGenie({ mood: 'idle', line: 'Tap Add. I check every dish', talking: false }), []);

  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const filled = [...new FormData(e.currentTarget)].filter(([, v]) => String(v).trim()) as [string, string][];
    setOpenId('');
    setQuery(new URLSearchParams([...filled, ...Object.entries(ALWAYS)]).toString());
  }
  // Every choice applies at once. Only the words wait for Enter or the button.
  const changed = (e: FormEvent<HTMLFormElement>) => (e.target as HTMLInputElement).type !== 'search' && e.currentTarget.requestSubmit();
  const pick = (name: string, label: string, options: string[][]) => (
    <label className="min-w-0"><span className="sr-only">{label}</span>
      <select name={name} className="min-h-11 w-full rounded-full border-2 border-line bg-white px-3 font-semibold hover:border-rani">{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </label>
  );

  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8">
        <h1 className="text-[clamp(2rem,4vw,3.2rem)]">What’s cooking in {data?.city ?? 'your city'}</h1>
        <form onSubmit={search} onChange={changed} className="mt-4 space-y-3">
          <div className="flex gap-2">
            <label htmlFor="dish" className="sr-only">Dish</label>
            <input className="field rounded-full" id="dish" name="dish" type="search" placeholder="Search a dish, like paneer biryani" />
            <button className="btn-main shrink-0 px-5"><Search /><span className="max-sm:sr-only">Search</span></button>
          </div>
          <fieldset className="relative -mx-4 min-w-0 overflow-x-auto px-4 sm:-mx-8 sm:px-8">
            <legend className="sr-only">Cuisine</legend>
            <div className="flex w-max gap-2 pb-1">
              {CUISINES.map(([value, label, dish]) => (
                <label key={label} className="group relative flex w-28 flex-col items-center rounded-3xl border-2 border-transparent bg-white px-1 pb-2 pt-1 text-center font-semibold leading-tight transition-colors has-checked:border-rani has-checked:bg-rani-soft has-focus-visible:outline-3 has-focus-visible:outline-ink">
                  <input type="radio" name="cuisine" value={value} defaultChecked={!value} className="sr-only" />
                  <DishImage name={dish} className="h-16 w-full" />{label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {pick('max_price', 'Price', PRICES)}{pick('max_eta_minutes', 'Delivery time', TIMES)}{pick('min_rating', 'Rating', RATINGS)}{pick('sort', 'Order', ORDERS)}
            <label className="flex min-h-11 items-center justify-center gap-2 rounded-full border-2 border-line bg-white px-3 font-semibold hover:border-rani has-checked:border-leaf has-checked:bg-leaf-soft max-md:col-span-2"><input type="checkbox" name="veg_only" value="true" className="size-5 accent-leaf" />Veg only</label>
          </div>
        </form>

        {error && <Failed error={error} onRetry={reload} />}
        <p className="mt-5 min-h-7 text-ink-soft" role="status">
          {data && (data.total_restaurants ? `${data.total_restaurants} open ${data.total_restaurants === 1 ? 'restaurant has' : 'restaurants have'} something for you.` : 'Nothing matches. Try a higher price or more time.')}
          {data && data.blocked_matches.count > 0 && ' Dishes that don’t suit your diet or allergies are left out.'}
        </p>
        <ul className="mt-3 space-y-9" aria-busy={!data && !error}>
          {!data && !error && [1, 2].map(n => <li key={n} className="waiting h-72 rounded-3xl" />)}
          {data?.restaurants.map(r => (
            <li key={r.id}>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4">
                <div>
                  <h2 className="text-2xl">{r.name}</h2>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-soft">
                    <Rating value={r.rating} /><Fact icon={Pot}>{r.cuisine}</Fact><Fact icon={Scooter}>{r.travel_minutes} min away</Fact><Fact icon={Clock}>{openHours(r.open_hours)}</Fact>
                  </p>
                </div>
                <button className="btn-text" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? '' : r.id)}>
                  {openId === r.id ? 'Show less' : 'Full menu'}
                </button>
              </div>
              {openId === r.id ? <FullMenu id={r.id} /> : <Choices dishes={r.matching_dishes} limit={4} />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Failed({ error, onRetry }: { error: string; onRetry: () => void }) {
  return <div className="my-4"><p className="problem" role="alert">{error}</p><button className="btn-quiet mt-3" onClick={onRetry}>Try again</button></div>;
}

function FullMenu({ id }: { id: string }) {
  const { data, error, reload } = useApi<Menu>(`/api/restaurants/${id}/menu`);
  if (error) return <Failed error={error} onRetry={reload} />;
  return data ? <Choices dishes={data.dishes} /> : <div className="waiting h-64 rounded-3xl" aria-busy="true" />;
}

function Choices({ dishes, limit }: { limit?: number; dishes: (SearchResult['restaurants'][number]['matching_dishes'][number] & { blocked_because?: string[] })[] }) {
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
      <Dishes dishes={dishes} limit={limit} busy={busy} onAdd={add} />
      {elsewhere && (
        <div className="pop my-3 rounded-3xl bg-marigold-soft p-4" role="alert">
          <p>Your cart is from another restaurant. One order comes from one place.</p>
          <button className="btn-text mr-5" onClick={() => add(elsewhere, true)}>Empty the cart and add this</button>
          <button className="btn-text" onClick={() => setElsewhere(null)}>Keep my cart</button>
        </div>
      )}
      {problem && <p className="problem my-2" role="alert">{problem}</p>}
    </>
  );
}
