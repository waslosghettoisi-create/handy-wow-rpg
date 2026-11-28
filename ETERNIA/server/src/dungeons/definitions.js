/**
 * ETERNIA – Dungeon-Definitionen (Inhalte).
 *
 * Fünf Instanzen mit eigener Atmosphäre, Gegnergruppen, Elitegegnern,
 * Fallen/Mechaniken, einem einzigartigen Endboss und eigener Belohnungstabelle.
 *
 * Diese Datei ist REINE DATEN + kleine Hilfsfunktionen (kein Zustand, kein Netz).
 * Balancing-Rechnung passiert in `scaling.js`, Verhalten der Bosse in `bosses.js`.
 *
 * Koordinaten: Das Dungeon liegt in einem eigenen Koordinatenraum (x/z von
 * -40..40) und wird pro Instanz isoliert simuliert; die Hauptwelt bleibt unberührt.
 */

/* =========================================================
   SCHWIERIGKEITSGRADE
   ========================================================= */

export const DIFFICULTIES = {
  normal: {
    id: 'normal', name: 'Normal', order: 0,
    hpMult: 1.0, dmgMult: 1.0, xpMult: 1.0, goldMult: 1.0,
    lootMult: 1.0,          // Gewichtung höherer Raritäten
    extraMechanics: 0,      // zusätzliche Bossmuster
    enrageSpeed: 1.0,       // Enrage-Timer-Faktor (kleiner = schneller)
    minLevel: 1,
    color: '#4ade80',
    rewardItemCount: 1,     // garantierte Abschluss-Items pro Spieler
    description: 'Zum Kennenlernen der Mechaniken. Fehler werden verziehen.'
  },
  schwer: {
    id: 'schwer', name: 'Schwer', order: 1,
    hpMult: 1.55, dmgMult: 1.4, xpMult: 1.5, goldMult: 1.6,
    lootMult: 1.8, extraMechanics: 1, enrageSpeed: 0.9,
    minLevel: 10,
    color: '#60a5fa',
    rewardItemCount: 2,
    description: 'Mehr Leben, mehr Schaden, ein zusätzliches Bossmuster.'
  },
  albtraum: {
    id: 'albtraum', name: 'Albtraum', order: 2,
    hpMult: 2.4, dmgMult: 1.95, xpMult: 2.4, goldMult: 2.6,
    lootMult: 3.4, extraMechanics: 2, enrageSpeed: 0.78,
    minLevel: 25,
    color: '#c084fc',
    rewardItemCount: 3,
    description: 'Bosse enragieren früher, Adds sind zäher. Für eingespielte Gruppen.'
  },
  hoelle: {
    id: 'hoelle', name: 'Hölle', order: 3,
    hpMult: 3.8, dmgMult: 2.8, xpMult: 3.8, goldMult: 4.0,
    lootMult: 6.0, extraMechanics: 3, enrageSpeed: 0.62,
    minLevel: 45,
    color: '#f87171',
    rewardItemCount: 4,
    description: 'Alle Mechaniken, schnellster Enrage, beste Beute. Nur mit Gruppe.'
  }
};

export const DIFFICULTY_ORDER = ['normal', 'schwer', 'albtraum', 'hoelle'];

export function difficultyOf(id) {
  return DIFFICULTIES[id] || null;
}

/* =========================================================
   GEGNER-VORLAGEN
   Werden mit Schwierigkeit und Instanz-Stufe skaliert (scaling.js).
   `role` steuert das Verhalten im Kampf-Tick:
     melee | ranged | healer | charger | bomber | elite | boss
   ========================================================= */

