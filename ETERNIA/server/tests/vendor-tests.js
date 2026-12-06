/**
 * ETERNIA · Händlertests
 *
 *   cd ETERNIA/server && node tests/vendor-tests.js
 *
 * Geprüft wird der Händler als **Serverregel**, nicht als Fenster: Preise,
 * Rufrabatt, Grenzen, Platzprüfung, Goldabbuchung und der echte Weg über
 * WebSocket. Kein Mock, keine erfundenen Ergebnisse.
 *
 * Abgedeckt:
 *   Sortiment · Preise · Rufrabatt · Kauf · zu wenig Gold · Beutel voll ·
 *   falsche Menge · unbekannter Händler/Ware · Verkauf · E2E über WebSocket
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

import {
  WARES, VENDORS, MAX_BUY_AMOUNT, buy, priceFor, sellPriceOf, vendorView,
  reputationOf, wareDef, allWares, wareIsKnownStackable
} from '../src/vendors.js';
import { emptyInventoryState, addItem, BAG_SIZE } from '../src/inventory.js';
import { ITEMS as CLIENT_ITEMS } from '../public/game/data/items.js';

/** Preis, den die Clienttabelle für Brot nennt — muss zum Server passen. */
const ITEMS_VALUE_BREAD = CLIENT_ITEMS.bread.value;
import { STACKABLES } from '../src/items.js';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';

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

/** Spielerattrappe: nur die Felder, die der Händler liest. */
function fakePlayer({ gold = 100, rep = {}, reputation = null } = {}) {
  return {
    gold,
    reputation: reputation || rep,
    inv: emptyInventoryState(),
    settleDirty: false
  };
}
const api = (p) => ({ addToInventory: (item) => addItem(p.inv, item) });
const bagOf = (p) => p.inv.bag.filter(Boolean);

/* =========================================================
   1. SORTIMENT UND DEFINITIONEN
   ========================================================= */

await test('Jede Ware hat eine Gegenstandsdefinition in items.js', () => {
  for (const id of Object.keys(WARES)) {
    assert.ok(wareIsKnownStackable(id), `Ware '${id}' fehlt in STACKABLES`);
    const def = wareDef(id);
    assert.ok(def.name, `${id}: Name fehlt`);
    assert.ok(def.stackSize >= 1, `${id}: Stapelgröße fehlt`);
    assert.ok(['consumable', 'material'].includes(def.kind), `${id}: unerwartete Art ${def.kind}`);
  }
  note(`${Object.keys(WARES).length} Waren, alle definiert`);
});

await test('Alle Händler führen nur Waren, die es gibt', () => {
  for (const [id, vendor] of Object.entries(VENDORS)) {
    assert.ok(vendor.name, `${id}: Name fehlt`);
    assert.ok(vendor.stock.length > 0, `${id}: leeres Sortiment`);
    for (const wareId of vendor.stock) {
      assert.ok(WARES[wareId], `${id} führt unbekannte Ware '${wareId}'`);
      assert.ok(STACKABLES[wareId], `${id}/${wareId}: keine Gegenstandsdefinition`);
    }
  }
  note(`${Object.keys(VENDORS).length} Händler, ${allWares().length} Waren im Umlauf`);
});

await test('Preise sind positiv und ganzzahlig', () => {
  for (const [id, ware] of Object.entries(WARES)) {
    assert.ok(Number.isInteger(ware.price) && ware.price > 0, `${id}: Preis ${ware.price}`);
  }
});

/* =========================================================
   2. PREISE UND RUF
   ========================================================= */

await test('Grundpreis ohne Ruf stimmt mit der Preistabelle', () => {
  const p = fakePlayer({ rep: { zunft: 0 } });
  const view = priceFor('bread', p, VENDORS.haendlerin_lena);
  assert.equal(view.discount, 0);
  assert.equal(view.price, WARES.bread.price);
  note(`${view.base} Gold, kein Rabatt`);
});

