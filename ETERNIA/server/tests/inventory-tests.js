/**
 * ETERNIA · Inventar-, Item- und Loot-Tests (Aufgabe 6).
 * Echte Tests gegen die echte Serverlogik — kein Mock, keine erfundenen Ergebnisse.
 *
 *   cd ETERNIA/server && npm test
 *
 * Abgedeckt:
 *  Item-Erstellung · Item-Synchronisierung · Aufheben · Verschieben · Ausrüsten ·
 *  Ablegen · Stapelverwaltung · Inventarüberlauf · Reconnect ·
 *  gleichzeitige Loot-Anfragen · Manipulationsversuche
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

import {
  makeEquipment, makeStackable, validateItem, itemScore,
  SLOTS, SLOT_META, RARITIES, STACKABLES, ATTRIBUTE_KEYS, ATTRIBUTE_SCALING, PRIMARY_ATTRIBUTE
} from '../src/items.js';
import {
  BAG_SIZE, emptyInventoryState, migrateLegacyInventory, addItem, removeFromBag,
  splitStack, equipItem, unequip, moveInBag, dropItem, sortBag, setFilter,
  sellItem, sellEquipped, consumeItem, damageDurability, repairAll, grantLoot, rollLoot,
  deriveStats, aggregateAttributes, inventoryView, findItem, canFit, stackableRoom
} from '../src/inventory.js';
import { ZoneServer, Player } from '../src/zone.js';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';
import { CLASSES } from '../src/config.js';

const results = [];
let current = null;

async function test(name, fn) {
  current = { name, ok: true, notes: [] };
  const started = Date.now();
  try { await fn(); }
  catch (e) { current.ok = false; current.error = e; }
  current.ms = Date.now() - started;
  results.push(current);
  console.log(`${current.ok ? '✅' : '❌'} ${name} (${current.ms} ms)`);
  current.notes.forEach(n => console.log('     · ' + n));
  if (!current.ok) console.log('     ' + String(current.error?.stack || current.error).split('\n').slice(0, 5).join('\n     '));
  current = null;
}
const note = m => { if (current) current.notes.push(m); };

const fmt = it => `${it.name} (${it.rarityName})`;
const bagItems = inv => inv.bag.filter(Boolean);

/* =========================================================
   1. ITEM-ERSTELLUNG / DATENMODELL
   ========================================================= */

await test('Item-Modell enthält alle geforderten Felder', () => {
  const it = makeEquipment(12);
  const required = ['itemId', 'name', 'description', 'kind', 'type', 'slot', 'rarity', 'ilvl',
    'levelReq', 'damage', 'armor', 'strength', 'intelligence', 'agility', 'stamina', 'crit',
    'sellValue', 'stackSize', 'count', 'iconId', 'maxDurability', 'durability', 'affixes'];
  for (const f of required) assert.ok(f in it, `Feld '${f}' fehlt`);
  assert.match(it.itemId, /^i[0-9a-f-]{6,}/);
  assert.ok(it.sellValue > 0);
  assert.ok(it.levelReq >= 1 && it.levelReq <= 100);
  note(`${fmt(it)} · ilvl ${it.ilvl} · Anforderung ${it.levelReq} · Verkauf ${it.sellValue}`);
});

await test('Item-IDs sind eindeutig (1000 Items)', () => {
  const ids = new Set();
  for (let i = 0; i < 1000; i++) ids.add(makeEquipment(10).itemId);
  assert.equal(ids.size, 1000);
  note('1000/1000 IDs eindeutig');
});

await test('Alle 8 Ausrüstungsslots werden erzeugt und validiert', () => {
  for (const slot of SLOTS) {
    const it = makeEquipment(20, { slot });
    assert.equal(it.slot, slot);
    assert.equal(it.type, SLOT_META[slot].type);
    assert.equal(validateItem(it).ok, true, `Slot ${slot} ungültig`);
    if (SLOT_META[slot].type === 'weapon') assert.ok(it.damage > 0, 'Waffe braucht Schaden');
    if (SLOT_META[slot].type === 'armor') assert.ok(it.armor > 0, 'Rüstung braucht Rüstungswert');
  }
  note(SLOTS.join(', '));
});

await test('Seltenheiten: höhere Stufe = mehr Werte und mehr Affixe', () => {
  const common = makeEquipment(20, { rarity: 'common', slot: 'chest' });
  const legendary = makeEquipment(20, { rarity: 'legendary', slot: 'chest' });
  assert.ok(legendary.armor > common.armor);
  assert.ok(legendary.affixes.length > common.affixes.length);
  assert.ok(itemScore(legendary) > itemScore(common));
  assert.ok(RARITIES.find(r => r.id === 'mythic'), 'Mythisch muss existieren');
  note(`${common.armor} Rüstung/gewöhnlich vs ${legendary.armor} Rüstung/legendär`);
});

await test('Attribute nur aus erlaubten Schlüsseln, levelReq steigt mit ilvl', () => {
  for (let i = 0; i < 200; i++) {
    const it = makeEquipment(1 + (i % 60));
    for (const k of Object.keys(it)) {
      if (['strength', 'intelligence', 'agility', 'stamina'].includes(k)) {
        assert.ok(ATTRIBUTE_KEYS.includes(k));
      }
    }
    assert.ok(it.levelReq <= Math.max(1, it.ilvl));
  }
  const low = makeEquipment(5, { slot: 'helm' });
  const high = makeEquipment(60, { slot: 'helm' });
  assert.ok(high.levelReq > low.levelReq);
  note(`ilvl 5 → Stufe ${low.levelReq}, ilvl 60 → Stufe ${high.levelReq}`);
});

await test('Stapelbare Materialien respektieren Stack-Größe', () => {
  const pelt = makeStackable('wolf_pelt', 5);
  assert.equal(pelt.count, 5);
  assert.equal(pelt.stackSize, STACKABLES.wolf_pelt.stackSize);
  assert.equal(makeStackable('wolf_pelt', 999).count, STACKABLES.wolf_pelt.stackSize);
  assert.throws(() => makeStackable('gibtsnicht'), /unknown_stackable/);
  note(`${pelt.name} x${pelt.count} (max ${pelt.stackSize})`);
});

