/**
 * ETERNIA · game/data/mobs.js
 *
 * Gegnerdefinitionen für den Client. Zwei Aufgaben:
 *
 *  1. DARSTELLUNG — Körperform, Farben, Größe, Waffen, Bewegung, Angriffseffekt.
 *     Das ist reine Optik; sie darf frei erfunden sein.
 *  2. ANZEIGEWERTE — Name, Stufe, Lebensbalken-Farbe, Elite-/Bossmarkierung.
 *
 * WICHTIG (Ehrlichkeit): Die Gegner in `ashenfall` entsprechen 1:1 den
 * Serverwerten aus `server/src/config.js#ENEMIES`. Alle weiteren Gegner sind
 * für die Weltdarstellung angelegt; ihre Werte kommen im Spiel vom Server,
 * sobald die Serverwelt um diese Zonen erweitert ist. Bis dahin zeigt der
 * Client sie nur in der Welt, ohne echtes Kampfverhalten.
 */

/** Körperbau-Vorlagen. Jede Figur wird aus diesen Bausteinen zusammengesetzt. */
export const BODY_PLANS = {
  biped: { height: 1.8, torso: 0.42, head: 0.26, limbs: 2, stance: 0.34 },
  bipedSmall: { height: 1.25, torso: 0.34, head: 0.28, limbs: 2, stance: 0.24 },
  bipedHuge: { height: 2.6, torso: 0.72, head: 0.34, limbs: 2, stance: 0.5 },
  quadruped: { height: 1.1, torso: 0.5, head: 0.3, limbs: 4, stance: 0.5 },
  quadrupedHuge: { height: 1.9, torso: 0.9, head: 0.48, limbs: 4, stance: 0.8 },
  floating: { height: 1.7, torso: 0.4, head: 0.3, limbs: 2, stance: 0, hover: 0.9 },
  arachnid: { height: 0.9, torso: 0.5, head: 0.22, limbs: 8, stance: 0.6 },
  insectoid: { height: 0.7, torso: 0.42, head: 0.2, limbs: 6, stance: 0.4 },
  serpent: { height: 1.2, torso: 0.4, head: 0.24, limbs: 0, stance: 0 },
  slime: { height: 0.8, torso: 0.6, head: 0.4, limbs: 0, stance: 0 },
  golem: { height: 3.2, torso: 1.0, head: 0.38, limbs: 2, stance: 0.62 },
  elemental: { height: 2.2, torso: 0.6, head: 0, limbs: 0, stance: 0, hover: 0.5 },
  tree: { height: 4.2, torso: 0.9, head: 0, limbs: 2, stance: 0.7 },
  bird: { height: 0.9, torso: 0.3, head: 0.16, limbs: 2, stance: 0, hover: 2.2 }
};

/** Fraktionsfarben für Lebensbalken und Minimap. */
export const HOSTILITY = {
  hostile: { color: '#d64545', label: 'feindlich' },
  neutral: { color: '#d6b545', label: 'neutral' },
  friendly: { color: '#45b45f', label: 'freundlich' }
};

/** Angriffsarten bestimmen Animation und Effekt beim Zuschlagen. */
export const ATTACK_STYLES = {
  bite: { windup: 0.28, swing: 0.16, effect: 'blood', sound: 'hit', lunge: 0.7 },
  claw: { windup: 0.24, swing: 0.14, effect: 'blood', sound: 'hit', lunge: 0.5 },
  weapon: { windup: 0.34, swing: 0.2, effect: 'hit', sound: 'swing', lunge: 0.4 },
  staff: { windup: 0.42, swing: 0.22, effect: 'shadow', sound: 'fire', lunge: 0.2, ranged: true },
  bow: { windup: 0.48, swing: 0.12, effect: 'arrow', sound: 'arrow', lunge: 0, ranged: true },
  magic: { windup: 0.6, swing: 0.2, effect: 'fire', sound: 'fire', lunge: 0, ranged: true },
  slam: { windup: 0.55, swing: 0.26, effect: 'dust', sound: 'hit', lunge: 0.8, shake: 0.35 },
  sting: { windup: 0.2, swing: 0.1, effect: 'blood', sound: 'hit', lunge: 0.6 },
  breath: { windup: 0.9, swing: 0.5, effect: 'fire', sound: 'fire', lunge: 0, ranged: true, shake: 0.2 }
};

