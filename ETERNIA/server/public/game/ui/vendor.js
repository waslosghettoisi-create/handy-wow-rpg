/**
 * ETERNIA · game/ui/vendor.js
 *
 * Händlerfenster: Waren des NPC links, eigener Beutel rechts.
 * Mengenwahl, Preise (mit Rufrabatt), Verkauf zum halben Wert,
 * Rückkauf der letzten fünf Verkäufe.
 */
import { Panel, el, text, clear, btn, toast, itemTooltip, attachTooltip, fmtNumber, fmtGold } from './core.js';
import { ITEMS, RARITIES } from '../data/items.js';

const KIND_LABEL = { smith: 'Schmied', general: 'Kramladen', herbalist: 'Kräuterladen', tavern: 'Taverne', temple: 'Tempel' };

export class VendorPanel extends Panel {
  constructor(game, npc) {
    super(game, { id: 'vendor', title: 'Handel', icon: '🛒', size: 'large' });
    this.npc = npc;
    this.quantity = 1;
    this.buyback = [];
    this.tab = 'buy';
    this.setTitle(`${npc?.name || 'Händler'} — ${KIND_LABEL[npc?.shop?.kind] || 'Handel'}`);
    /** erst nach `vendor_view` sind Sortiment und Preise verbindlich */
    this.atServer = false;
  }

  render() {
    clear(this.body);
    if (!this.npc) {
      this.body.appendChild(el('p', {}, text('Kein Händler ausgewählt.')));
      return;
    }

    const head = el('div.vendor-head');
    head.appendChild(el('h3', {}, text(this.npc.name)));
    head.appendChild(el('span.vendor-kind', {}, text(KIND_LABEL[this.npc.shop?.kind] || 'Händler')));
    head.appendChild(el('span.vendor-gold', {}, text(`🪙 ${fmtNumber(this.game.player?.gold || 0)}`)));
    const rep = this.reputation();
    if (rep) head.appendChild(el('span.vendor-rep', { title: rep.hint }, text(rep.label)));
    this.body.appendChild(head);

    const tabRow = el('div.vendor-tabs');
    tabRow.appendChild(btn('Kaufen', () => { this.tab = 'buy'; this.render(); }, this.tab === 'buy' ? 'btn-primary' : 'btn-ghost'));
    tabRow.appendChild(btn('Verkaufen', () => { this.tab = 'sell'; this.render(); }, this.tab === 'sell' ? 'btn-primary' : 'btn-ghost'));
    tabRow.appendChild(btn(`Rückkauf (${this.buyback.length})`, () => { this.tab = 'buyback'; this.render(); },
      this.tab === 'buyback' ? 'btn-primary' : 'btn-ghost'));
    this.body.appendChild(tabRow);

    const cols = el('div.vendor-columns');
    cols.appendChild(this.tab === 'sell' ? this.buildPlayerSide() : this.buildVendorSide());
    cols.appendChild(this.tab === 'sell' ? this.buildVendorSide(true) : this.buildPlayerSide());
    this.body.appendChild(cols);
  }

  reputation() {
    const faction = this.npc.faction;
    const rep = (this.game.reputation || {})[faction];
    if (!rep) return null;
    const pct = Math.round(rep.discount * 100);
    return {
      label: `${faction}: ${pct} % Rabatt`,
      hint: `Ruf bei ${faction} senkt die Preise (max. 10 %).`
    };
  }

  /** Preise mit Rufrabatt. */
  price(item) {
    const base = item.value || 10;
    const discount = (this.game.reputation?.[this.npc.faction]?.discount || 0);
    return Math.max(1, Math.round(base * (1 - discount)));
  }

  sellPrice(item) {
    return Math.max(1, Math.floor((item.value || 10) * 0.5));
  }

