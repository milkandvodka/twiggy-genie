import { beforeAll, expect, test, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { migrate } from '@/scripts/migrate';
import pg from 'pg';
import { poolDb } from '@/lib/db';
import { login } from '@/lib/auth';
import { seed, seedTestLogins, TEST_LOGINS } from '@/scripts/seed';
import { createTestDb } from './helpers';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

const counts = async () =>
  (
    await db.query(`select (select count(*)::int from restaurants) as restaurants,
                           (select count(*)::int from dishes) as dishes`)
  )[0];

test('seeds the full dataset', async () => {
  expect(await counts()).toEqual({ restaurants: 120, dishes: 3000 });
});

test('migrating and seeding again changes nothing', async () => {
  await migrate(db);
  await seed(db);
  expect(await counts()).toEqual({ restaurants: 120, dishes: 3000 });
});

test('keeps dataset ids and values', async () => {
  const [dish] = await db.query(`select * from dishes where id = 'D0003'`);
  expect(dish).toEqual({
    id: 'D0003', restaurant_id: 'R001', name: 'Rava Upma', veg_type: 'veg', jain_friendly: true,
    spice_level: 1, allergens: ['gluten', 'tree_nut'], price: 343, prep_minutes: 10, rating: 4.6,
  });
});

test('travel time is zero at the same point', async () => {
  const [row] = await db.query<{ m: number }>(`select travel_minutes(12.97, 77.59, 12.97, 77.59) as m`);
  expect(row.m).toBe(0);
});

test('travel time is distance with a 1.3 road factor at 25 km/h, rounded up', async () => {
  // One degree of latitude is 111.19 km on a 6371 km sphere: 111.19 * 1.3 / 25 * 60 = 346.9 minutes.
  const [row] = await db.query<{ m: number }>(`select travel_minutes(12, 77, 13, 77) as m`);
  expect(row.m).toBe(347);
});

test('the test logins work, and seeding them again puts their profiles back', async () => {
  await seedTestLogins(db);
  await db.query(`update users set diet = 'nonveg', allergens = '{}' where email = $1`, [TEST_LOGINS[0].email]);
  await seedTestLogins(db);
  for (const { email, password, profile } of TEST_LOGINS) {
    expect(await login(db, { email, password })).toMatchObject({ email, diet: profile.diet, allergens: profile.allergens, city: profile.city });
  }
});

test('an idle connection that drops, as when the database goes to sleep, doesn’t crash the server', () => {
  const pool = new pg.Pool({ connectionString: 'postgres://nobody@localhost/none' });
  poolDb(pool);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => pool.emit('error', new Error('Connection terminated unexpectedly'), {} as pg.PoolClient)).not.toThrow();
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
