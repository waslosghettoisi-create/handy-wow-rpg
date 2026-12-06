/**
 * ETERNIA – Dungeon-Instanzen.
 *
 * Eine Instanz ist ein eigener, isolierter Simulationsraum:
 *  - eigene Gegner und ein eigener Boss
 *  - eigene Boden-Effekte und Fallen
 *  - eigene Mitgliederliste (1/2/3/5 Spieler)
 *  - eigener Fortschritt (Raum, Bossphase, Belohnungen)
 *
 * Wichtig: Spieler bleiben im selben `ZoneServer` (dort liegen Positionen,
 * Kampf, Inventar, Persistenz). Die Instanz liefert dem ZoneServer nur die
 * ZIELE (welche Gegner sind für diesen Spieler relevant) und übernimmt die
 * Belohnungen für ihre eigenen Gegner. Dadurch gibt es weiterhin genau eine
 * autoritative Schadens- und Lootstelle.
 */

import { TRAP_TYPES, DIFFICULTIES } from './definitions.js';
import { CONTENT, bossOf, mobOf, kindOf, bossChainOf } from './content.js';
import {
  scaleMob, scaleBoss, completionReward, bossLootPlan, raidBossLootPlan, raidBossReward
} from './scaling.js';
import { BossController } from './bosses.js';
import { makeEquipment } from '../items.js';
import { rollLoot } from '../inventory.js';
import { CLASS_ROLES } from '../config.js';

let instSeq = 1;
let mobSeq = 1;

const RESET_DELAY = 6;        // Sekunden bis zum Boss-Reset nach Wipe
const CLEANUP_AFTER_CLEAR = 120; // Sekunden, die eine abgeschlossene Instanz bestehen bleibt

export class DungeonInstance {
  constructor({ id = null, dungeonId, difficulty = 'normal', leaderCharId = null, world, rng = Math.random, manager = null }) {
    const def = CONTENT[dungeonId];
    if (!def) throw new Error('unknown_dungeon');
    const diff = DIFFICULTIES[difficulty];
    if (!diff) throw new Error('unknown_difficulty');

    this.id = id || `di${instSeq++}`;
    this.dungeonId = dungeonId;
    this.def = def;
    this.kind = def.kind === 'raid' ? 'raid' : 'dungeon';
    this.bossChain = bossChainOf(dungeonId);   // Raid: mehrere Bosse, Dungeon: genau einer
    this.bossIndex = 0;                        // welcher Boss der Kette gerade aktiv ist
    this.defeatedBosses = [];                  // Namen der besiegten Bosse (für Anzeige/Persistenz)
    this.difficulty = difficulty;
    this.diff = diff;
    this.leaderCharId = leaderCharId;
    this.world = world;
    this.rng = rng;
    this.manager = manager;      // für Persistenz (Fortschritt, Belohnungen)

    this.status = 'waiting';       // waiting | active | cleared | failed
    this.roomIndex = -1;           // -1 = noch nicht gestartet
    this.roomsCleared = 0;
    this.members = new Map();      // charId -> { charId, name, cls, level, role, ready }
    this.mobs = new Map();         // mobId -> mob
    this.groundEffects = [];
    this.boss = null;
    this.bossController = null;
    this.rewardsGranted = new Set();  // charIds, die Abschlussbelohnung erhalten haben
    this.bossLootGranted = new Set(); // "<charId>:<idx>" gegen Doppelvergabe
    // Vergabe-Register: "<enemyId>:<charId>" — ein Gegner belohnt einen Charakter
    // nur EINMAL. Das schützt auch dann, wenn ein Client den Kill wiederholt auslöst
    // und dadurch neue Item-IDs entstehen würden.
    this.rewarded = new Set();
    this.createdAt = Date.now();
    this.clearedAt = null;
    this.wipeCount = 0;
    this.resetTimer = 0;
    this.cleanupTimer = 0;
    this.trapCooldowns = new Map();   // "<charId>:<trapIndex>" -> Sekunden
    this.log = [];
  }

  /* ================= MITGLIEDER ================= */

  addMember(player, { leader = false } = {}) {
    if (this.members.size >= this.maxGroupSize) {
      return { ok: false, reason: 'instance_full', max: this.maxGroupSize };
    }
    if (player.level < this.def.minLevel) {
      return { ok: false, reason: 'level_too_low', required: this.def.minLevel, level: player.level };
    }
    if (player.level < this.diff.minLevel) {
      return { ok: false, reason: 'difficulty_too_low', required: this.diff.minLevel, level: player.level };
    }
    this.members.set(player.characterId, {
      charId: player.characterId,
      name: player.name,
      cls: player.cls,
      level: player.level,
      role: roleOf(player.cls),
      ready: false,
      online: true
    });
    player.instanceId = this.id;
    player.x = this.def.entrance.x + (this.members.size - 1) * 0.9;
    player.z = this.def.entrance.z;
    if (leader && !this.leaderCharId) this.leaderCharId = player.characterId;
    return { ok: true };
  }

  removeMember(charId) {
    this.members.delete(charId);
    return this.members.size === 0;
  }

  setReady(charId, ready) {
    const m = this.members.get(charId);
    if (!m) return { ok: false, reason: 'not_member' };
    m.ready = !!ready;
    return { ok: true, allReady: this.allReady() };
  }

  allReady() {
    if (this.members.size === 0) return false;
    for (const m of this.members.values()) if (!m.ready) return false;
    return true;
  }

  get maxGroupSize() {
    return Math.max(...this.def.groupSizes);
  }

  hasMember(charId) {
    return this.members.has(charId);
  }

  alivePlayers() {
    const out = [];
    for (const m of this.members.values()) {
      const p = this.world.findPlayerByCharacterId(m.charId);
      if (p && !p.dead) out.push(p);
    }
    return out;
  }

  /** Lebende Gegner (für Add-Zählung des BossControllers). */
  aliveMobs() {
    return [...this.mobs.values()].filter(m => !m.dead);
  }

  playerByCharId(charId) {
    return this.world.findPlayerByCharacterId(charId);
  }

  /* ================= LEBENSZYKLUS ================= */

  /** Kleinste erlaubte Gruppengröße (Raid: exakt 10 oder 20, Dungeon: 1). */
  get minGroupSize() {
    return Math.min(...this.def.groupSizes);
  }

  /** Ist die aktuelle Mitgliederzahl für diesen Inhalt zulässig? */
  isValidGroupSize(n = this.members.size) {
    return this.def.groupSizes.includes(n);
  }

