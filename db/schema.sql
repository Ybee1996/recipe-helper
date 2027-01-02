CREATE TABLE IF NOT EXISTS recipes (
  id text PRIMARY KEY,
  title text NOT NULL,
  protein text NOT NULL,
  source text NOT NULL,
  data jsonb NOT NULL,
  overlay jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE IF NOT EXISTS shopping_items (
  id text PRIMARY KEY,
  name text NOT NULL,
  qty text NOT NULL DEFAULT '',
  recipe_id text,
  recipe_title text,
  checked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  sort_key bigint
);

CREATE TABLE IF NOT EXISTS shopping_aisle_overrides (
  name_key text PRIMARY KEY,
  aisle text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS calendar_entries (
  id text PRIMARY KEY,
  recipe_id text NOT NULL,
  cook_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- portions to cook, when a plan set it
  serves integer,
  leftovers boolean NOT NULL DEFAULT false,
  UNIQUE (recipe_id, cook_date)
);

CREATE TABLE IF NOT EXISTS categories (
  id text PRIMARY KEY,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS price_pages (
  page text PRIMARY KEY,
  products jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS price_checks (
  shop text NOT NULL,
  item text NOT NULL,
  pack text NOT NULL,
  size double precision NOT NULL,
  pence integer NOT NULL,
  shown integer NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  -- shown was a guess, not the shop's own price
  guess boolean NOT NULL DEFAULT false,
  -- the suggested pack this was bought in place of
  instead_of text,
  -- free_range or organic
  standard text,
  PRIMARY KEY (shop, item, pack)
);
