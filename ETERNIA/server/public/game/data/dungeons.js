/**
 * ETERNIA · game/data/dungeons.js
 *
 * Verliese und Raids — gespiegelt aus `server/src/dungeons/`.
 * Enthalten sind: Raumaufbau, Gegner, Bosse mit ihren Mustern, Fallen,
 * Schwierigkeitsgrade und versprochene Abschlussbelohnungen.
 *
 * Der Client nutzt das für:
 *   - die Verliesauswahl (welches Verlies, welche Größe, welche Stufe)
 *   - die Gruppenanzeige („4 Räume, Boss Mortis, Muster: Knochensturm")
 *   - Werkzeugtips zu Fallen und Bossmustern
 *
 * Wellen, Schaden und Beute rechnet ausschließlich der Server
 * (`server/src/dungeons/instances.js`). Hier stehen nur Ankündigungen —
 * dieselben Texte, die der Server in `dungeon_state` mitschickt.
 */

/* =========================================================
   Schwierigkeitsgrade
   ========================================================= */

export const DIFFICULTIES = {
  normal: { id: 'normal', name: 'Normal', order: 0, hpMult: 1.0, dmgMult: 1.0, xpMult: 1.0, goldMult: 1.0, lootMult: 1.0, extraMechanics: 0, enrageSpeed: 1.0, minLevel: 1, color: '#4ade80', rewardItemCount: 1, description: 'Zum Kennenlernen der Mechaniken. Fehler werden verziehen.' },
  schwer: { id: 'schwer', name: 'Schwer', order: 1, hpMult: 1.55, dmgMult: 1.4, xpMult: 1.5, goldMult: 1.6, lootMult: 1.8, extraMechanics: 1, enrageSpeed: 0.9, minLevel: 10, color: '#60a5fa', rewardItemCount: 2, description: 'Mehr Leben, mehr Schaden, ein zusätzliches Bossmuster.' },
  albtraum: { id: 'albtraum', name: 'Albtraum', order: 2, hpMult: 2.4, dmgMult: 1.95, xpMult: 2.4, goldMult: 2.6, lootMult: 3.4, extraMechanics: 2, enrageSpeed: 0.78, minLevel: 25, color: '#c084fc', rewardItemCount: 3, description: 'Bosse enragieren früher, Adds sind zäher. Für eingespielte Gruppen.' },
  hoelle: { id: 'hoelle', name: 'Hölle', order: 3, hpMult: 3.8, dmgMult: 2.8, xpMult: 3.8, goldMult: 4.0, lootMult: 6.0, extraMechanics: 3, enrageSpeed: 0.62, minLevel: 45, color: '#f87171', rewardItemCount: 4, description: 'Alle Mechaniken, schnellster Enrage, beste Beute. Nur mit Gruppe.' }
};

export const DIFFICULTY_ORDER = ['normal', 'schwer', 'albtraum', 'hoelle'];

/* =========================================================
   Gegner der Verliese
   ========================================================= */

