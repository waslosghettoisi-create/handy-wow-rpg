/**
 * ETERNIA · Erfolge, Bestiary und Sammlungen – Suite.
 *
 *   cd ETERNIA/server && node tests/achievement-tests.js
 *
 * Geprüft: 25 Erfolge mit Punkten und Belohnungen · Zieltypen und Momentwerte ·
 * Fortschritt aus echten Spielereignissen (Kill über ZoneServer) ·
 * Bestiary-Stufen und deren Wirkung im Kampf und bei Gold ·
 * Belohnungsvergabe nur einmal · Titel · Sammelzähler · Persistenz · E2E.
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
  ACHIEVEMENTS, ACHIEVEMENT_BY_ID, ACHIEVEMENT_CATEGORIES, achievementOf, totalPoints,
  BESTIARY_TIERS, bestiaryLevelFor, bestiaryBonus, bestiaryTypes,
  collectEvent, achievementValue, checkAchievements, achievementsView, bestiaryView,
  collectiblesSummary, CATEGORY_NAMES
} from '../src/collectibles.js';

const results = [];
let current = null;
async function test(name, fn) {
  current = { name, ok: true };
  const started = Date.now();
  try { await fn(); } catch (e) { current.ok = false; current.error = e.message; }
  current.ms = Date.now() - started;
  results.push(current);
  console.log(`${current.ok ? '✓' : '✗'} ${name} (${current.ms} ms)${current.ok ? '' : '\n    → ' + current.error}`);
}

function zone() { return new ZoneServer({ broadcast: () => {}, send: () => {} }); }
function player(z, { cls = 'warrior', level = 20, id = 'char-a' } = {}) {
  const p = new Player({ accountId: 'a', characterId: id, name: 'Erfolgsheld', cls, level });
  z.addPlayer(p);
  return p;
}

/* =========================================================
   DATEN
   ========================================================= */

await test('25 Erfolge, 625 Punkte, sechs Kategorien', () => {
  assert.equal(ACHIEVEMENTS.length, 25);
  assert.equal(totalPoints(), 625);
  assert.equal(ACHIEVEMENT_CATEGORIES.length, 6);
  for (const cat of ACHIEVEMENT_CATEGORIES) {
    assert.ok(CATEGORY_NAMES[cat], cat);
    assert.ok(ACHIEVEMENTS.some(a => a.category === cat), cat);
  }
  // Jeder Erfolg hat Ziel, Punkte und Icon
  for (const a of ACHIEVEMENTS) {
    assert.ok(a.goal && a.goal.type && a.goal.target > 0, a.id);
    assert.ok(a.points > 0, a.id);
    assert.ok(a.icon, a.id);
  }
  assert.equal(ACHIEVEMENTS.filter(a => a.hidden).length, 2);
  assert.equal(achievementOf('ach_first_blood').points, 5);
  assert.equal(achievementOf('gibtsnicht'), null);
});

await test('IDs sind eindeutig', () => {
  const ids = new Set(ACHIEVEMENTS.map(a => a.id));
  assert.equal(ids.size, ACHIEVEMENTS.length);
  assert.equal(Object.keys(ACHIEVEMENT_BY_ID).length, ACHIEVEMENTS.length);
});

await test('Bestiary: sechs Stufen mit steigenden Boni', () => {
  assert.equal(BESTIARY_TIERS.length, 6);
  for (let i = 1; i < BESTIARY_TIERS.length; i++) {
    assert.ok(BESTIARY_TIERS[i].kills > BESTIARY_TIERS[i - 1].kills);
    assert.ok(BESTIARY_TIERS[i].damageBonus >= BESTIARY_TIERS[i - 1].damageBonus);
  }
  assert.equal(bestiaryLevelFor(0).level, 0);
  assert.equal(bestiaryLevelFor(1).level, 1);
  assert.equal(bestiaryLevelFor(10).level, 2);
  assert.equal(bestiaryLevelFor(49).level, 2);
  assert.equal(bestiaryLevelFor(50).level, 3);
  assert.equal(bestiaryLevelFor(1000).level, 5);
  assert.equal(bestiaryLevelFor(99999).level, 5);
  assert.equal(bestiaryLevelFor(0).damageBonus, 0);
});

