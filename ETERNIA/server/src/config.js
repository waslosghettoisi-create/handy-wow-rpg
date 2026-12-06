/**
 * ETERNIA – Server-Kern, Teil 1: Konfiguration, Rechenformeln, Item- und Loot-Erzeugung.
 *
 * WICHTIG: Diese Datei ist absichtlich frei von Netzwerk- und Zustandscode.
 * Alle Formeln hier sind 1:1 aus dem Web-Prototyp übernommen (Herkunft im Kommentar),
 * damit Server und Client (Unity) mit identischen Zahlen rechnen.
 */

export const TICK_RATE = 10;               // Server-Ticks pro Sekunde
export const TICK_MS = 1000 / TICK_RATE;
export const MAX_LEVEL = 100;
export const WORLD_HALF = 66;              // Weltgrenze (Prototyp: clamp ±66)
export const PLAYER_SPEED = 5.4;           // Prototyp: 5.4 * speed-Mod
export const TOLERANCE = 1.25;             // erlaubte Schrittweite pro Tick
export const ATTACK_RANGE = 2.8;           // Prototyp: range 2.8 (Magier 3.2)
export const ATTACK_ARC = Math.PI * 0.75;  // Prototyp: 135°-Kegel
export const MANA_REGEN = 4.5;             // Prototyp: 4.5/s
export const HP_REGEN = 3.0;               // Prototyp: 3/s außerhalb des Kampfes
export const INVENTORY_SIZE = 14;          // Prototyp: max 14 Item-Beutel
export const AGGRO_RADIUS = 13;
export const LEASH_RADIUS = 26;

/* ---------- Formeln (geteilt mit Unity: Assets/Scripts/Combat/CombatFormulas.cs) ---------- */

/** Prototyp: xpNeeded = floor(55 * level^1.52) */
export function xpNeeded(level) {
  return Math.floor(55 * Math.pow(level, 1.52));
}

/**
 * Level-Aufstieg mit EINEM Neulauf.
 * Bug in der ersten Fassung: Bei sehr großen XP-Mengen (z. B. 10.000 Level-Ups auf einmal)
 * konnte `need` größer bleiben als `xp`, während `xp` bereits geleert war -> Endlosschleife
 * bzw. vorzeitiger Abbruch bei Level 56. Jetzt: aufsummieren, dann Level bestimmen.
 */
export function applyXp(level, xp, amount, maxLevel = 100) {
  const totalBase = levelXpFloor(level) + xp + amount;
  let newLevel = level;
  let guard = 0;
  while (newLevel < maxLevel && guard++ < 10000) {
    const need = levelXpFloor(newLevel + 1);
    if (totalBase >= need) newLevel++;
    else break;
  }
  if (newLevel >= maxLevel) return { level: maxLevel, xp: 0, leveled: newLevel !== level };
  return { level: newLevel, xp: totalBase - levelXpFloor(newLevel), leveled: newLevel !== level };
}

/** Summierte XP-Schwelle bis einschließlich `level` (Level 1 = 0) */
export function levelXpFloor(level) {
  let sum = 0;
  for (let l = 1; l < level; l++) sum += xpNeeded(l);
  return sum;
}

/** Prototyp: Rüstung reduziert um arm/(arm+90) */
export function armorReduction(armor) {
  return armor / (armor + 90);
}

/** Prototyp: Krit multipliziert Schaden mit 1.9 */
export const CRIT_MULTIPLIER = 1.9;

/** Prototyp: Streuung ±12 % pro Treffer */
export function rollDamage(base, crit, buffMult = 1, rng = Math.random) {
  let dmg = base * (1 + (rng() * 0.24 - 0.12));
  if (crit) dmg *= CRIT_MULTIPLIER;
  dmg *= buffMult;
  return Math.max(1, Math.round(dmg));
}

/** Prototyp: hurtPlayer wendet Rüstungsformel an */
export function mitigate(rawDamage, armor) {
  return Math.max(1, Math.round(rawDamage * (1 - armorReduction(armor))));
}

