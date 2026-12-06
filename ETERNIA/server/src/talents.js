/**
 * ETERNIA – Talente und Spezialisierungen.
 *
 * Jede Klasse hat DREI Spezialisierungen ("specs"). Jede Spec ist ein Baum aus
 * sechs Talenten in drei Tiers. Talente sind reine Datenbeschreibungen; die
 * Wirkung wird an genau zwei Stellen angewendet:
 *
 *   1. `deriveTalentStats()` – passive Werte (Schaden, Leben, Krit, …)
 *      wird in `Player.recalcStats()` NACH der normalen Attributsrechnung addiert.
 *   2. `unlockedActiveSkills()` – aktive Fähigkeiten, die als extra Skill-Slot
 *      über der eigentlichen Klassenleiste liegen. `ZoneServer.useSkill` prüft
 *      sie mit derselben Autorität wie Klassenskills (Mana, Cooldown, Reichweite).
 *
 * Wichtig für die Parität zu Unity: Die Formeln in `inventory.js`
 * (`deriveStats`) bleiben UNVERÄNDERT. Talente kommen als klar getrennter
 * zweiter Schritt obendrauf. Ein Charakter ohne geskillte Talente rechnet
 * exakt wie vorher — deshalb bleiben alle bestehenden Paritätstests gültig.
 *
 * Alles serverseitig autoritativ: Der Client schickt nur "lerne Talent X",
 * der Server prüft Punkte, Voraussetzungen, Maximalränge und Spec-Zugehörigkeit.
 */

/* =========================================================
   RAHMEN
   ========================================================= */

export const TALENT_RULES = {
  // Ein Talentpunkt alle 2 Stufen ab Stufe 1 (Stufe 100 → 50 Punkte)
  pointsPerLevels: 2,
  // Ab dieser Stufe darf eine Spezialisierung gewählt werden
  specLevel: 10,
  // Eine Spec ist erst ab diesem Rang "freigeschaltet" (Spec-Talent)
  specUnlockTier: 1,
  // Höchstzahl gleichzeitig geskillter Tiers (Barriere: Tier N braucht Punkte in Tier < N)
  pointsRequiredPerTier: 3,
  // Umskillen: Kosten in Gold, absteigend mit Cooldown
  respecCostBase: 50,
  respecCooldownSeconds: 300
};

/** Talentpunkte, die ein Charakter auf einer Stufe verdient hat. */
export function talentPointsFor(level) {
  return Math.floor(Math.max(0, level - 1) / TALENT_RULES.pointsPerLevels) + 1;
}

/** Verbrauchte Punkte einer Allokation. */
export function spentPoints(allocation) {
  let n = 0;
  for (const spec of Object.values(allocation || {})) {
    for (const rank of Object.values(spec || {})) n += Math.max(0, Number(rank) || 0);
  }
  return n;
}

/** Punkte in einer Spec. */
export function spentInSpec(allocation, specId) {
  let n = 0;
  const spec = (allocation || {})[specId] || {};
  for (const rank of Object.values(spec)) n += Math.max(0, Number(rank) || 0);
  return n;
}

/* =========================================================
   TALENT-DEFINITIONEN
   Jede Spec: 6 Talente (Tier 1–3, je 2).
   Effekt-Typen:
     stat    → additiver Wert auf einen abgeleiteten Stat
     mult    → prozentuale Erhöhung eines abgeleiteten Stats
     skill   → Modifikation einer Klassenskill (Schaden/Kosten/Cooldown)
     active  → neue aktive Fähigkeit (eigener Skill-Slot)
     onHit   → passiver Auslöser (wird im Kampf ausgewertet)
   ========================================================= */

const T = (id, name, tier, maxRank, icon, description, effect) => ({
  id, name, tier, maxRank, icon, description, ...effect
});

