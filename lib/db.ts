import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';

/** Everything the domain code needs from a database. Tests supply an in-process version. */
export interface Db {
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs several statements with no parameters (migrations). */
  exec(sql: string): Promise<void>;
  /** Runs `fn` in a transaction: all of it happens, or none of it. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

function wrap(q: Pick<pg.ClientBase, 'query'>): Omit<Db, 'tx'> {
  return {
    query: async (sql, params) => (await q.query(sql, params)).rows,
    exec: async sql => void (await q.query(sql)),
  };
}

export function poolDb(pool: pg.Pool): Db {
  // Neon closes idle connections when it goes to sleep. Without a listener, Node treats that as a fatal error.
  pool.on('error', error => console.error('Idle database connection lost:', error.message));
  return {
    ...wrap(pool),
    async tx(fn) {
      const client = await pool.connect();
      const inner: Db = { ...wrap(client), tx: f => f(inner) };
      try {
        await client.query('begin');
        const result = await fn(inner);
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

let shared: Db | undefined;

/** The app's database, created on first use so that builds don't need one. */
export function getDb(): Db {
  if (!shared) {
    // "require" already means full verification in this driver, but saying so avoids a warning on every start.
    const connectionString = process.env.DATABASE_URL?.replace('sslmode=require', 'sslmode=verify-full');
    const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 5_000 });
    attachDatabasePool(pool);
    shared = poolDb(pool);
  }
  return shared;
}
