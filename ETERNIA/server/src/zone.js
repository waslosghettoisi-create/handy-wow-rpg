/**
 * ETERNIA – Server-Kern, Teil 2: Zonen-Simulation (autoritativer Spielzustand).
 *
 * Grundregel: Der Client schickt ABSICHTEN ("ich bewege mich nach X",
 * "ich caste Skill 0 auf Ziel Y"). Diese Simulation entscheidet, was daraus folgt.
 * Sie erzeugt alle Ereignisse (Schaden, Loot, XP, Tod, Respawn) und schickt sie
 * als Broadcast an die Clients. Kein Client-Ergebnis wird übernommen.
 */

import { WORLD_ZONES, START_ZONE, ENEMIES as ZONE_ENEMIES } from './zones.data.js';
import {
  CLASSES, ENEMIES, QUESTS, SPAWNS, BOSS_SPAWN, RARITIES,
  xpNeeded, applyXp, computeStats, mitigate, rollDamage, makeItem, itemScore, randomInt,
  TICK_MS, MAX_LEVEL, WORLD_HALF, PLAYER_SPEED, TOLERANCE,
  ATTACK_RANGE, ATTACK_ARC, MANA_REGEN, HP_REGEN, INVENTORY_SIZE, AGGRO_RADIUS, LEASH_RADIUS
} from './config.js';
import {
  BAG_SIZE, emptyInventoryState, migrateLegacyInventory, deriveStats,
  addItem, removeFromBag, splitStack, equipItem as invEquip, unequip as invUnequip,
  moveInBag, dropItem as invDrop, sortBag, setFilter, sellItem, sellEquipped,
  consumeItem, damageDurability, repairAll, rollLoot, grantLoot,
  inventoryView, findItem, canFit, allItems
} from './inventory.js';
import {
  socketBonus, socketsOf, jewelView, insertGem, removeGem, grindCost, rollGem, itemUid, GEMS, makeGemItem
} from './sockets.js';
import {
  generateContracts, contractsView, applyProgress, addReputation, FACTIONS, tierOf, factionDiscount
} from './contracts.js';
import {
  ACHIEVEMENTS, achievementOf, collectEvent, checkAchievements,
  achievementsView, bestiaryView, bestiaryBonus, collectiblesSummary, achievementValue
} from './collectibles.js';
import {
  bankDeposit as econBankDeposit, bankWithdraw as econBankWithdraw, bankDepositGold,
  bankWithdrawGold, bankExpand, bankView as econBankView, normalizeBank, BANK_RULES
} from './economy.js';
import {
  PROFESSIONS, PROFESSION_ORDER, GATHER_NODES, professionOf, recipeOf, canCraft, craft,
  gatherYield, rankOf, rankXpNeeded, professionXpFor, makeMaterial, materialCounts,
  professionView, MATERIALS
} from './professions.js';
import {
  talentModifiers, applyTalentStats, effectiveCost, effectiveCooldown,
  skillDamageMultiplier, learnTalent, canLearnTalent, allocationView, respecCost,
  TALENT_RULES, specsOf
} from './talents.js';

let entitySeq = 1;

/** Welcher Beruf gehört zu einem Sammelknoten? (Erz → Schmied, Kraut → Alchemie/Kräuterkunde) */
export function professionForNode(node) {
  // Akzeptiert Knotenobjekte ({ type }) und reine Typstrings ('ore_copper')
  const type = typeof node === 'string' ? node : (node?.type || '');
  if (type.startsWith('ore_')) return 'schmiedekunst';
  if (type.startsWith('herb_')) return 'alchemie';
  if (type.startsWith('hide_')) return 'lederverarbeitung';
  if (type.startsWith('essenz_')) return 'verzauberung';
  return null;                       // unbekannter Knoten hat keinen Beruf
}

export class Player {
  constructor({ accountId, characterId, name, cls, level = 1, xp = 0, hp = null, mp = null, gold = 0,
    equip = {}, inventory = [], potions = { hp: 2, mp: 1 }, quests = {}, kills = 0, x = 2, z = 8,
    inv = null, mailbox = [], lootRegister = [], talents = null, sockets = null,
    deaths = 0, duelsWon = 0, duelsLost = 0, createdAt = null,
    achievements = null, collectibles = null, titles = null, activeTitle = null, bank = null,
    professions = null, guildId = null, reputation = null,
    arenaRating = 1200, arenaWins = 0, arenaLosses = 0,
    arenaStreak = 0, arenaBest = 0, arenaMatches = 0, spec = null, zoneId = START_ZONE }) {
    this.id = 'p' + (entitySeq++);
    // In welcher Zone der Spieler steht. Wird beim Reisen umgesetzt
    // (`travelTo` in server.js) und beim Speichern mitgeschrieben.
    this.zoneId = zoneId;
    this.kind = 'player';
    this.accountId = accountId;
    this.characterId = characterId;
    this.name = name;
    this.cls = cls;
    this.level = level;
    this.xp = xp;
    this.gold = gold;
    // Neues Inventarsystem (8 Slots + 48 Plätze). Alte Felder bleiben als Alias erhalten.
    this.inv = (inv && inv.equipment) ? inv : migrateLegacyInventory(equip, inventory).inventory;
    // Defekte/leere Beutel (alte Spielstände) auf die volle Größe bringen,
    // sonst wäre jeder Kauf und jede Einlagerung sofort "inventory_full".
    if (!Array.isArray(this.inv.bag) || this.inv.bag.length < BAG_SIZE) {
      const fixed = migrateLegacyInventory(this.inv.equipment || {}, (this.inv.bag || []).filter(Boolean)).inventory;
      this.inv = { ...this.inv, bag: fixed.bag, bagFilter: this.inv.bagFilter || 'all' };
    }
    this.mailbox = Array.isArray(mailbox) ? mailbox : [];   // Überlauf / Postfach
    this.lootRegister = Array.isArray(lootRegister) ? lootRegister : []; // Duplikatschutz
    // Talente: { activeSpec, allocation: { specId: { talentId: rank } } }
    this.talents = talents && typeof talents === 'object'
      ? { activeSpec: talents.activeSpec || null, allocation: talents.allocation || {} }
      : { activeSpec: null, allocation: {} };
    // Sockel: { [itemUid]: [gemId, ...] }
    this.sockets = sockets && typeof sockets === 'object' ? sockets : {};
    // Berufe: { [professionId]: { rank, xp } }
    this.professions = professions && typeof professions === 'object' ? professions : {};
    this.guildId = guildId || null;
    this.reputation = reputation && typeof reputation === 'object' ? reputation : {};
    this.arenaRating = arenaRating;
    this.arenaWins = arenaWins;
    this.arenaStreak = arenaStreak;
    this.arenaBest = arenaBest || arenaRating;
    this.arenaMatches = arenaMatches;
    this.arenaLosses = arenaLosses;
    // Verträge (Zyklus 6): pro Zeitfenster generiert, Fortschritt serverseitig
    this.contracts = null;
    // Erfolge, Bestiary, Bank (Zyklus 6)
    this.achievements = achievements && typeof achievements === 'object'
      ? { completed: { ...(achievements.completed || {}) }, claimed: { ...(achievements.claimed || {}) } }
      : { completed: {}, claimed: {} };
    this.collectibles = collectibles && typeof collectibles === 'object' ? collectibles : {};
    this.titles = Array.isArray(titles) ? [...titles] : [];
    this.activeTitle = activeTitle || null;
    this.bank = bank && typeof bank === 'object' ? bank : {};
    // Talenteffekte (nur berechnet, nie vom Client gesetzt)
    this.talentMods = { mult: {}, stat: {}, skills: {}, onHit: {}, actives: [] };
    this.talentActives = [];
    this.potions = potions;
    this.quests = quests;
    this.kills = kills;
    // Tode zählen (für /töten und den Erfolg „heldenhaft"). Vorher gab es den
    // Zähler nur in den Erfolgen, nicht am Spieler — /töten konnte nicht lügen,
    // weil es den Befehl nicht gab.
    this.deaths = deaths || 0;
    this.duelsWon = duelsWon || 0;
    this.duelsLost = duelsLost || 0;
    this.createdAt = createdAt || Date.now();
    this.x = x; this.z = z; this.facing = 0;
    this.stats = deriveStats({ classDef: CLASSES[cls], level, inv: this.inv });
    // Alt-Felder (Prototyp-API) auf das neue Inventar abbilden
    this.equip = this.inv.equipment;
    this.inventory = this.inv.bag.filter(Boolean);
    this.hp = hp === null ? this.stats.hp : Math.min(hp, this.stats.hp);
    this.mp = mp === null ? this.stats.mp : Math.min(mp, this.stats.mp);
    // Sechs Klassenslots (0–5). Slot 3 ist im Kampf die Talentfähigkeit —
    // die Zuordnung passiert in `useSkill`, nicht hier.
    this.cooldowns = [0, 0, 0, 0, 0, 0];
    this.castLock = 0;
    this.atkCd = 0;
    this.buff = null;
    this.dead = false;
    this.inCombat = false;
    this.combatTimer = 0;
    this.settleDirty = false;   // Fortschritt geändert -> in DB schreiben
  }

  get maxHp() { return this.stats.hp; }
  // Alt-API: flache Ausrüstung / flacher Beutel ohne leere Plätze.
  // Als normale Eigenschaften (nicht als Accessor), damit der Konstruktor sie setzen kann;
  // nach dem Laden zeigen sie auf das neue Inventar.

  recalcStats() {
    // Sockeljuwelen fließen in die Attributaggregation ein (additiv).
    const socketAttr = socketBonus(Object.values(this.inv?.equipment || {}).filter(Boolean), this.sockets);
    const base = deriveStats({
      classDef: CLASSES[this.cls], level: this.level, inv: this.inv, socketBonusAttr: socketAttr
    });
    this.talentMods = talentModifiers({
      classId: this.cls, allocation: this.talents?.allocation || {}, activeSpec: this.talents?.activeSpec || null
    });
    this.talentActives = this.talentMods.actives || [];
    // Talente kommen NACH der Attributsrechnung obendrauf — die Basisformel
    // bleibt unverändert, dadurch bleiben alle Paritätstests gültig.
    this.stats = applyTalentStats(base, this.talentMods);
    this.hp = Math.min(this.hp, this.stats.hp);
    this.mp = Math.min(this.mp, this.stats.mp);
  }

  /** Talentmodifikatoren (immer vorhanden, auch ohne geskillte Talente). */
  get mods() { return this.talentMods || { mult: {}, stat: {}, skills: {}, onHit: {}, actives: [] }; }
}

export class Enemy {
  constructor(type, x, z, spawnRef = null) {
    // Zonen-Gegner zuerst: `config.js#ENEMIES` kennt nur die vier Typen der
    // Startzone, die Fernstraßen haben eigene (Frostwolf, Skorpion …).
    const def = ZONE_ENEMIES[type] || ENEMIES[type];
    this.id = 'e' + (entitySeq++);
    this.kind = 'enemy';
    this.type = type;
    this.name = def.name;
    this.maxHp = def.hp;
    this.hp = def.hp;
    this.x = x; this.z = z;
    this.spawnX = x; this.spawnZ = z;
    this.facing = 0;
    this.aggro = false;
    this.dead = false;
    this.atkTimer = Math.random() * 1.0;
    this.stun = 0;
    this.slow = 0;
    this.burn = 0;
    this.burnDps = 0;
    this.summonTimer = 8;
    this.summoned = false;
    this.wanderTimer = 0;
    this.wx = x; this.wz = z;
    this.respawnIn = 0;
    this.spawnRef = spawnRef;
  }
  get isBoss() { return !!ENEMIES[this.type].boss; }
  get def() { return ZONE_ENEMIES[this.type] || ENEMIES[this.type]; }
}

export class ZoneServer {
  /**
   * @param {object} deps
   * @param {(event:object)=>void} deps.broadcast – schickt Ereignis an alle Clients der Zone
   * @param {(player:Player, event:object)=>void} [deps.send]
   * @param {(player:Player)=>void} [deps.persist] – Spielstand sichern (Debounce macht der Aufrufer)
   */
  constructor({ broadcast = () => {}, send = () => {}, persist = () => {},
                zoneId = 'ashenfall', groupMemberIds = null } = {}) {
    // Zusatzdaten der Zone (Gegner, Übergänge, Startpunkt). Die Startzone
    // kommt aus `zones.data.js`, das aus den Clientdaten erzeugt wird; fällt
    // die Kennung durch, bleibt der alte feste Spawnsatz als Notnagel.
    this.zoneDef = WORLD_ZONES.find(z => z.id === zoneId) || null;
    this.zoneId = this.zoneDef ? zoneId : START_ZONE;
    this.broadcast = broadcast;
    this.send = send;
    this.persist = persist;
    // Optionaler Haken auf den SocialHub: charId -> [charIds der Gruppenmitglieder inkl. selbst].
    // Ohne Haken bleibt das Verhalten "jeder bekommt seine eigenen Drops".
    this.groupMemberIds = typeof groupMemberIds === 'function' ? groupMemberIds : null;
    this.players = new Map();     // id -> Player
    this.enemies = new Map();     // id -> Enemy
    this.spawns = [];             // {x,z,type,enemyId,respawnIn}
    this.boss = null;
    this.tick = 0;
    this.eventLog = [];           // kurzer Ereignisverlauf (Debug/Anti-Cheat-Nachvollziehbarkeit)
    this.instances = null;        // wird von server.js gesetzt (DungeonManager)
    this.initSpawns();
  }

  /* ================= SPAWNS ================= */