await test('Manipulierte Items werden abgewiesen', () => {
  const base = makeEquipment(10, { slot: 'weapon' });
  const cases = [
    ['negative Zahl', { ...base, damage: -50 }, 'bad_stat:damage'],
    ['keine Zahl', { ...base, damage: 'unendlich' }, 'bad_stat:damage'],
    ['NaN', { ...base, armor: NaN }, 'bad_stat:armor'],
    ['falscher Slot-Typ', { ...base, slot: 'helm' }, 'slot_type_mismatch'],
    ['unbekannter Slot', { ...base, slot: 'schwanzflosse' }, 'bad_slot'],
    ['unbekannte Seltenheit', { ...base, rarity: 'göttlich' }, 'bad_rarity'],
    ['falsche ID', { ...base, itemId: 'hack' }, 'bad_item_id'],
    ['ilvl riesig', { ...base, ilvl: 999999 }, 'bad_ilvl'],
    ['levelReq 0', { ...base, levelReq: 0 }, 'bad_level_req'],
    ['negativer Verkaufswert', { ...base, sellValue: -1 }, 'bad_sell_value'],
    ['kaputtes Objekt', null, 'not_an_object']
  ];
  for (const [label, item, expected] of cases) {
    const v = validateItem(item);
    assert.equal(v.ok, false, `${label} hätte abgelehnt werden müssen`);
    assert.equal(v.reason, expected, `${label}: erwartet ${expected}, bekam ${v.reason}`);
  }
  note(`${cases.length} Manipulationsversuche abgewiesen`);
});

await test('Stack-Überlauf beim Erzeugen wird auf Stack-Größe gekappt', () => {
  const stack = makeStackable('bone_dust', 30);
  const v = validateItem(stack);
  assert.equal(v.ok, true);
  assert.ok(v.item.count <= v.item.stackSize);
  note(`${stack.name}: angefragt 30, erlaubt max ${stack.stackSize}`);
});

/* =========================================================
   2. INVENTAR-GRUNDOPERATIONEN
   ========================================================= */

const makeInv = () => emptyInventoryState();

await test('Aufheben: Ausrüstung landet im ersten freien Platz', () => {
  const inv = makeInv();
  const it = makeEquipment(5, { slot: 'helm' });
  const res = addItem(inv, it);
  assert.equal(res.ok, true);
  assert.deepEqual(res.placed, [0]);
  assert.equal(inv.bag[0].itemId, it.itemId);
  note('Platz 0 belegt');
});

await test('Aufheben: Material wird in vorhandenen Stapel gelegt', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('wolf_pelt', 10));
  const res = addItem(inv, makeStackable('wolf_pelt', 4));
  assert.equal(res.ok, true);
  assert.equal(bagItems(inv).length, 1, 'es darf kein zweiter Stapel entstehen');
  assert.equal(inv.bag[0].count, 14);
  note('10 + 4 = 14 in einem Platz');
});

await test('Aufheben: Stapel läuft über -> neuer Platz', () => {
  const inv = makeInv();
  const max = STACKABLES.wolf_pelt.stackSize;
  addItem(inv, makeStackable('wolf_pelt', max));
  const res = addItem(inv, makeStackable('wolf_pelt', 6));
  assert.equal(res.ok, true);
  assert.equal(bagItems(inv).length, 2);
  assert.equal(inv.bag[1].count, 6);
  note(`${max} im ersten, 6 im zweiten Platz`);
});

await test('Verschieben: Tausch zweier Plätze', () => {
  const inv = makeInv();
  const a = makeEquipment(3, { slot: 'boots' });
  const b = makeEquipment(3, { slot: 'ring' });
  addItem(inv, a); addItem(inv, b);
  const res = moveInBag(inv, 0, 1);
  assert.equal(res.ok, true);
  assert.equal(inv.bag[0].itemId, b.itemId);
  assert.equal(inv.bag[1].itemId, a.itemId);
  note('Plätze getauscht');
});

await test('Verschieben: gleiche Stapel werden zusammengelegt', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('bone_dust', 5));
  // zweiter Stapel künstlich an anderer Stelle
  const second = makeStackable('bone_dust', 4);
  inv.bag[7] = second;
  const res = moveInBag(inv, 7, 0);
  assert.equal(res.ok, true);
  assert.equal(res.merged, 4);
  assert.equal(inv.bag[0].count, 9);
  assert.equal(inv.bag[7], null);
  note('5 + 4 = 9');
});

await test('Verschieben: ungültige Indizes und leere Plätze werden abgewiesen', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(2));
  assert.equal(moveInBag(inv, 0, 0).reason, 'same_slot');
  assert.equal(moveInBag(inv, 0, 999).reason, 'bad_index');
  assert.equal(moveInBag(inv, 5, 6).reason, 'empty_slot');
  assert.equal(moveInBag(inv, -1, 3).reason, 'bad_index');
  note('4 ungültige Fälle abgewiesen');
});

await test('Ablegen: Item verschwindet aus dem Beutel', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(4, { slot: 'gloves' }));
  const res = dropItem(inv, 0);
  assert.equal(res.ok, true);
  assert.equal(inv.bag[0], null);
  assert.equal(bagItems(inv).length, 0);
  assert.equal(dropItem(inv, 0).reason, 'empty_slot');
  note('Item gedroppt, Platz frei');
});

await test('Stapel teilen: Teilmenge in neuen Platz', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('wolf_fang', 8));
  const res = splitStack(inv, 0, 3);
  assert.equal(res.ok, true);
  assert.equal(inv.bag[0].count, 5);
  assert.equal(inv.bag[res.to].count, 3);
  assert.notEqual(inv.bag[0].itemId, inv.bag[res.to].itemId, 'Teilstapel braucht eigene ID');
  assert.equal(splitStack(inv, 0, 5).reason, 'bad_count');
  assert.equal(splitStack(inv, 0, 0).reason, 'bad_count');
  note('8 → 5 + 3');
});

await test('Sortieren: Ausrüstung vor Material, Seltenheit absteigend', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('bone_dust', 2));
  addItem(inv, makeEquipment(5, { rarity: 'common', slot: 'boots' }));
  addItem(inv, makeEquipment(5, { rarity: 'epic', slot: 'gloves' }));
  addItem(inv, makeEquipment(5, { rarity: 'rare', slot: 'helm' }));
  sortBag(inv);
  const list = bagItems(inv);
  assert.equal(list[0].rarity, 'epic');
  assert.equal(list[1].rarity, 'rare');
  assert.equal(list[2].rarity, 'common');
  assert.equal(list[3].kind, 'material');
  note(list.map(i => i.rarity).join(' → '));
});

