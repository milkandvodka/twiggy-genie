import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as z from 'zod';
import type { Db } from './db';
import { AppError } from './errors';
import { parse, type Profile } from './profile';
import { readProfile } from './understand';

export interface User extends Profile {
  id: string;
  kind: 'web' | 'demo' | 'eval';
  email: string | null;
  name: string;
}

/** The columns that make a User. Leaves out the password hash, so it can't leak by accident. */
export const USER_COLUMNS = 'id, kind, email, name, diet, allergens, city, address, lat, lng, budget';

const DAY = 24 * 60 * 60 * 1000;
const TOKEN_DAYS = { session: 30, mcp: 90 };
const EVAL_TOKEN_DAYS = 7;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 5;

// ---------------------------------------------------------------- passwords

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString('base64url')}:${(await derive(password, salt, 32)).toString('base64url')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, key] = stored.split(':');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64url'), 32), Buffer.from(key, 'base64url'));
}

/** Checked when the email is unknown, so that case takes as long as a wrong password. */
const DUMMY_HASH = `scrypt:${'A'.repeat(22)}:${'A'.repeat(43)}`;

const email = z.string().trim().toLowerCase().pipe(z.email('Check your email address. It should look like name@example.com.').max(254));
const signupSchema = z.object({
  email,
  password: z.string().min(8, 'Use at least 8 characters for your password.').max(200),
  name: z.string().trim().min(1).max(60),
  profile: z.unknown(),
});
const loginSchema = z.object({ email, password: z.string().max(200) });

export async function signup(db: Db, input: unknown): Promise<User> {
  const { email, password, name, profile } = parse(signupSchema, input);
  return createUser(db, { kind: 'web', email, passwordHash: await hashPassword(password), name, profile: await readProfile(db, profile) });
}

export async function login(db: Db, input: unknown): Promise<User> {
  const { email, password } = parse(loginSchema, input);
  const [row] = await db.query(
    `select ${USER_COLUMNS}, password_hash, coalesce(locked_until > now(), false) as locked from users where email = $1`,
    [email],
  );
  if (row?.locked) throw new AppError('RATE_LIMITED', `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`);

  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) {
    if (row) {
      await db.query(
        `update users set
           locked_until = case when failed_logins + 1 >= $2 then now() + make_interval(mins => $3) end,
           failed_logins = case when failed_logins + 1 >= $2 then 0 else failed_logins + 1 end
         where id = $1`,
        [row.id, MAX_FAILED_LOGINS, LOCK_MINUTES],
      );
    }
    throw new AppError('UNAUTHORIZED', 'Wrong email or password.');
  }
  await db.query('update users set failed_logins = 0, locked_until = null where id = $1', [row.id]);
  const { password_hash: _hash, locked: _locked, ...user } = row;
  return user as User;
}

// ---------------------------------------------------------------- users

interface NewUser {
  kind: User['kind'];
  name: string;
  profile: Profile;
  email?: string;
  passwordHash?: string;
}

/** Creates the user and their empty cart together, so every user always has exactly one cart. */
export async function createUser(db: Db, { kind, name, profile: p, email, passwordHash }: NewUser): Promise<User> {
  return db.tx(async tx => {
    const [user] = await tx.query<User>(
      `insert into users (kind, email, password_hash, name, diet, allergens, city, address, lat, lng, budget)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       on conflict (email) do nothing returning ${USER_COLUMNS}`,
      [kind, email ?? null, passwordHash ?? null, name, p.diet, p.allergens, p.city, p.address, p.lat, p.lng, p.budget],
    );
    if (!user) throw new AppError('INVALID_INPUT', 'That email already has an account. Log in instead.');
    await tx.query('insert into carts (user_id) values ($1)', [user.id]);
    return user;
  });
}

const nameSchema = z.object({ name: z.string().trim().min(1).max(60).optional() });

/** Changes only the fields given. Moving city drops the old address and position unless new ones come with it. */
export async function updateProfile(db: Db, user: User, input: unknown): Promise<User> {
  const changes = parse(z.record(z.string(), z.unknown()), input);
  const { name } = parse(nameSchema, changes);
  const { address, lat, lng, ...rest } = user;
  const sameCity = changes.city === undefined || (await readProfile(db, { ...rest, city: changes.city })).city === user.city;
  const p = await readProfile(db, { ...rest, ...(sameCity ? { address, lat, lng } : {}), ...changes });
  return db.tx(async tx => {
    const [updated] = await tx.query<User>(
      `update users set name = $2, diet = $3, allergens = $4, city = $5, address = $6, lat = $7, lng = $8, budget = $9
       where id = $1 returning ${USER_COLUMNS}`,
      [user.id, name ?? user.name, p.diet, p.allergens, p.city, p.address, p.lat, p.lng, p.budget],
    );
    // A preview was made for the old profile, so it must not be usable with the new one.
    await tx.query('update carts set version = version + 1 where user_id = $1', [user.id]);
    return updated;
  });
}

/** For POST /api/eval/token: a brand-new user with the given profile, and a bearer token for it. */
export async function createEvalUser(db: Db, profileInput: unknown): Promise<{ token: string; user: User }> {
  const user = await createUser(db, { kind: 'eval', name: 'Eval user', profile: await readProfile(db, profileInput) });
  const { token } = await issueToken(db, user.id, 'mcp', 'eval', EVAL_TOKEN_DAYS);
  return { token, user };
}

// ---------------------------------------------------------------- tokens

export type TokenKind = 'session' | 'mcp';

export interface Identity {
  user: User;
  kind: TokenKind;
  tokenId: string;
  expiresAt: Date;
}

/** Tokens are 256 random bits, so a fast hash is enough; slow hashing is for guessable secrets like passwords. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function issueToken(db: Db, userId: string, kind: TokenKind, label = '', days = TOKEN_DAYS[kind]) {
  const token = `twg_${randomBytes(32).toString('base64url')}`;
  const [row] = await db.query<{ id: string; expires_at: Date }>(
    'insert into tokens (hash, user_id, kind, label, expires_at) values ($1, $2, $3, $4, $5) returning id, expires_at',
    [hashToken(token), userId, kind, label, new Date(Date.now() + days * DAY)],
  );
  return { token, id: row.id, expiresAt: row.expires_at };
}

export async function userFromToken(db: Db, token: string): Promise<Identity | null> {
  const [row] = await db.query(
    `select t.id as token_id, t.kind as token_kind, t.expires_at, ${USER_COLUMNS.split(', ').map(c => `u.${c}`).join(', ')}
     from tokens t join users u on u.id = t.user_id
     where t.hash = $1 and t.expires_at > now()`,
    [hashToken(token)],
  );
  if (!row) return null;
  const { token_id, token_kind, expires_at, ...user } = row;
  return { user: user as User, kind: token_kind, tokenId: token_id, expiresAt: expires_at };
}

export async function revokeToken(db: Db, userId: string, tokenId: string): Promise<void> {
  const gone = await db.query('delete from tokens where id::text = $1 and user_id = $2 returning id', [tokenId, userId]);
  if (!gone.length) throw new AppError('NOT_FOUND', 'No such token.');
}

export function listTokens(db: Db, userId: string) {
  return db.query<{ id: string; label: string; created_at: Date; expires_at: Date }>(
    `select id, label, created_at, expires_at from tokens
     where user_id = $1 and kind = 'mcp' and expires_at > now() order by created_at desc`,
    [userId],
  );
}