export const TALENT_TREES = {
  /* ================= KRIEGER ================= */
  warrior: {
    classId: 'warrior', className: 'Krieger',
    specs: [
      {
        id: 'war_krieger', name: 'Kriegsführung', role: 'dps', icon: '⚔️',
        summary: 'Zweihandwaffen, Blutrausch, Hinrichtung.',
        talents: [
          T('wr_1a', 'Waffenschärfe', 1, 5, '🗡️', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('wr_1b', 'Zäher Wille', 1, 5, '🛡️', '+4 % maximales Leben pro Rang.', { mult: { hp: 0.04 } }),
          T('wr_2a', 'Blutrausch', 2, 3, '🩸', 'Wirbelwind verursacht +12 % Schaden pro Rang.', { skill: { whirlwind: { dmgPct: 0.12 } } }),
          T('wr_2b', 'Klingenwirbel', 2, 2, '🌀', '+8 % Kritchance pro Rang.', { stat: { crit: 0.08 } }),
          T('wr_3a', 'Hinrichtung', 3, 1, '💀', 'Aktive Fähigkeit: Einzelziel mit 320 % Waffenschaden.',
            { active: { id: 'execute', name: 'Hinrichtung', icon: '💀', cost: 24, cd: 9, damagePct: 3.2, range: 3.0 } }),
          T('wr_3b', 'Kriegsrausch', 3, 3, '🔥', '+5 % Angriffstempo pro Rang (wirkt auf Cooldowns).', { mult: { haste: 0.05 } })
        ]
      },
      {
        id: 'war_schutz', name: 'Schutz', role: 'tank', icon: '🛡️',
        summary: 'Schildwall, Rüstung, Gruppenkontrolle.',
        talents: [
          T('ws_1a', 'Schildhaltung', 1, 5, '🪖', '+6 % Rüstung pro Rang.', { mult: { arm: 0.06 } }),
          T('ws_1b', 'Standhaft', 1, 5, '⛰️', '+5 % maximales Leben pro Rang.', { mult: { hp: 0.05 } }),
          T('ws_2a', 'Schildstoß-Meisterschaft', 2, 3, '💥', 'Schildstoß betäubt 0,15 s länger pro Rang.', { skill: { shieldbash: { stunAdd: 0.15 } } }),
          T('ws_2b', 'Gegenwehr', 2, 2, '↩️', 'Erlittener Schaden −6 % pro Rang.', { mult: { damageTaken: -0.06 } }),
          T('ws_3a', 'Schildwall', 3, 1, '🧱', 'Aktive Fähigkeit: 8 s −40 % Schaden, heilt 15 % Leben.',
            { active: { id: 'shieldwall', name: 'Schildwall', icon: '🧱', cost: 20, cd: 60, duration: 8, reduction: 0.4, healPct: 0.15 } }),
          T('ws_3b', 'Kriegsschrei-Meisterschaft', 3, 2, '📣', 'Kriegsschrei schwächt Gegner zusätzlich (−10 % Schaden).', { skill: { warcry: { weaken: 0.10 } } })
        ]
      },
      {
        id: 'war_berserker', name: 'Berserker', role: 'dps', icon: '🔥',
        summary: 'Raserei, Tempo, Schadensspitzen.',
        talents: [
          T('wb_1a', 'Raserei', 1, 5, '⚡', '+4 % Angriffstempo pro Rang.', { mult: { haste: 0.04 } }),
          T('wb_1b', 'Wut', 1, 5, '😤', '+3 % Schaden pro Rang, −2 % Rüstung pro Rang.', { mult: { dmg: 0.03, arm: -0.02 } }),
          T('wb_2a', 'Todeswunsch', 2, 3, '☠️', 'Unter 35 % Leben: +10 % Schaden pro Rang.', { onHit: { lowHpBonus: 0.10, threshold: 0.35 } }),
          T('wb_2b', 'Blutdurst', 2, 2, '🩸', 'Kritische Treffer heilen 2 % Leben pro Rang.', { onHit: { critHealPct: 0.02 } }),
          T('wb_3a', 'Berserkerwut', 3, 1, '💢', 'Aktive Fähigkeit: 10 s +35 % Schaden, −25 % Rüstung.',
            { active: { id: 'berserk', name: 'Berserkerwut', icon: '💢', cost: 18, cd: 90, duration: 10, damageBonus: 0.35, armorPenalty: 0.25 } }),
          T('wb_3b', 'Endloser Zorn', 3, 3, '♾️', 'Wirbelwind kostet 10 % weniger Mana pro Rang.', { skill: { whirlwind: { costPct: -0.10 } } })
        ]
      }
    ]
  },

  /* ================= PALADIN ================= */
  paladin: {
    classId: 'paladin', className: 'Paladin',
    specs: [
      {
        id: 'pal_heilig', name: 'Heiligkeit', role: 'healer', icon: '✨',
        summary: 'Starke Heilung, Segen, Wiederbelebung.',
        talents: [
          T('ph_1a', 'Segen des Lichts', 1, 5, '🌟', '+5 % Heilung pro Rang.', { mult: { healPower: 0.05 } }),
          T('ph_1b', 'Glaubensstärke', 1, 5, '📖', '+3 % maximales Mana pro Rang.', { mult: { mp: 0.03 } }),
          T('ph_2a', 'Heiliger Boden', 2, 3, '🕯️', 'Weihe heilt +15 % mehr pro Rang.', { skill: { consecration: { healPct: 0.15 } } }),
          T('ph_2b', 'Gnade', 2, 2, '🕊️', 'Handauflegen heilt +20 % mehr pro Rang.', { skill: { layhands: { healPct: 0.20 } } }),
          T('ph_3a', 'Wiedergeburt', 3, 1, '⚰️', 'Aktive Fähigkeit: belebt einen gefallenen Verbündeten mit 50 % Leben.',
            { active: { id: 'rebirth', name: 'Wiedergeburt', icon: '⚰️', cost: 60, cd: 180, revivePct: 0.5, range: 30 } }),
          T('ph_3b', 'Lichtschild', 3, 3, '🔆', '+6 % Rüstung pro Rang.', { mult: { arm: 0.06 } })
        ]
      },
      {
        id: 'pal_schutz', name: 'Schutz', role: 'tank', icon: '🛡️',
        summary: 'Blocken, Vergeltung, Gruppenverteidigung.',
        talents: [
          T('ps_1a', 'Schild des Glaubens', 1, 5, '🛡️', '+7 % Rüstung pro Rang.', { mult: { arm: 0.07 } }),
          T('ps_1b', 'Standhaftigkeit', 1, 5, '🗿', '+5 % maximales Leben pro Rang.', { mult: { hp: 0.05 } }),
          T('ps_2a', 'Vergeltung', 2, 3, '⚡', 'Angreifer erleiden 8 % des Schadens zurück (pro Rang).', { onHit: { thorns: 0.08 } }),
          T('ps_2b', 'Heiliger Schild', 2, 2, '💫', 'Heiliger Stoß heilt zusätzlich 4 % Leben pro Rang.', { skill: { holystrike: { selfHealPct: 0.04 } } }),
          T('ps_3a', 'Göttlicher Schild', 3, 1, '🌟', 'Aktive Fähigkeit: 6 s Immunität gegen Kontrolleffekte, +25 % Rüstung.',
            { active: { id: 'divineshield', name: 'Göttlicher Schild', icon: '🌟', cost: 30, cd: 120, duration: 6, ccImmune: true, armorBonus: 0.25 } }),
          T('ps_3b', 'Aura der Beharrlichkeit', 3, 3, '🌀', 'Gruppenheilung +8 % pro Rang.', { mult: { healPower: 0.08 } })
        ]
      },
      {
        id: 'pal_vergelter', name: 'Vergelter', role: 'dps', icon: '⚔️',
        summary: 'Heiliger Schaden, Urteil, Zorn.',
        talents: [
          T('pv_1a', 'Gerechter Zorn', 1, 5, '😠', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('pv_1b', 'Urteilskraft', 1, 5, '⚖️', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } }),
          T('pv_2a', 'Heiliger Zorn', 2, 3, '🔥', 'Heiliger Stoß verursacht +15 % Schaden pro Rang.', { skill: { holystrike: { dmgPct: 0.15 } } }),
          T('pv_2b', 'Zelot', 2, 2, '🕯️', '+3 % Angriffstempo pro Rang.', { mult: { haste: 0.03 } }),
          T('pv_3a', 'Göttliches Urteil', 3, 1, '⚖️', 'Aktive Fähigkeit: Flächenschaden 220 % auf 6 m.',
            { active: { id: 'divinejudgment', name: 'Göttliches Urteil', icon: '⚖️', cost: 28, cd: 14, damagePct: 2.2, radius: 6 } }),
          T('pv_3b', 'Lichtbrand', 3, 3, '☀️', 'Heilige Züchtigung verursacht +10 % Schaden pro Rang.', { skill: { smite: { dmgPct: 0.10 } } })
        ]
      }
    ]
  },

  /* ================= PRIESTER ================= */
  priest: {
    classId: 'priest', className: 'Priester',
    specs: [
      {
        id: 'pr_disziplin', name: 'Disziplin', role: 'healer', icon: '🔮',
        summary: 'Schilde, Vorbeugung, Manaeffizienz.',
        talents: [
          T('pd_1a', 'Disziplin', 1, 5, '🔮', '+5 % Heilung pro Rang.', { mult: { healPower: 0.05 } }),
          T('pd_1b', 'geistige Klarheit', 1, 5, '🧠', '−4 % Manakosten aller Fähigkeiten pro Rang.', { mult: { manaCost: -0.04 } }),
          T('pd_2a', 'Schild des Glaubens', 2, 3, '🛡️', 'Heilung über Zeit heilt +12 % mehr pro Rang.', { skill: { renew: { healPct: 0.12 } } }),
          T('pd_2b', 'Voraussicht', 2, 2, '👁️', '+4 % Kritchance für Heilung pro Rang (als Kritwert).', { stat: { crit: 0.04 } }),
          T('pd_3a', 'Machtwort', 3, 1, '💫', 'Aktive Fähigkeit: absorbierender Schild (35 % max. Leben, 10 s).',
            { active: { id: 'powerword', name: 'Machtwort: Schild', icon: '💫', cost: 32, cd: 20, absorbPct: 0.35, duration: 10 } }),
          T('pd_3b', 'Erleuchtung', 3, 3, '✨', '+5 % maximales Mana pro Rang.', { mult: { mp: 0.05 } })
        ]
      },
      {
        id: 'pr_heilig', name: 'Heilig', role: 'healer', icon: '☀️',
        summary: 'Reine Heilung, Gruppenheilung, Segen.',
        talents: [
          T('ph2_1a', 'Heilige Flamme', 1, 5, '🕯️', '+6 % Heilung pro Rang.', { mult: { healPower: 0.06 } }),
          T('ph2_1b', 'Fromm', 1, 5, '🙏', '+4 % maximales Leben pro Rang.', { mult: { hp: 0.04 } }),
          T('ph2_2a', 'Wundersame Heilung', 2, 3, '💚', 'Wundheilung heilt +15 % mehr pro Rang.', { skill: { mend: { healPct: 0.15 } } }),
          T('ph2_2b', 'Segen der Erneuerung', 2, 2, '🌿', 'Erneuerung dauert 2 s länger pro Rang.', { skill: { renew: { durationAdd: 2 } } }),
          T('ph2_3a', 'Göttliche Hymne', 3, 1, '🎶', 'Aktive Fähigkeit: Gruppenheilung 30 % max. Leben über 6 s.',
            { active: { id: 'hymn', name: 'Göttliche Hymne', icon: '🎶', cost: 55, cd: 120, groupHealPct: 0.30, duration: 6 } }),
          T('ph2_3b', 'Segen des Lichts', 3, 3, '🌟', '+5 % Rüstung pro Rang.', { mult: { arm: 0.05 } })
        ]
      },
      {
        id: 'pr_schatten', name: 'Schatten', role: 'dps', icon: '🌑',
        summary: 'Schattenschaden, Verderbnis, Lebensentzug.',
        talents: [
          T('ps2_1a', 'Schattenmacht', 1, 5, '🌑', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('ps2_1b', 'Dunkle Gedanken', 1, 5, '🧿', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } }),
          T('ps2_2a', 'Verderbnis', 2, 3, '☠️', 'Heilige Züchtigung verursacht +12 % Schaden pro Rang.', { skill: { smite: { dmgPct: 0.12 } } }),
          T('ps2_2b', 'Vampirismus', 2, 2, '🩸', 'Zauber heilen 3 % des Schadens pro Rang.', { onHit: { spellLeech: 0.03 } }),
          T('ps2_3a', 'Schattenwort: Tod', 3, 1, '💀', 'Aktive Fähigkeit: 300 % Schaden, heilt 50 % davon.',
            { active: { id: 'shadowword', name: 'Schattenwort: Tod', icon: '💀', cost: 34, cd: 18, damagePct: 3.0, selfHealPct: 0.5, range: 12 } }),
          T('ps2_3b', 'Schattenresistenz', 3, 3, '🕸️', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } })
        ]
      }
    ]
  },

  /* ================= DRUIDE ================= */
  druid: {
    classId: 'druid', className: 'Druide',
    specs: [
      {
        id: 'dr_gleichgewicht', name: 'Gleichgewicht', role: 'dps', icon: '🌙',
        summary: 'Mondfeuer, Sonnenfeuer, arkane Macht.',
        talents: [
          T('dg_1a', 'Mondlicht', 1, 5, '🌙', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('dg_1b', 'Naturverbunden', 1, 5, '🍃', '+4 % maximales Mana pro Rang.', { mult: { mp: 0.04 } }),
          T('dg_2a', 'Sonnenfeuer', 2, 3, '☀️', 'Mondfeuer verursacht +15 % Schaden pro Rang.', { skill: { moonfire: { dmgPct: 0.15 } } }),
          T('dg_2b', 'Sternenregen', 2, 2, '✨', '+5 % Kritchance pro Rang.', { stat: { crit: 0.05 } }),
          T('dg_3a', 'Sonnensturm', 3, 1, '🌪️', 'Aktive Fähigkeit: Flächenschaden 200 % auf 7 m.',
            { active: { id: 'sunstorm', name: 'Sonnensturm', icon: '🌪️', cost: 30, cd: 16, damagePct: 2.0, radius: 7 } }),
          T('dg_3b', 'Arkaner Fluss', 3, 3, '💧', '−6 % Manakosten pro Rang.', { mult: { manaCost: -0.06 } })
        ]
      },
      {
        id: 'dr_wildheit', name: 'Wildheit', role: 'dps', icon: '🐺',
        summary: 'Tiergestalt, Klauen, Beweglichkeit.',
        talents: [
          T('dw_1a', 'Besteialität', 1, 5, '🐾', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('dw_1b', 'Fellpanzer', 1, 5, '🛡️', '+5 % Rüstung pro Rang.', { mult: { arm: 0.05 } }),
          T('dw_2a', 'Klauenhieb', 2, 3, '🦴', 'Mondfeuer verursacht +10 % Schaden und kostet 5 % weniger.', { skill: { moonfire: { dmgPct: 0.10, costPct: -0.05 } } }),
          T('dw_2b', 'Raubtierreflexe', 2, 2, '⚡', '+5 % Angriffstempo pro Rang.', { mult: { haste: 0.05 } }),
          T('dw_3a', 'Berserker', 3, 1, '🐻', 'Aktive Fähigkeit: 10 s +30 % Schaden und +20 % Rüstung.',
            { active: { id: 'feralrage', name: 'Wildwut', icon: '🐻', cost: 22, cd: 75, duration: 10, damageBonus: 0.3, armorBonus: 0.2 } }),
          T('dw_3b', 'Ausdauer', 3, 3, '❤️', '+4 % maximales Leben pro Rang.', { mult: { hp: 0.04 } })
        ]
      },
      {
        id: 'dr_heilung', name: 'Heilung', role: 'healer', icon: '🌿',
        summary: 'Verjüngung, Borkenhaut, Gruppenheilung.',
        talents: [
          T('dh_1a', 'Lebenskraft', 1, 5, '🌿', '+6 % Heilung pro Rang.', { mult: { healPower: 0.06 } }),
          T('dh_1b', 'Blütenpracht', 1, 5, '🌸', '+4 % maximales Mana pro Rang.', { mult: { mp: 0.04 } }),
          T('dh_2a', 'Verjüngung', 2, 3, '☘️', 'Verjüngung heilt +14 % mehr pro Rang.', { skill: { rejuvenation: { healPct: 0.14 } } }),
          T('dh_2b', 'Borkenhaut', 2, 2, '🪵', 'Borkenhaut reduziert 3 % mehr Schaden pro Rang.', { skill: { barkskin: { reductionAdd: 0.03 } } }),
          T('dh_3a', 'Blühendes Leben', 3, 1, '🌳', 'Aktive Fähigkeit: Gruppenheilung 25 % über 8 s + 15 % sofort.',
            { active: { id: 'bloom', name: 'Blühendes Leben', icon: '🌳', cost: 50, cd: 110, groupHealPct: 0.15, duration: 8 } }),
          T('dh_3b', 'Naturwacht', 3, 3, '🍂', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } })
        ]
      }
    ]
  },

  /* ================= MAGIER ================= */
  mage: {
    classId: 'mage', className: 'Magier',
    specs: [
      {
        id: 'ma_feuer', name: 'Feuer', role: 'dps', icon: '🔥',
        summary: 'Feuerball, Brand, kritische Treffer.',
        talents: [
          T('mf_1a', 'Feuerbeherrschung', 1, 5, '🔥', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('mf_1b', 'Pyromanie', 1, 5, '🧨', '+5 % Kritchance pro Rang.', { stat: { crit: 0.05 } }),
          T('mf_2a', 'Brandstiftung', 2, 3, '♨️', 'Feuerball verursacht +15 % Schaden pro Rang.', { skill: { fireball: { dmgPct: 0.15 } } }),
          T('mf_2b', 'Flammenwut', 2, 2, '💥', '+4 % Angriffstempo pro Rang.', { mult: { haste: 0.04 } }),
          T('mf_3a', 'Feuersbrunst', 3, 1, '🌋', 'Aktive Fähigkeit: 260 % Schaden auf 5 m.',
            { active: { id: 'inferno', name: 'Feuersbrunst', icon: '🌋', cost: 40, cd: 20, damagePct: 2.6, radius: 5 } }),
          T('mf_3b', 'Verbrennung', 3, 3, '🔥', 'Feuerball kostet 8 % weniger Mana pro Rang.', { skill: { fireball: { costPct: -0.08 } } })
        ]
      },
      {
        id: 'ma_frost', name: 'Frost', role: 'dps', icon: '❄️',
        summary: 'Eis, Verlangsamung, Kontrolle.',
        talents: [
          T('mfr_1a', 'Frostmacht', 1, 5, '❄️', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('mfr_1b', 'Eispanzer', 1, 5, '🧊', '+6 % Rüstung pro Rang.', { mult: { arm: 0.06 } }),
          T('mfr_2a', 'Eiszeit', 2, 3, '🌨️', 'Frostnova hält 1 s länger pro Rang.', { skill: { frostnova: { stunAdd: 1 } } }),
          T('mfr_2b', 'Kälteresistenz', 2, 2, '🥶', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } }),
          T('mfr_3a', 'Eisblock', 3, 1, '🧱', 'Aktive Fähigkeit: 5 s unverwundbar (kein Zauber möglich).',
            { active: { id: 'iceblock', name: 'Eisblock', icon: '🧱', cost: 25, cd: 120, duration: 5, invulnerable: true } }),
          T('mfr_3b', 'Frostblitz', 3, 3, '⚡', 'Feuerball verursacht +8 % Schaden pro Rang.', { skill: { fireball: { dmgPct: 0.08 } } })
        ]
      },
      {
        id: 'ma_arkan', name: 'Arkan', role: 'dps', icon: '🔷',
        summary: 'Mana, Tempo, arkane Explosionen.',
        talents: [
          T('mk_1a', 'Arkane Macht', 1, 5, '🔷', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('mk_1b', 'Manaschild', 1, 5, '+6 % maximales Mana pro Rang.', { mult: { mp: 0.06 } }),
          T('mk_2a', 'Arkaner Fluss', 2, 3, '💧', '−8 % Manakosten pro Rang.', { mult: { manaCost: -0.08 } }),
          T('mk_2b', 'Zeitverzerrung', 2, 2, '⏳', '+6 % Angriffstempo pro Rang.', { mult: { haste: 0.06 } }),
          T('mk_3a', 'Arkane Explosion', 3, 1, '💠', 'Aktive Fähigkeit: 210 % Schaden, +50 % gegen verlangsamte Ziele.',
            { active: { id: 'arcaneexplosion', name: 'Arkane Explosion', icon: '💠', cost: 35, cd: 12, damagePct: 2.1, radius: 4 } }),
          T('mk_3b', 'Konzentration', 3, 3, '🧘', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } })
        ]
      }
    ]
  },

  /* ================= HEXENMEISTER ================= */
  warlock: {
    classId: 'warlock', className: 'Hexenmeister',
    specs: [
      {
        id: 'wx_gebote', name: 'Gebrechen', role: 'dps', icon: '☠️',
        summary: 'Verderbnis, Flüche, Schaden über Zeit.',
        talents: [
          T('wg_1a', 'Verderbnis', 1, 5, '☠️', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('wg_1b', 'Fluchkraft', 1, 5, '🕯️', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } }),
          T('wg_2a', 'Seelenbrand', 2, 3, '🔥', 'Schattenblitz verursacht +14 % Schaden pro Rang.', { skill: { shadowbolt: { dmgPct: 0.14 } } }),
          T('wg_2b', 'Schwäche', 2, 2, '🪤', 'Gegner nehmen 4 % mehr Schaden pro Rang.', { onHit: { debuffTaken: 0.04 } }),
          T('wg_3a', 'Seelenfeuer', 3, 1, '💀', 'Aktive Fähigkeit: 280 % Schaden über 6 s zusätzlich.',
            { active: { id: 'soulburn', name: 'Seelenfeuer', icon: '💀', cost: 38, cd: 22, damagePct: 2.8 } }),
          T('wg_3b', 'Dämonenwille', 3, 3, '👹', '+4 % maximales Leben pro Rang.', { mult: { hp: 0.04 } })
        ]
      },
      {
        id: 'wx_daemon', name: 'Dämonologie', role: 'dps', icon: '👹',
        summary: 'Diener, Opferung, Beständigkeit.',
        talents: [
          T('wd_1a', 'Dämonische Kraft', 1, 5, '👹', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('wd_1b', 'Opferung', 1, 5, '+6 % maximales Leben pro Rang.', { mult: { hp: 0.06 } }),
          T('wd_2a', 'Dienerstärke', 2, 3, '🐺', 'Aderlass heilt +20 % mehr pro Rang.', { skill: { lifeDrain: { healPct: 0.20 } } }),
          T('wd_2b', 'Seelenstein', 2, 2, '💎', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } }),
          T('wd_3a', 'Dämonenbeschwörung', 3, 1, '🔥', 'Aktive Fähigkeit: beschwört einen Diener (30 s, kämpft mit).',
            { active: { id: 'summondemon', name: 'Dämonenbeschwörung', icon: '😈', cost: 45, cd: 60, duration: 30 } }),
          T('wd_3b', 'Blutopfer', 3, 3, '🩸', 'Zauber kosten 5 % weniger Mana, kosten 1 % Leben.', { mult: { manaCost: -0.05 } })
        ]
      },
      {
        id: 'wx_zerstoerung', name: 'Zerstörung', role: 'dps', icon: '💥',
        summary: 'Chaosblitz, Feuersbrunst, Burstschaden.',
        talents: [
          T('wz_1a', 'Zerstörung', 1, 5, '💥', '+5 % Schaden pro Rang.', { mult: { dmg: 0.05 } }),
          T('wz_1b', 'Chaos', 1, 5, '🌀', '+5 % Kritchance pro Rang.', { stat: { crit: 0.05 } }),
          T('wz_2a', 'Feuerregen', 2, 3, '☄️', 'Verderbnis verursacht +12 % Schaden pro Rang.', { skill: { corruption: { dmgPct: 0.12 } } }),
          T('wz_2b', 'Pech', 2, 2, '🕯️', '+4 % Angriffstempo pro Rang.', { mult: { haste: 0.04 } }),
          T('wz_3a', 'Chaosblitz', 3, 1, '🌌', 'Aktive Fähigkeit: 300 % Schaden auf ein Ziel.',
            { active: { id: 'chaosbolt', name: 'Chaosblitz', icon: '🌌', cost: 42, cd: 16, damagePct: 3.0, range: 14 } }),
          T('wz_3b', 'Brennende Seele', 3, 3, '🔥', 'Aderlass heilt zusätzlich 3 % Leben pro Rang.', { skill: { lifeDrain: { healPct: 0.03 } } })
        ]
      }
    ]
  },

  /* ================= SCHURKE ================= */
  rogue: {
    classId: 'rogue', className: 'Schurke',
    specs: [
      {
        id: 'ro_meucheln', name: 'Meucheln', role: 'dps', icon: '🗡️',
        summary: 'Hinterhalt, Gift, Einzelziel.',
        talents: [
          T('rm_1a', 'Meucheln', 1, 5, '🗡️', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('rm_1b', 'Flinkheit', 1, 5, '👟', '+5 % Angriffstempo pro Rang.', { mult: { haste: 0.05 } }),
          T('rm_2a', 'Giftklinge', 2, 3, '🧪', 'Giftklinge verursacht +14 % Schaden pro Rang.', { skill: { poisonblade: { dmgPct: 0.14 } } }),
          T('rm_2b', 'Tödliche Präzision', 2, 2, '🎯', '+5 % Kritchance pro Rang.', { stat: { crit: 0.05 } }),
          T('rm_3a', 'Meuchelmord', 3, 1, '💀', 'Aktive Fähigkeit: 340 % Schaden, +50 % unter 30 % Ziel-Leben.',
            { active: { id: 'assassinate', name: 'Meuchelmord', icon: '💀', cost: 26, cd: 20, damagePct: 3.4, range: 3 } }),
          T('rm_3b', 'Blutgier', 3, 3, '🩸', 'Kritische Treffer heilen 2 % pro Rang.', { onHit: { critHealPct: 0.02 } })
        ]
      },
      {
        id: 'ro_kampf', name: 'Kampf', role: 'dps', icon: '⚔️',
        summary: 'Beidhändigkeit, Tempo, Ausdauer.',
        talents: [
          T('rk_1a', 'Kampfkunst', 1, 5, '⚔️', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('rk_1b', 'Ausdauer', 1, 5, '❤️', '+5 % maximales Leben pro Rang.', { mult: { hp: 0.05 } }),
          T('rk_2a', 'Wurfmesser', 2, 3, '🔪', 'Wurfmesser verursacht +15 % Schaden pro Rang.', { skill: { throwknife: { dmgPct: 0.15 } } }),
          T('rk_2b', 'Parade', 2, 2, '🛡️', '+6 % Rüstung pro Rang.', { mult: { arm: 0.06 } }),
          T('rk_3a', 'Klingentanz', 3, 1, '🌀', 'Aktive Fähigkeit: 180 % Schaden auf alle Ziele in 5 m.',
            { active: { id: 'bladeflurry', name: 'Klingentanz', icon: '🌀', cost: 24, cd: 14, damagePct: 1.8, radius: 5 } }),
          T('rk_3b', 'Beidhändigkeit', 3, 3, '🤹', '+5 % Angriffstempo pro Rang.', { mult: { haste: 0.05 } })
        ]
      },
      {
        id: 'ro_schatten', name: 'Schatten', role: 'dps', icon: '🌑',
        summary: 'Tarnung, Schattenschritt, Hinterhalt.',
        talents: [
          T('rs_1a', 'Schattenkunst', 1, 5, '🌑', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('rs_1b', 'Tarnung', 1, 5, '👤', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } }),
          T('rs_2a', 'Hinterhalt', 2, 3, '🗡️', 'Schattenschritt verursacht +18 % Schaden pro Rang.', { skill: { shadowstep: { dmgPct: 0.18 } } }),
          T('rs_2b', 'Flink', 2, 2, '💨', '+6 % Angriffstempo pro Rang.', { mult: { haste: 0.06 } }),
          T('rs_3a', 'Schattentanz', 3, 1, '🌘', 'Aktive Fähigkeit: 6 s Unsichtbarkeit, nächster Treffer +150 %.',
            { active: { id: 'shadowdance', name: 'Schattentanz', icon: '🌘', cost: 28, cd: 90, duration: 6, stealthStrike: 1.5 } }),
          T('rs_3b', 'Nachtsicht', 3, 3, '🌙', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } })
        ]
      }
    ]
  },

  /* ================= JÄGER ================= */
  hunter: {
    classId: 'hunter', className: 'Jäger',
    specs: [
      {
        id: 'hj_treffsicherheit', name: 'Treffsicherheit', role: 'dps', icon: '🎯',
        summary: 'Gezielte Schüsse, Reichweite, Präzision.',
        talents: [
          T('ht_1a', 'Präzision', 1, 5, '🎯', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('ht_1b', 'Ruhige Hand', 1, 5, '✋', '+5 % Kritchance pro Rang.', { stat: { crit: 0.05 } }),
          T('ht_2a', 'Gezielter Schuss', 2, 3, '🏹', 'Gezielter Schuss verursacht +15 % Schaden pro Rang.', { skill: { aimedshot: { dmgPct: 0.15 } } }),
          T('ht_2b', 'Weitsicht', 2, 2, '🔭', '+2 m Reichweite für alle Schüsse pro Rang.', { stat: { rangeAdd: 2 } }),
          T('ht_3a', 'Todesmarke', 3, 1, '💀', 'Aktive Fähigkeit: markiertes Ziel erleidet 12 s +25 % Schaden.',
            { active: { id: 'huntersmark', name: 'Todesmarke', icon: '💀', cost: 22, cd: 45, duration: 12, vulnBonus: 0.25 } }),
          T('ht_3b', 'Fokussierung', 3, 3, '🧘', '−6 % Manakosten pro Rang.', { mult: { manaCost: -0.06 } })
        ]
      },
      {
        id: 'hj_tierherrschaft', name: 'Tierherrschaft', role: 'dps', icon: '🐺',
        summary: 'Begleiter, Fallen, Ausdauer.',
        talents: [
          T('hh_1a', 'Tierband', 1, 5, '🐺', '+4 % Schaden pro Rang.', { mult: { dmg: 0.04 } }),
          T('hh_1b', 'Wildnis', 1, 5, '🌲', '+5 % maximales Leben pro Rang.', { mult: { hp: 0.05 } }),
          T('hh_2a', 'Fallenmeister', 2, 3, '🪤', 'Fallenfalle hält 1 s länger pro Rang.', { skill: { trapsnare: { stunAdd: 0.5 } } }),
          T('hh_2b', 'Rudelführer', 2, 2, '🐾', '+5 % Angriffstempo pro Rang.', { mult: { haste: 0.05 } }),
          T('hh_3a', 'Begleiter rufen', 3, 1, '🐕', 'Aktive Fähigkeit: Begleiter kämpft 30 s mit.',
            { active: { id: 'callpet', name: 'Begleiter rufen', icon: '🐕', cost: 35, cd: 60, duration: 30 } }),
          T('hh_3b', 'Überlebenskunst', 3, 3, '🛡️', '−5 % erlittener Schaden pro Rang.', { mult: { damageTaken: -0.05 } })
        ]
      },
      {
        id: 'hj_ueberleben', name: 'Überleben', role: 'dps', icon: '🗡️',
        summary: 'Nahkampf, Gift, Beweglichkeit.',
        talents: [
          T('hu_1a', 'Überlebenstrieb', 1, 5, '🗡️', '+3 % Schaden pro Rang.', { mult: { dmg: 0.03 } }),
          T('hu_1b', 'Zähigkeit', 1, 5, '❤️', '+4 % maximales Leben pro Rang.', { mult: { hp: 0.04 } }),
          T('hu_2a', 'Giftschuss', 2, 3, '🧪', 'Salve verursacht +12 % Schaden pro Rang.', { skill: { multishot: { dmgPct: 0.12 } } }),
          T('hu_2b', 'Reflexe', 2, 2, '⚡', '+6 % Angriffstempo pro Rang.', { mult: { haste: 0.06 } }),
          T('hu_3a', 'Explosivfalle', 3, 1, '💥', 'Aktive Fähigkeit: 220 % Schaden auf 5 m + Betäubung 1 s.',
            { active: { id: 'explosivetrap', name: 'Explosivfalle', icon: '💥', cost: 26, cd: 18, damagePct: 2.2, radius: 5, stun: 1 } }),
          T('hu_3b', 'Fallenexperte', 3, 3, '🪤', '+4 % Kritchance pro Rang.', { stat: { crit: 0.04 } })
        ]
      }
    ]
  }
};

