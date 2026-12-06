/**
 * ETERNIA – Berufe, Sammeln und Handwerk.
 *
 * Fünf Berufe, jeder mit eigenen Sammelstellen und Rezepten:
 *   Schmiedekunst · Alchemie · Lederverarbeitung · Verzauberung · Kräuterkunde
 *
 * Autoritätsregel: Der Client schickt nur "sammle an Knoten X" oder
 * "stelle Rezept Y her". Materialbesitz, Erfolgswahrscheinlichkeit, Ergebnisitem
 * und Qualität entscheidet ausschließlich der Server.
 *
 * Alle Rezepte erzeugen Items über `items.js` — es gibt keinen zweiten Weg,
 * wie Items entstehen. Dadurch gilt der bestehende Duplikat- und Besitzschutz.
 */

import { randomUUID } from 'node:crypto';
import { makeEquipment, validateItem } from './items.js';
import { GEMS, GEM_ORDER, makeGemItem } from './sockets.js';

/* =========================================================
   MATERIALIEN
   Jedes Material ist ein stapelbares Item mit `defId`.
   ========================================================= */

export const MATERIALS = {
  /* ---- Erze ---- */
  ore_copper: { defId: 'ore_copper', name: 'Kupfererz', icon: '🟫', tier: 1, price: 6, gatherLevel: 1 },
  ore_iron: { defId: 'ore_iron', name: 'Eisenerz', icon: '⬜', tier: 2, price: 14, gatherLevel: 20 },
  ore_mithril: { defId: 'ore_mithril', name: 'Mithrilerz', icon: '🟦', tier: 3, price: 34, gatherLevel: 50 },
  ore_obsidian: { defId: 'ore_obsidian', name: 'Obsidianerz', icon: '⬛', tier: 4, price: 70, gatherLevel: 80 },

  /* ---- Kräuter ---- */
  herb_silberblatt: { defId: 'herb_silberblatt', name: 'Silberblatt', icon: '🌿', tier: 1, price: 5, gatherLevel: 1 },
  herb_mondblute: { defId: 'herb_mondblute', name: 'Mondblüte', icon: '🌙', tier: 2, price: 12, gatherLevel: 20 },
  herb_schattendorn: { defId: 'herb_schattendorn', name: 'Schattendorn', icon: '🥀', tier: 3, price: 30, gatherLevel: 50 },
  herb_sternenwurz: { defId: 'herb_sternenwurz', name: 'Sternenwurz', icon: '✨', tier: 4, price: 62, gatherLevel: 80 },

  /* ---- Häute ---- */
  hide_leicht: { defId: 'hide_leicht', name: 'Leichte Haut', icon: '🟤', tier: 1, price: 5, gatherLevel: 1 },
  hide_schwer: { defId: 'hide_schwer', name: 'Schwere Haut', icon: '🟠', tier: 2, price: 13, gatherLevel: 20 },
  hide_phantom: { defId: 'hide_phantom', name: 'Phantomschuppen', icon: '🟣', tier: 3, price: 32, gatherLevel: 50 },
  hide_drache: { defId: 'hide_drache', name: 'Drachenschuppen', icon: '🔴', tier: 4, price: 68, gatherLevel: 80 },

  /* ---- Essenzen (Verzauberung) ---- */
  essenz_gering: { defId: 'essenz_gering', name: 'Geringe Essenz', icon: '🔹', tier: 1, price: 8, gatherLevel: 1 },
  essenz_mächtig: { defId: 'essenz_mächtig', name: 'Mächtige Essenz', icon: '🔷', tier: 2, price: 20, gatherLevel: 20 },
  essenz_ewig: { defId: 'essenz_ewig', name: 'Ewige Essenz', icon: '💠', tier: 3, price: 48, gatherLevel: 50 }
};

export const MATERIAL_ORDER = Object.keys(MATERIALS);

// Jedes Material ist stapelbar; Stapelgröße folgt der Knappheit (Tier 1–2: 50, ab 3: 25).
for (const m of Object.values(MATERIALS)) {
  if (!m.stackSize) m.stackSize = m.tier >= 3 ? 25 : 50;
}

export function materialOf(defId) {
  return MATERIALS[defId] || null;
}

