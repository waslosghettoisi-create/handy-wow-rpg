/**
 * ETERNIA – Raid-Inhalte (10 und 20 Spieler).
 *
 * Raids benutzen EXAKT dieselbe Instanz-Maschine wie die 5er-Dungeons
 * (`instances.js`, `bosses.js`, `scaling.js`). Neu sind nur:
 *
 *  - `kind: 'raid'` in der Definition (steuert Skalierung, Belohnung, Limits)
 *  - `groupSizes: [10, 20]` — die Gruppengröße muss exakt passen
 *  - mehrere Bosse pro Raid (`bossOrder`): jeder Raumblock endet in einem Boss
 *  - Raid-spezifische Bossmuster in `RAID_PATTERNS` (Ergänzung zu BOSS_PATTERNS)
 *  - eigene Belohnungsregeln in `scaling.js` (`raidScaling`)
 *
 * Warum das so gebaut ist: ein Raid ist mechanisch keine neue Baustelle,
 * sondern eine zweite Größenordnung derselben Maschine. Alles, was für
 * 5 Spieler getestet ist (Phasen, Enrage, Wipe-Reset, Duplikatschutz,
 * Persistenz, Matchmaking), gilt dadurch automatisch auch für 20 Spieler.
 */

/* =========================================================
   RAID-GEGNER
   ========================================================= */

export const RAID_MOB_TEMPLATES = {
  /* ---- Kern des Aufstiegs (10 Spieler) ---- */
  ascent_sentinel: {
    id: 'ascent_sentinel', name: 'Wächter der Schwelle', role: 'melee', hp: 900, dmg: 46, speed: 2.1,
    range: 2.0, atkCd: 2.0, aggro: 16, xp: 180, gold: [30, 60], ilvl: 30
  },
  ascent_arcanist: {
    id: 'ascent_arcanist', name: 'Arkanist der Stille', role: 'ranged', hp: 700, dmg: 52, speed: 1.5,
    range: 12, atkCd: 2.6, aggro: 18, xp: 190, gold: [28, 58], ilvl: 30, ranged: true
  },
  ascent_warden: {
    id: 'ascent_warden', name: 'Schwellenhüter', role: 'elite', hp: 2600, dmg: 72, speed: 2.0,
    range: 2.4, atkCd: 2.4, aggro: 18, xp: 620, gold: [90, 160], ilvl: 33, elite: true
  },
  ascent_healer: {
    id: 'ascent_healer', name: 'Lichtpriesterin', role: 'healer', hp: 620, dmg: 24, speed: 1.7,
    range: 10, atkCd: 3.2, aggro: 16, xp: 150, gold: [20, 45], ilvl: 30
  },

  /* ---- Thronsaal der Asche (20 Spieler) ---- */
  ash_legionary: {
    id: 'ash_legionary', name: 'Aschenlegionär', role: 'melee', hp: 1400, dmg: 64, speed: 2.2,
    range: 2.0, atkCd: 1.9, aggro: 17, xp: 260, gold: [45, 90], ilvl: 45
  },
  ash_pyromancer: {
    id: 'ash_pyromancer', name: 'Pyromant', role: 'bomber', hp: 1000, dmg: 96, speed: 1.4,
    range: 13, atkCd: 3.6, aggro: 20, xp: 280, gold: [45, 95], ilvl: 45, ranged: true
  },
  ash_templar: {
    id: 'ash_templar', name: 'Ascheritter', role: 'elite', hp: 4200, dmg: 105, speed: 2.1,
    range: 2.5, atkCd: 2.2, aggro: 18, xp: 900, gold: [140, 240], ilvl: 48, elite: true
  },
  ash_medic: {
    id: 'ash_medic', name: 'Ascheheilerin', role: 'healer', hp: 900, dmg: 30, speed: 1.8,
    range: 11, atkCd: 3.0, aggro: 16, xp: 220, gold: [35, 70], ilvl: 45
  }
};

