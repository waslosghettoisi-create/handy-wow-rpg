/**
 * ETERNIA · game/data/npcs.js
 *
 * Bürger, Händler, Handwerker, Questgeber und Wachen.
 *
 * Jeder NPC hat:
 *   role      Beruf/Rolle (bestimmt Kleidung, Standort im Dorf, Dialog)
 *   shop      optional: welche Ware er verkauft
 *   quests    optional: Quest-IDs, die er vergibt
 *   schedule  Tagesablauf (Stunde → Position) — die Figur läuft wirklich
 *   dialog    Begrüßung, Smalltalk, Abschied (deutsch, atmosphärisch)
 *
 * Positionen sind relativ zum Stadtmittelpunkt, wenn `relative: true`.
 */

/** Aussehensvorlagen je Rolle: Kleidungsfarbe, Körpergröße, Requisite. */
export const ROLE_LOOKS = {
  wache: { cloth: '#3a4a6a', metal: '#8a94a8', height: 1.08, prop: 'spear', helm: true },
  hauptmann: { cloth: '#2a3a5a', metal: '#c8b060', height: 1.1, prop: 'sword', helm: true, cape: true },
  schmied: { cloth: '#5a3a22', metal: '#6a6a72', height: 1.05, prop: 'hammer', apron: true },
  haendler: { cloth: '#7a6a3a', metal: '#a08a50', height: 1.0, prop: 'bag' },
  kraeuterfrau: { cloth: '#4a6a3a', metal: '#8a7a50', height: 0.94, prop: 'basket' },
  wirt: { cloth: '#6a4a3a', metal: '#9a8a6a', height: 1.02, prop: 'tankard', apron: true },
  barde: { cloth: '#6a3a5a', metal: '#c8a860', height: 1.0, prop: 'lute' },
  priester: { cloth: '#c8c0a8', metal: '#e0c878', height: 1.03, prop: 'book', robe: true },
  magier: { cloth: '#3a2a6a', metal: '#8a6ad8', height: 1.0, prop: 'staff', robe: true },
  alchemist: { cloth: '#3a5a5a', metal: '#6ab8b8', height: 0.98, prop: 'flask', apron: true },
  bauer: { cloth: '#6a5a3a', metal: '#8a7a5a', height: 1.0, prop: 'pitchfork' },
  kind: { cloth: '#8a5a6a', metal: '#c8a080', height: 0.62, prop: null },
  bettler: { cloth: '#4a443a', metal: '#6a645a', height: 0.9, prop: 'bowl' },
  wachmann: { cloth: '#4a3a2a', metal: '#7a7a82', height: 1.06, prop: 'spear', helm: true },
  kurier: { cloth: '#2a5a4a', metal: '#8ac8a8', height: 0.96, prop: 'letter' },
  jaeger: { cloth: '#3a4a2a', metal: '#7a8a5a', height: 1.04, prop: 'bow' },
  fischer: { cloth: '#3a4a5a', metal: '#7a8a9a', height: 1.0, prop: 'rod' },
  bergmann: { cloth: '#3a3a3a', metal: '#8a8a72', height: 1.0, prop: 'pickaxe', helm: true },
  bankier: { cloth: '#2a2a3a', metal: '#d8b858', height: 1.0, prop: 'ledger' },
  auktionsmeister: { cloth: '#3a2a4a', metal: '#c8a858', height: 1.02, prop: 'gavel' },
  wappenherold: { cloth: '#5a2230', metal: '#d8b858', height: 1.0, prop: 'banner' },
  drachenjaeger: { cloth: '#4a2a1a', metal: '#b88a4a', height: 1.1, prop: 'greatsword', cape: true }
};

/** Standard-Tagesablauf eines Bewohners (Fallback, wenn kein eigener). */
export const DEFAULT_SCHEDULE = [
  { from: 6, to: 9, activity: 'frühstücken', at: 'home' },
  { from: 9, to: 13, activity: 'arbeiten', at: 'work' },
  { from: 13, to: 14, activity: 'mittagessen', at: 'tavern' },
  { from: 14, to: 19, activity: 'arbeiten', at: 'work' },
  { from: 19, to: 22, activity: 'in der Taverne sitzen', at: 'tavern' },
  { from: 22, to: 6, activity: 'schlafen', at: 'home' }
];