export const DUNGEON_MOBS = {
  /* Katakomben */
  crypt_rat: { id: 'crypt_rat', name: 'Gruftratte', role: 'melee', hp: 60, dmg: 8, speed: 3.0, range: 1.5, xp: 12, ilvl: 2 },
  bone_servant: { id: 'bone_servant', name: 'Knochendiener', role: 'melee', hp: 110, dmg: 13, speed: 2.0, range: 1.8, xp: 22, ilvl: 3 },
  crypt_archer: { id: 'crypt_archer', name: 'Gruftschütze', role: 'ranged', hp: 85, dmg: 11, speed: 1.8, range: 10, xp: 24, ilvl: 3 },
  grave_warden: { id: 'grave_warden', name: 'Grabwächter', role: 'elite', hp: 420, dmg: 19, speed: 2.1, range: 2.2, xp: 90, ilvl: 5 },

  /* Festung */
  blood_soldier: { id: 'blood_soldier', name: 'Blutsoldat', role: 'melee', hp: 150, dmg: 17, speed: 2.2, range: 1.9, xp: 30, ilvl: 5 },
  blood_caster: { id: 'blood_caster', name: 'Blutmagier', role: 'ranged', hp: 120, dmg: 20, speed: 1.6, range: 11, xp: 34, ilvl: 6 },
  blood_hound: { id: 'blood_hound', name: 'Bluthund', role: 'charger', hp: 100, dmg: 15, speed: 4.0, range: 1.6, xp: 26, ilvl: 5 },
  fortress_champion: { id: 'fortress_champion', name: 'Festungschampion', role: 'elite', hp: 620, dmg: 25, speed: 2.0, range: 2.3, xp: 130, ilvl: 8 },

  /* Minen */
  mine_ghoul: { id: 'mine_ghoul', name: 'Mienengreif', role: 'melee', hp: 180, dmg: 19, speed: 2.1, range: 1.9, xp: 34, ilvl: 7 },
  mine_bomber: { id: 'mine_bomber', name: 'Sprengzwerg', role: 'bomber', hp: 90, dmg: 34, speed: 1.4, range: 12, xp: 30, ilvl: 7 },
  steam_sentry: { id: 'steam_sentry', name: 'Dampfwächter', role: 'ranged', hp: 210, dmg: 21, speed: 1.1, range: 12, xp: 38, ilvl: 8 },
  mine_overseer: { id: 'mine_overseer', name: 'Minenaufseher', role: 'elite', hp: 760, dmg: 28, speed: 1.9, range: 2.4, xp: 165, ilvl: 10 },

  /* Kloster */
  shadow_monk: { id: 'shadow_monk', name: 'Schattenmönch', role: 'melee', hp: 230, dmg: 24, speed: 2.6, range: 2.0, xp: 44, ilvl: 10 },
  shadow_priest: { id: 'shadow_priest', name: 'Schattenpriester', role: 'healer', hp: 190, dmg: 16, speed: 1.7, range: 11, xp: 48, ilvl: 11 },
  void_blade: { id: 'void_blade', name: 'Leerenklinge', role: 'charger', hp: 170, dmg: 27, speed: 4.2, range: 1.7, xp: 42, ilvl: 10 },
  monastery_abbot: { id: 'monastery_abbot', name: 'Abt der Stille', role: 'elite', hp: 900, dmg: 32, speed: 1.8, range: 2.5, xp: 200, ilvl: 12 },

  /* Höllenschlund */
  hell_imp: { id: 'hell_imp', name: 'Höllenbold', role: 'ranged', hp: 240, dmg: 28, speed: 2.8, range: 10, xp: 55, ilvl: 14 },
  infernal_brute: { id: 'infernal_brute', name: 'Infernaler Riese', role: 'melee', hp: 520, dmg: 40, speed: 1.7, range: 2.4, xp: 78, ilvl: 15 },
  ash_wraith: { id: 'ash_wraith', name: 'Aschegeist', role: 'charger', hp: 300, dmg: 34, speed: 4.4, range: 1.8, xp: 70, ilvl: 15 },
  abyss_herald: { id: 'abyss_herald', name: 'Herold des Abgrunds', role: 'elite', hp: 1300, dmg: 46, speed: 2.0, range: 2.6, xp: 300, ilvl: 18 }
};

/** Rollen der Verliesgegner für die Anzeige. */
export const MOB_ROLE_NAMES = {
  melee: 'Nahkämpfer',
  ranged: 'Fernkämpfer',
  healer: 'Heiler',
  charger: 'Stürmer',
  bomber: 'Sprenger',
  elite: 'Elite'
};

/* =========================================================
   Bosse und ihre Muster
   ========================================================= */

export const BOSS_PATTERNS = {
  cleave: { id: 'cleave', name: 'Zerfleischen', cooldown: 6.5, telegraph: 0.65, radius: 6, arc: 2.5132741228718345, describe: 'Kegelförmiger Hieb vor dem Boss.' },
  boneStorm: { id: 'boneStorm', name: 'Knochensturm', cooldown: 16, telegraph: 1.2, radius: 11, describe: 'Zieht alle Spieler zum Boss und schlägt zu.' },
  summonAdds: { id: 'summonAdds', name: 'Beschwörung', cooldown: 14, telegraph: 0.9, describe: 'Beschwört Diener, die den Boss unterstützen.' },
  charge: { id: 'charge', name: 'Sturmangriff', cooldown: 11, telegraph: 1.0, describe: 'Rennt auf den entferntesten Spieler zu und trifft alles auf dem Weg.' },
  bloodPool: { id: 'bloodPool', name: 'Blutlache', cooldown: 13, telegraph: 0.8, describe: 'Erzeugt Blutlachen unter Spielern; darin steht es sich schlecht.' },
  slam: { id: 'slam', name: 'Schmiedehammer', cooldown: 9, telegraph: 1.1, radius: 5.5, describe: 'Betäubt alle Spieler in Nahkampfreichweite.' },
  lavaBombs: { id: 'lavaBombs', name: 'Lavabomben', cooldown: 12, telegraph: 0.6, describe: 'Bomben landen mit Vorwarnung dort, wo Spieler stehen.' },
  shadowVolley: { id: 'shadowVolley', name: 'Schattensalve', cooldown: 10, telegraph: 1.0, describe: 'Magischer Flächenschaden auf alle Spieler.' },
  silenceField: { id: 'silenceField', name: 'Schweigefeld', cooldown: 18, telegraph: 1.3, describe: 'Ein Feld, in dem keine Fähigkeiten gewirkt werden können.' },
  enrage: { id: 'enrage', name: 'Wut', cooldown: 999, telegraph: 0, describe: 'Unterhalb der Lebensschwelle: mehr Schaden, schnellere Angriffe.' }
};