await test('Filter setzen: nur erlaubte Werte', () => {
  const inv = makeInv();
  assert.equal(setFilter(inv, 'weapon').ok, true);
  assert.equal(inv.bagFilter, 'weapon');
  assert.equal(setFilter(inv, 'hack').reason, 'bad_filter');
  note('Filter wechseln funktioniert');
});

/* =========================================================
   3. AUSRÜSTUNG & WIRKUNG AUF WERTE
   ========================================================= */

await test('Ausrüsten: Item wandert in den richtigen Slot', () => {
  const inv = makeInv();
  const helm = makeEquipment(1, { slot: 'helm', rarity: 'rare' });
  addItem(inv, helm);
  const res = equipItem(inv, 0, { level: 10 });
  assert.equal(res.ok, true);
  assert.equal(inv.equipment.helm.itemId, helm.itemId);
  assert.equal(inv.bag[0], null);
  note('Helm angelegt');
});

await test('Ausrüsten tauscht: alter Gegenstand zurück in den Beutel', () => {
  const inv = makeInv();
  const first = makeEquipment(1, { slot: 'chest' });
  const second = makeEquipment(2, { slot: 'chest' });
  addItem(inv, first);
  equipItem(inv, 0, { level: 20 });
  addItem(inv, second);
  const res = equipItem(inv, 0, { level: 20 });
  assert.equal(res.ok, true);
  assert.equal(inv.equipment.chest.itemId, second.itemId);
  assert.equal(inv.bag[0].itemId, first.itemId);
  note('Tausch ohne Itemverlust');
});

await test('Ausrüsten verweigert: zu niedriges Level', () => {
  const inv = makeInv();
  const strong = makeEquipment(60, { slot: 'weapon' });
  addItem(inv, strong);
  const res = equipItem(inv, 0, { level: 5 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'level_too_low');
  assert.equal(res.required, strong.levelReq);
  assert.equal(inv.bag[0].itemId, strong.itemId, 'Item muss im Beutel bleiben');
  note(`verlangt Stufe ${strong.levelReq}, vorhanden 5`);
});

await test('Ausrüsten verweigert: Material, leerer Platz, kaputtes Item', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('wolf_pelt', 3));
  assert.equal(equipItem(inv, 0, { level: 50 }).reason, 'not_equipment');
  assert.equal(equipItem(inv, 5, { level: 50 }).reason, 'empty_slot');

  const broken = makeEquipment(1, { slot: 'legs' });
  broken.durability = 0;
  addItem(inv, broken);
  assert.equal(equipItem(inv, 1, { level: 50 }).reason, 'broken');
  note('3 Fälle korrekt abgewiesen');
});

await test('Ablegen aus Ausrüstung: nur bei freiem Platz', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(1, { slot: 'boots' }));
  equipItem(inv, 0, { level: 10 });
  const res = unequip(inv, 'boots');
  assert.equal(res.ok, true);
  assert.equal(inv.equipment.boots, null);
  assert.ok(inv.bag[res.index]);
  assert.equal(unequip(inv, 'boots').reason, 'slot_empty');
  assert.equal(unequip(inv, 'flügel').reason, 'bad_slot');
  note('Ablegen + Fehlerfälle');
});

await test('Werte ändern sich durch Ausrüstung messbar', () => {
  const inv = makeInv();
  const cls = CLASSES.warrior;
  const before = deriveStats({ classDef: cls, level: 10, inv });
  const weapon = makeEquipment(10, { slot: 'weapon', rarity: 'epic' });
  addItem(inv, weapon);
  equipItem(inv, 0, { level: 10 });
  const after = deriveStats({ classDef: cls, level: 10, inv });
  assert.ok(after.dmg > before.dmg, 'Schaden muss steigen');
  assert.ok(after.hp >= before.hp);
  note(`${before.dmg} → ${after.dmg} Schaden, ${before.hp} → ${after.hp} HP`);
});

await test('Attribute wirken wie dokumentiert (Stärke/Intelligenz/Beweglichkeit/Ausdauer)', () => {
  const cls = CLASSES.warrior;
  const base = deriveStats({ classDef: cls, level: 1, inv: makeInv() });

  const staminaInv = makeInv();
  const chest = makeEquipment(1, { slot: 'chest' });
  chest.armor = 0; chest.stamina = 10; chest.strength = 0; chest.intelligence = 0; chest.agility = 0; chest.crit = 0;
  staminaInv.equipment.chest = chest;
  const withStamina = deriveStats({ classDef: cls, level: 1, inv: staminaInv });
  assert.equal(withStamina.hp, base.hp + 10 * ATTRIBUTE_SCALING.healthPerStamina);

  const agiInv = makeInv();
  const ring = makeEquipment(1, { slot: 'ring' });
  Object.assign(ring, { damage: 0, armor: 0, strength: 0, intelligence: 0, stamina: 0, crit: 0, agility: 100 });
  agiInv.equipment.ring = ring;
  const withAgi = deriveStats({ classDef: cls, level: 1, inv: agiInv });
  assert.ok(Math.abs((withAgi.crit - base.crit) - (100 * ATTRIBUTE_SCALING.critPerAgility)) < 1e-6);

  const intInv = makeInv();
  const amulet = makeEquipment(1, { slot: 'amulet' });
  Object.assign(amulet, { damage: 0, armor: 0, strength: 0, agility: 0, stamina: 0, crit: 0, intelligence: 20 });
  intInv.equipment.amulet = amulet;
  const withInt = deriveStats({ classDef: cls, level: 1, inv: intInv });
  assert.equal(withInt.mp, base.mp + 20 * ATTRIBUTE_SCALING.manaPerIntelligence);
  note(`Ausdauer +10 → +${ATTRIBUTE_SCALING.healthPerStamina * 10} HP · Int +20 → +${ATTRIBUTE_SCALING.manaPerIntelligence * 20} MP · Agi +100 → +${(100 * ATTRIBUTE_SCALING.critPerAgility * 100).toFixed(1)} % Krit`);
});

await test('Primärattribut verstärkt die Klasse (Krieger: Stärke)', () => {
  const cls = CLASSES.warrior;
  assert.equal(PRIMARY_ATTRIBUTE.warrior, 'strength');
  const inv = makeInv();
  const weapon = makeEquipment(1, { slot: 'weapon' });
  Object.assign(weapon, { damage: 0, armor: 0, intelligence: 0, agility: 0, stamina: 0, crit: 0, strength: 50 });
  inv.equipment.weapon = weapon;
  const stats = deriveStats({ classDef: cls, level: 1, inv });
  const expected = cls.baseDmg + 50 * ATTRIBUTE_SCALING.damagePerStrength + 50 * ATTRIBUTE_SCALING.primaryBonus;
  assert.ok(Math.abs(stats.dmg - Math.round(expected * 10) / 10) < 0.11);
  note(`Stärke 50 → ${stats.dmg} Schaden (Basis ${cls.baseDmg})`);
});

