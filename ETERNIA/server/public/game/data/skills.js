/**
 * ETERNIA · game/data/skills.js
 *
 * Die acht Klassen mit ihrer Fertigkeitenleiste — gespiegelt aus
 * `server/src/config.js` (CLASSES). Der Client braucht:
 *   - Namen, Symbole, Manakosten und Abklingzeiten für die Leiste
 *   - Kurzbeschreibungen für Werkzeugtips
 *   - Reichweite für die Zielhilfe
 *
 * Wirkung und Schaden stehen NICHT hier: die rechnet der Server.
 */

/** Alle Klassen in Anzeigereihenfolge. */
export const CLASS_ORDER = ['warrior', 'paladin', 'mage', 'warlock', 'priest', 'druid', 'rogue', 'hunter'];

/** Rollen für Gruppenanzeigen. */
export const CLASS_ROLES = {
  warrior: 'tank', paladin: 'tank',
  priest: 'healer', druid: 'healer',
  mage: 'dps', warlock: 'dps', rogue: 'dps', hunter: 'dps'
};

export const ROLE_NAMES = { tank: 'Tank', healer: 'Heiler', dps: 'Schaden' };

/**
 * Fertigkeiten je Klasse. `slot` 0–2 sind die Klassenfähigkeiten,
 * Slot 3 ist die aktive Talentfähigkeit (serverseitig gesetzt).
 */
