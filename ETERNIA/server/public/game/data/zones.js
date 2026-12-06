/**
 * ETERNIA · game/data/zones.js
 *
 * Die Spielwelt in Datenform. Eine „Zone" ist ein zusammenhängendes Gebiet
 * mit eigenem Biom, Wetter, Musik, Gegnerstufen und Städten.
 *
 * Koordinaten: Die Startzone „Ashenfall" entspricht 1:1 der Serverwelt
 * (`WORLD_HALF = 66`, d. h. x/z ∈ [-66, 66]). Alle übrigen Zonen liegen in
 * einem Ring darum und werden über Wege/Portale erreicht.
 *
 * Wichtig: Der Client liest diese Datei nur zur Darstellung. Loot, Schaden
 * und Spawns entscheidet weiterhin der Server.
 */

/** Biomdefinitionen: Farben, Geländeform, Vegetation, Umgebungsklang. */
export const BIOMES = {
  meadow: {
    id: 'meadow', name: 'Wiesenland',
    ground: ['#4a5f34', '#5c7440', '#3a4c2a'],
    accent: '#8fa860',
    treeDensity: 0.22, rockDensity: 0.06, grassDensity: 0.85,
    treeTypes: ['oak', 'birch', 'apple'],
    hilliness: 2.4, waterLevel: -1.2,
    ambience: 'wind', music: 'plains',
    fogColor: 0xb6cfe4, skyTint: 0xd6e8f6
  },
  forest: {
    id: 'forest', name: 'Tiefwald',
    ground: ['#2e3f26', '#3a4d2c', '#25331e'],
    accent: '#5d7a3c',
    treeDensity: 0.72, rockDensity: 0.1, grassDensity: 0.5,
    treeTypes: ['pine', 'oak', 'fir'],
    hilliness: 4.2, waterLevel: -0.8,
    ambience: 'forest', music: 'forest',
    fogColor: 0x8fae96, skyTint: 0xc8dcc8
  },
  town: {
    id: 'town', name: 'Stadt',
    ground: ['#4a4438', '#5a5344', '#3a352c'],
    accent: '#8c7a52',
    treeDensity: 0.05, rockDensity: 0.02, grassDensity: 0.05,
    treeTypes: ['oak', 'apple'],
    hilliness: 0.6, waterLevel: -1.0,
    ambience: 'crowd', music: 'town',
    fogColor: 0xa6b8c8, skyTint: 0xdbe7f2
  },
  swamp: {
    id: 'swamp', name: 'Moor',
    ground: ['#2b3a2a', '#34432f', '#243024'],
    accent: '#4f6b42',
    treeDensity: 0.34, rockDensity: 0.05, grassDensity: 0.7,
    treeTypes: ['willow', 'dead'],
    hilliness: 1.0, waterLevel: 0.35,
    ambience: 'water', music: 'swamp',
    fogColor: 0x6e7f68, skyTint: 0xa9b8a8
  },
  mountain: {
    id: 'mountain', name: 'Hochgebirge',
    ground: ['#5a5a62', '#6e6e78', '#44444c'],
    accent: '#9aa0ac',
    treeDensity: 0.16, rockDensity: 0.72, grassDensity: 0.2,
    treeTypes: ['fir', 'pine'],
    hilliness: 18.0, waterLevel: -2.0,
    ambience: 'wind', music: 'mountain',
    fogColor: 0xb8c4d4, skyTint: 0xdfe9f4
  },
  snow: {
    id: 'snow', name: 'Frostmark',
    ground: ['#dfe6f0', '#eff4fa', '#c4d0dd'],
    accent: '#a8c0d8',
    treeDensity: 0.2, rockDensity: 0.3, grassDensity: 0.05,
    treeTypes: ['fir'],
    hilliness: 9.0, waterLevel: -1.6,
    ambience: 'wind', music: 'mountain',
    fogColor: 0xdce8f4, skyTint: 0xeef5fb
  },
  desert: {
    id: 'desert', name: 'Sandmeer',
    ground: ['#c9b48a', '#dcc79b', '#b09a70'],
    accent: '#e8d5a8',
    treeDensity: 0.04, rockDensity: 0.16, grassDensity: 0.05,
    treeTypes: ['palm', 'dead'],
    hilliness: 3.6, waterLevel: -2.4,
    ambience: 'wind', music: 'desert',
    fogColor: 0xe0cfae, skyTint: 0xf6e8c8
  },
  ashland: {
    id: 'ashland', name: 'Ascheland',
    ground: ['#3a3532', '#443c37', '#2a2624'],
    accent: '#6a5a50',
    treeDensity: 0.08, rockDensity: 0.34, grassDensity: 0.1,
    treeTypes: ['dead', 'charred'],
    hilliness: 5.0, waterLevel: -1.8,
    ambience: 'wind', music: 'dungeon',
    fogColor: 0x5a5048, skyTint: 0x8a7a6a
  },
  dungeon: {
    id: 'dungeon', name: 'Verlies',
    ground: ['#3a3630', '#45403a', '#2c2924'],
    accent: '#5a5248',
    treeDensity: 0, rockDensity: 0.2, grassDensity: 0,
    treeTypes: [],
    hilliness: 0.4, waterLevel: -3.0,
    ambience: 'cave', music: 'dungeon',
    fogColor: 0x2a2620, skyTint: 0x1a1714
  }
};

