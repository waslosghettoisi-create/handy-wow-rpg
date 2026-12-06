/**
 * ETERNIA – gemeinsame Inhalts-Registry für Dungeons UND Raids.
 *
 * Dungeons (5 Spieler) und Raids (10/20 Spieler) teilen sich die komplette
 * Instanz-Maschine. Damit das ohne Fallunterscheidungen überall funktioniert,
 * gibt es genau eine Stelle, an der Inhalte nachgeschlagen werden:
 *
 *   contentOf(id)   → Dungeon- oder Raid-Definition
 *   bossOf(key)     → Boss-Vorlage (Zwischen-/Endboss)
 *   mobOf(type)     → Gegner-Vorlage
 *   isRaid(id)      → steuert Skalierung, Gruppengröße, Belohnung
 *
 * Kein Zustand, keine Seiteneffekte — reine Nachschlagefunktionen.
 */

import { DUNGEONS, BOSS_TEMPLATES, MOB_TEMPLATES } from './definitions.js';
import { RAID_TEMPLATES, RAID_BOSS_TEMPLATES, RAID_MOB_TEMPLATES } from './raids.js';

/** Alle instanzierbaren Inhalte (Dungeon + Raid) in einer Map. */
export const CONTENT = { ...DUNGEONS, ...RAID_TEMPLATES };

/** Alle Boss-Vorlagen beider Größenordnungen. */
export const ALL_BOSSES = { ...BOSS_TEMPLATES, ...RAID_BOSS_TEMPLATES };

/** Alle Gegner-Vorlagen beider Größenordnungen. */
export const ALL_MOBS = { ...MOB_TEMPLATES, ...RAID_MOB_TEMPLATES };

/** Dungeon zuerst (gleiche Reihenfolge wie in der Auswahl), dann Raids. */
export const CONTENT_ORDER = [...Object.keys(DUNGEONS), ...Object.keys(RAID_TEMPLATES)];

export function contentOf(id) {
  return CONTENT[id] || null;
}

export function isRaid(id) {
  const c = CONTENT[id];
  return !!c && c.kind === 'raid';
}

/** 'raid' | 'dungeon' — steuert die Skalierung. */
export function kindOf(id) {
  return isRaid(id) ? 'raid' : 'dungeon';
}

export function bossOf(key) {
  return ALL_BOSSES[key] || null;
}

export function mobOf(type) {
  return ALL_MOBS[type] || null;
}

/**
 * Boss-Kette eines Inhalts.
 * Dungeon = ein Boss, Raid = mehrere Bosse in fester Reihenfolge.
 * Der letzte Eintrag ist immer der Endboss (dort gibt es die Abschlussbelohnung).
 */
export function bossChainOf(id) {
  const c = CONTENT[id];
  if (!c) return [];
  return c.bossOrder && c.bossOrder.length ? [...c.bossOrder] : [c.bossKey];
}

/**
 * Kompakter Eintrag für die Client-Auswahl.
 * Raids setzen `kind: 'raid'`, `bosses` (Kette) und `groupSizes: [10] / [20]`.
 */
export function contentListEntry(c) {
  const bosses = bossChainOf(c.id).map(bossOf).filter(Boolean);
  const main = bosses[0];
  return {
    id: c.id,
    kind: c.kind || 'dungeon',
    name: c.name,
    shortName: c.shortName,
    minLevel: c.minLevel,
    recommendedLevel: c.recommendedLevel,
    groupSizes: c.groupSizes,
    atmosphere: c.atmosphere,
    rooms: c.rooms.length,
    totalMobs: c.rooms.reduce((n, r) => n + r.mobs.reduce((m, mob) => m + mob.count, 0), 0),
    bossCount: bosses.length,
    bosses: bosses.map(b => ({ name: b.name, title: b.title, patterns: b.patterns.length })),
    boss: { name: main.name, title: main.title, patterns: main.patterns.length, mechanics: main.mechanics },
    rewards: c.rewards,
    bossLoot: c.bossLoot
  };
}
