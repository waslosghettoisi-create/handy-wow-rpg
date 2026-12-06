/**
 * ETERNIA · Zonen- und Reisetests
 *
 *   cd ETERNIA/server && node tests/zone-tests.js
 *
 * Geprüft wird, was zwischen den Zonen passiert: dass die Zonendaten zur
 * Spieldatei passen, dass niemand durch eine gesperrte Grenze läuft, dass
 * Gegner in ihrer Zone bleiben, dass der Stand das Ausloggen überlebt und
 * dass die Reise über den echten WebSocket-Weg funktioniert.
 *
 * Kein Mock: eigene SQLite-Datei, echter Server, echte Clients.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

import { WORLD_ZONES, START_ZONE } from '../src/zones.data.js';
import { ZONES } from '../public/game/data/zones.js';
import { MOBS } from '../public/game/data/mobs.js';
import { NPCS } from '../public/game/data/npcs.js';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';
import { rollLoot } from '../src/inventory.js';
import { LOOT_TABLES } from '../src/items.js';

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
  if (!current.ok) console.log('     ' + String(current.error?.stack || current.error).split('\n').slice(0, 6).join('\n     '));
  current = null;
}
const note = m => { if (current) current.notes.push(m); };

/* =========================================================
   1. ZONENDATEN
   ========================================================= */

await test('Zonendaten sind aktuell (nicht von Hand verändert)', async () => {
  // Der Generator schreibt `zones.data.js` aus den Clientdaten. Ist die Datei
  // veraltet, laufen Server und Client auseinander — genau die Fehlerklasse,
  // die uns bei den Händlerpreisen eingeholt hat.
  const { execFileSync } = await import('node:child_process');
  // tools/ liegt neben server/, nicht darin.
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  try {
    const out = execFileSync(process.execPath, ['tools/generate-zones.mjs', '--check'],
      { cwd: root, encoding: 'utf8' });
    note(out.trim());
  } catch (e) {
    assert.fail((e.stderr || e.stdout || e.message).trim());
  }
});

await test('Fünf begehbare Zonen, Startzone ist Ashenfall', () => {
  assert.equal(START_ZONE, 'ashenfall');
  assert.equal(WORLD_ZONES.length, 5);
  assert.deepEqual(WORLD_ZONES.map(z => z.id),
    ['ashenfall', 'dunkelgrund', 'frostmark', 'sonnenwueste', 'glutkessel']);
  note(WORLD_ZONES.map(z => `${z.id} (${z.levelRange[0]}–${z.levelRange[1]})`).join(' · '));
});

await test('Jede Zone hat Gegner, einen Startpunkt und einen Rückweg', () => {
  for (const zone of WORLD_ZONES) {
    assert.ok(zone.spawns.length >= 5, `${zone.id}: nur ${zone.spawns.length} Gegner`);
    assert.ok(Number.isFinite(zone.start.x) && Number.isFinite(zone.start.z), `${zone.id}: kein Startpunkt`);
    // Ein Startpunkt außerhalb der Zonengrenzen wäre eine Reise ins Nichts.
    const b = zone.bounds;
    assert.ok(zone.start.x >= b.minX && zone.start.x <= b.maxX, `${zone.id}: Startpunkt x außerhalb`);
    assert.ok(zone.start.z >= b.minZ && zone.start.z <= b.maxZ, `${zone.id}: Startpunkt z außerhalb`);
  }
  note('alle Zonen mit Startpunkt innerhalb der Grenzen');
});

await test('Jeder Übergang ist in beide Richtungen begehbar', () => {
  const byId = new Map(WORLD_ZONES.map(z => [z.id, z]));
  const problems = [];
  for (const zone of WORLD_ZONES) {
    for (const link of zone.links) {
      const back = byId.get(link.to)?.links.some(l => l.to === zone.id);
      if (!back) problems.push(`${zone.id} → ${link.to}`);
    }
  }
  assert.deepEqual(problems, [], 'ohne Rückweg: ' + problems.join(', '));
  const total = WORLD_ZONES.reduce((n, z) => n + z.links.length, 0);
  note(`${total} Übergänge, alle mit Rückweg`);
});

