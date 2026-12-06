/**
 * ETERNIA · game/data/recipes.js
 *
 * Rezepte und Berufe für die Handwerks-UI.
 *
 * Quelle der Wahrheit bleibt `server/src/professions.js`: dort stehen die
 * fünf Berufe mit je fünf Rezepten (Rang 1–5). Diese Datei spiegelt sie für
 * die Anzeige und ergänzt Darstellungsdaten (Symbol, Farbe, Beschreibung,
 * Animation). Werte wie Materialbedarf und Ausbeute sind 1:1 übernommen.
 */

export const PROFESSIONS = {
  schmiedekunst: {
    id: 'schmiedekunst', name: 'Schmiedekunst', icon: '🔨', color: '#f97316',
    gathers: 'ore', maxRank: 5,
    description: 'Waffen und Rüstung aus Erz. Repariert Ausrüstung im Feld.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    station: 'amboss', animation: 'hammer', sound: 'smith',
    flavor: 'Der Amboss singt in vier Tonlagen. Der Schmied antwortet in dreien.'
  },
  alchemie: {
    id: 'alchemie', name: 'Alchemie', icon: '⚗️', color: '#a855f7',
    gathers: 'herb', maxRank: 5,
    description: 'Tränke, Elixiere und Gifte aus Kräutern.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    station: 'kessel', animation: 'stir', sound: 'bubble',
    flavor: 'Alles ist Chemie. Auch Mut. Besonders Mut.'
  },
  lederverarbeitung: {
    id: 'lederverarbeitung', name: 'Lederverarbeitung', icon: '🧵', color: '#84cc16',
    gathers: 'hide', maxRank: 5,
    description: 'Leichte Rüstung aus Fellen und Häuten.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    station: 'gerberbank', animation: 'stitch', sound: 'leather',
    flavor: 'Jede Haut hat eine Form. Man muss sie nur überreden.'
  },
  verzauberung: {
    id: 'verzauberung', name: 'Verzauberung', icon: '✨', color: '#38bdf8',
    gathers: 'essenz', maxRank: 5,
    description: 'Juwelen und magische Verstärkungen aus Essenzen.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    station: 'verzauberungstisch', animation: 'channel', sound: 'magic',
    flavor: 'Ein Gegenstand will nicht verzaubert werden. Deshalb dauert es so lange.'
  },
  kraeuterkunde: {
    id: 'kraeuterkunde', name: 'Kräuterkunde', icon: '🌿', color: '#22c55e',
    gathers: 'herb', maxRank: 5,
    description: 'Salben, Tees und Bündel für Heilung und Ausdauer.',
    ranks: ['Lehrling', 'Geselle', 'Fachmann', 'Meister', 'Großmeister'],
    station: 'kraeutertisch', animation: 'grind', sound: 'herb',
    flavor: 'Man muss die Pflanze fragen. Und ihr dann trotzdem die Blätter nehmen.'
  }
};

export const PROFESSION_ORDER = ['schmiedekunst', 'alchemie', 'lederverarbeitung', 'verzauberung', 'kraeuterkunde'];

/**
 * Rezepte. `requires` = Materialbedarf, `makes` = Ergebnis (1:1 Server).
 * `bonus` = Chance auf Zusatzware (nur Anzeige, Server entscheidet).
 */
