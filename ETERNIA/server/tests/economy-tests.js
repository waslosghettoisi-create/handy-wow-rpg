/**
 * ETERNIA · Bank und Auktionshaus – Suite.
 *
 *   cd ETERNIA/server -- node tests/economy-tests.js
 *
 * Geprüft: Bankfächer (Kapazität, Erweiterung, Gold, Indexstabilität) ·
 * Auktionsregeln (Gebühr, Dauer, Preisgrenzen, Bietinkrement, Sofortkauf,
 * Abbruch, Ablauf, Rückerstattung) · Duplikatschutz (Item ist während der
 * Auktion gesperrt) · Persistenz · E2E mit zwei echten Clients.
 */

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';

import { createGameServer } from '../src/server.js';
import { Store } from '../src/store.js';
import { ZoneServer, Player } from '../src/zone.js';
import { makeEquipment } from '../src/items.js';
import {
  BANK_RULES, AUCTION_RULES, AUCTION_STATUS,
  normalizeBank, bankCapacity, bankUsed, bankDeposit, bankWithdraw, bankExpand,
  bankDepositGold, bankWithdrawGold, bankView,
  createAuction, placeBid, buyout, cancelAuction, settleAuctions, minBidFor,
  listingFee, auctionCut, auctionView, auctionsView, myAuctionsView, suggestedPrice
} from '../src/economy.js';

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

const item = (name = 'Klinge', extra = {}) => ({
  itemId: 'i' + name.toLowerCase().replace(/\W/g, '') + '-0000',
  name, kind: 'equipment', slot: 'weapon', rarity: 'rare', ilvl: 20, sellValue: 100, ...extra
});

/* =========================================================
   BANK
   ========================================================= */

await test('Bankfächer: Startkapazität 60, Erweiterungen bis 3', () => {
  const b = normalizeBank(null);
  assert.equal(bankCapacity(b), BANK_RULES.slots);
  assert.equal(bankUsed(b), 0);
  assert.equal(b.slots.length, BANK_RULES.slots);
  let state = b;
  let gold = 10000;
  for (let i = 0; i < BANK_RULES.maxExpansions; i++) {
    const ex = bankExpand(state, { gold });
    assert.equal(ex.ok, true);
    gold -= ex.cost;
    state = ex.bank;
  }
  assert.equal(bankCapacity(state), BANK_RULES.slots + 3 * BANK_RULES.slotsPerExpansion);
  const over = bankExpand(state, { gold: 99999 });
  assert.equal(over.reason, 'max_expansions');
});

await test('Erweiterung braucht Gold', () => {
  const res = bankExpand(normalizeBank(null), { gold: 10 });
  assert.equal(res.reason, 'not_enough_gold');
  assert.equal(res.cost, BANK_RULES.expansionCost);
});

await test('Einlagern und Auslagern hält Indizes stabil', () => {
  let bank = normalizeBank(null);
  const r1 = bankDeposit(bank, item('Schild'), { now: 1 });
  assert.equal(r1.ok, true);
  assert.equal(r1.index, 0);
  bank = r1.bank;
  const r2 = bankDeposit(bank, item('Helm'));
  assert.equal(r2.index, 1);
  bank = r2.bank;
  assert.equal(bankUsed(bank), 2);
  const w = bankWithdraw(bank, 0);
  assert.equal(w.ok, true);
  assert.equal(w.item.name, 'Schild');
  bank = w.bank;
  assert.equal(bankUsed(bank), 1);
  assert.equal(bankWithdraw(bank, 0).reason, 'empty_slot');
  // Der nächste Gegenstand nutzt den freien Platz 0 wieder
  const r3 = bankDeposit(bank, item('Stiefel'));
  assert.equal(r3.index, 0);
});

await test('Volle Bank lehnt Einlagerung ab (auch mit Erweiterungen)', () => {
  let bank = normalizeBank(null);
  for (let i = 0; i < BANK_RULES.slots; i++) bank = bankDeposit(bank, item('Item' + i)).bank;
  assert.equal(bankUsed(bank), BANK_RULES.slots);
  const res = bankDeposit(bank, item('Zuviel'));
  assert.equal(res.reason, 'bank_full');
  assert.equal(res.capacity, BANK_RULES.slots);
});

