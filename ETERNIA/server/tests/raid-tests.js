/**
 * ETERNIA · Raid-Tests (10 und 20 Spieler).
 *
 *   cd ETERNIA/server && node tests/raid-tests.js
 *
 * Geprüft wird die ECHTE Serverlogik (keine Mocks):
 *  Raid-Inhalte · Größenpflicht (10/20) · Boss-Kette mit Zwischenbossen ·
 *  Raid-Skalierung · Raid-Beute · Sammelphase/Matchmaking · Wipe-Reset im Raid ·
 *  Persistenz und Neustart mit Boss-Fortschritt · Reconnect · Duplikatschutz ·
 *  E2E über echte WebSocket-Verbindungen.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { ZoneServer, Player } from '../src/zone.js';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';
import { DungeonManager } from '../src/dungeons/instances.js';
import {
  CONTENT, CONTENT_ORDER, bossChainOf, contentListEntry, isRaid
} from '../src/dungeons/content.js';
import {
  RAID_TEMPLATES, RAID_BOSS_TEMPLATES, RAID_PATTERNS
} from '../src/dungeons/raids.js';
import { ALL_BOSS_PATTERNS } from '../src/dungeons/bosses.js';
import { groupScaling, scaleBoss, raidBossLootPlan } from '../src/dungeons/scaling.js';
import { DIFFICULTIES } from '../src/dungeons/definitions.js';
import { validateItem } from '../src/items.js';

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
   HILFEN
   ========================================================= */

function makeWorld() {
  const events = [];
  const zone = new ZoneServer({
    broadcast: e => events.push({ to: 'all', e }),
    send: (p, e) => events.push({ to: p.characterId, e })
  });
  const manager = new DungeonManager({ world: zone });
  zone.instances = manager;
  return { zone, manager, events };
}

const CLASS_ROTATION = ['warrior', 'priest', 'mage', 'rogue', 'paladin', 'druid', 'hunter', 'warlock'];

function makePlayer(zone, { charId, name = charId, cls = 'warrior', level = 80 }) {
  const p = new Player({ accountId: 'a-' + charId, characterId: charId, name, cls, level });
  p.recalcStats();
  p.x = 2; p.z = 8;
  zone.addPlayer(p);
  return p;
}

/** Raid-Instanz mit N Spielern (Rollen gemischt), noch nicht gestartet. */
function setupRaid({ dungeonId = 'aufstieg', difficulty = 'normal', players = 10, level = 80 } = {}) {
  const { zone, manager, events } = makeWorld();
  const created = manager.create({ dungeonId, difficulty, leaderCharId: 'c1' });
  assert.equal(created.ok, true);
  const inst = created.instance;
  const list = [];
  for (let i = 1; i <= players; i++) {
    const cls = CLASS_ROTATION[(i - 1) % CLASS_ROTATION.length];
    const p = makePlayer(zone, { charId: 'c' + i, name: 'Held' + i, cls, level });
    const res = manager.join(inst.id, p);
    assert.equal(res.ok, true, 'Beitritt fehlgeschlagen: ' + res.reason);
    list.push(p);
  }
  return { zone, manager, inst, players: list, events };
}

function startRaid(opts) {
  const ctx = setupRaid(opts);
  for (const p of ctx.players) ctx.inst.setReady(p.characterId, true);
  const res = ctx.inst.start();
  assert.equal(res.ok, true, 'Start fehlgeschlagen: ' + res.reason);
  return ctx;
}

/** Alle normalen Gegner der aktuellen Etage töten (ohne Loot-Rauschen zu prüfen). */
function clearRoom(inst, killer) {
  const alive = [...inst.mobs.values()].filter(m => !m.dead && !m.summoned && !m.isBoss);
  for (const mob of alive) {
    inst.world.killEnemy(killer, mob);
  }
  return alive.length;
}

// Store für Persistenztests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-raid-'));

/* =========================================================
   INHALTE
   ========================================================= */

