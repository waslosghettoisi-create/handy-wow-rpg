/**
 * ETERNIA – Befehlsschicht.
 *
 * Alles, was in World of Warcraft ein Slash-Befehl ist, läuft hier durch —
 * **serverseitig**. Der Client schickt `{t:'cmd', line:'/who'}` und bekommt
 * eine Antwort zurück; er kennt weder Befehl noch Format. Damit gilt dieselbe
 * Regel wie überall sonst: Wer den Client manipuliert, gewinnt nichts, weil
 * die Prüfung nicht dort stattfindet.
 *
 * Was hier bewusst NICHT passiert: Chat-Text zensieren. Das ist `ChatGuard`.
 * Hier geht es nur um Befehle, die Zustand lesen oder ändern.
 *
 * Rückgabe jedes Befehls:
 *   { lines: [{ channel, text }], ...nebenwirkungen }
 * Der Aufrufer (server.js) schickt `lines` als `system`-Nachrichten und führt
 * die Nebenwirkungen aus (Flüstern, Gruppe verlassen, Fenster öffnen).
 */

import { GUILD_RULES } from './guilds.js';
import { DUEL_RULES, formatDuration } from './duels.js';

/* =====================================================================
   BEFEHLSVERZEICHNIS
   Jeder Eintrag ist die einzige Wahrheit für die Anzeige (`/hilfe`) und für
   das Parsen. `args` beschreibt die Nutzung, `usage` erscheint in der Liste.
   ===================================================================== */