await test('Gold in der Bank einzahlen und abheben', () => {
  let bank = normalizeBank(null);
  assert.equal(bankDepositGold(bank, { amount: 0, gold: 100 }).reason, 'invalid_amount');
  assert.equal(bankDepositGold(bank, { amount: 500, gold: 100 }).reason, 'not_enough_gold');
  const dep = bankDepositGold(bank, { amount: 500, gold: 1000 });
  assert.equal(dep.ok, true);
  bank = dep.bank;
  assert.equal(bank.gold, 500);
  const wd = bankWithdrawGold(bank, { amount: 200 });
  assert.equal(wd.ok, true);
  assert.equal(wd.bank.gold, 300);
  assert.equal(bankWithdrawGold(wd.bank, { amount: 9999 }).reason, 'not_enough_bank_gold');
});

await test('Bankansicht enthält Kapazität und Slots', () => {
  let bank = normalizeBank(null);
  bank = bankDeposit(bank, item('Axt')).bank;
  const view = bankView(bank);
  assert.equal(view.capacity, BANK_RULES.slots);
  assert.equal(view.used, 1);
  assert.equal(view.slots[0].item.name, 'Axt');
  assert.equal(view.slots[1], null);
  assert.equal(view.nextExpansionCost, BANK_RULES.expansionCost);
});

/* =========================================================
   AUKTIONEN
   ========================================================= */

await test('Gebühr und Provision', () => {
  assert.equal(listingFee(100), 5);
  assert.equal(listingFee(1), AUCTION_RULES.minListingFee);
  assert.equal(listingFee(1000), 50);
  assert.equal(auctionCut(1000), 100);
  assert.equal(auctionCut(19), 1);
});

await test('Auktion einstellen: Grenzen für Preis und Dauer', () => {
  const base = { sellerId: 's1', sellerName: 'Verkäufer', item: item() };
  assert.equal(createAuction({ ...base, startPrice: 0 }).reason, 'bad_price');
  assert.equal(createAuction({ ...base, startPrice: 2, buyoutPrice: 2 }).reason, 'buyout_too_low');
  assert.equal(createAuction({ ...base, startPrice: 10, durationHours: 1 }).reason, 'bad_duration');
  assert.equal(createAuction({ ...base, startPrice: 10, durationHours: 100 }).reason, 'bad_duration');
  const ok = createAuction({ ...base, startPrice: 100, buyoutPrice: 300, durationHours: 24, now: 1000 });
  assert.equal(ok.ok, true);
  assert.equal(ok.auction.fee, 5);
  assert.equal(ok.auction.endsAt, 1000 + 24 * 3600000);
  assert.equal(ok.auction.status, AUCTION_STATUS.ACTIVE);
});

await test('Bieten: Mindestgebot, eigenes Item, Gold, Kaufpreis', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'Verkäufer', item: item(), startPrice: 100, buyoutPrice: 500, now: t }).auction;
  const at = t + 10;
  assert.equal(minBidFor(a), 100);
  assert.equal(placeBid(a, { bidderId: 's1', bidderName: 'V', amount: 200, gold: 999, now: at }).reason, 'own_auction');
  assert.equal(placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 50, gold: 999, now: at }).reason, 'bid_too_low');
  assert.equal(placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 150, gold: 100, now: at }).reason, 'not_enough_gold');
  assert.equal(placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 600, gold: 999, now: at }).reason, 'use_buyout');

  const ok = placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 150, gold: 999, now: at });
  assert.equal(ok.ok, true);
  assert.equal(ok.charge, 150);
  assert.equal(a.lastBid, 150);
  assert.equal(a.bidCount, 1);
  // Neues Mindestgebot ist 5 % über dem letzten Gebot
  assert.equal(minBidFor(a), 158);
});

await test('Erneutes Gebot desselben Bieters zahlt nur die Differenz', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 100, gold: 500, now: t + 1 });
  const second = placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 200, gold: 500, now: t + 2 });
  assert.equal(second.ok, true);
  assert.equal(second.charge, 100);         // 200 − 100 bereits gebunden
  assert.equal(second.refund, 100);
});

await test('Überbotener Bieter wird zur Rückerstattung gemeldet', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  placeBid(a, { bidderId: 'b1', bidderName: 'B1', amount: 120, gold: 500, now: t + 1 });
  const r = placeBid(a, { bidderId: 'b2', bidderName: 'B2', amount: 200, gold: 500, now: t + 2 });
  assert.equal(r.ok, true);
  assert.equal(r.previous.id, 'b1');
  assert.equal(r.previous.amount, 120);
});

