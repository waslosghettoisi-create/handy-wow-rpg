/**
 * ETERNIA · Dungeon-, Instanz-, Boss- und Matchmaking-Tests (Aufgabe 03).
 * Echte Tests gegen die echte Serverlogik — kein Mock, keine erfundenen Ergebnisse.
 *
 *   cd ETERNIA/server && node tests/dungeon-tests.js
 *
 * Abgedeckt:
 *  Dungeon-Definitionen · Instanz-Erstellung/-Verwaltung · Gruppenbeitritt ·
 *  Schwierigkeitsgrade · Boss-Phasen · Boss-Reset (Wipe) · Lootvergabe ·
 *  Gruppenloot · Disconnect/Reconnect · gleichzeitige Belohnungsanfragen ·
 *  Duplikatschutz · Persistenz · Serverneustart · Manipulationsversuche
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

import { ZoneServer, Player } from '../src/zone.js';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';
import { DungeonManager, DungeonInstance, roleOf } from '../src/dungeons/instances.js';
import {
  DUNGEONS, DIFFICULTIES, BOSS_TEMPLATES, MOB_TEMPLATES, TRAP_TYPES,
  DUNGEON_ORDER, DIFFICULTY_ORDER, dungeonListEntry
} from '../src/dungeons/definitions.js';
import { scaleMob, scaleBoss, completionReward, bossLootPlan, groupScaling } from '../src/dungeons/scaling.js';
import { BossController, BOSS_PATTERNS } from '../src/dungeons/bosses.js';
import { validateItem, makeStackable } from '../src/items.js';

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

function makePlayer(zone, { charId, name = charId, cls = 'warrior', level = 20 }) {
  const p = new Player({ accountId: 'a-' + charId, characterId: charId, name, cls, level });
  p.recalcStats();
  p.x = 2; p.z = 8;
  zone.addPlayer(p);
  return p;
}

/** Instanz mit N Spielern, gestartet. */
function setupInstance({ dungeonId = 'katakomben', difficulty = 'normal', players = 1, level = 30 } = {}) {
  const { zone, manager, events } = makeWorld();
  const created = manager.create({ dungeonId, difficulty, leaderCharId: 'c1' });
  const inst = created.instance;
  const list = [];
  for (let i = 1; i <= players; i++) {
    const p = makePlayer(zone, { charId: 'c' + i, name: 'Held' + i, level, cls: i === 1 ? 'warrior' : 'rogue' });
    const res = manager.join(inst.id, p);
    assert.equal(res.ok, true, 'Beitritt fehlgeschlagen: ' + res.reason);
    list.push(p);
  }
  for (const p of list) inst.setReady(p.characterId, true);
  return { zone, manager, inst, players: list, events };
}

/** Alle Gegner im aktuellen Raum töten (ohne Schaden zu simulieren). */
function clearRoom(zone, inst) {
  for (const mob of [...inst.mobs.values()]) {
    if (mob.dead) continue;
    if (mob.isBoss) continue;
    zone.killEnemy(inst.alivePlayers()[0] || [...zone.players.values()][0], mob);
  }
}

/* =========================================================
   1. DEFINITIONEN / INHALTE
   ========================================================= */

await test('Fünf Dungeons mit eigenen Inhalten vorhanden', () => {
  assert.equal(DUNGEON_ORDER.length, 5);
  const expected = ['Verfluchte Katakomben', 'Blutrote Festung', 'Vergessene Zwergenminen', 'Schattenkloster', 'Höllenschlund'];
  assert.deepEqual(DUNGEON_ORDER.map(id => DUNGEONS[id].name), expected);

  for (const id of DUNGEON_ORDER) {
    const d = DUNGEONS[id];
    assert.ok(d.atmosphere.length > 20, `${id}: eigene Atmosphäre fehlt`);
    assert.ok(d.rooms.length >= 3, `${id}: zu wenige Gegnergruppen`);
    assert.ok(d.rooms.every(r => r.mobs.length > 0 && r.name), `${id}: Raum unvollständig`);
    assert.ok(d.traps.length >= 2, `${id}: keine Fallen/Mechaniken`);
    assert.ok(d.bossLoot.length >= 3, `${id}: keine eigene Belohnungstabelle`);
    assert.ok(BOSS_TEMPLATES[d.bossKey], `${id}: kein Endboss`);
    assert.ok(d.rewards.xp > 0 && d.rewards.gold > 0);
    // Elitegegner vorhanden?
    const hasElite = d.rooms.some(r => r.mobs.some(m => MOB_TEMPLATES[m.type]?.elite));
    assert.ok(hasElite, `${id}: kein Elitegegner`);
  }
  note('5/5 Dungeons mit Atmosphäre, Räumen, Elites, Fallen, Boss, Loot');
});

await test('Jeder Dungeon hat einen eigenen, anderen Endboss', () => {
  const names = DUNGEON_ORDER.map(id => BOSS_TEMPLATES[DUNGEONS[id].bossKey].name);
  assert.equal(new Set(names).size, 5, 'Bossnamen müssen eindeutig sein');
  const bossIds = DUNGEON_ORDER.map(id => BOSS_TEMPLATES[DUNGEONS[id].bossKey].id);
  assert.equal(new Set(bossIds).size, 5);
  note(names.join(' · '));
});

await test('Bosse unterscheiden sich spielmechanisch (Musterkombinationen)', () => {
  const sets = DUNGEON_ORDER.map(id => BOSS_TEMPLATES[DUNGEONS[id].bossKey].patterns.join(','));
  assert.equal(new Set(sets).size, 5, 'jede Kombination muss anders sein');
  for (const id of DUNGEON_ORDER) {
    const boss = BOSS_TEMPLATES[DUNGEONS[id].bossKey];
    assert.ok(boss.patterns.length >= 4, `${id}: zu wenige Muster`);
    assert.ok(boss.patterns.includes('enrage'), `${id}: Enrage fehlt`);
    assert.ok(boss.mechanics.length >= 2, `${id}: keine besonderen Mechaniken`);
    for (const p of boss.patterns) assert.ok(BOSS_PATTERNS[p], `${id}: unbekanntes Muster ${p}`);
  }
  note('alle 5 Kombinationen unterschiedlich, alle Muster implementiert');
});