  buildVendorSide(compact = false) {
    const col = el('div.vendor-side');
    col.appendChild(el('h4', {}, text(compact ? 'Waren des Händlers' : 'Zu kaufen')));
    const stock = this.npc.shop?.stock || [];
    if (!stock.length) {
      col.appendChild(el('p.hint', {}, text('Dieser Händler hat gerade nichts.')));
    }
    for (const id of stock) {
      // Sortiment und Preis kommen vom Server (`vendor_view`), sobald er
      // geantwortet hat. Die Clientliste bleibt nur der Platzhalter, bis das
      // Fenster die erste Antwort hat — sonst zeigt es Preise, die niemand
      // verlangt.
      const fromServer = (this.game.vendorStock?.stock || []).find(s => s.id === id);
      const item = fromServer
        ? { ...(ITEMS[id] || {}), ...fromServer, id }
        : ITEMS[id];
      if (!item) continue;
      const row = el('div.vendor-row');
      row.appendChild(el('span.vendor-icon', {}, text(item.icon || '◆')));
      const body = el('div.vendor-body');
      body.appendChild(el('span.vendor-name', {
        style: { color: (RARITIES[item.rarity] || RARITIES.common).color }
      }, text(item.name)));
      body.appendChild(el('span.vendor-sub', {}, text(item.type === 'consumable' ? 'Verbrauchsgut' : (item.slot ? 'Ausrüstung' : 'Ware'))));
      row.appendChild(body);
      row.appendChild(el('span.vendor-price', {}, text(fmtNumber(this.price(item)))));
      const buyBtn = btn('Kaufen', () => this.buy(item), 'btn-primary');
      if ((this.game.player?.gold || 0) < this.price(item)) buyBtn.disabled = true;
      row.appendChild(buyBtn);
      attachTooltip(row, () => itemTooltip(item, { showPrice: true }));
      col.appendChild(row);
    }
    return col;
  }

  buildPlayerSide() {
    const col = el('div.vendor-side');
    col.appendChild(el('h4', {}, text('Dein Beutel')));
    const inv = this.game.inventory || [];
    if (!inv.length) col.appendChild(el('p.hint', {}, text('Der Beutel ist leer.')));
    for (const item of inv) {
      if (item.quest) continue;
      const data = { ...(ITEMS[item.id] || {}), ...item };
      const row = el('div.vendor-row');
      row.appendChild(el('span.vendor-icon', {}, text(data.icon || '◆')));
      const body = el('div.vendor-body');
      body.appendChild(el('span.vendor-name', {}, text(data.name || '?')));
      body.appendChild(el('span.vendor-sub', {}, text(`×${data.count || 1}`)));
      row.appendChild(body);
      row.appendChild(el('span.vendor-price', {}, text(fmtNumber(this.sellPrice(data)))));
      row.appendChild(btn('Verkaufen', () => this.sell(data), 'btn-ghost'));
      attachTooltip(row, () => itemTooltip(data, { showPrice: true }));
      col.appendChild(row);
    }
    return col;
  }

  /* ---------------------------------------------------------
     Antworten des Servers
     --------------------------------------------------------- */

  /** `vendor` / `vendor_view`: neues Sortiment, Preise und Rufrabatt. */
  onVendorView(view) {
    if (!view || (this.npc && view.id && view.id !== this.npc.id)) return;
    this.atServer = true;
    if (this.open) this.render();
  }

  /** `vendor_bought`: Ware liegt im Beutel, Gold ist abgebucht. */
  onBought(msg) {
    this.game.audio?.sfx('coin');
    const name = msg.item?.name || 'Ware';
    toast(`${name}${msg.count > 1 ? ' ×' + msg.count : ''} gekauft für ${fmtNumber(msg.total || msg.price || 0)} Gold.`, 'ok');
    this.render();
  }

  /** `vendor_sold`: Verkauf bestätigt. */
  onSold(msg) {
    this.game.audio?.sfx('coin');
    toast(`Verkauft für ${fmtNumber(msg.amount || 0)} Gold.`, 'ok');
    this.render();
  }

  buy(item) {
    const cost = this.price(item);
    if ((this.game.player?.gold || 0) < cost) {
      toast('Nicht genug Gold.', 'warn');
      return;
    }
    this.game.sendAction({ type: 'buyItem', vendorId: this.npc.id, itemId: item.id, amount: this.quantity || 1 });
  }

  sell(item) {
    // Für den Rückkauf-Zettel — der echte Erlös steht in `vendor_sold`.
    this.buyback.unshift({ ...item, boughtAt: Date.now() });
    if (this.buyback.length > 5) this.buyback.pop();
    this.game.sendAction({ type: 'sellToVendor', slotIndex: item.slotIndex, vendorId: this.npc.id });
    // Die Bestätigung kommt vom Server (`vendor_sold`) — erst dann ist das Gold
    // wirklich da. Vorher wurde der Verkauf gemeldet, bevor er stattfand.
  }
}