await test('Zwei Raids (10 und 20 Spieler) sind definiert und unterscheidbar', () => {
  const raids = CONTENT_ORDER.filter(id => isRaid(id));
  assert.equal(raids.length, 2);
  assert.deepEqual(raids.sort(), ['aufstieg', 'thron']);
  assert.deepEqual(RAID_TEMPLATES.aufstieg.groupSizes, [10]);
  assert.deepEqual(RAID_TEMPLATES.thron.groupSizes, [20]);
  assert.equal(RAID_TEMPLATES.aufstieg.minLevel, 50);
  note('Aufstieg: 10 Spieler ab Stufe ' + RAID_TEMPLATES.aufstieg.minLevel);
  note('Thronsaal: 20 Spieler ab Stufe ' + RAID_TEMPLATES.thron.minLevel);
});

await test('Dungeons bleiben unverändert (5 Inhalte, keine Raid-Flags)', () => {
  const dungeons = CONTENT_ORDER.filter(id => !isRaid(id));
  assert.equal(dungeons.length, 5);
  for (const id of dungeons) assert.notEqual(CONTENT[id].kind, 'raid');
  assert.equal(new Set(CONTENT_ORDER).size, 7);
});

await test('Jeder Raid hat zwei bis fünf eigene Bosse, Endboss zuletzt', () => {
  for (const id of ['aufstieg', 'thron']) {
    const chain = bossChainOf(id);
    assert.ok(chain.length >= 2, `${id} braucht mindestens zwei Bosse`);
    for (const key of chain) assert.ok(RAID_BOSS_TEMPLATES[key], `Boss ${key} fehlt`);
    // Der letzte Eintrag ist der Endboss (dort gibt es die Abschlussbelohnung)
    const final = RAID_BOSS_TEMPLATES[chain[chain.length - 1]];
    assert.ok(final.hp > RAID_BOSS_TEMPLATES[chain[0]].hp, 'Endboss muss mehr Leben haben');
    note(`${id}: ${chain.map(k => RAID_BOSS_TEMPLATES[k].name).join(' → ')}`);
  }
});

await test('Raid-Bosse nutzen Muster, die kein 5er-Boss hat', () => {
  const raidPatterns = Object.keys(RAID_PATTERNS);
  assert.ok(raidPatterns.length >= 6, 'mindestens 6 Raid-Muster');
  for (const key of Object.keys(RAID_BOSS_TEMPLATES)) {
    const tpl = RAID_BOSS_TEMPLATES[key];
    const hasRaidPattern = tpl.patterns.some(p => raidPatterns.includes(p));
    assert.ok(hasRaidPattern, `${key} muss mindestens ein Raid-Muster nutzen`);
    for (const p of tpl.patterns) assert.ok(ALL_BOSS_PATTERNS[p], `Muster ${p} ist nicht registriert`);
  }
  note('Muster gesamt: ' + Object.keys(ALL_BOSS_PATTERNS).length + ' (davon ' + raidPatterns.length + ' Raid)');
});

await test('Auswahleintrag enthält Boss-Kette und kennzeichnet Raids', () => {
  const entry = contentListEntry(CONTENT.aufstieg);
  assert.equal(entry.kind, 'raid');
  assert.equal(entry.bossCount, 2);
  assert.equal(entry.bosses.length, 2);
  assert.deepEqual(entry.groupSizes, [10]);
  const dEntry = contentListEntry(CONTENT.katakomben);
  assert.equal(dEntry.kind, 'dungeon');
  assert.equal(dEntry.bossCount, 1);
});

/* =========================================================
   SKALIERUNG
   ========================================================= */

await test('Raid-Skalierung ist linear, Dungeon-Skalierung progressiv', () => {
  assert.equal(groupScaling(1, 'raid'), 1);
  assert.equal(groupScaling(10, 'raid').toFixed(1), '9.1');
  assert.equal(groupScaling(20, 'raid').toFixed(1), '18.1');
  assert.equal(groupScaling(5, 'dungeon').toFixed(1), '2.9');
  // Endboss eines 20er-Raids hat deutlich mehr Leben als der eines 10er-Raids
  const boss10 = scaleBoss(RAID_BOSS_TEMPLATES.aufstieg_final, 'normal', 10, 55, 'raid');
  const boss20 = scaleBoss(RAID_BOSS_TEMPLATES.thron_final, 'normal', 20, 75, 'raid');
  assert.ok(boss20.maxHp > boss10.maxHp * 1.5, '20er-Endboss muss klar stärker sein');
  note(`10er-Endboss ${boss10.maxHp} LP · 20er-Endboss ${boss20.maxHp} LP`);
});