await test('Rufstufen senken den Preis, aber nie unter 1 Gold', () => {
  const vendor = VENDORS.haendlerin_lena;
  const steps = [0, 3000, 9000, 21000, 42000];
  const seen = [];
  let last = Infinity;
  for (const rep of steps) {
    const { price, discount } = priceFor('elixir_regen', { reputation: { zunft: rep } }, vendor);
    assert.ok(price <= last, 'Preis darf mit steigendem Ruf nicht steigen');
    assert.ok(price >= 1, 'Preis fällt unter 1 Gold');
    last = price;
    seen.push(`${rep}→${price}g (${Math.round(discount * 100)}%)`);
  }
  // Bei 25 % Rabatt auf 24 Gold müssen es 18 sein
  assert.equal(priceFor('elixir_regen', { reputation: { zunft: 42000 } }, vendor).price, 18);
  note(seen.join(' · '));
});

await test('Fremde Fraktion gibt keinen Rabatt beim Krämer', () => {
  const p = fakePlayer({ reputation: { kirche: 99999 } });
  const { discount } = priceFor('bread', p, VENDORS.haendlerin_lena);
  assert.equal(discount, 0);
  note('Ruf bei der Kirche wirkt nicht beim Zunfthändler');
});

await test('Ruf als Zahl und als Objekt wird gleich gelesen', () => {
  assert.equal(reputationOf({ reputation: { zunft: 5000 } }, 'zunft'), 5000);
  assert.equal(reputationOf({ reputation: { zunft: { value: 5000 } } }, 'zunft'), 5000);
  assert.equal(reputationOf({}, 'zunft'), 0);
  assert.equal(reputationOf(null, 'zunft'), 0);
});

await test('Verkaufswert ist positiv, auch bei Nieten', () => {
  assert.ok(sellPriceOf({ sellValue: 7 }) === 7);
  assert.ok(sellPriceOf({ defId: 'bread' }) >= 1, 'Ware ohne sellValue braucht Mindestwert');
  assert.equal(sellPriceOf(null), 0);
});

/* =========================================================
   3. KAUF
   ========================================================= */

await test('Kauf bucht genau den Preis ab und legt die Ware ein', () => {
  const p = fakePlayer({ gold: 100 });
  const res = buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: 3 }, api(p));
  assert.equal(res.ok, true, res.reason);
  const unit = WARES.bread.price;
  assert.equal(res.price, unit);
  assert.equal(res.total, unit * 3);
  assert.equal(p.gold, 100 - unit * 3);
  // Der abgebuchte Betrag und der angezeigte Grundpreis müssen derselbe sein —
  // sonst sieht der Spieler im Fenster einen anderen Preis als auf dem Konto.
  assert.equal(res.price, ITEMS_VALUE_BREAD, 'Serverpreis weicht von data/items.js ab');
  const bread = bagOf(p).find(i => i.defId === 'bread');
  assert.equal(bread.count, 3);
  assert.equal(p.settleDirty, true);
  note(`3× Fladenbrot für ${unit * 3} Gold, ${p.gold} Gold übrig`);
});

await test('Zu wenig Gold: nichts wird abgebucht oder eingelagert', () => {
  const p = fakePlayer({ gold: 2 });
  const res = buy(p, { vendorId: 'haendlerin_lena', wareId: 'elixir_regen' }, api(p));
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'not_enough_gold');
  assert.equal(res.missing, 22);
  assert.equal(p.gold, 2);
  assert.equal(bagOf(p).length, 0);
  note('fehlende 22 Gold werden benannt');
});

await test('Beutel voll: kein Goldabzug, Ware kommt nicht an', () => {
  const p = fakePlayer({ gold: 500 });
  // Beutel mit Einzelstücken füllen, damit kein Stapel Platz bietet
  for (let i = 0; i < BAG_SIZE; i++) {
    p.inv.bag[i] = { itemId: 'i' + i.toString(16).padStart(6, '0'), defId: 'x', count: 1, stackSize: 1, kind: 'material', rarity: 'common', ilvl: 1, levelReq: 1, sellValue: 1 };
  }
  const res = buy(p, { vendorId: 'haendlerin_lena', wareId: 'torch', amount: 1 }, api(p));
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'inventory_full');
  assert.equal(p.gold, 500, 'Gold darf nicht abgezogen werden, wenn nichts eingelagert wurde');
  note('Gold unverändert bei vollem Beutel');
});

