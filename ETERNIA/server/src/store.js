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
import { makeEquipment, makeStackable } from './items.js';

/**
 * Startausrüstung und -vorräte je Klasse.
 *
 * Ohne sie startet jeder Charakter nackt: Das Inventar des Servers ist beim
 * Anlegen leer (`inv_json = '{}'`), und die Ausrüstung im Charakterfenster war
 * bisher reine Anzeige. Hier wird sie einmalig beim Anlegen wirklich vergeben.
 *
 * Die Werte bleiben bewusst bescheiden — ein gewöhnlicher Gegenstand je Platz,
 * zwei Heiltränke, ein Manatrank —, damit der erste Gegner fordernd bleibt.
 */
const STARTING_KITS = {
  warrior: { weapon: 'weapon', chest: 'chest', boots: 'boots' },
  paladin: { weapon: 'weapon', chest: 'chest', amulet: 'amulet' },
  mage: { weapon: 'weapon', chest: 'chest', ring: 'ring' },
  warlock: { weapon: 'weapon', chest: 'chest', amulet: 'amulet' },
  priest: { weapon: 'weapon', chest: 'chest', ring: 'ring' },
  druid: { weapon: 'weapon', chest: 'chest' },
  rogue: { weapon: 'weapon', chest: 'chest', boots: 'boots' },
  hunter: { weapon: 'weapon', chest: 'chest', boots: 'boots' }
};

/** Baut das Startinventar für eine Klasse (Objektform wie `inv_json`). */
function startingInventory(cls) {
  const kit = STARTING_KITS[cls] || STARTING_KITS.warrior;
  const equipment = {};
  // `makeEquipment(ilvl)` erzeugt einen gültigen Gegenstand mit Kennung,
  // Seltenheit und Werten — dieselbe Form, die auch Drops haben.
  for (const slot of Object.values(kit)) {
    if (equipment[slot]) continue;
    equipment[slot] = makeEquipment(1, { slot, rarity: 'common' });
  }
  const bag = new Array(48).fill(null);
  bag[0] = makeStackable('elixir_regen', 2);
  bag[1] = makeStackable('elixir_mana', 1);
  return { equipment, bag, bagFilter: 'all' };
}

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
  tag        TEXT NOT NULL DEFAULT 'GLD',
  leader_id  TEXT,
  motd       TEXT NOT NULL DEFAULT '',
  xp         INTEGER NOT NULL DEFAULT 0,
  gold       INTEGER NOT NULL DEFAULT 0,
  data_json  TEXT NOT NULL DEFAULT '{}',   -- Bank, Quest, Log
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id     TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  rank         TEXT NOT NULL DEFAULT 'member',
  joined_at    INTEGER NOT NULL DEFAULT 0,
  contributed  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, character_id)
);
CREATE INDEX IF NOT EXISTS idx_guild_member ON guild_members(character_id);