export const SKILLS = {
  warrior: [
    { id: 'whirlwind', name: 'Wirbelwind', icon: '🌪', cost: 12, cd: 4.5, range: 4.2, area: true, desc: 'Wirbelt die Waffe und trifft alle Gegner im Umkreis.' },
    { id: 'shieldbash', name: 'Schildstoß', icon: '💥', cost: 16, cd: 7, range: 3.2, desc: 'Betäubt das Ziel kurz und unterbricht Zauber.' },
    { id: 'warcry', name: 'Kriegsschrei', icon: '🔥', cost: 20, cd: 16, range: 0, area: true, desc: 'Stärkt den eigenen Schaden kurzzeitig.' },
    { id: 'charge', name: 'Sturmangriff', icon: '🐎', cost: 10, cd: 12, range: 18, mobility: true, desc: 'Stürmt zum Ziel und betäubt es kurz.' },
    { id: 'rend', name: 'Zerfleischen', icon: '🩸', cost: 18, cd: 9, range: 3, dot: true, desc: 'Blutung, die über mehrere Sekunden Schaden zufügt.' },
    { id: 'slam', name: 'Zerschmettern', icon: '🪓', cost: 22, cd: 6, range: 3.4, area: true, desc: 'Schwerer Hieb, trifft alles vor dir.' }
  ],
  paladin: [
    { id: 'holystrike', name: 'Heiliger Stoß', icon: '✨', cost: 14, cd: 4, range: 3.2, desc: 'Heiliger Schaden am Ziel, kleine Selbstheilung.' },
    { id: 'consecration', name: 'Weihe', icon: '🕯', cost: 22, cd: 8, range: 0, area: true, desc: 'Weiht den Boden; Gegner im Feld erleiden Schaden.' },
    { id: 'layhands', name: 'Handauflegen', icon: '🙌', cost: 30, cd: 20, range: 0, heal: true, desc: 'Starke Heilung, auch auf Verbündete.' },
    { id: 'hammerofwrath', name: 'Zornhammer', icon: '🔨', cost: 18, cd: 6, range: 20, desc: 'Heiliger Hammer aus der Ferne.' },
    { id: 'divineshield', name: 'Göttlicher Schild', icon: '🛡', cost: 26, cd: 18, range: 0, desc: 'Schützt kurzzeitig vor Schaden.' },
    { id: 'flashoflight', name: 'Lichtblitz', icon: '💡', cost: 12, cd: 2.5, range: 0, heal: true, desc: 'Schnelle, billige Heilung.' }
  ],
  mage: [
    { id: 'fireball', name: 'Feuerball', icon: '🔥', cost: 14, cd: 2.2, range: 24, desc: 'Fernkampf-Feuerschaden mit kleiner Fläche.' },
    { id: 'frostnova', name: 'Frostnova', icon: '❄', cost: 22, cd: 6.5, range: 0, area: true, desc: 'Friert alle Gegner im Umkreis ein.' },
    { id: 'blink', name: 'Blinzeln', icon: '💨', cost: 12, cd: 6, range: 0, mobility: true, desc: 'Springt einige Meter nach vorn.' },
    { id: 'frostbolt', name: 'Frostblitz', icon: '🧊', cost: 12, cd: 2.5, range: 26, desc: 'Frostschaden, verlangsamt das Ziel.' },
    { id: 'arcaneintellect', name: 'Arkane Intelligenz', icon: '📘', cost: 0, cd: 30, range: 0, desc: 'Erhöht kurzzeitig den maximalen Manavorrat.' },
    { id: 'pyroblast', name: 'Pyroschlag', icon: '☄', cost: 34, cd: 12, range: 26, desc: 'Langer Zauber mit sehr hohem Schaden.' }
  ],
  warlock: [
    { id: 'shadowbolt', name: 'Schattenblitz', icon: '🌑', cost: 16, cd: 2.6, range: 24, desc: 'Schattenschaden über Zeit beim Ziel.' },
    { id: 'corruption', name: 'Verderbnis', icon: '☠', cost: 22, cd: 8, range: 20, dot: true, desc: 'Fluch, der über mehrere Sekunden Schaden zufügt.' },
    { id: 'lifeDrain', name: 'Lebensentzug', icon: '🩸', cost: 20, cd: 9, range: 18, heal: true, desc: 'Zieht Leben vom Ziel zum Hexenmeister um.' },
    { id: 'fear', name: 'Furcht', icon: '😱', cost: 18, cd: 14, range: 12, desc: 'Das Ziel flieht kurz.' },
    { id: 'immolate', name: 'Feuerbrand', icon: '🕯', cost: 20, cd: 6, range: 20, dot: true, desc: 'Brennender Fluch über mehrere Sekunden.' },
    { id: 'soulharvest', name: 'Seelenernte', icon: '💀', cost: 0, cd: 25, range: 0, heal: true, desc: 'Zehrst die Seele eines gefallenen Gegners und heilst dich.' }
  ],
  priest: [
    { id: 'mend', name: 'Wundheilung', icon: '💚', cost: 18, cd: 3.5, range: 0, heal: true, desc: 'Sofortheilung, bevorzugt auf Verbündete.' },
    { id: 'renew', name: 'Erneuerung', icon: '🌿', cost: 26, cd: 9, range: 0, heal: true, hot: true, desc: 'Heilung über Zeit.' },
    { id: 'smite', name: 'Heilige Züchtigung', icon: '⚡', cost: 16, cd: 5, range: 22, desc: 'Heiliger Schaden aus der Ferne.' },
    { id: 'shield', name: 'Machtwort: Schild', icon: '🔵', cost: 24, cd: 12, range: 0, desc: 'Absorbiert eingehenden Schaden.' },
    { id: 'dispel', name: 'Bannen', icon: '🫧', cost: 14, cd: 8, range: 0, desc: 'Entfernt Flüche und Gifte von dir.' },
    { id: 'holyfire', name: 'Heiliges Feuer', icon: '🔆', cost: 22, cd: 7, range: 20, dot: true, desc: 'Heiliger Schaden mit Nachbrennen.' }
  ],
  druid: [
    { id: 'rejuvenation', name: 'Verjüngung', icon: '☘', cost: 20, cd: 6, range: 0, heal: true, hot: true, desc: 'Heilung über Zeit auf ein Ziel.' },
    { id: 'moonfire', name: 'Mondfeuer', icon: '🌙', cost: 15, cd: 4, range: 20, desc: 'Arkanschaden mit kurzem Nachbrennen.' },
    { id: 'barkskin', name: 'Borkenhaut', icon: '🪵', cost: 24, cd: 14, range: 0, desc: 'Erhöht kurzzeitig die Rüstung.' },
    { id: 'wrath', name: 'Zorn', icon: '🌩', cost: 14, cd: 3, range: 22, desc: 'Naturzauber aus der Ferne.' },
    { id: 'shred', name: 'Zerfetzen', icon: '🐾', cost: 16, cd: 4, range: 3, dot: true, desc: 'Klauenangriff, der blutet.' },
    { id: 'regrowth', name: 'Nachwachsen', icon: '🌱', cost: 26, cd: 10, range: 0, heal: true, desc: 'Sofortheilung mit Nachhall.' }
  ],
  rogue: [
    { id: 'knives', name: 'Wurfmesser', icon: '🔪', cost: 12, cd: 3, range: 18, desc: 'Mehrere Messer im Fächer nach vorn.' },
    { id: 'shadowstep', name: 'Schattenschritt', icon: '🌑', cost: 15, cd: 6, range: 12, mobility: true, desc: 'Springt hinter das Ziel und erhöht kurz den Schaden.' },
    { id: 'poison', name: 'Giftklinge', icon: '☠', cost: 18, cd: 12, range: 3, dot: true, desc: 'Vergiftet die Waffe; Angriffe fügen Giftschaden zu.' },
    { id: 'sinisterstrike', name: 'Finsterer Stoß', icon: '🗡', cost: 10, cd: 2, range: 3, desc: 'Schneller, billiger Stich.' },
    { id: 'evasion', name: 'Entrinnen', icon: '💨', cost: 16, cd: 15, range: 0, desc: 'Erhöht kurzzeitig die Ausweichchance.' },
    { id: 'eviscerate', name: 'Ausweiden', icon: '🩸', cost: 24, cd: 5, range: 3, desc: 'Heftiger Schlussstoß mit hohem Schaden.' }
  ],
  hunter: [
    { id: 'aimedshot', name: 'Gezielter Schuss', icon: '🎯', cost: 18, cd: 3.2, range: 32, desc: 'Präziser Fernkampfschaden, hohe Kritchance.' },
    { id: 'multishot', name: 'Mehrfachschuss', icon: '🎆', cost: 24, cd: 7, range: 28, area: true, desc: 'Pfeile im Fächer, treffen mehrere Ziele.' },
    { id: 'trapsnare', name: 'Falle', icon: '🪤', cost: 20, cd: 10, range: 8, desc: 'Falle am Boden, die Gegner festhält.' },
    { id: 'serpentsting', name: 'Schlangenbiss', icon: '🐍', cost: 14, cd: 5, range: 26, dot: true, desc: 'Giftpfeil, der über Zeit schadet.' },
    { id: 'aspectcheetah', name: 'Aspekt des Geparden', icon: '🐆', cost: 12, cd: 20, range: 0, desc: 'Erhöht kurzzeitig das Lauftempo.' },
    { id: 'killcommand', name: 'Todeskommando', icon: '🐺', cost: 22, cd: 8, range: 12, desc: 'Ein Begleiter greift das Ziel an.' }
  ]
};