/**
 * Erzeugt ein Materialitem als stapelbares Inventarobjekt.
 * Bewusst hier gebaut (nicht über die STACKABLES-Tabelle in items.js), damit
 * Berufsmaterialien unabhängig erweiterbar sind — die Item-ID entsteht trotzdem
 * serverseitig und eindeutig.
 */
export function makeMaterial(defId, count = 1) {
  const m = MATERIALS[defId];
  if (!m) return null;
  return {
    itemId: 'i' + randomUUID(),      // Konvention aus items.js (validateItem)
    defId: m.defId,
    name: m.name,
    description: `Berufsmaterial (Stufe ${m.tier})`,
    kind: 'material',
    type: 'material',
    slot: null,
    rarity: m.tier >= 3 ? 'rare' : 'common',
    rarityName: m.tier >= 3 ? 'Selten' : 'Gewöhnlich',
    tier: m.tier,
    ilvl: 1,
    levelReq: 1,
    stackSize: 50,
    count: Math.max(1, Math.min(50, Math.floor(count))),
    icon: m.icon,
    material: true,
    sellValue: m.price,
    durability: 0,
    maxDurability: 0
  };
}

/* =========================================================
   BERUFE
   ========================================================= */

export const PROFESSIONS = {
  schmiedekunst: {
    id: 'schmiedekunst', name: 'Schmiedekunst', icon: '🔨', color: '#f97316',
    gathers: 'ore', maxRank: 5,
    description: 'Waffen und Rüstung aus Erz. Repariert Ausrüstung im Feld.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    recipes: [
      {
        id: 'smith_klinge_1', name: 'Kupferklinge', profession: 'schmiedekunst', rank: 1,
        requires: { ore_copper: 4 }, makes: { kind: 'equip', slot: 'weapon', ilvl: 6, rarity: 'uncommon' }, time: 4
      },
      {
        id: 'smith_helm_1', name: 'Eisenhelm', profession: 'schmiedekunst', rank: 2,
        requires: { ore_iron: 5, ore_copper: 2 }, makes: { kind: 'equip', slot: 'helm', ilvl: 22, rarity: 'rare' }, time: 6
      },
      {
        id: 'smith_platte_2', name: 'Mithrilplatte', profession: 'schmiedekunst', rank: 3,
        requires: { ore_mithril: 6, ore_iron: 3 }, makes: { kind: 'equip', slot: 'chest', ilvl: 48, rarity: 'epic' }, time: 9
      },
      {
        id: 'smith_klinge_3', name: 'Obsidianklinge', profession: 'schmiedekunst', rank: 4,
        requires: { ore_obsidian: 8, ore_mithril: 4 }, makes: { kind: 'equip', slot: 'weapon', ilvl: 76, rarity: 'legendary' }, time: 12
      },
      {
        id: 'smith_repair', name: 'Feldreparatur', profession: 'schmiedekunst', rank: 1,
        requires: { ore_copper: 2 }, makes: { kind: 'repair', pct: 0.25 }, time: 2
      }
    ]
  },

  alchemie: {
    id: 'alchemie', name: 'Alchemie', icon: '⚗️', color: '#a855f7',
    gathers: 'herb', maxRank: 5,
    description: 'Tränke, Elixiere und Gifte aus Kräutern.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    recipes: [
      {
        id: 'alch_trank_1', name: 'Heiltrank', profession: 'alchemie', rank: 1,
        requires: { herb_silberblatt: 3 }, makes: { kind: 'potion', potion: 'hp', count: 2 }, time: 3
      },
      {
        id: 'alch_mana_1', name: 'Manatrank', profession: 'alchemie', rank: 1,
        requires: { herb_silberblatt: 2, essenz_gering: 1 }, makes: { kind: 'potion', potion: 'mp', count: 2 }, time: 3
      },
      {
        id: 'alch_elixier_2', name: 'Elixier der Stärke', profession: 'alchemie', rank: 2,
        requires: { herb_mondblute: 3, ore_iron: 1 }, makes: { kind: 'buff', stat: 'dmg', pct: 0.12, seconds: 300 }, time: 5
      },
      {
        id: 'alch_elixier_3', name: 'Elixier der Klarheit', profession: 'alchemie', rank: 3,
        requires: { herb_schattendorn: 4, essenz_mächtig: 2 }, makes: { kind: 'buff', stat: 'mp', pct: 0.2, seconds: 300 }, time: 7
      },
      {
        id: 'alch_gift_4', name: 'Tödliches Gift', profession: 'alchemie', rank: 4,
        requires: { herb_sternenwurz: 4, essenz_ewig: 2 }, makes: { kind: 'buff', stat: 'dmg', pct: 0.2, seconds: 180 }, time: 8
      }
    ]
  },

  lederverarbeitung: {
    id: 'lederverarbeitung', name: 'Lederverarbeitung', icon: '🪡', color: '#84cc16',
    gathers: 'hide', maxRank: 5,
    description: 'Leichte Rüstung, Taschen und Schutzausrüstung aus Häuten.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    recipes: [
      {
        id: 'lw_stiefel_1', name: 'Leichte Stiefel', profession: 'lederverarbeitung', rank: 1,
        requires: { hide_leicht: 4 }, makes: { kind: 'equip', slot: 'boots', ilvl: 6, rarity: 'uncommon' }, time: 4
      },
      {
        id: 'lw_handschuhe_2', name: 'Schwere Handschuhe', profession: 'lederverarbeitung', rank: 2,
        requires: { hide_schwer: 4, hide_leicht: 2 }, makes: { kind: 'equip', slot: 'gloves', ilvl: 22, rarity: 'rare' }, time: 6
      },
      {
        id: 'lw_legs_3', name: 'Phantombeinschutz', profession: 'lederverarbeitung', rank: 3,
        requires: { hide_phantom: 6, hide_schwer: 3 }, makes: { kind: 'equip', slot: 'legs', ilvl: 48, rarity: 'epic' }, time: 9
      },
      {
        id: 'lw_amulett_4', name: 'Drachenamulett', profession: 'lederverarbeitung', rank: 4,
        requires: { hide_drache: 5, essenz_ewig: 3 }, makes: { kind: 'equip', slot: 'amulet', ilvl: 76, rarity: 'legendary' }, time: 12
      },
      {
        id: 'lw_ruestung_5', name: 'Drachenhautpanzer', profession: 'lederverarbeitung', rank: 5,
        requires: { hide_drache: 8, hide_phantom: 6, essenz_ewig: 4 }, makes: { kind: 'equip', slot: 'chest', ilvl: 92, rarity: 'mythic' }, time: 15
      }
    ]
  },

  verzauberung: {
    id: 'verzauberung', name: 'Verzauberung', icon: '✨', color: '#38bdf8',
    gathers: 'essenz', maxRank: 5,
    description: 'Juwelen, Sockelsteine und magische Verstärkungen.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    recipes: [
      {
        id: 'verz_rubin_1', name: 'Rubin schleifen', profession: 'verzauberung', rank: 1,
        requires: { essenz_gering: 2, ore_copper: 1 }, makes: { kind: 'gem', gemId: 'gem_ruby_1' }, time: 3
      },
      {
        id: 'verz_saphir_2', name: 'Saphir schleifen', profession: 'verzauberung', rank: 2,
        requires: { essenz_mächtig: 3, ore_iron: 1 }, makes: { kind: 'gem', gemId: 'gem_sapphire_2' }, time: 5
      },
      {
        id: 'verz_amet_3', name: 'Amethyst schleifen', profession: 'verzauberung', rank: 3,
        requires: { essenz_ewig: 3, ore_mithril: 2 }, makes: { kind: 'gem', gemId: 'gem_amethyst_3' }, time: 7
      },
      {
        id: 'verz_meta_4', name: 'Chaosdiamant formen', profession: 'verzauberung', rank: 4,
        requires: { essenz_ewig: 6, ore_obsidian: 2 }, makes: { kind: 'gem', gemId: 'gem_meta_diamond' }, time: 10
      },
      {
        id: 'verz_rubin_5', name: 'Perfekten Rubin schleifen', profession: 'verzauberung', rank: 5,
        requires: { essenz_ewig: 8, ore_obsidian: 3 }, makes: { kind: 'gem', gemId: 'gem_ruby_3' }, time: 12
      }
    ]
  },

  kraeuterkunde: {
    id: 'kraeuterkunde', name: 'Kräuterkunde', icon: '🌿', color: '#22c55e',
    gathers: 'herb', maxRank: 5,
    description: 'Sammelt Kräuter schneller und mit höherer Ausbeute.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    recipes: [
      {
        id: 'kraeuter_buendel', name: 'Kräuterbündel', profession: 'kraeuterkunde', rank: 1,
        requires: { herb_silberblatt: 2 }, makes: { kind: 'material', defId: 'herb_mondblute', count: 1 }, time: 2
      },
      {
        id: 'kraeuter_extrakt', name: 'Pflanzenextrakt', profession: 'kraeuterkunde', rank: 2,
        requires: { herb_mondblute: 3 }, makes: { kind: 'potion', potion: 'hp', count: 4 }, time: 4
      },
      {
        id: 'kraeuter_salbe_3', name: 'Schattensalbe', profession: 'kraeuterkunde', rank: 3,
        requires: { herb_schattendorn: 3, essenz_mächtig: 1 }, makes: { kind: 'potion', potion: 'mp', count: 4 }, time: 5
      },
      {
        id: 'kraeuter_tee_4', name: 'Sternenwurz-Tee', profession: 'kraeuterkunde', rank: 4,
        requires: { herb_sternenwurz: 4, herb_schattendorn: 2 }, makes: { kind: 'buff', stat: 'healPower', pct: 0.15, seconds: 600 }, time: 6
      },
      {
        id: 'kraeuter_bund_5', name: 'Bündel aller Kräuter', profession: 'kraeuterkunde', rank: 5,
        requires: { herb_sternenwurz: 6, herb_mondblute: 6, herb_silberblatt: 6 }, makes: { kind: 'material', defId: 'essenz_ewig', count: 2 }, time: 8
      }
    ]
  }
};

