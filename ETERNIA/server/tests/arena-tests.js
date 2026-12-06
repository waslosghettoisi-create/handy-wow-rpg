/**
 * ETERNIA · Arena- und PvP-Suite.
 *
 *   cd ETERNIA/server && node tests/arena-tests.js
 *
 * Geprüft: Elo-Regeln (K-Faktor, Erwartungswert, Grenzen) · Ränge und Saison ·
 * Warteschlange (Formate, Gruppengröße, Stufe, Fairness) · Match-Ablauf
 * (Vorbereitung, Start, Zeitablauf, Aufgabe) · Wertungsänderungen für Teams ·
 * Ranglisten · Persistenz · E2E-Duell über echte Clients.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import {
  ARENA_RULES, ARENA_TIERS, ARENA_FORMATS, SEASON_REWARDS,
  tierForRating, seasonIndex, seasonEndsIn, kFactor, expectedScore, applyResult,
  teamRatings, ArenaQueue, createMatch, startMatch, finishMatch, timeoutResult,
  teamHealthFraction, seasonRewardFor, arenaView, matchView, leaderboard
} from '../src/arena.js';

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

const P = (id, rating = 1200, level = 40, matches = 0) => ({ charId: id, name: id.toUpperCase(), rating, level, matches, hp: 1000, maxHp: 1000 });

/* =========================================================
   REGELN
   ========================================================= */

await test('sieben Ränge von Holz bis Legende', () => {
  assert.equal(ARENA_TIERS.length, 7);
  assert.equal(tierForRating(0).id, 'holz');
  assert.equal(tierForRating(999).id, 'holz');
  assert.equal(tierForRating(1000).id, 'bronze');
  assert.equal(tierForRating(1400).id, 'silber');
  assert.equal(tierForRating(1800).id, 'gold');
  assert.equal(tierForRating(2200).id, 'platin');
  assert.equal(tierForRating(2600).id, 'diamant');
  assert.equal(tierForRating(3000).id, 'legende');
  assert.equal(tierForRating(99999).id, 'legende');
  // keine Lücken
  for (let i = 1; i < ARENA_TIERS.length; i++) {
    assert.equal(ARENA_TIERS[i].min, ARENA_TIERS[i - 1].max + 1);
  }
});

await test('zwei Formate mit Größe und Mindeststufe', () => {
  assert.deepEqual(ARENA_FORMATS, ['duel', 'arena3']);
  assert.equal(ARENA_RULES.formats.duel.size, 1);
  assert.equal(ARENA_RULES.formats.duel.minLevel, 10);
  assert.equal(ARENA_RULES.formats.arena3.size, 3);
  assert.equal(ARENA_RULES.formats.arena3.minLevel, 20);
});

await test('Saison dauert 8 Wochen und liefert Restzeit', () => {
  const t = Date.UTC(2026, 0, 1);
  assert.equal(seasonIndex(t + 8 * 7 * 86400000), seasonIndex(t) + 1);
  const rest = seasonEndsIn(t);
  assert.ok(rest > 0 && rest <= 8 * 7 * 86400);
});

/* =========================================================
   ELO
   ========================================================= */

await test('K-Faktor sinkt mit Erfahrung', () => {
  assert.equal(kFactor(0), 32);
  assert.equal(kFactor(29), 32);
  assert.equal(kFactor(30), 24);
  assert.equal(kFactor(99), 24);
  assert.equal(kFactor(100), 16);
  assert.equal(kFactor(5000), 16);
});

await test('Erwartungswert: gleich stark = 0.5, stärker = > 0.5', () => {
  assert.ok(Math.abs(expectedScore(1200, 1200) - 0.5) < 1e-9);
  assert.ok(expectedScore(1600, 1200) > 0.9);
  assert.ok(expectedScore(1200, 1600) < 0.1);
  // Symmetrie
  assert.ok(Math.abs(expectedScore(1200, 1400) + expectedScore(1400, 1200) - 1) < 1e-9);
});

await test('Sieg gegen Stärkere bringt mehr als gegen Schwächere', () => {
  const vsStrong = applyResult(1200, 0, true, 1600) - 1200;
  const vsWeak = applyResult(1200, 0, true, 900) - 1200;
  assert.ok(vsStrong > vsWeak);
  assert.ok(vsStrong > 16);
  assert.ok(vsWeak > 0);
});

