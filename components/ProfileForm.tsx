'use client';
import { useState, type FormEvent } from 'react';
import type { User } from '@/lib/auth';
import { announceChange, api } from '@/lib/client';
import { CITIES } from '@/lib/profile';
import { ALLERGENS } from '@/lib/rules';
import { plain } from './marks';

const DIETS = { veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Vegetarian, with eggs', nonveg: 'Everything' };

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
  const [placeText, setPlaceText] = useState('');
  const locate = () => {
    setPlaceText('Finding you');
    navigator.geolocation.getCurrentPosition(
      p => (setPlace({ lat: p.coords.latitude, lng: p.coords.longitude }), setPlaceText('Found. Delivery times will use this once you save.')),
      () => setPlaceText('Your location isn’t available. Delivery times will be from the city centre.'),
    );
  };
  return (
    <>
      <div><label className="label" htmlFor="name">Name</label><input className="field" id="name" name="name" defaultValue={user?.name} autoComplete="name" required maxLength={60} /></div>
      <div>
        <label className="label" htmlFor="diet">I eat</label>
        <select className="field" id="diet" name="diet" defaultValue={user?.diet ?? 'veg'}>
          {Object.entries(DIETS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="label">I’m allergic to</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map(a => (
            <label key={a} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-steel-line bg-white px-3 has-checked:border-leaf has-checked:bg-leaf has-checked:text-white">
              <input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} className="accent-turmeric" />{plain(a)}
            </label>
          ))}
        </div>
        <label className="label mt-3" htmlFor="other_allergens">Anything else</label>
        <input className="field" id="other_allergens" name="other_allergens" defaultValue={user?.allergens.filter(a => !known.includes(a)).join(', ')} placeholder="mustard, celery" />
        <p className="mt-1 text-ink-soft">Restaurants don’t report these, so Genie will warn you that they can’t be checked.</p>
      </fieldset>
      <div>
        <label className="label" htmlFor="budget">Usual budget for an order, in ₹</label>
        <input className="field" id="budget" name="budget" type="number" min={1} step={1} inputMode="numeric" defaultValue={user ? (user.budget ?? '') : 500} />
      </div>
      <div>
        <label className="label" htmlFor="city">City</label>
        <select className="field" id="city" name="city" defaultValue={user?.city ?? 'Bengaluru'}>{Object.keys(CITIES).map(c => <option key={c}>{c}</option>)}</select>
      </div>
      <div>
        <label className="label" htmlFor="address">Delivery address</label>
        <input className="field" id="address" name="address" defaultValue={user?.address} autoComplete="street-address" maxLength={200} placeholder="House, street, area" />
        <input type="hidden" name="lat" value={place?.lat ?? ''} /><input type="hidden" name="lng" value={place?.lng ?? ''} />
        <button type="button" className="btn-text" onClick={locate}>Use my location for delivery times</button>
        {placeText && <p className="text-ink-soft" role="status">{placeText}</p>}
      </div>
    </>
  );
}

export function ProfileForm({ user }: { user: User }) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(user);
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
    <form key={JSON.stringify(saved)} onSubmit={submit} className="space-y-5">
      <ProfileFields user={saved} />
      {message && <p className={message.ok ? 'font-semibold text-leaf' : 'problem'} role="status">{message.text}</p>}
      <button className="btn-main">Save profile</button>
    </form>
  );
}
