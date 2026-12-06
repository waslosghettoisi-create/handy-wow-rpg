/**
 * ETERNIA · game/data/achievements.js
 *
 * Erfolge, Bestiarium und Sammlungen — gespiegelt aus
 * `server/src/collectibles.js`.
 *
 * Der Server führt den Fortschritt (`progress.completed`, `counters`). Der
 * Client berechnet hier nur die Anzeige: welcher Erfolg ist fertig, wie weit
 * ist der nächste Schritt, wie viele Punkte gibt es insgesamt.
 *
 * Damit die Anzeige nicht lügt, sind die Zieltypen identisch benannt.
 */

/* =========================================================
   Erfolge (25 Stück, 625 Punkte)
   ========================================================= */

export const ACHIEVEMENTS = [
  /* ---- Kampf ---- */
  { id: 'ach_first_blood', name: 'Erstes Blut', icon: '🩸', category: 'kampf', points: 5, description: 'Erlege deinen ersten Gegner.', goal: { type: 'kills', target: 1 }, reward: { gold: 10, xp: 50 } },
  { id: 'ach_hunter_100', name: 'Jäger', icon: '🏹', category: 'kampf', points: 10, description: 'Erlege 100 Gegner.', goal: { type: 'kills', target: 100 }, reward: { gold: 100, xp: 500 } },
  { id: 'ach_hunter_1000', name: 'Schlächter', icon: '⚔️', category: 'kampf', points: 25, description: 'Erlege 1.000 Gegner.', goal: { type: 'kills', target: 1000 }, reward: { gold: 800, xp: 4000, title: 'der Schlächter' } },
  { id: 'ach_hunter_5000', name: 'Legende des Feldes', icon: '🌟', category: 'kampf', points: 60, description: 'Erlege 5.000 Gegner.', goal: { type: 'kills', target: 5000 }, reward: { gold: 4000, xp: 20000, title: 'die Legende' } },
  { id: 'ach_boss_10', name: 'Kronenjäger', icon: '👑', category: 'kampf', points: 20, description: 'Besiege 10 Endbosse.', goal: { type: 'boss', target: 10 }, reward: { gold: 500, xp: 2500 } },
  { id: 'ach_boss_50', name: 'Thronstürzer', icon: '💀', category: 'kampf', points: 40, description: 'Besiege 50 Endbosse.', goal: { type: 'boss', target: 50 }, reward: { gold: 2500, xp: 12000, title: 'Thronstürzer' } },

  /* ---- Erkundung ---- */
  { id: 'ach_dungeon_1', name: 'Erste Tiefe', icon: '🕳️', category: 'erkundung', points: 10, description: 'Schließe deinen ersten Dungeon ab.', goal: { type: 'dungeon', target: 1 }, reward: { gold: 150, xp: 800 } },
  { id: 'ach_dungeon_25', name: 'Tiefengänger', icon: '🔦', category: 'erkundung', points: 25, description: 'Schließe 25 Dungeons ab.', goal: { type: 'dungeon', target: 25 }, reward: { gold: 1200, xp: 6000, title: 'Tiefengänger' } },
  { id: 'ach_raid_1', name: 'Im Bunde der Zehn', icon: '🐉', category: 'erkundung', points: 30, description: 'Schließe deinen ersten Raid ab.', goal: { type: 'raid', target: 1 }, reward: { gold: 1000, xp: 5000, title: 'Raidbrecher' } },
  { id: 'ach_raid_10', name: 'Hüter des Turms', icon: '🗼', category: 'erkundung', points: 50, description: 'Schließe 10 Raids ab.', goal: { type: 'raid', target: 10 }, reward: { gold: 5000, xp: 25000, title: 'Turmhüter' } },

  /* ---- Fortschritt ---- */
  { id: 'ach_level_20', name: 'Aufsteiger', icon: '📈', category: 'fortschritt', points: 10, description: 'Erreiche Stufe 20.', goal: { type: 'level', target: 20 }, reward: { gold: 200, xp: 0 } },
  { id: 'ach_level_50', name: 'Veteran', icon: '🎖️', category: 'fortschritt', points: 25, description: 'Erreiche Stufe 50.', goal: { type: 'level', target: 50 }, reward: { gold: 1000, xp: 0, title: 'Veteran' } },
  { id: 'ach_level_100', name: 'Gipfelstürmer', icon: '🏔️', category: 'fortschritt', points: 50, description: 'Erreiche Stufe 100.', goal: { type: 'level', target: 100 }, reward: { gold: 5000, xp: 0, title: 'Gipfelstürmer' } },
  { id: 'ach_gold_10000', name: 'Schatzsucher', icon: '💰', category: 'fortschritt', points: 20, description: 'Besitze 10.000 Gold.', goal: { type: 'gold', target: 10000 }, reward: { title: 'Schatzsucher' } },

  /* ---- Handwerk ---- */
  { id: 'ach_gather_100', name: 'Sammler', icon: '🧺', category: 'handwerk', points: 10, description: 'Sammle 100 Materialien.', goal: { type: 'gather', target: 100 }, reward: { gold: 150, xp: 600 } },
  { id: 'ach_gather_1000', name: 'Vorratsmeister', icon: '📦', category: 'handwerk', points: 30, description: 'Sammle 1.000 Materialien.', goal: { type: 'gather', target: 1000 }, reward: { gold: 1500, xp: 6000, title: 'Vorratsmeister' } },
  { id: 'ach_craft_50', name: 'Handwerker', icon: '⚒️', category: 'handwerk', points: 15, description: 'Stelle 50 Gegenstände her.', goal: { type: 'craft', target: 50 }, reward: { gold: 400, xp: 2000 } },
  { id: 'ach_profession_5', name: 'Großmeister', icon: '🏅', category: 'handwerk', points: 40, description: 'Erreiche Rang 5 in einem Beruf.', goal: { type: 'profession_rank', target: 5 }, reward: { gold: 2000, xp: 10000, title: 'Großmeister' } },

  /* ---- Charakter ---- */
  { id: 'ach_talent_10', name: 'Talentiert', icon: '🌳', category: 'charakter', points: 10, description: 'Verteile 10 Talentpunkte.', goal: { type: 'talent_points', target: 10 }, reward: { gold: 200, xp: 800 } },
  { id: 'ach_talent_40', name: 'Meister des Pfades', icon: '🌟', category: 'charakter', points: 30, description: 'Verteile 40 Talentpunkte.', goal: { type: 'talent_points', target: 40 }, reward: { gold: 1500, xp: 6000, title: 'Pfadmeister' } },
  { id: 'ach_socket_10', name: 'Juwelier', icon: '💎', category: 'charakter', points: 15, description: 'Setze 10 Juwelen ein.', goal: { type: 'socket', target: 10 }, reward: { gold: 500, xp: 2000 } },
  { id: 'ach_reputation_21000', name: 'Angesehen', icon: '🤝', category: 'charakter', points: 25, description: 'Erreiche 21.000 Ruf bei einer Fraktion.', goal: { type: 'reputation', target: 21000 }, reward: { gold: 1000, xp: 5000, title: 'der Angesehene' } },
  { id: 'ach_contracts_50', name: 'Vertragstreu', icon: '📜', category: 'charakter', points: 20, description: 'Gib 50 Verträge ab.', goal: { type: 'contract', target: 50 }, reward: { gold: 900, xp: 4000, title: 'Vertragstreu' } },

  /* ---- Versteckt ---- */
  { id: 'ach_death_10', name: 'Zäh wie Leder', icon: '🪦', category: 'versteckt', points: 10, hidden: true, description: 'Stirb zehnmal und steh jedes Mal wieder auf.', goal: { type: 'deaths', target: 10 }, reward: { gold: 100, xp: 0, title: 'Unbeugsam' } },
  { id: 'ach_perfect_boss', name: 'Ohne Kratzer', icon: '🛡️', category: 'versteckt', points: 40, hidden: true, description: 'Besiege einen Endboss, ohne Schaden zu nehmen.', goal: { type: 'flawless_boss', target: 1 }, reward: { gold: 1500, xp: 8000, title: 'Makellos' } }
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]));

