/**
 * ETERNIA · game/net/client.js
 *
 * WebSocket-Verbindung zum autoritativen Server (`/ws`).
 *
 * Aufgaben:
 *  - Verbinden, Anmelden (login/register/resume), Charakter wählen
 *  - Nachrichten senden (nur Absichten: bewegen, angreifen, benutzen …)
 *  - Nachrichten empfangen und an Zuhörer verteilen
 *  - Wiederverbindung mit Backoff, Ping-Messung, Sende-Warteschlange
 *
 * Das Protokoll ist 1:1 das des Servers (`server/src/server.js`), damit
 * Web-Client, Unity-Client und Server dieselben Nachrichten sprechen.
 *
 * Grundsatz: Der Client entscheidet nichts. Er sendet, was der Spieler tun
 * will, und zeigt, was der Server antwortet.
 */

const RECONNECT_DELAYS = [500, 1000, 2000, 4000, 8000, 15000];

export class NetClient {
  constructor(options = {}) {
    this.url = options.url || defaultWsUrl();
    this.ws = null;
    this.state = 'idle'; // idle | connecting | open | closed
    this.token = null;
    this.account = null;
    this.characterId = null;
    this.handlers = new Map();
    this.queue = [];
    this.ping = 0;
    this.lastPingSent = 0;
    this.reconnectAttempt = 0;
    this.autoReconnect = options.autoReconnect !== false;
    this.shouldReconnect = true;
    this.latencySamples = [];
    this.messagesIn = 0;
    this.messagesOut = 0;
    this.lastMessageAt = 0;
    this.onStatus = options.onStatus || (() => { });
    this.pingTimer = null;
    this.reconnectTimer = null;
  }

  /* ---------------------------------------------------------
     Verbindung
     --------------------------------------------------------- */

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.setState('connecting');
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (e) {
      this.setState('closed', { reason: e.message });
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.setState('open');
      this.reconnectAttempt = 0;
      this.flushQueue();
      this.startPing();
      // Wenn eine Sitzung bekannt ist: fortsetzen (Reconnect)
      if (this.token) this.send({ t: 'resume', token: this.token });
    };