/** Wetterprofile je Biom (Gewichte für den Zufall). */
export const WEATHER_TABLE = {
  meadow: [['clear', 46], ['cloudy', 28], ['rain', 18], ['storm', 8]],
  forest: [['clear', 30], ['cloudy', 32], ['rain', 26], ['storm', 12]],
  town: [['clear', 44], ['cloudy', 34], ['rain', 18], ['storm', 4]],
  swamp: [['cloudy', 30], ['rain', 34], ['storm', 16], ['clear', 20]],
  mountain: [['clear', 40], ['cloudy', 26], ['snow', 18], ['storm', 16]],
  snow: [['snow', 48], ['cloudy', 26], ['clear', 18], ['storm', 8]],
  desert: [['clear', 68], ['cloudy', 18], ['storm', 14]],
  ashland: [['ash', 46], ['cloudy', 26], ['storm', 18], ['clear', 10]],
  dungeon: [['clear', 100]]
};

/* =========================================================
   ZONEN
   ========================================================= */

/**
 * Jede Zone beschreibt:
 *  - bounds   : Rechteck in Weltkoordinaten (Meter)
 *  - center   : Bezugspunkt für Kartenanzeige und Respawn
 *  - links    : Nachbarzonen mit Übergang (Position + Ziel)
 *  - points   : benannte Orte (Städte, Lager, Schreine, Dungeon-Eingänge)
 *  - spawns   : Gegnergruppen (Typen aus server/src/config.js bzw. dungeons/)
 *  - resources: Sammelknoten (Spiegel der Serverdaten)
 *  - levelRange, recommendedLevel
 */