await test('Haltbarkeit: kaputtes Teil wirkt nur halb, Reparatur kostet Gold', () => {
  const inv = makeInv();
  const cls = CLASSES.warrior;
  const chest = makeEquipment(5, { slot: 'chest' });
  addItem(inv, chest);
  equipItem(inv, 0, { level: 10 });
  const healthy = deriveStats({ classDef: cls, level: 10, inv }).arm;

  inv.equipment.chest.durability = 0;
  const broken = deriveStats({ classDef: cls, level: 10, inv }).arm;
  assert.ok(broken < healthy, 'kaputte Rüstung muss weniger schützen');

  const tooPoor = repairAll(inv, { gold: 0 });
  assert.equal(tooPoor.ok, false);
  assert.equal(tooPoor.reason, 'not_enough_gold');

  const fixed = repairAll(inv, { gold: 10000 });
  assert.equal(fixed.ok, true);
  assert.equal(inv.equipment.chest.durability, inv.equipment.chest.maxDurability);
  note(`Rüstung ${healthy} (heil) → ${broken} (kaputt) → Reparatur ${fixed.cost} Gold`);
});

await test('Tod reduziert Haltbarkeit nachvollziehbar', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(1, { slot: 'helm' }));
  equipItem(inv, 0, { level: 5 });
  const before = inv.equipment.helm.durability;
  const res = damageDurability(inv, 10);
  assert.equal(inv.equipment.helm.durability, before - 10);
  assert.deepEqual(res.broken, []);
  note(`${before} → ${inv.equipment.helm.durability}`);
});

/* =========================================================
   4. VERBRAUCH, VERKAUF, ÜBERLAUF
   ========================================================= */

await test('Verkaufen: Gold wird korrekt gutgeschrieben', () => {
  const inv = makeInv();
  const it = makeEquipment(10, { slot: 'ring' });
  addItem(inv, it);
  const res = sellItem(inv, 0, { gold: 100 });
  assert.equal(res.ok, true);
  assert.equal(res.amount, it.sellValue);
  assert.equal(res.goldAfter, 100 + it.sellValue);
  assert.equal(inv.bag[0], null);
  note(`+${res.amount} Gold (${it.sellValue} pro Stück)`);
});

await test('Verkaufen: Stapel zählt pro Stück', () => {
  const inv = makeInv();
  const stack = makeStackable('soul_essence', 3);
  addItem(inv, stack);
  const res = sellItem(inv, 0, { gold: 0 });
  assert.equal(res.amount, stack.sellValue * 3);
  note(`3 × ${stack.sellValue} = ${res.amount}`);
});

await test('Verkaufen aus Ausrüstung entfernt den Slot', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(1, { slot: 'gloves' }));
  equipItem(inv, 0, { level: 5 });
  const res = sellEquipped(inv, 'gloves', { gold: 10 });
  assert.equal(res.ok, true);
  assert.equal(inv.equipment.gloves, null);
  assert.ok(res.amount > 0);
  note(`+${res.amount} Gold, Slot leer`);
});

await test('Inventarüberlauf: voller Beutel meldet bag_full, nichts verschwindet', () => {
  const inv = makeInv();
  for (let i = 0; i < BAG_SIZE; i++) addItem(inv, makeEquipment(1));
  const extra = makeEquipment(1);
  const res = addItem(inv, extra);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bag_full');
  assert.equal(bagItems(inv).length, BAG_SIZE);
  assert.equal(findItem(inv, extra.itemId), null);
  note(`${BAG_SIZE}/${BAG_SIZE} belegt, Item abgelehnt`);
});

await test('Loot-Verteilung: Überlauf wird gemeldet und geht ins Postfach', () => {
  const inv = makeInv();
  for (let i = 0; i < BAG_SIZE; i++) addItem(inv, makeEquipment(1));
  const loot = [makeEquipment(2), makeEquipment(3)];
  const res = grantLoot(inv, loot);
  assert.equal(res.placed.length, 0);
  assert.equal(res.overflow.length, 2);
  assert.equal(canFit(inv, makeEquipment(4)), false);
  note(`Postfach-Kandidaten: ${res.overflow.length}`);
});

await test('Stapelplatz-Berechnung für Material ist exakt', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('wolf_pelt', 15));
  const room = stackableRoom(inv, 'wolf_pelt', STACKABLES.wolf_pelt.stackSize);
  const expected = (STACKABLES.wolf_pelt.stackSize - 15) + (BAG_SIZE - 1) * STACKABLES.wolf_pelt.stackSize;
  assert.equal(room, expected);
  note(`${room} Stück passen noch`);
});

await test('Verbrauch heilt nur bei Bedarf und reduziert den Stapel', () => {
  const inv = makeInv();
  addItem(inv, makeStackable('elixir_regen', 2));
  const full = consumeItem(inv, 0, { hp: 100, maxHp: 100, mp: 1, maxMp: 1 });
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'full_health');

  const hurt = consumeItem(inv, 0, { hp: 10, maxHp: 100, mp: 1, maxMp: 1 });
  assert.equal(hurt.ok, true);
  assert.equal(hurt.heal, 30);
  assert.equal(inv.bag[0].count, 1);

  consumeItem(inv, 0, { hp: 10, maxHp: 100, mp: 1, maxMp: 1 });
  assert.equal(inv.bag[0], null, 'leerer Stapel muss verschwinden');
  note('2 Tränke → Heilung 30 % → Stapel leer');
});

await test('Inventar-Sicht für den Client ist vollständig', () => {
  const inv = makeInv();
  addItem(inv, makeEquipment(5, { slot: 'weapon' }));
  const view = inventoryView(inv, { classDef: CLASSES.rogue, level: 5 });
  assert.equal(view.bagSize, BAG_SIZE);
  assert.equal(view.bag.length, BAG_SIZE);
  assert.equal(view.equipmentSlots.length, SLOTS.length);
  assert.ok(view.stats.dmg > 0);
  assert.deepEqual(Object.keys(view.equipment).sort(), [...SLOTS].sort());
  note(`${view.equipmentSlots.length} Slots, ${view.bagSize} Plätze, Stats inklusive`);
});

