/** Opening ideas for the chat, by time of day, weather and past orders. Only things the user can really order. */
import type { User } from './auth';
import { searchRestaurants } from './catalog';
import type { Db } from './db';
import { usualDishes } from './orders';
import { CITIES, type City } from './profile';
import type { SearchFilters } from './schemas';

export interface Weather {
  temperature: number;
  raining: boolean;
}
interface Idea {
  label: string;
  /** What is sent to Genie when the user taps it. */
  prompt: string;
  filters: SearchFilters;
}

export function ideas(hour: number, weather: Weather | null): Idea[] {
  const list: Idea[] = [];
  if (weather?.raining) list.push({ label: '🌧️ Rainy-day pav bhaji', prompt: 'It’s raining. Get me a hot pav bhaji', filters: { dish: 'pav bhaji' } });
  else if (weather && weather.temperature >= 33) list.push({ label: '☀️ Hot out: something light', prompt: 'It’s hot today. Something light and healthy, not spicy', filters: { cuisine: 'Healthy', max_spice: 1 } });
  else if (weather && weather.temperature <= 16) list.push({ label: '🧣 Cold out: something warming', prompt: 'It’s cold. Get me a hot, spicy biryani', filters: { dish: 'biryani', min_spice: 3 } });

  if (hour >= 5 && hour < 11) {
    list.push({ label: '🌅 Idli for breakfast', prompt: 'Idli sambar for breakfast', filters: { dish: 'idli' } });
    list.push({ label: '⚡ Breakfast, quickly', prompt: 'A dosa for breakfast, as fast as possible', filters: { dish: 'dosa', sort: 'eta' } });
  } else if (hour >= 11 && hour < 16) {
    list.push({ label: '🍛 A thali for lunch', prompt: 'A veg thali for lunch', filters: { dish: 'thali' } });
    list.push({ label: '⚡ Quick lunch', prompt: 'Lunch that arrives as fast as possible, under ₹300', filters: { max_price: 300, sort: 'eta' } });
  } else if (hour >= 16 && hour < 19) {
    list.push({ label: '☕ Evening snack: chaat', prompt: 'Some bhel puri for an evening snack', filters: { dish: 'bhel puri' } });
    list.push({ label: '🥔 A vada pav', prompt: 'A vada pav please', filters: { dish: 'vada pav' } });
  } else if (hour >= 19 && hour < 23) {
    list.push({ label: '🍚 Biryani for dinner', prompt: 'A biryani for dinner', filters: { dish: 'biryani' } });
    list.push({ label: '⚡ Dinner, quickly', prompt: 'Dinner that arrives as fast as possible', filters: { sort: 'eta' } });
  } else {
    list.push({ label: '🌙 Late-night noodles', prompt: 'Late-night hakka noodles', filters: { dish: 'noodles' } });
    list.push({ label: '🌙 Late and quick', prompt: 'Whatever reaches me fastest right now, under ₹300', filters: { max_price: 300, sort: 'eta' } });
  }
  list.push({ label: '🌶️ Spicy, under ₹300', prompt: 'Something spicy under ₹300', filters: { min_spice: 3, max_price: 300 } });
  list.push({ label: '⭐ Best rated near me', prompt: 'What’s the best-rated food near me?', filters: {} });
  return list;
}

export async function suggestions(db: Db, user: User, now: { hour: number; weather: Weather | null }) {
  const [usual, ...found] = await Promise.all([
    usualDishes(db, user),
    ...ideas(now.hour, now.weather).map(async idea => ({
      idea, matches: (await searchRestaurants(db, user, { ...idea.filters, limit: 1, dishes_per_restaurant: 1 })).total_restaurants,
    })),
  ]);
  const possible = found.filter(f => f.matches > 0).map(({ idea: { label, prompt } }) => ({ label, prompt }));
  const [top] = usual;
  if (top) possible.unshift({ label: `❤️ Your usual: ${top.name}`, prompt: `My usual ${top.name} from ${top.restaurant_name}` });
  return possible.slice(0, 4);
}

export const hourInIndia = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));

const HALF_HOUR = 30 * 60_000;
const cache = new Map<City, { at: number; weather: Weather | null }>();

/** Weather at the city centre, never the user's own position. Null when the service is slow or down. */
export async function currentWeather(city: City, get: typeof fetch = fetch): Promise<Weather | null> {
  const known = cache.get(city);
  if (known && Date.now() - known.at < HALF_HOUR) return known.weather;
  let weather: Weather | null = null;
  try {
    const { lat, lng } = CITIES[city];
    const response = await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`, { signal: AbortSignal.timeout(2000) });
    const { current } = await response.json();
    weather = { temperature: current.temperature_2m, raining: current.precipitation > 0 };
  } catch {
    // Suggestions work without it.
  }
  cache.set(city, { at: weather ? Date.now() : Date.now() - HALF_HOUR + 60_000, weather }); // after a failure, try again in a minute
  return weather;
}
