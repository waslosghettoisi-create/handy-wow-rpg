/**
 * ETERNIA · game/ui/social.js
 *
 * Sozialfenster: Freunde, Online-Stand, Spielersuche und die Werkzeuge, die
 * sonst nirgends hingehören (Einladung, Flüstern, Kopfgelder).
 *
 * Abgrenzung zu `group.js`:
 *  - `group.js` zeigt **die laufende Gruppe** (Server: `group_update`)
 *  - `social.js` zeigt **das Verzeichnis drumherum**: Freunde, wer online ist,
 *    wen man einladen kann. Es ist bewusst ein eigenes Fenster und wird in
 *    `ui/index.js` unter der Kennung `social` geführt (dort bisher nur ein
 *    Alias auf `group`).
 *
 * Der Server kennt nur `friend_add` (und `group_invite`). Freunde entfernen
 * kann er nicht — der Knopf erscheint deshalb nicht. Was der Server nicht
 * anbietet, wird hier auch nicht vorgetäuscht.
 */
import { Panel, el, text, clear, btn, toast, fmtNumber, playUi } from './core.js';
import { CLASSES, roleOf } from './classes.js';

const ROLE_ICONS = { tank: '🛡', healer: '✚', dps: '⚔' };

export class SocialPanel extends Panel {
  constructor(game) {
    super(game, { id: 'social', title: 'Soziales', icon: '👥', size: 'small' });
    this.tab = 'friends';
    this.query = '';
    this.friendInput = '';
    this.friends = [];
  }

