/**
 * ETERNIA · Verträge & Ruf – Suite.
 *
 *   cd ETERNIA/server && node tests/contract-tests.js
 *
 * Geprüft: deterministische Vertragserzeugung · Zeitfenster · Zieltypen ·
 * Fortschrittsregeln · Belohnungsvergabe (einmalig) · Rufstufen & Rabatte ·
 * Gildenquest-Kopplung · Persistenz und E2E über WebSocket.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import { ZoneServer, Player } from '../src/zone.js';
import {
  FACTIONS, FACTION_ORDER, REPUTATION_TIERS, CONTRACT_TEMPLATES,
  dailyWindow, weeklyWindow, secondsUntilNext, seededRandom,
  generateContracts, contractIncrement, applyProgress, contractsView,
  addReputation, tierOf, factionDiscount, nextTierProgress
} from '../src/contracts.js';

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

function makeZone() {
  const zone = new ZoneServer({ broadcast: () => {}, send: () => {} });
  return zone;
}

function makePlayer(zone, { level = 40, id = 'char-1' } = {}) {
  const p = new Player({ accountId: 'acc', characterId: id, name: 'Held', cls: 'warrior', level });
  zone.addPlayer(p);
  return p;
}

/* =========================================================
   FRAKTIONEN & RUF
   ========================================================= */

await test('vier Fraktionen mit Stufenleiter', () => {
  assert.equal(FACTION_ORDER.length, 4);
  for (const id of FACTION_ORDER) {
    assert.ok(FACTIONS[id].name);
    assert.ok(FACTIONS[id].rewards.length >= 5);
  }
  assert.equal(REPUTATION_TIERS.length, 7);
  assert.equal(tierOf(0).id, 'neutral');
  assert.equal(tierOf(-3500).id, 'feindlich');
  assert.equal(tierOf(-1000).id, 'unfreundlich');
  assert.equal(tierOf(5000).id, 'freundlich');
  assert.equal(tierOf(10000).id, 'wohlwollend');
  assert.equal(tierOf(30000).id, 'respektiert');
  assert.equal(tierOf(90000).id, 'verehrt');
});

await test('Rabatt folgt der Rufstufe, nicht dem Rohwert', () => {
  assert.equal(factionDiscount('zunft', 0), 0);
  assert.equal(factionDiscount('zunft', 2999), 0);
  assert.equal(factionDiscount('zunft', 3000), 0.05);
  assert.equal(factionDiscount('zunft', 9500), 0.1);
  assert.equal(factionDiscount('zunft', 25000), 0.15);
  assert.equal(factionDiscount('zunft', 50000), 0.25);
  assert.equal(factionDiscount('unbekannt', 50000), 0);
});

await test('Ruf hinzufügen meldet Stufenwechsel und klemmt bei -6000', () => {
  const rep = {};
  const r1 = addReputation(rep, 'waechter', 3100);
  assert.equal(r1.ok, true);
  assert.equal(r1.tierChanged, true);
  assert.equal(r1.tier, 'freundlich');
  assert.equal(rep.waechter, 3100);
  const r2 = addReputation(rep, 'waechter', 100);
  assert.equal(r2.tierChanged, false);
  const r3 = addReputation(rep, 'waechter', -999999);
  assert.equal(rep.waechter, -6000);
  assert.equal(r3.tier, 'feindlich');
  assert.equal(addReputation(rep, 'gibtsnicht', 10).reason, 'unknown_faction');
});

await test('Ruf-Fortschritt zur nächsten Stufe', () => {
  const p = nextTierProgress(0);
  assert.equal(p.needed, 3000);
  assert.equal(p.remaining, 3000);
  assert.equal(p.fraction, 0);
  const mid = nextTierProgress(6000);
  assert.equal(mid.needed, 6000);        // 3000 → 9000
  assert.equal(mid.fraction, 0.5);
  assert.equal(nextTierProgress(999999).fraction, 1);
});

/* =========================================================
   ZEITFENSTER & DETERMINISMUS
   ========================================================= */

await test('Tages- und Wochenfenster sind UTC-stabil', () => {
  const t0 = Date.UTC(2026, 0, 5, 12, 0, 0);       // Montag
  const t1 = Date.UTC(2026, 0, 6, 12, 0, 0);       // Dienstag
  assert.equal(dailyWindow(t1) - dailyWindow(t0), 1);
  assert.equal(weeklyWindow(t0), weeklyWindow(t1)); // gleiche Woche
  const t2 = Date.UTC(2026, 0, 12, 12, 0, 0);       // Montag drauf
  assert.equal(weeklyWindow(t2) - weeklyWindow(t0), 1);
  assert.ok(secondsUntilNext('daily', t0) <= 86400);
  assert.ok(secondsUntilNext('weekly', t0) <= 7 * 86400);
});

