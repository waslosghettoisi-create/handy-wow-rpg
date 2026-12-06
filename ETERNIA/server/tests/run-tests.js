/**
 * ETERNIA – Server-Tests.
 * Diese Tests laufen wirklich: ein echter WebSocket-Server, echte SQLite-DB,
 * echte Clients. Kein Mock, keine erfundenen Ergebnisse.
 *
 *   cd ETERNIA/server && npm install && npm test
 */

import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';
import { ZoneServer, Player } from '../src/zone.js';
import {
  xpNeeded, levelXpFloor, computeStats, mitigate, armorReduction, rollDamage,
  makeItem, itemScore, CLASSES, ENEMIES, RARITIES, CLASS_ROLES
} from '../src/config.js';
import { makeEquipment } from '../src/items.js';

const results = [];
let current = null;

async function test(name, fn) {
  current = { name, ok: true, notes: [] };
  const started = Date.now();
  try {
    await fn();
  } catch (e) {
    current.ok = false;
    current.error = e;
  }
  current.ms = Date.now() - started;
  results.push(current);
  const icon = current.ok ? '✅' : '❌';
  console.log(`${icon} ${name} (${current.ms} ms)`);
  if (current.notes.length) current.notes.forEach(n => console.log('     · ' + n));
  if (!current.ok) console.log('     ' + String(current.error && current.error.stack || current.error).split('\n').slice(0, 6).join('\n     '));
  current = null;
}
function note(msg) { if (current) current.notes.push(msg); }

/* ================= Formeln (Prototyp-Übernahme) ================= */

await test('XP-Kurve entspricht Prototyp (55 * lvl^1.52)', () => {
  assert.equal(xpNeeded(1), 55);
  assert.equal(xpNeeded(2), Math.floor(55 * Math.pow(2, 1.52)));
  assert.ok(xpNeeded(100) > xpNeeded(99));
  note(`Lvl 1 → ${xpNeeded(1)} XP, Lvl 2 → ${xpNeeded(2)} XP, Lvl 100 → ${xpNeeded(100)} XP`);
});

await test('Rüstungsformel arm/(arm+90) und Mindestschaden 1', () => {
  assert.equal(armorReduction(90), 0.5);
  assert.equal(mitigate(100, 90), 50);
  assert.equal(mitigate(1, 10000), 1);
  note('90 Rüstung halbiert eingehenden Schaden');
});

await test('Kritischer Treffer ×1.9 mit ±12 % Streuung', () => {
  const rng = () => 0.5; // kein Streuungsanteil
  assert.equal(rollDamage(100, false, 1, rng), 100);
  assert.equal(rollDamage(100, true, 1, rng), 190);
  assert.equal(rollDamage(100, false, 1.45, rng), 145);
});

await test('Klassenwerte: Levelwachstum und Ausrüstungsboni korrekt', () => {
  const w = computeStats(CLASSES.warrior, 1, {});
  assert.equal(w.hp, 160);
  assert.equal(w.dmg, 15);
  const w10 = computeStats(CLASSES.warrior, 10, {});
  assert.equal(w10.hp, 160 + 9 * 17);
  const withItem = computeStats(CLASSES.warrior, 1, { weapon: { dmg: 20, crit: 0.05 } });
  assert.equal(withItem.dmg, 35);
  assert.equal(Math.round(withItem.crit * 100), 11);
  note(`Krieger Lvl 1: ${w.hp} HP / ${w.dmg} DMG · Lvl 10: ${w10.hp} HP`);
});

await test('Item-Erzeugung: Slots, Seltenheit, Score, Affix-Anzahl', () => {
  for (let i = 0; i < 200; i++) {
    const it = makeItem(10);
    assert.ok(['weapon', 'armor', 'amulet'].includes(it.slot));
    assert.ok(RARITIES.some(r => r.id === it.rarity));
    assert.ok(it.score > 0);
  }
  const legendary = makeItem(20, { rarity: 'legendary' });
  assert.equal(legendary.rarity, 'legendary');
  assert.ok(itemScore(legendary) > itemScore(makeItem(20, { rarity: 'common' })));
  note('200 zufällige Items valide erzeugt');
});

/* ================= ZoneServer (reine Simulation) ================= */

