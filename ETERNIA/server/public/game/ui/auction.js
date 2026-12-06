/**
 * ETERNIA · game/ui/auction.js
 *
 * Auktionshaus: Suchen, Filtern, Sortieren, Bieten, Sofortkauf, Verkaufen.
 * Die Regeln (5 % Einstellgebühr, 10 % Verkaufsprovision, 10 Plätze,
 * 2 min Sniping-Schutz) sind aus `server/src/economy.js` übernommen und
 * werden hier nur **angezeigt** — berechnet wird immer auf dem Server.
 */
import {
  Panel, el, text, clear, btn, tabs, toast, itemTooltip, attachTooltip,
  fmtNumber, fmtGold, fmtDuration, fmtAgo, confirmDialog, VirtualList
} from './core.js';
import { RARITIES } from '../data/items.js';

/** Spiegel der Serverregeln — nur für Anzeige. */
export const AUCTION_RULES = {
  slots: 10,
  minDurationHours: 2,
  maxDurationHours: 48,
  defaultDurationHours: 24,
  listingFeeRate: 0.05,
  minListingFee: 1,
  cutRate: 0.10,
  minBidIncrementGold: 1,
  minBidIncrement: 0.05,
  maxPrice: 1000000,
  durations: [2, 8, 24, 48],
  snipeWindowSeconds: 120
};

export function listingFee(startPrice) {
  return Math.max(AUCTION_RULES.minListingFee, Math.ceil(startPrice * AUCTION_RULES.listingFeeRate));
}

export function saleCut(price) {
  return Math.floor(price * AUCTION_RULES.cutRate);
}

export function nextBid(auction) {
  const base = auction.lastBid || auction.startPrice;
  const step = Math.max(AUCTION_RULES.minBidIncrementGold, Math.ceil(base * AUCTION_RULES.minBidIncrement));
  return base + step;
}

const CATEGORIES = [
  { id: 'all', label: 'Alle' },
  { id: 'weapon', label: 'Waffen' },
  { id: 'armor', label: 'Rüstung' },
  { id: 'consumable', label: 'Tränke' },
  { id: 'material', label: 'Material' },
  { id: 'gem', label: 'Juwele' }
];

export class AuctionPanel extends Panel {
  constructor(game, options = {}) {
    super(game, { id: 'auction', title: 'Auktionshaus', icon: '⚖', size: 'full' });
    this.tab = 'browse';
    this.category = 'all';
    this.query = '';
    this.sort = 'timeLeft';
    this.priceMin = null;
    this.priceMax = null;
    this.currentPage = 0;
    this.perPage = 25;
    this.selected = null;
    this.sellItem = options.sell || null;
  }

  render() {
    clear(this.body);
    const tabBar = tabs([
      { id: 'browse', label: 'Kaufen', icon: '🛒' },
      { id: 'sell', label: 'Verkaufen', icon: '🏷' },
      { id: 'mine', label: 'Meine Auktionen', icon: '📤' },
      { id: 'bids', label: 'Gebote', icon: '🔨' }
    ], (id) => { this.tab = id; this.render(); }, this.tab);
    this.body.appendChild(tabBar);

    switch (this.tab) {
      case 'browse': this.body.appendChild(this.buildBrowse()); break;
      case 'sell': this.body.appendChild(this.buildSell()); break;
      case 'mine': this.body.appendChild(this.buildMine()); break;
      case 'bids': this.body.appendChild(this.buildBids()); break;
    }
    this.body.appendChild(this.buildRulesFooter());
  }

  /* ---------------------------------------------------------
     Kaufen
     --------------------------------------------------------- */