export const RECIPES = {
  /* ---------------- Schmiedekunst ---------------- */
  smith_klinge_1: {
    id: 'smith_klinge_1', name: 'Kupferklinge', profession: 'schmiedekunst', rank: 1,
    requires: { ore_copper: 4 },
    makes: { kind: 'equip', slot: 'weapon', ilvl: 6, rarity: 'uncommon' },
    time: 4, icon: '🗡', bonus: { chance: 0.1, item: 'ore_iron' },
    desc: 'Eine einfache Klinge für Anfänger. Reicht gegen Wölfe.'
  },
  smith_helm_1: {
    id: 'smith_helm_1', name: 'Eisenhelm', profession: 'schmiedekunst', rank: 2,
    requires: { ore_iron: 5, ore_copper: 2 },
    makes: { kind: 'equip', slot: 'helm', ilvl: 22, rarity: 'rare' },
    time: 6, icon: '⛑', bonus: { chance: 0.08, item: 'ironArmor' },
    desc: 'Klobig, aber er schützt den Kopf. Das ist mehr, als die meisten haben.'
  },
  smith_platte_2: {
    id: 'smith_platte_2', name: 'Mithrilplatte', profession: 'schmiedekunst', rank: 3,
    requires: { ore_mithril: 6, ore_iron: 3 },
    makes: { kind: 'equip', slot: 'chest', ilvl: 48, rarity: 'epic' },
    time: 9, icon: '🥋', bonus: { chance: 0.06, item: 'ore_obsidian' },
    desc: 'So leicht, dass man sie beim Anziehen fast vergisst.'
  },
  smith_klinge_3: {
    id: 'smith_klinge_3', name: 'Obsidianklinge', profession: 'schmiedekunst', rank: 4,
    requires: { ore_obsidian: 8, ore_mithril: 4 },
    makes: { kind: 'equip', slot: 'weapon', ilvl: 76, rarity: 'legendary' },
    time: 12, icon: '⚔', bonus: { chance: 0.05, item: 'glowkern' },
    desc: 'Die Klinge ist schwarz. Der Rand ist nicht zu sehen, bis er schneidet.'
  },
  smith_repair: {
    id: 'smith_repair', name: 'Feldreparatur', profession: 'schmiedekunst', rank: 1,
    requires: { ore_copper: 2 },
    makes: { kind: 'repair', pct: 0.25 },
    time: 2, icon: '🧰',
    desc: 'Setzt 25 % Haltbarkeit aller Ausrüstungsteile wieder instand.'
  },

  /* ---------------- Alchemie ---------------- */
  alch_trank_1: {
    id: 'alch_trank_1', name: 'Heiltrank', profession: 'alchemie', rank: 1,
    requires: { herb_silberblatt: 3 },
    makes: { kind: 'potion', potion: 'hp', count: 2 },
    time: 3, icon: '🧪', bonus: { chance: 0.12, item: 'herb_mondblute' },
    desc: 'Zwei Tränke. Riecht nach Minze, wirkt nach Eisen.'
  },
  alch_mana_1: {
    id: 'alch_mana_1', name: 'Manatrank', profession: 'alchemie', rank: 1,
    requires: { herb_silberblatt: 2, essenz_gering: 1 },
    makes: { kind: 'potion', potion: 'mana', count: 2 },
    time: 3, icon: '🔮', bonus: { chance: 0.1, item: 'herb_silberblatt' },
    desc: 'Er singt leise im Glas. Nicht jeder hört es gerne.'
  },
  alch_elixier_2: {
    id: 'alch_elixier_2', name: 'Elixier der Stärke', profession: 'alchemie', rank: 2,
    requires: { herb_mondblute: 4, essenz_mächtig: 2 },
    makes: { kind: 'elixier', effect: 'strength', duration: 1800 },
    time: 5, icon: '🧴', bonus: { chance: 0.1, item: 'essenz_gering' },
    desc: 'Dreißig Minuten lang fühlt sich alles leichter an. Auch Verantwortung.'
  },
  alch_elixier_3: {
    id: 'alch_elixier_3', name: 'Elixier der Klarheit', profession: 'alchemie', rank: 3,
    requires: { herb_schattendorn: 5, essenz_mächtig: 3 },
    makes: { kind: 'elixier', effect: 'intelligence', duration: 1800 },
    time: 7, icon: '💙', bonus: { chance: 0.08, item: 'essenz_ewig' },
    desc: 'Man denkt schneller. Man zweifelt auch schneller.'
  },
  alch_gift_4: {
    id: 'alch_gift_4', name: 'Todestropfen', profession: 'alchemie', rank: 4,
    requires: { herb_schattendorn: 6, herb_sternenwurz: 2, essenz_ewig: 2 },
    makes: { kind: 'poison', damage: 120, duration: 12 },
    time: 9, icon: '☠', bonus: { chance: 0.05, item: 'giftdrüse' },
    desc: 'Ein Tropfen auf die Klinge. Ein Tropfen zu viel, ein Grab zu wenig.'
  },

  /* ---------------- Lederverarbeitung ---------------- */
  lw_stiefel_1: {
    id: 'lw_stiefel_1', name: 'Ledersenkel', profession: 'lederverarbeitung', rank: 1,
    requires: { hide_leicht: 4 },
    makes: { kind: 'equip', slot: 'boots', ilvl: 8, rarity: 'uncommon' },
    time: 3, icon: '👢', bonus: { chance: 0.1, item: 'hide_schwer' },
    desc: 'Ein Paar Stiefel, das nicht nach Ashenmoor riecht. Also: noch nicht.'
  },
  lw_handschuhe_2: {
    id: 'lw_handschuhe_2', name: 'Flinke Handschuhe', profession: 'lederverarbeitung', rank: 2,
    requires: { hide_schwer: 5, hide_leicht: 3 },
    makes: { kind: 'equip', slot: 'gloves', ilvl: 24, rarity: 'rare' },
    time: 5, icon: '🧤', bonus: { chance: 0.08, item: 'hide_phantom' },
    desc: 'So dünn, dass man die Finger sieht. So fest, dass man sie nicht merkt.'
  },
  lw_legs_3: {
    id: 'lw_legs_3', name: 'Schattenhose', profession: 'lederverarbeitung', rank: 3,
    requires: { hide_schwer: 4, hide_phantom: 3 },
    makes: { kind: 'equip', slot: 'legs', ilvl: 46, rarity: 'epic' },
    time: 7, icon: '👖', bonus: { chance: 0.07, item: 'hide_drache' },
    desc: 'Sie raschelt nicht. Das ist der ganze Trick.'
  },
  lw_amulett_4: {
    id: 'lw_amulett_4', name: 'Drachenzungen-Kette', profession: 'lederverarbeitung', rank: 4,
    requires: { hide_drache: 4, hide_phantom: 2 },
    makes: { kind: 'equip', slot: 'amulet', ilvl: 70, rarity: 'legendary' },
    time: 10, icon: '📿', bonus: { chance: 0.05, item: 'gem_diamond_2' },
    desc: 'Aus Zungen, die nie gelogen haben.'
  },
  lw_ruestung_5: {
    id: 'lw_ruestung_5', name: 'Drachenhautpanzer', profession: 'lederverarbeitung', rank: 5,
    requires: { hide_drache: 8, hide_phantom: 4, essenz_ewig: 3 },
    makes: { kind: 'equip', slot: 'chest', ilvl: 92, rarity: 'mythic' },
    time: 14, icon: '🥋', bonus: { chance: 0.04, item: 'vermithrasHerz' },
    desc: 'Aus der Haut einer Königin. Sie hätte es fast gemerkt.'
  },

  /* ---------------- Verzauberung ---------------- */
  verz_rubin_1: {
    id: 'verz_rubin_1', name: 'Rubin schleifen', profession: 'verzauberung', rank: 1,
    requires: { essenz_gering: 3 },
    makes: { kind: 'gem', gem: 'gem_ruby_1' },
    time: 3, icon: '🔴',
    desc: 'Schleifen ist Weglassen. Man muss wissen, was weg muss.'
  },
  verz_saphir_2: {
    id: 'verz_saphir_2', name: 'Saphir schleifen', profession: 'verzauberung', rank: 2,
    requires: { essenz_mächtig: 3, gem_sapphire_1: 1 },
    makes: { kind: 'gem', gem: 'gem_sapphire_2' },
    time: 5, icon: '🔵',
    desc: 'Aus einem Rohstein wird ein Versprechen.'
  },
  verz_amet_3: {
    id: 'verz_amet_3', name: 'Amethyst brennen', profession: 'verzauberung', rank: 3,
    requires: { essenz_ewig: 3, essenz_mächtig: 2 },
    makes: { kind: 'gem', gem: 'gem_amethyst_3' },
    time: 7, icon: '🟣',
    desc: 'Man brennt Essenz in den Stein. Der Stein brennt zurück.'
  },
  verz_meta_4: {
    id: 'verz_meta_4', name: 'Metajuwei in Fassung', profession: 'verzauberung', rank: 4,
    requires: { gem_diamond_2: 1, essenz_ewig: 4 },
    makes: { kind: 'socket-stone', ability: 'changeSocket' },
    time: 9, icon: '💎',
    desc: 'Ändert eine Sockelfarbe. Nicht, wie es funktioniert. Dass es sich lohnt.'
  },
  verz_rubin_5: {
    id: 'verz_rubin_5', name: 'Perfekter Rubin', profession: 'verzauberung', rank: 5,
    requires: { essenz_ewig: 6, gem_ruby_2: 2 },
    makes: { kind: 'gem', gem: 'gem_ruby_3' },
    time: 12, icon: '🔺',
    desc: 'Man kann einen Rubin nicht verbessern. Man kann nur den Fehler suchen.'
  },

  /* ---------------- Kräuterkunde ---------------- */
  kraeuter_buendel: {
    id: 'kraeuter_buendel', name: 'Kräuterbündel', profession: 'kraeuterkunde', rank: 1,
    requires: { herb_silberblatt: 5 },
    makes: { kind: 'consumable', item: 'salveKlein', count: 2 },
    time: 2, icon: '🌿',
    desc: 'Getrocknete Kräuter halten länger als frische. Sie gehen aber nicht auf.'
  },
  kraeuter_extrakt: {
    id: 'kraeuter_extrakt', name: 'Kräuterextrakt', profession: 'kraeuterkunde', rank: 2,
    requires: { herb_mondblute: 4, essenz_gering: 1 },
    makes: { kind: 'consumable', item: 'elixierKlein', count: 1 },
    time: 4, icon: '💧',
    desc: 'Der Extrakt schmeckt nicht. Dafür heilt er nicht schlecht.'
  },
  kraeuter_salbe_3: {
    id: 'kraeuter_salbe_3', name: 'Mondsalbe', profession: 'kraeuterkunde', rank: 3,
    requires: { herb_mondblute: 6, herb_schattendorn: 2 },
    makes: { kind: 'consumable', item: 'salveMoon', count: 1 },
    time: 6, icon: '🫙',
    desc: 'Sie leuchtet, wenn man sie nicht braucht. Sie leuchtet heller, wenn man sie braucht.'
  },
  kraeuter_tee_4: {
    id: 'kraeuter_tee_4', name: 'Sternentee', profession: 'kraeuterkunde', rank: 4,
    requires: { herb_sternenwurz: 3, herb_mondblute: 3 },
    makes: { kind: 'buff', effect: 'regeneration', duration: 3600 },
    time: 8, icon: '🍵',
    desc: 'Ein Tee, der eine Stunde lang das Leben süßer macht. Und schneller.'
  },
  kraeuter_bund_5: {
    id: 'kraeuter_bund_5', name: 'Großmeisterbund', profession: 'kraeuterkunde', rank: 5,
    requires: { herb_sternenwurz: 8, herb_schattendorn: 6, essenz_ewig: 2 },
    makes: { kind: 'buff', effect: 'masterwork', duration: 7200 },
    time: 12, icon: '⚘',
    desc: 'Ein Bündel, das man besser nicht mit Wasser in Berührung bringt.'
  }
};

