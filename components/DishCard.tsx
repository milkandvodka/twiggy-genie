import { useId, useRef, useState } from 'react';
import { oneCardPerDish } from '@/lib/variants';
import { Cross, Plus } from './icons';
import { DishImage, Minutes, plain, Rating, rupees, Spice, VegMark } from './marks';

interface Dish {
  id: string; name: string; price: number; veg_type: 'veg' | 'egg' | 'nonveg'; spice_level: number; allergens: string[]; eta_minutes?: number; rating?: number;
  /** Why this user can't have it. The same for every version of a dish, because only size, price, spice and time differ. */
  blocked_because?: string[];
}
interface Props { onAdd: (id: string) => void; busy?: boolean }
type Card = ReturnType<typeof oneCardPerDish<Dish>>[number];

/** One card per dish. `limit` shows only the first few. */
export function Dishes({ dishes, limit, ...props }: Props & { dishes: Dish[]; limit?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {oneCardPerDish(dishes).slice(0, limit).map(card => <DishCard key={card.name} card={card} {...props} />)}
    </ul>
  );
}

function DishCard({ card: { name, pick, options }, onAdd, busy }: Props & { card: Card }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const dish = options[0];
  const blocked = dish.blocked_because ?? [];
  const no = blocked.length > 0;
  const several = options.length > 1;
  const spices = options.map(o => o.spice_level).sort();
  const fastest = Math.min(...options.map(o => o.eta_minutes ?? Infinity));
  const open = () => {
    sheet.current!.showModal();
    sheet.current!.querySelector<HTMLInputElement>('input:checked')?.focus();
  };
  const dearer = dish.price !== options.at(-1)!.price;
  return (
    <li className={`group card flex flex-col p-3 ${no ? 'opacity-75' : ''}`}>
      <DishImage name={name} className={`h-24 w-full sm:h-28 ${no ? 'grayscale' : ''}`} />
      <p className="mt-1 font-semibold leading-tight"><span className="mr-1.5 align-[-2px]"><VegMark type={dish.veg_type} /></span>{name}</p>
      <div className="mb-3 mt-1.5 flex flex-col gap-1 text-[0.95rem] leading-snug text-ink-soft">
        {no ? <p>Not for you: {blocked.join(', ')}</p> : (
          <>
            <Spice from={spices[0]} to={spices.at(-1)} />
            {Number.isFinite(fastest) && <Minutes>{several && 'From '}{fastest}</Minutes>}
            {dish.allergens.length > 0 && <p>Has {dish.allergens.map(plain).join(', ')}</p>}
          </>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <span className="font-display text-xl font-extrabold leading-tight tabular-nums">{dearer && <span className="block font-sans text-sm font-normal text-ink-soft">from</span>}{rupees(dish.price)}</span>
        {!no && (
          <span className="flex flex-col items-center">
            <button className="flex min-h-11 items-center gap-1 rounded-full bg-rani-soft pl-3 pr-4 font-display font-bold text-rani-deep transition-colors hover:bg-rani hover:text-white disabled:opacity-50"
              onClick={() => (several ? open() : onAdd(pick))} disabled={busy} aria-haspopup={several ? 'dialog' : undefined} aria-label={several ? `Add ${name}, ${options.length} options` : `Add ${name}`}><Plus className="size-4" strokeWidth={3.4} />Add</button>
            {several && <span className="mt-0.5 text-sm text-ink-soft" aria-hidden="true">{options.length} options</span>}
          </span>
        )}
      </div>
      {several && !no && <Options sheet={sheet} name={name} pick={pick} options={options} onAdd={onAdd} />}
    </li>
  );
}

/** Which version? The browser's own dialog, so Escape and the keyboard work. */
function Options({ sheet, name, pick, options, onAdd }: { sheet: React.RefObject<HTMLDialogElement | null>; onAdd: (id: string) => void } & Card) {
  const title = useId();
  const [chosen, setChosen] = useState(pick);
  // The list can change while the sheet is closed, for example after a new search.
  const choice = options.find(o => o.id === chosen) ?? options.find(o => o.id === pick)!;
  const close = () => sheet.current?.close();
  return (
    <dialog ref={sheet} aria-labelledby={title} onClick={e => e.target === e.currentTarget && close()}
      className="options m-auto w-full max-w-md overflow-hidden rounded-3xl bg-white p-0 text-ink max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none">
      <form className="flex max-h-[85dvh] flex-col" onSubmit={e => (e.preventDefault(), close(), onAdd(choice.id))}>
        <div className="flex items-center gap-4 bg-marigold px-5 py-3">
          <DishImage name={name} className="size-24 shrink-0" />
          <div className="flex-1"><h3 id={title} className="text-2xl">{name}</h3>{choice.allergens.length > 0 && <p className="mt-1">Has {choice.allergens.map(plain).join(', ')}</p>}</div>
          <button type="button" onClick={close} className="grid size-11 shrink-0 place-items-center self-start rounded-full bg-white/60 hover:bg-white" aria-label="Close"><Cross className="size-5" /></button>
        </div>
        <fieldset className="min-h-0 overflow-y-auto px-3 py-3">
          <legend className="sr-only">Choose one</legend>
          {options.map(o => (
            <label key={o.id} className="flex min-h-14 items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-pista has-checked:bg-rani-soft">
              <input type="radio" name="option" checked={o.id === choice.id} onChange={() => setChosen(o.id)} className="size-5 shrink-0 accent-rani" />
              <span className="flex-1"><strong className="block font-semibold leading-tight">{o.label}</strong><span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.95rem] text-ink-soft"><Spice from={o.spice_level} />{o.eta_minutes && <Minutes>{o.eta_minutes}</Minutes>}</span></span>
              {o.rating && <span className="text-sm"><Rating value={o.rating} /></span>}
              <strong className="font-display text-lg font-bold tabular-nums">{rupees(o.price)}</strong>
            </label>
          ))}
        </fieldset>
        <div className="border-t-2 border-dashed border-line p-4"><button className="btn-main w-full">Add for {rupees(choice.price)}</button></div>
      </form>
    </dialog>
  );
}
