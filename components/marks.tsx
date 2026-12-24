'use client';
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
export const spiceWord = (level: number) => ['Not spicy', 'Mild', 'Medium', 'Spicy', 'Very spicy', 'Extremely spicy'][level] ?? '';

/** Our own picture of a dish. "Masala Dosa (Large)" looks like a Masala Dosa. */
export function DishImage({ name, className = '' }: { name: string; className?: string }) {
  const file = name.split(' (')[0].toLowerCase().replaceAll(' ', '-');
  return <img src={`/dishes/${file}.webp`} alt="" loading="lazy" draggable={false} className={`dish object-contain ${className}`} onError={e => (e.currentTarget.style.visibility = 'hidden')} />;
}
