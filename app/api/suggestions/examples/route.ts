import { userRoute } from '@/lib/http';
import { currentWeather, examples, hourInIndia } from '@/lib/suggestions';

export const GET = userRoute(async ({ db, user }) =>
  examples(db, user, { hour: hourInIndia(), weather: await currentWeather(user.city) }));