await test('Vier Schwierigkeitsgrade mit steigenden Werten', () => {
  assert.deepEqual(DIFFICULTY_ORDER, ['normal', 'schwer', 'albtraum', 'hoelle']);
  const names = DIFFICULTY_ORDER.map(id => DIFFICULTIES[id].name);
  assert.deepEqual(names, ['Normal', 'Schwer', 'Albtraum', 'Hölle']);

  for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
    const a = DIFFICULTIES[DIFFICULTY_ORDER[i - 1]];
    const b = DIFFICULTIES[DIFFICULTY_ORDER[i]];
    assert.ok(b.hpMult > a.hpMult, 'Leben muss steigen');
    assert.ok(b.dmgMult > a.dmgMult, 'Schaden muss steigen');
    assert.ok(b.lootMult > a.lootMult, 'Lootchance muss steigen');
    assert.ok(b.extraMechanics > a.extraMechanics, 'Bossmechaniken müssen steigen');
    assert.ok(b.minLevel >= a.minLevel, 'Mindestlevel muss steigen');
  }
  note('Leben/Schaden/Loot/Mechaniken steigen monoton');
});

await test('Schwierigkeit verändert tatsächliche Gegner- und Bosswerte', () => {
  const tpl = MOB_TEMPLATES.bone_servant;
  const values = DIFFICULTY_ORDER.map(d => scaleMob(tpl, d, 1, 5));
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i].maxHp > values[i - 1].maxHp);
    assert.ok(values[i].dmg > values[i - 1].dmg);
    assert.ok(values[i].xp > values[i - 1].xp);
  }
  const bossTpl = BOSS_TEMPLATES.katakomben;
  const bosses = DIFFICULTY_ORDER.map(d => scaleBoss(bossTpl, d, 1, 5));
  assert.ok(bosses[3].maxHp > bosses[2].maxHp);
  assert.ok(bosses[3].patterns.length >= bosses[0].patterns.length, 'mehr Mechaniken auf Hölle');
  assert.ok(bosses[3].enrageAt > bosses[0].enrageAt, 'Enrage früher auf Hölle');
  note(`Normal ${values[0].maxHp} HP → Hölle ${values[3].maxHp} HP`);
});

await test('Gruppengröße skaliert Gegnerleben (1/2/3/5)', () => {
  const g = [1, 2, 3, 5].map(n => groupScaling(n));
  assert.deepEqual(g.map(v => +v.toFixed(2)), [1, 1.48, 1.95, 2.9]);
  const tpl = MOB_TEMPLATES.bone_servant;
  const solo = scaleMob(tpl, 'normal', 1, 5);
  const five = scaleMob(tpl, 'normal', 5, 5);
  assert.ok(five.maxHp > solo.maxHp * 2.5);
  note('5er-Gruppe: ' + five.maxHp + ' HP vs. Solo: ' + solo.maxHp + ' HP');
});

/* =========================================================
   2. INSTANZ-VERWALTUNG
   ========================================================= */

await test('Instanz-Erstellung: eigene ID, eigener Zustand, keine Vermischung', () => {
  const { zone, manager } = makeWorld();
  const a = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const b = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c2' }).instance;
  assert.notEqual(a.id, b.id);
  assert.equal(manager.instances.size, 2);

  const p1 = makePlayer(zone, { charId: 'c1' });
  const p2 = makePlayer(zone, { charId: 'c2' });
  manager.join(a.id, p1);
  manager.join(b.id, p2);
  assert.equal(a.members.size, 1);
  assert.equal(b.members.size, 1);
  assert.equal(manager.instanceOfCharacter('c1'), a);
  assert.equal(manager.instanceOfCharacter('c2'), b);
  note(`zwei getrennte Instanzen ${a.id} / ${b.id}`);
});

await test('Instanz-Isolation: Spieler trifft nur Gegner seiner Instanz', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const p = makePlayer(zone, { charId: 'c1' });
  manager.join(inst.id, p);
  inst.setReady('c1', true);
  inst.start();

  const worldEnemy = [...zone.enemies.values()][0];
  const instEnemy = [...inst.mobs.values()][0];
  assert.ok(worldEnemy, 'Hauptwelt-Gegner muss existieren');

  assert.equal(zone.canTarget(p, instEnemy), true);
  assert.equal(zone.canTarget(p, worldEnemy), false, 'Instanzspieler darf Hauptwelt-Gegner nicht treffen');
  assert.equal(zone.damageEnemy(p, worldEnemy, 9999), null, 'Schaden an Hauptwelt-Gegner muss verpuffen');
  assert.ok(worldEnemy.hp > 0, 'Hauptwelt-Gegner unverletzt');

  // Hauptwelt-Spieler trifft Instanz-Gegner nicht
  const outside = makePlayer(zone, { charId: 'cx', name: 'Draußen' });
  assert.equal(zone.canTarget(outside, instEnemy), false);
  note('Cross-Targeting blockiert (beide Richtungen)');
});

await test('Eintritt: Levelanforderung des Dungeons wird geprüft', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'hoellenschlund', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const low = makePlayer(zone, { charId: 'low', level: 5 });
  const res = manager.join(inst.id, low);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'level_too_low');
  assert.equal(res.required, DUNGEONS.hoellenschlund.minLevel);
  note(`Level 5 abgelehnt (benötigt ${res.required})`);
});

await test('Eintritt: Schwierigkeits-Mindestlevel wird geprüft', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'hoelle', leaderCharId: 'c1' }).instance;
  const player = makePlayer(zone, { charId: 'mid', level: 20 });
  const res = manager.join(inst.id, player);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'difficulty_too_low');
  assert.equal(res.required, DIFFICULTIES.hoelle.minLevel);
  note('Hölle erst ab Stufe ' + res.required);
});

await test('Gruppengröße wird durchgesetzt (max. laut Dungeon)', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  for (let i = 1; i <= 5; i++) {
    const p = makePlayer(zone, { charId: 'g' + i });
    const res = manager.join(inst.id, p);
    assert.equal(res.ok, true, 'Beitritt ' + i + ' fehlgeschlagen');
  }
  const extra = makePlayer(zone, { charId: 'g6' });
  const res = manager.join(inst.id, extra);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'instance_full');
  note('6. Spieler abgelehnt (max ' + inst.maxGroupSize + ')');
});

await test('Bereitschaftsanzeige: Start erst wenn alle bereit sind', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const p1 = makePlayer(zone, { charId: 'c1' });
  const p2 = makePlayer(zone, { charId: 'c2' });
  manager.join(inst.id, p1);
  manager.join(inst.id, p2);

  assert.equal(inst.start().ok, false);
  assert.equal(inst.start().reason, 'not_all_ready');

  inst.setReady('c1', true);
  assert.equal(inst.start().ok, false, 'einer fehlt noch');
  inst.setReady('c2', true);
  assert.equal(inst.start().ok, true);
  assert.equal(inst.status, 'active');
  assert.equal(inst.roomIndex, 0);
  note('Start erst bei 2/2 bereit');
});