export const ACHIEVEMENT_CATEGORIES = ['kampf', 'erkundung', 'fortschritt', 'handwerk', 'charakter', 'versteckt'];

export const CATEGORY_NAMES = {
  kampf: 'Kampf',
  erkundung: 'Erkundung',
  fortschritt: 'Fortschritt',
  handwerk: 'Handwerk',
  charakter: 'Charakter',
  versteckt: 'Versteckt'
};

export const CATEGORY_ICONS = {
  kampf: '⚔️',
  erkundung: '🧭',
  fortschritt: '📈',
  handwerk: '⚒️',
  charakter: '🌟',
  versteckt: '❓'
};

/** Gesamtzahl der erreichbaren Punkte (625). */
export const TOTAL_POINTS = ACHIEVEMENTS.reduce((n, a) => n + a.points, 0);

/* =========================================================
   Bestiarium
   ========================================================= */

export const BESTIARY_TIERS = [
  { level: 0, kills: 0, name: 'Unbekannt', damageBonus: 0, lootBonus: 0 },
  { level: 1, kills: 1, name: 'Gesichtet', damageBonus: 0, lootBonus: 0 },
  { level: 2, kills: 10, name: 'Erforscht', damageBonus: 0.02, lootBonus: 0.03 },
  { level: 3, kills: 50, name: 'Studiert', damageBonus: 0.05, lootBonus: 0.06 },
  { level: 4, kills: 200, name: 'Gemeistert', damageBonus: 0.08, lootBonus: 0.10 },
  { level: 5, kills: 1000, name: 'Perfekt', damageBonus: 0.12, lootBonus: 0.15 }
];

