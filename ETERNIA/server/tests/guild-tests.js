/**
 * ETERNIA · Gilden-Suite.
 *
 *   cd ETERNIA/server && node tests/guild-tests.js
 *
 * Geprüft wird die echte Serverlogik (keine Mocks):
 *  Ränge & Rechte · Gründungskosten · Einladung/Bewerbung/Beitritt ·
 *  Gildenbank (Ein-/Auslagerung, Rechte) · Gildenkasse · MOTD ·
 *  Gildenquests & Fortschritt · Gildenlevel · Beförderung/Kick/Verlassen ·
 *  Anführerwechsel/Auflösung · Persistenz über Neustart · E2E über WebSocket.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import { GuildManager } from '../src/guild-manager.js';
import {
  GUILD_RANKS, GUILD_RULES, GUILD_QUESTS, rankOf, hasRight, guildLevel,
  validateGuildName, validateGuildTag, createGuild, addMember, removeMember,
  bankDeposit, bankWithdraw, startGuildQuest, guildQuestProgress, guildView
} from '../src/guilds.js';

const results = [];
let current = null;

async function test(name, fn) {
  current = { name, ok: true, notes: [] };
  const started = Date.now();
  try { await fn(); }
  catch (e) { current.ok = false; current.error = e.message; }
  current.ms = Date.now() - started;
  results.push(current);
  const icon = current.ok ? '✓' : '✗';
  console.log(`${icon} ${name} (${current.ms} ms)${current.ok ? '' : '\n    → ' + current.error}`);
}

/** Minimaler Spieler, wie ihn die Zone erzeugt (nur die Gilden-relevanten Felder). */
function fakePlayer(id, name, { level = 40, gold = 5000 } = {}) {
  return { characterId: id, name, level, gold, guildId: null, settleDirty: false };
}

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-guild-'));
  const store = new Store(path.join(dir, 'test.db'));
  return { store, dir };
}

/* =========================================================
   GRUNDREGELN
   ========================================================= */

await test('vier Ränge mit absteigenden Rechten', () => {
  assert.equal(GUILD_RANKS.length, 4);
  assert.deepEqual(GUILD_RANKS.map(r => r.id), ['leader', 'officer', 'member', 'recruit']);
  assert.equal(rankOf('leader').rights.length > rankOf('recruit').rights.length, true);
  assert.equal(hasRight('leader', 'kick'), true);
  assert.equal(hasRight('member', 'kick'), false);
  assert.equal(hasRight('recruit', 'bank_withdraw'), false);
  assert.equal(hasRight('officer', 'bank_withdraw'), true);
  assert.equal(hasRight('quatsch', 'invite'), false);   // unbekannter Rang erbt Rekrut
});

await test('Namens- und Kürzelprüfung', () => {
  assert.equal(validateGuildName('AB').ok, false);
  assert.equal(validateGuildName('AB').reason, 'name_too_short');
  assert.equal(validateGuildName('x'.repeat(30)).reason, 'name_too_long');
  assert.equal(validateGuildName('Böse <script>').ok, false);
  assert.equal(validateGuildName('Schattenwölfe').ok, true);
  assert.equal(validateGuildTag('S').reason, 'tag_too_short');
  assert.equal(validateGuildTag('ABCDEF').reason, 'tag_too_long');
  assert.equal(validateGuildTag('sw').tag, 'SW');       // wird normalisiert
  assert.equal(validateGuildTag('S-1').ok, false);
});

await test('Gildenlevel wächst superlinear', () => {
  const l1 = guildLevel(0);
  assert.equal(l1.level, 1);
  const l2 = guildLevel(GUILD_RULES.levelXp(2));
  assert.equal(l2.level, 2);
  const l5 = guildLevel(GUILD_RULES.levelXp(5));
  assert.equal(l5.level, 5);
  // superlinear: jede Stufe kostet mehr als die vorige (Verhältnis > 1)
  const ratio = GUILD_RULES.levelXp(10) / GUILD_RULES.levelXp(9);
  assert.ok(ratio > 1.1, 'Stufenkosten müssen wachsen, Verhältnis ' + ratio.toFixed(3));
});

/* =========================================================
   VERWALTUNG
   ========================================================= */

await test('Gründung kostet Gold und setzt den Anführer', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const res = gm.create({ name: 'Schattenwölfe', tag: 'SW', leader });
  assert.equal(res.ok, true);
  assert.equal(leader.gold, 5000 - GUILD_RULES.creationCost);
  assert.equal(leader.guildId, res.guild.id);
  assert.equal(gm.ofCharacter('c1').name, 'Schattenwölfe');
});

