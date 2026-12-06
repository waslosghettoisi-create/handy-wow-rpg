import { socketsForSlot } from './sockets.js';

/**
 * ETERNIA · Item-Datenmodell (Server, verbindliche Quelle)
 * ========================================================
 * Regeln dieses Moduls:
 *  1. Gegenstände entstehen AUSSCHLIESSLICH hier — Clients können keine Items erzeugen.
 *  2. Jedes Item hat eine serverseitig erzeugte, eindeutige `itemId` (uuid).
 *  3. Die Werte werden aus `ilvl` + Seltenheit berechnet, nie aus Client-Daten übernommen.
 *  4. Stapelbare Gegenstände (Material/Verbrauch) werden über `defId` zusammengefasst.
 *
 * Herkunft der Grundformeln: Web-Prototyp (index.html) —
 * Schadens-/Rüstungsskalierung, Seltenheitsgewichte und Item-Score sind übernommen,
 * um Attribute (Stärke/Intelligenz/Beweglichkeit/Ausdauer) erweitert.
 */

import crypto from 'node:crypto';

/* =========================================================
   SLOTS
   ========================================================= */

export const SLOTS = ['weapon', 'helm', 'chest', 'gloves', 'legs', 'boots', 'ring', 'amulet'];

export const SLOT_META = {
  weapon: { label: 'Waffe', type: 'weapon', armorWeight: 0, damageWeight: 1.0, icon: 'sword' },
  helm: { label: 'Helm', type: 'armor', armorWeight: 0.55, damageWeight: 0, icon: 'helm' },
  chest: { label: 'Brust', type: 'armor', armorWeight: 1.0, damageWeight: 0, icon: 'chest' },
  gloves: { label: 'Handschuhe', type: 'armor', armorWeight: 0.4, damageWeight: 0, icon: 'gloves' },
  legs: { label: 'Beine', type: 'armor', armorWeight: 0.7, damageWeight: 0, icon: 'legs' },
  boots: { label: 'Schuhe', type: 'armor', armorWeight: 0.4, damageWeight: 0, icon: 'boots' },
  ring: { label: 'Ring', type: 'trinket', armorWeight: 0, damageWeight: 0.25, icon: 'ring' },
  amulet: { label: 'Amulett', type: 'trinket', armorWeight: 0, damageWeight: 0.3, icon: 'amulet' }
};

/* Legacy-Migration: der Prototyp kannte nur weapon/armor/amulet */
export const LEGACY_SLOT_MAP = { weapon: 'weapon', armor: 'chest', amulet: 'amulet' };

export function normalizeSlot(slot) {
  if (SLOTS.includes(slot)) return slot;
  return LEGACY_SLOT_MAP[slot] || null;
}

/* =========================================================
   SELTENHEITEN
   ========================================================= */

export const RARITIES = [
  { id: 'common', name: 'Gewöhnlich', mult: 1.0, affixes: 0, weight: 52, tier: 0 },
  { id: 'uncommon', name: 'Ungewöhnlich', mult: 1.3, affixes: 1, weight: 28, tier: 1 },
  { id: 'rare', name: 'Selten', mult: 1.7, affixes: 2, weight: 13, tier: 2 },
  { id: 'epic', name: 'Episch', mult: 2.2, affixes: 3, weight: 6, tier: 3 },
  { id: 'legendary', name: 'Legendär', mult: 3.0, affixes: 4, weight: 1, tier: 4 },
  { id: 'mythic', name: 'Mythisch', mult: 3.8, affixes: 5, weight: 0.25, tier: 5 }
];

export const RARITY_BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));

/* =========================================================
   ATTRIBUTE
   ========================================================= */

/** Primärattribut je Klasse — beeinflusst, wie stark ein Attribut auf Schaden wirkt. */
/**
 * Primärattribut je Klasse — bestimmt den 0,6-Bonus in deriveStats().
 * Seit Zyklus 4 für alle 8 Klassen gepflegt (vorher nur die 3 Prototyp-Klassen,
 * wodurch Paladin/Priester/Druide/Jäger/Hexenmeister den Bonus gar nicht bekamen).
 */
export const PRIMARY_ATTRIBUTE = {
  warrior: 'strength', paladin: 'strength',
  mage: 'intelligence', warlock: 'intelligence', priest: 'intelligence', druid: 'intelligence',
  rogue: 'agility', hunter: 'agility'
};