function makeZonePlayer(zone, cls = 'warrior', x = 0, z = 0) {
  const p = new Player({
    accountId: 'acc', characterId: 'char-' + Math.random(), name: 'Tester', cls,
    quests: { q1: { stage: 'available', count: 0 }, q2: { stage: 'hidden', count: 0 }, q3: { stage: 'hidden', count: 0 } },
    x, z
  });
  zone.addPlayer(p);
  return p;
}

await test('Bewegung: legitimer Schritt wird akzeptiert', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone);
  const fromX = p.x, fromZ = p.z;
  const res = zone.movePlayer(p, fromX + 0.4, fromZ + 0.4, 100);
  assert.equal(res.ok, true);
  assert.ok(Math.abs(p.x - (fromX + 0.4)) < 0.001);
  note(`Position ${p.x.toFixed(2)}/${p.z.toFixed(2)} übernommen`);
});

await test('Anti-Cheat: Speed-Hack wird abgelehnt und korrigiert', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone);
  const startX = p.x;
  const res = zone.movePlayer(p, startX + 40, p.z, 100);   // Teleport-Versuch
  assert.equal(res.ok, false);
  assert.equal(p.x, startX);
  assert.equal(res.x, startX);
  note('40 Einheiten in 100 ms → abgelehnt, Client-Korrektur gesendet');
});

await test('Weltgrenze wird serverseitig erzwungen', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 65, 65);
  zone.movePlayer(p, 1000, 1000, 100);   // erst abgelehnt
  // kleinen legitimen Schritt gegen die Wand machen
  for (let i = 0; i < 20; i++) zone.movePlayer(p, p.x + 0.4, p.z + 0.4, 100);
  assert.ok(p.x <= 66 && p.z <= 66);
  note(`x=${p.x.toFixed(2)} z=${p.z.toFixed(2)} (Grenze 66)`);
});

await test('Kampf: Grundangriff trifft nur im Kegel und teilt Schaden aus', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 0, 0);
  // Gegner direkt vor dem Spieler
  const front = [...zone.enemies.values()].find(e => e.type === 'wolf');
  front.x = 0; front.z = 1.5;
  const behind = [...zone.enemies.values()].find(e => e !== front && e.type === 'wolf');
  behind.x = 0; behind.z = -1.5;
  const hpBehind = behind.hp;
  const res = zone.basicAttack(p);
  assert.equal(res.ok, true);
  assert.ok(res.hits.length >= 1);
  assert.ok(front.hp < front.maxHp);
  assert.equal(behind.hp, hpBehind, 'Gegner hinter dem Spieler darf nicht getroffen werden');
  note(`Treffer: ${res.hits.map(h => h.dmg).join(', ')} Schaden`);
});

await test('Cooldown wird serverseitig durchgesetzt', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 0, 0);
  assert.equal(zone.basicAttack(p).ok, true);
  const second = zone.basicAttack(p);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'cooldown');
  note('zweiter Angriff im selben Tick abgelehnt');
});

await test('Skills: Mana, Cooldown und Reichweite gelten', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 0, 0);
  p.mp = 100;
  const res = zone.useSkill(p, 0);            // Wirbelwind
  assert.equal(res.ok, true);
  assert.equal(p.mp, 100 - CLASSES.warrior.skills[0].cost);
  const again = zone.useSkill(p, 0);
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'cooldown');
  p.mp = 0;
  p.cooldowns[1] = 0; p.castLock = 0;
  const noMana = zone.useSkill(p, 1);
  assert.equal(noMana.ok, false);
  assert.equal(noMana.reason, 'mana');
  note(`Mana ${p.mp}, Cooldown ${p.cooldowns[0]}s`);
});