/* =========================================================
   NACHSCHLAGEN
   ========================================================= */

export function treeOf(classId) {
  return TALENT_TREES[classId] || null;
}

export function specsOf(classId) {
  const tree = treeOf(classId);
  return tree ? tree.specs : [];
}

export function specOf(classId, specId) {
  return specsOf(classId).find(s => s.id === specId) || null;
}

export function talentOf(classId, talentId) {
  for (const spec of specsOf(classId)) {
    const t = spec.talents.find(x => x.id === talentId);
    if (t) return { spec, talent: t };
  }
  return null;
}

/** Alle Spezifikationen aller Klassen (für Übersichten/Doku). */
export function allSpecs() {
  const out = [];
  for (const [classId, tree] of Object.entries(TALENT_TREES)) {
    for (const spec of tree.specs) out.push({ classId, ...spec });
  }
  return out;
}

/* =========================================================
   PRÜFUNG UND ANWENDUNG
   ========================================================= */

/**
 * Kann dieser Charakter das Talent lernen?
 * Gibt immer { ok, reason? } zurück — der Server antwortet damit direkt dem Client.
 */
export function canLearnTalent({ classId, level, allocation, talentId }) {
  const found = talentOf(classId, talentId);
  if (!found) return { ok: false, reason: 'unknown_talent' };
  const { spec, talent } = found;

  if (level < TALENT_RULES.specLevel) {
    return { ok: false, reason: 'level_too_low', required: TALENT_RULES.specLevel, level };
  }

  const alloc = allocation || {};
  const inSpec = alloc[spec.id] || {};
  const current = Math.max(0, Number(inSpec[talent.id]) || 0);
  if (current >= talent.maxRank) return { ok: false, reason: 'max_rank', maxRank: talent.maxRank };

  // Punktebudget
  const total = talentPointsFor(level);
  if (spentPoints(alloc) >= total) {
    return { ok: false, reason: 'no_points', total, spent: spentPoints(alloc) };
  }

  // Tier-Barriere: Tier N braucht N-1 × 3 Punkte in derselben Spec
  const need = (talent.tier - 1) * TALENT_RULES.pointsRequiredPerTier;
  if (spentInSpec(alloc, spec.id) < need) {
    return { ok: false, reason: 'tier_locked', required: need, spentInSpec: spentInSpec(alloc, spec.id) };
  }

  // Nur zwei Specs gleichzeitig skillbar? Nein — aber eine Spec ist "aktiv"
  // (die gewählte). Talente anderer Specs bleiben erlaubt, damit Umskillen
  // ohne Totalverlust möglich ist; die aktive Spec bestimmt die aktiven Fähigkeiten.

  return { ok: true, spec, talent, nextRank: current + 1 };
}