  initSpawns() {
    // Mit Zonendaten: der Spawnsatz der Zone. Bosse bekommen eine eigene
    // Liste, weil sie über den Bosszyklus laufen (ein Boss, nicht viele).
    const list = this.zoneDef ? this.zoneDef.spawns : SPAWNS;
    for (const sp of list) {
      if (sp.boss) continue;
      const e = new Enemy(sp.type, sp.x, sp.z);
      this.enemies.set(e.id, e);
      this.spawns.push({ x: sp.x, z: sp.z, type: sp.type, enemyId: e.id, respawnIn: 0 });
    }
    this.bossSpawnPoint = this.zoneDef
      ? (this.zoneDef.spawns.find(sp => sp.boss) || null)
      : BOSS_SPAWN;
  }

  /**
   * Alle Übergänge dieser Zone: `{ to, x, z, blocked }`.
   *
   * `blocked` ist gesetzt, wenn die Zielzone eine höhere Empfehlung hat als
   * der Spieler Stufen — die Reise ist dann **gesperrt**, nicht verboten:
   * Der Client zeigt den Hinweis, der Server weist die Absicht ab.
   * Ashenfall hat keine Sperre; sonst käme niemand aus der Startzone.
   */
  linksFor(player) {
    if (!this.zoneDef) return [];
    return this.zoneDef.links.map((l) => {
      const target = WORLD_ZONES.find(z => z.id === l.to);
      const need = target ? target.recommendedLevel : 1;
      const minimum = Math.max(1, need - 2);   // zwei Stufen Nachsicht
      return {
        to: l.to, name: target?.name || l.to, x: l.x, z: l.z,
        level: need, blocked: (player?.level || 1) < minimum
      };
    });
  }

  /** Startpunkt der Zone (Stadt, sonst Mitte). */
  get startPoint() {
    if (this.zoneDef?.start) return this.zoneDef.start;
    return { x: 0, z: 26 };
  }

  spawnBoss() {
    if (this.boss && !this.boss.dead) return this.boss;
    const point = this.bossSpawnPoint || BOSS_SPAWN;
    if (!point) return null;
    const e = new Enemy(point.type, point.x, point.z);
    this.enemies.set(e.id, e);
    this.boss = e;
    this.emit({ t: 'boss_spawn', id: e.id, hp: e.hp });
    return e;
  }

  /* ================= SPIELER ================= */

  addPlayer(player) {
    this.players.set(player.id, player);
    // Startgegner im Umkreis aktivieren
    this.emit({
      t: 'player_join', id: player.id, name: player.name, cls: player.cls, level: player.level,
      x: player.x, z: player.z, hp: player.hp, maxHp: player.maxHp
    });
    this.sendSnapshot(player);
    return player;
  }

  removePlayer(player) {
    this.players.delete(player.id);
    this.emit({ t: 'player_leave', id: player.id });
  }

  getPlayer(id) { return this.players.get(id); }

  /** Suche per Charakter-ID (Instanzen rechnen mit Char-IDs, nicht Player-IDs). */
  findPlayerByCharacterId(charId) {
    for (const p of this.players.values()) if (p.characterId === charId) return p;
    return null;
  }

  /** Rüstungsminderung als eigene Methode, damit Instanzen sie mitbenutzen. */
  mitigateFor(player, rawDamage, armorOverride = null) {
    const armor = armorOverride === null ? player.stats.arm : armorOverride;
    return mitigate(rawDamage, armor);
  }

  /** Ereignis an alle Mitglieder EINER Instanz. */
  emitToInstance(inst, event) {
    this.eventLog.push(event);
    if (this.eventLog.length > 400) this.eventLog.shift();
    for (const charId of inst.members.keys()) {
      const p = this.findPlayerByCharacterId(charId);
      if (p) this.send(p, event);
    }
  }

  sendToPlayer(player, event) { this.send(player, event); }

  /** Vollständiger Snapshot für einen Spieler (Weltzustand + eigener Charakter) */
  sendSnapshot(player) {
    this.send(player, {
      t: 'snapshot',
      serverTime: Date.now(),
      you: this.selfView(player),
      players: [...this.players.values()].filter(p => p !== player).map(p => this.publicView(p)),
      enemies: [...this.enemies.values()].filter(e => !e.dead).map(e => this.enemyView(e)),
      quests: player.quests
    });
  }

