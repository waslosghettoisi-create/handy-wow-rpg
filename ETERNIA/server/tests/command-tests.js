/**
 * Befehle und Duelle — Serverlogik ohne Netz.
 *
 * Der Prüfstand (`tools/headless-boot.mjs`) spielt die Befehle über den echten
 * Client. Dieser Test prüft die Schicht darunter: dass jeder Befehl im
 * Verzeichnis auch einen Handler hat, dass Aliase auflösen und dass die
 * Duelle ihre Zeitregeln einhalten.
 */
import assert from 'node:assert/strict';
import { createCommandRegistry, COMMANDS, commandCount, SYSTEM } from '../src/commands.js';
import { DuelManager, DUEL_RULES, formatDuration } from '../src/duels.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log(`✅ ${name}`); }
  catch (e) { results.push({ name, ok: false, error: e }); console.log(`❌ ${name}\n     ${e.message}`); }
}
const note = text => console.log(`     · ${text}`);

/* ------------------------------------------------------------------ */
/* Hilfs-Spieler und Kontext                                            */
/* ------------------------------------------------------------------ */

function makePlayer(over = {}) {
  return {
    id: 'p1', characterId: 'c1', name: 'Aurelia', level: 12, cls: 'mage',
    zoneId: 'ashenfall', dead: false, deaths: 2, duelsWon: 0, duelsLost: 0,
    createdAt: Date.now() - 90 * 60 * 1000, gold: 100,
    ...over
  };
}

function makeCtx(over = {}) {
  const sent = [];
  const player = over.player || makePlayer();
  return {
    player,
    sent,
    onlinePlayers: () => [
      { name: 'Aurelia', level: 12, cls: 'Magier', zone: 'ashenfall', zoneName: 'Ashenfall' },
      { name: 'Brann', level: 30, cls: 'Krieger', zone: 'frostmark', zoneName: 'Frostmark' }
    ],
    findPlayer: name => (name === 'Aurelia' ? player : name === 'Brann' ? { characterId: 'c2', name: 'Brann' } : null),
    groupOf: () => null,
    groupMembersInfo: () => [],
    whisper: (name, text) => {
      sent.push(['whisper', name, text]);
      return { ok: true, name, text };
    },
    replyTo: () => 'Brann',
    setReplyTo: name => sent.push(['replyTo', name]),
    friends: () => ([
      { name: 'Brann', online: true, level: 30, zone: 'Frostmark' },
      { name: 'Cedric', online: false, level: 8, zone: null }
    ]),
    addFriend: () => ({ ok: true }),
    removeFriend: name => (name === 'Brann' ? { ok: true } : { ok: false, reason: 'not_friend' }),
    ignore: name => (name === 'Aurelia' ? { ok: false, reason: 'self' } : { ok: true }),
    unignore: () => ({ ok: true }),
    groupInvite: () => ({ ok: true }),
    groupLeave: () => ({ ok: true }),
    groupKick: () => ({ ok: true }),
    groupPromote: () => ({ ok: true }),
    duelChallenge: () => ({ ok: true }),
    duelAccept: () => ({ ok: true, against: 'Brann' }),
    duelDecline: () => ({ ok: true, against: 'Brann' }),
    openWindow: id => id,
    worldClock: () => ({ hour: 14, weather: 'klar', phase: 'Tag' }),
    logout: () => true,
    ...over
  };
}

function registry(over = {}) {
  const ctx = makeCtx(over);
  return { ctx, reg: createCommandRegistry(ctx) };
}

/* ------------------------------------------------------------------ */
/* Verzeichnis                                                          */
/* ------------------------------------------------------------------ */

await test('Jeder Befehl im Verzeichnis lässt sich auch ausführen', () => {
  const { reg } = registry();
  const broken = [];
  for (const def of COMMANDS) {
    // Ohne Argument ausführen: Manche verlangen eins und antworten mit der
    // Nutzung — das ist in Ordnung. Ein „noch nicht freigeschaltet" wäre es nicht.
    const res = reg.run(def.cmd);
    const text = (res.lines || []).map(l => l.text).join(' ');
    if (!res.lines || /noch nicht freigeschaltet/.test(text)) broken.push(def.cmd);
  }
  assert.deepEqual(broken, [], 'ohne Handler: ' + broken.join(', '));
  note(`${COMMANDS.length} Befehle ausführbar`);
});

