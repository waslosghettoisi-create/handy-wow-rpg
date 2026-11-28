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
import { CLASSES, TICK_MS, xpNeeded } from './config.js';
import { SocialHub, ChatGuard } from './social.js';

export function createGameServer({ store, port = 0, host = '0.0.0.0', saveIntervalMs = 5000, log = () => {}, httpServer = null, path: wsPath = null, onEvent = null }) {
  const wss = httpServer
    ? new WebSocketServer(wsPath ? { server: httpServer, path: wsPath } : { server: httpServer })
    : new WebSocketServer({ port, host });
  const zone = new ZoneServer({
    broadcast: event => broadcast(event),
    send: (player, event) => sendToPlayer(player, event),
    persist: player => persistPlayer(player)
  });
  const social = new SocialHub();
  const chatGuard = new ChatGuard();
  const sessions = new Map();   // playerId -> { ws, player, accountId }
  const sockets = new Set();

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
        quests: player.quests, equip: player.equip, inventory: player.inventory, potions: player.potions
      });
      player.settleDirty = false;
    } catch (e) { log('persist_failed', e.message); }
  }

  /* ---------- Tick-Loop (autoritative Simulation) ---------- */
  let last = Date.now();
  const tickTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    if (dt <= 0) return;
    zone.step(dt, now);
    // Periodischer Zustands-Broadcast (Positionen, HP, Gegner)
    const state = {
      t: 'state',
      time: now,
      players: [...zone.players.values()].map(p => zone.publicView(p)),
      enemies: [...zone.enemies.values()].filter(e => !e.dead).map(e => zone.enemyView(e))
    };
    broadcast(state);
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
        dead: s.player.dead
      });
    }
  }, TICK_MS);

  /* ---------- Spielstand sichern ---------- */
  const saveTimer = setInterval(() => {
    for (const s of sessions.values()) if (s.player && s.player.settleDirty) persistPlayer(s.player);
  }, saveIntervalMs);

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
      const group = social.leaveGroup(player.characterId);
      if (group) notifyGroup(group, { t: 'group_update', members: [...group.members] });
      zone.removePlayer(player);
      sessions.delete(player.id);
      log('player_left', player.name);
    }
    // Session wird NICHT widerrufen: Reconnect soll möglich sein.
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
          x: char.x, z: char.z
        });
        meta.player = player;
        sessions.set(player.id, { ws, player, accountId: meta.account.id });
        zone.addPlayer(player);
        return send(ws, { t: 'entered_world', zone: zone.zoneId, you: zone.selfView(player) });
      }

      /* --- Spielaktionen --- */
      case 'move': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.movePlayer(p, Number(msg.x), Number(msg.z), msg.dt || TICK_MS);
        if (!res.ok) send(ws, { t: 'correction', x: res.x, z: res.z });
        return;
      }

      case 'attack': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.basicAttack(p);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'attack', reason: res.reason });
        return;
      }

      case 'skill': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.useSkill(p, Number(msg.slot));
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'skill', reason: res.reason, slot: msg.slot });
        return;
      }

      case 'potion': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.usePotion(p, msg.kind);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'potion', reason: res.reason });
        return;
      }

      case 'equip': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.equipItem(p, Number(msg.index));
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'equip', reason: res.reason });
        return;
      }

      case 'quest_accept': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.acceptQuest(p, msg.quest);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'quest_accept', reason: res.reason });
        return;
      }

      case 'quest_complete': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.completeQuest(p, msg.quest);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'quest_complete', reason: res.reason, count: res.count, goal: res.goal });
        return;
      }

      case 'respawn': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.respawnPlayer(p);
        if (!res.ok) send(ws, { t: 'action_rejected', action: 'respawn', reason: res.reason });
        return;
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

  function requirePlayer(ws) {
    const p = ws.meta.player;
    if (!p) send(ws, { t: 'error', reason: 'not_in_world' });
    return p || null;
  }

  function findPlayerByName(name) {
    const clean = String(name || '').toLowerCase();
    for (const p of zone.players.values()) if (p.name.toLowerCase() === clean) return p;
    return null;
  }
  function characterName(characterId) {
    for (const p of zone.players.values()) if (p.characterId === characterId) return p.name;
    return characterId;
  }

  return {
    wss,
    zone,
    social,
    store,
    port: () => wss.address().port,
    stats: () => ({
      zone: zone.zoneId,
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
      for (const s of sessions.values()) if (s.player) persistPlayer(s.player);
      for (const ws of sockets) try { ws.close(); } catch { /* egal */ }
      await new Promise(res => wss.close(res));
    }
  };
}