export const PROFESSION_ORDER = Object.keys(PROFESSIONS);

export function professionOf(id) {
  return PROFESSIONS[id] || null;
}

export function recipeOf(recipeId) {
  for (const prof of Object.values(PROFESSIONS)) {
    const r = prof.recipes.find(x => x.id === recipeId);
    if (r) return { profession: prof, recipe: r };
  }
  return null;
}

/* =========================================================
   SAMMELSTELLEN
   Feste Knoten in der Welt; jeder hat Typ, Stufe und Respawn.
   ========================================================= */

export const GATHER_NODES = [
  // Kupfer / Silberblatt — Startgebiet
  { id: 'node_c1', type: 'ore_copper', x: -18, z: -12, tier: 1, respawn: 45 },
  { id: 'node_c2', type: 'ore_copper', x: -24, z: 6, tier: 1, respawn: 45 },
  { id: 'node_c3', type: 'ore_copper', x: 14, z: -20, tier: 1, respawn: 45 },
  { id: 'node_h1', type: 'herb_silberblatt', x: -8, z: 16, tier: 1, respawn: 40 },
  { id: 'node_h2', type: 'herb_silberblatt', x: 20, z: 10, tier: 1, respawn: 40 },
  { id: 'node_l1', type: 'hide_leicht', x: 26, z: -6, tier: 1, respawn: 50 },
  { id: 'node_l2', type: 'hide_leicht', x: -30, z: -24, tier: 1, respawn: 50 },
  { id: 'node_e1', type: 'essenz_gering', x: 6, z: 30, tier: 1, respawn: 60 },

  // Eisen / Mondblüte — Mittelstufe
  { id: 'node_i1', type: 'ore_iron', x: 34, z: 22, tier: 2, respawn: 70 },
  { id: 'node_i2', type: 'ore_iron', x: -38, z: 18, tier: 2, respawn: 70 },
  { id: 'node_m1', type: 'herb_mondblute', x: 12, z: -34, tier: 2, respawn: 65 },
  { id: 'node_m2', type: 'herb_mondblute', x: -14, z: 28, tier: 2, respawn: 65 },
  { id: 'node_sh1', type: 'hide_schwer', x: 40, z: -30, tier: 2, respawn: 75 },
  { id: 'node_e2', type: 'essenz_mächtig', x: -42, z: -8, tier: 2, respawn: 90 },

  // Mithril / Schattendorn — Hochstufe
  { id: 'node_mth1', type: 'ore_mithril', x: 48, z: 4, tier: 3, respawn: 110 },
  { id: 'node_mth2', type: 'ore_mithril', x: -50, z: -32, tier: 3, respawn: 110 },
  { id: 'node_sd1', type: 'herb_schattendorn', x: 30, z: 42, tier: 3, respawn: 105 },
  { id: 'node_ph1', type: 'hide_phantom', x: -36, z: 40, tier: 3, respawn: 115 },
  { id: 'node_e3', type: 'essenz_ewig', x: 52, z: -44, tier: 3, respawn: 130 },

  // Obsidian / Sternenwurz / Drachenschuppen — Endgame
  { id: 'node_ob1', type: 'ore_obsidian', x: -56, z: 50, tier: 4, respawn: 160 },
  { id: 'node_sw1', type: 'herb_sternenwurz', x: 58, z: 48, tier: 4, respawn: 155 },
  { id: 'node_dr1', type: 'hide_drache', x: -58, z: -50, tier: 4, respawn: 170 }
];

