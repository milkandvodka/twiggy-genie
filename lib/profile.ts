import * as z from 'zod';
import { AppError } from './errors';
import { DIETS, type Eater } from './rules';

export interface Profile extends Eater {
  city: City;
  address: string;
  lat: number;
  lng: number;
  /** Usual spend per order in rupees, or null for no limit. */
  budget: number | null;
}

/** City centres: where an order is delivered until the user shares a more exact position. */
export const CITIES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const;
export type City = keyof typeof CITIES;

/** Half a degree is about 55 km: generous for one city, too small to reach another. */
const MAX_OFFSET = 0.5;
export const isIn = (city: City, at: { lat: number; lng: number }) =>
  Math.max(Math.abs(at.lat - CITIES[city].lat), Math.abs(at.lng - CITIES[city].lng)) <= MAX_OFFSET;

const BUDGET = 'Choose a budget between ₹1 and ₹1,00,000, or leave it empty.';

const profileSchema = z
  .object({
    diet: z.enum(DIETS),
    allergens: z.array(z.string().max(40)).max(30).default([]),
    city: z.enum(Object.keys(CITIES) as [City, ...City[]]),
    address: z.string().trim().max(200).optional(),
    budget: z.coerce.number(BUDGET).positive(BUDGET).max(100_000, BUDGET).transform(Math.round).nullish(),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
  })
  .superRefine((p, ctx) => {
    if ((p.lat == null) !== (p.lng == null)) ctx.addIssue({ code: 'custom', path: ['lat'], message: 'Send both lat and lng, or neither.' });
    if (p.lat != null && p.lng != null && p.city in CITIES && !isIn(p.city, { lat: p.lat, lng: p.lng })) {
      ctx.addIssue({ code: 'custom', path: ['lat'], message: `That location is outside ${p.city}.` });
    }
  });

/** Parses untrusted input with `schema`, turning failures into one readable INVALID_INPUT error. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  // Messages we wrote are whole sentences for people. The library's own need the field name to make sense.
  const message = result.error.issues.map(i => (i.path.length && !i.message.endsWith('.') ? `${i.path.join('.')}: ${i.message}` : i.message)).join(' ');
  throw new AppError('INVALID_INPUT', message);
}

/** Checks a profile that already uses our names. For anything a person wrote, use readProfile in understand.ts. */
export function parseProfile(input: unknown): Profile {
  const p = parse(profileSchema, input);
  return {
    diet: p.diet,
    allergens: p.allergens,
    city: p.city,
    address: p.address || `${p.city} city centre`,
    lat: p.lat ?? CITIES[p.city].lat,
    lng: p.lng ?? CITIES[p.city].lng,
    budget: p.budget ?? null,
  };
}