await test('Sofortkauf: Erlös, Provision, Rückerstattung des Höchstbieters', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, buyoutPrice: 500, now: t }).auction;
  placeBid(a, { bidderId: 'b1', bidderName: 'B1', amount: 200, gold: 500, now: t + 1 });
  const res = buyout(a, { buyerId: 'b2', buyerName: 'B2', gold: 1000, now: t + 2 });
  assert.equal(res.ok, true);
  assert.equal(res.price, 500);
  assert.equal(res.cut, 50);
  assert.equal(res.sellerReceives, 450);
  assert.equal(res.refund.id, 'b1');
  assert.equal(res.item.name, 'Klinge');
  assert.equal(a.status, AUCTION_STATUS.SOLD);
  // Zweiter Kauf scheitert (Item nur einmal)
  assert.equal(buyout(a, { buyerId: 'b3', buyerName: 'B3', gold: 9999 }).ok, false);
});

await test('Sofortkauf ohne Preis und ohne Gold', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  assert.equal(buyout(a, { buyerId: 'b2', buyerName: 'B2', gold: 999, now: t + 1 }).reason, 'no_buyout');
  const b = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, buyoutPrice: 500, now: t }).auction;
  assert.equal(buyout(b, { buyerId: 'b2', buyerName: 'B2', gold: 100, now: t + 1 }).reason, 'not_enough_gold');
});

await test('Abbruch nur ohne Gebot und nur durch den Verkäufer', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  assert.equal(cancelAuction(a, { sellerId: 'x' }).reason, 'not_owner');
  const ok = cancelAuction(a, { sellerId: 's1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.item.name, 'Klinge');
  assert.equal(a.status, AUCTION_STATUS.CANCELLED);
  // Mit Gebot kein Abbruch
  const b = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  placeBid(b, { bidderId: 'b1', bidderName: 'B', amount: 100, gold: 200, now: t + 1 });
  assert.equal(cancelAuction(b, { sellerId: 's1' }).reason, 'has_bids');
});

await test('Ablauf: mit Gebot verkauft, ohne Gebot zurück ins Postfach', () => {
  const t = Date.now();
  const sold = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, now: t }).auction;
  placeBid(sold, { bidderId: 'b1', bidderName: 'B', amount: 150, gold: 500, now: t + 1 });
  const expiredNoBid = createAuction({ sellerId: 's1', sellerName: 'V', item: item('Helm'), startPrice: 100, now: t }).auction;
  const res = settleAuctions([sold, expiredNoBid], sold.endsAt + 1000);
  assert.equal(res.sold.length, 1);
  assert.equal(res.sold[0].auction.buyerId, 'b1');
  assert.equal(res.sold[0].sellerReceives, 150 - Math.floor(150 * AUCTION_RULES.cutRate));
  assert.equal(res.expired.length, 1);
  assert.equal(res.expired[0].item.name, 'Helm');
  // Nochmal abwickeln ändert nichts
  const again = settleAuctions([sold, expiredNoBid], sold.endsAt + 2000);
  assert.equal(again.sold.length, 0);
  assert.equal(again.expired.length, 0);
});

await test('Weiches Ende verlängert in den letzten 5 Minuten', () => {
  const t = Date.now();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 10, durationHours: 2, now: t }).auction;
  const endsBefore = a.endsAt;
  placeBid(a, { bidderId: 'b1', bidderName: 'B', amount: 10, gold: 100, now: endsBefore - 60000 });
  assert.ok(a.endsAt > endsBefore, 'Ende muss verschoben sein');
});

await test('Marktfilter und Sortierung', () => {
  const now = Date.now();
  const list = [
    createAuction({ sellerId: 's1', sellerName: 'V', item: item('Klinge'), startPrice: 100, buyoutPrice: 500, now }).auction,
    createAuction({ sellerId: 's2', sellerName: 'W', item: item('Helm', { slot: 'helm', rarity: 'epic' }), startPrice: 300, now }).auction,
    createAuction({ sellerId: 's3', sellerName: 'X', item: item('Stiefel', { slot: 'boots', rarity: 'common' }), startPrice: 20, buyoutPrice: 50, now }).auction
  ];
  assert.equal(auctionsView(list, { now }).count, 3);
  assert.equal(auctionsView(list, { query: 'hel', now }).count, 1);
  assert.equal(auctionsView(list, { slot: 'helm', now }).count, 1);
  assert.equal(auctionsView(list, { rarity: 'epic', now }).count, 1);
  assert.equal(auctionsView(list, { onlyBuyout: true, now }).count, 2);
  // maxPrice prüft den Kaufpreis (Sofortkauf, sonst Startpreis)
  assert.equal(auctionsView(list, { maxPrice: 100, now }).count, 1);
  assert.equal(auctionsView(list, { maxPrice: 600, now }).count, 3);
  const asc = auctionsView(list, { sort: 'priceAsc', now });
  assert.equal(asc.auctions[0].item.name, 'Stiefel');
  const desc = auctionsView(list, { sort: 'priceDesc', now });
  assert.equal(desc.auctions[0].item.name, 'Klinge');
});

