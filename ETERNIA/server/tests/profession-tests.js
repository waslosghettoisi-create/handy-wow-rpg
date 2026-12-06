/**
 * ETERNIA · Berufe-Suite.
 *
 *   cd ETERNIA/server && node tests/profession-tests.js
 *
 * Geprüft: 5 Berufe · 15 Materialien · 22 Sammelknoten · Rezepte und Ränge ·
 * Sammelertrag (Rang, Knotenstufe, Erschöpfung, Respawn) · Handwerk
 * (Materialverbrauch, Rangprüfung, Meisterstück) · Berufsgrenze (2) ·
 * Wertefluss in die Zone · Persistenz · E2E über WebSocket.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import { ZoneServer, Player, professionForNode } from '../src/zone.js';
import {
  MATERIALS, MATERIAL_ORDER, PROFESSIONS, PROFESSION_ORDER, GATHER_NODES,
  materialOf, makeMaterial, professionOf, recipeOf, professionXpFor, rankXpNeeded,
  rankOf, canCraft, craft, gatherYield, professionView, materialCounts, materialList
} from '../src/professions.js';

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

function zone(opts = {}) {
  return new ZoneServer({ broadcast: () => {}, send: () => {}, ...opts });
}
function player(z, { cls = 'warrior', level = 60, id = 'char-p' } = {}) {
  const p = new Player({ accountId: 'a', characterId: id, name: 'Berufsheld', cls, level });
  z.addPlayer(p);
  return p;
}
function stockMaterials(p, defId, count) {
  const m = makeMaterial(defId, count);
  let idx = p.inv.bag.findIndex(s => s === null);
  if (idx < 0) { p.inv.bag.push(m); return; }
  p.inv.bag[idx] = m;
}

/* =========================================================
   DATEN
   ========================================================= */

await test('5 Berufe mit Rängen und Rezepten', () => {
  assert.equal(PROFESSION_ORDER.length, 5);
  assert.deepEqual(PROFESSION_ORDER, ['schmiedekunst', 'alchemie', 'lederverarbeitung', 'verzauberung', 'kraeuterkunde']);
  for (const id of PROFESSION_ORDER) {
    const prof = PROFESSIONS[id];
    assert.ok(prof.name && prof.icon);
    assert.equal(prof.ranks.length, 5);
    assert.equal(prof.maxRank, 5);
    assert.ok(prof.recipes.length >= 5, id);
    for (const r of prof.recipes) {
      assert.equal(r.profession, id);
      assert.ok(r.rank >= 1 && r.rank <= 5);
      assert.ok(Object.keys(r.requires).length > 0);
    }
  }
  assert.equal(professionOf('gibtsnicht'), null);
});

await test('15 Materialien mit Tier, Preis und Stapelgröße', () => {
  assert.equal(MATERIAL_ORDER.length, 15);
  for (const id of MATERIAL_ORDER) {
    const m = MATERIALS[id];
    assert.ok(m.name && m.tier >= 1 && m.tier <= 4);
    assert.ok(m.stackSize >= 20);
    assert.ok(m.price > 0);
  }
  assert.equal(materialOf('gibtsnicht'), null);
  const mat = makeMaterial('ore_copper', 7);
  assert.equal(mat.count, 7);
  assert.equal(mat.defId, 'ore_copper');
  assert.ok(mat.itemId);
  assert.equal(makeMaterial('gibtsnicht', 1), null);
});

await test('22 Sammelknoten in vier Stufen mit Respawn', () => {
  assert.equal(GATHER_NODES.length, 22);
  for (const node of GATHER_NODES) {
    assert.ok(node.id && node.type);
    assert.ok(node.tier >= 1 && node.tier <= 4);
    assert.ok(node.respawn >= 30);
    assert.ok(MATERIALS[node.type], `Material ${node.type} muss existieren`);
  }
  const ids = new Set(GATHER_NODES.map(n => n.id));
  assert.equal(ids.size, GATHER_NODES.length);
  for (const tier of [1, 2, 3, 4]) {
    assert.ok(GATHER_NODES.some(n => n.tier === tier), 'Stufe ' + tier);
  }
});