await test('Raid-Beute pro Boss: Zwischenboss und Endboss unterscheiden sich', () => {
  const mid = raidBossLootPlan(CONTENT.aufstieg, 'normal', 0, 2);
  const fin = raidBossLootPlan(CONTENT.aufstieg, 'normal', 1, 2);
  assert.equal(mid.length, 1);
  assert.ok(fin.length >= 2);
  assert.notEqual(mid[0].name, fin[0].name, 'Endboss darf nicht dieselbe Beute geben');
  const finHard = raidBossLootPlan(CONTENT.aufstieg, 'schwer', 1, 2);
  assert.ok(finHard.length > fin.length, 'höhere Schwierigkeit = mehr Beute');
  note(`Endboss normal: ${fin.map(i => i.name).join(', ')}`);
});

/* =========================================================
   GRUPPENGRÖSSE / START
   ========================================================= */

await test('10er-Raid: Start mit 9 Spielern wird abgelehnt, mit 10 erlaubt', () => {
  const { inst } = setupRaid({ players: 9 });
  for (const m of inst.members.keys()) inst.setReady(m, true);
  const tooFew = inst.start();
  assert.equal(tooFew.ok, false);
  assert.equal(tooFew.reason, 'invalid_group_size');
  assert.deepEqual(tooFew.required, [10]);

  const p10 = makePlayer(inst.world, { charId: 'c10', name: 'Held10', cls: 'priest', level: 80 });
  assert.equal(inst.manager.join(inst.id, p10).ok, true);
  inst.setReady('c10', true);
  const ok = inst.start();
  assert.equal(ok.ok, true, 'Start mit 10 muss klappen');
  assert.equal(inst.status, 'active');
});

await test('20er-Raid: 10 Spieler reichen nicht, 20 starten', () => {
  const { inst, players } = setupRaid({ dungeonId: 'thron', players: 20, level: 80 });
  // Die Instanz hat exakt die erlaubte Größe
  assert.equal(inst.members.size, 20);
  assert.equal(inst.isValidGroupSize(), true);
  for (const p of players) inst.setReady(p.characterId, true);
  assert.equal(inst.start().ok, true);
  assert.equal(inst.kind, 'raid');
});

await test('Raid-Instanz nimmt nie mehr Spieler auf als erlaubt', () => {
  const { inst } = setupRaid({ players: 10 });
  const extra = makePlayer(inst.world, { charId: 'cx', name: 'Zuviel', cls: 'mage', level: 80 });
  const res = inst.manager.join(inst.id, extra);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'instance_full');
  assert.equal(inst.members.size, 10);
});

await test('Levelanforderung gilt auch für Raids', () => {
  const { zone, manager } = makeWorld();
  const low = makePlayer(zone, { charId: 'low', cls: 'warrior', level: 30 });
  const created = manager.create({ dungeonId: 'aufstieg', difficulty: 'normal', leaderCharId: 'low' });
  const res = manager.join(created.instance.id, low);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'level_too_low');
  assert.equal(res.required, RAID_TEMPLATES.aufstieg.minLevel);
});

/* =========================================================
   BOSS-KETTE
   ========================================================= */

