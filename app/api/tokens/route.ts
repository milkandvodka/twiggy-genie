import * as z from 'zod';
import { issueToken, listTokens } from '@/lib/auth';
import { readJson, userRoute } from '@/lib/http';
import { parse } from '@/lib/profile';

const body = z.object({ label: z.string().trim().max(60).default('') });

export const GET = userRoute(({ db, user }) => listTokens(db, user.id), 'session');
export const POST = userRoute(async ({ db, user, request }) => {
  const { label } = parse(body, await readJson(request));
  return issueToken(db, user.id, 'mcp', label);
}, 'session');
