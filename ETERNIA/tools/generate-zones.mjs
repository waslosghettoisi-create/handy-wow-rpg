/**
 * ETERNIA · tools/generate-zones.mjs
 *
 * Erzeugt `server/src/zones.data.js` aus den Zonen- und Gegnerdaten des
 * Clients.
 *
 * Warum ein Generator und keine Handarbeit: Der Server braucht Zonen,
 * Übergänge und Gegnerlisten, die **zu den Clientdaten passen**. Beides von
 * Hand zu pflegen hieße, dieselbe Zahl an zwei Stellen zu ändern — und genau
 * das ist in diesem Projekt schon einmal schiefgegangen (Händlerpreise,
 * `priester_aldric`). Der Generator läuft im Testlauf mit und schlägt fehl,
 * wenn die erzeugte Datei nicht mehr zum Rest passt.
 *
 * Aufruf:
 *   node tools/generate-zones.mjs           # schreibt die Datei
 *   node tools/generate-zones.mjs --check   # prüft nur (Exit 1 bei Abweichung)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const gameDir = path.join(root, 'server/public/game');
const outFile = path.join(root, 'server/src/zones.data.js');

const { ZONES } = await import(pathToFileURL(path.join(gameDir, 'data/zones.js')).href);
const { MOBS } = await import(pathToFileURL(path.join(gameDir, 'data/mobs.js')).href);
const { NPCS } = await import(pathToFileURL(path.join(gameDir, 'data/npcs.js')).href);

/** Startzone — hier beginnt jeder Charakter. */
const START_ZONE = 'ashenfall';

/**
 * Zonen mit eigenem Boden, Übergängen und Gegnern.
 *
 * `moorherz`, `gipfelhall` und `glutkessel` sind Verlies-Ebenen (kein
 * Übergang, keine offene Welt) und werden hier ausgelassen. `windkloster`
 * hat weder Gegner noch Übergänge — es bleibt Kulisse und kommt nicht in
 * die Serverliste, sonst gäbe es eine Zone, in der nichts passiert.
 */
const WORLD_ZONES = ['ashenfall', 'dunkelgrund', 'frostmark', 'sonnenwueste', 'glutkessel'];

/**
 * Verlies-Ebenen: Übergänge dorthin sind **Dungeon-Eingänge**, keine
 * Weltzonen. Der Client führt sie als eigene Szene, der Server startet sie
 * über `dungeon_create` (siehe `src/dungeons/`). Sie bekommen deshalb keine
 * Server-Weltdaten — sonst gäbe es einen zweiten Weg hinein, der die
 * Gruppengröße und den Bosszyklus umgeht.
 */
const DUNGEON_ZONES = ['moorherz', 'gipfelhall'];

/**
 * Spawns aus den Clientdaten ableiten.
 *
 * Der Client kennt für jede Zone `spawns: [{ type, points, level, boss }]`.
 * Der Server braucht dieselbe Liste. Bosse bleiben getrennt (`bosses`),
 * damit der Server sie wie in Ashenfall über den Bosszyklus führt.
 */
function spawnsOf(zone) {
  const out = [];
  for (const group of zone.spawns || []) {
    for (const [x, z] of group.points) {
      out.push({
        type: group.type,
        x, z,
        level: group.level ? group.level[0] : 1,
        boss: !!group.boss
      });
    }
  }
  return out;
}

/** Spielerstart je Zone: der Stadtpunkt, sonst die Mitte. */
function startOf(zone) {
  const town = (zone.points || []).find(p => p.kind === 'town');
  if (town) return { x: town.x, z: town.z + Math.min(6, town.radius / 3) };
  return { x: zone.center?.x || 0, z: zone.center?.z || 0 };
}

/**
 * Client-Gegner → Server-Gegner.
 *
 * Der Client kennt Aussehen und Stufe, der Server braucht Werte. Was der
 * Client **nicht** hat, wird aus der Stufe abgeleitet (Angriffsabstand,
 * Angriffstakt, Beutechance) — und zwar nachvollziehbar, nicht geraten:
 * Nahkämpfer greifen im Nahbereich an, alles mit `ranged`-Merkmal aus der
 * Ferne. Bosse haben mehr Leben und immer Beute.
 */
function enemyDef(mob) {
  const level = Array.isArray(mob.level) ? mob.level[0] : (mob.level || 1);
  const boss = !!mob.boss;
  const ranged = !!mob.ranged || mob.family === 'magier' || mob.family === 'geist';
  return {
    id: mob.id,
    name: mob.name,
    hp: Math.round(mob.hp || 30),
    dmg: Math.round(mob.dmg || 5),
    speed: Math.round((mob.speed ?? 3) * 10) / 10,
    range: mob.range ?? (ranged ? 9 : 1.6),
    atkCd: mob.atkCd ?? (ranged ? 2.4 : 1.8),
    aggro: mob.aggro ?? 13,
    xp: Math.round(mob.xp || level * 6),
    gold: mob.gold ?? [Math.max(1, level), Math.max(2, level * 3)],
    dropChance: mob.dropChance ?? (boss ? 1 : 0.3),
    ilvl: mob.ilvl ?? level,
    level,
    ranged,
    boss,
    loot: Array.isArray(mob.loot) ? mob.loot : []
  };
}

const problems = [];
const zones = [];
const enemies = {};