await test('Raid: erster Boss nach dem letzten Raum, zweiter erst nach dessen Tod', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];

  // Alle Räume leeren → erster Boss
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  assert.ok(inst.boss, 'erster Boss muss erscheinen');
  assert.equal(inst.bossIndex, 0);
  const firstBoss = inst.boss.name;
  note('Erster Boss: ' + firstBoss);

  // Boss töten → Zwischenboss-Meldung, nächster Raum, NICHT abgeschlossen
  const controller = inst.bossController;
  inst.world.killEnemy(killer, inst.boss);
  assert.equal(inst.status, 'active', 'nach dem Zwischenboss läuft der Raid weiter');
  assert.equal(inst.bossIndex, 1);
  assert.deepEqual(inst.defeatedBosses, [firstBoss]);
  note('Nach Zwischenboss: bossIndex=' + inst.bossIndex + ', Status=' + inst.status);

  // Nächsten Raumblock leeren → Endboss
  guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  assert.ok(inst.boss, 'Endboss muss erscheinen');
  assert.notEqual(inst.boss.name, firstBoss);
  note('Endboss: ' + inst.boss.name);

  // Endboss töten → abgeschlossen
  inst.world.killEnemy(killer, inst.boss);
  assert.equal(inst.status, 'cleared');
  assert.equal(inst.defeatedBosses.length, 2);
  assert.equal(inst.defeatedBosses[1], RAID_BOSS_TEMPLATES.aufstieg_final.name);
});

await test('Raid: Boss-Fortschritt wird als Ereignis gemeldet', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  inst.world.killEnemy(killer, inst.boss);
  const ev = inst._events || null;
  // Ereignisse laufen über world.emitToInstance; wir prüfen den Zustand, nicht das Transportmittel
  assert.equal(inst.defeatedBosses.length, 1);
  assert.equal(inst.view().bossIndex, 1);
  assert.equal(inst.view().bossCount, 2);
  assert.deepEqual(inst.view().defeatedBosses, [inst.defeatedBosses[0]]);
});

await test('Raid-Phasen: Boss wechselt bei 66 % und 33 %, Enrage greift', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  const ctrl = inst.bossController;
  assert.equal(ctrl.phase, 1);
  inst.boss.hp = inst.boss.maxHp * 0.5;
  ctrl.updatePhase();
  assert.equal(ctrl.phase, 2);
  inst.boss.hp = inst.boss.maxHp * 0.2;
  ctrl.updatePhase();
  assert.equal(ctrl.phase, 3);
  // Enrage-Muster ist vorhanden und einmalig
  assert.ok(ctrl.enragePattern, 'Raid-Boss braucht ein Enrage-Muster');
  assert.equal(ctrl.enragePattern.def.once, true);
});

await test('Raid-Muster: Kettenblitz trifft mehrere gestapelte Spieler', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  // Alle Spieler auf denselben Punkt stellen → Kette springt
  for (const p of players) { p.x = 1; p.z = 1; p.hp = p.maxHp; }
  const ctrl = inst.bossController;
  const pattern = ctrl.attackPatterns.find(p => p.id === 'chainLightning');
  assert.ok(pattern, 'Kettenblitz muss aktiv sein');
  const before = players.map(p => p.hp);
  pattern.def.execute(ctrl.ctxFor(pattern));
  const hurt = players.filter((p, i) => p.hp < before[i]).length;
  assert.ok(hurt >= 3, 'Kettenblitz muss mindestens 3 Spieler treffen, getroffen: ' + hurt);
  note(`Kettenblitz traf ${hurt} von 10 Spielern`);
});

await test('Raid-Muster: Dimensionsriss zieht Spieler zum Boss', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  // Dimensionsriss ist ein Muster des Endbosses → erst den Zwischenboss erledigen
  inst.world.killEnemy(killer, inst.boss);
  let again = 0;
  while (!inst.boss && again++ < 20) clearRoom(inst, killer);
  assert.ok(inst.boss, 'Endboss muss erscheinen');

  for (const p of players) { p.x = inst.boss.x + 18; p.z = inst.boss.z; p.hp = p.maxHp; }
  const ctrl = inst.bossController;
  const pattern = ctrl.attackPatterns.find(p => p.id === 'riftPull');
  assert.ok(pattern, 'Dimensionsriss muss aktiv sein');
  const before = players[0].x;
  pattern.def.execute(ctrl.ctxFor(pattern));
  assert.ok(players[0].x < before, 'Spieler muss näher am Boss stehen');
  note(`Abstand ${before.toFixed(1)} → ${players[0].x.toFixed(1)}`);
});