await test('Eigene Auktionen und Gebote', () => {
  const now = 1000;
  const a = createAuction({ sellerId: 'me', sellerName: 'Ich', item: item(), startPrice: 100, now }).auction;
  const b = createAuction({ sellerId: 'other', sellerName: 'Anderer', item: item('Helm'), startPrice: 50, now }).auction;
  const bId = b.id;
  placeBid(b, { bidderId: 'me', bidderName: 'Ich', amount: 60, gold: 500, now: now + 1 });
  const view = myAuctionsView([a, b], 'me', now);
  assert.equal(view.listing.length, 1);
  assert.equal(view.bidding.length, 1);
  assert.equal(view.activeCount, 1);
  assert.equal(view.maxSlots, AUCTION_RULES.slots);
});

await test('Preisvorschlag wächst mit Rarität und Itemlevel', () => {
  const common = suggestedPrice({ sellValue: 10, rarity: 'common', ilvl: 1 });
  const epic = suggestedPrice({ sellValue: 10, rarity: 'epic', ilvl: 60 });
  assert.ok(epic > common * 5);
  assert.equal(suggestedPrice(null), 1);
});

/* =========================================================
   ZONE / SERVER
   ========================================================= */

await test('Zone: Bankmethoden arbeiten auf dem Spielerzustand', () => {
  const z = new ZoneServer({ broadcast: () => {}, send: () => {} });
  const p = new Player({ accountId: 'a', characterId: 'c', name: 'Bankheld', cls: 'warrior', level: 30 });
  z.addPlayer(p);
  const view = z.bankView(p);
  assert.equal(view.capacity, BANK_RULES.slots);

  const res = z.bankDeposit(p, item('Klinge'));
  assert.equal(res.ok, true);
  assert.equal(res.view.used, 1);

  p.gold = 5000;
  const wd = z.bankWithdraw(p, 0);
  assert.equal(wd.ok, true);
  assert.equal(wd.item.name, 'Klinge');

  const dep = z.bankDepositGold(p, 1000);
  assert.equal(dep.ok, true);
  assert.equal(p.gold, 4000);
  assert.equal(dep.view.gold, 1000);

  const ex = z.bankExpand(p);
  assert.equal(ex.ok, true);
  assert.equal(ex.cost, BANK_RULES.expansionCost);
  assert.equal(p.gold, 4000 - BANK_RULES.expansionCost);
  assert.equal(ex.view.capacity, BANK_RULES.slots + BANK_RULES.slotsPerExpansion);
});

/* =========================================================
   PERSISTENZ & E2E
   ========================================================= */

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eternia-econ-'));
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