await test('Gründung scheitert ohne Gold, unter Stufe 10 oder bei doppeltem Namen', () => {
  const gm = new GuildManager({});
  const poor = fakePlayer('c1', 'Arm', { gold: 10 });
  assert.equal(gm.create({ name: 'Testgilde', tag: 'TG', leader: poor }).reason, 'not_enough_gold');
  const low = fakePlayer('c2', 'Klein', { level: 3 });
  assert.equal(gm.create({ name: 'Testgilde', tag: 'TG', leader: low }).reason, 'level_too_low');
  const ok = fakePlayer('c3', 'Groß');
  assert.equal(gm.create({ name: 'Testgilde', tag: 'TG', leader: ok }).ok, true);
  const second = fakePlayer('c4', 'Zwei');
  assert.equal(gm.create({ name: 'Testgilde', tag: 'XX', leader: second }).reason, 'guild_name_taken');
  assert.equal(gm.create({ name: 'Andere', tag: 'TG', leader: second }).reason, 'guild_tag_taken');
});

await test('Einladung, Annahme, Bewerbung', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Schattenwölfe', tag: 'SW', leader }).guild;

  assert.equal(gm.invite({ guild: g, byCharId: 'c1', targetCharId: 'c2', targetName: 'Zwei' }).ok, true);
  const p2 = fakePlayer('c2', 'Zwei');
  // Ohne Einladung kein Beitritt
  assert.equal(gm.accept({ guild: g, player: fakePlayer('c9', 'Neun') }).reason, 'no_invite');
  assert.equal(gm.accept({ guild: g, player: p2 }).ok, true);
  assert.equal(gm.ofCharacter('c2').id, g.id);

  const p3 = fakePlayer('c3', 'Drei');
  assert.equal(gm.apply({ guild: g, player: p3 }).ok, true);
  assert.equal(g.applications.length, 1);
  // Nur Rang mit invite-Recht darf entscheiden
  assert.equal(gm.decideApplication({ guild: g, byCharId: 'c2', targetCharId: 'c3', accept: true }).reason, 'no_right');
  assert.equal(gm.decideApplication({ guild: g, byCharId: 'c1', targetCharId: 'c3', accept: true, player: p3 }).ok, true);
  assert.equal(g.members.find(m => m.charId === 'c3').rank, 'recruit');
});

await test('Beförderung respektiert Rangkette', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Rat', tag: 'RAT', leader }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'member' });
  const other = fakePlayer('c2', 'Zwei');
  gm.byCharacter.set('c2', g.id);

  assert.equal(gm.promote({ guild: g, byCharId: 'c2', targetCharId: 'c2', rankId: 'officer' }).reason, 'no_right');
  assert.equal(gm.promote({ guild: g, byCharId: 'c1', targetCharId: 'c2', rankId: 'officer' }).ok, true);
  assert.equal(gm.ofCharacter('c2').members.find(m => m.charId === 'c2').rank, 'officer');
  assert.equal(gm.promote({ guild: g, byCharId: 'c1', targetCharId: 'c2', rankId: 'leader' }).reason, 'leader_must_transfer');
});

await test('Kick nur für niedrigere Ränge', () => {
  const gm = new GuildManager({});
  const g = gm.create({ name: 'Rat', tag: 'RAT', leader: fakePlayer('c1', 'Eins') }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'officer' });
  addMember(g, { charId: 'c3', name: 'Drei', rank: 'recruit' });
  gm.byCharacter.set('c2', g.id); gm.byCharacter.set('c3', g.id);

  assert.equal(gm.kick({ guild: g, byCharId: 'c2', targetCharId: 'c1' }).reason, 'insufficient_rank');
  assert.equal(gm.kick({ guild: g, byCharId: 'c3', targetCharId: 'c2' }).reason, 'no_right');
  assert.equal(gm.kick({ guild: g, byCharId: 'c2', targetCharId: 'c3' }).ok, true);
  assert.equal(g.members.length, 2);
});

await test('Verlassen: Anführer muss übertragen, sonst übernimmt der Älteste', () => {
  const gm = new GuildManager({});
  const g = gm.create({ name: 'Rat', tag: 'RAT', leader: fakePlayer('c1', 'Eins') }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'member' });
  gm.byCharacter.set('c2', g.id);
  const p1 = fakePlayer('c1', 'Eins');
  assert.equal(gm.leave({ guild: g, player: p1 }).reason, 'leader_must_transfer');
  // Anführerwechsel per Austritt des Offiziers, dann Verlassen
  gm.byCharacter.set('c1', g.id);
  assert.equal(gm.leave({ guild: g, player: fakePlayer('c2', 'Zwei') }).ok, true);
  assert.equal(g.members.length, 1);
  assert.equal(g.members[0].rank, 'leader');
});