  start() {
    if (this.status === 'active') return { ok: false, reason: 'already_started' };
    if (this.members.size === 0) return { ok: false, reason: 'no_members' };
    if (!this.allReady()) return { ok: false, reason: 'not_all_ready' };
    // Raids haben feste Größen (10/20): eine halbe Gruppe startet nicht.
    if (!this.isValidGroupSize()) {
      return {
        ok: false, reason: 'invalid_group_size',
        required: this.def.groupSizes, members: this.members.size
      };
    }
    this.status = 'active';
    this.spawnRoom(0);
    this.emit({ t: 'dungeon_started', instanceId: this.id, dungeon: this.def.id, difficulty: this.difficulty, room: this.roomView() });
    return { ok: true };
  }

  spawnRoom(index) {
    const room = this.def.rooms[index];
    if (!room) return null;
    this.roomIndex = index;

    // Gegner in einem Halbkreis vor der Gruppe platzieren
    const baseZ = this.def.entrance.z + (index + 1) * 14;
    let i = 0;
    for (const group of room.mobs) {
      for (let n = 0; n < group.count; n++) {
        const tpl = scaleMob(
          MOB_TEMPLATE(group.type), this.difficulty, this.members.size,
          this.def.recommendedLevel, this.kind
        );
        const angle = (i / 5) * Math.PI - Math.PI / 2;
        const mob = {
          kind: 'mob',
          id: `m${mobSeq++}`,
          instance: this,
          instanceId: this.id,
          type: group.type,
          name: tpl.name,
          role: tpl.role,
          elite: !!tpl.elite,
          hp: tpl.maxHp,
          maxHp: tpl.maxHp,
          dmg: tpl.dmg,
          speed: tpl.speed,
          range: tpl.range,
          atkCd: tpl.atkCd,
          atkTimer: 1 + this.rng(),
          aggro: tpl.aggro,
          xp: tpl.xp,
          x: Math.cos(angle) * (4 + i * 0.6),
          z: Math.min(this.def.bossArena.z - 4, baseZ + Math.sin(angle) * 4),
          facing: Math.PI,
          dead: false,
          summoned: false,
          stun: 0,
          slow: 0,
          burn: 0,
          burnDps: 0
        };
        this.mobs.set(mob.id, mob);
        this.world.enemies.set(mob.id, mob);   // gleiche Zielsuche wie in der Hauptwelt
        i++;
      }
    }
    this.emit({
      t: 'dungeon_room', instanceId: this.id, roomIndex: index,
      name: room.name, room: this.roomView()
    });
    return room;
  }

  /** Alle Gegner (inkl. Boss) sind tot → nächster Raum oder Boss. */
  checkRoomCleared() {
    if (this.status !== 'active') return false;
    const aliveNamed = [...this.mobs.values()].filter(m => !m.dead && !m.summoned);
    if (aliveNamed.length > 0) return false;

    // Raum leer → nächster Raum
    if (this.roomIndex + 1 < this.def.rooms.length) {
      this.roomsCleared++;
      this.spawnRoom(this.roomIndex + 1);
      return true;
    }

    // Letzter Raum leer → aktueller Boss der Kette erscheint
    if (!this.boss) {
      this.spawnBoss();
      return true;
    }
    return false;
  }

  spawnBoss() {
    const bossKey = this.bossChain[this.bossIndex] || this.def.bossKey;
    const tpl = bossOf(bossKey);
    if (!tpl) throw new Error('unknown_boss:' + bossKey);
    const scaled = scaleBoss(
      tpl, this.difficulty, this.members.size, this.def.recommendedLevel, this.kind
    );
    const arena = this.def.bossArena;
    const boss = {
      kind: 'mob',
      id: `m${mobSeq++}`,
      instance: this,
      instanceId: this.id,
      type: tpl.id,
      name: scaled.name,
      title: scaled.title,
      role: 'boss',
      elite: true,
      isBoss: true,
      boss: true,
      hp: scaled.maxHp,
      maxHp: scaled.maxHp,
      dmg: scaled.dmg,
      speed: scaled.speed,
      range: scaled.range,
      atkCd: scaled.atkCd,
      atkTimer: scaled.atkCd,
      aggro: scaled.aggro,
      xp: scaled.xp,
      x: arena.x,
      z: arena.z,
      facing: Math.PI,
      dead: false,
      summoned: false,
      stun: 0, slow: 0, burn: 0, burnDps: 0,
      enrageAt: scaled.enrageAt,
      enraged: false,
      summonInterval: scaled.summonInterval,
      addKind: scaled.adds,
      bossKey,
      bossIndex: this.bossIndex,
      bossCount: this.bossChain.length
    };
    this.mobs.set(boss.id, boss);
    this.world.enemies.set(boss.id, boss);
    this.boss = boss;
    this.bossController = new BossController({
      boss, patterns: scaled.patterns, world: this.world, instance: this, rng: this.rng
    });
    this.emit({
      t: 'dungeon_boss_spawn', instanceId: this.id, boss: this.bossController.view(),
      arena: this.def.bossArena,
      kind: this.kind, bossIndex: this.bossIndex, bossCount: this.bossChain.length
    });
    return boss;
  }

  /* ================= KAMPF-HILFEN ================= */

  /** Der Boss beschwört Diener. */
  spawnBossAdds(boss, count) {
    const kinds = boss.addKind || ['bone_servant'];
    const spawned = [];
    for (let i = 0; i < count; i++) {
      const type = kinds[Math.floor(this.rng() * kinds.length)];
      const tpl = scaleMob(
        MOB_TEMPLATE(type), this.difficulty, this.members.size, this.def.recommendedLevel, this.kind
      );
      const angle = this.rng() * Math.PI * 2;
      const mob = {
        kind: 'mob',
        id: `m${mobSeq++}`,
        instance: this,
        instanceId: this.id,
        type,
        name: tpl.name,
        role: tpl.role,
        elite: false,
        hp: Math.round(tpl.maxHp * 0.7),
        maxHp: Math.round(tpl.maxHp * 0.7),
        dmg: tpl.dmg,
        speed: tpl.speed,
        range: tpl.range,
        atkCd: tpl.atkCd,
        atkTimer: 1,
        aggro: 60,
        xp: Math.round(tpl.xp * 0.5),
        x: boss.x + Math.cos(angle) * 3.2,
        z: boss.z + Math.sin(angle) * 3.2,
        facing: angle,
        dead: false,
        summoned: true,
        stun: 0, slow: 0, burn: 0, burnDps: 0
      };
      this.mobs.set(mob.id, mob);
      this.world.enemies.set(mob.id, mob);
      spawned.push(mob.id);
    }
    return spawned;
  }