export const BOSSES = {
  katakomben: {
    id: 'katakomben',
    name: 'Mortis, Hüter der Gebeine',
    title: 'Endboss der Verfluchten Katakomben',
    hp: 4200, dmg: 30, ilvl: 8, xp: 1400, gold: [220, 360],
    patterns: ['cleave', 'boneStorm', 'summonAdds', 'enrage'],
    adds: ['bone_servant', 'crypt_rat'],
    addCount: 2,
    summonInterval: 14,
    mechanics: ['Knochensturm zieht alle Spieler in die Mitte', 'Adds heilen den Boss, wenn sie ihn erreichen'],
    atmosphere: 'Tropfendes Gestein, modrige Luft, tausende Knochennischen.'
  },
  festung: {
    id: 'festung',
    name: 'Vaskar der Blutmarschall',
    title: 'Endboss der Blutroten Festung',
    hp: 5600, dmg: 38, ilvl: 12, xp: 1900, gold: [280, 460],
    patterns: ['charge', 'bloodPool', 'summonAdds', 'enrage'],
    adds: ['blood_hound', 'blood_soldier'],
    addCount: 3,
    summonInterval: 12,
    mechanics: ['Blutpfützen heilen Vaskar, solange Spieler darin stehen', 'Ansturm trifft nur, wer sich nicht bewegt'],
    atmosphere: 'Rote Banner, Blutrinnen im Boden, ferne Kriegstrommeln.'
  },
  minen: {
    id: 'minen',
    name: 'Durak, der Schmiedekönig',
    title: 'Endboss der Vergessenen Zwergenminen',
    hp: 7000, dmg: 44, ilvl: 16, xp: 2400, gold: [320, 520],
    patterns: ['slam', 'lavaBombs', 'summonAdds', 'enrage'],
    adds: ['mine_bomber', 'steam_sentry'],
    addCount: 2,
    summonInterval: 15,
    mechanics: ['Lavabomben landen mit 1,5 s Vorwarnung', 'Schmiedehammer betäubt alle in Nahkampfreichweite'],
    atmosphere: 'Glühende Schmelze, Dampfschwaden, dröhnende Hämmer.'
  },
  kloster: {
    id: 'kloster',
    name: 'Mutter Vela, die Stille',
    title: 'Endboss des Schattenklosters',
    hp: 8400, dmg: 50, ilvl: 20, xp: 3000, gold: [360, 600],
    patterns: ['shadowVolley', 'silenceField', 'summonAdds', 'enrage'],
    adds: ['shadow_priest', 'void_blade'],
    addCount: 3,
    summonInterval: 13,
    mechanics: ['Schweigefeld verhindert Fähigkeiten im Umkreis', 'Priester-Adds heilen den Boss aktiv'],
    atmosphere: 'Kalte Steinflure, flackernde Kerzen, kein Echo.'
  },
  hoellenschlund: {
    id: 'hoellenschlund',
    name: "Kael'thar, der Schlund",
    title: 'Endboss des Höllenschlunds',
    hp: 11000, dmg: 62, ilvl: 26, xp: 4200, gold: [480, 800],
    patterns: ['cleave', 'charge', 'lavaBombs', 'shadowVolley', 'summonAdds', 'enrage'],
    adds: ['hell_imp', 'infernal_brute', 'ash_wraith'],
    addCount: 4,
    summonInterval: 11,
    mechanics: ['Vier kombinierte Muster', 'Enrage ab 25 % Leben', 'Adds explodieren beim Tod'],
    atmosphere: 'Rauch, Hitze, ein roter Schlund im Boden, der niemals stillsteht.'
  }
};