export const COMMANDS = [
  { cmd: 'hilfe', alias: ['help', '?', 'befehle'], args: '[Thema]', desc: 'Alle Befehle, oder Details zu einem.' },
  { cmd: 'wer', alias: ['who', 'w'], args: '[Zone|Name]', desc: 'Wer ist online — Name, Stufe, Klasse, Zone.' },
  { cmd: 'zeit', alias: ['time'], args: '', desc: 'Spielzeit, Wetter, Tagesphase.' },
  { cmd: 'flüstern', alias: ['f', 'whisper', 'tell', 'msg'], args: '<Name> <Text>', desc: 'Private Nachricht an einen Spieler.' },
  { cmd: 'antworten', alias: ['r', 'reply'], args: '<Text>', desc: 'Antwort an den letzten Flüsterer.' },
  { cmd: 'gruppe', alias: ['g', 'p', 'party'], args: '<Text>', desc: 'Nachricht an die eigene Gruppe.' },
  { cmd: 'lokal', alias: ['say', 's'], args: '<Text>', desc: 'Nur Spieler in Sichtweite hören es.' },
  { cmd: 'welt', alias: ['world', '1'], args: '<Text>', desc: 'Nachricht an alle (Standardkanal).' },
  { cmd: 'einladen', alias: ['invite', 'lad'], args: '<Name>', desc: 'Spieler in die Gruppe holen.' },
  { cmd: 'verlassen', alias: ['leave', 'verlasse'], args: '', desc: 'Gruppe verlassen.' },
  { cmd: 'werfen', alias: ['kick'], args: '<Name>', desc: 'Mitglied aus der Gruppe entfernen (nur Anführer).' },
  { cmd: 'anführer', alias: ['leader', 'lead'], args: '<Name>', desc: 'Gruppenführung abgeben.' },
  { cmd: 'freund', alias: ['friend', 'befreunden'], args: '<Name>', desc: 'Spieler zur Freundesliste hinzufügen.' },
  { cmd: 'freunde', alias: ['friends', 'who-freunde'], args: '', desc: 'Freundesliste mit Online-Status.' },
  { cmd: 'entfreunden', alias: ['unfriend'], args: '<Name>', desc: 'Spieler von der Freundesliste nehmen.' },
  { cmd: 'ignorieren', alias: ['ignore', 'ign'], args: '<Name>', desc: 'Nachrichten dieses Spielers ausblenden.' },
  { cmd: 'entignorieren', alias: ['unignore'], args: '<Name>', desc: 'Blockade aufheben.' },
  { cmd: 'duell', alias: ['duel'], args: '<Name>', desc: 'Zweikampf anbieten — wetten, dass du gewinnst.' },
  { cmd: 'annehmen', alias: ['accept'], args: '', desc: 'Offenes Duell annehmen.' },
  { cmd: 'abgelehnt', alias: ['decline', 'ablehnen'], args: '', desc: 'Offenes Duell ablehnen.' },
  { cmd: 'tanz', alias: ['dance'], args: '', desc: 'Tanzen. Wichtig.' },
  { cmd: 'winken', alias: ['wave'], args: '', desc: 'Winken.' },
  { cmd: 'verbeugen', alias: ['bow'], args: '', desc: 'Verbeugen.' },
  { cmd: 'töten', alias: ['slain', 'kill'], args: '', desc: 'Zählt deine Tode — wie in WoW.' },
  { cmd: 'zufall', alias: ['random', 'rnd'], args: '[min] [max]', desc: 'Würfeln (1–100 ohne Angabe).' },
  { cmd: 'zeit_gespielt', alias: ['played', 'spielzeit'], args: '', desc: 'Wie lange du schon spielst.' },
  { cmd: 'karte', alias: ['map', 'm'], args: '', desc: 'Weltkarte öffnen.' },
  { cmd: 'beutel', alias: ['bag', 'rucksack', 'i'], args: '', desc: 'Beutel öffnen.' },
  { cmd: 'charakter', alias: ['char', 'c'], args: '', desc: 'Charakterfenster öffnen.' },
  { cmd: 'talente', alias: ['talents', 'n'], args: '', desc: 'Talentbaum öffnen.' },
  { cmd: 'berufe', alias: ['professions', 'k'], args: '', desc: 'Berufe öffnen.' },
  { cmd: 'quests', alias: ['l', 'aufträge'], args: '', desc: 'Auftragsliste öffnen.' },
  { cmd: 'sozial', alias: ['social', 'o'], args: '', desc: 'Sozialfenster öffnen.' },
  { cmd: 'gilde', alias: ['guild', 'j'], args: '', desc: 'Gildenfenster öffnen.' },
  { cmd: 'verliese', alias: ['dungeons', 'lfw'], args: '', desc: 'Verliessuche öffnen.' },
  { cmd: 'arena', alias: ['pvp'], args: '', desc: 'Arena öffnen.' },
  { cmd: 'bank', alias: ['sparkasse'], args: '', desc: 'Bank öffnen.' },
  { cmd: 'auktion', alias: ['auction', 'ah'], args: '', desc: 'Auktionshaus öffnen.' },
  { cmd: 'post', alias: ['mail'], args: '', desc: 'Postfach öffnen.' },
  { cmd: 'erfolge', alias: ['achievements', 'y'], args: '', desc: 'Erfolge öffnen.' },
  { cmd: 'einstellungen', alias: ['settings', 'optionen'], args: '', desc: 'Einstellungen öffnen.' },
  { cmd: 'abmelden', alias: ['logout', 'camp'], args: '', desc: 'Zur Charakterauswahl zurück (mit Sicherheitsfrage).' },
  { cmd: 'fenster', alias: ['windows', 'ui'], args: '', desc: 'Liste aller Fenster mit Tastenkürzel.' },
  { cmd: 'kommandos', alias: ['keys', 'tasten'], args: '', desc: 'Tastaturbelegung.' },
];

/** Fensterbefehl → Panelname im Client. Die Namen sind die der Registry. */
const WINDOW_COMMANDS = {
  karte: 'map', beutel: 'inventory', charakter: 'character', talente: 'talents',
  berufe: 'professions', quests: 'quests', sozial: 'social', gilde: 'guild',
  verliese: 'dungeons', arena: 'arena', bank: 'bank', auktion: 'auction',
  post: 'mail', erfolge: 'achievements', einstellungen: 'settings'
};

export const SYSTEM = '[System]';
export const WHISPER = '[Flüstern]';
export const GROUP = '[Gruppe]';
export const SAY = '[Sagen]';

/* =====================================================================
   BEFEHLSREGISTRY
   ===================================================================== */