  addGroundEffect(eff) {
    const effect = {
      id: `g${mobSeq++}`,
      kind: eff.kind || 'generic',
      x: eff.x, z: eff.z,
      radius: eff.radius || 3,
      duration: eff.duration ?? 6,
      telegraph: eff.telegraph || 0,
      dmgPerSec: eff.dmgPerSec || 0,
      healBossPerSec: eff.healBossPerSec || 0,
      silence: !!eff.silence,
      elapsed: 0
    };
    this.groundEffects.push(effect);
    return effect;
  }

  /** Schaden an einem Spieler, der in dieser Instanz steht. */
  damagePlayer(player, amount, opts = {}) {
    if (player.dead) return 0;
    const pierce = opts.armorPierce || 0;
    const armor = player.stats.arm * (1 - pierce);
    const dmg = this.world.mitigateFor(player, amount, armor);
    player.hp = Math.max(0, player.hp - dmg);
    player.inCombat = true;
    player.combatTimer = 5;
    this.emitTo(player, { t: 'damaged', id: player.id, dmg, hp: player.hp, source: opts.source || 'dungeon' });
    if (player.hp <= 0) this.world.killPlayer(player);
    return dmg;
  }

  /** Ist der Spieler gerade schweigend (Fähigkeiten blockiert)? */
  isSilenced(player) {
    for (const e of this.groundEffects) {
      if (!e.silence) continue;
      if (e.telegraph > 0) continue;      // Feld baut sich noch auf
      if (Math.hypot(player.x - e.x, player.z - e.z) <= e.radius) return true;
    }
    return false;
  }

  /* ================= GEGNER-TOD ================= */

  /**
   * Wird von ZoneServer.killEnemy aufgerufen, wenn ein Instanz-Gegner stirbt.
   * Alle Belohnungen entstehen HIER (serverseitig), mit Duplikatschutz.
   */
  onEnemyKilled(player, enemy) {
    // Doppelvergabe verhindern: derselbe Gegner belohnt denselben Charakter nur einmal
    const guardKey = `${enemy.id}:${player.characterId}`;
    if (this.rewarded.has(guardKey)) {
      return { ok: false, reason: 'already_rewarded' };
    }
    this.rewarded.add(guardKey);

    const isBoss = !!enemy.isBoss;

    // XP + Gold für alle Gruppenmitglieder in der Instanz (Gruppenbelohnung)
    const receivers = this.alivePlayers().length ? this.alivePlayers() : [player];
    const xpEach = Math.round((enemy.xp || 0) / 1);
    let goldTotal = 0;

    for (const p of receivers) {
      this.world.gainXp(p, xpEach);
      const gold = this.rollGold(enemy);
      p.gold += gold;
      goldTotal += gold;
      p.settleDirty = true;
    }

    const drops = [];

    // Individuelle Beute je Spieler (personal loot)
    for (const p of receivers) {
      const key = `dungeon:${this.id}:${enemy.id}:${p.characterId}`;
      const loot = isBoss
        ? { items: this.rollBossItems(p, enemy) }
        : { items: this.rollMobItems(p, enemy) };

      for (let idx = 0; idx < loot.items.length; idx++) {
        const item = loot.items[idx];
        const sourceKey = isBoss ? `${key}:boss:${idx}` : `${key}:${idx}`;
        const granted = this.world.grantLootItem(p, item, sourceKey);
        if (!granted) continue;   // Duplikat → verworfen
        drops.push({
          player: p.characterId, name: item.name, rarity: item.rarity,
          equipped: !!granted.equipped, mailbox: !!granted.mailbox
        });
      }
    }

    this.emit({
      t: 'dungeon_kill', instanceId: this.id, enemyId: enemy.id, name: enemy.name,
      boss: isBoss, xp: xpEach, gold: goldTotal, drops: drops.slice(0, 20),
      room: this.roomView(),
      bossIndex: isBoss ? this.bossIndex : undefined,
      bossCount: isBoss ? this.bossChain.length : undefined
    });

    if (isBoss) this.onBossDefeated(enemy);
    else this.checkRoomCleared();
    return { ok: true, drops, xp: xpEach, gold: goldTotal };
  }

  /**
   * Ein Boss ist gefallen.
   *  - Dungeon: der einzige Boss → Instanz abgeschlossen.
   *  - Raid:    Zwischenboss → nächster Raumblock und nächster Boss;
   *             Endboss → Instanz abgeschlossen.
   * Das ist der einzige Unterschied zwischen Dungeon und Raid im Ablauf.
   */
  onBossDefeated(enemy) {
    const isFinal = this.bossIndex >= this.bossChain.length - 1;
    if (!isFinal) {
      this.defeatedBosses.push(enemy.name);
      this.bossIndex++;
      this.boss = null;
      this.bossController = null;
      this.groundEffects = [];
      this.emit({
        t: 'dungeon_boss_down', instanceId: this.id,
        name: enemy.name, bossIndex: this.bossIndex - 1, bossCount: this.bossChain.length,
        nextBoss: true, defeated: [...this.defeatedBosses]
      });
      // Nächster Raumblock; ist der Inhalt erschöpft, erscheint direkt der nächste Boss
      if (this.roomIndex + 1 < this.def.rooms.length) this.spawnRoom(this.roomIndex + 1);
      else this.spawnBoss();
      return;
    }
    this.defeatedBosses.push(enemy.name);
    this.emit({
      t: 'dungeon_boss_down', instanceId: this.id,
      name: enemy.name, bossIndex: this.bossIndex, bossCount: this.bossChain.length,
      nextBoss: false, defeated: [...this.defeatedBosses]
    });
    this.complete();
  }

  rollGold(enemy) {
    const mult = this.diff.goldMult * (enemy.isBoss ? 1 : 0.35);
    const base = enemy.isBoss ? 120 : 12;
    return Math.max(1, Math.round(base * mult * (0.8 + this.rng() * 0.5)));
  }

  rollMobItems(player, enemy) {
    // Normale Gegner: Beute nach bestehender Tabelle, Rarität leicht angehoben
    const table = enemy.elite ? 'necromancer' : 'skeleton';
    const roll = rollLoot(table, { playerLevel: player.level, rng: this.rng });
    const items = roll.items;
    if (this.diff.order >= 1 && this.rng() < 0.35 * this.diff.lootMult) {
      items.push(makeEquipment(Math.max(1, player.level), { rng: this.rng, rarity: this.diff.order >= 2 ? 'rare' : 'uncommon' }));
    }
    return items;
  }

