import { createUser } from '@/lib/auth';
import { publicRoute } from '@/lib/http';
import { limit } from '@/lib/limits';
import { parseProfile } from '@/lib/profile';
import { startSession } from '@/lib/session';

/** One click to try Twiggy: a private throwaway account, so two visitors never share a cart. */
export const POST = publicRoute(async ({ db, request }) => {
  await limit(db, request, 'demo');
  const profile = parseProfile({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  return startSession(db, await createUser(db, { kind: 'demo', name: 'Guest', profile }));
});