for (const id of WORLD_ZONES) {
  const zone = ZONES[id];
  if (!zone) { problems.push(`Zone ${id} fehlt in data/zones.js`); continue; }

  // Jeder Gegnertyp muss im Client eine Darstellung haben, sonst ist er
  // unsichtbar — und ein unsichtbarer Gegner, der zuschlägt, ist ein Fehler.
  const types = [...new Set((zone.spawns || []).map(s => s.type))];
  for (const t of types) {
    if (!MOBS[t]) { problems.push(`${id}: Gegnertyp ${t} fehlt in data/mobs.js`); continue; }
    enemies[t] = enemyDef(MOBS[t]);
  }

  // Jeder Übergang muss auf eine existierende Zone zeigen.
  const links = [];
  for (const link of zone.links || []) {
    if (!ZONES[link.to]) { problems.push(`${id}: Übergang nach ${link.to} zeigt ins Leere`); continue; }
    // Verlies-Eingänge gehören ins Dungeon-System, nicht in die Weltliste.
    if (DUNGEON_ZONES.includes(link.to) || link.kind === 'dungeon') continue;
    if (!WORLD_ZONES.includes(link.to)) {
      problems.push(`${id}: Übergang nach ${link.to} führt in eine Zone ohne Serverdaten`);
      continue;
    }
    links.push({ to: link.to, x: link.at.x, z: link.at.z });
  }

  // Wer hier wohnt, muss auch hier stehen können.
  const townIds = (zone.points || []).filter(p => p.kind === 'town' || p.kind === 'camp').map(p => p.id);
  const npcs = Object.values(NPCS).filter(n => townIds.includes(n.town)).map(n => n.id);

  zones.push({
    id,
    name: zone.name,
    biome: zone.biome,
    levelRange: zone.levelRange || [1, 10],
    recommendedLevel: zone.recommendedLevel || 1,
    bounds: zone.bounds || { minX: -66, maxX: 66, minZ: -66, maxZ: 66 },
    start: startOf(zone),
    links,
    npcs,
    spawns: spawnsOf(zone)
  });
}

if (!zones.some(z => z.id === START_ZONE)) {
  problems.push(`Startzone ${START_ZONE} fehlt in der Liste`);
}

// Übergänge müssen in beide Richtungen begehbar sein, sonst strandet man.
const byId = new Map(zones.map(z => [z.id, z]));
for (const zone of zones) {
  for (const link of zone.links) {
    const back = byId.get(link.to)?.links.some(l => l.to === zone.id);
    if (!back) problems.push(`${zone.id} → ${link.to} hat keinen Rückweg`);
  }
}

const header = `/**
 * ETERNIA · server/src/zones.data.js
 *
 * **Erzeugte Datei — nicht von Hand ändern.**
 * Quelle: \`server/public/game/data/zones.js\` und \`data/mobs.js\`.
 * Neu erzeugen: \`node tools/generate-zones.mjs\`
 * Prüfen: \`node tools/generate-zones.mjs --check\` (läuft im Testlauf mit)
 *
 * Zonen: ${zones.map(z => z.id).join(', ')}
 * Gegnertypen: ${Object.keys(enemies).length}
 * Gegner insgesamt: ${zones.reduce((n, z) => n + z.spawns.length, 0)}
 * Startzone: ${START_ZONE}
 */

`;

// Kompakt formatieren: eine Zeile pro Gegner/Eintrag, sonst wird die Datei
// 600 Zeilen lang für Daten, die niemand von Hand liest.
function fmt(value, indent = 0) {
  const pad = ' '.repeat(indent);
  const inner = ' '.repeat(indent + 2);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    const scalars = value.every(v => v === null || typeof v !== 'object');
    if (scalars) return '[' + value.map(v => JSON.stringify(v)).join(', ') + ']';
    // Objekte in einer Liste: eine Zeile pro Eintrag, wenn sie kurz sind
    const oneLine = value.map(v => JSON.stringify(v)).join(', ');
    if (inner.length + oneLine.length <= 110) return '[' + oneLine + ']';
    return '[\n' + value.map(v => inner + fmt(v, indent + 2)).join(',\n') + '\n' + pad + ']';
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    const oneLine = entries.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ');
    if (inner.length + oneLine.length <= 110) return '{ ' + oneLine + ' }';
    return '{\n' + entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${fmt(v, indent + 2)}`).join(',\n') + '\n' + pad + '}';
  }
  return JSON.stringify(value);
}

const body = `export const START_ZONE = ${JSON.stringify(START_ZONE)};

/** Gegner aller Weltzonen (aus \`data/mobs.js\` abgeleitet). */
export const ENEMIES = ${fmt(enemies)};

/** Zonen mit eigener Welt. Reihenfolge = Empfehlung, nicht Bedingung. */
export const WORLD_ZONES = ${fmt(zones)};
`;

const text = header + body;
const check = process.argv.includes('--check');

if (problems.length) {
  console.error('Zonendaten sind nicht erzeugbar:');
  for (const p of problems) console.error('  ✗ ' + p);
  process.exit(1);
}

if (check) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
  if (current !== text) {
    console.error('server/src/zones.data.js ist veraltet — bitte `node tools/generate-zones.mjs` laufen lassen.');
    process.exit(1);
  }
  console.log(`Zonendaten aktuell: ${zones.length} Zonen, ${zones.reduce((n, z) => n + z.spawns.length, 0)} Gegner`);
  process.exit(0);
}

fs.writeFileSync(outFile, text);
console.log(`Geschrieben: ${path.relative(root, outFile)}`);
for (const z of zones) {
  console.log(`  ${z.id.padEnd(14)} ${String(z.spawns.length).padStart(3)} Gegner · ${z.links.length} Übergänge · ${z.npcs.length} NPCs · Stufe ${z.levelRange[0]}–${z.levelRange[1]}`);
}
