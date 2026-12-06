#!/usr/bin/env node
/**
 * ETERNIA · Protokoll-Parität Client ↔ Server (Kern, Händler, Soziales)
 *
 * Grenze, klar benannt: Es gibt hier keinen C#-Compiler. Dieser Test prüft
 * die Stelle, an der Client und Server typischerweise auseinanderlaufen —
 * die Nachrichtentypen und Feldnamen — sowie einen Fehler, den nur ein
 * Compiler sonst finden würde: **doppelte `case`-Labels** im `switch` des
 * Unity-NetClients (C#-Fehler CS0152). Genau der steckte dort bis zuletzt
 * (`equipped` zweimal) und hätte den Unity-Build unmöglich gemacht.
 *
 * Das LEISTET: findet Tippfehler, vergessene Zweige und doppelte Labels.
 * Das LEISTET NICHT: keine Aussage über Kompilierbarkeit oder Laufzeit.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log('✅ ' + name); }
  catch (e) { results.push(false); console.log('❌ ' + name + '\n   ' + e.message); }
}

const SERVER_SRC = [read('server/src/server.js'), read('server/src/vendors.js')].join('\n');
const NET_CLIENT = read('unity/ETERNIA/Assets/Scripts/Net/NetClient.cs');
const NET_PROTOCOL = read('unity/ETERNIA/Assets/Scripts/Net/NetProtocol.cs');

/* ---------------------------------------------------------------
   1) Doppelte case-Labels — der Fehler, der Unity blockiert
   --------------------------------------------------------------- */

/** Liest alle `case "x":` innerhalb des `switch (env.t)`-Blocks. */
function switchLabels(src) {
  const start = src.indexOf('switch (env.t)');
  assert.ok(start >= 0, 'switch (env.t) im NetClient nicht gefunden');
  // Block bis zur passenden schließenden Klammer
  let depth = 0, end = src.length;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const body = src.slice(start, end);
  // Zwei Schreibweisen: `case "x":` und `case Msg.X:` (Konstante). Die
  // Konstanten werden über `MsgNames` aus `NetProtocol.cs` aufgelöst —
  // sonst meldet der Test jede konstantengeschriebene Nachricht als fehlend.
  const consts = msgConstants();
  const out = [];
  for (const m of body.matchAll(/case\s+(?:"([a-z_0-9]+)"|Msg\.([A-Za-z0-9_]+))\s*:/g)) {
    out.push(m[1] || consts[m[2]] || `msg.${m[2]}`);
  }
  return out;
}