/* =========================================================
   RANGSYSTEM
   ========================================================= */

/** XP, die eine Sammelaktion oder ein Rezept bringt. */
export function professionXpFor(recipeOrNode) {
  const tier = recipeOrNode.tier || recipeOrNode.rank || 1;
  return 10 * tier;
}

/** Benötigte XP für den nächsten Rang. */
export function rankXpNeeded(rank) {
  return Math.round(80 * Math.pow(rank, 1.6));
}

export function rankOf(professionId, xp = 0) {
  const prof = PROFESSIONS[professionId];
  if (!prof) return { rank: 0, name: '—', xp: 0, next: 0 };
  let rank = 1;
  let acc = 0;
  while (rank < prof.maxRank && xp >= acc + rankXpNeeded(rank)) {
    acc += rankXpNeeded(rank);
    rank++;
  }
  return {
    rank,
    name: prof.ranks[rank - 1] || prof.ranks[0],
    xp: xp - acc,
    next: rank >= prof.maxRank ? 0 : rankXpNeeded(rank)
  };
}

/** Kann dieser Charakter das Rezept herstellen? */
export function canCraft({ professionId, rank, recipeId, materials, gold = 0 }) {
  const found = recipeOf(recipeId);
  if (!found) return { ok: false, reason: 'unknown_recipe' };
  const { profession, recipe } = found;
  if (profession.id !== professionId) return { ok: false, reason: 'wrong_profession' };
  if (rank < recipe.rank) return { ok: false, reason: 'rank_too_low', required: recipe.rank, rank };

  const missing = [];
  for (const [defId, count] of Object.entries(recipe.requires)) {
    if (!count) continue;
    const have = materials?.[defId] || 0;
    if (have < count) missing.push({ defId, need: count, have });
  }
  if (missing.length) return { ok: false, reason: 'missing_materials', missing };
  return { ok: true, profession, recipe };
}

