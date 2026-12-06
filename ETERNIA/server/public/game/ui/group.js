/**
 * ETERNIA · game/ui/group.js
 *
 * Gruppenfenster: Mitglieder, Rollen, Einladungen, Bereit-Status.
 *
 * Die Gruppe ist eine Serverangelegenheit (`server/src/social.js`). Der Client
 * zeigt, was der Server über `group_update` schickt, und sendet nur Absichten
 * (`group_invite`, `group_leave`).
 */
import { Panel, el, text, clear, btn, toast, playUi } from './core.js';
import { CLASSES, roleOf } from './classes.js';

const ROLE_ICONS = { tank: '🛡', healer: '✚', dps: '⚔' };

export class GroupPanel extends Panel {
  constructor(game) {
    super(game, { id: 'group', title: 'Gruppe', icon: '👥', size: 'small' });
    this.members = [];
    this.leader = null;
    this.inviteName = '';
  }

  /** Wird vom Netzwerkteil aufgerufen, wenn `group_update` eintrifft. */
  setGroup(members, leader) {
    this.members = Array.isArray(members) ? members.slice() : [];
    this.leader = leader || null;
    if (this.open) this.render();
    this.game.hud?.setGroup?.(this.members.length > 1 ? this.buildSummary() : null);
  }

  buildSummary() {
    return this.members.map(name => {
      const player = (this.game.nearbyAllies || []).find(p => p.name === name);
      return {
        name,
        cls: player?.cls,
        role: roleOf(player?.cls),
        hp: player?.hp, hpMax: player?.hpMax,
        leader: name === this.leader,
        online: player ? true : null
      };
    });
  }

  render() {
    clear(this.body);

    if (!this.members.length) {
      this.body.appendChild(el('p.muted', {}, text('Du bist in keiner Gruppe.')));
    } else {
      const list = el('div.group-list');
      for (const name of this.members) {
        const isLeader = name === this.leader;
        const ally = (this.game.nearbyAllies || []).find(p => p.name === name);
        const cls = ally?.cls;
        const role = roleOf(cls);
        const row = el('div.group-member' + (name === this.game.player?.name ? '.is-self' : ''), {},
          el('span.group-role', { title: cls ? CLASSES[cls]?.role : role }, text(ROLE_ICONS[role] || '•')),
          el('span.group-name', {}, text(name)),
          isLeader ? el('span.group-crown', { title: 'Gruppenführer' }, text('👑')) : null,
          el('span.group-hp', {}, text(ally?.hp != null ? `${Math.round(ally.hp)}/${ally.hpMax}` : ''))
        );
        if (isLeader && name !== this.game.player?.name) {
          row.appendChild(el('span.group-note', {}, text('Führer')));
        }
        list.appendChild(row);
      }
      this.body.appendChild(list);
      this.body.appendChild(el('p.hint', {},
        text(`${this.members.length} von 5 Plätzen belegt.`)));
    }

    // Einladen
    const row = el('div.inline-row');
    const input = el('input.text-field', {
      type: 'text', maxLength: 20, placeholder: 'Name einladen …',
      value: this.inviteName,
      on: {
        input: (e) => { this.inviteName = e.target.value; },
        keydown: (e) => { if (e.key === 'Enter') this.invite(); }
      }
    });
    row.appendChild(input);
    row.appendChild(btn('Einladen', () => this.invite(), 'btn-primary'));
    this.body.appendChild(row);

    if (this.members.length > 0) {
      this.body.appendChild(btn('Gruppe verlassen', () => this.leave(), 'btn-danger'));
    }

    this.body.appendChild(el('p.hint', {},
      text('Gruppen teilen Beute automatisch und erlauben Verliese mit mehreren Spielern.')));
  }

  invite() {
    const name = (this.inviteName || '').trim();
    if (!name) return toast('Namen eingeben.', 'warn');
    if (name === this.game.player?.name) return toast('Dich selbst kannst du nicht einladen.', 'warn');
    playUi('click');
    this.game.sendAction({ type: 'groupInvite', name });
    this.inviteName = '';
    toast(`Einladung an ${name} gesendet.`, 'info');
    if (this.open) this.render();
  }

  leave() {
    playUi('click');
    this.game.sendAction({ type: 'groupLeave' });
    this.members = [];
    this.render();
    toast('Gruppe verlassen.', 'info');
  }
}
