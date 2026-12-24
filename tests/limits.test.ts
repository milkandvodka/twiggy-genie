import { beforeAll, expect, test } from 'vitest';
import type { Db } from '@/lib/db';
import { limit } from '@/lib/limits';
import { createTestDb } from './helpers';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
const from = (ip?: string) => new Request('https://twiggy.test/', { method: 'POST', headers: ip ? { 'x-real-ip': ip } : {} });

test('one address can sign up only so often; others are not affected', async () => {
  for (let i = 0; i < 20; i++) await limit(db, from('1.2.3.4'), 'signup');
  await expect(limit(db, from('1.2.3.4'), 'signup')).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  await limit(db, from('5.6.7.8'), 'signup');
  await limit(db, from('1.2.3.4'), 'login');
});

test('simultaneous calls are all counted', async () => {
  const results = await Promise.allSettled(Array.from({ length: 30 }, () => limit(db, from('9.9.9.9'), 'signup')));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(20);
});

test('changing address inside one IPv6 network doesn’t help', async () => {
  for (let i = 0; i < 20; i++) await limit(db, from(`2001:db8:1:2:${i}::1`), 'signup');
  await expect(limit(db, from('2001:db8:1:2:ffff::9'), 'signup')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await limit(db, from('2001:db8:1:3::1'), 'signup');
});

test('on your own machine, where no proxy names the caller, nothing is limited', async () => {
  for (let i = 0; i < 25; i++) await limit(db, from(), 'signup');
});

test('the address itself is not stored', async () => {
  await limit(db, from('10.20.30.40'), 'signup');
  expect(JSON.stringify(await db.query('select * from rate_limits'))).not.toContain('10.20.30.40');
});

test('an hour later it starts again, and old rows go away', async () => {
  await db.query("update rate_limits set hour = hour - interval '25 hours'");
  await limit(db, from('1.2.3.4'), 'signup');
  expect(await db.query('select * from rate_limits')).toHaveLength(1);
});
