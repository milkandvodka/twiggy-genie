import { issueToken, type User } from './auth';
import type { Db } from './db';
import { sessionCookie } from './http';

/** Starts a web session for a user who has just proved who they are. */
export async function startSession(db: Db, user: User): Promise<Response> {
  const { token, expiresAt } = await issueToken(db, user.id, 'session');
  const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Response.json({ user }, { headers: { 'Set-Cookie': sessionCookie(token, maxAge) } });
}
