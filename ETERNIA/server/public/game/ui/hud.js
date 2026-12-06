/**
 * ETERNIA · game/ui/hud.js
 *
 * Das ständig sichtbare HUD:
 *  - Porträt mit Klasse, Stufe und Erfahrungsring
 *  - Lebens-, Mana- und Ausdauerbalken mit Segmentmarken
 *  - Zielanzeige (Porträt, Stufe, Leben, Auren, Elite/Boss)
 *  - Fertigkeitsleiste mit Abklingzeiten und Tastenbelegung
 *  - Minikarte mit Kompass und Zonennamen
 *  - Ortsanzeige, Uhrzeit, Wetter, Ping
 *  - Chat-Vorschau (drei Zeilen) und Ereignisfeed (Beute, EP)
 *  - Schnellzugriffsknöpfe (Inventar, Charakter, Karte, Questlog)
 *  - Touch-Bedienung: virtueller Stick und Aktionsknöpfe
 *
 * Das HUD liest ausschließlich Zustand, den `game` bereitstellt.
 */
import {
  el, text, clear, fmtNumber, fmtPercent, fmtTime, progressBar,
  attachTooltip, playUi, toast
} from './core.js';
import { CLASSES } from './classes.js';

/**
 * Wie viele Felder die Leiste **zeigt**.
 *
 * Nicht zu verwechseln mit `data/skills.js#ABILITY_SLOTS` (= 4): Das ist die
 * Zahl der Plätze, die der Server kennt — Grundangriff plus drei
 * Klassenfähigkeiten, dazu Serverslot 3 für die Talentfähigkeit. Die Leiste
 * zeigt acht, weil daneben Tränke und künftige Belegungen Platz brauchen.
 *
 * Belegung (siehe `main.js#rebuildAbilities`):
 *   1 Angriff · 2–4 Klassenskills (Server 0–2) · 5 Talentfähigkeit (Server 3)
 *   6–7 weitere Klassenskills (Server 4–5) · 8 Heiltrank (H) · 9 Manatrank (J)
 *   10 frei
 */
const HUD_SLOTS = 10;
const ABILITY_SLOTS = HUD_SLOTS;

export class Hud {
  constructor(game) {
    this.game = game;
    this.root = el('div.hud', { role: 'region', 'aria-label': 'Spielanzeige' });
    this.state = {
      hp: 1, hpMax: 100, mp: 1, mpMax: 100, stamina: 1,
      level: 1, xp: 0, xpNeed: 100, gold: 0, className: 'Krieger',
      target: null, zoneName: 'Ashenfall', placeName: '', hour: 9, weather: 'clear',
      ping: 0, fps: 0, online: 0
    };
    this.elements = {};
    this.abilityNodes = [];
    this.build();
  }