/* =========================================================
   HERSTELLUNG
   ========================================================= */

/**
 * Stellt ein Rezept her. Gibt das erzeugte Item zurück (oder mehrere).
 * Der Aufrufer (ZoneServer) kümmert sich um Inventar, XP und Benachrichtigungen.
 */
export function craft({ recipeId, level = 1, rng = Math.random }) {
  const found = recipeOf(recipeId);
  if (!found) return { ok: false, reason: 'unknown_recipe' };
  const { recipe } = found;
  const makes = recipe.makes;

  // Qualität: kleine Chance auf "Meisterstück" (bessere Werte)
  const quality = rng() < 0.12 ? 'masterwork' : 'normal';

  if (makes.kind === 'equip') {
    const ilvl = Math.round(makes.ilvl * (quality === 'masterwork' ? 1.1 : 1));
    const item = makeEquipment(ilvl, { slot: makes.slot, rarity: makes.rarity, rng });
    item.crafted = true;
    item.craftedBy = 'profession';
    item.quality = quality;
    if (quality === 'masterwork') {
      item.name = 'Meisterhafte ' + item.name;
      for (const k of ['strength', 'intelligence', 'agility', 'stamina']) {
        if (item[k]) item[k] = Math.round(item[k] * 1.15);
      }
      if (item.damage) item.damage = Math.round(item.damage * 1.15);
      if (item.armor) item.armor = Math.round(item.armor * 1.15);
    }
    return { ok: true, items: [item], quality, recipe };
  }

  if (makes.kind === 'potion') {
    const count = Math.round((makes.count || 1) * (quality === 'masterwork' ? 2 : 1));
    return { ok: true, potions: { [makes.potion]: count }, quality, recipe, items: [] };
  }

  if (makes.kind === 'buff') {
    return {
      ok: true, items: [],
      buff: { stat: makes.stat, pct: makes.pct * (quality === 'masterwork' ? 1.25 : 1), seconds: makes.seconds },
      quality, recipe
    };
  }

  if (makes.kind === 'gem') {
    const gem = GEMS[makes.gemId];
    if (!gem) return { ok: false, reason: 'unknown_gem' };
    // Juwelen entstehen als vollwertige Inventargegenstände (sockets.js)
    const item = makeGemItem(gem.id);
    return { ok: true, items: item ? [item] : [], quality, recipe };
  }

  if (makes.kind === 'material') {
    const item = makeMaterial(makes.defId, Math.round((makes.count || 1) * (quality === 'masterwork' ? 2 : 1)));
    return { ok: true, items: item ? [item] : [], quality, recipe };
  }

  if (makes.kind === 'repair') {
    return { ok: true, items: [], repair: { pct: makes.pct }, quality, recipe };
  }

  return { ok: false, reason: 'unknown_result' };
}