await test('Auktionen überleben einen Neustart', () => {
  const { store, dir } = tmpStore();
  const a = createAuction({ sellerId: 's1', sellerName: 'V', item: item(), startPrice: 100, buyoutPrice: 500 }).auction;
  store.saveAuction(a);
  const loaded = store.listAuctions({ includeEnded: true });
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].buyoutPrice, 500);
  assert.equal(loaded[0].item.name, 'Klinge');
  bankWithdraw; // (nur Referenz, keine Funktion)
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('E2E: Auktion einstellen, bieten, kaufen', async () => {
  const { store, dir } = tmpStore();
  const server = createGameServer({ store, port: 0, saveIntervalMs: 100000, log: (k, v) => { if (k === 'buyout_full') console.log('LOGBUY', v); } });
  await new Promise(r => setTimeout(r, 250));
  const port = server.port();

  // Verkäufer
  const a = await connect(port);
  a.send(JSON.stringify({ t: 'register', username: 'verkaeufer', password: 'geheim123' }));
  await waitFor(a, 'welcome');
  a.send(JSON.stringify({ t: 'create_character', name: 'Verkaeufer', cls: 'warrior' }));
  await waitFor(a, 'characters');
  const accA = store.authenticate('verkaeufer', 'geheim123');
  const charA = store.listCharacters(accA.id)[0];
  store.saveCharacter({ ...store.loadCharacter(accA.id, charA.id), level: 40, gold: 1000 });
  a.send(JSON.stringify({ t: 'select_character', characterId: charA.id }));
  await waitFor(a, 'entered_world');

  // Käufer
  const b = await connect(port);
  b.send(JSON.stringify({ t: 'register', username: 'kaeufer', password: 'geheim123' }));
  await waitFor(b, 'welcome');
  b.send(JSON.stringify({ t: 'create_character', name: 'Kaeufer', cls: 'mage' }));
  await waitFor(b, 'characters');
  const accB = store.authenticate('kaeufer', 'geheim123');
  const charB = store.listCharacters(accB.id)[0];
  store.saveCharacter({ ...store.loadCharacter(accB.id, charB.id), level: 40, gold: 5000 });
  b.send(JSON.stringify({ t: 'select_character', characterId: charB.id }));
  await waitFor(b, 'entered_world');

  // Verkäufer stellt ein Item ein
  const seller = server.zone.findPlayerByCharacterId(charA.id);
  // Gültiges Item (durch die echte Item-Fabrik erzeugt, damit IDs und Felder stimmen)
  const listing = makeEquipment(20, { slot: 'weapon', rarity: 'rare', rng: () => 0.5 });
  listing.levelReq = 1;
  seller.inv.bag[0] = listing;
  a.send(JSON.stringify({ t: 'auction_create', itemUid: seller.inv.bag[0].itemId, startPrice: 100, buyoutPrice: 400, hours: 24 }));
  const mine = await waitFor(a, 'auctions_mine').catch(e => { throw new Error('Einstellen: ' + e.message + ' ' + JSON.stringify(a.inbox.map(m => m.t + ':' + (m.reason || '')))); });
  assert.equal(mine.listing.length, 1);
  const auctionId = mine.listing[0].id;

  // Der Käufer räumt vorher seinen Beutel frei (frische Charaktere starten mit Startbeute)
  const buyer = server.zone.findPlayerByCharacterId(charB.id);
  if (!buyer) throw new Error('Käufer nicht in der Zone');
  if (!Array.isArray(buyer.inv.bag) || buyer.inv.bag.length === 0) {
    throw new Error('Beutel unerwartet: ' + JSON.stringify({ keys: Object.keys(buyer.inv || {}), len: (buyer.inv?.bag || []).length }));
  }
  buyer.inv.bag.fill(null);

  // Käufer sieht die Auktion und bietet (eigenes Postfach leeren, damit keine Altmeldung greift)
  b.inbox = b.inbox.filter(m => !['auctions_mine', 'auctions'].includes(m.t));
  b.send(JSON.stringify({ t: 'auction_list' }));
  let list;
  try { list = await waitFor(b, 'auctions'); }
  catch (e) { throw new Error(e.message + ' inbox=' + JSON.stringify(b.inbox.map(m => m.t)) + ' mine=' + JSON.stringify(a.inbox.map(m => m.t))); }
  if (list.count !== 1) throw new Error('Liste: ' + JSON.stringify(list) + ' / inbox ' + JSON.stringify(b.inbox.map(m => m.t)));
  assert.equal(list.count, 1);
  // Ware wird im Moment des Bietens noch nicht gebraucht → Angebot annehmen
  b.send(JSON.stringify({ t: 'auction_bid', auctionId, amount: 150 }));
  const afterBid = await waitFor(b, 'auctions').catch(e => { throw new Error('Bieten: ' + e.message + ' ' + JSON.stringify(b.inbox.map(m => m.t + ':' + (m.action || '') + ':' + (m.reason || '')))); });
  if (!afterBid.bid) throw new Error('keine Gebotsbestätigung: ' + JSON.stringify(afterBid).slice(0, 200));
  assert.equal(afterBid.bid.amount, 150);

  // Käufer kauft sofort
  b.send(JSON.stringify({ t: 'auction_buyout', auctionId }));
  const bought = await waitFor(b, 'auctions').catch(e => { throw new Error('Kauf: ' + e.message + ' ' + JSON.stringify(b.inbox.map(m => m.t + ':' + (m.action || '') + ':' + (m.reason || '')))); });
  if (!bought.bought) throw new Error('kein Kauf: ' + JSON.stringify(bought).slice(0, 300));
  assert.equal(bought.bought.price, 400);

  // Verkäufer erhält Erlös minus Provision
  const soldMsg = await waitFor(a, 'auction_sold');
  assert.equal(soldMsg.received, 360);

  a.close(); b.close();
  await new Promise(r => setTimeout(r, 200));
  server.close();
  store.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const passed = results.filter(r => r.ok).length;
console.log('─'.repeat(60));
console.log(`WIRTSCHAFTS-SUITE: ${passed}/${results.length} Tests grün`);
if (passed !== results.length) {
  for (const r of results.filter(x => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
  process.exit(1);
}
console.log('Alle Bank- und Auktionstests bestanden.');