  buildBrowse() {
    const wrap = el('div.auction-browse');

    // Filterleiste
    const filters = el('div.auction-filters');
    const search = el('input.auction-search', {
      type: 'search', placeholder: 'Gegenstand suchen …', value: this.query,
      on: {
        input: (e) => { this.query = e.target.value.toLowerCase(); this.renderResults(); }
      }
    });
    filters.appendChild(search);

    const catSelect = el('select', {
      on: { change: (e) => { this.category = e.target.value; this.renderResults(); } }
    }, ...CATEGORIES.map(c => el('option', { value: c.id, selected: c.id === this.category }, text(c.label))));
    filters.appendChild(catSelect);

    const sortSelect = el('select', {
      on: { change: (e) => { this.sort = e.target.value; this.renderResults(); } }
    }, ...[
      ['timeLeft', 'Restzeit'], ['price', 'Preis aufsteigend'],
      ['priceDesc', 'Preis absteigend'], ['ilvl', 'Stufe'], ['rarity', 'Seltenheit']
    ].map(([v, l]) => el('option', { value: v, selected: v === this.sort }, text(l))));
    filters.appendChild(sortSelect);

    filters.appendChild(el('input.auction-price', {
      type: 'number', placeholder: 'min', min: 0, value: this.priceMin ?? '',
      on: { change: (e) => { this.priceMin = e.target.value ? Number(e.target.value) : null; this.renderResults(); } }
    }));
    filters.appendChild(el('input.auction-price', {
      type: 'number', placeholder: 'max', min: 0, value: this.priceMax ?? '',
      on: { change: (e) => { this.priceMax = e.target.value ? Number(e.target.value) : null; this.renderResults(); } }
    }));

    wrap.appendChild(filters);

    const columns = el('div.auction-columns');
    this.resultList = el('div.auction-results');
    columns.appendChild(this.resultList);
    this.detailPane = el('div.auction-detail');
    columns.appendChild(this.detailPane);
    wrap.appendChild(columns);

    this.pager = el('div.auction-pager');
    wrap.appendChild(this.pager);

    requestAnimationFrame(() => this.renderResults());
    return wrap;
  }

  auctions() {
    return this.game.auctions || [];
  }

  filtered() {
    let list = this.auctions().slice();
    if (this.query) {
      list = list.filter(a => (a.item?.name || '').toLowerCase().includes(this.query));
    }
    if (this.category !== 'all') {
      list = list.filter(a => {
        const it = a.item || {};
        if (this.category === 'armor') {
          return ['chest', 'helm', 'legs', 'boots', 'gloves', 'belt', 'cloak', 'shield', 'armor'].includes(it.slot);
        }
        if (this.category === 'weapon') return it.slot === 'weapon';
        return it.type === this.category;
      });
    }
    if (this.priceMin != null) list = list.filter(a => this.priceOf(a) >= this.priceMin);
    if (this.priceMax != null) list = list.filter(a => this.priceOf(a) <= this.priceMax);

    const cmp = {
      timeLeft: (a, b) => (a.endsAt || 0) - (b.endsAt || 0),
      price: (a, b) => this.priceOf(a) - this.priceOf(b),
      priceDesc: (a, b) => this.priceOf(b) - this.priceOf(a),
      ilvl: (a, b) => (b.item?.ilvl || 0) - (a.item?.ilvl || 0),
      rarity: (a, b) => (RARITIES[b.item?.rarity]?.weight || 0) - (RARITIES[a.item?.rarity]?.weight || 0)
    }[this.sort] || ((a, b) => 0);
    return list.sort(cmp);
  }

  priceOf(a) {
    return a.buyoutPrice || a.lastBid || a.startPrice || 0;
  }

