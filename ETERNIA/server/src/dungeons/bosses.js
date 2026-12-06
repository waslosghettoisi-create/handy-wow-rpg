/**
 * ETERNIA – modulares Boss-System.
 *
 * Jeder Boss ist eine Komposition aus VERHALTENSMODULEN ("patterns").
 * Ein Modul kennt nur seinen eigenen Ablauf: Vorwarnzeit (Telegraph),
 * Wirkung, Abklingzeit. Die Verknüpfung (Reihenfolge, Phasen, Enrage,
 * Zielauswahl) macht der `BossController`.
 *
 * Warum so: neue Bosse brauchen KEINEN neuen Code, nur eine neue
 * Kombination in `definitions.js`. Und jeder Boss unterscheidet sich
 * spielmechanisch, weil die Module unterschiedlich wirken.
 *
 * Alle Schadensberechnung läuft über `world` (ZoneServer) → eine einzige
 * autoritative Stelle für Rüstung, Tod, Haltbarkeit, Loot.
 */

import { RAID_PATTERNS } from './raids.js';

const TAU = Math.PI * 2;

/**
 * Alle verfügbaren Bossmuster: Dungeon-Muster + Raid-Muster.
 * Neue Bosse brauchen weiterhin keinen neuen Code — nur eine Kombination.
 * (Wird nach der Definition von BOSS_PATTERNS befüllt, daher unten.)
 */
export const ALL_BOSS_PATTERNS = {};

/** Hilfsfunktion: Winkel-Differenz normalisiert auf -PI..PI */
function angleDelta(a, b) {
  return Math.abs(((a - b + Math.PI * 3) % TAU) - Math.PI);
}

/* =========================================================
   VERHALTENSMODULE
   ========================================================= */

