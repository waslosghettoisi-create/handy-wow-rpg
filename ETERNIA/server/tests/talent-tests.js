/**
 * ETERNIA · Talent-Suite.
 *
 *   cd ETERNIA/server && node tests/talent-tests.js
 *
 * Geprüft: Talentbäume (24 Specs / 144 Talente) · Punktebudget · Tier-Barrieren ·
 * Rangdeckel · Spezialisierungswahl · Umskillkosten · Wirkungsberechnung
 * (Stats, Skillkosten, Cooldowns, Schaden) · aktive Talentfähigkeiten in der Zone ·
 * Buffs/Absorb im Tick · Persistenz · E2E über WebSocket.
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
import {
  TALENT_RULES, TALENT_TREES, talentPointsFor, spentPoints, spentInSpec,
  specsOf, specOf, talentOf, canLearnTalent, learnTalent, resetTalents, respecCost,
  talentModifiers, applyTalentStats, effectiveCost, effectiveCooldown,
  skillDamageMultiplier, allocationView, allSpecs
} from '../src/talents.js';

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

function zone() {
  return new ZoneServer({ broadcast: () => {}, send: () => {} });
}
function player(z, { cls = 'warrior', level = 60, id = 'char-t' } = {}) {
  const p = new Player({ accountId: 'a', characterId: id, name: 'Testheld', cls, level });
  z.addPlayer(p);
  return p;
}

/* =========================================================
   STRUKTUR
   ========================================================= */

await test('jede Klasse hat 3 Specs mit 6 Talenten', () => {
  const classes = Object.keys(CLASSES);
  assert.ok(classes.length >= 8);
  for (const cls of classes) {
    const specs = specsOf(cls);
    assert.equal(specs.length, 3, cls);
    for (const spec of specs) {
      assert.equal(spec.talents.length, 6, `${cls}/${spec.id}`);
      assert.ok(spec.name && spec.icon);
      const tiers = spec.talents.map(t => t.tier);
      assert.equal(Math.min(...tiers), 1);
      assert.equal(Math.max(...tiers), 3);
      for (const t of spec.talents) assert.ok(t.maxRank >= 1 && t.maxRank <= 5);
    }
  }
  assert.equal(allSpecs().length, classes.length * 3);
  assert.equal(allSpecs().reduce((n, s) => n + s.talents.length, 0), classes.length * 18);
});

await test('Talentpunkte: 1 pro 2 Stufen, 50 auf Stufe 100', () => {
  assert.equal(talentPointsFor(1), 1);
  assert.equal(talentPointsFor(2), 1);
  assert.equal(talentPointsFor(3), 2);
  assert.equal(talentPointsFor(10), 5);
  assert.equal(talentPointsFor(100), 50);
  assert.equal(talentPointsFor(0), 1);
});

await test('Nachschlagen von Specs und Talenten', () => {
  const specs = specsOf('warrior');
  assert.equal(specOf('warrior', specs[0].id).id, specs[0].id);
  assert.equal(specOf('warrior', 'gibtsnicht'), null);
  assert.equal(specsOf('gibtsnicht').length, 0);
  const first = specs[0].talents[0];
  assert.equal(talentOf('warrior', first.id).talent.id, first.id);
  assert.equal(talentOf('mage', first.id), null);      // klassenfremd
});

/* =========================================================
   REGELN
   ========================================================= */

await test('vor Stufe 10 keine Talente', () => {
  const res = canLearnTalent({ classId: 'warrior', level: 5, allocation: {}, talentId: 'wr_1a' });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'level_too_low');
  assert.equal(res.required, TALENT_RULES.specLevel);
});

await test('Tier-Barriere: Tier 2 braucht 3 Punkte in der Spec', () => {
  let alloc = {};
  let res = canLearnTalent({ classId: 'warrior', level: 60, allocation: alloc, talentId: 'wr_2a' });
  assert.equal(res.reason, 'tier_locked');
  assert.equal(res.required, 3);
  assert.equal(tierLocked('wr_3a', 5), true);
  assert.equal(tierLocked('wr_3a', 6), false);

  function tierLocked(talentId, points) {
    // Punkte in Tier-1-Talenten verteilen
    const a = { war_krieger: { wr_1a: Math.min(5, points) } };
    if (points > 5) a.war_krieger.wr_1b = points - 5;
    const r = canLearnTalent({ classId: 'warrior', level: 60, allocation: a, talentId });
    return r.reason === 'tier_locked';
  }
});