  renderResults() {
    if (!this.resultList) return;
    clear(this.resultList);
    const list = this.filtered();
    const pages = Math.max(1, Math.ceil(list.length / this.perPage));
    if (this.currentPage >= pages) this.currentPage = pages - 1;
    const page = list.slice(this.currentPage * this.perPage, (this.currentPage + 1) * this.perPage);

    if (!list.length) {
      this.resultList.appendChild(el('p.auction-empty', {}, text('Keine Auktionen gefunden.')));
    }

    const head = el('div.auction-row.head',
      el('span.col-icon', {}, text('')),
      el('span.col-name', {}, text('Gegenstand')),
      el('span.col-level', {}, text('Stufe')),
      el('span.col-bid', {}, text('Gebot')),
      el('span.col-buyout', {}, text('Sofort')),
      el('span.col-time', {}, text('Restzeit'))
    );
    this.resultList.appendChild(head);

    for (const a of page) {
      const item = a.item || {};
      const rarity = RARITIES[item.rarity] || RARITIES.common;
      const row = el('div.auction-row' + (this.selected === a.id ? '.selected' : ''), {
        on: {
          click: () => { this.selected = a.id; this.renderResults(); this.renderDetail(a); },
          dblclick: () => this.buyout(a)
        }
      },
        el('span.col-icon', { style: { color: rarity.color } }, text(item.icon || '◆')),
        el('span.col-name', { style: { color: rarity.color } }, text(item.name || '?')),
        el('span.col-level', {}, text(String(item.ilvl || '–'))),
        el('span.col-bid', {}, text(fmtNumber(a.lastBid || a.startPrice || 0))),
        el('span.col-buyout', {}, text(a.buyoutPrice ? fmtNumber(a.buyoutPrice) : '—')),
        el('span.col-time', {}, text(this.timeLeft(a)))
      );
      attachTooltip(row, () => itemTooltip(item, { showPrice: true }));
      this.resultList.appendChild(row);
    }

    clear(this.pager);
    this.pager.appendChild(btn('‹', () => { this.currentPage = Math.max(0, this.currentPage - 1); this.renderResults(); }, 'btn-ghost'));
    this.pager.appendChild(el('span.pager-text', {}, text(`${this.currentPage + 1} / ${pages} · ${list.length} Auktionen`)));
    this.pager.appendChild(btn('›', () => { this.currentPage = Math.min(pages - 1, this.currentPage + 1); this.renderResults(); }, 'btn-ghost'));

    if (this.selected != null) {
      const sel = list.find(a => a.id === this.selected);
      if (sel) this.renderDetail(sel);
    } else if (page.length) {
      this.selected = page[0].id;
      this.renderDetail(page[0]);
    } else {
      clear(this.detailPane);
    }
  }

  renderDetail(a) {
    if (!this.detailPane) return;
    clear(this.detailPane);
    const item = a.item || {};
    this.detailPane.appendChild(el('h4', {}, text(item.name || 'Auktion')));
    this.detailPane.appendChild(itemTooltip(item, { showPrice: true }));

    const info = el('div.auction-detail-info');
    info.appendChild(kv('Verkäufer', a.sellerName || 'unbekannt'));
    info.appendChild(kv('Startpreis', fmtGold(a.startPrice || 0)));
    info.appendChild(kv('Aktuelles Gebot', a.lastBid ? `${fmtGold(a.lastBid)} von ${a.bidderName || '?'}` : 'noch keins'));
    info.appendChild(kv('Sofortkauf', a.buyoutPrice ? fmtGold(a.buyoutPrice) : 'nicht möglich'));
    info.appendChild(kv('Restzeit', this.timeLeft(a)));
    info.appendChild(kv('Einstellgebühr', fmtGold(listingFee(a.startPrice || 1)) + ' (bereits bezahlt)'));
    if (a.lastBid && a.endsAt) {
      const left = a.endsAt - Date.now();
      if (left < AUCTION_RULES.snipeWindowSeconds * 1000) {
        info.appendChild(el('div.auction-warning', {}, text(
          'Sniping-Schutz aktiv: Gebote in den letzten 2 Minuten verlängern die Auktion.'
        )));
      }
    }
    this.detailPane.appendChild(info);

    const bidValue = el('input.auction-bid-input', {
      type: 'number', min: nextBid(a), value: nextBid(a), step: 1
    });
    const actions = el('div.auction-actions');
    actions.appendChild(bidValue);
    actions.appendChild(btn('Bieten', () => {
      const value = Number(bidValue.value);
      const min = nextBid(a);
      if (!Number.isFinite(value) || value < min) {
        toast(`Mindestgebot: ${min} Gold`, 'warn');
        return;
      }
      if (value > AUCTION_RULES.maxPrice) {
        toast('Gebot zu hoch.', 'warn');
        return;
      }
      this.game.sendAction({ type: 'auctionBid', auctionId: a.id, amount: value });
    }, 'btn-primary'));
    if (a.buyoutPrice) {
      actions.appendChild(btn(`Sofort für ${fmtNumber(a.buyoutPrice)} G`, () => this.buyout(a), 'btn-gold'));
    }
    this.detailPane.appendChild(actions);
  }