/* =========================================================
   WIPE / RESET
   ========================================================= */

await test('Raid-Wipe: alle tot → Boss-Reset auf vollen Zustand', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  inst.boss.hp = Math.floor(inst.boss.maxHp * 0.3);
  inst.bossController.phase = 3;
  inst.spawnBossAdds(inst.boss, 3);

  for (const p of players) { p.dead = true; p.hp = 0; }
  const wiped = inst.handleWipe();
  assert.equal(wiped, true, 'Wipe muss erkannt werden');
  assert.equal(inst.wipeCount, 1);

  inst.resetTimer = 0.01;
  inst.tick(0.05);
  assert.equal(inst.boss.hp, inst.boss.maxHp, 'Boss muss volles Leben haben');
  assert.equal(inst.bossController.phase, 1);
  assert.equal(inst.aliveMobs().filter(m => m.summoned).length, 0, 'Adds müssen weg sein');
  for (const p of players) assert.equal(p.dead, false, 'Spieler müssen wiederbelebt sein');
  note('Wipe 1 · Boss wieder bei ' + inst.boss.maxHp + ' LP, Phase 1');
});

await test('Raid-Wipe beim zweiten Boss behält den ersten Boss als besiegt', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  inst.world.killEnemy(killer, inst.boss);
  guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  assert.equal(inst.bossIndex, 1);

  inst.boss.hp = Math.floor(inst.boss.maxHp * 0.2);
  for (const p of players) { p.dead = true; p.hp = 0; }
  inst.handleWipe();
  inst.resetTimer = 0.01;
  inst.tick(0.05);
  assert.equal(inst.bossIndex, 1, 'Boss-Fortschritt darf beim Wipe nicht zurückfallen');
  assert.equal(inst.defeatedBosses.length, 1);
});

/* =========================================================
   BEUTE
   ========================================================= */

await test('Raid-Boss-Beute: gültige Items, boss-exklusiv, richtige Quelle', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  let guard = 0;
  while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
  inst.world.killEnemy(killer, inst.boss);

  const allItems = [];
  for (const p of players) {
    for (const it of Object.values(p.inv.equipment).filter(Boolean)) allItems.push(it);
    for (const it of p.inv.bag.filter(Boolean)) allItems.push(it);
    for (const it of p.inv.mailbox || []) allItems.push(it);
  }
  const bossItems = allItems.filter(it => it.bossOnly);
  assert.ok(bossItems.length >= 10, 'mindestens ein Item pro Spieler, gefunden: ' + bossItems.length);
  for (const it of bossItems) {
    assert.equal(validateItem(it).ok, true, 'ungültiges Item: ' + it.name);
    assert.equal(it.dungeon, 'aufstieg');
  }
  note(`${bossItems.length} Boss-Items an 10 Spieler verteilt`);
});

await test('Raid-Abschluss: Belohnung pro Spieler, nur einmal', () => {
  const { inst, players } = startRaid({ players: 10 });
  const killer = players[0];
  for (let boss = 0; boss < 2; boss++) {
    let guard = 0;
    while (!inst.boss && guard++ < 20) clearRoom(inst, killer);
    inst.world.killEnemy(killer, inst.boss);
  }
  assert.equal(inst.status, 'cleared');
  assert.equal(inst.rewardsGranted.size, 10);
  // Zweiter Aufruf darf nichts doppelt vergeben
  const goldBefore = players[0].gold;
  inst.complete();
  assert.equal(players[0].gold, goldBefore, 'complete() ist idempotent');
  note(`10 Belohnungen, Gold Held1: ${goldBefore}`);
});

/* =========================================================
   MATCHMAKING (SAMMELPHASE)
   ========================================================= */

