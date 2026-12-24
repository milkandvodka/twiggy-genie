import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { userFromToken, type User } from './auth';
import { getDb } from './db';
import { SESSION_COOKIE } from './http';

/** The signed-in user, for pages. API routes use userRoute instead. */
export async function pageUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const identity = token ? await userFromToken(getDb(), token) : null;
  return identity?.kind === 'session' ? identity.user : null;
}

export async function requireUser(): Promise<User> {
  return (await pageUser()) ?? redirect('/login');
}

/** This site's own address, as the browser sees it. */
export async function pageOrigin(): Promise<string> {
  const h = await headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
}