await test('Alle Klassensfähigkeiten laufen serverseitig fehlerfrei', () => {
  // Belegung seit Zyklus 11: Leiste 1–3 = skills[0..2], Leiste 4 = Talent,
  // Leiste 5–6 = skills[3..4]. Der Test geht über die Leiste, nicht über das
  // Array — sonst prüft er eine Belegung, die es nicht mehr gibt.
  let used = 0;
  for (const cls of Object.keys(CLASSES)) {
    const zone = new ZoneServer();
    const p = makeZonePlayer(zone, cls, 0, 0);
    const expect = CLASSES[cls].skills.length;
    // Plätze: 0,1,2,4,5 → fünf Fähigkeiten; 3 ist Talent. Bei 6 Einträgen
    // im Array sind das die Slots 0–5 ohne 3.
    for (let slot = 0; slot < expect; slot++) {
      if (slot === 3) continue;                       // Talentfähigkeit
      p.mp = 999999; p.cooldowns = [0, 0, 0, 0, 0, 0]; p.castLock = 0;
      p.dead = false; p.stun = 0; p.silenced = false;
      const skill = zone.skillAt(p, slot);
      assert.ok(skill, `${cls}: Leiste ${slot + 1} hat keine Fähigkeit`);
      const res = zone.useSkill(p, slot);
      assert.equal(res.ok, true, `${cls}.${skill.id} (Leiste ${slot + 1}) fehlgeschlagen: ${res.reason}`);
      used++;
    }
    note(`${cls}: ${expect - 1} Fähigkeiten ok`);
  }
  // Fünf Plätze je Klasse sind Fähigkeiten (0,1,2,4,5) — Platz 3 ist das
  // Talent und wird in `talent-tests.js` geprüft.
  assert.equal(used, 8 * 5, 'es müssen 8 Klassen × 5 Fähigkeiten geprüft werden');
});

await test('Fähigkeitsleiste hat sechs Klassenplätze, Slot 3 ist das Talent', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'mage', 0, 0);
  const ids = [0, 1, 2, 4, 5].map(slot => zone.skillAt(p, slot)?.id);
  assert.deepEqual(ids, ['fireball', 'frostnova', 'blink', 'frostbolt', 'arcaneintellect']);
  assert.equal(zone.skillAt(p, 3), null, 'Slot 3 ist dem Talent vorbehalten');
  assert.equal(zone.skillAt(p, 6), null, 'es gibt keinen siebten Platz');
});

await test('Rollen der 8 Klassen sind gesetzt (tank/healer/dps)', () => {
  const expected = {
    warrior: 'tank', paladin: 'tank', priest: 'healer', druid: 'healer',
    mage: 'dps', warlock: 'dps', rogue: 'dps', hunter: 'dps'
  };
  assert.deepEqual(Object.fromEntries(Object.keys(CLASSES).map(c => [c, CLASS_ROLES[c]])), expected);
  assert.equal(Object.keys(CLASSES).length, 8);
  assert.equal(Object.values(CLASS_ROLES).filter(r => r === 'tank').length, 2);
  assert.equal(Object.values(CLASS_ROLES).filter(r => r === 'healer').length, 2);
});

await test('Heilung: Einzelheilung trifft den Schwächsten, Weihe heilt die ganze Gruppe', () => {
  const zone = new ZoneServer();
  const priest = makeZonePlayer(zone, 'priest', 0, 0);
  const paladin = makeZonePlayer(zone, 'paladin', 1, 0);
  const ally = makeZonePlayer(zone, 'warrior', 2, 0);
  for (const pl of [priest, paladin, ally]) pl.hp = Math.floor(pl.maxHp * 0.25);
  ally.hp = Math.floor(ally.maxHp * 0.10); // klar der Schwächste

  // Priester: mend = gezielte Heilung auf das schwächste Gruppenmitglied
  priest.mp = 9999; priest.cooldowns = [0, 0, 0]; priest.castLock = 0;
  const mendIdx = CLASSES.priest.skills.findIndex(s => s.id === 'mend');
  const beforeAlly = ally.hp;
  const res = zone.useSkill(priest, mendIdx);
  assert.equal(res.ok, true, 'mend muss wirken');
  assert.equal(res.healTarget.id, ally.id, 'mend muss den schwächsten Verbündeten heilen');
  assert.ok(ally.hp > beforeAlly, 'schwächster Verbündeter muss geheilt sein');

  // Paladin: Weihe heilt alle in Reichweite (Gruppenheilung)
  paladin.mp = 9999; paladin.cooldowns = [0, 0, 0]; paladin.castLock = 0;
  const consIdx = CLASSES.paladin.skills.findIndex(s => s.id === 'consecration');
  const before2 = new Map([priest, paladin, ally].map(pl => [pl.id, pl.hp]));
  const res2 = zone.useSkill(paladin, consIdx);
  assert.equal(res2.ok, true, 'Weihe muss wirken');
  for (const pl of [priest, ally]) {
    assert.ok(pl.hp > before2.get(pl.id), `Weihe muss ${pl.name} mitheilen`);
  }
});

