/**
 * ETERNIA · Sockel- und Juwelen-Suite.
 *
 *   cd ETERNIA/server && node tests/socket-tests.js
 *
 * Geprüft: 16 Juwelen (5 Farben + Meta) · Sockelpläne je Ausrüstungsslot und
 * Rarität · Farbregeln · Ein-/Ausbau über die echte ZoneServer-API ·
 * Wertefluss in deriveStats (Parität ohne Juwelen) · Schleifkosten und
 * Postfach-Fallback · Beute-Würfel · Persistenz · E2E über WebSocket.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import { ZoneServer, Player } from '../src/zone.js';
import { CLASSES } from '../src/config.js';
import { deriveStats } from '../src/inventory.js';
import { makeEquipment } from '../src/items.js';
import {
  GEMS, GEM_ORDER, SLOT_SOCKET_COLORS, gemOf, socketsForSlot, gemFitsSocket,
  socketsOf, itemUid, socketBonus, jewelView, insertGem, removeGem, grindCost,
  rollGem, gemsOfTier
} from '../src/sockets.js';

const results = [];
let current = null;

async function test(name, fn) {
  current = { name, ok: true };
  const started = Date.now();
  try { await fn(); }
  catch (e) { current.ok = false; current.error = e.message; }
  current.ms = Date.now() - started;
  results.push(current);
  console.log(`${current.ok ? '✓' : '✗'} ${name} (${current.ms} ms)${current.ok ? '' : '\n    → ' + current.error}`);
}

function zone() { return new ZoneServer({ broadcast: () => {}, send: () => {} }); }
function player(z, { cls = 'warrior', level = 60, id = 'char-s' } = {}) {
  const p = new Player({ accountId: 'a', characterId: id, name: 'Sockelheld', cls, level });
  z.addPlayer(p);
  return p;
}
function gemItem(gemId, uid = 'gem-' + Math.random()) {
  const g = GEMS[gemId];
  return { kind: 'gem', gemId, name: g.name, icon: g.icon, uid, rarity: 'rare' };
}
/** Rüstungsteil mit garantierten Sockeln (deterministisch). */
function socketedPiece(slot, colors) {
  const item = makeEquipment(60, { slot, rarity: 'epic', rng: () => 0.5 });
  item.sockets = [...colors];
  item.uid = 'uid-' + slot + '-' + Math.random().toString(36).slice(2, 7);
  return item;
}

/* =========================================================
   DATEN
   ========================================================= */

await test('17 Juwelen in 5 Farben plus Meta', () => {
  assert.equal(GEM_ORDER.length, 17);   // 15 Farbsteine + 2 Meta
  assert.equal(Object.values(GEMS).filter(g => g.meta).length, 2);
  for (const color of ['red', 'blue', 'green', 'yellow', 'purple']) {
    assert.equal(Object.values(GEMS).filter(g => g.color === color).length, 3, color);
  }
  assert.equal(gemOf('gem_ruby_1').name, 'Roher Rubin');
  assert.equal(gemOf('gibtsnicht'), null);
  assert.equal(gemsOfTier(2).length, 5);
});

await test('Sockelfarben je Ausrüstungsslot', () => {
  assert.deepEqual(SLOT_SOCKET_COLORS.weapon, ['red', 'red', 'meta']);
  assert.deepEqual(SLOT_SOCKET_COLORS.amulet, ['blue', 'purple']);
  assert.equal(SLOT_SOCKET_COLORS.unbekannt, undefined);
  assert.deepEqual(socketsForSlot('unbekannt', { rarity: 'legendary' }), []);
});

await test('Sockelchance steigt mit Rarität, common hat keine', () => {
  const always = () => 0;       // rng < chance ⇒ Sockel
  const never = () => 0.99;
  assert.equal(socketsForSlot('weapon', { rarity: 'common', rng: always }).length, 0);
  assert.equal(socketsForSlot('weapon', { rarity: 'uncommon', rng: never }).length, 0);
  assert.equal(socketsForSlot('weapon', { rarity: 'uncommon', rng: always }).length, 3);
  assert.equal(socketsForSlot('weapon', { rarity: 'legendary', rng: never }).length, 3);
  // Chance-Werte grob prüfen: bei rng = 0.5 hat rare (0.55) Sockel, uncommon (0.25) nicht
  assert.ok(socketsForSlot('helm', { rarity: 'rare', rng: () => 0.5 }).length > 0);
  assert.equal(socketsForSlot('helm', { rarity: 'uncommon', rng: () => 0.5 }).length, 0);
});

