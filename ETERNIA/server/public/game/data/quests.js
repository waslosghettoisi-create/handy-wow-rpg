/**
 * ETERNIA · game/data/quests.js
 *
 * Quests der Startzone (Serverdaten, 1:1) plus Weltquests für die übrigen
 * Zonen. Ein Questobjekt beschreibt Ziel, Belohnung, Dialogtexte und
 * Wegpunkte; die Fortschrittsprüfung macht der Server.
 */

/** Zieltypen, die die Logik versteht. */
export const OBJECTIVE_TYPES = {
  kill: { label: 'Töten', icon: '⚔', verb: 'besiege' },
  collect: { label: 'Sammeln', icon: '🎒', verb: 'sammle' },
  gather: { label: 'Ernten', icon: '🌿', verb: 'sammle' },
  talk: { label: 'Sprechen', icon: '💬', verb: 'sprich mit' },
  visit: { label: 'Besuchen', icon: '📍', verb: 'erreiche' },
  dungeon: { label: 'Verlies', icon: '🏰', verb: 'schließe ab' },
  craft: { label: 'Handwerk', icon: '🔨', verb: 'fertige' },
  escort: { label: 'Geleiten', icon: '🚶', verb: 'geleite' }
};

export const QUESTS = {
  /* =========================================================
     Serverquests (config.js#QUESTS)
     ========================================================= */
  q1: {
    id: 'q1', title: 'Die Wölfe von Ashenmoor', giver: 'hauptmann_gerd',
    zone: 'ashenfall', level: 1, recommendedLevel: 1, category: 'story',
    summary: 'Die Moorwölfe drängen bis an die Stadtmauern. Hauptmann Gerd will sechs davon erlegt sehen.',
    objectives: [
      { type: 'kill', target: 'wolf', count: 6, label: 'Moorwölfe erlegt' }
    ],
    rewards: { xp: 150, gold: 45, item: null, ilvl: 3 },
    chain: 'q2',
    dialog: {
      start: 'Sechs Wölfe. Nicht fünf, nicht sieben. Zähl mit.',
      progress: 'Du riechst nach Fell. Weiter.',
      complete: 'Gut gemacht. Das hält sie eine Woche zurück. Vielleicht zwei.'
    },
    waypoints: [{ x: 13, z: 20 }, { x: 20, z: 6 }, { x: -15, z: 18 }]
  },
  q2: {
    id: 'q2', title: 'Knochenarbeit', giver: 'hauptmann_gerd',
    zone: 'ashenfall', level: 3, recommendedLevel: 3, category: 'story',
    summary: 'Skelette steigen aus den Katakomben. Fünf davon müssen zurück unter die Erde.',
    objectives: [
      { type: 'kill', target: 'skeleton', count: 5, label: 'Skelettkrieger besiegt' }
    ],
    rewards: { xp: 260, gold: 80, item: null, ilvl: 5 },
    requires: ['q1'],
    chain: 'q3',
    dialog: {
      start: 'Sie kommen nachts. Immer nachts. Bevor du gehst: nimm eine Fackel.',
      progress: 'Noch nicht genug. Sie hören nicht auf, weil du aufhörst.',
      complete: 'Ich schulde dir was. Ich zahle in Gold. Ich zahle nicht in Fragen.'
    },
    waypoints: [{ x: -6, z: -18 }, { x: 8, z: -24 }, { x: 0, z: -34 }]
  },
  q3: {
    id: 'q3', title: 'Der Nekromant', giver: 'hauptmann_gerd',
    zone: 'ashenfall', level: 8, recommendedLevel: 8, category: 'epic',
    summary: 'Malakar hält Hof im Süden. Solange er lebt, wird Ashenmoor nie ruhig schlafen.',
    objectives: [
      { type: 'kill', target: 'necromancer', count: 1, label: 'Malakar besiegt' }
    ],
    rewards: { xp: 900, gold: 400, item: 'necromancerRobe', ilvl: 10 },
    requires: ['q2'],
    elite: true,
    dialog: {
      start: 'Er ist kein Monster. Er ist ein Mann, der beschlossen hat, keiner mehr zu sein.',
      progress: 'Er lebt noch. Ich weiß es. Der Nebel riecht süß.',
      complete: 'Dann ist es wahr. … Ich weiß nicht, ob ich mich freuen soll.'
    },
    waypoints: [{ x: 0, z: -48 }]
  },

  /* =========================================================
     Nebenquests Ashenmoor
     ========================================================= */
  side_ida_herbs: {
    id: 'side_ida_herbs', title: 'Silberblatt für Ida', giver: 'kraeuterfrau_ida',
    zone: 'ashenfall', level: 2, category: 'profession',
    summary: 'Ida braucht zehn Silberblatt für ihre Tränke. Es wächst in der ganzen Ebene.',
    objectives: [{ type: 'collect', target: 'herb_silberblatt', count: 10, label: 'Silberblatt gesammelt' }],
    rewards: { xp: 120, gold: 25, item: 'healingPotion', amount: 3 },
    repeatable: true,
    dialog: {
      start: 'Zehn Blätter. Zähl sie nicht zu genau, ich tu es auch nicht.',
      progress: 'Ich sehe drei. Ich brauche zehn.',
      complete: 'Gute Arbeit. Nimm Tränke mit. Du wirst sie brauchen, ob du willst oder nicht.'
    }
  },
  side_boris_stew: {
    id: 'side_boris_stew', title: 'Fleisch für den Eintopf', giver: 'wirt_boris',
    zone: 'ashenfall', level: 3, category: 'daily',
    summary: 'Boris hat kein Fleisch mehr. Er hat aber ein Rezept für alles.',
    objectives: [{ type: 'collect', target: 'keilerhauer', count: 3, label: 'Keilerhauer beschafft' }],
    rewards: { xp: 90, gold: 18, item: 'stew', amount: 2 },
    repeatable: true,
    dialog: {
      start: 'Drei Hauer. Von Keilern. Nicht von Wölfen. Ich merke den Unterschied.',
      progress: 'Hast du sie? Ich habe schon Zwiebeln geschnitten.',
      complete: 'Wunderbar. Eintopf für alle. Vor allem für mich.'
    }
  },
  side_mila_wolf: {
    id: 'side_mila_wolf', title: 'Milas Wunsch', giver: 'kind_mila',
    zone: 'ashenfall', level: 1, category: 'side',
    summary: 'Mila will einen Wolfzahn. Ihre Mutter weiß nichts davon.',
    objectives: [{ type: 'collect', target: 'wolfzahn', count: 1, label: 'Wolfzahn besorgt' }],
    rewards: { xp: 60, gold: 5 },
    dialog: {
      start: 'Einen Zahn! Aber keinen von einem toten Zahn. Einen echten.',
      progress: 'Hast du einen? Zeig!',
      complete: 'Der ist … gruselig. Ich liebe ihn.'
    }
  },
  side_jakob_bread: {
    id: 'side_jakob_bread', title: 'Ein Laib für Jakob', giver: 'bettler_jakob',
    zone: 'ashenfall', level: 1, category: 'side',
    summary: 'Jakob hat seit zwei Tagen nichts gegessen. Brot kostet drei Kupfer.',
    objectives: [{ type: 'collect', target: 'bread', count: 1, label: 'Brot besorgt' }],
    rewards: { xp: 40, gold: 0, item: 'copperRing' },
    dialog: {
      start: 'Nur ein Laib. Ich frage nicht, woher.',
      progress: 'Ich warte. Ich bin gut darin.',
      complete: 'Danke. … Nimm den Ring. Er war meiner Frau. Ich brauche ihn nicht mehr.'
    }
  },
  side_ole_fish: {
    id: 'side_ole_fish', title: 'Der Teich ist tot', giver: 'fischer_ole',
    zone: 'ashenfall', level: 4, category: 'side',
    summary: 'Ole will wissen, warum die Fische verschwunden sind. Der Teich im Osten wurde schwarz.',
    objectives: [
      { type: 'visit', target: 'old_mill', count: 1, label: 'Alte Mühle untersuchen' },
      { type: 'kill', target: 'skeleton', count: 3, label: 'Skelette vertrieben' }
    ],
    rewards: { xp: 180, gold: 40 },
    dialog: {
      start: 'Geh nach Osten. Schau nach der Mühle. Und … komm zurück.',
      progress: 'Der Teich wird nicht besser. Oder?',
      complete: 'Ich dachte, es wäre Zufall. Ich wusste, dass es keiner war.'
    },
    waypoints: [{ x: -26, z: 20 }]
  },

  /* =========================================================
     Dunkelgrund (Welt)
     ========================================================= */
  dg_spiders: {
    id: 'dg_spiders', title: 'Netze über Trollfurt', giver: 'wachmann_rosk',
    zone: 'dunkelgrund', level: 12, category: 'story',
    summary: 'Schattenweberinnen haben den Ostweg versponnen. Acht von ihnen, dann ist der Weg frei.',
    objectives: [{ type: 'kill', target: 'spider', count: 8, label: 'Schattenweberinnen erlegt' }],
    rewards: { xp: 1200, gold: 180, item: 'moonAmulet' },
    dialog: {
      start: 'Acht. Ich habe sie gezählt, während sie meine Wache angeguckt haben.',
      progress: 'Der Weg ist noch nicht frei.',
      complete: 'Gut. Der Pfad gehört wieder uns. Vielmehr denen, die ihn gehen.'
    },
    waypoints: [{ x: 130, z: 30 }, { x: 140, z: -20 }]
  },
  dg_hexes: {
    id: 'dg_hexes', title: 'Drei Feuer', giver: 'schamane_ulm',
    zone: 'dunkelgrund', level: 15, category: 'story',
    summary: 'Der Hexenhain bleibt unter drei Feuern. Ulm will, dass nur noch eines übrig bleibt — und zwar seines.',
    objectives: [
      { type: 'kill', target: 'hexe', count: 3, label: 'Waldhexen vertrieben' },
      { type: 'collect', target: 'fluchperle', count: 2, label: 'Fluchperlen gesammelt' }
    ],
    rewards: { xp: 2200, gold: 260 },
    dialog: {
      start: 'Nimm die Perlen. Sie sind kalt. Das ist richtig so.',
      progress: 'Das Feuer brennt noch.',
      complete: 'Dann gehört der Hain jetzt dem Wald. Wie es war.'
    }
  },
  dg_treant: {
    id: 'dg_treant', title: 'Das Herz des Ersten Baumes', giver: 'jaegerin_aura',
    zone: 'dunkelgrund', level: 20, category: 'elite',
    summary: 'Der Erste Baum schlägt ohne Grund. Aura will das ändern — mit einer Axt, wenn nötig.',
    objectives: [{ type: 'kill', target: 'treant', count: 1, label: 'Der Erste Baum befriedet' }],
    rewards: { xp: 5000, gold: 620, item: 'mortisSense' },
    elite: true,
    dialog: {
      start: 'Er ist alt genug zu sterben. Er weiß es.',
      progress: 'Er erzählt Geschichten. Vielleicht hörst du zu.',
      complete: 'Ich habe es geahnt. Ich wollte mich irren.'
    },
    waypoints: [{ x: 214, z: -34 }]
  },

  /* =========================================================
     Frostmark
     ========================================================= */
  fm_wolves: {
    id: 'fm_wolves', title: 'Zähne im Schnee', giver: 'eiswdch_marv',
    zone: 'frostmark', level: 26, category: 'story',
    summary: 'Frostwölfe reißen die Versorgungslinien. Zehn davon, dann hofft die Festung auf Ruhe.',
    objectives: [{ type: 'kill', target: 'frostwolf', count: 10, label: 'Frostwölfe erlegt' }],
    rewards: { xp: 3000, gold: 320, item: 'wandererBoots' },
    dialog: {
      start: 'Zehn. Und zähl die Hände nach. Manche haben keine.',
      progress: 'Es ist nicht genug.',
      complete: 'Die Straße ist frei. In sieben Tagen sind sie wieder da. Danke trotzdem.'
    }
  },
  fm_moloch: {
    id: 'fm_moloch', title: 'Der wandernde Gletscher', giver: 'bergmann_klaus',
    zone: 'frostmark', level: 32, category: 'elite',
    summary: 'Ein Eismoloch hat den Stollen verschlossen. Klaus will seine Brüder zurück.',
    objectives: [
      { type: 'kill', target: 'eismoloch', count: 1, label: 'Eismoloch getötet' },
      { type: 'collect', target: 'eiskern', count: 1, label: 'Eiskern geborgen' }
    ],
    rewards: { xp: 8800, gold: 900, item: 'obsidianArmor' },
    elite: true,
    dialog: {
      start: 'Der Stollen ist zwei Meter höher, wenn du zurückkommst. Oder du bist tot.',
      progress: 'Ich habe bereits geschaufelt. Bin kein Held. Bin Handwerker.',
      complete: 'Danke. Das … ich schulde dir was. Werde dir ein Eisen beschlagen. Irgendwann.'
    },
    waypoints: [{ x: -120, z: -200 }]
  },
  fm_god: {
    id: 'fm_god', title: 'Ymir erwacht', giver: 'priesterin_hilda',
    zone: 'frostmark', level: 40, category: 'epic',
    summary: 'Der Schlafende regt sich. Hilda betet für Zeit; du sollst sie besorgen.',
    objectives: [{ type: 'kill', target: 'frostgott', count: 1, label: 'Ymir zurück in Schlaf versetzt' }],
    rewards: { xp: 22000, gold: 4200, item: 'ymirsAxt' },
    requires: ['fm_moloch'],
    elite: true, raid: false,
    dialog: {
      start: 'Ich sage nicht, dass du ihn töten sollst. Ich sage, dass ihn niemand aufhalten kann.',
      progress: 'Die Glocken läuten. Das ist kein Grund zur Freude.',
      complete: 'Dann schläft er wieder. Wache. Wir halten Wache.'
    },
    waypoints: [{ x: -160, z: -280 }]
  },

  /* =========================================================
     Sonnenwüste
     ========================================================= */
  sw_water: {
    id: 'sw_water', title: 'Wasser für Sandhafen', giver: 'nomadenfrau_zara',
    zone: 'sonnenwueste', level: 42, category: 'story',
    summary: 'Zara hat drei Wüstensäcke. Sie braucht zehn. Die Skorpione bewachen die Quelle.',
    objectives: [
      { type: 'collect', target: 'waterSac', count: 3, label: 'Wüstensäcke besorgt' },
      { type: 'kill', target: 'skorpion', count: 6, label: 'Skorpione vertrieben' }
    ],
    rewards: { xp: 6000, gold: 700 },
    dialog: {
      start: 'Wasser ist Wahrheit. Wenn du keine hast, merkst du das schnell.',
      progress: 'Sandhafen wartet.',
      complete: 'Nimm etwas ab. Ich habe nie gehört, dass jemand so etwas ablehnt.'
    }
  },
  sw_king: {
    id: 'sw_king', title: 'Der König, der nicht starb', giver: 'jaeger_saadi',
    zone: 'sonnenwueste', level: 57, category: 'epic',
    summary: 'Sarrash sitzt noch auf seinem Thron. Saadi will das Grabmal friedlich sehen.',
    objectives: [{ type: 'kill', target: 'sonnenkoenig', count: 1, label: 'Sarrash befreit' }],
    rewards: { xp: 30000, gold: 8000, item: 'sarrashsZepter' },
    elite: true,
    dialog: {
      start: 'Er regiert einen Sandkasten. Er hat es verdient, daraus zu gehen.',
      progress: 'Die Sonne steht noch hoch.',
      complete: 'Der Sand ist zum ersten Mal seit dreitausend Jahren ruhig.'
    },
    waypoints: [{ x: 170, z: 260 }]
  },

  /* =========================================================
     Glutkessel
     ========================================================= */
  gk_dragon: {
    id: 'gk_dragon', title: 'Die Aschekönigin', giver: 'drachenjaeger_kurna',
    zone: 'glutkessel', level: 80, category: 'raid',
    summary: 'Vermithra hat die Welt dreimal verbrannt. Kurna will es beim dritten Mal belassen.',
    objectives: [{ type: 'kill', target: 'aschewyrm', count: 1, label: 'Vermithra bezwungen' }],
    rewards: { xp: 220000, gold: 60000, item: 'aschenkrone' },
    elite: true,
    raid: true, raidSize: 10,
    dialog: {
      start: 'Zehn. Zehn, die nicht fliehen. Mehr braucht es nicht.',
      progress: 'Der Himmel ist rot. Das ist sie.',
      complete: 'Ich habe es geschafft. Ich habe sie endlich geschafft.'
    },
    waypoints: [{ x: 380, z: 300 }]
  },

  /* =========================================================
     Handwerks- und Wiederholungsquests
     ========================================================= */
  craft_smith_1: {
    id: 'craft_smith_1', title: 'Die erste Klinge', giver: 'schmied_halvar',
    zone: 'ashenmoor', level: 5, category: 'profession',
    summary: 'Halvar will sehen, ob du ein Schmied bist oder nur ein Kunde. Schmiede zwei Kupferklingen.',
    objectives: [{ type: 'craft', target: 'kupferklinge', count: 2, label: 'Kupferklingen geschmiedet' }],
    rewards: { xp: 400, gold: 60, professionXp: { schmiedekunst: 150 } },
    repeatable: false,
    requiresProfession: { schmiedekunst: 1 },
    dialog: {
      start: 'Zwei Klingen. Wenn sie brechen, brechen wir das Gespräch ab.',
      progress: 'Der Hammer liegt dort.',
      complete: 'Sie halten. Du hast Hände für das hier.'
    }
  },
  craft_alch_1: {
    id: 'craft_alch_1', title: 'Der erste Sud', giver: 'berufsmeister_berta',
    zone: 'ashenmoor', level: 2, category: 'profession',
    summary: 'Berta braucht drei einfache Heiltränke. Ohne Explosion, bitte.',
    objectives: [{ type: 'craft', target: 'healingPotion', count: 3, label: 'Heiltränke gebraut' }],
    rewards: { xp: 200, gold: 30, professionXp: { alchemie: 120 } },
    requiresProfession: { alchemie: 1 },
    dialog: {
      start: 'Drei Tränke. Das Kesselchen ist klein, das Feuer groß. Achte auf beides.',
      progress: 'Riecht gut. Riecht zu gut. Zu wenig Feuer.',
      complete: 'Sehr schön. Den hier behalte ich. Als Beweis.'
    }
  }
};