/* =========================================================
   Reine Anzeigefunktionen
   ========================================================= */

/**
 * Momentwert eines Zieltyps aus einem Kontextobjekt.
 * @param {string} type
 * @param {object} ctx { counters, level, gold, talentPoints, professionRank, reputation }
 */
export function achievementValue(type, ctx = {}) {
  const c = ctx.counters || {};
  switch (type) {
    case 'kills': return c.kills || 0;
    case 'boss': return c.boss || 0;
    case 'dungeon': return c.dungeons || 0;
    case 'raid': return c.raids || 0;
    case 'level': return ctx.level || 1;
    case 'gold': return ctx.gold || 0;
    case 'gather': return c.gather || 0;
    case 'craft': return c.craft || 0;
    case 'deaths': return c.deaths || 0;
    case 'flawless_boss': return c.flawless_boss || 0;
    case 'contract': return c.contract || 0;
    case 'socket': return c.socket || 0;
    case 'talent_points': return ctx.talentPoints || 0;
    case 'profession_rank': return ctx.professionRank || 0;
    case 'reputation': return ctx.reputation || 0;
    default: return 0;
  }
}

/** Fortschritt eines einzelnen Erfolgs in Prozent. */
export function achievementPercent(ach, ctx) {
  const value = achievementValue(ach.goal.type, ctx);
  return Math.min(1, value / Math.max(1, ach.goal.target));
}