export const ZONES = {
  /* ---------------------------------------------------------
     Startzone (1:1 Serverwelt)
     --------------------------------------------------------- */
  ashenfall: {
    id: 'ashenfall',
    name: 'Ashenfall',
    subtitle: 'Die graue Ebene',
    description:
      'Eine verwitterte Ebene zwischen Moor und Wald. Ashenmoor ist der letzte ' +
      'Vorposten der Krone; im Süden steigen die Toten aus den Katakomben.',
    biome: 'meadow',
    bounds: { minX: -66, maxX: 66, minZ: -66, maxZ: 66 },
    center: { x: 0, z: 0 },
    levelRange: [1, 10],
    recommendedLevel: 1,
    safe: false,
    music: 'plains',
    weatherBase: 'clear',
    pvp: false,
    flight: false,
    links: [
      { to: 'dunkelgrund', at: { x: 62, z: 8 }, direction: 'east', levelHint: 10 },
      { to: 'frostmark', at: { x: -8, z: -62 }, direction: 'north', levelHint: 25 },
      { to: 'sonnenwueste', at: { x: 30, z: 62 }, direction: 'south', levelHint: 40 }
    ],
    points: [
      { id: 'ashenmoor', kind: 'town', name: 'Ashenmoor', x: 0, z: 26, radius: 22, level: 1 },
      { id: 'catacombs_entrance', kind: 'dungeon', name: 'Verfluchte Katakomben', x: 0, z: -34, radius: 4, dungeon: 'katakomben', level: 3 },
      { id: 'necromancer_circle', kind: 'boss', name: 'Malakars Zirkel', x: 0, z: -48, radius: 10, boss: 'necromancer', level: 8 },
      { id: 'old_mill', kind: 'ruin', name: 'Alte Mühle', x: -26, z: 20, radius: 6, level: 3 },
      { id: 'watchtower', kind: 'landmark', name: 'Wachturm', x: 24, z: -10, radius: 5, level: 4 },
      { id: 'moor_camp', kind: 'camp', name: 'Moorlager', x: -20, z: -40, radius: 8, level: 6 },
      { id: 'crossroads', kind: 'landmark', name: 'Kreuzung', x: 4, z: 2, radius: 6, level: 1 },
      { id: 'shrine_dawn', kind: 'shrine', name: 'Schrein der Dämmerung', x: 18, z: 40, radius: 3, level: 2 }
    ],
    resources: [
      { id: 'node_c1', type: 'ore_copper', x: -18, z: -12, tier: 1 },
      { id: 'node_c2', type: 'ore_copper', x: -24, z: 6, tier: 1 },
      { id: 'node_c3', type: 'ore_copper', x: 14, z: -20, tier: 1 },
      { id: 'node_h1', type: 'herb_silberblatt', x: -8, z: 16, tier: 1 },
      { id: 'node_h2', type: 'herb_silberblatt', x: 20, z: 10, tier: 1 },
      { id: 'node_l1', type: 'hide_leicht', x: 26, z: -6, tier: 1 },
      { id: 'node_l2', type: 'hide_leicht', x: -30, z: -24, tier: 1 },
      { id: 'node_e1', type: 'essenz_gering', x: 6, z: 30, tier: 1 },
      { id: 'node_i1', type: 'ore_iron', x: 34, z: 22, tier: 2 },
      { id: 'node_i2', type: 'ore_iron', x: -38, z: 18, tier: 2 },
      { id: 'node_m1', type: 'herb_mondblute', x: 12, z: -34, tier: 2 },
      { id: 'node_m2', type: 'herb_mondblute', x: -14, z: 28, tier: 2 },
      { id: 'node_sh1', type: 'hide_schwer', x: 40, z: -30, tier: 2 },
      { id: 'node_e2', type: 'essenz_mächtig', x: -42, z: -8, tier: 2 }
    ],
    spawns: [
      { type: 'wolf', points: [[13, 20], [20, 6], [-15, 18], [-19, -4], [6, 26], [-6, 30], [24, -10], [-26, 20], [16, -18], [-16, -24], [30, 22], [-30, 10]], level: [1, 3] },
      { type: 'skeleton', points: [[-6, -18], [8, -24], [-14, -26], [3, -34], [-9, -36], [15, -30], [-20, -34], [22, -24], [-3, -46], [10, -44]], level: [3, 6] },
      { type: 'shaman', points: [[-16, -42], [16, -42], [0, -54], [-22, -48], [22, -48]], level: [5, 8] },
      { type: 'necromancer', points: [[0, -48]], level: [8, 8], boss: true }
    ]
  },

  /* ---------------------------------------------------------
     Moor/Dunkelwald im Osten
     --------------------------------------------------------- */
  dunkelgrund: {
    id: 'dunkelgrund',
    name: 'Dunkelgrund',
    subtitle: 'Der Wald, der zurückblickt',
    description:
      'Ein Wald, in dem das Licht nur in grünen Fetzen durchkommt. Hexenzirkel, ' +
      'Sumpflinge und ein uralter Baum, dessen Wurzeln wie Finger unter der Erde greifen.',
    biome: 'forest',
    bounds: { minX: 66, maxX: 260, minZ: -120, maxZ: 120 },
    center: { x: 160, z: 0 },
    levelRange: [10, 24],
    recommendedLevel: 12,
    safe: false,
    music: 'forest',
    weatherBase: 'rain',
    pvp: false,
    links: [
      { to: 'ashenfall', at: { x: 70, z: 8 }, direction: 'west', levelHint: 1 },
      // Querweg nach Norden: Ohne ihn müsste man für jede Reise über
      // Ashenfall zurück, das wäre eine Sackgasse mit Umweg.
      { to: 'frostmark', at: { x: 120, z: -150 }, direction: 'north', levelHint: 25 },
      { to: 'moorherz', at: { x: 168, z: 96 }, direction: 'south', levelHint: 18 }
    ],
    points: [
      { id: 'trollfurt', kind: 'town', name: 'Trollfurt', x: 120, z: 0, radius: 24, level: 12 },
      { id: 'hexenhain', kind: 'camp', name: 'Hexenhain', x: 200, z: 30, radius: 12, level: 16 },
      { id: 'grosser_baum', kind: 'landmark', name: 'Der Erste Baum', x: 214, z: -34, radius: 14, level: 20 },
      { id: 'minen_entrance', kind: 'dungeon', name: 'Die Dämmergrube', x: 160, z: -40, radius: 4, dungeon: 'minen', level: 15 },
      { id: 'borkenfeste', kind: 'ruin', name: 'Borkenfeste', x: 96, z: -30, radius: 9, level: 14 }
    ],
    resources: [
      { id: 'dg_o1', type: 'ore_iron', x: 96, z: 40, tier: 2 },
      { id: 'dg_o2', type: 'ore_iron', x: 140, z: -70, tier: 2 },
      { id: 'dg_h1', type: 'herb_mondblute', x: 180, z: 20, tier: 2 },
      { id: 'dg_h2', type: 'herb_mondblute', x: 200, z: -60, tier: 2 },
      { id: 'dg_h3', type: 'herb_schattendorn', x: 226, z: 14, tier: 3 },
      { id: 'dg_l1', type: 'hide_schwer', x: 110, z: -66, tier: 2 },
      { id: 'dg_l2', type: 'hide_phantom', x: 236, z: 60, tier: 3 },
      { id: 'dg_e1', type: 'essenz_mächtig', x: 150, z: 76, tier: 2 }
    ],
    spawns: [
      { type: 'boar', points: [[92, 20], [100, -10], [86, 46], [78, -44]], level: [10, 13] },
      { type: 'spider', points: [[130, 30], [140, -20], [118, -50], [150, 44]], level: [11, 15] },
      { type: 'hexe', points: [[200, 30], [206, 16], [196, 44]], level: [15, 18] },
      { type: 'treant', points: [[214, -34]], level: [20, 24], boss: false, elite: true }
    ]
  },

  /* ---------------------------------------------------------
     Norden: Frostmark
     --------------------------------------------------------- */
  frostmark: {
    id: 'frostmark',
    name: 'Frostmark',
    subtitle: 'Wo der Wind Zähne hat',
    description:
      'Gletscher, Wächter des Eises und ein Kloster, das seit Jahrhunderten ' +
      'einen gefrorenen Gott beobachtet.',
    biome: 'snow',
    bounds: { minX: -180, maxX: 60, minZ: -320, maxZ: -66 },
    center: { x: -60, z: -200 },
    levelRange: [25, 42],
    recommendedLevel: 26,
    safe: false,
    music: 'mountain',
    weatherBase: 'snow',
    pvp: false,
    links: [
      { to: 'ashenfall', at: { x: -8, z: -70 }, direction: 'south', levelHint: 1 },
      { to: 'dunkelgrund', at: { x: 30, z: -130 }, direction: 'east', levelHint: 12 },
      { to: 'sonnenwueste', at: { x: 20, z: -40 }, direction: 'south', levelHint: 40 },
      { to: 'gipfelhall', at: { x: -120, z: -300 }, direction: 'west', levelHint: 38 }
    ],
    points: [
      { id: 'eisfeste', kind: 'town', name: 'Eisfestung', x: -60, z: -140, radius: 26, level: 26 },
      { id: 'kloster_entrance', kind: 'dungeon', name: 'Kloster der Stille', x: -20, z: -220, radius: 4, dungeon: 'kloster', level: 30 },
      { id: 'gletscher_spalte', kind: 'landmark', name: 'Gletscherspalte', x: -130, z: -240, radius: 10, level: 34 },
      { id: 'waechterstatue', kind: 'landmark', name: 'Wächterstatue', x: -160, z: -180, radius: 8, level: 38 }
    ],
    resources: [
      { id: 'fm_o1', type: 'ore_mithril', x: -110, z: -160, tier: 3 },
      { id: 'fm_o2', type: 'ore_mithril', x: -20, z: -280, tier: 3 },
      { id: 'fm_h1', type: 'herb_schattendorn', x: -80, z: -250, tier: 3 },
      { id: 'fm_h2', type: 'herb_sternenwurz', x: -150, z: -300, tier: 4 },
      { id: 'fm_l1', type: 'hide_phantom', x: 0, z: -180, tier: 3 },
      { id: 'fm_e1', type: 'essenz_ewig', x: -170, z: -120, tier: 3 }
    ],
    spawns: [
      { type: 'frostwolf', points: [[-40, -120], [-80, -110], [-100, -150], [-20, -160]], level: [25, 29] },
      { type: 'eismoloch', points: [[-120, -200], [-140, -260]], level: [30, 35], elite: true },
      { type: 'kultist', points: [[-30, -210], [-10, -240], [-50, -230]], level: [28, 32] },
      { type: 'frostgott', points: [[-160, -280]], level: [40, 42], boss: true }
    ]
  },

  /* ---------------------------------------------------------
     Süden: Sonnenwüste
     --------------------------------------------------------- */
  sonnenwueste: {
    id: 'sonnenwueste',
    name: 'Sonnenwüste',
    subtitle: 'Glas und Grabmal',
    description:
      'Eine Wüste aus schwarzem Glas, in der die Sonne den Sand verbrennt. ' +
      'Nomaden handeln mit Wasser, die Toten handeln mit Erinnerungen.',
    biome: 'desert',
    bounds: { minX: -140, maxX: 200, minZ: 66, maxZ: 320 },
    center: { x: 30, z: 190 },
    levelRange: [40, 58],
    recommendedLevel: 42,
    safe: false,
    music: 'desert',
    weatherBase: 'clear',
    pvp: false,
    links: [
      { to: 'ashenfall', at: { x: 30, z: 70 }, direction: 'north', levelHint: 1 },
      { to: 'frostmark', at: { x: 80, z: -60 }, direction: 'northwest', levelHint: 40 },
      { to: 'glutkessel', at: { x: 170, z: 260 }, direction: 'east', levelHint: 55 }
    ],
    points: [
      { id: 'sandhafen', kind: 'town', name: 'Sandhafen', x: 30, z: 120, radius: 26, level: 42 },
      { id: 'glutkessel_entrance', kind: 'dungeon', name: 'Höllenschlund', x: 100, z: 200, radius: 4, dungeon: 'hoellenschlund', level: 48 },
      { id: 'glasfeld', kind: 'landmark', name: 'Glasfeld', x: -60, z: 200, radius: 14, level: 46 },
      { id: 'nomadenzelt', kind: 'camp', name: 'Nomadenzelt', x: 140, z: 140, radius: 10, level: 44 }
    ],
    resources: [
      { id: 'sw_o1', type: 'ore_obsidian', x: -60, z: 220, tier: 4 },
      { id: 'sw_h1', type: 'herb_sternenwurz', x: 80, z: 260, tier: 4 },
      { id: 'sw_l1', type: 'hide_drache', x: -110, z: 280, tier: 4 },
      { id: 'sw_e1', type: 'essenz_ewig', x: 150, z: 180, tier: 3 }
    ],
    spawns: [
      { type: 'skorpion', points: [[0, 140], [-30, 180], [60, 150], [90, 250]], level: [40, 45] },
      { type: 'sandgeist', points: [[-70, 200], [-40, 260], [-90, 240]], level: [44, 50] },
      { type: 'glaswyrm', points: [[120, 270], [160, 220]], level: [50, 55], elite: true },
      { type: 'sonnenkoenig', points: [[170, 260]], level: [57, 58], boss: true }
    ]
  },

  /* ---------------------------------------------------------
     Endgame: Glutkessel
     --------------------------------------------------------- */
  glutkessel: {
    id: 'glutkessel',
    name: 'Glutkessel',
    subtitle: 'Der Boden atmet Feuer',
    description:
      'Ein Krater voller Lava, Ruß und Kriegsmaschinen. Hier endet die Welt, ' +
      'sagen die einen; hier beginnt sie, sagen die anderen.',
    biome: 'ashland',
    bounds: { minX: 200, maxX: 420, minZ: 120, maxZ: 360 },
    center: { x: 310, z: 240 },
    levelRange: [58, 100],
    recommendedLevel: 60,
    safe: false,
    music: 'dungeon',
    weatherBase: 'ash',
    pvp: true,
    links: [
      { to: 'sonnenwueste', at: { x: 196, z: 260 }, direction: 'west', levelHint: 42 }
    ],
    // Glutkessel ist **offene Welt** (Stadt Schmiedestadt Vulk, Portale),
    // kein Verlies — Moorherz und Gipfelhall sind die Verlies-Ebenen.
    points: [
      { id: 'schmiedestadt_vulk', kind: 'town', name: 'Schmiedestadt Vulk', x: 260, z: 240, radius: 24, level: 60 },
      { id: 'festung_entrance', kind: 'dungeon', name: 'Blutrote Festung', x: 340, z: 200, radius: 4, dungeon: 'festung', level: 62 },
      { id: 'raid_portal', kind: 'raid', name: 'Tor der Aschekönigin', x: 380, z: 300, radius: 12, raid: 'aschenthron', level: 70 },
      { id: 'amboss', kind: 'landmark', name: 'Der Ewige Amboss', x: 300, z: 300, radius: 8, level: 65 }
    ],
    resources: [
      { id: 'gk_o1', type: 'ore_obsidian', x: 280, z: 180, tier: 4 },
      { id: 'gk_o2', type: 'ore_mithril', x: 240, z: 300, tier: 3 },
      { id: 'gk_l1', type: 'hide_drache', x: 360, z: 320, tier: 4 },
      { id: 'gk_h1', type: 'herb_sternenwurz', x: 330, z: 160, tier: 4 }
    ],
    spawns: [
      { type: 'lavagolem', points: [[300, 200], [330, 240], [280, 260]], level: [60, 68], elite: true },
      { type: 'kultist', points: [[350, 280], [370, 250]], level: [62, 70] },
      { type: 'aschewyrm', points: [[390, 330]], level: [80, 90], boss: true }
    ]
  },

  /* ---------------------------------------------------------
     Verborgene Gebiete (nur über Wege/Portale)
     --------------------------------------------------------- */
  moorherz: {
    id: 'moorherz',
    name: 'Moorherz',
    subtitle: 'Unter dem Dunkelgrund',
    description: 'Ein Sumpf, der aus dem Wald herauswächst. Hier riecht der Nebel nach Eisen.',
    biome: 'swamp',
    bounds: { minX: 66, maxX: 260, minZ: 120, maxZ: 300 },
    center: { x: 160, z: 210 },
    levelRange: [18, 28],
    recommendedLevel: 18,
    safe: false,
    music: 'swamp',
    weatherBase: 'rain',
    pvp: false,
    links: [
      { to: 'dunkelgrund', at: { x: 168, z: 116 }, direction: 'north', levelHint: 10 }
    ],
    points: [
      { id: 'sumpfhuette', kind: 'camp', name: 'Sumpfhütte', x: 120, z: 180, radius: 10, level: 20 },
      { id: 'mooraltar', kind: 'shrine', name: 'Mooraltar', x: 210, z: 240, radius: 6, level: 24 }
    ],
    resources: [
      { id: 'mh_h1', type: 'herb_mondblute', x: 100, z: 220, tier: 2 },
      { id: 'mh_l1', type: 'hide_schwer', x: 180, z: 260, tier: 2 }
    ],
    spawns: [
      { type: 'sumpfling', points: [[110, 200], [140, 250], [190, 210]], level: [18, 22] },
      { type: 'moorhexe', points: [[210, 240]], level: [24, 28], elite: true }
    ]
  },

  gipfelhall: {
    id: 'gipfelhall',
    name: 'Gipfelhall',
    subtitle: 'Über den Wolken',
    description: 'Die höchste Halle der Frostmark. Der Wind klingt hier wie ein Chor.',
    biome: 'mountain',
    bounds: { minX: -320, maxX: -160, minZ: -360, maxZ: -120 },
    center: { x: -240, z: -240 },
    levelRange: [38, 55],
    recommendedLevel: 40,
    safe: false,
    music: 'mountain',
    weatherBase: 'clear',
    pvp: false,
    links: [
      { to: 'frostmark', at: { x: -170, z: -220 }, direction: 'east', levelHint: 25 }
    ],
    points: [
      { id: 'windkloster', kind: 'town', name: 'Windkloster', x: -220, z: -220, radius: 18, level: 40 },
      { id: 'gipfelkreuz', kind: 'landmark', name: 'Gipfelkreuz', x: -280, z: -300, radius: 8, level: 50 }
    ],
    resources: [
      { id: 'gh_o1', type: 'ore_mithril', x: -300, z: -260, tier: 3 },
      { id: 'gh_h1', type: 'herb_sternenwurz', x: -200, z: -320, tier: 4 }
    ],
    spawns: [
      { type: 'steingolem', points: [[-260, -280], [-300, -220], [-240, -320]], level: [38, 45], elite: true },
      { type: 'sturmvogel', points: [[-200, -260], [-280, -200]], level: [40, 48] }
    ]
  }
};