/* =========================================================
   ASHENMOOR (Startstadt)
   ========================================================= */

export const NPCS = {
  /* --- Stadtoberhaupt & Wachen --- */
  hauptmann_gerd: {
    id: 'hauptmann_gerd', name: 'Hauptmann Gerd', role: 'hauptmann', town: 'ashenmoor',
    x: 0, z: 4, relative: true, level: 20, faction: 'krone', attitude: 'friendly',
    quests: ['q1', 'q2', 'q3'],
    look: ROLE_LOOKS.hauptmann,
    dialog: {
      greeting: 'Du siehst aus, als könntest du eine Klinge halten. Gut. Wir brauchen jede.',
      idle: [
        'Die Wölfe kommen näher an die Mauern als letztes Jahr.',
        'Südlich der Stadt steigen Dinge aus dem Boden, die dort nicht hingehören.',
        'Wenn du nach Norden gehst, nimm Decken mit. Auch im Sommer.'
      ],
      farewell: 'Halte deine Klinge scharf und deinen Rücken frei.',
      questHint: 'Sprich mich an, wenn du Arbeit suchst. Es gibt genug.'
    }
  },
  wache_tom: {
    id: 'wache_tom', name: 'Wache Tom', role: 'wache', town: 'ashenmoor',
    x: -14, z: 20, relative: true, level: 12, faction: 'krone', attitude: 'friendly',
    look: ROLE_LOOKS.wache,
    dialog: {
      greeting: 'Tor ist offen. Noch.',
      idle: ['Ich zähle die Wölfe. Es werden mehr.', 'Gerd sagt, ich soll wachsam sein. Ich bin wachsam. Meistens.'],
      farewell: 'Pass auf dich auf.'
    }
  },
  wache_bruno: {
    id: 'wache_bruno', name: 'Wache Bruno', role: 'wache', town: 'ashenmoor',
    x: 14, z: 20, relative: true, level: 12, faction: 'krone', attitude: 'friendly',
    look: ROLE_LOOKS.wache,
    dialog: {
      greeting: 'Halt. … Ach, du bist’s. Geh weiter.',
      idle: ['Der Nebel heute ist dichter als gestern.', 'Ich habe seit drei Tagen nicht geschlafen. Frag nicht.'],
      farewell: 'Bleib auf den Wegen.'
    }
  },
  torwaechter_mira: {
    id: 'torwaechter_mira', name: 'Torwächterin Mira', role: 'wache', town: 'ashenmoor',
    x: 0, z: 17, relative: true, level: 14, faction: 'krone', attitude: 'friendly',
    look: ROLE_LOOKS.wache,
    dialog: {
      greeting: 'Südtor. Ab hier wird es ungemütlich.',
      idle: ['Hinter mir liegen die Katakomben. Ich würde nicht allein gehen.'],
      farewell: 'Wenn du nicht zurückkommst, sag ich es Gerd.'
    }
  },

  /* --- Handwerk & Handel --- */
  schmied_halvar: {
    id: 'schmied_halvar', name: 'Schmied Halvar', role: 'schmied', town: 'ashenmoor',
    x: -8, z: 24, relative: true, level: 18, faction: 'zunft', attitude: 'friendly',
    shop: { kind: 'smith', stock: ['repair_kit', 'whetstone', 'rope'] },
    look: ROLE_LOOKS.schmied,
    dialog: {
      greeting: 'Der Amboss ist heiß. Mach es kurz.',
      idle: [
        'Gutes Erz ist rar. Die Minen im Osten sind voller Spinnen.',
        'Ich repariere alles außer Hoffnung.'
      ],
      farewell: 'Schlag nicht auf den Bart. Auf den Amboss.'
    }
  },
  haendlerin_lena: {
    id: 'haendlerin_lena', name: 'Händlerin Lena', role: 'haendler', town: 'ashenmoor',
    x: 8, z: 24, relative: true, level: 10, faction: 'zunft', attitude: 'friendly',
    shop: { kind: 'general', stock: ['bread', 'waterskin', 'torch', 'rope', 'elixir_regen', 'elixir_mana'] },
    look: ROLE_LOOKS.haendler,
    dialog: {
      greeting: 'Frisch aus Trollfurt! Fast frisch. Naja. Günstig!',
      idle: [
        'Ich kaufe alles. Sogar Zähne.',
        'Der Preis ist hoch, aber die Qualität … ist ein Preis.'
      ],
      farewell: 'Komm wieder, wenn du Gold hast.'
    }
  },
  kraeuterfrau_ida: {
    id: 'kraeuterfrau_ida', name: 'Kräuterfrau Ida', role: 'kraeuterfrau', town: 'ashenmoor',
    x: -10, z: 30, relative: true, level: 22, faction: 'zunft', attitude: 'friendly',
    shop: { kind: 'herbalist', stock: ['elixir_regen', 'elixir_mana', 'antidote', 'herb_silberblatt'] },
    look: ROLE_LOOKS.kraeuterfrau,
    dialog: {
      greeting: 'Silberblatt wächst nur, wenn der Mond fast voll ist. Weißt du das?',
      idle: [
        'Die Wölfe fressen Mondblüten. Deshalb leuchten ihre Augen.',
        'Manche Kräuter heilen. Manche lehren dich, was Schmerz ist.'
      ],
      farewell: 'Nimm Tee mit. Und einen Dolch.'
    }
  },
  wirt_boris: {
    id: 'wirt_boris', name: 'Wirt Boris', role: 'wirt', town: 'ashenmoor',
    x: 4, z: 30, relative: true, level: 8, faction: 'zunft', attitude: 'friendly',
    shop: { kind: 'tavern', stock: ['ale', 'stew', 'bread'] },
    look: ROLE_LOOKS.wirt,
    dialog: {
      greeting: 'Setz dich. Der erste Krug geht aufs Haus. Der zweite nicht.',
      idle: [
        'Gerd war heute Morgen schon hier. Um sechs. Am Wasser. Das ist kein gutes Zeichen.',
        'Ich höre Geschichten. Ich verkaufe sie nicht — ich verschenke sie gegen Getränke.'
      ],
      farewell: 'Lass das Glas stehen, ich räume später.'
    }
  },
  barde_fenn: {
    id: 'barde_fenn', name: 'Barde Fenn', role: 'barde', town: 'ashenmoor',
    x: 6, z: 32, relative: true, level: 15, faction: 'zunft', attitude: 'friendly',
    look: ROLE_LOOKS.barde,
    dialog: {
      greeting: 'Ah! Ein neues Gesicht. Ich rieche Abenteuer und schlechte Entscheidungen.',
      idle: [
        'Ich schreibe ein Lied über Malakar. Die letzte Strophe fehlt mir noch. Ich hoffe, du singst sie nicht.',
        'In Trollfurt gibt es einen Baum, der flüstert. In Frostmark gibt es einen, der schreit.'
      ],
      farewell: 'Wenn du stirbst, mach es episch. Ich brauche einen Refrain.'
    }
  },
  priester_anselm: {
    id: 'priester_anselm', name: 'Priester Anselm', role: 'priester', town: 'ashenmoor',
    x: -4, z: 34, relative: true, level: 25, faction: 'kirche', attitude: 'friendly',
    shop: { kind: 'temple', stock: ['holy_water', 'elixir_regen'] },
    look: ROLE_LOOKS.priester,
    dialog: {
      greeting: 'Die Dämmerung gehört niemandem. Aber man kann sie segnen.',
      idle: [
        'Ich habe die Knochen in den Katakomben gezählt. Sie waren mehr als letzte Woche.',
        'Glaube ist, morgens aufzustehen, wenn man weiß, dass der Tag dunkel wird.'
      ],
      farewell: 'Möge der Morgen dich finden, wo immer du fällst.'
    }
  },

  /* --- Dienstleistungen --- */
  bankier_gustav: {
    id: 'bankier_gustav', name: 'Bankier Gustav', role: 'bankier', town: 'ashenmoor',
    x: 12, z: 28, relative: true, level: 9, faction: 'zunft', attitude: 'neutral',
    service: 'bank',
    look: ROLE_LOOKS.bankier,
    dialog: {
      greeting: 'Ihr Konto ist sicher. Ihr Gesicht kenne ich nicht. Das lässt sich ändern.',
      idle: ['Wir verwahren Gold. Und Geheimnisse. Gold ist beliebter.', 'Sechzig Fächer pro Kunde. Keine Ausnahmen.'],
      farewell: 'Zählen Sie bar. Unser Kunde ist nicht unser Kunde — bis er zahlt.'
    }
  },
  auktionator_karl: {
    id: 'auktionator_karl', name: 'Auktionator Karl', role: 'auktionsmeister', town: 'ashenmoor',
    x: 16, z: 26, relative: true, level: 11, faction: 'zunft', attitude: 'neutral',
    service: 'auction',
    look: ROLE_LOOKS.auktionsmeister,
    dialog: {
      greeting: 'Zehn Plätze, fünf Prozent Gebühr, keine Diskussionen. So läuft das hier.',
      idle: ['Der letzte Posten war eine legendäre Sense. Acht Gold. Acht!', 'Gebote kurz vor Schluss zählen zwei Minuten länger. Regel ist Regel.'],
      farewell: 'Möge der bessere Bieter gewinnen. Also Sie, hoffentlich.'
    }
  },
  herold_reinhard: {
    id: 'herold_reinhard', name: 'Herold Reinhard', role: 'wappenherold', town: 'ashenmoor',
    x: 2, z: 22, relative: true, level: 13, faction: 'krone', attitude: 'friendly',
    service: 'guild',
    look: ROLE_LOOKS.wappenherold,
    dialog: {
      greeting: 'Ein Name, ein Wappen, zwanzig Gold. Und eine Verantwortung, die du nicht willst.',
      idle: ['Vier Gilden sind in Ashenmoor gemeldet. Zwei existieren wirklich.'],
      farewell: 'Führe dein Wappen mit Stolz. Oder wenigstens mit Anstand.'
    }
  },
  arena_meister_gorak: {
    id: 'arena_meister_gorak', name: 'Arenameister Gorak', role: 'hauptmann', town: 'ashenmoor',
    x: -18, z: 26, relative: true, level: 30, faction: 'arena', attitude: 'neutral',
    service: 'arena',
    look: ROLE_LOOKS.hauptmann,
    dialog: {
      greeting: 'Blut, Sand, Ruhm. Zwei davon gehen weg, eins bleibt.',
      idle: ['Startwertung 1200. Die meisten verlieren sie schneller, als sie sie aussprechen.'],
      farewell: 'Der Sand erinnert sich an jeden. Ich auch.'
    }
  },
  talentmeister_odal: {
    id: 'talentmeister_odal', name: 'Talentmeister Odal', role: 'magier', town: 'ashenmoor',
    x: -6, z: 20, relative: true, level: 35, faction: 'kirche', attitude: 'friendly',
    service: 'talents',
    look: ROLE_LOOKS.magier,
    dialog: {
      greeting: 'Ein Kopf voller Wege. Du musst dich entscheiden, welchen du gehst.',
      idle: ['Acht Bäume, je drei Zweige, je sechs Stufen. Und du hast fünfzig Punkte. Rechne.'],
      farewell: 'Umlernen kostet Gold. Zögern kostet mehr.'
    }
  },
  juweliermeisterin_sela: {
    id: 'juweliermeisterin_sela', name: 'Juweliermeisterin Sela', role: 'magier', town: 'ashenmoor',
    x: 10, z: 20, relative: true, level: 28, faction: 'zunft', attitude: 'friendly',
    service: 'socket',
    look: ROLE_LOOKS.magier,
    dialog: {
      greeting: 'Ein Rohjuwel ist ein Versprechen. Ein perfekter ist eine Waffe.',
      idle: ['Fünf Farben, drei Stufen. Mehr braucht man nicht — außer Glück.'],
      farewell: 'Fassung vor Juwel. Immer.'
    }
  },
  berufsmeister_berta: {
    id: 'berufsmeister_berta', name: 'Berufsmeisterin Berta', role: 'alchemist', town: 'ashenmoor',
    x: -12, z: 16, relative: true, level: 24, faction: 'zunft', attitude: 'friendly',
    service: 'professions',
    look: ROLE_LOOKS.alchemist,
    dialog: {
      greeting: 'Fünf Berufe, fünf Stufen. Und du dachtest, Abenteuer wäre Arbeit.',
      idle: ['Sammle alles. Auch das, was du für Müll hältst. Besonders das.'],
      farewell: 'Werkzeug schärfen nicht vergessen.'
    }
  },

  /* --- Bewohner (Atmosphäre) --- */
  bauer_heinz: {
    id: 'bauer_heinz', name: 'Bauer Heinz', role: 'bauer', town: 'ashenmoor',
    x: 22, z: 34, relative: true, level: 5, faction: 'dorf', attitude: 'friendly',
    look: ROLE_LOOKS.bauer,
    dialog: {
      greeting: 'Die Ernte wird nichts. Der Boden ist zu nass und zu … zappelig.',
      idle: ['Meine Ziege ist seit Dienstag verschwunden. Ich habe sie nicht gesucht.', 'Wenn du eine Ziege siehst, sie ist nicht meine.'],
      farewell: 'Iss mehr Rüben.'
    }
  },
  kind_mila: {
    id: 'kind_mila', name: 'Mila', role: 'kind', town: 'ashenmoor',
    x: 14, z: 34, relative: true, level: 1, faction: 'dorf', attitude: 'friendly',
    look: ROLE_LOOKS.kind,
    dialog: {
      greeting: 'Bist du ein Held? Du siehst nicht aus wie einer. Das ist gut.',
      idle: ['Mama sagt, ich soll nicht nach Süden. Ich gehe trotzdem. Irgendwann.', 'Ich habe einen Stein gefunden. Er ist warm.'],
      farewell: 'Bring mir einen Wolfzahn!'
    }
  },
  bettler_jakob: {
    id: 'bettler_jakob', name: 'Jakob', role: 'bettler', town: 'ashenmoor',
    x: -16, z: 32, relative: true, level: 3, faction: 'dorf', attitude: 'neutral',
    look: ROLE_LOOKS.bettler,
    dialog: {
      greeting: 'Ein Kupferstück? … Danke. Du bist der Erste diese Woche.',
      idle: ['Ich war mal Soldat. Dann war ich mal Bauer. Jetzt bin ich das hier.', 'Die Katakomben waren mal ein Marktplatz. Weißt du das?'],
      farewell: 'Geh nicht nach Norden. Da ist nur Wind mit Zähnen.'
    }
  },
  fischer_ole: {
    id: 'fischer_ole', name: 'Fischer Ole', role: 'fischer', town: 'ashenmoor',
    x: 24, z: 16, relative: true, level: 6, faction: 'dorf', attitude: 'friendly',
    look: ROLE_LOOKS.fischer,
    dialog: {
      greeting: 'Der Teich ist tot. Die Fische auch. Ich angle trotzdem.',
      idle: ['Vorgestern habe ich einen Stiefel gefangen. Der Stiefel hatte einen Fuß.'],
      farewell: 'Ruhe ist ein Luxus. Genieß sie.'
    }
  },

  /* =========================================================
     TROLLFURT
     ========================================================= */
  wachmann_rosk: {
    id: 'wachmann_rosk', name: 'Wachmann Rosk', role: 'wachmann', town: 'trollfurt',
    x: 0, z: 6, relative: true, level: 26, faction: 'waldbund', attitude: 'friendly',
    shop: { kind: 'general', stock: ['rope', 'torch', 'whetstone', 'glutfeder'] },
    look: ROLE_LOOKS.wachmann,
    dialog: {
      greeting: 'Der Wald ist hier nicht dein Freund. Er ist nur noch nicht hungrig.',
      idle: ['Die Hexen haben einen neuen Zirkel. Drei Feuer.', 'Ich bin kein Freund von Trollen. Aber hier sind sie das kleinere Problem.'],
      farewell: 'Bleib auf dem Pfad. Der Pfad ist wichtig.'
    }
  },
  jaegerin_aura: {
    id: 'jaegerin_aura', name: 'Jägerin Aura', role: 'jaeger', town: 'trollfurt',
    x: -10, z: 12, relative: true, level: 24, faction: 'waldbund', attitude: 'friendly',
    shop: { kind: 'herbalist', stock: ['duftsalbe', 'herb_silberblatt', 'antidote'] },
    quests: [],
    look: ROLE_LOOKS.jaeger,
    dialog: {
      greeting: 'Ich brauche Felle. Du brauchst Erfahrung. Einigen wir uns.',
      idle: ['Der Erste Baum hat einen Namen. Er hat ihn mir nicht gesagt.', 'Spinnen sind keine Tiere. Sie sind eine Meinung.'],
      farewell: 'Zielen. Atmen. Schießen. In der Reihenfolge.'
    }
  },
  schamane_ulm: {
    id: 'schamane_ulm', name: 'Schamane Ulm', role: 'priester', town: 'trollfurt',
    x: 12, z: 14, relative: true, level: 30, faction: 'waldbund', attitude: 'friendly',
    shop: { kind: 'temple', stock: ['holy_water', 'elixir_mana', 'frostbeere'] },
    service: 'talents',
    look: ROLE_LOOKS.priester,
    dialog: {
      greeting: 'Du bringst Nebel an deinen Stiefeln. Der Wald mag das.',
      idle: ['Die Katakomben und der Dunkelgrund gehören zusammen. Beide erinnern sich.'],
      farewell: 'Geh im Einklang. Oder gar nicht.'
    }
  },

  /* =========================================================
     EISFESTUNG
     ========================================================= */
  eiswdch_marv: {
    id: 'eiswdch_marv', name: 'Eiswache Marv', role: 'wache', town: 'eisfeste',
    x: 0, z: 8, relative: true, level: 40, faction: 'krone', attitude: 'friendly',
    look: ROLE_LOOKS.wache,
    dialog: {
      greeting: 'Frierst du? Dann bist du neu. Willkommen in Frostmark.',
      idle: ['Das Kloster ist seit drei Jahren verschlossen. Davor war es 300 Jahre zu.', 'Der Gletscher wächst. Zwei Meter im Jahr. Rechne.'],
      farewell: 'Nimm eine Fackel. Der Wind nimmt Wärme schneller als Gold.'
    }
  },
  priesterin_hilda: {
    id: 'priesterin_hilda', name: 'Priesterin Hilda', role: 'priester', town: 'eisfeste',
    x: -8, z: 14, relative: true, level: 44, faction: 'kirche', attitude: 'friendly',
    shop: { kind: 'temple', stock: ['holy_water', 'elixir_regen', 'frostbeere'] },
    look: ROLE_LOOKS.priester,
    dialog: {
      greeting: 'Ymir schläft. Wenn wir es glauben, ist es vielleicht wahr.',
      idle: ['Ich habe Beten gelernt, bevor ich Gehen gelernt habe.', 'Die Kultisten beten zu ihm. Das ist der Unterschied zwischen Hoffnung und Übergriff.'],
      farewell: 'Wärme ist die erste Gnade.'
    }
  },
  bergmann_klaus: {
    id: 'bergmann_klaus', name: 'Bergmann Klaus', role: 'bergmann', town: 'eisfeste',
    x: 14, z: 10, relative: true, level: 34, faction: 'zunft', attitude: 'friendly',
    shop: { kind: 'general', stock: ['rope', 'torch', 'whetstone', 'repair_kit'] },
    look: ROLE_LOOKS.bergmann,
    dialog: {
      greeting: 'Mithril? Da unten. Ja. Da unten, wo es dunkel ist.',
      idle: ['Mein Bruder ist in der Grube geblieben. Der Stollen ist illegal. Sag das nicht herum.'],
      farewell: 'Drei Schläge, dann lockern. Sonst jammerst du am Abend.'
    }
  },

  /* =========================================================
     SANDHAFEN
     ========================================================= */
  jaeger_saadi: {
    id: 'jaeger_saadi', name: 'Wildhüter Saadi', role: 'jaeger', town: 'sandhafen',
    x: 6, z: 10, relative: true, level: 50, faction: 'nomaden', attitude: 'friendly',
    shop: { kind: 'general', stock: ['waterskin', 'rope', 'glutfeder'] },
    look: ROLE_LOOKS.jaeger,
    dialog: {
      greeting: 'Wasser? Ich kaufe, ich verkaufe, ich sage niemandem, wo es ist.',
      idle: ['Der Sandgeist kannte deinen Namen, bevor du ihn hattest.', 'Skorpione jagen in der Höllenhitze. Wir auch.'],
      farewell: 'Geh nicht im Sand. Geh auf dem Sand. Er ist unterschiedlich.'
    }
  },
  nomadenfrau_zara: {
    id: 'nomadenfrau_zara', name: 'Nomadin Zara', role: 'kraeuterfrau', town: 'sandhafen',
    x: -8, z: 12, relative: true, level: 48, faction: 'nomaden', attitude: 'friendly',
    shop: { kind: 'herbalist', stock: ['antidote', 'elixir_regen', 'duftsalbe'] },
    look: ROLE_LOOKS.kraeuterfrau,
    dialog: {
      greeting: 'Du riechst nach Regen. Wo ich herkomme, ist das ein Luxus.',
      idle: ['Sternenwurz wächst nur dort, wo jemand gestorben ist. Erinnerung ist ein guter Dünger.'],
      farewell: 'Gib dem Sand ein Stück Brot. Er nimmt es nicht. Aber er merkt es.'
    }
  },

  /* =========================================================
     SCHMIEDESTADT VULK
     ========================================================= */
  drachenjaeger_kurna: {
    id: 'drachenjaeger_kurna', name: 'Drachenjägerin Kurna', role: 'drachenjaeger', town: 'schmiedestadt_vulk',
    x: 0, z: 10, relative: true, level: 72, faction: 'glutbruderschaft', attitude: 'neutral',
    shop: { kind: 'smith', stock: ['drachenschuppe', 'glutfeder', 'elixir_regen'] },
    look: ROLE_LOOKS.drachenjaeger,
    dialog: {
      greeting: 'Ich habe sieben Drachen erlegt. Der achte ist meine Königin.',
      idle: ['Asche schmeckt nach Eisen, wenn man lange genug hier lebt.', 'Vermithra ist nicht grausam. Sie ist alt. Das ist schlimmer.'],
      farewell: 'Wenn du sie siehst, lauf nicht. Sie mag Bewegung.'
    }
  },
  schmied_baldur: {
    id: 'schmied_baldur', name: 'Meisterschmied Baldur', role: 'schmied', town: 'schmiedestadt_vulk',
    x: -12, z: 16, relative: true, level: 66, faction: 'glutbruderschaft', attitude: 'friendly',
    shop: { kind: 'smith', stock: ['repair_kit', 'whetstone', 'drachenschuppe'] },
    look: ROLE_LOOKS.schmied,
    dialog: {
      greeting: 'Hier schmieden wir mit Lava. Vorsicht, das ist keine Metapher.',
      idle: ['Ein guter Amboss klingt wie ein Herzschlag. Ein schlechter wie ein Rechenweg.', 'Obsidian splittert. Deshalb ist er teuer.'],
      farewell: 'Schlag mit dem Arm, nicht mit dem Ellbogen.'
    }
  }
};