/** Alle Erfolge mit Fortschritt, gruppiert nach Kategorie. */
export function achievementsView(progress = {}, ctx = {}) {
  const done = progress.completed || {};
  const claimed = progress.claimed || {};
  const completedCount = Object.keys(done).length;
  const points = Object.keys(done)
    .map(id => ACHIEVEMENT_BY_ID[id]?.points || 0)
    .reduce((a, b) => a + b, 0);

  return {
    points,
    totalPoints: TOTAL_POINTS,
    completed: completedCount,
    total: ACHIEVEMENTS.length,
    percent: Math.round((completedCount / ACHIEVEMENTS.length) * 100),
    titles: Object.keys(done).map(id => ACHIEVEMENT_BY_ID[id]?.reward?.title).filter(Boolean),
    activeTitle: progress.activeTitle || null,
    categories: ACHIEVEMENT_CATEGORIES.map(cat => ({
      id: cat,
      name: CATEGORY_NAMES[cat],
      icon: CATEGORY_ICONS[cat],
      achievements: ACHIEVEMENTS.filter(a => a.category === cat).map(ach => {
        const isDone = !!done[ach.id];
        return {
          id: ach.id,
          name: ach.hidden && !isDone ? '???' : ach.name,
          description: ach.hidden && !isDone ? 'Verborgener Erfolg.' : ach.description,
          icon: ach.hidden && !isDone ? '❓' : ach.icon,
          points: ach.points,
          completed: isDone,
          claimed: !!claimed[ach.id],
          progress: Math.min(ach.goal.target, achievementValue(ach.goal.type, ctx)),
          target: ach.goal.target,
          reward: isDone ? ach.reward : undefined
        };
      })
    }))
  };
}

/** Bestiarium-Stufe für eine Abschusszahl. */
export function bestiaryLevelFor(kills) {
  let out = BESTIARY_TIERS[0];
  for (const tier of BESTIARY_TIERS) if (kills >= tier.kills) out = tier;
  return out;
}

/** Bestiariumeinträge für eine Liste von Gegnertypen. */
export function bestiaryView(collectibles = {}, enemyDefs = {}) {
  const kills = collectibles.kills || {};
  const types = Object.keys(enemyDefs);
  const entries = types.map(type => {
    const n = kills[type] || 0;
    const level = bestiaryLevelFor(n);
    const next = BESTIARY_TIERS.find(t => t.kills > n) || null;
    return {
      type,
      name: enemyDefs[type]?.name || type,
      icon: enemyDefs[type]?.icon || '👹',
      kills: n,
      level: level.level,
      levelName: level.name,
      damageBonus: level.damageBonus,
      lootBonus: level.lootBonus,
      nextKills: next ? next.kills : null,
      nextName: next ? next.name : null,
      progress: next ? Math.min(1, n / next.kills) : 1
    };
  });
  const known = entries.filter(e => e.kills > 0).length;
  return {
    entries,
    known,
    total: entries.length,
    percent: entries.length ? Math.round((known / entries.length) * 100) : 0,
    tiers: BESTIARY_TIERS
  };
}

/** Kurzfassung für HUD/Erfolgsfenster. */
export function collectiblesSummary(collectibles = {}) {
  const counters = collectibles.counters || {};
  return {
    kills: counters.kills || 0,
    dungeons: counters.dungeons || 0,
    raids: counters.raids || 0,
    boss: counters.boss || 0,
    gather: counters.gather || 0,
    craft: counters.craft || 0,
    contract: counters.contract || 0,
    socket: counters.socket || 0,
    deaths: counters.deaths || 0,
    uniqueEnemies: Object.keys(collectibles.kills || {}).length,
    uniqueMaterials: Object.keys(collectibles.materials || {}).length
  };
}

/**
 * Prüft, welche Erfolge nach einem Ereignis neu fertig sein müssten.
 * Nur für die Vorab-Anzeige; verbindlich ist die Antwort des Servers.
 */
export function checkAchievements(progress = {}, ctx = {}) {
  const done = progress.completed || {};
  const fresh = ACHIEVEMENTS.filter(a => !done[a.id] && achievementValue(a.goal.type, ctx) >= a.goal.target);
  return { completed: fresh, completedIds: fresh.map(a => a.id) };
}

/** Formatiert „1.000 / 5.000" für die Anzeige. */
export function progressText(ach, ctx) {
  const value = Math.min(ach.goal.target, achievementValue(ach.goal.type, ctx));
  return `${fmt(value)} / ${fmt(ach.goal.target)}`;
}

function fmt(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