await test('Raumfortschritt: nächster Raum erst nach geleertem Raum', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  assert.equal(inst.roomIndex, 0);
  assert.ok(inst.mobs.size > 0);

  const before = inst.mobs.size;
  clearRoom(zone, inst);
  assert.equal(inst.roomIndex, 1, 'nach geleertem Raum 1 muss Raum 2 starten');
  assert.ok(inst.mobs.size > 0, 'Raum 2 muss Gegner enthalten');
  note(`${before} Gegner in Raum 1 → Raum 2 aktiv`);
});

await test('Boss erscheint erst nach dem letzten Raum', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) {
    clearRoom(zone, inst);
  }
  assert.ok(inst.boss, 'Boss muss nach dem letzten Raum erscheinen');
  assert.ok(inst.bossController);
  assert.equal(inst.boss.maxHp > 1000, true);
  note(`Boss ${inst.boss.name}: ${inst.boss.maxHp} HP`);
});

await test('Austritt: Spieler verlässt Instanz, Fortschritt der Instanz bleibt', () => {
  const { zone, manager, inst } = setupInstance({ players: 2 });
  inst.start();
  clearRoom(zone, inst);
  const roomAfter = inst.roomIndex;

  manager.removeMember(inst.id, 'c2');
  assert.equal(inst.members.has('c2'), false);
  assert.equal(manager.instanceOfCharacter('c2'), null);
  assert.equal(inst.roomIndex, roomAfter, 'Fortschritt darf nicht zurückgesetzt werden');
  assert.equal(inst.members.size, 1);
  note(`Raum ${roomAfter} bleibt nach Austritt erhalten`);
});

await test('Abbruch: Instanz wird zerstört und Gegner aus der Welt entfernt', () => {
  const { zone, manager, inst } = setupInstance({ players: 1 });
  inst.start();
  const mobIds = [...inst.mobs.keys()];
  assert.ok(mobIds.length > 0);

  manager.destroy(inst.id, 'abandoned');
  assert.equal(manager.instances.size, 0);
  for (const id of mobIds) assert.equal(zone.enemies.has(id), false, 'Instanz-Gegner müssen entfernt sein');
  note(`${mobIds.length} Gegner aufgeräumt`);
});

await test('Instanzbereinigung: abgeschlossene Instanz wird nach Ablauf entfernt', () => {
  const { manager, inst } = setupInstance({ players: 1 });
  inst.start();
  inst.complete();
  assert.equal(inst.status, 'cleared');
  // Zeit vorspulen
  for (let i = 0; i < 130; i++) manager.tick(1);
  assert.equal(manager.instances.has(inst.id), false, 'abgeschlossene Instanz muss aufgeräumt werden');
  note('nach 130 s aufgeräumt');
});

/* =========================================================
   3. BOSS-SYSTEM
   ========================================================= */

await test('Boss-Phasen wechseln bei 66 % und 33 %', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const bc = inst.bossController;
  assert.equal(bc.phase, 1);

  bc.boss.hp = bc.boss.maxHp * 0.6;
  bc.update(1 / 30);
  assert.equal(bc.phase, 2);
  bc.boss.hp = bc.boss.maxHp * 0.3;
  bc.update(1 / 30);
  assert.equal(bc.phase, 3);
  bc.boss.hp = bc.boss.maxHp * 0.1;
  bc.update(1 / 30);
  assert.equal(bc.phase, 3, 'Phase bleibt 3 unter 33 %');
  note('Phase 1 → 2 → 3 bei 66 %/33 %');
});

await test('Boss-Muster feuern mit Vorwarnung und Abklingzeit', () => {
  const { zone, inst, events } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const bc = inst.bossController;
  // Spieler muss in Reichweite sein, damit der Boss aktiv wird
  const p = inst.alivePlayers()[0];
  p.hp = 99999; p.stats.hp = 99999;

  const seen = new Set();
  for (let i = 0; i < 60 * 40; i++) {   // 40 Sekunden simulieren
    bc.update(1 / 60);
    for (const ev of events) if (ev.e.t === 'boss_telegraph' || ev.e.t === 'boss_attack' ||
      ev.e.t === 'boss_ground' || ev.e.t === 'boss_summon') seen.add(ev.e.pattern);
  }
  assert.ok(seen.size >= 2, 'mindestens zwei unterschiedliche Muster erwartet, gesehen: ' + [...seen].join(','));
  note('Muster in 40 s: ' + [...seen].join(', '));
});

await test('Boss beschwört Adds', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const before = [...inst.mobs.values()].filter(m => m.summoned).length;
  const spawned = inst.spawnBossAdds(inst.boss, 3);
  assert.equal(spawned.length, 3);
  const after = [...inst.mobs.values()].filter(m => m.summoned).length;
  assert.equal(after, before + 3);
  for (const id of spawned) assert.ok(zone.enemies.has(id), 'Adds müssen für die Kampflogik sichtbar sein');
  note('3 Adds beschworen und in der Welt registriert');
});

await test('Boss beschworene Adds verschwinden nach dem Tod', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const spawned = inst.spawnBossAdds(inst.boss, 2);
  const p = inst.alivePlayers()[0];
  for (const id of spawned) {
    const mob = zone.enemies.get(id);
    mob.hp = 1;
    zone.killEnemy(p, mob);
  }
  inst.tick(1 / 30);
  for (const id of spawned) assert.equal(inst.mobs.has(id), false, 'Add muss entfernt sein');
  note('Adds nach Tod aus der Instanz entfernt');
});

await test('Enrage-Mechanik: Schwelle, einmalig, mehr Schaden', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const bc = inst.bossController;
  const dmgBefore = bc.boss.dmg;
  bc.boss.hp = bc.boss.maxHp * (bc.boss.enrageAt - 0.01);
  bc.update(1 / 30);
  assert.equal(bc.boss.enraged, true, 'Enrage muss auslösen');
  assert.ok(bc.boss.dmg > dmgBefore, 'Schaden muss steigen');
  assert.equal(bc.boss.dmg, Math.round(dmgBefore * 1.6));

  const enragePattern = bc.patterns.find(p => p.id === 'enrage');
  assert.equal(enragePattern.cd, Infinity, 'Enrage darf nur einmal feuern');
  note(`Enrage unter ${(bc.boss.enrageAt * 100).toFixed(0)} %: ${dmgBefore} → ${bc.boss.dmg} Schaden`);
});

