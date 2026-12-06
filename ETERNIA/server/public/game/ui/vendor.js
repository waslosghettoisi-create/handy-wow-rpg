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

/** Serverfelder ohne Inhalt überspringen, damit sie Clientwerte nicht löschen. */
function stripEmpty(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

export class VendorPanel extends Panel {
  constructor(game, npc) {
    // Der **Panel-Typ** heißt `vendor` (davon hängt `[data-panel]` ab), in der
    // Fensterliste liegt aber jede Instanz unter ihrer eigenen Kennung —
    // sonst überschreibt der zweite Händler den ersten.
    super(game, {
      id: 'vendor',
      instanceId: 'vendor-' + (npc?.id || 'unbekannt'),
      title: 'Handel', icon: '🛒', size: 'large'
    });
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

  /**
   * Kaufpreis einer Ware — **ausschließlich** der Wert aus `vendor_view`.
   *
   * Vorher rechnete das Fenster den Preis selbst aus `value` in der
   * Clienttabelle. Die Tabelle hat aber andere Zahlen als `vendors.js`
   * (Brot: 4 statt 3), und der Rabatt wurde aus einem Feld gelesen, das der
   * Server gar nicht schickt. Ergebnis: angezeigter Preis ≠ abgebuchter
   * Preis. Jetzt gilt der Serverpreis; nur solange keine Antwort da ist
   * (`atServer === false`), steht der Tabellenwert als Schätzung da.
   */
  price(item) {
    if (Number.isFinite(item?.price)) return item.price;
    return Math.max(1, item?.value || 0);
  }

  /**
   * Verkaufserlös. Der Server zahlt `sellValue × Stückzahl` eines einzelnen
   * Beutelplatzes; hier wird derselbe Wert angezeigt, damit die Vorschau
   * stimmt.
   */
  sellPrice(item) {
    const unit = Number.isFinite(item?.sellValue) && item.sellValue > 0
      ? item.sellValue
      : Math.max(1, Math.floor((item?.value || 0) / 2));
    return unit * (item?.count || 1);
  }

  /** Steht der Preis schon fest (Serverantwort da) oder ist er geschätzt? */
  priceIsBinding() {
    return this.atServer;
  }

  buildVendorSide(compact = false) {
    const col = el('div.vendor-side');
    col.appendChild(el('h4', {}, text(compact ? 'Waren des Händlers' : 'Zu kaufen')));

    // Sortiment und Preise kommen vom Server. Die Clientliste aus
    // `data/npcs.js` ist **kein** Sortiment: sie nennt Kennungen, die es in
    // `items.js` nicht gibt (`ironSword`, `healingPotion`, `blessing` …).
    // Wurde sie als Platzhalter gezeichnet, standen dort Waren mit 10 Gold
    // Preis, die der Server nie verkauft — und jeder Klick endete in
    // „unbekannte Ware". Deshalb: erst Serverdaten, sonst ein Hinweis.
    // Ein `vendorStock` im Spielzustand kann zu einem **anderen** Händler
    // gehören (man spricht nacheinander mit mehreren). Deshalb nur dessen
    // Sortiment verwenden, dessen Kennung zu diesem Fenster passt.
    const view = this.serverView();
    const stock = view?.stock || [];
    if (!view) {
      col.appendChild(el('p.hint', {}, text('Sortiment wird geladen …')));
      return col;
    }
    if (!stock.length) {
      col.appendChild(el('p.hint', {}, text('Dieser Händler hat gerade nichts.')));
      return col;
    }

    const amountRow = el('div.vendor-amount');
    amountRow.appendChild(el('span.vendor-amount-label', {}, text('Menge')));
    for (const n of [1, 5, 10]) {
      amountRow.appendChild(btn('×' + n, () => { this.quantity = n; this.render(); },
        this.quantity === n ? 'btn-primary' : 'btn-ghost'));
    }
    amountRow.appendChild(el('span.vendor-amount-value', {}, text('×' + (this.quantity || 1))));
    col.appendChild(amountRow);

    for (const ware of stock) {
      // Reihenfolge ist wichtig: erst die Clientdefinition (Symbol, Name,
      // Wirkung), dann die Serverzahlen (Preis, Stapel, Rufrabatt). Ein
      // `icon: null` vom Server darf das Clientsymbol nicht löschen.
      const item = { ...(ITEMS[ware.id] || {}), ...stripEmpty(ware), id: ware.id };
      const price = this.price(item);
      const amount = Math.min(this.quantity || 1, ware.stackSize || 1);
      const affordable = (this.game.player?.gold || 0) >= price * amount;

      const row = el('div.vendor-row');
      row.appendChild(el('span.vendor-icon', {}, text(item.icon || '◆')));
      const body = el('div.vendor-body');
      body.appendChild(el('span.vendor-name', {
        style: { color: (RARITIES[item.rarity] || RARITIES.common).color }
      }, text(item.name)));
      const sub = [`${price} Gold`, `Stapel ${ware.stackSize || 1}`];
      if (ware.discount > 0) sub.push(`−${Math.round(ware.discount * 100)} % Ruf`);
      body.appendChild(el('span.vendor-sub', {}, text(sub.join(' · '))));
      row.appendChild(body);
      row.appendChild(el('span.vendor-price', {}, text(fmtNumber(price * amount))));
      const buyBtn = btn(affordable ? 'Kaufen' : 'Zu teuer', () => this.buy(item), 'btn-primary');
      if (!affordable) buyBtn.disabled = true;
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
      // Beutelgegenstände sind schon normalisiert (`normalizeItem`): `id` ist
      // die Definition, `sellValue` der Serverwert.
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

  /** Sortiment dieses Händlers aus dem Spielzustand (oder `null`). */
  serverView() {
    const view = this.game.vendorStock;
    if (!view || !this.npc || view.id !== this.npc.id) return null;
    return view;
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
    const amount = Math.min(this.quantity || 1, item.stackSize || 1);
    const total = this.price(item) * amount;
    if ((this.game.player?.gold || 0) < total) {
      toast(`Nicht genug Gold (${fmtNumber(total)} nötig).`, 'warn');
      return;
    }
    // Gold, Beutel und Sortiment ändert der Server; das Fenster zeigt danach
    // nur noch an, was in `vendor_bought` zurückkommt.
    this.game.sendAction({ type: 'buyItem', vendorId: this.npc.id, itemId: item.id, amount });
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