await test('Bestiary kennt alle Gegnertypen der Welt', () => {
  const types = bestiaryTypes();
  assert.ok(types.includes('wolf'));
  assert.ok(types.includes('skeleton'));
  assert.ok(types.length >= 4);
});

/* =========================================================
   SAMMELZÄHLER
   ========================================================= */

await test('collectEvent zählt Kills, Materialien und Abschlüsse getrennt', () => {
  const c = {};
  collectEvent(c, { type: 'kills', enemy: 'wolf', count: 3 });
  collectEvent(c, { type: 'kills', enemy: 'wolf', count: 2 });
  collectEvent(c, { type: 'kills', enemy: 'skeleton', count: 1 });
  assert.equal(c.kills.wolf, 5);
  assert.equal(c.kills.skeleton, 1);
  assert.equal(c.counters.kills, 6);

  collectEvent(c, { type: 'gather', defId: 'ore_copper', count: 4 });
  assert.equal(c.materials.ore_copper, 4);
  assert.equal(c.counters.gather, 4);

  collectEvent(c, { type: 'dungeon', dungeonId: 'ashen_crypt', count: 1 });
  collectEvent(c, { type: 'raid', dungeonId: 'sky_tower', count: 1 });
  assert.equal(c.dungeons.ashen_crypt, 1);
  assert.equal(c.raids.sky_tower, 1);
  assert.equal(c.counters.dungeons, 1);
  assert.equal(c.counters.raids, 1);

  collectEvent(c, { type: 'craft', count: 2 });
  collectEvent(c, { type: 'socket', count: 1 });
  collectEvent(c, { type: 'deaths' });
  collectEvent(c, { type: 'contract', count: 3 });
  assert.equal(c.counters.craft, 2);
  assert.equal(c.counters.socket, 1);
  assert.equal(c.counters.deaths, 1);
  assert.equal(c.counters.contract, 3);
});

await test('achievementValue liest Momentwerte korrekt', () => {
  const ctx = {
    collectibles: { counters: { kills: 120, boss: 3, dungeons: 5, gather: 250 } },
    level: 42, gold: 12345, talentPoints: 12, professionRank: 4, reputation: 22000
  };
  assert.equal(achievementValue('kills', ctx), 120);
  assert.equal(achievementValue('boss', ctx), 3);
  assert.equal(achievementValue('dungeon', ctx), 5);
  assert.equal(achievementValue('gather', ctx), 250);
  assert.equal(achievementValue('level', ctx), 42);
  assert.equal(achievementValue('gold', ctx), 12345);
  assert.equal(achievementValue('talent_points', ctx), 12);
  assert.equal(achievementValue('profession_rank', ctx), 4);
  assert.equal(achievementValue('reputation', ctx), 22000);
  assert.equal(achievementValue('gibtsnicht', ctx), 0);
});

await test('checkAchievements schließt nur erreichte und nicht erledigte ab', () => {
  const ctx = { collectibles: { counters: { kills: 100 } }, level: 20, gold: 0 };
  const res = checkAchievements({ completed: {} }, ctx);
  const ids = res.completedIds;
  assert.ok(ids.includes('ach_first_blood'));
  assert.ok(ids.includes('ach_hunter_100'));
  assert.ok(!ids.includes('ach_hunter_1000'));
  assert.ok(ids.includes('ach_level_20'));
  // Bereits erledigt → nicht erneut
  const again = checkAchievements({ completed: { ach_first_blood: { at: 1 } } }, ctx);
  assert.ok(!again.completedIds.includes('ach_first_blood'));
});

