import * as z from 'zod';
import { AppError } from './errors';
import { DIETS, normalizeAllergens, type Eater } from './rules';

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

const CITY_ALIASES: Record<string, City> = { bangalore: 'Bengaluru', bombay: 'Mumbai', 'new delhi': 'Delhi', madras: 'Chennai' };
const DIET_ALIASES: Record<string, string> = { vegetarian: 'veg', nonvegetarian: 'nonveg', eggitarian: 'eggetarian' };

function toCity(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return CITY_ALIASES[key] ?? Object.keys(CITIES).find(c => c.toLowerCase() === key) ?? value;
}

function toDiet(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const key = value.toLowerCase().replace(/[^a-z]/g, '');
  return DIET_ALIASES[key] ?? key;
}

/** Half a degree is about 55 km: generous for one city, too small to reach another. */
const MAX_OFFSET = 0.5;

const profileSchema = z
  .object({
    diet: z.preprocess(toDiet, z.enum(DIETS)),
    allergens: z.array(z.string().max(40)).max(30).default([]),
    city: z.preprocess(toCity, z.enum(Object.keys(CITIES) as [City, ...City[]])),
    address: z.string().trim().max(200).optional(),
    budget: z.coerce.number().positive().max(100_000).transform(Math.round).nullish(),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
  })
  .superRefine((p, ctx) => {
    if ((p.lat == null) !== (p.lng == null)) ctx.addIssue({ code: 'custom', path: ['lat'], message: 'Send both lat and lng, or neither' });
    const centre = CITIES[p.city];
    if (p.lat != null && p.lng != null && centre && Math.max(Math.abs(p.lat - centre.lat), Math.abs(p.lng - centre.lng)) > MAX_OFFSET) {
      ctx.addIssue({ code: 'custom', path: ['lat'], message: `That position is not in ${p.city}` });
    }
  });

/** Parses untrusted input with `schema`, turning failures into one readable INVALID_INPUT error. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const message = result.error.issues.map(i => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)).join('; ');
  throw new AppError('INVALID_INPUT', message);
}

export function parseProfile(input: unknown): Profile {
  const p = parse(profileSchema, input);
  return {
    diet: p.diet,
    allergens: normalizeAllergens(p.allergens),
    city: p.city,
    address: p.address || `${p.city} city centre`,
    lat: p.lat ?? CITIES[p.city].lat,
    lng: p.lng ?? CITIES[p.city].lng,
    budget: p.budget ?? null,
  };
}
