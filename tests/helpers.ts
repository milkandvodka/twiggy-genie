import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { afterAll } from 'vitest';
import { poolDb, type Db } from '@/lib/db';
import { migrate } from '@/scripts/migrate';
import { seed } from '@/scripts/seed';

/** Runs on in-process Postgres (PGlite) by default; on a real server when TEST_DATABASE_URL is set. */
export const onRealPostgres = Boolean(process.env.TEST_DATABASE_URL);

export async function createTestDb(): Promise<Db> {
  const db = onRealPostgres ? await realDb(process.env.TEST_DATABASE_URL!) : pgliteDb();
  await migrate(db);
  await seed(db);
  return db;
}

type Queryable = Pick<PGlite, 'query' | 'exec'>;

function pgliteDb(): Db {
  const lite = new PGlite();
  afterAll(() => lite.close());
  const wrap = (q: Queryable): Omit<Db, 'tx'> => ({
    query: async <T>(sql: string, params?: unknown[]) => (await q.query<T>(sql, params)).rows,
    exec: async sql => void (await q.exec(sql)),
  });
  return {
    ...wrap(lite),
    tx: fn =>
      lite.transaction(t => {
        const inner: Db = { ...wrap(t as unknown as Queryable), tx: f => f(inner) };
        return fn(inner);
      }),
  };
}

/** A database of its own per test file, so files can run at the same time. */
async function realDb(url: string): Promise<Db> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client(url);
  await admin.connect();
  await admin.query(`create database ${name}`);
  const own = new URL(url);
  own.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: own.href, max: 10 });
  afterAll(async () => {
    await pool.end();
    await admin.query(`drop database ${name}`);
    await admin.end();
  });
  return poolDb(pool);
}