await test('Rezepte sind über recipeOf auffindbar', () => {
  const found = recipeOf('smith_klinge_1');
  assert.equal(found.profession.id, 'schmiedekunst');
  assert.equal(found.recipe.name, 'Kupferklinge');
  assert.equal(recipeOf('gibtsnicht'), null);
  // Jede Zutat eines Rezepts ist ein echtes Material
  for (const prof of Object.values(PROFESSIONS)) {
    for (const r of prof.recipes) {
      for (const defId of Object.keys(r.requires)) {
        assert.ok(MATERIALS[defId], `${r.id}: ${defId}`);
      }
    }
  }
});

/* =========================================================
   RÄNGE
   ========================================================= */

await test('Rangschwellen wachsen und deckeln bei Großmeister', () => {
  assert.ok(rankXpNeeded(2) > rankXpNeeded(1));
  assert.ok(rankXpNeeded(4) > rankXpNeeded(3));
  assert.equal(rankOf('schmiedekunst', 0).rank, 1);
  assert.equal(rankOf('schmiedekunst', 0).name, 'Lehrling');
  const r2 = rankOf('schmiedekunst', rankXpNeeded(1));
  assert.equal(r2.rank, 2);
  assert.equal(r2.name, 'Geselle');
  const huge = rankOf('schmiedekunst', 999999);
  assert.equal(huge.rank, 5);
  assert.equal(huge.name, 'Großmeister');
  assert.equal(huge.next, 0);
  assert.equal(rankOf('gibtsnicht', 100).rank, 0);
});

await test('Berufs-XP skalieren mit der Stufe', () => {
  assert.equal(professionXpFor({ tier: 1 }), 10);
  assert.equal(professionXpFor({ tier: 3 }), 30);
  assert.equal(professionXpFor({ rank: 4 }), 40);
});

/* =========================================================
   SAMMELN
   ========================================================= */

await test('Sammelertrag: Basis 1, Bonus ab Rang und Glück', () => {
  const node = { tier: 1, respawn: 45, type: 'ore_copper' };
  assert.equal(gatherYield({ node, rank: 1, rng: () => 0.99 }).count, 1);
  assert.equal(gatherYield({ node, rank: 4, rng: () => 0.99 }).count, 3);   // 1 + floor(4/2)
  const lucky = gatherYield({ node, rank: 4, rng: () => 0.0 });
  assert.equal(lucky.count, 4);                                              // +1 durch Glück
  const tooHigh = gatherYield({ node: { tier: 4, respawn: 100, type: 'ore_obsidian' }, rank: 1, rng: () => 0.5 });
  assert.equal(tooHigh.ok, false);
  assert.equal(tooHigh.reason, 'rank_too_low');
});

/* =========================================================
   HANDWERK (rein)
   ========================================================= */

await test('canCraft prüft Rang und Materialien', () => {
  const mats = { ore_copper: 10, ore_iron: 10, ore_mithril: 10 };
  assert.equal(canCraft({ professionId: 'schmiedekunst', rank: 1, recipeId: 'gibtsnicht', materials: mats }).reason, 'unknown_recipe');
  assert.equal(canCraft({ professionId: 'alchemie', rank: 5, recipeId: 'smith_klinge_1', materials: mats }).reason, 'wrong_profession');
  assert.equal(canCraft({ professionId: 'schmiedekunst', rank: 1, recipeId: 'smith_platte_2', materials: mats }).reason, 'rank_too_low');
  const missing = canCraft({ professionId: 'schmiedekunst', rank: 5, recipeId: 'smith_platte_2', materials: { ore_mithril: 1 } });
  assert.equal(missing.reason, 'missing_materials');
  assert.equal(missing.missing.length, 2);
  assert.equal(canCraft({ professionId: 'schmiedekunst', rank: 1, recipeId: 'smith_klinge_1', materials: mats }).ok, true);
});