/**
 * Baut eine Registry. `ctx` liefert alles, was ein Befehl braucht — dadurch
 * ist das Modul ohne Server testbar (siehe server/tests/command-tests.js).
 *
 * ctx = {
 *   player,                      // der Ausführende
 *   onlinePlayers()              // [{name, level, cls, zone, zoneName, guild?}]
 *   findPlayer(name)             // Spieler-Objekt oder null (alle Zonen)
 *   groupOf(charId)              // {leaderId, members:Set} oder null
 *   groupMembersInfo(group)      // [{name, level, cls, zone}]
 *   whisper(toCharId, text)      // schickt und liefert {ok, reason}
 *   replyTo()                    // letzter Flüsterpartner (Name) oder null
 *   setReplyTo(name)
 *   isIgnored(charId, name)      // blockiert?
 *   ignore(charId, targetId, name)
 *   unignore(charId, name)
 *   friends(charId)              // [{name, online, level, zone}]
 *   addFriend(charId, targetId)
 *   removeFriend(charId, name)
 *   groupInvite(targetName)
 *   groupLeave()
 *   groupKick(name)
 *   groupPromote(name)
 *   duelChallenge(name)
 *   duelAccept()
 *   duelDecline()
 *   openWindow(panelId)
 *   worldClock()                 // {hour, weather, phase}
 *   logout()
 * }
 */