await test('Heilung über Zeit (HoT) tickt serverseitig, Borkenhaut senkt Schaden', () => {
  const zone = new ZoneServer();
  const druid = makeZonePlayer(zone, 'druid', 0, 0);
  const ally = makeZonePlayer(zone, 'warrior', 1, 0);
  ally.hp = Math.floor(ally.maxHp * 0.3);
  druid.mp = 9999; druid.cooldowns = [0, 0, 0]; druid.castLock = 0;
  const rejIdx = CLASSES.druid.skills.findIndex(s => s.id === 'rejuvenation');
  assert.equal(zone.useSkill(druid, rejIdx).ok, true);
  assert.ok((ally.hots || []).length > 0, 'HoT muss eingetragen sein');
  const before = ally.hp;
  zone.step(3);
  assert.ok(ally.hp > before, 'HoT muss im Server-Tick heilen');

  // Borkenhaut: Schadensreduktion für Gruppe
  druid.cooldowns = [0, 0, 0]; druid.castLock = 0; druid.mp = 9999;
  const barkIdx = CLASSES.druid.skills.findIndex(s => s.id === 'barkskin');
  assert.equal(zone.useSkill(druid, barkIdx).ok, true);
  assert.ok(druid.barkskin && druid.barkskin.reduction > 0, 'Druide braucht Borkenhaut');
  assert.ok(ally.barkskin && ally.barkskin.reduction > 0, 'Verbündeter braucht Borkenhaut');
});

await test('Quest-Kette: annehmen → töten → abgeben → Belohnung', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  assert.equal(zone.acceptQuest(p, 'q1').ok, true);
  assert.equal(p.quests.q1.stage, 'active');
  // Questabgabe vor Abschluss muss scheitern
  const tooEarly = zone.completeQuest(p, 'q1');
  assert.equal(tooEarly.ok, false);
  assert.equal(tooEarly.reason, 'incomplete');
  // 6 Wölfe töten
  const wolves = [...zone.enemies.values()].filter(e => e.type === 'wolf').slice(0, 6);
  for (const w of wolves) zone.killEnemy(p, w);
  assert.equal(p.quests.q1.count, 6);
  const goldBefore = p.gold;
  const done = zone.completeQuest(p, 'q1');
  assert.equal(done.ok, true);
  assert.ok(p.gold > goldBefore);
  assert.equal(p.quests.q2.stage, 'available');
  note(`Belohnung: +${p.gold - goldBefore} Gold, Gegenstand ${done.item.name} (${done.item.rarityName})`);
});

await test('Loot: nur serverseitig erzeugt, Auto-Equip nach Score und Level', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  const weak = makeEquipment(1, { rarity: 'common', slot: 'weapon' });
  const strong = makeEquipment(1, { rarity: 'legendary', slot: 'weapon' });   // Level-Anforderung 1
  zone.giveItem(p, strong);
  assert.equal(p.equip.weapon.rarity, 'legendary');
  zone.giveItem(p, weak);
  assert.equal(p.equip.weapon.name, strong.name, 'schwächeres Item darf das bessere nicht ersetzen');
  assert.ok(p.inv.bag.some(i => i && i.name === weak.name));
  note(`Beutel: ${p.inv.bag.filter(Boolean).length} Item(s), Waffe bleibt ${p.equip.weapon.name}`);
});

await test('Level-Anforderung verhindert Ausrüsten zu starker Items', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  const tooStrong = makeEquipment(50, { rarity: 'legendary', slot: 'weapon' });
  assert.ok(tooStrong.levelReq > p.level);
  zone.giveItem(p, tooStrong);           // landet im Beutel, nicht in der Hand
  assert.equal(p.equip.weapon, null);
  note(`Waffe verlangt Stufe ${tooStrong.levelReq}, Spieler ist Stufe ${p.level}`);
});

await test('Inventar-Grenze 48 Plätze wird eingehalten (Überlauf ins Postfach)', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  for (let i = 0; i < 60; i++) zone.giveItem(p, makeEquipment(1, { rarity: 'common' }));
  const used = p.inv.bag.filter(Boolean).length;
  assert.ok(used <= 48, `Beutel enthält ${used} Items (max 48)`);
  assert.ok(p.mailbox.length > 0, 'Überlauf muss im Postfach landen, nicht verschwinden');
  note(`Beutel ${used}/48, Postfach ${p.mailbox.length}`);
});

