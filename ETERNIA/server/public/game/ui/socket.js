/**
 * ETERNIA · game/ui/socket.js
 *
 * Sockelfenster: Ausrüstung links, Sockelplan in der Mitte, Juwelen rechts.
 *
 * Regeln (aus `server/src/sockets.js`):
 *   - Sockelfarben je Ausrüstungsplatz: Waffe rot/rot/meta, Brust rot/blau/gelb,
 *     Helm meta/rot, Beine blau/gelb, Handschuhe grün/rot, Stiefel grün/gelb,
 *     Ring rot/grün, Amulett blau/violett
 *   - Juwelen gibt es in fünf Farben (rot, blau, grün, gelb, violett) plus
 *     Meta (nur Metasockel) und Diamant (passt überall)
 *   - Ausbau kostet Gold, Höhe abhängig von der Juwelenstufe
 *
 * Alles wird serverseitig geprüft; das Fenster zeigt nur.
 */
import {
  Panel, el, text, clear, btn, toast, itemTooltip, attachTooltip, fmtNumber, fmtGold, confirmDialog
} from './core.js';
import { ITEMS, RARITIES } from '../data/items.js';

export const SLOT_SOCKET_COLORS = {
  weapon: ['red', 'red', 'meta'],
  chest: ['red', 'blue', 'yellow'],
  helm: ['meta', 'red'],
  legs: ['blue', 'yellow'],
  gloves: ['green', 'red'],
  boots: ['green', 'yellow'],
  ring: ['red', 'green'],
  amulet: ['blue', 'purple']
};

export const GEM_COLORS = {
  red: { id: 'red', name: 'Rot', color: '#e05555', icon: '🔴' },
  blue: { id: 'blue', name: 'Blau', color: '#5588e0', icon: '🔵' },
  green: { id: 'green', name: 'Grün', color: '#55c855', icon: '🟢' },
  yellow: { id: 'yellow', name: 'Gelb', color: '#e0d055', icon: '🟡' },
  purple: { id: 'purple', name: 'Violett', color: '#a855e0', icon: '🟣' },
  meta: { id: 'meta', name: 'Meta', color: '#e0e0e0', icon: '⚪' },
  white: { id: 'white', name: 'Diamant', color: '#ffffff', icon: '💎' }
};

/** Ausbaustufen: Kosten je Juwelenstufe (Spiegel von `grindCost`). */
export const GRIND_COST = { 1: 120, 2: 480, 3: 1900 };

export function gemFits(gemColor, socketColor) {
  if (socketColor === 'meta') return gemColor === 'meta' || gemColor === 'white';
  if (gemColor === 'meta') return socketColor === 'meta';
  if (gemColor === 'white') return true;
  return gemColor === socketColor;
}

export class SocketPanel extends Panel {
  constructor(game, options = {}) {
    super(game, { id: 'socket', title: 'Sockel', icon: '💎', size: 'large' });
    this.selectedItem = options.item || null;
    this.selectedGem = options.gem || null;
    this.filter = 'all';
  }

  render() {
    clear(this.body);
    const cols = el('div.socket-columns');

    cols.appendChild(this.buildEquipmentColumn());
    cols.appendChild(this.buildSocketColumn());
    cols.appendChild(this.buildGemColumn());
    this.body.appendChild(cols);

    this.body.appendChild(this.buildFooter());
  }

  /* ---------------------------------------------------------
     Ausrüstung
     --------------------------------------------------------- */