await test('Ansicht zeigt Fortschritt, Punkte und verborgene Erfolge', () => {
  const ctx = { collectibles: { counters: { kills: 50 } }, level: 10, gold: 0 };
  const view = achievementsView({ completed: { ach_first_blood: { at: 1, points: 5 } } }, ctx);
  assert.equal(view.points, 5);
  assert.equal(view.totalPoints, 625);
  assert.equal(view.completed, 1);
  assert.equal(view.total, 25);
  // Verborgener, nicht erledigter Erfolg ist maskiert
  const hidden = view.categories.find(c => c.id === 'versteckt').achievements[0];
  assert.equal(hidden.name, '???');
  assert.equal(hidden.icon, '❓');
  const firstBlood = view.categories.find(c => c.id === 'kampf').achievements[0];
  assert.equal(firstBlood.completed, true);
  assert.ok(firstBlood.reward);
  const hundred = view.categories.find(c => c.id === 'kampf').achievements[1];
  assert.equal(hundred.progress, 50);
  assert.equal(hundred.target, 100);
});

/* =========================================================
   ZONE
   ========================================================= */

await test('Zone: Kill schreibt Bestiary und schließt "Erstes Blut" ab', () => {
  const z = zone();
  const p = player(z);
  const wolf = [...z.enemies.values()].find(e => e.type === 'wolf');
  z.killEnemy(p, wolf);
  assert.equal(p.collectibles.kills.wolf, 1);
  assert.ok(p.achievements.completed.ach_first_blood);
  const view = z.achievementView(p);
  assert.ok(view.bonuses === undefined); // Erfolgsansicht liefert keine Kampfboni
  assert.equal(view.bestiary.entries.find(e => e.type === 'wolf').kills, 1);
});

await test('Zone: Bestiary-Bonus wirkt auf Schaden und Gold', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  // 1000 Kills = Stufe 5 (Perfekt): +12 % Schaden, +15 % Beute
  p.collectibles = { kills: { wolf: 1000 }, counters: { kills: 1000 } };
  const bonus = z.bestiaryFor(p, 'wolf');
  assert.equal(bonus.level, 5);
  assert.equal(bonus.damageBonus, 0.12);
  const gold = z.bestiaryReward(p, 'wolf', 100);
  assert.equal(gold.gold, 115);
  // Ohne Kenntnis keine Änderung
  const cold = z.bestiaryReward(player(z), 'wolf', 100);
  assert.equal(cold.gold, 100);
});

await test('Zone: Erfolgsbelohnung nur einmal, Titel wird vergeben', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.collectibles = { kills: { wolf: 1000 }, counters: { kills: 1000 } };
  z.collectProgress(p, { type: 'kills', enemy: 'wolf', count: 1 });
  assert.ok(p.achievements.completed.ach_hunter_1000);

  p.gold = 0;
  const res = z.claimAchievement(p, 'ach_hunter_1000');
  assert.equal(res.ok, true);
  assert.equal(res.gold, 800);
  assert.equal(res.title, 'der Schlächter');
  assert.ok(p.titles.includes('der Schlächter'));
  assert.ok(p.gold >= 800);

  assert.equal(z.claimAchievement(p, 'ach_hunter_1000').reason, 'already_claimed');
  assert.equal(z.claimAchievement(p, 'gibtsnicht').reason, 'unknown_achievement');
  assert.equal(z.claimAchievement(p, 'ach_hunter_5000').reason, 'not_completed');
});

await test('Zone: Titel nur anlegen, wenn verdient', () => {
  const z = zone();
  const p = player(z);
  assert.equal(z.setTitle(p, 'der Schlächter').reason, 'title_not_owned');
  p.titles = ['der Schlächter'];
  assert.equal(z.setTitle(p, 'der Schlächter').ok, true);
  assert.equal(p.activeTitle, 'der Schlächter');
  assert.equal(z.setTitle(p, null).ok, true);
  assert.equal(p.activeTitle, null);
});

