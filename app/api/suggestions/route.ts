import { userRoute } from '@/lib/http';
import { currentWeather, hourInIndia, suggestions } from '@/lib/suggestions';

export const GET = userRoute(async ({ db, user }) =>
  suggestions(db, user, { hour: hourInIndia(), weather: await currentWeather(user.city) }));