  rollBossItems(player, enemy) {
    const plan = this.kind === 'raid'
      ? raidBossLootPlan(this.def, this.difficulty, this.bossIndex, this.bossChain.length)
      : bossLootPlan(this.def, this.difficulty);
    const items = [];
    for (const entry of plan) {
      const it = makeEquipment(Math.max(1, this.def.recommendedLevel + 2), {
        slot: entry.slot, rarity: entry.rarity, rng: this.rng
      });
      it.name = entry.name;                       // Boss-exklusiver Name
      it.bossOnly = true;
      it.dungeon = this.def.id;
      items.push(it);
    }
    // Zusätzliche Zufallsbeute (Rarität nach Schwierigkeit)
    const extraRarity = ['rare', 'rare', 'epic', 'legendary'][Math.min(3, this.diff.order)];
    items.push(makeEquipment(this.def.recommendedLevel + 2, { rng: this.rng, rarity: extraRarity }));
    return items;
  }

  /* ================= ABSCHLUSS / WIPE ================= */

  complete() {
    if (this.status === 'cleared') return;
    this.status = 'cleared';
    this.clearedAt = Date.now();
    this.cleanupTimer = CLEANUP_AFTER_CLEAR;

    const reward = completionReward(this.def, this.difficulty);
    const granted = [];
    for (const charId of this.members.keys()) {
      // Belohnung nur EINMAL pro Instanz und Charakter (auch nach Reconnect)
      if (this.rewardsGranted.has(charId)) continue;
      const p = this.playerByCharId(charId);
      // Doppelvergabe zusätzlich über die Datenbank absichern (auch bei Neustart/Parallelfall)
      if (this.manager && this.manager.store) {
        const claim = this.manager.store.claimDungeonReward(this.id, charId, { xp: reward.xp, gold: reward.gold });
        if (!claim.ok) { granted.push({ charId, alreadyGranted: true }); continue; }
      }
      this.rewardsGranted.add(charId);
      if (!p) {
        // Offline-Mitglied: über das Postfach entschädigen, damit nichts verloren geht
        this.mailCompletionReward(charId, reward);
        granted.push({ charId, offline: true });
        continue;
      }
      this.world.gainXp(p, reward.xp);
      p.gold += reward.gold;
      p.settleDirty = true;
      // Verträge und Gildenquests: Abschluss zählt (Raid getrennt von Dungeon)
      const isRaidContent = this.def.kind === 'raid' || !!this.def.raid;
      this.world.contractProgress(p, { type: 'dungeon', raid: isRaidContent, count: 1 });
      if (isRaidContent) this.world.contractProgress(p, { type: 'raid', count: 1 });
      this.world.guildProgress?.(p, { type: 'dungeon', count: 1 });
      if (this.world.guilds) {
        const guild = this.world.guilds.ofCharacter(p.characterId);
        if (guild) this.world.guilds.addXp(guild, 400);
      }
      for (let i = 0; i < reward.itemCount; i++) {
        const key = `dungeon:${this.id}:complete:${charId}:${i}`;
        const item = makeEquipment(this.def.recommendedLevel + 1, {
          rng: this.rng, rarity: this.diff.order >= 2 ? 'epic' : 'rare'
        });
        this.world.grantLootItem(p, item, key);
      }
      granted.push({ charId, xp: reward.xp, gold: reward.gold, items: reward.itemCount });
      if (this.manager && this.manager.store) {
        try {
          this.manager.store.recordDungeonClear(
            charId, this.def.id, this.difficulty, Math.round((Date.now() - this.createdAt) / 1000)
          );
        } catch { /* Fortschritt ist Statistik, darf den Abschluss nicht blockieren */ }
      }
    }

    this.emit({
      t: 'dungeon_cleared', instanceId: this.id, dungeon: this.def.id, difficulty: this.difficulty,
      xp: reward.xp, gold: reward.gold, items: reward.itemCount, rewards: granted,
      durationSeconds: Math.round((Date.now() - this.createdAt) / 1000)
    });
  }

  mailCompletionReward(charId, reward) {
    // Ohne geladenen Spieler kein Inventarzugriff: Uhr-feste Gutschrift beim nächsten Login
    this.pendingRewards = this.pendingRewards || [];
    this.pendingRewards.push({ charId, xp: reward.xp, gold: reward.gold, at: Date.now(), instanceId: this.id });
  }

  /** Alle Spieler tot → Boss-Reset (Wipe). */
  handleWipe() {
    if (this.status !== 'active') return false;
    const anyAlive = this.alivePlayers().length > 0;
    if (anyAlive) return false;
    if (this.resetTimer > 0) return false;

    this.wipeCount++;
    this.resetTimer = RESET_DELAY;
    this.emit({
      t: 'dungeon_wipe', instanceId: this.id,
      wipeCount: this.wipeCount, resetIn: RESET_DELAY
    });
    return true;
  }

  resetEncounter() {
    // Boss zurücksetzen: volles Leben, Phase 1, keine Adds, keine Effekte
    for (const [id, mob] of [...this.mobs]) {
      if (mob.summoned) {
        this.mobs.delete(id);
        this.world.enemies.delete(id);
      }
    }
    this.groundEffects = [];

    if (this.boss) {
      const tpl = bossOf(this.boss.bossKey || this.bossChain[this.bossIndex] || this.def.bossKey);
      const scaled = scaleBoss(
        tpl, this.difficulty, this.members.size, this.def.recommendedLevel, this.kind
      );
      this.boss.hp = scaled.maxHp;
      this.boss.maxHp = scaled.maxHp;
      this.boss.dmg = scaled.dmg;
      this.boss.atkCd = scaled.atkCd;
      this.boss.atkTimer = scaled.atkCd;
      this.boss.enraged = false;
      this.boss.x = this.def.bossArena.x;
      this.boss.z = this.def.bossArena.z;
      this.bossController = new BossController({
        boss: this.boss, patterns: scaled.patterns, world: this.world, instance: this, rng: this.rng
      });
    }

    // Spieler am Eingang wiederbeleben (halb volle Werte)
    for (const m of this.members.values()) {
      const p = this.playerByCharId(m.charId);
      if (!p) continue;
      p.dead = false;
      p.hp = Math.round(p.maxHp * 0.6);
      p.mp = p.stats.mp;
      p.buff = null;
      p.inCombat = false;
      p.x = this.def.entrance.x;
      p.z = this.def.entrance.z;
      this.emitTo(p, { t: 'player_respawned', id: p.id, x: p.x, z: p.z, hp: p.hp });
    }

    this.emit({ t: 'dungeon_boss_reset', instanceId: this.id, boss: this.bossController ? this.bossController.view() : null });
  }

