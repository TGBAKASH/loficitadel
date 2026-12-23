-- LOFI CITADEL Embedded SQLite 3 WAL Schema (zero shared MongoDB!)
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS walrus_blobs (
  blob_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  owner_address TEXT,
  size_bytes INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  epoch_end INTEGER NOT NULL DEFAULT 5,
  entropy_score REAL NOT NULL DEFAULT 0.5,
  anchored_tx_digest TEXT,
  created_at_iso TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shield_audits (
  dossier_id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  grade TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  walrus_blob_id TEXT,
  created_at_iso TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS foundation_donations (
  id TEXT PRIMARY KEY,
  tx_digest TEXT UNIQUE NOT NULL,
  donor_address TEXT NOT NULL,
  amount_sui REAL NOT NULL,
  liters_funded REAL NOT NULL,
  source TEXT NOT NULL,
  target_site_id TEXT NOT NULL,
  certificate_blob_id TEXT,
  timestamp_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS trial_replays (
  replay_id TEXT PRIMARY KEY,
  walrus_blob_id TEXT,
  mode TEXT NOT NULL,
  player_address TEXT NOT NULL,
  winner TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at_iso TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_subscriptions (
  id TEXT PRIMARY KEY,
  channel_kind TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  event_filter TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at_iso TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  timestamp_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS indexer_cursors (
  stream_name TEXT PRIMARY KEY,
  cursor_value TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS relay_usage (
  ip_hash TEXT NOT NULL,
  day_key TEXT NOT NULL,
  sui_spent REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, day_key)
);

CREATE TABLE IF NOT EXISTS protocol_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at_iso TEXT NOT NULL
);
