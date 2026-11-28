#!/usr/bin/env node
/**
 * ETERNIA · CLI-Testclient. Verbindet sich wie ein echter Client, gibt
 * Server-Ereignisse aus und führt optional eine Demo-Sequenz aus.
 *
 *   node tools/echo-client.js                          # verbinden, Ereignisse zeigen
 *   node tools/echo-client.js --register alice geheim  # Konto + Charakter + Welt
 *   node tools/echo-client.js --url ws://host:8080
 */
import WebSocket from 'ws';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : def;
};
const url = flag('url', 'ws://127.0.0.1:8080');
// Modus ist das erste Argument, das kein --flag und kein Flag-Wert ist
let mode = 'listen';
const positional = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) { i++; continue; }
  positional.push(argv[i]);
}
const action = flag('register', null) || flag('login', null);
if (flag('register', null)) mode = 'register';
else if (flag('login', null)) mode = 'login';
const args = positional;

const ws = new WebSocket(url);
const send = obj => ws.send(JSON.stringify(obj));
const t0 = Date.now();
let quiet = false;
let loggedIn = false;
let characterChosen = false;

ws.on('open', () => {
  console.log(`[verbunden] ${url} (Modus: ${mode})`);
  if (mode === 'register') {
    send({ t: 'register', username: flag('register', 'demo'), password: flag('password', 'geheim123') });
  }
  if (mode === 'login') {
    send({ t: 'login', username: flag('login', 'demo'), password: flag('password', 'geheim123') });
  }
});

ws.on('message', raw => {
  const msg = JSON.parse(raw.toString());
  const dt = ((Date.now() - t0) / 1000).toFixed(2);

  if (msg.t === 'state') {
    if (quiet) return;
    process.stdout.write(`\r[${dt}s] Spieler: ${msg.players.map(p => `${p.name}(${Math.round(p.hp)}HP)`).join(', ') || '-'}   Gegner lebend: ${msg.enemies.length}     `);
    return;
  }
  if (msg.t === 'self') return;

  console.log(`\n[${dt}s] ${msg.t}: ${JSON.stringify(msg).slice(0, 240)}`);

  // Demo-Sequenz: nach dem Betreten der Welt einen Charakter anlegen und einloggen
  if (msg.t === 'welcome' && mode === 'register' && !loggedIn) {
    loggedIn = true;
    // Nach der Registrierung einloggen, um die Charakterliste zu bekommen
    send({ t: 'login', username: flag('register', 'demo'), password: flag('password', 'geheim123') });
  }
  if (msg.t === 'characters' && mode === 'register' && !characterChosen) {
    characterChosen = true;
    if (msg.characters.length === 0) {
      send({ t: 'create_character', name: 'Ardan', cls: 'warrior' });
    } else {
      send({ t: 'select_character', characterId: msg.characters[0].id });
    }
  }
  if (msg.t === 'entered_world') {
    console.log('\n[Demo] betritt Welt, schickt Bewegung + Angriff + Skill + Quest');
    send({ t: 'move', x: 2.4, z: 8.4, dt: 100 });
    setTimeout(() => send({ t: 'attack' }), 300);
    setTimeout(() => send({ t: 'skill', slot: 0 }), 600);
    setTimeout(() => send({ t: 'quest_accept', quest: 'q1' }), 900);
    setTimeout(() => send({ t: 'chat', text: 'Hallo ETERNIA!' }), 1200);
  }
});

ws.on('close', () => console.log('\n[getrennt]'));
ws.on('error', e => console.error('[fehler]', e.message));