/** Grundwerte der Klassen (nur Anzeige im Charakterfenster). */
export const CLASS_BASE = {
  warrior: { baseHp: 160, baseMp: 40, baseDmg: 15, baseArmor: 6, baseCrit: 0.06, baseSpeed: 1.0 },
  paladin: { baseHp: 150, baseMp: 70, baseDmg: 13, baseArmor: 8, baseCrit: 0.05, baseSpeed: 1.0 },
  mage: { baseHp: 110, baseMp: 110, baseDmg: 12, baseArmor: 2, baseCrit: 0.09, baseSpeed: 1.0 },
  warlock: { baseHp: 105, baseMp: 130, baseDmg: 12, baseArmor: 3, baseCrit: 0.08, baseSpeed: 1.0 },
  priest: { baseHp: 100, baseMp: 140, baseDmg: 10, baseArmor: 3, baseCrit: 0.07, baseSpeed: 1.0 },
  druid: { baseHp: 120, baseMp: 120, baseDmg: 11, baseArmor: 5, baseCrit: 0.07, baseSpeed: 1.04 },
  rogue: { baseHp: 125, baseMp: 60, baseDmg: 13, baseArmor: 3, baseCrit: 0.2, baseSpeed: 1.12 },
  hunter: { baseHp: 115, baseMp: 80, baseDmg: 14, baseArmor: 4, baseCrit: 0.14, baseSpeed: 1.06 }
};

/** Grundreichweite des Grundangriffs (Server: attackRange, sonst 2.6). */
export const ATTACK_RANGE = 2.6;

/** Anzahl belegbarer Leistenplätze im HUD. */
export const ABILITY_SLOTS = 4;

/** Höchststufe (Server: MAX_LEVEL). */
export const MAX_LEVEL = 100;

/* =========================================================
   Funktionen
   ========================================================= */

export function classSkills(classId) {
  return SKILLS[classId] || SKILLS.warrior;
}

/** Fertigkeitenliste für die HUD-Leiste: 3 Klassenfähigkeiten + Talentplatz. */
export function hudSkills(classId) {
  const list = classSkills(classId).map((s, i) => ({ ...s, slot: i }));
  list.push({ id: '__talent__', name: 'Talentfähigkeit', icon: '🌳', cost: 0, cd: 0, slot: 3, desc: 'Wird über den Talentbaum freigeschaltet.' });
  return list;
}

export function skillOf(classId, slot) {
  if (slot === 3) return null;
  return classSkills(classId)[slot] || null;
}

export function classBase(classId) {
  return CLASS_BASE[classId] || CLASS_BASE.warrior;
}

export function classRole(classId) {
  return CLASS_ROLES[classId] || 'dps';
}

/** Reichweite für die Zielhilfe: Zaubernde Klassen greifen aus der Ferne an. */
export function classAttackRange(classId) {
  return classId === 'hunter' ? 9.0
    : classId === 'mage' || classId === 'priest' || classId === 'warlock' ? 3.4
      : ATTACK_RANGE;
}

/** Kurzer Text für den Werkzeugtip einer Fertigkeit. */
export function skillTooltip(skill) {
  if (!skill) return '';
  const parts = [skill.name];
  if (skill.cost) parts.push(`${skill.cost} Mana`);
  if (skill.cd) parts.push(`${skill.cd} s Abklingzeit`);
  if (skill.range) parts.push(`${skill.range} m Reichweite`);
  return `${parts.join(' · ')}\n${skill.desc || ''}`;
}

/** Erfahrungsbedarf für die nächste Stufe (Server: xpNeeded). */
export function xpNeeded(level) {
  // Muss zu server/src/config.js passen: floor(55 · level^1.52)
  const l = Math.max(1, Math.floor(level));
  return Math.floor(55 * Math.pow(l, 1.52));
}
