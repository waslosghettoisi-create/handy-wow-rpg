/**
 * ETERNIA · game/ui/bank.js
 *
 * Bankfenster: 60 Fächer (3 Erweiterungen à 20 Fächer für je 2.500 Gold),
 * Gold einzahlen/abheben, Gegenstände ein- und auslagern, Suche, Sortierung.
 *
 * Regeln aus `server/src/economy.js#BANK_RULES` — hier nur Anzeige.
 */
import {
  Panel, el, text, clear, btn, toast, itemTooltip, attachTooltip,
  fmtNumber, fmtGold, confirmDialog, startDragItem, endDragItem, makeDropTarget
} from './core.js';
import { RARITIES } from '../data/items.js';

export const BANK_RULES = {
  slots: 60,
  slotsPerExpansion: 20,
  expansionCost: 2500,
  maxExpansions: 3,
  goldDepositFeeRate: 0,
  goldWithdrawFeeRate: 0
};

export class BankPanel extends Panel {
  constructor(game, options = {}) {
    super(game, { id: 'bank', title: 'Bank', icon: '🏦', size: 'large' });
    this.tab = 'items';
    this.query = '';
    this.depositItem = options.deposit || null;
    this.goldAmount = 100;
  }

  render() {
    clear(this.body);

    const head = el('div.bank-header');
    head.appendChild(el('div.bank-title', {},
      el('span', {}, text('🏦')),
      el('span', {}, text('Bank von Ashenmoor'))
    ));
    head.appendChild(el('div.bank-gold', {},
      el('span', {}, text('🪙')),
      el('span', {}, text(fmtNumber(this.game.player?.gold || 0) + ' Gold'))
    ));
    head.appendChild(el('div.bank-slots', {}, text(
      `${this.usedSlots()} / ${this.capacity()} Fächer belegt`
    )));
    this.body.appendChild(head);

    const tabs = el('div.bank-tabs');
    tabs.appendChild(btn('Gegenstände', () => { this.tab = 'items'; this.render(); }, this.tab === 'items' ? 'btn-primary' : 'btn-ghost'));
    tabs.appendChild(btn('Gold', () => { this.tab = 'gold'; this.render(); }, this.tab === 'gold' ? 'btn-primary' : 'btn-ghost'));
    this.body.appendChild(tabs);

    if (this.tab === 'items') this.body.appendChild(this.buildItems());
    else this.body.appendChild(this.buildGold());

    this.body.appendChild(this.buildFooter());
  }

  /**
   * Anzahl der Fächer.
   *
   * Maßgeblich ist der Server (`bankCapacity` aus `bankView.capacity`), denn
   * nur er entscheidet, ob eine Einlagerung passt. Der eigene Wert ist der
   * Rückfall, wenn das Fenster vor der ersten Antwort aufgeht — und er muss
   * `BANK_RULES.slots` benutzen, nicht eine zweite Zahl daneben: Hier stand
   * fest 40, der Server rechnet mit 60, und die Anzeige war damit dauerhaft
   * um 20 Fächer zu klein.
   */
  capacity() {
    if (Number.isFinite(this.game.bankCapacity)) return this.game.bankCapacity;
    const expansions = this.game.bankExpansions || 0;
    return BANK_RULES.slots + expansions * BANK_RULES.slotsPerExpansion;
  }

  usedSlots() {
    return (this.game.bank || []).length;
  }

  /* ---------------------------------------------------------
     Gegenstände
     --------------------------------------------------------- */