await test('craft erzeugt Gegenstände, Tränke und Reparaturdaten', () => {
  const eq = craft({ recipeId: 'smith_klinge_1', level: 60, rng: () => 0.5 });
  assert.equal(eq.ok, true);
  assert.equal(eq.quality, 'normal');
  assert.equal(eq.items.length, 1);
  assert.equal(eq.items[0].slot, 'weapon');
  assert.equal(eq.items[0].crafted, true);

  const master = craft({ recipeId: 'smith_klinge_1', level: 60, rng: () => 0.01 });
  assert.equal(master.quality, 'masterwork');
  assert.ok(master.items[0].ilvl > eq.items[0].ilvl);

  const potion = craft({ recipeId: 'alch_trank_1', level: 60, rng: () => 0.5 });
  assert.equal(potion.ok, true);
  assert.ok(potion.potions.hp >= 2);

  const repair = craft({ recipeId: 'smith_repair', level: 60, rng: () => 0.5 });
  assert.equal(repair.ok, true);
  assert.ok(repair.repair.pct > 0);
  assert.equal(craft({ recipeId: 'gibtsnicht' }).reason, 'unknown_recipe');
});

/* =========================================================
   ZONE
   ========================================================= */

await test('Zone: Beruf lernen, Grenze von zwei Berufen', () => {
  const z = zone();
  const p = player(z);
  assert.equal(z.learnProfession(p, 'schmiedekunst').ok, true);
  assert.equal(z.learnProfession(p, 'alchemie').ok, true);
  const third = z.learnProfession(p, 'kraeuterkunde');
  assert.equal(third.ok, false);
  assert.equal(third.reason, 'profession_slots_full');
  assert.equal(third.max, 2);
  assert.equal(z.learnProfession(p, 'gibtsnicht').reason, 'unknown_profession');
  assert.equal(z.learnProfession(p, 'schmiedekunst').reason, 'already_known');
});

await test('Zone: Sammelknoten sind erschöpft und respawnen', () => {
  const z = zone();
  const p = player(z);
  z.learnProfession(p, 'schmiedekunst');
  const nodes = z.gatherNodeView(p);
  assert.equal(nodes.length, 22);
  const node = nodes.find(n => n.type === 'ore_copper');
  p.x = node.x; p.z = node.z;

  const r1 = z.gather(p, node.id);
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.ok(r1.count >= 1);
  assert.ok(p.inv.bag.some(it => it && it.defId === 'ore_copper'));

  const r2 = z.gather(p, node.id);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'depleted');

  // Zeit vorspulen: Respawn (Knoten wird über depletedUntil geführt)
  const n = z.gatherNodes.get(node.id);
  n.depletedUntil = 0;
  const r3 = z.gather(p, node.id);
  assert.equal(r3.ok, true, JSON.stringify(r3));
});

await test('Zone: Sammeln ohne Beruf und zu weit entfernt', () => {
  const z = zone();
  const p = player(z);
  const node = z.gatherNodeView(p).find(n => n.type.startsWith('ore_'));
  assert.equal(z.gather(p, 'gibtsnicht').reason, 'unknown_node');
  z.learnProfession(p, 'schmiedekunst');
  p.x = node.x + 500; p.z = node.z + 500;
  const far = z.gather(p, node.id);
  assert.equal(far.ok, false);
  assert.equal(far.reason, 'too_far');
  assert.equal(z.gather(p, 'gibtsnicht').reason, 'unknown_node');
});

await test('Zone: Handwerk verbraucht Material und gibt Erfahrung', () => {
  const z = zone();
  const p = player(z);
  z.learnProfession(p, 'schmiedekunst');
  stockMaterials(p, 'ore_copper', 8);
  const before = materialCounts(p).ore_copper || 0;
  assert.equal(before, 8);

  const res = z.craft(p, 'smith_klinge_1');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(materialCounts(p).ore_copper, 4);        // Rezept braucht 4
  assert.ok(p.professions.schmiedekunst.xp > 0);
  assert.ok(res.delivered.length >= 1);
});

await test('Zone: Handwerk ohne Material und ohne Beruf wird abgelehnt', () => {
  const z = zone();
  const p = player(z);
  assert.equal(z.craft(p, 'smith_klinge_1').reason, 'profession_unknown');
  z.learnProfession(p, 'schmiedekunst');
  const res = z.craft(p, 'smith_klinge_1');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'missing_materials');
  assert.equal(z.craft(p, 'gibtsnicht').reason, 'unknown_recipe');
});