export const MOB_TEMPLATES = {
  /* ---- Verfluchte Katakomben ---- */
  crypt_rat: {
    id: 'crypt_rat', name: 'Gruftratte', role: 'melee', hp: 60, dmg: 8, speed: 3.0,
    range: 1.5, atkCd: 1.6, aggro: 12, xp: 12, gold: [1, 4], ilvl: 2
  },
  bone_servant: {
    id: 'bone_servant', name: 'Knochendiener', role: 'melee', hp: 110, dmg: 13, speed: 2.0,
    range: 1.8, atkCd: 1.9, aggro: 13, xp: 22, gold: [3, 7], ilvl: 3
  },
  crypt_archer: {
    id: 'crypt_archer', name: 'Gruftschütze', role: 'ranged', hp: 85, dmg: 11, speed: 1.8,
    range: 10, atkCd: 2.2, aggro: 15, xp: 24, gold: [3, 8], ilvl: 3, ranged: true
  },
  grave_warden: {
    id: 'grave_warden', name: 'Grabwächter', role: 'elite', hp: 420, dmg: 19, speed: 2.1,
    range: 2.2, atkCd: 2.3, aggro: 16, xp: 90, gold: [15, 30], ilvl: 5, elite: true
  },

  /* ---- Blutrote Festung ---- */
  blood_soldier: {
    id: 'blood_soldier', name: 'Blutsoldat', role: 'melee', hp: 150, dmg: 17, speed: 2.2,
    range: 1.9, atkCd: 1.8, aggro: 14, xp: 30, gold: [5, 11], ilvl: 5
  },
  blood_caster: {
    id: 'blood_caster', name: 'Blutmagier', role: 'ranged', hp: 120, dmg: 20, speed: 1.6,
    range: 11, atkCd: 2.5, aggro: 16, xp: 34, gold: [6, 13], ilvl: 6, ranged: true
  },
  blood_hound: {
    id: 'blood_hound', name: 'Bluthund', role: 'charger', hp: 100, dmg: 15, speed: 4.0,
    range: 1.6, atkCd: 1.4, aggro: 18, xp: 26, gold: [3, 9], ilvl: 5
  },
  fortress_champion: {
    id: 'fortress_champion', name: 'Festungschampion', role: 'elite', hp: 620, dmg: 25, speed: 2.0,
    range: 2.3, atkCd: 2.4, aggro: 16, xp: 130, gold: [25, 45], ilvl: 8, elite: true
  },

  /* ---- Vergessene Zwergenminen ---- */
  mine_ghoul: {
    id: 'mine_ghoul', name: 'Mienengreif', role: 'melee', hp: 180, dmg: 19, speed: 2.1,
    range: 1.9, atkCd: 1.9, aggro: 13, xp: 34, gold: [6, 13], ilvl: 7
  },
  mine_bomber: {
    id: 'mine_bomber', name: 'Sprengzwerg', role: 'bomber', hp: 90, dmg: 34, speed: 1.4,
    range: 12, atkCd: 3.4, aggro: 18, xp: 30, gold: [5, 12], ilvl: 7, ranged: true
  },
  steam_sentry: {
    id: 'steam_sentry', name: 'Dampfwächter', role: 'ranged', hp: 210, dmg: 21, speed: 1.1,
    range: 12, atkCd: 2.6, aggro: 15, xp: 38, gold: [7, 15], ilvl: 8, ranged: true
  },
  mine_overseer: {
    id: 'mine_overseer', name: 'Minenaufseher', role: 'elite', hp: 760, dmg: 28, speed: 1.9,
    range: 2.4, atkCd: 2.5, aggro: 16, xp: 165, gold: [30, 55], ilvl: 10, elite: true
  },

  /* ---- Schattenkloster ---- */
  shadow_monk: {
    id: 'shadow_monk', name: 'Schattenmönch', role: 'melee', hp: 230, dmg: 24, speed: 2.6,
    range: 2.0, atkCd: 1.7, aggro: 14, xp: 44, gold: [7, 15], ilvl: 10
  },
  shadow_priest: {
    id: 'shadow_priest', name: 'Schattenpriester', role: 'healer', hp: 190, dmg: 16, speed: 1.7,
    range: 11, atkCd: 2.8, aggro: 17, xp: 48, gold: [8, 17], ilvl: 11, ranged: true
  },
  void_blade: {
    id: 'void_blade', name: 'Leerenklinge', role: 'charger', hp: 170, dmg: 27, speed: 4.2,
    range: 1.7, atkCd: 1.5, aggro: 19, xp: 42, gold: [6, 14], ilvl: 10
  },
  monastery_abbot: {
    id: 'monastery_abbot', name: 'Abt der Stille', role: 'elite', hp: 900, dmg: 32, speed: 1.8,
    range: 2.5, atkCd: 2.4, aggro: 16, xp: 200, gold: [36, 64], ilvl: 12, elite: true
  },

  /* ---- Höllenschlund ---- */
  hell_imp: {
    id: 'hell_imp', name: 'Höllenbold', role: 'ranged', hp: 240, dmg: 28, speed: 2.8,
    range: 10, atkCd: 2.0, aggro: 16, xp: 55, gold: [9, 19], ilvl: 14, ranged: true
  },
  infernal_brute: {
    id: 'infernal_brute', name: 'Infernaler Riese', role: 'melee', hp: 520, dmg: 40, speed: 1.7,
    range: 2.4, atkCd: 2.6, aggro: 15, xp: 78, gold: [14, 27], ilvl: 15
  },
  ash_wraith: {
    id: 'ash_wraith', name: 'Aschegeist', role: 'charger', hp: 300, dmg: 34, speed: 4.4,
    range: 1.8, atkCd: 1.6, aggro: 20, xp: 70, gold: [11, 22], ilvl: 15
  },
  abyss_herald: {
    id: 'abyss_herald', name: 'Herold des Abgrunds', role: 'elite', hp: 1300, dmg: 46, speed: 2.0,
    range: 2.6, atkCd: 2.4, aggro: 18, xp: 300, gold: [55, 95], ilvl: 18, elite: true
  }
};

