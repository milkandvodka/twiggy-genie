/** Opening ideas for the chat, by time of day, weather and past orders. Only things the user can really order. */
import * as z from 'zod';
import { ask } from './ask';
import type { User } from './auth';
import { searchRestaurants } from './catalog';
import type { Db } from './db';
import { usualDishes } from './orders';
import { CITIES, type City } from './profile';
import { DIET_LABEL } from './rules';
import { searchInput } from './schemas';

export interface Weather {
  temperature: number;
  raining: boolean;
}
interface Moment {
  hour: number;
  weather: Weather | null;
}

const ideasShape = z.object({
  ideas: z.array(z.object({
    label: z.string().max(40).describe('For a button: one fitting emoji and two to four words'),
    message: z.string().max(120).describe('What tapping it asks the ordering assistant for, in one plain sentence. Names the same dish, limit or speed as the label'),
    search: searchInput.pick({ dish: true, cuisine: true, max_price: true, min_spice: true, max_spice: true, sort: true }).partial()
      .describe('A search that finds it. dish holds only words from the menu names'),
  })).min(4).max(8),
});
type Idea = z.output<typeof ideasShape>['ideas'][number];

const INSTRUCTIONS = `You suggest what to order on the start screen of an Indian food delivery app.
Give 6 different ideas that suit the time of day and the weather, for the given diet. At least two should be about the weather if it is known and worth mentioning, such as rain, heat or cold; never mention weather that you weren't given. Make at least one about speed or price. Only use dishes from the menu names.`;

const thought = new Map<string, Promise<Idea[]>>();

/** The model's ideas for this hour, city and diet. Everyone in the same situation shares them, so it is asked rarely. */
function ideasFor(db: Db, user: User, { hour, weather }: Moment): Promise<Idea[]> {
  const sky = weather && { celsius: Math.round(weather.temperature), raining: weather.raining };
  const key = JSON.stringify([user.city, user.diet, hour, weather?.raining]);
  if (!thought.has(key)) {
    if (thought.size > 500) thought.clear();
    const asked = menuNames(db, user)
      .then(menu => ask({ shape: ideasShape, instructions: INSTRUCTIONS, about: JSON.stringify({ hour_of_day: hour, weather: sky ?? 'unknown', city: user.city, diet: DIET_LABEL[user.diet], menu }) }))
      .then(({ answer }) => answer.ideas);
    thought.set(key, asked);
    asked.catch(() => thought.delete(key)); // try again next time
  }
  return thought.get(key)!;
}

async function menuNames(db: Db, user: User): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `select distinct split_part(d.name, ' (', 1) as name from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1 and r.is_open order by 1`, [user.city],
  );
  return rows.map(r => r.name);
}

/** The model has the ideas; a real search decides which of them this user can order. */
export async function suggestions(db: Db, user: User, now: Moment) {
  const [[usual], ideas] = await Promise.all([usualDishes(db, user), ideasFor(db, user, now).catch(error => (console.error(error), []))]);
  const found = await Promise.all(ideas.map(i => searchRestaurants(db, user, { ...i.search, limit: 1, dishes_per_restaurant: 1 })));
  const possible = ideas.filter((_, i) => found[i].total_restaurants > 0).map(i => ({ label: i.label, prompt: i.message }));
  if (usual) possible.unshift({ label: `❤️ Your usual: ${usual.name}`, prompt: `My usual ${usual.name} from ${usual.restaurant_name}` });
  return possible.slice(0, 4);
}

export const hourInIndia = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));

const HALF_HOUR = 30 * 60_000;
const cache = new Map<City, { at: number; weather: Promise<Weather | null> }>();

/** Weather at the city centre, never the user's own position. Null when the service is slow or down. */
export function currentWeather(city: City, get: typeof fetch = fetch): Promise<Weather | null> {
  const known = cache.get(city);
  if (known && Date.now() - known.at < HALF_HOUR) return known.weather;
  // The request itself is kept, so callers who come while it is on its way wait for the same one.
  const entry = { at: Date.now(), weather: load(city, get) };
  cache.set(city, entry);
  void entry.weather.then(weather => weather ?? (entry.at -= HALF_HOUR - 60_000)); // after a failure, try again in a minute
  return entry.weather;
}

async function load(city: City, get: typeof fetch): Promise<Weather | null> {
  try {
    const { lat, lng } = CITIES[city];
    const response = await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`, { signal: AbortSignal.timeout(2000) });
    const { current } = await response.json();
    return { temperature: current.temperature_2m, raining: current.precipitation > 0 };
  } catch {
    return null; // everything works without it
  }
}
