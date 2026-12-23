import { searchRestaurants } from '@/lib/catalog';
import { userRoute } from '@/lib/http';

/** Query strings are text; the search schema wants real numbers, booleans and lists. It rejects whatever is left. */
function toFilters(query: URLSearchParams): Record<string, unknown> {
  return Object.fromEntries(
    [...query].map(([key, value]) => {
      if (key === 'exclude_allergens') return [key, value.split(',')];
      if (value === 'true' || value === 'false') return [key, value === 'true'];
      if (/^(min|max)_|^limit$|^dishes_per_restaurant$/.test(key)) return [key, value.trim() ? Number(value) : value];
      return [key, value];
    }),
  );
}

export const GET = userRoute(({ db, user, request }) => searchRestaurants(db, user, toFilters(new URL(request.url).searchParams)));