export function createCommandRegistry(ctx) {
  const player = ctx.player;

  const say = (text, channel = SYSTEM) => ({ channel, text });
  const out = (lines, extra = {}) => ({ lines, ...extra });

  /** Befehl + Aliase → kanonischer Name. Wird einmal gebaut. */
  const lookup = new Map();
  for (const def of COMMANDS) {
    lookup.set(def.cmd, def.cmd);
    for (const a of def.alias || []) lookup.set(a, def.cmd);
  }

  function find(name) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    return lookup.get(clean.toLowerCase()) || null;
  }

  function defOf(cmd) {
    return COMMANDS.find(d => d.cmd === cmd);
  }

  function usage(cmd) {
    const d = defOf(cmd);
    return `/${cmd}${d?.args ? ' ' + d.args : ''}`;
  }

  /* ---------------------------------------------------------------- */

  const handlers = {
    hilfe(arg) {
      if (arg) {
        const cmd = find(arg.split(/\s+/)[0]);
        if (!cmd) return out([say(`Unbekannter Befehl: /${arg}. /hilfe zeigt alle.`)]);
        const d = defOf(cmd);
        return out([
          say(`/${d.cmd}${d.args ? ' ' + d.args : ''} — ${d.desc}`),
          ...(d.alias?.length ? [say(`Kurzformen: ${d.alias.map(a => '/' + a).join(', ')}`)] : [])
        ]);
      }
      // Nach Themen gruppiert, damit die Liste lesbar bleibt.
      const groups = [
        ['Chat', ['welt', 'lokal', 'gruppe', 'flüstern', 'antworten']],
        ['Gruppe', ['einladen', 'verlassen', 'werfen', 'anführer']],
        ['Soziales', ['freund', 'freunde', 'entfreunden', 'ignorieren', 'entignorieren']],
        ['Kampf', ['duell', 'annehmen', 'abgelehnt']],
        ['Welt', ['wer', 'zeit', 'zufall', 'töten', 'zeit_gespielt']],
        ['Fenster', ['karte', 'beutel', 'charakter', 'talente', 'berufe', 'quests', 'sozial', 'gilde',
          'verliese', 'arena', 'bank', 'auktion', 'post', 'erfolge', 'einstellungen', 'fenster']],
        ['Emotes', ['tanz', 'winken', 'verbeugen']],
        ['Sonstiges', ['hilfe', 'kommandos', 'abmelden']]
      ];
      const lines = [say(`Es gibt ${COMMANDS.length} Befehle. /hilfe <Befehl> erklärt einen.`)];
      for (const [title, ids] of groups) {
        lines.push(say(`${title}: ${ids.map(id => '/' + id).join(' · ')}`));
      }
      return out(lines);
    },

    wer(arg) {
      const all = ctx.onlinePlayers();
      const needle = String(arg || '').toLowerCase().trim();
      const zone = needle ? all.filter(p => p.zoneName?.toLowerCase().includes(needle)) : all;
      const list = needle ? zone : all;
      if (!list.length) {
        return out([say(needle ? `Niemand in „${arg}".` : 'Niemand online.')]);
      }
      const lines = [say(`${list.length} Spieler online (Serverzeit ${ctx.worldClock().hour} Uhr)`)];
      for (const p of list) {
        const me = p.name === player.name ? ' (du)' : '';
        lines.push(say(`  ${p.name}${me} · Stufe ${p.level} · ${p.cls} · ${p.zoneName}`));
      }
      return out(lines);
    },

    zeit() {
      const c = ctx.worldClock();
      return out([say(`${c.hour} Uhr · ${c.weather} · ${c.phase} · ${ctx.onlinePlayers().length} Spieler online`)]);
    },

    flüstern(arg) {
      const m = /^(\S+)\s+(.+)$/.exec(String(arg || '').trim());
      if (!m) return out([say(`Nutzung: ${usage('flüstern')}`)]);
      const [, name, text] = m;
      const res = ctx.whisper(name, text);
      if (!res.ok) {
        const why = {
          player_not_found: `„${name}" ist nicht online.`,
          self: 'Du kannst dir nicht selbst flüstern.',
          ignored: 'Dieser Spieler ignoriert dich.',
          ignored_by_you: 'Du hast diesen Spieler ignoriert. /entignorieren <Name>.',
          rate_limited: 'Zu schnell. Kurz warten.'
        }[res.reason] || res.reason;
        return out([say(why)]);
      }
      ctx.setReplyTo(res.name);
      return out([say(`An ${res.name}: ${text}`, WHISPER)]);
    },

    antworten(arg) {
      const to = ctx.replyTo();
      if (!to) return out([say('Niemand hat dir geflüstert.')]);
      if (!String(arg || '').trim()) return out([say(`Nutzung: ${usage('antworten')}`)]);
      const res = ctx.whisper(to, arg);
      if (!res.ok) return out([say(`Konnte ${to} nicht erreichen (${res.reason}).`)]);
      return out([say(`An ${to}: ${arg}`, WHISPER)]);
    },

    gruppe(arg) {
      const g = ctx.groupOf(player.characterId);
      if (!g) return out([say('Du bist in keiner Gruppe.')]);
      if (!String(arg || '').trim()) return out([say(`Nutzung: ${usage('gruppe')}`)]);
      return out([], { chat: { channel: 'group', text: arg } });
    },

    lokal(arg) {
      if (!String(arg || '').trim()) return out([say(`Nutzung: ${usage('lokal')}`)]);
      return out([], { chat: { channel: 'say', text: arg } });
    },

    welt(arg) {
      if (!String(arg || '').trim()) return out([say(`Nutzung: ${usage('welt')}`)]);
      return out([], { chat: { channel: 'world', text: arg } });
    },

    einladen(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('einladen')}`)]);
      const res = ctx.groupInvite(arg.trim());
      if (!res.ok) {
        const why = {
          player_not_found: `„${arg}" ist nicht online.`,
          group_full: 'Die Gruppe ist voll (5 Spieler).',
          already_member: 'Ist schon in der Gruppe.',
          target_in_group: 'Spieler ist in einer anderen Gruppe.',
          self: 'Du bist schon in deiner eigenen Gruppe.'
        }[res.reason] || res.reason;
        return out([say(why)]);
      }
      return out([say(`${arg.trim()} ist der Gruppe beigetreten.`)]);
    },

    verlassen() {
      const g = ctx.groupOf(player.characterId);
      if (!g) return out([say('Du bist in keiner Gruppe.')]);
      ctx.groupLeave();
      return out([say('Gruppe verlassen.')]);
    },

    werfen(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('werfen')}`)]);
      const res = ctx.groupKick(arg.trim());
      const why = {
        not_leader: 'Nur der Gruppenanführer darf das.',
        not_member: 'Spieler ist nicht in deiner Gruppe.',
        self: 'Dich selbst musst du nicht werfen — /verlassen.'
      };
      if (!res.ok) return out([say(why[res.reason] || res.reason)]);
      return out([say(`${arg.trim()} wurde aus der Gruppe entfernt.`)]);
    },

    'anführer'(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('anführer')}`)]);
      const res = ctx.groupPromote(arg.trim());
      const why = {
        not_leader: 'Nur der Gruppenanführer darf das.',
        not_member: 'Spieler ist nicht in deiner Gruppe.',
        self: 'Du bist bereits Anführer.'
      };
      if (!res.ok) return out([say(why[res.reason] || res.reason)]);
      return out([say(`${arg.trim()} führt jetzt die Gruppe.`)]);
    },

    freund(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('freund')}`)]);
      const res = ctx.addFriend(arg.trim());
      const why = {
        player_not_found: `„${arg}" gibt es nicht.`,
        already: 'Steht schon auf der Liste.',
        self: 'Du bist dein bester Freund, das reicht.'
      };
      if (!res.ok) return out([say(why[res.reason] || res.reason)]);
      return out([say(`${arg.trim()} ist jetzt auf deiner Freundesliste.`)]);
    },

    freunde() {
      const list = ctx.friends();
      if (!list.length) return out([say('Freundesliste ist leer. /freund <Name>.')]);
      const lines = [say(`Freunde (${list.filter(f => f.online).length} online, ${list.length} gesamt)`)];
      for (const f of list) {
        lines.push(say(f.online
          ? `  ● ${f.name} · Stufe ${f.level} · ${f.zone}`
          : `  ○ ${f.name} · offline`));
      }
      return out(lines);
    },

    entfreunden(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('entfreunden')}`)]);
      const res = ctx.removeFriend(arg.trim());
      if (!res.ok) return out([say(`„${arg.trim()}" steht nicht auf der Liste.`)]);
      return out([say(`${arg.trim()} entfernt.`)]);
    },

    ignorieren(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('ignorieren')}`)]);
      const res = ctx.ignore(arg.trim());
      if (!res.ok) return out([say(res.reason === 'self' ? 'Das ergibt keinen Sinn.' : `„${arg.trim()}" nicht gefunden.`)]);
      return out([say(`${arg.trim()} wird ignoriert. /entignorieren <Name> hebt es auf.`)]);
    },

    entignorieren(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('entignorieren')}`)]);
      const res = ctx.unignore(arg.trim());
      if (!res.ok) return out([say(`„${arg.trim()}" stand nicht auf der Ignorierliste.`)]);
      return out([say(`${arg.trim()} ist nicht mehr ignoriert.`)]);
    },

    duell(arg) {
      if (!arg) return out([say(`Nutzung: ${usage('duell')}`)]);
      const res = ctx.duelChallenge(arg.trim());
      const why = {
        player_not_found: `„${arg.trim()}" ist nicht online.`,
        self: 'Mit dir selbst? Das endet unentschieden.',
        already: 'Du hast schon ein Duell offen.',
        in_duel: 'Du stehst bereits in einem Duell.',
        target_in_duel: 'Der Spieler kämpft gerade.',
        dead: 'Tote kämpfen nicht.',
        target_dead: 'Der Spieler ist tot.',
        pvp_zone: 'In dieser Zone wird ohnehin gekämpft.',
        same_zone: 'Du kannst nur in derselben Zone fordern.'
      };
      if (!res.ok) return out([say(why[res.reason] || res.reason)], { debug: `duell abgelehnt: ${res.reason}` });
      return out([say(`Du hast ${arg.trim()} zum Duell gefordert. ${Math.round(DUEL_RULES.countdownMs / 1000)} s Vorbereitung nach Annahme.`)],
        { debug: `duell an ${res.name ?? arg.trim()}` });
    },

    annehmen() {
      const res = ctx.duelAccept();
      const why = {
        none: 'Kein offenes Duell.',
        expired: 'Die Forderung ist abgelaufen.',
        same_zone: 'Ihr müsst in derselben Zone stehen.',
        dead: 'Tote kämpfen nicht.',
        not_ready: 'Dein Gegner ist nicht bereit.'
      };
      if (!res.ok) return out([say(why[res.reason] || res.reason)]);
      return out([say(`Duell gegen ${res.against} beginnt in ${Math.round(DUEL_RULES.countdownMs / 1000)} s.`)]);
    },

    abgelehnt() {
      const res = ctx.duelDecline();
      if (!res.ok) return out([say('Kein offenes Duell.')]);
      return out([say(`Duell gegen ${res.against} abgelehnt.`)]);
    },

    tanz() { return out([], { emote: 'dance' }); },
    winken() { return out([], { emote: 'wave' }); },
    verbeugen() { return out([], { emote: 'bow' }); },

    töten() {
      const n = player.deaths || 0;
      if (!n) return out([say('Du bist noch nicht gestorben. Beneidenswert.')]);
      return out([say(`Du bist ${n}× gestorben. /töten zählt weiter.`)]);
    },

    zufall(arg) {
      const parts = String(arg || '').trim().split(/\s+/).filter(Boolean).map(Number);
      let min = 1, max = 100;
      if (parts.length === 1 && Number.isFinite(parts[0])) max = Math.max(1, Math.floor(parts[0]));
      if (parts.length >= 2 && parts.every(Number.isFinite)) {
        min = Math.floor(Math.min(parts[0], parts[1]));
        max = Math.floor(Math.max(parts[0], parts[1]));
      }
      if (!Number.isFinite(min) || !Number.isFinite(max) || max - min > 1e6) {
        return out([say(`Nutzung: ${usage('zufall')}`)]);
      }
      const roll = min + Math.floor(Math.random() * (max - min + 1));
      return out([say(`Zufallszahl zwischen ${min} und ${max}: ${roll}`)], { roll: { min, max, value: roll } });
    },

    zeit_gespielt() {
      const ms = Math.max(0, Date.now() - (player.createdAt || Date.now()));
      return out([say(`Dieser Charakter existiert seit ${formatDuration(ms)}.`)]);
    },

    fenster() {
      const lines = [say('Fenster: Tastenkürzel in Klammern.')];
      for (const [cmd, panel] of Object.entries(WINDOW_COMMANDS)) {
        lines.push(say(`  /${cmd} → ${panel}`));
      }
      return out(lines);
    },

    kommandos() {
      return out([
        say('WASD/Pfeile laufen · Leertaste springen · Shift sprinten'),
        say('1 Angriff · 2–4 Klassenfähigkeiten · 5 Talentfähigkeit · H Heiltrank · J Manatrank'),
        say('E benutzen (Sprechen, Sammeln, Zonengrenze) · F angreifen · Tab Ziel wechseln'),
        say('M Karte · I Beutel · C Charakter · N Talente · K Berufe · L Aufträge · O Sozial · J Gilde'),
        say('Enter Chat · Esc schließen · F1 Hilfe')
      ]);
    },

    abmelden() {
      return out([say('Zur Charakterauswahl …')], { logout: true });
    }
  };

  /** Fensterbefehle sind datengetrieben — ein Handler für alle. */
  for (const [cmd, panel] of Object.entries(WINDOW_COMMANDS)) {
    handlers[cmd] = () => out([], { openWindow: panel });
  }

  return {
    /** Für Tests und Anzeige: alle Befehle in Kurzform. */
    list: () => COMMANDS,
    /** Kanonischer Name zu einem Wort (inkl. Alias). */
    resolve: find,
    /**
     * Führt eine Zeile aus (ohne führenden Schrägstrich).
     * Liefert immer ein Ergebnisobjekt, wirft nie.
     */
    run(line) {
      const raw = String(line || '').trim();
      if (!raw) return out([say('Leere Eingabe.')]);
      const m = /^(\S+)\s*([\s\S]*)$/.exec(raw);
      const word = m[1].toLowerCase();
      const rest = (m[2] || '').trim();
      const cmd = find(word);
      if (!cmd) {
        // Kurzform für Fenster: `/b` → /beutel
        const near = COMMANDS.filter(d => d.cmd.startsWith(word) || (d.alias || []).some(a => a.startsWith(word)));
        if (word.length >= 2 && near.length === 1) return handlers[near[0].cmd](rest);
        return out([say(`Unbekannter Befehl: /${word}. /hilfe zeigt alle ${COMMANDS.length}.`)]);
      }
      const fn = handlers[cmd];
      if (!fn) return out([say(`/${cmd} ist noch nicht freigeschaltet.`)]);
      try {
        return fn(rest);
      } catch (e) {
        return out([say(`Fehler in /${cmd}: ${e.message}`)]);
      }
    }
  };
}

/**
 * Rechnet die Chat-Zeile eines Clients in einen Kanal um. Der Client darf
 * `channel` frei wählen; entschieden wird hier.
 */
export function channelOf(prefix) {
  switch (String(prefix || '').toLowerCase()) {
    case 'g': case 'group': case 'party': case 'gruppe': return 'group';
    case 'say': case 'lokal': case 's': return 'say';
    default: return 'world';
  }
}

/** Nur für Doku/Tests: wie viele Befehle je Gruppe. */
export function commandCount() {
  return { total: COMMANDS.length, aliases: COMMANDS.reduce((n, d) => n + (d.alias?.length || 0), 0) };
}

export { GUILD_RULES };