/**
 * Gewichtung der Attribute auf die abgeleiteten Werte.
 * Diese Zahlen sind die Brücke zu Unity (Assets/Scripts/Combat/AttributeRules.cs)
 * und werden von tools/verify-formulas.mjs auf Gleichheit geprüft.
 */
export const ATTRIBUTE_SCALING = {
  damagePerStrength: 0.4,
  damagePerIntelligence: 0.3,
  damagePerAgility: 0.3,
  primaryBonus: 0.6,      // zusätzlich auf das Primärattribut der Klasse
  healthPerStamina: 6,
  manaPerIntelligence: 3,
  critPerAgility: 0.0009,
  armorPerAgility: 0.2
};

export const ATTRIBUTE_KEYS = ['strength', 'intelligence', 'agility', 'stamina'];

/* =========================================================
   NAMENS-/BESCHREIBUNGSBAUSTEINE
   ========================================================= */

const NAMES = {
  weapon: { base: ['Klinge', 'Streitaxt', 'Runenstab', 'Dolch', 'Zepter', 'Sense', 'Kriegshammer'], suffix: ['der Asche', 'des Frosts', 'der Schatten', 'der Glut', 'des Waldes', 'des Verfalls', 'der Rache'] },
  helm: { base: ['Helm', 'Kapuze', 'Krone', 'Stirnreif'], suffix: ['der Wacht', 'des Nebels', 'der Asche', 'des Adlers'] },
  chest: { base: ['Brustpanzer', 'Kettenhemd', 'Roben', 'Wams', 'Harnisch'], suffix: ['des Wanderers', 'der Ausdauer', 'der Dämmerung', 'des Bären', 'der Knochen'] },
  gloves: { base: ['Handschuhe', 'Stulpen', 'Handwickel'], suffix: ['des Diebes', 'der Flinkheit', 'des Wolfes'] },
  legs: { base: ['Beinschienen', 'Hose', 'Gamaschen'], suffix: ['des Wanderers', 'der Stille', 'des Bären'] },
  boots: { base: ['Stiefel', 'Treter', 'Sandalen'], suffix: ['der Eile', 'des Pfads', 'des Moors'] },
  ring: { base: ['Ring', 'Siegelring', 'Reif'], suffix: ['der Flamme', 'des Wissens', 'der Stille', 'der Seele'] },
  amulet: { base: ['Amulett', 'Talisman', 'Anhänger', 'Kette'], suffix: ['der Flamme', 'des Wissens', 'des Jägers', 'des Manas', 'der Seele'] }
};

const DESCRIPTIONS = {
  weapon: 'Eine Waffe, geschmiedet für den Nahkampf.',
  helm: 'Kopfs chtz, der im Moor den Unterschied macht.',
  chest: 'Rüstung, die Hiebe abfängt, die sonst tödlich wären.',
  gloves: 'Handschuhe für präzise, schnelle Schläge.',
  legs: 'Beinschutz für lange Märsche durch Ashenfall.',
  boots: 'Leise Sohlen für unsicheres Gelände.',
  ring: 'Ein Ring, der die feinen Sinne schärft.',
  amulet: 'Ein Anhänger, der Kraft aus alten Zeiten trägt.'
};
DESCRIPTIONS.helm = 'Kopfschutz, der im Moor den Unterschied macht.';

/* =========================================================
   MATERIALIEN & VERBRAUCHSGEGENSTÄNDE (stapelbar)
   ========================================================= */