/** Questketten: Reihenfolge der Hauptgeschichte. */
export const STORY_CHAIN = ['q1', 'q2', 'q3'];
export const MAIN_CHAINS = {
  ashenfall: ['q1', 'q2', 'q3'],
  dunkelgrund: ['dg_spiders', 'dg_hexes', 'dg_treant'],
  frostmark: ['fm_wolves', 'fm_moloch', 'fm_god'],
  sonnenwueste: ['sw_water', 'sw_king'],
  glutkessel: ['gk_dragon']
};

/* =========================================================
   Hilfsfunktionen
   ========================================================= */

export function quest(id) {
  return QUESTS[id] || null;
}

export function questsOfZone(zoneId) {
  return Object.values(QUESTS).filter(q => q.zone === zoneId);
}

export function questsOfGiver(npcId) {
  return Object.values(QUESTS).filter(q => q.giver === npcId);
}

/** Kann der Spieler die Quest annehmen? (nur Anzeigelogik) */
export function isAvailable(q, state) {
  if (!q) return false;
  if (state.done && state.done.includes(q.id)) {
    return !!q.repeatable;
  }
  if (q.requires && q.requires.some(r => !(state.done || []).includes(r))) return false;
  if (q.level && state.level < q.level) return false;
  if (q.requiresProfession) {
    for (const [prof, rank] of Object.entries(q.requiresProfession)) {
      if ((state.professions?.[prof]?.rank || 0) < rank) return false;
    }
  }
  return true;
}