export const ZONE_ORDER = ['ashenfall', 'dunkelgrund', 'moorherz', 'frostmark', 'gipfelhall', 'sonnenwueste', 'glutkessel'];

/** Zonen, die im Karten-Overlay als „bekannt" gelten, sobald man sie betritt. */
export const START_ZONE = 'ashenfall';

/* =========================================================
   Hilfsfunktionen
   ========================================================= */

export function zoneOr(id) {
  return ZONES[id] || ZONES[START_ZONE];
}

export function zoneAt(x, z) {
  for (const zone of Object.values(ZONES)) {
    const b = zone.bounds;
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return zone;
  }
  return null;
}

export function zoneBounds(zone) {
  const b = zone.bounds;
  return { width: b.maxX - b.minX, depth: b.maxZ - b.minZ, centerX: (b.minX + b.maxX) / 2, centerZ: (b.minZ + b.maxZ) / 2 };
}

/** Entfernung zum Zonenrand (negativ = außerhalb). */
export function distanceToEdge(zone, x, z) {
  const b = zone.bounds;
  return Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
}

export function biomeOf(zone) {
  return BIOMES[zone.biome] || BIOMES.meadow;
}

/** Wählt ein Wetter für die Zone (gewichtet, deterministisch pro Tag). */
export function rollWeather(zone, daySeed = 0) {
  const table = WEATHER_TABLE[zone.biome] || WEATHER_TABLE.meadow;
  const total = table.reduce((s, [, w]) => s + w, 0);
  let roll = ((daySeed * 2654435761) % 1000) / 1000 * total;
  for (const [kind, weight] of table) {
    roll -= weight;
    if (roll <= 0) return kind;
  }
  return table[0][0];
}