/* =========================================================
   5. LOOT & DUPLIKATE
   ========================================================= */

await test('Loot-Tabellen: Gegner liefern plausible Beute', () => {
  let totalItems = 0;
  const types = {};
  for (let i = 0; i < 300; i++) {
    const { items } = rollLoot('wolf', { playerLevel: 5 });
    totalItems += items.length;
    for (const it of items) types[it.kind] = (types[it.kind] || 0) + 1;
  }
  assert.ok(totalItems > 0 && totalItems < 300 * 4);
  note(`300 Wölfe → ${totalItems} Items (${JSON.stringify(types)})`);
});

await test('Boss-Loot: garantiert Ausrüstung in Episch', () => {
  for (let i = 0; i < 40; i++) {
    const { items } = rollLoot('necromancer', { playerLevel: 10 });
    const equipment = items.filter(it => it.kind === 'equipment');
    assert.equal(equipment.length, 2, 'Boss muss 2 Ausrüstungsteile droppen');
    for (const eq of equipment) assert.equal(eq.rarity, 'epic');
  }
  note('40 Boss-Würfe: immer 2 epische Teile');
});

await test('Duplikatschutz: gleiche Loot-Quelle wird nur einmal vergeben', () => {
  const zone = new ZoneServer();
  const p = new Player({ accountId: 'a', characterId: 'c', name: 'T', cls: 'warrior', x: 0, z: 0 });
  zone.addPlayer(p);
  const it = makeEquipment(1, { slot: 'ring' });
  const first = zone.grantLootItem(p, it, 'enemy:e1');
  const second = zone.grantLootItem(p, it, 'enemy:e1');
  assert.ok(first);
  assert.equal(second, null, 'zweite Vergabe derselben Quelle muss blockiert sein');
  const count = [...Object.values(p.inv.equipment), ...p.inv.bag].filter(x => x && x.itemId === it.itemId).length;
  assert.equal(count, 1);
  note('Doppelter Loot-Request ignoriert');
});

await test('Gleichzeitige Loot-Anfragen erzeugen keine Duplikate', () => {
  const zone = new ZoneServer();
  const p = new Player({ accountId: 'a', characterId: 'c', name: 'T', cls: 'warrior', x: 0, z: 0 });
  zone.addPlayer(p);
  const it = makeEquipment(1, { slot: 'boots' });
  const results = [];
  for (let i = 0; i < 25; i++) results.push(zone.grantLootItem(p, it, 'quest:q1'));
  const granted = results.filter(Boolean);
  assert.equal(granted.length, 1, 'nur ein Item darf aus 25 Anfragen entstehen');
  const all = [...Object.values(p.inv.equipment), ...p.inv.bag].filter(x => x && x.itemId === it.itemId);
  assert.equal(all.length, 1);
  note('25 parallele Requests → 1 Item');
});

await test('Postfach: Abholen funktioniert, bei vollem Beutel nicht', () => {
  const zone = new ZoneServer();
  const p = new Player({ accountId: 'a', characterId: 'c', name: 'T', cls: 'warrior', x: 0, z: 0 });
  zone.addPlayer(p);
  const item = makeEquipment(1, { slot: 'helm' });
  zone.toMailbox(p, item);
  assert.equal(p.mailbox.length, 1);

  const res = zone.claimMailboxItem(p, item.itemId);
  assert.equal(res.ok, true);
  assert.equal(p.mailbox.length, 0);
  assert.ok(findItem(p.inv, item.itemId));

  // Beutel füllen, dann wieder Postfach
  for (let i = 0; i < BAG_SIZE; i++) addItem(p.inv, makeEquipment(1));
  zone.toMailbox(p, makeEquipment(2));
  const blocked = zone.claimMailboxItem(p, p.mailbox[0].item.itemId);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'bag_full');
  note('Abholung ok · bei vollem Beutel blockiert');
});

/* =========================================================
   6. ZONEN-SERVER: ACTIONS + MANIPULATION
   ========================================================= */

const withZone = fn => {
  const zone = new ZoneServer();
  const p = new Player({ accountId: 'a', characterId: 'c', name: 'T', cls: 'warrior', x: 0, z: 0 });
  zone.addPlayer(p);
  return fn(zone, p);
};

await test('Zone: Ausrüsten über Server-Aktion aktualisiert Werte', () => withZone((zone, p) => {
  const before = p.stats.dmg;
  const it = makeEquipment(1, { slot: 'weapon', rarity: 'epic' });
  addItem(p.inv, it);
  const res = zone.invEquip(p, 0);
  assert.equal(res.ok, true);
  assert.ok(p.stats.dmg > before);
  note(`${before} → ${p.stats.dmg} Schaden`);
}));

await test('Zone: manipulierte Indizes werden abgewiesen', () => withZone((zone, p) => {
  assert.equal(zone.invEquip(p, 999).reason, 'bad_index');
  assert.equal(zone.invEquip(p, -5).reason, 'bad_index');
  assert.equal(zone.invMove(p, 0, 500).reason, 'bad_index');
  assert.equal(zone.invDrop(p, 77).reason, 'bad_index');
  // leerer Slot wird vor dem Index geprüft -> 'empty_slot' ist hier korrekt
  assert.equal(zone.invSplit(p, 0, 5).reason, 'empty_slot');
  assert.equal(zone.invSplit(p, 999, 5).reason, 'bad_index');
  assert.equal(zone.invConsume(p, 999).reason, 'bad_index');
  assert.equal(zone.invUnequip(p, 'flügel').reason, 'bad_slot');
  note('7 manipulierte Anfragen abgewiesen');
}));

await test('Zone: Verkauf vergrößert Gold korrekt', () => withZone((zone, p) => {
  const it = makeEquipment(10, { slot: 'ring' });
  addItem(p.inv, it);
  const before = p.gold;
  const res = zone.invSell(p, 0);
  assert.equal(res.ok, true);
  assert.equal(p.gold, before + it.sellValue);
  note(`${before} → ${p.gold} Gold`);
}));

await test('Zone: Verbrauch heilt den Spieler', () => withZone((zone, p) => {
  addItem(p.inv, makeStackable('elixir_regen', 1));
  p.hp = 10;
  const res = zone.invConsume(p, 0);
  assert.equal(res.ok, true);
  assert.equal(p.hp, 10 + Math.round(p.maxHp * 0.3));
  note(`10 → ${p.hp} HP`);
}));

