#!/usr/bin/env node
/**
 * ETERNIA · Dev-Server mit Live-Konsole.
 *
 *   node bin/dev-server.js            → http://0.0.0.0:8080  (WebSocket unter /ws, /health, /api/state)
 *
 * Zweck: Der autoritative Zonen-Server sichtbar machen, ohne Unity.
 * Die Seite ist KEIN Spiel-Client und kein Browser-Spiel — sie zeigt den
 * Serverzustand (Tick-Rate, Spieler, Gegner, Boss, Events) in Echtzeit und
 * erlaubt das Senden von Befehlen über die echte API.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';

const port = Number(process.env.PORT || 8080);
const dbPath = process.env.DB || path.join(process.cwd(), 'eternia-dev.sqlite');
const publicDir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const store = new Store(dbPath);

const recentEvents = [];
const MAX_EVENTS = 60;
let gameRef = null;

const log = (kind, msg = '') => {
  if (process.env.QUIET) return;
  const t = new Date().toISOString().slice(11, 23);
  console.log(`[${t}] ${kind}${msg ? ' ' + msg : ''}`);
};

const httpServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/health') {
    const stats = gameRef ? gameRef.stats() : { zone: 'ashenfall', players: [], enemiesAlive: 0, sessions: 0, uptimeSeconds: 0 };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', ...stats }));
  }

  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(gameRef ? gameRef.stats() : {}));
  }

  // Debug-Schnittstelle für Prüfstände. Nur mit ETERNIA_DEBUG=1 — sie darf
  // niemals in einem normalen Start erreichbar sein, denn sie setzt Gold.
  if (url.pathname === '/api/debug' && process.env.ETERNIA_DEBUG === '1') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      let msg = {};
      try { msg = JSON.parse(body || '{}'); } catch { /* leer */ }
      // Über **alle** Zonen suchen — wer gereist ist, steht nicht mehr in der
      // Startzone und wäre hier sonst unsichtbar.
      const players = [];
      for (const z of gameRef?.zones?.values?.() || [gameRef?.zone].filter(Boolean)) {
        for (const p of z.players?.values?.() || []) players.push(p);
      }
      const target = players.find(p => p.name === msg.name) || players[0] || null;
      if (!target) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'no_player' }));
      }
      if (msg.action === 'setGold') {
        target.gold = Math.max(0, Math.floor(Number(msg.gold) || 0));
        target.settleDirty = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, player: target.name, gold: target.gold }));
      }
      if (msg.action === 'state') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true, player: target.name, gold: target.gold, level: target.level,
          hp: target.hp, items: (target.inv?.bag || []).filter(Boolean).length,
          zone: target.zoneId,
          // Auf zwei Stellen, nicht auf ganze: ein Prüfstand, der Bewegung
          // gegen gerundete Werte vergleicht, sieht Stillstand, wo Bewegung ist.
          x: Math.round(target.x * 100) / 100,
          z: Math.round(target.z * 100) / 100,
          dead: !!target.dead, hp: Math.round(target.hp), maxHp: Math.round(target.maxHp),
          professions: Object.keys(target.professions || {}),
          instanceId: target.instanceId || null,
          zones: [...(gameRef?.zones?.keys?.() || [])]
        }));
      }
      // Stufe setzen — Reisen sind stufenabhängig, ein Prüfstand kommt sonst
      // nie über die Startzone hinaus.
      if (msg.action === 'setLevel') {
        target.level = Math.max(1, Math.min(100, Math.floor(Number(msg.level) || 1)));
        target.recalcStats?.();
        target.settleDirty = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, player: target.name, level: target.level }));
      }
      // Position setzen — für Prüfungen an einer Zonengrenze.
      // Testhilfe: einen Befehl serverseitig ausführen und das Ergebnis roh
      // zurückgeben. Trennt „Nachricht kommt nicht an" von „Befehl scheitert".
      if (msg.action === 'runCmd') {
        const out = gameRef?.runCommand?.(target, String(msg.line || '')) || { ok: false, error: 'no_runner' };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(out));
      }

      // Testhilfe: Spieler in die Zone eines anderen holen (Duell/Flüstern
      // brauchen beide in derselben Zone).
      if (msg.action === 'moveToZoneOf') {
        const from = gameRef?.zoneFor?.(target);
        let other = null;
        for (const z of gameRef?.zones?.values?.() || []) {
          for (const p of z.players.values()) if (p.name === msg.other) other = p;
        }
        if (!other) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'no_other' }));
        }
        if (other.zoneId !== target.zoneId) {
          from.removePlayer(target);
          target.zoneId = other.zoneId;
          gameRef.zoneFor(other).addPlayer(target);
        }
        target.x = other.x + 1; target.z = other.z;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, zone: target.zoneId, x: target.x, z: target.z }));
      }

      // Testhilfe: Zustand der Duelle (offene Forderungen, laufende Duelle).
      if (msg.action === 'duelState') {
        const d = gameRef?.duels;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true,
          challenges: d ? [...d.challenges.values()] : [],
          duels: d ? [...d.duels.values()].map(x => ({ a: x.aName, b: x.bName, state: x.state })) : []
        }));
      }

      // Testhilfe: Spieler-auf-Spieler-Schaden auslösen, ohne Mausklick.
      // Prüft denselben Weg wie ein Duellangriff (`attackPlayer`).
      if (msg.action === 'duelHit') {
        if (!target) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'no_player' }));
        }
        const zone = gameRef?.zoneFor?.(target);
        let other = null;
        for (const z of gameRef?.zones?.values?.() || []) {
          for (const p of z.players.values()) if (p.name === msg.target) other = p;
        }
        if (!other) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'no_target' }));
        }
        // Die beiden müssen sich sehen: dieselbe Zone, nah beieinander.
        other.x = target.x + 1; other.z = target.z;
        target.atkCd = 0;
        const out = zone.attackPlayer(target, other.name);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(out));
      }

      // Testhilfe: den eigenen Spieler töten, ohne 40 Gegnern zuzusehen.
      // Nur der Debug-Endpunkt; im Spiel gibt es keinen Weg dazu.
      if (msg.action === 'kill') {
        if (!target) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'no_player' }));
        }
        const zone = gameRef?.zoneFor?.(target);
        zone?.killPlayer?.(target);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, dead: !!target.dead }));
      }

      if (msg.action === 'setPosition') {
        const x = Number(msg.x);
        const z = Number(msg.z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'bad_position' }));
        }
        target.x = x; target.z = z;
        // Der Client muss es erfahren, sonst zeigt er die alte Position und
        // der nächste Bewegungsschritt wird gegen die falsche Stelle gerechnet.
        // `state` ist der reguläre Weg — `correction` allein reicht nicht, weil
        // der Client darauf nur bei Abweichungen reagiert.
        const zone = gameRef?.zoneFor?.(target);
        zone?.broadcast?.({ t: 'state', time: Date.now(), zone: target.zoneId,
          players: [...zone.players.values()].filter(p => !p.instanceId).map(p => zone.publicView(p)),
          enemies: [...zone.enemies.values()].filter(e => !e.dead && !e.instanceId).map(e => zone.enemyView(e)) });
        zone?.send?.(target, { t: 'correction', x, z });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, player: target.name, x, z }));
      }
      // Übergänge der Zone, in der der Spieler steht.
      if (msg.action === 'links') {
        const zone = gameRef?.zoneFor?.(target);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, zone: target.zoneId, links: zone?.linksFor?.(target) || [] }));
      }
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'unknown_action' }));
    });
    return;
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(recentEvents));
  }

  // Das Spiel liegt unter /game/. Damit man es ohne Pfadkenntnis findet,
  // leitet die Wurzel dorthin weiter; die Dev-Konsole bleibt unter /konsole.
  // Die Wurzel liefert direkt das Spiel aus (kein Umleitungsschritt, der in
  // eingebetteten Vorschauen hängen bleiben kann).
  if (url.pathname === '/' || url.pathname === '/game') {
    const index = path.join(publicDir, 'game', 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return fs.createReadStream(index).pipe(res);
  }
  if (url.pathname === '/konsole') {
    res.writeHead(302, { Location: '/konsole/index.html' });
    return res.end();
  }

  // Statische Dev-Konsole und Spiel-Client
  let rel = url.pathname.replace(/^\//, '');
  // Verzeichnisse auf ihre index.html abbilden (/game/ → game/index.html)
  if (rel.endsWith('/')) rel += 'index.html';
  const file = rel;
  const full = path.join(publicDir, file);
  if (!full.startsWith(publicDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('not found');
  }
  const ext = path.extname(full).toLowerCase();
  // Wichtig: .js und .mjs müssen als JavaScript ausgeliefert werden, sonst
  // verweigert der Browser ES-Module („strict MIME type checking").
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8'
  };
  res.writeHead(200, {
    'Content-Type': types[ext] || 'application/octet-stream',
    // Kein Caching im Dev-Betrieb: sonst sieht man Änderungen nicht.
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(full).pipe(res);
});

const game = createGameServer({
  store,
  httpServer,
  path: '/ws',
  saveIntervalMs: 5000,
  log,
  // QUIET unterdrückt absichtlich alle Zeilen — auch Fehler. Für den Prüfstand
  // ist das falsch: Ein Fehler im Befehlshandler sähe wie „keine Antwort" aus.
  // `ETERNIA_LOG=1` schaltet die Fehler wieder ein.
  log: process.env.ETERNIA_LOG
    ? (tag, ...rest) => console.log(`[${tag}]`, ...rest)
    : (tag, ...rest) => {
      if (/error|failed|rejected/.test(String(tag))) console.error(`[${tag}]`, ...rest);
    },
  onEvent: (event) => {
    recentEvents.unshift({ at: Date.now(), ...event });
    if (recentEvents.length > MAX_EVENTS) recentEvents.pop();
  }
});

// Nur für Prüfstände im selben Prozess (`tools/headless-boot.mjs`): ohne diese
// Referenz käme ein Test nicht an die Serverfigur, und ein Kaufversuch mit
// clientseitig gesetztem Gold würde zu Recht scheitern.
globalThis.__eterniaServer = game;
gameRef = game;

httpServer.listen(port, '0.0.0.0', () => {
  log('start', `ETERNIA Dev-Server auf http://0.0.0.0:${port}  (WS: /ws · DB: ${dbPath})`);
});

async function shutdown(sig) {
  log('shutdown', sig);
  try { await game.close(); store.close(); process.exit(0); } catch { process.exit(1); }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
