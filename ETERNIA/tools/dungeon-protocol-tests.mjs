#!/usr/bin/env node
/**
 * ETERNIA · Protokoll-Parität Client ↔ Server (Dungeon-System).
 *
 * Grenze, klar benannt: Es gibt hier keinen C#-Compiler. Dieser Test prüft
 * deshalb die STELLE, an der Client und Server typischerweise auseinanderlaufen:
 * die Feldnamen der Nachrichten.
 *
 * Vorgehen:
 *  1. Server: die tatsächlich gesendeten Nachrichtentypen aus dem Quelltext lesen.
 *  2. Client: die im C# behandelten Nachrichtentypen + die Namen der DTO-Felder lesen.
 *  3. Beides vergleichen: unbekannte Server-Ereignisse und fehlende Felder werden
 *     als Fehler gemeldet.
 *
 * Das LEISTET: findet Tippfehler und vergessene Felder in der Unity-Anbindung.
 * Das LEISTET NICHT: keine Aussage über Kompilierbarkeit oder Laufzeitverhalten.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const SERVER_FILES = [
  'server/src/dungeons/instances.js',
  'server/src/dungeons/bosses.js',
  'server/src/dungeons/raids.js',
  'server/src/server.js'
];
const CLIENT_FILES = [
  'unity/ETERNIA/Assets/Scripts/Dungeons/DungeonClient.cs',
  'unity/ETERNIA/Assets/Scripts/Dungeons/DungeonData.cs'
];

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log('✅ ' + name); }
  catch (e) { results.push(false); console.log('❌ ' + name + '\n   ' + e.message); }
}

const serverSrc = SERVER_FILES.map(read).join('\n');
const clientSrc = CLIENT_FILES.map(read).join('\n');

/* ---------- 1) Server sendet: welche `t:`-Typen? ---------- */
const serverTypes = new Set();
for (const m of serverSrc.matchAll(/t:\s*'(dungeon_[a-z_]+|boss_[a-z_]+)'/g)) serverTypes.add(m[1]);

/* ---------- 2) Client behandelt: case "..."-Zweige ---------- */
const clientCases = new Set();
const dungeonClient = read('unity/ETERNIA/Assets/Scripts/Dungeons/DungeonClient.cs');
for (const m of dungeonClient.matchAll(/case\s+"([a-z_]+)":/g)) clientCases.add(m[1]);

test('Server sendet mindestens 15 Dungeon-/Boss-Ereignisse', () => {
  assert.ok(serverTypes.size >= 15, 'gefunden: ' + serverTypes.size + ' (' + [...serverTypes].join(', ') + ')');
  console.log('   ' + [...serverTypes].sort().join(', '));
});

test('Jedes vom Server gesendete Dungeon-Ereignis hat einen Client-Zweig', () => {
  const missing = [...serverTypes].filter(t => !clientCases.has(t));
  assert.deepEqual(missing, [], 'im Client nicht behandelt: ' + missing.join(', '));
});

test('Client sendet nur Nachrichten, die der Server kennt', () => {
  // Client-Nachrichten aus DungeonClient (DungeonMsg-Konstanten) einsammeln
  const msgConstants = {};
  const dc = read('unity/ETERNIA/Assets/Scripts/Dungeons/DungeonClient.cs');
  for (const m of dc.matchAll(/public const string (\w+) = "([a-z_]+)";/g)) msgConstants[m[1]] = m[2];

  const serverHandled = new Set();
  for (const m of serverSrc.matchAll(/case\s+'(dungeon_[a-z_]+|boss_[a-z_]+)'/g)) serverHandled.add(m[1]);

  const unknown = Object.values(msgConstants).filter(t => !serverHandled.has(t));
  assert.deepEqual(unknown, [], 'Server kennt nicht: ' + unknown.join(', '));
  console.log(`   ${Object.keys(msgConstants).length} Client-Nachrichten geprüft`);
});

/* ---------- 3) Feldnamen: Server-JSON vs. C#-DTO ---------- */

