/**
 * ETERNIA – Sockel und Juwelen.
 *
 * Ausrüstung kann Sockelplätze haben. Juwelen liefern Attribute oder
 * Sekundärwerte und werden SERVERSEITIG in die Attributaggregation eingerechnet.
 *
 * Wichtig: Die Grundformel in `inventory.js` bleibt unverändert. Sockeljuwelen
 * werden dort als zusätzliche Attributquelle übergeben (`socketBonus`), damit
 * Client und Server dieselbe Summe bilden und bestehende Paritätstests gültig
 * bleiben. Ein Item ohne Sockel rechnet exakt wie vorher.
 *
 * Duplikatschutz: Ein Juwel kann nur einmal sitzen; Entfernen kostet Gold
 * („Schleifen“) und ist serverseitig limitiert.
 */

/* =========================================================
   JUWELEN
   ========================================================= */

/**
 * `stats` sind additive Attributboni — dieselben Schlüssel wie in
 * ATTRIBUTE_KEYS plus crit/damage/armor.
 */
import { randomUUID } from 'node:crypto';

export const GEMS = {
  /* ---- Rot (Stärke/Leben) ---- */
  gem_ruby_1: { id: 'gem_ruby_1', name: 'Roher Rubin', tier: 1, color: 'red', icon: '🔴', stats: { strength: 4 }, price: 120 },
  gem_ruby_2: { id: 'gem_ruby_2', name: 'Reiner Rubin', tier: 2, color: 'red', icon: '🔴', stats: { strength: 9, stamina: 3 }, price: 480 },
  gem_ruby_3: { id: 'gem_ruby_3', name: 'Perfekter Rubin', tier: 3, color: 'red', icon: '🔴', stats: { strength: 18, stamina: 8 }, price: 1900 },

  /* ---- Blau (Intelligenz/Mana) ---- */
  gem_sapphire_1: { id: 'gem_sapphire_1', name: 'Roher Saphir', tier: 1, color: 'blue', icon: '🔵', stats: { intelligence: 4 }, price: 120 },
  gem_sapphire_2: { id: 'gem_sapphire_2', name: 'Reiner Saphir', tier: 2, color: 'blue', icon: '🔵', stats: { intelligence: 9, stamina: 3 }, price: 480 },
  gem_sapphire_3: { id: 'gem_sapphire_3', name: 'Perfekter Saphir', tier: 3, color: 'blue', icon: '🔵', stats: { intelligence: 18, stamina: 8 }, price: 1900 },

  /* ---- Grün (Beweglichkeit/Krit) ---- */
  gem_emerald_1: { id: 'gem_emerald_1', name: 'Roher Smaragd', tier: 1, color: 'green', icon: '🟢', stats: { agility: 4 }, price: 120 },
  gem_emerald_2: { id: 'gem_emerald_2', name: 'Reiner Smaragd', tier: 2, color: 'green', icon: '🟢', stats: { agility: 9, crit: 0.01 }, price: 480 },
  gem_emerald_3: { id: 'gem_emerald_3', name: 'Perfekter Smaragd', tier: 3, color: 'green', icon: '🟢', stats: { agility: 18, crit: 0.02 }, price: 1900 },

  /* ---- Gelb (Ausdauer) ---- */
  gem_topaz_1: { id: 'gem_topaz_1', name: 'Roher Topas', tier: 1, color: 'yellow', icon: '🟡', stats: { stamina: 5 }, price: 110 },
  gem_topaz_2: { id: 'gem_topaz_2', name: 'Reiner Topas', tier: 2, color: 'yellow', icon: '🟡', stats: { stamina: 12 }, price: 460 },
  gem_topaz_3: { id: 'gem_topaz_3', name: 'Perfekter Topas', tier: 3, color: 'yellow', icon: '🟡', stats: { stamina: 24 }, price: 1850 },

  /* ---- Violett (Krit/Schaden) ---- */
  gem_amethyst_1: { id: 'gem_amethyst_1', name: 'Roher Amethyst', tier: 1, color: 'purple', icon: '🟣', stats: { crit: 0.008 }, price: 140 },
  gem_amethyst_2: { id: 'gem_amethyst_2', name: 'Reiner Amethyst', tier: 2, color: 'purple', icon: '🟣', stats: { crit: 0.018, damage: 2 }, price: 520 },
  gem_amethyst_3: { id: 'gem_amethyst_3', name: 'Perfekter Amethyst', tier: 3, color: 'purple', icon: '🟣', stats: { crit: 0.035, damage: 5 }, price: 2100 },

  /* ---- Meta (nur in Meta-Sockeln) ---- */
  gem_meta_diamond: { id: 'gem_meta_diamond', name: 'Chaosdiamant', tier: 3, color: 'meta', icon: '💎', stats: { damage: 6, crit: 0.02, stamina: 6 }, price: 3200, meta: true },
  gem_meta_dusk: { id: 'gem_meta_dusk', name: 'Dämmerdiamant', tier: 3, color: 'meta', icon: '💠', stats: { intelligence: 12, mana: 20 }, price: 3000, meta: true }
};