/** Queststatus für das Questlog. */
export function questStatus(q, state) {
  if (!state || !state.active) return 'available';
  const active = state.active[q.id];
  if (active) {
    const done = active.objectives ? active.objectives.every(o => o.count >= o.need) : false;
    return done ? 'complete' : 'active';
  }
  if ((state.done || []).includes(q.id)) return 'done';
  return isAvailable(q, state) ? 'available' : 'locked';
}

/** Fortschrittstext einer Questzeile. */
export function objectiveText(obj) {
  const def = OBJECTIVE_TYPES[obj.type] || OBJECTIVE_TYPES.kill;
  return `${def.verb} ${obj.label || obj.target} (${obj.count || 0}/${obj.count})`;
}

/** Sortiert Quests für die Anzeige: aktiv, abschließbar, verfügbar, gesperrt. */
export function sortForLog(list, state) {
  const order = { complete: 0, active: 1, available: 2, locked: 3, done: 4 };
  return [...list].sort((a, b) => {
    const sa = order[questStatus(a, state)] ?? 5;
    const sb = order[questStatus(b, state)] ?? 5;
    if (sa !== sb) return sa - sb;
    return (a.level || 0) - (b.level || 0);
  });
}

/** Belohnungstext für Tooltips. */
export function rewardText(q) {
  const parts = [];
  if (q.rewards?.xp) parts.push(`${q.rewards.xp} EP`);
  if (q.rewards?.gold) parts.push(`${q.rewards.gold} Gold`);
  if (q.rewards?.item) parts.push(`1× ${q.rewards.item}`);
  return parts.join(' · ');
}