await test('Unbekannter Händler und unbekannte Ware werden abgewiesen', () => {
  const p = fakePlayer();
  assert.equal(buy(p, { vendorId: 'gibtsnicht', wareId: 'bread' }, api(p)).reason, 'unknown_vendor');
  assert.equal(buy(p, { vendorId: 'haendlerin_lena', wareId: 'gibtsnicht' }, api(p)).reason, 'unknown_ware');
  // Ware existiert, wird aber von diesem Händler nicht geführt
  assert.equal(buy(p, { vendorId: 'kraeuterfrau_ida', wareId: 'torch' }, api(p)).reason, 'unknown_ware');
  note('auch Sortimentsgrenzen werden geprüft');
});

await test('Mengen: 0, negativ, riesig und Kommazahlen', () => {
  const p = fakePlayer({ gold: 1000 });
  assert.equal(buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: 0 }, api(p)).reason, 'bad_amount');
  assert.equal(buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: -5 }, api(p)).reason, 'bad_amount');
  const big = buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: MAX_BUY_AMOUNT + 1 }, api(p));
  assert.equal(big.ok, false);
  assert.equal(big.max, MAX_BUY_AMOUNT);
  // 2.7 wird abgerundet und nicht als Fehler behandelt
  const frac = buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: 2.7 }, api(p));
  assert.equal(frac.ok, true, frac.reason);
  assert.ok(frac.count <= 2);
  note(`Grenze ${MAX_BUY_AMOUNT}, Kommazahl wird abgerundet`);
});

await test('Kauf wird auf einen Stapel begrenzt', () => {
  const p = fakePlayer({ gold: 5000 });
  // Fladenbrot stapelt 20, angefragt werden 20 → passt in einen Stapel
  const res = buy(p, { vendorId: 'haendlerin_lena', wareId: 'bread', amount: 20 }, api(p));
  assert.equal(res.ok, true, res.reason);
  assert.equal(res.count, 20);
  const stacks = bagOf(p).filter(i => i.defId === 'bread');
  assert.equal(stacks.length, 1, 'ein Stapel, nicht mehrere');
  assert.equal(stacks[0].count, 20);
  note('20 Brote in einem Stapel');
});

await test('Mehrfachkauf füllt vorhandene Stapel auf', () => {
  const p = fakePlayer({ gold: 500 });
  buy(p, { vendorId: 'kraeuterfrau_ida', wareId: 'antidote', amount: 1 }, api(p));
  buy(p, { vendorId: 'kraeuterfrau_ida', wareId: 'antidote', amount: 1 }, api(p));
  const stacks = bagOf(p).filter(i => i.defId === 'antidote');
  assert.equal(stacks.length, 1);
  assert.equal(stacks[0].count, 2);
  // Über den Serverpreis rechnen, nicht über eine fest eingetippte Zahl:
  // sonst bricht der Test bei jeder Preisänderung, obwohl der Code stimmt.
  const unit = priceFor('antidote', p, VENDORS.kraeuterfrau_ida).price;
  assert.equal(p.gold, 500 - unit * 2);
  note('zwei Einkäufe, ein Stapel');
});

await test('Gekaufte Ware hat eine gültige Kennung und ist verkaufbar', () => {
  const p = fakePlayer({ gold: 100 });
  const res = buy(p, { vendorId: 'wirt_boris', wareId: 'stew' }, api(p));
  assert.equal(res.ok, true, res.reason);
  const item = bagOf(p).find(i => i.defId === 'stew');
  assert.match(item.itemId, /^i[0-9a-f-]{6,}/);
  assert.ok(item.sellValue > 0);
  assert.ok(item.sellValue < WARES.stew.price, 'Verkaufswert muss unter dem Kaufpreis liegen');
  note(`Eintopf: kaufen ${WARES.stew.price}, verkaufen ${item.sellValue}`);
});