  /** `friends`-Nachricht des Servers: Liste von Namen. */
  setFriends(list) {
    this.friends = Array.isArray(list) ? list.map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean) : [];
    if (this.open) this.render();
  }

  /**
   * `Panel` zeigt Fenster über `show()` (setzt `is-open`, rendert, spielt Ton).
   * Ein eigenes `open()` gab es nicht — der Aufruf lief ins Leere. Wer
   * „online" ist, weiß nur der reguläre Tick; ein eigener Befehl ist nicht nötig.
   */
  show() {
    super.show();
    this.render();
  }

  /* ---------------------------------------------------------
     Daten
     --------------------------------------------------------- */

  /** Alle bekannten Spieler: Gruppenmitglieder, Umgebung, Freunde. */
  knownPlayers() {
    const out = new Map();
    const add = (entry) => {
      if (!entry?.name || out.has(entry.name)) return;
      out.set(entry.name, {
        name: entry.name,
        cls: entry.cls || null,
        level: entry.level || null,
        hp: entry.hp ?? null,
        hpMax: entry.hpMax ?? null,
        online: entry.online !== false,
        friend: this.friends.includes(entry.name)
      });
    };
    for (const ally of this.game.nearbyAllies || []) add({ ...ally, online: true });
    const group = this.game.ui?.get?.('group');
    for (const name of group?.members || []) {
      add({ name, online: true });
    }
    for (const name of this.friends) add({ name, online: (this.game.nearbyAllies || []).some(a => a.name === name) });
    if (this.game.player?.name) add({ name: this.game.player.name, cls: this.game.player.class, level: this.game.player.level, online: true });
    return [...out.values()].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }

  /* ---------------------------------------------------------
     Darstellung
     --------------------------------------------------------- */

  render() {
    clear(this.body);
    this.body.appendChild(this.buildTabs());

    if (this.tab === 'friends') this.body.appendChild(this.buildFriends());
    else this.body.appendChild(this.buildSearch());

    this.body.appendChild(this.buildFooter());
  }

  buildTabs() {
    const tabs = el('div.social-tabs');
    const make = (id, label) => btn(label, () => {
      this.tab = id;
      playUi('click');
      this.render();
    }, this.tab === id ? 'btn-primary' : 'btn-ghost');
    tabs.appendChild(make('friends', `Freunde (${this.friends.length})`));
    tabs.appendChild(make('search', 'Spieler'));
    return tabs;
  }

  buildFriends() {
    const wrap = el('div.social-friends');

    /* Einladen */
    const row = el('div.inline-row');
    const input = el('input', {
      type: 'text', placeholder: 'Name eingeben …', maxlength: 16,
      value: this.friendInput, 'aria-label': 'Name'
    });
    input.addEventListener('input', (e) => { this.friendInput = e.target.value; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.addFriend(); }
    });
    row.appendChild(input);
    row.appendChild(btn('Freund hinzufügen', () => this.addFriend(), 'btn-primary'));
    wrap.appendChild(row);
    wrap.appendChild(el('p.hint', {}, text(
      'Der Server kennt nur Hinzufügen. Entfernen geht über den Gruppenführer.'
    )));

    /* Liste */
    const players = this.knownPlayers();
    if (!players.length) {
      wrap.appendChild(el('p.muted', {}, text('Niemand in Reichweite. Freunde erscheinen, sobald sie online sind.')));
      return wrap;
    }

    const list = el('div.social-list');
    for (const p of players) {
      const role = roleOf(p.cls);
      const row2 = el('div.social-row' + (p.online ? '.is-online' : '.is-offline'), {});
      row2.appendChild(el('span.social-state', { title: p.online ? 'online' : 'offline' }, text(p.online ? '●' : '○')));
      row2.appendChild(el('span.social-role', {
        style: { color: role?.color || '#cfe8ff' }, title: role?.name || ''
      }, text(ROLE_ICONS[role?.id] || ROLE_ICONS[role?.name?.toLowerCase?.()] || '•')));
      row2.appendChild(el('span.social-name', {}, text(p.name),
        p.friend ? el('span.social-badge', { title: 'Freund' }, text('★')) : null));
      row2.appendChild(el('span.social-class', {}, text(
        `${CLASSES[p.cls]?.name || p.cls || ''}${p.level ? ' · ' + p.level : ''}`
      )));

      const actions = el('span.social-actions');
      if (p.name !== this.game.player?.name) {
        actions.appendChild(btn('Einladen', () => {
          this.game.sendAction({ type: 'groupInvite', name: p.name });
          playUi('click');
          toast(`${p.name} eingeladen.`, 'info');
        }, 'btn-ghost'));
        actions.appendChild(btn('Flüstern', () => {
          // Der Chat des Servers kennt nur Welt und Gruppe; Flüstern läuft über
          // die Chat-Eingabe, die den Befehl clientseitig auflöst.
          this.game.hud?.elements?.chatInput?.focus?.();
          toast('Flüstern: /flüstern Name Text — der Server kennt nur Welt und Gruppe.', 'warn');
        }, 'btn-ghost'));
      }
      row2.appendChild(actions);
      list.appendChild(row2);
    }
    wrap.appendChild(list);
    return wrap;
  }

  buildSearch() {
    const wrap = el('div.social-search');
    const field = el('input', {
      type: 'search', placeholder: 'Spieler suchen …', value: this.query, 'aria-label': 'Suche'
    });
    field.addEventListener('input', (e) => { this.query = e.target.value.toLowerCase(); this.render(); });
    wrap.appendChild(field);

    const needle = this.query.trim();
    const hits = this.knownPlayers().filter(p => !needle || p.name.toLowerCase().includes(needle));
    if (!hits.length) {
      wrap.appendChild(el('p.muted', {}, text('Kein Treffer. Die Liste kennt nur Spieler in deiner Zone.')));
      return wrap;
    }

    const list = el('div.social-list');
    for (const p of hits) {
      list.appendChild(el('div.social-row' + (p.online ? '.is-online' : '.is-offline'), {},
        el('span.social-state', {}, text(p.online ? '●' : '○')),
        el('span.social-name', {}, text(p.name)),
        el('span.social-class', {}, text(`${CLASSES[p.cls]?.name || '—'} · Stufe ${p.level ?? '?'}`)),
        el('span.social-actions', {},
          p.name === this.game.player?.name ? null : [
            p.friend
              ? el('span.social-badge', {}, text('★ Freund'))
              : btn('Freund', () => { this.friendInput = p.name; this.tab = 'friends'; this.render(); this.addFriend(); }, 'btn-ghost'),
            btn('Einladen', () => this.game.sendAction({ type: 'groupInvite', name: p.name }), 'btn-ghost')
          ]
        )
      ));
    }
    wrap.appendChild(list);
    return wrap;
  }

  buildFooter() {
    const foot = el('div.social-footer');
    const group = this.game.ui?.get?.('group');
    foot.appendChild(el('span.hint', {}, text(
      `Gruppe: ${group?.members?.length || 1} · Zone: ${this.game.currentZoneName || '—'} · ${fmtNumber(this.game.onlineCount || 1)} online`
    )));
    foot.appendChild(el('span.spacer'));
    foot.appendChild(btn('Gruppe öffnen', () => {
      this.close();
      this.game.ui.openPanel('group');
    }, 'btn-ghost'));
    return foot;
  }

  /* ---------------------------------------------------------
     Aktionen
     --------------------------------------------------------- */

  addFriend() {
    const name = String(this.friendInput || '').trim();
    if (name.length < 3) { toast('Name zu kurz.', 'warn'); return; }
    this.game.sendAction({ type: 'friend_add', name });
    this.friendInput = '';
    playUi('click');
    this.render();
  }
}