  buildItems() {
    const wrap = el('div.bank-items');

    const search = el('input.bank-search', {
      type: 'search', placeholder: 'Fach suchen …', value: this.query,
      on: { input: (e) => { this.query = e.target.value.toLowerCase(); this.render(); } }
    });
    wrap.appendChild(search);

    const cols = el('div.bank-columns');

    // Bankfächer
    const bankSide = el('div.bank-side');
    bankSide.appendChild(el('h4', {}, text('Bank')));
    const bankGrid = el('div.bank-grid');
    const bank = this.game.bank || [];
    for (let i = 0; i < this.capacity(); i++) {
      const item = bank.find(it => (it.bankSlot ?? -1) === i) || null;
      const slot = el('div.bank-slot' + (item ? '.filled' : ''));
      if (item) {
        const rarity = RARITIES[item.rarity] || RARITIES.common;
        slot.style.borderColor = rarity.color;
        slot.appendChild(el('span.bank-icon', {}, text(item.icon || '◆')));
        if ((item.count || 1) > 1) slot.appendChild(el('span.bank-count', {}, text(String(item.count))));
        attachTooltip(slot, () => itemTooltip(item, {
          showPrice: true,
          actions: [{ label: 'Abheben', onClick: () => this.withdraw(item) }]
        }));
        slot.addEventListener('click', () => this.withdraw(item));
      } else {
        slot.appendChild(el('span.bank-empty', {}, text('·')));
        makeDropTarget(slot, (drag) => {
          if (drag.kind === 'item') this.depositToSlot(drag.payload, i);
        });
      }
      bankGrid.appendChild(slot);
    }
    bankSide.appendChild(bankGrid);
    cols.appendChild(bankSide);

    // Beutel
    const bagSide = el('div.bag-side');
    bagSide.appendChild(el('h4', {}, text('Beutel')));
    const bagGrid = el('div.bank-bag-grid');
    const inv = this.filteredInventory();
    for (const item of inv) {
      const rarity = RARITIES[item.rarity] || RARITIES.common;
      const node = el('div.bank-slot.filled');
      node.style.borderColor = rarity.color;
      node.appendChild(el('span.bank-icon', {}, text(item.icon || '◆')));
      if ((item.count || 1) > 1) node.appendChild(el('span.bank-count', {}, text(String(item.count))));
      attachTooltip(node, () => itemTooltip(item, {
        actions: [{ label: 'Einlagern', onClick: () => this.deposit(item) }]
      }));
      node.addEventListener('click', () => this.deposit(item));
      node.addEventListener('pointerdown', (e) => startDragItem('item', item, node, e));
      bagGrid.appendChild(node);
    }
    if (!inv.length) bagGrid.appendChild(el('p.bank-empty-hint', {}, text('Beutel leer oder kein Treffer.')));
    bagSide.appendChild(bagGrid);
    cols.appendChild(bagSide);

    wrap.appendChild(cols);

    // Erweiterung
    const exp = el('div.bank-expansion');
    const expansions = this.game.bankExpansions || 0;
    if (expansions < BANK_RULES.maxExpansions) {
      exp.appendChild(el('span', {}, text(
        `Nächste Erweiterung: +${BANK_RULES.slotsPerExpansion} Fächer für ${fmtGold(BANK_RULES.expansionCost)}`
      )));
      exp.appendChild(btn('Erweitern', () => {
        if ((this.game.player?.gold || 0) < BANK_RULES.expansionCost) {
          return toast('Nicht genug Gold.', 'warn');
        }
        confirmDialog(document.body, {
          title: 'Bank erweitern',
          message: `${BANK_RULES.expansionCost} Gold für ${BANK_RULES.slotsPerExpansion} weitere Fächer zahlen?`,
          okLabel: 'Bezahlen'
        }).then(ok => {
          if (ok) this.game.sendAction({ type: 'bankExpand' });
        });
      }, 'btn-primary'));
    } else {
      exp.appendChild(el('span', {}, text('Alle Erweiterungen gekauft.')));
    }
    wrap.appendChild(exp);
    return wrap;
  }

  filteredInventory() {
    const inv = this.game.inventory || [];
    if (!this.query) return inv;
    return inv.filter(it => (it.name || '').toLowerCase().includes(this.query));
  }

  deposit(item) {
    if (!item) return;
    if (this.usedSlots() >= this.capacity()) return toast('Keine freien Fächer.', 'warn');
    this.game.sendAction({ type: 'bankDeposit', slotIndex: item.slotIndex });
    this.game.ui.audio.sfx('click');
  }

  depositToSlot(item, slotIndex) {
    this.game.sendAction({ type: 'bankDeposit', slotIndex: item.slotIndex, bankSlot: slotIndex });
  }

  withdraw(item) {
    this.game.sendAction({ type: 'bankWithdraw', bankSlot: item.bankSlot });
    this.game.ui.audio.sfx('click');
  }

  /* ---------------------------------------------------------
     Gold
     --------------------------------------------------------- */

  buildGold() {
    const wrap = el('div.bank-gold-panel');
    const gold = this.game.player?.gold || 0;

    const card = el('div.gold-card');
    card.appendChild(el('div.gold-big', {}, text(fmtNumber(gold) + ' Gold im Beutel')));
    card.appendChild(el('div.gold-small', {}, text(
      (this.game.bankGold || 0) === 0 ? 'Kein Gold auf der Bank.' : `${fmtNumber(this.game.bankGold)} Gold auf der Bank`
    )));
    wrap.appendChild(card);

    const amountRow = el('div.gold-amount');
    const input = el('input.bank-gold-input', {
      type: 'number', min: 1, value: this.goldAmount,
      on: { input: (e) => { this.goldAmount = Number(e.target.value) || 0; } }
    });
    amountRow.appendChild(input);
    for (const v of [100, 1000, 10000]) {
      amountRow.appendChild(btn(String(v), () => { this.goldAmount = v; input.value = v; }, 'btn-ghost'));
    }
    amountRow.appendChild(btn('Alles', () => { this.goldAmount = gold; input.value = gold; }, 'btn-ghost'));
    wrap.appendChild(amountRow);

    const actions = el('div.gold-actions');
    actions.appendChild(btn('Einzahlen', () => {
      const amount = this.goldAmount;
      if (amount <= 0) return toast('Betrag fehlt.', 'warn');
      if (amount > gold) return toast('So viel Gold hast du nicht.', 'warn');
      this.game.sendAction({ type: 'bankDepositGold', amount });
    }, 'btn-primary'));
    actions.appendChild(btn('Abheben', () => {
      const amount = this.goldAmount;
      if (amount <= 0) return toast('Betrag fehlt.', 'warn');
      if (amount > (this.game.bankGold || 0)) return toast('So viel liegt nicht auf der Bank.', 'warn');
      this.game.sendAction({ type: 'bankWithdrawGold', amount });
    }, 'btn-ghost'));
    wrap.appendChild(actions);
    wrap.appendChild(el('p.hint', {}, text('Ein- und Auszahlung sind gebührenfrei.')));
    return wrap;
  }

  buildFooter() {
    const foot = el('div.bank-footer');
    foot.appendChild(btn('Auktion', () => { this.close(); this.game.ui.openPanel('auction'); }, 'btn-ghost'));
    foot.appendChild(btn('Fächer sortieren', () => {
      const bank = (this.game.bank || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
      this.game.bank = bank;
      this.render();
    }, 'btn-ghost'));
    return foot;
  }
}