  selfView(p) {
    return {
      id: p.id, characterId: p.characterId, name: p.name, cls: p.cls, level: p.level,
      xp: p.xp, xpNext: xpNeeded(p.level), hp: p.hp, mp: p.mp, maxHp: p.maxHp, maxMp: p.stats.mp,
      gold: p.gold, stats: p.stats, potions: p.potions, quests: p.quests, kills: p.kills, dead: p.dead,
      cooldowns: p.cooldowns, buff: p.buff,
      hots: (p.hots || []).map(h => ({ remaining: Math.round(h.remaining * 10) / 10, perSecond: h.perSecond })),
      barkskin: p.barkskin ? Math.round(p.barkskin.time * 10) / 10 : 0,
      instanceId: p.instanceId || null,
      inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }),
      mailboxCount: p.mailbox.length,
      // Talente (Zyklus 6): aktive Spec + Talentfähigkeiten + passive Boni
      activeSpec: p.talents?.activeSpec || null,
      talentActives: (p.talentActives || []).map(a => ({ id: a.id, name: a.name, icon: a.icon, cost: a.cost, cd: a.cd })),
      talentBonus: {
        dmgPct: p.mods?.mult?.dmg || 0,
        hastePct: p.mods?.mult?.haste || 0,
        healPct: p.mods?.mult?.healPower || 0
      },
      talentCooldowns: p.talentCooldowns || {},
      absorb: p.absorb ? Math.round(p.absorb.amount) : 0,
      talentBuff: p.talentBuff ? { id: p.talentBuff.id, time: Math.round(p.talentBuff.time * 10) / 10 } : null
    };
  }

  publicView(p) {
    return { id: p.id, name: p.name, cls: p.cls, level: p.level, x: p.x, z: p.z, facing: p.facing, hp: p.hp, maxHp: p.maxHp };
  }

  enemyView(e) {
    return { id: e.id, type: e.type, name: e.name, x: e.x, z: e.z, facing: e.facing, hp: e.hp, maxHp: e.maxHp, aggro: e.aggro };
  }

  /* ================= TALENT-AUSLÖSER IM KAMPF ================= */

  /**
   * Passive Talenteffekte nach einem Treffer anwenden.
   * Wird von damageEnemy (Spieler trifft Gegner) und hurtPlayer aufgerufen.
   */
  applyOnHit(player, { crit = false, amount = 0, spell = false } = {}) {
    const onHit = player.mods?.onHit || {};
    if (crit && onHit.critHealPct) {
      this.healPlayer(player, player.maxHp * onHit.critHealPct, {});
    }
    if (spell && onHit.spellLeech && amount > 0) {
      this.healPlayer(player, amount * onHit.spellLeech, {});
    }
    return true;
  }

  /** Zusatzschaden durch Talentboni (unter 35 % Leben, Verwundbarkeit). */
  /** Bestiary-Bonus: Schaden gegen einen Gegnertyp (aus Sammelzähler). */
  bestiaryReward(player, enemyType, gold) {
    const b = bestiaryBonus(player.collectibles, enemyType);
    return {
      ...b,
      gold: b.lootBonus > 0 ? Math.round(gold * (1 + b.lootBonus)) : gold
    };
  }

  talentDamageBonus(player, enemy) {
    let mult = 1;
    const onHit = player.mods?.onHit || {};
    if (onHit.lowHpBonus && player.maxHp > 0 && player.hp / player.maxHp <= (onHit.threshold || 0.35)) {
      mult += onHit.lowHpBonus;
    }
    if (enemy && enemy.vulnerable && enemy.vulnerable.time > 0) {
      mult += enemy.vulnerable.bonus || 0;
    }
    if (player.talentBuff?.damageBonus) mult += player.talentBuff.damageBonus;
    return mult;
  }

  /* ================= EREIGNISSE ================= */

  emit(event) {
    this.eventLog.push(event);
    if (this.eventLog.length > 400) this.eventLog.shift();
    this.broadcast(event);
  }

  emitTo(player, event) {
    this.eventLog.push(event);
    this.send(player, event);
  }

  /* ================= BEWEGUNG (anti-cheat) ================= */

  /**
   * Client meldet Zielposition. Server prüft die maximale Geschwindigkeit.
   * Rückgabe: angenommene Position (Client korrigiert sich darauf).
   */
  movePlayer(player, x, z, dtMs = TICK_MS) {
    if (player.dead) return { ok: false, x: player.x, z: player.z };
    if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, x: player.x, z: player.z };

    const maxStep = PLAYER_SPEED * player.stats.speed * (dtMs / 1000) * TOLERANCE + 0.05;
    const dx = x - player.x, dz = z - player.z;
    const dist = Math.hypot(dx, dz);

    if (dist > maxStep) {
      // Unplausibel schnell -> Client korrigieren, Position nicht übernehmen
      this.emitTo(player, { t: 'correction', x: player.x, z: player.z, reason: 'speed' });
      this.emit({ t: 'anticheat', kind: 'speed', player: player.id, reported: +dist.toFixed(2), max: +maxStep.toFixed(2) });
      return { ok: false, x: player.x, z: player.z };
    }
    player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, x));
    player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, z));
    if (dist > 0.01) player.facing = Math.atan2(dx, dz);
    return { ok: true, x: player.x, z: player.z };
  }

  /* ================= KAMPF ================= */

  basicAttack(player) {
    if (player.dead || player.atkCd > 0) return { ok: false, reason: 'cooldown' };
    const cls = CLASSES[player.cls];
    player.atkCd = 0.42 / (player.stats.speed || 1);
    const range = cls.attackRange || ATTACK_RANGE;

    // Nächsten Gegner ins Visier nehmen (Prototyp: aimAtNearest)
    let target = null, best = 4.6;
    for (const e of this.enemies.values()) {
      if (e.dead || !this.canTarget(player, e)) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d < best) { best = d; target = e; }
    }
    if (target) player.facing = Math.atan2(target.x - player.x, target.z - player.z);

    const hits = [];
    for (const e of this.enemies.values()) {
      if (e.dead || !this.canTarget(player, e)) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > range + 0.45) continue;
      const a = Math.atan2(e.x - player.x, e.z - player.z);
      let diff = Math.abs(((a - player.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (diff > ATTACK_ARC / 2) continue;
      const r = this.damageEnemy(player, e, player.stats.dmg);
      hits.push(r);
    }
    this.emit({ t: 'attack', id: player.id, facing: player.facing, hits });
    return { ok: true, hits };
  }

  /** Talent-Skill für einen Slot (1 Talent-Slot je Charakter, Index 3). */
  talentSkillAt(player, slot) {
    if (slot !== 3) return null;
    return (player.talentActives || [])[0] || null;
  }

  /**
   * Grundangriff auf einen **Spieler** (Duell / PvP-Zone).
   *
   * Warum das nicht in `basicAttack` steckt: Dort wird gegen Gegner in einem
   * Bogen getroffen, mit Gegner-Reichweite und Gegner-Rüstung. Spieler haben
   * eine eigene Rüstungsrechnung, Eigenschutz und Duellregeln. Zwei Wege sind
   * hier richtig — sie teilen sich nur `hurtPlayer`.
   */
  attackPlayer(source, targetName) {
    const target = [...this.players.values()].find(p => p.name === targetName && p !== source);
    if (!target) return { ok: false, reason: 'player_not_found' };
    if (!this.canAttackPlayer(source, target)) return { ok: false, reason: 'no_pvp' };
    if (source.atkCd > 0) return { ok: false, reason: 'cooldown' };
    const dist = Math.hypot(target.x - source.x, target.z - source.z);
    const range = (CLASSES[source.cls]?.attackRange || ATTACK_RANGE) + 0.6;
    if (dist > range) return { ok: false, reason: 'out_of_range', distance: Math.round(dist * 10) / 10 };
    source.facing = Math.atan2(target.x - source.x, target.z - source.z);
    source.atkCd = 0.42 / (source.stats.speed || 1);
    const res = this.hurtPlayerByPlayer(source, target, source.stats.dmg);
    if (!res.ok) return res;
    return { ok: true, ...res, target: target.name, range };
  }

  /**
   * Fähigkeitsplatz → Fähigkeit.
   *
   * Die Belegung ist Absicht und steht nur hier:
   *   0–2  Grundfähigkeiten der Klasse (jede Klasse hat sie)
   *   3    Talentfähigkeit (aus dem Talentbaum, oft noch nicht freigeschaltet)
   *   4–5  weitere Klassenfähigkeiten (Leiste über `data/skills.js`)
   * Vorher endete die Leiste bei 3 Plätzen — mit zwei Fähigkeiten je Klasse
   * wäre das Spiel nach zehn Minuten ausgeschöpft gewesen.
   */
  skillAt(player, slot) {
    const cls = CLASSES[player.cls];
    if (!cls) return null;
    if (!Number.isInteger(slot) || slot < 0 || slot > 5) return null;
    if (slot <= 2) return cls.skills[slot] || null;
    if (slot === 3) return null;                     // Talent, siehe useTalentSkill
    return cls.skills[slot - 1] || null;              // 4 → skills[3], 5 → skills[4]
  }

  useSkill(player, slot) {
    const cls = CLASSES[player.cls];
    // Slot 3 = Talentfähigkeit (nur wenn ein aktives Talent geskillt ist)
    if (slot === 3) return this.useTalentSkill(player);
    const baseSkill = this.skillAt(player, slot);
    if (!baseSkill) return { ok: false, reason: 'unknown_skill' };
    const skill = {
      ...baseSkill,
      cost: effectiveCost(baseSkill, player.mods),
      cd: effectiveCooldown(baseSkill, player.mods)
    };
    if (player.dead) return { ok: false, reason: 'dead' };
    if (player.cooldowns[slot] > 0) return { ok: false, reason: 'cooldown', left: player.cooldowns[slot] };
    if (player.mp < skill.cost) return { ok: false, reason: 'mana' };
    if (player.castLock > 0) return { ok: false, reason: 'casting' };
    if (player.stun > 0) { player.stun = Math.max(0, player.stun); return { ok: false, reason: 'stunned' }; }
    if (player.silenced) { player.silenced = false; return { ok: false, reason: 'silenced' }; }
    if (player.instanceId && this.instances) {
      const inst = this.instances.get(player.instanceId);
      if (inst && inst.isSilenced(player)) return { ok: false, reason: 'silenced' };
    }

    player.mp -= skill.cost;
    player.cooldowns[slot] = skill.cd;
    player.castLock = 0.25;

    const result = { skill: skill.id, effects: [] };
    // Talentboni auf diesen Klassenskill (Schaden, Betäubung, Heilung …)
    const skillMods = player.mods?.skills?.[skill.id] || {};
    const dmgMult = skillDamageMultiplier(skill.id, player.mods);
    const dmgBase = player.stats.dmg * dmgMult;
    const near = (radius) => [...this.enemies.values()].filter(e =>
      !e.dead && this.canTarget(player, e) && Math.hypot(e.x - player.x, e.z - player.z) <= radius);

    switch (skill.id) {
      case 'whirlwind': {
        for (const e of near(3.6)) result.effects.push(this.damageEnemy(player, e, dmgBase * 1.15, { stun: 0.35 }));
        break;
      }
      case 'shieldbash': {
        const fwdX = Math.sin(player.facing), fwdZ = Math.cos(player.facing);
        const startX = player.x, startZ = player.z;
        player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.x + fwdX * 3.4));
        player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.z + fwdZ * 3.4));
        result.dash = { fromX: startX, fromZ: startZ, toX: player.x, toZ: player.z };
        for (const e of [...this.enemies.values()].filter(e2 => !e2.dead && this.canTarget(player, e2) &&
          Math.hypot(e2.x - player.x, e2.z - player.z) <= 3.0)) {
          result.effects.push(this.damageEnemy(player, e, dmgBase * 1.5, { stun: 1.4 }));
        }
        break;
      }
      case 'warcry': {
        player.buff = { id: 'warcry', time: 10, dmgMult: 1.45 };
        this.healPlayer(player, player.maxHp * 0.15);
        for (const e of near(6)) e.aggro = true;
        break;
      }
      case 'fireball': {
        const target = this.nearestEnemy(player, 14);
        if (target) player.facing = Math.atan2(target.x - player.x, target.z - player.z);
        // Der Feuerball trifft sofort das Hauptziel, AoE-Hälfte auf Umgebung
        if (target) {
          result.effects.push(this.damageEnemy(player, target, dmgBase * 2.6, { burn: 1 }));
          for (const e of [...this.enemies.values()]) {
            if (e.dead || e === target || !this.canTarget(player, e)) continue;
            if (Math.hypot(e.x - target.x, e.z - target.z) <= 2.2) {
              result.effects.push(this.damageEnemy(player, e, dmgBase * 1.3, { burn: 1 }));
            }
          }
        }
        break;
      }
      case 'frostnova': {
        for (const e of near(6.5)) result.effects.push(this.damageEnemy(player, e, dmgBase * 1.3, { slow: 3 }));
        break;
      }
      case 'blink': {
        const fwdX = Math.sin(player.facing) || 0, fwdZ = Math.cos(player.facing) || -1;
        const fromX = player.x, fromZ = player.z;
        player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.x + fwdX * 6.5));
        player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.z + fwdZ * 6.5));
        result.dash = { fromX, fromZ, toX: player.x, toZ: player.z };
        break;
      }
      case 'knives': {
        const target = this.nearestEnemy(player, 14);
        if (target) player.facing = Math.atan2(target.x - player.x, target.z - player.z);
        for (let i = -1; i <= 1; i++) {
          const a = player.facing + i * 0.22;
          const dirX = Math.sin(a), dirZ = Math.cos(a);
          for (const e of [...this.enemies.values()]) {
            if (e.dead || !this.canTarget(player, e)) continue;
            const relX = e.x - player.x, relZ = e.z - player.z;
            const along = relX * dirX + relZ * dirZ;
            if (along <= 0 || along > 9) continue;
            const perp = Math.abs(relX * dirZ - relZ * dirX);
            if (perp > 1.1) continue;
            result.effects.push(this.damageEnemy(player, e, dmgBase * 0.85));
          }
        }
        break;
      }
      case 'shadowstep': {
        const target = this.nearestEnemy(player, 12);
        const fromX = player.x, fromZ = player.z;
        if (target) {
          const awayX = player.x - target.x, awayZ = player.z - target.z;
          const len = Math.hypot(awayX, awayZ) || 1;
          player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, target.x + (awayX / len) * 1.3));
          player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, target.z + (awayZ / len) * 1.3));
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 1.6));
        } else {
          player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.x + Math.sin(player.facing) * 4));
          player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.z + Math.cos(player.facing) * 4));
        }
        result.dash = { fromX, fromZ, toX: player.x, toZ: player.z };
        break;
      }
      case 'poison': {
        player.buff = { id: 'poison', time: 8, dmgMult: 1.2 };
        for (const e of near(4)) result.effects.push(this.damageEnemy(player, e, dmgBase * 0.6, { burn: 1 }));
        break;
      }
      /* ---------- Zyklus 4: Paladin ---------- */
      case 'holystrike': {
        const target = this.nearestEnemy(player, 4.5);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 1.8));
        }
        // Heiliger Stoß heilt zusätzlich leicht (Tank-Sustain)
        result.heal = this.healPlayer(player, player.maxHp * (0.06 + (skillMods.selfHealPct || 0)), { skillId: 'holystrike', source: player });
        break;
      }
      case 'consecration': {
        // Weihe: Flächenschaden um den Spieler + Gruppe heilen
        for (const e of near(5)) result.effects.push(this.damageEnemy(player, e, dmgBase * 0.9));
        result.groupHeal = this.healGroup(player, player.maxHp * 0.08, 25, { skillId: 'consecration' });
        break;
      }
      case 'layhands': {
        // Handauflegen: stärkste Heilung im Spiel, heilt das schwächste Gruppenmitglied
        const ally = this.lowestHealthAlly(player, 30) || player;
        const amount = Math.round(ally.maxHp * (0.55 + (skillMods.healPct || 0)));
        const healed = this.healPlayer(ally, amount, { skillId: 'layhands', source: player });
        result.healTarget = { id: ally.id, name: ally.name, amount: healed };
        break;
      }

      /* ---------- Zyklus 4: Priester ---------- */
      case 'mend': {
        const ally = this.lowestHealthAlly(player, 30) || player;
        const healed = this.healPlayer(ally, dmgBase * 3.2 + ally.maxHp * 0.08, { skillId: 'mend', source: player });
        result.healTarget = { id: ally.id, name: ally.name, amount: healed };
        break;
      }
      case 'renew': {
        // Erneuerung: Heilung über Zeit (HoT)
        const ally = this.lowestHealthAlly(player, 30) || player;
        this.applyHealOverTime(ally, ally.maxHp * (0.05 + (skillMods.healPct || 0)), 8 + (skillMods.durationAdd || 0), player);
        result.hot = { id: ally.id, name: ally.name, seconds: 8 };
        break;
      }
      case 'smite': {
        const target = this.nearestEnemy(player, 12);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 2.2));
        }
        break;
      }

      /* ---------- Zyklus 4: Druide ---------- */
      case 'rejuvenation': {
        const ally = this.lowestHealthAlly(player, 30) || player;
        this.applyHealOverTime(ally, ally.maxHp * (0.06 + (skillMods.healPct || 0)), 10, player);
        result.hot = { id: ally.id, name: ally.name, seconds: 10 };
        break;
      }
      case 'moonfire': {
        const target = this.nearestEnemy(player, 13);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 1.7, { burn: 1 }));
        }
        break;
      }
      case 'barkskin': {
        // Borkenhaut: Schadensreduktion für sich selbst und die Gruppe
        for (const ally of this.groupAllies(player, 30)) {
          ally.barkskin = { time: 8, reduction: 0.3 + (skillMods.reductionAdd || 0) };
        }
        player.barkskin = { time: 8, reduction: 0.3 + (skillMods.reductionAdd || 0) };
        result.buff = { id: 'barkskin', seconds: 8 };
        break;
      }

      /* ---------- Zyklus 4: Jäger ---------- */
      case 'aimedshot': {
        const target = this.nearestEnemy(player, 16);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 2.9));
        }
        break;
      }
      case 'multishot': {
        const target = this.nearestEnemy(player, 14);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          // Kegel von 60° auf bis zu 4 Ziele
          for (const e of [...this.enemies.values()]) {
            if (e.dead || !this.canTarget(player, e)) continue;
            const d = Math.hypot(e.x - player.x, e.z - player.z);
            if (d > 14) continue;
            const a = Math.atan2(e.x - player.x, e.z - player.z);
            let diff = Math.abs(((a - player.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
            if (diff > Math.PI / 6) continue;
            result.effects.push(this.damageEnemy(player, e, dmgBase * 0.9));
          }
        }
        break;
      }
      case 'trapsnare': {
        // Falle: verlangsamt und verwundet Gegner am Boden
        const target = this.nearestEnemy(player, 10);
        if (target) {
          for (const e of [...this.enemies.values()]) {
            if (e.dead || !this.canTarget(player, e)) continue;
            if (Math.hypot(e.x - target.x, e.z - target.z) > 3.0) continue;
            result.effects.push(this.damageEnemy(player, e, dmgBase * 0.5, { slow: 5, stun: 0.6 }));
          }
        }
        break;
      }

      /* ---------- Zyklus 11: zweite und dritte Fähigkeit jeder Klasse ----------
         Diese sechs Slots (Leiste 2–6) waren vorher leer: Der Server kannte nur
         drei Fähigkeiten je Klasse. Die Effekte sind bewusst schlicht und
         benutzen dieselben Bausteine wie die alten — kein zweiter Schadensweg. */

      /* Krieger */
      case 'charge': {
        const target = this.nearestEnemy(player, 18);
        if (target) {
          const fromX = player.x, fromZ = player.z;
          const dx = target.x - player.x, dz = target.z - player.z;
          const d = Math.max(1, Math.hypot(dx, dz)) - 1.2;
          player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.x + (dx / d) * 0 + dx * (d / Math.hypot(dx, dz))));
          player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.z + dz * (d / Math.hypot(dx, dz))));
          result.dash = { fromX, fromZ, toX: player.x, toZ: player.z };
          result.effects.push(this.damageEnemy(player, target, dmgBase * 0.8, { stun: 1.2 }));
        }
        break;
      }
      case 'rend': {
        const target = this.nearestEnemy(player, 3.6);
        if (target) {
          target.burn = Math.max(target.burn, 8);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.35));
          result.effects.push({ enemyId: target.id, dmg: 0, crit: false, hp: Math.round(Math.max(0, target.hp)), dot: 8 });
        }
        break;
      }
      case 'slam': {
        for (const e of near(3.4)) result.effects.push(this.damageEnemy(player, e, dmgBase * 1.35));
        break;
      }

      /* Paladin */
      case 'hammerofwrath': {
        const target = this.nearestEnemy(player, 20);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 2.2));
        break;
      }
      case 'divineshield': {
        player.talentBuff = { ...(player.talentBuff || {}), reduction: 0.5, time: 6 };
        break;
      }
      case 'flashoflight': {
        this.healPlayer(player, player.maxHp * 0.12, { skillId: skill.id });
        break;
      }

      /* Magier */
      case 'frostbolt': {
        const target = this.nearestEnemy(player, 16);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 1.7, { slow: 3 }));
        break;
      }
      case 'arcaneintellect': {
        player.buff = { id: 'arcaneintellect', time: 20, mpMult: 1.25 };
        this.healPlayer(player, player.stats.mp * 0.2);
        break;
      }
      case 'pyroblast': {
        const target = this.nearestEnemy(player, 18);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 3.6, { burn: 1 }));
        break;
      }

      /* Hexenmeister */
      case 'fear': {
        for (const e of near(6)) { e.fear = 3; e.aggro = false; }
        break;
      }
      case 'immolate': {
        const target = this.nearestEnemy(player, 12);
        if (target) {
          target.burn = Math.max(target.burn, 6);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.5));
          result.effects.push(this.damageEnemy(player, target, dmgBase * 0.4));
        }
        break;
      }
      case 'soulharvest': {
        this.healPlayer(player, player.maxHp * 0.18, { skillId: skill.id });
        for (const e of near(5)) e.aggro = true;
        break;
      }

      /* Priester */
      case 'shield': {
        player.absorb = { amount: Math.round(player.maxHp * 0.25), time: 10 };
        break;
      }
      case 'dispel': {
        player.silenced = false;
        player.debuff = null;
        player.burnClear = true;
        break;
      }
      case 'holyfire': {
        const target = this.nearestEnemy(player, 14);
        if (target) {
          target.burn = Math.max(target.burn, 5);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.4));
          result.effects.push(this.damageEnemy(player, target, dmgBase * 1.2));
        }
        break;
      }

      /* Druide */
      case 'wrath': {
        const target = this.nearestEnemy(player, 15);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 1.6));
        break;
      }
      case 'shred': {
        const target = this.nearestEnemy(player, 3.4);
        if (target) {
          target.burn = Math.max(target.burn, 6);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.3));
          result.effects.push(this.damageEnemy(player, target, dmgBase * 1.3));
        }
        break;
      }
      case 'regrowth': {
        this.healPlayer(player, player.maxHp * 0.1, { skillId: skill.id });
        player.regen = { amount: Math.round(player.maxHp * 0.02), time: 8 };
        break;
      }

      /* Schurke */
      case 'sinisterstrike': {
        const target = this.nearestEnemy(player, 3.4);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 1.1));
        break;
      }
      case 'evasion': {
        player.talentBuff = { ...(player.talentBuff || {}), reduction: 0.35, time: 6 };
        break;
      }
      case 'eviscerate': {
        const target = this.nearestEnemy(player, 3.4);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 2.4));
        break;
      }

      /* Jäger */
      case 'serpentsting': {
        const target = this.nearestEnemy(player, 16);
        if (target) {
          target.burn = Math.max(target.burn, 8);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.32));
          result.effects.push(this.damageEnemy(player, target, dmgBase * 0.6));
        }
        break;
      }
      case 'aspectcheetah': {
        player.buff = { id: 'aspectcheetah', time: 12, speedMult: 1.3 };
        break;
      }
      case 'killcommand': {
        const target = this.nearestEnemy(player, 14);
        if (target) result.effects.push(this.damageEnemy(player, target, dmgBase * 2.0));
        break;
      }

      /* ---------- Zyklus 4: Hexenmeister ---------- */
      case 'shadowbolt': {
        const target = this.nearestEnemy(player, 13);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, dmgBase * 2.4));
        }
        break;
      }
      case 'corruption': {
        const target = this.nearestEnemy(player, 12);
        if (target) {
          // Verderbnis: starker Schaden über Zeit
          target.burn = Math.max(target.burn, 9);
          target.burnDps = Math.max(target.burnDps, Math.round(dmgBase * 0.45));
          result.effects.push({ enemyId: target.id, dmg: 0, crit: false, hp: Math.round(Math.max(0, target.hp)), dot: 9 });
        }
        break;
      }
      case 'lifeDrain': {
        const target = this.nearestEnemy(player, 10);
        if (target) {
          const hit = this.damageEnemy(player, target, dmgBase * 1.6);
          if (hit) {
            result.effects.push(hit);
            result.heal = this.healPlayer(player, hit.dmg * 0.6);
          }
        }
        break;
      }
      default:
        return { ok: false, reason: 'not_implemented' };
    }

    this.emit({ t: 'skill', id: player.id, slot, skill: skill.id, effects: result.effects, dash: result.dash || null });
    return { ok: true, ...result };
  }

  /**
   * Darf dieser Spieler diesen Gegner überhaupt angreifen?
   * Hauptwelt-Spieler treffen nur Hauptwelt-Gegner, Instanz-Spieler nur ihre Instanz.
   * (Verhindert Cross-Targeting über gemeinsame Gegner-IDs.)
   */
  canTarget(player, enemy) {
    if (!enemy) return false;
    const instId = player.instanceId || null;
    const enemyInst = enemy.instanceId || null;
    return instId === enemyInst;
  }

  nearestEnemy(player, maxDist) {
    let target = null, best = maxDist;
    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      if (!this.canTarget(player, e)) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d < best) { best = d; target = e; }
    }
    return target;
  }

  /** Schaden an Gegner – einzige Stelle, an der Gegner-HP sinken */
  damageEnemy(player, enemy, baseDmg, opts = {}) {
    if (!enemy || enemy.dead) return null;
    if (!this.canTarget(player, enemy)) return null;   // Instanz-Isolation
    const crit = Math.random() < player.stats.crit;
    const buffMult = (player.buff && player.buff.time > 0) ? player.buff.dmgMult : 1;
    // Talentboni: niedriges Leben, Verwundbarkeit des Ziels, Wutbuffs
    const talentMult = this.talentDamageBonus(player, enemy);
    // Bestiary: Kenntnis des Gegnertyps erhöht den Schaden (getrennter zweiter Schritt)
    const bestiary = bestiaryBonus(player.collectibles, enemy.type);
    const bestiaryMult = 1 + (bestiary.damageBonus || 0) + (bestiary.lootBonus || 0) * 0;
    const dmg = rollDamage(baseDmg * talentMult * bestiaryMult, crit, buffMult);
    // Passive Talente nach dem Treffer (Kritheilung, Zauberentzug)
    this.applyOnHit(player, { crit, amount: dmg, spell: !!opts.spell });

    enemy.hp -= dmg;
    enemy.aggro = true;
    if (opts.burn) { enemy.burn = Math.max(enemy.burn, 3.5); enemy.burnDps = Math.round(baseDmg * 0.16); }
    if (opts.slow) enemy.slow = Math.max(enemy.slow, opts.slow);
    if (opts.stun) enemy.stun = Math.max(enemy.stun, opts.stun);

    const hit = { enemyId: enemy.id, dmg, crit, hp: Math.max(0, enemy.hp) };
    if (enemy.hp <= 0) this.killEnemy(player, enemy);
    return hit;
  }

  killEnemy(player, enemy) {
    if (enemy.dead) return;
    enemy.dead = true;
    enemy.hp = 0;

    // ---- Dungeon-Gegner: Belohnungen macht ausschließlich die Instanz ----
    if (enemy.instance) {
      const inst = enemy.instance;
      // Aus dem Welt-Zielindex entfernen, sobald tot (Kampf-Loop filtert ohnehin)
      try { inst.onEnemyKilled(player, enemy); }
      catch (e) { this.emitTo(player, { t: 'dungeon_error', error: e.message }); }
      return;
    }

    const def = enemy.def;

    const xp = Math.round(def.xp);
    // Bestiary: erkundete Gegnertypen geben mehr Gold (Kenntnis der Schwachstellen)
    const day = this.bestiaryReward(player, enemy.type, randomInt(def.gold[0], def.gold[1]));
    const gold = day.gold;
    const drops = [];

    if (!enemy.summoned) {
      player.kills++;
      player.gold += gold;
      player.settleDirty = true;
    }
    this.gainXp(player, xp);
    this.advanceQuests(player, enemy.type);

    // Erfolge, Bestiary und Gildenquests: Kill zählt (auch für Beschworene)
    this.collectProgress(player, { type: 'kills', enemy: enemy.type, count: 1 });
    this.contractProgress(player, { type: 'kills', enemy: enemy.type, count: 1 });
    if (def.boss) this.collectProgress(player, { type: 'boss', count: 1 });

    // Loot: RNG nur serverseitig, Duplikatschutz über lootRegister.
    // Der Killer bekommt seine Beute; jedes weitere Gruppenmitglied in der Zone
    // würfelt UNABHÄNGIG (personal loot) — kein gemeinsames Register, damit
    // niemand einem anderen die Beute wegschnappen kann.
    const roll = rollLoot(enemy.type, { playerLevel: player.level });
    for (const item of roll.items) {
      this.contractProgress(player, { type: 'kills', enemy: enemy.type, count: 1 });
      const granted = this.grantLootItem(player, item, `enemy:${enemy.id}`);
      if (granted) drops.push(granted);
    }
    this.grantGroupLoot(player, enemy);

    this.emit({
      t: 'enemy_died', enemyId: enemy.id, by: player.id, xp, gold,
      drops, boss: !!def.boss
    });

    if (def.boss) {
      player.quests.q3 = player.quests.q3 || { stage: 'hidden', count: 0 };
      player.quests.q3.count = 1;
      this.boss = null;
      this.emit({ t: 'victory', player: player.id });
    } else {
      const sp = this.spawns.find(s => s.enemyId === enemy.id);
      if (sp) sp.respawnIn = 14 + Math.random() * 12;
      else this.enemies.delete(enemy.id);
    }
  }

  /**
   * Beute für die übrigen Gruppenmitglieder, die sich in derselben Zone befinden.
   * Wird pro Mitglied eigenständig gewürfelt und über dessen eigenes
   * lootRegister gegen Doppelvergabe abgesichert.
   */
  grantGroupLoot(killer, enemy) {
    if (!this.groupMemberIds) return;
    let ids;
    try { ids = this.groupMemberIds(killer.characterId) || []; } catch { return; }
    if (ids.length < 2) return;

    for (const charId of ids) {
      if (charId === killer.characterId) continue;
      const member = [...this.players.values()].find(p => p.characterId === charId);
      if (!member || member.dead) continue;
      // Nur Mitspieler in Reichweite der Beute (sonst Farmen über die halbe Zone)
      const dist = Math.hypot(member.x - enemy.x, member.z - enemy.z);
      if (dist > 40) continue;

      const roll = rollLoot(enemy.type, { playerLevel: member.level });
      const granted = [];
      for (const item of roll.items) {
        const g = this.grantLootItem(member, item, `enemy:${enemy.id}:${member.characterId}`);
        if (g) granted.push({ name: g.item.name, rarity: g.item.rarity, equipped: !!g.equipped });
      }
      if (granted.length) this.emitTo(member, { t: 'group_loot', from: killer.name, items: granted });
    }
  }

  gainXp(player, amount) {
    const before = player.level;
    const next = applyXp(player.level, player.xp, amount, MAX_LEVEL);
    player.xp = next.xp;
    if (next.level !== before) {
      player.level = next.level;
      player.recalcStats();
      player.hp = player.stats.hp;
      player.mp = player.stats.mp;
      this.emit({ t: 'level_up', id: player.id, level: player.level, hp: player.hp, maxHp: player.maxHp });
    }
    player.settleDirty = true;
  }

  /* ================= TALENTE (aktive Fähigkeiten) ================= */

  /**
   * Aktive Talentfähigkeit wirken (Slot 3).
   * Wie alle Fähigkeiten vollständig serverseitig: Mana, Cooldown, Reichweite,
   * Zielsuche und Schaden entscheidet der Server. Der Client schickt nur "Slot 3".
   */
  useTalentSkill(player) {
    const active = (player.talentActives || [])[0];
    if (!active) return { ok: false, reason: 'no_talent_skill' };
    if (player.dead) return { ok: false, reason: 'dead' };
    player.talentCooldowns = player.talentCooldowns || {};
    const left = player.talentCooldowns[active.id] || 0;
    if (left > 0) return { ok: false, reason: 'cooldown', left };
    const cost = effectiveCost({ cost: active.cost, id: active.id }, player.mods);
    if (player.mp < cost) return { ok: false, reason: 'mana', cost, mp: player.mp };
    if (player.castLock > 0) return { ok: false, reason: 'casting' };
    if (player.stun > 0) return { ok: false, reason: 'stunned' };

    player.mp -= cost;
    player.castLock = 0.3;
    player.talentCooldowns[active.id] = effectiveCooldown({ cd: active.cd }, player.mods);

    const result = { ok: true, skill: active.id, talent: true, effects: [] };
    this.applyTalentSkill(player, active, result);
    this.emit({
      t: 'talent_skill', id: player.id, skill: active.id, name: active.name,
      cost, result: result.summary || null
    });
    return result;
  }

  /** Wirkung einer aktiven Talentfähigkeit (eine Stelle, klar lesbar). */
  applyTalentSkill(player, active, result) {
    const near = (radius) => [...this.enemies.values()].filter(e =>
      !e.dead && this.canTarget(player, e) && Math.hypot(e.x - player.x, e.z - player.z) <= radius);
    const dmg = player.stats.dmg * (1 + ((player.mods?.mult?.dmg) || 0));
    const allies = () => [player, ...(this.groupAllies ? this.groupAllies(player, 30) : [])];

    switch (active.id) {
      /* ---- Schaden ---- */
      case 'execute':
      case 'assassinate':
      case 'chaosbolt':
      case 'soulburn':
      case 'shadowword': {
        const target = this.nearestEnemy(player, active.range || 3);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          let mult = active.damagePct || 2.5;
          // Hinrichtung/Meuchelmord: Bonus unter 30 % Ziel-Leben
          if ((active.id === 'execute' || active.id === 'assassinate') && target.hp / target.maxHp < 0.3) mult *= 1.5;
          const hit = this.damageEnemy(player, target, dmg * mult);
          result.effects.push(hit);
          result.summary = `${active.name}: ${hit.dmg} Schaden`;
          if (active.selfHealPct) {
            result.heal = this.healPlayer(player, hit.dmg * active.selfHealPct);
          }
        } else result.summary = `${active.name}: kein Ziel in Reichweite`;
        break;
      }
      case 'inferno':
      case 'sunstorm':
      case 'divinejudgment':
      case 'bladeflurry':
      case 'arcaneexplosion':
      case 'explosivetrap': {
        const touch = near(active.radius || 5);
        for (const e of touch) {
          const hit = this.damageEnemy(player, e, dmg * (active.damagePct || 2.0),
            active.stun ? { stun: active.stun } : {});
          result.effects.push(hit);
        }
        result.summary = `${active.name}: ${touch.length} Ziele getroffen`;
        break;
      }
      case 'divinejudgment':
        break;

      /* ---- Heilung / Gruppenheilung ---- */
      case 'hymn':
      case 'bloom': {
        const amount = Math.round(player.maxHp * (active.groupHealPct || 0.2));
        for (const ally of allies()) {
          this.healPlayer(ally, amount, { skillId: active.id });
          if (active.duration) this.applyHealOverTime(ally, ally.maxHp * 0.02, active.duration, player);
        }
        result.summary = `${active.name}: Gruppe geheilt`;
        break;
      }
      case 'powerword': {
        const ally = this.lowestHealthAlly(player, 30) || player;
        ally.absorb = { amount: Math.round(ally.maxHp * (active.absorbPct || 0.3)), time: active.duration || 10 };
        result.summary = `${active.name}: Schild auf ${ally.name}`;
        break;
      }
      case 'rebirth': {
        const dead = [...(this.players?.values() || [])].find(p => p.dead && p !== player &&
          (p.instanceId || null) === (player.instanceId || null));
        if (dead) {
          dead.dead = false;
          dead.hp = Math.round(dead.maxHp * (active.revivePct || 0.5));
          this.emitTo(dead, { t: 'player_respawned', id: dead.id, x: dead.x, z: dead.z, hp: dead.hp });
          result.summary = `${active.name}: ${dead.name} wiederbelebt`;
        } else result.summary = `${active.name}: kein gefallener Verbündeter`;
        break;
      }

      /* ---- Buffs / Verteidigung ---- */
      case 'shieldwall':
      case 'divineshield':
      case 'iceblock':
      case 'berserk':
      case 'feralrage':
      case 'shadowdance': {
        player.talentBuff = {
          id: active.id,
          time: active.duration || 8,
          reduction: active.reduction || 0,
          armorBonus: active.armorBonus || 0,
          damageBonus: active.damageBonus || 0,
          armpenalty: active.armorPenalty || 0,
          invulnerable: !!active.invulnerable,
          ccImmune: !!active.ccImmune,
          stealthStrike: active.stealthStrike || 0
        };
        if (active.healPct) this.healPlayer(player, player.maxHp * active.healPct);
        result.summary = `${active.name} aktiv`;
        break;
      }
      case 'huntersmark': {
        const target = this.nearestEnemy(player, 20);
        if (target) {
          target.vulnerable = { bonus: active.vulnBonus || 0.25, time: active.duration || 12 };
          result.summary = `${active.name}: ${target.name} markiert`;
        }
        break;
      }
      case 'summondemon':
      case 'callpet': {
        const pet = {
          id: 'pet' + (entitySeq++),
          kind: 'pet',
          ownerId: player.id,
          name: active.id === 'summondemon' ? 'Diener' : 'Begleiter',
          hp: Math.round(player.maxHp * 0.4),
          maxHp: Math.round(player.maxHp * 0.4),
          dmg: Math.round(player.stats.dmg * 0.45),
          x: player.x + 1.2, z: player.z,
          facing: player.facing,
          dead: false,
          despawn: active.duration || 30
        };
        this.pets = this.pets || new Map();
        this.pets.set(pet.id, pet);
        this.emitTo(player, { t: 'pet_summoned', id: pet.id, name: pet.name });
        result.summary = `${pet.name} beschworen`;
        break;
      }
      default:
        result.summary = `${active.name}: keine Wirkung definiert`;
        break;
    }
    return result;
  }

  /* ================= TALENT-VERWALTUNG ================= */

  /** Talentansicht für den Client (Punkte, Ränge, Sperren). */
  talentView(player) {
    return allocationView({
      classId: player.cls,
      level: player.level,
      allocation: player.talents?.allocation || {},
      activeSpec: player.talents?.activeSpec || null
    });
  }

  /** Talent lernen — vollständig serverseitig geprüft. */
  learnTalent(player, talentId) {
    const res = learnTalent({
      classId: player.cls, level: player.level,
      allocation: player.talents?.allocation || {}, talentId
    });
    if (!res.ok) return res;
    player.talents.allocation = res.allocation;
    // Aktive Spec automatisch setzen, wenn noch keine gewählt ist
    if (!player.talents.activeSpec) player.talents.activeSpec = res.specId;
    player.recalcStats();
    player.hp = Math.min(player.hp, player.maxHp);
    player.settleDirty = true;
    return { ok: true, view: this.talentView(player), rank: res.rank, specId: res.specId };
  }

  /** Spezialisierung wählen (bestimmt die aktiven Talentfähigkeiten). */
  chooseSpec(player, specId) {
    if (player.level < TALENT_RULES.specLevel) {
      return { ok: false, reason: 'level_too_low', required: TALENT_RULES.specLevel };
    }
    const spec = specsOf(player.cls).find(s => s.id === specId);
    if (!spec) return { ok: false, reason: 'unknown_spec' };
    player.talents.activeSpec = specId;
    player.recalcStats();
    player.settleDirty = true;
    return { ok: true, view: this.talentView(player) };
  }

  /** Talente zurücksetzen (kostet Gold). */
  respec(player) {
    const spent = Object.values(player.talents?.allocation || {})
      .reduce((n, spec) => n + Object.values(spec).reduce((m, r) => m + r, 0), 0);
    if (spent === 0) return { ok: false, reason: 'nothing_to_reset' };
    const cost = respecCost(player.level, spent);
    if (player.gold < cost) return { ok: false, reason: 'not_enough_gold', cost, gold: player.gold };
    player.gold -= cost;
    player.talents.allocation = {};
    player.recalcStats();
    player.hp = Math.min(player.hp, player.maxHp);
    player.settleDirty = true;
    return { ok: true, cost, view: this.talentView(player) };
  }

  /* ================= ERFOLGE / BESTIARY ================= */

  /** Sammelzähler für ein Ereignis fortschreiben und Erfolge prüfen. */
  collectProgress(player, event) {
    if (!player) return [];
    player.collectibles = collectEvent(player.collectibles || {}, event);
    player.settleDirty = true;

    // Momentwerte für Erfolgsprüfungen
    const ctx = {
      collectibles: player.collectibles,
      level: player.level,
      gold: player.gold,
      talentPoints: Object.values(player.talents?.allocation || {})
        .reduce((n, spec) => n + Object.values(spec).reduce((m, r) => m + (Number(r) || 0), 0), 0),
      professionRank: Math.max(0, ...Object.entries(player.professions || {}).map(([id, e]) => {
        try { return rankOf(id, e.xp || 0).rank; } catch { return 0; }
      })),
      reputation: Math.max(0, ...Object.values(player.reputation || {})),
      sockets: Object.values(player.sockets || {}).reduce((n, list) => n + (list || []).filter(Boolean).length, 0)
    };

    const res = checkAchievements(player.achievements, ctx);
    const fresh = [];
    for (const ach of res.completed) {
      player.achievements = player.achievements || { completed: {}, claimed: {} };
      player.achievements.completed = player.achievements.completed || {};
      player.achievements.completed[ach.id] = { at: Date.now(), points: ach.points };
      fresh.push({ id: ach.id, name: ach.name, icon: ach.icon, points: ach.points, reward: ach.reward });
      this.emitTo(player, {
        t: 'achievement', id: ach.id, name: ach.name, icon: ach.icon,
        description: ach.description, points: ach.points, reward: ach.reward
      });
    }
    if (fresh.length) player.settleDirty = true;
    return fresh;
  }

  /** Erfolgsansicht inklusive Titeln. */
  achievementView(player) {
    const ctx = {
      collectibles: player.collectibles,
      level: player.level,
      gold: player.gold,
      talentPoints: Object.values(player.talents?.allocation || {})
        .reduce((n, spec) => n + Object.values(spec).reduce((m, r) => m + (Number(r) || 0), 0), 0),
      professionRank: Math.max(0, ...Object.entries(player.professions || {}).map(([id, e]) => {
        try { return rankOf(id, e.xp || 0).rank; } catch { return 0; }
      })),
      reputation: Math.max(0, ...Object.values(player.reputation || {})),
      sockets: Object.values(player.sockets || {}).reduce((n, list) => n + (list || []).filter(Boolean).length, 0)
    };
    return {
      ...achievementsView(player.achievements, ctx),
      activeTitle: player.activeTitle || null,
      bestiary: bestiaryView(player.collectibles),
      summary: collectiblesSummary(player.collectibles)
    };
  }

  /** Erfolgsbelohnung abholen (Gold, XP, Titel). */
  claimAchievement(player, achievementId) {
    const ach = achievementOf(achievementId);
    if (!ach) return { ok: false, reason: 'unknown_achievement' };
    player.achievements = player.achievements || { completed: {}, claimed: {} };
    player.achievements.claimed = player.achievements.claimed || {};
    if (!player.achievements.completed?.[achievementId]) return { ok: false, reason: 'not_completed' };
    if (player.achievements.claimed[achievementId]) return { ok: false, reason: 'already_claimed' };

    player.achievements.claimed[achievementId] = Date.now();
    const r = ach.reward || {};
    if (r.gold) player.gold += r.gold;
    if (r.xp) this.gainXp(player, r.xp);
    if (r.title) {
      player.titles = player.titles || [];
      if (!player.titles.includes(r.title)) player.titles.push(r.title);
    }
    player.settleDirty = true;
    return {
      ok: true, gold: r.gold || 0, xp: r.xp || 0, title: r.title || null,
      view: this.achievementView(player), you: this.selfView(player)
    };
  }

  /** Titel anlegen (muss verdient sein). */
  setTitle(player, title) {
    if (!title) { player.activeTitle = null; player.settleDirty = true; return { ok: true, title: null }; }
    const owned = (player.titles || []).includes(title);
    if (!owned) return { ok: false, reason: 'title_not_owned' };
    player.activeTitle = title;
    player.settleDirty = true;
    return { ok: true, title };
  }

  /** Bestiary-Bonus gegen einen Gegnertyp (Schaden und Beute). */
  bestiaryFor(player, enemyType) {
    return bestiaryBonus(player.collectibles, enemyType);
  }

  /* ================= BANK / KONTOR ================= */

  bankView(player) {
    player.bank = normalizeBank(player.bank);
    return { ...econBankView(player.bank), rules: BANK_RULES };
  }

  bankDeposit(player, item) {
    player.bank = normalizeBank(player.bank);
    const res = econBankDeposit(player.bank, item);
    if (!res.ok) return res;
    player.bank = res.bank;
    player.settleDirty = true;
    return { ok: true, index: res.index, view: this.bankView(player) };
  }

  bankWithdraw(player, index) {
    const res = econBankWithdraw(player.bank, Number(index));
    if (!res.ok) return res;
    player.bank = res.bank;
    player.settleDirty = true;
    return { ok: true, item: res.item, view: this.bankView(player) };
  }

  bankDepositGold(player, amount) {
    const res = bankDepositGold(player.bank, { amount, gold: player.gold });
    if (!res.ok) return res;
    player.gold -= res.amount;
    player.bank = res.bank;
    player.settleDirty = true;
    return { ok: true, amount: res.amount, view: this.bankView(player) };
  }

  bankWithdrawGold(player, amount) {
    const res = bankWithdrawGold(player.bank, { amount });
    if (!res.ok) return res;
    player.gold += res.amount;
    player.bank = res.bank;
    player.settleDirty = true;
    return { ok: true, amount: res.amount, view: this.bankView(player) };
  }

  bankExpand(player) {
    const res = bankExpand(player.bank, { gold: player.gold });
    if (!res.ok) return res;
    player.gold -= res.cost;
    player.bank = res.bank;
    player.settleDirty = true;
    return { ok: true, cost: res.cost, view: this.bankView(player) };
  }

  /* ================= VERTRÄGE / RUF ================= */

  /** Verträge für den aktuellen Zeitraum sicherstellen (lazy, deterministisch). */
  ensureContracts(player) {
    const fresh = generateContracts({ charId: player.characterId, level: player.level });
    const cur = player.contracts;
    const sameDay = cur && cur.window?.day === fresh.window.day;
    const sameWeek = cur && cur.window?.week === fresh.window.week;
    if (!cur || !sameDay || !sameWeek) {
      // Fortschritt des alten Fensters verwerfen; erledigte Verträge bleiben bezahlt.
      player.contracts = {
        window: fresh.window,
        daily: fresh.daily.map(c => ({ ...c, progress: 0, completed: false, claimed: false })),
        weekly: sameWeek ? (cur.weekly || []) : fresh.weekly.map(c => ({ ...c, progress: 0, completed: false, claimed: false }))
      };
      // Bei Tageswechsel die täglichen neu erzeugen, wöchentliche behalten
      if (sameWeek && !sameDay) {
        player.contracts.weekly = (cur.weekly || []).map(c => ({ ...c }));
      }
      player.settleDirty = true;
    }
    return player.contracts;
  }

  /** Vertragsansicht inkl. Ruf. */
  contractView(player) {
    const state = this.ensureContracts(player);
    return {
      ...contractsView({ ...state, unlocked: player.level >= 5 }, player.reputation || {}),
      dailyResetIn: state.daily[0]?.expiresIn || 0,
      weeklyResetIn: state.weekly[0]?.expiresIn || 0
    };
  }

  /**
   * Ein Spielereignis auf alle Verträge anwenden.
   * Wird bei Kill, Sammeln, Handwerk, Heilung, Abschluss und Ausgaben gerufen.
   */
  contractProgress(player, event) {
    if (!player) return [];
    // Gildenquests laufen unabhängig vom Charakterlevel
    if (this.guilds) {
      const res = this.guilds.progress({ player, event });
      if (res) this.emitTo(player, { t: 'guild_quest_progress', ...res });
    }
    if (player.level < 5) return [];
    const state = this.ensureContracts(player);
    const changed = [];
    for (const list of [state.daily, state.weekly]) {
      for (const contract of list) {
        const res = applyProgress(contract, event);
        if (!res.changed) continue;
        changed.push({ id: contract.id, name: contract.name, progress: contract.progress, count: contract.target.count });
        if (res.completed) {
          this.emitTo(player, {
            t: 'contract_complete', id: contract.id, name: contract.name,
            rewards: contract.rewards, faction: contract.faction
          });
        }
      }
    }
    if (changed.length) {
      player.settleDirty = true;
      this.emitTo(player, { t: 'contract_progress', changed });
    }
    return changed;
  }

  /** Vertrag abgeben: Belohnung (Gold, XP, Ruf) vergibt ausschließlich der Server. */
  claimContract(player, contractId) {
    const state = this.ensureContracts(player);
    const contract = [...state.daily, ...state.weekly].find(c => c.id === contractId);
    if (!contract) return { ok: false, reason: 'unknown_contract' };
    if (!contract.completed) return { ok: false, reason: 'not_completed', progress: contract.progress };
    if (contract.claimed) return { ok: false, reason: 'already_claimed' };

    contract.claimed = true;
    const r = contract.rewards;
    if (r.gold) player.gold += r.gold;
    if (r.xp) this.gainXp(player, r.xp);
    let rep = null;
    if (r.rep && FACTIONS[contract.faction]) {
      player.reputation = player.reputation || {};
      rep = addReputation(player.reputation, contract.faction, r.rep);
      if (rep.tierChanged) {
        this.emitTo(player, {
          t: 'reputation_tier', faction: contract.faction,
          factionName: FACTIONS[contract.faction].name, tier: rep.tier, tierName: rep.tierName
        });
      }
    }
    player.settleDirty = true;
    return {
      ok: true, gold: r.gold, xp: r.xp, rep,
      view: this.contractView(player), you: this.selfView(player)
    };
  }

  /* ================= BERUFE / SAMMELN / HANDWERK ================= */

  /** Sammelknoten-Zustand (Respawn serverseitig). */
  initGatherNodes() {
    if (this.gatherNodes) return;
    this.gatherNodes = new Map();
    for (const node of GATHER_NODES) {
      this.gatherNodes.set(node.id, { ...node, depletedUntil: 0 });
    }
    this.gatherByCharacter = new Map();  // charId -> letzter Knoten (Anti-Spam)
  }

  /** Alle Knoten mit Zustand (für Karte/Minimap im Client). */
  gatherNodeView(player = null) {
    this.initGatherNodes();
    const now = Date.now();
    return [...this.gatherNodes.values()].map(n => {
      const entry = player ? player.professions?.[professionForNode(n)] : null;
      const rank = entry ? rankOf(professionForNode(n), entry.xp || 0).rank : 0;
      return {
        id: n.id,
        type: n.type,
        name: MATERIALS[n.type]?.name || n.type,
        icon: MATERIALS[n.type]?.icon || '❓',
        x: n.x, z: n.z, tier: n.tier,
        available: n.depletedUntil <= now,
        respawnIn: Math.max(0, Math.ceil((n.depletedUntil - now) / 1000)),
        rankTooLow: player ? rank + 1 < n.tier : false
      };
    });
  }

  /**
   * Welcher GELERNTE Beruf des Spielers darf diesen Knoten abbauen?
   * Kräuterkunde sammelt ebenfalls Kräuter, daher gewinnt bei mehreren
   * passenden Berufen der gelernte; ohne passenden Beruf gibt es kein Sammeln.
   */
  gatheringProfessionFor(player, node) {
    const primary = professionForNode(node);
    if (primary && player.professions?.[primary]) return primary;
    const prefix = String(node?.type || '').split('_')[0];
    for (const id of Object.keys(player.professions || {})) {
      const prof = PROFESSIONS[id];
      if (prof && prof.gathers === prefix) return id;
    }
    return primary && player.professions?.[primary] ? primary : null;
  }

  /** Beruf des Spielers für einen Knoten (oder null). */
  professionForPlayerNode(player, node) {
    return this.gatheringProfessionFor(player, node);
  }

  /**
   * Material sammeln. Reichweite, Respawn, Berufsrang und Ausbeute prüft der Server.
   */
  gather(player, nodeId) {
    this.initGatherNodes();
    const node = this.gatherNodes.get(String(nodeId));
    if (!node) return { ok: false, reason: 'unknown_node' };
    if (player.dead) return { ok: false, reason: 'dead' };
    const d = Math.hypot(player.x - node.x, player.z - node.z);
    if (d > 4.5) return { ok: false, reason: 'too_far', distance: Math.round(d * 10) / 10 };

    const now = Date.now();
    if (node.depletedUntil > now) {
      return { ok: false, reason: 'depleted', respawnIn: Math.ceil((node.depletedUntil - now) / 1000) };
    }

    const profId = this.gatheringProfessionFor(player, node);
    if (!profId) return { ok: false, reason: 'no_profession' };
    const entry = player.professions?.[profId];
    const rank = entry ? rankOf(profId, entry.xp || 0).rank : 0;
    const res = gatherYield({ node, rank, rng: this.rng || Math.random });
    if (!res.ok) return { ...res, profession: profId };

    // Material ins Inventar (Beutel, sonst Postfach)
    const item = makeMaterial(res.defId, res.count);
    const granted = this.grantLootItem(player, item, `gather:${node.id}:${Date.now()}`);
    node.depletedUntil = now + node.respawn * 1000;

    // Berufs-XP
    const xp = professionXpFor(node);
    player.professions[profId] = { rank: 0, xp: (entry?.xp || 0) + xp };
    const after = rankOf(profId, player.professions[profId].xp);
    if (after.rank !== rank) {
      this.emitTo(player, { t: 'profession_rank', profession: profId, rank: after.rank, rankName: after.name });
    }
    player.settleDirty = true;

    this.contractProgress(player, { type: 'gather', defId: res.defId, count: res.count });
    this.emitTo(player, {
      t: 'gather_result', nodeId: node.id, defId: res.defId, count: res.count,
      name: res.material.name, icon: res.material.icon, xp,
      mailbox: !!(granted && granted.mailbox)
    });
    return { ok: true, defId: res.defId, count: res.count, xp, view: professionView(player) };
  }

  /** Beruf lernen (max. zwei gleichzeitig, klassische MMORPG-Regel). */
  learnProfession(player, professionId) {
    const prof = professionOf(professionId);
    if (!prof) return { ok: false, reason: 'unknown_profession' };
    if (player.professions[professionId]) return { ok: false, reason: 'already_known' };
    const known = Object.keys(player.professions).filter(id => PROFESSIONS[id]);
    if (known.length >= 2) return { ok: false, reason: 'profession_slots_full', max: 2, known };
    player.professions[professionId] = { rank: 1, xp: 0 };
    player.settleDirty = true;
    return { ok: true, view: professionView(player) };
  }

  /** Rezept herstellen. Material wird verbraucht, Ergebnis serverseitig erzeugt. */
  craft(player, recipeId) {
    const found = recipeOf(recipeId);
    if (!found) return { ok: false, reason: 'unknown_recipe' };
    const profId = found.profession.id;
    const entry = player.professions?.[profId];
    if (!entry) return { ok: false, reason: 'profession_unknown' };
    const rank = rankOf(profId, entry.xp || 0).rank;
    const materials = materialCounts(player);

    const check = canCraft({ professionId: profId, rank, recipeId, materials, gold: player.gold });
    if (!check.ok) return check;

    // Materialien verbrauchen (aus dem Beutel)
    for (const [defId, count] of Object.entries(found.recipe.requires)) {
      if (!count) continue;
      let left = count;
      for (const slot of player.inv.bag) {
        if (!slot || slot.defId !== defId || left <= 0) continue;
        const take = Math.min(left, slot.count || 1);
        slot.count -= take;
        left -= take;
        if (slot.count <= 0) {
          const idx = player.inv.bag.indexOf(slot);
          if (idx >= 0) player.inv.bag[idx] = null;
        }
      }
    }

    const result = craft({ recipeId, level: player.level, rng: this.rng || Math.random });
    if (!result.ok) return result;

    const delivered = [];
    for (const item of result.items || []) {
      const granted = this.grantLootItem(player, item, `craft:${recipeId}:${Date.now()}:${Math.random()}`);
      delivered.push({ name: item.name, mailbox: !!(granted && granted.mailbox) });
    }
    if (result.potions) {
      for (const [kind, n] of Object.entries(result.potions)) {
        player.potions[kind] = (player.potions[kind] || 0) + n;
      }
    }
    if (result.buff) {
      player.buff = { time: result.buff.seconds, dmgMult: 1 + (result.buff.stat === 'dmg' ? result.buff.pct : 0) };
    }
    if (result.repair) {
      const items = Object.values(player.inv.equipment).filter(Boolean);
      for (const it of items) {
        if (it.maxDurability > 0) it.durability = Math.max(it.durability, Math.round(it.maxDurability * (1 - result.repair.pct)));
      }
      player.recalcStats();
    }

    this.contractProgress(player, { type: 'craft', count: 1 });
    const xp = professionXpFor(found.recipe);
    player.professions[profId].xp = (entry.xp || 0) + xp;
    const after = rankOf(profId, player.professions[profId].xp);
    if (after.rank > rank) {
      this.emitTo(player, { t: 'profession_rank', profession: profId, rank: after.rank, rankName: after.name });
    }
    player.settleDirty = true;

    return {
      ok: true, quality: result.quality, delivered, xp,
      view: professionView(player), you: this.selfView(player)
    };
  }

  /* ================= SOCKEL / JUWELEN ================= */

  /** Sockelübersicht aller ausgerüsteten Items. */
  socketView(player) {
    const items = Object.values(player.inv?.equipment || {}).filter(Boolean);
    return {
      items: items.filter(it => Array.isArray(it.sockets) && it.sockets.length).map(it => jewelView(it, player.sockets)),
      gems: (player.inv?.bag || []).filter(it => it && it.gemId).map(it => ({ uid: it.uid, gemId: it.gemId, name: GEMS[it.gemId]?.name || it.name }))
    };
  }

  /** Juwel einsetzen — Sockelfarbe, Belegung und Besitz werden serverseitig geprüft. */
  socketGem(player, { uid, socketIndex, gemId }) {
    const equipped = Object.values(player.inv?.equipment || {}).filter(Boolean);
    const item = equipped.find(it => itemUid(it) === uid);
    if (!item) return { ok: false, reason: 'not_equipped' };
    // Juwel muss im Beutel liegen
    const gemIndex = (player.inv?.bag || []).findIndex(it => it && it.gemId === gemId);
    if (gemIndex < 0) return { ok: false, reason: 'gem_not_owned' };
    const res = insertGem({ item, playerSockets: player.sockets, socketIndex, gemId });
    if (!res.ok) return res;
    // Juwel aus dem Beutel entfernen
    player.inv.bag[gemIndex] = null;
    player.sockets = res.sockets;
    player.recalcStats();
    player.settleDirty = true;
    return { ok: true, view: this.socketView(player), you: this.selfView(player) };
  }

  /** Juwel entfernen (kostet Gold). */
  unsocketGem(player, { uid, socketIndex }) {
    const equipped = Object.values(player.inv?.equipment || {}).filter(Boolean);
    const item = equipped.find(it => itemUid(it) === uid);
    if (!item) return { ok: false, reason: 'not_equipped' };
    const res = removeGem({ item, playerSockets: player.sockets, socketIndex });
    if (!res.ok) return res;
    const cost = grindCost(res.gemId);
    if (player.gold < cost) return { ok: false, reason: 'not_enough_gold', cost, gold: player.gold };
    player.gold -= cost;
    player.sockets = res.sockets;
    // Juwel zurück in den Beutel (oder Postfach)
    const slot = (player.inv.bag || []).indexOf(null);
    const gemItem = makeGemItem(res.gemId);
    if (slot >= 0) player.inv.bag[slot] = gemItem;
    else { player.mailbox.push(gemItem); this.emitTo(player, { t: 'mailbox_item', item: gemItem }); }
    player.recalcStats();
    player.settleDirty = true;
    return { ok: true, cost, view: this.socketView(player), you: this.selfView(player) };
  }

  /* ================= GRUPPEN-HEILUNG (Zyklus 4) ================= */

  /** Alle Spieler derselben Umgebung (Hauptwelt oder gleiche Instanz) im Umkreis. */
  groupAllies(player, radius = 30) {
    const out = [];
    for (const p of this.players.values()) {
      if (p === player || p.dead) continue;
      if ((p.instanceId || null) !== (player.instanceId || null)) continue;
      if (Math.hypot(p.x - player.x, p.z - player.z) > radius) continue;
      out.push(p);
    }
    return out;
  }

  /** Verbündeter mit dem niedrigsten Lebensanteil (für gezielte Heilung). */
  lowestHealthAlly(player, radius = 30) {
    let best = null, bestFrac = Infinity;
    for (const p of this.groupAllies(player, radius)) {
      const frac = p.maxHp > 0 ? p.hp / p.maxHp : 1;
      if (frac < bestFrac) { bestFrac = frac; best = p; }
    }
    return best;
  }

  /** Heilung an alle Verbündeten; gibt die tatsächlich geheilte Gesamtmenge zurück. */
  healGroup(player, amountEach, radius = 25, opts = {}) {
    let total = 0;
    for (const ally of this.groupAllies(player, radius)) {
      total += this.healPlayer(ally, amountEach, { ...opts, source: player });
    }
    return total;
  }

  /** Heilung über Zeit (HoT) — wirkt serverseitig im Tick. */
  applyHealOverTime(target, perSecond, seconds, source = null) {
    target.hots = target.hots || [];
    target.hots.push({
      perSecond: Math.max(1, Math.round(perSecond)),
      remaining: seconds,
      sourceId: source ? source.id : null
    });
    this.emitTo(target, { t: 'hot_applied', seconds, perSecond: Math.round(perSecond) });
  }

  /**
   * Heilung anwenden. Talentbonus (healPower) und Skill-spezifische Aufschläge
   * kommen hier zentral obendrauf — Heilung ist damit genauso autoritativ wie Schaden.
   */
  healPlayer(player, amount, opts = {}) {
    const global = player.mods?.mult?.healPower || 0;
    const skillBonus = opts.skillId ? (player.mods?.skills?.[opts.skillId]?.healPct || 0) : 0;
    amount = amount * (1 + global) * (1 + skillBonus);
    const before = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + amount);
    const healed = Math.round(player.hp - before);
    if (healed > 0) {
      this.emitTo(player, { t: 'heal', id: player.id, amount: healed, hp: player.hp });
      // Heilung zählt für Verträge des Heilers (nicht des Geheilten)
      if (opts.source && opts.source !== player) {
        this.contractProgress(opts.source, { type: 'heal', amount: healed });
      }
    }
    return healed;
  }

  hurtPlayer(player, rawDamage) {
    if (player.dead) return 0;

    // Talent: Eisblock — unverwundbar, solange aktiv
    if (player.talentBuff && player.talentBuff.invulnerable) return 0;

    // Talent: Rüstungsbonus (Schildwall, Wildwut, Göttlicher Schild)
    const buffArmor = player.talentBuff?.armorBonus || 0;
    const armor = player.stats.arm * (1 + buffArmor);
    let dmg = mitigate(rawDamage, armor);

    // Talent: erlittener Schaden (z. B. "Gegenwehr" −6 %)
    const taken = player.mods?.mult?.damageTaken || 0;
    if (taken) dmg = Math.max(1, Math.round(dmg * (1 + taken)));

    // Talent: Schadensreduktion aus Buffs (Schildwall 40 %)
    const buffRed = player.talentBuff?.reduction || 0;
    if (buffRed) dmg = Math.max(1, Math.round(dmg * (1 - buffRed)));

    // Borkenhaut reduziert den Schaden prozentual (nach Rüstung)
    if (player.barkskin && player.barkskin.time > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - player.barkskin.reduction)));
    }

    // Talent: absorbierender Schild (Machtwort)
    if (player.absorb && player.absorb.amount > 0) {
      const absorbed = Math.min(player.absorb.amount, dmg);
      player.absorb.amount -= absorbed;
      dmg -= absorbed;
      if (player.absorb.amount <= 0) player.absorb = null;
      this.emitTo(player, { t: 'absorbed', id: player.id, amount: absorbed, hp: player.hp });
      if (dmg <= 0) { player.combatTimer = 5; this.emit({ t: 'combat', id: player.id, hp: player.hp, dmg: 0 }); return 0; }
    }

    player.hp = Math.max(0, player.hp - dmg);
    player.combatTimer = 5;
    player.inCombat = true;
    this.emitTo(player, { t: 'damaged', id: player.id, dmg, hp: player.hp });
    this.emit({ t: 'combat', id: player.id, hp: player.hp, dmg });
    if (player.hp <= 0) this.killPlayer(player);
    return dmg;
  }

  /**
   * Schaden von Spieler zu Spieler (Duell, PvP-Zone, Arenainstanz).
   *
   * Regeln, die hier stehen und nirgends sonst:
   *   - Nur wenn `pvpAllowed(a, b)` es erlaubt: Duell, PvP-Zone oder Arena.
   *   - Schaden läuft durch `hurtPlayer` — Rüstung, Schilde und Talente gelten
   *     also genauso wie gegen Gegner. Kein zweiter Rechenweg.
   *   - Duellschaden ist gedämpft (`DUEL_RULES.damageScale`), damit ein Duell
   *     nicht in zwei Schlägen vorbei ist.
   *   - Der Schaden wird dem Angreifer zugeschrieben (Ruhm, Verträge).
   */
  hurtPlayerByPlayer(source, target, rawDamage) {
    if (!source || !target || source === target) return { ok: false, reason: 'bad_target' };
    if (source.dead || target.dead) return { ok: false, reason: 'dead' };
    if (source.zoneId !== target.zoneId) return { ok: false, reason: 'same_zone' };

    const duelScale = this.duels ? this.duels.damageScaleFor(source.characterId, target.characterId) : null;
    const pvpZone = !!this.zoneDef?.pvp;
    const inArena = !!source.instanceId && source.instanceId === target.instanceId && this.instances
      && this.instances.get?.(source.instanceId)?.isArena?.();
    if (duelScale == null && !pvpZone && !inArena) return { ok: false, reason: 'no_pvp' };

    const scale = duelScale != null ? duelScale : 1;
    const dealt = this.hurtPlayer(target, Math.max(1, Math.round(rawDamage * scale)));
    target.lastPvpSource = source.characterId;
    if (dealt > 0) {
      this.emit({ t: 'pvp_hit', from: source.id, fromName: source.name, to: target.id, toName: target.name, dmg: dealt });
      // Kein `contractProgress('damage')`: Das Vertragssystem kennt nur Kills,
      // Instanzen, Sammeln, Handwerk und Heilung. Ein Typ, den niemand zählt,
      // sieht wie Fortschritt aus und ist keiner.
    }
    if (target.dead && this.duels) {
      // `killPlayer` hat das Duell schon beendet; hier nur den Zähler.
      const duel = this.duels.duelOf(source.characterId);
      if (duel && duel.state === 'done' && duel.winner === source.characterId) source.duelsWon = (source.duelsWon || 0) + 1;
    }
    return { ok: true, dealt, killed: target.dead };
  }

  /** Darf A auf B schlagen? Für Anzeige und Prüfungen an einer Stelle. */
  canAttackPlayer(source, target) {
    if (!source || !target || source === target) return false;
    if (source.dead || target.dead) return false;
    if (this.duels && this.duels.duelOf(source.characterId)) {
      const d = this.duels.damageScaleFor(source.characterId, target.characterId);
      return d != null;
    }
    return !!this.zoneDef?.pvp;
  }

  /** Duellende an beide Beteiligten melden (ein Format, eine Stelle). */
  emitDuelEnd(res) {
    const msg = {
      t: 'duel_end',
      winner: res.winnerName || null,
      loser: res.loserName || null,
      reason: res.reason
    };
    for (const p of this.players.values()) {
      if (p.characterId === res.duel.a || p.characterId === res.duel.b) this.emitTo(p, msg);
    }
  }

  killPlayer(player) {
    if (player.dead) return;
    player.dead = true;
    player.hp = 0;
    player.deaths = (player.deaths || 0) + 1;
    this.collectProgress(player, { type: 'deaths', count: 1 });
    // Ein laufendes Duell endet mit dem Tod — der andere gewinnt.
    if (this.duels) {
      const res = this.duels.onDeath(player.characterId);
      if (res) this.emitDuelEnd(res);
    }
    const dura = damageDurability(player.inv, 10);
    if (dura.broken.length) {
      this.emitTo(player, { t: 'durability_broken', slots: dura.broken });
      player.recalcStats();
    }
    const lost = Math.round(player.gold * 0.1);
    player.gold = Math.max(0, player.gold - lost);
    player.settleDirty = true;
    this.emit({ t: 'player_died', id: player.id, lost });
    this.persist(player);
  }

  respawnPlayer(player) {
    if (!player.dead) return { ok: false };
    player.dead = false;
    player.hp = player.maxHp;
    player.mp = player.stats.mp;
    // Startpunkt der **eigenen** Zone, nicht fest (2, 8): Das war der
    // Ashenfall-Startpunkt und hätte jeden, der in Frostmark stirbt, in eine
    // Zone mit falschen Koordinaten gesetzt — dieselbe Klasse von Fehler wie
    // die hartkodierten Preise.
    const sp = this.startPoint;
    player.x = sp.x; player.z = sp.z;
    player.buff = null;
    player.inCombat = false;
    for (const e of this.enemies.values()) if (!e.dead) e.aggro = false;
    this.emit({ t: 'player_respawned', id: player.id, x: player.x, z: player.z, hp: player.hp });
    return { ok: true, x: player.x, z: player.z };
  }

  /* ================= QUESTS ================= */

  advanceQuests(player, enemyType) {
    const q = player.quests;
    const order = ['q1', 'q2', 'q3'];
    for (const id of order) {
      const state = q[id];
      const def = QUESTS[id];
      if (!state || state.stage !== 'active') continue;
      if (def.killType !== enemyType) continue;
      state.count = Math.min(def.goal, (state.count || 0) + 1);
      this.emitTo(player, { t: 'quest_progress', quest: id, count: state.count, goal: def.goal, done: state.count >= def.goal });
      player.settleDirty = true;
    }
  }

  acceptQuest(player, questId) {
    const state = player.quests[questId];
    const def = QUESTS[questId];
    if (!def) return { ok: false, reason: 'unknown_quest' };
    if (!state) return { ok: false, reason: 'not_available' };
    if (state.stage !== 'available') return { ok: false, reason: 'bad_stage', stage: state.stage };
    state.stage = 'active';
    state.count = 0;
    player.settleDirty = true;
    this.emitTo(player, { t: 'quest_accepted', quest: questId });
    return { ok: true };
  }

  completeQuest(player, questId) {
    const state = player.quests[questId];
    const def = QUESTS[questId];
    if (!def || !state) return { ok: false, reason: 'unknown_quest' };
    if (state.stage !== 'active') return { ok: false, reason: 'not_active' };
    if ((state.count || 0) < def.goal) return { ok: false, reason: 'incomplete', count: state.count || 0, goal: def.goal };

    state.stage = 'done';
    player.gold += def.gold;
    const item = makeItem(def.ilvl + 2, { rarity: questId === 'q3' ? RARITIES[4] : RARITIES[2] });
    const equipResult = this.giveItem(player, item);
    this.gainXp(player, def.xp);

    if (questId === 'q1' && player.quests.q2) player.quests.q2.stage = 'available';
    if (questId === 'q2') {
      if (player.quests.q3) player.quests.q3.stage = 'available';
      this.spawnBoss();
    }
    player.settleDirty = true;
    this.emitTo(player, {
      t: 'quest_completed', quest: questId, gold: def.gold, xp: def.xp, item, equipped: equipResult.equipped
    });
    return { ok: true, item };
  }

  /* ================= INVENTAR ================= */

  /**
   * Item vergeben (Alt-API für Quests/Kampf).
   * Neu: Auto-Equip nur, wenn das Item besser ist UND der Level passt.
   * Passt nichts, geht es ins Postfach statt verloren zu gehen.
   */
  giveItem(player, item) {
    const granted = this.grantLootItem(player, item, null);
    return { equipped: !!(granted && granted.equipped), item, mailbox: !!(granted && granted.mailbox) };
  }

  /**
   * Ein Item in den Besitz eines Spielers überführen.
   * Duplikatschutz: pro `sourceKey` wird ein Item nur einmal vergeben.
   * @returns {object|null} Beschreibung für das Ereignis (oder null bei Duplikat)
   */
  grantLootItem(player, rawItem, sourceKey) {
    const item = { ...rawItem };
    if (sourceKey) {
      const already = player.lootRegister.find(r => r.key === sourceKey && r.itemId === item.itemId);
      if (already) return null;                       // Doppelvergabe verhindert
    }

    const current = item.slot ? player.inv.equipment[item.slot] : null;
    const levelOk = (item.levelReq || 1) <= player.level;
    // Nur echte Ausrüstung wird automatisch angelegt. Materialien, Juwelen und
    // Verbrauchsgüter wandern immer in den Beutel (sonst würden Berufe den Slot belegen).
    const better = item.kind === 'equipment' && !item.gemId && !item.material && levelOk &&
      (!current || itemScore(item) > itemScore(current));

    if (better) {
      player.inv.equipment[item.slot] = item;
      player.recalcStats();
      if (current) {
        const back = addItem(player.inv, current);
        if (!back.ok || back.partial) this.toMailbox(player, back.partial ? { ...current, count: back.partial } : current);
      }
      this.registerLoot(player, sourceKey, item);
      player.settleDirty = true;
      this.emitTo(player, { t: 'item_equipped', item, stats: player.stats });
      this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
      return { item, equipped: true, mailbox: false };
    }

    const res = addItem(player.inv, item);
    if (res.ok) {
      this.registerLoot(player, sourceKey, item);
      player.settleDirty = true;
      this.emitTo(player, { t: 'item_gained', item, partial: res.partial || 0 });
      this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
      if (res.partial) {
        this.toMailbox(player, { ...item, count: res.partial });
        return { item, equipped: false, mailbox: true, overflow: res.partial };
      }
      return { item, equipped: false, mailbox: false };
    }

    // Beutel voll -> Postfach (nichts geht verloren)
    this.toMailbox(player, item);
    this.registerLoot(player, sourceKey, item);
    player.settleDirty = true;
    this.emitTo(player, { t: 'bag_full', itemName: item.name, mailboxCount: player.mailbox.length });
    return { item, equipped: false, mailbox: true };
  }

  registerLoot(player, sourceKey, item) {
    if (!sourceKey) return;
    player.lootRegister.push({ key: sourceKey, itemId: item.itemId, at: Date.now() });
    if (player.lootRegister.length > 200) player.lootRegister.shift();
  }

  toMailbox(player, item) {
    const key = item.defId && item.kind !== 'equipment' ? item.defId : item.itemId;
    const existing = player.mailbox.find(m => (m.item.defId && m.item.kind !== 'equipment') && m.item.defId === key && m.item.count < m.item.stackSize);
    if (existing) {
      const add = Math.min(existing.item.stackSize - existing.item.count, item.count);
      existing.item.count += add;
      return;
    }
    player.mailbox.push({ item, at: Date.now() });
    player.settleDirty = true;
  }

  /* ---------- Postfach ---------- */

  /** Postfach-Inhalt (nur eigenes Postfach, niemals fremdes). */
  mailboxView(player) {
    return player.mailbox.map(m => ({ item: m.item, at: m.at }));
  }

  claimMailboxItem(player, itemId) {
    const idx = player.mailbox.findIndex(m => m.item.itemId === itemId);
    if (idx < 0) return { ok: false, reason: 'not_in_mailbox' };
    const item = player.mailbox[idx].item;
    const res = addItem(player.inv, item);
    if (!res.ok) return { ok: false, reason: 'bag_full' };
    if (res.partial) {
      player.mailbox[idx].item = { ...item, count: res.partial };
    } else {
      player.mailbox.splice(idx, 1);
    }
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    this.emitTo(player, { t: 'mailbox_claimed', item, count: 1, mailboxCount: player.mailbox.length });
    return { ok: true, item, mailboxCount: player.mailbox.length };
  }

  claimMailboxAll(player) {
    const claimed = [];
    for (const m of [...player.mailbox]) {
      const res = this.claimMailboxItem(player, m.item.itemId);
      if (!res.ok) break;
      claimed.push(res.item);
    }
    return { ok: true, claimed, mailboxCount: player.mailbox.length };
  }

  /* ---------- Inventaraktionen (alles serverseitig validiert) ---------- */

  invEquip(player, index) {
    const res = invEquip(player.inv, index, { level: player.level });
    if (!res.ok) return res;
    player.recalcStats();
    player.settleDirty = true;
    this.emitTo(player, { t: 'equipped', item: res.item, slot: res.slot, stats: player.stats });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return { ok: true, item: res.item, stats: player.stats };
  }

  invUnequip(player, slot) {
    const res = invUnequip(player.inv, slot);
    if (!res.ok) return res;
    player.recalcStats();
    player.settleDirty = true;
    this.emitTo(player, { t: 'unequipped', slot, item: res.item, stats: player.stats });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return { ok: true, item: res.item };
  }

  invMove(player, from, to) {
    const res = moveInBag(player.inv, from, to);
    if (!res.ok) return res;
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invSplit(player, index, count) {
    const res = splitStack(player.inv, index, count);
    if (!res.ok) return res;
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invDrop(player, index) {
    const res = invDrop(player.inv, index);
    if (!res.ok) return res;
    player.settleDirty = true;
    this.emitTo(player, { t: 'item_dropped', itemName: res.item.name });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invSell(player, index) {
    const res = sellItem(player.inv, index, { gold: player.gold });
    if (!res.ok) return res;
    player.gold = res.goldAfter;
    player.settleDirty = true;
    this.emitTo(player, { t: 'item_sold', itemName: res.item.name, amount: res.amount, gold: player.gold });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invSellEquipped(player, slot) {
    const res = sellEquipped(player.inv, slot, { gold: player.gold });
    if (!res.ok) return res;
    player.gold = res.goldAfter;
    player.recalcStats();
    player.settleDirty = true;
    this.emitTo(player, { t: 'item_sold', itemName: res.item.name, amount: res.amount, gold: player.gold });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invSort(player) {
    const res = sortBag(player.inv);
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invFilter(player, filter) {
    const res = setFilter(player.inv, filter);
    if (!res.ok) return res;
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory_filter', filter });
    return res;
  }

  invConsume(player, index) {
    const res = consumeItem(player.inv, index, { hp: player.hp, mp: player.mp, maxHp: player.maxHp, maxMp: player.stats.mp });
    if (!res.ok) return res;
    if (res.heal) this.healPlayer(player, res.heal);
    if (res.mana) player.mp = Math.min(player.stats.mp, player.mp + res.mana);
    player.settleDirty = true;
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  invRepair(player) {
    const res = repairAll(player.inv, { gold: player.gold });
    if (!res.ok) return res;
    player.gold -= res.cost;
    player.recalcStats();
    player.settleDirty = true;
    this.emitTo(player, { t: 'repaired', cost: res.cost, gold: player.gold });
    this.emitTo(player, { t: 'inventory', inventory: inventoryView(player.inv, { classDef: CLASSES[player.cls], level: player.level }) });
    return res;
  }

  /** Alt-API-Kompatibilität */
  equipItem(player, index) { return this.invEquip(player, index); }

  usePotion(player, kind) {
    if (player.dead) return { ok: false, reason: 'dead' };
    if (kind !== 'hp' && kind !== 'mp') return { ok: false, reason: 'bad_kind' };
    if ((player.potions[kind] || 0) <= 0) return { ok: false, reason: 'empty' };
    player.potions[kind]--;
    if (kind === 'hp') this.healPlayer(player, player.maxHp * 0.45);
    else player.mp = Math.min(player.stats.mp, player.mp + player.stats.mp * 0.6);
    player.settleDirty = true;
    this.emitTo(player, { t: 'potion', kind, potions: player.potions, hp: player.hp, mp: player.mp });
    return { ok: true };
  }

  /* ================= SIMULATION ================= */

  step(dt = TICK_MS / 1000, now = Date.now()) {
    this.tick++;
    this.tickPlayers(dt, now);
    this.tickEnemies(dt);
    this.tickSpawns(dt);
    if (this.instances && typeof this.instances.tick === 'function') this.instances.tick(dt);
  }

  tickPlayers(dt, now) {
    for (const p of this.players.values()) {
      if (p.dead) continue;
      p.atkCd = Math.max(0, p.atkCd - dt);
      p.castLock = Math.max(0, p.castLock - dt);
      for (let i = 0; i < 6; i++) p.cooldowns[i] = Math.max(0, Math.round((p.cooldowns[i] - dt) * 1000) / 1000);
      p.mp = Math.min(p.stats.mp, p.mp + MANA_REGEN * dt);
      if (p.buff && p.buff.time > 0) {
        p.buff.time -= dt;
        if (p.buff.time <= 0) p.buff = null;
      }
      if (p.combatTimer > 0) {
        p.combatTimer -= dt;
        if (p.combatTimer <= 0) p.inCombat = false;
      }
      // Heilung über Zeit (Priester/Druide)
      if (p.hots && p.hots.length) {
        let healed = 0;
        for (const hot of p.hots) {
          const take = Math.min(dt, hot.remaining);
          healed += hot.perSecond * take;
          hot.remaining -= dt;
        }
        p.hots = p.hots.filter(h => h.remaining > 0);
        if (healed > 0) {
          p.hp = Math.min(p.maxHp, p.hp + healed);
          p.combatTimer = Math.max(p.combatTimer, 2);
        }
      }
      // Talentbuff (Schildwall, Eisblock, Berserkerwut …)
      if (p.talentBuff) {
        p.talentBuff.time -= dt;
        if (p.talentBuff.time <= 0) p.talentBuff = null;
      }
      if (p.absorb) {
        p.absorb.time -= dt;
        if (p.absorb.time <= 0) p.absorb = null;
      }
      // Talent-Cooldowns herunterzählen
      if (p.talentCooldowns) {
        for (const k of Object.keys(p.talentCooldowns)) {
          p.talentCooldowns[k] = Math.max(0, Math.round((p.talentCooldowns[k] - dt) * 100) / 100);
        }
      }
      // Borkenhaut (Druide): zeitlich begrenzte Schadensreduktion
      if (p.barkskin) {
        p.barkskin.time -= dt;
        if (p.barkskin.time <= 0) p.barkskin = null;
      }
      if (!p.inCombat) p.hp = Math.min(p.maxHp, p.hp + HP_REGEN * dt);
    }
  }

  tickEnemies(dt) {
    // Nur Spieler, die sich gerade NICHT in einer Instanz befinden
    const targets = [...this.players.values()].filter(p => !p.dead && !p.instanceId);

    for (const e of this.enemies.values()) {
      if (e.dead) continue;
      if (e.instance) continue;      // Instanz-Gegner simuliert die Instanz selbst
      const def = e.def;

      // Status-Effekte
      if (e.stun > 0) { e.stun -= dt; continue; }
      if (e.slow > 0) e.slow -= dt;
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= e.burnDps * dt;
        if (e.hp <= 0) {
          const killer = targets[0];
          if (killer) this.killEnemy(killer, e);
          else { e.dead = true; e.hp = 0; }
          continue;
        }
      }

      // Nächstgelegenen Spieler suchen
      let target = null, best = Infinity;
      for (const p of targets) {
        const d = Math.hypot(p.x - e.x, p.z - e.z);
        if (d < best) { best = d; target = p; }
      }
      if (!target) { e.aggro = false; continue; }

      const d = best;
      if (!e.aggro && d < def.aggro) e.aggro = true;
      if (e.aggro && d > LEASH_RADIUS) e.aggro = false;

      const speedMul = (e.slow > 0 ? 0.45 : 1);

      if (e.aggro) {
        if (def.boss) { this.tickBoss(e, target, d, dt); continue; }
        if (def.ranged) {
          if (d > def.range) this.moveEnemyToward(e, target, e.def.speed * speedMul * dt);
          else if (d < def.range * 0.55) this.moveEnemyToward(e, target, -e.def.speed * speedMul * dt * 0.8);
          e.atkTimer -= dt;
          if (e.atkTimer <= 0 && d < def.range + 2) {
            e.atkTimer = def.atkCd;
            this.hurtPlayer(target, def.dmg);
            this.emit({ t: 'enemy_cast', id: e.id, target: target.id, x: e.x, z: e.z });
          }
        } else {
          if (d > def.range) this.moveEnemyToward(e, target, def.speed * speedMul * dt);
          else {
            e.atkTimer -= dt;
            if (e.atkTimer <= 0) {
              e.atkTimer = def.atkCd;
              this.emit({ t: 'enemy_attack', id: e.id, target: target.id });
              this.hurtPlayer(target, def.dmg);
            }
          }
        }
        if (d > 0.1) e.facing = Math.atan2(target.x - e.x, target.z - e.z);
      } else {
        // Wandern (Prototyp: wanderTimer mit Radius 1.5–6 um spawnX/spawnZ)
        e.wanderTimer -= dt;
        if (e.wanderTimer <= 0) {
          const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 4.5;
          e.wx = e.spawnX + Math.cos(a) * r;
          e.wz = e.spawnZ + Math.sin(a) * r;
          e.wanderTimer = 2.5 + Math.random() * 3;
        }
        const dx = e.wx - e.x, dz = e.wz - e.z;
        const len = Math.hypot(dx, dz);
        if (len > 0.4) {
          e.x += (dx / len) * def.speed * 0.35 * dt;
          e.z += (dz / len) * def.speed * 0.35 * dt;
          e.facing = Math.atan2(dx, dz);
        }
      }
      // Trennung, damit Gegner nicht stapeln (Prototyp: minD 0.85)
      this.separate(e, def.boss ? 1.8 : 0.85);
      e.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, e.x));
      e.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, e.z));
    }
  }

  tickBoss(e, target, d, dt) {
    const def = e.def;
    if (d > 11) this.moveEnemyToward(e, target, def.speed * dt);
    else if (d < 6) this.moveEnemyToward(e, target, -def.speed * dt * 0.9);
    e.facing = Math.atan2(target.x - e.x, target.z - e.z);

    e.atkTimer -= dt;
    if (e.atkTimer <= 0) {
      e.atkTimer = def.atkCd;
      this.hurtPlayer(target, def.dmg);
      this.emit({ t: 'boss_cast', id: e.id, target: target.id, pattern: 'triple' });
    }
    e.summonTimer -= dt;
    if (e.summonTimer <= 0) {
      e.summonTimer = 9;
      const adds = [...this.enemies.values()].filter(o => o.summoned && !o.dead).length;
      if (adds < 4) {
        const spawned = [];
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          const add = new Enemy('skeleton', e.x + Math.cos(a) * 3, e.z + Math.sin(a) * 3);
          add.summoned = true;
          add.aggro = true;
          this.enemies.set(add.id, add);
          spawned.push(add.id);
        }
        this.emit({ t: 'boss_summon', id: e.id, spawns: spawned });
      }
    }
    this.separate(e, 1.8);
  }

  moveEnemyToward(e, target, step) {
    const dx = target.x - e.x, dz = target.z - e.z;
    const len = Math.hypot(dx, dz) || 1;
    e.x += (dx / len) * step;
    e.z += (dz / len) * step;
  }

  separate(e, minD) {
    for (const o of this.enemies.values()) {
      if (o === e || o.dead) continue;
      const dx = e.x - o.x, dz = e.z - o.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 0.001 && dd < minD) {
        const push = (minD - dd) * 0.5;
        e.x += (dx / dd) * push;
        e.z += (dz / dd) * push;
      }
    }
  }

  tickSpawns(dt) {
    for (const sp of this.spawns) {
      if (sp.respawnIn > 0) {
        sp.respawnIn -= dt;
        if (sp.respawnIn <= 0) {
          const old = this.enemies.get(sp.enemyId);
          if (old) this.enemies.delete(old.id);
          const e = new Enemy(sp.type, sp.x, sp.z);
          this.enemies.set(e.id, e);
          sp.enemyId = e.id;
          sp.respawnIn = 0;
          this.emit({ t: 'enemy_spawn', enemy: this.enemyView(e) });
        }
      }
    }
    // Tote, beschworene Adds aufräumen
    for (const [id, e] of this.enemies) {
      if (e.dead && e.summoned) this.enemies.delete(id);
    }
  }
}
