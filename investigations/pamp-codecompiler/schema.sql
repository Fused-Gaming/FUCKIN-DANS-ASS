-- PAMP / CodeCompiler case database (SQLite, node:sqlite)
-- Every row that comes from an outside source carries a source_id pointing at
-- the `sources` table, so each claim can be traced back to where it was retrieved.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS case_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Every external retrieval (web page, API response, RPC batch) is logged here.
CREATE TABLE IF NOT EXISTS sources (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL,            -- web-search | dexscreener | solana-rpc | x-api | manual
  locator       TEXT NOT NULL,            -- URL, endpoint or document name
  retrieved_utc TEXT NOT NULL,
  note          TEXT
);

-- Solana tokens whose name/symbol matches "PAMP". Name collisions are common,
-- so every candidate is recorded, not only the one judged primary.
CREATE TABLE IF NOT EXISTS candidate_tokens (
  mint            TEXT PRIMARY KEY,
  symbol          TEXT,
  name            TEXT,
  chain           TEXT NOT NULL DEFAULT 'solana',
  dex_id          TEXT,
  pair_address    TEXT,
  liquidity_usd   REAL,
  market_cap_usd  REAL,
  volume_h24_usd  REAL,
  pair_created_ms INTEGER,
  source_id       INTEGER REFERENCES sources(id),
  is_primary      INTEGER NOT NULL DEFAULT 0,
  notes           TEXT
);

CREATE TABLE IF NOT EXISTS token_profile (
  mint              TEXT PRIMARY KEY,
  decimals          INTEGER,
  supply_raw        TEXT,
  supply_ui         REAL,
  mint_authority    TEXT,                 -- NULL = authority revoked
  freeze_authority  TEXT,                 -- NULL = authority revoked
  source_id         INTEGER REFERENCES sources(id),
  fetched_utc       TEXT NOT NULL
);

-- Largest token accounts (top holders). Owner is the wallet; token_account is the SPL account.
CREATE TABLE IF NOT EXISTS token_holders (
  mint           TEXT NOT NULL,
  rank           INTEGER NOT NULL,
  token_account  TEXT NOT NULL,
  owner          TEXT,
  amount_ui      REAL,
  pct_supply     REAL,
  source_id      INTEGER REFERENCES sources(id),
  PRIMARY KEY (mint, rank)
);

CREATE TABLE IF NOT EXISTS mint_signatures (
  mint            TEXT NOT NULL,
  signature       TEXT NOT NULL,
  slot            INTEGER,
  block_time_utc  TEXT,
  err             TEXT,
  memo            TEXT,
  source_id       INTEGER REFERENCES sources(id),
  PRIMARY KEY (mint, signature)
);

-- Social accounts under review. Filled only with handles the operator supplies or
-- that a cited public source names. Nothing is inferred from name similarity.
CREATE TABLE IF NOT EXISTS social_accounts (
  handle        TEXT PRIMARY KEY,         -- without @
  platform      TEXT NOT NULL DEFAULT 'x',
  display_name  TEXT,
  role          TEXT,                     -- promoter | developer | token-related | unknown
  basis         TEXT,                     -- why this account is in scope (cite source)
  source_id     INTEGER REFERENCES sources(id),
  added_utc     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_posts (
  platform      TEXT NOT NULL,
  handle        TEXT NOT NULL,
  post_id       TEXT NOT NULL,
  created_utc   TEXT,
  text          TEXT,
  url           TEXT,
  is_reply      INTEGER,
  is_retweet    INTEGER,
  like_count    INTEGER,
  repost_count  INTEGER,
  reply_count   INTEGER,
  quote_count   INTEGER,
  view_count    INTEGER,
  source_id     INTEGER REFERENCES sources(id),
  PRIMARY KEY (platform, post_id)
);