/* =========================================================
   4. ANSICHT
   ========================================================= */

await test('vendorView liefert Sortiment mit Preisen und Kaufbarkeit', () => {
  const p = fakePlayer({ gold: 10, reputation: { zunft: 0 } });
  const view = vendorView(p, 'haendlerin_lena');
  assert.ok(view);
  assert.equal(view.id, 'haendlerin_lena');
  assert.equal(view.stock.length, VENDORS.haendlerin_lena.stock.length);
  for (const row of view.stock) {
    // Name und Beschreibung kommen vom Server (er kennt die Gegenstands-
    // definition), das Symbol **nicht** — `STACKABLES` führt nur `iconId`.
    // Ein Serverplatzhalter würde das Clientsymbol überschreiben.
    assert.ok(row.name, `Name fehlt bei ${row.id}`);
    assert.ok(row.description, `Beschreibung fehlt bei ${row.id}`);
    assert.equal(row.icon, null, `Server liefert ein Symbol für ${row.id}`);
    assert.ok(row.price >= 1);
    assert.equal(row.affordable, p.gold >= row.price);
  }
  const bread = view.stock.find(s => s.id === 'bread');
  assert.equal(bread.affordable, true, 'Brot muss bei 10 Gold bezahlbar sein');
  const elixir = view.stock.find(s => s.id === 'elixir_regen');
  assert.equal(elixir.affordable, false, 'Elixier darf bei 10 Gold nicht bezahlbar sein');
  note(`${view.stock.length} Zeilen, Kaufbarkeit stimmt`);
});

await test('Clienttabelle und Serverpreise dürfen nicht auseinanderlaufen', async () => {
  // Das Händlerfenster hat den Preis früher selbst aus `data/items.js`
  // gerechnet. Dort steht für Brot der Wert 4, der Server verlangt 3 — der
  // Spieler sah also einen anderen Preis als den, der abgebucht wurde.
  // Der Client zeigt jetzt den Serverpreis; dieser Test hält die Zahlen
  // trotzdem beieinander, damit die Schätzung vor der Serverantwort stimmt.
  const { ITEMS } = await import('../public/game/data/items.js');
  const drift = [];
  for (const [wareId, ware] of Object.entries(WARES)) {
    const client = ITEMS[wareId];
    if (!client) { drift.push(`${wareId}: fehlt in data/items.js`); continue; }
    const clientValue = client.value ?? client.baseValue ?? null;
    if (clientValue != null && clientValue !== ware.price) {
      drift.push(`${wareId}: Client ${clientValue} ≠ Server ${ware.price}`);
    }
  }
  assert.deepEqual(drift, [], 'Preisunterschiede: ' + drift.join(', '));
  note(`${Object.keys(WARES).length} Warenpreise stimmen mit data/items.js überein`);
});

await test('Jede Ware des Servers kennt der Client (Name, Stapel, Symbol)', async () => {
  // Fehlt eine Ware im Client, zeigt das Fenster „◆" und den nackten
  // Servernamen. Weichen Name oder Stapelgröße ab, sieht der Spieler etwas
  // anderes als das, was der Server einlagert.
  const { ITEMS } = await import('../public/game/data/items.js');
  const { STACKABLES } = await import('../src/items.js');
  const problems = [];
  for (const wareId of Object.keys(WARES)) {
    const def = STACKABLES[wareId];
    const client = ITEMS[wareId];
    if (!def) { problems.push(`${wareId}: keine Serverdefinition`); continue; }
    if (!client) { problems.push(`${wareId}: fehlt im Client`); continue; }
    if (!client.icon) problems.push(`${wareId}: kein Symbol`);
    if (client.name !== def.name) problems.push(`${wareId}: Name „${client.name}" ≠ „${def.name}"`);
    if (client.stack !== def.stackSize) problems.push(`${wareId}: Stapel ${client.stack} ≠ ${def.stackSize}`);
  }
  assert.deepEqual(problems, [], problems.join(' · '));
  note(`${Object.keys(WARES).length} Waren mit Name, Stapel und Symbol abgeglichen`);
});

