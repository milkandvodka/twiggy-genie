import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getDb, type Db } from '../lib/db';

const dir = new URL('../db/migrations/', import.meta.url);

/** Applies each new file in db/migrations once, in name order. */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).map(r => r.name));
  const pending = readdirSync(dir).filter(f => f.endsWith('.sql') && !done.has(f)).sort();
  for (const name of pending) {
    await db.tx(async tx => {
      await tx.exec(readFileSync(new URL(name, dir), 'utf8'));
      await tx.query('insert into schema_migrations (name) values ($1)', [name]);
    });
  }
  return pending;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log('Applied:', (await migrate(getDb())).join(', ') || 'nothing new');
  process.exit(0);
}