export const BOSS_PATTERNS = {
  /* ---- Nahkampf-Kegel ---- */
  cleave: {
    id: 'cleave',
    name: 'Zerfleischen',
    cooldown: 6.5,
    telegraph: 0.65,
    radius: 6.0,
    arc: Math.PI * 0.8,
    describe: 'Kegelförmiger Hieb vor dem Boss.',
    execute(ctx) {
      const b = ctx.boss;
      let hits = 0;
      for (const p of ctx.alivePlayers()) {
        const d = Math.hypot(p.x - b.x, p.z - b.z);
        if (d > ctx.pattern.radius) continue;
        const a = Math.atan2(p.x - b.x, p.z - b.z);
        if (angleDelta(a, b.facing) > ctx.pattern.arc / 2) continue;
        ctx.hitPlayer(p, ctx.damage(1.15), { kind: 'cleave' });
        hits++;
      }
      ctx.emit({ t: 'boss_attack', pattern: 'cleave', hits, x: b.x, z: b.z, facing: b.facing });
      return `Zerfleischen trifft ${hits} Spieler`;
    }
  },

  /* ---- Knochensturm: zieht Spieler zur Mitte ---- */
  boneStorm: {
    id: 'boneStorm',
    name: 'Knochensturm',
    cooldown: 16,
    telegraph: 1.2,
    radius: 11,
    describe: 'Zieht alle Spieler zum Boss und schlägt zu.',
    execute(ctx) {
      const b = ctx.boss;
      let pulled = 0;
      for (const p of ctx.alivePlayers()) {
        const dx = b.x - p.x, dz = b.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > ctx.pattern.radius || d < 0.5) continue;
        // 2.5 m in Richtung Boss ziehen (kein Zwangsteleport)
        p.x += (dx / d) * 2.5;
        p.z += (dz / d) * 2.5;
        ctx.hitPlayer(p, ctx.damage(0.8), { kind: 'boneStorm' });
        pulled++;
      }
      ctx.emit({ t: 'boss_attack', pattern: 'boneStorm', hits: pulled, x: b.x, z: b.z });
      return `Knochensturm zieht ${pulled} Spieler heran`;
    }
  },

  /* ---- Adds beschwören ---- */
  summonAdds: {
    id: 'summonAdds',
    name: 'Beschwörung',
    cooldown: 14,
    telegraph: 0.9,
    describe: 'Beschwört Diener, die den Boss unterstützen.',
    execute(ctx) {
      const spawned = ctx.spawnAdds(2);
      ctx.emit({ t: 'boss_summon', pattern: 'summonAdds', spawns: spawned });
      return `${spawned.length} Diener beschworen`;
    }
  },

  /* ---- Sturmangriff auf den entferntesten Spieler ---- */
  charge: {
    id: 'charge',
    name: 'Sturmangriff',
    cooldown: 11,
    telegraph: 1.0,
    describe: 'Rennt auf den entferntesten Spieler zu und trifft alles auf dem Weg.',
    execute(ctx) {
      const target = ctx.farthestPlayer();
      if (!target) return 'kein Ziel';
      const b = ctx.boss;
      const fx = b.x, fz = b.z;
      const dx = target.x - b.x, dz = target.z - b.z;
      const len = Math.hypot(dx, dz) || 1;
      const dist = Math.min(12, len);
      const tx = b.x + (dx / len) * dist;
      const tz = b.z + (dz / len) * dist;

      // Alle Spieler auf der Strecke treffen
      let hits = 0;
      for (const p of ctx.alivePlayers()) {
        const relX = p.x - fx, relZ = p.z - fz;
        const along = relX * (dx / len) + relZ * (dz / len);
        if (along < 0 || along > dist) continue;
        const perp = Math.abs(relX * (dz / len) - relZ * (dx / len));
        if (perp > 1.8) continue;
        ctx.hitPlayer(p, ctx.damage(1.4), { kind: 'charge' });
        hits++;
      }
      b.x = tx; b.z = tz;
      b.facing = Math.atan2(dx, dz);
      ctx.emit({ t: 'boss_dash', pattern: 'charge', x: fx, z: fz, toX: tx, toZ: tz, hits });
      return `Sturmangriff trifft ${hits} Spieler`;
    }
  },

  /* ---- Blutpfütze: heilt den Boss, schadet Spielern ---- */
  bloodPool: {
    id: 'bloodPool',
    name: 'Blutlache',
    cooldown: 13,
    telegraph: 0.8,
    describe: 'Erzeugt Blutlachen unter Spielern; darin steht es sich schlecht.',
    execute(ctx) {
      const pools = [];
      for (const p of ctx.alivePlayers().slice(0, 3)) {
        ctx.addGroundEffect({
          kind: 'blood',
          x: p.x, z: p.z, radius: 3.0,
          duration: 9, dmgPerSec: ctx.boss.dmg * 0.35,
          healBossPerSec: ctx.boss.maxHp * 0.004
        });
        pools.push({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) });
      }
      ctx.emit({ t: 'boss_ground', pattern: 'bloodPool', pools });
      return `${pools.length} Blutlachen erschaffen`;
    }
  },

  /* ---- Schmiedehammer: Betäubung in Nahkampfreichweite ---- */
  slam: {
    id: 'slam',
    name: 'Schmiedehammer',
    cooldown: 9,
    telegraph: 1.1,
    radius: 5.5,
    describe: 'Betäubt alle Spieler in Nahkampfreichweite.',
    execute(ctx) {
      const b = ctx.boss;
      let hits = 0, stunned = 0;
      for (const p of ctx.alivePlayers()) {
        if (Math.hypot(p.x - b.x, p.z - b.z) > ctx.pattern.radius) continue;
        ctx.hitPlayer(p, ctx.damage(1.3), { kind: 'slam' });
        p.stun = Math.max(p.stun || 0, 0.9);
        stunned++;
        hits++;
      }
      ctx.emit({ t: 'boss_attack', pattern: 'slam', hits, stunned, x: b.x, z: b.z });
      return `Hammer betäubt ${stunned} Spieler`;
    }
  },

  /* ---- Lavabomben: Vorwarnung, dann Explosion an der Position ---- */
  lavaBombs: {
    id: 'lavaBombs',
    name: 'Lavabomben',
    cooldown: 12,
    telegraph: 0.6,
    describe: 'Bomben landen mit Vorwarnung dort, wo Spieler stehen.',
    execute(ctx) {
      const marks = [];
      for (const p of ctx.alivePlayers()) {
        ctx.addGroundEffect({
          kind: 'lavaBomb',
          x: p.x, z: p.z, radius: 2.8,
          telegraph: 1.5,            // 1,5 s Reaktionszeit
          duration: 0.4,             // danach kurze Schadensphase
          dmgPerSec: ctx.boss.dmg * 2.6
        });
        marks.push({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) });
      }
      ctx.emit({ t: 'boss_ground', pattern: 'lavaBombs', marks });
      return `${marks.length} Bomben markiert`;
    }
  },

  /* ---- SchattenSalve: trifft alle Spieler, ignoriert einen Teil der Rüstung ---- */
  shadowVolley: {
    id: 'shadowVolley',
    name: 'Schattensalve',
    cooldown: 10,
    telegraph: 1.0,
    describe: 'Magischer Flächenschaden auf alle Spieler.',
    execute(ctx) {
      let hits = 0;
      for (const p of ctx.alivePlayers()) {
        ctx.hitPlayer(p, ctx.damage(0.95), { kind: 'shadowVolley', armorPierce: 0.5 });
        hits++;
      }
      ctx.emit({ t: 'boss_attack', pattern: 'shadowVolley', hits });
      return `Salve trifft ${hits} Spieler`;
    }
  },

  /* ---- Schweigefeld: blockiert Fähigkeiten im Feld ---- */
  silenceField: {
    id: 'silenceField',
    name: 'Schweigefeld',
    cooldown: 18,
    telegraph: 1.3,
    describe: 'Ein Feld, in dem keine Fähigkeiten gewirkt werden können.',
    execute(ctx) {
      const b = ctx.boss;
      ctx.addGroundEffect({
        kind: 'silence',
        x: b.x, z: b.z, radius: 7.0,
        duration: 8, dmgPerSec: 0, silence: true
      });
      ctx.emit({ t: 'boss_ground', pattern: 'silenceField', x: b.x, z: b.z, radius: 7 });
      return 'Schweigefeld aktiv';
    }
  },

  /* ---- Enrage: Wutphase unterhalb der Schwelle ---- */
  enrage: {
    id: 'enrage',
    name: 'Wut',
    cooldown: 999,
    telegraph: 0,
    once: true,
    describe: 'Unterhalb der Lebensschwelle: mehr Schaden, schnellere Angriffe.',
    execute(ctx) {
      const b = ctx.boss;
      b.enraged = true;
      b.dmg = Math.round(b.dmg * 1.6);
      b.atkCd = Math.max(0.9, b.atkCd * 0.7);
      ctx.emit({ t: 'boss_enrage', id: b.id, hp: b.hp, dmg: b.dmg });
      return 'BOSS IST WÜTEND';
    }
  }
};