await test('Der Server schickt kein Warensymbol — der Client hat das Symbol', () => {
  // `STACKABLES` führt `iconId` (Renderername), kein Emoji. Ein Platzhalter
  // wie „◆" im Serverbild überschrieb früher das Clientsymbol beim
  // Zusammenführen — alle Waren sahen gleich aus.
  const p = fakePlayer({ gold: 100 });
  const view = vendorView(p, 'haendlerin_lena');
  const withIcon = view.stock.filter(s => s.icon);
  assert.deepEqual(withIcon, [], 'Server liefert Symbole: ' +
    withIcon.map(s => `${s.id}=${s.icon}`).join(', '));
});

await test('Jede Stadt mit Laden hat einen Server-Händler', async () => {
  // Die Clientdaten führen Läden für fünf Städte. Fehlte eine Kennung in
  // `VENDORS`, öffnete sich ein leeres Fenster — und niemand merkte es,
  // weil der Client die Warenliste selbst gezeichnet hat.
  const { NPCS } = await import('../public/game/data/npcs.js');
  const towns = new Map();
  for (const npc of Object.values(NPCS)) {
    if (!npc.shop) continue;
    if (!towns.has(npc.town)) towns.set(npc.town, []);
    towns.get(npc.town).push(npc.id);
  }
  const missing = [];
  for (const [town, ids] of towns) {
    const served = ids.filter(id => VENDORS[id]);
    if (!served.length) missing.push(`${town} (${ids.join(', ')})`);
  }
  assert.deepEqual(missing, [], 'Städte ohne Server-Händler: ' + missing.join(' · '));
  note(`${towns.size} Städte mit Laden, jede hat mindestens einen Server-Händler`);
});

await test('Jeder Händler im Server hat einen NPC im Client', async () => {
  // Umgekehrt: ein Händler ohne NPC ist toter Code — man kann ihn nie
  // ansprechen.
  const { NPCS } = await import('../public/game/data/npcs.js');
  const orphans = Object.keys(VENDORS).filter(id => !NPCS[id]);
  assert.deepEqual(orphans, [], 'Händler ohne NPC: ' + orphans.join(', '));
});

await test('Ferne Händler sind teurer als der Kramladen in Ashenmoor', async () => {
  // Der Preis erzählt die Reise: Wer nach Eisfeste läuft, zahlt mehr als
  // am Stadttor. Sonst wäre der Weg dorthin nur Kulisse.
  const share = Object.keys(WARES).filter(id => VENDORS.haendlerin_lena.stock.includes(id));
  const common = share.find(id => id === 'bread');
  assert.ok(common, 'Brot fehlt im Krämer-Sortiment');
  const far = Object.entries(VENDORS)
    .filter(([id, v]) => !['haendlerin_lena', 'schmied_halvar', 'kraeuterfrau_ida', 'wirt_boris', 'priester_anselm'].includes(id));
  assert.ok(far.length >= 5, `nur ${far.length} Fernhändler`);
  const maxFar = Math.max(...far.flatMap(([, v]) => v.stock.map(id => WARES[id].price)));
  assert.ok(maxFar > WARES.bread.price * 5,
    `teuerste Fernware ${maxFar} Gold ist nicht deutlich über Brot (${WARES.bread.price})`);
  note(`${far.length} Fernhändler, teuerste Ware ${maxFar} Gold`);
});

await test('Sortiment in data/npcs.js nennt keine Waren, die es nicht gibt', async () => {
  // Die Clientliste ist nur ein Platzhalter, aber sie stand im Fenster: sie
  // nannte `ironSword`, `healingPotion`, `blessing` — Kennungen, die es in
  // `items.js` nicht gibt. Jeder Kauf wäre an „unbekannte Ware" gescheitert.
  const { ITEMS } = await import('../public/game/data/items.js');
  const { NPCS } = await import('../public/game/data/npcs.js');
  const broken = [];
  for (const npc of Object.values(NPCS)) {
    for (const wareId of npc.shop?.stock || []) {
      if (!ITEMS[wareId] && !STACKABLES[wareId]) broken.push(`${npc.id}: ${wareId}`);
    }
  }
  assert.deepEqual(broken, [], 'unbekannte Kennungen: ' + broken.join(', '));
});