/** Allokation um einen Rang erweitern (unveränderlich). */
export function learnTalent({ classId, level, allocation, talentId }) {
  const check = canLearnTalent({ classId, level, allocation, talentId });
  if (!check.ok) return check;
  const next = {};
  for (const [specId, ranks] of Object.entries(allocation || {})) next[specId] = { ...ranks };
  next[check.spec.id] = next[check.spec.id] || {};
  next[check.spec.id][talentId] = check.nextRank;
  return { ok: true, allocation: next, specId: check.spec.id, rank: check.nextRank };
}

/** Setzt alle Talente zurück (Umskillen). */
export function resetTalents() {
  return {};
}

/** Kosten für ein Umskillen (steigt mit bereits verbrauchten Punkten). */
export function respecCost(level, spent) {
  return TALENT_RULES.respecCostBase + spent * 5 + Math.max(0, level - 10) * 2;
}

/* =========================================================
   WIRKUNG
   ========================================================= */

/**
 * Summierte passive Modifikatoren einer Allokation.
 *
 * Rückgabe:
 *   mult     → prozentuale Multiplikatoren (0.05 = +5 %)
 *   stat     → additive Werte (crit 0.08 = +8 Prozentpunkte)
 *   skills   → Modifikationen je Klassenskill
 *   onHit    → passive Auslöser
 *   actives  → aktive Talente (nur aus der AKTIVEN Spec)
 */
