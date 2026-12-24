'use client';
import { baseName } from '@/lib/variants';
import { Chilli, Clock, Star } from './icons';

/** The square mark Indian law requires on food: a green dot for vegetarian, a brown triangle otherwise, and egg between. */
export function VegMark({ type }: { type: 'veg' | 'egg' | 'nonveg' }) {
  const color = { veg: '#0a7a3c', egg: '#b7791f', nonveg: '#8a2f17' }[type];
  const label = { veg: 'Vegetarian', egg: 'Contains egg', nonveg: 'Non-vegetarian' }[type];
  return (
    <svg viewBox="0 0 16 16" className="inline-block size-4 shrink-0" role="img" aria-label={label}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {type === 'veg' ? <circle cx="8" cy="8" r="3.6" fill={color} /> : <path d="M8 4 12.2 11.6H3.8Z" fill={color} />}
    </svg>
  );
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const plain = (allergen: string) => allergen.replaceAll('_', ' ');
/** A small picture and a few words, side by side. */
export const Fact = ({ icon: Icon, tone = 'text-ink-soft', children }: { icon: typeof Star; tone?: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5"><Icon className={`size-[1.05rem] shrink-0 ${tone}`} />{children}</span>
);
export const Rating = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-1 rounded-lg bg-leaf px-2 py-0.5 font-bold tabular-nums text-white"><span className="sr-only">Rated </span>{value.toFixed(1)}<Star className="size-3.5" /></span>
);
/** Spice as words, because colour alone doesn't say how hot. */
export const Spice = ({ from, to = from }: { from: number; to?: number }) => (
  <Fact icon={Chilli} tone={to >= 3 ? 'text-rani' : to ? 'text-marigold' : 'text-line'}>{spiceWord(from)}{to !== from && ` to ${spiceWord(to).toLowerCase()}`}</Fact>
);
export const Minutes = ({ children }: { children: React.ReactNode }) => <Fact icon={Clock}>{children} min</Fact>;
/** "10:00-23:00" as "10 am to 11 pm". */
export const openHours = (hours: string) => hours.split('-').map(t => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'am' : 'pm'}`;
}).join(' to ');

export const spiceWord = (level: number) => ['Not spicy', 'Mild', 'Medium', 'Spicy', 'Very spicy', 'Extremely spicy'][level] ?? '';

/** Our own picture of a dish. "Masala Dosa (Large)" looks like a Masala Dosa. */
export function DishImage({ name, className = '' }: { name: string; className?: string }) {
  const file = baseName(name).toLowerCase().replaceAll(' ', '-');
  return <img src={`/dishes/${file}.webp`} alt="" loading="lazy" draggable={false} className={`dish object-contain ${className}`} onError={e => (e.currentTarget.style.visibility = 'hidden')} />;
}