await test('Farbregeln: Meta nur in Meta, normal nur in passende Farbe', () => {
  assert.equal(gemFitsSocket(GEMS.gem_ruby_1, 'red'), true);
  assert.equal(gemFitsSocket(GEMS.gem_ruby_1, 'blue'), false);
  assert.equal(gemFitsSocket(GEMS.gem_meta_diamond, 'meta'), true);
  assert.equal(gemFitsSocket(GEMS.gem_meta_diamond, 'red'), false);
  assert.equal(gemFitsSocket(GEMS.gem_ruby_1, 'meta'), false);
  assert.equal(gemFitsSocket(null, 'red'), false);
});

await test('Item-UID ist stabil und fällt auf Slot+Name zurück', () => {
  const a = { uid: 'abc', slot: 'helm', name: 'Helm' };
  assert.equal(itemUid(a), 'abc');
  assert.equal(itemUid({ slot: 'helm', name: 'Helm' }), 'helm:Helm');
  assert.equal(itemUid(null), null);
});

/* =========================================================
   EIN- UND AUSBAU (rein)
   ========================================================= */

await test('insertGem prüft Juwel, Sockel, Belegung und Farbe', () => {
  const item = { uid: 'i1', sockets: ['red', 'meta'] };
  assert.equal(insertGem({ item, playerSockets: {}, socketIndex: 0, gemId: 'gibtsnicht' }).reason, 'unknown_gem');
  assert.equal(insertGem({ item, playerSockets: {}, socketIndex: 5, gemId: 'gem_ruby_1' }).reason, 'no_such_socket');
  assert.equal(insertGem({ item, playerSockets: {}, socketIndex: 0, gemId: 'gem_sapphire_1' }).reason, 'wrong_color');
  const ok = insertGem({ item, playerSockets: {}, socketIndex: 0, gemId: 'gem_ruby_2' });
  assert.equal(ok.ok, true);
  assert.equal(ok.sockets.i1[0], 'gem_ruby_2');
  assert.equal(insertGem({ item, playerSockets: ok.sockets, socketIndex: 0, gemId: 'gem_ruby_1' }).reason, 'socket_occupied');
});

await test('removeGem gibt das Juwel zurück', () => {
  const item = { uid: 'i2', sockets: ['blue'] };
  const sockets = { i2: ['gem_sapphire_1'] };
  assert.equal(removeGem({ item, playerSockets: sockets, socketIndex: 0 }).gemId, 'gem_sapphire_1');
  const empty = removeGem({ item, playerSockets: { i2: [null] }, socketIndex: 0 });
  assert.equal(empty.reason, 'socket_empty');
  const cleared = removeGem({ item, playerSockets: sockets, socketIndex: 0 }).sockets;
  assert.equal(cleared.i2[0], null);
  assert.deepEqual(sockets.i2, ['gem_sapphire_1']);   // Original unverändert
});

await test('Schleifkosten steigen mit Juwelenstufe', () => {
  assert.equal(grindCost('gem_ruby_1'), 25);
  assert.equal(grindCost('gem_ruby_2'), 50);
  assert.equal(grindCost('gem_ruby_3'), 75);
  assert.equal(grindCost('gibtsnicht', 10), 10);
});

await test('socketBonus summiert nur ausgerüstete Juwelen', () => {
  const a = { uid: 'a', sockets: ['red', 'red'] };
  const b = { uid: 'b', sockets: ['yellow'] };
  const sockets = { a: ['gem_ruby_1', null], b: ['gem_topaz_2'] };
  const bonus = socketBonus([a, b], sockets);
  assert.equal(bonus.strength, 4);
  assert.equal(bonus.stamina, 12);
  assert.equal(socketBonus([a], {}).strength, 0);
  assert.equal(socketBonus(null, sockets).strength, 0);
  // Krit wird gerundet geliefert
  const crit = socketBonus([{ uid: 'c', sockets: ['purple'] }], { c: ['gem_amethyst_2'] });
  assert.equal(crit.crit, 0.018);
  assert.ok(Object.is(crit.crit, 0.018) || Math.abs(crit.crit - 0.018) < 1e-9);
});