/** Prototyp: computeStats() – Klassenbasis + Levelwachstum + Ausrüstung */
export function computeStats(classDef, level, equip = {}) {
  const lv = level - 1;
  const st = {
    dmg: classDef.baseDmg + lv * 2.3,
    hp: classDef.baseHp + lv * 17,
    mp: classDef.baseMp + lv * 7,
    arm: classDef.baseArmor + lv * 1.3,
    crit: classDef.baseCrit,
    speed: classDef.baseSpeed || 1
  };
  for (const slot of ['weapon', 'armor', 'amulet']) {
    const it = equip[slot];
    if (!it) continue;
    st.dmg += it.dmg || 0;
    st.hp += it.hp || 0;
    st.arm += it.arm || 0;
    st.mp += it.mp || 0;
    st.crit += it.crit || 0;
  }
  st.hp = Math.round(st.hp);
  st.mp = Math.round(st.mp);
  st.arm = Math.round(st.arm);
  st.dmg = Math.round(st.dmg * 10) / 10;
  st.crit = Math.min(0.75, Math.round(st.crit * 1000) / 1000);
  return st;
}

/* ---------- Klassen (8 laut Briefing; 3 aus dem Prototyp übernommen) ---------- */

export const CLASSES = {
  warrior: {
    id: 'warrior', name: 'Krieger', role: 'Tank', icon: '🛡',
    baseHp: 160, baseMp: 40, baseDmg: 15, baseArmor: 6, baseCrit: 0.06, baseSpeed: 1.0,
    skills: [
      { id: 'whirlwind', name: 'Wirbelwind', icon: '🌪', cost: 12, cd: 4.5 },
      { id: 'shieldbash', name: 'Schildstoß', icon: '💥', cost: 16, cd: 7 },
      { id: 'warcry', name: 'Kriegsschrei', icon: '🔥', cost: 20, cd: 16 },
      { id: 'charge', name: 'Sturmangriff', icon: '✨', cost: 10, cd: 12 },
      { id: 'rend', name: 'Zerfleischen', icon: '✨', cost: 18, cd: 9 },
      { id: 'slam', name: 'Zerschmettern', icon: '✨', cost: 22, cd: 6 }
    ]
  },
  mage: {
    id: 'mage', name: 'Magier', role: 'DPS', icon: '🔮',
    baseHp: 110, baseMp: 110, baseDmg: 12, baseArmor: 2, baseCrit: 0.09, baseSpeed: 1.0,
    attackRange: 3.2,
    skills: [
      { id: 'fireball', name: 'Feuerball', icon: '🔥', cost: 14, cd: 2.2 },
      { id: 'frostnova', name: 'Frostnova', icon: '❄', cost: 22, cd: 6.5 },
      { id: 'blink', name: 'Blinzeln', icon: '💨', cost: 12, cd: 6 },
      { id: 'frostbolt', name: 'Frostblitz', icon: '✨', cost: 12, cd: 2.5 },
      { id: 'arcaneintellect', name: 'Arkane Intelligenz', icon: '✨', cost: 0, cd: 30 },
      { id: 'pyroblast', name: 'Pyroschlag', icon: '✨', cost: 34, cd: 12 }
    ]
  },
  rogue: {
    id: 'rogue', name: 'Schurke', role: 'DPS', icon: '🗡',
    baseHp: 125, baseMp: 60, baseDmg: 13, baseArmor: 3, baseCrit: 0.2, baseSpeed: 1.12,
    skills: [
      { id: 'knives', name: 'Wurfmesser', icon: '🔪', cost: 12, cd: 3 },
      { id: 'shadowstep', name: 'Schattenschritt', icon: '🌑', cost: 15, cd: 6 },
      { id: 'poison', name: 'Giftklinge', icon: '☠', cost: 18, cd: 12 },
      { id: 'sinisterstrike', name: 'Finsterer Stoß', icon: '✨', cost: 10, cd: 2 },
      { id: 'evasion', name: 'Entrinnen', icon: '✨', cost: 16, cd: 15 },
      { id: 'eviscerate', name: 'Ausweiden', icon: '✨', cost: 24, cd: 5 }
    ]
  },
  /* --- Neu in Zyklus 4: die fehlenden fünf Klassen des Briefings --- */

  paladin: {
    id: 'paladin', name: 'Paladin', role: 'Tank', icon: '⚜',
    baseHp: 150, baseMp: 70, baseDmg: 13, baseArmor: 8, baseCrit: 0.05, baseSpeed: 1.0,
    skills: [
      { id: 'holystrike', name: 'Heiliger Stoß', icon: '✨', cost: 14, cd: 4 },
      { id: 'consecration', name: 'Weihe', icon: '🕯', cost: 22, cd: 8 },
      { id: 'layhands', name: 'Handauflegen', icon: '🙌', cost: 30, cd: 20 },
      { id: 'hammerofwrath', name: 'Zornhammer', icon: '✨', cost: 18, cd: 6 },
      { id: 'divineshield', name: 'Göttlicher Schild', icon: '✨', cost: 26, cd: 18 },
      { id: 'flashoflight', name: 'Lichtblitz', icon: '✨', cost: 12, cd: 2.5 }
    ]
  },
  priest: {
    id: 'priest', name: 'Priester', role: 'Heiler', icon: '🕊',
    baseHp: 100, baseMp: 140, baseDmg: 10, baseArmor: 3, baseCrit: 0.07, baseSpeed: 1.0,
    attackRange: 3.4,
    skills: [
      { id: 'mend', name: 'Wundheilung', icon: '💚', cost: 18, cd: 3.5 },
      { id: 'renew', name: 'Erneuerung', icon: '🌿', cost: 26, cd: 9 },
      { id: 'smite', name: 'Heilige Züchtigung', icon: '⚡', cost: 16, cd: 5 },
      { id: 'shield', name: 'Machtwort: Schild', icon: '✨', cost: 24, cd: 12 },
      { id: 'dispel', name: 'Bannen', icon: '✨', cost: 14, cd: 8 },
      { id: 'holyfire', name: 'Heiliges Feuer', icon: '✨', cost: 22, cd: 7 }
    ]
  },
  druid: {
    id: 'druid', name: 'Druide', role: 'Heiler', icon: '🍃',
    baseHp: 120, baseMp: 120, baseDmg: 11, baseArmor: 5, baseCrit: 0.07, baseSpeed: 1.04,
    skills: [
      { id: 'rejuvenation', name: 'Verjüngung', icon: '☘', cost: 20, cd: 6 },
      { id: 'moonfire', name: 'Mondfeuer', icon: '🌙', cost: 15, cd: 4 },
      { id: 'barkskin', name: 'Borkenhaut', icon: '🪵', cost: 24, cd: 14 },
      { id: 'wrath', name: 'Zorn', icon: '✨', cost: 14, cd: 3 },
      { id: 'shred', name: 'Zerfetzen', icon: '✨', cost: 16, cd: 4 },
      { id: 'regrowth', name: 'Nachwachsen', icon: '✨', cost: 26, cd: 10 }
    ]
  },
  hunter: {
    id: 'hunter', name: 'Jäger', role: 'DPS', icon: '🏹',
    baseHp: 115, baseMp: 80, baseDmg: 14, baseArmor: 4, baseCrit: 0.14, baseSpeed: 1.06,
    attackRange: 9.0,
    skills: [
      { id: 'aimedshot', name: 'Gezielter Schuss', icon: '🎯', cost: 18, cd: 3.2 },
      { id: 'multishot', name: 'Mehrfachschuss', icon: '🎆', cost: 24, cd: 7 },
      { id: 'trapsnare', name: 'Falle', icon: '🪤', cost: 20, cd: 10 },
      { id: 'serpentsting', name: 'Schlangenbiss', icon: '✨', cost: 14, cd: 5 },
      { id: 'aspectcheetah', name: 'Aspekt des Geparden', icon: '✨', cost: 12, cd: 20 },
      { id: 'killcommand', name: 'Todeskommando', icon: '✨', cost: 22, cd: 8 }
    ]
  },
  warlock: {
    id: 'warlock', name: 'Hexenmeister', role: 'DPS', icon: '💀',
    baseHp: 105, baseMp: 130, baseDmg: 12, baseArmor: 3, baseCrit: 0.08, baseSpeed: 1.0,
    attackRange: 3.4,
    skills: [
      { id: 'shadowbolt', name: 'Schattenblitz', icon: '🌑', cost: 16, cd: 2.6 },
      { id: 'corruption', name: 'Verderbnis', icon: '☠', cost: 22, cd: 8 },
      { id: 'lifeDrain', name: 'Lebensentzug', icon: '🩸', cost: 20, cd: 9 },
      { id: 'fear', name: 'Furcht', icon: '✨', cost: 18, cd: 14 },
      { id: 'immolate', name: 'Feuerbrand', icon: '✨', cost: 20, cd: 6 },
      { id: 'soulharvest', name: 'Seelenernte', icon: '✨', cost: 0, cd: 25 }
    ]
  }
};

