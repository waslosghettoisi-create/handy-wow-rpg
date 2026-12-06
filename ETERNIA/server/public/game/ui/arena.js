/**
 * ETERNIA · game/ui/arena.js
 *
 * Arena: Rang, Warteschlange, laufendes Duell, Bestenliste.
 *
 * Punkte, Matchmaking und Elo rechnet `server/src/arena.js`. Der Client zeigt
 * Rang und Gegner und sendet `arena_queue`, `arena_leave`, `arena_forfeit`.
 */
import {
  Panel, el, text, clear, btn, toast, playUi, tabs, progressBar,
  fmtNumber, fmtDuration, fmtPercent, confirmDialog
} from './core.js';

export const ARENA_RULES = {
  startRating: 1200,
  minRating: 800,
  maxRating: 3500,
  kFactorNew: 32,
  kFactorMid: 24,
  kFactorVeteran: 16,
  newThreshold: 30,
  veteranThreshold: 100,
  seasonLengthWeeks: 8,
  queueTimeoutSeconds: 120,
  matchDurationSeconds: 180,
  preparationSeconds: 10,
  maxTeamSize: 3,
  formats: {
    duel: { id: 'duel', name: 'Duell 1v1', size: 1, icon: '⚔️', minLevel: 10 },
    arena3: { id: 'arena3', name: 'Arena 3v3', size: 3, icon: '🛡️', minLevel: 20 }
  }
};

export const ARENA_TIERS = [
  { id: 'holz', name: 'Holz', min: 0, max: 999, icon: '🪵', color: '#a16207' },
  { id: 'bronze', name: 'Bronze', min: 1000, max: 1399, icon: '🥉', color: '#b45309' },
  { id: 'silber', name: 'Silber', min: 1400, max: 1799, icon: '🥈', color: '#94a3b8' },
  { id: 'gold', name: 'Gold', min: 1800, max: 2199, icon: '🥇', color: '#eab308' },
  { id: 'platin', name: 'Platin', min: 2200, max: 2599, icon: '💠', color: '#22d3ee' },
  { id: 'diamant', name: 'Diamant', min: 2600, max: 2999, icon: '💎', color: '#60a5fa' },
  { id: 'legende', name: 'Legende', min: 3000, max: 99999, icon: '🌟', color: '#a855f7' }
];

export function tierForRating(rating) {
  for (let i = ARENA_TIERS.length - 1; i >= 0; i--) {
    if (rating >= ARENA_TIERS[i].min) return ARENA_TIERS[i];
  }
  return ARENA_TIERS[0];
}

export class ArenaPanel extends Panel {
  constructor(game) {
    super(game, { id: 'arena', title: 'Arena', icon: '⚔️', size: 'large' });
    this.data = null;      // Serverantwort `arena`
    this.queue = null;     // `arena_queue`
    this.match = null;     // laufendes Match
    this.tab = 'ranks';
    this.format = 'duel';
    this.countdown = 0;
  }

  setView(data) {
    this.data = data;
    this.match = data?.match || null;
    if (this.match) this.countdown = Math.max(0, Math.round(((this.match.preparationEndsAt || 0) - Date.now()) / 1000));
    if (this.open) this.render();
  }

  setQueue(msg) {
    this.queue = msg.left ? null : msg;
    if (this.open) this.render();
  }

  setMatch(match) {
    this.match = match;
    if (this.open) this.render();
  }

  tick(dt) {
    if (this.match && this.match.state === 'preparing') {
      const left = Math.max(0, Math.round(((this.match.preparationEndsAt || 0) - Date.now()) / 1000));
      if (left !== this.countdown) {
        this.countdown = left;
        if (this.open) this.render();
      }
    }
  }

