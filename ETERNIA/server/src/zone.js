/**
 * ETERNIA – Server-Kern, Teil 2: Zonen-Simulation (autoritativer Spielzustand).
 *
 * Grundregel: Der Client schickt ABSICHTEN ("ich bewege mich nach X",
 * "ich caste Skill 0 auf Ziel Y"). Diese Simulation entscheidet, was daraus folgt.
 * Sie erzeugt alle Ereignisse (Schaden, Loot, XP, Tod, Respawn) und schickt sie
 * als Broadcast an die Clients. Kein Client-Ergebnis wird übernommen.
 */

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

let entitySeq = 1;

export class Player {
  constructor({ accountId, characterId, name, cls, level = 1, xp = 0, hp = null, mp = null, gold = 0,
    equip = {}, inventory = [], potions = { hp: 2, mp: 1 }, quests = {}, kills = 0, x = 2, z = 8,
    inv = null, mailbox = [], lootRegister = [] }) {
    this.id = 'p' + (entitySeq++);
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
    this.mailbox = Array.isArray(mailbox) ? mailbox : [];   // Überlauf / Postfach
    this.lootRegister = Array.isArray(lootRegister) ? lootRegister : []; // Duplikatschutz
    this.potions = potions;
    this.quests = quests;
    this.kills = kills;
    this.x = x; this.z = z; this.facing = 0;
    this.stats = deriveStats({ classDef: CLASSES[cls], level, inv: this.inv });
    // Alt-Felder (Prototyp-API) auf das neue Inventar abbilden
    this.equip = this.inv.equipment;
    this.inventory = this.inv.bag.filter(Boolean);
    this.hp = hp === null ? this.stats.hp : Math.min(hp, this.stats.hp);
    this.mp = mp === null ? this.stats.mp : Math.min(mp, this.stats.mp);
    this.cooldowns = [0, 0, 0];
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
    this.stats = deriveStats({ classDef: CLASSES[this.cls], level: this.level, inv: this.inv });
    this.hp = Math.min(this.hp, this.stats.hp);
    this.mp = Math.min(this.mp, this.stats.mp);
  }
}

export class Enemy {
  constructor(type, x, z, spawnRef = null) {
    const def = ENEMIES[type];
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
  get def() { return ENEMIES[this.type]; }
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
    this.zoneId = zoneId;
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
    for (const sp of SPAWNS) {
      const e = new Enemy(sp.type, sp.x, sp.z);
      this.enemies.set(e.id, e);
      this.spawns.push({ x: sp.x, z: sp.z, type: sp.type, enemyId: e.id, respawnIn: 0 });
    }
  }