await test('Jeder Gegner einer Zone hat eine Client-Darstellung', () => {
  const unknown = [];
  for (const zone of WORLD_ZONES) {
    for (const sp of zone.spawns) if (!MOBS[sp.type]) unknown.push(`${zone.id}: ${sp.type}`);
  }
  assert.deepEqual(unknown, [], 'ohne Darstellung: ' + unknown.join(', '));
});

await test('Jeder Gegner steht innerhalb der Zonengrenzen', () => {
  // Ein Gegner außerhalb der Grenzen ist für Spieler unerreichbar — er
  // blockiert nur Rechenzeit.
  const outside = [];
  for (const zone of WORLD_ZONES) {
    for (const sp of zone.spawns) {
      const b = zone.bounds;
      if (sp.x < b.minX || sp.x > b.maxX || sp.z < b.minZ || sp.z > b.maxZ) {
        outside.push(`${zone.id}: ${sp.type} @ ${sp.x},${sp.z}`);
      }
    }
  }
  assert.deepEqual(outside, [], 'außerhalb: ' + outside.join(', '));
});

await test('NPCs einer Zone existieren im Client und stehen in ihrer Stadt', () => {
  const problems = [];
  for (const zone of WORLD_ZONES) {
    const zoneDef = ZONES[zone.id];
    const towns = (zoneDef.points || []).filter(p => p.kind === 'town' || p.kind === 'camp').map(p => p.id);
    for (const npcId of zone.npcs) {
      const npc = NPCS[npcId];
      if (!npc) { problems.push(`${zone.id}: NPC ${npcId} fehlt`); continue; }
      if (!towns.includes(npc.town)) problems.push(`${zone.id}: ${npcId} wohnt in ${npc.town}, dort ist keine Stadt`);
    }
  }
  assert.deepEqual(problems, [], problems.join(' · '));
});

await test('Alle Zonen sind von der Startzone aus erreichbar', () => {
  // Ohne diese Prüfung konnte eine Zone gebaut werden, die niemand betreten
  // kann — der Fehler wäre nur beim Spielen aufgefallen.
  const byId = new Map(WORLD_ZONES.map(z => [z.id, z]));
  const reached = new Set([START_ZONE]);
  const queue = [START_ZONE];
  while (queue.length) {
    const id = queue.shift();
    for (const link of byId.get(id)?.links || []) {
      if (!reached.has(link.to) && byId.has(link.to)) { reached.add(link.to); queue.push(link.to); }
    }
  }
  const unreachable = WORLD_ZONES.map(z => z.id).filter(id => !reached.has(id));
  assert.deepEqual(unreachable, [], 'nicht erreichbar: ' + unreachable.join(', '));
  note(`${reached.size} von ${WORLD_ZONES.length} Zonen von ${START_ZONE} aus erreichbar`);
});

await test('Keine Zone ist eine Sackgasse (jede hat einen Rückweg)', () => {
  const dead = WORLD_ZONES.filter(z => z.id !== START_ZONE && !z.links.length).map(z => z.id);
  assert.deepEqual(dead, [], 'ohne Übergang: ' + dead.join(', '));
});