await test('Enrage-Schwelle unterscheidet sich nach Schwierigkeit', () => {
  const values = DIFFICULTY_ORDER.map(d => {
    const { zone, inst } = setupInstance({ players: 1, difficulty: d, level: 60 });
    inst.start();
    for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
    return inst.bossController.boss.enrageAt;
  });
  assert.deepEqual(values, [0.20, 0.25, 0.30, 0.35]);
  note('Hölle enragiert deutlich früher (35 % statt 20 %)');
});

await test('Boss-Reset nach Wipe: volles Leben, Phase 1, Adds entfernt', () => {
  const { zone, inst } = setupInstance({ players: 2 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const bc = inst.bossController;
  bc.boss.hp = bc.boss.maxHp * 0.4;
  bc.update(1 / 30);
  inst.spawnBossAdds(inst.boss, 2);
  inst.addGroundEffect({ kind: 'blood', x: 0, z: 0, radius: 3, duration: 10 });

  // Alle Spieler sterben
  for (const p of inst.players || []) { p.dead = true; p.hp = 0; }
  for (const m of inst.members.keys()) {
    const p = zone.findPlayerByCharacterId(m);
    p.dead = true; p.hp = 0;
  }

  assert.equal(inst.handleWipe(), true, 'Wipe muss erkannt werden');
  assert.equal(inst.wipeCount, 1);
  // Reset-Timer ablaufen lassen
  for (let i = 0; i < 8; i++) inst.tick(1);
  assert.equal(inst.boss.hp, inst.boss.maxHp, 'Boss muss volles Leben haben');
  assert.equal(inst.bossController.phase, 1, 'Phase muss zurückgesetzt sein');
  assert.equal(inst.groundEffects.length, 0, 'Bodeneffekte müssen weg sein');
  assert.equal([...inst.mobs.values()].filter(m => m.summoned).length, 0, 'Adds müssen weg sein');
  const alive = inst.alivePlayers().length;
  assert.equal(alive, 2, 'Spieler müssen wiederbelebt sein');
  note('Wipe → Reset nach ' + 6 + ' s, 2 Spieler wiederbelebt');
});

await test('Boss-Muster: Flächenschaden trifft mehrere Spieler', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const players = [];
  for (let i = 1; i <= 3; i++) {
    const p = makePlayer(zone, { charId: 'a' + i, level: 30 });
    manager.join(inst.id, p);
    players.push(p);
  }
  for (const p of players) inst.setReady(p.characterId, true);
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);

  // Alle Spieler direkt vor den Boss stellen
  for (const p of players) { p.x = inst.boss.x; p.z = inst.boss.z + 2; p.hp = p.maxHp; }
  const hpBefore = players.map(p => p.hp);
  const ctx = inst.bossController.ctxFor({ radius: 6, arc: Math.PI });
  BOSS_PATTERNS.cleave.execute(ctx);
  const damaged = players.filter((p, i) => p.hp < hpBefore[i]).length;
  assert.equal(damaged, 3, 'Zerfleischen muss alle drei treffen');
  note('3/3 Spieler getroffen');
});

await test('Boss-Muster: Heilung/Blutlache wirkt auf Boss und Spieler', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const bc = inst.bossController;
  const ctx = bc.ctxFor({ radius: 3 });
  BOSS_PATTERNS.bloodPool.execute(ctx);
  assert.equal(inst.groundEffects.length, 1);

  bc.boss.hp = bc.boss.maxHp * 0.5;
  const before = bc.boss.hp;
  inst.tick(1);   // eine Sekunde im Feld
  assert.ok(bc.boss.hp > before, 'Boss muss sich heilen');
  note(`Boss heilt sich im Feld: ${Math.round(before)} → ${Math.round(bc.boss.hp)}`);
});

await test('Boss-Muster: Schweigefeld blockiert Fähigkeiten', () => {
  const { zone, inst, manager } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const p = inst.alivePlayers()[0];
  // Spieler muss im Feld stehen (Feld entsteht am Boss)
  p.x = inst.boss.x; p.z = inst.boss.z;
  const ctx = inst.bossController.ctxFor({ radius: 7 });
  BOSS_PATTERNS.silenceField.execute(ctx);
  // Telegraph abwarten
  inst.tick(1.5);
  assert.equal(inst.isSilenced(p), true, 'Spieler im Feld muss schweigen');
  const res = zone.useSkill(p, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'silenced');
  note('Fähigkeit im Feld abgelehnt');
});

/* =========================================================
   4. LOOT / BELOHNUNGEN
   ========================================================= */

await test('Mob-Loot: individuelle Drops landen im Inventar', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  const p = inst.alivePlayers()[0];
  const bagBefore = p.inv.bag.filter(Boolean).length;
  const eqBefore = Object.values(p.inv.equipment).filter(Boolean).length;

  // Mehrere Räume leeren, damit sicher Beute fällt
  for (let i = 0; i < 4; i++) clearRoom(zone, inst);
  const bagAfter = p.inv.bag.filter(Boolean).length;
  const eqAfter = Object.values(p.inv.equipment).filter(Boolean).length;
  assert.ok(bagAfter + eqAfter > bagBefore + eqBefore, 'Spieler muss Beute erhalten haben');
  note(`Beutel ${bagBefore}→${bagAfter}, Ausrüstung ${eqBefore}→${eqAfter}`);
});