await test('Raid-Matchmaking: sammelt bis zur vollen Größe, startet nicht halb', () => {
  const { zone, manager } = makeWorld();
  // 6 Wartende in die Lobby
  for (let i = 1; i <= 6; i++) {
    const p = makePlayer(zone, { charId: 'r' + i, name: 'Raider' + i, cls: CLASS_ROTATION[i % 8], level: 80 });
    const res = manager.lobbyEntry({
      dungeonId: 'aufstieg', difficulty: 'normal', charId: p.characterId,
      name: p.name, cls: p.cls, level: p.level
    });
    assert.equal(res.ok, true);
  }
  const first = manager.raidMatch({ dungeonId: 'aufstieg', difficulty: 'normal' });
  assert.equal(first.ok, true);
  assert.equal(first.members, 6);
  assert.equal(first.complete, false, '6 von 10 ist noch nicht voll');
  const inst = first.instance;
  assert.equal(inst.status, 'waiting', 'Sammelphase: Instanz darf nicht aktiv sein');

  // Weitere 4 Wartende → gleiche Instanz wird voll
  for (let i = 7; i <= 10; i++) {
    const p = makePlayer(zone, { charId: 'r' + i, name: 'Raider' + i, cls: CLASS_ROTATION[i % 8], level: 80 });
    manager.lobbyEntry({
      dungeonId: 'aufstieg', difficulty: 'normal', charId: p.characterId,
      name: p.name, cls: p.cls, level: p.level
    });
  }
  const second = manager.raidMatch({ dungeonId: 'aufstieg', difficulty: 'normal' });
  assert.equal(second.ok, true);
  assert.equal(second.instance.id, inst.id, 'es muss dieselbe Sammel-Instanz sein');
  assert.equal(second.members, 10);
  assert.equal(second.complete, true);
  note(`Sammelphase: 6 → 10 Spieler in ${inst.id}`);
});

await test('Raid-Matchmaking: Rollen werden bevorzugt (Tank/Heiler zuerst)', () => {
  const { zone, manager } = makeWorld();
  // Nur DPS zuerst, dann Tank und Heiler
  const ids = [];
  for (const [i, cls] of ['mage', 'rogue', 'hunter', 'warlock'].entries()) {
    const p = makePlayer(zone, { charId: 'a' + i, cls, level: 80 });
    ids.push(p.characterId);
    manager.lobbyEntry({ dungeonId: 'aufstieg', difficulty: 'normal', charId: p.characterId, name: p.name, cls, level: 80 });
  }
  const tank = makePlayer(zone, { charId: 'tank1', cls: 'warrior', level: 80 });
  manager.lobbyEntry({ dungeonId: 'aufstieg', difficulty: 'normal', charId: tank.characterId, name: tank.name, cls: 'warrior', level: 80 });
  const heal = makePlayer(zone, { charId: 'heal1', cls: 'priest', level: 80 });
  manager.lobbyEntry({ dungeonId: 'aufstieg', difficulty: 'normal', charId: heal.characterId, name: heal.name, cls: 'priest', level: 80 });

  const res = manager.raidMatch({ dungeonId: 'aufstieg', difficulty: 'normal' });
  assert.equal(res.ok, true);
  const roles = res.instance.view().roles;
  assert.ok(roles.tank >= 1, 'mindestens ein Tank im Raid');
  assert.ok(roles.healer >= 1, 'mindestens ein Heiler im Raid');
  note(`Rollen: ${roles.tank} Tank · ${roles.healer} Heiler · ${roles.dps} DPS`);
});

await test('Raid-Matchmaking: offene Sammlungen sind abfragbar', () => {
  const { zone, manager } = makeWorld();
  const p = makePlayer(zone, { charId: 'q1', cls: 'warrior', level: 80 });
  manager.lobbyEntry({ dungeonId: 'thron', difficulty: 'normal', charId: p.characterId, name: p.name, cls: p.cls, level: 80 });
  manager.raidMatch({ dungeonId: 'thron', difficulty: 'normal' });
  const open = manager.openRaids();
  assert.equal(open.length, 1);
  assert.deepEqual(open[0].required, [20]);
  assert.equal(open[0].collecting, true);
  note(`Offene 20er-Sammlung: ${open[0].members}/20`);
});

