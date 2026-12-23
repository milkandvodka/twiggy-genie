-- Twiggy schema. Prices are whole rupees. Times are timestamptz.

create table users (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'web' check (kind in ('web', 'demo', 'eval')),
  email         text unique check (email = lower(email)),
  password_hash text,
  name          text not null,
  -- Profile. One per user, so it lives on the user row.
  diet          text not null check (diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens     text[] not null default '{}',
  city          text not null,
  address       text not null,
  lat           double precision not null,
  lng           double precision not null,
  budget        integer check (budget > 0),
  -- Brute-force protection for password login.
  failed_logins integer not null default 0,
  locked_until  timestamptz,
  created_at    timestamptz not null default now(),
  check (kind <> 'web' or (email is not null and password_hash is not null))
);

-- Web sessions and MCP bearer tokens. Only the SHA-256 hash is stored, so a database leak exposes no usable token.
create table tokens (
  id         uuid primary key default gen_random_uuid(),
  hash       text not null unique,
  user_id    uuid not null references users on delete cascade,
  kind       text not null check (kind in ('session', 'mcp')),
  label      text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index tokens_user on tokens (user_id);

create table restaurants (
  id          text primary key,
  name        text not null,
  city        text not null,
  cuisine     text not null,
  description text not null, -- untrusted text; never returned by any API or tool
  lat         double precision not null,
  lng         double precision not null,
  rating      double precision not null,
  open_hours  text not null,
  is_open     boolean not null,
  price_band  integer not null
);
create index restaurants_city on restaurants (city);

create table dishes (
  id            text primary key,
  restaurant_id text not null references restaurants,
  name          text not null,
  veg_type      text not null check (veg_type in ('veg', 'egg', 'nonveg')),
  jain_friendly boolean not null,
  spice_level   integer not null check (spice_level between 0 and 5),
  allergens     text[] not null,
  price         integer not null check (price > 0),
  prep_minutes  integer not null check (prep_minutes > 0),
  rating        double precision not null
);
create index dishes_restaurant on dishes (restaurant_id);

-- One cart per user, holding dishes from one restaurant. `version` goes up on every change to the cart or the
-- profile; a confirmation is only good for the version it was made from.
create table carts (
  user_id       uuid primary key references users on delete cascade,
  restaurant_id text references restaurants,
  version       integer not null default 0
);

create table cart_items (
  user_id  uuid not null references carts on delete cascade,
  dish_id  text not null references dishes,
  quantity integer not null check (quantity between 1 and 50),
  added_by text[] not null default '{}', -- names of friends who added this dish through a group link
  added_at timestamptz not null default now(),
  primary key (user_id, dish_id)
);

create table confirmations (
  id           text primary key,
  user_id      uuid not null references users on delete cascade,
  cart_version integer not null,
  total        integer not null,
  required_ack text[] not null default '{}',
  ack_asked_at timestamptz, -- when place_order last refused for want of an acknowledgement
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz
);
create index confirmations_user on confirmations (user_id, created_at desc);

-- The unique confirmation_id means even a bug above this layer can't turn one confirmation into two orders.
create table orders (
  id                  text primary key,
  user_id             uuid not null references users on delete cascade,
  confirmation_id     text not null unique references confirmations,
  restaurant_id       text not null references restaurants,
  total               integer not null,
  address             text not null,
  eta_minutes         integer not null,
  placed_at           timestamptz not null,
  accepted_at         timestamptz not null,
  preparing_at        timestamptz not null,
  out_for_delivery_at timestamptz not null,
  delivered_at        timestamptz not null,
  cancelled_at        timestamptz
);
create index orders_user on orders (user_id, placed_at desc);

create table order_items (
  order_id text not null references orders on delete cascade,
  dish_id  text not null references dishes,
  name     text not null,
  price    integer not null, -- price when ordered
  quantity integer not null check (quantity > 0),
  added_by text[] not null default '{}',
  primary key (order_id, dish_id)
);

create table chat_messages (
  seq        bigint generated always as identity primary key,
  user_id    uuid not null references users on delete cascade,
  id         text not null,
  role       text not null check (role in ('user', 'assistant')),
  parts      jsonb not null,
  created_at timestamptz not null default now()
);
create index chat_messages_user on chat_messages (user_id, seq desc);
create index chat_messages_day on chat_messages (created_at) where role = 'user';

create table group_links (
  code       text primary key,
  user_id    uuid not null unique references users on delete cascade,
  expires_at timestamptz not null
);

-- The one place the travel formula exists: great-circle distance, 1.3 for real roads, 25 km/h city speed.
create function travel_minutes(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns integer language sql immutable as $$
  select ceil(
    2 * 6371 * asin(least(1, sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
    ))) * 1.3 / 25 * 60
  )::integer
$$;
