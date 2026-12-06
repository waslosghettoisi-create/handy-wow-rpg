/**
 * ETERNIA · game/data/items.js
 *
 * Gegenstandsdatenbank für Darstellung und Tooltips. Die tatsächlichen
 * Werte im Spiel erzeugt der Server (`makeItem`); hier stehen:
 *  - feste, benannte Gegenstände (Startausrüstung, Händlerware, Bossbeute)
 *  - Verbrauchsgüter
 *  - Materialien
 *  - Icons (prozedural / Emoji-Fallback) und 3D-Modelle für Bodenbeute
 *
 * Die Qualitätsstufen entsprechen server/src/config.js#RARITIES.
 */

export const RARITIES = {
  common: { id: 'common', name: 'Gewöhnlich', color: '#c8c8c8', glow: 0, weight: 52, affixes: 0, mult: 1.0 },
  uncommon: { id: 'uncommon', name: 'Ungewöhnlich', color: '#4ade80', glow: 0.2, weight: 28, affixes: 1, mult: 1.3 },
  rare: { id: 'rare', name: 'Selten', color: '#60a5fa', glow: 0.4, weight: 13, affixes: 2, mult: 1.7 },
  epic: { id: 'epic', name: 'Episch', color: '#c084fc', glow: 0.7, weight: 6, affixes: 3, mult: 2.2 },
  legendary: { id: 'legendary', name: 'Legendär', color: '#fb923c', glow: 1.0, weight: 1, affixes: 4, mult: 3.0 },
  mythic: { id: 'mythic', name: 'Mythisch', color: '#f43f5e', glow: 1.4, weight: 0.25, affixes: 5, mult: 3.8 }
};

export const SLOTS = {
  weapon: { id: 'weapon', name: 'Waffe', icon: '⚔', stat: 'dmg' },
  helm: { id: 'helm', name: 'Kopf', icon: '⛑' },
  chest: { id: 'chest', name: 'Brust', icon: '🥋' },
  legs: { id: 'legs', name: 'Beine', icon: '👖' },
  boots: { id: 'boots', name: 'Stiefel', icon: '👢' },
  gloves: { id: 'gloves', name: 'Handschuhe', icon: '🧤' },
  belt: { id: 'belt', name: 'Gürtel', icon: '🎗' },
  cloak: { id: 'cloak', name: 'Umhang', icon: '🧣' },
  ring: { id: 'ring', name: 'Ring', icon: '💍' },
  amulet: { id: 'amulet', name: 'Amulett', icon: '📿' },
  armor: { id: 'armor', name: 'Rüstung', icon: '🛡' },
  shield: { id: 'shield', name: 'Schild', icon: '🔰' }
};

