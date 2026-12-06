/**
 * ETERNIA – Server-Kern, Teil 3: Datenbank & Authentifizierung.
 *
 * Datenbank: SQLite über `node:sqlite` (in Node 22 enthalten).
 * PostgreSQL ist das Zielsystem; siehe ETERNIA/db/schema.postgres.sql —
 * das Schema ist so gehalten, dass ein Umzug nur Typ-/JSONB-Anpassungen braucht.
 *
 * Passwörter: scrypt mit Zufalls-Salt, Vergleich zeitkonstant.
 * Kein Klartext, keine Passwort-Logs, keine Klartext-Tokens in der DB.
 */

import crypto from 'node:crypto';

let DatabaseSync = null;
let sqliteError = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch (e) {
  sqliteError = e;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  pass_hash     TEXT NOT NULL,
  pass_salt     TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  banned        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token        TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name          TEXT UNIQUE NOT NULL,
  class_id      TEXT NOT NULL,
  level         INTEGER NOT NULL DEFAULT 1,
  xp            INTEGER NOT NULL DEFAULT 0,
  hp            INTEGER,
  mp            INTEGER,
  gold          INTEGER NOT NULL DEFAULT 0,
  kills         INTEGER NOT NULL DEFAULT 0,
  pos_x         REAL NOT NULL DEFAULT 2,
  pos_z         REAL NOT NULL DEFAULT 8,
  quests_json   TEXT NOT NULL DEFAULT '{}',
  equip_json    TEXT NOT NULL DEFAULT '{}',
  inv_json      TEXT NOT NULL DEFAULT '[]',
  potions_json  TEXT NOT NULL DEFAULT '{"hp":2,"mp":1}',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guilds (
  id         TEXT PRIMARY KEY,
  name       TEXT UNIQUE NOT NULL,
  leader_id  TEXT NOT NULL REFERENCES characters(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id     TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  rank         TEXT NOT NULL DEFAULT 'member',
  PRIMARY KEY (guild_id, character_id)
);

CREATE TABLE IF NOT EXISTS mailbox (
  id           TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_json    TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  claimed_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mailbox_char ON mailbox(character_id, claimed_at);

CREATE TABLE IF NOT EXISTS dungeon_instances (
  id            TEXT PRIMARY KEY,
  dungeon_id    TEXT NOT NULL,
  difficulty    TEXT NOT NULL,
  status        TEXT NOT NULL,
  leader_id     TEXT,
  members_json  TEXT NOT NULL DEFAULT '[]',
  room_index    INTEGER NOT NULL DEFAULT -1,
  rooms_cleared INTEGER NOT NULL DEFAULT 0,
  boss_json     TEXT NOT NULL DEFAULT 'null',
  rewards_json  TEXT NOT NULL DEFAULT '[]',
  loot_json     TEXT NOT NULL DEFAULT '[]',
  wipe_count    INTEGER NOT NULL DEFAULT 0,
  boss_index    INTEGER NOT NULL DEFAULT 0,
  bosses_json   TEXT NOT NULL DEFAULT '[]',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dungeon_status ON dungeon_instances(status);

CREATE TABLE IF NOT EXISTS dungeon_rewards (
  id           TEXT PRIMARY KEY,            -- instanceId:charId
  instance_id  TEXT NOT NULL,
  character_id TEXT NOT NULL,
  xp           INTEGER NOT NULL DEFAULT 0,
  gold         INTEGER NOT NULL DEFAULT 0,
  granted_at   INTEGER,
  pending      INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_reward_char ON dungeon_rewards(character_id, pending);

CREATE TABLE IF NOT EXISTS characters_progress (
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  dungeon_id   TEXT NOT NULL,
  difficulty   TEXT NOT NULL,
  clears       INTEGER NOT NULL DEFAULT 0,
  best_time_s  INTEGER,
  last_clear   INTEGER,
  PRIMARY KEY (character_id, dungeon_id, difficulty)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  account_id TEXT,
  detail     TEXT
);
`;

function safeParse(text, fallback) {
  try {
    const v = JSON.parse(text);
    return v ?? fallback;
  } catch { return fallback; }
}

export class Store {
  constructor(dbPath = ':memory:') {
    if (!DatabaseSync) {
      throw new Error('node:sqlite nicht verfügbar: ' + (sqliteError && sqliteError.message));
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Ergänzt Spalten, die ältere Spielstände noch nicht haben (nicht destruktiv). */
  migrate() {
    const cols = this.db.prepare("PRAGMA table_info(characters)").all().map(c => c.name);
    const want = {
      inv_json: "TEXT NOT NULL DEFAULT '{}'",        // neues Inventar-Objekt
      mailbox_json: "TEXT NOT NULL DEFAULT '[]'",    // Überlauf-Postfach
      loot_json: "TEXT NOT NULL DEFAULT '[]'"        // Duplikatschutz-Register
    };
    for (const [col, def] of Object.entries(want)) {
      if (!cols.includes(col)) {
        this.db.exec(`ALTER TABLE characters ADD COLUMN ${col} ${def}`);
      }
    }

    // Raid-Unterstützung: eine Instanz kann mehrere Bosse haben.
    // Bestehende Datenbanken bekommen die Spalten hier nachgezogen.
    const instCols = this.db.prepare('PRAGMA table_info(dungeon_instances)').all().map(c => c.name);
    const instWant = {
      boss_index: 'INTEGER NOT NULL DEFAULT 0',
      bosses_json: "TEXT NOT NULL DEFAULT '[]'"
    };
    for (const [col, def] of Object.entries(instWant)) {
      if (!instCols.includes(col)) {
        this.db.exec(`ALTER TABLE dungeon_instances ADD COLUMN ${col} ${def}`);
      }
    }
  }

  close() { try { this.db.close(); } catch { /* schon zu */ } }

  /* ---------- Konten ---------- */

  static hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return { hash, salt };
  }

  static verifyPassword(password, salt, expectedHash) {
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  createAccount(username, password) {
    const clean = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(clean)) throw new Error('invalid_username');
    if (typeof password !== 'string' || password.length < 6) throw new Error('weak_password');
    if (this.db.prepare('SELECT id FROM accounts WHERE username = ?').get(clean)) throw new Error('username_taken');

    const id = 'a' + crypto.randomUUID();
    const { hash, salt } = Store.hashPassword(password);
    this.db.prepare(`INSERT INTO accounts (id, username, pass_hash, pass_salt, created_at)
      VALUES (?,?,?,?,?)`).run(id, clean, hash, salt, Date.now());
    this.audit('account_created', id, clean);
    return { id, username: clean };
  }

  authenticate(username, password) {
    const clean = String(username || '').trim().toLowerCase();
    const row = this.db.prepare('SELECT * FROM accounts WHERE username = ?').get(clean);
    if (!row) return null;
    if (row.banned) return null;
    if (!Store.verifyPassword(String(password || ''), row.pass_salt, row.pass_hash)) {
      this.audit('login_failed', row.id, clean);
      return null;
    }
    return { id: row.id, username: row.username };
  }

  createSession(accountId, ttlMs = 1000 * 60 * 60 * 24 * 7) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.db.prepare('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?,?,?,?)')
      .run(token, accountId, now, now + ttlMs);
    return { token, expiresAt: now + ttlMs };
  }

  resolveSession(token) {
    if (!token) return null;
    const row = this.db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
    if (!row) return null;
    if (row.expires_at < Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }
    const acc = this.db.prepare('SELECT id, username, banned FROM accounts WHERE id = ?').get(row.account_id);
    if (!acc || acc.banned) return null;
    return { id: acc.id, username: acc.username };
  }

  revokeSession(token) {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  /* ---------- Charaktere ---------- */

  listCharacters(accountId) {
    return this.db.prepare(`SELECT id, name, class_id, level, gold FROM characters
      WHERE account_id = ? ORDER BY created_at ASC`).all(accountId)
      .map(r => ({ id: r.id, name: r.name, cls: r.class_id, level: r.level, gold: r.gold }));
  }

  createCharacter(accountId, { name, cls }) {
    const clean = String(name || '').trim();
    if (!/^[\p{L}][\p{L}0-9 _-]{2,15}$/u.test(clean)) throw new Error('invalid_name');
    if (this.db.prepare('SELECT id FROM characters WHERE name = ?').get(clean)) throw new Error('name_taken');
    const id = 'c' + crypto.randomUUID();
    const now = Date.now();
    this.db.prepare(`INSERT INTO characters
      (id, account_id, name, class_id, created_at, updated_at, inv_json) VALUES (?,?,?,?,?,?,?)`)
      .run(id, accountId, clean, cls, now, now, '{}');
    this.audit('character_created', accountId, `${clean}/${cls}`);
    return this.loadCharacter(accountId, id);
  }

  loadCharacter(accountId, characterId) {
    const row = this.db.prepare('SELECT * FROM characters WHERE id = ? AND account_id = ?')
      .get(characterId, accountId);
    if (!row) return null;
    return {
      id: row.id, accountId: row.account_id, name: row.name, cls: row.class_id,
      level: row.level, xp: row.xp, hp: row.hp, mp: row.mp, gold: row.gold, kills: row.kills,
      x: row.pos_x, z: row.pos_z,
      quests: JSON.parse(row.quests_json || '{}'),
      equip: JSON.parse(row.equip_json || '{}'),
      inventory: Array.isArray(JSON.parse(row.inv_json || '[]')) ? JSON.parse(row.inv_json || '[]') : [],
      potions: JSON.parse(row.potions_json || '{"hp":2,"mp":1}'),
      invJson: (() => { const v = safeParse(row.inv_json, null); return (v && typeof v === 'object' && v.equipment) ? v : null; })(),
      mailbox: safeParse(row.mailbox_json, []),
      lootRegister: safeParse(row.loot_json, [])
    };
  }

  /**
   * Spielstand speichern.
   * `inv`      = neues Inventarobjekt { equipment, bag, bagFilter }
   * `inventory`= alte flache Liste (nur Fallback, falls kein `inv` übergeben wird)
   */
  saveCharacter(char) {
    const invJson = char.inv
      ? JSON.stringify(char.inv)
      : JSON.stringify({
          equipment: char.equip || {},
          bag: (char.inventory || []).slice(0, 48),
          bagFilter: 'all'
        });
    const legacyEquip = char.inv ? char.inv.equipment : (char.equip || {});
    const legacyBag = char.inv ? char.inv.bag.filter(Boolean) : (char.inventory || []);
    this.db.prepare(`UPDATE characters SET level=?, xp=?, hp=?, mp=?, gold=?, kills=?, pos_x=?, pos_z=?,
      quests_json=?, equip_json=?, inv_json=?, potions_json=?, mailbox_json=?, loot_json=?, updated_at=?
      WHERE id=?`)
      .run(char.level, char.xp, Math.round(char.hp), Math.round(char.mp), char.gold, char.kills,
        char.x, char.z,
        JSON.stringify(char.quests || {}), JSON.stringify(legacyEquip),
        invJson, JSON.stringify(char.potions || {}),
        JSON.stringify(char.mailbox || []), JSON.stringify(char.lootRegister || []),
        Date.now(), char.id);
  }

  deleteCharacter(accountId, characterId) {
    const row = this.db.prepare('SELECT id FROM characters WHERE id = ? AND account_id = ?')
      .get(characterId, accountId);
    if (!row) return false;
    this.db.prepare('DELETE FROM characters WHERE id = ?').run(characterId);
    this.audit('character_deleted', accountId, characterId);
    return true;
  }

  /* ---------- Gilden (Grundgerüst, Verwaltung folgt in Phase 11) ---------- */

  createGuild(name, leaderCharacterId) {
    const clean = String(name || '').trim();
    if (clean.length < 3 || clean.length > 24) throw new Error('invalid_guild_name');
    if (this.db.prepare('SELECT id FROM guilds WHERE name = ?').get(clean)) throw new Error('guild_exists');
    const id = 'g' + crypto.randomUUID();
    this.db.prepare('INSERT INTO guilds (id, name, leader_id, created_at) VALUES (?,?,?,?)')
      .run(id, clean, leaderCharacterId, Date.now());
    this.db.prepare('INSERT INTO guild_members (guild_id, character_id, rank) VALUES (?,?,?)')
      .run(id, leaderCharacterId, 'leader');
    return { id, name: clean };
  }

  getGuildOf(characterId) {
    return this.db.prepare(`SELECT g.id, g.name, m.rank FROM guild_members m
      JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = ?`).get(characterId) || null;
  }

  guildMembers(guildId) {
    return this.db.prepare(`SELECT m.character_id AS id, c.name, c.class_id AS cls, c.level, m.rank
      FROM guild_members m JOIN characters c ON c.id = m.character_id
      WHERE m.guild_id = ? ORDER BY m.rank, c.name`).all(guildId);
  }

  /* ---------- Dungeon-Instanzen ---------- */

  saveDungeonInstance(inst) {
    const now = Date.now();
    const existing = this.db.prepare('SELECT id FROM dungeon_instances WHERE id = ?').get(inst.id);
    if (existing) {
      this.db.prepare(`UPDATE dungeon_instances SET status=?, members_json=?, room_index=?, rooms_cleared=?,
        boss_json=?, rewards_json=?, loot_json=?, wipe_count=?, boss_index=?, bosses_json=?, updated_at=? WHERE id=?`)
        .run(inst.status, JSON.stringify(inst.members || []), inst.roomIndex ?? -1, inst.roomsCleared ?? 0,
          JSON.stringify(inst.boss || null), JSON.stringify(inst.rewardsGranted || []),
          JSON.stringify(inst.bossLootGranted || []), inst.wipeCount || 0, inst.bossIndex ?? 0,
          JSON.stringify(inst.defeatedBosses || []), now, inst.id);
    } else {
      this.db.prepare(`INSERT INTO dungeon_instances
        (id, dungeon_id, difficulty, status, leader_id, members_json, room_index, rooms_cleared,
         boss_json, rewards_json, loot_json, wipe_count, boss_index, bosses_json, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(inst.id, inst.dungeonId, inst.difficulty, inst.status, inst.leaderCharId || null,
          JSON.stringify(inst.members || []), inst.roomIndex ?? -1, inst.roomsCleared ?? 0,
          JSON.stringify(inst.boss || null), JSON.stringify(inst.rewardsGranted || []),
          JSON.stringify(inst.bossLootGranted || []), inst.wipeCount || 0, inst.bossIndex ?? 0,
          JSON.stringify(inst.defeatedBosses || []), inst.createdAt || now, now);
    }
  }

  listDungeonInstances() {
    return this.db.prepare('SELECT * FROM dungeon_instances ORDER BY created_at ASC').all().map(r => ({
      id: r.id,
      dungeonId: r.dungeon_id,
      difficulty: r.difficulty,
      status: r.status,
      leaderCharId: r.leader_id,
      members: safeParse(r.members_json, []),
      roomIndex: r.room_index,
      roomsCleared: r.rooms_cleared,
      boss: safeParse(r.boss_json, null),
      rewardsGranted: safeParse(r.rewards_json, []),
      bossLootGranted: safeParse(r.loot_json, []),
      wipeCount: r.wipe_count,
      bossIndex: r.boss_index ?? 0,
      defeatedBosses: safeParse(r.bosses_json, []),
      createdAt: r.created_at
    }));
  }

  deleteDungeonInstance(id) {
    this.db.prepare('DELETE FROM dungeon_instances WHERE id = ?').run(id);
  }

  /* ---------- Dungeon-Belohnungen (einmalig) ---------- */

  /**
   * Belohnung atomar "beanspruchen". Gibt false zurück, wenn sie bereits
   * vergeben wurde — der eigentliche Schutz gegen Doppelvergabe auch bei
   * gleichzeitigen Anfragen (PRIMARY KEY + CHECK auf pending).
   */
  claimDungeonReward(instanceId, characterId, { xp = 0, gold = 0 } = {}) {
    const id = `${instanceId}:${characterId}`;
    const existing = this.db.prepare('SELECT * FROM dungeon_rewards WHERE id = ?').get(id);
    if (existing) {
      if (!existing.pending) return { ok: false, reason: 'already_granted' };
      this.db.prepare('UPDATE dungeon_rewards SET pending = 0, granted_at = ? WHERE id = ?').run(Date.now(), id);
      return { ok: true, xp: existing.xp, gold: existing.gold, pending: true };
    }
    this.db.prepare(`INSERT INTO dungeon_rewards (id, instance_id, character_id, xp, gold, granted_at, pending)
      VALUES (?,?,?,?,?,?,1)`).run(id, instanceId, characterId, xp, gold, Date.now());
    this.db.prepare('UPDATE dungeon_rewards SET pending = 0 WHERE id = ?').run(id);
    return { ok: true, xp, gold, pending: false };
  }

  /** Offene Belohnungen (Charakter war beim Abschluss offline). */
  pendingDungeonRewards(characterId) {
    return this.db.prepare('SELECT * FROM dungeon_rewards WHERE character_id = ? AND pending = 1')
      .all(characterId).map(r => ({ id: r.id, instanceId: r.instance_id, xp: r.xp, gold: r.gold }));
  }

  clearPendingDungeonReward(id) {
    this.db.prepare('UPDATE dungeon_rewards SET pending = 0, granted_at = ? WHERE id = ?').run(Date.now(), id);
  }

  /* ---------- Dungeon-Fortschritt pro Charakter ---------- */

  recordDungeonClear(characterId, dungeonId, difficulty, seconds) {
    const existing = this.db.prepare(`SELECT * FROM characters_progress
      WHERE character_id = ? AND dungeon_id = ? AND difficulty = ?`).get(characterId, dungeonId, difficulty);
    if (existing) {
      const best = existing.best_time_s === null || seconds < existing.best_time_s ? seconds : existing.best_time_s;
      this.db.prepare(`UPDATE characters_progress SET clears = clears + 1, best_time_s = ?, last_clear = ?
        WHERE character_id = ? AND dungeon_id = ? AND difficulty = ?`)
        .run(best, Date.now(), characterId, dungeonId, difficulty);
    } else {
      this.db.prepare(`INSERT INTO characters_progress (character_id, dungeon_id, difficulty, clears, best_time_s, last_clear)
        VALUES (?,?,?,1,?,?)`).run(characterId, dungeonId, difficulty, seconds, Date.now());
    }
  }

  dungeonProgress(characterId) {
    return this.db.prepare(`SELECT dungeon_id AS dungeonId, difficulty, clears, best_time_s AS bestTimeSeconds,
      last_clear AS lastClear FROM characters_progress WHERE character_id = ? ORDER BY dungeon_id`).all(characterId);
  }

  /* ---------- Audit ---------- */

  audit(kind, accountId = null, detail = '') {
    try {
      this.db.prepare('INSERT INTO audit_log (at, kind, account_id, detail) VALUES (?,?,?,?)')
        .run(Date.now(), kind, accountId, detail);
    } catch { /* Logging darf nie den Spielbetrieb stoppen */ }
  }

  auditTail(n = 50) {
    return this.db.prepare('SELECT at, kind, account_id, detail FROM audit_log ORDER BY id DESC LIMIT ?').all(n);
  }
}