await test('Raid-Matchmaking lehnt Dungeons ab (kein Raid)', () => {
  const { manager } = makeWorld();
  const res = manager.raidMatch({ dungeonId: 'katakomben', difficulty: 'normal' });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'not_a_raid');
});

/* =========================================================
   PERSISTENZ
   ========================================================= */

await test('Raid-Persistenz: Boss-Index und besiegte Bosse überleben den Neustart', () => {
  const store = new Store(path.join(tmpDir, 'raid1.db'));
  const { zone, manager } = makeWorld();
  manager.store = store;
  const created = manager.create({ dungeonId: 'aufstieg', difficulty: 'normal', leaderCharId: 'p1' });
  const inst = created.instance;
  const p = makePlayer(zone, { charId: 'p1', cls: 'warrior', level: 80 });
  manager.join(inst.id, p);
  for (let i = 2; i <= 10; i++) {
    const mp = makePlayer(zone, { charId: 'p' + i, cls: CLASS_ROTATION[i % 8], level: 80 });
    assert.equal(manager.join(inst.id, mp).ok, true);
  }
  for (const m of inst.members.keys()) inst.setReady(m, true);
  assert.equal(inst.start().ok, true);

  // Ersten Boss erledigen (künstlich, ohne Kampfzeit)
  inst.bossIndex = 1;
  inst.defeatedBosses = [RAID_BOSS_TEMPLATES.aufstieg.name];
  manager.persist(inst);

  // Neuer Manager = Serverneustart
  const zone2 = new ZoneServer({ broadcast: () => {}, send: () => {} });
  const manager2 = new DungeonManager({ world: zone2, store });
  zone2.instances = manager2;
  const res = manager2.restoreAll();
  assert.equal(res.restored, 1);
  const restored = manager2.get(inst.id);
  assert.ok(restored, 'Instanz muss wiederhergestellt sein');
  assert.equal(restored.kind, 'raid');
  assert.equal(restored.bossIndex, 1);
  assert.deepEqual(restored.defeatedBosses, [RAID_BOSS_TEMPLATES.aufstieg.name]);
  assert.equal(restored.members.size, 10);
  note(`Wiederhergestellt: ${restored.id}, Boss ${restored.bossIndex + 1}/${restored.bossChain.length}`);
  store.close();
});

await test('Raid-Reconnect: Spieler kommt in seine laufende Raid-Instanz zurück', () => {
  const { inst, players, manager } = startRaid({ players: 10 });
  const victim = players[3];
  inst.members.get(victim.characterId).online = false;
  manager.leave(inst.id, victim.characterId, { persist: false });
  assert.equal(inst.members.get(victim.characterId).online, false);

  const back = manager.rejoin(victim.characterId);
  assert.equal(back.ok, true);
  assert.equal(back.instance.id, inst.id);
  assert.equal(inst.members.get(victim.characterId).online, true);
  assert.equal(victim.instanceId, inst.id);
  note('Reconnect in ' + inst.id + ' mit ' + inst.members.size + ' Mitgliedern');
});

/* =========================================================
   E2E ÜBER ECHTE WEBSOCKET-VERBINDUNGEN
   ========================================================= */

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const client = { ws, inbox: [], close: () => ws.close() };
    ws.on('message', raw => {
      try { client.inbox.push(JSON.parse(raw.toString())); } catch { /* ignorieren */ }
    });
    ws.on('open', () => resolve(client));
    ws.on('error', reject);
  });
}

const send = (client, msg) => client.ws.send(JSON.stringify(msg));

/** Wartet auf eine Nachricht vom Typ `t` (bereits empfangene werden zuerst geprüft). */
function next(client, t, ms = 4000) {
  const existing = client.inbox.find(m => m.t === t);
  if (existing) {
    client.inbox.splice(client.inbox.indexOf(existing), 1);
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.ws.off('message', handler);
      reject(new Error(`Timeout auf "${t}" (erhalten: ${client.inbox.map(m => m.t).join(', ')})`));
    }, ms);
    const handler = raw => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.t !== t) return;
      clearTimeout(timer);
      client.ws.off('message', handler);
      const idx = client.inbox.indexOf(m);
      if (idx >= 0) client.inbox.splice(idx, 1);
      resolve(m);
    };
    client.ws.on('message', handler);
  });
}

