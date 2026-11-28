#!/usr/bin/env node
/**
 * ETERNIA Server-Start.
 *
 *   node bin/start.js                     → Port 8080, DB eternia.sqlite
 *   PORT=9000 DB=/tmp/et.sqlite node bin/start.js
 *
 * Für einen echten Betrieb gehört davor ein TLS-Terminator (nginx/Caddy) und
 * ein Prozess-Manager (systemd/PM2). Siehe docs/02_PROTOKOLL_UND_BETRIEB.md.
 */
import path from 'node:path';
import fs from 'node:fs';
import { Store } from '../src/store.js';
import { createGameServer } from '../src/server.js';

const port = Number(process.env.PORT || 8080);
const dbPath = process.env.DB || path.join(process.cwd(), 'eternia.sqlite');
const saveIntervalMs = Number(process.env.SAVE_MS || 5000);

if (port < 1 || port > 65535) {
  console.error('Ungültiger PORT:', port);
  process.exit(1);
}

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const store = new Store(dbPath);

const log = (kind, msg = '') => {
  const t = new Date().toISOString().slice(11, 23);
  console.log(`[${t}] ${kind}${msg ? ' ' + msg : ''}`);
};

const server = createGameServer({ store, port, saveIntervalMs, log });
log('start', `ETERNIA-Zone "ashenfall" auf Port ${port} (DB: ${dbPath})`);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('shutdown', signal);
  try {
    await server.close();
    store.close();
    log('shutdown', 'Spielstände gesichert, beendet.');
    process.exit(0);
  } catch (e) {
    log('shutdown_error', e.message);
    process.exit(1);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', e => log('unhandled_rejection', e && e.message));