    ws.onmessage = (event) => {
      this.messagesIn++;
      this.lastMessageAt = Date.now();
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        this.measurePing(msg.time);
        return;
      }
      if (msg.t === 'welcome') {
        this.token = msg.token;
        this.account = msg.account;
      }
      this.emit(msg.t, msg);
      this.emit('*', msg);
    };

    ws.onclose = (event) => {
      this.stopPing();
      this.setState('closed', { code: event.code });
      if (this.shouldReconnect && this.autoReconnect) this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose folgt; hier nur Zustand melden
      this.emit('socket_error', {});
    };
  }

  disconnect() {
    this.shouldReconnect = false;
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try { this.ws.close(1000, 'bye'); } catch { }
    }
    this.ws = null;
    this.setState('idle');
  }

  scheduleReconnect() {
    if (!this.shouldReconnect) return;
    const delay = RECONNECT_DELAYS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS.length - 1)];
    this.reconnectAttempt++;
    this.setState('closed', { retryIn: delay });
    this.reconnectTimer = setTimeout(() => {
      if (this.shouldReconnect) this.connect();
    }, delay);
  }

  setState(state, extra = {}) {
    this.state = state;
    this.onStatus(state, extra);
  }

  get isOpen() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  /* ---------------------------------------------------------
     Senden
     --------------------------------------------------------- */

  send(msg) {
    this.messagesOut++;
    if (this.isOpen) {
      try {
        this.ws.send(JSON.stringify(msg));
        return true;
      } catch {
        this.queue.push(msg);
        return false;
      }
    }
    if (this.queue.length < 200) this.queue.push(msg);
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) this.connect();
    return false;
  }

  flushQueue() {
    const pending = this.queue.splice(0, this.queue.length);
    for (const msg of pending) this.send(msg);
  }

  /* ---------------------------------------------------------
     Ping
     --------------------------------------------------------- */

  startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (!this.isOpen) return;
      this.lastPingSent = Date.now();
      this.send({ t: 'ping' });
    }, 3000);
  }

  stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  measurePing(serverTime) {
    if (!this.lastPingSent) return;
    const rtt = Date.now() - this.lastPingSent;
    this.latencySamples.push(rtt);
    if (this.latencySamples.length > 8) this.latencySamples.shift();
    this.ping = this.latencySamples.reduce((a, b) => a + b, 0) / this.latencySamples.length;
    this.serverClockOffset = serverTime - (Date.now() - rtt / 2);
  }

  /* ---------------------------------------------------------
     Ereignisse
     --------------------------------------------------------- */

  on(type, handler) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(handler);
    return () => {
      const list = this.handlers.get(type) || [];
      const i = list.indexOf(handler);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit(type, payload) {
    const list = this.handlers.get(type);
    if (!list) return;
    for (const handler of list) {
      try {
        handler(payload);
      } catch (e) {
        console.error('[net] Handler-Fehler für', type, e);
      }
    }
  }

  /* ---------------------------------------------------------
     Anmeldung
     --------------------------------------------------------- */

  register(username, password) {
    this.send({ t: 'register', username, password });
  }

  login(username, password) {
    this.send({ t: 'login', username, password });
  }

  resume(token) {
    this.token = token;
    this.send({ t: 'resume', token });
  }

  createCharacter(name, cls) {
    this.send({ t: 'create_character', name, cls });
  }

  selectCharacter(characterId) {
    this.characterId = characterId;
    this.send({ t: 'select_character', characterId });
  }

  /* ---------------------------------------------------------
     Spielaktionen (nur Absichten)
     --------------------------------------------------------- */

  move(x, z, dt = 100) {
    this.send({ t: 'move', x, z, dt });
  }

  attack() {
    this.send({ t: 'attack' });
  }

  skill(slot) {
    this.send({ t: 'skill', slot });
  }

  potion(kind) {
    this.send({ t: 'potion', kind });
  }

  respawn() {
    this.send({ t: 'respawn' });
  }

  chat(text, channel = 'world') {
    this.send({ t: 'chat', channel, text });
  }

  /* Inventar */
  equip(index) { this.send({ t: 'inv_equip', index }); }
  unequip(slot) { this.send({ t: 'inv_unequip', slot }); }
  moveItem(from, to) { this.send({ t: 'inv_move', from, to }); }
  splitStack(index, amount) { this.send({ t: 'inv_split', index, amount }); }
  dropItem(index) { this.send({ t: 'inv_drop', index }); }
  sellItem(index) { this.send({ t: 'inv_sell', index }); }
  sellEquipped(slot) { this.send({ t: 'inv_sell_equipped', slot }); }
  sortInventory() { this.send({ t: 'inv_sort' }); }
  setFilter(filter) { this.send({ t: 'inv_filter', filter }); }
  useItem(index) { this.send({ t: 'inv_use', index }); }
  repairAll() { this.send({ t: 'inv_repair' }); }

  /* Quests */
  acceptQuest(questId) { this.send({ t: 'quest_accept', questId }); }
  completeQuest(questId) { this.send({ t: 'quest_complete', questId }); }

  /* Gruppe */
  groupInvite(target) { this.send({ t: 'group_invite', target }); }
  groupLeave() { this.send({ t: 'group_leave' }); }

  /* Postfach */
  mailboxView() { this.send({ t: 'mailbox_view' }); }
  mailboxClaim(id) { this.send({ t: 'mailbox_claim', id }); }
  mailboxClaimAll() { this.send({ t: 'mailbox_claim_all' }); }

  /* Verliese */
  dungeonList() { this.send({ t: 'dungeon_list' }); }
  dungeonCreate(id, difficulty, size) { this.send({ t: 'dungeon_create', content: id, difficulty, size }); }
  dungeonReady() { this.send({ t: 'dungeon_ready' }); }
  dungeonStart() { this.send({ t: 'dungeon_start' }); }
  dungeonLeave() { this.send({ t: 'dungeon_leave' }); }
  dungeonAbandon() { this.send({ t: 'dungeon_abandon' }); }

  /* Auktion */
  auctionBid(id, amount) { this.send({ t: 'auction_bid', auctionId: id, amount }); }
  auctionBuyout(id) { this.send({ t: 'auction_buyout', auctionId: id }); }
  auctionCreate(payload) { this.send({ t: 'auction_create', ...payload }); }
  auctionCancel(id) { this.send({ t: 'auction_cancel', auctionId: id }); }

  /* Bank */
  bankDeposit(index, bankSlot) { this.send({ t: 'bank_deposit', index, bankSlot }); }
  bankWithdraw(bankSlot) { this.send({ t: 'bank_withdraw', bankSlot }); }
  bankDepositGold(amount) { this.send({ t: 'bank_deposit_gold', amount }); }
  bankWithdrawGold(amount) { this.send({ t: 'bank_withdraw_gold', amount }); }
  bankExpand() { this.send({ t: 'bank_expand' }); }

  /* Talente & Sockel (Zyklus 6/7) */
  learnTalent(talentId) { this.send({ t: 'talent_learn', talentId }); }
  chooseSpec(specId) { this.send({ t: 'talent_spec', specId }); }
  respecTalents() { this.send({ t: 'talent_respec' }); }
  insertGem(uid, index, gemId) { this.send({ t: 'socket_insert', uid, index, gemId }); }
  removeGem(uid, index) { this.send({ t: 'socket_remove', uid, index }); }

  /* Berufe */
  gather(nodeId) { this.send({ t: 'gather', nodeId }); }
  craft(recipeId, amount = 1) { this.send({ t: 'craft', recipeId, amount }); }
  learnProfession(profession) { this.send({ t: 'profession_learn', profession }); }

  /* Erfolge */
  achievementsView() { this.send({ t: 'achievements_view' }); }

  /* Gilde */
  guildView() { this.send({ t: 'guild_view' }); }

  /* Arena */
  arenaQueue(format) { this.send({ t: 'arena_queue', format }); }
  arenaLeaveQueue() { this.send({ t: 'arena_leave' }); }
}