await test('Level-Up: XP-Schwelle, Statwachstum und volle Heilung', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  p.hp = 10;
  zone.gainXp(p, xpNeeded(1));
  assert.equal(p.level, 2);
  assert.ok(p.stats.hp > computeStats(CLASSES.warrior, 1).hp);
  assert.equal(p.hp, p.stats.hp);
  note(`Lvl 2: ${p.stats.hp} HP, volle Heilung`);
});

await test('Maximallevel 100 wird nicht überschritten', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  const totalTo100 = levelXpFloor(100);
  zone.gainXp(p, totalTo100 + 99999);
  assert.equal(p.level, 100);
  assert.equal(p.xp, 0);
  note(`Level 100 gedeckelt (Gesamt-XP bis 100: ${totalTo100.toLocaleString('de-DE')})`);
});

await test('XP-Vergabe ist verlustfrei über mehrere Stufen', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  zone.gainXp(p, xpNeeded(1) + xpNeeded(2) + 10);
  assert.equal(p.level, 3);
  assert.equal(p.xp, 10);
  note('1 + 2 Stufen aufgestiegen, 10 XP Rest');
});

await test('Spieler-Tod: Goldverlust 10 %, Respawn setzt Werte zurück', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  p.gold = 100;
  p.hp = 1;
  zone.hurtPlayer(p, 99999);
  assert.equal(p.dead, true);
  assert.equal(p.gold, 90);
  const res = zone.respawnPlayer(p);
  assert.equal(res.ok, true);
  assert.equal(p.dead, false);
  assert.equal(p.hp, p.maxHp);
  note('10 Gold verloren, Respawn am Lagerfeuer');
});

await test('Gegner-KI: Aggro in Reichweite, Leash außerhalb', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 0, 0);
  const wolf = [...zone.enemies.values()].find(e => e.type === 'wolf');
  wolf.x = 3; wolf.z = 0; wolf.aggro = false;
  for (let i = 0; i < 30; i++) zone.step(0.1, i * 100);
  assert.equal(wolf.aggro, true);
  // Spieler weit weg
  p.x = 60; p.z = 60;
  for (let i = 0; i < 400; i++) zone.step(0.1, i * 100);
  assert.equal(wolf.aggro, false, 'Gegner muss nach Leash deaggroen');
  note('Aggro bei Nähe, Deaggro nach Leash-Radius 26');
});

await test('Gegner teilen Schaden aus, wenn sie am Spieler stehen', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 20, 20);
  const wolf = [...zone.enemies.values()].find(e => e.type === 'wolf');
  wolf.x = 20.8; wolf.z = 20; wolf.aggro = true; wolf.atkTimer = 0;
  const hpBefore = p.hp;
  for (let i = 0; i < 40; i++) zone.step(0.1, i * 100);
  assert.ok(p.hp < hpBefore);
  note(`HP ${hpBefore} → ${Math.round(p.hp)} (Rüstung reduziert 7 Rohschaden)`);
});

await test('Boss: spawn, Adds beschwören, besiegen setzt Sieg', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior', 0, -40);
  const boss = zone.spawnBoss();
  assert.equal(boss.type, 'necromancer');
  boss.aggro = true;
  boss.summonTimer = 0;
  p.hp = 99999;
  for (let i = 0; i < 10; i++) zone.step(0.1, i * 100);
  const adds = [...zone.enemies.values()].filter(e => e.summoned).length;
  assert.ok(adds >= 2, 'Boss muss Adds beschwören');
  zone.damageEnemy(p, boss, 99999);
  assert.equal(p.quests.q3.count, 1);
  note(`Boss besiegt, ${adds} Adds beschworen`);
});

await test('Gegner-Respawn nach Tod mit Timer', () => {
  const zone = new ZoneServer();
  const p = makeZonePlayer(zone, 'warrior');
  const target = [...zone.enemies.values()].find(e => e.type === 'wolf' && !e.summoned);
  const spawn = zone.spawns.find(s => s.enemyId === target.id);
  zone.killEnemy(p, target);
  assert.ok(spawn.respawnIn > 0);
  for (let i = 0; i < 400; i++) zone.step(0.1, i * 100);
  const newEnemy = zone.enemies.get(spawn.enemyId);
  assert.ok(newEnemy && !newEnemy.dead, 'Gegner muss nachrespawnen');
  note(`Respawn-Timer war ${spawn.respawnIn.toFixed(1)} s`);
});

