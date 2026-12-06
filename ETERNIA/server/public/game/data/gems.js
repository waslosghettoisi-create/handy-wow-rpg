/**
 * ETERNIA · game/data/gems.js
 *
 * Juwelen und Sockelfarben — gespiegelt aus `server/src/sockets.js`.
 *
 * Der Client braucht diese Daten für drei Dinge:
 *  1. Anzeige im Sockel-Fenster (welche Farbe passt wohin?)
 *  2. Werkzeugtips (welche Werte bringt ein Juwel?)
 *  3. Vorabprüfung, damit offensichtlich falsche Einsetzversuche gar nicht
 *     erst gesendet werden (der Server prüft trotzdem).
 *
 * Zahlen sind 1:1 die des Servers. Weicht hier etwas ab, ist das ein Fehler —
 * die Prüfung `tests/contract-tests.js` vergleicht die Tabellen.
 */

/** Sockelfarben und ihre Bedeutung. */
export const SOCKET_COLORS = {
  red: { id: 'red', name: 'Rot', color: '#c0392b', glow: '#ff6b5a', stat: 'Stärke' },
  blue: { id: 'blue', name: 'Blau', color: '#2b6fb0', glow: '#5ab0ff', stat: 'Intelligenz' },
  green: { id: 'green', name: 'Grün', color: '#2f8a4a', glow: '#5ce08a', stat: 'Beweglichkeit' },
  yellow: { id: 'yellow', name: 'Gelb', color: '#b8912b', glow: '#ffd85a', stat: 'Ausdauer' },
  purple: { id: 'purple', name: 'Violett', color: '#6f46b8', glow: '#b788ff', stat: 'Kritischer Treffer' },
  meta: { id: 'meta', name: 'Meta', color: '#3a3a48', glow: '#d8d8ff', stat: 'Mehrere Werte' },
  white: { id: 'white', name: 'Prismatisch', color: '#c8c8c8', glow: '#ffffff', stat: 'beliebig' }
};

export const SOCKET_COLOR_ORDER = ['red', 'blue', 'green', 'yellow', 'purple', 'meta'];

/* =========================================================
   Juwelen (15 Stück: 5 Farben × 3 Stufen)
   ========================================================= */

export const GEMS = {
  /* ---- Rot ---- */
  gem_ruby_1: { id: 'gem_ruby_1', name: 'Roher Rubin', tier: 1, color: 'red', icon: '🔴', stats: { strength: 4 }, price: 120 },
  gem_ruby_2: { id: 'gem_ruby_2', name: 'Reiner Rubin', tier: 2, color: 'red', icon: '🔴', stats: { strength: 9, stamina: 3 }, price: 480 },
  gem_ruby_3: { id: 'gem_ruby_3', name: 'Perfekter Rubin', tier: 3, color: 'red', icon: '🔴', stats: { strength: 18, stamina: 8 }, price: 1900 },

  /* ---- Blau ---- */
  gem_sapphire_1: { id: 'gem_sapphire_1', name: 'Roher Saphir', tier: 1, color: 'blue', icon: '🔵', stats: { intelligence: 4 }, price: 120 },
  gem_sapphire_2: { id: 'gem_sapphire_2', name: 'Reiner Saphir', tier: 2, color: 'blue', icon: '🔵', stats: { intelligence: 9, stamina: 3 }, price: 480 },
  gem_sapphire_3: { id: 'gem_sapphire_3', name: 'Perfekter Saphir', tier: 3, color: 'blue', icon: '🔵', stats: { intelligence: 18, stamina: 8 }, price: 1900 },

  /* ---- Grün ---- */
  gem_emerald_1: { id: 'gem_emerald_1', name: 'Roher Smaragd', tier: 1, color: 'green', icon: '🟢', stats: { agility: 4 }, price: 120 },
  gem_emerald_2: { id: 'gem_emerald_2', name: 'Reiner Smaragd', tier: 2, color: 'green', icon: '🟢', stats: { agility: 9, crit: 0.01 }, price: 480 },
  gem_emerald_3: { id: 'gem_emerald_3', name: 'Perfekter Smaragd', tier: 3, color: 'green', icon: '🟢', stats: { agility: 18, crit: 0.02 }, price: 1900 },

  /* ---- Gelb ---- */
  gem_topaz_1: { id: 'gem_topaz_1', name: 'Roher Topas', tier: 1, color: 'yellow', icon: '🟡', stats: { stamina: 5 }, price: 110 },
  gem_topaz_2: { id: 'gem_topaz_2', name: 'Reiner Topas', tier: 2, color: 'yellow', icon: '🟡', stats: { stamina: 12 }, price: 460 },
  gem_topaz_3: { id: 'gem_topaz_3', name: 'Perfekter Topas', tier: 3, color: 'yellow', icon: '🟡', stats: { stamina: 24 }, price: 1850 },

  /* ---- Violett ---- */
  gem_amethyst_1: { id: 'gem_amethyst_1', name: 'Roher Amethyst', tier: 1, color: 'purple', icon: '🟣', stats: { crit: 0.008 }, price: 140 },
  gem_amethyst_2: { id: 'gem_amethyst_2', name: 'Reiner Amethyst', tier: 2, color: 'purple', icon: '🟣', stats: { crit: 0.018, damage: 2 }, price: 520 },
  gem_amethyst_3: { id: 'gem_amethyst_3', name: 'Perfekter Amethyst', tier: 3, color: 'purple', icon: '🟣', stats: { crit: 0.035, damage: 5 }, price: 2100 }
};