  spawnBoss() {
    if (this.boss && !this.boss.dead) return this.boss;
    const e = new Enemy(BOSS_SPAWN.type, BOSS_SPAWN.x, BOSS_SPAWN.z);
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
      mailboxCount: p.mailbox.length
    };
  }

  publicView(p) {
    return { id: p.id, name: p.name, cls: p.cls, level: p.level, x: p.x, z: p.z, facing: p.facing, hp: p.hp, maxHp: p.maxHp };
  }

  enemyView(e) {
    return { id: e.id, type: e.type, name: e.name, x: e.x, z: e.z, facing: e.facing, hp: e.hp, maxHp: e.maxHp, aggro: e.aggro };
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

  useSkill(player, slot) {
    const cls = CLASSES[player.cls];
    const skill = cls.skills[slot];
    if (!skill) return { ok: false, reason: 'unknown_skill' };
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
    const near = (radius) => [...this.enemies.values()].filter(e =>
      !e.dead && this.canTarget(player, e) && Math.hypot(e.x - player.x, e.z - player.z) <= radius);

    switch (skill.id) {
      case 'whirlwind': {
        for (const e of near(3.6)) result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 1.15, { stun: 0.35 }));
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
          result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 1.5, { stun: 1.4 }));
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
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 2.6, { burn: 1 }));
          for (const e of [...this.enemies.values()]) {
            if (e.dead || e === target || !this.canTarget(player, e)) continue;
            if (Math.hypot(e.x - target.x, e.z - target.z) <= 2.2) {
              result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 1.3, { burn: 1 }));
            }
          }
        }
        break;
      }
      case 'frostnova': {
        for (const e of near(6.5)) result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 1.3, { slow: 3 }));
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
            result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 0.85));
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
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 1.6));
        } else {
          player.x = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.x + Math.sin(player.facing) * 4));
          player.z = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, player.z + Math.cos(player.facing) * 4));
        }
        result.dash = { fromX, fromZ, toX: player.x, toZ: player.z };
        break;
      }
      case 'poison': {
        player.buff = { id: 'poison', time: 8, dmgMult: 1.2 };
        for (const e of near(4)) result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 0.6, { burn: 1 }));
        break;
      }
      /* ---------- Zyklus 4: Paladin ---------- */
      case 'holystrike': {
        const target = this.nearestEnemy(player, 4.5);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 1.8));
        }
        // Heiliger Stoß heilt zusätzlich leicht (Tank-Sustain)
        result.heal = this.healPlayer(player, player.maxHp * 0.06);
        break;
      }
      case 'consecration': {
        // Weihe: Flächenschaden um den Spieler + Gruppe heilen
        for (const e of near(5)) result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 0.9));
        result.groupHeal = this.healGroup(player, player.maxHp * 0.08, 25);
        break;
      }
      case 'layhands': {
        // Handauflegen: stärkste Heilung im Spiel, heilt das schwächste Gruppenmitglied
        const ally = this.lowestHealthAlly(player, 30) || player;
        const amount = Math.round(ally.maxHp * 0.55);
        const healed = this.healPlayer(ally, amount);
        result.healTarget = { id: ally.id, name: ally.name, amount: healed };
        break;
      }

      /* ---------- Zyklus 4: Priester ---------- */
      case 'mend': {
        const ally = this.lowestHealthAlly(player, 30) || player;
        const healed = this.healPlayer(ally, player.stats.dmg * 3.2 + ally.maxHp * 0.08);
        result.healTarget = { id: ally.id, name: ally.name, amount: healed };
        break;
      }
      case 'renew': {
        // Erneuerung: Heilung über Zeit (HoT)
        const ally = this.lowestHealthAlly(player, 30) || player;
        this.applyHealOverTime(ally, ally.maxHp * 0.05, 8, player);
        result.hot = { id: ally.id, name: ally.name, seconds: 8 };
        break;
      }
      case 'smite': {
        const target = this.nearestEnemy(player, 12);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 2.2));
        }
        break;
      }

      /* ---------- Zyklus 4: Druide ---------- */
      case 'rejuvenation': {
        const ally = this.lowestHealthAlly(player, 30) || player;
        this.applyHealOverTime(ally, ally.maxHp * 0.06, 10, player);
        result.hot = { id: ally.id, name: ally.name, seconds: 10 };
        break;
      }
      case 'moonfire': {
        const target = this.nearestEnemy(player, 13);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 1.7, { burn: 1 }));
        }
        break;
      }
      case 'barkskin': {
        // Borkenhaut: Schadensreduktion für sich selbst und die Gruppe
        for (const ally of this.groupAllies(player, 30)) {
          ally.barkskin = { time: 8, reduction: 0.3 };
        }
        player.barkskin = { time: 8, reduction: 0.3 };
        result.buff = { id: 'barkskin', seconds: 8 };
        break;
      }

      /* ---------- Zyklus 4: Jäger ---------- */
      case 'aimedshot': {
        const target = this.nearestEnemy(player, 16);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 2.9));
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
            result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 0.9));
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
            result.effects.push(this.damageEnemy(player, e, player.stats.dmg * 0.5, { slow: 5, stun: 0.6 }));
          }
        }
        break;
      }

      /* ---------- Zyklus 4: Hexenmeister ---------- */
      case 'shadowbolt': {
        const target = this.nearestEnemy(player, 13);
        if (target) {
          player.facing = Math.atan2(target.x - player.x, target.z - player.z);
          result.effects.push(this.damageEnemy(player, target, player.stats.dmg * 2.4));
        }
        break;
      }
      case 'corruption': {
        const target = this.nearestEnemy(player, 12);
        if (target) {
          // Verderbnis: starker Schaden über Zeit
          target.burn = Math.max(target.burn, 9);
          target.burnDps = Math.max(target.burnDps, Math.round(player.stats.dmg * 0.45));
          result.effects.push({ enemyId: target.id, dmg: 0, crit: false, hp: Math.round(Math.max(0, target.hp)), dot: 9 });
        }
        break;
      }
      case 'lifeDrain': {
        const target = this.nearestEnemy(player, 10);
        if (target) {
          const hit = this.damageEnemy(player, target, player.stats.dmg * 1.6);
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
    const dmg = rollDamage(baseDmg, crit, buffMult);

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
    const gold = randomInt(def.gold[0], def.gold[1]);
    const drops = [];

    if (!enemy.summoned) {
      player.kills++;
      player.gold += gold;
      player.settleDirty = true;
    }
    this.gainXp(player, xp);
    this.advanceQuests(player, enemy.type);

    // Loot: RNG nur serverseitig, Duplikatschutz über lootRegister.
    // Der Killer bekommt seine Beute; jedes weitere Gruppenmitglied in der Zone
    // würfelt UNABHÄNGIG (personal loot) — kein gemeinsames Register, damit
    // niemand einem anderen die Beute wegschnappen kann.
    const roll = rollLoot(enemy.type, { playerLevel: player.level });
    for (const item of roll.items) {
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
  healGroup(player, amountEach, radius = 25) {
    let total = 0;
    for (const ally of this.groupAllies(player, radius)) total += this.healPlayer(ally, amountEach);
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

  healPlayer(player, amount) {
    const before = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + amount);
    const healed = Math.round(player.hp - before);
    if (healed > 0) this.emitTo(player, { t: 'heal', id: player.id, amount: healed, hp: player.hp });
    return healed;
  }

  hurtPlayer(player, rawDamage) {
    if (player.dead) return 0;
    let dmg = mitigate(rawDamage, player.stats.arm);
    // Borkenhaut reduziert den Schaden prozentual (nach Rüstung)
    if (player.barkskin && player.barkskin.time > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - player.barkskin.reduction)));
    }
    player.hp = Math.max(0, player.hp - dmg);
    player.combatTimer = 5;
    player.inCombat = true;
    this.emitTo(player, { t: 'damaged', id: player.id, dmg, hp: player.hp });
    this.emit({ t: 'combat', id: player.id, hp: player.hp, dmg });
    if (player.hp <= 0) this.killPlayer(player);
    return dmg;
  }

  killPlayer(player) {
    if (player.dead) return;
    player.dead = true;
    player.hp = 0;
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
    player.x = 2; player.z = 8;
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
    const better = item.kind === 'equipment' && levelOk &&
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
      for (let i = 0; i < 3; i++) p.cooldowns[i] = Math.max(0, Math.round((p.cooldowns[i] - dt) * 1000) / 1000);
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
