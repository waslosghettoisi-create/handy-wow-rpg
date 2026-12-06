/**
 * ETERNIA – Server-Kern, Teil 5: WebSocket-Server.
 *
 * Protokoll (JSON-Nachrichten, `t` = Typ):
 *   Client -> Server: login, create_character, select_character, move, attack, skill,
 *                     potion, equip, quest_accept, quest_complete, chat, group_invite,
 *                     group_leave, friend_add, respawn, ping
 *   Server -> Client: welcome, characters, entered_world, snapshot, state, correction,
 *                     event, chat, error
 *
 * Sicherheitsprinzip: Nach `select_character` wird jede Spielaktion über die
 * ZoneServer-Simulation geprüft. Der Client bekommt nur, was der Server entschieden hat.
 */

import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { ZoneServer, Player } from './zone.js';
import { WORLD_ZONES, START_ZONE } from './zones.data.js';
import { CLASSES, TICK_MS, xpNeeded } from './config.js';
import { inventoryView, addItem, canFit } from './inventory.js';
import { SocialHub, ChatGuard } from './social.js';
import { DuelManager, DUEL_RULES } from './duels.js';
import { createCommandRegistry, COMMANDS, SYSTEM, WHISPER, GROUP, SAY } from './commands.js';
import { DungeonManager } from './dungeons/instances.js';
import { DIFFICULTIES, DIFFICULTY_ORDER } from './dungeons/definitions.js';
import { CONTENT, CONTENT_ORDER, contentListEntry, contentOf, isRaid } from './dungeons/content.js';
import { professionView } from './professions.js';
import { vendorView, buy as vendorBuy, sellPriceOf, VENDORS } from './vendors.js';
import { GuildManager } from './guild-manager.js';
import { GUILD_RULES } from './guilds.js';
import {
  createAuction, placeBid, buyout, cancelAuction, settleAuctions, auctionsView,
  myAuctionsView, auctionView, AUCTION_RULES, AUCTION_STATUS, suggestedPrice, minBidFor
} from './economy.js';
import {
  ArenaQueue, createMatch, startMatch, finishMatch, timeoutResult, arenaView,
  matchView, leaderboard, teamRatings, teamHealthFraction, ARENA_RULES, ARENA_FORMATS,
  tierForRating, seasonRewardFor
} from './arena.js';