  /* ================= TICK ================= */

  tick(dt) {
    if (this.resetTimer > 0) {
      this.resetTimer -= dt;
      if (this.resetTimer <= 0) this.resetEncounter();
    }

    if (this.status === 'cleared') {
      this.cleanupTimer -= dt;
      return;
    }
    if (this.status !== 'active') return;

    this.tickTraps(dt);
    this.tickGroundEffects(dt);

    if (this.bossController) this.bossController.update(dt);
    this.tickMobs(dt);
    this.handleWipe();
    this.checkRoomCleared();
  }

  tickTraps(dt) {
    const players = this.alivePlayers();
    for (let i = 0; i < this.def.traps.length; i++) {
      const trap = this.def.traps[i];
      const type = TRAP_TYPES[trap.type];
      if (!type) continue;
      for (const p of players) {
        const key = `${p.characterId}:${i}`;
        const cd = this.trapCooldowns.get(key) || 0;
        if (cd > 0) { this.trapCooldowns.set(key, cd - dt); continue; }
        const radius = trap.radius || type.radius;
        if (Math.hypot(p.x - trap.x, p.z - trap.z) > radius) continue;
        const dmg = Math.round(p.maxHp * type.dmgPct);
        this.damagePlayer(p, dmg, { source: 'trap' });
        this.trapCooldowns.set(key, 1.5);
        this.emit({ t: 'dungeon_trap', instanceId: this.id, trap: type.id, name: type.name, x: trap.x, z: trap.z });
      }
    }
  }

  tickGroundEffects(dt) {
    for (const eff of [...this.groundEffects]) {
      eff.elapsed += dt;
      if (eff.telegraph > 0) {
        eff.telegraph -= dt;
        if (eff.telegraph <= 0) {
          this.emit({ t: 'dungeon_ground_trigger', instanceId: this.id, kind: eff.kind, x: eff.x, z: eff.z, radius: eff.radius });
        }
        continue;
      }
      for (const p of this.alivePlayers()) {
        if (Math.hypot(p.x - eff.x, p.z - eff.z) > eff.radius) continue;
        if (eff.dmgPerSec > 0) this.damagePlayer(p, eff.dmgPerSec * dt, { source: 'ground' });
        if (eff.silence) p.silenced = true;
      }
      if (eff.healBossPerSec > 0 && this.boss && !this.boss.dead) {
        this.boss.hp = Math.min(this.boss.maxHp, this.boss.hp + eff.healBossPerSec * dt);
      }
      eff.duration -= dt;
      if (eff.duration <= 0) {
        this.groundEffects = this.groundEffects.filter(e => e !== eff);
      }
    }
  }

  tickMobs(dt) {
    const players = this.alivePlayers();
    for (const mob of this.mobs.values()) {
      if (mob.dead) continue;
      if (mob.isBoss) continue;   // Boss macht der BossController

      if (mob.stun > 0) { mob.stun -= dt; continue; }
      if (mob.slow > 0) mob.slow -= dt;
      if (mob.burn > 0) {
        mob.burn -= dt;
        mob.hp -= mob.burnDps * dt;
        if (mob.hp <= 0) {
          const killer = players[0];
          if (killer) this.world.killEnemy(killer, mob);
          else { mob.dead = true; this.mobs.delete(mob.id); this.world.enemies.delete(mob.id); }
          continue;
        }
      }
      if (!players.length) continue;

      // Ziel: nächster Spieler
      let target = null, best = Infinity;
      for (const p of players) {
        const d = Math.hypot(p.x - mob.x, p.z - mob.z);
        if (d < best) { best = d; target = p; }
      }
      if (!target || best > 60) continue;

      mob.facing = Math.atan2(target.x - mob.x, target.z - mob.z);
      const speedMul = mob.slow > 0 ? 0.5 : 1;

      if (mob.role === 'healer') {
        // Heilt den Boss, sonst den nächsten verletzten Gegner
        const hurt = this.boss && !this.boss.dead && this.boss.hp < this.boss.maxHp ? this.boss : null;
        if (hurt && best < 14) {
          mob.atkTimer -= dt;
          if (mob.atkTimer <= 0) {
            mob.atkTimer = mob.atkCd;
            hurt.hp = Math.min(hurt.maxHp, hurt.hp + hurt.maxHp * 0.02);
            this.emit({ t: 'dungeon_mob_heal', instanceId: this.id, mobId: mob.id, targetId: hurt.id });
          }
          if (best > 8) this.moveToward(mob, target, mob.speed * speedMul * dt);
        } else if (best > mob.range) this.moveToward(mob, target, mob.speed * speedMul * dt);
        continue;
      }

      if (mob.role === 'ranged' || mob.role === 'bomber') {
        if (best > mob.range) this.moveToward(mob, target, mob.speed * speedMul * dt);
        else if (best < mob.range * 0.55) this.moveToward(mob, target, -mob.speed * speedMul * dt * 0.8);
        mob.atkTimer -= dt;
        if (mob.atkTimer <= 0 && best <= mob.range + 2) {
          mob.atkTimer = mob.atkCd;
          if (mob.role === 'bomber') {
            this.addGroundEffect({
              kind: 'bomb', x: target.x, z: target.z, radius: 2.6,
              telegraph: 1.0, duration: 0.3, dmgPerSec: mob.dmg * 2.2
            });
            this.emit({ t: 'dungeon_mob_cast', instanceId: this.id, mobId: mob.id, kind: 'bomb', x: target.x, z: target.z });
          } else {
            this.damagePlayer(target, mob.dmg, { source: 'mob' });
            this.emit({ t: 'dungeon_mob_cast', instanceId: this.id, mobId: mob.id, kind: 'bolt', target: target.id });
          }
        }
        continue;
      }

      // Nahkämpfer / Elite / Stürmer
      if (mob.role === 'charger' && best > 6 && best < 18) {
        this.moveToward(mob, target, mob.speed * 1.8 * speedMul * dt);
      } else if (best > mob.range) {
        this.moveToward(mob, target, mob.speed * speedMul * dt);
      }
      if (best <= mob.range + 0.35) {
        mob.atkTimer -= dt;
        if (mob.atkTimer <= 0) {
          mob.atkTimer = mob.atkCd;
          this.damagePlayer(target, mob.dmg, { source: 'mob' });
          this.emit({ t: 'dungeon_mob_attack', instanceId: this.id, mobId: mob.id, target: target.id });
        }
      }
    }

    // Tote, beschworene Adds entfernen
    for (const [id, mob] of [...this.mobs]) {
      if (mob.dead && mob.summoned) {
        this.mobs.delete(id);
        this.world.enemies.delete(id);
      }
    }
  }