Object.assign(ALL_BOSS_PATTERNS, BOSS_PATTERNS, RAID_PATTERNS);

/* =========================================================
   BOSS-CONTROLLER
   ========================================================= */

export class BossController {
  /**
   * @param {object} opts
   * @param {object} opts.boss      Instanz-Boss (bereits skaliert)
   * @param {string[]} opts.patterns aktive Muster-IDs
   * @param {object} opts.world     ZoneServer (Schaden, XP, Loot)
   * @param {object} opts.instance  DungeonInstance (Spieler, Effekte, Adds)
   */
  constructor({ boss, patterns, world, instance, rng = Math.random }) {
    this.boss = boss;
    this.world = world;
    this.instance = instance;
    this.rng = rng;
    this.phase = 1;
    this.cast = null;
    this.summonTimer = boss.summonInterval || 14;
    this.lootGranted = false;

    // Muster: nur die tatsächlich aktiven, Enrage separat über die Schwelle
    this.patterns = patterns
      .filter(id => ALL_BOSS_PATTERNS[id])
      .map(id => ({ id, def: ALL_BOSS_PATTERNS[id], cd: id === 'cleave' ? 2.5 : 4 + this.rng() * 3 }));
    this.enragePattern = this.patterns.find(p => p.id === 'enrage') || null;
    this.attackPatterns = this.patterns.filter(p => p.id !== 'enrage');

    this.boss.facing = 0;
    this.boss.atkTimer = boss.atkCd || 2;
  }

  /** Kontext für die Muster-Module. */
  ctxFor(pattern) {
    const self = this;
    const inst = this.instance;
    return {
      boss: this.boss,
      pattern,
      instance: inst,
      world: this.world,
      rng: this.rng,
      emit: ev => inst.emit(ev),
      alivePlayers: () => inst.alivePlayers(),
      farthestPlayer: () => {
        const list = inst.alivePlayers();
        if (!list.length) return null;
        return list.reduce((best, p) => {
          const d = Math.hypot(p.x - self.boss.x, p.z - self.boss.z);
          return !best || d > best.d ? { p, d } : best;
        }, null).p;
      },
      nearestPlayer: () => {
        const list = inst.alivePlayers();
        if (!list.length) return null;
        return list.reduce((best, p) => {
          const d = Math.hypot(p.x - self.boss.x, p.z - self.boss.z);
          return !best || d < best.d ? { p, d } : best;
        }, null).p;
      },
      damage: mult => Math.round(self.boss.dmg * mult * (1 + (self.phase - 1) * 0.12)),
      hitPlayer: (p, amount, opts = {}) => inst.damagePlayer(p, amount, { source: 'boss', ...opts }),
      spawnAdds: count => inst.spawnBossAdds(self.boss, count),
      addGroundEffect: eff => inst.addGroundEffect(eff)
    };
  }

  /** Phasenwechsel: 100–66 % = 1, 66–33 % = 2, < 33 % = 3 */
  updatePhase() {
    const frac = this.boss.maxHp > 0 ? this.boss.hp / this.boss.maxHp : 0;
    const next = frac > 0.66 ? 1 : frac > 0.33 ? 2 : 3;
    if (next === this.phase) return;
    this.phase = next;
    // Neue Phase = alle Muster wieder bereit, Angriffe etwas schneller
    for (const p of this.attackPatterns) p.cd = Math.min(p.cd, 2.5);
    this.instance.emit({ t: 'boss_phase', id: this.boss.id, phase: this.phase, hp: this.boss.hp, maxHp: this.boss.maxHp });
  }