  buildEquipmentColumn() {
    const col = el('div.socket-equipment');
    col.appendChild(el('h4', {}, text('Ausrüstung')));
    const equips = this.game.player?.equipment || {};
    const socketable = Object.keys(equips).filter(slot => this.socketsOf(equips[slot]).length > 0);

    if (!socketable.length) {
      col.appendChild(el('p.hint', {}, text(
        'Kein Ausrüstungsteil mit Sockeln. Sockel entstehen zufällig bei selteneren Gegenständen.'
      )));
    }

    for (const slot of socketable) {
      const item = equips[slot];
      const sockets = this.socketsOf(item);
      const filled = sockets.filter(s => this.gemOfSocket(s)).length;
      const row = el('div.socket-equip-row' + (this.selectedItem === item ? '.selected' : ''), {
        on: { click: () => { this.selectedItem = item; this.render(); } }
      });
      row.appendChild(el('span.eq-icon', {}, text(item.icon || '◆')));
      const body = el('div.eq-body');
      body.appendChild(el('span.eq-name', {
        style: { color: (RARITIES[item.rarity] || RARITIES.common).color }
      }, text(item.name || slot)));
      body.appendChild(el('span.eq-sockets', {}, ...sockets.map(s => {
        const gem = this.gemOfSocket(s);
        const color = GEM_COLORS[(gem?.color) || this.colorOfSocket(s)] || GEM_COLORS.red;
        return el('span.socket-dot', {
          style: { background: color.color, opacity: gem ? 1 : 0.28 },
          title: gem ? gem.name : 'leer'
        });
      })));
      body.appendChild(el('span.eq-count', {}, text(`${filled}/${sockets.length} gefüllt`)));
      row.appendChild(body);
      col.appendChild(row);
    }

    col.appendChild(el('h4', {}, text('Sockelplan je Platz ziehen')));
    const plan = el('div.socket-plan');
    for (const [slot, colors] of Object.entries(SLOT_SOCKET_COLORS)) {
      plan.appendChild(el('div.plan-row', {},
        el('span.plan-slot', {}, text(slotNameDe(slot))),
        el('span.plan-colors', {}, ...colors.map(c =>
          el('span.socket-dot', { style: { background: GEM_COLORS[c].color } })))
      ));
    }
    col.appendChild(plan);
    return col;
  }

  socketsOf(item) {
    if (!item) return [];
    if (Array.isArray(item.sockets) && item.sockets.length) return item.sockets;
    const plan = SLOT_SOCKET_COLORS[item.slot] || [];
    // Servergegenstände tragen einen eigenen Sockelplan; sonst zeigen wir den
    // Platzhalterplan in blasser Form (als „möglich").
    return [];
  }

  colorOfSocket(socket) {
    if (typeof socket === 'string') return socket;
    if (socket && socket.color) return typeof socket.color === 'string' ? socket.color : socket.color.color;
    return 'red';
  }

  gemOfSocket(socket) {
    if (!socket) return null;
    if (socket.gem) return socket.gem;
    if (socket.gemId) return ITEMS[socket.gemId] || { name: socket.gemId, color: 'red', icon: '◆' };
    return null;
  }

  /* ---------------------------------------------------------
     Sockel des gewählten Gegenstands
     --------------------------------------------------------- */

  buildSocketColumn() {
    const col = el('div.socket-center');
    const item = this.selectedItem;
    if (!item) {
      col.appendChild(el('h4', {}, text('Sockel')));
      col.appendChild(el('p.hint', {}, text('Wähle links ein Ausrüstungsteil.')));
      return col;
    }

    col.appendChild(el('h4', {}, text(item.name || 'Gegenstand')));
    col.appendChild(itemTooltip(item, { showPrice: true }));

    const sockets = this.socketsOf(item);
    const grid = el('div.socket-grid');
    if (!sockets.length) {
      grid.appendChild(el('p.hint', {}, text(
        'Dieses Teil hat keine Sockel. Nur Teile ab „Ungewöhnlich" können Sockel tragen.'
      )));
    }
    sockets.forEach((socket, i) => {
      const gem = this.gemOfSocket(socket);
      const colorId = this.colorOfSocket(socket);
      const color = GEM_COLORS[colorId] || GEM_COLORS.red;
      const node = el('div.socket-hole' + (gem ? '.filled' : ''), {
        style: { borderColor: color.color },
        on: {
          click: () => {
            if (gem) {
              confirmDialog(document.body, {
                title: 'Juwel ausbauen',
                message: `${gem.name} ausbauen? Das kostet ${fmtGold(GRIND_COST[gem.tier] || 200)}.`,
                okLabel: 'Ausbauen', danger: false
              }).then(ok => {
                if (ok) this.game.sendAction({ type: 'removeGem', uid: item.uid, index: i });
              });
            } else if (this.selectedGem) {
              if (!gemFits(this.selectedGem.color, colorId)) {
                toast(`Dieses Juwel passt nicht in einen ${color.name}-Sockel.`, 'warn');
                return;
              }
              this.game.sendAction({ type: 'insertGem', uid: item.uid, index: i, gemId: this.selectedGem.id });
            } else {
              toast('Wähle rechts ein Juwel oder baue einen aus.', 'info');
            }
          }
        }
      }, el('span.socket-inner', {}, text(gem ? (gem.icon || '◆') : '◇')),
        el('span.socket-label', {}, text(color.name)));
      if (gem) {
        attachTooltip(node, () => itemTooltip(gem, {}));
      }
      grid.appendChild(node);
    });
    col.appendChild(grid);

    if (sockets.length) {
      const summary = el('div.socket-summary');
      const filled = sockets.filter(s => this.gemOfSocket(s)).length;
      summary.appendChild(el('div', {}, text(`${filled} von ${sockets.length} Sockeln gefüllt.`)));
      col.appendChild(summary);
    }
    return col;
  }