  moveToward(mob, target, step) {
    const dx = target.x - mob.x, dz = target.z - mob.z;
    const len = Math.hypot(dx, dz) || 1;
    mob.x += (dx / len) * step;
    mob.z += (dz / len) * step;
  }

  /* ================= ANSICHTEN ================= */

  roomView() {
    const total = this.def.rooms.length;
    const alive = [...this.mobs.values()].filter(m => !m.dead && !m.summoned).length;
    return {
      index: this.roomIndex,
      total,
      name: this.roomIndex >= 0 ? this.def.rooms[this.roomIndex].name : null,
      cleared: this.roomsCleared,
      enemiesAlive: alive
    };
  }

  view() {
    return {
      id: this.id,
      dungeon: this.def.id,
      dungeonName: this.def.name,
      difficulty: this.difficulty,
      difficultyName: this.diff.name,
      status: this.status,
      kind: this.kind,
      leader: this.leaderCharId,
      maxGroupSize: this.maxGroupSize,
      minGroupSize: this.minGroupSize,
      bossIndex: this.bossIndex,
      bossCount: this.bossChain.length,
      defeatedBosses: [...this.defeatedBosses],
      members: [...this.members.values()],
      roles: rolesOf([...this.members.values()]),
      room: this.roomView(),
      boss: this.bossController ? this.bossController.view() : null,
      groundEffects: this.groundEffects.map(e => ({
        kind: e.kind, x: +e.x.toFixed(1), z: +e.z.toFixed(1),
        radius: e.radius, telegraph: +e.telegraph.toFixed(2), duration: +e.duration.toFixed(1),
        silence: e.silence
      })),
      wipeCount: this.wipeCount,
      rewardsGranted: [...this.rewardsGranted],
      elapsedSeconds: Math.round((Date.now() - this.createdAt) / 1000)
    };
  }

  /** Für die Datenbank. */
  serialize() {
    return {
      id: this.id,
      dungeonId: this.dungeonId,
      difficulty: this.difficulty,
      status: this.status,
      leaderCharId: this.leaderCharId,
      members: [...this.members.values()],
      roomIndex: this.roomIndex,
      roomsCleared: this.roomsCleared,
      bossIndex: this.bossIndex,
      bossCount: this.bossChain.length,
      defeatedBosses: [...this.defeatedBosses],
      boss: this.boss ? {
        hp: Math.max(0, this.boss.hp), maxHp: this.boss.maxHp, phase: this.bossController ? this.bossController.phase : 1
      } : null,
      rewardsGranted: [...this.rewardsGranted],
      bossLootGranted: [...this.bossLootGranted],
      wipeCount: this.wipeCount,
      createdAt: this.createdAt
    };
  }

  emit(event) {
    this.world.emitToInstance(this, event);
  }

  emitTo(player, event) {
    this.world.sendToPlayer(player, event);
  }
}

/* =========================================================
   HILFSFUNKTIONEN
   ========================================================= */


function MOB_TEMPLATE(type) {
  const tpl = mobOf(type);
  if (!tpl) throw new Error('unknown_mob:' + type);
  return tpl;
}

/**
 * Rollen für die Gruppensuche (Tank/Heiler/DPS).
 * Quelle ist die Serverkonfiguration (CLASS_ROLES), damit eine neue Klasse
 * automatisch die richtige Rolle bekommt und Client/Server nicht auseinanderlaufen.
 */
export function roleOf(cls) {
  return CLASS_ROLES[cls] || 'dps';
}

/** Rollenübersicht einer Instanz (für die Gruppenanzeige und Matchmaking-Prüfung). */
export function rolesOf(members) {
  const out = { tank: 0, healer: 0, dps: 0 };
  for (const m of members) {
    const role = m.role || roleOf(m.cls);
    out[role] = (out[role] || 0) + 1;
  }
  return out;
}

/* =========================================================
   INSTANZ-VERWALTUNG
   ========================================================= */

export class DungeonManager {
  constructor({ world, store = null, log = () => {} }) {
    this.world = world;
    this.store = store;
    this.log = log;
    this.instances = new Map();     // instanceId -> DungeonInstance
    this.byCharacter = new Map();   // charId -> instanceId
    this.seq = 1;
    this.lobby = new Map();         // dungeonId+":"+difficulty -> { entries: [...] }
  }

  /* ---------- Erstellen / Betreten ---------- */

  create({ dungeonId, difficulty = 'normal', leaderCharId, rng }) {
    const def = CONTENT[dungeonId];
    if (!def) return { ok: false, reason: 'unknown_dungeon' };
    if (!DIFFICULTIES[difficulty]) return { ok: false, reason: 'unknown_difficulty' };

    const inst = new DungeonInstance({
      id: `di${this.seq++}`, dungeonId, difficulty, leaderCharId, world: this.world, rng, manager: this
    });
    this.instances.set(inst.id, inst);
    this.log('dungeon_created', `${inst.id}/${dungeonId}/${difficulty}/${inst.kind}`);
    return { ok: true, instance: inst };
  }

  get(instanceId) {
    return this.instances.get(instanceId) || null;
  }

  instanceOfCharacter(charId) {
    const id = this.byCharacter.get(charId);
    return id ? this.instances.get(id) : null;
  }

  join(instanceId, player) {
    const inst = this.instances.get(instanceId);
    if (!inst) return { ok: false, reason: 'unknown_instance' };
    if (inst.status === 'cleared') return { ok: false, reason: 'instance_cleared' };
    const existing = this.instanceOfCharacter(player.characterId);
    if (existing && existing.id !== inst.id) return { ok: false, reason: 'already_in_instance' };

    const res = inst.addMember(player);
    if (!res.ok) return res;
    this.byCharacter.set(player.characterId, inst.id);
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    return { ok: true, instance: inst };
  }