export const STACKABLES = {
  // Material (Berufsgrundlage, Phase 13)
  wolf_pelt: { defId: 'wolf_pelt', name: 'Wolfspelz', kind: 'material', rarity: 'common', stackSize: 20, baseValue: 4, iconId: 'mat_pelt', description: 'Dichtes Fell eines Moorwolfs. Grundstoff für Schneiderei.' },
  wolf_fang: { defId: 'wolf_fang', name: 'Zahn des Moors', kind: 'material', rarity: 'uncommon', stackSize: 20, baseValue: 7, iconId: 'mat_fang', description: 'Ein harter Zahn. Alchemisten zahlen gut dafür.' },
  bone_dust: { defId: 'bone_dust', name: 'Knochenstaub', kind: 'material', rarity: 'common', stackSize: 20, baseValue: 5, iconId: 'mat_dust', description: 'Zermahlene Knochen aus den Ruinen.' },
  soul_essence: { defId: 'soul_essence', name: 'Seelenessenz', kind: 'material', rarity: 'rare', stackSize: 20, baseValue: 18, iconId: 'mat_essence', description: 'Kalte Essenz, die in den Fingern kribbelt.' },
  // Verbrauch
  // Handelsware (Kramladen, Taverne, Tempel, Schmied) — siehe vendors.js
  bread: { defId: 'bread', name: 'Fladenbrot', kind: 'consumable', rarity: 'common', stackSize: 20, baseValue: 3, iconId: 'food_bread', description: 'Trocken, aber es sättigt und schließt kleine Wunden.', use: { healFlat: 12 } },
  waterskin: { defId: 'waterskin', name: 'Wasserschlauch', kind: 'consumable', rarity: 'common', stackSize: 10, baseValue: 4, iconId: 'food_water', description: 'Moorwasser, gefiltert. Angeblich.', use: { manaFlat: 10 } },
  torch: { defId: 'torch', name: 'Fackel', kind: 'consumable', rarity: 'common', stackSize: 20, baseValue: 6, iconId: 'tool_torch', description: 'Brennt eine Stunde. In den Katakomben überlebenswichtig.' },
  rope: { defId: 'rope', name: 'Seil', kind: 'material', rarity: 'common', stackSize: 5, baseValue: 12, iconId: 'tool_rope', description: 'Zwanzig Meter Hanf. Für Fallen und Abgründe.' },
  repair_kit: { defId: 'repair_kit', name: 'Reparaturset', kind: 'consumable', rarity: 'common', stackSize: 5, baseValue: 30, iconId: 'tool_kit', description: 'Setzt die Haltbarkeit aller angelegten Teile zurück.', use: { repairAll: true } },
  whetstone: { defId: 'whetstone', name: 'Wetzstein', kind: 'consumable', rarity: 'common', stackSize: 10, baseValue: 15, iconId: 'tool_stone', description: 'Schärft die Waffe. Repariert sie vollständig.', use: { repairWeapon: true } },
  antidote: { defId: 'antidote', name: 'Gegengift', kind: 'consumable', rarity: 'common', stackSize: 10, baseValue: 18, iconId: 'pot_green', description: 'Entfernt Gift und Schwäche.', use: { cleanse: true } },
  herb_silberblatt: { defId: 'herb_silberblatt', name: 'Silberblatt', kind: 'material', rarity: 'common', stackSize: 20, baseValue: 9, iconId: 'herb_silver', description: 'Heilkraut. Grundstoff der Alchemie.' },
  ale: { defId: 'ale', name: 'Krug Bier', kind: 'consumable', rarity: 'common', stackSize: 10, baseValue: 5, iconId: 'food_ale', description: 'Macht mutig. Und unvorsichtig.', use: { healFlat: 6 } },
  stew: { defId: 'stew', name: 'Eintopf', kind: 'consumable', rarity: 'common', stackSize: 5, baseValue: 10, iconId: 'food_stew', description: 'Sättigt für eine Stunde und heilt 40 Leben.', use: { healFlat: 40 } },
  holy_water: { defId: 'holy_water', name: 'Weihwasser', kind: 'consumable', rarity: 'uncommon', stackSize: 10, baseValue: 22, iconId: 'pot_holy', description: 'Heilt und reinigt zugleich.', use: { healPercent: 0.20, cleanse: true } },
  elixir_regen: { defId: 'elixir_regen', name: 'Elixier der Regeneration', kind: 'consumable', rarity: 'uncommon', stackSize: 10, baseValue: 12, iconId: 'pot_heal', description: 'Stellt beim Trinken 30 % des maximalen Lebens wieder her.', use: { healPercent: 0.30 } },
  elixir_mana: { defId: 'elixir_mana', name: 'Elixier des Manas', kind: 'consumable', rarity: 'uncommon', stackSize: 10, baseValue: 12, iconId: 'pot_mana', description: 'Stellt beim Trinken 40 % des maximalen Manas wieder her.', use: { manaPercent: 0.40 } },

  /* Waren der Fernstraßen — nur in Trollfurt, Eisfeste, Sandhafen und der
     Schmiedestadt zu haben. Sie sind der Grund, warum man dorthin geht. */
  frostbeere: { defId: 'frostbeere', name: 'Frostbeere', kind: 'consumable', rarity: 'uncommon', stackSize: 10, baseValue: 36, iconId: 'herb_frost', description: 'Kühlt das Blut und schärft den Blick. Schmeckt nach Schnee und Metall.', use: { manaPercent: 0.25, buff: 'kaltblut' } },
  duftsalbe: { defId: 'duftsalbe', name: 'Duftsalbe', kind: 'consumable', rarity: 'uncommon', stackSize: 5, baseValue: 42, iconId: 'pot_salve', description: 'Riecht nach Harz und hält Moorgeister fern. Lässt Wunden schneller schließen.', use: { healPercent: 0.25 } },
  drachenschuppe: { defId: 'drachenschuppe', name: 'Drachenschuppe', kind: 'material', rarity: 'rare', stackSize: 20, baseValue: 68, iconId: 'scale_dragon', description: 'Hart wie Eisen, leicht wie Leder. Der einzige Grund, warum Schmiedestädte existieren.' },
  glutfeder: { defId: 'glutfeder', name: 'Glutfeder', kind: 'material', rarity: 'uncommon', stackSize: 20, baseValue: 55, iconId: 'feather_glow', description: 'Glüht noch Stunden nach dem Rupfen. Brennt in der Tasche, wenn man nicht aufpasst.' }
};