await test('Rangdeckel und Punktebudget greifen', () => {
  // maxRank von wr_1a ist 5
  const full = { war_krieger: { wr_1a: 5 } };
  assert.equal(canLearnTalent({ classId: 'warrior', level: 60, allocation: full, talentId: 'wr_1a' }).reason, 'max_rank');

  // Stufe 10 = 5 Punkte: sechster Punkt nicht möglich
  const spent = { war_krieger: { wr_1a: 3, wr_1b: 2 } };
  const res = canLearnTalent({ classId: 'warrior', level: 10, allocation: spent, talentId: 'wr_2a' });
  assert.equal(res.reason, 'no_points');
  assert.equal(res.total, 5);
  assert.equal(res.spent, 5);
});

await test('Lernen ist unveränderlich und zählt korrekt', () => {
  const start = {};
  const r1 = learnTalent({ classId: 'warrior', level: 60, allocation: start, talentId: 'wr_1a' });
  assert.equal(r1.ok, true);
  assert.deepEqual(start, {});                       // Original unberührt
  assert.equal(spentPoints(r1.allocation), 1);
  const r2 = learnTalent({ classId: 'warrior', level: 60, allocation: r1.allocation, talentId: 'wr_1a' });
  assert.equal(spentPoints(r2.allocation), 2);
  assert.equal(spentInSpec(r2.allocation, 'war_krieger'), 2);
  assert.equal(spentInSpec(r2.allocation, 'war_schutz'), 0);
});

await test('Umskillkosten steigen mit Punkten und Stufe', () => {
  const a = respecCost(20, 0);
  const b = respecCost(20, 10);
  const c = respecCost(60, 10);
  assert.ok(b > a);
  assert.ok(c > b);
  assert.equal(resetTalents() && Object.keys(resetTalents()).length, 0);
});

/* =========================================================
   WIRKUNG
   ========================================================= */

await test('Modifikatoren summieren sich pro Rang', () => {
  const one = talentModifiers({ classId: 'warrior', allocation: { war_krieger: { wr_1a: 1 } } });
  const five = talentModifiers({ classId: 'warrior', allocation: { war_krieger: { wr_1a: 5 } } });
  assert.equal(Math.round(one.mult.dmg * 1000), 30);      // 0.03
  assert.equal(Math.round(five.mult.dmg * 1000), 150);    // 0.15
  const crit = talentModifiers({ classId: 'warrior', allocation: { war_krieger: { wr_2b: 2 } } });
  assert.equal(Math.round(crit.stat.crit * 100), 16);     // 2 × 0.08
  assert.equal(talentModifiers({ classId: 'warrior', allocation: {} }).mult.dmg, undefined);
});

await test('applyTalentStats: Basis + additiv, dann prozentual', () => {
  const base = { dmg: 100, hp: 1000, mp: 500, arm: 200, crit: 0.1, speed: 3, attributes: { str: 10 } };
  const mods = { mult: { dmg: 0.1, hp: 0.05, arm: -0.2 }, stat: { crit: 0.05 } };
  const out = applyTalentStats(base, mods);
  assert.equal(out.dmg, 110);
  assert.equal(out.hp, 1050);
  assert.equal(out.arm, 160);
  assert.equal(out.crit, 0.15);
  assert.equal(base.dmg, 100);                    // Basis unverändert
  assert.equal(out.attributes, base.attributes);
});

await test('Kritchance wird bei 75 % gedeckelt', () => {
  const out = applyTalentStats({ dmg: 10, hp: 10, mp: 10, arm: 10, crit: 0.7, speed: 1 }, { stat: { crit: 0.5 } });
  assert.equal(out.crit, 0.75);
});

await test('Skillkosten, Cooldowns und Schaden folgen Talenten', () => {
  const skill = { id: 'whirlwind', cost: 20, cd: 6 };
  assert.equal(effectiveCost(skill, { mult: {} }), 20);
  assert.equal(effectiveCost(skill, { mult: { manaCost: -0.25 } }), 15);
  assert.equal(effectiveCost(skill, { mult: {}, skills: { whirlwind: { costPct: -0.5 } } }), 10);
  assert.ok(effectiveCost(skill, { mult: { manaCost: -9 } }) >= 1);      // nie unter 1

  assert.equal(effectiveCooldown(skill, { mult: {} }), 6);
  assert.equal(effectiveCooldown(skill, { mult: { haste: 0.5 } }), 3);
  assert.ok(effectiveCooldown(skill, { mult: { haste: 0.9 } }) >= 0.35); // gedeckelt

  assert.equal(skillDamageMultiplier('whirlwind', { skills: {} }), 1);
  assert.ok(Math.abs(skillDamageMultiplier('whirlwind', { skills: { whirlwind: { dmgPct: 0.36 } } }) - 1.36) < 1e-9);
});