  /** Verlässt die Instanz (auch bei Disconnect). Fortschritt bleibt erhalten. */
  leave(instanceId, charId, { persist = true } = {}) {
    const inst = this.instances.get(instanceId);
    if (!inst) return { ok: false, reason: 'unknown_instance' };
    const member = inst.members.get(charId);
    if (!member) return { ok: false, reason: 'not_member' };
    member.online = false;

    const player = this.world.findPlayerByCharacterId(charId);
    if (player) {
      player.instanceId = null;
      player.x = 2; player.z = 8;
    }
    // Mitglied bleibt in der Instanz (Fortschritt!), aber offline markiert.
    // Nur wenn die Gruppe die Instanz ausdrücklich auflöst, wird entfernt.
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    if (persist && this.store) this.persist(inst);
    return { ok: true };
  }

  /** Endgültiges Verlassen (Spieler steigt aus der Gruppe aus). */
  removeMember(instanceId, charId) {
    const inst = this.instances.get(instanceId);
    if (!inst) return { ok: false, reason: 'unknown_instance' };
    const player = this.world.findPlayerByCharacterId(charId);
    if (player) { player.instanceId = null; player.x = 2; player.z = 8; }
    const empty = inst.removeMember(charId);
    this.byCharacter.delete(charId);
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    if (empty) this.destroy(instanceId, 'empty');
    else if (this.store) this.persist(inst);
    return { ok: true };
  }

  /** Reconnect: Spieler kommt zurück in seine laufende Instanz. */
  rejoin(charId) {
    const inst = this.instanceOfCharacter(charId);
    if (!inst) return { ok: false, reason: 'no_instance' };
    const member = inst.members.get(charId);
    if (!member) return { ok: false, reason: 'not_member' };
    member.online = true;
    const player = this.world.findPlayerByCharacterId(charId);
    if (player) {
      player.instanceId = inst.id;
      if (inst.status === 'active') {
        player.x = inst.def.entrance.x;
        player.z = inst.def.entrance.z;
      }
    }
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    return { ok: true, instance: inst };
  }

  destroy(instanceId, reason = 'cleanup') {
    const inst = this.instances.get(instanceId);
    if (!inst) return false;
    for (const mob of inst.mobs.values()) this.world.enemies.delete(mob.id);
    for (const m of inst.members.keys()) {
      if (this.byCharacter.get(m) === instanceId) this.byCharacter.delete(m);
      const p = this.world.findPlayerByCharacterId(m);
      if (p && p.instanceId === instanceId) { p.instanceId = null; p.x = 2; p.z = 8; }
    }
    this.instances.delete(instanceId);
    if (this.store) this.store.deleteDungeonInstance(instanceId);
    this.log('dungeon_destroyed', `${instanceId}/${reason}`);
    return true;
  }

  /* ---------- Tick ---------- */

  tick(dt) {
    for (const inst of [...this.instances.values()]) {
      inst.tick(dt);
      // Abgeschlossene Instanzen nach Ablauf aufräumen
      if (inst.status === 'cleared' && inst.cleanupTimer <= 0) {
        this.destroy(inst.id, 'cleared');
      }
    }
  }

  /* ---------- Persistenz ---------- */

  persist(inst) {
    if (!this.store) return;
    try { this.store.saveDungeonInstance(inst.serialize()); }
    catch (e) { this.log('dungeon_persist_failed', e.message); }
  }

  persistAll() {
    for (const inst of this.instances.values()) this.persist(inst);
  }

  /** Nach Serverneustart: laufende Instanzen wiederherstellen. */
  restoreAll() {
    if (!this.store) return { restored: 0 };
    let restored = 0;
    for (const row of this.store.listDungeonInstances()) {
      if (row.status === 'cleared' || row.status === 'failed') {
        this.store.deleteDungeonInstance(row.id);
        continue;
      }
      if (!CONTENT[row.dungeonId]) continue;
      const inst = new DungeonInstance({
        id: row.id, dungeonId: row.dungeonId, difficulty: row.difficulty,
        leaderCharId: row.leaderCharId, world: this.world, manager: this
      });
      inst.status = row.status === 'active' ? 'active' : 'waiting';
      inst.roomIndex = row.roomIndex;
      inst.roomsCleared = row.roomsCleared ?? 0;
      inst.rewardsGranted = new Set(row.rewardsGranted || []);
      inst.bossLootGranted = new Set(row.bossLootGranted || []);
      inst.wipeCount = row.wipeCount || 0;
      // Raid: Boss-Kette wiederherstellen (welcher Boss ist aktiv, welche sind gefallen)
      if (row.bossIndex != null) inst.bossIndex = Math.min(row.bossIndex, inst.bossChain.length - 1);
      if (Array.isArray(row.defeatedBosses)) inst.defeatedBosses = [...row.defeatedBosses];
      for (const m of row.members || []) {
        inst.members.set(m.charId, { ...m, online: false });
        this.byCharacter.set(m.charId, inst.id);
      }
      // Raum erneut aufbauen, Boss-Zustand wiederherstellen
      if (inst.status === 'active' && inst.roomIndex >= 0) {
        inst.spawnRoom(inst.roomIndex);
        if (row.boss) {
          inst.spawnBoss();
          if (inst.boss) {
            inst.boss.hp = Math.min(inst.boss.maxHp, row.boss.hp);
            if (inst.bossController) inst.bossController.phase = row.boss.phase || 1;
          }
        }
      }
      this.instances.set(inst.id, inst);
      restored++;
    }
    return { restored };
  }

  /* ---------- Gruppen-Suche (Lobby) ---------- */

  lobbyEntry({ dungeonId, difficulty = 'normal', charId, name, cls, level, groupSize = 1 }) {
    if (!CONTENT[dungeonId]) return { ok: false, reason: 'unknown_dungeon' };
    if (!DIFFICULTIES[difficulty]) return { ok: false, reason: 'unknown_difficulty' };
    if (level < CONTENT[dungeonId].minLevel) return { ok: false, reason: 'level_too_low', required: CONTENT[dungeonId].minLevel };
    if (level < DIFFICULTIES[difficulty].minLevel) return { ok: false, reason: 'difficulty_too_low', required: DIFFICULTIES[difficulty].minLevel };

    const key = `${dungeonId}:${difficulty}`;
    if (!this.lobby.has(key)) this.lobby.set(key, { key, dungeonId, difficulty, entries: [], seq: 1 });
    const entry = this.lobby.get(key);
    if (entry.entries.some(e => e.charId === charId)) return { ok: false, reason: 'already_listed' };
    const id = `l${entry.seq++}`;
    entry.entries.push({
      id, charId, name, cls, level, role: roleOf(cls), groupSize,
      wanted: CONTENT[dungeonId].groupSizes.find(s => s >= groupSize)
        || Math.max(...CONTENT[dungeonId].groupSizes),
      at: Date.now()
    });
    return { ok: true, entry: { ...entry, entries: [...entry.entries] } };
  }