/* ---------- Gegner ---------- */

/** Rollen der Klassen (Tank / Heiler / DPS) — Grundlage für Gruppensuche und Matchmaking. */
export const CLASS_ROLES = {
  warrior: 'tank', paladin: 'tank',
  priest: 'healer', druid: 'healer',
  mage: 'dps', warlock: 'dps', rogue: 'dps', hunter: 'dps'
};

export const ENEMIES = {
  wolf: {
    id: 'wolf', name: 'Moorwolf', hp: 34, dmg: 7, speed: 3.3, range: 1.5, atkCd: 1.5,
    aggro: AGGRO_RADIUS, xp: 16, gold: [1, 4], dropChance: 0.22, ilvl: 1
  },
  skeleton: {
    id: 'skeleton', name: 'Skelettkrieger', hp: 62, dmg: 11, speed: 1.9, range: 1.8, atkCd: 2.0,
    aggro: AGGRO_RADIUS, xp: 28, gold: [2, 6], dropChance: 0.3, ilvl: 2
  },
  shaman: {
    id: 'shaman', name: 'Knochenpriester', hp: 54, dmg: 9, speed: 1.5, range: 9, atkCd: 2.4,
    aggro: 16, xp: 38, gold: [4, 9], dropChance: 0.38, ilvl: 3, ranged: true
  },
  necromancer: {
    id: 'necromancer', name: 'Malakar, der Nekromant', hp: 1100, dmg: 17, speed: 1.5, range: 12,
    atkCd: 2.2, aggro: 30, xp: 600, gold: [120, 200], dropChance: 1, ilvl: 8, ranged: true, boss: true
  }
};

