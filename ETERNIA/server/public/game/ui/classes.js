/**
 * ETERNIA · game/ui/classes.js
 *
 * Klassendaten für die Anzeige: Farben, Rollen, Grundwerte, Fertigkeiten und
 * Beschreibungen. Die Grundwerte entsprechen `server/src/config.js#CLASSES`;
 * Beschreibungen, Rollenbild und UI-Farben sind Darstellungsdaten.
 *
 * Der Client rechnet nichts damit — er zeigt nur, was der Server schickt.
 */

export const ROLES = {
  tank: { id: 'tank', name: 'Tank', color: '#6a9ad8', icon: '🛡', desc: 'Hält Schaden vom Rest der Gruppe fern.' },
  healer: { id: 'healer', name: 'Heiler', color: '#6ad88a', icon: '✚', desc: 'Hält die Gruppe am Leben.' },
  dps: { id: 'dps', name: 'Schaden', color: '#d87a5a', icon: '⚔', desc: 'Bringt Gegner zu Fall, schnell.' }
};

export const CLASSES = {
  warrior: {
    id: 'warrior', name: 'Krieger', role: 'tank', icon: '🛡', color: '#b8563c',
    baseHp: 160, baseMp: 40, baseDmg: 15, baseArmor: 6, baseCrit: 0.06, baseSpeed: 1.0,
    armorType: 'Platte', resource: 'Wut',
    desc: 'Ein Krieger entscheidet schnell und bereut langsam. Mit Rüstung, Wucht und ' +
      'einem Schild ist er der Fels, an dem die Gruppe Halt findet.',
    strengths: ['Hohe Rüstung', 'Viele Lebenspunkte', 'Flächenangriff im Nahkampf'],
    weaknesses: ['Wenig Mana', 'Geringe Reichweite', 'Anfällig gegen Magie'],
    skills: [
      { id: 'whirlwind', name: 'Wirbelwind', icon: '🌪', cost: 12, cd: 4.5, type: 'aoe', range: 3.2, desc: 'Wirbelt die Waffe im Kreis und trifft alle Gegner um dich herum.' },
      { id: 'shieldbash', name: 'Schildstoß', icon: '💥', cost: 16, cd: 7, type: 'control', range: 2.8, desc: 'Betäubt das Ziel für 2 s.' },
      { id: 'warcry', name: 'Kriegsschrei', icon: '🔥', cost: 20, cd: 16, type: 'buff', range: 0, desc: 'Erhöht Schaden und Rüstung der Gruppe für 15 s.' },
      { id: 'charge', name: 'Sturmangriff', icon: '➜', cost: 10, cd: 9, type: 'mobility', range: 12, desc: 'Stürmt zum Ziel und unterbricht dessen Zauber.' },
      { id: 'taunt', name: 'Spott', icon: '😤', cost: 8, cd: 20, type: 'control', range: 15, desc: 'Zwingt Gegner für 5 s, dich anzugreifen.' }
    ]
  },
  paladin: {
    id: 'paladin', name: 'Paladin', role: 'tank', icon: '⚜', color: '#d8b040',
    baseHp: 150, baseMp: 70, baseDmg: 13, baseArmor: 8, baseCrit: 0.05, baseSpeed: 1.0,
    armorType: 'Platte', resource: 'Glaube',
    desc: 'Ein Paladin ist eine Mauer mit Stimme. Er hält, und er sagt, warum es sich zu halten lohnt.',
    strengths: ['Sehr hohe Rüstung', 'Kann sich selbst heilen', 'Heilige Schadensart'],
    weaknesses: ['Langsam', 'Teure Zauber', 'Wenig Fernkampf'],
    skills: [
      { id: 'holystrike', name: 'Heiliger Stoß', icon: '✨', cost: 14, cd: 4, type: 'single', range: 2.8, desc: 'Verursacht heiligen Schaden und heilt dich um 20 %.' },
      { id: 'consecration', name: 'Weihe', icon: '🕯', cost: 22, cd: 8, type: 'aoe', range: 0, desc: 'Weiht den Boden für 8 s. Gegner darin erleiden Schaden.' },
      { id: 'layhands', name: 'Handauflegen', icon: '🙌', cost: 30, cd: 20, type: 'heal', range: 12, desc: 'Heilt das Ziel um 35 % seiner maximalen Gesundheit.' },
      { id: 'bubble', name: 'Heilige Barriere', icon: '🔒', cost: 25, cd: 24, type: 'defensive', range: 0, desc: 'Absorbiert Schaden, ohne ihn abzuwenden.' },
      { id: 'judgement', name: 'Richtspruch', icon: '⚖', cost: 12, cd: 6, type: 'ranged', range: 10, desc: 'Schleudert heiliges Licht auf das Ziel.' }
    ]
  },
  mage: {
    id: 'mage', name: 'Magier', role: 'dps', icon: '🔮', color: '#5a8ad8',
    baseHp: 110, baseMp: 110, baseDmg: 12, baseArmor: 2, baseCrit: 0.09, baseSpeed: 1.0,
    armorType: 'Stoff', resource: 'Mana', attackRange: 3.2,
    desc: 'Ein Magier rechnet, bevor er handelt — und die Rechnung ist meistens Feuer.',
    strengths: ['Höchste Reichweite', 'Flächenschaden', 'Kontrolle durch Einfrieren'],
    weaknesses: ['Wenig Leben', 'Teuer im Unterhalt', 'Langsamer Zauberaufbau'],
    skills: [
      { id: 'fireball', name: 'Feuerball', icon: '🔥', cost: 14, cd: 2.2, type: 'ranged', range: 12, desc: 'Ein Ball aus Feuer. Brennt auch nach dem Treffer.' },
      { id: 'frostnova', name: 'Frostnova', icon: '❄', cost: 22, cd: 6.5, type: 'aoe', range: 0, desc: 'Friert alle Gegner in der Nähe 2 s lang ein.' },
      { id: 'blink', name: 'Blinzeln', icon: '💨', cost: 12, cd: 6, type: 'mobility', range: 10, desc: 'Springt 10 m in Blickrichtung.' },
      { id: 'iceLance', name: 'Eislanze', icon: '🧊', cost: 18, cd: 5, type: 'ranged', range: 14, desc: 'Durchbohrt zwei Ziele hintereinander.' },
      { id: 'meteor', name: 'Meteor', icon: '☄', cost: 40, cd: 25, type: 'aoe', range: 15, desc: 'Ruft einen Meteor herab. Hoher Schaden, langsam.' }
    ]
  },
  warlock: {
    id: 'warlock', name: 'Hexenmeister', role: 'dps', icon: '💀', color: '#8a4ad8',
    baseHp: 105, baseMp: 130, baseDmg: 12, baseArmor: 3, baseCrit: 0.08, baseSpeed: 1.0,
    armorType: 'Stoff', resource: 'Seelen',
    desc: 'Ein Hexenmeister handelt mit Mächten, die nie eine Quittung ausstellen.',
    strengths: ['Schaden über Zeit', 'Lebensentzug', 'Beschwörungen'],
    weaknesses: ['Fragil', 'Kontrollverlust bei Übernutzung', 'Wenig Mobilität'],
    skills: [
      { id: 'shadowbolt', name: 'Schattenblitz', icon: '🌑', cost: 16, cd: 2.6, type: 'ranged', range: 12, desc: 'Ein Geschoss aus Schatten.' },
      { id: 'corruption', name: 'Verderbnis', icon: '☠', cost: 22, cd: 8, type: 'dot', range: 10, desc: 'Vergiftet das Ziel über 18 s.' },
      { id: 'lifeDrain', name: 'Lebensentzug', icon: '🩸', cost: 20, cd: 9, type: 'channel', range: 10, desc: 'Zieht Leben vom Ziel zu dir.' },
      { id: 'summonImp', name: 'Imp beschwören', icon: '👹', cost: 30, cd: 30, type: 'summon', range: 0, desc: 'Ruft einen kleinen Diener, der mitkämpft.' },
      { id: 'fear', name: 'Furcht', icon: '😱', cost: 18, cd: 14, type: 'control', range: 8, desc: 'Lässt Gegner für 6 s fliehen.' }
    ]
  },
  priest: {
    id: 'priest', name: 'Priester', role: 'healer', icon: '🕊', color: '#e0d8b0',
    baseHp: 100, baseMp: 140, baseDmg: 10, baseArmor: 3, baseCrit: 0.07, baseSpeed: 1.0,
    armorType: 'Stoff', resource: 'Mana', attackRange: 3.4,
    desc: 'Ein Priester glaubt. Manchmal ist das genug.',
    strengths: ['Stärkste Heilung', 'Wiederbelebung', 'Schildzauber'],
    weaknesses: ['Sehr wenig Leben', 'Kein Flächenschaden', 'Abhängig von Gruppe'],
    skills: [
      { id: 'mend', name: 'Wundheilung', icon: '💚', cost: 18, cd: 3.5, type: 'heal', range: 14, desc: 'Heilt das Ziel sofort.' },
      { id: 'renew', name: 'Erneuerung', icon: '🌿', cost: 26, cd: 9, type: 'hot', range: 14, desc: 'Heilt das Ziel über 15 s.' },
      { id: 'smite', name: 'Heilige Züchtigung', icon: '⚡', cost: 16, cd: 5, type: 'ranged', range: 12, desc: 'Heiliger Schaden, klein aber ehrlich.' },
      { id: 'shield', name: 'Schutzschild', icon: '🛡', cost: 24, cd: 12, type: 'defensive', range: 14, desc: 'Absorbiert Schaden für 12 s.' },
      { id: 'resurrect', name: 'Wiederbelebung', icon: '🕯', cost: 60, cd: 120, type: 'utility', range: 3, desc: 'Erweckt einen gefallenen Verbündeten.' }
    ]
  },
  druid: {
    id: 'druid', name: 'Druide', role: 'healer', icon: '🍃', color: '#6ab84a',
    baseHp: 120, baseMp: 120, baseDmg: 11, baseArmor: 5, baseCrit: 0.07, baseSpeed: 1.04,
    armorType: 'Leder', resource: 'Mana',
    desc: 'Ein Druide ist der Wald, der beschließt, Beine zu haben.',
    strengths: ['Heilung über Zeit', 'Formwandel', 'Naturwiderstand'],
    weaknesses: ['Mittelmäßig in allem', 'Wenig Burst', 'Formwandel braucht Zeit'],
    skills: [
      { id: 'rejuvenation', name: 'Verjüngung', icon: '☘', cost: 20, cd: 6, type: 'hot', range: 14, desc: 'Heilt über 12 s.' },
      { id: 'moonfire', name: 'Mondfeuer', icon: '🌙', cost: 15, cd: 4, type: 'ranged', range: 12, desc: 'Arkaner Schaden aus dem Nichts.' },
      { id: 'barkskin', name: 'Borkenhaut', icon: '🪵', cost: 24, cd: 14, type: 'defensive', range: 0, desc: 'Rüstung +50 % für 10 s.' },
      { id: 'bearForm', name: 'Bärengestalt', icon: '🐻', cost: 35, cd: 20, type: 'form', range: 0, desc: 'Verwandelt dich in einen Bären: mehr Leben, mehr Rüstung.' },
      { id: 'entangle', name: 'Wurzeln', icon: '🌱', cost: 18, cd: 10, type: 'control', range: 12, desc: 'Hält das Ziel 4 s am Boden fest.' }
    ]
  },
  rogue: {
    id: 'rogue', name: 'Schurke', role: 'dps', icon: '🗡', color: '#3a5a4a',
    baseHp: 125, baseMp: 60, baseDmg: 13, baseArmor: 3, baseCrit: 0.2, baseSpeed: 1.12,
    armorType: 'Leder', resource: 'Energie',
    desc: 'Ein Schurke steht nie dort, wo du hinsiehst. Das ist der ganze Trick.',
    strengths: ['Höchste Kritchance', 'Tarnung', 'Mobilität'],
    weaknesses: ['Wenig Leben', 'Schwach gegen Flächenschaden', 'Muss hinter das Ziel'],
    skills: [
      { id: 'knives', name: 'Wurfmesser', icon: '🔪', cost: 12, cd: 3, type: 'ranged', range: 10, desc: 'Wirft drei Messer.' },
      { id: 'shadowstep', name: 'Schattenschritt', icon: '🌑', cost: 15, cd: 6, type: 'mobility', range: 12, desc: 'Springt hinter das Ziel.' },
      { id: 'poison', name: 'Giftklinge', icon: '☠', cost: 18, cd: 12, type: 'dot', range: 2.8, desc: 'Vergiftet die Klinge für 12 s.' },
      { id: 'vanish', name: 'Verschwinden', icon: '💨', cost: 20, cd: 30, type: 'utility', range: 0, desc: 'Wirst unsichtbar. Der nächste Angriff kritisch.' },
      { id: 'fanOfKnives', name: 'Messerkreis', icon: '✳', cost: 25, cd: 9, type: 'aoe', range: 4, desc: 'Wirft Messer in alle Richtungen.' }
    ]
  },
  hunter: {
    id: 'hunter', name: 'Jäger', role: 'dps', icon: '🏹', color: '#8a6a3a',
    baseHp: 115, baseMp: 80, baseDmg: 14, baseArmor: 4, baseCrit: 0.14, baseSpeed: 1.06,
    armorType: 'Leder', resource: 'Fokus', attackRange: 9.0,
    desc: 'Ein Jäger wartet länger als du. Und das ist der Grund, warum du nicht mehr da bist.',
    strengths: ['Größte Reichweite', 'Fallen', 'Begleiter'],
    weaknesses: ['Schwach im Nahkampf', 'Braucht Abstand', 'Begleiter stirbt schnell'],
    skills: [
      { id: 'aimedshot', name: 'Gezielter Schuss', icon: '🎯', cost: 18, cd: 3.2, type: 'ranged', range: 20, desc: 'Lädt und trifft hart.' },
      { id: 'multishot', name: 'Mehrfachschuss', icon: '🎆', cost: 24, cd: 7, type: 'aoe', range: 18, desc: 'Trifft bis zu drei Ziele in einer Linie.' },
      { id: 'trapsnare', name: 'Falle', icon: '🪤', cost: 20, cd: 10, type: 'control', range: 10, desc: 'Legt eine Falle, die das Ziel festhält.' },
      { id: 'petCall', name: 'Begleiter rufen', icon: '🐺', cost: 25, cd: 25, type: 'summon', range: 0, desc: 'Ruft einen Wolf, der mitkämpft.' },
      { id: 'disengage', name: 'Rückzug', icon: '↩', cost: 10, cd: 12, type: 'mobility', range: 0, desc: 'Springt nach hinten und löst einen Schuss.' }
    ]
  }
};