/* =========================================================
   SAMMELN
   ========================================================= */

/**
 * Sammelausbeute an einem Knoten.
 * Höherer Berufsrang = mehr Material und Chance auf ein zweites Stück.
 */
export function gatherYield({ node, rank = 1, rng = Math.random }) {
  const mat = MATERIALS[node.type];
  if (!mat) return { ok: false, reason: 'unknown_node' };
  if (rank < 1) return { ok: false, reason: 'no_profession' };
  if (node.tier > rank + 1) {
    return { ok: false, reason: 'rank_too_low', required: node.tier - 1, rank };
  }
  const base = 1 + Math.floor(rank / 2);
  let count = base;
  if (rng() < 0.25 + rank * 0.05) count += 1;
  return { ok: true, defId: node.type, count, material: mat };
}

/* =========================================================
   ANSICHTEN
   ========================================================= */

export function professionView(player) {
  const out = [];
  for (const prof of PROFESSION_ORDER.map(id => PROFESSIONS[id])) {
    const entry = player.professions?.[prof.id];
    const learned = !!entry;
    // Ungelernte Berufe werden mit Rang 0 geliefert, damit die UI sie anbieten kann.
    const r = learned ? rankOf(prof.id, entry.xp || 0) : { rank: 0, name: '—', xp: 0, next: rankXpNeeded(1) };
    out.push({
      id: prof.id,
      name: prof.name,
      icon: prof.icon,
      color: prof.color,
      description: prof.description,
      gathers: prof.gathers,
      learned,
      rank: r.rank,
      rankName: r.name,
      maxRank: prof.maxRank,
      xp: r.xp,
      xpNext: r.next,
      recipes: prof.recipes.map(rec => ({
        id: rec.id,
        name: rec.name,
        rank: rec.rank,
        requires: rec.requires,
        makes: rec.makes,
        known: learned && r.rank >= rec.rank,
        craftable: learned && r.rank >= rec.rank
      }))
    });
  }
  return {
    professions: out,
    learnedCount: out.filter(p => p.learned).length,
    maxProfessions: 2,
    materials: materialCounts(player),
    materialList: materialList()
  };
}

/** Materialbestand im Beutel zählen. */
export function materialCounts(player) {
  const counts = {};
  for (const item of player.inv?.bag || []) {
    if (!item || !item.material) continue;
    counts[item.defId] = (counts[item.defId] || 0) + (item.count || 1);
  }
  return counts;
}

/** Alle Materialien mit Namen (für die Anzeige). */
export function materialList() {
  return MATERIAL_ORDER.map(id => ({ ...MATERIALS[id], id }));
}

export { validateItem };
