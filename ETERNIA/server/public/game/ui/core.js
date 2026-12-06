/**
 * ETERNIA · game/ui/core.js
 *
 * Grundgerüst für alle Fenster: DOM-Helfer, Fensterverwaltung, Ziehen,
 * Verschieben von Gegenständen (Drag & Drop), Tooltip-Anker, Tastatur-
 * fokus, Barrierefreiheit (Rollen/aria) und Animationen.
 *
 * Regeln, die hier gelten (und überall eingehalten werden müssen):
 *  - Kein innerHTML mit Daten aus dem Netz (nur mit geprüften Texten).
 *    Texte laufen über `text()`; Elemente werden mit `el()` gebaut.
 *  - Kein Layout-Sprung: Fenster merken ihre Position pro Nutzer.
 *  - Alle Größen in `rem`/`%`, damit Handy und Desktop funktionieren.
 */

/* =========================================================
   DOM-Helfer
   ========================================================= */

/**
 * Element erzeugen.
 * @param {string} tag  z. B. 'div.karte.gross#id'
 * @param {object} attrs
 * @param {...(Node|string|Array)} children
 */
export function el(tag, attrs = {}, ...children) {
  const [nameAndClasses, id] = tag.split('#');
  const [name, ...classes] = nameAndClasses.split('.');
  const node = document.createElement(name || 'div');
  if (id) node.id = id;
  if (classes.length) node.className = classes.join(' ');

  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') {
      node.className = (node.className ? node.className + ' ' : '') + value;
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(node.style, value);
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key === 'on') {
      for (const [evt, fn] of Object.entries(value)) node.addEventListener(evt, fn);
    } else if (key.startsWith('aria-') || key === 'role' || key === 'tabindex') {
      node.setAttribute(key, value === true ? 'true' : String(value));
    } else if (key === 'html') {
      node.innerHTML = value; // nur mit statischem, geprüftem Markup!
    } else if (key in node && key !== 'list' && typeof value !== 'object') {
      try { node[key] = value; } catch { node.setAttribute(key, String(value)); }
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child);
  }
  return node;
}

/** Textknoten sicher einsetzen. */
export function text(value) {
  return document.createTextNode(value == null ? '' : String(value));
}

/** Element leeren. */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/** Kurzschreibweisen. */
export const div = (cls, ...children) => el('div' + (cls ? '.' + cls : ''), {}, ...children);
export const span = (cls, ...children) => el('span' + (cls ? '.' + cls : ''), {}, ...children);
export const btn = (label, onClick, cls = '') => el('button' + (cls ? '.' + cls : ''), {
  type: 'button', on: { click: onClick }
}, text(label));

export function svgIcon(path, size = 20, color = 'currentColor') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', color);
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  svg.appendChild(p);
  return svg;
}

/* =========================================================
   Zahlen- und Textformatierung (deutsch)
   ========================================================= */

export function fmtNumber(n) {
  if (n == null || Number.isNaN(n)) return '–';
  return Math.round(n).toLocaleString('de-DE');
}

export function fmtGold(n) {
  return fmtNumber(n) + ' G';
}

export function fmtPercent(p) {
  return (p * 100).toFixed(p < 0.1 ? 1 : 0) + ' %';
}

