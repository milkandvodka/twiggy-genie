import { Plus } from './icons';
import { DishImage, plain, rupees, spiceWord, VegMark } from './marks';

interface Props {
  dish: { id: string; name: string; price: number; veg_type: 'veg' | 'egg' | 'nonveg'; spice_level: number; allergens: string[]; eta_minutes?: number };
  /** Why this user can't have it. */
  blocked?: string[];
  onAdd?: () => void;
  busy?: boolean;
}

export const Dishes = ({ children }: { children: React.ReactNode }) => <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{children}</ul>;

export function DishCard({ dish, blocked = [], onAdd, busy }: Props) {
  const facts = [spiceWord(dish.spice_level), dish.eta_minutes && `${dish.eta_minutes} min`].filter(Boolean).join(', ');
  const no = blocked.length > 0;
  return (
    <li className={`group card flex flex-col p-3 ${no ? 'opacity-75' : ''}`}>
      <DishImage name={dish.name} className={`h-24 w-full sm:h-28 ${no ? 'grayscale' : ''}`} />
      <p className="mt-1 font-semibold leading-tight"><span className="mr-1.5 align-[-2px]"><VegMark type={dish.veg_type} /></span>{dish.name}</p>
      <p className="mb-2 mt-0.5 text-[0.95rem] leading-snug text-ink-soft">
        {no ? `Not for you: ${blocked.join(', ')}` : <>{facts}{dish.allergens.length > 0 && <><br />Has {dish.allergens.map(plain).join(', ')}</>}</>}
      </p>
      <div className="mt-auto flex items-center justify-between gap-2">
        <span className="font-display text-xl font-extrabold tabular-nums">{rupees(dish.price)}</span>
        {!no && onAdd && <button className="flex min-h-11 items-center gap-1 rounded-full bg-rani-soft pl-3 pr-4 font-display font-bold text-rani-deep transition-colors hover:bg-rani hover:text-white disabled:opacity-50" onClick={onAdd} disabled={busy} aria-label={`Add ${dish.name}`}><Plus className="size-4" strokeWidth={3.4} />Add</button>}
      </div>
    </li>
  );
}
