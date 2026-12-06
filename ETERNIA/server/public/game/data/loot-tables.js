/**
 * ETERNIA · game/data/loot-tables.js
 *
 * Beutetabellen — gespiegelt aus `server/src/items.js` (LOOT_TABLES) und
 * ergänzt um Verlies- und Raidtabellen aus `server/src/dungeons/`.
 *
 * **Der Client würfelt nichts.** Diese Tabellen dienen ausschließlich dazu,
 * Spielern vorab zu zeigen, was ein Gegner fallen lässt (Bestiarium), und
 * Plausibilität zu prüfen („warum fällt von einem Wolf kein Rubin?"). Die
 * tatsächliche Beute entsteht in `server/src/inventory.js#rollLoot`.
 *
 * Deshalb sind hier auch keine Gewichte für Ausrüstung hinterlegt: die Rarität
 * hängt vom Itemlevel und der serverseitigen Gewichtung ab.
 */

/* =========================================================
   Weltgegner (1:1 Server)
   ========================================================= */

export const LOOT_TABLES = {
  wolf: {
    label: 'Moorwolf',
    equipmentChance: 0.18,
    materials: [
      { defId: 'wolf_pelt', chance: 0.65, min: 1, max: 2 },
      { defId: 'wolf_fang', chance: 0.22, min: 1, max: 1 }
    ],
    notes: 'Felle sind der Grund, warum Jäger im Moor stehen.'
  },
  skeleton: {
    label: 'Skelettkrieger',
    equipmentChance: 0.26,
    materials: [{ defId: 'bone_dust', chance: 0.6, min: 1, max: 3 }],
    notes: 'Knochenstaub braucht die Alchemie für Tränke.'
  },
  shaman: {
    label: 'Knochenpriester',
    equipmentChance: 0.4,
    materials: [
      { defId: 'bone_dust', chance: 0.5, min: 1, max: 2 },
      { defId: 'soul_essence', chance: 0.35, min: 1, max: 1 }
    ],
    notes: 'Seelenessenzen sind der Engpass für Verzauberungen.'
  },
  necromancer: {
    label: 'Malakar, der Nekromant',
    equipmentChance: 1.0,
    forcedEquipmentRarity: 'epic',
    equipmentCount: 2,
    materials: [
      { defId: 'soul_essence', chance: 1.0, min: 2, max: 3 },
      { defId: 'bone_dust', chance: 1.0, min: 3, max: 5 }
    ],
    notes: 'Der erste Endboss: garantiert zwei epische Gegenstände.'
  }
};

/* =========================================================
   Verliese (aus server/src/dungeons/definitions.js)
   ========================================================= */

export const DUNGEON_LOOT = {
  katakomben: {
    label: 'Verfluchte Katakomben',
    bossLoot: [
      { slot: 'helm', rarity: 'epic', name: 'Helm der Gebeine' },
      { slot: 'chest', rarity: 'epic', name: 'Rüstung des Ossuariums' },
      { slot: 'weapon', rarity: 'legendary', name: "Mortis' Knochensense" }
    ]
  },
  festung: {
    label: 'Blutrote Festung',
    bossLoot: [
      { slot: 'boots', rarity: 'epic', name: 'Blutstiefel des Marschalls' },
      { slot: 'gloves', rarity: 'epic', name: 'Kriegshandschuhe' },
      { slot: 'weapon', rarity: 'legendary', name: 'Vaskars Blutklinge' }
    ]
  },
  minen: {
    label: 'Tiefe Minen',
    bossLoot: [
      { slot: 'legs', rarity: 'epic', name: 'Schmiedeschurz des Königs' },
      { slot: 'ring', rarity: 'epic', name: 'Schmelzring' },
      { slot: 'weapon', rarity: 'legendary', name: 'Duraks Hammer' }
    ]
  },
  kloster: {
    label: 'Vergessenes Kloster',
    bossLoot: [
      { slot: 'amulet', rarity: 'epic', name: 'Amulett der Stille' },
      { slot: 'helm', rarity: 'epic', name: 'Kapuze der Schattenmönche' },
      { slot: 'weapon', rarity: 'legendary', name: 'Velas Schweigestab' }
    ]
  },
  hoellenschlund: {
    label: 'Höllenschlund',
    bossLoot: [
      { slot: 'chest', rarity: 'legendary', name: 'Brustplatte des Schlunds' },
      { slot: 'ring', rarity: 'legendary', name: 'Siegel des Abgrunds' },
      { slot: 'weapon', rarity: 'mythic', name: "Kael'thars Schlundklinge" }
    ]
  }
};

/* =========================================================
   Raids (aus server/src/dungeons/raids.js)
   ========================================================= */

export const RAID_LOOT = {
  drachenhort: {
    label: 'Drachenhort',
    bossLoot: [
      { slot: 'weapon', rarity: 'legendary', name: 'Drachenzahnklinge' },
      { slot: 'cloak', rarity: 'legendary', name: 'Schuppenumhang' }
    ]
  },
  schattenriss: {
    label: 'Schattenriss',
    bossLoot: [
      { slot: 'amulet', rarity: 'mythic', name: 'Splitter der Leere' },
      { slot: 'helm', rarity: 'legendary', name: 'Krone des Schattenkönigs' }
    ]
  }
};

/* =========================================================
   Hilfe
   ========================================================= */

/** Alle Tabellen in einer Übersicht (für das Bestiarium). */
export function allTables() {
  return [
    ...Object.entries(LOOT_TABLES).map(([id, t]) => ({ kind: 'world', id, ...t })),
    ...Object.entries(DUNGEON_LOOT).map(([id, t]) => ({ kind: 'dungeon', id, ...t })),
    ...Object.entries(RAID_LOOT).map(([id, t]) => ({ kind: 'raid', id, ...t }))
  ];
}

/** Erwartete Materialausbeute pro Kill (Summe chance·Durchschnitt). */
export function expectedMaterials(tableId) {
  const table = LOOT_TABLES[tableId];
  if (!table) return [];
  return (table.materials || []).map(m => ({
    defId: m.defId,
    expected: +(m.chance * ((m.min + m.max) / 2)).toFixed(3)
  }));
}

/** Garantierte Ausrüstungsteile einer Beutetabelle (Bosse, Verliese). */
export function guaranteedEquipment(tableId) {
  const world = LOOT_TABLES[tableId];
  if (world?.forcedEquipmentRarity) {
    return Array.from({ length: world.equipmentCount || 1 }, () => ({
      rarity: world.forcedEquipmentRarity,
      slot: 'random'
    }));
  }
  const dungeon = DUNGEON_LOOT[tableId] || RAID_LOOT[tableId];
  return dungeon?.bossLoot ? dungeon.bossLoot.map(l => ({ rarity: l.rarity, slot: l.slot, name: l.name })) : [];
}

/**
 * Einfache Vorschau für den Werkzeugtip im Bestiarium: „Kann fallen lassen:
 * Moorwolf-Pelz (65 %), Wolfszahn (22 %), Ausrüstung (18 %)".
 */
export function lootPreview(tableId) {
  const table = LOOT_TABLES[tableId];
  if (!table) return 'Keine Beutedaten.';
  const parts = [];
  for (const m of table.materials || []) {
    parts.push(`${m.defId} (${Math.round(m.chance * 100)} %)`);
  }
  if (table.equipmentChance > 0) {
    parts.push(`Ausrüstung (${Math.round(table.equipmentChance * 100)} %)`);
  }
  return parts.join(', ');
}