  render() {
    clear(this.body);

    if (this.match) return this.renderMatch();

    // Rangzeile
    const d = this.data;
    const rating = d?.rating ?? ARENA_RULES.startRating;
    const tier = d ? { id: d.tier, name: d.tierName, icon: d.tierIcon, color: d.tierColor } : tierForRating(rating);

    const head = el('div.arena-header');
    head.appendChild(el('div.arena-tier', { style: { borderColor: tier.color, color: tier.color } },
      el('span.arena-tier-icon', {}, text(tier.icon || '⚔️')),
      el('div', {},
        el('strong', {}, text(tier.name || 'Gold')),
        el('div.muted', {}, text(`${fmtNumber(rating)} Wertung`))
      )
    ));
    if (d) {
      head.appendChild(el('div.arena-stats', {},
        el('div.stat', {}, el('span.muted', {}, text('Siege')), el('strong', {}, text(fmtNumber(d.wins || 0)))),
        el('div.stat', {}, el('span.muted', {}, text('Niederlagen')), el('strong', {}, text(fmtNumber(d.losses || 0)))),
        el('div.stat', {}, el('span.muted', {}, text('Siegquote')), el('strong', {}, text(fmtPercent((d.winRate || 0) / 100)))),
        el('div.stat', {}, el('span.muted', {}, text('Serie')), el('strong', {}, text(d.streak > 0 ? `+${d.streak}` : String(d.streak || 0))))
      ));
      if (d.nextTier) {
        head.appendChild(el('div.arena-next', {},
          text(`Bis ${d.nextTier.name}: ${fmtNumber(d.nextTier.remaining)} Punkte`)));
      }
    }
    this.body.appendChild(head);

    // Warteschlange
    if (!this.queue) {
      const row = el('div.arena-formats');
      for (const fmt of Object.values(ARENA_RULES.formats)) {
        const locked = (this.game.player?.level || 1) < fmt.minLevel;
        const card = el('div.arena-format' + (this.format === fmt.id ? '.is-selected' : ''), {},
          el('div.format-head', {}, el('span', {}, text(fmt.icon)), el('strong', {}, text(fmt.name))),
          el('div.muted', {}, text(locked ? `Ab Stufe ${fmt.minLevel}` : 'Bereit zum Anmelden')),
          btn('Anmelden', () => {
            if (locked) return toast(`Erst ab Stufe ${fmt.minLevel}.`, 'warn');
            this.format = fmt.id;
            playUi('click');
            this.game.sendAction({ type: 'arenaQueue', format: fmt.id });
          }, locked ? 'btn-ghost' : 'btn-primary')
        );
        row.appendChild(card);
      }
      this.body.appendChild(row);
    } else {
      const q = el('div.arena-queue', {},
        el('span.spinner-dot'),
        el('div', {},
          el('strong', {}, text(`Warteschlange: ${this.queue.format === 'arena3' ? '3v3' : '1v1'}`)),
          el('div.muted', {}, text(`Position ${this.queue.position ?? '?'} · Wartezeit bis ${ARENA_RULES.queueTimeoutSeconds} s`))
        ),
        btn('Abmelden', () => {
          this.game.sendAction({ type: 'arenaLeave' });
          this.queue = null;
          this.render();
        }, 'btn-ghost')
      );
      this.body.appendChild(q);
    }

    this.body.appendChild(tabs([
      { id: 'ranks', label: 'Bestenliste', icon: '🏆' },
      { id: 'rules', label: 'Regeln', icon: '📜' }
    ], (id) => { this.tab = id; this.render(); }, this.tab));

    if (this.tab === 'ranks') this.renderLeaderboard();
    else this.renderRules();
  }

  renderLeaderboard() {
    const entries = this.data?.leaderboard || [];
    if (!entries.length) {
      this.body.appendChild(el('p.muted', {}, text('Noch keine Kämpfe in dieser Saison.')));
      return;
    }
    const table = el('table.data-table.leaderboard');
    table.appendChild(el('thead', {}, el('tr', {},
      el('th', {}, text('#')), el('th', {}, text('Name')),
      el('th', {}, text('Rang')), el('th', {}, text('Wertung')),
      el('th', {}, text('S/N'))
    )));
    const tbody = el('tbody');
    entries.slice(0, 20).forEach((e, i) => {
      const tier = tierForRating(e.rating || ARENA_RULES.startRating);
      tbody.appendChild(el('tr', {},
        el('td', {}, text(String(i + 1))),
        el('td', {}, text(e.name || '—')),
        el('td', { style: { color: tier.color } }, text(`${tier.icon} ${tier.name}`)),
        el('td', {}, text(fmtNumber(e.rating || 0))),
        el('td.muted', {}, text(`${e.wins || 0}/${e.losses || 0}`))
      ));
    });
    table.appendChild(tbody);
    this.body.appendChild(table);

    if (this.data?.season) {
      this.body.appendChild(el('p.hint', {}, text(
        `Saison ${this.data.season} · endet in ${fmtDuration(this.data.seasonEndsIn || 0)}`)));
    }
  }