/* ---------- Items ---------- */

export const RARITIES = [
  { id: 'common', name: 'Gewöhnlich', mult: 1.0, affixes: 0, weight: 52 },
  { id: 'uncommon', name: 'Ungewöhnlich', mult: 1.3, affixes: 1, weight: 28 },
  { id: 'rare', name: 'Selten', mult: 1.7, affixes: 2, weight: 13 },
  { id: 'epic', name: 'Episch', mult: 2.2, affixes: 3, weight: 6 },
  { id: 'legendary', name: 'Legendär', mult: 3.0, affixes: 4, weight: 1 },
  { id: 'mythic', name: 'Mythisch', mult: 3.8, affixes: 5, weight: 0.25 } // neu laut Briefing Kap. 14
];

const RARITY_BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));

const ITEM_NAMES = {
  weapon: { base: ['Klinge', 'Streitaxt', 'Runenstab', 'Dolch', 'Zepter', 'Sense'], suffix: ['der Asche', 'des Frosts', 'der Schatten', 'der Glut', 'des Waldes', 'des Verfalls', 'der Rache'] },
  armor: { base: ['Lederrüstung', 'Kettenhemd', 'Roben', 'Plattenpanzer', 'Mantel', 'Wams'], suffix: ['des Wanderers', 'der Ausdauer', 'der Dämmerung', 'des Bären', 'der Knochen', 'des Waldes'] },
  amulet: { base: ['Amulett', 'Talisman', 'Anhänger', 'Siegel', 'Fetisch', 'Kette'], suffix: ['der Flamme', 'des Wissens', 'der Stille', 'des Jägers', 'des Manas', 'der Seele'] }
};

const AFFIXES = [
  { k: 'dmg', label: 'Schaden', mult: 2.4 },
  { k: 'hp', label: 'Leben', mult: 9 },
  { k: 'arm', label: 'Rüstung', mult: 2.2 },
  { k: 'crit', label: 'Krit', mult: 0.02 },
  { k: 'mp', label: 'Mana', mult: 4 }
];