/* =========================================================
   LOOT-TABELLEN (serverseitig)
   ========================================================= */

export const LOOT_TABLES = {
  wolf: {
    equipmentChance: 0.18,
    materials: [{ defId: 'wolf_pelt', chance: 0.65, min: 1, max: 2 }, { defId: 'wolf_fang', chance: 0.22, min: 1, max: 1 }]
  },
  skeleton: {
    equipmentChance: 0.26,
    materials: [{ defId: 'bone_dust', chance: 0.6, min: 1, max: 3 }]
  },
  shaman: {
    equipmentChance: 0.4,
    materials: [{ defId: 'bone_dust', chance: 0.5, min: 1, max: 2 }, { defId: 'soul_essence', chance: 0.35, min: 1, max: 1 }]
  },
  necromancer: {
    equipmentChance: 1.0,
    forcedEquipmentRarity: 'epic',
    equipmentCount: 2,
    materials: [{ defId: 'soul_essence', chance: 1.0, min: 2, max: 3 }, { defId: 'bone_dust', chance: 1.0, min: 3, max: 5 }]
  },

  /* --- Wilde Tiere (Ashenfall, Frostmark, Sonnenwüste, Glutkessel) ---
     Reine Materialquellen: Fell, Zähne, Knochen. Sie tragen keine Ausrüstung,
     weil das die Berufe entwerten würde — man jagt sie für Leder und Alchemie. */
  boar: {
    equipmentChance: 0.0,
    materials: [{ defId: 'wolf_pelt', chance: 0.5, min: 1, max: 2 }]
  },
  spider: {
    equipmentChance: 0.0,
    materials: [{ defId: 'bone_dust', chance: 0.4, min: 1, max: 2 }, { defId: 'antidote', chance: 0.12, min: 1, max: 1 }]
  },
  treant: {
    equipmentChance: 0.0,
    materials: [{ defId: 'herb_silberblatt', chance: 0.45, min: 1, max: 2 }]
  },

  /* --- Frostmark --- */
  frostwolf: {
    equipmentChance: 0.16,
    materials: [{ defId: 'wolf_pelt', chance: 0.7, min: 1, max: 3 }, { defId: 'frostbeere', chance: 0.3, min: 1, max: 2 }]
  },
  eismoloch: {
    equipmentChance: 0.35,
    materials: [{ defId: 'bone_dust', chance: 0.5, min: 2, max: 4 }, { defId: 'frostbeere', chance: 0.5, min: 1, max: 3 }]
  },
  kultist: {
    equipmentChance: 0.45,
    materials: [{ defId: 'soul_essence', chance: 0.6, min: 1, max: 2 }, { defId: 'holy_water', chance: 0.15, min: 1, max: 1 }]
  },
  hexe: {
    equipmentChance: 0.5,
    materials: [{ defId: 'soul_essence', chance: 0.75, min: 1, max: 3 }, { defId: 'duftsalbe', chance: 0.2, min: 1, max: 2 }]
  },

  /* --- Sonnenwüste --- */
  skorpion: {
    equipmentChance: 0.0,
    materials: [{ defId: 'antidote', chance: 0.5, min: 1, max: 2 }, { defId: 'bone_dust', chance: 0.4, min: 1, max: 2 }]
  },
  sandgeist: {
    equipmentChance: 0.3,
    materials: [{ defId: 'soul_essence', chance: 0.5, min: 1, max: 3 }]
  },
  glaswyrm: {
    equipmentChance: 0.6,
    materials: [{ defId: 'drachenschuppe', chance: 0.55, min: 1, max: 2 }, { defId: 'bone_dust', chance: 0.6, min: 2, max: 4 }]
  },

  /* --- Glutkessel (Endgame: bessere Chancen, mehr Material) --- */
  lavagolem: {
    equipmentChance: 0.5,
    materials: [{ defId: 'drachenschuppe', chance: 0.6, min: 2, max: 3 }, { defId: 'glutfeder', chance: 0.35, min: 1, max: 2 }]
  },
  aschewyrm: {
    equipmentChance: 0.75,
    equipmentCount: 2,
    materials: [{ defId: 'drachenschuppe', chance: 0.8, min: 2, max: 4 }, { defId: 'glutfeder', chance: 0.6, min: 1, max: 3 }]
  },

  /* --- Weltbosse ---
     `forcedEquipmentRarity` macht die Beute vorhersagbar selten — ein Boss,
     der nur Zufall wirft, ist kein Boss. */
  frostgott: {
    equipmentChance: 1.0,
    forcedEquipmentRarity: 'legendary',
    equipmentCount: 3,
    materials: [{ defId: 'soul_essence', chance: 1.0, min: 3, max: 5 }, { defId: 'frostbeere', chance: 1.0, min: 3, max: 6 }]
  },
  sonnenkoenig: {
    equipmentChance: 1.0,
    forcedEquipmentRarity: 'legendary',
    equipmentCount: 3,
    materials: [{ defId: 'drachenschuppe', chance: 1.0, min: 2, max: 4 }, { defId: 'glutfeder', chance: 1.0, min: 2, max: 4 }]
  }
};

