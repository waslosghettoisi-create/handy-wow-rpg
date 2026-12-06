/**
 * ETERNIA · game/ui/mailbox.js
 *
 * Postfach: alles, was nicht mehr in den Beutel passte, landet hier — nichts
 * geht verloren. Der Server legt es ab (`server/src/zone.js#mailboxView`), der
 * Client holt es einzeln oder komplett ab.
 */
import { Panel, el, text, clear, btn, toast, playUi, fmtAgo, attachTooltip, itemTooltip } from './core.js';

export class MailboxPanel extends Panel {
  constructor(game) {
    super(game, { id: 'mailbox', title: 'Postfach', icon: '📬', size: 'medium' });
    this.items = [];
    this.count = 0;
  }

  setMailbox(list, count) {
    this.items = Array.isArray(list) ? list : [];
    this.count = count ?? this.items.length;
    if (this.open) this.render();
  }

  setCount(count) {
    this.count = count;
    if (this.open) this.render();
  }

  render() {
    clear(this.body);

    if (!this.items.length) {
      this.body.appendChild(el('div.mailbox-empty', {},
        el('div.mailbox-empty-icon', {}, text('📭')),
        el('p', {}, text('Keine Sendungen.')),
        el('p.hint', {}, text('Beute, die nicht mehr in den Beutel passt, landet hier — sie geht nicht verloren.'))
      ));
      this.body.appendChild(btn('Neu laden', () => this.game.sendAction({ type: 'mailboxView' }), 'btn-ghost'));
      return;
    }

    this.body.appendChild(el('p.hint', {}, text(`${this.items.length} Sendung(en) im Postfach.`)));

    for (let i = 0; i < this.items.length; i++) {
      const entry = this.items[i];
      const item = entry.item || entry;
      const row = el('div.mailbox-row', {},
        el('span.mailbox-icon', {}, text(item.icon || '📦')),
        el('div.mailbox-info', {},
          el('strong', {}, text(item.name || 'Gegenstand')),
          el('div.muted', {}, text(
            `${item.count > 1 ? '×' + item.count + ' · ' : ''}${entry.at ? fmtAgo(entry.at) : 'gerade eben'}`))
        ),
        btn('Abholen', () => {
          playUi('click');
          this.game.sendAction({ type: 'mailboxClaim', itemId: item.itemId || item.id });
        }, 'btn-primary')
      );
      attachTooltip(row, () => itemTooltip(item));
      this.body.appendChild(row);
    }

    this.body.appendChild(btn('Alles abholen', () => {
      playUi('click');
      this.game.sendAction({ type: 'mailboxClaimAll' });
      toast('Alle Sendungen abgeholt.', 'success');
    }, 'btn-primary'));

    this.body.appendChild(el('p.hint', {},
      text('Ist der Beutel voll, bleibt der Rest im Postfach.')));
  }

  /** Kleine Anzeige für das HUD (Anzahl ungelesener Sendungen). */
  badge() {
    return this.count > 0 ? String(this.count) : '';
  }
}