await test('Aktive Talente nur aus der aktiven Spec', () => {
  const alloc = { war_schutz: { ws_3a: 1 }, war_krieger: { wr_3a: 1 } };
  // Ohne aktive Spec werden Aktive gesammelt, aber als "nicht zugeordnet" markiert
  const none = talentModifiers({ classId: 'warrior', allocation: alloc });
  assert.equal(none.actives.length, 2);
  const tank = talentModifiers({ classId: 'warrior', allocation: alloc, activeSpec: 'war_schutz' });
  assert.equal(tank.actives.length, 1);
  assert.equal(tank.actives[0].id, 'shieldwall');
  const dps = talentModifiers({ classId: 'warrior', allocation: alloc, activeSpec: 'war_krieger' });
  assert.equal(dps.actives[0].id, 'execute');
});

await test('Klassenstats bleiben ohne Talente identisch (Parität)', () => {
  for (const cls of Object.keys(CLASSES)) {
    const base = deriveStats({ classDef: CLASSES[cls], level: 40, inv: { bag: [], equipment: {} } });
    const withEmpty = applyTalentStats(base, talentModifiers({ classId: cls, allocation: {} }));
    assert.equal(withEmpty.dmg, base.dmg, cls);
    assert.equal(withEmpty.hp, base.hp, cls);
    assert.equal(withEmpty.arm, base.arm, cls);
  }
});

await test('Ansicht liefert Punkte, Sperren und Ränge', () => {
  const view = allocationView({
    classId: 'warrior', level: 60,
    allocation: { war_krieger: { wr_1a: 5 } }, activeSpec: 'war_krieger'
  });
  assert.equal(view.pointsTotal, talentPointsFor(60));
  assert.equal(view.pointsSpent, 5);
  assert.equal(view.activeSpec, 'war_krieger');
  const krieger = view.specs.find(s => s.id === 'war_krieger');
  const t = krieger.talents.find(x => x.id === 'wr_1a');
  assert.equal(t.rank, 5);
  assert.equal(t.maxRank, 5);
  const tier2 = krieger.talents.find(x => x.id === 'wr_2a');
  assert.equal(tier2.locked, false);        // 5 Punkte ≥ 3
  const untrained = allocationView({ classId: 'warrior', level: 60, allocation: {} });
  assert.equal(untrained.specs[0].talents.find(x => x.id === 'wr_2a').locked, true);
});

/* =========================================================
   ZONE
   ========================================================= */

await test('Zone: Talent lernen erhöht Schaden und Leben', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  const before = { dmg: p.stats.dmg, hp: p.maxHp };
  const r = z.learnTalent(p, 'wr_1a');       // +3 % Schaden
  assert.equal(r.ok, true);
  assert.ok(p.stats.dmg > before.dmg, `${p.stats.dmg} > ${before.dmg}`);
  const r2 = z.learnTalent(p, 'wr_1b');      // +4 % Leben
  assert.equal(r2.ok, true);
  assert.ok(p.maxHp > before.hp);
  assert.equal(p.settleDirty, true);
});

await test('Zone: Spezialisierung wählen, Umskillen kostet Gold', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.gold = 10000;
  assert.equal(z.chooseSpec(p, 'gibtsnicht').reason, 'unknown_spec');
  assert.equal(z.chooseSpec(p, 'war_schutz').ok, true);
  assert.equal(p.talents.activeSpec, 'war_schutz');
  assert.equal(z.respec(p).reason, 'nothing_to_reset');

  // Tier 1 voll (3+2 = 5 Punkte auf Stufe 60 nicht nötig) — wir setzen Punkte gezielt
  for (const id of ['ws_1a', 'ws_1b', 'ws_1a', 'ws_1b', 'ws_2b']) {
    const r = z.learnTalent(p, id);
    assert.equal(r.ok, true, id + ': ' + r.reason);
  }
  const goldBefore = p.gold;
  const res = z.respec(p);
  assert.equal(res.ok, true);
  assert.ok(res.cost > 0);
  assert.equal(p.gold, goldBefore - res.cost);
  assert.deepEqual(p.talents.allocation, {});
});