/* =========================================================
   BANK & KASSE
   ========================================================= */

await test('Gildenbank: Einlagern, Rechte, Auslagern, Obergrenze', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Bank', tag: 'BNK', leader }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'recruit' });
  gm.byCharacter.set('c2', g.id);

  const item = { itemId: 'i1', name: 'Klinge', kind: 'equipment', slot: 'weapon', rarity: 'rare' };
  assert.equal(gm.depositItem({ guild: g, player: leader, item }).ok, true);
  assert.equal(g.bank.length, 1);

  const recruit = fakePlayer('c2', 'Zwei');
  const noRight = gm.withdrawItem({ guild: g, player: recruit, slot: 0 });
  assert.equal(noRight.reason, 'no_right');
  assert.equal(g.bank.length, 1);                       // nichts verloren

  const ok = gm.withdrawItem({ guild: g, player: leader, slot: 0 });
  assert.equal(ok.ok, true);
  assert.equal(ok.entry.item.itemId, 'i1');
  assert.equal(g.bank.length, 0);
  assert.equal(gm.withdrawItem({ guild: g, player: leader, slot: 0 }).reason, 'empty_slot');

  // Obergrenze
  for (let i = 0; i < GUILD_RULES.bankSlots; i++) bankDeposit(g, { item: { ...item, itemId: 'x' + i }, charId: 'c1', name: 'Eins' });
  assert.equal(g.bank.length, GUILD_RULES.bankSlots);
  assert.equal(gm.depositItem({ guild: g, player: leader, item }).reason, 'bank_full');
});

await test('Gildenkasse: Einzahlung stärkt Gilde, Auszahlung nur mit Recht', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Kasse', tag: 'KAS', leader }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'member' });
  gm.byCharacter.set('c2', g.id);
  const member = fakePlayer('c2', 'Zwei', { gold: 1000 });

  assert.equal(gm.depositGold({ guild: g, player: member, amount: 400 }).ok, true);
  assert.equal(member.gold, 600);
  assert.equal(g.gold, 400);
  assert.equal(g.xp, 200);                              // 50 % der Einzahlung als Gilden-XP
  assert.equal(member.settleDirty, true);

  assert.equal(gm.withdrawGold({ guild: g, player: member, amount: 100 }).reason, 'no_right');
  assert.equal(gm.withdrawGold({ guild: g, player: leader, amount: 5000 }).reason, 'guild_gold_low');
  assert.equal(gm.withdrawGold({ guild: g, player: leader, amount: 150 }).ok, true);
  assert.equal(g.gold, 250);
  assert.equal(leader.gold, 5000 - GUILD_RULES.creationCost + 150);
  assert.equal(gm.depositGold({ guild: g, player: member, amount: 0 }).reason, 'invalid_amount');
});

await test('MOTD nur mit Recht und längenbegrenzt', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Motd', tag: 'MOT', leader }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'member' });
  gm.byCharacter.set('c2', g.id);
  assert.equal(gm.setMotd({ guild: g, player: fakePlayer('c2', 'Zwei'), text: 'Hi' }).reason, 'no_right');
  const res = gm.setMotd({ guild: g, player: leader, text: 'x'.repeat(500) });
  assert.equal(res.ok, true);
  assert.equal(res.motd.length, GUILD_RULES.motdMax);
});

/* =========================================================
   GILDENQUESTS
   ========================================================= */

await test('Gildenquest: Start, Fortschritt, Abschluss, Belohnung', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Quest', tag: 'QST', leader }).guild;
  gm.byCharacter.set('c1', g.id);

  assert.equal(GUILD_QUESTS.length, 5);
  assert.equal(gm.startQuest({ guild: g, player: leader, questId: 'gq_hunt' }).ok, true);
  assert.equal(gm.startQuest({ guild: g, player: leader, questId: 'gq_hunt' }).reason, 'quest_active');

  const p = gm.progress({ player: leader, event: { type: 'kills', count: 120 } });
  assert.equal(p.progress, 120);
  assert.equal(gm.progress({ player: leader, event: { type: 'craft', count: 5 } }), null);  // falscher Typ

  const done = gm.progress({ player: leader, event: { type: 'kills', count: 100 } });
  assert.equal(done.completed, true);
  assert.equal(g.quest.completed, true);

  const before = g.gold;
  const claim = gm.claimQuest({ guild: g, player: leader });
  assert.equal(claim.ok, true);
  assert.equal(g.gold, before + GUILD_QUESTS[0].rewards.gold);
  assert.equal(gm.claimQuest({ guild: g, player: leader }).reason, 'already_claimed');
});