/** Feste Gegenstände. `model` wählt das Bodenmodell, `icon` die Anzeige. */
export const ITEMS = {
  /* ---------------- Waffen ---------------- */
  rustySword: {
    id: 'rustySword', name: 'Verrostete Klinge', slot: 'weapon', rarity: 'common',
    ilvl: 1, dmg: 4, icon: '🗡', model: 'sword', value: 12,
    desc: 'Der Griff ist mit Leder umwickelt, das schon dreimal nachgeflickt wurde.'
  },
  ironSword: {
    id: 'ironSword', name: 'Eisenschwert', slot: 'weapon', rarity: 'uncommon',
    ilvl: 5, dmg: 14, crit: 0.02, icon: '⚔', model: 'sword', value: 140,
    desc: 'Ehrliche Arbeit aus Ashenmoor. Klingt dumpf, schneidet gut.'
  },
  obsidianSword: {
    id: 'obsidianSword', name: 'Obsidianklinge', slot: 'weapon', rarity: 'epic',
    ilvl: 62, dmg: 186, crit: 0.05, icon: '⚔', model: 'swordObsidian', value: 4200,
    desc: 'Geschmiedet im Krater. Die Klinge ist schwarz bis auf die Schneide, die glüht.'
  },
  ymirsAxt: {
    id: 'ymirsAxt', name: 'Ymir-Klinge', slot: 'weapon', rarity: 'legendary',
    ilvl: 42, dmg: 210, crit: 0.08, hp: 120, icon: '🪓', model: 'greatAxe', value: 9800,
    desc: 'So groß wie ein Mann, so kalt wie der Gott, der sie führte.'
  },
  sarrashsZepter: {
    id: 'sarrashsZepter', name: 'Zepter von Sarrash', slot: 'weapon', rarity: 'legendary',
    ilvl: 58, dmg: 240, mp: 200, crit: 0.06, icon: '🔱', model: 'scepter', value: 12000,
    desc: 'Es ist warm. Seit dreitausend Jahren.'
  },
  necromancerRobe: {
    id: 'necromancerRobe', name: 'Robe des Nekromanten', slot: 'chest', rarity: 'epic',
    ilvl: 8, arm: 12, mp: 60, icon: '🥋', model: 'robe', value: 900,
    desc: 'Die Nähte sind aus Haaren. Niemand will wissen, von wem.'
  },
  mortisSense: {
    id: 'mortisSense', name: 'Mortis’ Knochensense', slot: 'weapon', rarity: 'legendary',
    ilvl: 10, dmg: 42, crit: 0.1, icon: '🌾', model: 'scythe', value: 3200,
    desc: 'Der Stiel ist ein Rückgrat. Die Klinge erinnert sich an jede Ernte.'
  },

  /* ---------------- Rüstung ---------------- */
  clothRobe: {
    id: 'clothRobe', name: 'Leinenrobe', slot: 'chest', rarity: 'common',
    ilvl: 1, arm: 2, hp: 8, icon: '👕', model: 'robe', value: 10,
    desc: 'Riecht nach Seife und ein wenig nach Angst.'
  },
  ironArmor: {
    id: 'ironArmor', name: 'Eisenharnisch', slot: 'chest', rarity: 'uncommon',
    ilvl: 5, arm: 16, hp: 40, icon: '🥋', model: 'armor', value: 180,
    desc: 'Schwer, laut, aber er hält.'
  },
  leatherVest: {
    id: 'leatherVest', name: 'Lederwams', slot: 'chest', rarity: 'common',
    ilvl: 3, arm: 6, hp: 18, icon: '🧥', model: 'armor', value: 55,
    desc: 'Flexibel genug zum Schleichen, fest genug für einen Wolf.'
  },
  obsidianArmor: {
    id: 'obsidianArmor', name: 'Obsidianpanzer', slot: 'chest', rarity: 'epic',
    ilvl: 62, arm: 148, hp: 420, icon: '🥋', model: 'armor', value: 5200,
    desc: 'Glatt wie Glas, hart wie Groll.'
  },
  helmOfBones: {
    id: 'helmOfBones', name: 'Helm der Gebeine', slot: 'helm', rarity: 'epic',
    ilvl: 10, arm: 14, hp: 45, icon: '💀', model: 'helm', value: 1400,
    desc: 'Der Helm erinnert sich an den Kopf, der ihn trug.'
  },
  sunCrown: {
    id: 'sunCrown', name: 'Sonnenkrone', slot: 'helm', rarity: 'legendary',
    ilvl: 58, arm: 60, hp: 240, mp: 180, icon: '👑', model: 'helm', value: 15000,
    desc: 'Sie wärmt die Stirn. Sie wärmt auch die Gedanken.'
  },
  wandererBoots: {
    id: 'wandererBoots', name: 'Wanderstiefel', slot: 'boots', rarity: 'uncommon',
    ilvl: 4, arm: 4, hp: 12, icon: '👢', model: 'boots', value: 70,
    desc: 'Zwei Wochen Marsch ohne Blasen. Fast.'
  },

  /* ---------------- Schmuck ---------------- */
  copperRing: {
    id: 'copperRing', name: 'Kupferring', slot: 'ring', rarity: 'common',
    ilvl: 1, crit: 0.01, icon: '💍', model: 'ring', value: 20,
    desc: 'Grün angelaufen. Trotzdem Glück.'
  },
  moonAmulet: {
    id: 'moonAmulet', name: 'Mondamulett', slot: 'amulet', rarity: 'rare',
    ilvl: 15, mp: 45, crit: 0.02, icon: '📿', model: 'amulet', value: 620,
    desc: 'Bei Nacht leuchtet es schwach. Bei Vollmond flüstert es.'
  },

  /* ---------------- Verbrauch ---------------- */
  healingPotion: {
    id: 'healingPotion', name: 'Heiltrank', type: 'consumable', stack: 20,
    icon: '🧪', model: 'potion', value: 25, rarity: 'common',
    effect: { heal: 120 }, cooldown: 8,
    desc: 'Riecht nach Minze. Schmeckt nach Eisen. Hilft.'
  },
  manaPotion: {
    id: 'manaPotion', name: 'Manatrank', type: 'consumable', stack: 20,
    icon: '🔮', model: 'potionBlue', value: 30, rarity: 'common',
    effect: { mana: 90 }, cooldown: 8,
    desc: 'Blaue Flüssigkeit, die im Glas leise singt.'
  },
  antidote: {
    id: 'antidote', name: 'Gegengift', type: 'consumable', stack: 10,
    icon: '⚗', model: 'potionGreen', value: 22, rarity: 'common',
    effect: { cleanse: 'poison' }, cooldown: 15,
    desc: 'Bitter. Sehr bitter. Aber besser als das Gift.'
  },
  bread: {
    id: 'bread', name: 'Fladenbrot', type: 'consumable', stack: 20,
    icon: '🍞', model: 'bread', value: 4, rarity: 'common',
    effect: { heal: 25, regen: 10 }, cooldown: 1,
    desc: 'Dunkel, dicht, mit Kruste. Das beste Essen in Ashenmoor — nicht, dass das viel heißt.'
  },
  stew: {
    id: 'stew', name: 'Eintopf', type: 'consumable', stack: 5,
    icon: '🍲', model: 'bowl', value: 12, rarity: 'common',
    effect: { heal: 80, buff: 'wellFed' }, cooldown: 2,
    desc: 'Boris schmeißt alles rein, was er findet. Meistens funktioniert es.'
  },
  ale: {
    id: 'ale', name: 'Krug Bier', type: 'consumable', stack: 10,
    icon: '🍺', model: 'tankard', value: 6, rarity: 'common',
    effect: { buff: 'cheerful', mana: 20 }, cooldown: 2,
    desc: 'Soll Mut machen. Macht vor allem müde.'
  },
  waterskin: {
    id: 'waterskin', name: 'Wasserschlauch', type: 'consumable', stack: 10,
    icon: '🧴', model: 'waterskin', value: 8, rarity: 'common',
    effect: { heal: 15, mana: 25 }, cooldown: 1,
    desc: 'Leder, doppelt genäht, innen harzig. Hält zwei Tage.'
  },
  waterSac: {
    id: 'waterSac', name: 'Wüstensack', type: 'consumable', stack: 5,
    icon: '🏺', model: 'waterskin', value: 40, rarity: 'uncommon',
    effect: { heal: 40, mana: 60, buff: 'hydrated' }, cooldown: 1,
    desc: 'In Sandhafen kostet Wasser mehr als Gold. Diesen hier trägt man.'
  },
  torch: {
    id: 'torch', name: 'Fackel', type: 'consumable', stack: 20,
    icon: '🔥', model: 'torch', value: 3, rarity: 'common',
    effect: { light: true, duration: 300 },
    desc: 'Harz und Lumpen. Brennt zehn Minuten, riecht drei Stunden.'
  },
  rope: {
    id: 'rope', name: 'Seil', type: 'tool', stack: 5,
    icon: '🪢', model: 'rope', value: 15, rarity: 'common',
    desc: 'Dreißig Meter Hanf. Man weiß nie.'
  },
  repairKit: {
    id: 'repairKit', name: 'Reparaturkasten', type: 'tool', stack: 5,
    icon: '🧰', model: 'box', value: 60, rarity: 'uncommon',
    desc: 'Hammer, Nägel, Lederflicken. Für den Notfall.'
  },
  sharpeningStone: {
    id: 'sharpeningStone', name: 'Wetzstein', type: 'tool', stack: 5,
    icon: '🪨', model: 'stone', value: 25, rarity: 'common',
    desc: 'Grauschwarz, mit einer Kerbe in der Mitte von Jahren.'
  },
  blessing: {
    id: 'blessing', name: 'Segen der Dämmerung', type: 'service', value: 50, rarity: 'common',
    icon: '✨', model: null,
    desc: 'Ein kurzes Gebet, ein warmes Gefühl, ein kleiner Bonus.'
  },
  resurrect: {
    id: 'resurrect', name: 'Wiederbelebung', type: 'service', value: 120, rarity: 'common',
    icon: '🕯', model: null,
    desc: 'Der Priester holt dich zurück. Es kostet Gold und ein Stück Erinnerung.'
  },
  holyWater: {
    id: 'holyWater', name: 'Weihwasser', type: 'consumable', stack: 5,
    icon: '💧', model: 'potionBlue', value: 45, rarity: 'uncommon',
    effect: { cleanse: 'curse', heal: 60 }, cooldown: 12,
    desc: 'Gegen Untote ein Argument, gegen Flüche eine Option.'
  },

  /* ---------------- Materialien (Spiegel server/src/professions.js) ---------------- */
  ore_copper: { id: 'ore_copper', name: 'Kupfererz', type: 'material', tier: 1, stack: 200, icon: '🟫', model: 'ore', value: 6, rarity: 'common' },
  ore_iron: { id: 'ore_iron', name: 'Eisenerz', type: 'material', tier: 2, stack: 200, icon: '⬜', model: 'ore', value: 14, rarity: 'common' },
  ore_mithril: { id: 'ore_mithril', name: 'Mithrilerz', type: 'material', tier: 3, stack: 200, icon: '🟦', model: 'oreMithril', value: 34, rarity: 'uncommon' },
  ore_obsidian: { id: 'ore_obsidian', name: 'Obsidianerz', type: 'material', tier: 4, stack: 200, icon: '⬛', model: 'oreObsidian', value: 70, rarity: 'rare' },
  herb_silberblatt: { id: 'herb_silberblatt', name: 'Silberblatt', type: 'material', tier: 1, stack: 20, icon: '🌿', model: 'herb', value: 5, rarity: 'common' },
  herb_mondblute: { id: 'herb_mondblute', name: 'Mondblüte', type: 'material', tier: 2, stack: 200, icon: '🌙', model: 'herb', value: 12, rarity: 'common' },
  herb_schattendorn: { id: 'herb_schattendorn', name: 'Schattendorn', type: 'material', tier: 3, stack: 200, icon: '🥀', model: 'herbDark', value: 30, rarity: 'uncommon' },
  herb_sternenwurz: { id: 'herb_sternenwurz', name: 'Sternenwurz', type: 'material', tier: 4, stack: 200, icon: '✨', model: 'herbGlow', value: 62, rarity: 'rare' },
  hide_leicht: { id: 'hide_leicht', name: 'Leichte Haut', type: 'material', tier: 1, stack: 200, icon: '🟤', model: 'hide', value: 5, rarity: 'common' },
  hide_schwer: { id: 'hide_schwer', name: 'Schwere Haut', type: 'material', tier: 2, stack: 200, icon: '🟠', model: 'hide', value: 13, rarity: 'common' },
  hide_phantom: { id: 'hide_phantom', name: 'Phantomschuppen', type: 'material', tier: 3, stack: 200, icon: '🟣', model: 'hide', value: 32, rarity: 'uncommon' },
  hide_drache: { id: 'hide_drache', name: 'Drachenschuppen', type: 'material', tier: 4, stack: 200, icon: '🔴', model: 'scale', value: 68, rarity: 'rare' },
  essenz_gering: { id: 'essenz_gering', name: 'Geringe Essenz', type: 'material', tier: 1, stack: 200, icon: '🔹', model: 'essence', value: 8, rarity: 'common' },
  essenz_mächtig: { id: 'essenz_mächtig', name: 'Mächtige Essenz', type: 'material', tier: 2, stack: 200, icon: '🔷', model: 'essence', value: 20, rarity: 'common' },
  essenz_ewig: { id: 'essenz_ewig', name: 'Ewige Essenz', type: 'material', tier: 3, stack: 200, icon: '💠', model: 'essence', value: 48, rarity: 'uncommon' },

  /* ---------------- Beute-Materialien (nur Anzeige, Werte frei) ---------------- */
  wolfzahn: { id: 'wolfzahn', name: 'Wolfzahn', type: 'junk', stack: 50, icon: '🦷', model: 'tooth', value: 8, rarity: 'common' },
  moorwolfFell: { id: 'moorwolfFell', name: 'Moorwolf-Fell', type: 'material', stack: 20, icon: '🧶', model: 'hide', value: 45, rarity: 'uncommon' },
  knochenstaub: { id: 'knochenstaub', name: 'Knochenstaub', type: 'material', stack: 100, icon: '🦴', model: 'dust', value: 9, rarity: 'common' },
  rostklinge: { id: 'rostklinge', name: 'Rostklinge', type: 'junk', stack: 20, icon: '🗡', model: 'sword', value: 6, rarity: 'common' },
  fluchperle: { id: 'fluchperle', name: 'Fluchperle', type: 'material', stack: 50, icon: '⚫', model: 'essence', value: 38, rarity: 'uncommon' },
  grablicht: { id: 'grablicht', name: 'Grablicht', type: 'material', stack: 20, icon: '🕯', model: 'essence', value: 70, rarity: 'rare' },
  soulGem: { id: 'soulGem', name: 'Seelenstein', type: 'material', stack: 20, icon: '💎', model: 'gem', value: 260, rarity: 'rare' },
  keilerhauer: { id: 'keilerhauer', name: 'Keilerhauer', type: 'junk', stack: 50, icon: '🦷', model: 'tooth', value: 14, rarity: 'common' },
  borstenfell: { id: 'borstenfell', name: 'Borstenfell', type: 'material', stack: 20, icon: '🧵', model: 'hide', value: 60, rarity: 'uncommon' },
  spinnenseide: { id: 'spinnenseide', name: 'Spinnenseide', type: 'material', stack: 100, icon: '🕸', model: 'silk', value: 18, rarity: 'common' },
  giftdrüse: { id: 'giftdrüse', name: 'Giftdrüse', type: 'material', stack: 50, icon: '🧫', model: 'sac', value: 42, rarity: 'uncommon' },
  hexenkraut: { id: 'hexenkraut', name: 'Hexenkraut', type: 'material', stack: 100, icon: '🌿', model: 'herbDark', value: 22, rarity: 'common' },
  herzholz: { id: 'herzholz', name: 'Herzholz', type: 'material', stack: 20, icon: '🪵', model: 'wood', value: 120, rarity: 'rare' },
  mondrinde: { id: 'mondrinde', name: 'Mondrinde', type: 'material', stack: 20, icon: '🌳', model: 'wood', value: 95, rarity: 'uncommon' },
  moorblase: { id: 'moorblase', name: 'Moorblase', type: 'junk', stack: 50, icon: '🫧', model: 'sac', value: 11, rarity: 'common' },
  moorherzstein: { id: 'moorherzstein', name: 'Moorherzstein', type: 'material', stack: 10, icon: '🟢', model: 'gem', value: 320, rarity: 'rare' },
  frostzahn: { id: 'frostzahn', name: 'Frostzahn', type: 'junk', stack: 50, icon: '🦷', model: 'tooth', value: 30, rarity: 'common' },
  eisblut: { id: 'eisblut', name: 'Eisblut', type: 'material', stack: 20, icon: '🩸', model: 'essence', value: 150, rarity: 'uncommon' },
  eiskern: { id: 'eiskern', name: 'Eiskern', type: 'material', stack: 20, icon: '🧊', model: 'gem', value: 280, rarity: 'rare' },
  blutkristall: { id: 'blutkristall', name: 'Blutkristall', type: 'material', stack: 20, icon: '🔻', model: 'gem', value: 190, rarity: 'uncommon' },
  ritualmesser: { id: 'ritualmesser', name: 'Ritualmesser', type: 'junk', stack: 10, icon: '🔪', model: 'dagger', value: 75, rarity: 'uncommon' },
  ewigesEis: { id: 'ewigesEis', name: 'Ewiges Eis', type: 'material', stack: 10, icon: '❄', model: 'gem', value: 1400, rarity: 'legendary' },
  runenstein: { id: 'runenstein', name: 'Runenstein', type: 'material', stack: 20, icon: '🪨', model: 'stone', value: 110, rarity: 'uncommon' },
  sturmfeder: { id: 'sturmfeder', name: 'Sturmfeder', type: 'material', stack: 50, icon: '🪶', model: 'feather', value: 40, rarity: 'common' },
  skorpionstachel: { id: 'skorpionstachel', name: 'Skorpionstachel', type: 'junk', stack: 20, icon: '🦂', model: 'tooth', value: 85, rarity: 'uncommon' },
  erinnerungssplitter: { id: 'erinnerungssplitter', name: 'Erinnerungssplitter', type: 'material', stack: 50, icon: '🔮', model: 'gem', value: 130, rarity: 'uncommon' },
  glaswyrmSchuppe: { id: 'glaswyrmSchuppe', name: 'Glaswyrmschuppe', type: 'material', stack: 20, icon: '💠', model: 'scale', value: 260, rarity: 'rare' },
  glutkern: { id: 'glutkern', name: 'Glutkern', type: 'material', stack: 20, icon: '🔥', model: 'gem', value: 400, rarity: 'rare' },
  vermithrasHerz: { id: 'vermithrasHerz', name: 'Vermithras Herz', type: 'material', stack: 1, icon: '❤', model: 'gemBig', value: 48000, rarity: 'mythic' },
  aschenkrone: { id: 'aschenkrone', name: 'Aschenkrone', type: 'material', stack: 1, icon: '👑', model: 'helm', value: 32000, rarity: 'mythic' },

  /* ------------- Handelswaren (Spiegel server/src/items.js#STACKABLES) -------------
     Diese Ware verkaufen die Händler. Fehlte eine hier, zeigte das Fenster „◆"
     und den nackten Servernamen; der Preis kam dann auch nicht aus der Tabelle.
     Die `value`-Werte müssen zu `vendors.js#WARES` passen — das prüft
     `server/tests/vendor-tests.js`. */
  elixir_regen: {
    id: 'elixir_regen', name: 'Elixier der Regeneration', type: 'consumable', stack: 10,
    icon: '🧪', model: 'potionRed', value: 24, rarity: 'uncommon',
    effect: { heal: '30 %' }, cooldown: 20,
    desc: 'Stellt beim Trinken 30 % des maximalen Lebens wieder her.'
  },
  elixir_mana: {
    id: 'elixir_mana', name: 'Elixier des Manas', type: 'consumable', stack: 10,
    icon: '⚗', model: 'potionBlue', value: 24, rarity: 'uncommon',
    effect: { mana: '40 %' }, cooldown: 20,
    desc: 'Stellt beim Trinken 40 % des maximalen Manas wieder her.'
  },
  holy_water: {
    id: 'holy_water', name: 'Weihwasser', type: 'consumable', stack: 10,
    icon: '💧', model: 'flask', value: 22, rarity: 'uncommon',
    effect: { heal: '20 %', cleanse: 'all' }, cooldown: 30,
    desc: 'Heilt und reinigt zugleich.'
  },
  repair_kit: {
    id: 'repair_kit', name: 'Reparaturset', type: 'consumable', stack: 5,
    icon: '🧰', model: 'kit', value: 30, rarity: 'common',
    effect: { repair: 'equipped' }, cooldown: 1,
    desc: 'Setzt die Haltbarkeit aller angelegten Teile zurück.'
  },
  whetstone: {
    id: 'whetstone', name: 'Wetzstein', type: 'consumable', stack: 10,
    icon: '🪨', model: 'stone', value: 15, rarity: 'common',
    effect: { repair: 'weapon' }, cooldown: 1,
    desc: 'Schärft die Waffe. Repariert sie vollständig.'
  },
  wolf_pelt: {
    id: 'wolf_pelt', name: 'Wolfspelz', type: 'material', stack: 20,
    icon: '🐺', model: 'pelt', value: 14, rarity: 'common',
    desc: 'Dichtes Fell eines Moorwolfs. Grundstoff für Schneiderei.'
  },
  frostbeere: {
    id: 'frostbeere', name: 'Frostbeere', type: 'consumable', stack: 10,
    icon: '🫐', model: 'herb', value: 36, rarity: 'uncommon',
    effect: { mana: '25 %', buff: 'kaltblut' }, cooldown: 20,
    desc: 'Kühlt das Blut und schärft den Blick. Schmeckt nach Schnee und Metall.'
  },
  duftsalbe: {
    id: 'duftsalbe', name: 'Duftsalbe', type: 'consumable', stack: 5,
    icon: '🧴', model: 'salve', value: 42, rarity: 'uncommon',
    effect: { heal: '25 %' }, cooldown: 25,
    desc: 'Riecht nach Harz und hält Moorgeister fern. Lässt Wunden schneller schließen.'
  },
  drachenschuppe: {
    id: 'drachenschuppe', name: 'Drachenschuppe', type: 'material', stack: 20,
    icon: '🐲', model: 'scale', value: 68, rarity: 'rare',
    desc: 'Hart wie Eisen, leicht wie Leder. Der einzige Grund, warum Schmiedestädte existieren.'
  },
  glutfeder: {
    id: 'glutfeder', name: 'Glutfeder', type: 'material', stack: 20,
    icon: '🪶', model: 'feather', value: 55, rarity: 'uncommon',
    desc: 'Glüht noch Stunden nach dem Rupfen. Brennt in der Tasche, wenn man nicht aufpasst.'
  },
  wolf_fang: {
    id: 'wolf_fang', name: 'Zahn des Moors', type: 'material', stack: 20,
    icon: '🦷', model: 'tooth', value: 28, rarity: 'uncommon',
    desc: 'Ein harter Zahn. Alchemisten zahlen gut dafür.'
  },
  soul_essence: {
    id: 'soul_essence', name: 'Seelenessenz', type: 'material', stack: 20,
    icon: '🔮', model: 'essence', value: 90, rarity: 'rare',
    desc: 'Kalte Essenz, die in den Fingern kribbelt.'
  },
  bone_dust: {
    id: 'bone_dust', name: 'Knochenstaub', type: 'material', stack: 20,
    icon: '🦴', model: 'dust', value: 16, rarity: 'common',
    desc: 'Zermahlene Knochen aus den Ruinen.'
  },

  /* ---------------- Juwelen (Spiegel server/src/sockets.js) ---------------- */
  gem_ruby_1: { id: 'gem_ruby_1', name: 'Roher Rubin', type: 'gem', color: 'red', tier: 1, stack: 20, icon: '🔴', model: 'gem', value: 120, rarity: 'uncommon', stats: { strength: 4 } },
  gem_ruby_2: { id: 'gem_ruby_2', name: 'Reiner Rubin', type: 'gem', color: 'red', tier: 2, stack: 20, icon: '🔴', model: 'gem', value: 480, rarity: 'rare', stats: { strength: 9, stamina: 3 } },
  gem_ruby_3: { id: 'gem_ruby_3', name: 'Perfekter Rubin', type: 'gem', color: 'red', tier: 3, stack: 20, icon: '🔴', model: 'gem', value: 1900, rarity: 'epic', stats: { strength: 18, stamina: 8 } },
  gem_sapphire_1: { id: 'gem_sapphire_1', name: 'Roher Saphir', type: 'gem', color: 'blue', tier: 1, stack: 20, icon: '🔵', model: 'gem', value: 120, rarity: 'uncommon', stats: { intelligence: 4 } },
  gem_sapphire_2: { id: 'gem_sapphire_2', name: 'Reiner Saphir', type: 'gem', color: 'blue', tier: 2, stack: 20, icon: '🔵', model: 'gem', value: 480, rarity: 'rare', stats: { intelligence: 9, stamina: 3 } },
  gem_sapphire_3: { id: 'gem_sapphire_3', name: 'Perfekter Saphir', type: 'gem', color: 'blue', tier: 3, stack: 20, icon: '🔵', model: 'gem', value: 1900, rarity: 'epic', stats: { intelligence: 18, stamina: 8 } },
  gem_emerald_1: { id: 'gem_emerald_1', name: 'Roher Smaragd', type: 'gem', color: 'green', tier: 1, stack: 20, icon: '🟢', model: 'gem', value: 120, rarity: 'uncommon', stats: { agility: 4 } },
  gem_emerald_2: { id: 'gem_emerald_2', name: 'Reiner Smaragd', type: 'gem', color: 'green', tier: 2, stack: 20, icon: '🟢', model: 'gem', value: 480, rarity: 'rare', stats: { agility: 9, crit: 0.01 } },
  gem_emerald_3: { id: 'gem_emerald_3', name: 'Perfekter Smaragd', type: 'gem', color: 'green', tier: 3, stack: 20, icon: '🟢', model: 'gem', value: 1900, rarity: 'epic', stats: { agility: 18, crit: 0.02 } },
  gem_topaz_1: { id: 'gem_topaz_1', name: 'Roher Topas', type: 'gem', color: 'yellow', tier: 1, stack: 20, icon: '🟡', model: 'gem', value: 110, rarity: 'uncommon', stats: { stamina: 5 } },
  gem_topaz_2: { id: 'gem_topaz_2', name: 'Reiner Topas', type: 'gem', color: 'yellow', tier: 2, stack: 20, icon: '🟡', model: 'gem', value: 460, rarity: 'rare', stats: { stamina: 12 } },
  gem_topaz_3: { id: 'gem_topaz_3', name: 'Perfekter Topas', type: 'gem', color: 'yellow', tier: 3, stack: 20, icon: '🟡', model: 'gem', value: 1850, rarity: 'epic', stats: { stamina: 24 } },
  gem_amethyst_1: { id: 'gem_amethyst_1', name: 'Roher Amethyst', type: 'gem', color: 'purple', tier: 1, stack: 20, icon: '🟣', model: 'gem', value: 140, rarity: 'uncommon', stats: { crit: 0.008 } },
  gem_amethyst_2: { id: 'gem_amethyst_2', name: 'Reiner Amethyst', type: 'gem', color: 'purple', tier: 2, stack: 20, icon: '🟣', model: 'gem', value: 520, rarity: 'rare', stats: { crit: 0.018, damage: 2 } },
  gem_amethyst_3: { id: 'gem_amethyst_3', name: 'Perfekter Amethyst', type: 'gem', color: 'purple', tier: 3, stack: 20, icon: '🟣', model: 'gem', value: 2100, rarity: 'epic', stats: { crit: 0.035, damage: 5 } },
  gem_diamond_1: { id: 'gem_diamond_1', name: 'Splitterdiamant', type: 'gem', color: 'white', tier: 1, stack: 20, icon: '⚪', model: 'gem', value: 160, rarity: 'uncommon', stats: { allStats: 1 } },
  gem_diamond_2: { id: 'gem_diamond_2', name: 'Reiner Diamant', type: 'gem', color: 'white', tier: 2, stack: 20, icon: '⚪', model: 'gem', value: 600, rarity: 'rare', stats: { allStats: 3 } }
};