  update(dt) {
    const b = this.boss;
    if (b.dead) return;
    this.updatePhase();

    // Enrage prüfen (einmalig)
    if (this.enragePattern && !b.enraged && b.hp / b.maxHp <= b.enrageAt) {
      this.castPattern(this.enragePattern);
    }

    // Laufender Zauber: Vorwarnung abwarten, dann wirken
    if (this.cast) {
      this.cast.remaining -= dt;
      if (this.cast.remaining <= 0) {
        const { def, pattern } = this.cast;
        let result = '';
        try { result = def.execute(this.ctxFor(pattern)) || ''; }
        catch (e) { this.instance.emit({ t: 'boss_error', error: e.message }); }
        this.instance.emit({
          t: 'boss_cast_done', id: b.id, pattern: def.id, name: def.name,
          result, hp: Math.max(0, b.hp), phase: this.phase
        });
        pattern.cd = def.cooldown;
        this.cast = null;
      }
      return;   // während der Vorwarnung keine Auto-Angriffe
    }

    // Auto-Angriff auf Ziel in Reichweite
    const target = this.ctxFor(null).nearestPlayer();
    if (target) {
      const d = Math.hypot(target.x - b.x, target.z - b.z);
      b.facing = Math.atan2(target.x - b.x, target.z - b.z);
      if (d > (b.range || 2.6)) this.moveToward(target, b.speed * dt);
      else {
        b.atkTimer -= dt;
        if (b.atkTimer <= 0) {
          b.atkTimer = b.atkCd;
          this.instance.damagePlayer(target, Math.round(b.dmg * 0.9), { source: 'boss' });
          this.instance.emit({ t: 'boss_attack', pattern: 'auto', hits: 1, target: target.id });
        }
      }
    }

    // Adds beschwören
    if (b.summonInterval) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0) {
        this.summonTimer = b.summonInterval;
        const live = this.instance.aliveMobs().filter(m => m.summoned).length;
        // Raid-Bosse dürfen mehr Adds gleichzeitig halten (addCountMax)
        const cap = b.addCountMax || (b.addCount || 2) * 2;
        if (live < cap) {
          const spawned = this.instance.spawnBossAdds(b, b.addCount || 2);
          this.instance.emit({ t: 'boss_summon', pattern: 'interval', spawns: spawned });
        }
      }
    }

    // Muster-Auswahl: bereite Muster, keine Wiederholung direkt hintereinander
    for (const p of this.attackPatterns) p.cd = Math.max(0, p.cd - dt);
    if (!this.cast) {
      const ready = this.attackPatterns.filter(p => p.cd <= 0 && p.id !== this.lastPattern);
      const pool = ready.length ? ready : this.attackPatterns.filter(p => p.cd <= 0);
      if (pool.length) {
        const pick = pool[Math.floor(this.rng() * pool.length)];
        this.castPattern(pick);
      }
    }
  }

  castPattern(pattern) {
    const def = pattern.def;
    this.lastPattern = def.id;
    if (def.telegraph > 0) {
      this.cast = { def, pattern, remaining: def.telegraph };
      this.instance.emit({
        t: 'boss_telegraph', id: this.boss.id, pattern: def.id, name: def.name,
        seconds: def.telegraph, phase: this.phase
      });
    } else {
      const result = def.execute(this.ctxFor(pattern)) || '';
      pattern.cd = def.cooldown;
      this.instance.emit({ t: 'boss_cast_done', id: this.boss.id, pattern: def.id, result, phase: this.phase });
    }
    // Enrage ist einmalig: danach nie wieder
    if (def.once) pattern.cd = Infinity;
  }

  moveToward(target, step) {
    const b = this.boss;
    const dx = target.x - b.x, dz = target.z - b.z;
    const len = Math.hypot(dx, dz) || 1;
    b.x += (dx / len) * step;
    b.z += (dz / len) * step;
  }

  /** Für die UI: aktueller Boss-Zustand. */
  view() {
    return {
      id: this.boss.id,
      name: this.boss.name,
      title: this.boss.title,
      hp: Math.max(0, Math.round(this.boss.hp)),
      maxHp: this.boss.maxHp,
      phase: this.phase,
      enraged: !!this.boss.enraged,
      enrageAt: this.boss.enrageAt,
      casting: this.cast ? { pattern: this.cast.def.id, name: this.cast.def.name, seconds: +this.cast.remaining.toFixed(2) } : null,
      patterns: this.attackPatterns.map(p => p.id)
    };
  }
}