  mount(parent) {
    parent.appendChild(this.root);
    this.applyTouchLayout();
    window.addEventListener('resize', () => this.applyTouchLayout());
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  build() {
    this.root.appendChild(this.buildPlayerFrame());
    this.root.appendChild(this.buildTargetFrame());
    this.root.appendChild(this.buildAbilityBar());
    this.root.appendChild(this.buildMinimap());
    this.root.appendChild(this.buildTopBar());
    this.root.appendChild(this.buildEventFeed());
    this.root.appendChild(this.buildChatPreview());
    this.root.appendChild(this.buildQuickBar());
    this.root.appendChild(this.buildTouchControls());
    this.root.appendChild(this.buildGroupStrip());
  }

  buildPlayerFrame() {
    const frame = el('div.player-frame');
    const portrait = el('div.portrait', { title: 'Charakter (C)' },
      el('div.portrait-img', {}, text('⚔')),
      el('div.level-badge', {}, text('1'))
    );
    portrait.addEventListener('click', () => this.game.ui.openPanel('character'));
    frame.appendChild(portrait);

    const bars = el('div.bars');
    const nameRow = el('div.name-row', {},
      el('span.char-name', {}, text('Wanderer')),
      el('span.char-class', {}, text('Krieger'))
    );
    bars.appendChild(nameRow);

    const hpWrap = el('div.bar-wrap.hp');
    const hpBar = progressBar(1, { color: 'linear-gradient(90deg,#7a1d1d,#d64545)', height: 20, striped: true });
    hpWrap.appendChild(hpBar);
    this.elements.hpFill = hpBar.querySelector('.bar-fill');
    this.elements.hpLabel = el('span.bar-text');
    hpWrap.appendChild(this.elements.hpLabel);
    bars.appendChild(hpWrap);

    const mpWrap = el('div.bar-wrap.mp');
    const mpBar = progressBar(1, { color: 'linear-gradient(90deg,#1d3a7a,#4a8ae0)', height: 14 });
    mpWrap.appendChild(mpBar);
    this.elements.mpFill = mpBar.querySelector('.bar-fill');
    this.elements.mpLabel = el('span.bar-text.small');
    mpWrap.appendChild(this.elements.mpLabel);
    bars.appendChild(mpWrap);

    const xpWrap = el('div.bar-wrap.xp');
    const xpBar = progressBar(0, { color: 'linear-gradient(90deg,#6a5a1a,#e0c060)', height: 8 });
    xpWrap.appendChild(xpBar);
    this.elements.xpFill = xpBar.querySelector('.bar-fill');
    this.elements.xpLabel = el('span.bar-text.tiny');
    xpWrap.appendChild(this.elements.xpLabel);
    bars.appendChild(xpWrap);

    frame.appendChild(bars);
    attachTooltip(frame, () => {
      const s = this.state;
      return el('div.tt-item', {},
        el('div.tt-name', {}, text('Zustand')),
        el('div.tt-stat', {}, text('Leben'), el('strong', {}, text(`${fmtNumber(s.hp)} / ${fmtNumber(s.hpMax)}`))),
        el('div.tt-stat', {}, text('Mana'), el('strong', {}, text(`${fmtNumber(s.mp)} / ${fmtNumber(s.mpMax)}`))),
        el('div.tt-stat', {}, text('Erfahrung'), el('strong', {}, text(`${fmtNumber(s.xp)} / ${fmtNumber(s.xpNeed)}`))),
        el('div.tt-stat', {}, text('Gold'), el('strong', {}, text(fmtNumber(s.gold)))),
        el('div.tt-meta', {}, text(`Stufe ${s.level} · ${s.className}`))
      );
    });
    return frame;
  }

  buildTargetFrame() {
    const frame = el('div.target-frame.hidden');
    const portrait = el('div.portrait.enemy', {}, el('div.portrait-img', {}, text('☠')));
    frame.appendChild(portrait);
    const bars = el('div.bars');
    bars.appendChild(el('div.name-row', {},
      el('span.char-name', {}, text('Ziel')),
      el('span.char-class', {}, text(''))
    ));
    const hpWrap = el('div.bar-wrap.hp');
    const bar = progressBar(1, { color: 'linear-gradient(90deg,#7a1d1d,#d64545)', height: 16 });
    hpWrap.appendChild(bar);
    this.elements.targetFill = bar.querySelector('.bar-fill');
    this.elements.targetLabel = el('span.bar-text');
    hpWrap.appendChild(this.elements.targetLabel);
    bars.appendChild(hpWrap);
    this.elements.targetAuras = el('div.auras');
    bars.appendChild(this.elements.targetAuras);
    frame.appendChild(bars);
    this.elements.targetFrame = frame;
    this.elements.targetName = frame.querySelector('.char-name');
    this.elements.targetSub = frame.querySelector('.char-class');
    this.elements.targetIcon = portrait.querySelector('.portrait-img');
    return frame;
  }

  buildAbilityBar() {
    const bar = el('div.ability-bar', { role: 'toolbar', 'aria-label': 'Fertigkeiten' });
    for (let i = 0; i < ABILITY_SLOTS; i++) {
      const slot = el('button.ability-slot', { type: 'button', dataset: { slot: i } },
        el('span.ability-key', {}, text(String(i === 7 ? '0' : i + 1))),
        el('span.ability-icon', {}, text('·')),
        el('span.ability-cd'),
        el('span.ability-count')
      );
      slot.addEventListener('click', () => this.game.castSlot(i));
      bar.appendChild(slot);
      this.abilityNodes.push(slot);
    }
    return bar;
  }

  buildMinimap() {
    const wrap = el('div.minimap-wrap', { title: 'Karte (M)' });
    const canvas = el('canvas.minimap', { width: 320, height: 320 });
    this.minimapCanvas = canvas;
    this.minimapCtx = canvas.getContext('2d');
    wrap.appendChild(canvas);
    const ring = el('div.minimap-ring');
    wrap.appendChild(ring);
    const compass = el('div.compass', {}, text('N'));
    this.elements.compass = compass;
    wrap.appendChild(compass);
    this.elements.zoneLabel = el('div.zone-label', {}, text('Ashenfall'));
    wrap.appendChild(this.elements.zoneLabel);
    wrap.addEventListener('click', () => this.game.ui.openPanel('map'));
    this.elements.minimapWrap = wrap;
    return wrap;
  }

  buildTopBar() {
    const bar = el('div.top-bar');
    this.elements.timeLabel = el('span.top-item.time', { title: 'Uhrzeit' }, text('09:00'));
    this.elements.weatherLabel = el('span.top-item.weather', { title: 'Wetter' }, text('Klar'));
    this.elements.placeLabel = el('span.top-item.place', {}, text(''));
    this.elements.onlineLabel = el('span.top-item.online', { title: 'Spieler online' }, text('1'));
    this.elements.pingLabel = el('span.top-item.ping', { title: 'Verbindung' }, text('— ms'));
    this.elements.fpsLabel = el('span.top-item.fps', { title: 'Bilder pro Sekunde' });
    bar.append(
      this.elements.placeLabel,
      el('span.top-sep'),
      this.elements.timeLabel,
      this.elements.weatherLabel,
      el('span.top-spacer'),
      this.elements.onlineLabel,
      this.elements.pingLabel,
      this.elements.fpsLabel
    );
    return bar;
  }

  /**
   * Gruppenleiste über dem Ereignisfeed: Name, Klasse, Leben.
   * Sie ist absichtlich schmal und nur sichtbar, wenn es eine Gruppe gibt —
   * allein braucht niemand eine Liste mit einer Zeile.
   */
  buildGroupStrip() {
    this.elements.groupStrip = el('div.group-strip');
    return this.elements.groupStrip;
  }

  /**
   * Gruppenmitglieder setzen (aus `group.js#buildSummary` bzw. `group_update`).
   * @param {Array<{name,cls,role,hp,hpMax,leader,online}>|null} members
   */
  setGroup(members) {
    const host = this.elements.groupStrip;
    if (!host) return;
    clear(host);
    if (!members || members.length < 2) {
      host.classList.add('is-hidden');
      this.state.group = null;
      return;
    }
    host.classList.remove('is-hidden');
    this.state.group = members;
    for (const m of members) {
      const pct = m.hp != null && m.hpMax ? Math.max(0, Math.min(1, m.hp / m.hpMax)) : 1;
      host.appendChild(el('div.group-member' + (m.leader ? '.is-leader' : '') + (m.online === false ? '.is-offline' : ''), {
        title: `${m.name}${m.leader ? ' (Anführer)' : ''}${m.role ? ' · ' + m.role : ''}`
      },
        el('span.group-class', { style: { color: m.role?.color || '#cfe8ff' } }, text(classIcon(m.cls))),
        el('span.group-name', {}, text(m.leader ? '★ ' + m.name : m.name)),
        el('span.group-hp', {},
          el('span.group-hp-fill', { style: { width: (pct * 100) + '%' } }))
      ));
    }
  }

  buildEventFeed() {
    this.elements.eventFeed = el('div.event-feed', { 'aria-live': 'polite' });
    return this.elements.eventFeed;
  }

  buildChatPreview() {
    const wrap = el('div.chat-preview');
    this.elements.chatLines = el('div.chat-lines');
    const input = el('input.chat-input', {
      type: 'text', placeholder: 'Enter zum Schreiben …', maxLength: 200,
      on: {
        focus: () => { this.game.uiState.chatFocused = true; },
        blur: () => { this.game.uiState.chatFocused = false; },
        keydown: (e) => {
          if (e.key === 'Enter') {
            const v = input.value.trim();
            if (v) this.game.sendChat(v);
            input.value = '';
            input.blur();
          } else if (e.key === 'Escape') {
            input.value = '';
            input.blur();
          }
        }
      }
    });
    wrap.append(this.elements.chatLines, input);
    this.elements.chatInput = input;
    return wrap;
  }

  buildQuickBar() {
    const bar = el('div.quick-bar');
    const buttons = [
      { id: 'character', icon: '👤', label: 'Charakter', key: 'C' },
      { id: 'inventory', icon: '🎒', label: 'Inventar', key: 'I' },
      { id: 'talents', icon: '✦', label: 'Talente', key: 'T' },
      { id: 'questlog', icon: '📜', label: 'Quests', key: 'L' },
      { id: 'map', icon: '🗺', label: 'Karte', key: 'M' },
      { id: 'professions', icon: '🔨', label: 'Berufe', key: 'B' },
      { id: 'social', icon: '👥', label: 'Gruppe', key: 'G' },
      { id: 'settings', icon: '⚙', label: 'Einstellungen', key: 'O' }
    ];
    for (const b of buttons) {
      const node = el('button.quick-btn', {
        type: 'button', 'aria-label': b.label, title: `${b.label} (${b.key})`,
        on: { click: () => { playUi('click'); this.game.ui.openPanel(b.id); } }
      }, text(b.icon), el('span.quick-key', {}, text(b.key)));
      bar.appendChild(node);
    }
    return bar;
  }

  buildTouchControls() {
    const wrap = el('div.touch-controls');
    const stick = el('div.touch-stick', {},
      el('div.touch-stick-base'),
      el('div.touch-stick-knob')
    );
    this.elements.touchStick = stick;
    this.elements.touchKnob = stick.querySelector('.touch-stick-knob');

    const actions = el('div.touch-actions');
    const defs = [
      { action: 'attack', icon: '⚔', cls: 'primary' },
      { action: 'jump', icon: '⤒' },
      { action: 'interact', icon: '✋' },
      { action: 'dodge', icon: '💨' }
    ];
    for (const d of defs) {
      const b = el('button.touch-btn' + (d.cls ? '.' + d.cls : ''), {
        type: 'button', 'aria-label': d.action,
        on: {
          pointerdown: (e) => { e.preventDefault(); this.game.input.setVirtual(d.action, true); },
          pointerup: () => this.game.input.setVirtual(d.action, false),
          pointerleave: () => this.game.input.setVirtual(d.action, false)
        }
      }, text(d.icon));
      actions.appendChild(b);
    }
    wrap.append(stick, actions);
    return wrap;
  }

  applyTouchLayout() {
    const touch = matchMedia('(pointer: coarse)').matches || window.innerWidth < 900;
    this.root.classList.toggle('is-touch', touch);
    this.elements.minimapWrap.classList.toggle('small', window.innerWidth < 700);
  }

  /* ---------------------------------------------------------
     Zustand übernehmen
     --------------------------------------------------------- */

  setPlayer(player) {
    if (!player) return;
    const s = this.state;
    s.hp = player.hp ?? s.hp;
    s.hpMax = player.hpMax ?? s.hpMax;
    s.mp = player.mp ?? s.mp;
    s.mpMax = player.mpMax ?? s.mpMax;
    s.level = player.level ?? s.level;
    s.xp = player.xp ?? s.xp;
    s.xpNeed = player.xpNeed ?? s.xpNeed;
    s.gold = player.gold ?? s.gold;
    s.className = CLASSES[player.class]?.name || player.className || s.className;

    const nameEl = this.root.querySelector('.char-name');
    if (nameEl && player.name) nameEl.textContent = player.name;
    const classEl = this.root.querySelector('.char-class');
    if (classEl) classEl.textContent = s.className;
    const levelBadge = this.root.querySelector('.level-badge');
    if (levelBadge) levelBadge.textContent = String(s.level);

    this.elements.hpFill.style.width = `${(s.hp / Math.max(1, s.hpMax)) * 100}%`;
    this.elements.hpLabel.textContent = `${fmtNumber(s.hp)} / ${fmtNumber(s.hpMax)}`;
    this.elements.mpFill.style.width = `${(s.mp / Math.max(1, s.mpMax)) * 100}%`;
    this.elements.mpLabel.textContent = `${fmtNumber(s.mp)} / ${fmtNumber(s.mpMax)}`;
    this.elements.xpFill.style.width = `${(s.xp / Math.max(1, s.xpNeed)) * 100}%`;
    this.elements.xpLabel.textContent = `EP ${fmtNumber(s.xp)} / ${fmtNumber(s.xpNeed)}`;
  }

  setTarget(target) {
    const frame = this.elements.targetFrame;
    if (!target) {
      frame.classList.add('hidden');
      return;
    }
    frame.classList.remove('hidden');
    this.elements.targetName.textContent = target.name || 'Ziel';
    const parts = [];
    if (target.level) parts.push('Stufe ' + target.level);
    if (target.elite) parts.push('Elite');
    if (target.boss) parts.push('Boss');
    if (target.hostile === false) parts.push('freundlich');
    this.elements.targetSub.textContent = parts.join(' · ');
    this.elements.targetIcon.textContent = target.icon || '☠';
    const pct = target.hp != null && target.hpMax ? target.hp / target.hpMax : 1;
    this.elements.targetFill.style.width = (pct * 100) + '%';
    this.elements.targetFill.style.background = pct > 0.5
      ? 'linear-gradient(90deg,#3f7a1d,#7ad63a)'
      : pct > 0.25 ? 'linear-gradient(90deg,#7a6a1d,#e0c040)' : 'linear-gradient(90deg,#7a1d1d,#d64545)';
    this.elements.targetLabel.textContent = `${fmtNumber(target.hp || 0)} / ${fmtNumber(target.hpMax || 0)}`;

    clear(this.elements.targetAuras);
    for (const aura of target.auras || []) {
      this.elements.targetAuras.appendChild(el('span.aura', { title: aura.label }, text(aura.icon || '✦')));
    }
  }

  setZone(zoneName, placeName) {
    this.elements.zoneLabel.textContent = zoneName;
    this.elements.placeLabel.textContent = placeName ? `${zoneName} — ${placeName}` : zoneName;
    this.state.zoneName = zoneName;
    this.state.placeName = placeName;
  }

  setEnvironment({ hour, weather, ping, fps, online }) {
    if (hour != null) {
      this.elements.timeLabel.textContent = fmtTime(hour);
      this.state.hour = hour;
    }
    if (weather) {
      const map = {
        clear: '☀ Klar', cloudy: '☁ Bewölkt', rain: '🌧 Regen',
        storm: '⛈ Sturm', snow: '❄ Schnee', ash: '🌫 Asche'
      };
      this.elements.weatherLabel.textContent = map[weather] || weather;
      this.state.weather = weather;
    }
    if (ping != null) {
      this.elements.pingLabel.textContent = `${Math.round(ping)} ms`;
      this.elements.pingLabel.style.color = ping < 80 ? '#8fd68f' : ping < 180 ? '#e0c060' : '#e07a5a';
      this.state.ping = ping;
    }
    if (fps != null) {
      this.elements.fpsLabel.textContent = `${Math.round(fps)} fps`;
      this.state.fps = fps;
    }
    if (online != null) {
      this.elements.onlineLabel.textContent = `👥 ${online}`;
      this.state.online = online;
    }
  }

  /* ---------------------------------------------------------
     Fertigkeiten
     --------------------------------------------------------- */

  /**
   * Tastenbeschriftung der Leiste setzen (leerer Text = kein Kürzel).
   * Wird von `main.js#rebuildAbilities` aufgerufen, damit Taste und Wirkung
   * zusammenpassen — die Leiste zeigt acht Felder, der Server kennt vier.
   */
  setAbilityKeys(keys) {
    for (let i = 0; i < this.abilityNodes.length; i++) {
      const keyEl = this.abilityNodes[i].querySelector('.ability-key');
      if (keyEl) keyEl.textContent = keys[i] ?? '';
    }
  }

  setAbilities(list) {
    this.abilities = list;
    for (let i = 0; i < ABILITY_SLOTS; i++) {
      const node = this.abilityNodes[i];
      const ability = list[i];
      const iconEl = node.querySelector('.ability-icon');
      const countEl = node.querySelector('.ability-count');
      if (!ability) {
        node.classList.add('empty');
        iconEl.textContent = '·';
        countEl.textContent = '';
        continue;
      }
      node.classList.remove('empty');
      iconEl.textContent = ability.icon || '✦';
      countEl.textContent = ability.cost ? String(ability.cost) : '';
      node.title = `${ability.name}${ability.cost ? ` (${ability.cost} Mana)` : ''}\n${ability.desc || ''}`;
      node.classList.toggle('unusable', ability.usable === false);
    }
  }

  setCooldowns(cooldowns) {
    if (!cooldowns) return;
    for (let i = 0; i < ABILITY_SLOTS; i++) {
      const cd = cooldowns[i];
      const node = this.abilityNodes[i];
      if (!node) continue;
      const cdEl = node.querySelector('.ability-cd');
      if (!cd || cd.remaining <= 0) {
        cdEl.style.height = '0%';
        cdEl.textContent = '';
      } else {
        const pct = Math.min(1, cd.remaining / Math.max(0.001, cd.total));
        cdEl.style.height = (pct * 100) + '%';
        cdEl.textContent = cd.remaining > 1 ? String(Math.ceil(cd.remaining)) : cd.remaining.toFixed(1);
      }
    }
  }

  /* ---------------------------------------------------------
     Ereignisfeed und Chat
     --------------------------------------------------------- */

  pushEvent(entry) {
    const line = el('div.event' + (entry.kind ? '.ev-' + entry.kind : ''),
      el('span.event-icon', {}, text(entry.icon || '•')),
      el('span.event-text', {}, text(entry.text))
    );
    this.elements.eventFeed.prepend(line);
    requestAnimationFrame(() => line.classList.add('is-in'));
    const max = 7;
    while (this.elements.eventFeed.children.length > max) {
      this.elements.eventFeed.lastChild.remove();
    }
    setTimeout(() => {
      line.classList.add('is-fading');
      setTimeout(() => line.remove(), 600);
    }, 9000);
  }

  pushChat(message) {
    const line = el('div.chat-line', {},
      el('span.chat-channel', { style: { color: message.color || '#9ad0ff' } }, text(message.channel || '')),
      el('span.chat-author', {}, text(message.author ? message.author + ': ' : '')),
      el('span.chat-text', {}, text(message.text))
    );
    const lines = this.elements.chatLines;
    lines.appendChild(line);
    while (lines.children.length > 4) lines.firstChild.remove();
    setTimeout(() => line.classList.add('is-fading'), 12000);
    setTimeout(() => line.remove(), 13000);
  }

  /* ---------------------------------------------------------
     Minikarte
     --------------------------------------------------------- */

  drawMinimap(data) {
    const ctx = this.minimapCtx;
    if (!ctx || !data) return;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const cx = W / 2;
    const cy = H / 2;
    clearCanvas(ctx, W, H);

    // Hintergrund (Biomfarbe)
    ctx.fillStyle = data.bgColor || '#25301f';
    ctx.beginPath();
    ctx.arc(cx, cy, W / 2 - 4, 0, Math.PI * 2);
    ctx.fill();

    // Höhenlinien / Wege
    if (data.paths) {
      ctx.strokeStyle = 'rgba(200,180,140,0.45)';
      ctx.lineWidth = 6;
      for (const path of data.paths) {
        ctx.beginPath();
        path.forEach((p, i) => {
          const [x, y] = worldToMini(p, data);
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    }

    // Gebäude / Orte
    for (const p of data.points || []) {
      const [x, y] = worldToMini(p, data);
      ctx.fillStyle = p.color || '#d8c890';
      ctx.beginPath();
      ctx.arc(x, y, p.size || 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Gegner
    for (const e of data.enemies || []) {
      const [x, y] = worldToMini(e, data);
      ctx.fillStyle = e.boss ? '#ff4a4a' : e.elite ? '#ff9a3a' : '#d64545';
      ctx.beginPath();
      ctx.arc(x, y, e.boss ? 8 : 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spieler
    const [px, py] = worldToMini(data.player, data);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(data.playerFacing || 0);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1a2a3a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Kompassnadel
    this.elements.compass.style.transform = `rotate(${-(data.cameraYaw || 0) * 180 / Math.PI}deg)`;
  }

  getMinimapCanvas() {
    return this.minimapCanvas;
  }

  /* ---------------------------------------------------------
     Animation / Update
     --------------------------------------------------------- */

  update(dt) {
    // Lebensbalken pulsieren bei niedrigem Leben
    const s = this.state;
    if (s.hp / Math.max(1, s.hpMax) < 0.25) {
      this.root.classList.add('low-health');
    } else {
      this.root.classList.remove('low-health');
    }
  }

  setVisible(visible) {
    this.root.classList.toggle('is-hidden', !visible);
  }
}

function classIcon(classId) {
  return CLASSES[classId]?.icon || '•';
}

function worldToMini(p, data) {
  const W = 320, H = 320;
  const scale = (W / 2 - 20) / (data.range || 60);
  const dx = (p.x - data.player.x) * scale;
  const dz = (p.z - data.player.z) * scale;
  const cos = Math.cos(-(data.cameraYaw || 0));
  const sin = Math.sin(-(data.cameraYaw || 0));
  return [W / 2 + dx * cos - dz * sin, H / 2 + dx * sin + dz * cos];
}

function clearCanvas(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
}
