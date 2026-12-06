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
import { inventoryView } from './inventory.js';
import { SocialHub, ChatGuard } from './social.js';
import { DungeonManager } from './dungeons/instances.js';
import { DIFFICULTIES, DIFFICULTY_ORDER } from './dungeons/definitions.js';
import { CONTENT, CONTENT_ORDER, contentListEntry, contentOf, isRaid } from './dungeons/content.js';

export function createGameServer({ store, port = 0, host = '0.0.0.0', saveIntervalMs = 5000, log = () => {}, httpServer = null, path: wsPath = null, onEvent = null }) {
  const wss = httpServer
    ? new WebSocketServer(wsPath ? { server: httpServer, path: wsPath } : { server: httpServer })
    : new WebSocketServer({ port, host });
  const zone = new ZoneServer({
    broadcast: event => broadcast(event),
    send: (player, event) => sendToPlayer(player, event),
    persist: player => persistPlayer(player),
    // Gruppenloot: liefert die Character-IDs der Gruppe des Spielers (inkl. selbst)
    groupMemberIds: charId => {
      const g = social.getGroupOf(charId);
      return g ? [...g.members] : [charId];
    }
  });
  const social = new SocialHub();
  const chatGuard = new ChatGuard();
  const dungeons = new DungeonManager({ world: zone, store, log });
  // Die Zone bekommt den Manager (Map + Tick + Suche), damit canTarget() und
  // die Instanz-Simulation an einer Stelle liegen.
  zone.instances = dungeons;
  const sessions = new Map();   // playerId -> { ws, player, accountId }
  const sockets = new Set();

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
        inv: player.inv, mailbox: player.mailbox, lootRegister: player.lootRegister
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
    // Zustand wird getrennt je Umgebung verschickt: Hauptwelt sieht nur Hauptwelt,
    // eine Instanz sieht nur ihre eigenen Spieler/Gegner. Sonst wären Instanzspieler
    // für die Hauptwelt sichtbar (und umgekehrt) — Sichtbarkeitsleck, nicht nur Optik.
    const mainState = {
      t: 'state',
      time: now,
      players: [...zone.players.values()].filter(p => !p.instanceId).map(p => zone.publicView(p)),
      enemies: [...zone.enemies.values()].filter(e => !e.dead && !e.instanceId).map(e => zone.enemyView(e))
    };
    for (const s of sessions.values()) {
      if (!s.player) continue;
      if (!s.player.instanceId) { send(s.ws, mainState); continue; }
      const inst = dungeons.get(s.player.instanceId);
      if (!inst) { send(s.ws, mainState); continue; }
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
          x: char.x, z: char.z
        });
        meta.player = player;
        sessions.set(player.id, { ws, player, accountId: meta.account.id });
        zone.addPlayer(player);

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
          t: 'entered_world', zone: zone.zoneId, you: zone.selfView(player),
          pendingRewards: pending.length,
          instance: instanceView
        });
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

      /* --- Inventar (alles serverseitig validiert) --- */
      case 'inv_equip':
      case 'equip': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invEquip(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_equip', res));
        return;
      }

      case 'inv_unequip': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invUnequip(p, String(msg.slot));
        if (!res.ok) send(ws, reject('inv_unequip', res));
        return;
      }

      case 'inv_move': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invMove(p, Number(msg.from), Number(msg.to));
        if (!res.ok) send(ws, reject('inv_move', res));
        return;
      }

      case 'inv_split': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invSplit(p, Number(msg.index), Number(msg.count));
        if (!res.ok) send(ws, reject('inv_split', res));
        return;
      }

      case 'inv_drop': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invDrop(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_drop', res));
        return;
      }

      case 'inv_sell': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invSell(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_sell', res));
        return;
      }

      case 'inv_sell_equipped': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invSellEquipped(p, String(msg.slot));
        if (!res.ok) send(ws, reject('inv_sell_equipped', res));
        return;
      }

      case 'inv_sort': {
        const p = requirePlayer(ws); if (!p) return;
        zone.invSort(p);
        return;
      }

      case 'inv_filter': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invFilter(p, String(msg.filter));
        if (!res.ok) send(ws, reject('inv_filter', res));
        return;
      }

      case 'inv_use': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invConsume(p, Number(msg.index));
        if (!res.ok) send(ws, reject('inv_use', res));
        return;
      }

      case 'inv_repair': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.invRepair(p);
        if (!res.ok) send(ws, reject('inv_repair', res));
        return;
      }

      case 'inv_refresh': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'inventory', inventory: inventoryView(p.inv, { classDef: CLASSES[p.cls], level: p.level }) });
      }

      case 'mailbox_view': {
        const p = requirePlayer(ws); if (!p) return;
        return send(ws, { t: 'mailbox', mailbox: zone.mailboxView(p), mailboxCount: p.mailbox.length });
      }

      case 'mailbox_claim': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.claimMailboxItem(p, String(msg.itemId));
        if (!res.ok) send(ws, reject('mailbox_claim', res));
        return;
      }

      case 'mailbox_claim_all': {
        const p = requirePlayer(ws); if (!p) return;
        const res = zone.claimMailboxAll(p);
        send(ws, { t: 'mailbox_claimed', count: res.claimed.length, mailboxCount: res.mailboxCount,
                   mailbox: zone.mailboxView(p) });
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
          t: 'dungeon_created', instance: view, you: zone.selfView(p),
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
        return send(ws, { t: 'dungeon_left', instanceId: inst.id, you: zone.selfView(p) });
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
        return send(ws, { t: 'dungeon_left', instanceId: id, abandoned: true, you: zone.selfView(p) });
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

  function reject(action, res) {
    return { t: 'action_rejected', action, reason: res.reason, required: res.required, level: res.level, cost: res.cost };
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
    dungeons,
    store,
    restoredInstances,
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
      try { dungeons.persistAll(); } catch { /* egal */ }
      for (const s of sessions.values()) if (s.player) persistPlayer(s.player);
      for (const ws of sockets) try { ws.close(); } catch { /* egal */ }
      await new Promise(res => wss.close(res));
    }
  };
}