export const ITEM_ORDER = Object.keys(ITEMS);

/* =========================================================
   Abfragen
   ========================================================= */

export function item(id) {
  return ITEMS[id] || null;
}

export function rarityOf(id) {
  const it = ITEMS[id];
  return RARITIES[it?.rarity] || RARITIES.common;
}

export function slotOf(id) {
  const it = ITEMS[id];
  return it ? SLOTS[it.slot] || null : null;
}

export function isEquippable(id) {
  const it = ITEMS[id];
  return !!(it && it.slot);
}

export function isConsumable(id) {
  const it = ITEMS[id];
  return !!(it && it.type === 'consumable');
}

export function itemsBySlot(slot) {
  return ITEM_ORDER.map(id => ITEMS[id]).filter(it => it.slot === slot);
}

export function itemsByType(type) {
  return ITEM_ORDER.map(id => ITEMS[id]).filter(it => it.type === type);
}

export function itemsOfTier(tier) {
  return ITEM_ORDER.map(id => ITEMS[id]).filter(it => it.tier === tier);
}

/** Werkzeug-IDs fürs Inventar (Reparatur, Wetzstein, Seil). */
export const TOOL_IDS = ITEM_ORDER.filter(id => ITEMS[id].type === 'tool');

/** Preisspanne für Auktionsempfehlungen (±20 %). */
export function priceRange(id) {
  const it = ITEMS[id];
  if (!it || !it.value) return null;
  return { min: Math.round(it.value * 0.8), max: Math.round(it.value * 1.2), mid: it.value };
}

