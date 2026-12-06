/**
 * ETERNIA · game/ui/inventory.js
 *
 * Inventarfenster: Beutelraster, Filter, Sortierung, Stapel, Sockelanzeige,
 * Tooltips mit Vergleich, Drag & Drop zwischen Beutel, Ausrüstung und
 * Auktions-/Bankfenster.
 *
 * Der Server hält den Beutel (14 Plätze laut config.js#INVENTORY_SIZE, dazu
 * Bankfächer). Der Client zeigt nur und schickt Absichten.
 */
import {
  Panel, el, text, clear, fmtNumber, itemTooltip, attachTooltip,
  startDragItem, endDragItem, makeDropTarget, tabs, btn, toast, confirmDialog,
  VirtualList, slotName, currentDrag
} from './core.js';
import { ITEMS, RARITIES } from '../data/items.js';

const FILTERS = [
  { id: 'all', label: 'Alle', icon: '◆' },
  { id: 'weapon', label: 'Waffen', icon: '⚔' },
  { id: 'armor', label: 'Rüstung', icon: '🛡' },
  { id: 'consumable', label: 'Tränke', icon: '🧪' },
  { id: 'material', label: 'Material', icon: '🪨' },
  { id: 'gem', label: 'Juwele', icon: '💎' },
  { id: 'quest', label: 'Quests', icon: '📜' }
];

const SORTS = {
  name: (a, b) => (a.name || '').localeCompare(b.name || '', 'de'),
  rarity: (a, b) => (RARITIES[b.rarity]?.weight || 0) - (RARITIES[a.rarity]?.weight || 0),
  ilvl: (a, b) => (b.ilvl || 0) - (a.ilvl || 0),
  value: (a, b) => (b.value || 0) - (a.value || 0),
  type: (a, b) => (a.type || a.slot || '').localeCompare(b.type || b.slot || '')
};

export class InventoryPanel extends Panel {
  constructor(game) {
    super(game, { id: 'inventory', title: 'Beutel', icon: '🎒', size: 'large' });
    this.filter = 'all';
    this.sort = 'rarity';
    this.selected = -1;
    this.compact = false;
  }

  render() {
    clear(this.body);
    const inv = this.game.inventory || [];
    const capacity = this.game.inventorySize || 14;
    this.body.appendChild(this.buildHeader(inv, capacity));

    const tabRow = tabs(FILTERS.map(f => ({ id: f.id, label: f.label, icon: f.icon })), (id) => {
      this.filter = id;
      this.renderGrid();
    }, this.filter);
    this.body.appendChild(tabRow);

    this.gridWrap = el('div.bag-grid');
    this.body.appendChild(this.gridWrap);
    this.renderGrid();

    this.body.appendChild(this.buildFooter(inv, capacity));
  }

  buildHeader(inv, capacity) {
    const head = el('div.inv-header');
    const gold = el('div.inv-gold', {},
      el('span.gold-icon', {}, text('🪙')),
      el('span', {}, text(fmtNumber(this.game.player?.gold || 0) + ' Gold'))
    );
    head.appendChild(gold);

    const sortBox = el('div.inv-sort');
    sortBox.appendChild(el('label', {}, text('Sortieren:')));
    const select = el('select', {
      on: {
        change: (e) => { this.sort = e.target.value; this.renderGrid(); }
      }
    }, ...Object.keys(SORTS).map(k => el('option', { value: k, selected: k === this.sort },
      text({ name: 'Name', rarity: 'Seltenheit', ilvl: 'Stufe', value: 'Wert', type: 'Art' }[k]))));
    sortBox.appendChild(select);
    head.appendChild(sortBox);

    head.appendChild(btn('Sockel', () => { this.close(); this.game.ui.openPanel('socket'); }, 'btn-ghost'));
    head.appendChild(btn(this.compact ? 'Groß' : 'Kompakt', () => {
      this.compact = !this.compact;
      this.render();
    }, 'btn-ghost'));

    const weight = inv.reduce((s, it) => s + (it.count || 1), 0);
    head.appendChild(el('div.inv-weight', {}, text(`${weight} Gegenstände · ${inv.length} / ${capacity} Plätze`)));
    return head;
  }