/* =========================================================
   RAID-BOSSMUSTER
   Ergänzen BOSS_PATTERNS; die IDs dürfen nicht kollidieren.
   ========================================================= */

const TAU = Math.PI * 2;

/** Nur Spieler innerhalb eines Radius um einen Punkt. */
function playersWithin(ctx, x, z, radius) {
  return ctx.alivePlayers().filter(p => Math.hypot(p.x - x, p.z - z) <= radius);
}

export const RAID_PATTERNS = {
  /**
   * Splitter-Regen: markiert einen Ring um den Boss. Wer im Ring steht, wird
   * getroffen — der Rest der Gruppe ist sicher. Erzwingt Raumbewegung.
   */
  shardRain: {
    id: 'shardRain',
    name: 'Splitterregen',
    cooldown: 14,
    telegraph: 1.4,
    describe: 'Splitter fallen in einem Ring um den Boss; außerhalb ist man sicher.',
    execute(ctx) {
      const b = ctx.boss;
      const radius = 9;
      ctx.addGroundEffect({
        kind: 'shards', x: b.x, z: b.z, radius,
        telegraph: 0.0, duration: 3.5, dmgPerSec: b.dmg * 1.1
      });
      const hits = playersWithin(ctx, b.x, b.z, radius).length;
      ctx.emit({ t: 'boss_ground', pattern: 'shardRain', x: b.x, z: b.z, radius, hits });
      return `Splitterregen im Umkreis von ${radius} m`;
    }
  },

  /**
   * Kettenblitz: springt von Spieler zu Spieler. Je dichter die Gruppe steht,
   * desto mehr Ziele — der Raid muss sich verteilen.
   */
  chainLightning: {
    id: 'chainLightning',
    name: 'Kettenblitz',
    cooldown: 16,
    telegraph: 1.0,
    describe: 'Springt auf nahe beieinanderstehende Spieler über.',
    execute(ctx) {
      const list = ctx.alivePlayers();
      if (!list.length) return 'kein Ziel';
      const start = list[Math.floor(ctx.rng() * list.length)];
      const chain = [start];
      let current = start;
      while (chain.length < 6) {
        let next = null, best = Infinity;
        for (const p of list) {
          if (chain.includes(p)) continue;
          const d = Math.hypot(p.x - current.x, p.z - current.z);
          if (d < 8 && d < best) { best = d; next = p; }
        }
        if (!next) break;
        chain.push(next);
        current = next;
      }
      for (let i = 0; i < chain.length; i++) {
        // Schaden sinkt pro Sprung, bleibt aber spürbar
        ctx.hitPlayer(chain[i], Math.round(ctx.damage(1.05) * (1 - i * 0.12)), { kind: 'chainLightning' });
      }
      ctx.emit({ t: 'boss_attack', pattern: 'chainLightning', hits: chain.length });
      return `Kettenblitz trifft ${chain.length} Spieler`;
    }
  },

  /**
   * Dimensionsriss: zieht alle Spieler zum Boss und belegt die Mitte mit
   * einem Feld. Wer nicht herausläuft, verliert Leben.
   */
  riftPull: {
    id: 'riftPull',
    name: 'Dimensionsriss',
    cooldown: 20,
    telegraph: 1.5,
    describe: 'Zieht alle Spieler zum Boss und hinterlässt ein Schadensfeld.',
    execute(ctx) {
      const b = ctx.boss;
      let pulled = 0;
      for (const p of ctx.alivePlayers()) {
        const d = Math.hypot(p.x - b.x, p.z - b.z);
        if (d > 26) continue;             // weit entfernte Spieler bleiben verschont
        const len = d || 1;
        const pull = Math.min(d, 7);
        p.x -= ((p.x - b.x) / len) * pull;
        p.z -= ((p.z - b.z) / len) * pull;
        pulled++;
      }
      ctx.addGroundEffect({
        kind: 'rift', x: b.x, z: b.z, radius: 7.5,
        duration: 5, dmgPerSec: b.dmg * 0.9
      });
      ctx.emit({ t: 'boss_ground', pattern: 'riftPull', x: b.x, z: b.z, radius: 7.5, pulled });
      return `${pulled} Spieler herangezogen`;
    }
  },

  /**
   * Flammenwand: zwei gegenüberliegende Linien, dazwischen ein sicherer Korridor.
   */
  flameWall: {
    id: 'flameWall',
    name: 'Flammenwand',
    cooldown: 15,
    telegraph: 1.6,
    describe: 'Zwei Feuerlinien brennen; nur der Korridor dazwischen ist sicher.',
    execute(ctx) {
      const b = ctx.boss;
      const offsets = [-7, 7];
      let hits = 0;
      for (const off of offsets) {
        ctx.addGroundEffect({
          kind: 'flameWall', x: b.x + off, z: b.z, radius: 3.2,
          duration: 5, dmgPerSec: b.dmg * 1.0
        });
        hits += playersWithin(ctx, b.x + off, b.z, 3.2).length;
      }
      ctx.emit({ t: 'boss_ground', pattern: 'flameWall', x: b.x, z: b.z, offsets });
      return `Flammenwand: ${hits} Spieler getroffen`;
    }
  },

  /**
   * Tribunal: wählt drei zufällige Spieler als Ziele mit Einzelmarkierung.
   * Erzwingt Aufteilen statt Stapeln.
   */
  tribunalMark: {
    id: 'tribunalMark',
    name: 'Tribunal',
    cooldown: 18,
    telegraph: 1.2,
    describe: 'Markiert drei Spieler und trifft sie einzeln schwer.',
    execute(ctx) {
      const list = [...ctx.alivePlayers()];
      const marked = [];
      for (let i = 0; i < 3 && list.length; i++) {
        const idx = Math.floor(ctx.rng() * list.length);
        const p = list.splice(idx, 1)[0];
        if (!p) continue;
        ctx.hitPlayer(p, ctx.damage(1.9), { kind: 'tribunal' });
        marked.push(p.name);
      }
      ctx.emit({ t: 'boss_attack', pattern: 'tribunalMark', marked });
      return `Tribunal markiert ${marked.length} Spieler`;
    }
  },

  /**
   * Adds-Welle: beschwört mehr Diener auf einmal, wenn zu viele Spieler leben.
   * Bestraft zu langsame Schadensausgabe.
   */
  summonWave: {
    id: 'summonWave',
    name: 'Dienerwelle',
    cooldown: 22,
    telegraph: 1.0,
    describe: 'Beschwört mehrere Diener gleichzeitig.',
    execute(ctx) {
      const count = Math.min(6, 2 + Math.floor(ctx.alivePlayers().length / 4));
      const spawns = ctx.spawnAdds(count);
      ctx.emit({ t: 'boss_summon', pattern: 'summonWave', spawns });
      return `${spawns.length} Diener beschworen`;
    }
  }
};