export function fmtDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m}:${String(sec).padStart(2, '0')} min`;
  return `${sec} s`;
}

export function fmtTime(hour) {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

export function fmtAgo(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} min`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} h`;
  return `vor ${Math.floor(s / 86400)} Tagen`;
}

/* =========================================================
   Töne (UI-Klänge)
   ========================================================= */

let uiSound = null;
export function bindUiSound(fn) {
  uiSound = fn;
}
export function playUi(name) {
  if (uiSound) uiSound(name, 'ui');
}

/* =========================================================
   Fenster
   ========================================================= */

const STORAGE_KEY = 'eternia.ui.layout';

/** Alle offenen Fenster: id → Panel */
export const panels = new Map();

/**
 * Basisklasse für Fenster. Unterklassen setzen `title`, `icon`, `size`
 * und implementieren `render()`.
 */
export class Panel {
  constructor(game, options = {}) {
    this.game = game;
    this.id = options.id || this.constructor.name.toLowerCase();
    this.title = options.title || 'Fenster';
    this.icon = options.icon || '▣';
    this.size = options.size || 'medium';  // small | medium | large | full
    this.draggable = options.draggable !== false;
    this.closable = options.closable !== false;
    this.open = false;
    this.root = null;
    this.body = null;
    this.headEl = null;
    this._drag = null;
    this.ondata = null;
    /**
     * Kennung unter der das Fenster in `ui.instances` liegt, wenn sie von
     * `this.id` abweicht — Händlerfenster heißen `vendor-<npcId>`, ihr
     * Panel-Typ ist aber `vendor`. Ohne dieses Feld findet `refresh('vendor')`
     * sie nicht.
     */
    this.instanceId = options.instanceId || null;
  }

  mount(parent) {
    if (this.root) return this.root;

    this.root = el('section.panel', {
      role: 'dialog',
      'aria-label': this.title,
      'aria-hidden': 'true',
      dataset: { panel: this.id }
    });

    this.headEl = el('header.panel-head', {
      on: { pointerdown: (e) => this._startDrag(e) }
    },
      el('span.panel-icon', {}, text(this.icon)),
      el('h2.panel-title', {}, text(this.title)),
      el('div.panel-head-actions', {},
        this.closable ? el('button.panel-close', {
          type: 'button', 'aria-label': 'Schließen', title: 'Schließen (Esc)',
          on: { click: () => this.close() }
        }, text('✕')) : null
      )
    );

    this.body = el('div.panel-body');
    this.root.appendChild(this.headEl);
    this.root.appendChild(this.body);
    this.root.classList.add('size-' + this.size);

    parent.appendChild(this.root);
    this.restorePosition();
    panels.set(this.id, this);
    return this.root;
  }

  show() {
    if (!this.root) this.mount(this.game.uiRoot);
    this.render();
    this.root.classList.add('is-open');
    this.root.setAttribute('aria-hidden', 'false');
    this.open = true;
    playUi('open');
    this.game.uiState.openPanel = this.id;
  }

  close() {
    if (!this.root) return;
    this.root.classList.remove('is-open');
    this.root.setAttribute('aria-hidden', 'true');
    this.open = false;
    playUi('close');
    if (this.game.uiState.openPanel === this.id) this.game.uiState.openPanel = null;
    this.savePosition();
  }

  toggle() {
    this.open ? this.close() : this.show();
  }

  /** Unterklassen überschreiben. */
  render() { }

  setTitle(t) {
    this.title = t;
    if (this.headEl) this.headEl.querySelector('.panel-title').textContent = t;
  }

  /* ---- Ziehen ---- */

  _startDrag(e) {
    if (!this.draggable || e.button !== 0) return;
    if (e.target.closest('button')) return;
    const rect = this.root.getBoundingClientRect();
    this._drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top, moved: false };
    this.root.classList.add('is-dragging');
    const move = (ev) => {
      if (!this._drag) return;
      const x = ev.clientX - this._drag.dx;
      const y = ev.clientY - this._drag.dy;
      this.root.style.left = Math.max(0, Math.min(window.innerWidth - 120, x)) + 'px';
      this.root.style.top = Math.max(0, Math.min(window.innerHeight - 60, y)) + 'px';
      this.root.style.right = 'auto';
      this.root.style.bottom = 'auto';
      this._drag.moved = true;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.root.classList.remove('is-dragging');
      this.savePosition();
      this._drag = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  savePosition() {
    if (!this.root) return;
    try {
      const layout = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      layout[this.id] = {
        left: this.root.style.left,
        top: this.root.style.top,
        open: this.open
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch { }
  }

  restorePosition() {
    try {
      const layout = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      const saved = layout[this.id];
      if (saved && saved.left) {
        this.root.style.left = saved.left;
        this.root.style.top = saved.top;
        this.root.style.right = 'auto';
      }
    } catch { }
  }

  static clearLayout() {
    try { localStorage.removeItem(STORAGE_KEY); } catch { }
  }
}

/* =========================================================
   Tooltip
   ========================================================= */

let tooltipEl = null;
let tooltipTimer = null;

export function ensureTooltip() {
  if (tooltipEl) return tooltipEl;
  tooltipEl = el('div.tooltip', { role: 'tooltip', 'aria-hidden': 'true' });
  document.body.appendChild(tooltipEl);
  return tooltipEl;
}

/**
 * Tooltip an ein Element hängen.
 * `content` darf eine Funktion sein, die den aktuellen Inhalt liefert.
 */
export function attachTooltip(node, content, options = {}) {
  const tip = ensureTooltip();
  let showTimer = null;

  const open = () => {
    const data = typeof content === 'function' ? content() : content;
    if (!data) return;
    clear(tip);
    if (typeof data === 'string') tip.appendChild(text(data));
    else tip.appendChild(data);
    tip.classList.add('is-visible');
    tip.setAttribute('aria-hidden', 'false');
    position(node, tip, options);
  };

  const close = () => {
    clearTimeout(showTimer);
    tip.classList.remove('is-visible');
    tip.setAttribute('aria-hidden', 'true');
  };

  const enter = () => {
    clearTimeout(showTimer);
    showTimer = setTimeout(open, options.delay ?? 220);
  };

  node.addEventListener('pointerenter', enter);
  node.addEventListener('pointerdown', enter);
  node.addEventListener('pointerleave', close);
  node.addEventListener('blur', close);
  node.addEventListener('pointerup', () => {
    if (options.tapOnly) setTimeout(close, options.tapDuration ?? 2600);
  });
  return { open, close, node };
}

function position(anchor, tip, options) {
  const rect = anchor.getBoundingClientRect();
  tip.style.visibility = 'hidden';
  tip.style.left = '0px';
  tip.style.top = '0px';
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let x = rect.left + rect.width / 2 - tw / 2;
  let y = rect.top - th - 10;
  if (y < 8) y = rect.bottom + 10;
  if (x < 8) x = 8;
  if (x + tw > window.innerWidth - 8) x = window.innerWidth - tw - 8;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
  tip.style.visibility = 'visible';
}

/**
 * Baut einen Standard-Gegenstands-Tooltip.
 * @param {object} item  Gegenstand mit name, rarityInfo, stats …
 * @param {object} options { compare, equipped, showPrice, actions }
 */
export function itemTooltip(item, options = {}) {
  if (!item) return '';
  const wrap = el('div.tt-item');
  const rarity = item.rarityInfo || { name: 'Gewöhnlich', color: '#c8c8c8' };
  wrap.appendChild(el('div.tt-name', { style: { color: rarity.color } }, text(item.displayName || item.name || '?')));
  const meta = [];
  if (item.slot) meta.push(slotName(item.slot));
  if (item.ilvl) meta.push('Stufe ' + item.ilvl);
  if (rarity.name) meta.push(rarity.name);
  if (meta.length) wrap.appendChild(el('div.tt-meta', {}, text(meta.join(' · '))));

  if (item.dmg) wrap.appendChild(statRow('Schaden', item.dmg, 'dmg', options.compare));
  if (item.arm) wrap.appendChild(statRow('Rüstung', item.arm, 'arm', options.compare));
  if (item.hp) wrap.appendChild(statRow('Leben', item.hp, 'hp', options.compare));
  if (item.mp) wrap.appendChild(statRow('Mana', item.mp, 'mp', options.compare));
  if (item.crit) wrap.appendChild(statRow('Kritische Chance', (item.crit * 100).toFixed(1) + ' %', 'crit', options.compare));

  if (item.sockets && item.sockets.length) {
    wrap.appendChild(el('div.tt-sockets', {}, ...item.sockets.map(s =>
      el('span.socket' + (s.gem ? '.filled' : ''), { title: s.gem ? s.gem.name : 'Leerer Sockel' },
        text(s.gem ? (s.gem.icon || '◆') : '◇'))
    )));
  }

  if (item.desc) wrap.appendChild(el('div.tt-desc', {}, text(item.desc)));
  if (item.type === 'consumable' && item.effect) {
    const parts = [];
    if (item.effect.heal) parts.push(`+${item.effect.heal} Leben`);
    if (item.effect.mana) parts.push(`+${item.effect.mana} Mana`);
    if (item.effect.cleanse) parts.push(`Reinigt ${item.effect.cleanse}`);
    if (parts.length) wrap.appendChild(el('div.tt-effect', {}, text('Benutzen: ' + parts.join(', '))));
    if (item.cooldown) wrap.appendChild(el('div.tt-meta', {}, text(`Abklingzeit ${item.cooldown} s · Stapel ${item.stack || 1}`)));
  }

  if (options.showPrice && item.value) {
    wrap.appendChild(el('div.tt-price', {}, text('Wert: ' + fmtGold(item.value))));
  }

  if (options.actions && options.actions.length) {
    const row = el('div.tt-actions');
    for (const a of options.actions) {
      row.appendChild(btn(a.label, (e) => { e.stopPropagation(); a.onClick(); }, a.cls || ''));
    }
    wrap.appendChild(row);
  }
  return wrap;
}

function statRow(label, value, key, compare) {
  const row = el('div.tt-stat', {}, el('span', {}, text(label)), el('strong', {}, text(String(value))));
  if (compare && compare[key]) {
    const d = compare[key];
    row.appendChild(el('span.tt-delta' + (d > 0 ? '.up' : '.down'), {}, text((d > 0 ? '+' : '') + d)));
  }
  return row;
}

export function slotName(slot) {
  return ({
    weapon: 'Waffe', helm: 'Kopf', chest: 'Brust', legs: 'Beine', boots: 'Stiefel',
    gloves: 'Handschuhe', belt: 'Gürtel', cloak: 'Umhang', ring: 'Ring',
    amulet: 'Amulett', armor: 'Rüstung', shield: 'Schild'
  })[slot] || slot;
}

/* =========================================================
   Drag & Drop für Gegenstände
   ========================================================= */

let dragged = null;

export function startDragItem(kind, payload, sourceNode, ev) {
  dragged = { kind, payload, source: sourceNode };
  document.body.classList.add('dragging-item');
  if (ev) {
    const ghost = el('div.drag-ghost', {}, text(payload.icon || '◆'));
    ghost.style.left = ev.clientX + 'px';
    ghost.style.top = ev.clientY + 'px';
    document.body.appendChild(ghost);
    const move = (e) => {
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      ghost.remove();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
}

export function endDragItem() {
  dragged = null;
  document.body.classList.remove('dragging-item');
}

export function currentDrag() {
  return dragged;
}

/** Macht ein Element zu einem Ablageziel. */
export function makeDropTarget(node, onDrop, accepts = () => true) {
  node.addEventListener('pointerup', () => {
    if (!dragged) return;
    if (!accepts(dragged)) return;
    onDrop(dragged);
    endDragItem();
  });
  node.addEventListener('pointerenter', () => {
    if (dragged) node.classList.add('drop-hover');
  });
  node.addEventListener('pointerleave', () => node.classList.remove('drop-hover'));
}

/* =========================================================
   Bestätigungsdialog
   ========================================================= */

export function confirmDialog(parent, { title, message, okLabel = 'Bestätigen', cancelLabel = 'Abbrechen', danger = false }) {
  return new Promise((resolve) => {
    const overlay = el('div.modal-overlay');
    const modal = el('div.modal' + (danger ? '.danger' : ''), { role: 'alertdialog' },
      el('h3', {}, text(title)),
      el('p', {}, text(message)),
      el('div.modal-actions', {},
        btn(cancelLabel, () => { overlay.remove(); resolve(false); }, 'btn-ghost'),
        btn(okLabel, () => { overlay.remove(); resolve(true); }, danger ? 'btn-danger' : 'btn-primary')
      )
    );
    overlay.appendChild(modal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { overlay.remove(); resolve(false); }
    });
    parent.appendChild(overlay);
    playUi('open');
  });
}

/* =========================================================
   Fortschrittsbalken
   ========================================================= */

export function progressBar(pct, { color = '#60a5fa', height = 8, label = null, striped = false } = {}) {
  const fill = el('div.bar-fill' + (striped ? '.striped' : ''));
  fill.style.width = Math.max(0, Math.min(100, pct * 100)) + '%';
  fill.style.background = color;
  const bar = el('div.bar', { style: { height: height + 'px' } }, fill);
  if (label) bar.appendChild(el('span.bar-label', {}, text(label)));
  return bar;
}

/* =========================================================
   Tab-Leiste
   ========================================================= */

export function tabs(items, onChange, activeId = null) {
  const wrap = el('div.tabs', { role: 'tablist' });
  let active = activeId || items[0].id;
  const buttons = new Map();

  for (const item of items) {
    const b = el('button.tab', {
      type: 'button', role: 'tab', 'aria-selected': item.id === active,
      on: {
        click: () => {
          active = item.id;
          for (const [id, node] of buttons) {
            node.classList.toggle('is-active', id === active);
            node.setAttribute('aria-selected', id === active ? 'true' : 'false');
          }
          onChange(active);
          playUi('click');
        }
      }
    }, text(item.label));
    if (item.icon) b.prepend(el('span.tab-icon', {}, text(item.icon)));
    if (item.id === active) b.classList.add('is-active');
    buttons.set(item.id, b);
    wrap.appendChild(b);
  }
  wrap.setActive = (id) => {
    const b = buttons.get(id);
    if (b) b.click();
  };
  return wrap;
}

/* =========================================================
   Listen mit Virtualisierung (für lange Listen wie Auktionen)
   ========================================================= */

export class VirtualList {
  constructor(container, renderRow, rowHeight = 56, buffer = 6) {
    this.container = container;
    this.renderRow = renderRow;
    this.rowHeight = rowHeight;
    this.buffer = buffer;
    this.items = [];
    this.spacer = el('div.vlist-spacer');
    this.viewport = el('div.vlist-viewport');
    this.spacer.appendChild(this.viewport);
    container.appendChild(this.spacer);
    this.container.style.overflowY = 'auto';
    this.container.addEventListener('scroll', () => this.update());
    this.visible = new Map();
  }

  setItems(items) {
    this.items = items;
    this.spacer.style.height = items.length * this.rowHeight + 'px';
    this.update(true);
  }

  update(force = false) {
    const scrollTop = this.container.scrollTop;
    const height = this.container.clientHeight || 400;
    const start = Math.max(0, Math.floor(scrollTop / this.rowHeight) - this.buffer);
    const end = Math.min(this.items.length, Math.ceil((scrollTop + height) / this.rowHeight) + this.buffer);

    const needed = new Set();
    for (let i = start; i < end; i++) needed.add(i);

    for (const [i, node] of this.visible) {
      if (!needed.has(i)) {
        node.remove();
        this.visible.delete(i);
      }
    }

    for (let i = start; i < end; i++) {
      let node = this.visible.get(i);
      if (!node || force) {
        if (node) node.remove();
        node = this.renderRow(this.items[i], i);
        node.style.position = 'absolute';
        node.style.top = (i * this.rowHeight) + 'px';
        node.style.left = '0';
        node.style.right = '0';
        node.style.height = (this.rowHeight - 4) + 'px';
        this.viewport.appendChild(node);
        this.visible.set(i, node);
      }
    }
  }

  clear() {
    this.viewport.innerHTML = '';
    this.visible.clear();
    this.items = [];
    this.spacer.style.height = '0px';
  }
}

/* =========================================================
   Benachrichtigungen (Toast)
   ========================================================= */

let toastHost = null;

export function toast(message, kind = 'info', duration = 3200) {
  if (!toastHost) {
    toastHost = el('div.toast-host', { role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toastHost);
  }
  const node = el('div.toast.toast-' + kind, {}, text(message));
  toastHost.appendChild(node);
  requestAnimationFrame(() => node.classList.add('is-in'));
  setTimeout(() => {
    node.classList.remove('is-in');
    setTimeout(() => node.remove(), 320);
  }, duration);
  while (toastHost.children.length > 5) toastHost.firstChild.remove();
  return node;
}

/* =========================================================
   Ladeanzeige
   ========================================================= */

export function loadingOverlay(text = 'Welt wird gebaut …') {
  const node = el('div.loading-overlay', {},
    el('div.loading-box', {},
      el('div.loading-spinner'),
      el('p.loading-text', {}, text(text)),
      el('div.loading-bar', {}, el('div.loading-bar-fill'))
    )
  );
  document.body.appendChild(node);
  let pct = 0;
  return {
    set(p, label) {
      pct = Math.max(pct, Math.min(1, p));
      const fill = node.querySelector('.loading-bar-fill');
      fill.style.width = (pct * 100).toFixed(0) + '%';
      if (label) node.querySelector('.loading-text').textContent = label;
    },
    done() {
      node.classList.add('is-done');
      setTimeout(() => node.remove(), 500);
    }
  };
}