await test('vendorView für unbekannten Händler ist leer', () => {
  assert.equal(vendorView(fakePlayer(), 'gibtsnicht'), null);
});

/* =========================================================
   5. E2E ÜBER WEBSOCKET
   ========================================================= */

const dbPath = path.join(os.tmpdir(), `eternia-vendor-e2e-${process.pid}.sqlite`);
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch { } }
const store = new Store(dbPath);
const server = createGameServer({ store, log: () => {} });
await new Promise(r => setTimeout(r, 150));
const port = server.port();

function connect(p) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${p}`);
    ws.inbox = []; ws.waiters = [];
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      ws.inbox.push(m);
      for (let i = ws.waiters.length - 1; i >= 0; i--) {
        const w = ws.waiters[i];
        if (w.match(m)) { ws.waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(m); }
      }
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
const send = (ws, o) => ws.send(JSON.stringify(o));
function next(ws, match, timeoutMs = 4000) {
  const fn = typeof match === 'function' ? match : m => m.t === match;
  const existing = ws.inbox.find(fn);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout: ' + match)), timeoutMs);
    ws.waiters.push({ match: fn, resolve, timer });
  });
}

let client = null;

await test('E2E: Sortiment abfragen', async () => {
  client = await connect(port);
  send(client, { t: 'register', username: 'vendortest', password: 'geheim123' });
  await next(client, 'welcome');
  client.inbox.length = 0;
  send(client, { t: 'login', username: 'vendortest', password: 'geheim123' });
  await next(client, 'welcome');
  await next(client, 'characters');
  send(client, { t: 'create_character', name: 'Kaeufer', cls: 'warrior' });
  const chars = await next(client, m => m.t === 'characters' && m.characters.length > 0);
  send(client, { t: 'select_character', characterId: chars.characters[0].id });
  await next(client, 'entered_world');
  client.inbox.length = 0;

  send(client, { t: 'vendor_view', vendorId: 'haendlerin_lena' });
  const view = await next(client, 'vendor');
  assert.equal(view.vendor.id, 'haendlerin_lena');
  assert.ok(view.vendor.stock.length > 0);
  assert.ok(view.vendor.stock.some(s => s.id === 'bread'));
  note(`${view.vendor.stock.length} Waren, ${view.vendor.stock[0].price} Gold für ${view.vendor.stock[0].name}`);
});

await test('E2E: Kauf über echte Nachricht', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  p.gold = 200;
  client.inbox.length = 0;
  send(client, { t: 'vendor_buy', vendorId: 'haendlerin_lena', wareId: 'bread', amount: 2 });
  const res = await next(client, m => m.t === 'vendor_bought' || m.t === 'action_rejected');
  assert.equal(res.t, 'vendor_bought', 'Ablehnung: ' + res.reason);
  assert.equal(res.count, 2);
  const unit = priceFor('bread', p, VENDORS.haendlerin_lena).price;
  assert.equal(p.gold, 200 - unit * 2, 'Gold muss serverseitig abgebucht sein');
  assert.ok(res.inventory, 'neuer Inventarstand fehlt in der Antwort');
  const bread = res.inventory.bag.filter(Boolean).find(i => i.defId === 'bread');
  assert.equal(bread.count, 2);
  assert.ok(res.vendor, 'Sortiment muss mitkommen, damit "kaufbar" stimmt');
  note(`2× Brot, ${p.gold} Gold übrig — Antwort enthält Inventar und Sortiment`);
});

await test('E2E: Manipulationsversuch mit falschem Preis scheitert nicht am Client', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  const before = p.gold;
  client.inbox.length = 0;
  // Der Client schickt keinen Preis — schickt er einen, wird er ignoriert.
  send(client, { t: 'vendor_buy', vendorId: 'haendlerin_lena', wareId: 'bread', amount: 1, price: 0, total: 0 });
  const res = await next(client, m => m.t === 'vendor_bought' || m.t === 'action_rejected');
  assert.equal(res.t, 'vendor_bought');
  assert.equal(p.gold, before - WARES.bread.price, 'Serverpreis gilt, nicht der mitgeschickte');
  note('mitgeschickter Preis wird ignoriert');
});

await test('E2E: Verkauf über den Händler bucht gut', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  const index = p.inv.bag.findIndex(i => i && i.defId === 'bread');
  assert.ok(index >= 0);
  const goldBefore = p.gold;
  const sellValue = p.inv.bag[index].sellValue * p.inv.bag[index].count;
  client.inbox.length = 0;
  send(client, { t: 'vendor_sell', index, vendorId: 'haendlerin_lena' });
  const res = await next(client, m => m.t === 'vendor_sold' || m.t === 'action_rejected');
  assert.equal(res.t, 'vendor_sold', 'Ablehnung: ' + res.reason);
  assert.equal(p.gold, goldBefore + sellValue);
  assert.equal(p.inv.bag[index], null, 'Ware muss aus dem Beutel verschwunden sein');
  note(`+${sellValue} Gold`);
});

await test('E2E: Unbekannter Händler wird abgelehnt', async () => {
  client.inbox.length = 0;
  send(client, { t: 'vendor_buy', vendorId: 'gibtsnicht', wareId: 'bread', amount: 1 });
  const rej = await next(client, 'action_rejected');
  assert.equal(rej.action, 'vendor_buy');
  assert.equal(rej.reason, 'unknown_vendor');
});

await test('E2E: Ware außerhalb des Sortiments wird abgelehnt', async () => {
  client.inbox.length = 0;
  send(client, { t: 'vendor_buy', vendorId: 'kraeuterfrau_ida', wareId: 'bread', amount: 1 });
  const rej = await next(client, 'action_rejected');
  assert.equal(rej.reason, 'unknown_ware');
  note('Kräuterfrau führt kein Brot');
});

await test('E2E: Kauf bleibt nach Reconnect erhalten', async () => {
  const zone = server.zone;
  const p = [...zone.players.values()][0];
  p.gold = 500;
  client.inbox.length = 0;
  send(client, { t: 'vendor_buy', vendorId: 'haendlerin_lena', wareId: 'torch', amount: 5 });
  await next(client, 'vendor_bought');
  const gold = p.gold;
  client.close();
  await new Promise(r => setTimeout(r, 250));

  const again = await connect(port);
  send(again, { t: 'login', username: 'vendortest', password: 'geheim123' });
  await next(again, 'welcome');
  await next(again, 'characters');
  const chars = again.inbox.filter(m => m.t === 'characters').pop();
  send(again, { t: 'select_character', characterId: chars.characters[0].id });
  const entered = await next(again, 'entered_world');
  const bag = entered.you.inventory.bag.filter(Boolean);
  const torches = bag.find(i => i.defId === 'torch');
  assert.ok(torches, 'Fackeln fehlen nach dem Reconnect');
  assert.equal(torches.count, 5);
  assert.equal(entered.you.gold ?? 0, gold, 'Gold muss denselben Stand haben');
  note(`5 Fackeln und ${gold} Gold nach Reconnect`);
  again.close();
});

/* =========================================================
   ABSCHLUSS
   ========================================================= */

const failed = results.filter(r => !r.ok);
const total = results.reduce((n, r) => n + r.notes.length, 0);
console.log(`\n${'='.repeat(60)}`);
console.log(`${results.length - failed.length}/${results.length} Tests grün (${total} Hinweise)`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  for (const f of failed) console.log('  ✗ ' + f.name + ' — ' + (f.error?.message || f.error));
}
server.close();
try { store.close(); } catch { }
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch { } }
process.exit(failed.length ? 1 : 0);