export function talentModifiers({ classId, allocation, activeSpec = null }) {
  const out = {
    mult: {}, stat: {}, skills: {}, onHit: {}, actives: []
  };
  const add = (bucket, key, value) => { bucket[key] = (bucket[key] || 0) + value; };

  for (const spec of specsOf(classId)) {
    const ranks = (allocation || {})[spec.id] || {};
    for (const talent of spec.talents) {
      const rank = Math.max(0, Math.min(talent.maxRank, Number(ranks[talent.id]) || 0));
      if (!rank) continue;

      if (talent.mult) {
        for (const [k, v] of Object.entries(talent.mult)) add(out.mult, k, v * rank);
      }
      if (talent.stat) {
        for (const [k, v] of Object.entries(talent.stat)) add(out.stat, k, v * rank);
      }
      if (talent.skill) {
        for (const [skillId, mods] of Object.entries(talent.skill)) {
          out.skills[skillId] = out.skills[skillId] || {};
          for (const [m, v] of Object.entries(mods)) add(out.skills[skillId], m, v * rank);
        }
      }
      if (talent.onHit) {
        for (const [k, v] of Object.entries(talent.onHit)) {
          // Schwellenwerte (threshold) werden nicht summiert, sondern übernommen
          if (k === 'threshold') out.onHit[k] = v;
          else add(out.onHit, k, v * rank);
        }
      }
      if (talent.active) {
        // Aktive Talente zählen nur aus der aktiven Spezialisierung.
        if (!activeSpec || spec.id === activeSpec) {
          out.actives.push({ specId: spec.id, ...talent.active });
        }
      }
    }
  }
  return out;
}