  timeLeft(a) {
    if (!a.endsAt) return '—';
    const ms = a.endsAt - Date.now();
    if (ms <= 0) return 'abgelaufen';
    const sec = ms / 1000;
    if (sec < 60) return `${Math.ceil(sec)} s`;
    if (sec < 3600) return `${Math.ceil(sec / 60)} min`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min`;
    return `${Math.floor(sec / 86400)} T ${Math.floor((sec % 86400) / 3600)} h`;
  }

  buyout(a) {
    if (!a.buyoutPrice) return;
    confirmDialog(document.body, {
      title: 'Sofortkauf',
      message: `${a.item?.name} für ${fmtNumber(a.buyoutPrice)} Gold kaufen?`,
      okLabel: 'Kaufen'
    }).then(ok => {
      if (ok) this.game.sendAction({ type: 'auctionBuyout', auctionId: a.id });
    });
  }

  /* ---------------------------------------------------------
     Verkaufen
     --------------------------------------------------------- */

  buildSell() {
    const wrap = el('div.auction-sell');
    wrap.appendChild(el('h4', {}, text('Gegenstand einstellen')));
    wrap.appendChild(el('p.hint', {}, text(
      `Einstellgebühr: 5 % des Startpreises (mindestens 1 Gold). ` +
      `Bei Verkauf behält das Haus 10 % als Provision.`)));

    if (!this.sellItem) {
      const list = el('div.sell-picker');
      for (const it of (this.game.inventory || [])) {
        const row = el('div.sell-item', {
          on: { click: () => { this.sellItem = it; this.render(); } }
        }, text(`${it.icon || '◆'} ${it.name}${it.count > 1 ? ' ×' + it.count : ''}`));
        list.appendChild(row);
      }
      wrap.appendChild(list);
      return wrap;
    }

    const item = this.sellItem;
    const card = el('div.sell-card');
    card.appendChild(el('div.sell-item-name', {}, text(`${item.icon || '◆'} ${item.name}`)));
    wrap.appendChild(card);

    const form = el('div.sell-form');
    const startInput = el('input', { type: 'number', min: 1, value: item.value || 10, placeholder: 'Startpreis' });
    const buyoutInput = el('input', { type: 'number', min: 1, value: Math.round((item.value || 10) * 1.4), placeholder: 'Sofortkauf' });
    const durationSelect = el('select', {}, ...AUCTION_RULES.durations.map(h =>
      el('option', { value: h, selected: h === AUCTION_RULES.defaultDurationHours }, text(`${h} Stunden`))));
    const amountInput = el('input', { type: 'number', min: 1, max: item.count || 1, value: 1 });

    form.append(
      field('Startpreis', startInput),
      field('Sofortkauf (optional)', buyoutInput),
      field('Laufzeit', durationSelect),
      field('Menge', amountInput)
    );
    wrap.appendChild(form);

    const feeLine = el('div.sell-fee');
    const updateFee = () => {
      const start = Number(startInput.value) || 1;
      const buy = Number(buyoutInput.value) || 0;
      const fee = listingFee(start);
      const cut = buy ? saleCut(buy) : saleCut(start);
      clear(feeLine);
      feeLine.appendChild(kv('Einstellgebühr', fmtGold(fee)));
      feeLine.appendChild(kv('Provision bei Verkauf', fmtGold(cut)));
      feeLine.appendChild(kv('Auszahlung (Sofortkauf)', fmtGold(Math.max(0, buy - cut))));
      if (buy && buy < start) feeLine.appendChild(el('div.warn', {}, text('Sofortkauf liegt unter dem Startpreis.')));
    };
    startInput.addEventListener('input', updateFee);
    buyoutInput.addEventListener('input', updateFee);
    updateFee();
    wrap.appendChild(feeLine);

    const actions = el('div.sell-actions');
    const slotsUsed = (this.game.myAuctions || []).length;
    const slotsFree = AUCTION_RULES.slots - slotsUsed;
    actions.appendChild(el('span.slot-info', {}, text(`${slotsUsed} / ${AUCTION_RULES.slots} Plätze belegt`)));
    actions.appendChild(btn('Einstellen', () => {
      if (slotsFree <= 0) return toast('Alle Auktionsplätze belegt.', 'warn');
      const start = Number(startInput.value);
      const buy = Number(buyoutInput.value) || null;
      if (!start || start < 1) return toast('Startpreis fehlt.', 'warn');
      if (buy && buy < start) return toast('Sofortkauf muss über dem Startpreis liegen.', 'warn');
      if ((this.game.player?.gold || 0) < listingFee(start)) {
        return toast('Nicht genug Gold für die Gebühr.', 'warn');
      }
      this.game.sendAction({
        type: 'auctionCreate', slotIndex: item.slotIndex,
        startPrice: start, buyoutPrice: buy, durationHours: Number(durationSelect.value),
        amount: Number(amountInput.value)
      });
      this.sellItem = null;
      this.tab = 'mine';
      this.render();
    }, 'btn-primary'));
    actions.appendChild(btn('Abbrechen', () => { this.sellItem = null; this.render(); }, 'btn-ghost'));
    wrap.appendChild(actions);
    return wrap;
  }

  /* ---------------------------------------------------------
     Meine Auktionen / Gebote
     --------------------------------------------------------- */

  buildMine() {
    const wrap = el('div.auction-mine');
    const mine = this.game.myAuctions || [];
    if (!mine.length) {
      wrap.appendChild(el('p.auction-empty', {}, text('Du hast keine laufenden Auktionen.')));
    }
    for (const a of mine) {
      const row = el('div.mine-row');
      row.appendChild(el('span.mine-icon', {}, text(a.item?.icon || '◆')));
      const body = el('div.mine-body');
      body.appendChild(el('div.mine-name', {}, text(a.item?.name || '?')));
      body.appendChild(el('div.mine-meta', {}, text(
        `Start ${fmtNumber(a.startPrice)} G · Gebot ${a.lastBid ? fmtNumber(a.lastBid) : '—'} · Rest ${this.timeLeft(a)}`
      )));
      row.appendChild(body);
      row.appendChild(btn('Abbrechen', () => {
        confirmDialog(document.body, {
          title: 'Auktion abbrechen',
          message: 'Die Gebühr wird nicht erstattet. Der Gegenstand kommt per Post zurück.',
          okLabel: 'Abbrechen', danger: true
        }).then(ok => {
          if (ok) this.game.sendAction({ type: 'auctionCancel', auctionId: a.id });
        });
      }, 'btn-danger'));
      wrap.appendChild(row);
    }
    return wrap;
  }

  buildBids() {
    const wrap = el('div.auction-bids');
    const bids = this.game.myBids || [];
    if (!bids.length) {
      wrap.appendChild(el('p.auction-empty', {}, text('Du hast keine laufenden Gebote.')));
    }
    for (const a of bids) {
      const row = el('div.mine-row');
      const leading = a.bidderId === this.game.player?.id;
      row.appendChild(el('span.mine-icon', {}, text(leading ? '✔' : '⚑')));
      row.appendChild(el('div.mine-body', {},
        el('div.mine-name', {}, text(a.item?.name || '?')),
        el('div.mine-meta', {}, text(
          `Dein Gebot ${fmtNumber(a.myBid || a.lastBid || 0)} G · Höchstgebot ${fmtNumber(a.lastBid || 0)} G · ${leading ? 'führend' : 'überboten'}`
        ))
      ));
      if (!leading) row.appendChild(btn('Erhöhen', () => {
        this.selected = a.id;
        this.renderDetail(a);
      }, 'btn-primary'));
      wrap.appendChild(row);
    }
    return wrap;
  }

  buildRulesFooter() {
    const foot = el('div.auction-footer');
    foot.appendChild(el('span', {}, text(
      `${AUCTION_RULES.slots} Plätze · ${AUCTION_RULES.listingFeeRate * 100} % Gebühr · ` +
      `${AUCTION_RULES.cutRate * 100} % Provision · Gebote in den letzten 2 Minuten verlängern die Auktion.`
    )));
    foot.appendChild(btn('Warenpost', () => this.game.ui.openPanel('mail'), 'btn-ghost'));
    return foot;
  }
}

function field(label, input) {
  const row = el('label.field');
  row.appendChild(el('span.field-label', {}, text(label)));
  row.appendChild(input);
  return row;
}

function kv(label, value) {
  return el('div.kv', {}, el('span.kv-label', {}, text(label)), el('span.kv-value', {}, text(value)));
}