export function createGameServer({ store, port = 0, host = '0.0.0.0', saveIntervalMs = 5000, log = () => {}, httpServer = null, path: wsPath = null, onEvent = null }) {
  const wss = httpServer
    ? new WebSocketServer(wsPath ? { server: httpServer, path: wsPath } : { server: httpServer })
    : new WebSocketServer({ port, host });
  /**
   * Zonen je Kennung. Bis hierher gab es genau eine, obwohl die Clientdaten
   * vier begehbare Zonen kennen und die Karte Übergänge zeichnet — man konnte
   * sie nur nicht benutzen.
   *
   * Jede Zone hat **eigene** Gegner, Spawns und einen eigenen Tick. Spieler
   * werden beim Reisen in die neue Zone umgehängt; wer nicht reist, merkt
   * nichts davon.
   */
  const zones = new Map();
  const zoneDeps = {
    broadcast: event => broadcast(event),
    send: (player, event) => sendToPlayer(player, event),
    persist: player => persistPlayer(player),
    // Gruppenloot: liefert die Character-IDs der Gruppe des Spielers (inkl. selbst)
    groupMemberIds: charId => {
      const g = social.getGroupOf(charId);
      return g ? [...g.members] : [charId];
    }
  };
  const zone = new ZoneServer({ ...zoneDeps, zoneId: START_ZONE });
  zones.set(zone.zoneId, zone);

  /** Zone eines Spielers (fällt auf die Startzone zurück). */
  function zoneFor(player) {
    if (!player) return zone;
    return zones.get(player.zoneId) || zone;
  }

  /** Zone sicherstellen — beim ersten Betreten wird sie gebaut. */
  function ensureZone(zoneId) {
    if (zones.has(zoneId)) return zones.get(zoneId);
    const def = WORLD_ZONES.find(z => z.id === zoneId);
    if (!def) return null;
    const fresh = new ZoneServer({ ...zoneDeps, zoneId });
    fresh.guilds = guildsRef;
    fresh.instances = dungeonsRef;
    fresh.duels = duels;
    zones.set(zoneId, fresh);
    log('zone_built', zoneId);
    return fresh;
  }
  // Verweise für `ensureZone` (die Objekte entstehen weiter unten).
  let guildsRef = null;
  let dungeonsRef = null;
  const social = new SocialHub();
  const chatGuard = new ChatGuard();
  const dungeons = new DungeonManager({ world: zone, store, log });
  const guilds = new GuildManager({ store, log });
  zone.guilds = guilds;
  guildsRef = guilds;
  const arenaQueue = new ArenaQueue({ log });
  const arenaMatches = new Map();      // matchId -> match
  const playerMatches = new Map();     // charId -> matchId
  let auctions = [];                   // aktive und beendete Auktionen im Speicher
  const arenaTimers = new Set();       // laufende Arena-Zeitgeber (werden beim Schließen geräumt)
  // Die Zone bekommt den Manager (Map + Tick + Suche), damit canTarget() und
  // die Instanz-Simulation an einer Stelle liegen.
  zone.instances = dungeons;
  dungeonsRef = dungeons;
  const sessions = new Map();   // playerId -> { ws, player, accountId }
  const sockets = new Set();
  /** Startzeit des Servers — Grundlage der Spieluhr (24 Spielminuten = 1 Tag). */
  const serverBootAt = Date.now();

  /* ---------- Duelle (Zyklus 11) ----------
     Zeit läuft über `duels.tick(now)` im Spieltakt. `now` ist injizierbar,
     damit die Tests nicht drei Sekunden warten müssen. */
  const duels = new DuelManager();
  // Bestehende und künftige Zonen bekommen den Manager. `zone` steht zu
  // diesem Zeitpunkt, weitere Zonen entstehen erst über `ensureZone` — dort
  // wird der Verweis ebenfalls gesetzt.
  for (const z of zones.values()) z.duels = duels;
  zone.duels = duels;
  /** charId → Name des letzten Flüsterpartners (für /antworten). */
  const replyTo = new Map();
  /** charId → Set<name> ignorierter Spieler (klein geschrieben). */
  const ignored = new Map();

  // Gruppen-Änderungen an alle Mitglieder melden (Server-Sicht, nicht Client-Sicht)
  social.bindDungeons(dungeons, group => {
    for (const s of sessions.values()) {
      if (s.player && group.members.has(s.player.characterId)) {
        send(s.ws, {
          t: 'group_update',
          members: [...group.members].map(cid => characterName(cid)),
          leader: characterName(group.leaderId),
          isLeader: s.player.characterId === group.leaderId
        });
      }
    }
  });

  let seq = 0;
  function send(ws, msg) {
    if (ws.readyState !== 1) return;
    if (onEvent && msg && !['state', 'self'].includes(msg.t)) { try { onEvent(msg); } catch { /* egal */ } }
    try { ws.send(JSON.stringify(msg)); } catch (e) { log('send_failed', e.message); }
  }
  function sendToPlayer(player, msg) {
    for (const s of sessions.values()) {
      if (s.player && s.player.id === player.id) return send(s.ws, msg);
    }
  }
  function broadcast(msg) {
    if (onEvent && msg && !['state', 'self'].includes(msg.t)) { try { onEvent(msg); } catch { /* egal */ } }
    for (const s of sessions.values()) if (s.player && s.ws.readyState === 1) {
      try { s.ws.send(JSON.stringify(msg)); } catch (e) { log('broadcast_failed', e.message); }
    }
  }
  function persistPlayer(player) {
    try {
      store.saveCharacter({
        id: player.characterId, level: player.level, xp: player.xp, hp: player.hp, mp: player.mp,
        gold: player.gold, kills: player.kills, x: player.x, z: player.z,
        quests: player.quests, potions: player.potions,
        inv: player.inv, mailbox: player.mailbox, lootRegister: player.lootRegister,
        // Die alten Felder getrennt mitgeben: `saveCharacter` schreibt sie als
        // `equip_json`/`inventory` und `loadCharacter` liest sie von dort.
        equip: player.inv?.equipment || {},
        inventory: (player.inv?.bag || []).filter(Boolean),
        talents: player.talents, sockets: player.sockets, professions: player.professions,
        reputation: player.reputation, collectibles: player.collectibles, guildId: player.guildId,
        arenaRating: player.arenaRating, arenaWins: player.arenaWins, arenaLosses: player.arenaLosses,
        arenaStreak: player.arenaStreak, arenaBest: player.arenaBest, arenaMatches: player.arenaMatches,
        bank: player.bank, achievements: player.achievements, titles: player.titles,
        zoneId: player.zoneId,
        deaths: player.deaths, duelsWon: player.duelsWon, duelsLost: player.duelsLost
      });
      player.settleDirty = false;
    } catch (e) { log('persist_failed', e.message); }
  }

  // Auktionen aus der Datenbank zurückholen (nach Neustart)
  try { auctions = store.listAuctions({ includeEnded: true }); }
  catch (e) { log('auction_restore_failed', e.message); }

  // Gilden aus der Datenbank zurückholen (nach Neustart)
  let restoredGuilds = 0;
  try { restoredGuilds = guilds.restoreAll().restored; }
  catch (e) { log('guild_restore_failed', e.message); }

  /* ---------- Tick-Loop (autoritative Simulation) ---------- */
  let last = Date.now();
  const tickTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    if (dt <= 0) return;
    for (const z of zones.values()) z.step(dt, now);

    /* Duelle im Takt: Countdown starten, Forderungen ablaufen lassen.
       Die Meldungen gehen an beide Beteiligten — auch wenn sie inzwischen
       die Zone gewechselt haben (dann bricht das Duell ab, §onLeave). */
    for (const ev of duels.tick(now)) {
      if (ev.type === 'started') announceDuel(ev.duel, 'läuft');
      else if (ev.type === 'timeout') {
        for (const cid of [ev.duel.a, ev.duel.b]) {
          const p = findOnlineByCharId(cid);
          if (p) sendToPlayer(p, {
            t: 'duel_end', winner: null, loser: null, reason: 'timeout',
            text: 'Zeit abgelaufen — kein Sieger.'
          });
        }
      } else if (ev.type === 'expired') {
        const p = findOnlineByCharId(ev.challenge.challenger);
        if (p) sendToPlayer(p, {
          t: 'system', channel: SYSTEM,
          text: `Deine Duellforderung an ${ev.challenge.targetName} ist abgelaufen.`
        });
      }
    }
    // Periodischer Zustands-Broadcast (Positionen, HP, Gegner)
    // Zustand wird getrennt je Umgebung verschickt: Hauptwelt sieht nur Hauptwelt,
    // eine Instanz sieht nur ihre eigenen Spieler/Gegner. Sonst wären Instanzspieler
    // für die Hauptwelt sichtbar (und umgekehrt) — Sichtbarkeitsleck, nicht nur Optik.
    // Zustand wird **je Zone** gebaut: Wer in Frostmark steht, sieht nicht die
    // Wölfe von Ashenfall. Ein gemeinsamer Zustand hätte erledigte Gegner aus
    // der Ferne gezeigt und die Positionen fremder Zonen überlagert.
    const mainStateFor = (z) => ({
      t: 'state',
      time: now,
      zone: z.zoneId,
      players: [...z.players.values()].filter(p => !p.instanceId).map(p => z.publicView(p)),
      enemies: [...z.enemies.values()].filter(e => !e.dead && !e.instanceId).map(e => z.enemyView(e))
    });
    const stateCache = new Map();
    const mainStateOf = (z) => {
      if (!stateCache.has(z.zoneId)) stateCache.set(z.zoneId, mainStateFor(z));
      return stateCache.get(z.zoneId);
    };
    for (const s of sessions.values()) {
      if (!s.player) continue;
      if (!s.player.instanceId) { send(s.ws, mainStateOf(zoneFor(s.player))); continue; }
      const inst = dungeons.get(s.player.instanceId);
      if (!inst) { send(s.ws, mainStateOf(zoneFor(s.player))); continue; }
      send(s.ws, {
        t: 'state',
        time: now,
        instanceId: inst.id,
        players: [...inst.members.keys()]
          .map(cid => zone.findPlayerByCharacterId(cid))
          .filter(p => p && !p.dead)
          .map(p => zone.publicView(p)),
        enemies: [...zone.enemies.values()]
          .filter(e => !e.dead && e.instanceId === inst.id).map(e => zone.enemyView(e))
      });
    }
    // Eigene Werte nur bei Änderung
    for (const s of sessions.values()) {
      if (!s.player) continue;
      send(s.ws, {
        t: 'self',
        hp: Math.round(s.player.hp), mp: Math.round(s.player.mp),
        maxHp: s.player.maxHp, maxMp: s.player.stats.mp,
        xp: s.player.xp, xpNext: xpNeeded(s.player.level),
        level: s.player.level, gold: s.player.gold, potions: s.player.potions,
        cooldowns: s.player.cooldowns, buff: s.player.buff, inCombat: s.player.inCombat,
        dead: s.player.dead,
        // Für die Inventar-Anzeige: Klassen-ID (Vorschau) und Postfach-Füllstand
        cls: s.player.cls, mailboxCount: s.player.mailbox.length,
        instanceId: s.player.instanceId || null
      });
    }
  }, TICK_MS);

  /* ---------- Spielstand sichern ---------- */
  const saveTimer = setInterval(() => {
    for (const s of sessions.values()) if (s.player && s.player.settleDirty) persistPlayer(s.player);
    if (dungeons.instances.size) dungeons.persistAll();
  }, saveIntervalMs);

  // Nach Serverstart: laufende Instanzen wiederherstellen (Fortschritt überlebt Neustart)
  let restoredInstances = 0;
  try { restoredInstances = dungeons.restoreAll().restored; }
  catch (e) { log('dungeon_restore_failed', e.message); }

  /* ---------- Verbindung ---------- */
  wss.on('connection', (ws, req) => {
    sockets.add(ws);
    ws.meta = { account: null, sessionToken: null, player: null, ip: req.socket.remoteAddress };
    log('connect', req.socket.remoteAddress);

    ws.on('message', raw => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { t: 'error', reason: 'bad_json' }); }
      try { handle(ws, msg); } catch (e) { log('handler_error', e.stack || e.message); send(ws, { t: 'error', reason: 'internal' }); }
    });

    ws.on('close', () => { cleanupSocket(ws); sockets.delete(ws); });
    ws.on('error', e => log('ws_error', e.message));
  });

  function cleanupSocket(ws) {
    const s = ws.meta && ws.meta.player ? sessions.get(ws.meta.player.id) : null;
    if (s && s.player) {
      const player = s.player;
      persistPlayer(player);
      // Gruppe verlassen, bevor der Spieler die Zone verlässt
      // Dungeon: Mitglied bleibt in der Instanz (Fortschritt), wird nur offline markiert.
      // Ein endgültiger Ausstieg erfolgt bewusst über dungeon_leave/group_leave.
      const inst = dungeons.instanceOfCharacter(player.characterId);
      if (inst) {
        const member = inst.members.get(player.characterId);
        if (member) member.online = false;
        dungeons.persist(inst);
      }
      const group = social.getGroupOf(player.characterId);
      if (group) notifyGroup(group, { t: 'group_update', members: [...group.members] });
      zone.removePlayer(player);
      sessions.delete(player.id);
      log('player_left', player.name);
    }
    // Session wird NICHT widerrufen: Reconnect soll möglich sein.
  }

  /* ---------- Arena-Hilfen ---------- */

  /** Bestenliste; ohne Datenbank leere Liste (kein Absturz im Testbetrieb). */
  function safeLeaderboard() {
    try { return leaderboard(store.arenaLeaderboard(50)); }
    catch { return []; }
  }

  /** Zeitgeber registrieren, damit close() ihn räumen kann (kein offener Handle). */
  function track(fn, ms) {
    const t = setTimeout(() => { arenaTimers.delete(t); fn(); }, ms);
    arenaTimers.add(t);
    return t;
  }

  /** Match starten: Spieler beider Teams verbinden und Zustand setzen. */
  function startArenaMatch(pair) {
    const res = createMatch({ format: pair.format, teamA: pair.teamA, teamB: pair.teamB });
    if (!res.ok) { log('arena_match_failed', res.reason); return null; }
    const match = res.match;
    arenaMatches.set(match.id, match);
    for (const side of ['A', 'B']) {
      for (const member of match[side === 'A' ? 'teamA' : 'teamB']) {
        playerMatches.set(member.charId, match.id);
        const pl = findOnlineByCharId(member.charId);
        if (!pl) continue;
        // Kämpfer werden in eine eigene Arena-Kopie versetzt (Hauptwelt unberührt)
        pl.instanceId = null;
        pl.hp = pl.maxHp;
        pl.mp = pl.stats.mp;
        pl.inArena = true;
        sendToPlayer(pl, { t: 'arena_start', match: matchView(match), side, preparationSeconds: ARENA_RULES.preparationSeconds });
      }
    }
    // Vorbereitung endet nach 10 s, dann läuft die Rundenzeit
    track(() => {
      if (match.state !== 'preparation') return;
      startMatch(match);
      for (const cid of playerMatches.keys()) {
        const pl = findOnlineByCharId(cid);
        if (pl && playerMatches.get(cid) === match.id) sendToPlayer(pl, { t: 'arena_running', match: matchView(match) });
      }
    }, ARENA_RULES.preparationSeconds * 1000);
    // Zeitablauf
    track(() => {
      if (match.state === 'finished') return;
      const hpA = teamHealthFraction(match.teamA.map(m => findOnlineByCharId(m.charId)).filter(Boolean));
      const hpB = teamHealthFraction(match.teamB.map(m => findOnlineByCharId(m.charId)).filter(Boolean));
      concludeArenaMatch(match, timeoutResult(match, hpA, hpB));
    }, (ARENA_RULES.preparationSeconds + ARENA_RULES.matchDurationSeconds) * 1000);
    return match;
  }

  /** Match beenden: Wertung anwenden, Charaktere speichern, Ergebnis melden. */
  function concludeArenaMatch(match, result) {
    const res = finishMatch(match, result);
    if (!res.ok) return;
    const update = (change, side) => {
      const pl = findOnlineByCharId(change.charId);
      const won = match.winner === side;
      const draw = match.winner === 'draw';
      if (pl) {
        pl.arenaRating = change.after;
        pl.arenaMatches = (pl.arenaMatches || 0) + 1;
        pl.arenaBest = Math.max(pl.arenaBest || 0, change.after);
        if (draw) pl.arenaStreak = 0;
        else if (won) { pl.arenaWins++; pl.arenaStreak = (pl.arenaStreak || 0) + 1; }
        else { pl.arenaLosses++; pl.arenaStreak = 0; }
        pl.inArena = false;
        pl.settleDirty = true;
        persistPlayer(pl);
        sendToPlayer(pl, {
          t: 'arena_result', match: matchView(match),
          rating: change.after, delta: change.delta,
          tier: change.tierName, won, draw
        });
      }
      playerMatches.delete(change.charId);
    };
    for (const c of match.ratingChanges.A) update(c, 'A');
    for (const c of match.ratingChanges.B) update(c, 'B');
    track(() => arenaMatches.delete(match.id), 60000);
  }

  /** Zeitgeber für Auktionen: Abgelaufenes abwickeln und persistieren. */
  const auctionTimer = setInterval(() => {
    try {
      const now = Date.now();
      const { sold, expired } = settleAuctions(auctions, now);
      for (const s of sold) {
        store.saveAuction(s.auction);
        const seller = findOnlineByCharId(s.auction.sellerId);
        if (seller) {
          seller.gold += s.sellerReceives;
          seller.settleDirty = true;
          sendToPlayer(seller, {
            t: 'auction_sold', item: s.auction.item?.name, price: s.auction.finalPrice,
            cut: s.auction.cut, received: s.sellerReceives
          });
          sendToPlayer(seller, { t: 'self', gold: seller.gold });
        } else {
          store.pushMailbox(s.auction.sellerId, { kind: 'gold', amount: s.sellerReceives, text: `Auktionserlös: ${s.auction.item?.name}` });
        }
      }
      for (const e of expired) {
        store.saveAuction(e.auction);
        store.pushMailbox(e.auction.sellerId, { kind: 'item', item: e.item });
      }
    } catch (err) { log('auction_settle_failed', err.message); }
  }, 30000);

  /** Character-IDs aller aktuell verbundenen Spieler (für Online-Punkte in Gildenlisten). */
  function onlineCharIds() {
    const set = new Set();
    for (const s of sessions.values()) if (s.player) set.add(s.player.characterId);
    return set;
  }

  function findOnlineByName(name) {
    const clean = String(name || '').toLowerCase();
    for (const s of sessions.values()) if (s.player && s.player.name.toLowerCase() === clean) return s.player;
    return null;
  }

  function findOnlineByCharId(charId) {
    for (const s of sessions.values()) if (s.player && s.player.characterId === charId) return s.player;
    return null;
  }

  /** Nachricht an alle verbundenen Mitglieder einer Gilde. */
  function notifyGuild(guild, msg) {
    for (const m of guild.members) {
      const pl = findOnlineByCharId(m.charId);
      if (pl) sendToPlayer(pl, msg);
    }
  }

  function notifyGroup(group, msg) {
    for (const s of sessions.values()) {
      if (s.player && group.members.has(s.player.characterId)) send(s.ws, msg);
    }
  }

  /* ---------- Handler ---------- */
  function handle(ws, msg) {
    const meta = ws.meta;
    switch (msg.t) {
      case 'ping': return send(ws, { t: 'pong', time: Date.now() });

      case 'register': {
        const acc = store.createAccount(msg.username, msg.password);
        const sess = store.createSession(acc.id);
        meta.account = acc;
        meta.sessionToken = sess.token;
        return send(ws, { t: 'welcome', token: sess.token, account: { id: acc.id, username: acc.username } });
      }

      case 'login': {
        const acc = store.authenticate(msg.username, msg.password);
        if (!acc) return send(ws, { t: 'error', reason: 'bad_credentials' });
        const sess = store.createSession(acc.id);
        meta.account = acc;
        meta.sessionToken = sess.token;
        send(ws, { t: 'welcome', token: sess.token, account: { id: acc.id, username: acc.username } });
        return send(ws, { t: 'characters', characters: store.listCharacters(acc.id) });
      }

      case 'resume': {
        const acc = store.resolveSession(msg.token);
        if (!acc) return send(ws, { t: 'error', reason: 'session_expired' });
        meta.account = acc;
        meta.sessionToken = msg.token;
        send(ws, { t: 'welcome', token: msg.token, account: { id: acc.id, username: acc.username } });
        return send(ws, { t: 'characters', characters: store.listCharacters(acc.id) });
      }

      case 'create_character': {
        if (!meta.account) return send(ws, { t: 'error', reason: 'not_authenticated' });
        if (!CLASSES[msg.cls]) return send(ws, { t: 'error', reason: 'bad_class' });
        try {
          store.createCharacter(meta.account.id, { name: msg.name, cls: msg.cls });
        } catch (e) {
          return send(ws, { t: 'error', reason: e.message });
        }
        return send(ws, { t: 'characters', characters: store.listCharacters(meta.account.id) });
      }

      case 'select_character': {
        if (!meta.account) return send(ws, { t: 'error', reason: 'not_authenticated' });
        if (meta.player) return send(ws, { t: 'error', reason: 'already_in_world' });
        const char = store.loadCharacter(meta.account.id, msg.characterId);
        if (!char) return send(ws, { t: 'error', reason: 'character_not_found' });
        if (!CLASSES[char.cls]) return send(ws, { t: 'error', reason: 'bad_class' });

        // Startquests, falls ein frischer Charakter eingeloggt wird
        const quests = Object.keys(char.quests).length ? char.quests : {
          q1: { stage: 'available', count: 0 },
          q2: { stage: 'hidden', count: 0 },
          q3: { stage: 'hidden', count: 0 }
        };

        const player = new Player({
          accountId: meta.account.id, characterId: char.id, name: char.name, cls: char.cls,
          level: char.level, xp: char.xp, hp: char.hp, mp: char.mp, gold: char.gold, kills: char.kills,
          equip: char.equip, inventory: char.inventory, potions: char.potions, quests,
          inv: (char.invJson && char.invJson.equipment) ? char.invJson : null,
          mailbox: char.mailbox, lootRegister: char.lootRegister,
          talents: char.talents, sockets: char.sockets, professions: char.professions,
          reputation: char.reputation, collectibles: char.collectibles,
          guildId: char.guildId, arenaRating: char.arenaRating,
          arenaWins: char.arenaWins, arenaLosses: char.arenaLosses,
          arenaStreak: char.arenaStreak, arenaBest: char.arenaBest, arenaMatches: char.arenaMatches,
          achievements: char.achievements, collectibles: char.collectibles,
          titles: char.titles, bank: char.bank,
          x: char.x, z: char.z,
          zoneId: char.zoneId || START_ZONE,
          deaths: char.deaths ?? 0,
          duelsWon: char.duelsWon ?? 0,
          duelsLost: char.duelsLost ?? 0,
          createdAt: char.createdAt || null
        });
        meta.player = player;
        sessions.set(player.id, { ws, player, accountId: meta.account.id });
        zoneFor(player).addPlayer(player);

        // Offenes Postfach zustellen (Auktionserlöse, Überbote, nicht zustellbare Items)
        const mails = store.claimMailbox(char.id) || [];
        let mailsDelivered = 0;
        for (const entry of mails) {
          if (entry.kind === 'gold' && entry.amount) {
            player.gold += entry.amount;
            mailsDelivered++;
          } else if (entry.kind === 'item' && entry.item) {
            const added = addItem(player.inv, entry.item);
            if (!added.ok) player.mailbox.push(entry.item);
            mailsDelivered++;
          }
        }
        if (mailsDelivered) player.settleDirty = true;

        // Offene Dungeon-Belohnungen auszahlen (Charakter war beim Abschluss offline)
        const pending = store.pendingDungeonRewards(char.id);
        for (const r of pending) {
          zone.gainXp(player, r.xp);
          player.gold += r.gold;
          store.clearPendingDungeonReward(r.id);
        }
        if (pending.length) player.settleDirty = true;

        // Reconnect in eine laufende Instanz (Fortschritt bleibt erhalten)
        let instanceView = null;
        const rejoin = dungeons.rejoin(player.characterId);
        if (rejoin.ok) instanceView = rejoin.instance.view();

        return send(ws, {
          t: 'entered_world', zone: zoneFor(player).zoneId, you: zoneFor(player).selfView(player),
          // Übergänge gehören ins Startpaket: ohne sie kennt der Client keine
          // Grenze, an der er eine Reise anbieten kann.
          name: zoneFor(player).zoneDef?.name || zoneFor(player).zoneId,
          x: player.x, z: player.z,
          links: zoneFor(player).linksFor(player),
          pendingRewards: pending.length,
          instance: instanceView
        });
      }

      /* --- Spielaktionen --- */
      case 'move': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).movePlayer(p, Number(msg.x), Number(msg.z), msg.dt || TICK_MS);
        if (!res.ok) send(ws, { t: 'correction', x: res.x, z: res.z });
        return;
      }

      /**
       * Reise in eine Nachbarzone.
       *
       * Der Client schickt nur das Ziel (und optional den Übergang, an dem er
       * steht). Ob die Reise stattfindet, entscheidet der Server:
       *   1. Zielzone muss existieren,
       *   2. es muss einen Übergang von hier nach dort geben,
       *   3. die Empfehlungsstufe darf höchstens 2 Stufen über dem Spieler liegen.
       * Der Spieler wird danach **an den Übergang** der Zielzone gesetzt,
       * damit man dort ankommt, wo man die Grenze übertreten hat.
       */
      case 'travel': {
        const p = requirePlayer(ws); if (!p) return;
        if (p.instanceId) return send(ws, reject('travel', { reason: 'in_instance' }));
        if (p.dead) return send(ws, reject('travel', { reason: 'dead' }));

        const from = zoneFor(p);
        const targetId = String(msg.zone || '');
        const target = ensureZone(targetId);
        if (!target) return send(ws, reject('travel', { reason: 'unknown_zone' }));
        if (targetId === from.zoneId) return send(ws, reject('travel', { reason: 'already_there' }));

        const link = from.linksFor(p).find(l => l.to === targetId);
        if (!link) return send(ws, reject('travel', { reason: 'no_route', from: from.zoneId }));
        if (link.blocked) {
          return send(ws, reject('travel', {
            reason: 'level_too_low', zone: targetId, required: Math.max(1, link.level - 2)
          }));
        }

        // Ein laufendes Duell endet mit dem Zonenwechsel: Der Gegner wäre
        // plötzlich allein. Statt stillschweigend abzubrechen, gewinnt er.
        if (duels.duelOf(p.characterId)) {
          const res = duels.onLeave(p.characterId);
          if (res) {
            from.emitDuelEnd(res);
            sendToPlayer(p, {
              t: 'duel_end', winner: res.winnerName, loser: res.loserName,
              reason: 'left', text: 'Du hast die Zone verlassen — Duell verloren.'
            });
            if (res.loser === p.characterId) p.duelsLost = (p.duelsLost || 0) + 1;
            else p.duelsWon = (p.duelsWon || 0) + 1;
          }
        }

        // Umhängen: alte Zone verlassen, neue betreten, an den Rückweg stellen.
        from.removePlayer(p);
        p.zoneId = targetId;
        const back = target.zoneDef?.links.find(l => l.to === from.zoneId);
        const spawn = back ? { x: back.x, z: back.z } : target.startPoint;
        // Etwas von der Grenze weg, sonst löst die nächste Bewegung sofort
        // wieder eine Reise aus.
        p.x = spawn.x + (spawn.x >= 0 ? -2 : 2);
        p.z = spawn.z;
        p.settleDirty = true;
        target.addPlayer(p);

        send(ws, {
          t: 'zone_changed',
          zone: targetId,
          name: target.zoneDef?.name || targetId,
          x: p.x, z: p.z,
          links: target.linksFor(p),
          you: target.selfView(p)
        });
        log('travel', `${from.zoneId} → ${targetId}`);
        return;
      }

      case 'attack': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).basicAttack(p);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'attack', reason: res.reason });
        return;
      }

      case 'skill': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).useSkill(p, Number(msg.slot));
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'skill', reason: res.reason, slot: msg.slot });
        return;
      }

      case 'potion': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).usePotion(p, msg.kind);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'potion', reason: res.reason });
        return;
      }

      /* --- Inventar (alles serverseitig validiert) --- */
      case 'inv_equip':
      case 'equip': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invEquip(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_equip', res));
        return;
      }

      case 'inv_unequip': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invUnequip(p, String(msg.slot));
        if (!res.ok) send(ws, reject('inv_unequip', res));
        return;
      }

      case 'inv_move': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invMove(p, Number(msg.from), Number(msg.to));
        if (!res.ok) send(ws, reject('inv_move', res));
        return;
      }

      case 'inv_split': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invSplit(p, Number(msg.index), Number(msg.count));
        if (!res.ok) send(ws, reject('inv_split', res));
        return;
      }

      case 'inv_drop': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invDrop(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_drop', res));
        return;
      }

      /* --- Händler --- */
      case 'vendor_view': {
        const p = requirePlayer(ws); if (!p) return;
        const view = vendorView(p, String(msg.vendorId || ''));
        if (!view) return send(ws, reject('vendor_view', { reason: 'unknown_vendor' }));
        return send(ws, { t: 'vendor', vendor: view });
      }

      case 'vendor_buy': {
        const p = requirePlayer(ws); if (!p) return;
        const res = vendorBuy(
          p,
          {
            vendorId: String(msg.vendorId || ''),
            wareId: String(msg.wareId || msg.itemId || ''),
            amount: Number(msg.amount || 1)
          },
          { addToInventory: (item) => addItem(p.inv, item) }
        );
        if (!res.ok) return send(ws, reject('vendor_buy', res));
        p.settleDirty = true;
        // Antwort enthält den neuen Stand: Gold, Inventar und das Sortiment
        // (damit „kaufbar" im Fenster sofort stimmt).
        return send(ws, {
          t: 'vendor_bought',
          vendorId: res.vendor,
          item: res.item,
          count: res.count,
          price: res.price,
          total: res.total,
          gold: res.gold,
          vendor: vendorView(p, res.vendor),
          inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }),
          you: zoneFor(p).selfView(p)
        });
      }

      case 'vendor_sell': {
        const p = requirePlayer(ws); if (!p) return;
        // Verkaufen läuft über dieselbe Regel wie überall (`zone.invSell`);
        // hier wird nur zusätzlich der neue Stand zurückgeschickt.
        const res = zoneFor(p).invSell(p, Number(msg.index));
        if (!res.ok) return send(ws, reject('vendor_sell', res));
        return send(ws, {
          t: 'vendor_sold',
          gold: p.gold,
          amount: res.amount,
          vendorId: String(msg.vendorId || ''),
          inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }),
          you: zoneFor(p).selfView(p)
        });
      }

      case 'inv_sell': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invSell(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_sell', res));
        return;
      }

      case 'inv_sell_equipped': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invSellEquipped(p, String(msg.slot));
        if (!res.ok) send(ws, reject('inv_sell_equipped', res));
        return;
      }

      case 'inv_sort': {
        const p = requirePlayer(ws); if (!p) return;
        zoneFor(p).invSort(p);
        return;
      }

      case 'inv_filter': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invFilter(p, String(msg.filter));
        if (!res.ok) send(ws, reject('inv_filter', res));
        return;
      }

      case 'inv_use': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invConsume(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_use', res));
        return;
      }

      case 'inv_repair': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).invRepair(p);
        if (!res.ok) send(ws, reject('inv_repair', res));
        return;
      }

      case 'inv_refresh': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'mailbox_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'mailbox', mailbox: zoneFor(p).mailboxView(p), mailboxCount: p.mailbox.length });
      }

      case 'mailbox_claim': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).claimMailboxItem(p, String(msg.itemId));
        if (!res.ok) send(ws, reject('mailbox_claim', res));
        return;
      }

      case 'mailbox_claim_all': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).claimMailboxAll(p);
        send(ws, { t: 'mailbox_claimed', count: res.claimed.length, mailboxCount: res.mailboxCount,
                   mailbox: zoneFor(p).mailboxView(p) });
        return;
      }

      case 'quest_accept': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).acceptQuest(p, msg.quest);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'quest_accept', reason: res.reason });
        return;
      }

      case 'quest_complete': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).completeQuest(p, msg.quest);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'quest_complete', reason: res.reason, count: res.count, goal: res.goal });
        return;
      }

      case 'respawn': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).respawnPlayer(p);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'respawn', reason: res.reason });
        return;
      }

      /* ================= BEFEHLE (Zyklus 11) =================
         Der Client schickt nur die Zeile; alles andere entscheidet der Server.
         Damit ist `/who` genauso autoritativ wie ein Angriff: Es gibt keinen
         Weg, sich Spielerlisten zu erschleichen, die es nicht gibt. */
      case 'cmd': {
        const p = requirePlayer(ws); if (!p) return;
        // Ein doppelter Schrägstrich („//hilfe") ist ein Tippfehler, kein
        // Befehl — normalisieren, bevor die Registry ihn ablehnt.
        const raw = String(msg.line || '');
        // `run()` erwartet die Zeile **ohne** führenden Schrägstrich.
        const line = raw.replace(/^\/+/, '').trim();
        if (raw.length > 400) return send(ws, { t: 'system', text: 'Befehl zu lang.' });
        const reg = createCommandRegistry(commandContext(p));
        let res;
        try { res = reg.run(line); }
        catch (e) {
          // Ein Fehler in der Registry darf nicht wie „keine Antwort" aussehen.
          send(ws, { t: 'system', channel: SYSTEM, text: `Befehlsfehler: ${e.message}` });
          log('cmd_error', e.stack || e.message);
          return;
        }
        if (res.debug) send(ws, { t: 'system', channel: SYSTEM, text: `[dbg] ${res.debug}` });
        for (const l of res.lines || []) {
          send(ws, { t: 'system', channel: l.channel || SYSTEM, text: l.text });
        }
        // Nebenwirkungen: Chat, Fenster, Emote, Abmelden
        if (res.chat) sendChatMessage(p, res.chat.channel, res.chat.text);
        if (res.openWindow) send(ws, { t: 'open_window', panel: res.openWindow });
        if (res.emote) {
          const text = { dance: 'tanzt.', wave: 'winkt.', bow: 'verbeugt sich.' }[res.emote] || 'gestikuliert.';
          const view = zoneFor(p).publicView(p);
          zoneFor(p).emit({ t: 'emote', id: p.id, name: p.name, kind: res.emote, x: view.x, z: view.z });
          send(ws, { t: 'system', channel: SYSTEM, text: `Du ${text}` });
        }
        if (res.logout) {
          ws.meta.wantLogout = true;
          send(ws, { t: 'logout_prompt', reason: 'command' });
        }
        return;
      }

      /* ================= FLÜSTERN =================
         Eigener Nachrichtentyp statt `chat` mit Kanal: Flüstern hat ein Ziel
         und geht an **einen** Empfänger. Über `chat` wäre es an alle gegangen. */
      case 'whisper': {
        const p = requirePlayer(ws); if (!p) return;
        const res = whisperTo(p, String(msg.name || ''), String(msg.text || ''));
        if (!res.ok) {
          const why = {
            player_not_found: 'Spieler ist nicht online.',
            ignored: 'Der Spieler ignoriert dich.',
            ignored_by_you: 'Du hast diesen Spieler ignoriert.',
            rate_limited: 'Zu schnell.',
            empty: 'Leere Nachricht.',
            self: 'Du kannst dir nicht selbst flüstern.'
          }[res.reason] || res.reason;
          return send(ws, { t: 'system', channel: SYSTEM, text: why });
        }
        return;
      }

      /* ================= DUELLE ================= */
      case 'duel_challenge': {
        const p = requirePlayer(ws); if (!p) return;
        return finishDuelAction(duelChallenge(p, String(msg.name || '')), ws);
      }

      case 'duel_accept': {
        const p = requirePlayer(ws); if (!p) return;
        return finishDuelAction(duelAccept(p), ws);
      }

      case 'duel_decline': {
        const p = requirePlayer(ws); if (!p) return;
        return finishDuelAction(duelDecline(p), ws);
      }

      case 'attack_player': {
        // Nur im Duell oder in einer PvP-Zone. `attackPlayer` prüft beides.
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).attackPlayer(p, String(msg.name || ''));
        if (!res.ok) {
          if (res.reason === 'cooldown') return;    // normal, kein Fehler
          return send(ws, { t: 'action_rejected', action: 'attack_player', reason: res.reason, distance: res.distance });
        }
        return;
      }

      case 'ignore_add':
      case 'ignore_remove':
      case 'friend_remove': {
        const p = requirePlayer(ws); if (!p) return;
        const name = String(msg.name || '').trim();
        if (!name) return send(ws, { t: 'error', reason: 'missing_name' });
        if (msg.t === 'ignore_add') {
          ignoredAdd(p, name);
          return send(ws, { t: 'system', channel: SYSTEM, text: `${name} wird ignoriert.` });
        }
        if (msg.t === 'ignore_remove') {
          ignoredRemove(p, name);
          return send(ws, { t: 'system', channel: SYSTEM, text: `${name} ist nicht mehr ignoriert.` });
        }
        const target = findPlayerByName(name) || findCharacterByName(name);
        if (!target) return send(ws, { t: 'error', reason: 'player_not_found' });
        social.removeFriend(p.characterId, target.characterId || target.id);
        return send(ws, { t: 'friends', friends: friendListView(p) });
      }

      case 'friends_list': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'friends', friends: friendListView(p) });
      }

      case 'duel_state': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'duel_state', ...duels.viewFor(p.characterId) });
      }

      case 'chat': {
        const p = requirePlayer(ws); if (!p) return;
        const chan = msg.channel === 'group' ? 'group' : 'world';
        const v = chatGuard.validate(p.characterId, msg.text);
        if (!v.ok) return send(ws, { t: 'action_rejected', action: 'chat', reason: v.reason });
        const payload = { t: 'chat', channel: chan, from: p.name, fromId: p.id, text: v.text, at: Date.now() };
        if (chan === 'group') {
          const g = social.getGroupOf(p.characterId);
          if (!g) return send(ws, { t: 'action_rejected', action: 'chat', reason: 'no_group' });
          return notifyGroup(g, payload);
        }
        return broadcast(payload);
      }

      case 'group_invite': {
        const p = requirePlayer(ws); if (!p) return;
        const target = findPlayerByName(msg.name);
        if (!target) return send(ws, { t: 'error', reason: 'player_not_found' });
        const res = social.invite(target.characterId, p.characterId);
        if (!res.ok) return send(ws, { t: 'error', reason: res.reason });
        notifyGroup(res.group, {
          t: 'group_update',
          members: [...res.group.members].map(cid => characterName(cid)),
          leader: characterName(res.group.leaderId)
        });
        return;
      }

      case 'group_leave': {
        const p = requirePlayer(ws); if (!p) return;
        const g = social.leaveGroup(p.characterId);
        if (g) notifyGroup(g, { t: 'group_update', members: [...g.members].map(cid => characterName(cid)), leader: characterName(g.leaderId) });
        return send(ws, { t: 'group_update', members: [] });
      }


      /* ================= DUNGEONS ================= */

      case 'dungeon_list': {
        const p = requirePlayer(ws); if (!p) return;
        const entries = CONTENT_ORDER.map(id => contentListEntry(CONTENT[id]));
        return send(ws, {
          t: 'dungeon_list',
          dungeons: entries.filter(e => e.kind !== 'raid'),
          raids: entries.filter(e => e.kind === 'raid'),
          difficulties: DIFFICULTY_ORDER.map(id => ({
            id, name: DIFFICULTIES[id].name, minLevel: DIFFICULTIES[id].minLevel,
            description: DIFFICULTIES[id].description, color: DIFFICULTIES[id].color,
            lootMult: DIFFICULTIES[id].lootMult
          })),
          progress: store.dungeonProgress(p.characterId),
          yourLevel: p.level
        });
      }

      case 'dungeon_create': {
        const p = requirePlayer(ws); if (!p) return;
        const dungeonId = String(msg.dungeon || '');
        const difficulty = String(msg.difficulty || 'normal');
        const def = contentOf(dungeonId);
        if (!def) return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'unknown_dungeon' });
        if (!DIFFICULTIES[difficulty]) return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'unknown_difficulty' });
        if (p.level < def.minLevel) return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'level_too_low', required: def.minLevel, level: p.level });
        if (p.level < DIFFICULTIES[difficulty].minLevel) return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'difficulty_too_low', required: DIFFICULTIES[difficulty].minLevel, level: p.level });
        if (dungeons.instanceOfCharacter(p.characterId)) {
          return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'already_in_instance' });
        }

        const created = dungeons.create({ dungeonId, difficulty, leaderCharId: p.characterId });
        if (!created.ok) return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: created.reason });
        const inst = created.instance;

        // Gruppenmitglieder (Online) automatisch mitnehmen — ohne Gruppe: Einzelspieler-Instanz
        const group = social.getGroupOf(p.characterId);
        const groupIds = group ? [...group.members] : [p.characterId];
        const joined = [];
        for (const charId of groupIds) {
          const member = charId === p.characterId ? p : zone.findPlayerByCharacterId(charId);
          if (!member) continue;
          const res = dungeons.join(inst.id, member);
          if (res.ok) joined.push(charId);
          else if (charId === p.characterId) {
            dungeons.destroy(inst.id, 'join_failed');
            return send(ws, reject('dungeon_create', res));
          }
        }
        // Raids starten in der Sammelphase: die Mindestgröße prüft erst `dungeon_start`.
        const isRaidContent = inst.kind === 'raid';
        if (!isRaidContent && !def.groupSizes.includes(joined.length) && !def.groupSizes.includes(1)) {
          // Gruppengröße nicht erlaubt (z. B. 4 Spieler in einer 1/2/3/5-Instanz) → abbrechen
          for (const charId of joined) dungeons.removeMember(inst.id, charId);
          return send(ws, { t: 'action_rejected', action: 'dungeon_create', reason: 'invalid_group_size', required: def.groupSizes });
        }

        dungeons.persist(inst);
        const view = inst.view();
        return send(ws, {
          t: 'dungeon_created', instance: view, you: zoneFor(p).selfView(p),
          // Raid: die Instanz bleibt bestehen, bis die volle Größe erreicht ist.
          // Der Client darf das nicht als Fehler zeigen, sondern als "Sammelphase".
          collecting: inst.kind === 'raid' && !inst.isValidGroupSize(),
          required: inst.kind === 'raid' ? def.groupSizes : undefined
        });
      }

      case 'dungeon_raids': {
        requirePlayer(ws);
        const all = CONTENT_ORDER.map(id => contentListEntry(CONTENT[id])).filter(e => e.kind === 'raid');
        return send(ws, {
          t: 'dungeon_raids',
          raids: all,
          open: dungeons.openRaids()
        });
      }

      case 'dungeon_info': {
        const p = requirePlayer(ws); if (!p) return;
        const inst = dungeons.get(String(msg.instanceId || '')) || dungeons.instanceOfCharacter(p.characterId);
        if (!inst) return send(ws, { t: 'action_rejected', action: 'dungeon_info', reason: 'unknown_instance' });
        return send(ws, { t: 'dungeon_info', instance: inst.view() });
      }

      case 'dungeon_ready': {
        const p = requirePlayer(ws); if (!p) return;
        const inst = dungeons.instanceOfCharacter(p.characterId);
        if (!inst) return send(ws, { t: 'action_rejected', action: 'dungeon_ready', reason: 'no_instance' });
        const res = inst.setReady(p.characterId, msg.ready !== false);
        if (!res.ok) return send(ws, reject('dungeon_ready', res));
        return send(ws, { t: 'dungeon_info', instance: inst.view() });
      }

      case 'dungeon_start': {
        const p = requirePlayer(ws); if (!p) return;
        const inst = dungeons.instanceOfCharacter(p.characterId);
        if (!inst) return send(ws, { t: 'action_rejected', action: 'dungeon_start', reason: 'no_instance' });
        if (inst.leaderCharId !== p.characterId) {
          return send(ws, { t: 'action_rejected', action: 'dungeon_start', reason: 'not_leader' });
        }
        const res = inst.start();
        if (!res.ok) return send(ws, reject('dungeon_start', res));
        dungeons.persist(inst);
        return send(ws, { t: 'dungeon_info', instance: inst.view() });
      }

      case 'dungeon_leave': {
        const p = requirePlayer(ws); if (!p) return;
        const inst = dungeons.instanceOfCharacter(p.characterId);
        if (!inst) return send(ws, { t: 'action_rejected', action: 'dungeon_leave', reason: 'no_instance' });
        dungeons.removeMember(inst.id, p.characterId);
        social.leaveGroup(p.characterId);
        return send(ws, { t: 'dungeon_left', instanceId: inst.id, you: zoneFor(p).selfView(p) });
      }

      case 'dungeon_abandon': {
        const p = requirePlayer(ws); if (!p) return;
        const inst = dungeons.instanceOfCharacter(p.characterId);
        if (!inst) return send(ws, { t: 'action_rejected', action: 'dungeon_abandon', reason: 'no_instance' });
        if (inst.leaderCharId !== p.characterId) {
          return send(ws, { t: 'action_rejected', action: 'dungeon_abandon', reason: 'not_leader' });
        }
        const id = inst.id;
        for (const charId of [...inst.members.keys()]) {
          const mp = zone.findPlayerByCharacterId(charId);
          if (mp) { mp.instanceId = null; mp.x = 2; mp.z = 8; }
          dungeons.byCharacter.delete(charId);
        }
        inst.emit({ t: 'dungeon_abandoned', instanceId: id });
        dungeons.destroy(id, 'abandoned');
        return send(ws, { t: 'dungeon_left', instanceId: id, abandoned: true, you: zoneFor(p).selfView(p) });
      }

      /* ---------- Gruppen-Suche / Matchmaking ---------- */

      case 'dungeon_lfg': {
        const p = requirePlayer(ws); if (!p) return;
        const res = dungeons.lobbyEntry({
          dungeonId: String(msg.dungeon || ''), difficulty: String(msg.difficulty || 'normal'),
          charId: p.characterId, name: p.name, cls: p.cls, level: p.level
        });
        if (!res.ok) return send(ws, { t: 'action_rejected', action: 'dungeon_lfg', reason: res.reason, required: res.required });
        broadcast({ t: 'dungeon_lfg_update', lobbies: dungeons.lobbyList() });
        return;
      }

      case 'dungeon_lfg_leave': {
        const p = requirePlayer(ws); if (!p) return;
        dungeons.lobbyRemove(p.characterId);
        broadcast({ t: 'dungeon_lfg_update', lobbies: dungeons.lobbyList() });
        return;
      }

      case 'dungeon_lfg_list': {
        requirePlayer(ws);
        return send(ws, { t: 'dungeon_lfg_update', lobbies: dungeons.lobbyList() });
      }

      case 'dungeon_automatch': {
        const p = requirePlayer(ws); if (!p) return;
        const dungeonId = String(msg.dungeon || '');
        const difficulty = String(msg.difficulty || 'normal');
        // Spieler selbst in die Warteliste, falls nicht vorhanden
        dungeons.lobbyEntry({ dungeonId, difficulty, charId: p.characterId, name: p.name, cls: p.cls, level: p.level });
        const res = dungeons.autoMatch({ dungeonId, difficulty });
        if (!res.ok) return send(ws, { t: 'action_rejected', action: 'dungeon_automatch', reason: res.reason });
        const inst = res.instance;
        for (const charId of inst.members.keys()) {
          const mp = zone.findPlayerByCharacterId(charId);
          if (!mp) continue;
          dungeons.instanceOfCharacter(charId);
          sendToPlayer(mp, {
            t: 'dungeon_created', instance: inst.view(), matched: true,
            // Raid: Sammelphase läuft weiter, bis die volle Größe erreicht ist
            collecting: inst.kind === 'raid' && !inst.isValidGroupSize(),
            required: inst.kind === 'raid' ? inst.def.groupSizes : undefined
          });
        }
        if (inst.kind === 'raid') {
          // Alle Betroffenen zusätzlich über den Sammelstand informieren
          inst.emit({
            t: 'dungeon_collect', instanceId: inst.id, dungeon: inst.dungeonId,
            members: inst.members.size, required: inst.def.groupSizes,
            complete: inst.isValidGroupSize()
          });
        }
        broadcast({ t: 'dungeon_lfg_update', lobbies: dungeons.lobbyList() });
        return;
      }

      case 'dungeon_progress': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'dungeon_progress', progress: store.dungeonProgress(p.characterId) });
      }

      /* ================= TALENTE ================= */

      case 'talent_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'talents', ...zoneFor(p).talentView(p), cls: p.cls, activeSpec: p.talents.activeSpec });
      }

      case 'talent_learn': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.learnTalent(p, String(msg.talentId || ''));
        if (!res.ok) return send(ws, reject('talent_learn', res));
        return send(ws, { t: 'talents', ...res.view, cls: p.cls, learned: msg.talentId, rank: res.rank });
      }

      case 'talent_spec': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.chooseSpec(p, String(msg.specId || ''));
        if (!res.ok) return send(ws, reject('talent_spec', res));
        return send(ws, { t: 'talents', ...res.view, cls: p.cls, activeSpec: p.talents.activeSpec });
      }

      case 'talent_reset': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.respec(p);
        if (!res.ok) return send(ws, reject('talent_reset', res));
        return send(ws, { t: 'talents', ...res.view, cls: p.cls, cost: res.cost, you: zoneFor(p).selfView(p) });
      }

      /* ================= SOCKEL ================= */

      case 'socket_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'sockets', ...zoneFor(p).socketView(p) });
      }

      case 'socket_insert': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.socketGem(p, {
          uid: String(msg.uid || ''), socketIndex: Number(msg.socketIndex ?? -1), gemId: String(msg.gemId || '')
        });
        if (!res.ok) return send(ws, reject('socket_insert', res));
        return send(ws, { t: 'sockets', ...res.view, you: res.you });
      }

      case 'socket_remove': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.unsocketGem(p, { uid: String(msg.uid || ''), socketIndex: Number(msg.socketIndex ?? -1) });
        if (!res.ok) return send(ws, reject('socket_remove', res));
        return send(ws, { t: 'sockets', ...res.view, cost: res.cost, you: res.you });
      }

      /* ================= BERUFE ================= */

      case 'profession_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'professions', ...professionView(p) });
      }

      case 'profession_learn': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).learnProfession(p, String(msg.profession || ''));
        if (!res.ok) return send(ws, reject('profession_learn', res));
        return send(ws, { t: 'professions', ...res.view });
      }

      case 'gather_nodes': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'gather_nodes', nodes: zoneFor(p).gatherNodeView(p) });
      }

      case 'gather': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).gather(p, String(msg.nodeId || ''));
        if (!res.ok) return send(ws, reject('gather', res));
        return send(ws, { t: 'professions', ...res.view, gathered: { defId: res.defId, count: res.count }, xp: res.xp });
      }

      case 'craft': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zoneFor(p).craft(p, String(msg.recipeId || ''));
        if (!res.ok) return send(ws, reject('craft', res));
        return send(ws, {
          t: 'craft_result', quality: res.quality, delivered: res.delivered,
          xp: res.xp, you: res.you, ...res.view
        });
      }

      /* ================= GILDEN ================= */

      case 'guild_list': {
        requirePlayer(ws);
        return send(ws, { t: 'guild_list', guilds: guilds.search(msg.query || '') });
      }

      case 'guild_create': {
        const p = requirePlayer(ws); if (!p) return;
        const res = guilds.create({ name: msg.name, tag: msg.tag, leader: p });
        if (!res.ok) return send(ws, reject('guild_create', res));
        send(ws, { t: 'guild', guild: guilds.view(res.guild, p.characterId, onlineCharIds()), mine: true, cost: res.cost, you: zoneFor(p).selfView(p) });
        broadcast({ t: 'guild_created', name: res.guild.name, tag: res.guild.tag });
        return;
      }

      case 'guild': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, { t: 'guild', guild: null });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_invite': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_invite', { reason: 'not_in_guild' }));
        const target = findOnlineByName(msg.name);
        if (!target) return send(ws, reject('guild_invite', { reason: 'player_offline' }));
        const res = guilds.invite({
          guild: g, byCharId: p.characterId,
          targetCharId: target.characterId, targetName: target.name
        });
        if (!res.ok) return send(ws, reject('guild_invite', res));
        sendToPlayer(target, {
          t: 'guild_invite', guildId: g.id, name: g.name, tag: g.tag, from: p.name
        });
        return send(ws, { t: 'guild_notice', text: `${target.name} wurde eingeladen.` });
      }

      case 'guild_accept': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.get(msg.guildId) || guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_accept', { reason: 'unknown_guild' }));
        const res = guilds.accept({ guild: g, player: p });
        if (!res.ok) return send(ws, reject('guild_accept', res));
        notifyGuild(g, { t: 'guild_roster_changed', name: p.name, joined: true });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_apply': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.get(msg.guildId);
        if (!g) return send(ws, reject('guild_apply', { reason: 'unknown_guild' }));
        const res = guilds.apply({ guild: g, player: p });
        if (!res.ok) return send(ws, reject('guild_apply', res));
        return send(ws, { t: 'guild_notice', text: `Bewerbung bei ${g.name} gesendet.` });
      }

      case 'guild_decide': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_decide', { reason: 'not_in_guild' }));
        const res = guilds.decideApplication({
          guild: g, byCharId: p.characterId,
          targetCharId: String(msg.characterId || ''), accept: !!msg.accept,
          player: findOnlineByCharId(msg.characterId)
        });
        if (!res.ok) return send(ws, reject('guild_decide', res));
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_leave': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_leave', { reason: 'not_in_guild' }));
        const res = guilds.leave({ guild: g, player: p });
        if (!res.ok) return send(ws, reject('guild_leave', res));
        if (!res.empty) notifyGuild(g, { t: 'guild_roster_changed', name: p.name, left: true });
        return send(ws, { t: 'guild', guild: null });
      }

      case 'guild_kick': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_kick', { reason: 'not_in_guild' }));
        const targetPlayer = findOnlineByCharId(msg.characterId);
        const res = guilds.kick({
          guild: g, byCharId: p.characterId,
          targetCharId: String(msg.characterId || ''), targetPlayer
        });
        if (!res.ok) return send(ws, reject('guild_kick', res));
        if (targetPlayer) sendToPlayer(targetPlayer, { t: 'guild', guild: null, kicked: res.kicked });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_rank': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_rank', { reason: 'not_in_guild' }));
        const res = guilds.promote({
          guild: g, byCharId: p.characterId,
          targetCharId: String(msg.characterId || ''), rankId: String(msg.rank || '')
        });
        if (!res.ok) return send(ws, reject('guild_rank', res));
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_motd': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_motd', { reason: 'not_in_guild' }));
        const res = guilds.setMotd({ guild: g, player: p, text: msg.text });
        if (!res.ok) return send(ws, reject('guild_motd', res));
        notifyGuild(g, { t: 'guild_motd', text: res.motd, by: p.name });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_bank': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_bank', { reason: 'not_in_guild' }));
        return send(ws, { t: 'guild_bank', ...guilds.bank(g) });
      }

      case 'guild_bank_deposit': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_bank_deposit', { reason: 'not_in_guild' }));
        const removed = takeInventoryItem(p, msg.itemUid);
        if (!removed.ok) return send(ws, reject('guild_bank_deposit', removed));
        const res = guilds.depositItem({ guild: g, player: p, item: removed.item });
        if (!res.ok) {
          // Einlagerung fehlgeschlagen → Item zurückgeben (kein Itemverlust)
          addItem(p.inv, removed.item);
          return send(ws, reject('guild_bank_deposit', res));
        }
        p.settleDirty = true;
        send(ws, { t: 'guild_bank', ...res.view });
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'guild_bank_withdraw': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_bank_withdraw', { reason: 'not_in_guild' }));
        const slot = Number(msg.slot);
        const peek = g.bank[slot];
        if (!peek) return send(ws, reject('guild_bank_withdraw', { reason: 'empty_slot' }));
        const added = addItem(p.inv, peek.item);
        if (!added.ok) return send(ws, reject('guild_bank_withdraw', { reason: 'inventory_full' }));
        const res = guilds.withdrawItem({ guild: g, player: p, slot });
        if (!res.ok) return send(ws, reject('guild_bank_withdraw', res));
        p.settleDirty = true;
        send(ws, { t: 'guild_bank', ...res.view });
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'guild_gold': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_gold', { reason: 'not_in_guild' }));
        const amount = Number(msg.amount) || 0;
        const res = msg.action === 'withdraw'
          ? guilds.withdrawGold({ guild: g, player: p, amount })
          : guilds.depositGold({ guild: g, player: p, amount });
        if (!res.ok) return send(ws, reject('guild_gold', res));
        notifyGuild(g, { t: 'guild_gold', gold: res.gold });
        send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
        return send(ws, { t: 'self', gold: p.gold });
      }

      case 'guild_quests': {
        requirePlayer(ws);
        return send(ws, { t: 'guild_quests', quests: guilds.quests() });
      }

      case 'guild_quest_start': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_quest_start', { reason: 'not_in_guild' }));
        const res = guilds.startQuest({ guild: g, player: p, questId: String(msg.questId || '') });
        if (!res.ok) return send(ws, reject('guild_quest_start', res));
        notifyGuild(g, { t: 'guild_quest', quest: guilds.view(g, p.characterId).quest });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_quest_claim': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_quest_claim', { reason: 'not_in_guild' }));
        const res = guilds.claimQuest({ guild: g, player: p });
        if (!res.ok) return send(ws, reject('guild_quest_claim', res));
        notifyGuild(g, { t: 'guild_quest_done', rewards: res.rewards, gold: res.gold });
        return send(ws, { t: 'guild', guild: guilds.view(g, p.characterId, onlineCharIds()), mine: true });
      }

      case 'guild_disband': {
        const p = requirePlayer(ws); if (!p) return;
        const g = guilds.ofCharacter(p.characterId);
        if (!g) return send(ws, reject('guild_disband', { reason: 'not_in_guild' }));
        const members = g.members.map(m => m.charId);
        const res = guilds.disband({ guild: g, byCharId: p.characterId });
        if (!res.ok) return send(ws, reject('guild_disband', res));
        for (const cid of members) {
          const pl = findOnlineByCharId(cid);
          if (pl) { pl.guildId = null; sendToPlayer(pl, { t: 'guild', guild: null }); }
        }
        return;
      }

      /* ================= ERFOLGE / BESTIARY ================= */

      case 'achievements': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'achievements', ...zoneFor(p).achievementView(p) });
      }

      case 'achievement_claim': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.claimAchievement(p, String(msg.achievementId || ''));
        if (!res.ok) return send(ws, reject('achievement_claim', res));
        return send(ws, {
          t: 'achievements', ...res.view, claimed: msg.achievementId,
          reward: { gold: res.gold, xp: res.xp, title: res.title }, you: res.you
        });
      }

      case 'title_set': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.setTitle(p, msg.title ? String(msg.title) : null);
        if (!res.ok) return send(ws, reject('title_set', res));
        return send(ws, { t: 'profile', title: res.title, titles: p.titles || [] });
      }

      case 'bestiary': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'bestiary', ...zoneFor(p).achievementView(p).bestiary });
      }

      /* ================= BANK / KONTOR ================= */

      case 'bank_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'bank', ...zoneFor(p).bankView(p) });
      }

      case 'bank_deposit': {
        const p = requirePlayer(ws); if (!p) return;
        const taken = takeInventoryItem(p, msg.itemUid);
        if (!taken.ok) return send(ws, reject('bank_deposit', taken));
        const res = zone.bankDeposit(p, taken.item);
        if (!res.ok) {
          addItem(p.inv, taken.item);      // kein Verlust bei Ablehnung
          return send(ws, reject('bank_deposit', res));
        }
        p.settleDirty = true;
        send(ws, { t: 'bank', ...res.view });
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'bank_withdraw': {
        const p = requirePlayer(ws); if (!p) return;
        const index = Number(msg.index);
        const view = zoneFor(p).bankView(p);
        const entry = view.slots[index];
        if (!entry) return send(ws, reject('bank_withdraw', { reason: 'empty_slot' }));
        if (!canFit(p.inv, entry.item)) return send(ws, reject('bank_withdraw', { reason: 'inventory_full' }));
        const res = zone.bankWithdraw(p, index);
        if (!res.ok) return send(ws, reject('bank_withdraw', res));
        addItem(p.inv, res.item);
        p.settleDirty = true;
        send(ws, { t: 'bank', ...res.view });
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'bank_gold': {
        const p = requirePlayer(ws); if (!p) return;
        const amount = Math.floor(Number(msg.amount) || 0);
        const res = msg.action === 'withdraw'
          ? zone.bankWithdrawGold(p, amount)
          : zone.bankDepositGold(p, amount);
        if (!res.ok) return send(ws, reject('bank_gold', res));
        send(ws, { t: 'bank', ...res.view });
        return send(ws, { t: 'self', gold: p.gold });
      }

      case 'bank_expand': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.bankExpand(p);
        if (!res.ok) return send(ws, reject('bank_expand', res));
        send(ws, { t: 'bank', ...res.view });
        return send(ws, { t: 'self', gold: p.gold });
      }

      /* ================= AUKTIONSHAUS ================= */

      case 'auction_list': {
        requirePlayer(ws);
        return send(ws, {
          t: 'auctions',
          ...auctionsView(auctions, {
            query: msg.query, slot: msg.slot, rarity: msg.rarity,
            maxPrice: msg.maxPrice ? Number(msg.maxPrice) : null,
            onlyBuyout: !!msg.onlyBuyout, sort: msg.sort
          }),
          rules: AUCTION_RULES
        });
      }

      case 'auction_mine': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'auctions_mine', ...myAuctionsView(auctions, p.characterId) });
      }

      case 'auction_create': {
        const p = requirePlayer(ws); if (!p) return;
        const mine = auctions.filter(a => a.sellerId === p.characterId && a.status === AUCTION_STATUS.ACTIVE);
        if (mine.length >= AUCTION_RULES.slots) {
          return send(ws, reject('auction_create', { reason: 'too_many_auctions', max: AUCTION_RULES.slots }));
        }
        const taken = takeInventoryItem(p, msg.itemUid);
        if (!taken.ok) return send(ws, reject('auction_create', taken));

        const res = createAuction({
          sellerId: p.characterId, sellerName: p.name,
          item: taken.item,
          startPrice: Number(msg.startPrice) || 0,
          buyoutPrice: msg.buyoutPrice === undefined || msg.buyoutPrice === null ? null : Number(msg.buyoutPrice),
          durationHours: Number(msg.hours) || AUCTION_RULES.defaultDurationHours
        });
        if (!res.ok) {
          addItem(p.inv, taken.item);
          return send(ws, reject('auction_create', res));
        }
        if (p.gold < res.auction.fee) {
          addItem(p.inv, taken.item);
          return send(ws, reject('auction_create', { reason: 'not_enough_gold', cost: res.auction.fee, gold: p.gold }));
        }
        p.gold -= res.auction.fee;
        auctions.push(res.auction);
        store.saveAuction(res.auction);
        p.settleDirty = true;
        send(ws, { t: 'auctions_mine', ...myAuctionsView(auctions, p.characterId) });
        return send(ws, { t: 'self', gold: p.gold });
      }

      case 'auction_bid': {
        const p = requirePlayer(ws); if (!p) return;
        const auction = auctions.find(a => a.id === msg.auctionId);
        if (!auction) return send(ws, reject('auction_bid', { reason: 'unknown_auction' }));
        const res = placeBid(auction, {
          bidderId: p.characterId, bidderName: p.name,
          amount: Number(msg.amount) || 0, gold: p.gold
        });
        if (!res.ok) return send(ws, reject('auction_bid', res));

        p.gold -= res.charge;
        p.settleDirty = true;
        // Vorheriger Höchstbieter bekommt sein Gold zurück
        if (res.previous && res.previous.id !== p.characterId) {
          const other = findOnlineByCharId(res.previous.id);
          if (other) {
            other.gold += res.previous.amount;
            other.settleDirty = true;
            sendToPlayer(other, {
              t: 'auction_outbid', auctionId: auction.id, item: auction.item.name,
              amount: res.previous.amount
            });
            sendToPlayer(other, { t: 'self', gold: other.gold });
          } else {
            store.pushMailbox(res.previous.id, {
              kind: 'gold', amount: res.previous.amount, text: 'Überboten: Rückerstattung'
            });
          }
        }
        store.saveAuction(auction);
        send(ws, { t: 'auctions', ...auctionsView(auctions, {}), bid: { auctionId: auction.id, amount: res.auction.lastBid } });
        return send(ws, { t: 'self', gold: p.gold });
      }

      case 'auction_buyout': {
        const p = requirePlayer(ws); if (!p) return;
        const auction = auctions.find(a => a.id === msg.auctionId);
        if (!auction) return send(ws, reject('auction_buyout', { reason: 'unknown_auction' }));
        if (!canFit(p.inv, auction.item)) {
          return send(ws, reject('auction_buyout', { reason: 'inventory_full' }));
        }
        const res = buyout(auction, { buyerId: p.characterId, buyerName: p.name, gold: p.gold });
        if (!res.ok) return send(ws, reject('auction_buyout', res));

        p.gold -= res.price;
        addItem(p.inv, res.item);
        p.settleDirty = true;

        // Verkäufer erhält den Erlös abzüglich Provision
        const seller = findOnlineByCharId(auction.sellerId);
        if (seller) {
          seller.gold += res.sellerReceives;
          seller.settleDirty = true;
          sendToPlayer(seller, {
            t: 'auction_sold', item: res.item.name, price: res.price,
            cut: res.cut, received: res.sellerReceives
          });
          sendToPlayer(seller, { t: 'self', gold: seller.gold });
        } else {
          store.pushMailbox(auction.sellerId, { kind: 'gold', amount: res.sellerReceives, text: `Auktionserlös: ${res.item.name}` });
        }
        // Bisherigen Höchstbieter entschädigen
        if (res.refund) {
          const other = findOnlineByCharId(res.refund.id);
          if (other) {
            other.gold += res.refund.amount;
            other.settleDirty = true;
            sendToPlayer(other, { t: 'auction_outbid', auctionId: auction.id, item: res.item.name, amount: res.refund.amount });
            sendToPlayer(other, { t: 'self', gold: other.gold });
          }
        }
        store.saveAuction(auction);
        send(ws, { t: 'auctions', ...auctionsView(auctions, {}), bought: { item: res.item.name, price: res.price } });
        send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
        return send(ws, { t: 'self', gold: p.gold });
      }

      case 'auction_cancel': {
        const p = requirePlayer(ws); if (!p) return;
        const auction = auctions.find(a => a.id === msg.auctionId);
        if (!auction) return send(ws, reject('auction_cancel', { reason: 'unknown_auction' }));
        const res = cancelAuction(auction, { sellerId: p.characterId });
        if (!res.ok) return send(ws, reject('auction_cancel', res));
        const added = addItem(p.inv, res.item);
        if (!added.ok) p.mailbox.push(res.item);
        store.saveAuction(auction);
        p.settleDirty = true;
        send(ws, { t: 'auctions_mine', ...myAuctionsView(auctions, p.characterId) });
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'auction_price': {
        requirePlayer(ws);
        return send(ws, { t: 'auction_price', price: suggestedPrice(msg.item || null) });
      }

      /* ================= ARENA / PVP ================= */

      case 'arena_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'arena', ...arenaView(p, {
          leaderboard: safeLeaderboard(),
          queue: arenaQueue.snapshot(),
          match: arenaMatches.get(playerMatches.get(p.characterId)) || null
        }) });
      }

      case 'arena_queue': {
        const p = requirePlayer(ws); if (!p) return;
        const format = String(msg.format || 'duel');
        if (playerMatches.has(p.characterId)) {
          return send(ws, reject('arena_queue', { reason: 'already_in_match' }));
        }
        // Team: gemeldete Gruppenmitglieder oder der Spieler allein
        const group = social.getGroupOf(p.characterId);
        let players = [{ charId: p.characterId, name: p.name, rating: p.arenaRating, level: p.level, matches: p.arenaMatches }];
        if (format === 'arena3' && group && group.members.size === 3) {
          players = [...group.members].map(cid => {
            const pl = findOnlineByCharId(cid);
            return pl ? { charId: cid, name: pl.name, rating: pl.arenaRating, level: pl.level, matches: pl.arenaMatches } : null;
          }).filter(Boolean);
        }
        const res = arenaQueue.enqueue({ format, players });
        if (!res.ok) return send(ws, reject('arena_queue', res));

        // Sofort ein Match versuchen
        const pair = arenaQueue.tryMatch(format);
        if (pair) {
          startArenaMatch(pair);
        }
        return send(ws, { t: 'arena_queue', format, position: res.position, queue: arenaQueue.snapshot() });
      }

      case 'arena_leave': {
        const p = requirePlayer(ws); if (!p) return;
        const res = arenaQueue.leave(p.characterId);
        if (!res.ok) return send(ws, reject('arena_leave', res));
        return send(ws, { t: 'arena_queue', left: true, queue: arenaQueue.snapshot() });
      }

      case 'arena_forfeit': {
        const p = requirePlayer(ws); if (!p) return;
        const matchId = playerMatches.get(p.characterId);
        const match = matchId ? arenaMatches.get(matchId) : null;
        if (!match || match.state === 'finished') return send(ws, reject('arena_forfeit', { reason: 'no_match' }));
        const side = match.teamA.some(x => x.charId === p.characterId) ? 'B' : 'A';
        concludeArenaMatch(match, { winner: side, reason: 'forfeit' });
        return send(ws, { t: 'arena', ...arenaView(p, { leaderboard: safeLeaderboard(), match }) });
      }

      case 'arena_leaderboard': {
        requirePlayer(ws);
        return send(ws, { t: 'arena_leaderboard', entries: safeLeaderboard(), season: seasonRewardFor(ARENA_RULES.startRating).tier });
      }

      /* ================= VERTRÄGE / RUF ================= */


      case 'contracts': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'contracts', ...zone.contractView(p) });
      }

      case 'contract_claim': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.claimContract(p, String(msg.contractId || ''));
        if (!res.ok) return send(ws, reject('contract_claim', res));
        return send(ws, {
          t: 'contracts', ...res.view, claimed: msg.contractId,
          reward: { gold: res.gold, xp: res.xp, rep: res.rep }, you: res.you
        });
      }

      case 'reputation': {
        const p = requirePlayer(ws); if (!p) return;
        const view = zone.contractView(p);
        return send(ws, { t: 'reputation', reputation: view.reputation });
      }

      case 'friend_add': {
        const p = requirePlayer(ws); if (!p) return;
        const target = findPlayerByName(msg.name);
        if (!target) return send(ws, { t: 'error', reason: 'player_not_found' });
        const res = social.addFriend(p.characterId, target.characterId);
        if (!res.ok) return send(ws, { t: 'error', reason: res.reason });
        return send(ws, { t: 'friends', friends: social.listFriends(p.characterId).map(characterName) });
      }

      default:
        return send(ws, { t: 'error', reason: 'unknown_message', got: msg.t });
    }
  }

  /**
   * Entnimmt einen Gegenstand aus dem Inventar (Beutel oder angelegt).
   * Identifikation über die serverseitig erzeugte `itemId` — der Client kann
   * damit nur Items benennen, die er wirklich besitzt.
   */
  function takeInventoryItem(player, itemId) {
    const id = String(itemId || '');
    if (!id) return { ok: false, reason: 'missing_item' };
    const inv = player.inv;
    for (let i = 0; i < inv.bag.length; i++) {
      const it = inv.bag[i];
      if (it && it.itemId === id) {
        inv.bag[i] = null;
        return { ok: true, item: it, from: 'bag' };
      }
    }
    for (const slot of Object.keys(inv.equipment)) {
      const it = inv.equipment[slot];
      if (it && it.itemId === id) {
        inv.equipment[slot] = null;
        player.recalcStats();
        return { ok: true, item: it, from: 'equipment' };
      }
    }
    return { ok: false, reason: 'item_not_found' };
  }

  /* =====================================================================
     Befehlskontext (Zyklus 11)
     Alles, was `commands.js` braucht, an einer Stelle — dadurch ist die
     Befehlsschicht ohne Netz testbar und der Server bleibt dünn.
     ===================================================================== */

  /** Spieler in Sichtweite (gleiche Zone, ohne Instanzen). */
  function onlinePlayerViews() {
    const out = [];
    for (const z of zones.values()) {
      for (const p of z.players.values()) {
        out.push({
          name: p.name, level: p.level, cls: CLASSES[p.cls]?.name || p.cls,
          zone: z.zoneId, zoneName: z.zoneDef?.name || z.zoneId, guild: p.guildId || null
        });
      }
    }
    return out.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  }

  function findCharacterByName(name) {
    const clean = String(name || '').toLowerCase();
    if (!clean) return null;
    // Offline-Suche für Freundesliste: `store` kennt alle Charaktere nicht,
    // nur der Account. Deshalb gehen wir über die laufenden Sitzungen und
    // akzeptieren sonst „nicht gefunden" — ehrlich statt geraten.
    for (const s of sessions.values()) {
      if (s.player && s.player.name.toLowerCase() === clean) return s.player;
    }
    return null;
  }

  function ignoredSetOf(charId) {
    if (!ignored.has(charId)) ignored.set(charId, new Set());
    return ignored.get(charId);
  }

  function ignoredAdd(player, name) {
    const clean = name.toLowerCase();
    if (clean === player.name.toLowerCase()) return { ok: false, reason: 'self' };
    ignoredSetOf(player.characterId).add(clean);
    return { ok: true };
  }

  function ignoredRemove(player, name) {
    const set = ignoredSetOf(player.characterId);
    const clean = name.toLowerCase();
    if (!set.has(clean)) return { ok: false, reason: 'not_ignored' };
    set.delete(clean);
    return { ok: true };
  }

  /**
   * Flüstern. Prüft Empfänger, Blockaden und Spam-Bremse und legt den
   * Antwortpartner fest — der einzige Weg, `/antworten` glaubwürdig zu machen.
   */
  function whisperTo(from, name, text) {
    const target = findPlayerByName(name);
    if (!target) return { ok: false, reason: 'player_not_found' };
    if (target.characterId === from.characterId) return { ok: false, reason: 'self' };
    const v = chatGuard.validate(from.characterId, text);
    if (!v.ok) return { ok: false, reason: v.reason };
    if (ignoredSetOf(target.characterId).has(from.name.toLowerCase())) {
      return { ok: false, reason: 'ignored' };
    }
    if (ignoredSetOf(from.characterId).has(target.name.toLowerCase())) {
      return { ok: false, reason: 'ignored_by_you' };
    }
    sendToPlayer(target, { t: 'whisper', from: from.name, fromId: from.id, text: v.text, at: Date.now() });
    replyTo.set(target.characterId, from.name);
    // Der Absender bekommt seine eigene Zeile zurück — der Client zeigt sie
    // dann im Chat, ohne sie selbst erfunden zu haben.
    sendToPlayer(from, { t: 'whisper', from: from.name, to: target.name, text: v.text, at: Date.now(), own: true });
    return { ok: true, name: target.name, text: v.text };
  }

  /** Chat über den regulären Weg (Kanalprüfung, Spam-Bremse, Gruppe/Welt). */
  function sendChatMessage(p, channel, text) {
    const v = chatGuard.validate(p.characterId, text);
    if (!v.ok) return { ok: false, reason: v.reason };
    const chan = channel === 'group' ? 'group' : channel === 'say' ? 'say' : 'world';
    const payload = { t: 'chat', channel: chan, from: p.name, fromId: p.id, text: v.text, at: Date.now() };
    if (chan === 'group') {
      const g = social.getGroupOf(p.characterId);
      if (!g) return { ok: false, reason: 'no_group' };
      notifyGroup(g, payload);
      return { ok: true };
    }
    if (chan === 'say') {
      // „Sagen" ist lokal: nur die eigene Zone, und nur in Sichtweite der Figur.
      const z = zoneFor(p);
      const view = z.publicView(p);
      for (const other of z.players.values()) {
        if (other.characterId === p.characterId) continue;
        if (Math.hypot(other.x - view.x, other.z - view.z) > 25) continue;
        sendToPlayer(other, payload);
      }
      sendToPlayer(p, { ...payload, own: true });
      return { ok: true };
    }
    broadcast(payload);
    return { ok: true };
  }

  function friendListView(player) {
    const ids = social.listFriends(player.characterId);
    return ids.map(cid => {
      const online = findOnlineByCharId(cid);
      return {
        name: online ? online.name : characterName(cid),
        online: !!online,
        level: online ? online.level : null,
        zone: online ? (zones.get(online.zoneId)?.zoneDef?.name || online.zoneId) : null
      };
    });
  }

  /** Kontextobjekt für `createCommandRegistry`. */
  function commandContext(player) {
    return {
      player,
      onlinePlayers: onlinePlayerViews,
      findPlayer: findPlayerByName,
      groupOf: charId => social.getGroupOf(charId),
      groupMembersInfo: group => [...group.members].map(cid => {
        const p = findOnlineByCharId(cid);
        return p
          ? { name: p.name, level: p.level, cls: CLASSES[p.cls]?.name || p.cls, zone: p.zoneId }
          : { name: characterName(cid), level: 0, cls: '—', zone: '—', offline: true };
      }),
      whisper: (name, text) => {
        const res = whisperTo(player, name, text);
        return res.ok ? res : { ok: false, reason: res.reason };
      },
      replyTo: () => replyTo.get(player.characterId) || null,
      setReplyTo: name => replyTo.set(player.characterId, name),
      friends: () => friendListView(player),
      addFriend: name => {
        const t = findPlayerByName(name);
        if (!t) return { ok: false, reason: 'player_not_found' };
        return social.addFriend(player.characterId, t.characterId);
      },
      removeFriend: name => {
        const t = findPlayerByName(name) || findCharacterByName(name);
        if (!t) return { ok: false, reason: 'not_found' };
        return social.removeFriend(player.characterId, t.characterId || t.id);
      },
      ignore: name => ignoredAdd(player, name),
      unignore: name => ignoredRemove(player, name),
      groupInvite: name => groupInviteByServer(player, name),
      groupLeave: () => {
        const g = social.leaveGroup(player.characterId);
        if (g) notifyGroup(g, {
          t: 'group_update', members: [...g.members].map(characterName),
          leader: characterName(g.leaderId)
        });
        sendToPlayer(player, { t: 'group_update', members: [], leader: null });
        return { ok: true };
      },
      groupKick: name => groupKickByServer(player, name),
      groupPromote: name => groupPromoteByServer(player, name),
      duelChallenge: name => {
        // Fehler sichtbar machen: der Befehl antwortet mit dem Grund, statt
        // still zu scheitern. `player_not_found` war im Prüfstand unsichtbar.
        const target = findPlayerByName(name);
        if (!target) return { ok: false, reason: 'player_not_found' };
        return duelChallenge(player, target.name);
      },
      duelAccept: () => duelAccept(player),
      duelDecline: () => duelDecline(player),
      openWindow: panelId => panelId,
      worldClock: () => {
        // Der Server führt die Tageszeit selbst: 24 Spielminuten = 1 Tag.
        // Vorher hatte nur der Renderer eine Uhr — `/zeit` hätte geraten.
        const bootAt = serverBootAt;
        const hours = ((Date.now() - bootAt) / (60 * 1000)) * 24 + 9;
        const hour = Math.floor(hours % 24);
        const phase = hour < 5 ? 'Nacht' : hour < 8 ? 'Morgengrauen' : hour < 17 ? 'Tag' : hour < 21 ? 'Abend' : 'Nacht';
        const z = zoneFor(player);
        return { hour, weather: z.weather || z.zoneDef?.weatherBase || 'klar', phase };
      },
      logout: () => true
    };
  }

  /**
   * Gruppeneinladung über den Server (der Client könnte `social.invite` auch
   * direkt rufen — genau das soll er nicht; hier wird eine Stelle genutzt).
   */
  function groupInviteByServer(player, name) {
    const target = findPlayerByName(name);
    if (!target) return { ok: false, reason: 'player_not_found' };
    const res = social.invite(target.characterId, player.characterId);
    if (!res.ok) return res;
    const g = res.group;
    notifyGroup(g, {
      t: 'group_update', members: [...g.members].map(characterName),
      leader: characterName(g.leaderId)
    });
    return { ok: true };
  }

  function groupKickByServer(player, name) {
    const g = social.getGroupOf(player.characterId);
    if (!g) return { ok: false, reason: 'not_member' };
    if (g.leaderId !== player.characterId) return { ok: false, reason: 'not_leader' };
    const target = findPlayerByName(name);
    if (!target || !g.members.has(target.characterId)) return { ok: false, reason: 'not_member' };
    if (target.characterId === player.characterId) return { ok: false, reason: 'self' };
    social.leaveGroup(target.characterId);
    const after = social.getGroupOf(player.characterId);
    if (after) {
      notifyGroup(after, {
        t: 'group_update', members: [...after.members].map(characterName),
        leader: characterName(after.leaderId)
      });
    }
    sendToPlayer(target, { t: 'group_update', members: [], leader: null, kicked: true });
    return { ok: true };
  }

  function groupPromoteByServer(player, name) {
    const g = social.getGroupOf(player.characterId);
    if (!g) return { ok: false, reason: 'not_member' };
    if (g.leaderId !== player.characterId) return { ok: false, reason: 'not_leader' };
    const target = findPlayerByName(name);
    if (!target || !g.members.has(target.characterId)) return { ok: false, reason: 'not_member' };
    if (target.characterId === g.leaderId) return { ok: false, reason: 'self' };
    g.leaderId = target.characterId;
    notifyGroup(g, {
      t: 'group_update', members: [...g.members].map(characterName),
      leader: characterName(g.leaderId)
    });
    return { ok: true };
  }

  /* ---------- Duelle ---------- */

  function duelChallenge(player, name) {
    const target = findPlayerByName(name);
    if (!target) return { ok: false, reason: 'player_not_found' };
    const res = duels.challenge(player, target);
    if (!res.ok) return res;
    sendToPlayer(target, {
      t: 'duel_challenge', from: player.name, expiresIn: Math.round(DUEL_RULES.challengeMs / 1000)
    });
    return { ok: true, name: target.name };
  }

  function duelAccept(player) {
    const res = duels.accept(player.characterId);
    if (!res.ok) return res;
    announceDuel(res.duel, 'beginnt');
    return { ok: true, against: res.against };
  }

  function duelDecline(player) {
    const res = duels.decline(player.characterId);
    if (!res.ok) return res;
    const other = findOnlineByCharId(res.challenge.challenger);
    if (other) sendToPlayer(other, { t: 'duel_declined', by: player.name });
    return { ok: true, against: res.against };
  }

  /** Beide Beteiligten bekommen dasselbe Bild vom Duell. */
  function announceDuel(duel, word) {
    const msg = {
      t: 'duel_start', id: duel.id, a: duel.aName, b: duel.bName,
      countdown: Math.round(DUEL_RULES.countdownMs / 1000), word
    };
    for (const cid of [duel.a, duel.b]) {
      const p = findOnlineByCharId(cid);
      if (p) sendToPlayer(p, msg);
    }
  }

  function finishDuelAction(res, ws) {
    if (!res.ok) {
      const why = {
        player_not_found: 'Spieler ist nicht online.',
        self: 'Mit dir selbst? Das endet unentschieden.',
        dead: 'Tote kämpfen nicht.',
        target_dead: 'Der Spieler ist tot.',
        same_zone: 'Ihr müsst in derselben Zone stehen.',
        in_duel: 'Du stehst bereits in einem Duell.',
        target_in_duel: 'Der Spieler kämpft gerade.',
        none: 'Kein offenes Duell.',
        expired: 'Die Forderung ist abgelaufen.',
        not_ready: 'Dein Gegner ist nicht bereit.'
      }[res.reason] || 'Das Duell kann gerade nicht beginnen.';
      return send(ws, { t: 'system', channel: SYSTEM, text: why });
    }
    return;
  }

  function reject(action, res) {
    return { t: 'action_rejected', action, reason: res.reason, required: res.required, level: res.level, cost: res.cost };
  }

  function requirePlayer(ws) {
    const p = ws.meta.player;
    if (!p) send(ws, { t: 'error', reason: 'not_in_world' });
    return p || null;
  }

  function findPlayerByName(name) {
    // Über **alle** Zonen suchen: Wer in Frostmark steht, ist trotzdem
    // ansprechbar (Chat, Einladung, Prüfstand).
    const clean = String(name || '').toLowerCase();
    for (const z of zones.values()) {
      for (const p of z.players.values()) if (p.name.toLowerCase() === clean) return p;
    }
    return null;
  }
  function characterName(characterId) {
    for (const z of zones.values()) {
      for (const p of z.players.values()) if (p.characterId === characterId) return p.name;
    }
    return characterId;
  }

  return {
    wss,
    zone,
    /**
     * Führt eine Befehlzeile für einen Spieler aus (für Debug/Prüfstand).
     * Nutzt **denselben** Weg wie der `cmd`-Handler — kein zweiter Pfad.
     */
    runCommand(player, line) {
      if (!player) return { ok: false, error: 'no_player' };
      try {
        const reg = createCommandRegistry(commandContext(player));
        const res = reg.run(String(line || '').replace(/^\/+/, '').trim());
        return { ok: true, lines: res.lines || [], debug: res.debug || null };
      } catch (e) {
        return { ok: false, error: e.message, stack: String(e.stack).split('\n').slice(0, 3) };
      }
    },
    zones,
    zoneFor,
    social,
    dungeons,
    store,
    restoredInstances,
    port: () => wss.address().port,
    stats: () => ({
      zone: zone.zoneId,
      zones: [...zones.values()].map(z => ({
        id: z.zoneId,
        players: z.players.size,
        enemiesAlive: [...z.enemies.values()].filter(e => !e.dead).length
      })),
      tick: zone.tick,
      players: [...zone.players.values()].map(p => ({ name: p.name, cls: p.cls, level: p.level, hp: Math.round(p.hp), x: +p.x.toFixed(1), z: +p.z.toFixed(1) })),
      enemiesAlive: [...zone.enemies.values()].filter(e => !e.dead).length,
      bossAlive: !!(zone.boss && !zone.boss.dead),
      sessions: sessions.size,
      sockets: sockets.size,
      uptimeSeconds: Math.round(process.uptime())
    }),
    async close() {
      clearInterval(tickTimer);
      clearInterval(saveTimer);
      clearInterval(auctionTimer);
      for (const t of arenaTimers) clearTimeout(t);
      arenaTimers.clear();
      try { dungeons.persistAll(); } catch { /* egal */ }
      for (const s of sessions.values()) if (s.player) persistPlayer(s.player);
      for (const ws of sockets) try { ws.close(); } catch { /* egal */ }
      await new Promise(res => wss.close(res));
    }
  };
}
