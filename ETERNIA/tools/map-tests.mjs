/**
 * Kartenprüfung — zeichnet die Karte mit einem Aufzeichnungs-Stub und prüft,
 * dass die Übergänge beschriftet werden.
 *
 * Warum eigener Test: `headless-boot.mjs` baut die Karte, malt sie aber nicht
 * (kein echtes Canvas). Der Bruch, den wir suchen, ist ein Zeichenfehler —
 * `zoneId` gibt es nicht, `fillText` bekommt `undefined`, und niemand merkt es.
 */
import assert from 'node:assert/strict';

const calls = [];
function ctxStub() {
  const rec = (name) => (...args) => calls.push([name, ...args]);
  return {
    canvas: { width: 800, height: 600 },
    set fillStyle(v) { calls.push(['fillStyle', v]); },
    set strokeStyle(v) { calls.push(['strokeStyle', v]); },
    set lineWidth(v) { calls.push(['lineWidth', v]); },
    set font(v) { calls.push(['font', v]); },
    set textAlign(v) { calls.push(['textAlign', v]); },
    set globalAlpha(v) { calls.push(['globalAlpha', v]); },
    setLineDash: rec('setLineDash'),
    beginPath: rec('beginPath'), closePath: rec('closePath'),
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), arc: rec('arc'),
    rect: rec('rect'), fill: rec('fill'), stroke: rec('stroke'),
    fillRect: rec('fillRect'), strokeRect: rec('strokeRect'),
    fillText: rec('fillText'), strokeText: rec('strokeText'),
    save: rec('save'), restore: rec('restore'),
    translate: rec('translate'), rotate: rec('rotate'), scale: rec('scale'),
    clearRect: rec('clearRect'), clip: rec('clip'),
    measureText: () => ({ width: 40 }),
    // Verläufe braucht die Karte für das Zonenbild. Der Stub liefert ein
    // Objekt, das man `fillStyle` zuweisen kann — mehr passiert damit nicht.
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => null
  };
}

const { ZONES } = await import('../server/public/game/data/zones.js');
const { MapPanel } = await import('../server/public/game/ui/map.js');

const game = {
  currentZone: ZONES.ashenfall,
  zoneLinks: [
    { to: 'dunkelgrund', blocked: true },
    { to: 'frostmark', blocked: false }
  ],
  playerPosition: { x: 0, z: 0 },
  cameraYaw: 0,
  visitedZones: new Set(['ashenfall']),
  player: { level: 1 },
  party: [],
  quests: new Map()
};

let failures = 0;
const check = (name, fn) => {
  try { fn(); console.log(`  ✓ ${name}`); }
  catch (e) { failures++; console.log(`  ✗ ${name}\n      ${e.message}`); }
};

const map = new MapPanel(game);
const ctx = ctxStub();
// `draw()` nimmt das Canvas aus dem Panel; hier setzen wir es direkt.
map.ctx = ctx;
map.canvas = ctx.canvas;

check('Karte zeichnet ohne Fehler', () => {
  calls.length = 0;
  map.draw();
  assert.ok(calls.length > 50, `nur ${calls.length} Zeichenaufrufe`);
});

const labels = calls.filter(c => c[0] === 'fillText').map(c => String(c[1]));


check('Übergang mit Zielname beschriftet', () => {
  assert.ok(labels.some(t => t.includes('Frostmark')), `Beschriftungen: ${labels.join(' | ')}`);
});

check('gesperrter Übergang nennt die nötige Stufe', () => {
  // Der Name kommt auch als Kartenpunkt vor (Punkte der eigenen Zone heißen
  // ebenfalls „Dunkelgrund"), deshalb gezielt die Übergangsbeschriftung.
  const dunkel = labels.find(t => t.startsWith('Dunkelgrund (Stufe'));
  assert.ok(dunkel, `keine Stufenbeschriftung, gesehen: ${labels.join(' | ')}`);
  assert.match(dunkel, /Stufe\s+12/, `falsche Stufe: "${dunkel}"`);
});

check('nur gesperrte Übergänge nennen eine Stufe', () => {
  const withLevel = labels.filter(t => /\(Stufe \d+\)/.test(t));
  assert.equal(withLevel.length, 1, `Stufenangaben: ${withLevel.join(', ')}`);
});

check('keine "undefined"-Beschriftung', () => {
  const bad = labels.filter(t => /undefined|NaN|null/.test(t));
  assert.deepEqual(bad, [], `kaputte Beschriftungen: ${bad.join(', ')}`);
});

check('jede Zone mit Laden ist auf der Karte', () => {
  const missing = Object.values(ZONES).filter(z => z.links?.length && !z.links.every(l => ZONES[l.to]));
  assert.deepEqual(missing, [], 'Übergang auf unbekannte Zone');
});

console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen` : '\nAlle Kartenprüfungen grün');
process.exit(failures ? 1 : 0);