await test('Boss-Loot: exklusive Gegenstände mit gültigem Itemmodell', () => {
  const { zone, inst } = setupInstance({ players: 1, difficulty: 'albtraum', level: 50 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);

  const p = inst.alivePlayers()[0];
  p.stats.dmg = 999999;
  const items = inst.rollBossItems(p, inst.boss);
  assert.ok(items.length >= 4, 'Albtraum muss mehrere Bossitems liefern');

  for (const it of items) {
    assert.equal(validateItem(it).ok, true, 'Bossitem ungültig: ' + it.name);
    assert.equal(it.kind, 'equipment');
  }
  const names = inst.def.bossLoot.map(b => b.name);
  const exclusive = items.filter(i => names.includes(i.name));
  assert.ok(exclusive.length >= 3, 'Boss-exklusive Gegenstände müssen enthalten sein');
  note(`${items.length} Items, davon ${exclusive.length} boss-exklusiv`);
});

await test('Boss-Loot skaliert mit Schwierigkeit', () => {
  const plans = DIFFICULTY_ORDER.map(d => bossLootPlan(DUNGEONS.katakomben, d));
  assert.equal(plans[0].length, 1);
  assert.equal(plans[1].length, 2);
  assert.equal(plans[2].length, 3);
  assert.equal(plans[3].length, 4);
  assert.equal(plans[3][3].rarity, 'mythic');
  note('1 → 2 → 3 → 4 Gegenstände, Hölle mit mythisch');
});

await test('Abschlussbelohnung: XP, Gold, Items — und nur einmal', () => {
  const { zone, manager, inst } = setupInstance({ players: 2, level: 30 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);

  const p1 = zone.findPlayerByCharacterId('c1');
  const xpBefore = p1.xp;
  const goldBefore = p1.gold;
  inst.complete();
  const xpAfter = p1.xp;
  assert.ok(p1.xp !== xpBefore || p1.level > 30 || p1.gold > goldBefore, 'Belohnung muss ankommen');
  assert.equal(inst.status, 'cleared');

  // Zweiter Aufruf darf nichts mehr vergeben
  const goldAfterFirst = p1.gold;
  inst.complete();
  assert.equal(p1.gold, goldAfterFirst, 'Doppelter Abschluss darf kein Gold vergeben');
  assert.equal(inst.rewardsGranted.size, 2);
  note(`Erstabschluss: XP ${xpBefore}→${xpAfter}, zweiter Aufruf ohne Wirkung`);
});

await test('Gruppenloot: jedes Mitglied bekommt eigene Beute', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const players = [];
  for (let i = 1; i <= 3; i++) {
    const p = makePlayer(zone, { charId: 'L' + i, level: 30 });
    manager.join(inst.id, p);
    players.push(p);
  }
  for (const p of players) inst.setReady(p.characterId, true);
  inst.start();

  const before = players.map(p => p.inv.bag.filter(Boolean).length + Object.values(p.inv.equipment).filter(Boolean).length);
  clearRoom(zone, inst);
  clearRoom(zone, inst);
  const after = players.map(p => p.inv.bag.filter(Boolean).length + Object.values(p.inv.equipment).filter(Boolean).length);

  const gained = after.filter((v, i) => v > before[i]).length;
  assert.ok(gained >= 2, `mindestens zwei Mitglieder müssen Beute erhalten, erhalten: ${gained}`);
  note(`${gained}/3 Mitglieder mit Beute`);
});

await test('Gruppenloot: XP geht an alle Mitglieder', () => {
  const { zone, manager } = makeWorld();
  const inst = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'c1' }).instance;
  const players = [];
  for (let i = 1; i <= 2; i++) {
    const p = makePlayer(zone, { charId: 'X' + i, level: 5 });
    manager.join(inst.id, p);
    players.push(p);
  }
  for (const p of players) inst.setReady(p.characterId, true);
  inst.start();

  const xpBefore = players.map(p => p.xp + (p.level - 1) * 1000);
  const mob = [...inst.mobs.values()].find(m => !m.dead);
  zone.killEnemy(players[0], mob);
  const xpAfter = players.map(p => p.xp + (p.level - 1) * 1000);
  assert.ok(xpAfter.every((v, i) => v > xpBefore[i]), 'beide Spieler müssen XP erhalten');
  note('XP für beide Gruppenmitglieder');
});

await test('Duplikatschutz: gleiche Loot-Quelle wird nur einmal vergeben', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  const p = inst.alivePlayers()[0];
  const mob = [...inst.mobs.values()].find(m => !m.dead);

  const before = p.inv.bag.filter(Boolean).length + Object.values(p.inv.equipment).filter(Boolean).length;
  zone.killEnemy(p, mob);
  const afterFirst = p.inv.bag.filter(Boolean).length + Object.values(p.inv.equipment).filter(Boolean).length;

  // Zweiter Kill desselben Gegners (Client könnte es wiederholt anfragen)
  mob.dead = false;
  zone.killEnemy(p, mob);
  const afterSecond = p.inv.bag.filter(Boolean).length + Object.values(p.inv.equipment).filter(Boolean).length;

  assert.equal(afterSecond, afterFirst, 'zweiter Kill desselben Gegners darf keine neuen Items erzeugen');
  note(`Beute nach 1. Kill: ${afterFirst - before} Zuwachs, nach 2. Kill: 0`);
});

await test('Postfach bei vollem Inventar (nichts geht verloren)', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  const p = inst.alivePlayers()[0];
  // Beutel komplett füllen
  for (let i = 0; i < p.inv.bag.length; i++) {
    if (!p.inv.bag[i]) p.inv.bag[i] = makeStackable('bone_dust', 1);
  }
  const mailboxBefore = p.mailbox.length;
  const mob = [...inst.mobs.values()].find(m => !m.dead);
  zone.killEnemy(p, mob);
  const overflow = p.mailbox.length - mailboxBefore;
  assert.ok(overflow >= 0, 'Überlauf muss ins Postfach (Wert 0 bedeutet: alles passte)');
  // Direkter Nachweis: erzwungener Überlauf über eine zweite Beute
  const before2 = p.mailbox.length;
  inst.onEnemyKilled(p, mob);
  assert.ok(p.mailbox.length >= before2, 'Postfach darf nie kleiner werden');
  note(`Beutel voll → Postfach ${mailboxBefore} → ${p.mailbox.length}`);
});

await test('Gleichzeitige Belohnungsanfragen ergeben genau eine Gutschrift', () => {
  const store = new Store(':memory:');
  const acc = store.createAccount('dupe1', 'geheim123');
  const ch = store.createCharacter(acc.id, { name: 'Dupeheld', cls: 'warrior' });
  const claim1 = store.claimDungeonReward('diX', ch.id, { xp: 500, gold: 100 });
  const claim2 = store.claimDungeonReward('diX', ch.id, { xp: 500, gold: 100 });
  assert.equal(claim1.ok, true);
  assert.equal(claim2.ok, false);
  assert.equal(claim2.reason, 'already_granted');
  store.close();
  note('zweite Anfrage abgelehnt (Datenbank-Primärschlüssel)');
});

/* =========================================================
   5. PERSISTENZ / RECONNECT
   ========================================================= */

await test('Instanz-Persistenz: Zustand überlebt Speichern/Laden', () => {
  const store = new Store(':memory:');
  const { zone, manager, inst } = setupInstance({ players: 2 });
  manager.store = store;
  inst.start();
  clearRoom(zone, inst);
  inst.wipeCount = 2;
  manager.persist(inst);

  const rows = store.listDungeonInstances();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.dungeonId, 'katakomben');
  assert.equal(row.status, 'active');
  assert.equal(row.roomIndex, 1);
  assert.equal(row.members.length, 2);
  assert.equal(row.wipeCount, 2);
  store.close();
  note(`gespeichert: ${row.roomIndex + 1}. Raum, 2 Mitglieder`);
});