  /* ---------------------------------------------------------
     Juwelen
     --------------------------------------------------------- */

  buildGemColumn() {
    const col = el('div.socket-gems');
    col.appendChild(el('h4', {}, text('Juwele im Beutel')));

    const filterBar = el('div.gem-filters');
    for (const [id, label] of [['all', 'Alle'], ...Object.entries(GEM_COLORS).map(([k, v]) => [k, v.name])]) {
      filterBar.appendChild(btn(label, () => { this.filter = id; this.render(); },
        this.filter === id ? 'btn-primary' : 'btn-ghost'));
    }
    col.appendChild(filterBar);

    const gems = (this.game.inventory || []).filter(it => it.type === 'gem');
    const filtered = this.filter === 'all' ? gems : gems.filter(g => g.color === this.filter);

    if (!filtered.length) {
      col.appendChild(el('p.hint', {}, text('Keine Juwele im Beutel. Sie fallen bei Gegnern und in Verliesen.')));
    }

    const grid = el('div.gem-grid');
    for (const gem of filtered) {
      const color = GEM_COLORS[gem.color] || GEM_COLORS.red;
      const node = el('div.gem-cell' + (this.selectedGem === gem ? '.selected' : ''), {
        style: { borderColor: color.color },
        on: { click: () => { this.selectedGem = gem; this.render(); } }
      },
        el('span.gem-icon', {}, text(gem.icon || '◆')),
        el('span.gem-name', {}, text(gem.name || 'Juwel')),
        el('span.gem-tier', {}, text(`Stufe ${gem.tier || 1}`))
      );
      attachTooltip(node, () => this.gemTooltip(gem));
      grid.appendChild(node);
    }
    col.appendChild(grid);

    if (this.selectedGem) {
      const info = el('div.gem-selected');
      info.appendChild(el('h5', {}, text(this.selectedGem.name)));
      const stats = this.selectedGem.stats || {};
      for (const [k, v] of Object.entries(stats)) {
        info.appendChild(el('div.kv', {}, text(`${statLabel(k)}: +${v}`)));
      }
      info.appendChild(el('p.hint', {}, text('Wähle links einen Sockel, um das Juwel einzusetzen.')));
      col.appendChild(info);
    }
    return col;
  }

  gemTooltip(gem) {
    const wrap = el('div.tt-item');
    wrap.appendChild(el('div.tt-name', { style: { color: (RARITIES[gem.rarity] || RARITIES.common).color } },
      text(gem.name)));
    wrap.appendChild(el('div.tt-meta', {}, text(
      `${GEM_COLORS[gem.color]?.name || gem.color} · Stufe ${gem.tier || 1}`
    )));
    for (const [k, v] of Object.entries(gem.stats || {})) {
      wrap.appendChild(el('div.tt-stat', {}, el('span', {}, text(statLabel(k))), el('strong', {}, text('+' + v))));
    }
    wrap.appendChild(el('div.tt-price', {}, text('Wert: ' + fmtGold(gem.value || 0))));
    return wrap;
  }

  buildFooter() {
    const foot = el('div.socket-footer');
    foot.appendChild(btn('Juwelier', () => toast('Juweliermeisterin Sela steht in Ashenmoor am Markt.', 'info'), 'btn-ghost'));
    foot.appendChild(el('span.footer-hint', {}, text(
      'Sockel und Juwelen werden vom Server geprüft. Passende Farben: gleiche Farbe, ' +
      'Diamant überall, Meta nur in Metasockel.'
    )));
    return foot;
  }
}

function statLabel(key) {
  return ({
    strength: 'Stärke', agility: 'Beweglichkeit', intelligence: 'Intelligenz',
    stamina: 'Ausdauer', crit: 'Kritische Chance', damage: 'Schaden', allStats: 'Alle Attribute'
  })[key] || key;
}

function slotNameDe(slot) {
  return ({
    weapon: 'Waffe', chest: 'Brust', helm: 'Helm', legs: 'Beine',
    gloves: 'Hände', boots: 'Stiefel', ring: 'Ring', amulet: 'Amulett'
  })[slot] || slot;
}