await test('Niederlage gegen Schwächere kostet mehr', () => {
  const lostToWeak = 1200 - applyResult(1200, 0, false, 900);
  const lostToStrong = 1200 - applyResult(1200, 0, false, 1600);
  assert.ok(lostToWeak > lostToStrong);
  assert.ok(lostToWeak > 0);
});

await test('Wertung bleibt in den Grenzen', () => {
  // Ein einzelner Verlust kann die Wertung nicht unter das Minimum drücken
  assert.ok(applyResult(801, 0, false, 3000) >= ARENA_RULES.minRating);
  assert.equal(applyResult(800, 0, false, 3000), ARENA_RULES.minRating);
  // Obergrenze: gegen einen viel schwächeren Gegner bringt ein Sieg fast nichts
  assert.ok(applyResult(3499, 200, true, 1) <= ARENA_RULES.maxRating);
  assert.ok(applyResult(2000, 200, true, 100) <= ARENA_RULES.maxRating);
});

await test('Teamwertung nutzt den Durchschnitt', () => {
  const r = teamRatings([{ rating: 1200 }, { rating: 1400 }, { rating: 1600 }]);
  assert.equal(r.average, 1400);
  assert.deepEqual(r.players, [1200, 1400, 1600]);
  assert.equal(teamRatings([]).average, ARENA_RULES.startRating);
});

/* =========================================================
   WARTESCHLANGE
   ========================================================= */

await test('Anmeldung prüft Format, Größe und Stufe', () => {
  const q = new ArenaQueue();
  assert.equal(q.enqueue({ format: 'gibtsnicht', players: [P('a')] }).reason, 'unknown_format');
  assert.equal(q.enqueue({ format: 'arena3', players: [P('a')] }).reason, 'wrong_group_size');
  assert.equal(q.enqueue({ format: 'duel', players: [P('a'), P('b')] }).reason, 'wrong_group_size');
  assert.equal(q.enqueue({ format: 'duel', players: [P('a', 1200, 5)] }).reason, 'level_too_low');
  assert.equal(q.enqueue({ format: 'duel', players: [P('a')] }).ok, true);
  assert.equal(q.enqueue({ format: 'duel', players: [P('a')] }).reason, 'already_queued');
});

await test('Zwei Wartende werden gepaart, die Warteschlange leert sich', () => {
  const q = new ArenaQueue();
  q.enqueue({ format: 'duel', players: [P('a', 1200)] });
  assert.equal(q.tryMatch('duel'), null);          // einer allein reicht nicht
  q.enqueue({ format: 'duel', players: [P('b', 1250)] });
  assert.equal(q.size('duel'), 2);
  const pair = q.tryMatch('duel');
  assert.ok(pair);
  assert.equal(pair.teamA[0].charId, 'a');
  assert.equal(pair.teamB[0].charId, 'b');
  assert.equal(q.size('duel'), 0);
  assert.equal(q.inQueue('a'), false);
});

await test('Ähnliche Wertung wird bevorzugt', () => {
  const q = new ArenaQueue();
  const now = Date.now();
  q.entries.push(
    { id: 'q1', format: 'duel', players: [P('a', 1200)], enqueuedAt: now },
    { id: 'q2', format: 'duel', players: [P('b', 2200)], enqueuedAt: now },
    { id: 'q3', format: 'duel', players: [P('c', 1250)], enqueuedAt: now }
  );
  const pair = q.tryMatch('duel', now + 1000);
  assert.equal(pair.teamA[0].charId, 'a');
  assert.equal(pair.teamB[0].charId, 'c');
  assert.ok(pair.ratingDiff < 200);
});

await test('Verlassen der Warteschlange', () => {
  const q = new ArenaQueue();
  q.enqueue({ format: 'duel', players: [P('a')] });
  assert.equal(q.leave('a').ok, true);
  assert.equal(q.leave('a').reason, 'not_queued');
  assert.equal(q.size('duel'), 0);
});

/* =========================================================
   MATCH
   ========================================================= */