/* =========================================================
   Fallen
   ========================================================= */

export const TRAP_TYPES = {
  spike: { id: 'spike', name: 'Stachelgrube', dmgPct: 0.18, radius: 2.6, tick: 0, color: '#a3a3a3' },
  fire: { id: 'fire', name: 'Feuerzunge', dmgPct: 0.22, radius: 3.0, tick: 0.6, color: '#f97316' },
  poison: { id: 'poison', name: 'Giftnebel', dmgPct: 0.09, radius: 3.4, tick: 0.6, color: '#84cc16' },
  gas: { id: 'gas', name: 'Grubengas', dmgPct: 0.26, radius: 4.0, tick: 0, color: '#facc15' },
  void: { id: 'void', name: 'Leerenriss', dmgPct: 0.15, radius: 2.8, tick: 0.6, color: '#a855f7' },
  lava: { id: 'lava', name: 'Lavastrom', dmgPct: 0.3, radius: 3.6, tick: 0.6, color: '#ef4444' }
};

/* =========================================================
   Verliese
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
    bossLoot: [
      { slot: 'helm', rarity: 'epic', name: 'Helm der Gebeine' },
      { slot: 'chest', rarity: 'epic', name: 'Rüstung des Ossuariums' },
      { slot: 'weapon', rarity: 'legendary', name: "Mortis' Knochensense" }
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
      { slot: 'weapon', rarity: 'mythic', name: "Kael'thars Schlundklinge" }
    ],
    rewards: { xp: 4600, gold: 780 }
  }
};

export const DUNGEON_ORDER = ['katakomben', 'festung', 'minen', 'kloster', 'hoellenschlund'];

/* =========================================================
   Raids
   ========================================================= */

export const RAIDS = {
  drachenhort: {
    id: 'drachenhort',
    name: 'Drachenhort',
    shortName: 'Hort',
    minLevel: 50,
    recommendedLevel: 55,
    groupSizes: [10, 20],
    kind: 'raid',
    atmosphere: 'Ein Hort aus Gold und Knochen; der Drache atmet im Dunkeln.',
    entrance: { x: 0, z: -40 },
    exit: { x: 0, z: 40 },
    bossArena: { x: 0, z: 6, radius: 20 },
    traps: [
      { type: 'fire', x: -10, z: -24, radius: 4.0 },
      { type: 'lava', x: 9, z: -12, radius: 4.0 },
      { type: 'fire', x: 0, z: 20, radius: 4.4 }
    ],
    rooms: [
      { name: 'Knochenvorhof', mobs: [{ type: 'hell_imp', count: 4 }, { type: 'infernal_brute', count: 2 }] },
      { name: 'Goldhalle', mobs: [{ type: 'ash_wraith', count: 4 }] },
      { name: 'Brutkammer', mobs: [{ type: 'infernal_brute', count: 3 }] },
      { name: 'Hort des Drachen', mobs: [{ type: 'abyss_herald', count: 2 }] }
    ],
    bossLoot: [
      { slot: 'weapon', rarity: 'legendary', name: 'Drachenzahnklinge' },
      { slot: 'cloak', rarity: 'legendary', name: 'Schuppenumhang' }
    ],
    rewards: { xp: 8000, gold: 1500 }
  },
  schattenriss: {
    id: 'schattenriss',
    name: 'Schattenriss',
    shortName: 'Riss',
    minLevel: 60,
    recommendedLevel: 65,
    groupSizes: [10, 20],
    kind: 'raid',
    atmosphere: 'Ein Riss zwischen den Welten: schwarze Splitter, flüsternde Namen.',
    entrance: { x: 0, z: -40 },
    exit: { x: 0, z: 40 },
    bossArena: { x: 0, z: 6, radius: 22 },
    traps: [
      { type: 'void', x: -12, z: -26, radius: 4.0 },
      { type: 'void', x: 11, z: -8, radius: 4.0 },
      { type: 'void', x: 0, z: 22, radius: 4.4 }
    ],
    rooms: [
      { name: 'Scherbenrand', mobs: [{ type: 'void_blade', count: 4 }] },
      { name: 'Flüsterhalle', mobs: [{ type: 'shadow_priest', count: 3 }, { type: 'shadow_monk', count: 2 }] },
      { name: 'Leerensturz', mobs: [{ type: 'abyss_herald', count: 2 }, { type: 'ash_wraith', count: 2 }] },
      { name: 'Thron des Risses', mobs: [{ type: 'monastery_abbot', count: 2 }] }
    ],
    bossLoot: [
      { slot: 'amulet', rarity: 'mythic', name: 'Splitter der Leere' },
      { slot: 'helm', rarity: 'legendary', name: 'Krone des Schattenkönigs' }
    ],
    rewards: { xp: 14000, gold: 2600 }
  }
};

