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
  onEvent: (event) => {
    recentEvents.unshift({ at: Date.now(), ...event });
    if (recentEvents.length > MAX_EVENTS) recentEvents.pop();
  }
});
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