CREATE TABLE IF NOT EXISTS auctions (
  id            TEXT PRIMARY KEY,
  seller_id     TEXT NOT NULL,
  seller_name   TEXT NOT NULL,
  item_json     TEXT NOT NULL,
  start_price   INTEGER NOT NULL,
  buyout_price  INTEGER,
  last_bid      INTEGER,
  last_bidder   TEXT,
  last_bidder_name TEXT,
  bid_count     INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  ends_at       INTEGER NOT NULL,
  ended_at      INTEGER,
  final_price   INTEGER,
  cut           INTEGER,
  history_json  TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_auction_status ON auctions(status, ends_at);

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
      loot_json: "TEXT NOT NULL DEFAULT '[]'",       // Duplikatschutz-Register
      talents_json: "TEXT NOT NULL DEFAULT '{}'",    // Talente: activeSpec + allocation
      sockets_json: "TEXT NOT NULL DEFAULT '{}'",    // Sockel je Item
      professions_json: "TEXT NOT NULL DEFAULT '{}'",// Berufe
      reputation_json: "TEXT NOT NULL DEFAULT '{}'", // Ruf je Fraktion
      collectibles_json: "TEXT NOT NULL DEFAULT '{}'",// Mounts, Pets, Titel
      guild_id: 'TEXT',                              // Gilde
      arena_rating: 'INTEGER NOT NULL DEFAULT 1200',
      arena_wins: 'INTEGER NOT NULL DEFAULT 0',
      arena_losses: 'INTEGER NOT NULL DEFAULT 0',
      // Zyklus 6: Arena-Detailwertung, Bankfach, Erfolgsfortschritt
      arena_streak: 'INTEGER NOT NULL DEFAULT 0',
      arena_best: 'INTEGER NOT NULL DEFAULT 0',
      arena_matches: 'INTEGER NOT NULL DEFAULT 0',
      bank_json: "TEXT NOT NULL DEFAULT '{}'",
      achievements_json: "TEXT NOT NULL DEFAULT '{}'",
      titles_json: "TEXT NOT NULL DEFAULT '[]'",
      // Zyklus 8: in welcher Zone der Charakter steht. Ohne diese Spalte
      // landete jeder nach dem Ausloggen wieder in Ashenfall.
      zone_id: "TEXT NOT NULL DEFAULT 'ashenfall'",
      // Zyklus 11: Tode und Duellbilanz (für /töten und die Anzeige).
      deaths: 'INTEGER NOT NULL DEFAULT 0',
      duels_won: 'INTEGER NOT NULL DEFAULT 0',
      duels_lost: 'INTEGER NOT NULL DEFAULT 0',
      created_at_actual: 'INTEGER'
    };
    for (const [col, def] of Object.entries(want)) {
      if (!cols.includes(col)) {
        this.db.exec(`ALTER TABLE characters ADD COLUMN ${col} ${def}`);
      }
    }

    // Gilden-Erweiterung (Zyklus 6): Tag, MOTD, XP, Kasse, Bank/Quest als JSON
    const guildCols = this.db.prepare('PRAGMA table_info(guilds)').all().map(c => c.name);
    const guildWant = {
      tag: "TEXT NOT NULL DEFAULT 'GLD'",
      motd: "TEXT NOT NULL DEFAULT ''",
      xp: 'INTEGER NOT NULL DEFAULT 0',
      gold: 'INTEGER NOT NULL DEFAULT 0',
      data_json: "TEXT NOT NULL DEFAULT '{}'"
    };
    for (const [col, def] of Object.entries(guildWant)) {
      if (!guildCols.includes(col)) this.db.exec(`ALTER TABLE guilds ADD COLUMN ${col} ${def}`);
    }
    const memberCols = this.db.prepare('PRAGMA table_info(guild_members)').all().map(c => c.name);
    for (const [col, def] of Object.entries({ joined_at: 'INTEGER NOT NULL DEFAULT 0', contributed: 'INTEGER NOT NULL DEFAULT 0' })) {
      if (!memberCols.includes(col)) this.db.exec(`ALTER TABLE guild_members ADD COLUMN ${col} ${def}`);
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
      .run(id, accountId, clean, cls, now, now, JSON.stringify(startingInventory(cls)));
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
      lootRegister: safeParse(row.loot_json, []),
      talents: safeParse(row.talents_json, {}),
      sockets: safeParse(row.sockets_json, {}),
      professions: safeParse(row.professions_json, {}),
      reputation: safeParse(row.reputation_json, {}),
      collectibles: safeParse(row.collectibles_json, {}),
      guildId: row.guild_id || null,
      arenaRating: row.arena_rating ?? 1200,
      arenaWins: row.arena_wins ?? 0,
      arenaLosses: row.arena_losses ?? 0,
      arenaStreak: row.arena_streak ?? 0,
      arenaBest: row.arena_best ?? 0,
      arenaMatches: row.arena_matches ?? 0,
      bank: safeParse(row.bank_json, {}),
      achievements: safeParse(row.achievements_json, {}),
      titles: safeParse(row.titles_json, []),
      zoneId: row.zone_id || 'ashenfall',
      deaths: row.deaths ?? 0,
      duelsWon: row.duels_won ?? 0,
      duelsLost: row.duels_lost ?? 0,
      createdAt: row.created_at_actual || row.created_at || null
    };
  }

  /**
   * Spielstand speichern.
   * `inv`      = neues Inventarobjekt { equipment, bag, bagFilter }
   * `inventory`= alte flache Liste (nur Fallback, falls kein `inv` übergeben wird)
   */
  saveCharacter(char) {
    // Bevorzugt das neue Inventarobjekt. `invJson` ist der Name, unter dem
    // `loadCharacter` dasselbe Objekt zurückgibt — wer einen geladenen
    // Charakter unverändert speichert, darf sein Inventar nicht verlieren.
    // Rangfolge der Quellen:
    //  1. `inv`        — das neue Inventarobjekt (Server übergibt es so)
    //  2. `equip`/`inventory` — alte Felder; sie sind maßgeblich, wenn der
    //     Aufrufer sie mitschickt, auch wenn zusätzlich ein `invJson` aus
    //     `loadCharacter` stammt. Sonst würde eine Änderung an `equip`
    //     stillschweigend verpuffen.
    //  3. `invJson`    — der geladene Stand (unverändertes Zurückschreiben)
    let invObj = null;
    if (char.inv && char.inv.equipment) {
      invObj = char.inv;
    } else if (char.equip || char.inventory) {
      invObj = {
        equipment: char.equip || {},
        bag: (char.inventory || []).slice(0, 48),
        bagFilter: char.invJson?.bagFilter || 'all'
      };
    } else if (char.invJson && char.invJson.equipment) {
      invObj = char.invJson;
    }
    const invJson = JSON.stringify(invObj || { equipment: {}, bag: [], bagFilter: 'all' });
    const legacyEquip = invObj.equipment;
    const legacyBag = (invObj.bag || []).filter(Boolean);
    this.db.prepare(`UPDATE characters SET level=?, xp=?, hp=?, mp=?, gold=?, kills=?, pos_x=?, pos_z=?,
      quests_json=?, equip_json=?, inv_json=?, potions_json=?, mailbox_json=?, loot_json=?,
      talents_json=?, sockets_json=?, professions_json=?, reputation_json=?, collectibles_json=?,
      guild_id=?, arena_rating=?, arena_wins=?, arena_losses=?, arena_streak=?, arena_best=?,
      arena_matches=?, bank_json=?, achievements_json=?, titles_json=?, zone_id=?,
      deaths=?, duels_won=?, duels_lost=?, updated_at=?
      WHERE id=?`)
      .run(char.level, char.xp, Math.round(char.hp), Math.round(char.mp), char.gold, char.kills,
        char.x, char.z,
        JSON.stringify(char.quests || {}), JSON.stringify(legacyEquip),
        invJson, JSON.stringify(char.potions || {}),
        JSON.stringify(char.mailbox || []), JSON.stringify(char.lootRegister || []),
        JSON.stringify(char.talents || {}), JSON.stringify(char.sockets || {}),
        JSON.stringify(char.professions || {}), JSON.stringify(char.reputation || {}),
        JSON.stringify(char.collectibles || {}), char.guildId || null,
        char.arenaRating ?? 1200, char.arenaWins ?? 0, char.arenaLosses ?? 0,
        char.arenaStreak ?? 0, char.arenaBest ?? 0, char.arenaMatches ?? 0,
        JSON.stringify(char.bank || {}), JSON.stringify(char.achievements || {}),
        JSON.stringify(char.titles || []),
        char.zoneId || 'ashenfall',
        char.deaths ?? 0, char.duelsWon ?? 0, char.duelsLost ?? 0,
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

  /* ---------- Postfach (offline sicher) ---------- */

  /**
   * Etwas für einen Charakter hinterlegen, der gerade nicht verbunden ist.
   * Einträge sind JSON: { kind:'item', item } oder { kind:'gold', amount, text }.
   */
  pushMailbox(characterId, entry) {
    if (!characterId) return { ok: false, reason: 'no_character' };
    this.db.prepare('INSERT INTO mailbox (id, character_id, item_json, created_at) VALUES (?,?,?,?)')
      .run('mb' + crypto.randomUUID().slice(0, 12), characterId, JSON.stringify(entry), Date.now());
    return { ok: true };
  }

  /** Offene Postfach-Einträge abholen und als „zugestellt" markieren. */
  claimMailbox(characterId) {
    const rows = this.db.prepare('SELECT * FROM mailbox WHERE character_id = ? AND claimed_at IS NULL ORDER BY created_at ASC')
      .all(characterId);
    if (!rows.length) return [];
    const now = Date.now();
    const mark = this.db.prepare('UPDATE mailbox SET claimed_at = ? WHERE id = ?');
    for (const r of rows) mark.run(now, r.id);
    return rows.map(r => safeParse(r.item_json, null)).filter(Boolean);
  }

  /* ---------- Auktionen ---------- */

  saveAuction(a) {
    const existing = this.db.prepare('SELECT id FROM auctions WHERE id = ?').get(a.id);
    const values = [
      a.sellerId, a.sellerName, JSON.stringify(a.item), a.startPrice,
      a.buyoutPrice ?? null, a.lastBid ?? null, a.lastBidderId ?? null,
      a.lastBidderName ?? null, a.bidCount || 0, a.status, a.createdAt, a.endsAt,
      a.endedAt ?? null, a.finalPrice ?? null, a.cut ?? null,
      JSON.stringify(a.history || [])
    ];
    if (existing) {
      this.db.prepare(`UPDATE auctions SET seller_id=?, seller_name=?, item_json=?, start_price=?,
        buyout_price=?, last_bid=?, last_bidder=?, last_bidder_name=?, bid_count=?, status=?,
        created_at=?, ends_at=?, ended_at=?, final_price=?, cut=?, history_json=? WHERE id=?`)
        .run(...values, a.id);
    } else {
      this.db.prepare(`INSERT INTO auctions (seller_id, seller_name, item_json, start_price, buyout_price,
        last_bid, last_bidder, last_bidder_name, bid_count, status, created_at, ends_at, ended_at,
        final_price, cut, history_json, id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(...values, a.id);
    }
  }

  /** Aktive und kürzlich beendete Auktionen laden. */
  listAuctions({ includeEnded = false } = {}) {
    const rows = includeEnded
      ? this.db.prepare('SELECT * FROM auctions ORDER BY created_at DESC LIMIT 500').all()
      : this.db.prepare("SELECT * FROM auctions WHERE status = 'active' ORDER BY ends_at ASC").all();
    return rows.map(r => ({
      id: r.id, sellerId: r.seller_id, sellerName: r.seller_name,
      item: safeParse(r.item_json, null),
      startPrice: r.start_price, buyoutPrice: r.buyout_price,
      lastBid: r.last_bid, lastBidderId: r.last_bidder, lastBidderName: r.last_bidder_name,
      bidCount: r.bid_count, status: r.status,
      createdAt: r.created_at, endsAt: r.ends_at, endedAt: r.ended_at,
      finalPrice: r.final_price, cut: r.cut,
      history: safeParse(r.history_json, [])
    }));
  }

  /** Bestenliste aus der Charaktertabelle (Arena). */
  arenaLeaderboard(limit = 50) {
    return this.db.prepare(`SELECT id AS characterId, name, class_id AS cls, level,
      arena_rating, arena_wins, arena_losses FROM characters
      WHERE arena_wins > 0 OR arena_losses > 0
      ORDER BY arena_rating DESC, arena_wins DESC LIMIT ?`).all(limit);
  }

  /* ---------- Gilden ---------- */

  /** Gilde speichern (vollständiger Zustand inkl. Bank/Quest/Log). */
  saveGuild(guild) {
    const now = Date.now();
    const data = JSON.stringify({ bank: guild.bank || [], quest: guild.quest || null, log: guild.log || [], invites: guild.invites || [], applications: guild.applications || [] });
    const existing = this.db.prepare('SELECT id FROM guilds WHERE id = ?').get(guild.id);
    if (existing) {
      this.db.prepare(`UPDATE guilds SET name=?, tag=?, leader_id=?, motd=?, xp=?, gold=?, data_json=? WHERE id=?`)
        .run(guild.name, guild.tag, guild.leaderCharId || null, guild.motd || '', guild.xp || 0, guild.gold || 0, data, guild.id);
    } else {
      this.db.prepare(`INSERT INTO guilds (id, name, tag, leader_id, motd, xp, gold, data_json, created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(guild.id, guild.name, guild.tag, guild.leaderCharId || null, guild.motd || '', guild.xp || 0, guild.gold || 0, data, guild.createdAt || now);
    }
    // Mitglieder synchronisieren (einfachster konsistenter Weg: löschen + neu schreiben)
    this.db.prepare('DELETE FROM guild_members WHERE guild_id = ?').run(guild.id);
    const ins = this.db.prepare('INSERT INTO guild_members (guild_id, character_id, rank, joined_at, contributed) VALUES (?,?,?,?,?)');
    for (const m of guild.members || []) {
      // Ein Mitglied ohne Charakterzeile (z. B. gelöschter Charakter) darf das
      // Speichern der Gilde nicht blockieren — dann wird es übersprungen.
      try { ins.run(guild.id, m.charId, m.rank, m.joinedAt || 0, m.contributed || 0); }
      catch (e) { /* Fremdschlüssel: Mitglied existiert nicht mehr */ }
    }
    // guild_id auf den Charakteren nachziehen
    const ids = (guild.members || []).map(m => m.charId);
    this.db.prepare('UPDATE characters SET guild_id = NULL WHERE guild_id = ?').run(guild.id);
    for (const id of ids) {
      this.db.prepare('UPDATE characters SET guild_id = ? WHERE id = ?').run(guild.id, id);
    }
  }

  /** Alle Gilden laden (nach Serverneustart). */
  listGuilds() {
    return this.db.prepare('SELECT * FROM guilds ORDER BY created_at ASC').all().map(row => {
      const data = safeParse(row.data_json, {});
      const members = this.db.prepare(`SELECT m.character_id AS charId, c.name, m.rank, m.joined_at AS joinedAt,
        m.contributed FROM guild_members m LEFT JOIN characters c ON c.id = m.character_id
        WHERE m.guild_id = ?`).all(row.id);
      return {
        id: row.id, name: row.name, tag: row.tag, leaderCharId: row.leader_id,
        motd: row.motd, xp: row.xp, gold: row.gold,
        createdAt: row.created_at,
        bank: data.bank || [], quest: data.quest || null, log: data.log || [],
        invites: data.invites || [], applications: data.applications || [],
        members: members.map(m => ({ charId: m.charId, name: m.name || m.charId, rank: m.rank, joinedAt: m.joinedAt, contributed: m.contributed }))
      };
    });
  }

  deleteGuild(id) {
    this.db.prepare('UPDATE characters SET guild_id = NULL WHERE guild_id = ?').run(id);
    this.db.prepare('DELETE FROM guild_members WHERE guild_id = ?').run(id);
    this.db.prepare('DELETE FROM guilds WHERE id = ?').run(id);
  }

  guildByName(name) {
    return this.db.prepare('SELECT id, name, tag FROM guilds WHERE lower(name) = lower(?)').get(String(name || '')) || null;
  }

  /* ---------- Altes Gilden-Grundgerüst (Kompatibilität) ---------- */

  createGuild(name, leaderCharacterId) {
    const clean = String(name || '').trim();
    if (clean.length < 3 || clean.length > 24) throw new Error('invalid_guild_name');
    if (this.db.prepare('SELECT id FROM guilds WHERE name = ?').get(clean)) throw new Error('guild_exists');
    const id = 'g' + crypto.randomUUID().slice(0, 8);
    this.db.prepare('INSERT INTO guilds (id, name, tag, leader_id, created_at) VALUES (?,?,?,?,?)')
      .run(id, clean, 'GLD', leaderCharacterId, Date.now());
    this.db.prepare('INSERT INTO guild_members (guild_id, character_id, rank, joined_at) VALUES (?,?,?,?)')
      .run(id, leaderCharacterId, 'leader', Date.now());
    return { id, name: clean };
  }

  getGuildOf(characterId) {
    return this.db.prepare(`SELECT g.id, g.name, g.tag, m.rank FROM guild_members m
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