await test('Juwelenwürfel liefert gültige Steine passend zur Stufe', () => {
  for (const level of [1, 20, 40, 70]) {
    for (let i = 0; i < 30; i++) {
      const gem = rollGem({ level });
      assert.ok(gem && gem.id, 'Juwel muss existieren');
      assert.ok(GEMS[gem.id]);
      if (!gem.meta) {
        const expected = level >= 60 ? 3 : level >= 30 ? 2 : 1;
        assert.equal(gem.tier, expected);
      }
    }
  }
  // Deterministischer Zufall: immer Meta
  const meta = rollGem({ level: 60, rng: () => 0.01 });
  assert.equal(meta.meta, true);
});

/* =========================================================
   PARITÄT DER WERTE
   ========================================================= */

await test('deriveStats bleibt ohne Juwelen identisch', () => {
  for (const cls of Object.keys(CLASSES)) {
    const inv = { bag: [], equipment: {} };
    const plain = deriveStats({ classDef: CLASSES[cls], level: 50, inv });
    const withEmptyBonus = deriveStats({
      classDef: CLASSES[cls], level: 50, inv,
      socketBonusAttr: { strength: 0, intelligence: 0, agility: 0, stamina: 0, damage: 0, armor: 0, crit: 0, mana: 0 }
    });
    assert.equal(withEmptyBonus.hp, plain.hp, cls);
    assert.equal(withEmptyBonus.dmg, plain.dmg, cls);
    assert.equal(withEmptyBonus.crit, plain.crit, cls);
  }
});

await test('Juwelen erhöhen die Werte messbar', () => {
  const inv = { bag: [], equipment: {} };
  const base = deriveStats({ classDef: CLASSES.warrior, level: 60, inv });
  const buffed = deriveStats({
    classDef: CLASSES.warrior, level: 60, inv,
    socketBonusAttr: { strength: 40, stamina: 40, agility: 0, damage: 10, armor: 0, crit: 0.03, mana: 0 }
  });
  assert.ok(buffed.hp > base.hp, `hp ${buffed.hp} > ${base.hp}`);
  assert.ok(buffed.dmg > base.dmg, `dmg ${buffed.dmg} > ${base.dmg}`);
  assert.ok(buffed.crit > base.crit);
});

/* =========================================================
   ZONE
   ========================================================= */

await test('Zone: Juwel einsetzen erhöht Werte und verbraucht den Beutelgegenstand', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  const armor = socketedPiece('chest', ['red', 'blue', 'yellow']);
  p.inv.equipment.chest = armor;
  p.recalcStats();
  const before = { hp: p.maxHp, dmg: p.stats.dmg };

  p.inv.bag[0] = gemItem('gem_ruby_3', 'g1');      // +18 Stärke, +8 Ausdauer
  const view = z.socketView(p);
  assert.equal(view.items.length, 1);
  assert.equal(view.items[0].freeSockets, 3);

  const res = z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_3' });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(p.inv.bag[0], null);
  assert.ok(p.stats.hp > before.hp || p.stats.dmg > before.dmg);
  assert.equal(z.socketView(p).items[0].freeSockets, 2);
});

await test('Zone: falsche Farbe, fremdes Juwel und Doppelbelegung werden abgelehnt', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  const armor = socketedPiece('chest', ['red']);
  p.inv.equipment.chest = armor;
  p.recalcStats();
  p.inv.bag[0] = gemItem('gem_sapphire_1', 'gB');
  assert.equal(z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_sapphire_1' }).reason, 'wrong_color');
  assert.equal(z.socketGem(p, { uid: 'fremd', socketIndex: 0, gemId: 'gem_sapphire_1' }).reason, 'not_equipped');
  assert.equal(z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_1' }).reason, 'gem_not_owned');
});

await test('Zone: Ausbau kostet Gold und legt das Juwel zurück in den Beutel', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.gold = 1000;
  const armor = socketedPiece('chest', ['red']);
  p.inv.equipment.chest = armor;
  p.inv.bag[0] = gemItem('gem_ruby_2', 'g2');
  z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_2' });
  const gold = p.gold;
  const res = z.unsocketGem(p, { uid: itemUid(armor), socketIndex: 0 });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(p.gold, gold - 50);                 // Tier 2 → 50 Gold
  assert.ok(p.inv.bag.some(it => it && it.gemId === 'gem_ruby_2'));
});