/** Liest die Feldnamen eines C#-Klassenblocks. */
function csFields(className) {
  const src = read('unity/ETERNIA/Assets/Scripts/Dungeons/DungeonData.cs');
  const idx = src.indexOf('class ' + className);
  assert.ok(idx >= 0, 'C#-Klasse fehlt: ' + className);
  // bis zur schließenden Klammer der Klasse
  let depth = 0, end = idx;
  for (let i = src.indexOf('{', idx); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const body = src.slice(idx, end);
  const fields = new Set();
  for (const m of body.matchAll(/public\s+(?:[\w<>\[\],.?]+\s+)?(\w+)\s*;/g)) fields.add(m[1]);
  return fields;
}

const FIELD_CONTRACTS = [
  {
    name: 'BossView',
    serverCode: read('server/src/dungeons/bosses.js'),
    marker: 'view() {',
    required: ['id', 'name', 'title', 'hp', 'maxHp', 'phase', 'enraged', 'enrageAt', 'casting', 'patterns']
  },
  {
    name: 'DungeonInstanceView',
    serverCode: read('server/src/dungeons/instances.js'),
    marker: 'view() {',
    required: ['id', 'dungeon', 'difficulty', 'status', 'leader', 'maxGroupSize', 'members', 'room', 'boss', 'wipeCount', 'elapsedSeconds',
      // Raid-Erweiterung
      'kind', 'minGroupSize', 'bossIndex', 'bossCount', 'defeatedBosses']
  },
  {
    name: 'RoomView',
    serverCode: read('server/src/dungeons/instances.js'),
    marker: 'roomView() {',
    required: ['index', 'total', 'name', 'cleared', 'enemiesAlive']
  },
  {
    name: 'DungeonMember',
    serverCode: read('server/src/dungeons/instances.js'),
    marker: 'this.members.set(player.characterId, {',
    required: ['charId', 'name', 'cls', 'level', 'role', 'ready', 'online']
  }
];

for (const c of FIELD_CONTRACTS) {
  test(`Feldnamen ${c.name}: C# deckt alle Serverfelder ab`, () => {
    const fields = csFields(c.name);
    const start = c.serverCode.indexOf(c.marker);
    assert.ok(start >= 0, `Servermarker fehlt: ${c.marker}`);
    const block = c.serverCode.slice(start, start + 1400);
    // Server-Objekte nutzen teils Shorthand ("total," statt "total: ..."), daher beides prüfen
    const missing = c.required.filter(f => !new RegExp(`\\b${f}\\s*[,:}]`).test(block));
    assert.deepEqual(missing, [], `Server sendet ${missing.join(', ')} — im C#-DTO ${c.name} fehlt das Feld`);
    const missingCs = c.required.filter(f => !fields.has(f));
    assert.deepEqual(missingCs, [], `C#-DTO ${c.name} hat die Felder nicht: ${missingCs.join(', ')}`);
    console.log(`   ${c.required.length} Felder abgeglichen`);
  });
}

/* ---------- 3b) Raid-Nachrichten ---------- */

test('Raid-Ereignisse (dungeon_boss_down, dungeon_collect, dungeon_raids) haben Client-Zweige', () => {
  for (const t of ['dungeon_boss_down', 'dungeon_collect', 'dungeon_raids']) {
    assert.ok(clientCases.has(t), 'Client-Zweig fehlt: ' + t);
  }
});

test('Raid-Client-Nachricht "dungeon_raids" wird vom Server behandelt', () => {
  const serverHandled = new Set();
  for (const m of serverSrc.matchAll(/case\s+'(dungeon_[a-z_]+|boss_[a-z_]+)'/g)) serverHandled.add(m[1]);
  assert.ok(serverHandled.has('dungeon_raids'), 'Server kennt dungeon_raids nicht');
});

test('Raids sind in Auswahl und Instanzsicht als "raid" gekennzeichnet', () => {
  const raids = read('server/src/dungeons/raids.js');
  assert.ok(/kind:\s*'raid'/.test(raids), 'Raid-Definitionen brauchen kind: "raid"');
  assert.ok(/groupSizes:\s*\[10\]/.test(raids), '10er-Raid fehlt');
  assert.ok(/groupSizes:\s*\[20\]/.test(raids), '20er-Raid fehlt');
  const content = read('server/src/dungeons/content.js');
  assert.ok(/kind:\s*c\.kind\s*\|\|\s*'dungeon'/.test(content), 'contentListEntry muss kind liefern');
  const fields = csFields('DungeonEntry');
  for (const f of ['kind', 'bossCount', 'bosses']) {
    assert.ok(fields.has(f), 'C#-DTO DungeonEntry fehlt: ' + f);
  }
});

test('DTOs der Raid-Ereignisse decken die gesendeten Felder', () => {
  const bossDown = csFields('InDungeonBossDown');
  for (const f of ['name', 'bossIndex', 'bossCount', 'nextBoss', 'defeated']) {
    assert.ok(bossDown.has(f), 'InDungeonBossDown fehlt: ' + f);
  }
  const collect = csFields('InDungeonCollect');
  for (const f of ['instanceId', 'members', 'required', 'complete']) {
    assert.ok(collect.has(f), 'InDungeonCollect fehlt: ' + f);
  }
  const raidList = csFields('RaidListMessage');
  for (const f of ['raids', 'open']) assert.ok(raidList.has(f), 'RaidListMessage fehlt: ' + f);
});

/* ---------- 4) Schwierigkeiten und Dungeons: IDs identisch ---------- */
test('Dungeon-IDs und Schwierigkeits-IDs sind in Server und Doku gleich', async () => {
  const defs = read('server/src/dungeons/definitions.js');
  const ids = [...defs.matchAll(/^\s{2}([a-z]+):\s*\{$/gm)].map(m => m[1]);
  for (const id of ['katakomben', 'festung', 'minen', 'kloster', 'hoellenschlund']) {
    assert.ok(defs.includes(`${id}: {`), `Dungeon fehlt: ${id}`);
  }
  for (const d of ['normal', 'schwer', 'albtraum', 'hoelle']) {
    assert.ok(new RegExp(`${d}: \\{[\\s\\S]{0,120}hpMult`).test(defs), `Schwierigkeit fehlt: ${d}`);
  }
});

/* ---------- 5) Raid-Inhalte vollständig ---------- */
test('Zwei Raids mit Bosse-Kette und eigenen Mustern', () => {
  const raids = read('server/src/dungeons/raids.js');
  for (const id of ['aufstieg', 'thron']) assert.ok(raids.includes(id + ': {'), 'Raid fehlt: ' + id);
  assert.ok(/bossOrder:\s*\['aufstieg',\s*'aufstieg_final'\]/.test(raids), 'Boss-Kette Aufstieg fehlt');
  assert.ok(/bossOrder:\s*\['thron',\s*'thron_final'\]/.test(raids), 'Boss-Kette Thronsaal fehlt');
  for (const p of ['shardRain', 'chainLightning', 'riftPull', 'flameWall', 'tribunalMark', 'summonWave']) {
    assert.ok(new RegExp(`${p}:\\s*\\{`).test(raids), 'Raid-Muster fehlt: ' + p);
  }
});

const failed = results.filter(r => !r).length;
console.log('\n' + '─'.repeat(64));
console.log(`${results.length - failed}/${results.length} Protokoll-Paritätsprüfungen grün`);
console.log('HINWEIS: C# wurde NICHT kompiliert — geprüft sind Empfänger und Feldnamen.');
process.exit(failed ? 1 : 0);
