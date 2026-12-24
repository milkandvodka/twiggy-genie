-- One row per call to a speech service. They cost money, so calls are counted against daily limits.
create table voice_usage (
  user_id    uuid not null references users on delete cascade,
  kind       text not null check (kind in ('listen', 'speak')),
  created_at timestamptz not null default now()
);
create index voice_usage_day on voice_usage (kind, created_at);
