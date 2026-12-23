import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { signup, updateProfile, type User } from '../lib/auth';
import { getDb, type Db } from '../lib/db';

const read = (file: string) => readFileSync(new URL(`../data/twiggy_genie_v1/${file}`, import.meta.url), 'utf8');

/** Loads the dataset. Safe to run again: existing rows are reset to the dataset's values. */
export async function seed(db: Db): Promise<void> {
  await db.tx(async tx => {
    await tx.query(
      `insert into restaurants
       select * from jsonb_to_recordset($1::jsonb) as r(id text, name text, city text, cuisine text, description text,
         lat float8, lng float8, rating float8, open_hours text, is_open boolean, price_band int)
       on conflict (id) do update set (name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
         = (excluded.name, excluded.city, excluded.cuisine, excluded.description, excluded.lat, excluded.lng,
            excluded.rating, excluded.open_hours, excluded.is_open, excluded.price_band)`,
      [read('restaurants.json')],
    );
    await tx.query(
      `insert into dishes
       select * from jsonb_to_recordset($1::jsonb) as d(id text, restaurant_id text, name text, veg_type text,
         jain_friendly boolean, spice_level int, allergens text[], price int, prep_minutes int, rating float8)
       on conflict (id) do update set (restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
         = (excluded.restaurant_id, excluded.name, excluded.veg_type, excluded.jain_friendly, excluded.spice_level,
            excluded.allergens, excluded.price, excluded.prep_minutes, excluded.rating)`,
      [read('dishes.json')],
    );
  });
}

/** Public logins for reviewers, listed in the README. They protect nothing: the accounts hold no real data. */
export const TEST_LOGINS = [
  { email: 'veg@twiggy.example', password: 'twiggy-veg-2026', name: 'Asha', profile: { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 } },
  { email: 'jain@twiggy.example', password: 'twiggy-jain-2026', name: 'Mehul', profile: { diet: 'jain', allergens: ['gluten'], city: 'Mumbai', budget: 600 } },
  { email: 'nonveg@twiggy.example', password: 'twiggy-nonveg-2026', name: 'Farhan', profile: { diet: 'nonveg', allergens: ['shellfish'], city: 'Hyderabad', budget: 800 } },
];

/** Creates the test logins, or puts their profiles back if someone changed them. */
export async function seedTestLogins(db: Db): Promise<void> {
  for (const { email, password, name, profile } of TEST_LOGINS) {
    const [user] = await db.query<User>('select * from users where email = $1', [email]);
    if (user) await updateProfile(db, user, { name, ...profile });
    else await signup(db, { email, password, name, profile });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await seed(getDb());
  await seedTestLogins(getDb());
  console.log('Seeded restaurants, dishes and test logins.');
  process.exit(0);
}