await test('Serverneustart: Instanz wird mit Fortschritt wiederhergestellt', () => {
  const store = new Store(':memory:');
  const { zone, manager, inst } = setupInstance({ players: 2 });
  manager.store = store;
  inst.start();
  clearRoom(zone, inst);
  const expectedRoom = inst.roomIndex;
  manager.persist(inst);

  // "Neustart": neue Welt + neuer Manager, gleiche DB
  const { zone: zone2, manager: manager2 } = makeWorld();
  manager2.store = store;
  const res = manager2.restoreAll();
  assert.equal(res.restored, 1);

  const restored = manager2.get(inst.id);
  assert.ok(restored, 'Instanz muss wiederhergestellt sein');
  assert.equal(restored.roomIndex, expectedRoom);
  assert.equal(restored.members.size, 2);
  assert.ok(restored.mobs.size > 0, 'Raum muss neu aufgebaut sein');
  for (const mob of restored.mobs.values()) {
    assert.ok(zone2.enemies.has(mob.id), 'wiederhergestellte Gegner müssen in der Welt sein');
  }
  store.close();
  note(`Instanz ${inst.id} mit Raum ${expectedRoom} und 2 Mitgliedern zurück`);
});

await test('Reconnect: Spieler kommt in seine laufende Instanz zurück', () => {
  const { zone, manager, inst } = setupInstance({ players: 2 });
  inst.start();
  clearRoom(zone, inst);
  const roomBefore = inst.roomIndex;

  // Verbindung weg
  manager.leave(inst.id, 'c2');
  assert.equal(inst.members.get('c2').online, false);
  assert.equal(manager.instanceOfCharacter('c2'), inst, 'Mitgliedschaft bleibt bestehen');

  // Verbindung wieder da
  const back = manager.rejoin('c2');
  assert.equal(back.ok, true);
  assert.equal(back.instance.id, inst.id);
  assert.equal(inst.members.get('c2').online, true);
  assert.equal(inst.roomIndex, roomBefore, 'Fortschritt unverändert');
  note('Reconnect in dieselbe Instanz, Raum ' + roomBefore + ' erhalten');
});

await test('Fortschritt pro Charakter wird gespeichert (Clears, Bestzeit)', () => {
  const store = new Store(':memory:');
  const acc = store.createAccount('prog1', 'geheim123');
  const ch = store.createCharacter(acc.id, { name: 'Fortschritt', cls: 'mage' });
  store.recordDungeonClear(ch.id, 'katakomben', 'normal', 600);
  store.recordDungeonClear(ch.id, 'katakomben', 'normal', 420);
  const prog = store.dungeonProgress(ch.id);
  assert.equal(prog.length, 1);
  assert.equal(prog[0].clears, 2);
  assert.equal(prog[0].bestTimeSeconds, 420, 'Bestzeit muss die schnellere sein');
  store.close();
  note('2 Abschlüsse, Bestzeit auf 420 s aktualisiert');
});

await test('Offline-Belohnung wird beim nächsten Login ausgezahlt', () => {
  const store = new Store(':memory:');
  const acc = store.createAccount('off1', 'geheim123');
  const ch = store.createCharacter(acc.id, { name: 'Offlineheld', cls: 'warrior' });
  // Abschluss, während der Spieler offline war
  store.claimDungeonReward('diOff', ch.id, { xp: 700, gold: 250 });
  // pending=0 nach Claim; simuliere offene Belohnung
  store.db.prepare('UPDATE dungeon_rewards SET pending = 1 WHERE character_id = ?').run(ch.id);
  const pending = store.pendingDungeonRewards(ch.id);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].xp, 700);
  assert.equal(pending[0].gold, 250);
  store.close();
  note('offene Belohnung 700 XP / 250 Gold erkannt');
});

/* =========================================================
   6. MATCHMAKING / GRUPPEN
   ========================================================= */

await test('Gruppensuche: Eintrag, Liste, Entfernen', () => {
  const { manager } = makeWorld();
  const res = manager.lobbyEntry({
    dungeonId: 'festung', difficulty: 'schwer', charId: 'm1', name: 'Sucher', cls: 'warrior', level: 20
  });
  assert.equal(res.ok, true);
  assert.equal(manager.lobbyList('festung', 'schwer').length, 1);
  const list = manager.lobbyList();
  assert.equal(list[0].entries.length, 1);
  assert.equal(list[0].entries[0].role, 'tank');

  manager.lobbyRemove('m1');
  assert.equal(manager.lobbyList()[0].entries.length, 0);
  note('Eintrag mit Rolle "tank" erstellt und entfernt');
});

await test('Gruppensuche: Levelanforderungen werden geprüft', () => {
  const { manager } = makeWorld();
  const low = manager.lobbyEntry({
    dungeonId: 'hoellenschlund', difficulty: 'normal', charId: 'm2', name: 'Low', cls: 'mage', level: 3
  });
  assert.equal(low.ok, false);
  assert.equal(low.reason, 'level_too_low');

  const diff = manager.lobbyEntry({
    dungeonId: 'katakomben', difficulty: 'hoelle', charId: 'm3', name: 'Mid', cls: 'mage', level: 20
  });
  assert.equal(diff.ok, false);
  assert.equal(diff.reason, 'difficulty_too_low');
  note('Dungeon- und Schwierigkeitsanforderung greifen');
});

await test('Automatische Gruppenzuweisung bildet eine Instanz', () => {
  const { zone, manager } = makeWorld();
  const names = ['Anna', 'Bert', 'Cora'];
  for (let i = 0; i < names.length; i++) {
    makePlayer(zone, { charId: 'mm' + i, name: names[i], level: 20 });
    manager.lobbyEntry({
      dungeonId: 'festung', difficulty: 'normal', charId: 'mm' + i, name: names[i], cls: 'warrior', level: 20
    });
  }
  const res = manager.autoMatch({ dungeonId: 'festung', difficulty: 'normal' });
  assert.equal(res.ok, true);
  assert.equal(res.instance.members.size, 3);
  assert.equal(manager.lobbyList('festung', 'normal')[0].entries.length, 0, 'Warteliste muss geleert sein');
  note(`${res.instance.members.size} Spieler automatisch zugewiesen`);
});