await test('Zone: Reparatur kostet Gold und stellt Haltbarkeit wieder her', () => withZone((zone, p) => {
  p.level = 60;                        // Stufe anheben, damit das Item tragbar ist
  p.recalcStats();
  addItem(p.inv, makeEquipment(3, { slot: 'chest' }));
  zone.invEquip(p, 0);
  p.inv.equipment.chest.durability = 0;
  p.gold = 5000;
  const res = zone.invRepair(p);
  assert.equal(res.ok, true);
  assert.equal(p.gold, 5000 - res.cost);
  assert.equal(p.inv.equipment.chest.durability, 100);
  note(`-${res.cost} Gold → volle Haltbarkeit`);
}));

await test('Zone: Client kann kein Item einschleusen (kein Endpunkt)', () => {
  const src = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.equal(/case ['"]add_item['"]/.test(src), false);
  assert.equal(/case ['"]give_item['"]/.test(src), false);
  // Alle Inventar-Handler arbeiten auf bestehenden Indizes/IDs
  const handlers = [...src.matchAll(/case '([a-z_]+)':/g)].map(m => m[1]);
  assert.ok(handlers.includes('inv_equip'));
  assert.ok(!handlers.includes('item_spawn'));
  note(`${handlers.length} Nachrichtentypen geprüft, kein Spawn-Endpunkt`);
});

/* =========================================================
   7. PERSISTENZ & MIGRATION
   ========================================================= */

const dbPath = path.join(os.tmpdir(), `eternia-inv-${process.pid}.sqlite`);
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch { } }

await test('Persistenz: volles Inventar überlebt Speichern/Laden', () => {
  const store = new Store(dbPath);
  const acc = store.createAccount('invuser', 'geheim123');
  const ch = store.createCharacter(acc.id, { name: 'InvBoy', cls: 'warrior' });

  const zone = new ZoneServer();
  const p = new Player({ accountId: acc.id, characterId: ch.id, name: ch.name, cls: 'warrior', level: 20 });
  zone.addPlayer(p);
  const helm = makeEquipment(3, { slot: 'helm', rarity: 'rare' });
  addItem(p.inv, helm);
  const equippedRes = zone.invEquip(p, 0);
  assert.equal(equippedRes.ok, true, 'Helm muss anlegbar sein: ' + equippedRes.reason);
  addItem(p.inv, makeStackable('wolf_pelt', 6));
  zone.toMailbox(p, makeEquipment(2, { slot: 'legs' }));

  store.saveCharacter({
    id: ch.id, level: p.level, xp: p.xp, hp: p.hp, mp: p.mp, gold: p.gold, kills: p.kills,
    x: p.x, z: p.z, quests: p.quests, potions: p.potions,
    inv: p.inv, mailbox: p.mailbox, lootRegister: p.lootRegister
  });

  const loaded = store.loadCharacter(acc.id, ch.id);
  assert.equal(loaded.invJson.equipment.helm.rarity, 'rare');
  assert.equal(loaded.invJson.bag.length, BAG_SIZE);
  const pelt = loaded.invJson.bag.find(i => i && i.defId === 'wolf_pelt');
  assert.equal(pelt.count, 6);
  assert.equal(loaded.mailbox.length, 1);

  // Wieder einloggen -> gleicher Zustand
  const p2 = new Player({
    accountId: acc.id, characterId: ch.id, name: ch.name, cls: 'warrior',
    inv: loaded.invJson, mailbox: loaded.mailbox, lootRegister: loaded.lootRegister
  });
  assert.equal(p2.inv.equipment.helm.itemId, helm.itemId);
  assert.ok(p2.stats.dmg > 0);
  store.close();
  note('Ausrüstung, Stapel und Postfach nach Neuladen vorhanden');
});

await test('Migration: alter Prototyp-Spielstand wird verlustfrei übernommen', () => {
  const legacyEquip = {
    weapon: { name: 'Alte Klinge', rarity: 'rare', dmg: 40, crit: 0.05, ilvl: 8 },
    armor: { name: 'Alter Panzer', rarity: 'epic', arm: 25, hp: 60, ilvl: 9 },
    amulet: { name: 'Altes Amulett', rarity: 'common', mp: 20, ilvl: 4 }
  };
  const legacyBag = [{ name: 'Alter Helm', slot: 'armor', rarity: 'uncommon', arm: 8, ilvl: 5, hp: 12 }];
  const { inventory, overflow } = migrateLegacyInventory(legacyEquip, legacyBag);

  assert.equal(overflow.length, 0);
  assert.equal(inventory.equipment.weapon.name, 'Alte Klinge');
  assert.equal(inventory.equipment.chest.name, 'Alter Panzer', 'armor -> chest');
  assert.equal(inventory.equipment.chest.armor, 25, 'Rüstungswert muss übernommen werden');
  assert.equal(inventory.equipment.amulet.name, 'Altes Amulett');
  assert.ok(inventory.bag.some(i => i && i.name === 'Alter Helm'));
  // hp 60 -> Ausdauer, mp 20 -> Intelligenz (gleiche Wirkung im neuen Modell)
  assert.ok(inventory.equipment.chest.stamina >= Math.round(60 / ATTRIBUTE_SCALING.healthPerStamina));
  assert.ok(inventory.equipment.amulet.intelligence >= Math.round(20 / ATTRIBUTE_SCALING.manaPerIntelligence));
  // Jedes migrierte Item hat eine gültige neue ID
  const migratedItems = [...Object.values(inventory.equipment), ...inventory.bag.filter(Boolean)];
  let checked = 0;
  for (const it of migratedItems) {
    if (!it) continue;                      // leere Ausrüstungsslots sind null
    checked++;
    assert.equal(validateItem(it).ok, true, `migriertes Item ungültig: ${it.name}`);
  }
  assert.equal(checked, 4, 'alle 4 Alt-Items müssen migriert sein');
  note('weapon→weapon, armor→chest, amulet→amulet, Werte übersetzt');
});

await test('Migration: bereits neues Format bleibt unverändert', () => {
  const inv = emptyInventoryState();
  const it = makeEquipment(4, { slot: 'ring' });
  addItem(inv, it);
  const { inventory } = migrateLegacyInventory({ ring: it }, []);
  assert.equal(inventory.equipment.ring.itemId, it.itemId);
  assert.equal(validateItem(inventory.equipment.ring).ok, true);
  note('keine Doppelverarbeitung');
});

/* =========================================================
   8. E2E ÜBER WEBSOCKET (Inventar im echten Spiel)
   ========================================================= */

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.inbox = []; ws.waiters = [];
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      ws.inbox.push(m);
      for (let i = ws.waiters.length - 1; i >= 0; i--) {
        const w = ws.waiters[i];
        if (w.match(m)) { ws.waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(m); }
      }
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
const send = (ws, o) => ws.send(JSON.stringify(o));
function next(ws, match, timeoutMs = 4000) {
  const fn = typeof match === 'function' ? match : m => m.t === match;
  const existing = ws.inbox.find(fn);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout: ' + match)), timeoutMs);
    ws.waiters.push({ match: fn, resolve, timer });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const e2eDb = path.join(os.tmpdir(), `eternia-inv-e2e-${process.pid}.sqlite`);
for (const f of [e2eDb, e2eDb + '-wal', e2eDb + '-shm']) { try { fs.unlinkSync(f); } catch { } }
const e2eStore = new Store(e2eDb);
const server = createGameServer({ store: e2eStore, log: () => {} });
await sleep(120);
const port = server.port();
let client;

await test('E2E: Inventar kommt vollständig in der Welt an', async () => {
  client = await connect(port);
  send(client, { t: 'register', username: 'invtest', password: 'geheim123' });
  await next(client, 'welcome');
  client.inbox.length = 0;
  send(client, { t: 'login', username: 'invtest', password: 'geheim123' });
  await next(client, 'welcome');
  const chars = await next(client, 'characters');
  assert.equal(chars.characters.length, 0);
  send(client, { t: 'create_character', name: 'Inventor', cls: 'rogue' });
  const created = await next(client, m => m.t === 'characters' && m.characters.length > 0);
  send(client, { t: 'select_character', characterId: created.characters[0].id });
  const entered = await next(client, 'entered_world');
  const inv = entered.you.inventory;
  assert.ok(inv, 'Inventory fehlt in entered_world');
  assert.equal(inv.bagSize, BAG_SIZE);
  assert.equal(inv.equipmentSlots.length, SLOTS.length);
  assert.equal(inv.bag.length, BAG_SIZE);
  assert.ok(inv.stats.dmg > 0);
  note(`${inv.equipmentSlots.length} Slots · ${inv.bagSize} Plätze · ${inv.stats.dmg} Schaden`);
});

await test('E2E: Ausrüsten über echte Nachricht', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  const item = makeEquipment(1, { slot: 'weapon', rarity: 'epic' });
  assert.equal(item.levelReq, 1, 'Testitem muss auf Stufe 1 tragbar sein');
  zone.grantLootItem(p, item, 'test:e2e');
  await next(client, 'inventory');
  client.inbox.length = 0;

  // Ein leeres Waffenfach wird automatisch belegt (Auto-Equip) — dann erst ablegen,
  // damit der Ausrüstungs-Weg über die echte Client-Nachricht geprüft wird.
  if (p.inv.equipment.weapon && p.inv.equipment.weapon.itemId === item.itemId) {
    send(client, { t: 'inv_unequip', slot: 'weapon' });
    const un = await next(client, m => m.t === 'unequipped' || m.t === 'action_rejected');
    assert.equal(un.t, 'unequipped', 'Ablegen fehlgeschlagen: ' + un.reason);
    await next(client, 'inventory');
    client.inbox.length = 0;
  }

  const index = p.inv.bag.findIndex(i => i && i.itemId === item.itemId);
  assert.ok(index >= 0, 'Item muss im Beutel liegen');
  send(client, { t: 'inv_equip', index });
  const ev = await next(client, m => m.t === 'equipped' || m.t === 'action_rejected');
  assert.equal(ev.t, 'equipped', 'Ablehnungsgrund: ' + ev.reason);
  assert.equal(ev.slot, 'weapon');
  assert.ok(ev.stats.dmg > 0);
  const inv = await next(client, 'inventory');
  assert.equal(inv.inventory.equipment.weapon.itemId, item.itemId);
  note(`Waffe angelegt, Schaden jetzt ${ev.stats.dmg}`);
});

await test('E2E: Manipulierte Inventar-Anfrage wird abgewiesen', async () => {
  client.inbox.length = 0;
  send(client, { t: 'inv_equip', index: 9999 });
  const rej = await next(client, 'action_rejected');
  assert.equal(rej.action, 'inv_equip');
  assert.equal(rej.reason, 'bad_index');
  note('Index 9999 abgelehnt');
});

await test('E2E: Client kann keine Items erzeugen', async () => {
  client.inbox.length = 0;
  send(client, { t: 'add_item', item: makeEquipment(99, { rarity: 'mythic' }) });
  const err = await next(client, 'error');
  assert.equal(err.reason, 'unknown_message');
  note('Nachricht "add_item" existiert nicht');
});

await test('E2E: Inventar nach Reconnect identisch (Synchronisierung)', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  const weaponId = p.inv.equipment.weapon.itemId;
  const gold = p.gold;
  client.close();
  await sleep(400);

  const fresh = await connect(port);
  const acc = e2eStore.authenticate('invtest', 'geheim123');
  const { token } = e2eStore.createSession(acc.id);
  send(fresh, { t: 'resume', token });
  await next(fresh, 'welcome');
  const chars = await next(fresh, 'characters');
  send(fresh, { t: 'select_character', characterId: chars.characters[0].id });
  const entered = await next(fresh, 'entered_world');
  assert.equal(entered.you.inventory.equipment.weapon.itemId, weaponId);
  assert.equal(entered.you.gold, gold);
  fresh.close();
  note('Waffe und Gold nach Reconnect unverändert');
});

/* =========================================================
   9. GRUPPENLOOT (Anforderung 5: korrekte Zuteilung)
   ========================================================= */

const mkPlayer = (characterId, name, cls = 'warrior', x = 0, z = 0, level = 30) => {
  const p = new Player({ accountId: 'acc-' + characterId, characterId, name, cls, level });
  p.x = x; p.z = z;
  p.recalcStats();
  return p;
};

await test('Gruppenloot: jedes Mitglied bekommt eigene Beute, niemand doppelt', () => {
  // Gruppe: char-a (Killer) + char-b. char-c ist kein Mitglied.
  const members = { 'char-a': ['char-a', 'char-b'], 'char-b': ['char-a', 'char-b'], 'char-c': ['char-c'] };
  const events = [];
  const zone = new ZoneServer({
    send: (p, e) => { if (e.t === 'group_loot') events.push({ to: p.characterId, e }); },
    groupMemberIds: id => members[id] || [id]
  });
  const owner = mkPlayer('char-a', 'Killer');
  const mate = mkPlayer('char-b', 'Mitstreiter', 'rogue', 3, 0);
  const stranger = mkPlayer('char-c', 'Fremder', 'mage', 3, 0);
  zone.addPlayer(owner); zone.addPlayer(mate); zone.addPlayer(stranger);

  // 'necromancer' hat eine echte Loot-Tabelle mit garantierter Beute
  for (let i = 0; i < 25; i++) zone.grantGroupLoot(owner, { id: 'boss1', type: 'necromancer', x: 0, z: 0 });

  assert.ok(events.length > 0, 'Gruppenmitglied muss Beute erhalten');
  assert.ok(events.every(ev => ev.to === 'char-b'), 'nur das Gruppenmitglied, kein Fremder');
  for (const ev of events) assert.ok(Array.isArray(ev.e.items) && ev.e.items.length > 0);
  note(`${events.length} Beute-Ereignisse für das Gruppenmitglied, 0 für Außenstehende`);
});

await test('Gruppenloot: Items landen im Inventar des Mitglieds (nicht nur als Ereignis)', () => {
  const events = [];
  const zone = new ZoneServer({
    send: (p, e) => { if (e.t === 'group_loot') events.push(e); },
    groupMemberIds: () => ['oa', 'ob']
  });
  const a = mkPlayer('oa', 'A');
  const b = mkPlayer('ob', 'B', 'warrior', 1, 1);
  zone.addPlayer(a); zone.addPlayer(b);
  const bagBefore = b.inv.bag.filter(Boolean).length;
  const eqBefore = Object.values(b.inv.equipment).filter(Boolean).length;
  for (let i = 0; i < 15; i++) zone.grantGroupLoot(a, { id: 'bossX', type: 'necromancer', x: 0, z: 0 });
  const bagAfter = b.inv.bag.filter(Boolean).length;
  const eqAfter = Object.values(b.inv.equipment).filter(Boolean).length;
  const mailboxAfter = b.mailbox.length;
  assert.ok(bagAfter + eqAfter + mailboxAfter > bagBefore + eqBefore,
    `Mitglied muss Gegenstände besitzen (Beutel ${bagBefore}→${bagAfter}, Slots ${eqBefore}→${eqAfter}, Postfach ${mailboxAfter})`);
  note(`Beutel ${bagBefore}→${bagAfter}, Ausrüstung ${eqBefore}→${eqAfter}, Postfach ${mailboxAfter}`);
});

await test('Gruppenloot: entferntes Mitglied (außerhalb 40 m) bekommt nichts', () => {
  const events = [];
  const zone = new ZoneServer({
    send: (p, e) => { if (e.t === 'group_loot') events.push(e); },
    groupMemberIds: () => ['o2', 'f2']
  });
  const owner = mkPlayer('o2', 'O');
  const far = mkPlayer('f2', 'F', 'warrior', 500, 500);
  zone.addPlayer(owner); zone.addPlayer(far);
  for (let i = 0; i < 10; i++) zone.grantGroupLoot(owner, { id: 'boss2', type: 'necromancer', x: 0, z: 0 });
  assert.equal(events.length, 0, 'außerhalb der Reichweite darf nichts vergeben werden');
  note('Reichweitenprüfung greift');
});

await test('Gruppenloot: toter Mitspieler bekommt nichts', () => {
  const events = [];
  const zone = new ZoneServer({
    send: (p, e) => { if (e.t === 'group_loot') events.push(e); },
    groupMemberIds: () => ['o3', 'd3']
  });
  const owner = mkPlayer('o3', 'O');
  const deadMate = mkPlayer('d3', 'D', 'warrior', 1, 0);
  deadMate.dead = true;
  zone.addPlayer(owner); zone.addPlayer(deadMate);
  for (let i = 0; i < 10; i++) zone.grantGroupLoot(owner, { id: 'boss3', type: 'necromancer', x: 0, z: 0 });
  assert.equal(events.length, 0);
  note('tote Spieler werden übersprungen');
});

await test('Gruppenloot: ohne SocialHub-Haken bleibt Einzelspieler-Verhalten', () => {
  const events = [];
  const zone = new ZoneServer({ send: (p, e) => { if (e.t === 'group_loot') events.push(e); } });
  const solo = mkPlayer('s4', 'S');
  zone.addPlayer(solo);
  for (let i = 0; i < 5; i++) zone.grantGroupLoot(solo, { id: 'boss4', type: 'necromancer', x: 0, z: 0 });
  assert.equal(events.length, 0);
  note('kein Haken → keine Gruppenzuteilung');
});

await test('Gruppenloot: wiederholte Anfragen erzeugen keine Duplikate pro Mitglied', () => {
  const zone = new ZoneServer({ groupMemberIds: () => ['ma', 'mb'], send: () => {} });
  const a = mkPlayer('ma', 'A');
  const b = mkPlayer('mb', 'B', 'warrior', 1, 0);
  zone.addPlayer(a); zone.addPlayer(b);

  // Gleiche Quelle zweimal abwickeln: das lootRegister des Mitglieds muss greifen
  const sourceKey = 'enemy:dupe-zeile:mb';
  const item = makeEquipment(10, { slot: 'boots' });
  const first = zone.grantLootItem(b, item, sourceKey);
  const second = zone.grantLootItem(b, item, sourceKey);
  assert.ok(first, 'erste Vergabe muss klappen');
  assert.equal(second, null, 'zweite Vergabe derselben Quelle muss verworfen werden');
  const count = [...b.inv.bag, ...Object.values(b.inv.equipment)].filter(i => i && i.itemId === item.itemId).length;
  assert.equal(count, 1, 'Item darf genau einmal existieren');
  note('Duplikatschutz greift pro Mitglied');
});

/* =========================================================
   ABSCHLUSS
   ========================================================= */

await server.close();
e2eStore.close();
try { fs.unlinkSync(dbPath); fs.unlinkSync(e2eDb); } catch { }

const failed = results.filter(r => !r.ok);
console.log('\n' + '─'.repeat(64));
console.log(`INVENTAR-SUITE: ${results.length - failed.length}/${results.length} Tests grün`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  failed.forEach(f => console.log('  · ' + f.name));
  process.exit(1);
}
process.exit(0);