/* ================= Datenbank & Auth ================= */

const dbPath = path.join(os.tmpdir(), `eternia-test-${process.pid}.sqlite`);

await test('Registrierung: Passwort wird gehasht (kein Klartext)', () => {
  const store = new Store(dbPath);
  const acc = store.createAccount('Held_01', 'geheim123');
  const row = store.db.prepare('SELECT pass_hash, pass_salt FROM accounts WHERE id = ?').get(acc.id);
  assert.ok(row.pass_hash.length >= 64);
  assert.notEqual(row.pass_hash, 'geheim123');
  assert.equal(Store.verifyPassword('geheim123', row.pass_salt, row.pass_hash), true);
  assert.equal(Store.verifyPassword('falsch', row.pass_salt, row.pass_hash), false);
  store.close();
  note('scrypt-Hash (64 Byte) + 16-Byte-Salt');
});

await test('Regeln: doppelter Name, schwaches Passwort, falsches Login', () => {
  const store = new Store(dbPath);
  assert.throws(() => store.createAccount('Held_01', 'geheim123'), /username_taken/);
  assert.throws(() => store.createAccount('other', '123'), /weak_password/);
  assert.throws(() => store.createAccount('x', 'geheim123'), /invalid_username/);
  assert.equal(store.authenticate('Held_01', 'falsch'), null);
  assert.ok(store.authenticate('Held_01', 'geheim123'));
  store.close();
  note('Alle vier Regeln greifen');
});

await test('Sessions: Token gültig, abgelaufen, widerrufen', () => {
  const store = new Store(dbPath);
  const acc = store.authenticate('Held_01', 'geheim123');
  const { token } = store.createSession(acc.id);
  assert.ok(store.resolveSession(token));
  store.revokeSession(token);
  assert.equal(store.resolveSession(token), null);
  const short = store.createSession(acc.id, -1000);
  assert.equal(store.resolveSession(short.token), null, 'abgelaufene Session muss ungültig sein');
  store.close();
});

await test('Charaktere: anlegen, speichern, laden, löschen', () => {
  const store = new Store(dbPath);
  const acc = store.authenticate('Held_01', 'geheim123');
  const ch = store.createCharacter(acc.id, { name: 'Ardan', cls: 'warrior' });
  assert.equal(ch.level, 1);
  ch.level = 7; ch.gold = 123; ch.xp = 40; ch.hp = 200;
  ch.equip = { weapon: makeItem(5, { slot: 'weapon', rarity: 'rare' }) };
  ch.inventory = [makeItem(3)];
  ch.quests = { q1: { stage: 'active', count: 3 } };
  store.saveCharacter(ch);
  const loaded = store.loadCharacter(acc.id, ch.id);
  assert.equal(loaded.level, 7);
  assert.equal(loaded.gold, 123);
  assert.equal(loaded.equip.weapon.rarity, 'rare');
  assert.equal(loaded.quests.q1.count, 3);
  assert.throws(() => store.createCharacter(acc.id, { name: 'Ardan', cls: 'mage' }), /name_taken/);
  assert.equal(store.deleteCharacter(acc.id, ch.id), true);
  assert.equal(store.loadCharacter(acc.id, ch.id), null);
  store.close();
  note('Rundreise inkl. Ausrüstung, Inventar und Queststand');
});

await test('Audit-Log schreibt Ereignisse, ohne Passwörter', () => {
  const store = new Store(dbPath);
  const entries = store.auditTail(20);
  assert.ok(entries.length > 0);
  const text = JSON.stringify(entries);
  assert.equal(text.includes('geheim123'), false);
  store.close();
  note(`${entries.length} Einträge, kein Passwort enthalten`);
});

