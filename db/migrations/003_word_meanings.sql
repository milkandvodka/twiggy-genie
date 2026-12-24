-- What the model said a word means ("ghee" is dairy, "Bombay" is Mumbai). Asked once, then the same answer every time.
create table word_meanings (
  kind       text not null,
  word       text not null,
  means      text[] not null,
  created_at timestamptz not null default now(),
  primary key (kind, word)
);