export const GEM_ORDER = Object.keys(GEMS);

export function gemOf(id) {
  return GEMS[id] || null;
}

/* =========================================================
   SOCKEL
   ========================================================= */

/**
 * Sockelfarbe eines Slots. Wird bei der Item-Erzeugung nachgeschlagen,
 * damit die Sockelplanung deterministisch und prüfbar bleibt.
 */
export const SLOT_SOCKET_COLORS = {
  weapon: ['red', 'red', 'meta'],
  chest: ['red', 'blue', 'yellow'],
  helm: ['meta', 'red'],
  legs: ['blue', 'yellow'],
  gloves: ['green', 'red'],
  boots: ['green', 'yellow'],
  ring: ['red', 'green'],
  amulet: ['blue', 'purple']
};

/**
 * Sockelplan für ein Item.
 * `item.sockets` ist ein Array von Farbstrings ('' = leer nicht möglich).
 * `spent: true` = mit "Sockel-Aufwand" erzeugt (mehr Juwelen möglich).
 */
export function socketsForSlot(slot, { rarity = 'common', rng = Math.random } = {}) {
  const base = SLOT_SOCKET_COLORS[slot];
  if (!base) return [];
  // Chance auf Sockel steigt mit Rarität
  const chance = { common: 0.0, uncommon: 0.25, rare: 0.55, epic: 0.85, legendary: 1.0, mythic: 1.0 }[rarity] ?? 0;
  const out = [];
  for (const color of base) {
    if (rng() < chance) out.push(color);
  }
  return out;
}

/** Kann dieses Juwel in diesen Sockel? */
export function gemFitsSocket(gem, socketColor) {
  if (!gem || !socketColor) return false;
  if (gem.meta) return socketColor === 'meta';
  if (socketColor === 'meta') return false;
  // Farben müssen passen oder der Sockel ist "prismatisch" (nicht implementiert)
  return gem.color === socketColor;
}

/** Sockelzustand eines Items: welche Juwelen sitzen wo? */
export function socketsOf(item, playerSockets) {
  const sockets = Array.isArray(item?.sockets) ? item.sockets : [];
  if (!sockets.length) return [];
  const gid = itemUid(item);
  const placed = (playerSockets || {})[gid] || [];
  return sockets.map((color, index) => ({
    index,
    color,
    gemId: placed[index] || null,
    gem: placed[index] ? GEMS[placed[index]] || null : null
  }));
}

/**
 * Stabile Item-ID für die Zuordnung Sockel → Item.
 * Fällt auf Name+Slot zurück, wenn kein `uid` vorhanden ist (alte Spielstände).
 */
export function itemUid(item) {
  if (!item) return null;
  if (item.uid) return item.uid;
  return `${item.slot || 'item'}:${item.name || 'unbekannt'}`;
}

/* =========================================================
   ANWENDUNG
   ========================================================= */

/**
 * Summierte Juwelenboni aller ausgerüsteten Items.
 * Rückgabe: { strength, intelligence, agility, stamina, damage, armor, crit, mana }
 */
export function socketBonus(equippedItems, playerSockets) {
  const out = { strength: 0, intelligence: 0, agility: 0, stamina: 0, damage: 0, armor: 0, crit: 0, mana: 0 };
  if (!equippedItems || !playerSockets) return out;
  for (const item of equippedItems) {
    if (!item) continue;
    const state = socketsOf(item, playerSockets);
    for (const entry of state) {
      if (!entry.gem) continue;
      for (const [k, v] of Object.entries(entry.gem.stats)) {
        if (out[k] === undefined) out[k] = 0;
        out[k] += v;
      }
    }
  }
  // Werte auf sinnvolle Genauigkeit runden (Krit ist dezimal)
  out.crit = Math.round(out.crit * 1000) / 1000;
  return out;
}

/** Sockelstatus eines Items für den Client. */
export function jewelView(item, playerSockets) {
  const sockets = socketsOf(item, playerSockets);
  return {
    uid: itemUid(item),
    name: item?.name || null,
    slot: item?.slot || null,
    sockets: sockets.map(s => ({
      index: s.index,
      color: s.color,
      gemId: s.gemId,
      gemName: s.gem?.name || null,
      gemIcon: s.gem?.icon || null,
      stats: s.gem?.stats || null
    })),
    freeSockets: sockets.filter(s => !s.gemId).length
  };
}