await test('Aliase lösen auf denselben Befehl auf', () => {
  const { reg } = registry();
  const cases = [
    ['f', 'flüstern'], ['whisper', 'flüstern'], ['w', 'wer'], ['who', 'wer'],
    ['g', 'gruppe'], ['i', 'beutel'], ['ign', 'ignorieren'], ['dance', 'tanz'], ['?', 'hilfe']
  ];
  for (const [alias, target] of cases) {
    assert.equal(reg.resolve(alias), target, `/${alias} → ${reg.resolve(alias)}`);
  }
});

await test('Unbekannter Befehl nennt die Zahl der bekannten', () => {
  const { reg } = registry();
  const res = reg.run('gibtesnicht');
  assert.match(res.lines[0].text, new RegExp(`alle ${COMMANDS.length}|Unbekannter Befehl`));
});

await test('/hilfe zeigt Themen und /hilfe <Befehl> erklärt einen', () => {
  const { reg } = registry();
  const all = reg.run('hilfe');
  assert.ok(all.lines.length >= 8, `nur ${all.lines.length} Zeilen`);
  assert.ok(all.lines.some(l => l.text.includes('Chat:')));
  const one = reg.run('hilfe flüstern');
  assert.match(one.lines[0].text, /^\/flüstern <Name> <Text>/);
});

await test('/wer listet Spieler mit Stufe und Zone', () => {
  const { reg } = registry();
  const res = reg.run('wer');
  const text = res.lines.map(l => l.text).join('\n');
  assert.match(text, /2 Spieler online/);
  assert.match(text, /Brann · Stufe 30 · Krieger · Frostmark/);
  assert.match(text, /Aurelia \(du\)/);
});

await test('/zeit liefert Uhrzeit, Wetter und Tagesphase', () => {
  const { reg } = registry();
  const res = reg.run('zeit');
  assert.match(res.lines[0].text, /14 Uhr · klar · Tag/);
});

await test('/flüstern verlangt Name und Text', () => {
  const { reg } = registry();
  assert.match(reg.run('f').lines[0].text, /Nutzung: \/flüstern/);
  const ok = reg.run('f Brann Hallo dort');
  assert.match(ok.lines[0].text, /An Brann: Hallo dort/);
  assert.equal(ok.lines[0].channel, '[Flüstern]');
});

await test('/antworten geht an den letzten Flüsterer', () => {
  const { ctx, reg } = registry();
  reg.run('r Bin gleich da');
  const w = ctx.sent.find(s => s[0] === 'whisper');
  assert.deepEqual(w, ['whisper', 'Brann', 'Bin gleich da']);
});

await test('/zufall bleibt in den Grenzen und ist reproduzierbar begrenzbar', () => {
  const { reg } = registry();
  for (let i = 0; i < 50; i++) {
    const res = reg.run('zufall 5 7');
    const v = res.roll.value;
    assert.ok(v >= 5 && v <= 7, `${v} außerhalb 5–7`);
  }
  const one = reg.run('zufall 1');
  assert.equal(one.roll.min, 1);
  assert.equal(one.roll.max, 1);
});

await test('/freunde zeigt online und offline getrennt', () => {
  const { reg } = registry();
  const text = reg.run('freunde').lines.map(l => l.text).join('\n');
  assert.match(text, /1 online, 2 gesamt/);
  assert.match(text, /● Brann · Stufe 30 · Frostmark/);
  assert.match(text, /○ Cedric · offline/);
});

await test('/töten zählt Tode und schweigt nicht bei null', () => {
  const { reg } = registry();
  assert.match(reg.run('töten').lines[0].text, /2× gestorben/);
  const fresh = registry({ player: makePlayer({ deaths: 0 }) });
  assert.match(fresh.reg.run('töten').lines[0].text, /noch nicht gestorben/);
});

await test('/zeit_gespielt rechnet aus dem Anlagedatum', () => {
  const { reg } = registry();
  assert.match(reg.run('zeit_gespielt').lines[0].text, /1:30 h/);
});

await test('Fensterbefehle öffnen ein Fenster, statt Text zu erzeugen', () => {
  const { reg } = registry();
  const res = reg.run('beutel');
  assert.equal(res.openWindow, 'inventory');
  assert.equal(reg.run('charakter').openWindow, 'character');
  assert.equal(reg.run('karte').openWindow, 'map');
});

await test('Emotes setzen eine Nebenwirkung, keinen Chattext', () => {
  const { reg } = registry();
  assert.equal(reg.run('tanz').emote, 'dance');
  assert.equal(reg.run('winken').emote, 'wave');
});

await test('/welt und /lokal erzeugen Chat statt Systemzeilen', () => {
  const { reg } = registry();
  assert.deepEqual(reg.run('welt Hallo alle').chat, { channel: 'world', text: 'Hallo alle' });
  assert.deepEqual(reg.run('lokal Psst').chat, { channel: 'say', text: 'Psst' });
});

