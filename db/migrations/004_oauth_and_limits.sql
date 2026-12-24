-- Assistants that connect with OAuth register themselves here. They are public clients: PKCE protects them, not a secret.
create table oauth_clients (
  id            text primary key,
  name          text not null,
  redirect_uris text[] not null,
  created_at    timestamptz not null default now()
);

-- One row per approval, for the minutes until the assistant exchanges it for a token. Only the hash of the code is stored.
create table oauth_codes (
  hash           text primary key,
  client_id      text not null references oauth_clients on delete cascade,
  user_id        uuid not null references users on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null,
  expires_at     timestamptz not null
);

-- Counts of public actions per caller and hour. The caller is a hash of their network address.
create table rate_limits (
  action text not null,
  caller text not null,
  hour   timestamptz not null,
  count  integer not null default 1,
  primary key (action, caller, hour)
);