export function rollRarity(ilvl = 1, rng = Math.random) {
  const luck = ilvl; // höheres Itemlevel erhöht die Chance auf seltene Ware
  let total = 0;
  const weights = RARITIES.map(r => {
    let w = r.weight;
    if (r.id !== 'common') w *= 0.55 + luck * 0.35;
    if (r.id === 'legendary' || r.id === 'mythic') w *= 0.4 + luck * 0.5;
    total += w;
    return w;
  });
  let roll = rng() * total;
  for (let i = 0; i < RARITIES.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return RARITIES[i];
  }
  return RARITIES[0];
}

/**
 * Erzeugt einen Gegenstand. Wird ausschließlich serverseitig aufgerufen
 * (Anti-Cheat: Clients können keine Items generieren).
 */
export function makeItem(ilvl, opts = {}, rng = Math.random) {
  const slot = opts.slot || ['weapon', 'armor', 'amulet'][Math.floor(rng() * 3)];
  const rarity = opts.rarity ? (RARITY_BY_ID[opts.rarity] || opts.rarity) : rollRarity(ilvl, rng);
  const scale = rarity.mult * (1 + ilvl * 0.11);
  const item = {
    slot, rarity: rarity.id, rarityName: rarity.name, ilvl,
    dmg: 0, hp: 0, arm: 0, crit: 0, mp: 0
  };
  if (slot === 'weapon') item.dmg = Math.round((5 + ilvl * 1.7) * scale);
  if (slot === 'armor') item.arm = Math.round((4 + ilvl * 1.5) * scale);
  if (slot === 'amulet') item.mp = Math.round((6 + ilvl * 1.6) * scale);

  const pool = AFFIXES.filter(a => !(slot === 'weapon' && a.k === 'dmg'));
  const used = new Set();
  for (let i = 0; i < rarity.affixes; i++) {
    const available = pool.filter(a => !used.has(a.k));
    if (!available.length) break;
    const a = available[Math.floor(rng() * available.length)];
    used.add(a.k);
    let v = a.mult * (1 + ilvl * 0.22) * scale * (0.8 + rng() * 0.4);
    if (a.k === 'crit') v = Math.max(0.01, Math.round(v * 100) / 100);
    else v = Math.max(1, Math.round(v));
    item[a.k] = Math.round(((item[a.k] || 0) + v) * 100) / 100;
  }
  const nm = ITEM_NAMES[slot];
  item.name = `${nm.base[Math.floor(rng() * nm.base.length)]} ${nm.suffix[Math.floor(rng() * nm.suffix.length)]}`;
  item.score = itemScore(item);
  return item;
}

/** Prototyp: itemScore() – Vergleichswert für Auto-Equip */
export function itemScore(it) {
  if (!it) return 0;
  return (it.dmg || 0) * 2.2 + (it.arm || 0) * 1.4 + (it.hp || 0) * 0.45 + (it.mp || 0) * 0.35 + (it.crit || 0) * 70;
}

/* ---------- Quests ---------- */

export const QUESTS = {
  q1: { id: 'q1', title: 'Die Wölfe von Ashenmoor', goal: 6, killType: 'wolf', xp: 150, gold: 45, ilvl: 3 },
  q2: { id: 'q2', title: 'Knochenarbeit', goal: 5, killType: 'skeleton', xp: 260, gold: 80, ilvl: 5 },
  q3: { id: 'q3', title: 'Der Nekromant', goal: 1, killType: 'necromancer', xp: 900, gold: 400, ilvl: 10 }
};

/* ---------- Spawn-Punkte der Startzone „Ashenfall" ---------- */

export const SPAWNS = [
  ...[[13, 20], [20, 6], [-15, 18], [-19, -4], [6, 26], [-6, 30], [24, -10], [-26, 20], [16, -18], [-16, -24], [30, 22], [-30, 10]]
    .map(([x, z]) => ({ type: 'wolf', x, z })),
  ...[[-6, -18], [8, -24], [-14, -26], [3, -34], [-9, -36], [15, -30], [-20, -34], [22, -24], [-3, -46], [10, -44]]
    .map(([x, z]) => ({ type: 'skeleton', x, z })),
  ...[[-16, -42], [16, -42], [0, -54], [-22, -48], [22, -48]]
    .map(([x, z]) => ({ type: 'shaman', x, z }))
];

export const BOSS_SPAWN = { type: 'necromancer', x: 0, z: -48 };

export function randomInt(a, b, rng = Math.random) {
  return a + Math.floor(rng() * (b - a + 1));
}
