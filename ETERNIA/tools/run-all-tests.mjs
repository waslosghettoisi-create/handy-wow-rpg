#!/usr/bin/env node
/**
 * ETERNIA · Sammelprüfung.
 * Führt alle in dieser Umgebung ausführbaren Prüfungen nacheinander aus und
 * fasst das Ergebnis zusammen. Was NICHT läuft, wird ausdrücklich benannt:
 * Unity-Kompilierung, PlayMode-Tests, APK/AAB- und iOS-Builds.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const suites = [
  { name: 'Server-Kern (run-tests.js)', cmd: 'node', args: ['tests/run-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Inventar/Item/Loot (inventory-tests.js)', cmd: 'node', args: ['tests/inventory-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Dungeon/Instanz/Boss/Matchmaking (dungeon-tests.js)', cmd: 'node', args: ['tests/dungeon-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Raid 10/20 Spieler (raid-tests.js)', cmd: 'node', args: ['tests/raid-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Talente (talent-tests.js)', cmd: 'node', args: ['tests/talent-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Sockel/Juwelen (socket-tests.js)', cmd: 'node', args: ['tests/socket-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Berufe/Sammeln/Handwerk (profession-tests.js)', cmd: 'node', args: ['tests/profession-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Verträge/Ruf (contract-tests.js)', cmd: 'node', args: ['tests/contract-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Gilden/Bank/Quest (guild-tests.js)', cmd: 'node', args: ['tests/guild-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Erfolge/Bestiary (achievement-tests.js)', cmd: 'node', args: ['tests/achievement-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Bank/Auktionen (economy-tests.js)', cmd: 'node', args: ['tests/economy-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Händler/Kauf/Verkauf (vendor-tests.js)', cmd: 'node', args: ['tests/vendor-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Zonen/Reisen (zone-tests.js)', cmd: 'node', args: ['tests/zone-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Befehle/Duelle/Fähigkeiten (command-tests.js)', cmd: 'node', args: ['tests/command-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Zonendaten aktuell (generate-zones.mjs --check)', cmd: 'node', args: ['tools/generate-zones.mjs', '--check'], cwd: ROOT },
  { name: 'Karte zeichnet Übergänge (map-tests.mjs)', cmd: 'node', args: ['tools/map-tests.mjs'], cwd: ROOT },
  { name: 'Arena/PvP (arena-tests.js)', cmd: 'node', args: ['tests/arena-tests.js'], cwd: path.join(ROOT, 'server') },
  { name: 'Formel-Parität C#↔JS (verify-formulas.mjs)', cmd: 'node', args: ['tools/verify-formulas.mjs'], cwd: ROOT },
  { name: 'Dungeon-Protokoll-Parität C#↔Server (dungeon-protocol-tests.mjs)', cmd: 'node', args: ['tools/dungeon-protocol-tests.mjs'], cwd: ROOT },
  { name: 'Client-Logik/Attribut-Parität (csharp-logic-tests.mjs)', cmd: 'node', args: ['tools/csharp-logic-tests.mjs'], cwd: ROOT },
  { name: 'Protokoll-Parität Kern/Händler (protocol-parity-tests.mjs)', cmd: 'node', args: ['tools/protocol-parity-tests.mjs'], cwd: ROOT },
  { name: 'C#-Strukturprüfung (lint-csharp.mjs)', cmd: 'node', args: ['tools/lint-csharp.mjs'], cwd: ROOT },
  { name: 'Browserstart im Prüfstand (headless-boot.mjs)', cmd: 'node', args: ['tools/headless-boot.mjs'], cwd: ROOT }
];

const summary = [];
for (const s of suites) {
  console.log('\n' + '═'.repeat(70));
  console.log('▶ ' + s.name);
  console.log('═'.repeat(70));
  const r = spawnSync(s.cmd, s.args, { cwd: s.cwd, stdio: 'inherit', env: process.env });
  summary.push({ name: s.name, ok: r.status === 0, code: r.status });
}

console.log('\n' + '═'.repeat(70));
console.log('ZUSAMMENFASSUNG');
console.log('═'.repeat(70));
for (const s of summary) console.log(`${s.ok ? '✅' : '❌'} ${s.name}`);

const notRun = [
  'Unity-6-Kompilierung (kein Unity im Container)',
  'Unity PlayMode-/EditMode-Tests',
  'Android-Build (APK/AAB) und iOS-Build',
  'Gerätetests auf echten Handys',
  'Laufzeitprüfung der UI-Prefabs (Szenen sind nicht Teil dieses Repos)',
  'Icon-Assets (keine Art-Assets vorhanden — Platzhalter aktiv)',
  'Dungeon-Umgebungs-Assets (Szenen, Modelle, Licht/Dunst — nicht im Repo)',
  'Lasttest mit echten 5-Spieler-Gruppen über mehrere Minuten',
  'Lasttest mit echten 10er/20er-Raids (Tick-Zeit unter echter Netzlast nicht gemessen)',
  'Raid-UI auf echten Geräten (RaidPanel/RaidRowView sind unkompiliert)',
  'Arena-3v3 mit echten Spielern (Matchmaking nur mit simulierten Teams geprüft)',
  'Auktionshaus unter echter Last (viele gleichzeitige Bieter)',
  'Unity-Panels für Talente/Sockel/Berufe/Erfolge/Arena/Auktion (kein Unity im Container)'
];
console.log('\nNICHT AUSGEFÜHRT (ehrlich benannt):');
notRun.forEach(n => console.log('  – ' + n));

const failed = summary.filter(s => !s.ok);
process.exit(failed.length ? 1 : 0);