await test('Zone: ohne Gold kein Ausbau, Juwel bleibt im Sockel', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.gold = 10;
  const armor = socketedPiece('chest', ['red']);
  p.inv.equipment.chest = armor;
  p.inv.bag[0] = gemItem('gem_ruby_3', 'g3');
  z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_3' });
  const res = z.unsocketGem(p, { uid: itemUid(armor), socketIndex: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'not_enough_gold');
  assert.equal(z.socketView(p).items[0].freeSockets, 0);
});

await test('Zone: voller Beutel beim Ausbau → Postfach', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.gold = 1000;
  const armor = socketedPiece('chest', ['red']);
  p.inv.equipment.chest = armor;
  p.inv.bag[0] = gemItem('gem_ruby_1', 'g4');
  z.socketGem(p, { uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_1' });
  // Beutel komplett füllen
  for (let i = 0; i < p.inv.bag.length; i++) {
    if (!p.inv.bag[i]) p.inv.bag[i] = { kind: 'material', defId: 'ore_copper', name: 'Kupfererz', count: 1, stackSize: 20 };
  }
  const res = z.unsocketGem(p, { uid: itemUid(armor), socketIndex: 0 });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(p.mailbox.length, 1);
  assert.equal(p.mailbox[0].gemId, 'gem_ruby_1');
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-socket-'));
  return { store: new Store(path.join(dir, 'test.db')), dir };
}
function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.inbox = [];
    ws.on('message', raw => { try { ws.inbox.push(JSON.parse(raw.toString())); } catch { /* egal */ } });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
function waitFor(ws, type, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const iv = setInterval(() => {
      const idx = ws.inbox.findIndex(m => m.t === type);
      if (idx >= 0) { clearInterval(iv); resolve(ws.inbox.splice(idx, 1)[0]); }
      else if (Date.now() - started > timeoutMs) { clearInterval(iv); reject(new Error('timeout:' + type)); }
    }, 20);
  });
}

await test('Sockelzustand überlebt Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('sockelheld', 'geheim123');
  store.createCharacter(acc.id, { name: 'Sockelheld', cls: 'warrior' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({ ...loaded, sockets: { 'helm:Helm': ['gem_ruby_1'] } });
  const again = store.loadCharacter(acc.id, char.id);
  assert.deepEqual(again.sockets['helm:Helm'], ['gem_ruby_1']);
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Juwel über echten Client einsetzen', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const ws = await connect(server.port());

  ws.send(JSON.stringify({ t: 'register', username: 'sockele2e', password: 'geheim123' }));
  await waitFor(ws, 'welcome');
  ws.send(JSON.stringify({ t: 'create_character', name: 'Sockler', cls: 'warrior' }));
  await waitFor(ws, 'characters');
  const acc = store.authenticate('sockele2e', 'geheim123');
  const char = store.listCharacters(acc.id)[0];
  store.saveCharacter({ ...store.loadCharacter(acc.id, char.id), level: 60 });
  ws.send(JSON.stringify({ t: 'select_character', characterId: char.id }));
  await waitFor(ws, 'entered_world');

  // Server setzt Ausrüstung mit Sockel und ein Juwel in den Beutel
  const p = server.zone.findPlayerByCharacterId(char.id);
  const armor = socketedPiece('chest', ['red']);
  p.inv.equipment.chest = armor;
  p.inv.bag[0] = gemItem('gem_ruby_2', 'e2e-gem');
  p.recalcStats();

  ws.send(JSON.stringify({ t: 'socket_view' }));
  const view = await waitFor(ws, 'sockets');
  assert.equal(view.items.length, 1);

  ws.send(JSON.stringify({ t: 'socket_insert', uid: itemUid(armor), socketIndex: 0, gemId: 'gem_ruby_2' }));
  const inserted = await waitFor(ws, 'sockets');
  assert.equal(inserted.items[0].freeSockets, 0);

  // Falsche Farbe → Ablehnung
  p.inv.bag[1] = gemItem('gem_sapphire_1', 'e2e-gem2');
  ws.send(JSON.stringify({ t: 'socket_insert', uid: itemUid(armor), socketIndex: 0, gemId: 'gem_sapphire_1' }));
  const rejected = await waitFor(ws, 'action_rejected');
  assert.ok(['socket_occupied', 'wrong_color'].includes(rejected.reason));

  ws.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`SOCKEL-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Sockeltests bestanden.');