await test('Zone: Berufsansicht zeigt Ränge, Rezepte und Materialien', () => {
  const z = zone();
  const p = player(z);
  z.learnProfession(p, 'alchemie');
  stockMaterials(p, 'herb_silberblatt', 5);
  const view = professionView(p);
  assert.equal(view.professions.length, 5);
  assert.equal(view.learnedCount, 1);
  assert.equal(view.maxProfessions, 2);
  const alch = view.professions.find(x => x.id === 'alchemie');
  assert.equal(alch.learned, true);
  assert.equal(alch.rank, 1);
  assert.ok(alch.recipes.length >= 5);
  const smith = view.professions.find(x => x.id === 'schmiedekunst');
  assert.equal(smith.learned, false);
  assert.equal(view.materials.herb_silberblatt, 5);
  assert.ok(Array.isArray(view.materialList) && view.materialList.length === 15);
});

await test('Zone: Knoten → Beruf wird korrekt zugeordnet', () => {
  assert.equal(professionForNode('ore_copper'), 'schmiedekunst');
  assert.equal(professionForNode('herb_silberblatt'), 'alchemie');
  assert.equal(professionForNode('gibtsnicht'), null);
});

await test('materialList liefert alle Materialien mit Berufen', () => {
  const list = materialList();
  assert.equal(list.length, MATERIAL_ORDER.length);
  assert.ok(list.every(m => m.id && m.name));
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-prof-'));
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

await test('Berufe überleben Speichern und Laden', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('berufsheld', 'geheim123');
  store.createCharacter(acc.id, { name: 'Berufsheld', cls: 'druid' });
  const char = store.listCharacters(acc.id)[0];
  const loaded = store.loadCharacter(acc.id, char.id);
  store.saveCharacter({ ...loaded, professions: { kraeuterkunde: { xp: 250 } } });
  const again = store.loadCharacter(acc.id, char.id);
  assert.equal(again.professions.kraeuterkunde.xp, 250);
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Beruf lernen und sammeln über echten Client', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const ws = await connect(server.port());

  ws.send(JSON.stringify({ t: 'register', username: 'berufse2e', password: 'geheim123' }));
  await waitFor(ws, 'welcome');
  ws.send(JSON.stringify({ t: 'create_character', name: 'Sammler', cls: 'druid' }));
  await waitFor(ws, 'characters');
  const acc = store.authenticate('berufse2e', 'geheim123');
  const char = store.listCharacters(acc.id)[0];
  store.saveCharacter({ ...store.loadCharacter(acc.id, char.id), level: 40 });
  ws.send(JSON.stringify({ t: 'select_character', characterId: char.id }));
  await waitFor(ws, 'entered_world');

  ws.send(JSON.stringify({ t: 'profession_view' }));
  const view = await waitFor(ws, 'professions');
  assert.equal(view.professions.length, 5);

  ws.send(JSON.stringify({ t: 'profession_learn', profession: 'kraeuterkunde' }));
  const learned = await waitFor(ws, 'professions');
  assert.equal(learned.professions.find(p => p.id === 'kraeuterkunde').learned, true);

  // Spieler an einen Knoten setzen und sammeln
  const p = server.zone.findPlayerByCharacterId(char.id);
  const node = server.zone.gatherNodeView(p).find(n => n.type.startsWith('herb'));
  p.x = node.x; p.z = node.z;
  ws.send(JSON.stringify({ t: 'gather', nodeId: node.id }));
  const gatherMsg = await waitFor(ws, 'professions');
  assert.ok(gatherMsg.gathered.count >= 1);
  assert.ok(gatherMsg.xp > 0);

  // Zweiter Sammelversuch ohne Respawn → Ablehnung
  ws.send(JSON.stringify({ t: 'gather', nodeId: node.id }));
  const rejected = await waitFor(ws, 'action_rejected');
  assert.equal(rejected.reason, 'depleted');

  ws.close();
  await new Promise(r => setTimeout(r, 150));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`BERUFE-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Berufetests bestanden.');