  renderRules() {
    const wrap = el('div.arena-rules');
    const rules = [
      ['Wertung', `Start ${ARENA_RULES.startRating}, Saison-Schutz ab ${ARENA_RULES.minRating}, Höchstwert ${ARENA_RULES.maxRating}.`],
      ['Elo-Faktor', `${ARENA_RULES.kFactorNew} (unter ${ARENA_RULES.newThreshold} Kämpfen), ${ARENA_RULES.kFactorMid} (bis ${ARENA_RULES.veteranThreshold}), danach ${ARENA_RULES.kFactorVeteran}.`],
      ['Matchdauer', `${ARENA_RULES.matchDurationSeconds} s, Vorbereitung ${ARENA_RULES.preparationSeconds} s.`],
      ['Warteschlange', `Abbruch nach ${ARENA_RULES.queueTimeoutSeconds} s ohne Gegner; danach erneute Anmeldung nötig.`],
      ['Ränge', ARENA_TIERS.map(t => `${t.icon} ${t.name} (${t.min}–${t.max === 99999 ? '∞' : t.max})`).join(' · ')],
      ['Saison', `${ARENA_RULES.seasonLengthWeeks} Wochen; Rangbelohnungen am Saisonende.`]
    ];
    for (const [title, body] of rules) {
      wrap.appendChild(el('div.rule-row', {},
        el('strong', {}, text(title)),
        el('p', {}, text(body))
      ));
    }
    this.body.appendChild(wrap);
  }

  /* ---------------------------------------------------------
     Laufendes Match
     --------------------------------------------------------- */

  renderMatch() {
    const m = this.match;
    if (m.state === 'preparing') {
      this.body.appendChild(el('div.arena-countdown', {},
        el('div.countdown-value', {}, text(String(this.countdown || ARENA_RULES.preparationSeconds))),
        el('p', {}, text('Bereit machen …'))
      ));
    }

    const team = (label, list, color) => el('div.arena-team', { style: { borderColor: color } },
      el('h4', { style: { color } }, text(label)),
      ...(list || []).map(p => el('div.arena-fighter', {},
        el('span', {}, text(p.name || '—')),
        el('span.muted', {}, text(fmtNumber(p.rating || ARENA_RULES.startRating)))
      ))
    );

    const teams = el('div.arena-teams');
    teams.appendChild(team('Team A', m.teamA, '#60a5fa'));
    teams.appendChild(el('div.arena-vs', {}, text('VS')));
    teams.appendChild(team('Team B', m.teamB, '#f87171'));
    this.body.appendChild(teams);

    if (m.state === 'running') {
      const remaining = m.endsAt ? Math.max(0, Math.round((m.endsAt - Date.now()) / 1000)) : ARENA_RULES.matchDurationSeconds;
      this.body.appendChild(progressBar(remaining / ARENA_RULES.matchDurationSeconds, {
        color: remaining < 30 ? '#ef4444' : '#60a5fa', height: 8,
        label: `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
      }));
    }

    if (m.state === 'finished') {
      const won = m.winner === 'A';
      this.body.appendChild(el('div.arena-result' + (won ? '.win' : '.loss'), {},
        el('strong', {}, text(won ? 'Sieg!' : 'Niederlage')),
        el('div.muted', {}, text(m.ratingDelta != null ? `${m.ratingDelta > 0 ? '+' : ''}${m.ratingDelta} Wertung` : ''))
      ));
    }

    const actions = el('div.arena-actions');
    if (m.state === 'running') {
      actions.appendChild(btn('Aufgeben', () => {
        confirmDialog(this.body, {
          title: 'Kampf aufgeben?',
          message: 'Du verlierst Wertung wie bei einer Niederlage.',
          okLabel: 'Aufgeben', danger: true
        }).then(ok => { if (ok) this.game.sendAction({ type: 'arenaForfeit' }); });
      }, 'btn-danger'));
    }
    if (m.state === 'finished') {
      actions.appendChild(btn('Zurück', () => {
        this.match = null;
        this.game.sendAction({ type: 'arenaView' });
        this.render();
      }, 'btn-primary'));
    }
    this.body.appendChild(actions);
  }
}