export const RAID_ORDER = ['drachenhort', 'schattenriss'];

/* =========================================================
   Hilfsfunktionen
   ========================================================= */

export function dungeonOf(id) {
  return DUNGEONS[id] || null;
}

export function raidOf(id) {
  return RAIDS[id] || null;
}

export function contentOf(id) {
  return DUNGEONS[id] || RAIDS[id] || null;
}

export function isRaid(id) {
  return !!RAIDS[id];
}

export function bossOf(id) {
  return BOSSES[id] || null;
}

export function difficultyOf(id) {
  return DIFFICULTIES[id] || DIFFICULTIES.normal;
}

/** Gesamtzahl der Gegner in einem Verlies (ohne Boss). */
export function mobCount(dungeon) {
  if (!dungeon) return 0;
  return (dungeon.rooms || []).reduce((n, room) =>
    n + (room.mobs || []).reduce((m, mob) => m + (mob.count || 0), 0), 0);
}

/** Lesbare Zusammenfassung für die Auswahlkarte. */
export function dungeonSummary(id) {
  const d = contentOf(id);
  if (!d) return null;
  const boss = bossOf(id);
  return {
    id,
    name: d.name,
    shortName: d.shortName,
    raid: isRaid(id),
    minLevel: d.minLevel,
    recommendedLevel: d.recommendedLevel,
    groupSizes: d.groupSizes.slice(),
    rooms: (d.rooms || []).length,
    mobs: mobCount(d),
    boss: boss ? { id: boss.id, name: boss.name, mechanics: boss.mechanics.slice(), patterns: boss.patterns.slice() } : null,
    rewards: { ...d.rewards },
    loot: (d.bossLoot || []).map(l => ({ ...l }))
  };
}

/** Auswahlliste für das Verliesfenster (Verliese zuerst, dann Raids). */
export function allContent() {
  return [...DUNGEON_ORDER.map(id => dungeonSummary(id)), ...RAID_ORDER.map(id => dungeonSummary(id))];
}

/** Ist die Stufe hoch genug? */
export function levelAllowed(id, level) {
  const d = contentOf(id);
  return !!d && level >= d.minLevel;
}

/** Welche Schwierigkeiten sind ab dieser Stufe offen? */
export function difficultiesFor(level) {
  return DIFFICULTY_ORDER.filter(id => level >= DIFFICULTIES[id].minLevel);
}

/**
 * Belohnungsvorschau: „1.500 EP, 280 Gold, 2 Gegenstände" — skaliert mit der
 * Schwierigkeit wie auf dem Server (`scaling.js#completionReward`).
 */
export function rewardPreview(id, difficultyId = 'normal', groupSize = 1) {
  const d = contentOf(id);
  if (!d) return null;
  const diff = difficultyOf(difficultyId);
  const xp = Math.round(d.rewards.xp * diff.xpMult);
  const gold = Math.round(d.rewards.gold * diff.goldMult);
  const items = diff.rewardItemCount;
  return {
    xp, gold, items,
    text: `${xp.toLocaleString('de-DE')} EP · ${gold.toLocaleString('de-DE')} Gold · ${items} ${items === 1 ? 'Gegenstand' : 'Gegenstände'}`,
    effectiveDiff: diff.id,
    groupSize: Math.max(1, groupSize)
  };
}

/** Werkzeugtip für eine Falle. */
export function trapTooltip(type) {
  const t = TRAP_TYPES[type];
  if (!t) return '';
  const pct = Math.round(t.dmgPct * 100);
  return `${t.name}\n${pct} % Leben pro Treffer${t.tick > 0 ? ` · alle ${t.tick} s` : ' · einmalig'}`;
}

/** Werkzeugtip für ein Bossmuster. */
export function patternTooltip(patternId) {
  const p = BOSS_PATTERNS[patternId];
  if (!p) return '';
  const parts = [p.name];
  if (p.telegraph > 0) parts.push(`${p.telegraph.toFixed(1)} s Vorwarnung`);
  if (p.cooldown < 100) parts.push(`${p.cooldown} s Abklingzeit`);
  return `${parts.join(' · ')}\n${p.describe}`;
}