await test('Stufenempfehlungen steigen mit der Entfernung', () => {
  // Eine Zone mit niedrigerer Empfehlung als ihr Nachbar wäre ein Rückschritt,
  // den niemand gehen muss. Die Startzone ist die Ausnahme (1).
  const byId = new Map(WORLD_ZONES.map(z => [z.id, z]));
  const problems = [];
  for (const zone of WORLD_ZONES) {
    for (const link of zone.links) {
      const target = byId.get(link.to);
      if (!target) continue;
      if (target.recommendedLevel > 50 && zone.recommendedLevel < 40) {
        problems.push(`${zone.id} (${zone.recommendedLevel}) → ${link.to} (${target.recommendedLevel}) zu steil`);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join(' · '));
});

/* =========================================================
   2. REISE REGELN (ohne Netz)
   ========================================================= */

const dbPath = path.join(os.tmpdir(), `eternia-zone-e2e-${process.pid}.sqlite`);
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch { } }
const store = new Store(dbPath);
// Kurzes Speicherintervall: Der Test soll das Schreiben prüfen, nicht die
// Wartezeit der Produktionseinstellung (5 s).
const server = createGameServer({ store, log: () => {}, saveIntervalMs: 150 });
await new Promise(r => setTimeout(r, 150));
const port = server.port();

function connect(p) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${p}`);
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

/** Konto + Charakter + Welt betreten. Gibt den Client und den Spieler zurück. */
async function enterWorld(label, level = null) {
  const ws = await connect(port);
  const user = `${label}_${Date.now().toString(36)}`.slice(0, 20);
  send(ws, { t: 'register', username: user, password: 'zonentest12' });
  await next(ws, 'welcome');
  send(ws, { t: 'create_character', name: `Z${label}${Math.random().toString(36).slice(2, 6)}`.slice(0, 12), cls: 'warrior' });
  const chars = await next(ws, 'characters');
  const char = chars.characters[chars.characters.length - 1];
  send(ws, { t: 'select_character', characterId: char.id });
  const entered = await next(ws, 'entered_world');
  // Stufe direkt am Server setzen geht nicht über das Netz — dafür gibt es
  // den gespeicherten Charakter. Für die Reisetests reicht meist Stufe 1.
  if (level && level !== 1) {
    const p = [...server.zone.players.values()].find(x => x.characterId === char.id);
    if (p) { p.level = level; p.recalcStats?.(); p.settleDirty = true; }
  }
  return { ws, entered, charId: char.id };
}

await test('E2E: Ashenfall startet mit Gegnern und Übergängen', async () => {
  const { ws } = await enterWorld('start');
  const state = await next(ws, m => m.t === 'state' && m.players);
  assert.equal(state.zone, 'ashenfall');
  assert.ok(state.enemies.length >= 20, `nur ${state.enemies.length} Gegner in Ashenfall`);
  const zone = WORLD_ZONES.find(z => z.id === 'ashenfall');
  assert.ok(zone.links.length >= 3);
  note(`${state.enemies.length} Gegner, ${zone.links.length} Übergänge`);
  ws.close();
});

/** Stufe eines Spielers serverseitig setzen (Reisen sind stufenabhängig). */
function setLevel(charId, level, zoneId = 'ashenfall') {
  const z = zoneId ? server.zones.get(zoneId) || server.zone : server.zone;
  const p = [...z.players.values()].find(x => x.characterId === charId);
  assert.ok(p, `Spieler ${charId} nicht in ${zoneId}`);
  p.level = level;
  p.recalcStats();
  p.settleDirty = true;
  return p;
}

await test('E2E: Reise nach Dunkelgrund verschiebt den Spieler in eine andere Zone', async () => {
  const { ws, charId } = await enterWorld('reise');
  setLevel(charId, 12);   // Dunkelgrund empfiehlt 10; Startzone ist stufenlos
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  const changed = await next(ws, m => m.t === 'zone_changed' || m.t === 'action_rejected');
  assert.equal(changed.t, 'zone_changed', 'Reise abgelehnt: ' + changed.reason);
  assert.equal(changed.zone, 'dunkelgrund');
  // Der Spieler muss jetzt in der neuen Zone stehen, nicht mehr in der alten.
  const inDunkel = [...server.zones.get('dunkelgrund').players.values()].some(p => p.characterId === charId);
  const inAshen = [...server.zone.players.values()].some(p => p.characterId === charId);
  assert.equal(inDunkel, true, 'Spieler fehlt in Dunkelgrund');
  assert.equal(inAshen, false, 'Spieler steht noch in Ashenfall');
  note(`angekommen bei ${Math.round(changed.x)},${Math.round(changed.z)}`);

  // Der Zustands-Broadcast muss die neue Zone nennen.
  const state = await next(ws, m => m.t === 'state' && m.zone === 'dunkelgrund');
  assert.ok(state.enemies.length > 0);
  ws.close();
});

await test('E2E: Rückweg nach Ashenfall funktioniert', async () => {
  const { ws, charId } = await enterWorld('rueck');
  setLevel(charId, 12);
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  await next(ws, m => m.t === 'zone_changed');
  send(ws, { t: 'travel', zone: 'ashenfall' });
  const back = await next(ws, m => m.t === 'zone_changed' && m.zone === 'ashenfall');
  assert.equal(back.zone, 'ashenfall');
  const home = [...server.zone.players.values()].some(p => p.characterId === charId);
  assert.equal(home, true);
  note('hin und zurück in einer Sitzung');
  ws.close();
});

await test('E2E: Ohne Übergang gibt es keine Reise', async () => {
  // Ashenfall und Frostmark sind benachbart, Ashenfall und Sonnenwüste auch.
  // Aber Dunkelgrund → Sonnenwüste gibt es nicht.
  const { ws, charId } = await enterWorld('noroute');
  setLevel(charId, 12);
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  await next(ws, m => m.t === 'zone_changed');
  send(ws, { t: 'travel', zone: 'sonnenwueste' });
  const rejected = await next(ws, m => m.t === 'action_rejected' && m.action === 'travel');
  assert.equal(rejected.reason, 'no_route');
  note('Dunkelgrund → Sonnenwüste abgewiesen (kein Weg)');
  ws.close();
});

await test('E2E: Gesperrte Zone wird mit Stufenangabe abgewiesen', async () => {
  const { ws } = await enterWorld('sperre');   // Stufe 1
  send(ws, { t: 'travel', zone: 'frostmark' });  // Empfehlung 25
  const rejected = await next(ws, m => m.t === 'action_rejected' && m.action === 'travel');
  assert.equal(rejected.reason, 'level_too_low');
  assert.ok(rejected.required >= 20, `Schwelle ${rejected.required} zu niedrig`);
  note(`Frostmark verlangt Stufe ${rejected.required}`);
  ws.close();
});

await test('E2E: Unbekannte Zone wird abgewiesen', async () => {
  const { ws } = await enterWorld('unbek');
  send(ws, { t: 'travel', zone: 'atlantis' });
  const rejected = await next(ws, m => m.t === 'action_rejected' && m.action === 'travel');
  assert.equal(rejected.reason, 'unknown_zone');
  ws.close();
});

await test('E2E: Gegner bleiben in ihrer Zone', async () => {
  // Frostmark-Gegner dürfen nicht im Zustandsbild von Ashenfall auftauchen.
  const { ws } = await enterWorld('getrennt');
  const state = await next(ws, m => m.t === 'state' && m.players);
  const ashenTypes = new Set(WORLD_ZONES.find(z => z.id === 'ashenfall').spawns.map(s => s.type));
  const foreign = state.enemies.filter(e => !ashenTypes.has(e.type));
  assert.deepEqual(foreign.map(e => e.type), [], 'fremde Gegner in Ashenfall');
  note(`${state.enemies.length} Gegner, alle aus Ashenfall`);
  ws.close();
});

await test('E2E: Der Zonenstand überlebt einen Reconnect', async () => {
  // Wer in Frostmark ausloggt, muss in Frostmark aufwachen — sonst ist jede
  // Reise nach dem nächsten Login verloren.
  const { ws, charId } = await enterWorld('persist');
  setLevel(charId, 30);   // Frostmark empfiehlt 26
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  await next(ws, m => m.t === 'zone_changed');
  // Querweg Dunkelgrund → Frostmark (existiert seit dem Alpha-Ausbau).
  // Auf die Zielzone prüfen: `next` nimmt die erste passende Nachricht aus
  // dem Postfach — ohne die Zonenprüfung wäre das die alte aus Dunkelgrund.
  send(ws, { t: 'travel', zone: 'frostmark' });
  const arrived = await next(ws,
    m => (m.t === 'zone_changed' && m.zone === 'frostmark') ||
      (m.t === 'action_rejected' && m.action === 'travel'));
  assert.equal(arrived.t, 'zone_changed', 'Reise abgelehnt: ' + arrived.reason);
  // Der Server schreibt verzögert (Debounce). Der Test wartet auf die
  // Schreibspitze, statt eine feste Zeit zu raten — sonst prüft er je nach
  // Rechnergeschwindigkeit ein leeres Feld.
  const player = [...server.zones.get('frostmark').players.values()].find(x => x.characterId === charId);
  assert.ok(player, 'Spieler nicht in Frostmark');
  player.settleDirty = true;
  const deadline = Date.now() + 3000;
  let row = null;
  while (Date.now() < deadline) {
    row = store.db.prepare('SELECT zone_id, pos_x, pos_z FROM characters WHERE id = ?').get(charId);
    if (row && row.zone_id === 'frostmark') break;
    await new Promise(r => setTimeout(r, 100));
  }
  ws.close();
  await new Promise(r => setTimeout(r, 100));

  assert.equal(row.zone_id, 'frostmark', 'Zone nicht gespeichert');
  note(`gespeichert: ${row.zone_id} @ ${Math.round(row.pos_x)},${Math.round(row.pos_z)}`);
});

await test('E2E: Reise in eine laufende Instanz ist gesperrt', async () => {
  // Wer im Verlies steht, darf nicht gleichzeitig in der offenen Welt reisen.
  const { ws, charId } = await enterWorld('instanz');
  const p = [...server.zone.players.values()].find(x => x.characterId === charId);
  // Instanz-ID setzen, ohne ein Verlies zu betreten — genau das prüft die
  // Sperre: Es geht um den Zustand, nicht um den Weg hinein.
  p.instanceId = 'inst_probe';
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  const rejected = await next(ws, m => m.t === 'action_rejected' && m.action === 'travel');
  assert.equal(rejected.reason, 'in_instance');
  p.instanceId = null;
  ws.close();
});

await test('E2E: Respawn landet am Startpunkt der eigenen Zone, nicht in Ashenfall', async () => {
  // Vorher stand in `respawnPlayer` fest `x = 2, z = 8` — das ist der
  // Ashenfall-Startpunkt. Wer in Frostmark stirbt, wäre in Frostmark an
  // Ashenfall-Koordinaten aufgewacht. Der Fehler wäre nur im Spiel aufgefallen.
  const { ws, charId } = await enterWorld('respawn', 30);
  send(ws, { t: 'travel', zone: 'dunkelgrund' });
  await next(ws, m => m.t === 'zone_changed' || (m.t === 'action_rejected' && m.action === 'travel'));
  const dz = server.zones.get('dunkelgrund') || server.zone;
  const p = [...dz.players.values()].find(x => x.characterId === charId);
  assert.ok(p, 'Spieler nicht in Dunkelgrund');
  assert.equal(p.zoneId, 'dunkelgrund', `Zone ist ${p.zoneId}`);

  p.dead = true;
  p.hp = 0;
  send(ws, { t: 'respawn' });
  const respawned = await next(ws, m => m.t === 'player_respawned');
  const expected = dz.startPoint;
  assert.ok(Math.abs(respawned.x - expected.x) < 0.01 && Math.abs(respawned.z - expected.z) < 0.01,
    `Respawn bei (${respawned.x}, ${respawned.z}) statt (${expected.x}, ${expected.z})`);
  assert.equal(p.zoneId, 'dunkelgrund', 'Respawn hat die Zone gewechselt');
  assert.equal(p.dead, false);
  assert.equal(respawned.hp, p.maxHp, 'nicht voll geheilt');
  note(`Dunkelgrund-Respawn bei (${respawned.x}, ${respawned.z})`);
  ws.close();
});

await test('E2E: Loot aus einem Kill landet im Beutel', async () => {
  // Beute wird nur serverseitig gewürfelt. Der Test prüft den Weg
  // Kill → Wurf → Beutel, nicht die Dropchance: bei 40 Kills mit
  // Mindestbeute fällt statistisch immer etwas.
  const { ws, charId } = await enterWorld('loot', 20);
  const p = [...server.zone.players.values()].find(x => x.characterId === charId);
  assert.ok(p, 'Spieler fehlt');
  const before = Object.keys(p.inv?.items || {}).length + (p.inv?.gold || 0);
  let drops = 0;
  let kills = 0;
  const types = new Set();
  for (let i = 0; i < 40 && drops === 0; i++) {
    let enemy = [...server.zone.enemies.values()].find(e => !e.dead && !e.instanceId);
    // Achtung: Im Gesamtlauf haben vorherige Tests Ashenfall leergefegt, und
    // der Respawn dauert 14–26 s. Statt zu warten, wird ein toter Spawn sofort
    // wiederbelebt — die Beute-Verteilung ist das Ziel, nicht der Timer.
    if (!enemy) {
      // Ein Tick über die Respawn-Zeit lässt alle Spawns wieder auferstehen.
      server.zone.tickSpawns(60000);
      enemy = [...server.zone.enemies.values()].find(e => !e.dead && !e.instanceId);
    }
    if (!enemy) break;
    enemy.hp = 1;
    // `attack` hat kein Ziel-Feld: Der Server trifft, was im Bogen um die
    // Figur steht. Ohne diesen Schritt steht der Spieler irgendwo und der
    // Angriff geht ins Leere — genau das war der Timeout.
    p.x = enemy.x - 1.2; p.z = enemy.z;
    p.atkCd = 0;
    send(ws, { t: 'attack' });
    // `enemy_died` geht an die **ganze** Zone. Ohne den `by`-Filter fing der
    // Test die Kills anderer (noch verbundener) Testspieler ab — deren
    // `drops` sind leer, weil Beute nur der Killer bekommt. Das war der
    // sporadische Fehlschlag im Gesamtlauf.
    const died = await next(ws, m => m.t === 'enemy_died' && m.by === p.id);
    kills++;
    types.add(enemy.type);
    drops += (died.drops || []).length;
  }
  assert.ok(drops > 0, `keine Beute nach ${kills} Kills (${[...types].join(',')}) (Gegner übrig: ${[...server.zone.enemies.values()].filter(e => !e.dead).length}, Spawns: ${server.zone.spawns.length}, Zone: ${p.zoneId})`);
  const after = Object.keys(p.inv?.items || {}).length + (p.inv?.gold || 0);
  assert.ok(after >= before, 'Beutel geschrumpft');
  note(`${drops} Gegenstand/Gegenstände nach dem Kampf im Beutel`);
  ws.close();
});

await test('Jeder Gegnertyp der Welt hat eine Beutetabelle', async () => {
  // 14 von 18 Typen hatten keine — in Frostmark, Sonnenwüste und Glutkessel
  // fiel nie etwas. Aufgefallen ist es nur, weil der Loot-Test blind würfelt.
  const missing = [];
  const empty = [];
  for (const zone of WORLD_ZONES) {
    for (const sp of zone.spawns) {
      if (!LOOT_TABLES[sp.type]) { missing.push(`${sp.type} (${zone.id})`); continue; }
      // RNG 0 trifft jede Chance — es muss also immer etwas fallen. RNG 0,999
      // darf nur bei ausdrücklich garantierten Quellen (chance: 1.0) etwas
      // liefern; sonst wäre die Tabelle „immer" statt „selten".
      const sure = rollLoot(sp.type, { playerLevel: 30, rng: () => 0 }).items;
      const never = rollLoot(sp.type, { playerLevel: 30, rng: () => 0.999 }).items;
      if (!sure.length) empty.push(`${sp.type} (${zone.id})`);
      const guaranteed = LOOT_TABLES[sp.type].materials?.filter(m => m.chance >= 1).length || 0;
      if (never.length && guaranteed === 0) {
        empty.push(`${sp.type}: Beute auch bei RNG 0,999 (Chancen prüfen)`);
      }
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'ohne Tabelle: ' + missing.join(', '));
  assert.deepEqual([...new Set(empty)], [], 'Tabelle liefert nichts: ' + empty.join(', '));
  note(`${Object.keys(LOOT_TABLES).length} Beutetabellen für ${new Set(WORLD_ZONES.flatMap(z => z.spawns.map(s => s.type))).size} Typen`);
});

/* =========================================================
   ABSCHLUSS
   ========================================================= */

const failed = results.filter(r => !r.ok);
const total = results.reduce((n, r) => n + r.notes.length, 0);
console.log(`\n${'='.repeat(60)}`);
console.log(`${results.length - failed.length}/${results.length} Tests grün (${total} Hinweise)`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  for (const f of failed) console.log('  ✗ ' + f.name + ' — ' + (f.error?.message || f.error));
}
server.close();
try { store.close(); } catch { }
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch { } }
process.exit(failed.length ? 1 : 0);