await test('Zone: Meilensteine aus mehreren Quellen', () => {
  const z = zone();
  const p = player(z, { level: 30 });
  p.collectibles = { counters: { gather: 1000, craft: 50, dungeons: 1, raids: 1, boss: 10 } };
  const fresh = z.collectProgress(p, { type: 'craft', count: 1 });
  const ids = fresh.map(f => f.id);
  assert.ok(ids.includes('ach_gather_1000'));
  assert.ok(ids.includes('ach_craft_50'));
  assert.ok(ids.includes('ach_dungeon_1'));
  assert.ok(ids.includes('ach_raid_1'));
  assert.ok(ids.includes('ach_boss_10'));
});

await test('Zone: Sammelübersicht zählt Typen und Materialien', () => {
  const z = zone();
  const p = player(z);
  p.collectibles = { kills: { wolf: 3, skeleton: 2 }, materials: { ore_copper: 7 }, counters: { kills: 5, gather: 7 } };
  const summary = collectiblesSummary(p.collectibles);
  assert.equal(summary.kills, 5);
  assert.equal(summary.uniqueEnemies, 2);
  assert.equal(summary.uniqueMaterials, 1);
  assert.equal(summary.perEnemy.wolf, 3);
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-ach-'));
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

await test('Erfolge, Titel und Bestiary überleben Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('erfolgsheld', 'geheim123');
  store.createCharacter(acc.id, { name: 'Erfolgsheld', cls: 'rogue' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({
    ...loaded,
    achievements: { completed: { ach_first_blood: { at: 1, points: 5 } }, claimed: {} },
    collectibles: { kills: { wolf: 42 }, counters: { kills: 42 } },
    titles: ['der Schlächter'],
    bank: { slots: [], expansions: 1, gold: 250 }
  });
  const again = store.loadCharacter(acc.id, char.id);
  assert.equal(again.achievements.completed.ach_first_blood.points, 5);
  assert.equal(again.collectibles.kills.wolf, 42);
  assert.deepEqual(again.titles, ['der Schlächter']);
  assert.equal(again.bank.gold, 250);
  assert.equal(again.bank.expansions, 1);
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Erfolge ansehen und Belohnung abholen', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const ws = await connect(server.port());

  ws.send(JSON.stringify({ t: 'register', username: 'erfolgse2e', password: 'geheim123' }));
  await waitFor(ws, 'welcome');
  ws.send(JSON.stringify({ t: 'create_character', name: 'Sammlerin', cls: 'rogue' }));
  await waitFor(ws, 'characters');
  const acc = store.authenticate('erfolgse2e', 'geheim123');
  const char = store.listCharacters(acc.id)[0];
  store.saveCharacter({ ...store.loadCharacter(acc.id, char.id), level: 30 });
  ws.send(JSON.stringify({ t: 'select_character', characterId: char.id }));
  await waitFor(ws, 'entered_world');

  ws.send(JSON.stringify({ t: 'achievements' }));
  const view = await waitFor(ws, 'achievements');
  assert.equal(view.total, 25);
  assert.equal(view.categories.length, 6);

  // Server schreibt einen Erfolg gut (wie durch echtes Spielen)
  const p = server.zone.findPlayerByCharacterId(char.id);
  p.collectibles = { counters: { kills: 1 } };
  server.zone.collectProgress(p, { type: 'kills', enemy: 'wolf', count: 1 });
  ws.send(JSON.stringify({ t: 'achievement_claim', achievementId: 'ach_first_blood' }));
  const claimed = await waitFor(ws, 'achievements');
  assert.equal(claimed.claimed, 'ach_first_blood');
  assert.ok(claimed.reward.gold > 0);

  ws.send(JSON.stringify({ t: 'bestiary' }));
  const bestiary = await waitFor(ws, 'bestiary');
  assert.ok(bestiary.entries.length >= 4);

  ws.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`ERFOLGS-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Erfolgs- und Bestiarytests bestanden.');