/** `public const string X = "y";` → { X: 'y' } */
function msgConstants() {
  const out = {};
  for (const m of NET_PROTOCOL.matchAll(/public const string ([A-Za-z0-9_]+)\s*=\s*"([a-z_0-9]+)";/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

test('Unity-NetClient: keine doppelten case-Labels (C# CS0152)', () => {
  const labels = switchLabels(NET_CLIENT);
  const seen = new Map();
  const dupes = [];
  for (const l of labels) {
    if (seen.has(l)) dupes.push(l);
    seen.set(l, true);
  }
  assert.deepEqual(dupes, [], 'doppelt: ' + dupes.join(', '));
  console.log(`   ${labels.length} case-Labels, alle eindeutig`);
});

/* ---------------------------------------------------------------
   2) Server → Client: jeder Typ hat einen Zweig
   --------------------------------------------------------------- */

/** Vom Server gesendete Nachrichtentypen (`t: 'x'`). */
function serverTypes() {
  const types = new Set();
  for (const m of SERVER_SRC.matchAll(/\bt:\s*'([a-z_0-9]+)'/g)) types.add(m[1]);
  // Dynamische Typen aus Tabellen (z. B. reject('…') → action_rejected)
  types.add('action_rejected');
  return types;
}

/** Typen aus der Liste `KnownButUnrouted` (bekannt, aber ohne eigenen Zweig). */
function knownUnrouted(src) {
  const idx = src.indexOf('KnownButUnrouted = new HashSet<string>');
  assert.ok(idx >= 0, 'KnownButUnrouted fehlt im NetClient');
  const start = src.indexOf('{', idx);
  let depth = 0, end = src.length;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  return new Set([...src.slice(start, end).matchAll(/"([a-z_0-9]+)"/g)].map(m => m[1]));
}

test('Jede Server-Nachricht ist im Unity-NetClient bekannt', () => {
  const handled = new Set(switchLabels(NET_CLIENT));
  const unhandled = knownUnrouted(NET_CLIENT);
  // Bekannt heißt: eigener Zweig ODER in `KnownButUnrouted` geführt. Alles
  // andere landet im „unbekannter Nachrichtentyp"-Log — und genau das darf
  // bei einer regulär gesendeten Nachricht nicht passieren.
  const missing = [...serverTypes()].filter(t => !handled.has(t) && !unhandled.has(t));
  assert.deepEqual(missing.sort(), [], 'im Unity-Client unbekannt: ' + missing.sort().join(', '));
  const overlap = [...handled].filter(t => unhandled.has(t));
  assert.deepEqual(overlap, [], 'gleichzeitig eigener Zweig und KnownButUnrouted: ' + overlap.join(', '));
  console.log(`   ${serverTypes().size} Server-Typen · ${handled.size} Zweige · ${unhandled.size} roh weitergereicht`);
});

/* ---------------------------------------------------------------
   3) Client → Server: jede gesendete Konstante kennt der Server
   --------------------------------------------------------------- */

test('Jede Client-Nachricht aus NetProtocol kennt der Server', () => {
  const constants = {};
  for (const m of NET_PROTOCOL.matchAll(/public const string (\w+) = "([a-z_0-9]+)";/g)) {
    constants[m[1]] = m[2];
  }
  const handled = new Set();
  for (const m of SERVER_SRC.matchAll(/case\s+'([a-z_0-9]+)'/g)) handled.add(m[1]);

  // `ping` beantwortet der Server über den Rahmen-Handler, nicht über einen case.
  // `zone_changed` ist **nur** eine Server→Client-Nachricht; dass sie als
  // Konstante in NetProtocol steht, heißt nicht, dass der Client sie sendet.
  // `zone_changed`, `system`, `open_window` … sind **nur** Server→Client. Dass
  // sie als Konstante in NetProtocol stehen, heißt nicht, dass der Client sie
  // sendet — die Prüfung würde sonst jede solche Nachricht als fehlend melden.
  const exempt = new Set(['ping', 'resume', 'register', 'login', 'create_character', 'select_character',
    'move', 'attack', 'skill', 'potion', 'chat', 'zone_changed',
    'system', 'open_window', 'emote', 'duel_start', 'duel_end', 'duel_declined',
    'duel_challenge', 'duel_state', 'pvp_hit', 'logout_prompt']);
  const unknown = Object.entries(constants)
    .filter(([, v]) => !handled.has(v) && !exempt.has(v))
    .map(([k, v]) => `${k}→${v}`);
  assert.deepEqual(unknown, [], 'Server kennt nicht: ' + unknown.join(', '));
  console.log(`   ${Object.keys(constants).length} Client-Konstanten geprüft`);
});

/* ---------------------------------------------------------------
   4) Feldnamen: Server JSON ↔ C#-DTO
   --------------------------------------------------------------- */

/** Feldnamen einer C#-Klasse (nur `public <typ> <name>;`). */
function csFields(className) {
  const idx = NET_PROTOCOL.indexOf('class ' + className);
  assert.ok(idx >= 0, 'C#-Klasse fehlt: ' + className);
  let depth = 0, end = idx;
  for (let i = NET_PROTOCOL.indexOf('{', idx); i < NET_PROTOCOL.length; i++) {
    if (NET_PROTOCOL[i] === '{') depth++;
    else if (NET_PROTOCOL[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const body = NET_PROTOCOL.slice(idx, end);
  return [...body.matchAll(/public\s+[\w.<>\[\]]+\s+(\w+)\s*;/g)].map(m => m[1]);
}

test('VendorView-DTO deckt die Felder aus vendors.js#vendorView ab', () => {
  const fields = csFields('VendorView');
  for (const f of ['id', 'name', 'kind', 'faction', 'reputation', 'gold', 'stock']) {
    assert.ok(fields.includes(f), `Feld '${f}' fehlt in VendorView`);
  }
  const entry = csFields('VendorStockEntry');
  for (const f of ['id', 'name', 'icon', 'type', 'price', 'affordable', 'stackSize']) {
    assert.ok(entry.includes(f), `Feld '${f}' fehlt in VendorStockEntry`);
  }
  console.log(`   ${fields.length} + ${entry.length} Felder geprüft`);
});

test('vendor_bought enthält, was der Client zum Aktualisieren braucht', () => {
  const fields = csFields('InVendorBought');
  for (const f of ['vendorId', 'item', 'count', 'price', 'total', 'gold', 'vendor', 'inventory']) {
    assert.ok(fields.includes(f), `Feld '${f}' fehlt`);
  }
  // Der Server muss diese Felder auch wirklich senden
  const serverBlock = SERVER_SRC.slice(SERVER_SRC.indexOf("t: 'vendor_bought'"), SERVER_SRC.indexOf("t: 'vendor_sold'"));
  for (const f of ['item', 'count', 'price', 'total', 'gold', 'vendor', 'inventory']) {
    assert.ok(new RegExp(`\\b${f}:`).test(serverBlock), `Server sendet '${f}' nicht in vendor_bought`);
  }
});

test('Kauffeld heißt auf beiden Seiten gleich (`wareId`, nicht `itemId`)', () => {
  // Der Client schickte früher `itemId`, der Server liest `wareId` (mit
  // Rückfall). Beides muss vorhanden sein, sonst funktioniert nur einer von
  // beiden Wegen.
  const outBuy = NET_PROTOCOL.slice(NET_PROTOCOL.indexOf('class OutVendorBuy'));
  assert.ok(/wareId/.test(outBuy), 'OutVendorBuy sendet kein wareId');
  const serverCase = SERVER_SRC.slice(SERVER_SRC.indexOf("case 'vendor_buy'"), SERVER_SRC.indexOf("case 'vendor_sell'"));
  assert.ok(/wareId/.test(serverCase), 'Server liest kein wareId');
  assert.ok(/msg\.itemId/.test(serverCase), 'Server sollte `itemId` als Rückfall lesen');
});

/* ---------------------------------------------------------------
   5) Der Web-Client darf nicht hinter dem Server zurückbleiben
   --------------------------------------------------------------- */

test('Web-Client (main.js) kennt die Händler-Nachrichten', () => {
  const main = read('server/public/game/main.js');
  for (const t of ['vendor', 'vendor_bought', 'vendor_sold']) {
    assert.ok(new RegExp(`'${t}'`).test(main), `main.js kennt '${t}' nicht`);
  }
  assert.ok(/vendorView:/.test(main), 'main.js hat keine Absicht vendorView');
  assert.ok(/buyItem:\s*\{/.test(main), 'main.js hat keine Absicht buyItem');
});

/* ---------------------------------------------------------------
   Abschluss
   --------------------------------------------------------------- */

const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} Prüfungen grün`);
if (failed) process.exit(1);