/**
 * Überträgt die Modifikatoren auf bereits berechnete Stats.
 * Reihenfolge: (Basis + additiv) × (1 + prozentual) — identisch zu Unity.
 */
export function applyTalentStats(stats, mods) {
  const mult = mods?.mult || {};
  const stat = mods?.stat || {};
  const out = { ...stats };

  out.dmg = Math.round((stats.dmg * (1 + (mult.dmg || 0))) * 10) / 10;
  out.hp = Math.round(stats.hp * (1 + (mult.hp || 0)));
  out.mp = Math.round(stats.mp * (1 + (mult.mp || 0)));
  out.arm = Math.round(stats.arm * (1 + (mult.arm || 0)));
  out.crit = Math.min(0.75, Math.round((stats.crit + (stat.crit || 0)) * 1000) / 1000);
  out.speed = Math.round(stats.speed * (1 + (mult.speed || 0)) * 1000) / 1000;
  out.haste = Math.round(((mult.haste || 0)) * 1000) / 1000;
  out.healPower = Math.round(((mult.healPower || 0)) * 1000) / 1000;
  out.damageTaken = Math.round(((mult.damageTaken || 0)) * 1000) / 1000;
  out.manaCost = Math.round(((mult.manaCost || 0)) * 1000) / 1000;
  out.rangeAdd = stat.rangeAdd || 0;
  out.attributes = stats.attributes;
  return out;
}