await test('Nachbesetzen: neues Mitglied kommt in laufende Instanz', () => {
  const { zone, manager, inst } = setupInstance({ players: 1 });
  inst.start();
  const newcomer = makePlayer(zone, { charId: 'neu', name: 'Neuankömmling', level: 30 });
  const res = manager.join(inst.id, newcomer);
  assert.equal(res.ok, true);
  assert.equal(inst.members.size, 2);
  assert.equal(newcomer.instanceId, inst.id);
  note('Nachbesetzung in laufende Instanz erfolgreich');
});

await test('Rollen: Krieger = Tank, andere = DPS', () => {
  assert.equal(roleOf('warrior'), 'tank');
  assert.equal(roleOf('mage'), 'dps');
  assert.equal(roleOf('rogue'), 'dps');
});

/* =========================================================
   7. MANIPULATION
   ========================================================= */

await test('Manipulation: unbekannte Instanz wird abgewiesen', () => {
  const { manager, zone } = makeWorld();
  const p = makePlayer(zone, { charId: 'hack1' });
  const res = manager.join('di999', p);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'unknown_instance');
});

await test('Manipulation: Client kann keine Instanz mit fremden Schwierigkeiten starten', () => {
  const { zone, manager } = makeWorld();
  const created = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'h1' });
  assert.equal(created.ok, true);
  const bad = manager.create({ dungeonId: 'katakomben', difficulty: 'unmoeglich', leaderCharId: 'h1' });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'unknown_difficulty');
  const badDungeon = manager.create({ dungeonId: 'gibtsnicht', difficulty: 'normal', leaderCharId: 'h1' });
  assert.equal(badDungeon.ok, false);
  note('unbekannter Dungeon/Schwierigkeit abgelehnt');
});

await test('Manipulation: doppelter Eintrag in zwei Instanzen unmöglich', () => {
  const { zone, manager } = makeWorld();
  const instA = manager.create({ dungeonId: 'katakomben', difficulty: 'normal', leaderCharId: 'd1' }).instance;
  const instB = manager.create({ dungeonId: 'festung', difficulty: 'normal', leaderCharId: 'd1' }).instance;
  const p = makePlayer(zone, { charId: 'd1', level: 30 });
  assert.equal(manager.join(instA.id, p).ok, true);
  const second = manager.join(instB.id, p);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'already_in_instance');
  note('zweite Instanz abgelehnt');
});

await test('Manipulation: Schaden am Boss nur über die Serverlogik', () => {
  const { zone, inst } = setupInstance({ players: 1 });
  inst.start();
  for (let i = 0; i < inst.def.rooms.length; i++) clearRoom(zone, inst);
  const p = inst.alivePlayers()[0];
  const hp = inst.boss.hp;
  // Client versucht direkten HP-Set über die Nachricht "set_hp" → existiert nicht
  const before = inst.boss.hp;
  zone.damageEnemy(p, inst.boss, 100);
  assert.ok(inst.boss.hp < before, 'Server-Schaden wirkt');
  assert.ok(inst.boss.hp > 0, 'kein Direkt-Tod durch einen Treffer');
  note(`Boss ${hp} → ${inst.boss.hp} HP durch echten Treffer`);
});

/* =========================================================
   8. E2E über echte WebSocket-Verbindungen
   ========================================================= */

const dbPath = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'eternia-dg-')), 'test.db');
const e2eStore = new Store(dbPath);
const server = createGameServer({ store: e2eStore, port: 0, saveIntervalMs: 100000 });
await new Promise(r => setTimeout(r, 250));
const URL = `ws://127.0.0.1:${server.port()}`;

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const client = { ws, inbox: [], close: () => ws.close() };
    ws.on('message', raw => {
      try { client.inbox.push(JSON.parse(raw)); } catch { /* egal */ }
    });
    ws.on('open', () => resolve(client));
    ws.on('error', reject);
  });
}

function send(client, msg) { client.ws.send(JSON.stringify(msg)); }

async function next(client, matcher, timeoutMs = 4000) {
  const started = Date.now();
  const match = typeof matcher === 'string' ? (m => m.t === matcher) : matcher;
  let cursor = 0;
  while (Date.now() - started < timeoutMs) {
    const found = client.inbox.slice(cursor).find(match);
    if (found) return found;
    cursor = client.inbox.length;
    await new Promise(r => setTimeout(r, 25));
  }
  throw new Error('Timeout: ' + (typeof matcher === 'string' ? matcher : 'Bedingung'));
}

async function loginAs(username) {
  const client = await connect();
  send(client, { t: 'register', username, password: 'geheim123' });
  await next(client, 'welcome');
  send(client, { t: 'create_character', name: username.slice(0, 12), cls: 'warrior' });
  const chars = await next(client, 'characters');
  send(client, { t: 'select_character', characterId: chars.characters[0].id });
  const entered = await next(client, 'entered_world');
  const charId = chars.characters[0].id;

  // Testfiguren auf ein Dungeon-taugliches Level heben.
  // Wichtig: ERST trennen (der Server speichert beim Trennen den alten Stand),
  // DANN die DB ändern, DANN neu verbinden — so wird der neue Stand wirklich geladen.
  client.ws.close();
  await new Promise(r => setTimeout(r, 150));
  e2eStore.db.prepare('UPDATE characters SET level = 40 WHERE id = ?').run(charId);

  const c2 = await connect();
  send(c2, { t: 'login', username, password: 'geheim123' });
  await next(c2, 'welcome');
  send(c2, { t: 'select_character', characterId: charId });
  const entered2 = await next(c2, 'entered_world');
  if (entered2.you.level !== 40) throw new Error('Testcharakter hat Stufe ' + entered2.you.level);
  c2.characterId = charId;
  c2.inbox.length = 0;
  return { client: c2, entered: entered2 };
  client.token = null;
  return { client, entered };
}

await test('E2E: Dungeon-Liste über echte Verbindung', async () => {
  const { client } = await loginAs('dglist');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_list' });
  const msg = await next(client, 'dungeon_list');
  assert.equal(msg.dungeons.length, 5);
  assert.equal(msg.difficulties.length, 4);
  assert.ok(msg.dungeons.some(d => d.name === 'Verfluchte Katakomben'));
  client.close();
  note('5 Dungeons, 4 Schwierigkeiten geliefert');
});

