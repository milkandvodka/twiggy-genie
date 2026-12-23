import { getMenu } from '@/lib/catalog';
import { userRoute } from '@/lib/http';

export const GET = userRoute(({ db, user, params, request }) =>
  getMenu(db, user, params.id, { only_allowed: new URL(request.url).searchParams.get('only_allowed') === 'true' }));