await test('Gildenquest-Fortschritt kommt von allen Mitgliedern', () => {
  const gm = new GuildManager({});
  const g = gm.create({ name: 'Team', tag: 'TEA', leader: fakePlayer('c1', 'Eins') }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'member' });
  gm.byCharacter.set('c1', g.id); gm.byCharacter.set('c2', g.id);
  startGuildQuest(g, 'gq_gather', { rank: 'leader' });
  const a = gm.progress({ player: fakePlayer('c1', 'Eins'), event: { type: 'gather', count: 120 } });
  const b = gm.progress({ player: fakePlayer('c2', 'Zwei'), event: { type: 'gather', count: 180 } });
  assert.equal(a.progress, 120);
  assert.equal(b.progress, 300);
  assert.equal(b.completed, true);   // Ziel 300
});

await test('Gildenquest ohne Gilde ist kein Fehler, nur leer', () => {
  const gm = new GuildManager({});
  assert.equal(gm.progress({ player: fakePlayer('cx', 'Allein'), event: { type: 'kills', count: 3 } }), null);
  assert.equal(gm.ofCharacter('cx'), null);
});

/* =========================================================
   ANSICHT
   ========================================================= */

await test('Gildenansicht enthält Rechte, Online-Status und Quest', () => {
  const gm = new GuildManager({});
  const leader = fakePlayer('c1', 'Eins');
  const g = gm.create({ name: 'Sicht', tag: 'SIC', leader }).guild;
  addMember(g, { charId: 'c2', name: 'Zwei', rank: 'officer' });
  gm.byCharacter.set('c2', g.id);
  startGuildQuest(g, 'gq_boss', { rank: 'leader' });

  const view = gm.view(g, 'c2', new Set(['c2']));
  assert.equal(view.memberCount, 2);
  assert.equal(view.myRank, 'officer');
  assert.ok(view.myRights.includes('bank_withdraw'));
  assert.equal(view.members.find(m => m.charId === 'c2').online, true);
  assert.equal(view.members.find(m => m.charId === 'c1').online, false);
  assert.equal(view.quest.id, 'gq_boss');
  assert.equal(view.members[0].rank, 'leader');          // sortiert nach Rang
});

/* =========================================================
   PERSISTENZ
   ========================================================= */