/**
 * Ermittelt die WebSocket-Adresse aus der aktuellen Seite. Wichtig für die
 * Vorschau-Umgebung: dort läuft der Server hinter einem Proxy, also niemals
 * localhost hartkodieren.
 */
export function defaultWsUrl() {
  if (typeof window === 'undefined') return 'ws://localhost:8080/ws';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

/**
 * Kleiner Warteschlangen-Helfer: drosselt Nachrichten, damit Bewegung nicht
 * 60-mal pro Sekunde gesendet wird. Der Server erwartet ~10 Nachrichten/s
 * (TICK_RATE).
 */
export class MoveThrottle {
  constructor(net, intervalMs = 100) {
    this.net = net;
    this.interval = intervalMs;
    this.lastSent = 0;
    this.pending = null;
    this.lastX = null;
    this.lastZ = null;
  }

  push(x, z) {
    this.pending = { x, z };
    const now = performance.now();
    if (now - this.lastSent >= this.interval) this.flush(now);
  }

  flush(now = performance.now()) {
    if (!this.pending) return;
    const { x, z } = this.pending;
    this.pending = null;
    if (this.lastX !== null && Math.hypot(x - this.lastX, z - this.lastZ) < 0.02) return;
    // `dt` ist die Zeit **seit dem letzten Paket** — und genau die prüft der
    // Server gegen die zurückgelegte Strecke. Vorher stand hier
    // `now - this.lastSent`, was beim allerersten Paket `lastSent = 0` ergab
    // und damit 400 ms (das Maximum) — der Server erlaubte dann einen
    // Riesenschritt, lehnte den nächsten aber ab, weil dort wieder eine
    // kurze Zeit stand. Jetzt: gemessene Zeit, mindestens ein Tick.
    const elapsed = this.lastSent ? now - this.lastSent : this.interval;
    const dt = Math.max(20, Math.min(400, elapsed));
    this.lastSent = now;
    this.lastX = x;
    this.lastZ = z;
    this.net.move(round2(x), round2(z), Math.round(dt));
  }
}

function round2(v) {
  return Math.round(v * 100) / 100;
}