/**
 * Gegnerkatalog.
 *
 * Felder:
 *   plan      Körperbau (BODY_PLANS)
 *   colors    { body, accent, eye } — werden zur Laufzeit gesetzt
 *   scale     Größenmultiplikator
 *   move      Bewegungsstil: walk | hop | crawl | hover | slither | lumber
 *   attack    Angriffsstil (ATTACK_STYLES)
 *   weapon    sichtbare Waffe (oder null)
 *   level     [min, max] für Anzeige
 *   family    Kategorie fürs Bestiarium
 */
export const MOBS = {
  /* ---------------- Ashenfall (Serverdaten) ---------------- */
  wolf: {
    id: 'wolf', name: 'Moorwolf', family: 'bestie',
    plan: 'quadruped', scale: 0.92,
    colors: { body: 0x4a4238, accent: 0x2a251e, eye: 0xd8c060 },
    move: 'walk', attack: 'bite', weapon: null,
    level: [1, 3], hp: 34, dmg: 7, speed: 3.3,
    aggro: 13, xp: 16, ilvl: 1, hostility: 'hostile',
    sound: 'growl', loot: ['hide_leicht', 'wolfzahn'],
    desc: 'Ein ausgehungerter Wolf, der im Nebel zwischen den Hügeln jagt.'
  },
  skeleton: {
    id: 'skeleton', name: 'Skelettkrieger', family: 'untot',
    plan: 'biped', scale: 1.0,
    colors: { body: 0xd8d2c0, accent: 0x8a8474, eye: 0xff7a3a },
    move: 'walk', attack: 'weapon', weapon: 'rustySword',
    level: [3, 6], hp: 62, dmg: 11, speed: 1.9,
    aggro: 13, xp: 28, ilvl: 2, hostility: 'hostile',
    sound: 'rattle', loot: ['knochenstaub', 'rostklinge'],
    desc: 'Ein längst gefallener Soldat, dem die Katakomben keine Ruhe lassen.'
  },
  shaman: {
    id: 'shaman', name: 'Knochenpriester', family: 'untot',
    plan: 'biped', scale: 1.02, robe: true,
    colors: { body: 0x6a5a48, accent: 0x2a2018, eye: 0x8ad4ff },
    move: 'walk', attack: 'staff', weapon: 'boneStaff', ranged: true,
    level: [5, 8], hp: 54, dmg: 9, speed: 1.5,
    aggro: 16, xp: 38, ilvl: 3, hostility: 'hostile',
    sound: 'chant', loot: ['knochenstaub', 'fluchperle'],
    desc: 'Er spricht mit den Toten. Die Toten antworten.'
  },
  necromancer: {
    id: 'necromancer', name: 'Malakar, der Nekromant', family: 'untot',
    plan: 'bipedHuge', scale: 1.0, robe: true, boss: true, crown: true,
    colors: { body: 0x241a2e, accent: 0x6a2a8a, eye: 0xff2a5a },
    move: 'walk', attack: 'magic', weapon: 'necroStaff', ranged: true,
    level: [8, 8], hp: 1100, dmg: 17, speed: 1.5,
    aggro: 30, xp: 600, ilvl: 8, hostility: 'hostile', bossBar: true,
    sound: 'laugh', loot: ['necromancerRobe', 'soulGem'],
    phases: [
      { at: 1.0, label: 'Beschwörung', ability: 'summonSkeletons' },
      { at: 0.6, label: 'Todeswelle', ability: 'deathWave', warning: 2.0 },
      { at: 0.3, label: 'Knochensturm', ability: 'boneStorm', enrage: true }
    ],
    desc: 'Der Herr der Katakomben. Er hat Ashenmoor dreimal belagert und dreimal verloren — noch.'
  },

  /* ---------------- Dunkelgrund ---------------- */
  boar: {
    id: 'boar', name: 'Borstenkeiler', family: 'bestie',
    plan: 'quadruped', scale: 1.05,
    colors: { body: 0x3a3228, accent: 0x1e1812, eye: 0xb04a2a },
    move: 'walk', attack: 'bite', weapon: null,
    level: [10, 13], hp: 120, dmg: 18, speed: 2.8,
    aggro: 11, xp: 90, ilvl: 10, hostility: 'hostile',
    sound: 'snort', loot: ['hide_schwer', 'keilerhauer'],
    desc: 'Ein Keiler, der lieber angreift als flieht — und das ist meistens dumm.'
  },
  spider: {
    id: 'spider', name: 'Schattenweberin', family: 'bestie',
    plan: 'arachnid', scale: 1.1,
    colors: { body: 0x1e1a22, accent: 0x5a2a6a, eye: 0xa84aff },
    move: 'crawl', attack: 'sting', weapon: null,
    level: [11, 15], hp: 95, dmg: 22, speed: 4.1,
    aggro: 14, xp: 105, ilvl: 11, hostility: 'hostile',
    sound: 'hiss', loot: ['spinnenseide', 'giftdrüse'],
    desc: 'Ihre Netze hängen so dicht, dass der Wald unter ihnen erstickt.'
  },
  hexe: {
    id: 'hexe', name: 'Waldhexe', family: 'humanoid',
    plan: 'biped', scale: 0.95, robe: true,
    colors: { body: 0x2e3a2a, accent: 0x7a4a8a, eye: 0x8affc0 },
    move: 'walk', attack: 'magic', weapon: 'wand', ranged: true,
    level: [15, 18], hp: 140, dmg: 26, speed: 1.7,
    aggro: 17, xp: 170, ilvl: 15, hostility: 'hostile',
    sound: 'chant', loot: ['hexenkraut', 'fluchperle'],
    desc: 'Sie kennt drei Flüche und verkauft sie für zwei.'
  },
  treant: {
    id: 'treant', name: 'Der Erste Baum', family: 'elementar',
    plan: 'tree', scale: 1.0, elite: true,
    colors: { body: 0x3a3020, accent: 0x2a5a2e, eye: 0xd8f070 },
    move: 'lumber', attack: 'slam', weapon: null,
    level: [20, 24], hp: 900, dmg: 34, speed: 1.2,
    aggro: 20, xp: 800, ilvl: 20, hostility: 'hostile', eliteBar: true,
    sound: 'rumble', loot: ['herzholz', 'mondrinde'],
    desc: 'Er war alt, als der Wald noch klein war. Er ist nicht böse — nur ungeduldig.'
  },

  /* ---------------- Moorherz ---------------- */
  sumpfling: {
    id: 'sumpfling', name: 'Sumpfling', family: 'elementar',
    plan: 'slime', scale: 1.0,
    colors: { body: 0x354a2a, accent: 0x6a8a3a, eye: 0xc0f060 },
    move: 'hop', attack: 'slam', weapon: null,
    level: [18, 22], hp: 180, dmg: 24, speed: 1.4,
    aggro: 12, xp: 200, ilvl: 18, hostility: 'hostile',
    sound: 'squelch', loot: ['moorblase', 'herb_mondblute'],
    desc: 'Aus Moor, Regen und vergessenen Träumen.'
  },
  moorhexe: {
    id: 'moorhexe', name: 'Sumpfhexe Ilva', family: 'humanoid',
    plan: 'biped', scale: 1.1, robe: true, elite: true,
    colors: { body: 0x2a3a30, accent: 0x4a8a5a, eye: 0xa0ff9a },
    move: 'walk', attack: 'magic', weapon: 'wand', ranged: true,
    level: [24, 28], hp: 1200, dmg: 40, speed: 1.6,
    aggro: 22, xp: 1100, ilvl: 24, hostility: 'hostile', eliteBar: true,
    sound: 'chant', loot: ['moorherzstein', 'fluchperle'],
    desc: 'Sie bewacht das Moorherz. Sie behauptet, es zu sein.'
  },

  /* ---------------- Frostmark ---------------- */
  frostwolf: {
    id: 'frostwolf', name: 'Frostwolf', family: 'bestie',
    plan: 'quadruped', scale: 1.12,
    colors: { body: 0xc8d8e8, accent: 0x7a98b8, eye: 0x6ad8ff },
    move: 'walk', attack: 'bite', weapon: null,
    level: [25, 29], hp: 380, dmg: 48, speed: 4.0,
    aggro: 15, xp: 420, ilvl: 25, hostility: 'hostile',
    sound: 'growl', loot: ['hide_phantom', 'frostzahn'],
    desc: 'Sein Fell ist weiß, weil es jeden Sommer überlebt, der es erreicht.'
  },
  eismoloch: {
    id: 'eismoloch', name: 'Eismoloch', family: 'elementar',
    plan: 'quadrupedHuge', scale: 1.0, elite: true,
    colors: { body: 0x8ab8d8, accent: 0x4a7a9a, eye: 0xffffff },
    move: 'lumber', attack: 'breath', weapon: null,
    level: [30, 35], hp: 2600, dmg: 62, speed: 1.8,
    aggro: 18, xp: 2400, ilvl: 30, hostility: 'hostile', eliteBar: true,
    sound: 'rumble', loot: ['eiskern', 'hide_phantom'],
    desc: 'Ein Gletscher, der gelernt hat zu gehen.'
  },
  kultist: {
    id: 'kultist', name: 'Blutkultist', family: 'humanoid',
    plan: 'biped', scale: 1.0, robe: true,
    colors: { body: 0x3a1a1a, accent: 0x9a2a2a, eye: 0xff5a3a },
    move: 'walk', attack: 'weapon', weapon: 'ritualDagger',
    level: [28, 32], hp: 320, dmg: 52, speed: 2.4,
    aggro: 16, xp: 380, ilvl: 28, hostility: 'hostile',
    sound: 'chant', loot: ['blutkristall', 'ritualmesser'],
    desc: 'Er betet zu etwas, das ihm nicht zuhört.'
  },
  frostgott: {
    id: 'frostgott', name: 'Ymir, der Schlafende', family: 'gott',
    plan: 'bipedHuge', scale: 1.6, boss: true, crown: true,
    colors: { body: 0xb8d8f0, accent: 0x4a8ac0, eye: 0xffffff },
    move: 'walk', attack: 'breath', weapon: 'greatAxe', ranged: false,
    level: [40, 42], hp: 24000, dmg: 180, speed: 1.5,
    aggro: 40, xp: 18000, ilvl: 42, hostility: 'hostile', bossBar: true,
    sound: 'roar', loot: ['ymirsAxt', 'ewigesEis'],
    phases: [
      { at: 1.0, label: 'Erwachen', ability: 'frostNova' },
      { at: 0.7, label: 'Gletschersturm', ability: 'blizzard', warning: 2.5 },
      { at: 0.4, label: 'Zorn des Nordens', ability: 'icePrison', enrage: true }
    ],
    desc: 'Man hat ihn eingefroren, nicht getötet. Das war der Fehler.'
  },

  /* ---------------- Gipfelhall ---------------- */
  steingolem: {
    id: 'steingolem', name: 'Steingolem', family: 'konstrukt',
    plan: 'golem', scale: 1.0, elite: true,
    colors: { body: 0x6a6a72, accent: 0x8a8a92, eye: 0xffb84a },
    move: 'lumber', attack: 'slam', weapon: null,
    level: [38, 45], hp: 4200, dmg: 88, speed: 1.3,
    aggro: 16, xp: 3200, ilvl: 38, hostility: 'hostile', eliteBar: true,
    sound: 'rumble', loot: ['runenstein', 'ore_mithril'],
    desc: 'Der Berg hat ihn gebaut, um seine Stille zu verteidigen.'
  },
  sturmvogel: {
    id: 'sturmvogel', name: 'Sturmvogel', family: 'bestie',
    plan: 'bird', scale: 1.0,
    colors: { body: 0x4a5a7a, accent: 0x9ab8e0, eye: 0xffffff },
    move: 'hover', attack: 'claw', weapon: null,
    level: [40, 48], hp: 260, dmg: 70, speed: 6.2,
    aggro: 20, xp: 900, ilvl: 40, hostility: 'hostile',
    sound: 'screech', loot: ['sturmfeder'],
    desc: 'Sie nisten in den Aufwinden über der Halle.'
  },

  /* ---------------- Sonnenwüste ---------------- */
  skorpion: {
    id: 'skorpion', name: 'Glashorn-Skorpion', family: 'bestie',
    plan: 'insectoid', scale: 1.4,
    colors: { body: 0x6a5a3a, accent: 0xc8a860, eye: 0xffd040 },
    move: 'crawl', attack: 'sting', weapon: null,
    level: [40, 45], hp: 900, dmg: 110, speed: 3.6,
    aggro: 14, xp: 1400, ilvl: 40, hostility: 'hostile',
    sound: 'hiss', loot: ['skorpionstachel', 'hide_drache'],
    desc: 'Sein Panzer ist aus Wüstenglas. Er merkt es nicht.'
  },
  sandgeist: {
    id: 'sandgeist', name: 'Sandgeist', family: 'untot',
    plan: 'floating', scale: 1.0,
    colors: { body: 0xc8b088, accent: 0x8a7458, eye: 0xffe0a0 },
    move: 'hover', attack: 'magic', weapon: null, ranged: true,
    level: [44, 50], hp: 700, dmg: 130, speed: 2.2,
    aggro: 18, xp: 1800, ilvl: 44, hostility: 'hostile',
    sound: 'whisper', loot: ['erinnerungssplitter', 'essenz_ewig'],
    desc: 'Der Sand erinnert sich an jeden, der ihn überquerte.'
  },
  glaswyrm: {
    id: 'glaswyrm', name: 'Glaswyrm', family: 'drache',
    plan: 'serpent', scale: 2.0, elite: true,
    colors: { body: 0x4a7a8a, accent: 0xa8e8f0, eye: 0xffffff },
    move: 'slither', attack: 'breath', weapon: null,
    level: [50, 55], hp: 8800, dmg: 210, speed: 3.0,
    aggro: 22, xp: 6200, ilvl: 50, hostility: 'hostile', eliteBar: true,
    sound: 'roar', loot: ['glaswyrmSchuppe', 'hide_drache'],
    desc: 'Unter dem Sand gleitet er wie ein Riss im Licht.'
  },
  sonnenkoenig: {
    id: 'sonnenkoenig', name: 'König Sarrash', family: 'untot',
    plan: 'bipedHuge', scale: 1.3, boss: true, crown: true,
    colors: { body: 0x8a6a2a, accent: 0xe0b040, eye: 0xfff0a0 },
    move: 'walk', attack: 'weapon', weapon: 'sunScepter', ranged: true,
    level: [57, 58], hp: 42000, dmg: 320, speed: 1.6,
    aggro: 40, xp: 34000, ilvl: 58, hostility: 'hostile', bossBar: true,
    sound: 'laugh', loot: ['sarrashsZepter', 'sonnenkrone'],
    phases: [
      { at: 1.0, label: 'Morgensonne', ability: 'sunBeam' },
      { at: 0.65, label: 'Zenit', ability: 'solarFlare', warning: 2.4 },
      { at: 0.3, label: 'Sonnenfinsternis', ability: 'eclipse', enrage: true }
    ],
    desc: 'Der letzte König der Wüste. Er hat sich selbst einbalsamiert, um weiterzuregieren.'
  },

  /* ---------------- Glutkessel ---------------- */
  lavagolem: {
    id: 'lavagolem', name: 'Lavagolem', family: 'elementar',
    plan: 'golem', scale: 1.1, elite: true,
    colors: { body: 0x2a1a16, accent: 0xff5a1a, eye: 0xffe08a },
    move: 'lumber', attack: 'slam', weapon: null,
    level: [60, 68], hp: 12000, dmg: 280, speed: 1.4,
    aggro: 18, xp: 9000, ilvl: 60, hostility: 'hostile', eliteBar: true,
    glow: true,
    sound: 'rumble', loot: ['glutkern', 'ore_obsidian'],
    desc: 'Er ist aus dem Krater gestiegen, weil ihn etwas gerufen hat.'
  },
  aschewyrm: {
    id: 'aschewyrm', name: 'Aschekönigin Vermithra', family: 'drache',
    plan: 'serpent', scale: 3.2, boss: true, crown: true,
    colors: { body: 0x2a1a1a, accent: 0xff4a1a, eye: 0xffd040 },
    move: 'slither', attack: 'breath', weapon: null,
    level: [80, 90], hp: 260000, dmg: 620, speed: 3.2,
    aggro: 45, xp: 220000, ilvl: 88, hostility: 'hostile', bossBar: true, raid: true,
    glow: true,
    sound: 'roar', loot: ['vermithrasHerz', 'aschenkrone'],
    phases: [
      { at: 1.0, label: 'Ascheregen', ability: 'ashRain' },
      { at: 0.75, label: 'Feuersturm', ability: 'firestorm', warning: 3 },
      { at: 0.5, label: 'Flügel der Glut', ability: 'wingBuffet' },
      { at: 0.25, label: 'Letzte Glut', ability: 'finalEmber', enrage: true }
    ],
    desc: 'Die Herrin des Glutkessels. Sie hat die Welt dreimal verbrannt und dreimal neu aufgebaut.'
  }
};