await test('Match: Vorbereitung, Start, Abschluss', () => {
  const res = createMatch({ format: 'duel', teamA: [P('a', 1200)], teamB: [P('b', 1200)] });
  assert.equal(res.ok, true);
  const m = res.match;
  assert.equal(m.state, 'preparation');
  assert.ok(m.preparationEndsAt > m.createdAt);
  finishMatch(m, { winner: 'A', reason: 'kills' });
  assert.equal(m.state, 'finished');
  assert.equal(m.winner, 'A');
  assert.equal(finishMatch(m, { winner: 'B' }).reason, 'already_finished');
});

await test('Gleiche Wertung: Sieger +16, Verlierer −16', () => {
  const m = createMatch({ format: 'duel', teamA: [P('a', 1200)], teamB: [P('b', 1200)] }).match;
  finishMatch(m, { winner: 'A', reason: 'kills' });
  const a = m.ratingChanges.A[0];
  const b = m.ratingChanges.B[0];
  assert.equal(a.delta, 16);
  assert.equal(b.delta, -16);
  assert.equal(a.after + b.after, 2400);           // Nullsumme
  assert.equal(a.tier, 'bronze');
});

await test('Unentschieden ändert nichts', () => {
  const m = createMatch({ format: 'duel', teamA: [P('a', 1500)], teamB: [P('b', 1300)] }).match;
  finishMatch(m, { winner: 'draw', reason: 'timeout' });
  assert.equal(m.ratingChanges.A[0].delta, 0);
  assert.equal(m.ratingChanges.B[0].delta, 0);
});

await test('3v3: Teamdurchschnitt entscheidet die Erwartung', () => {
  const teamA = [P('a1', 2000), P('a2', 1200), P('a3', 1200)];
  const teamB = [P('b1', 1400), P('b2', 1400), P('b3', 1400)];
  const m = createMatch({ format: 'arena3', teamA, teamB }).match;
  finishMatch(m, { winner: 'B', reason: 'kills' });
  // Team A hat den höheren Schnitt (1467) → Niederlage kostet mehr als Team B gewinnt
  assert.ok(m.ratingChanges.A[0].delta < 0);
  assert.ok(m.ratingChanges.B[0].delta > 0);
});

await test('Zeitablauf: mehr Restleben gewinnt', () => {
  const m = createMatch({ format: 'duel', teamA: [P('a')], teamB: [P('b')] }).match;
  const res = timeoutResult(m, 0.8, 0.2);
  assert.equal(res.winner, 'A');
  assert.equal(res.reason, 'timeout');
  const even = timeoutResult(m, 0.5, 0.5);
  assert.equal(even.winner, 'draw');
});

await test('Restleben eines Teams als Anteil', () => {
  assert.equal(teamHealthFraction([{ hp: 500, maxHp: 1000 }]), 0.5);
  assert.equal(teamHealthFraction([{ hp: 0, maxHp: 1000 }, { hp: 1000, maxHp: 1000 }]), 0.5);
  assert.equal(teamHealthFraction([]), 0);
  assert.equal(teamHealthFraction([{ hp: 9999, maxHp: 1000 }]), 1);
});

await test('Saisonbelohnung nach Rang', () => {
  assert.equal(SEASON_REWARDS.length, 7);
  assert.equal(seasonRewardFor(3100).tier, 'legende');
  assert.equal(seasonRewardFor(3100).mount, true);
  assert.equal(seasonRewardFor(1850).tier, 'gold');
  assert.equal(seasonRewardFor(900).tier, 'holz');
});

/* =========================================================
   ANSICHTEN
   ========================================================= */

await test('Arenaansicht: Wertung, Quote, Serie, Belohnung', () => {
  const view = arenaView({
    arenaRating: 1850, arenaWins: 30, arenaLosses: 10, arenaStreak: 4,
    arenaBest: 1900, arenaMatches: 40
  }, { leaderboard: [{ rank: 1, name: 'Bester', rating: 2500 }] });
  assert.equal(view.rating, 1850);
  assert.equal(view.tier, 'gold');
  assert.equal(view.winRate, 75);
  assert.equal(view.total, 40);
  assert.equal(view.nextTier.name, 'Platin');
  assert.equal(view.nextTier.remaining, 350);
  assert.equal(view.seasonReward.tier, 'gold');
  assert.equal(view.formats.length, 2);
  assert.equal(view.leaderboard.length, 1);
});