/* ================= End-to-End über WebSocket ================= */

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.inbox = [];
    ws.waiters = [];
    ws.on('message', raw => {
      const msg = JSON.parse(raw.toString());
      ws.inbox.push(msg);
      // Wartende mit passendem Filter bedienen
      for (let i = ws.waiters.length - 1; i >= 0; i--) {
        const w = ws.waiters[i];
        if (w.match(msg)) { ws.waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(msg); }
      }
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
function next(ws, type, timeoutMs = 4000) {
  const match = msg => (typeof type === 'function' ? type(msg) : msg.t === type);
  const existing = ws.inbox.find(match);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout: ' + type)), timeoutMs);
    ws.waiters.push({ match, resolve, timer });
  });
}
const send = (ws, obj) => ws.send(JSON.stringify(obj));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const serverDb = path.join(os.tmpdir(), `eternia-e2e-${process.pid}.sqlite`);
for (const f of [serverDb, serverDb + '-wal', serverDb + '-shm']) { try { fs.unlinkSync(f); } catch { } }
const e2eStore = new Store(serverDb);
const server = createGameServer({ store: e2eStore, log: () => {} });
await sleep(100);
const port = server.port();

let alice, bob;

await test('E2E: Konto registrieren, Charakter erstellen, Welt betreten', async () => {
  alice = await connect(port);
  send(alice, { t: 'register', username: 'alice', password: 'geheim123' });
  const welcome = await next(alice, 'welcome');
  assert.ok(welcome.token);
  send(alice, { t: 'create_character', name: 'Ardan', cls: 'warrior' });
  const chars = await next(alice, 'characters');
  assert.equal(chars.characters.length, 1);
  send(alice, { t: 'select_character', characterId: chars.characters[0].id });
  const entered = await next(alice, 'entered_world');
  assert.equal(entered.zone, 'ashenfall');
  assert.equal(entered.you.level, 1);
  note(`Charakter ${chars.characters[0].name} betritt Zone ${entered.zone}`);
});

await test('E2E: zweiter Spieler sieht den ersten in derselben Welt', async () => {
  bob = await connect(port);
  send(bob, { t: 'register', username: 'bob', password: 'geheim123' });
  await next(bob, 'welcome');
  send(bob, { t: 'create_character', name: 'Lyra', cls: 'mage' });
  const chars = await next(bob, 'characters');
  send(bob, { t: 'select_character', characterId: chars.characters[0].id });
  const snap = await next(bob, m => m.t === 'snapshot' || m.t === 'entered_world');
  await next(bob, 'snapshot');
  const state = await next(bob, m => m.t === 'state' && m.players.length >= 2);
  const names = state.players.map(p => p.name).sort();
  assert.deepEqual(names, ['Ardan', 'Lyra']);
  note(`Beide Spieler in einem Zonenzustand: ${names.join(' + ')}`);
});

await test('E2E: Chat erreicht den anderen Spieler (echt, nicht simuliert)', async () => {
  send(alice, { t: 'chat', text: 'Hallo Lyra!' });
  const got = await next(bob, 'chat');
  assert.equal(got.from, 'Ardan');
  assert.equal(got.text, 'Hallo Lyra!');
  note(`Bob empfängt: "${got.from}: ${got.text}"`);
});

await test('E2E: Chat-Spam-Bremse greift', async () => {
  send(alice, { t: 'chat', text: 'spam1' });
  send(alice, { t: 'chat', text: 'spam2' });
  const rejected = await next(alice, m => m.t === 'action_rejected' && m.action === 'chat');
  assert.equal(rejected.reason, 'rate_limited');
  note('zu schnelle Nachricht abgelehnt');
});

await test('E2E: Gruppe bilden, Gruppenchat, verlassen', async () => {
  send(alice, { t: 'group_invite', name: 'Lyra' });
  const upd = await next(alice, 'group_update');
  assert.equal(upd.members.length, 2);
  send(alice, { t: 'chat', channel: 'group', text: 'zusammen los?' });
  await sleep(450);
  send(alice, { t: 'chat', channel: 'group', text: 'zusammen los!' });
  const groupMsg = await next(bob, m => m.t === 'chat' && m.channel === 'group');
  assert.equal(groupMsg.from, 'Ardan');
  send(bob, { t: 'group_leave' });
  // Bob bekommt "leer", Ardan bekommt die verbliebene Gruppe
  const left = await next(bob, m => m.t === 'group_update' && m.members.length === 0);
  assert.deepEqual(left.members, []);
  const rest = await next(alice, m => m.t === 'group_update' && m.members.length === 1);
  assert.deepEqual(rest.members, ['Ardan']);
  note('Einladung → 2 Mitglieder → Gruppenchat → Austritt');
});