export const NPC_ORDER = Object.keys(NPCS);

/* =========================================================
   Dialog-Erzeugung
   ========================================================= */

const PICKUPS = {
  wache: ['Ich habe kein Geld für ein Gespräch. Aber ich habe Zeit.', 'Steh nicht im Weg, wenn die Posten wechseln.'],
  kind: ['Willst du mein Spielzeug sehen? Es ist ein Stein.', 'Mama sagt, Wölfe beißen nur, wenn man sie anschaut. Also schau nicht hin.'],
  haendler: ['Sonderangebot! Heute: alles mit Preis.', 'Ich mache dir einen besseren Preis, wenn du nichts sagst.'],
  schmied: ['… wo war noch gleich der Hammer.', 'Kupfer, Eisen, Mithril, Obsidian. In der Reihenfolge schmerzt es.'],
  priester: ['Licht ist kein Ding. Es ist eine Entscheidung.', 'Geh mit offenen Augen.'],
  magier: ['Talent ist Übung plus Anmaßung.', 'Sei still, ich rechne.'],
  wirt: ['Noch ein Krug? Der Abend ist jung.', 'Ich habe heute schon drei Helden gesehen. Zwei sind wieder gegangen.'],
  barde: ['Ich brauche mehr Heldentaten und weniger Bier.', 'Das Lied für dich hat bereits eine Melodie.'],
  jaeger: ['Der Wind steht falsch. Dreh dich.', 'Tiere lügen nicht. Menschen schon.'],
  bergmann: ['Die Grube redet. Ich rede zurück.', 'Vier Schritte, dann Atem holen.'],
  bauer: ['Rüben. Immer Rüben.', 'Mein Nachbar schläft nachts im Garten. Der ist eigen.'],
  drachenjaeger: ['Eine Schuppe ist geklumpt. Das heißt Alter.', 'Ich trage mein Feuerzeug immer am Gürtel.'],
  default: ['Hm? Ja, ja.', 'Schönes Wetter. Für den Vertreib.', 'Ich muss weiter.']
};