await test('Rangliste sortiert nach Wertung und zählt Ränge', () => {
  const list = leaderboard([
    { characterId: 'c1', name: 'Alpha', arenaRating: 1800, arenaWins: 10 },
    { characterId: 'c2', name: 'Beta', arenaRating: 2400, arenaWins: 20 },
    { characterId: 'c3', name: 'Gamma', arenaRating: 2100, arenaWins: 5 },
    { characterId: 'c4', name: 'Ohne', arenaRating: 0, arenaWins: 0, arenaLosses: 0 }
  ]);
  assert.equal(list.length, 3);
  assert.equal(list[0].name, 'Beta');
  assert.equal(list[0].rank, 1);
  assert.equal(list[1].name, 'Gamma');
  assert.equal(list[2].tier, 'Gold');
});

await test('Matchansicht zeigt Teams und Änderungen', () => {
  const m = createMatch({ format: 'duel', teamA: [P('a', 1200)], teamB: [P('b', 1200)] }).match;
  finishMatch(m, { winner: 'A' });
  const view = matchView(m);
  assert.equal(view.state, 'finished');
  assert.equal(view.winner, 'A');
  assert.equal(view.teamA.length, 1);
  assert.ok(view.ratingChanges.A[0].delta > 0);
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-arena-'));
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
function waitFor(ws, type, timeoutMs = 4000, pred = null) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const iv = setInterval(() => {
      const idx = ws.inbox.findIndex(m => m.t === type && (!pred || pred(m)));
      if (idx >= 0) { clearInterval(iv); resolve(ws.inbox.splice(idx, 1)[0]); }
      else if (Date.now() - started > timeoutMs) { clearInterval(iv); reject(new Error('timeout:' + type)); }
    }, 20);
  });
}

await test('Wertung überlebt Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('arenahals', 'geheim123');
  store.createCharacter(acc.id, { name: 'Arenahals', cls: 'rogue' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({
    ...loaded, arenaRating: 2150, arenaWins: 45, arenaLosses: 12,
    arenaStreak: 3, arenaBest: 2200, arenaMatches: 57
  });
  const again = store.loadCharacter(acc.id, char.id);
  assert.equal(again.arenaRating, 2150);
  assert.equal(again.arenaWins, 45);
  assert.equal(again.arenaLosses, 12);
  assert.equal(again.arenaStreak, 3);
  assert.equal(again.arenaBest, 2200);
  assert.equal(again.arenaMatches, 57);
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Duell über Warteschlange mit Aufgabe', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  async function login(username, name, cls) {
    const ws = await connect(port);
    ws.send(JSON.stringify({ t: 'register', username, password: 'geheim123' }));
    await waitFor(ws, 'welcome');
    ws.send(JSON.stringify({ t: 'create_character', name, cls }));
    await waitFor(ws, 'characters');
    const acc = store.authenticate(username, 'geheim123');
    const ch = store.listCharacters(acc.id)[0];
    store.saveCharacter({ ...store.loadCharacter(acc.id, ch.id), level: 40, arenaRating: 1200 });
    ws.send(JSON.stringify({ t: 'select_character', characterId: ch.id }));
    await waitFor(ws, 'entered_world');
    return { ws, charId: ch.id };
  }

  const A = await login('arenakaempfer', 'Arenakaempfer', 'warrior');
  const B = await login('arenaheldin', 'Arenaheldin', 'mage');

  A.ws.send(JSON.stringify({ t: 'arena_queue', format: 'duel' }));
  await waitFor(A.ws, 'arena_queue');
  B.ws.send(JSON.stringify({ t: 'arena_queue', format: 'duel' }));

  const startA = await waitFor(A.ws, 'arena_start');
  const startB = await waitFor(B.ws, 'arena_start');
  assert.equal(startA.side, 'A');
  assert.equal(startB.side, 'B');
  assert.equal(startA.match.teamA[0].name, 'Arenakaempfer');

  // Einer gibt auf → der andere gewinnt
  B.ws.send(JSON.stringify({ t: 'arena_forfeit' }));
  const resultA = await waitFor(A.ws, 'arena_result');
  const resultB = await waitFor(B.ws, 'arena_result');
  assert.equal(resultA.won, true);
  assert.equal(resultA.delta, 16);
  assert.equal(resultB.won, false);
  assert.equal(resultB.delta, -16);

  A.ws.close(); B.ws.close();
  await new Promise(r => setTimeout(r, 200));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`ARENA-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Arenatests bestanden.');
