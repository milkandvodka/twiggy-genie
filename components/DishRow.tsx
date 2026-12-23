import { plain, rupees, spiceWord, VegMark } from './marks';

interface Props {
  dish: { id: string; name: string; price: number; veg_type: 'veg' | 'egg' | 'nonveg'; spice_level: number; allergens: string[]; eta_minutes?: number };
  /** Why this user can't have it. */
  blocked?: string[];
  onAdd?: () => void;
  busy?: boolean;
}

export function DishRow({ dish, blocked = [], onAdd, busy }: Props) {
  const facts = [spiceWord(dish.spice_level), dish.eta_minutes && `${dish.eta_minutes} min`, dish.allergens.length && `contains ${dish.allergens.map(plain).join(', ')}`];
  return (
    <li className="flex items-center justify-between gap-4 py-2.5">
      <div className={blocked.length ? 'text-ink-soft' : ''}>
        <p><span className="mr-1.5 align-[-2px]"><VegMark type={dish.veg_type} /></span>{dish.name}</p>
        <p className="text-[0.95rem] text-ink-soft">{blocked.length ? `Not for you: ${blocked.join(', ')}` : facts.filter(Boolean).join(', ')}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="font-semibold tabular-nums">{rupees(dish.price)}</span>
        {!blocked.length && onAdd && <button className="btn-quiet px-4" onClick={onAdd} disabled={busy} aria-label={`Add ${dish.name}`}>Add</button>}
      </div>
    </li>
  );
}