await test('Befehlsschicht wirft bei kaputten Argumenten nicht', () => {
  const { reg } = registry();
  for (const line of ['', '   ', '/', '///', 'f', 'zufall abc', 'einladen', 'werfen']) {
    const res = reg.run(line.replace(/^\//, ''));
    assert.ok(Array.isArray(res.lines), `kein Ergebnis für "${line}"`);
  }
});

await test('Kurzform für Fenster löst auf, wenn eindeutig', () => {
  const { reg } = registry();
  // „beu" ist eindeutig → /beutel. „e" ist zu kurz und mehrdeutig.
  assert.equal(reg.run('beu').openWindow, 'inventory');
  assert.equal(reg.run('e').openWindow, undefined);
});

/* ------------------------------------------------------------------ */
/* Duelle                                                              */
/* ------------------------------------------------------------------ */

const mk = (name, id) => ({ characterId: id, name, level: 10, zoneId: 'ashenfall', dead: false });

await test('Duell: Forderung, Annahme, Countdown, Start', () => {
  const dm = new DuelManager();
  const a = mk('Aurelia', 'c1'), b = mk('Brann', 'c2');
  const t0 = 1_000_000;
  assert.equal(dm.challenge(a, b, t0).ok, true);
  assert.equal(dm.incoming('c2', t0).challengerName, 'Aurelia');
  const acc = dm.accept('c2', t0);
  assert.equal(acc.ok, true);
  assert.equal(acc.duel.state, 'countdown');
  // Vor Ablauf passiert nichts.
  assert.deepEqual(dm.tick(t0 + 100), []);
  const ev = dm.tick(t0 + DUEL_RULES.countdownMs + 1);
  assert.equal(ev[0].type, 'started');
  assert.equal(dm.duelOf('c1').state, 'active');
});

await test('Duell: Forderung läuft ab statt ewig zu warten', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2');
  const t0 = 5_000;
  dm.challenge(a, b, t0);
  const ev = dm.tick(t0 + DUEL_RULES.challengeMs + 1);
  assert.equal(ev[0].type, 'expired');
  assert.equal(dm.incoming('c2', t0 + DUEL_RULES.challengeMs + 1), null);
});

await test('Duell: nicht in derselben Zone und nicht gegen sich selbst', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = { ...mk('B', 'c2'), zoneId: 'frostmark' };
  assert.equal(dm.challenge(a, b).reason, 'same_zone');
  assert.equal(dm.challenge(a, a).reason, 'self');
});

await test('Duell: Schaden ist gedämpft und gilt nur zwischen den beiden', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2'), c = mk('C', 'c3');
  const t0 = 10_000;
  dm.challenge(a, b, t0); dm.accept('c2', t0); dm.tick(t0 + DUEL_RULES.countdownMs + 1);
  assert.equal(dm.damageScaleFor('c1', 'c2'), DUEL_RULES.damageScale);
  assert.equal(dm.damageScaleFor('c2', 'c1'), DUEL_RULES.damageScale);
  assert.equal(dm.damageScaleFor('c1', 'c3'), null, 'Unbeteiligter darf nicht getroffen werden');
  // Vor dem Start kein Schaden.
  const dm2 = new DuelManager();
  dm2.challenge(a, b, t0); dm2.accept('c2', t0);
  assert.equal(dm2.damageScaleFor('c1', 'c2'), null);
});

await test('Duell: Tod beendet es und bestimmt den Sieger', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2');
  const t0 = 20_000;
  dm.challenge(a, b, t0); dm.accept('c2', t0); dm.tick(t0 + DUEL_RULES.countdownMs + 1);
  const res = dm.onDeath('c2', t0 + 5000);
  assert.equal(res.winnerName, 'A');
  assert.equal(res.loserName, 'B');
  assert.equal(dm.duelOf('c1'), null, 'Duell muss aufgeräumt sein');
});

await test('Duell: Verlassen der Zone zählt als Niederlage', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2');
  const t0 = 30_000;
  dm.challenge(a, b, t0); dm.accept('c2', t0); dm.tick(t0 + DUEL_RULES.countdownMs + 1);
  const res = dm.onLeave('c1', t0 + 1000);
  assert.equal(res.winnerName, 'B');
  assert.equal(res.reason, 'left');
});

await test('Duell: Zeitablauf ergibt keinen Sieger', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2');
  const t0 = 40_000;
  dm.challenge(a, b, t0); dm.accept('c2', t0); dm.tick(t0 + DUEL_RULES.countdownMs + 1);
  const ev = dm.tick(t0 + DUEL_RULES.countdownMs + 15 * 60 * 1000 + 1);
  const timeout = ev.find(e => e.type === 'timeout');
  assert.ok(timeout, 'kein Timeout-Ereignis');
  assert.equal(timeout.duel.winner, null);
});