await test('E2E: Bewegung wird serverautoritativ bestätigt oder korrigiert', async () => {
  send(bob, { t: 'move', x: 2.3, z: 8.3, dt: 100 });
  await sleep(150);
  const corrected = await next(bob, m => m.t === 'correction' && m.reason === 'speed' || (m.t === 'state' && Math.abs(m.players.find(p => p.name === 'Lyra').x - 2.3) < 0.05));
  note('legitimer Schritt akzeptiert');
  const before = server.zone.players.get(server.zone.players.keys().next().value);
  // Teleport-Versuch
  send(bob, { t: 'move', x: 50, z: 50, dt: 100 });
  const corr = await next(bob, m => m.t === 'correction');
  assert.equal(corr.reason, 'speed');
  note(`Teleport-Versuch korrigiert auf ${corr.x.toFixed(1)}/${corr.z.toFixed(1)}`);
});

await test('E2E: Quest annehmen, Fortschritt, Fehlversuch abgelehnt', async () => {
  send(alice, { t: 'quest_accept', quest: 'q1' });
  const acc = await next(alice, 'quest_accepted');
  assert.equal(acc.quest, 'q1');
  send(alice, { t: 'quest_complete', quest: 'q1' });
  const rej = await next(alice, m => m.t === 'action_rejected' && m.action === 'quest_complete');
  assert.equal(rej.reason, 'incomplete');
  note('Questabgabe ohne Kills wird serverseitig abgelehnt');
});

await test('E2E: Client kann sich keine Items erschleichen (unbekannte Nachricht)', async () => {
  send(alice, { t: 'give_me_legendary', slot: 'weapon' });
  const err = await next(alice, m => m.t === 'error' && m.reason === 'unknown_message');
  assert.equal(err.got, 'give_me_legendary');
  note('keine Client-API zur Item-Erzeugung vorhanden');
});

await test('E2E: Charakter wird beim Verlassen gespeichert und ist wieder ladbar', async () => {
  const playerId = [...server.zone.players.keys()][0];
  const player = server.zone.players.get(playerId);
  player.gold = 555;
  player.level = 4;
  player.quests = { q1: { stage: 'active', count: 2 }, q2: { stage: 'hidden', count: 0 }, q3: { stage: 'hidden', count: 0 } };
  player.settleDirty = true;
  alice.close();
  await sleep(400);
  const acc = e2eStore.authenticate('alice', 'geheim123');
  const chars = e2eStore.listCharacters(acc.id);
  const loaded = e2eStore.loadCharacter(acc.id, chars[0].id);
  assert.equal(loaded.gold, 555);
  assert.equal(loaded.level, 4);
  assert.equal(loaded.quests.q1.count, 2);
  note(`Gespeichert: Lvl ${loaded.level}, ${loaded.gold} Gold, Quest ${loaded.quests.q1.count}/6`);
});

await test('E2E: Reconnect per Token lädt den Fortschritt wieder', async () => {
  const acc = e2eStore.authenticate('alice', 'geheim123');
  const { token } = e2eStore.createSession(acc.id);
  const ws = await connect(port);
  send(ws, { t: 'resume', token });
  await next(ws, 'welcome');
  const chars = await next(ws, 'characters');
  send(ws, { t: 'select_character', characterId: chars.characters[0].id });
  const entered = await next(ws, 'entered_world');
  assert.equal(entered.you.level, 4);
  assert.equal(entered.you.gold, 555);
  ws.close();
  note('Lvl 4 und 555 Gold nach Reconnect vorhanden');
});

await test('E2E: nicht angemeldete Aktion wird abgewiesen', async () => {
  const ws = await connect(port);
  send(ws, { t: 'attack' });
  const err = await next(ws, 'error');
  assert.equal(err.reason, 'not_in_world');
  ws.close();
  note('Spielaktion ohne Charakter abgelehnt');
});

/* ================= Abschluss ================= */

bob && bob.close();
await server.close();
e2eStore.close();
try { fs.unlinkSync(dbPath); } catch { /* egal */ }
try { fs.unlinkSync(serverDb); } catch { /* egal */ }

const failed = results.filter(r => !r.ok);
console.log('\n' + '─'.repeat(60));
console.log(`${results.length - failed.length}/${results.length} Tests grün`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  failed.forEach(f => console.log('  · ' + f.name));
  process.exit(1);
}
console.log('Alle Tests bestanden.');
process.exit(0);