/** Waffenmodelle: Form + Farbe für die Hand der Figur. */
export const WEAPON_MODELS = {
  rustySword: { type: 'sword', length: 1.05, color: 0x7a6a5a, metal: 0x6a6058, tarnish: 0.7 },
  boneStaff: { type: 'staff', length: 2.0, color: 0x8a7a62, gem: 0x8ad4ff },
  necroStaff: { type: 'staff', length: 2.3, color: 0x2a1a32, gem: 0xff2a5a, glow: true },
  wand: { type: 'wand', length: 0.7, color: 0x5a3a2a, gem: 0x8affc0 },
  ritualDagger: { type: 'dagger', length: 0.5, color: 0x3a1a1a, metal: 0xa0a0a8, blade: 0x9a2a2a },
  greatAxe: { type: 'axe', length: 1.9, color: 0x4a4a52, metal: 0xc8d8e8, ice: true },
  sunScepter: { type: 'scepter', length: 1.5, color: 0x8a6a2a, gem: 0xffe08a, glow: true },
  club: { type: 'club', length: 0.9, color: 0x4a3a2a },
  torch: { type: 'torch', length: 0.7, color: 0x4a3320, fire: true }
};

/** Beute-Regeln: welche Tabelle ein Gegner nutzt (Anzeige im Bestiarium). */
export const LOOT_HINTS = {
  wolf: { common: ['hide_leicht', 'silbermünze'], uncommon: ['wolfzahn'], rare: ['moorwolfFell'] },
  skeleton: { common: ['knochenstaub', 'silbermünze'], uncommon: ['rostklinge'], rare: ['grablicht'] },
  shaman: { common: ['knochenstaub'], uncommon: ['fluchperle'], rare: ['priesterstab'] },
  necromancer: { common: ['necromancerRobe'], uncommon: ['soulGem'], rare: ['malakarsKrone'] },
  boar: { common: ['hide_schwer', 'keilerhauer'], uncommon: ['borstenfell'], rare: ['keilerkopf'] },
  spider: { common: ['spinnenseide'], uncommon: ['giftdrüse'], rare: ['webereiAuge'] },
  hexe: { common: ['hexenkraut'], uncommon: ['fluchperle'], rare: ['hexenbesen'] },
  treant: { common: ['herzholz'], uncommon: ['mondrinde'], rare: ['ersterSame'] },
  sumpfling: { common: ['moorblase'], uncommon: ['herb_mondblute'], rare: ['sumpfperle'] },
  moorhexe: { common: ['moorherzstein'], uncommon: ['fluchperle'], rare: ['ilvaKamm'] },
  frostwolf: { common: ['hide_phantom', 'frostzahn'], uncommon: ['eisblut'], rare: ['wolfsseele'] },
  eismoloch: { common: ['eiskern'], uncommon: ['hide_phantom'], rare: ['gletscherauge'] },
  kultist: { common: ['blutkristall'], uncommon: ['ritualmesser'], rare: ['kultmaske'] },
  frostgott: { common: ['ewigesEis'], uncommon: ['ymirsAxt'], rare: ['nordlichtKern'] },
  steingolem: { common: ['runenstein', 'ore_mithril'], uncommon: ['bergherz'], rare: ['golemkern'] },
  sturmvogel: { common: ['sturmfeder'], uncommon: ['windei'], rare: ['himmelsfeder'] },
  skorpion: { common: ['skorpionstachel'], uncommon: ['hide_drache'], rare: ['glashorn'] },
  sandgeist: { common: ['erinnerungssplitter'], uncommon: ['essenz_ewig'], rare: ['namenlosKarte'] },
  glaswyrm: { common: ['glaswyrmSchuppe'], uncommon: ['hide_drache'], rare: ['spiegelherz'] },
  sonnenkoenig: { common: ['sarrashsZepter'], uncommon: ['sonnenkrone'], rare: ['sonnensiegel'] },
  lavagolem: { common: ['glutkern', 'ore_obsidian'], uncommon: ['magmakern'], rare: ['schmiedefeuer'] },
  aschewyrm: { common: ['vermithrasHerz'], uncommon: ['aschenkrone'], rare: ['glutthronScherbe'] }
};