/* =========================================================
   BOSS-VORLAGEN
   `patterns` verweist auf Verhaltensmodule in bosses.js.
   ========================================================= */

export const BOSS_TEMPLATES = {
  katakomben: {
    id: 'boss_ossuary',
    name: 'Mortis, Hüter der Gebeine',
    title: 'Endboss der Verfluchten Katakomben',
    hp: 4200, dmg: 30, speed: 1.7, range: 2.6, atkCd: 2.2,
    aggro: 26, xp: 1400, gold: [220, 360], ilvl: 8,
    patterns: ['cleave', 'boneStorm', 'summonAdds', 'enrage'],
    adds: ['bone_servant', 'crypt_rat'],
    addCount: 2, summonInterval: 14,
    mechanics: ['Knochensturm zieht alle Spieler in die Mitte', 'Adds heilen den Boss, wenn sie ihn erreichen'],
    atmosphere: 'Tropfendes Gestein, modrige Luft, tausende Knochennischen.'
  },
  festung: {
    id: 'boss_bloodmarshal',
    name: 'Vaskar der Blutmarschall',
    title: 'Endboss der Blutroten Festung',
    hp: 5600, dmg: 38, speed: 2.2, range: 2.8, atkCd: 2.0,
    aggro: 26, xp: 1900, gold: [280, 460], ilvl: 12,
    patterns: ['charge', 'bloodPool', 'summonAdds', 'enrage'],
    adds: ['blood_hound', 'blood_soldier'],
    addCount: 3, summonInterval: 12,
    mechanics: ['Blutpfützen heilen Vaskar, solange Spieler darin stehen', 'Ansturm trifft nur, wer sich nicht bewegt'],
    atmosphere: 'Rote Banner, Blutrinnen im Boden, ferne Kriegstrommeln.'
  },
  minen: {
    id: 'boss_forgeking',
    name: 'Durak, der Schmiedekönig',
    title: 'Endboss der Vergessenen Zwergenminen',
    hp: 7000, dmg: 44, speed: 1.5, range: 3.0, atkCd: 2.6,
    aggro: 24, xp: 2400, gold: [320, 520], ilvl: 16,
    patterns: ['slam', 'lavaBombs', 'summonAdds', 'enrage'],
    adds: ['mine_bomber', 'steam_sentry'],
    addCount: 2, summonInterval: 15,
    mechanics: ['Lavabomben landen mit 1,5 s Vorwarnung', 'Schmiedehammer betäubt alle in Nahkampfreichweite'],
    atmosphere: 'Glühende Schmelze, Dampfschwaden, dröhnende Hämmer.'
  },
  kloster: {
    id: 'boss_abbess',
    name: 'Mutter Vela, die Stille',
    title: 'Endboss des Schattenklosters',
    hp: 8400, dmg: 50, speed: 1.9, range: 2.7, atkCd: 2.3,
    aggro: 26, xp: 3000, gold: [360, 600], ilvl: 20,
    patterns: ['shadowVolley', 'silenceField', 'summonAdds', 'enrage'],
    adds: ['shadow_priest', 'void_blade'],
    addCount: 3, summonInterval: 13,
    mechanics: ['Schweigefeld verhindert Fähigkeiten im Umkreis', 'Priester-Adds heilen den Boss aktiv'],
    atmosphere: 'Kalte Steinflure, flackernde Kerzen, kein Echo.'
  },
  hoellenschlund: {
    id: 'boss_abysslord',
    name: 'Kael\'thar, der Schlund',
    title: 'Endboss des Höllenschlunds',
    hp: 11000, dmg: 62, speed: 2.0, range: 3.2, atkCd: 2.1,
    aggro: 28, xp: 4200, gold: [480, 800], ilvl: 26,
    patterns: ['cleave', 'charge', 'lavaBombs', 'shadowVolley', 'summonAdds', 'enrage'],
    adds: ['hell_imp', 'infernal_brute', 'ash_wraith'],
    addCount: 4, summonInterval: 11,
    mechanics: ['Vier kombinierte Muster', 'Enrage ab 25 % Leben', 'Adds explodieren beim Tod'],
    atmosphere: 'Rauch, Hitze, ein roter Schlund im Boden, der niemals stillsteht.'
  }
};