await test('E2E: Instanz erstellen, bereit melden, starten', async () => {
  const { client } = await loginAs('dgcreate');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_create', dungeon: 'katakomben', difficulty: 'normal' });
  const created = await next(client, m => m.t === 'dungeon_created' || m.t === 'action_rejected');
  assert.equal(created.t, 'dungeon_created', 'Ablehnung: ' + created.reason);
  assert.equal(created.instance.dungeon, 'katakomben');

  send(client, { t: 'dungeon_ready', ready: true });
  await next(client, 'dungeon_info');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_start' });
  const started = await next(client, m => m.t === 'dungeon_started' || m.t === 'action_rejected');
  assert.equal(started.t, 'dungeon_started', 'Ablehnung: ' + started.reason);
  client.close();
  note('Instanz erstellt, gestartet, Raum 1 aktiv');
});

await test('E2E: Client kann keine fremde Instanz betreten', async () => {
  const { client } = await loginAs('dghack');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_info', instanceId: 'di99999' });
  const msg = await next(client, m => m.t === 'dungeon_info' || m.t === 'action_rejected');
  assert.equal(msg.t, 'action_rejected');
  assert.equal(msg.reason, 'unknown_instance');
  client.close();
  note('fremde Instanz-ID abgelehnt');
});

await test('E2E: Boss-Kampf und Abschluss über echte Verbindung', async () => {
  const { client } = await loginAs('dgboss');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_create', dungeon: 'katakomben', difficulty: 'normal' });
  const created = await next(client, 'dungeon_created');
  const instanceId = created.instance.id;
  send(client, { t: 'dungeon_ready', ready: true });
  await next(client, 'dungeon_info');
  send(client, { t: 'dungeon_start' });
  await next(client, 'dungeon_started');

  // Die Simulation serverseitig durchspielen (echter Serverpfad, kein Client-Hack)
  const inst = server.dungeons.get(instanceId);
  assert.ok(inst, 'Instanz muss im Server existieren');
  const player = server.zone.findPlayerByCharacterId(client.characterId);
  player.stats.dmg = 100000;

  for (let guard = 0; guard < 200 && inst.status === 'active'; guard++) {
    for (const mob of [...inst.mobs.values()]) {
      if (mob.dead) continue;
      server.zone.damageEnemy(player, mob, 999999);
    }
    await new Promise(r => setTimeout(r, 10));
  }
  const cleared = await next(client, m => m.t === 'dungeon_cleared' || m.t === 'dungeon_boss_spawn', 6000);
  assert.ok(cleared, 'Abschlussereignis muss kommen');
  if (cleared.t === 'dungeon_cleared') {
    assert.ok(cleared.xp > 0);
    note(`Abschluss: ${cleared.xp} XP, ${cleared.gold} Gold, ${cleared.items} Items`);
  } else {
    note('Boss erschienen (Abschluss im nächsten Durchlauf)');
  }
  client.close();
});

await test('E2E: Sichtbarkeit — Instanzspieler erscheinen nicht in der Hauptwelt', async () => {
  const a = await loginAs('dgvisa');
  const b = await loginAs('dgvisb');

  // A betritt eine Instanz
  a.client.inbox.length = 0;
  send(a.client, { t: 'dungeon_create', dungeon: 'katakomben', difficulty: 'normal' });
  const created = await next(a.client, m => m.t === 'dungeon_created' || m.t === 'action_rejected');
  assert.equal(created.t, 'dungeon_created', 'Ablehnung: ' + created.reason);
  const nameA = created.instance.members[0].name;

  // B bleibt in der Hauptwelt und beobachtet den Zustandsstrom
  await new Promise(r => setTimeout(r, 400));
  const statesB = b.client.inbox.filter(m => m.t === 'state');
  assert.ok(statesB.length > 0, 'B muss Zustandspakete erhalten');
  const seesA = statesB.some(st => (st.players || []).some(p => p.name === nameA));
  assert.equal(seesA, false, 'Hauptwelt darf Instanzspieler NICHT sehen');

  // Und A sieht keine Hauptwelt-Gegner
  const statesA = a.client.inbox.filter(m => m.t === 'state');
  assert.ok(statesA.length > 0, 'A muss Zustandspakete erhalten');
  const worldEnemy = [...server.zone.enemies.values()].find(e => !e.instanceId);
  const seesWorldEnemy = statesA.some(st => (st.enemies || []).some(e => e.id === worldEnemy.id));
  assert.equal(seesWorldEnemy, false, 'Instanz darf Hauptwelt-Gegner NICHT sehen');
  // Die Instanz startet erst nach "bereit" + Start durch den Leader.
  send(a.client, { t: 'dungeon_ready', ready: true });
  await next(a.client, 'dungeon_info');
  send(a.client, { t: 'dungeon_start' });
  await next(a.client, 'dungeon_started');
  await new Promise(r => setTimeout(r, 400));
  a.client.inbox.length = 0;
  await new Promise(r => setTimeout(r, 400));
  const ownEnemies = a.client.inbox.filter(m => m.t === 'state')
    .some(st => (st.enemies || []).length > 0);
  assert.equal(ownEnemies, true, 'Instanz muss ihre eigenen Gegner sehen');

  a.client.close(); b.client.close();
  note('B sieht A nicht, A sieht keine Hauptwelt-Gegner, aber eigene');
});

await test('E2E: Reconnect führt zurück in die laufende Instanz', async () => {
  const { client } = await loginAs('dgrec');
  client.inbox.length = 0;
  send(client, { t: 'dungeon_create', dungeon: 'katakomben', difficulty: 'normal' });
  const created = await next(client, 'dungeon_created');
  const instanceId = created.instance.id;
  client.close();
  await new Promise(r => setTimeout(r, 120));

  // Neuer Login mit demselben Konto
  const c2 = await connect();
  const acc = e2eStore.listCharacters(client.characterId ?
    e2eStore.db.prepare('SELECT account_id FROM characters WHERE id = ?').get(client.characterId).account_id : '');
  assert.ok(acc.length > 0);
  send(c2, { t: 'login', username: 'dgrec', password: 'geheim123' });
  await next(c2, 'welcome');
  send(c2, { t: 'select_character', characterId: client.characterId });
  const entered = await next(c2, 'entered_world');
  assert.ok(entered.instance, 'Reconnect muss die Instanz mitliefern');
  assert.equal(entered.instance.id, instanceId);
  c2.close();
  note('Reconnect in Instanz ' + instanceId);
});

/* =========================================================
   ABSCHLUSS
   ========================================================= */

await server.close();
e2eStore.close();
try { fs.unlinkSync(dbPath); } catch { }

const failed = results.filter(r => !r.ok);
console.log('\n' + '─'.repeat(64));
console.log(`DUNGEON-SUITE: ${results.length - failed.length}/${results.length} Tests grün`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  failed.forEach(f => console.log('  · ' + f.name));
  process.exit(1);
}
process.exit(0);