/** Bestiarium-Stufen (passend zu server/src/collectibles.js). */
export const BESTIARY_TIERS = [
  { at: 0, label: 'Unbekannt', color: '#6b7280' },
  { at: 1, label: 'Gesichtet', color: '#9ca3af' },
  { at: 5, label: 'Erforscht', color: '#60a5fa' },
  { at: 15, label: 'Vertraut', color: '#34d399' },
  { at: 50, label: 'Experte', color: '#fbbf24' },
  { at: 100, label: 'Legende', color: '#f472b6' }
];

export function bestiaryTier(kills) {
  let tier = BESTIARY_TIERS[0];
  for (const t of BESTIARY_TIERS) if (kills >= t.at) tier = t;
  return tier;
}

/** Alle Gegner einer Zone (aus zones.js-Spawns aufgelöst). */
export function mobsOfSpawnTypes(types) {
  return types.map(t => MOBS[t]).filter(Boolean);
}

/** Prüft, ob ein Gegner ein Boss ist (für Musikwechsel und Leiste). */
export function isBoss(mob) {
  return !!(mob && (mob.boss || mob.bossBar));
}

/** Farbe des Lebensbalkens nach Stufe relativ zum Spieler. */
export function levelColor(mobLevel, playerLevel) {
  const diff = mobLevel - playerLevel;
  if (diff >= 5) return '#ef4444';
  if (diff >= 2) return '#f97316';
  if (diff >= -2) return '#eab308';
  if (diff >= -6) return '#84cc16';
  return '#22c55e';
}

/** Sortiert Gegner nach Gefährlichkeit (für Bestiarium-Liste). */
export function byThreat(a, b) {
  const av = (a.boss ? 1000 : a.elite ? 100 : 0) + (a.level ? a.level[1] : 0);
  const bv = (b.boss ? 1000 : b.elite ? 100 : 0) + (b.level ? b.level[1] : 0);
  return bv - av;
}