/** Vergleich zweier Gegenstände für Tooltips (Delta-Anzeige). */
export function compareStats(a, b) {
  if (!a || !b) return null;
  const keys = ['dmg', 'arm', 'hp', 'mp', 'crit'];
  const delta = {};
  for (const k of keys) {
    const d = (a[k] || 0) - (b[k] || 0);
    if (Math.abs(d) > 0.0001) delta[k] = Math.round(d * 100) / 100;
  }
  return delta;
}

/** Zerlegt einen Gegenstand in Anzeigezeilen für den Tooltip. */
export function statLines(it) {
  if (!it) return [];
  const lines = [];
  if (it.dmg) lines.push({ key: 'dmg', label: 'Schaden', value: it.dmg });
  if (it.arm) lines.push({ key: 'arm', label: 'Rüstung', value: it.arm });
  if (it.hp) lines.push({ key: 'hp', label: 'Leben', value: it.hp });
  if (it.mp) lines.push({ key: 'mp', label: 'Mana', value: it.mp });
  if (it.crit) lines.push({ key: 'crit', label: 'Kritische Chance', value: (it.crit * 100).toFixed(1) + '%' });
  return lines;
}

/** Server-Item (dynamisch erzeugt) mit Anzeige-Infos anreichern. */
export function decorateServerItem(raw) {
  if (!raw) return null;
  const base = ITEMS[raw.id] || {};
  const rarity = RARITIES[raw.rarity] || RARITIES.common;
  return {
    ...base,
    ...raw,
    rarityInfo: rarity,
    icon: raw.icon || base.icon || '❔',
    displayName: raw.name || base.name || 'Unbekannt',
    color: rarity.color
  };
}