  lobbyRemove(charId) {
    for (const e of this.lobby.values()) {
      e.entries = e.entries.filter(x => x.charId !== charId);
    }
  }

  lobbyList(dungeonId = null, difficulty = null) {
    const out = [];
    for (const e of this.lobby.values()) {
      if (dungeonId && e.dungeonId !== dungeonId) continue;
      if (difficulty && e.difficulty !== difficulty) continue;
      out.push({
        key: e.key, dungeonId: e.dungeonId, difficulty: e.difficulty,
        entries: e.entries.map(x => ({ ...x }))
      });
    }
    return out;
  }

  /**
   * Raid-Matchmaking: sammelt Spieler in eine OFFENE Raid-Instanz, bis die
   * geforderte Größe (10 oder 20) erreicht ist. Die Instanz bleibt so lange
   * im Status `waiting` (Sammelphase) und startet erst, wenn die Gruppe voll
   * und alle bereit sind. Das verhindert halbe Raids.
   */
  raidMatch({ dungeonId, difficulty = 'normal', now = Date.now() }) {
    const def = CONTENT[dungeonId];
    if (!def || def.kind !== 'raid') return { ok: false, reason: 'not_a_raid' };
    if (!DIFFICULTIES[difficulty]) return { ok: false, reason: 'unknown_difficulty' };

    const wanted = Math.max(...def.groupSizes);   // 10 bzw. 20

    // 1) Offene Raid-Instanz desselben Inhalts suchen (Sammelphase)
    let inst = [...this.instances.values()].find(
      i => i.kind === 'raid' && i.dungeonId === dungeonId && i.difficulty === difficulty &&
        i.status === 'waiting' && i.members.size < wanted
    );

    // 2) Sonst neue Sammel-Instanz anlegen
    if (!inst) {
      const created = this.create({ dungeonId, difficulty, leaderCharId: null });
      if (!created.ok) return created;
      inst = created.instance;
    }

    // 3) Wartende aus der Lobby übernehmen (Rollen bevorzugt: Tank/Heiler zuerst)
    const key = `${dungeonId}:${difficulty}`;
    const entry = this.lobby.get(key);
    const pool = entry ? entry.entries.filter(e => now - e.at < 10 * 60 * 1000) : [];
    const ordered = [
      ...pool.filter(e => (e.role || roleOf(e.cls)) === 'tank'),
      ...pool.filter(e => (e.role || roleOf(e.cls)) === 'healer'),
      ...pool.filter(e => (e.role || roleOf(e.cls)) !== 'tank' && (e.role || roleOf(e.cls)) !== 'healer')
    ];
    const added = [];
    for (const cand of ordered) {
      if (inst.members.size >= wanted) break;
      if (inst.members.has(cand.charId)) continue;
      if (this.instanceOfCharacter(cand.charId)) continue;
      const player = this.world.findPlayerByCharacterId(cand.charId);
      if (player) {
        const res = inst.addMember(player);
        if (res.ok) {
          this.byCharacter.set(cand.charId, inst.id);
          this.lobbyRemove(cand.charId);
          added.push(cand.charId);
        }
      } else {
        // Offline-Wartender: nur als Mitglied vormerken, kein Positionswechsel
        if (inst.members.size >= wanted) break;
        inst.members.set(cand.charId, {
          charId: cand.charId, name: cand.name, cls: cand.cls, level: cand.level,
          role: cand.role || roleOf(cand.cls), ready: false, online: false
        });
        this.byCharacter.set(cand.charId, inst.id);
        this.lobbyRemove(cand.charId);
        added.push(cand.charId);
      }
    }

    if (!inst.leaderCharId && added.length) inst.leaderCharId = added[0];
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    return {
      ok: true, instance: inst, added,
      members: inst.members.size, required: inst.def.groupSizes,
      complete: inst.members.size >= wanted
    };
  }

  /** Alle offenen Raid-Sammlungen (für die Client-Anzeige). */
  openRaids() {
    return [...this.instances.values()]
      .filter(i => i.kind === 'raid' && i.status === 'waiting')
      .map(i => ({
        instanceId: i.id, dungeon: i.dungeonId, difficulty: i.difficulty,
        members: i.members.size, required: i.def.groupSizes,
        collecting: !i.isValidGroupSize()
      }));
  }

  /** Automatische Gruppenzuweisung: passende Einträge zu einer Instanz bündeln. */
  autoMatch({ dungeonId, difficulty = 'normal', maxSize = 5, now = Date.now() }) {
    // Raids laufen über die Sammelphase (raidMatch), nicht über 5er-Automatch.
    if (CONTENT[dungeonId] && CONTENT[dungeonId].kind === 'raid') {
      return this.raidMatch({ dungeonId, difficulty, now });
    }
    const key = `${dungeonId}:${difficulty}`;
    const entry = this.lobby.get(key);
    if (!entry || entry.entries.length === 0) return { ok: false, reason: 'no_candidates' };
    const pool = entry.entries.filter(e => now - e.at < 10 * 60 * 1000);
    if (pool.length === 0) return { ok: false, reason: 'no_candidates' };

    // Zusammensetzung: bevorzugt 1 Tank, 1 Heiler, Rest DPS.
    // Reicht die Auswahl nicht, wird aufgefüllt — niemand wartet ewig.
    const picked = [];
    const takeRole = role => {
      const idx = pool.findIndex(e => !picked.includes(e) && (e.role || roleOf(e.cls)) === role);
      if (idx >= 0 && picked.length < maxSize) picked.push(pool[idx]);
    };
    takeRole('tank');
    takeRole('healer');
    for (const e of pool) {
      if (picked.length >= maxSize) break;
      if (!picked.includes(e)) picked.push(e);
    }
    if (picked.length === 0) return { ok: false, reason: 'no_candidates' };
    const group = picked;
    const created = this.create({ dungeonId, difficulty, leaderCharId: group[0].charId });
    if (!created.ok) return created;
    const inst = created.instance;
    for (const g of group) {
      inst.members.set(g.charId, {
        charId: g.charId, name: g.name, cls: g.cls, level: g.level,
        role: g.role, ready: false, online: !!this.world.findPlayerByCharacterId(g.charId)
      });
      this.byCharacter.set(g.charId, inst.id);
      this.lobbyRemove(g.charId);
    }
    inst.emit({ t: 'dungeon_members', instanceId: inst.id, members: [...inst.members.values()] });
    return { ok: true, instance: inst, members: group.map(g => g.charId) };
  }
}