export function pointsOfKind(zone, kind) {
  return zone.points.filter(p => p.kind === kind);
}

export function townOf(zone) {
  return zone.points.find(p => p.kind === 'town') || null;
}

export function dungeonsOf(zone) {
  return zone.points.filter(p => p.kind === 'dungeon');
}

/** Nächstgelegener benannter Ort (für Ortsanzeige im HUD). */
export function nearestPoint(zone, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const p of zone.points) {
    const d = Math.hypot(p.x - x, p.z - z) - p.radius;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Prüft, ob eine Position in einer sicheren Stadt liegt. */
export function isInSafeZone(zone, x, z) {
  for (const p of zone.points) {
    if ((p.kind === 'town' || p.kind === 'camp') && Math.hypot(p.x - x, p.z - z) <= p.radius) return p;
  }
  return null;
}

/** Gesamtübersicht für die Weltkarte (Maßstab in Metern pro Pixel). */
export const WORLD_EXTENT = (() => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const z of Object.values(ZONES)) {
    minX = Math.min(minX, z.bounds.minX);
    maxX = Math.max(maxX, z.bounds.maxX);
    minZ = Math.min(minZ, z.bounds.minZ);
    maxZ = Math.max(maxZ, z.bounds.maxZ);
  }
  return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ };
})();