export const CLASS_ORDER = ['warrior', 'paladin', 'mage', 'warlock', 'priest', 'druid', 'rogue', 'hunter'];

/** Startausrüstung je Klasse (nur Anzeige im Charakterfenster). */
export const STARTING_GEAR = {
  warrior: { weapon: 'rustySword', chest: 'ironArmor', boots: 'wandererBoots' },
  paladin: { weapon: 'ironSword', chest: 'ironArmor', amulet: 'copperRing' },
  mage: { weapon: 'rustySword', chest: 'clothRobe', ring: 'copperRing' },
  warlock: { weapon: 'rustySword', chest: 'clothRobe', amulet: 'copperRing' },
  priest: { weapon: 'rustySword', chest: 'clothRobe', ring: 'copperRing' },
  druid: { weapon: 'rustySword', chest: 'leatherVest' },
  rogue: { weapon: 'rustySword', chest: 'leatherVest', boots: 'wandererBoots' },
  hunter: { weapon: 'rustySword', chest: 'leatherVest', boots: 'wandererBoots' }
};

export function classOf(id) {
  return CLASSES[id] || CLASSES.warrior;
}

export function roleOf(id) {
  return ROLES[classOf(id).role] || ROLES.dps;
}

/** Farbverlauf für den Klassenring im Porträt. */
export function classGradient(id) {
  const c = classOf(id).color;
  return `radial-gradient(circle at 50% 30%, ${c}55, #0c1018 72%)`;
}

/** Kurzinfo für die Klassentafel im Charakterfenster. */
export function classSummary(id) {
  const c = classOf(id);
  return {
    name: c.name,
    role: ROLES[c.role].name,
    roleColor: ROLES[c.role].color,
    desc: c.desc,
    strengths: c.strengths,
    weaknesses: c.weaknesses
  };
}