/* =========================================================
   ERZEUGUNG
   ========================================================= */

let itemCounter = 0;

export function newItemId() {
  return 'i' + crypto.randomUUID().slice(0, 18) + '-' + (++itemCounter);
}

/** Seltenheit würfeln (Prototyp-Gewichte, mit Itemlevel-Bonus) */
export function rollRarity(ilvl = 1, rng = Math.random) {
  const luck = Math.max(0, ilvl);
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

/** Gesamtbudget an Werten für ein Item — Basis aller Zahlen */
export function statBudget(ilvl, rarityMult) {
  return (6 + ilvl * 2.4) * rarityMult;
}

/**
 * Erzeugt einen Ausrüstungsgegenstand.
 * @param {number} ilvl Itemlevel
 * @param {object} opts { slot, rarity, rng }
 */
export function makeEquipment(ilvl, opts = {}) {
  const rng = opts.rng || Math.random;
  const slot = normalizeSlot(opts.slot) || SLOTS[Math.floor(rng() * SLOTS.length)];
  const meta = SLOT_META[slot];
  const rarity = typeof opts.rarity === 'string'
    ? (RARITY_BY_ID[opts.rarity] || RARITY_BY_ID.common)
    : (opts.rarity || rollRarity(ilvl, rng));

  const budget = statBudget(ilvl, rarity.mult);
  const item = {
    itemId: newItemId(),
    defId: null,
    name: `${pick(NAMES[slot].base, rng)} ${pick(NAMES[slot].suffix, rng)}`,
    description: DESCRIPTIONS[slot],
    kind: 'equipment',
    type: meta.type,
    slot,
    rarity: rarity.id,
    rarityName: rarity.name,
    tier: rarity.tier,
    ilvl,
    // Level-Anforderung: halbes Itemlevel (ilvl 1 → 1, ilvl 10 → 5, ilvl 60 → 30).
    // Drops fallen zudem mit ±1 Stufe um das Spielerlevel, sind also tragbar.
    levelReq: Math.max(1, Math.floor(ilvl * 0.5)),
    damage: 0,
    armor: 0,
    strength: 0, intelligence: 0, agility: 0, stamina: 0,
    crit: 0,
    sellValue: 0,
    stackSize: 1,
    count: 1,
    iconId: `icon_${meta.icon}`,
    maxDurability: 100,
    durability: 100,
    affixes: [],
    // Sockel (Zyklus 6): Farben der verfügbaren Sockelplätze, abhängig von Slot + Rarität.
    // Leer bei niedrigen Raritäten — dann ist das Item exakt wie vorher.
    sockets: socketsForSlot(slot, { rarity: rarity.id, rng })
  };

  // Grundwert je Slot
  if (meta.damageWeight > 0) item.damage = Math.max(1, Math.round(budget * 1.6 * meta.damageWeight));
  if (meta.armorWeight > 0) item.armor = Math.max(1, Math.round(budget * 1.3 * meta.armorWeight));

  // Attribute verteilen: rarity.affixes zufällige Attribute
  const attrPool = [...ATTRIBUTE_KEYS];
  const attrCount = Math.min(attrPool.length, 1 + rarity.affixes);
  let spent = 0;
  for (let i = 0; i < attrCount; i++) {
    const idx = Math.floor(rng() * attrPool.length);
    const key = attrPool.splice(idx, 1)[0];
    const value = Math.max(1, Math.round(budget * 0.28 * (0.85 + rng() * 0.3)));
    item[key] += value;
    spent += value;
    item.affixes.push({ k: key, v: value });
  }

  // Krit nur ab „selten", abhängig von Budget
  if (rarity.tier >= 2) {
    item.crit = Math.round((0.01 + budget * 0.0012) * 1000) / 1000;
    item.affixes.push({ k: 'crit', v: item.crit });
  }

  item.sellValue = Math.max(1, Math.round(itemBudgetValue(item) * 0.9));
  return item;
}

/** Material- oder Verbrauchsgegenstand erzeugen */
export function makeStackable(defId, count = 1) {
  const def = STACKABLES[defId];
  if (!def) throw new Error('unknown_stackable:' + defId);
  const c = Math.max(1, Math.min(def.stackSize, Math.floor(count)));
  return {
    itemId: newItemId(),
    defId: def.defId,
    name: def.name,
    description: def.description,
    kind: def.kind,
    type: def.kind,
    slot: null,
    rarity: def.rarity,
    rarityName: (RARITY_BY_ID[def.rarity] || RARITY_BY_ID.common).name,
    tier: (RARITY_BY_ID[def.rarity] || RARITY_BY_ID.common).tier,
    ilvl: 1,
    levelReq: 1,
    damage: 0, armor: 0,
    strength: 0, intelligence: 0, agility: 0, stamina: 0,
    crit: 0,
    sellValue: def.baseValue,
    stackSize: def.stackSize,
    count: c,
    iconId: def.iconId,
    maxDurability: 0,
    durability: 0,
    affixes: [],
    use: def.use ? { ...def.use } : null
  };
}

function pick(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Wert eines Items (für Verkaufspreis und Vergleich).
 * Erweitert den Prototyp-Score um Attribute und Level-Anforderung.
 */
export function itemScore(item) {
  if (!item) return 0;
  const legacyDamage = item.damage ?? item.dmg ?? 0;
  const legacyArmor = item.armor ?? item.arm ?? 0;
  const legacyHealth = item.health ?? item.hp ?? 0;
  const legacyMana = item.mana ?? item.mp ?? 0;
  const attr =
    (item.strength || 0) * 0.9 +
    (item.intelligence || 0) * 0.9 +
    (item.agility || 0) * 0.9 +
    (item.stamina || 0) * 1.1;
  return legacyDamage * 2.2 + legacyArmor * 1.4 + legacyHealth * 0.45 + legacyMana * 0.35 +
    (item.crit || 0) * 70 + attr;
}

function itemBudgetValue(item) {
  const rarity = RARITY_BY_ID[item.rarity] || RARITY_BY_ID.common;
  return statBudget(item.ilvl || 1, rarity.mult) + (item.crit || 0) * 40;
}

/** Kompakte Anzeigezeile für Logs/Debug — keine Spiellogik. */
export function itemSummary(item) {
  if (!item) return 'leer';
  const bits = [];
  if (item.damage) bits.push(`${item.damage} DMG`);
  if (item.armor) bits.push(`${item.armor} RÜST`);
  for (const k of ATTRIBUTE_KEYS) if (item[k]) bits.push(`${k.slice(0, 3).toUpperCase()}+${item[k]}`);
  if (item.crit) bits.push(`${Math.round(item.crit * 1000) / 10}% KRIT`);
  if (item.count > 1) bits.push(`x${item.count}`);
  return `${item.name}${item.rarityName ? ` (${item.rarityName})` : ''}${bits.length ? ' · ' + bits.join(' ') : ''}`;
}

/* =========================================================
   VALIDIERUNG (anti-cheat)
   ========================================================= */

/**
 * Prüft ein Item so, wie es aus der DB oder einer Client-Nachricht käme.
 * Clients schicken nie Items — diese Funktion schirmt vor beschädigten
 * oder manipulierten Daten aus der DB/Import ab.
 * @returns {{ok:boolean, reason?:string, item?:object}}
 */
export function validateItem(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'not_an_object' };
  const item = { ...raw };

  if (typeof item.itemId !== 'string' || !/^i[0-9a-f-]{6,}/.test(item.itemId)) {
    return { ok: false, reason: 'bad_item_id' };
  }
  if (!['equipment', 'material', 'consumable', 'gem'].includes(item.kind)) {
    return { ok: false, reason: 'bad_kind' };
  }
  if (!RARITY_BY_ID[item.rarity]) return { ok: false, reason: 'bad_rarity' };

  if (item.kind === 'equipment') {
    if (!SLOTS.includes(item.slot)) return { ok: false, reason: 'bad_slot' };
    const meta = SLOT_META[item.slot];
    if (item.type !== meta.type) return { ok: false, reason: 'slot_type_mismatch' };
    for (const key of ['damage', 'armor', 'crit', ...ATTRIBUTE_KEYS]) {
      const v = item[key];
      if (v === undefined || v === null) item[key] = 0;
      else if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return { ok: false, reason: 'bad_stat:' + key };
    }
    item.count = 1;
    item.stackSize = 1;
    item.durability = Math.max(0, Math.min(item.maxDurability || 100, item.durability ?? 100));
    item.maxDurability = item.maxDurability || 100;
  } else if (item.kind === 'gem') {
    // Juwelen stammen aus sockets.js; geprüft wird nur die Form, nicht die Stärke
    if (typeof item.gemId !== 'string' || !item.gemId) return { ok: false, reason: 'bad_gem' };
    item.stackSize = 1;
    item.count = 1;
    item.slot = null;
    item.durability = 0;
    item.maxDurability = 0;
    item.ilvl = Math.max(1, Math.min(1000, Math.round(item.ilvl || 1)));
    item.levelReq = Math.max(1, Math.min(100, Math.round(item.levelReq || 1)));
    if (typeof item.sellValue !== 'number' || item.sellValue < 0) item.sellValue = 0;
  } else if (item.kind === 'material' && !STACKABLES[item.defId]) {
    // Berufsmaterialien (professions.js) haben keinen Eintrag in STACKABLES.
    // Sie werden über ihre Form geprüft: defId-Präfix + Menge im gültigen Bereich.
    if (!/^[a-z]+_[a-z0-9_äöü]+$/i.test(String(item.defId || ''))) {
      return { ok: false, reason: 'unknown_stackable' };
    }
    if (!Number.isInteger(item.count) || item.count < 1 || item.count > 50) {
      return { ok: false, reason: 'bad_count' };
    }
    item.stackSize = 50;
    item.slot = null;
    item.durability = 0;
    item.maxDurability = 0;
    if (!Number.isInteger(item.ilvl) || item.ilvl < 1) item.ilvl = 1;
    if (!Number.isInteger(item.levelReq) || item.levelReq < 1) item.levelReq = 1;
    if (typeof item.sellValue !== 'number' || item.sellValue < 0) item.sellValue = 0;
  } else {
    const def = STACKABLES[item.defId];
    if (!def) return { ok: false, reason: 'unknown_stackable' };
    if (!Number.isInteger(item.count) || item.count < 1 || item.count > def.stackSize) {
      return { ok: false, reason: 'bad_count' };
    }
    item.stackSize = def.stackSize;
    item.slot = null;
    item.durability = 0;
    item.maxDurability = 0;
  }

  if (!Number.isInteger(item.ilvl) || item.ilvl < 1 || item.ilvl > 1000) return { ok: false, reason: 'bad_ilvl' };
  if (!Number.isInteger(item.levelReq) || item.levelReq < 1 || item.levelReq > 100) return { ok: false, reason: 'bad_level_req' };
  if (typeof item.sellValue !== 'number' || item.sellValue < 0) return { ok: false, reason: 'bad_sell_value' };

  return { ok: true, item };
}