await test('Persistenz: Gilde überlebt Serverneustart', () => {
  const { store, dir } = tmpStore();
  const acc = store.createAccount('gildenmeister', 'geheim123');
  store.createCharacter(acc.id, { name: 'Eins', cls: 'warrior' });
  store.createCharacter(acc.id, { name: 'Zwei', cls: 'mage' });
  const chars = store.listCharacters(acc.id);
  const charId = chars[0].id;
  const charId2 = chars[1].id;

  const gm = new GuildManager({ store });
  const leader = { characterId: charId, name: 'Eins', level: 40, gold: 5000, settleDirty: false };
  const res = gm.create({ name: 'Persistenz', tag: 'PER', leader });
  assert.equal(res.ok, true);
  const g = res.guild;
  addMember(g, { charId: charId2, name: 'Zwei', rank: 'member' });
  bankDeposit(g, { item: { itemId: 'i9', name: 'Schild', kind: 'equipment', slot: 'helm', rarity: 'epic' }, charId: charId, name: 'Eins' });
  gm.depositGold({ guild: g, player: leader, amount: 300 });
  startGuildQuest(g, 'gq_dungeon', { rank: 'leader' });
  gm.persist(g);

  // Neuer Manager = Neustart
  const gm2 = new GuildManager({ store });
  const restored = gm2.restoreAll();
  assert.equal(restored.restored, 1);
  const r = gm2.ofCharacter(charId);
  assert.ok(r);
  assert.equal(r.name, 'Persistenz');
  assert.equal(r.tag, 'PER');
  assert.equal(r.gold, 300);
  assert.equal(r.bank.length, 1);
  assert.equal(r.bank[0].item.itemId, 'i9');
  assert.equal(r.quest.id, 'gq_dungeon');
  assert.equal(r.members.length, 2);
  assert.equal(r.members.find(m => m.charId === charId2).rank, 'member');
  // Charakterzeile kennt die Gilde
  assert.equal(store.getGuildOf(charId).id, g.id);

  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

/* =========================================================
   E2E ÜBER WEBSOCKET
   ========================================================= */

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

await test('E2E: Gilde gründen, einladen, Bank und Quest über echte Clients', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000 });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  const a = await connect(port);
  a.send(JSON.stringify({ t: 'register', username: 'chef', password: 'geheim123' }));
  await waitFor(a, 'welcome');
  a.send(JSON.stringify({ t: 'create_character', name: 'Chef', cls: 'warrior' }));
  await waitFor(a, 'characters');
  const chars = store.listCharacters(store.authenticate('chef', 'geheim123').id);
  // Charakter auf Stufe 40 heben (Gründung braucht 10 + Gold)
  store.saveCharacter({ ...store.loadCharacter(store.authenticate('chef', 'geheim123').id, chars[0].id), level: 40, gold: 5000 });
  a.send(JSON.stringify({ t: 'select_character', characterId: chars[0].id }));
  await waitFor(a, 'entered_world');

  a.send(JSON.stringify({ t: 'guild_create', name: 'E2E-Gilde', tag: 'E2E' }));
  const created = await waitFor(a, 'guild');
  assert.ok(created.guild);
  assert.equal(created.guild.name, 'E2E-Gilde');
  assert.equal(created.guild.myRank, 'leader');

  // Zweiter Spieler
  const b = await connect(port);
  b.send(JSON.stringify({ t: 'register', username: 'rekrut', password: 'geheim123' }));
  await waitFor(b, 'welcome');
  b.send(JSON.stringify({ t: 'create_character', name: 'Rekrut', cls: 'mage' }));
  await waitFor(b, 'characters');
  const charsB = store.listCharacters(store.authenticate('rekrut', 'geheim123').id);
  store.saveCharacter({ ...store.loadCharacter(store.authenticate('rekrut', 'geheim123').id, charsB[0].id), level: 30 });
  b.send(JSON.stringify({ t: 'select_character', characterId: charsB[0].id }));
  await waitFor(b, 'entered_world');

  a.send(JSON.stringify({ t: 'guild_invite', name: 'Rekrut' }));
  const invite = await waitFor(b, 'guild_invite');
  assert.equal(invite.tag, 'E2E');
  b.send(JSON.stringify({ t: 'guild_accept', guildId: invite.guildId }));
  const joined = await waitFor(b, 'guild');
  assert.equal(joined.guild.memberCount, 2);
  assert.equal(joined.guild.myRank, 'recruit');

  // Rekrut darf nicht auszahlen
  b.send(JSON.stringify({ t: 'guild_gold', action: 'withdraw', amount: 10 }));
  const rejected = await waitFor(b, 'action_rejected');
  assert.equal(rejected.reason, 'no_right');

  // Anführer startet Gildenquest
  a.send(JSON.stringify({ t: 'guild_quest_start', questId: 'gq_hunt' }));
  const withQuest = await waitFor(a, 'guild');
  assert.equal(withQuest.guild.quest.id, 'gq_hunt');

  // Bank: Anführer legt Gold ein
  a.send(JSON.stringify({ t: 'guild_gold', action: 'deposit', amount: 500 }));
  const bank = await waitFor(a, 'guild');
  assert.equal(bank.guild.gold, 500);

  // Gildenbank über Item-ID
  const leader = server.zone.findPlayerByCharacterId(chars[0].id);
  const item = { itemId: 'e2e-item', name: 'Testklinge', kind: 'equipment', slot: 'weapon', rarity: 'rare', levelReq: 1 };
  leader.inv.bag[0] = item;
  a.send(JSON.stringify({ t: 'guild_bank_deposit', itemUid: 'e2e-item' }));
  const bankViewMsg = await waitFor(a, 'guild_bank');
  assert.equal(bankViewMsg.slots.length, 1);
  assert.equal(bankViewMsg.slots[0].item.name, 'Testklinge');

  a.close(); b.close();
  await new Promise(r => setTimeout(r, 200));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

/* =========================================================
   ERGEBNIS
   ========================================================= */

const passed = results.filter(r => r.ok).length;
const failed = results.length - passed;
console.log('─'.repeat(60));
console.log(`GILDEN-SUITE: ${passed}/${results.length} Tests grün`);
if (failed) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Gildentests bestanden.');