/* =========================================================
   RAID-GEGNERGRUPPEN (Räume)
   Jeder Raid hat vier Raumblöcke; der letzte Raum eines Blocks
   ist jeweils ein Zwischenboss (role: 'boss' wird über `bossBlock` gesetzt).
   ========================================================= */

export const RAID_TEMPLATES = {
  aufstieg: {
    id: 'aufstieg',
    name: 'Kern des Aufstiegs',
    shortName: 'Aufstieg',
    kind: 'raid',
    groupSizes: [10],
    minLevel: 50,
    recommendedLevel: 55,
    bossKey: 'aufstieg',
    bossOrder: ['aufstieg', 'aufstieg_final'],
    atmosphere: 'Ein Turm über den Wolken: schwebende Steinplatten, arkanes Licht, absolute Stille.',
    entrance: { x: 0, z: -40 },
    exit: { x: 0, z: 40 },
    bossArena: { x: 0, z: 0, radius: 20 },
    traps: [
      { type: 'void', x: -12, z: -26, radius: 3.2 },
      { type: 'void', x: 11, z: -16, radius: 3.2 },
      { type: 'void', x: -9, z: 10, radius: 3.2 },
      { type: 'void', x: 10, z: 20, radius: 3.2 }
    ],
    rooms: [
      { name: 'Schwellenhalle', mobs: [{ type: 'ascent_sentinel', count: 4 }, { type: 'ascent_arcanist', count: 2 }] },
      { name: 'Arkangalerie', mobs: [{ type: 'ascent_arcanist', count: 4 }, { type: 'ascent_healer', count: 1 }] },
      { name: 'Wächterhof', mobs: [{ type: 'ascent_warden', count: 1 }, { type: 'ascent_sentinel', count: 4 }] },
      { name: 'Sternenkanzel', mobs: [{ type: 'ascent_warden', count: 1 }, { type: 'ascent_arcanist', count: 2 }, { type: 'ascent_healer', count: 1 }] }
    ],
    bossLoot: [
      { slot: 'helm', rarity: 'epic', name: 'Krone des Aufstiegs' },
      { slot: 'chest', rarity: 'legendary', name: 'Brustplatte der Sterne' },
      { slot: 'weapon', rarity: 'legendary', name: 'Astralklinge des Wächters' },
      { slot: 'ring', rarity: 'mythic', name: 'Ring der Schwellen' }
    ],
    rewards: { xp: 18000, gold: 2400 }
  },

  thron: {
    id: 'thron',
    name: 'Thronsaal der Asche',
    shortName: 'Thronsaal',
    kind: 'raid',
    groupSizes: [20],
    minLevel: 70,
    recommendedLevel: 75,
    bossKey: 'thron',
    bossOrder: ['thron', 'thron_final'],
    atmosphere: 'Ein Saal aus schwarzem Glas: Asche fällt von oben, ein Thron aus geschmolzenem Erz.',
    entrance: { x: 0, z: -44 },
    exit: { x: 0, z: 44 },
    bossArena: { x: 0, z: 2, radius: 24 },
    traps: [
      { type: 'lava', x: -14, z: -30, radius: 4.0 },
      { type: 'lava', x: 13, z: -20, radius: 4.0 },
      { type: 'fire', x: -12, z: 6, radius: 3.4 },
      { type: 'fire', x: 12, z: 14, radius: 3.4 },
      { type: 'lava', x: 0, z: 26, radius: 4.0 }
    ],
    rooms: [
      { name: 'Aschenvorhof', mobs: [{ type: 'ash_legionary', count: 5 }, { type: 'ash_pyromancer', count: 2 }] },
      { name: 'Pyromantengalerie', mobs: [{ type: 'ash_pyromancer', count: 4 }, { type: 'ash_medic', count: 1 }] },
      { name: 'Ritterhalle', mobs: [{ type: 'ash_templar', count: 1 }, { type: 'ash_legionary', count: 5 }] },
      { name: 'Thronstufen', mobs: [{ type: 'ash_templar', count: 1 }, { type: 'ash_pyromancer', count: 2 }, { type: 'ash_medic', count: 1 }] }
    ],
    bossLoot: [
      { slot: 'chest', rarity: 'legendary', name: 'Aschenpanzer des Throns' },
      { slot: 'legs', rarity: 'legendary', name: 'Beinschienen der Glut' },
      { slot: 'weapon', rarity: 'mythic', name: 'Thronklinge der Asche' },
      { slot: 'amulet', rarity: 'mythic', name: 'Amulett des ewigen Feuers' }
    ],
    rewards: { xp: 42000, gold: 6000 }
  }
};