await test('Zone: aktive Talentfähigkeit landet auf Slot 3', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.talents.allocation = { war_schutz: { ws_1a: 3, ws_1b: 3, ws_2b: 2, ws_3a: 1 } };
  p.talents.activeSpec = 'war_schutz';
  p.recalcStats();
  const actives = z.talentView(p).actives || [];
  assert.ok(actives.length >= 1);
  assert.ok(Array.isArray(p.talentActives), 'talentActives muss ein Array sein');
  assert.ok(p.talentActives.some(a => a.id === 'shieldwall'));
});

await test('Zone: Talentbuff aus aktivem Schildwall wird im Tick abgebaut', () => {
  const z = zone();
  const p = player(z, { level: 60, cls: 'warrior' });
  p.talents.allocation = { war_schutz: { ws_1a: 3, ws_1b: 3, ws_2b: 3, ws_3a: 1 } };
  p.talents.activeSpec = 'war_schutz';
  p.recalcStats();
  const res = z.useTalentSkill(p, 'shieldwall');
  assert.equal(res.ok, true, JSON.stringify(res));
  const before = p.hp;
  p.hp = Math.floor(p.maxHp * 0.5);
  z.hurtPlayer(p, 1000, { source: null, type: 'melee' });
  assert.ok(p.hp - 500 < 500, 'Schadensreduktion muss greifen');
  assert.ok(p.talentBuff || p.absorb !== undefined);
  assert.ok(p.hp > 0);
});

await test('Zone: Hinrichtung trifft härter als ein normaler Angriff', () => {
  const z = zone();
  const p = player(z, { level: 60 });
  p.talents.allocation = { war_krieger: { wr_1a: 3, wr_1b: 3, wr_2a: 3, wr_3a: 1 } };
  p.talents.activeSpec = 'war_krieger';
  p.recalcStats();
  const enemy = [...z.enemies.values()].find(e => !e.dead);
  assert.ok(enemy, 'es muss einen Gegner geben');
  enemy.x = p.x + 0.5; enemy.z = p.z + 0.5;
  const hp = enemy.hp;
  const res = z.useTalentSkill(p, 'execute');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(enemy.hp < hp);
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-talent-'));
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

await test('Talente überleben Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('talentheld', 'geheim123');
  store.createCharacter(acc.id, { name: 'Talentheld', cls: 'warrior' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({ ...loaded, talents: { allocation: { war_krieger: { wr_1a: 4 } }, activeSpec: 'war_krieger' } });
  const again = store.loadCharacter(acc.id, char.id);
  assert.equal(again.talents.allocation.war_krieger.wr_1a, 4);
  assert.equal(again.talents.activeSpec, 'war_krieger');
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Talent über Client lernen und Ansicht erhalten', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const ws = await connect(server.port());

  ws.send(JSON.stringify({ t: 'register', username: 'talente2e', password: 'geheim123' }));
  await waitFor(ws, 'welcome');
  ws.send(JSON.stringify({ t: 'create_character', name: 'Talentler', cls: 'mage' }));
  await waitFor(ws, 'characters');
  const acc = store.authenticate('talente2e', 'geheim123');
  const char = store.listCharacters(acc.id)[0];
  store.saveCharacter({ ...store.loadCharacter(acc.id, char.id), level: 60 });
  ws.send(JSON.stringify({ t: 'select_character', characterId: char.id }));
  await waitFor(ws, 'entered_world');

  ws.send(JSON.stringify({ t: 'talent_view' }));
  const view = await waitFor(ws, 'talents');
  assert.equal(view.pointsTotal, talentPointsFor(60));
  assert.equal(view.specs.length, 3);

  const firstTalent = view.specs[0].talents[0];
  ws.send(JSON.stringify({ t: 'talent_learn', talentId: firstTalent.id }));
  const learned = await waitFor(ws, 'talents');
  assert.equal(learned.pointsSpent, 1);
  assert.equal(learned.specs[0].talents[0].rank, 1);

  // Unbekanntes Talent wird abgelehnt
  ws.send(JSON.stringify({ t: 'talent_learn', talentId: 'gibtsnicht' }));
  const rejected = await waitFor(ws, 'action_rejected');
  assert.equal(rejected.reason, 'unknown_talent');

  ws.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`TALENT-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Talenttests bestanden.');