/* =========================================================
   FALLEN / UMGEBUNGSMECHANIKEN
   ========================================================= */

export const TRAP_TYPES = {
  spike:  { id: 'spike',  name: 'Stachelgrube',   dmgPct: 0.18, radius: 2.6, tick: 0, cooldown: 0, color: '#a3a3a3' },
  fire:   { id: 'fire',   name: 'Feuerzunge',     dmgPct: 0.22, radius: 3.0, tick: 0.6, cooldown: 0, color: '#f97316' },
  poison: { id: 'poison', name: 'Giftnebel',      dmgPct: 0.09, radius: 3.4, tick: 0.6, cooldown: 0, color: '#84cc16' },
  gas:    { id: 'gas',    name: 'Grubengas',      dmgPct: 0.26, radius: 4.0, tick: 0, cooldown: 0, color: '#facc15' },
  void:   { id: 'void',   name: 'Leerenriss',     dmgPct: 0.15, radius: 2.8, tick: 0.6, cooldown: 0, color: '#a855f7' },
  lava:   { id: 'lava',   name: 'Lavastrom',      dmgPct: 0.3,  radius: 3.6, tick: 0.6, cooldown: 0, color: '#ef4444' }
};

/* =========================================================
   DUNGEONS
   `rooms` = Gegnergruppen in Reihenfolge. Jeder Raum wird erst aktiv,
   wenn der vorherige geleert ist ("Tür öffnet sich").
   ========================================================= */