/** Klassenskill durch Talentmodifikatoren anpassen. */
export function modifySkill(skill, mods) {
  const m = mods?.skills?.[skill.id];
  if (!m) return skill;
  const out = { ...skill };
  if (m.costPct) out.cost = Math.max(1, Math.round(skill.cost * (1 + m.costPct)));
  if (m.cdPct) out.cd = Math.max(0.5, Math.round(skill.cd * (1 + m.cdPct) * 100) / 100);
  out.modifiers = m;
  return out;
}

/** Effektive Skillkosten inklusive globaler Manakosten-Senkung. */
export function effectiveCost(skill, mods) {
  const global = mods?.mult?.manaCost || 0;
  const skillMod = mods?.skills?.[skill.id]?.costPct || 0;
  return Math.max(1, Math.round(skill.cost * (1 + global) * (1 + skillMod)));
}

/** Effektiver Cooldown inklusive Angriffstempo (Haste). */
export function effectiveCooldown(skill, mods) {
  const haste = Math.min(0.5, mods?.mult?.haste || 0);
  return Math.max(0.35, Math.round(skill.cd * (1 - haste) * 100) / 100);
}

/** Schadensmultiplikator eines Klassenskills. */
export function skillDamageMultiplier(skillId, mods) {
  const m = mods?.skills?.[skillId];
  if (!m) return 1;
  return 1 + (m.dmgPct || 0);
}