  /* ---------------------------------------------------------
     Raster
     --------------------------------------------------------- */

  renderGrid() {
    if (!this.gridWrap) return;
    clear(this.gridWrap);
    this.gridWrap.classList.toggle('compact', this.compact);

    const inv = this.game.inventory || [];
    const capacity = this.game.inventorySize || 14;
    const filtered = this.filteredSorted(inv);

    // Slots füllen; leere Plätze zeigen die Kapazität
    const slots = Math.max(capacity, inv.length);
    const itemsBySlot = new Map();
    filtered.forEach((item, idx) => {
      const slot = item.slotIndex ?? idx;
      itemsBySlot.set(slot, item);
    });

    for (let i = 0; i < slots; i++) {
      const item = itemsBySlot.get(i) || null;
      this.gridWrap.appendChild(this.buildSlot(i, item));
    }
  }

  filteredSorted(inv) {
    let list = inv.map(it => this.decorate(it));
    if (this.filter !== 'all') {
      list = list.filter(it => {
        if (this.filter === 'armor') return ['chest', 'helm', 'legs', 'boots', 'gloves', 'belt', 'cloak', 'shield', 'armor'].includes(it.slot);
        if (this.filter === 'weapon') return it.slot === 'weapon';
        return it.type === this.filter || it.slot === this.filter;
      });
    }
    const cmp = SORTS[this.sort] || SORTS.rarity;
    return list.sort(cmp);
  }

  decorate(raw) {
    const base = ITEMS[raw.id] || {};
    return { ...base, ...raw, rarityInfo: RARITIES[raw.rarity] || RARITIES.common };
  }