export const DUNGEONS = {
  katakomben: {
    id: 'katakomben',
    name: 'Verfluchte Katakomben',
    shortName: 'Katakomben',
    minLevel: 3,
    recommendedLevel: 5,
    groupSizes: [1, 2, 3, 5],
    bossKey: 'katakomben',
    atmosphere: 'Unter der Stadt begraben: nasse Gänge, Knochennischen, flackernde Grablichter.',
    entrance: { x: 0, z: -34 },
    exit: { x: 0, z: 34 },
    bossArena: { x: 0, z: 0, radius: 14 },
    traps: [
      { type: 'spike', x: 0, z: -22, radius: 2.6 },
      { type: 'poison', x: -8, z: -12, radius: 3.4 },
      { type: 'spike', x: 9, z: -6, radius: 2.6 }
    ],
    rooms: [
      { name: 'Eingangshalle', mobs: [{ type: 'crypt_rat', count: 3 }, { type: 'bone_servant', count: 1 }] },
      { name: 'Knochengang', mobs: [{ type: 'bone_servant', count: 3 }, { type: 'crypt_archer', count: 1 }] },
      { name: 'Grabwächterhalle', mobs: [{ type: 'grave_warden', count: 1 }, { type: 'crypt_rat', count: 2 }] },
      { name: 'Ossarium', mobs: [{ type: 'crypt_archer', count: 2 }, { type: 'bone_servant', count: 2 }] }
    ],
    /* Boss-exklusive Ausrüstung: wird als garantierter Drop mit Slot/Rarität erzeugt */
    bossLoot: [
      { slot: 'helm', rarity: 'epic', name: 'Helm der Gebeine' },
      { slot: 'chest', rarity: 'epic', name: 'Rüstung des Ossuariums' },
      { slot: 'weapon', rarity: 'legendary', name: 'Mortis\' Knochensense' }
    ],
    rewards: { xp: 900, gold: 180 }
  },

  festung: {
    id: 'festung',
    name: 'Blutrote Festung',
    shortName: 'Festung',
    minLevel: 10,
    recommendedLevel: 13,
    groupSizes: [2, 3, 5],
    bossKey: 'festung',
    atmosphere: 'Eine Kriegsfeste der Blutkultisten: rote Banner, Blutrinnen, Wachtürme.',
    entrance: { x: 0, z: -36 },
    exit: { x: 0, z: 36 },
    bossArena: { x: 0, z: 4, radius: 15 },
    traps: [
      { type: 'fire', x: -6, z: -20, radius: 3.0 },
      { type: 'fire', x: 7, z: -10, radius: 3.0 },
      { type: 'fire', x: 0, z: 18, radius: 3.2 }
    ],
    rooms: [
      { name: 'Torwache', mobs: [{ type: 'blood_soldier', count: 3 }] },
      { name: 'Hundezwinger', mobs: [{ type: 'blood_hound', count: 4 }] },
      { name: 'Kultgemach', mobs: [{ type: 'blood_caster', count: 2 }, { type: 'blood_soldier', count: 2 }] },
      { name: 'Championhof', mobs: [{ type: 'fortress_champion', count: 1 }, { type: 'blood_hound', count: 2 }] }
    ],
    bossLoot: [
      { slot: 'boots', rarity: 'epic', name: 'Blutstiefel des Marschalls' },
      { slot: 'gloves', rarity: 'epic', name: 'Kriegshandschuhe' },
      { slot: 'weapon', rarity: 'legendary', name: 'Vaskars Blutklinge' }
    ],
    rewards: { xp: 1500, gold: 280 }
  },

  minen: {
    id: 'minen',
    name: 'Vergessene Zwergenminen',
    shortName: 'Minen',
    minLevel: 18,
    recommendedLevel: 22,
    groupSizes: [2, 3, 5],
    bossKey: 'minen',
    atmosphere: 'Stillgelegte Zwergenstollen: Gleise ins Nichts, Dampf, glühende Schmelze.',
    entrance: { x: 0, z: -38 },
    exit: { x: 0, z: 38 },
    bossArena: { x: 0, z: 2, radius: 16 },
    traps: [
      { type: 'gas', x: -9, z: -24, radius: 4.0 },
      { type: 'gas', x: 8, z: -14, radius: 4.0 },
      { type: 'lava', x: -4, z: 12, radius: 3.6 },
      { type: 'lava', x: 6, z: 20, radius: 3.6 }
    ],
    rooms: [
      { name: 'Förderstollen', mobs: [{ type: 'mine_ghoul', count: 3 }] },
      { name: 'Sprengkammer', mobs: [{ type: 'mine_bomber', count: 3 }, { type: 'steam_sentry', count: 1 }] },
      { name: 'Maschinenhalle', mobs: [{ type: 'steam_sentry', count: 2 }, { type: 'mine_ghoul', count: 2 }] },
      { name: 'Aufsehergrube', mobs: [{ type: 'mine_overseer', count: 1 }, { type: 'mine_bomber', count: 2 }] }
    ],
    bossLoot: [
      { slot: 'legs', rarity: 'epic', name: 'Schmiedeschurz des Königs' },
      { slot: 'ring', rarity: 'epic', name: 'Schmelzring' },
      { slot: 'weapon', rarity: 'legendary', name: 'Duraks Hammer' }
    ],
    rewards: { xp: 2200, gold: 380 }
  },

  kloster: {
    id: 'kloster',
    name: 'Schattenkloster',
    shortName: 'Kloster',
    minLevel: 26,
    recommendedLevel: 30,
    groupSizes: [3, 5],
    bossKey: 'kloster',
    atmosphere: 'Ein Kloster ohne Gebet: schwarze Ikonen, kalte Gänge, vollkommene Stille.',
    entrance: { x: 0, z: -36 },
    exit: { x: 0, z: 36 },
    bossArena: { x: 0, z: 6, radius: 15 },
    traps: [
      { type: 'void', x: -7, z: -18, radius: 2.8 },
      { type: 'void', x: 6, z: -4, radius: 2.8 },
      { type: 'poison', x: -2, z: 22, radius: 3.4 }
    ],
    rooms: [
      { name: 'Vorhof der Stille', mobs: [{ type: 'shadow_monk', count: 3 }] },
      { name: 'Zellenflur', mobs: [{ type: 'shadow_priest', count: 2 }, { type: 'void_blade', count: 2 }] },
      { name: 'Andachtshalle', mobs: [{ type: 'shadow_monk', count: 2 }, { type: 'void_blade', count: 2 }] },
      { name: 'Abtgemach', mobs: [{ type: 'monastery_abbot', count: 1 }, { type: 'shadow_priest', count: 1 }] }
    ],
    bossLoot: [
      { slot: 'amulet', rarity: 'epic', name: 'Amulett der Stille' },
      { slot: 'helm', rarity: 'epic', name: 'Kapuze der Schattenmönche' },
      { slot: 'weapon', rarity: 'legendary', name: 'Velas Schweigestab' }
    ],
    rewards: { xp: 3000, gold: 520 }
  },

  hoellenschlund: {
    id: 'hoellenschlund',
    name: 'Höllenschlund',
    shortName: 'Schlund',
    minLevel: 40,
    recommendedLevel: 48,
    groupSizes: [3, 5],
    bossKey: 'hoellenschlund',
    atmosphere: 'Ein Riss in die Tiefe: Hitze, Asche, ein roter Schlund, der atmet.',
    entrance: { x: 0, z: -38 },
    exit: { x: 0, z: 38 },
    bossArena: { x: 0, z: 8, radius: 17 },
    traps: [
      { type: 'lava', x: -8, z: -26, radius: 3.6 },
      { type: 'fire', x: 7, z: -16, radius: 3.0 },
      { type: 'lava', x: -6, z: 4, radius: 3.6 },
      { type: 'fire', x: 5, z: 16, radius: 3.2 }
    ],
    rooms: [
      { name: 'Aschenpforte', mobs: [{ type: 'hell_imp', count: 3 }, { type: 'ash_wraith', count: 1 }] },
      { name: 'Schlackenpfad', mobs: [{ type: 'infernal_brute', count: 2 }, { type: 'hell_imp', count: 2 }] },
      { name: 'Geistersturz', mobs: [{ type: 'ash_wraith', count: 3 }] },
      { name: 'Heroldshalle', mobs: [{ type: 'abyss_herald', count: 1 }, { type: 'infernal_brute', count: 1 }] }
    ],
    bossLoot: [
      { slot: 'chest', rarity: 'legendary', name: 'Brustplatte des Schlunds' },
      { slot: 'ring', rarity: 'legendary', name: 'Siegel des Abgrunds' },
      { slot: 'weapon', rarity: 'mythic', name: 'Kael\'thars Schlundklinge' }
    ],
    rewards: { xp: 4600, gold: 780 }
  }
};

export const DUNGEON_ORDER = ['katakomben', 'festung', 'minen', 'kloster', 'hoellenschlund'];

export function dungeonOf(id) {
  return DUNGEONS[id] || null;
}

/** Kompakte Übersicht für die Client-Auswahl. */
export function dungeonListEntry(d) {
  const boss = BOSS_TEMPLATES[d.bossKey];
  return {
    id: d.id,
    name: d.name,
    shortName: d.shortName,
    minLevel: d.minLevel,
    recommendedLevel: d.recommendedLevel,
    groupSizes: d.groupSizes,
    atmosphere: d.atmosphere,
    rooms: d.rooms.length,
    totalMobs: d.rooms.reduce((n, r) => n + r.mobs.reduce((m, mob) => m + mob.count, 0), 0),
    boss: { name: boss.name, title: boss.title, patterns: boss.patterns.length, mechanics: boss.mechanics },
    rewards: d.rewards,
    bossLoot: d.bossLoot
  };
}