/* =========================================================
   ANSICHT FÜR DEN CLIENT
   ========================================================= */

export function allocationView({ classId, level, allocation, activeSpec }) {
  const mods = talentModifiers({ classId, allocation, activeSpec });
  const total = talentPointsFor(level);
  const spent = spentPoints(allocation);
  return {
    level,
    activeSpec: activeSpec || null,
    pointsTotal: total,
    pointsSpent: spent,
    pointsFree: Math.max(0, total - spent),
    specs: specsOf(classId).map(spec => ({
      id: spec.id,
      name: spec.name,
      role: spec.role,
      icon: spec.icon,
      summary: spec.summary,
      active: spec.id === activeSpec,
      spent: spentInSpec(allocation, spec.id),
      talents: spec.talents.map(t => ({
        id: t.id,
        name: t.name,
        tier: t.tier,
        maxRank: t.maxRank,
        icon: t.icon,
        description: t.description,
        rank: Math.max(0, Number(((allocation || {})[spec.id] || {})[t.id]) || 0),
        locked: spentInSpec(allocation, spec.id) < (t.tier - 1) * TALENT_RULES.pointsRequiredPerTier,
        active: !!t.active
      }))
    })),
    actives: mods.actives.map(a => ({
      id: a.id, name: a.name, icon: a.icon, cost: a.cost, cd: a.cd, specId: a.specId
    })),
    bonuses: {
      dmgPct: mods.mult.dmg || 0,
      hpPct: mods.mult.hp || 0,
      mpPct: mods.mult.mp || 0,
      armorPct: mods.mult.arm || 0,
      hastePct: mods.mult.haste || 0,
      healPct: mods.mult.healPower || 0,
      damageTakenPct: mods.mult.damageTaken || 0,
      manaCostPct: mods.mult.manaCost || 0,
      critAdd: mods.stat.crit || 0
    },
    respecCost: respecCost(level, spent)
  };
}
