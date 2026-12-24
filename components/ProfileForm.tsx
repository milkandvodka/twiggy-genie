'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from '@/lib/auth';
import { announceChange, api } from '@/lib/client';
import { CITIES, isIn, type City } from '@/lib/profile';
import { ALLERGENS } from '@/lib/rules';
import { DishImage, plain } from './marks';

const DIETS = { veg: ['Vegetarian', 'Veg Thali'], jain: ['Jain', 'Rava Upma'], eggetarian: ['Veg and eggs', 'Egg Biryani'], nonveg: ['Everything', 'Butter Chicken'] };

export function readProfile(form: FormData) {
  const text = (key: string) => String(form.get(key) ?? '').trim();
  const others = text('other_allergens').split(',').map(a => a.trim()).filter(Boolean);
  return {
    name: text('name'),
    diet: text('diet'),
    city: text('city'),
    allergens: [...form.getAll('allergens').map(String), ...others],
    budget: text('budget') ? Number(text('budget')) : null,
    ...(text('address') && { address: text('address') }),
    ...(text('lat') && { lat: Number(text('lat')), lng: Number(text('lng')) }),
  };
}

export function ProfileFields({ user }: { user?: User }) {
  const known: readonly string[] = ALLERGENS;
  const [place, setPlace] = useState<{ lat: number; lng: number } | null>(null);
  const [city, setCity] = useState<City>(user?.city ?? 'Bengaluru');
  const [placeText, setPlaceText] = useState('');
  const here = place && isIn(city, place);
  const position = useRef<HTMLInputElement>(null);
  // Hidden fields don't announce that they changed, so the form is told.
  const told = useRef('');
  useEffect(() => {
    if (told.current === position.current!.value) return;
    told.current = position.current!.value;
    position.current!.dispatchEvent(new Event('input', { bubbles: true }));
  }, [here, place]);
  const other = place && !here && (Object.keys(CITIES) as City[]).find(c => isIn(c, place));
  const note = !place ? placeText
    : here ? 'Found you. Delivery times will use your location once you save.'
    : other ? `You seem to be in ${other}. Choose it as your city above to use your location.`
    : `You’re outside ${city} right now, so your location won’t be used. You can still save everything else.`;
  const locate = () => {
    setPlace(null);
    setPlaceText('Finding you…');
    navigator.geolocation.getCurrentPosition(
      p => setPlace({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setPlaceText('Your browser didn’t share your location. That’s fine, you can save without it.'),
    );
  };
  return (
    <>
      <div><label className="label" htmlFor="name">Name</label><input className="field" id="name" name="name" defaultValue={user?.name} autoComplete="name" required maxLength={60} /></div>
      <fieldset>
        <legend className="label">I eat</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.entries(DIETS).map(([value, [label, dish]]) => (
            <label key={value} className="group relative flex flex-col items-center rounded-3xl border-2 border-line bg-white px-2 pb-3 pt-1 text-center font-semibold leading-tight transition-colors has-checked:border-rani has-checked:bg-rani-soft has-focus-visible:outline-3 has-focus-visible:outline-ink">
              <input type="radio" name="diet" value={value} defaultChecked={value === (user?.diet ?? 'veg')} className="sr-only" />
              <DishImage name={dish} className="h-20 w-full" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">I’m allergic to</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map(a => (
            <label key={a} className="relative flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-line bg-white px-4 font-semibold transition-colors hover:border-rani has-checked:border-rani has-checked:bg-rani has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-ink">
              <input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} className="sr-only" />{plain(a)}
            </label>
          ))}
        </div>
        <label className="label mt-3" htmlFor="other_allergens">Anything else</label>
        <input className="field" id="other_allergens" name="other_allergens" defaultValue={user?.allergens.filter(a => !known.includes(a)).join(', ')} placeholder="mustard, celery" />
        <p className="mt-1 text-ink-soft">Restaurants don’t report these, so Genie will warn you that they can’t be checked.</p>
      </fieldset>
      <div>
        <label className="label" htmlFor="budget">Usual budget for an order, in ₹</label>
        <input className="field" id="budget" name="budget" type="number" min={1} max={100000} step={1} inputMode="numeric" defaultValue={user ? (user.budget ?? '') : 500} />
      </div>
      <div>
        <label className="label" htmlFor="city">City</label>
        <select className="field" id="city" name="city" defaultValue={city} onChange={e => setCity(e.target.value as City)}>{Object.keys(CITIES).map(c => <option key={c}>{c}</option>)}</select>
      </div>
      <div>
        <label className="label" htmlFor="address">Delivery address</label>
        <input className="field" id="address" name="address" defaultValue={user?.address} autoComplete="street-address" maxLength={200} placeholder="House, street, area" />
        <input ref={position} type="hidden" name="lat" value={here ? place.lat : ''} /><input type="hidden" name="lng" value={here ? place.lng : ''} />
        <button type="button" className="btn-text" onClick={locate}>Use my location for delivery times</button>
        {note && <p className="text-ink-soft" role="status">{note}</p>}
      </div>
    </>
  );
}

export function ProfileForm({ user }: { user: User }) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(user);
  const form = useRef<HTMLFormElement>(null);
  const original = useRef('');
  const [changed, setChanged] = useState(false);
  const filledIn = () => JSON.stringify(readProfile(new FormData(form.current!)));
  useEffect(() => {
    original.current = filledIn();
    setChanged(false);
  }, [saved]);
  function edited() {
    setChanged(filledIn() !== original.current);
    setMessage(null);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { address, ...changes } = readProfile(new FormData(e.currentTarget));
    // An untouched address belongs to the old city, so it isn't carried over to a new one.
    const moved = changes.city !== saved.city && address === saved.address;
    await api<User>('/api/profile', 'PUT', { ...changes, ...(address && !moved && { address }) }).then(
      u => (setSaved(u), announceChange(), setMessage({ ok: true, text: 'Saved.' })),
      err => setMessage({ ok: false, text: err.message }),
    );
  }
  return (
    <form key={JSON.stringify(saved)} ref={form} onInput={edited} onSubmit={submit} className="space-y-5">
      <ProfileFields user={saved} />
      {message && <p className={message.ok ? 'font-semibold text-leaf' : 'problem'} role="status">{message.text}</p>}
      {changed && <button className="btn-main">Save profile</button>}
    </form>
  );
}