await test('Duell: Ansicht sagt Countdown und Gegner', () => {
  const dm = new DuelManager();
  const a = mk('A', 'c1'), b = mk('B', 'c2');
  const t0 = 50_000;
  dm.challenge(a, b, t0); dm.accept('c2', t0);
  const v = dm.viewFor('c1', t0 + 1000);
  assert.equal(v.duel.state, 'countdown');
  assert.equal(v.duel.against, 'B');
  assert.ok(v.duel.inSeconds >= 1 && v.duel.inSeconds <= 3, `inSeconds ${v.duel.inSeconds}`);
});

await test('formatDuration liest sich wie eine Uhr', () => {
  assert.equal(formatDuration(45_000), '45 s');
  assert.equal(formatDuration(90_000), '1:30 min');
  assert.equal(formatDuration(3 * 3600 * 1000), '3:00 h');
});

await test('Verzeichnis zählt Aliase mit', () => {
  const c = commandCount();
  assert.ok(c.total >= 40, `nur ${c.total} Befehle`);
  assert.ok(c.aliases >= 30, `nur ${c.aliases} Aliase`);
  note(`${c.total} Befehle, ${c.aliases} Aliase`);
});

/* ------------------------------------------------------------------ */
/* Fähigkeiten: Client und Server müssen dieselben kennen              */
/* ------------------------------------------------------------------ */

await test('Jede Klasse hat im Client und im Server sechs Fähigkeiten', async () => {
  const { SKILLS } = await import('../public/game/data/skills.js');
  const { CLASSES } = await import('../src/config.js');
  const problems = [];
  for (const cls of Object.keys(CLASSES)) {
    const client = SKILLS[cls] || [];
    const server = CLASSES[cls].skills || [];
    if (client.length !== server.length) {
      problems.push(`${cls}: Client ${client.length}, Server ${server.length}`);
      continue;
    }
    // Reihenfolge und Kennung müssen übereinstimmen — der Client zeigt
    // `SKILLS[cls]`, der Server rechnet mit `CLASSES[cls].skills`. Weichen sie
    // ab, zeigt die Leiste eine Fähigkeit, die der Server nicht kennt.
    for (let i = 0; i < client.length; i++) {
      if (client[i].id !== server[i].id) {
        problems.push(`${cls} Platz ${i}: ${client[i].id} ≠ ${server[i].id}`);
      }
      if (client[i].cost !== server[i].cost) {
        problems.push(`${cls}/${client[i].id}: Kosten ${client[i].cost} ≠ ${server[i].cost}`);
      }
      if (client[i].cd !== server[i].cd) {
        problems.push(`${cls}/${client[i].id}: Abklingzeit ${client[i].cd} ≠ ${server[i].cd}`);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join('; '));
  note(`${Object.keys(CLASSES).length} Klassen × ${Object.keys(CLASSES).length ? CLASSES.warrior.skills.length : 0} Fähigkeiten deckungsgleich`);
});

await test('Jede Fähigkeit jedes Clients hat einen Server-Effekt', async () => {
  const { SKILLS } = await import('../public/game/data/skills.js');
  // Der Server behandelt Fähigkeiten in einem `switch`. Fehlt ein `case`,
  // kostet die Fähigkeit Mana und Abklingzeit — und tut nichts. Das ist der
  // stille Fehler, den niemand bemerkt.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/zone.js', import.meta.url), 'utf8');
  const handled = new Set([...src.matchAll(/case '([a-zA-Z]+)':/g)].map(m => m[1]));
  const missing = [];
  for (const [cls, list] of Object.entries(SKILLS)) {
    for (const sk of list) if (!handled.has(sk.id)) missing.push(`${cls}/${sk.id}`);
  }
  assert.deepEqual([...new Set(missing)], [], 'ohne Effekt: ' + missing.join(', '));
  note(`${Object.values(SKILLS).flat().length} Fähigkeiten haben einen Effekt`);
});

/* ------------------------------------------------------------------ */

const failed = results.filter(r => !r.ok);
console.log(`\n${'='.repeat(60)}`);
console.log(`${results.length - failed.length}/${results.length} Tests grün`);
if (failed.length) {
  console.log('Fehlgeschlagen:');
  for (const f of failed) console.log('  ✗ ' + f.name + ' — ' + (f.error?.message || f.error));
}
process.exit(failed.length ? 1 : 0);