/* =========================================================
   EIN-/AUSBAU (servergeprüft)
   ========================================================= */

export function insertGem({ item, playerSockets, socketIndex, gemId }) {
  const gem = GEMS[gemId];
  if (!gem) return { ok: false, reason: 'unknown_gem' };
  const sockets = Array.isArray(item?.sockets) ? item.sockets : [];
  if (socketIndex < 0 || socketIndex >= sockets.length) return { ok: false, reason: 'no_such_socket' };
  const uid = itemUid(item);
  const placed = [...((playerSockets || {})[uid] || [])];
  if (placed[socketIndex]) return { ok: false, reason: 'socket_occupied' };
  if (!gemFitsSocket(gem, sockets[socketIndex])) {
    return { ok: false, reason: 'wrong_color', socketColor: sockets[socketIndex], gemColor: gem.color };
  }
  placed[socketIndex] = gemId;
  const next = { ...(playerSockets || {}), [uid]: placed };
  return { ok: true, sockets: next, uid };
}

export function removeGem({ item, playerSockets, socketIndex }) {
  const uid = itemUid(item);
  const placed = [...((playerSockets || {})[uid] || [])];
  if (!placed[socketIndex]) return { ok: false, reason: 'socket_empty' };
  const gemId = placed[socketIndex];
  placed[socketIndex] = null;
  const next = { ...(playerSockets || {}), [uid]: placed };
  return { ok: true, sockets: next, gemId, uid };
}

/**
 * Kosten, um ein Juwel wieder zu entfernen ("schleifen").
 * Steigt mit Juwelenstufe — verhindert kostenloses Umsockeln im Kampf.
 */
/**
 * Erzeugt ein Juwel als Inventargegenstand (Beute, Handel, Ausbau).
 * Die Item-ID folgt der Konvention aus `items.js` ('i' + UUID), damit
 * `validateItem` und das Inventar Juwelen wie jeden anderen Gegenstand behandeln.
 */
export function makeGemItem(gemId) {
  const gem = GEMS[gemId];
  if (!gem) return null;
  return {
    itemId: 'i' + randomUUID().slice(0, 18) + '-0',
    uid: 'g_' + gemId + '_' + Math.random().toString(36).slice(2, 8),
    gemId,
    name: gem.name,
    description: `Juwel (Stufe ${gem.tier}${gem.meta ? ', Meta' : ''})`,
    kind: 'gem',
    type: 'gem',
    slot: null,
    rarity: gem.tier >= 3 ? 'epic' : gem.tier === 2 ? 'rare' : 'uncommon',
    rarityName: gem.tier >= 3 ? 'Episch' : gem.tier === 2 ? 'Selten' : 'Ungewöhnlich',
    tier: gem.tier,
    ilvl: 1,
    levelReq: 1,
    stackSize: 1,
    count: 1,
    icon: gem.icon,
    color: gem.color,
    stats: gem.stats,
    sellValue: Math.round(gem.price * 0.25),
    durability: 0,
    maxDurability: 0
  };
}

export function grindCost(gemId, baseCost = 25) {
  const gem = GEMS[gemId];
  if (!gem) return baseCost;
  return Math.round(baseCost * gem.tier);
}

/* =========================================================
   JUWELEN ALS BEUTE
   ========================================================= */

/**
 * Würfelt ein Juwel passend zu Schwierigkeit/Level.
 * Wird von Dungeon- und Raid-Beute sowie vom Händler genutzt.
 */
export function rollGem({ level = 1, luck = 0, rng = Math.random } = {}) {
  const tier = level >= 60 ? 3 : level >= 30 ? 2 : 1;
  // Meta-Steine nur mit Glück (Bosse, hohe Schwierigkeit)
  if (rng() < 0.06 + luck * 0.05) {
    const metas = GEM_ORDER.filter(id => GEMS[id].meta);
    return GEMS[metas[Math.floor(rng() * metas.length)]];
  }
  const colors = ['red', 'blue', 'green', 'yellow', 'purple'];
  const color = colors[Math.floor(rng() * colors.length)];
  const match = GEM_ORDER.filter(id => GEMS[id].color === color && GEMS[id].tier === tier);
  if (!match.length) return GEMS.gem_ruby_1;
  return GEMS[match[Math.floor(rng() * match.length)]];
}

/** Alle Juwelen einer Stufe (für Händlerlisten). */
export function gemsOfTier(tier) {
  return GEM_ORDER.map(id => GEMS[id]).filter(g => g.tier === tier);
}