export function pickDialogue(npc, rng = Math.random) {
  const lines = PICKUPS[npc.role] || PICKUPS.default;
  return lines[Math.floor(rng() * lines.length) % lines.length];
}

/** Position eines NPCs in Weltkoordinaten (relativ zum Stadtmittelpunkt). */
export function npcWorldPosition(npc, townPoint) {
  if (!townPoint) return { x: npc.x, z: npc.z };
  if (npc.relative === false) return { x: npc.x, z: npc.z };
  return { x: townPoint.x + npc.x, z: townPoint.z + npc.z };
}

/** NPCs einer Stadt nach Rolle filtern (z. B. „wer verkauft Tränke?"). */
export function npcsInTown(townId) {
  return Object.values(NPCS).filter(n => n.town === townId);
}

export function npcById(id) {
  return NPCS[id] || null;
}

export function npcsWithService(service) {
  return Object.values(NPCS).filter(n => n.service === service);
}

/** Welche Aktivität übt ein NPC zu einer Tageszeit aus? */
export function scheduleAt(npc, hour) {
  const schedule = npc.schedule || DEFAULT_SCHEDULE;
  const h = ((hour % 24) + 24) % 24;
  for (const block of schedule) {
    if (block.from <= block.to) {
      if (h >= block.from && h < block.to) return block;
    } else {
      // Block über Mitternacht
      if (h >= block.from || h < block.to) return block;
    }
  }
  return schedule[0];
}

/** Stimmungsfarbe für den Minimap-Punkt eines NPCs. */
export function npcMapColor(npc) {
  if (npc.attitude === 'friendly') return '#7ad47a';
  if (npc.attitude === 'neutral') return '#e0c060';
  return '#e05a5a';
}