/* =========================================================
   RAID-BOSSE
   Zwei pro Raid: ein Zwischenboss (Block 1) und der Endboss.
   ========================================================= */

export const RAID_BOSS_TEMPLATES = {
  aufstieg: {
    id: 'boss_ascent_warden',
    name: 'Sera, Wächterin der Schwelle',
    title: 'Erster Boss des Kerns des Aufstiegs',
    hp: 4800, dmg: 240, speed: 1.8, range: 3.4, atkCd: 2.1,
    aggro: 40, xp: 12000, gold: [1600, 2400], ilvl: 52,
    patterns: ['shardRain', 'chainLightning', 'summonAdds', 'enrage'],
    adds: ['ascent_sentinel', 'ascent_arcanist'],
    addCount: 4, summonInterval: 16, addCountMax: 8,
    mechanics: [
      'Splitterregen zwingt die ganze Gruppe aus dem Nahkampfbereich',
      'Kettenblitz bestraft gestapelte Spieler',
      'Dienerwellen skalieren mit der Anzahl lebender Spieler'
    ],
    atmosphere: 'Schwebende Splitter, ein leises Summen, kein Wind.'
  },
  aufstieg_final: {
    id: 'boss_astral_tyrant',
    name: 'Nyx, der Astrale Tyrann',
    title: 'Endboss des Kerns des Aufstiegs',
    hp: 8200, dmg: 300, speed: 2.0, range: 3.6, atkCd: 1.9,
    aggro: 42, xp: 18000, gold: [2400, 3800], ilvl: 58,
    patterns: ['riftPull', 'chainLightning', 'shardRain', 'summonAdds', 'enrage'],
    adds: ['ascent_arcanist', 'ascent_sentinel'],
    addCount: 5, summonInterval: 14,
    mechanics: [
      'Dimensionsriss zieht alle Spieler in ein Schadensfeld',
      'Kettenblitz + Splitterregen gleichzeitig verlangen Aufteilen',
      'Enrage ab 30 % Leben'
    ],
    atmosphere: 'Ein Sternenfeld ohne Horizont, die Luft knistert.'
  },
  thron: {
    id: 'boss_ash_templar',
    name: 'Roderic, Erster Ascheritter',
    title: 'Erster Boss des Thronsaals der Asche',
    hp: 6200, dmg: 360, speed: 2.1, range: 3.4, atkCd: 2.0,
    aggro: 44, xp: 22000, gold: [3200, 4800], ilvl: 74,
    patterns: ['flameWall', 'tribunalMark', 'summonAdds', 'enrage'],
    adds: ['ash_legionary', 'ash_pyromancer'],
    addCount: 4, summonInterval: 15,
    mechanics: [
      'Flammenwand lässt nur einen Korridor offen',
      'Tribunal markiert drei Spieler einzeln',
      'Adds heilen sich gegenseitig'
    ],
    atmosphere: 'Schwarzes Glas, Ascheflocken, ein hallender Schritt.'
  },
  thron_final: {
    id: 'boss_ember_throne',
    name: 'Königin Vharis, die Aschekönigin',
    title: 'Endboss des Thronsaals der Asche',
    hp: 11800, dmg: 460, speed: 2.2, range: 3.6, atkCd: 1.9,
    aggro: 46, xp: 36000, gold: [5200, 7800], ilvl: 80,
    patterns: ['flameWall', 'tribunalMark', 'summonWave', 'chainLightning', 'enrage'],
    adds: ['ash_templar', 'ash_pyromancer', 'ash_medic'],
    addCount: 5, summonInterval: 13,
    mechanics: [
      'Dienerwellen skalieren mit der Gruppengröße (20 Spieler → bis zu 6 Adds)',
      'Flammenwand und Tribunal versetzt — der Saal wird eng',
      'Enrage ab 35 % Leben, danach schneller'
    ],
    atmosphere: 'Ein Thron aus geschmolzenem Erz, die Luft flimmert.'
  }
};