/** Meta-Juwelen passen nur in Meta-Sockel. */
export const META_GEMS = {
  gem_meta_diamond: { id: 'gem_meta_diamond', name: 'Chaosdiamant', tier: 3, color: 'meta', icon: '💎', stats: { damage: 6, crit: 0.02, stamina: 6 }, price: 3200, meta: true },
  gem_meta_dusk: { id: 'gem_meta_dusk', name: 'Dämmerdiamant', tier: 3, color: 'meta', icon: '💠', stats: { intelligence: 12, mana: 20 }, price: 3000, meta: true }
};

/** Alle Juwelen (inkl. Meta) in einer Tabelle. */
export const ALL_GEMS = { ...GEMS, ...META_GEMS };
export const GEM_ORDER = Object.keys(GEMS);
export const ALL_GEM_ORDER = Object.keys(ALL_GEMS);

/* =========================================================
   Sockelfarben je Ausrüstungsteil (Server: SLOT_SOCKET_COLORS)
   ========================================================= */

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

/** Chance, dass ein Item Sockel bekommt, nach Rarität. */
export const SOCKET_CHANCE = {
  common: 0,
  uncommon: 0.25,
  rare: 0.55,
  epic: 0.85,
  legendary: 1.0,
  mythic: 1.0
};

/** Kosten, um einen Sockel wieder zu leeren (nach Sockelstufe). */
export const GRIND_COST = { 1: 120, 2: 480, 3: 1900 };

/** Zusätzlicher Sockel je Ausrüstungsteil (nur Anzeige/Planung). */
export const MAX_SOCKETS = 3;

/* =========================================================
   Funktionen
   ========================================================= */

export function gemOf(id) {
  return ALL_GEMS[id] || null;
}

/** Passt ein Juwel in einen Sockel dieser Farbe? */
export function gemFits(gemId, socketColor) {
  const gem = ALL_GEMS[gemId];
  if (!gem || !socketColor) return false;
  if (gem.meta) return socketColor === 'meta';
  if (socketColor === 'meta') return false;
  return gem.color === socketColor;
}

/** Beschrifteter Werteblock eines Juwels (für Tooltips). */
export const STAT_LABELS = {
  strength: 'Stärke',
  agility: 'Beweglichkeit',
  intelligence: 'Intelligenz',
  stamina: 'Ausdauer',
  crit: 'Kritische Trefferchance',
  damage: 'Schaden',
  mana: 'Mana',
  armor: 'Rüstung',
  hp: 'Leben'
};

const PERCENT_STATS = new Set(['crit']);

/** „+9 Stärke, +3 Ausdauer\" */
export function gemStatsText(gemId) {
  const gem = ALL_GEMS[gemId];
  if (!gem) return '';
  const parts = [];
  for (const [key, value] of Object.entries(gem.stats || {})) {
    const label = STAT_LABELS[key] || key;
    if (PERCENT_STATS.has(key)) parts.push(`+${(value * 100).toFixed(1).replace('.0', '')} % ${label}`);
    else parts.push(`+${value} ${label}`);
  }
  return parts.join(', ');
}

/** Symbol eines Sockels (leer / belegt / gesperrt). */
export function socketSymbol(color, filled = false) {
  const meta = SOCKET_COLORS[color] || SOCKET_COLORS.white;
  if (filled) return '●';
  return color === 'meta' ? '◇' : '○';
}

/** Rangname für Sockelqualität (nur Anzeige). */
export function socketTierName(tier) {
  return tier >= 3 ? 'Perfekt' : tier === 2 ? 'Rein' : 'Roh';
}

/** Werkzeugtip-Text für ein Juwel inkl. Einbauhinweis. */
export function gemTooltip(gemId) {
  const gem = ALL_GEMS[gemId];
  if (!gem) return 'Unbekanntes Juwel';
  const lines = [
    `${gem.name} (Stufe ${gem.tier})`,
    gemStatsText(gemId)
  ];
  if (gem.meta) lines.push('Passt nur in Meta-Sockel.');
  else lines.push(`Passt in ${SOCKET_COLORS[gem.color]?.name || gem.color}e Sockel.`);
  lines.push(`Händlerwert: ${gem.price} Gold`);
  return lines.join('\n');
}

/** Welche Sockelfarben kann ein Ausrüstungsteil überhaupt haben? */
export function socketPlanFor(slot) {
  return (SLOT_SOCKET_COLORS[slot] || []).slice();
}

/** Erwartungswert der Sockelzahl eines Slots bei gegebener Rarität. */
export function expectedSockets(slot, rarity = 'rare') {
  const plan = socketPlanFor(slot);
  const chance = SOCKET_CHANCE[rarity] ?? 0;
  return plan.length * chance;
}
