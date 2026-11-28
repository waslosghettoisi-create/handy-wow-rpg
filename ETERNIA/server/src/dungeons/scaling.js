/**
 * ETERNIA – Dungeon-Skalierung.
 *
 * Wandelt Vorlagen (Mobs, Bosse) + Schwierigkeitsgrad + Spieleranzahl in
 * konkrete Kampfwerte um. Reine Funktionen, keine Zustände, kein RNG-Zustand
 * außer dem übergebenen `rng` — dadurch vollständig testbar.
 */

import { DIFFICULTIES } from './definitions.js';

/** Gruppengröße beeinflusst Gegner-Leben (Schaden bleibt pro Treffer gleich). */
export function groupScaling(groupSize) {
  const n = Math.max(1, Math.min(5, Number(groupSize) || 1));
  // 1 Spieler: 1.0 · 2: 1.55 · 3: 2.0 · 5: 2.9
  return 1 + (n - 1) * 0.475;
}

/**
 * Skalierte Gegnerwerte.
 * @param {object} tpl Vorlage aus MOB_TEMPLATES
 * @param {string} difficultyId
 * @param {number} groupSize
 * @param {number} dungeonLevel Referenzlevel des Dungeons (recommendedLevel)
 */
export function scaleMob(tpl, difficultyId, groupSize = 1, dungeonLevel = 1) {
  const diff = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  const g = groupScaling(groupSize);
  // Instanz-Stufe: Gegner wachsen mit dem Dungeon-Level, nicht mit dem Spieler
  // (kein Herunterskalieren für Twinks).
  const levelFactor = 1 + Math.max(0, dungeonLevel - 2) * 0.08;

  return {
    ...tpl,
    maxHp: Math.round(tpl.hp * diff.hpMult * g * levelFactor),
    hp: Math.round(tpl.hp * diff.hpMult * g * levelFactor),
    dmg: Math.round(tpl.dmg * diff.dmgMult * (0.85 + levelFactor * 0.15)),
    speed: tpl.speed,
    range: tpl.range,
    atkCd: tpl.atkCd,
    aggro: tpl.aggro,
    xp: Math.round(tpl.xp * diff.xpMult),
    goldMult: diff.goldMult,
    elite: !!tpl.elite
  };
}

/**
 * Skalierte Bosswerte.
 * Bosse bekommen zusätzlich `enrageAt` (Lebensanteil) und `mechanicCount`,
 * damit höhere Schwierigkeiten tatsächlich mehr Muster abspielen.
 */
export function scaleBoss(tpl, difficultyId, groupSize = 1, dungeonLevel = 1) {
  const diff = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  const g = groupScaling(groupSize);
  const levelFactor = 1 + Math.max(0, dungeonLevel - 2) * 0.06;

  const patterns = tpl.patterns.filter(p => p !== 'enrage');
  // Mehr Mechaniken bei höherer Schwierigkeit (mind. 2 Muster bleiben immer)
  const keep = Math.min(patterns.length, 2 + diff.extraMechanics);
  const activePatterns = [...patterns.slice(0, keep), 'enrage'];

  return {
    ...tpl,
    maxHp: Math.round(tpl.hp * diff.hpMult * g * levelFactor),
    hp: Math.round(tpl.hp * diff.hpMult * g * levelFactor),
    dmg: Math.round(tpl.dmg * diff.dmgMult),
    xp: Math.round(tpl.xp * diff.xpMult),
    goldMult: diff.goldMult,
    lootMult: diff.lootMult,
    patterns: activePatterns,
    mechanicCount: activePatterns.length,
    // Enrage: Hölle früher (35 %), Normal später (20 %)
    enrageAt: [0.20, 0.25, 0.30, 0.35][diff.order] || 0.2,
    enrageSpeed: diff.enrageSpeed,
    phaseThresholds: [0.66, 0.33],   // Phasenwechsel bei 66 % und 33 %
    minLevel: diff.minLevel
  };
}

/** Garantierte Belohnung am Dungeon-Ende (pro Spieler). */
export function completionReward(dungeon, difficultyId) {
  const diff = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  return {
    xp: Math.round(dungeon.rewards.xp * diff.xpMult),
    gold: Math.round(dungeon.rewards.gold * diff.goldMult),
    itemCount: diff.rewardItemCount
  };
}

/**
 * Auswahl der Boss-Loot-Gegenstände für einen Schwierigkeitsgrad.
 * Regel: normale Schwierigkeit → 1 garantierter Gegenstand,
 * höhere → mehr; legendär/mythisch erst ab Albtraum/Hölle zusätzlich.
 */
export function bossLootPlan(dungeon, difficultyId) {
  const diff = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  const pool = dungeon.bossLoot;
  const plan = [];
  plan.push({ ...pool[0] });                                  // immer das erste (Epic)
  if (diff.order >= 1) plan.push({ ...pool[1] });              // Schwer: zweiter
  if (diff.order >= 2) plan.push({ ...pool[2] });              // Albtraum: legendary
  if (diff.order >= 3) plan.push({ ...pool[2], rarity: 'mythic', name: pool[2].name + ' (Mythisch)' });
  return plan;
}