export const RECIPE_ORDER = Object.keys(RECIPES);

/* =========================================================
   Hilfsfunktionen
   ========================================================= */

export function profession(id) {
  return PROFESSIONS[id] || null;
}

export function recipesOf(professionId) {
  return RECIPE_ORDER.map(id => RECIPES[id]).filter(r => r.profession === professionId);
}

export function recipe(id) {
  return RECIPES[id] || null;
}

export function rankName(professionId, rank) {
  const p = PROFESSIONS[professionId];
  if (!p) return 'Unbekannt';
  return p.ranks[Math.max(0, Math.min(p.ranks.length - 1, rank - 1))];
}

/** Prüft Materialbedarf (nur Anzeige). */
export function canCraftClient(recipeDef, materials) {
  if (!recipeDef) return { ok: false, missing: [] };
  const missing = [];
  for (const [mat, need] of Object.entries(recipeDef.requires)) {
    const have = materials[mat] || 0;
    if (have < need) missing.push({ mat, need, have, missing: need - have });
  }
  return { ok: missing.length === 0, missing };
}

/** Ergebnisbeschreibung für die UI. */
export function makeText(recipeDef) {
  if (!recipeDef) return '';
  const m = recipeDef.makes;
  switch (m.kind) {
    case 'equip': return `Ausrüstung: ${m.slot}, Stufe ${m.ilvl}, ${m.rarity}`;
    case 'potion': return `${m.count}× ${m.potion === 'hp' ? 'Heiltrank' : 'Manatrank'}`;
    case 'gem': return `Juwel: ${m.gem}`;
    case 'elixier': return `Elixier: ${m.effect} (${Math.round(m.duration / 60)} min)`;
    case 'repair': return `Reparatur: ${Math.round(m.pct * 100)} %`;
    case 'poison': return `Gift: ${m.damage} über ${m.duration} s`;
    case 'consumable': return `${m.count}× ${m.item}`;
    case 'buff': return `Stärkung: ${m.effect} (${Math.round(m.duration / 60)} min)`;
    default: return m.kind;
  }
}

/** Sortiert Rezepte nach Rang, dann Name. */
export function sortedRecipes(professionId) {
  return recipesOf(professionId).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'de'));
}

/** Welche Materialien braucht ein Beruf insgesamt? (Einkaufsliste) */
export function shoppingList(professionId, ranks = 5) {
  const totals = {};
  for (const r of recipesOf(professionId)) {
    if (r.rank > ranks) continue;
    for (const [mat, n] of Object.entries(r.requires)) {
      totals[mat] = (totals[mat] || 0) + n;
    }
  }
  return totals;
}