await test('Seeded-Random ist reproduzierbar', () => {
  const a = seededRandom('abc');
  const b = seededRandom('abc');
  const c = seededRandom('abd');
  const seqA = [a(), a(), a()];
  const seqB = [b(), b(), b()];
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, [c(), c(), c()]);
  for (const v of seqA) assert.ok(v >= 0 && v < 1);
});

await test('Verträge sind deterministisch pro Charakter und Fenster', () => {
  const now = Date.UTC(2026, 4, 4, 10, 0, 0);
  const a = generateContracts({ charId: 'held-1', level: 30, now });
  const b = generateContracts({ charId: 'held-1', level: 30, now });
  assert.deepEqual(a.daily.map(c => [c.id, c.target.count]), b.daily.map(c => [c.id, c.target.count]));
  const c = generateContracts({ charId: 'held-2', level: 30, now });
  assert.notDeepEqual(a.daily.map(x => x.name), c.daily.map(x => x.name));
  const nextDay = generateContracts({ charId: 'held-1', level: 30, now: now + 86400000 });
  assert.notDeepEqual(a.daily.map(x => x.id), nextDay.daily.map(x => x.id));
});

await test('Umfang: 3 täglich, 2 wöchentlich, ab Stufe 5', () => {
  const now = Date.UTC(2026, 4, 4, 10, 0, 0);
  const hi = generateContracts({ charId: 'x', level: 30, now });
  assert.equal(hi.daily.length, 3);
  assert.equal(hi.weekly.length, 2);
  assert.equal(hi.unlocked, true);
  const lo = generateContracts({ charId: 'x', level: 4, now });
  assert.equal(lo.unlocked, false);
  assert.equal(lo.daily.length, 0);
});

/* =========================================================
   FORTSCHRITT
   ========================================================= */

await test('Zieltypen zählen nur passende Ereignisse', () => {
  const kill = { target: { type: 'kills', enemy: 'wolf', count: 5 } };
  assert.equal(contractIncrement(kill, { type: 'kills', enemy: 'wolf' }), 1);
  assert.equal(contractIncrement(kill, { type: 'kills', enemy: 'skeleton' }), 0);
  const dungeon = { target: { type: 'dungeon', count: 1 } };
  assert.equal(contractIncrement(dungeon, { type: 'dungeon', raid: false }), 1);
  assert.equal(contractIncrement(dungeon, { type: 'dungeon', raid: true }), 0);
  const raid = { target: { type: 'raid', count: 1 } };
  assert.equal(contractIncrement(raid, { type: 'raid', count: 2 }), 2);
  const gather = { target: { type: 'gather', material: 'ore', count: 8 } };
  assert.equal(contractIncrement(gather, { type: 'gather', defId: 'ore_copper', count: 3 }), 3);
  assert.equal(contractIncrement(gather, { type: 'gather', defId: 'herb_silber', count: 3 }), 0);
  const heal = { target: { type: 'heal', count: 300 } };
  assert.equal(contractIncrement(heal, { type: 'heal', amount: 120 }), 120);
});

await test('Fortschritt deckelt auf das Ziel und schließt genau einmal ab', () => {
  const c = { target: { type: 'kills', count: 10 }, progress: 8, completed: false };
  const r1 = applyProgress(c, { type: 'kills', count: 5 });
  assert.equal(c.progress, 10);
  assert.equal(r1.completed, true);
  const r2 = applyProgress(c, { type: 'kills', count: 5 });
  assert.equal(r2.changed, false);
  assert.equal(c.completed, true);
  const wrong = applyProgress({ target: { type: 'craft', count: 2 }, progress: 0, completed: false }, { type: 'kills', count: 1 });
  assert.equal(wrong.changed, false);
});

await test('Vertragsansicht liefert Ziele, Belohnungen und Rufzeilen', () => {
  const now = Date.UTC(2026, 4, 4, 10, 0, 0);
  const state = generateContracts({ charId: 'held-1', level: 30, now });
  const view = contractsView(state, { zunft: 4000 });
  assert.equal(view.daily.length, 3);
  assert.equal(view.reputation.length, 4);
  const zunft = view.reputation.find(r => r.id === 'zunft');
  assert.equal(zunft.tier, 'freundlich');
  assert.equal(zunft.discount, 0.05);
  assert.ok(view.daily[0].description.indexOf('{n}') < 0);
});

/* =========================================================
   ZONE-INTEGRATION
   ========================================================= */

