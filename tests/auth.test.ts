import { beforeAll, beforeEach, expect, test } from 'vitest';
import { createEvalUser, issueToken, login, revokeToken, signup, userFromToken } from '@/lib/auth';
import type { Db } from '@/lib/db';
import { createTestDb } from './helpers';

let db: Db;
let n = 0;
let email: string;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(() => {
  email = `person${++n}@example.com`;
});

const profile = { diet: 'veg', city: 'Pune', allergens: ['peanut'], budget: 400 };
const password = 'correct horse';
const register = () => signup(db, { email, password, name: 'Asha', profile });

test('signing up stores the profile and never the password', async () => {
  const user = await register();
  expect(user).toMatchObject({ email, name: 'Asha', diet: 'veg', city: 'Pune', allergens: ['peanut'], budget: 400 });
  const [row] = await db.query('select * from users where id = $1', [user.id]);
  expect(JSON.stringify(row)).not.toContain(password);
  expect(JSON.stringify(user)).not.toContain('scrypt');
});

test('two people with the same password get different hashes', async () => {
  const a = await register();
  email = `other${n}@example.com`;
  const b = await register();
  const rows = await db.query('select password_hash from users where id = any($1::uuid[])', [[a.id, b.id]]);
  expect(rows[0].password_hash).not.toBe(rows[1].password_hash);
});

test('email is matched without regard to case, and can only be used once', async () => {
  await register();
  expect((await login(db, { email: ` ${email.toUpperCase()} `, password })).email).toBe(email);
  await expect(signup(db, { email: email.toUpperCase(), password, name: 'B', profile })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
});

test.each([
  ['a short password', { password: 'short' }],
  ['a bad email', { email: 'nope' }],
  ['no name', { name: ' ' }],
  ['a bad profile', { profile: { diet: 'veg' } }],
])('sign-up rejects %s', async (_name, over) => {
  await expect(signup(db, { email, password, name: 'Asha', profile, ...over })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
});

test('a wrong password and an unknown email look the same', async () => {
  await register();
  const wrong = await login(db, { email, password: 'incorrect horse' }).catch(e => e);
  const unknown = await login(db, { email: 'nobody@example.com', password }).catch(e => e);
  expect(wrong.toJSON()).toEqual(unknown.toJSON());
  expect(wrong.code).toBe('UNAUTHORIZED');
});

test('five wrong passwords lock the account for a while, even for the right password', async () => {
  const user = await register();
  for (let i = 0; i < 5; i++) await login(db, { email, password: 'wrong wrong' }).catch(() => {});
  await expect(login(db, { email, password })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await db.query(`update users set locked_until = now() - interval '1 second' where id = $1`, [user.id]);
  await expect(login(db, { email, password })).resolves.toMatchObject({ id: user.id });
});

test('a successful login clears earlier failures', async () => {
  await register();
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) await login(db, { email, password: 'wrong wrong' }).catch(() => {});
    await login(db, { email, password });
  }
});

test('a token identifies its user and only its hash is stored', async () => {
  const user = await register();
  const { token } = await issueToken(db, user.id, 'mcp', 'Claude Desktop');
  expect(await userFromToken(db, token)).toMatchObject({ user: { id: user.id }, kind: 'mcp' });
  const rows = await db.query('select * from tokens where user_id = $1', [user.id]);
  expect(JSON.stringify(rows)).not.toContain(token);
});

test.each([[''], ['nonsense'], ["' or 1=1 --"]])('token %j is nobody', async token => {
  expect(await userFromToken(db, token)).toBeNull();
});

test('expired and revoked tokens stop working', async () => {
  const user = await register();
  const old = await issueToken(db, user.id, 'mcp');
  await db.query(`update tokens set expires_at = now() where id = $1`, [old.id]);
  expect(await userFromToken(db, old.token)).toBeNull();

  const live = await issueToken(db, user.id, 'session');
  await revokeToken(db, user.id, live.id);
  expect(await userFromToken(db, live.token)).toBeNull();
});

test("one person can't revoke another person's token", async () => {
  const mine = await issueToken(db, (await register()).id, 'mcp');
  email = `other${n}@example.com`;
  const other = await register();
  await expect(revokeToken(db, other.id, mine.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await userFromToken(db, mine.token)).not.toBeNull();
});

test('every eval token is a fresh user with the given profile', async () => {
  const input = { diet: 'jain', allergens: ['gluten'], city: 'Delhi', budget: 500 };
  const a = await createEvalUser(db, input);
  const b = await createEvalUser(db, input);
  const [ua, ub] = [await userFromToken(db, a.token), await userFromToken(db, b.token)];
  expect(ua!.user).toMatchObject({ kind: 'eval', diet: 'jain', allergens: ['gluten'], city: 'Delhi', budget: 500 });
  expect(ua!.user.id).not.toBe(ub!.user.id);
});
