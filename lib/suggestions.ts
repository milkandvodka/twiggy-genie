/** Opening ideas for the chat, by time of day, weather and past orders. Only things the user can really order. */
import * as z from 'zod';
import { ask } from './ask';
import type { User } from './auth';
import { viewCart } from './cart';
import { getMenu, searchRestaurants } from './catalog';
import type { Db } from './db';
import { loadHistory } from './genie/history';
import { usualDishes } from './orders';
import { CITIES, type City } from './profile';
import { DIET_LABEL } from './rules';
import { searchInput } from './schemas';
import { answerOf, textOf } from './trace';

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
    label: z.string().max(40).describe('For a tile with a picture of the dish: two to four words, no emoji'),
    message: z.string().max(120).describe('What tapping it asks the ordering assistant for, in one plain sentence. Names the same dish, limit or speed as the label'),
    search: searchInput.pick({ dish: true, cuisine: true, max_price: true, min_spice: true, max_spice: true, sort: true }).partial()
      .describe('A search that finds it. dish holds only words from the menu names'),
  })).min(4).max(8),
});

const examplesShape = z.object({
  examples: z.array(z.object({
    message: z.string().max(32).describe('The whole request in the customer’s own voice, two to five short words, at most 26 characters'),
    search: searchInput.pick({ dish: true, cuisine: true, max_price: true, max_eta_minutes: true, min_spice: true, max_spice: true, min_rating: true, sort: true }).partial()
      .describe('A search that finds it, with every limit the message states. dish holds only words from the menu names'),
  })).min(6).max(12),
});

const INSTRUCTIONS = `You suggest what to order on the start screen of an Indian food delivery app.
Give 6 different ideas that suit the time of day and the weather, for the given diet. At least two should be about the weather if it is known and worth mentioning, such as rain, heat or cold; never mention weather that you weren't given. Make at least one about speed or price. Only use dishes from the menu names.`;

const EXAMPLES = `Someone opens the chat of an Indian food delivery app for the first time and doesn't know what to say. You write short messages they could send.
Give 10 that show how freely they can ask, for the given diet, time of day and weather. Mix them: a price limit, a time limit, very spicy or not spicy at all, a craving, a cuisine, the best rated, a named dish. Write three of them in casual Hinglish, in Latin letters.
Only name dishes from the menu. Never state a diet, an allergy or an address.`;

const thought = new Map<string, Promise<unknown>>();

/** What the model thinks up for this hour, city and diet. Everyone in the same situation shares it, so it is asked rarely. */
function think<S extends z.ZodType>(db: Db, user: User, { hour, weather }: Moment, shape: S, instructions: string): Promise<z.output<S>> {
  const sky = weather && { celsius: Math.round(weather.temperature), raining: weather.raining };
  const key = JSON.stringify([instructions, user.city, user.diet, hour, weather?.raining]);
  if (!thought.has(key)) {
    if (thought.size > 500) thought.clear();
    const asked = menuNames(db, user)
      .then(menu => ask({ shape, instructions, about: JSON.stringify({ hour_of_day: hour, weather: sky ?? 'unknown', city: user.city, diet: DIET_LABEL[user.diet], menu }) }))
      .then(({ answer }) => answer);
    thought.set(key, asked);
    asked.catch(() => thought.delete(key)); // try again next time
  }
  return thought.get(key) as Promise<z.output<S>>;
}

async function menuNames(db: Db, user: User): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `select distinct split_part(d.name, ' (', 1) as name from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1 and r.is_open order by 1`, [user.city],
  );
  return rows.map(r => r.name);
}

/** The model has the ideas; a real search decides which of them this user can order. */
export async function suggestions(db: Db, user: User, now: Moment) {
  const [[usual], ideas] = await Promise.all([usualDishes(db, user), think(db, user, now, ideasShape, INSTRUCTIONS).then(a => a.ideas).catch(error => (console.error(error), []))]);
  const found = await Promise.all(ideas.map(i => searchRestaurants(db, user, { ...i.search, limit: 1, dishes_per_restaurant: 1 })));
  const possible = ideas.flatMap((idea, i) => {
    const dish = found[i].restaurants[0]?.matching_dishes[0];
    return dish ? [{ label: idea.label, prompt: idea.message, dish: dish.name }] : [];
  });
  if (usual) possible.unshift({ label: `Your usual: ${usual.name}`, prompt: `My usual ${usual.name} from ${usual.restaurant_name}`, dish: usual.name });
  return possible.slice(0, 6);
}

/** Whole requests to tap, above the message box. Like the ideas, only those that lead to something this user can order. */
export async function examples(db: Db, user: User, now: Moment): Promise<string[]> {
  const found = await think(db, user, now, examplesShape, EXAMPLES).then(a => a.examples).catch(error => (console.error(error), []));
  const possible = await Promise.all(found.map(e => searchRestaurants(db, user, { ...e.search, limit: 1, dishes_per_restaurant: 1 }).then(r => r.total_restaurants > 0)));
  return found.filter((_, i) => possible[i]).map(e => e.message);
}

const repliesShape = z.object({ replies: z.array(z.string().max(60)).min(2).max(4) });

/** Things the user might say next, to tap instead of typing. */
export async function nextReplies(db: Db, user: User): Promise<string[]> {
  const conversation = (await loadHistory(db, user.id, 6)).map(m => (m.role === 'user' ? { user: textOf(m.parts) } : { genie: answerOf(m) }));
  if (!conversation.length) return [];
  try {
    const { restaurant } = await viewCart(db, user);
    // An order comes from one restaurant, so once there is one, only its dishes can join.
    const menu = restaurant ? [...new Set((await getMenu(db, user, restaurant.id, { only_allowed: true })).dishes.map(d => d.name.split(' (')[0]))] : await menuNames(db, user);
    const { answer } = await ask({ shape: repliesShape, instructions: REPLIES, about: JSON.stringify({ conversation, diet: DIET_LABEL[user.diet], menu }) });
    return answer.replies;
  } catch (error) {
    console.error(error);
    return []; // they can still type
  }
}

const REPLIES = `Genie is an ordering assistant in an Indian food delivery app. You suggest what the user could tap as their next message.
Give 3 replies that move this order along from Genie's last message, each different and two to six words, in the user's own voice, language and script.
If Genie asked something, answer it in different ways. If it named dishes, let them pick one. If it showed an order, suggest changes to it, such as a different number, less spicy, or something to go with it. If an order was placed, suggest tracking it or something else to eat.
If you name a dish, it must be on the menu given; nothing else can be ordered.
Never suggest saying yes to an order: the app has a button for that. Never suggest changing the diet, the allergies or the address.`;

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