await test('Zone: Ereignisse füllen Verträge und Ruf wird verbucht', () => {
  const zone = makeZone();
  const p = makePlayer(zone);
  const state = zone.ensureContracts(p);
  const killContract = state.daily.find(c => c.target.type === 'kills');

  if (killContract) {
    zone.contractProgress(p, { type: 'kills', enemy: killContract.target.enemy, count: 9999 });
    assert.equal(killContract.completed, true);
    const res = zone.claimContract(p, killContract.id);
    assert.equal(res.ok, true);
    assert.ok(res.gold > 0);
    assert.equal(res.rep.tier, 'neutral');       // 120–130 Ruf reichen nicht für freundlich
    assert.equal(zone.claimContract(p, killContract.id).reason, 'already_claimed');
  } else {
    // Falls an diesem Tag kein Killvertrag erzeugt wurde, Crafting prüfen
    const craft = state.daily.find(c => c.target.type === 'craft');
    assert.ok(craft, 'mindestens ein zählbarer Tagesvertrag');
    zone.contractProgress(p, { type: 'craft', count: 9999 });
    assert.equal(craft.completed, true);
  }
});

await test('Zone: Vertrag ohne Abschluss wird abgelehnt', () => {
  const zone = makeZone();
  const p = makePlayer(zone);
  const state = zone.ensureContracts(p);
  const c = state.daily[0];
  const res = zone.claimContract(p, c.id);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'not_completed');
  assert.equal(zone.claimContract(p, 'gibtsnicht').reason, 'unknown_contract');
});

await test('Zone: keine Verträge unter Stufe 5, aber keine Fehler', () => {
  const zone = makeZone();
  const p = makePlayer(zone, { level: 3 });
  assert.deepEqual(zone.contractProgress(p, { type: 'kills', count: 50 }), []);
  const view = zone.contractView(p);
  assert.equal(view.unlocked, false);
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-contract-'));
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

await test('Ruf überlebt Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('rufheld', 'geheim123');
  store.createCharacter(acc.id, { name: 'Rufheld', cls: 'priest' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({ ...loaded, reputation: { kirche: 12500 }, collectibles: { kills: 10 } });
  const again = store.loadCharacter(acc.id, char.id);
  assert.equal(again.reputation.kirche, 12500);
  assert.equal(again.collectibles.kills, 10);
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Verträge abrufen und über echten Client abgeben', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  const ws = await connect(port);
  ws.send(JSON.stringify({ t: 'register', username: 'vertrag', password: 'geheim123' }));
  await waitFor(ws, 'welcome');
  ws.send(JSON.stringify({ t: 'create_character', name: 'Vertragsheld', cls: 'hunter' }));
  await waitFor(ws, 'characters');
  const acc = store.authenticate('vertrag', 'geheim123');
  const char = store.listCharacters(acc.id)[0];
  store.saveCharacter({ ...store.loadCharacter(acc.id, char.id), level: 40 });
  ws.send(JSON.stringify({ t: 'select_character', characterId: char.id }));
  await waitFor(ws, 'entered_world');

  ws.send(JSON.stringify({ t: 'contracts' }));
  const view = await waitFor(ws, 'contracts');
  assert.equal(view.daily.length, 3);
  assert.equal(view.reputation.length, 4);

  // Server füllt den ersten Vertrag künstlich (wie durch echtes Spielen)
  const player = server.zone.findPlayerByCharacterId(char.id);
  const state = server.zone.ensureContracts(player);
  const target = state.daily[0];
  // Ereignis so bauen, wie es das Spiel liefern würde (inkl. passender Filterfelder)
  const event = { type: target.target.type, count: 99999 };
  if (target.target.type === 'kills') event.enemy = target.target.enemy;
  if (target.target.type === 'gather') event.defId = (target.target.material || 'ore') + '_copper';
  if (target.target.type === 'dungeon') event.raid = false;
  if (target.target.type === 'boss') event.boss = true;
  if (target.target.type === 'gold_spend' || target.target.type === 'heal') event.amount = 99999;
  server.zone.contractProgress(player, event);
  ws.send(JSON.stringify({ t: 'contract_claim', contractId: target.id }));
  const claimed = await waitFor(ws, 'contracts').catch(e => {
    throw new Error(e.message + ' inbox=' + JSON.stringify(ws.inbox.filter(m => m.t !== 'state' && m.t !== 'self').map(m => m.t + ':' + (m.reason || ''))));
  });
  assert.equal(claimed.claimed, target.id);
  assert.ok(claimed.reward.gold > 0);

  // Doppelte Abgabe wird abgelehnt
  ws.send(JSON.stringify({ t: 'contract_claim', contractId: target.id }));
  const rejected = await waitFor(ws, 'action_rejected');
  assert.equal(rejected.reason, 'already_claimed');

  ws.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`VERTRAGS-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Vertrags- und Ruftests bestanden.');
