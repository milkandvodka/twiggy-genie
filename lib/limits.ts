/** Slows down scripts that create accounts or guess passwords. Counted per network address and hour. */
import { createHash } from 'node:crypto';
import type { Db } from './db';
import { AppError } from './errors';

/** Per hour. Test tokens get plenty: a whole test suite comes from one address. */
const PER_HOUR = { signup: 20, login: 60, demo: 60, eval_token: 1000, oauth_register: 200 };

export async function limit(db: Db, request: Request, action: keyof typeof PER_HOUR): Promise<void> {
  // Vercel sets this header itself, so a caller can't fake it. It is missing only when Twiggy runs on your own machine.
  const ip = request.headers.get('x-real-ip');
  if (!ip) return;
  // One IPv6 customer owns a whole /64, so its first four groups identify them.
  const caller = createHash('sha256').update(ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip).digest('hex');
  const [{ count }] = await db.query<{ count: number }>(
    `insert into rate_limits (action, caller, hour) values ($1, $2, date_trunc('hour', now()))
     on conflict (action, caller, hour) do update set count = rate_limits.count + 1 returning count`, [action, caller],
  );
  if (count === 1) await db.query("delete from rate_limits where hour < now() - interval '1 day'");
  if (count > PER_HOUR[action]) throw new AppError('RATE_LIMITED', 'Too many attempts from your network. Please try again in an hour.');
}