  buildSlot(index, item) {
    const slot = el('div.bag-slot' + (item ? '.filled' : '') + (this.selected === index ? '.selected' : ''), {
      dataset: { index }
    });

    if (!item) {
      slot.appendChild(el('span.bag-empty', {}, text('·')));
      makeDropTarget(slot, (drag) => {
        if (drag.kind === 'item') this.game.sendAction({ type: 'moveItem', to: index });
      });
      return slot;
    }

    const rarity = item.rarityInfo || RARITIES.common;
    slot.style.borderColor = rarity.color;
    slot.style.boxShadow = rarity.glow > 0.4 ? `0 0 10px ${rarity.color}55` : 'none';

    const icon = el('span.bag-icon', {}, text(item.icon || '❔'));
    slot.appendChild(icon);
    if ((item.count || 1) > 1) {
      slot.appendChild(el('span.bag-count', {}, text(String(item.count))));
    }
    if (item.durability != null && item.durability < 0.99) {
      const pct = Math.max(0, item.durability);
      slot.appendChild(el('div.bag-durability', {},
        el('div.bag-durability-fill', {
          style: { width: (pct * 100) + '%', background: pct > 0.5 ? '#6ad86a' : pct > 0.2 ? '#e0c060' : '#e05a5a' }
        })));
    }
    if (item.sockets?.length) {
      slot.appendChild(el('span.bag-sockets', {}, ...item.sockets.map(s =>
        el('span.dot', { style: { background: s.gem ? '#7ad6ff' : '#444' } }))));
    }

    attachTooltip(slot, () => this.game.inventoryTooltip ? this.game.inventoryTooltip(item)
      : itemTooltip(item, { showPrice: true }), { tapOnly: true });

    slot.addEventListener('click', () => {
      this.selected = index;
      for (const n of this.gridWrap.children) n.classList.remove('selected');
      slot.classList.add('selected');
      this.showActions(item);
    });

    slot.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      startDragItem('item', item, slot, e);
    });

    slot.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.showContext(item, slot, e);
    });

    slot.addEventListener('dblclick', () => {
      if (item.slot) this.game.ui.equipItem(item);
      else if (item.type === 'consumable') this.useItem(item);
    });
    return slot;
  }

  showActions(item) {
    // Auswahlleiste unter dem Raster für Touch (kein Kontextmenü)
    if (!this.actionBar) return;
    clear(this.actionBar);
    this.actionBar.appendChild(el('span.action-name', {
      style: { color: item.rarityInfo?.color }
    }, text(item.displayName || item.name || '')));
    if (item.slot) this.actionBar.appendChild(btn('Anlegen', () => this.game.ui.equipItem(item)));
    if (item.type === 'consumable') this.actionBar.appendChild(btn('Benutzen', () => this.useItem(item)));
    if (item.type === 'gem') this.actionBar.appendChild(btn('Sockeln', () => {
      this.close();
      this.game.ui.openPanel('socket', { gem: item });
    }));
    this.actionBar.appendChild(btn('Auktion', () => {
      this.close();
      this.game.ui.openPanel('auction', { sell: item });
    }));
    this.actionBar.appendChild(btn('Bank', () => {
      this.close();
      this.game.ui.openPanel('bank', { deposit: item });
    }));
    if (!item.quest) {
      this.actionBar.appendChild(btn('Wegwerfen', () => {
        confirmDialog(document.body, {
          title: 'Wegwerfen?', message: `${item.displayName || item.name} wird zerstört.`,
          okLabel: 'Wegwerfen', danger: true
        }).then(ok => {
          if (ok) this.game.sendAction({ type: 'dropItem', slotIndex: item.slotIndex });
        });
      }, 'btn-danger'));
    }
  }

  showContext(item, node, event) {
    const menu = el('div.context-menu', {
      style: { left: event.clientX + 'px', top: event.clientY + 'px' }
    });
    const add = (label, fn, cls = '') => menu.appendChild(btn(label, () => { menu.remove(); fn(); }, cls));
    if (item.slot) add('Anlegen', () => this.game.ui.equipItem(item));
    if (item.type === 'consumable') add('Benutzen', () => this.useItem(item));
    if (item.type === 'gem') add('Sockeln', () => { this.close(); this.game.ui.openPanel('socket', { gem: item }); });
    add('Auktion', () => { this.close(); this.game.ui.openPanel('auction', { sell: item }); });
    add('Zur Bank', () => { this.close(); this.game.ui.openPanel('bank', { deposit: item }); });
    add('Wegwerfen', () => this.game.sendAction({ type: 'dropItem', slotIndex: item.slotIndex }), 'btn-danger');
    document.body.appendChild(menu);
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', close); };
    setTimeout(() => document.addEventListener('pointerdown', close), 10);
  }

  useItem(item) {
    this.game.sendAction({ type: 'useItem', slotIndex: item.slotIndex });
    this.game.ui.audio.sfx('click');
  }

  buildFooter(inv, capacity) {
    const foot = el('div.inv-footer');
    this.actionBar = el('div.action-bar');
    foot.appendChild(this.actionBar);

    const stats = el('div.inv-stats');
    const byType = {};
    for (const it of inv) {
      const key = it.type || it.slot || 'sonstig';
      byType[key] = (byType[key] || 0) + (it.count || 1);
    }
    for (const [k, v] of Object.entries(byType)) {
      stats.appendChild(el('span.stat-chip', {}, text(`${labelForType(k)}: ${v}`)));
    }
    foot.appendChild(stats);
    return foot;
  }
}

function labelForType(t) {
  return ({
    weapon: 'Waffen', chest: 'Rüstung', consumable: 'Tränke', material: 'Material',
    gem: 'Juwele', tool: 'Werkzeug', junk: 'Plunder', quest: 'Quests', amulet: 'Schmuck',
    helm: 'Helme', boots: 'Stiefel', legs: 'Beine', gloves: 'Handschuhe', ring: 'Ringe'
  })[t] || t;
}