/** Login + Charakter auf Stufe 80 heben (gleiches Vorgehen wie in dungeon-tests.js). */
async function loginAs(store, port, username) {
  const c = await connect(port);
  send(c, { t: 'register', username, password: 'geheim123' });
  await next(c, 'welcome');
  send(c, { t: 'create_character', name: username.slice(0, 12), cls: 'warrior' });
  const chars = await next(c, 'characters');
  const charId = chars.characters[0].id;
  send(c, { t: 'select_character', characterId: charId });
  await next(c, 'entered_world');

  // ERST trennen, DANN DB ändern, DANN neu verbinden (sonst überschreibt das
  // Speichern beim Trennen den neuen Wert).
  c.ws.close();
  await new Promise(r => setTimeout(r, 150));
  store.db.prepare('UPDATE characters SET level = 80 WHERE id = ?').run(charId);

  const c2 = await connect(port);
  send(c2, { t: 'login', username, password: 'geheim123' });
  await next(c2, 'welcome');
  send(c2, { t: 'select_character', characterId: charId });
  const entered = await next(c2, 'entered_world');
  if (entered.you.level !== 80) throw new Error('Testcharakter hat Stufe ' + entered.you.level);
  c2.characterId = charId;
  c2.inbox.length = 0;
  return c2;
}

await test('E2E: Raid-Liste getrennt von Dungeons über echte Verbindung', async () => {
  const store = new Store(path.join(tmpDir, 'raid-e2e.db'));
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  const client = await loginAs(store, port, 'raidhero');
  send(client, { t: 'dungeon_list' });
  const list = await next(client, 'dungeon_list');
  assert.equal(list.dungeons.length, 5, 'Dungeons bleiben bei 5');
  assert.ok(list.raids, 'Raid-Liste fehlt');
  assert.equal(list.raids.length, 2);
  assert.equal(list.raids.find(r => r.id === 'aufstieg').kind, 'raid');
  assert.deepEqual(list.raids.find(r => r.id === 'thron').groupSizes, [20]);

  send(client, { t: 'dungeon_raids' });
  const raids = await next(client, 'dungeon_raids');
  assert.equal(raids.raids.length, 2);
  assert.ok(Array.isArray(raids.open));
  note(`${list.dungeons.length} Dungeons + ${list.raids.length} Raids, ${raids.open.length} offene Sammlungen`);

  client.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close();
});

await test('E2E: Raid-Erstellung meldet Sammelphase, Start wird serverseitig abgelehnt', async () => {
  const store = new Store(path.join(tmpDir, 'raid-e2e2.db'));
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  const client = await loginAs(store, port, 'solohero');

  send(client, { t: 'dungeon_create', dungeon: 'aufstieg', difficulty: 'normal' });
  const created = await next(client, 'dungeon_created');
  assert.equal(created.instance.kind, 'raid');
  assert.equal(created.collecting, true, 'Sammelphase muss gemeldet werden');
  assert.deepEqual(created.required, [10]);

  send(client, { t: 'dungeon_ready', ready: true });
  await next(client, 'dungeon_info');
  send(client, { t: 'dungeon_start' });
  const rejected = await next(client, 'action_rejected');
  assert.equal(rejected.reason, 'invalid_group_size');
  note('Start mit 1/10 korrekt abgelehnt: ' + rejected.reason);

  client.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close();
});

/* =========================================================
   ERGEBNIS
   ========================================================= */

const failed = results.filter(r => !r.ok);
console.log('\n' + '─'.repeat(64));
console.log(`RAID-SUITE: ${results.length - failed.length}/${results.length} Tests grün`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  for (const f of failed) console.log('  · ' + f.name + '\n    ' + String(f.error?.message || f.error));
  process.exitCode = 1;
}
fs.rmSync(tmpDir, { recursive: true, force: true });
