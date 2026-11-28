-- ============================================================================
-- ETERNIA – Zielschema für PostgreSQL 16+
-- ============================================================================
-- Das laufende Backend nutzt SQLite (node:sqlite) als eingebettete Datenbank,
-- weil in der Entwicklungs-Sandbox kein PostgreSQL läuft. Dieses Schema ist die
-- 1:1-Zielvorlage: Typen, JSONB und Constraints sind bereits PG-konform, sodass
-- der Umzug im Wesentlichen ein `pg_dump`-freier Neuaufbau + Importer ist.
--
-- Migration: server/scripts/migrate-sqlite-to-postgres.js (folgt in Phase 9)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Konten ---------------------------------------------------------------
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY DEFAULT 'a' || gen_random_uuid()::text,
  username      TEXT UNIQUE NOT NULL CHECK (username ~ '^[a-z0-9_]{3,20}$'),
  pass_hash     TEXT NOT NULL,              -- scrypt-Hash (hex)
  pass_salt     TEXT NOT NULL,              -- 16 Byte Salt (hex)
  created_at    BIGINT NOT NULL,
  banned        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE sessions (
  token         TEXT PRIMARY KEY,           -- 32 Byte Zufall (hex), nicht ratbar
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at    BIGINT NOT NULL,
  expires_at    BIGINT NOT NULL
);
CREATE INDEX idx_sessions_account ON sessions(account_id);
CREATE INDEX idx_sessions_expiry  ON sessions(expires_at);

-- Charaktere -----------------------------------------------------------
CREATE TABLE characters (
  id            TEXT PRIMARY KEY DEFAULT 'c' || gen_random_uuid()::text,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name          TEXT UNIQUE NOT NULL,
  class_id      TEXT NOT NULL,
  level         INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 100),
  xp            INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  hp            REAL,
  mp            REAL,
  gold          BIGINT NOT NULL DEFAULT 0 CHECK (gold >= 0),
  kills         INTEGER NOT NULL DEFAULT 0 CHECK (kills >= 0),
  pos_x         REAL NOT NULL DEFAULT 2,
  pos_z         REAL NOT NULL DEFAULT 8,
  quests_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  equip_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  inv_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
  potions_json  JSONB NOT NULL DEFAULT '{"hp":2,"mp":1}'::jsonb,
  created_at    BIGINT NOT NULL,
  updated_at    BIGINT NOT NULL
);
CREATE INDEX idx_characters_account ON characters(account_id);

-- Gilden ---------------------------------------------------------------
CREATE TABLE guilds (
  id         TEXT PRIMARY KEY DEFAULT 'g' || gen_random_uuid()::text,
  name       TEXT UNIQUE NOT NULL CHECK (char_length(name) BETWEEN 3 AND 24),
  leader_id  TEXT NOT NULL REFERENCES characters(id),
  created_at BIGINT NOT NULL
);

CREATE TABLE guild_members (
  guild_id     TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  rank         TEXT NOT NULL DEFAULT 'member'
               CHECK (rank IN ('leader','officer','member','recruit')),
  joined_at    BIGINT NOT NULL DEFAULT (extract(epoch from now())*1000)::bigint,
  PRIMARY KEY (guild_id, character_id)
);

-- Inventar zusätzlich relational (für Auktionshaus/Trades in Phase 11),
-- JSONB in `characters` bleibt die schnelle Laufzeitkopie.
CREATE TABLE items (
  id           TEXT PRIMARY KEY DEFAULT 'i' || gen_random_uuid()::text,
  owner_id     TEXT REFERENCES characters(id) ON DELETE CASCADE,
  slot         TEXT NOT NULL CHECK (slot IN ('weapon','armor','amulet')),
  rarity       TEXT NOT NULL,
  ilvl         INTEGER NOT NULL,
  stats_json   JSONB NOT NULL,
  name         TEXT NOT NULL,
  equipped     BOOLEAN NOT NULL DEFAULT FALSE,
  bound        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   BIGINT NOT NULL
);
CREATE INDEX idx_items_owner ON items(owner_id);

-- Marktplatz (Phase 11) ------------------------------------------------
CREATE TABLE auction_listings (
  id           TEXT PRIMARY KEY DEFAULT 'au' || gen_random_uuid()::text,
  seller_id    TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price        BIGINT NOT NULL CHECK (price > 0),
  created_at   BIGINT NOT NULL,
  expires_at   BIGINT NOT NULL,
  sold_to      TEXT REFERENCES characters(id)
);

-- Logs / Audit ---------------------------------------------------------
CREATE TABLE audit_log (
  id         BIGSERIAL PRIMARY KEY,
  at         BIGINT NOT NULL,
  kind       TEXT NOT NULL,
  account_id TEXT,
  detail     TEXT
);
CREATE INDEX idx_audit_at ON audit_log(at DESC);

-- Anti-Cheat-Auffälligkeiten (vom Zonen-Server gefüllt) -----------------
CREATE TABLE anticheat_events (
  id         BIGSERIAL PRIMARY KEY,
  at         BIGINT NOT NULL,
  account_id TEXT,
  kind       TEXT NOT NULL,
  detail     JSONB
);

-- Backups werden nicht per SQL, sondern per pg_dump + Objektspeicher gelöst.
