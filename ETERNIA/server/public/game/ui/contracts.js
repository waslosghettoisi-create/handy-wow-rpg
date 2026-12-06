/**
 * ETERNIA · game/ui/contracts.js
 *
 * Verträge (täglich/wöchentlich) und Ruf bei vier Fraktionen.
 *
 * Verträge sind der Hauptweg zu Ruf. Der Server erzeugt sie deterministisch
 * pro Tag (`server/src/contracts.js`), prüft Fortschritt bei jedem Ereignis
 * und zahlt die Belohnung genau einmal aus.
 */
import {
  Panel, el, text, clear, btn, toast, playUi, tabs, progressBar,
  fmtNumber, fmtGold, fmtDuration, fmtAgo
} from './core.js';

export const FACTIONS = {
  waechter: { id: 'waechter', name: 'Wächter der Stadt', icon: '🛡️', color: '#60a5fa', description: 'Bürgerwehr und Stadtwache. Belohnt Ordnung und Schutz der Schwachen.', sells: ['ring', 'amulet'] },
  zunft: { id: 'zunft', name: 'Handwerkerzunft', icon: '⚒️', color: '#f59e0b', description: 'Schmiede, Alchemisten und Lederer. Belohnt Handwerk und Sammeln.', sells: ['weapon', 'gloves'] },
  kirche: { id: 'kirche', name: 'Kirche des Lichts', icon: '✨', color: '#fde68a', description: 'Priester und Heiler. Belohnt Heilung und Barmherzigkeit.', sells: ['helm', 'chest'] },
  schattenbund: { id: 'schattenbund', name: 'Schattenbund', icon: '🌑', color: '#a78bfa', description: 'Die Diebesgilde. Belohnt Heimlichkeit und schnelle Arbeit.', sells: ['boots', 'legs'] }
};

export const FACTION_ORDER = Object.keys(FACTIONS);

export const REPUTATION_TIERS = [
  { id: 'feindlich', name: 'Feindlich', min: -6000, max: -3000, color: '#ef4444' },
  { id: 'unfreundlich', name: 'Unfreundlich', min: -3000, max: 0, color: '#f97316' },
  { id: 'neutral', name: 'Neutral', min: 0, max: 3000, color: '#a3a3a3' },
  { id: 'freundlich', name: 'Freundlich', min: 3000, max: 9000, color: '#84cc16' },
  { id: 'wohlwollend', name: 'Wohlwollend', min: 9000, max: 21000, color: '#22c55e' },
  { id: 'respektiert', name: 'Respektiert', min: 21000, max: 42000, color: '#3b82f6' },
  { id: 'verehrt', name: 'Verehrt', min: 42000, max: 999999, color: '#a855f7' }
];

export function tierOf(rep) {
  for (let i = REPUTATION_TIERS.length - 1; i >= 0; i--) {
    if (rep >= REPUTATION_TIERS[i].min) return REPUTATION_TIERS[i];
  }
  return REPUTATION_TIERS[0];
}

const TARGET_LABELS = {
  kills: 'Gegner erlegen',
  gather: 'Materialien sammeln',
  craft: 'Gegenstände herstellen',
  dungeon: 'Verliese abschließen',
  boss: 'Endbosse besiegen',
  heal: 'Heilung wirken',
  gold_spend: 'Gold ausgeben',
  collect: 'Gegenstände aufsammeln'
};

export class ContractsPanel extends Panel {
  constructor(game) {
    super(game, { id: 'contracts', title: 'Verträge & Ruf', icon: '📜', size: 'large' });
    this.data = null;
    this.tab = 'daily';
    this.reputation = null;
  }

  setView(data) {
    this.data = data;
    if (data?.reputation) this.syncReputation(data.reputation);
    if (this.open) this.render();
  }

  syncReputation(list) {
    const map = {};
    for (const r of list) map[r.id] = r;
    this.reputation = map;
    if (this.game) this.game.reputation = map;
  }

  render() {
    clear(this.body);
    const d = this.data;
    if (!d) {
      this.body.appendChild(el('p.muted', {}, text('Verträge werden geladen …')));
      this.body.appendChild(btn('Neu laden', () => this.game.sendAction({ type: 'contracts' }), 'btn-ghost'));
      return;
    }
    if (d.unlocked === false) {
      this.body.appendChild(el('p.muted', {}, text('Verträge sind ab Stufe 5 verfügbar.')));
      return;
    }

    this.renderReputationStrip();

    this.body.appendChild(tabs([
      { id: 'daily', label: 'Täglich', icon: '☀️' },
      { id: 'weekly', label: 'Wöchentlich', icon: '📅' }
    ], (id) => { this.tab = id; this.render(); }, this.tab));

    const list = this.tab === 'daily' ? d.daily : d.weekly;
    const resetIn = this.tab === 'daily' ? d.dailyResetIn : d.weeklyResetIn;
    if (resetIn) {
      this.body.appendChild(el('p.hint', {}, text(`Neue Verträge in ${fmtDuration(resetIn)}.`)));
    }

    if (!list?.length) {
      this.body.appendChild(el('p.muted', {}, text('Keine Verträge in diesem Zeitraum.')));
      return;
    }
    for (const c of list) this.body.appendChild(this.buildContract(c));
  }

  renderReputationStrip() {
    const strip = el('div.reputation-strip');
    for (const id of FACTION_ORDER) {
      const def = FACTIONS[id];
      const rep = this.data.reputation?.find(r => r.id === id);
      const value = rep?.value ?? 0;
      const tier = tierOf(value);
      const chip = el('div.reputation-chip', {
        style: { borderColor: rep?.tierColor || tier.color },
        title: `${def.name}\n${def.description}`
      },
        el('span.reputation-icon', {}, text(def.icon)),
        el('div', {},
          el('strong', {}, text(rep?.tierName || tier.name)),
          el('div.muted', {}, text(`${fmtNumber(value)} Ruf`)),
          rep?.discount > 0
            ? el('div.discount', {}, text(`−${Math.round(rep.discount * 100)} % beim Händler`))
            : null
        )
      );
      strip.appendChild(chip);
    }
    this.body.appendChild(strip);
  }

  buildContract(c) {
    const pct = c.count ? Math.min(1, c.progress / c.count) : 0;
    const card = el('div.contract-card' + (c.completed ? '.is-complete' : ''), {},
      el('div.contract-head', {},
        el('span.contract-faction', { title: c.factionName, style: { color: FACTIONS[c.faction]?.color } },
          text(`${c.factionIcon || ''}`)),
        el('div', {},
          el('strong', {}, text(c.name)),
          el('div.muted', {}, text(c.description || ''))
        ),
        el('span.contract-progress', {}, text(`${fmtNumber(c.progress)} / ${fmtNumber(c.count)}`))
      ),
      progressBar(pct, { color: c.completed ? '#4ade80' : '#60a5fa', height: 8 }),
      el('div.contract-meta', {},
        el('span', {}, text(`Ziel: ${TARGET_LABELS[c.targetType] || c.targetType}`)),
        el('span', {}, text(
          `Belohnung: ${c.rewards?.gold ? fmtGold(c.rewards.gold) : ''}${c.rewards?.xp ? ' · ' + fmtNumber(c.rewards.xp) + ' EP' : ''}${c.rewards?.rep ? ' · ' + fmtNumber(c.rewards.rep) + ' Ruf' : ''}`)),
        c.expiresIn ? el('span.muted', {}, text(`läuft ab in ${fmtDuration(c.expiresIn)}`)) : null
      )
    );
    if (c.completed && !c.claimed) {
      card.appendChild(btn('Belohnung abholen', () => {
        playUi('success');
        this.game.sendAction({ type: 'contractClaim', contractId: c.id });
        toast('Belohnung abgeholt.', 'success');
      }, 'btn-primary'));
    } else if (c.claimed) {
      card.appendChild(el('span.claimed-mark', {}, text('✓ abgeholt')));
    }
    return card;
  }
}

/* =========================================================
   Ruf-Fenster (eigene kleine Ansicht)
   ========================================================= */

export class ReputationPanel extends Panel {
  constructor(game) {
    super(game, { id: 'reputation', title: 'Ruf', icon: '🤝', size: 'medium' });
  }

  render() {
    clear(this.body);
    const rep = this.game.reputation || {};
    for (const id of FACTION_ORDER) {
      const def = FACTIONS[id];
      const entry = Array.isArray(rep) ? rep.find(r => r.id === id) : rep[id];
      const value = entry?.value ?? (typeof entry === 'number' ? entry : 0);
      const tier = tierOf(value);
      const nextTier = REPUTATION_TIERS.find(t => t.min > value);
      const span = nextTier ? nextTier.min - Math.max(0, tier.min) : 1;
      const pct = nextTier ? Math.min(1, (value - Math.max(0, tier.min)) / Math.max(1, span)) : 1;

      this.body.appendChild(el('div.reputation-block', {},
        el('div.reputation-block-head', {},
          el('span.reputation-icon', {}, text(def.icon)),
          el('div', {},
            el('strong', {}, text(def.name)),
            el('div', { style: { color: entry?.tierColor || tier.color } }, text(`${entry?.tierName || tier.name} · ${fmtNumber(value)} Ruf`))
          ),
          entry?.discount > 0
            ? el('span.discount-badge', {}, text(`−${Math.round(entry.discount * 100)} %`))
            : null
        ),
        progressBar(pct, { color: entry?.tierColor || tier.color, height: 6 }),
        el('p.hint', {}, text(
          nextTier
            ? `Noch ${fmtNumber(Math.max(0, nextTier.min - value))} Ruf bis „${nextTier.name}".`
            : 'Höchste Rufstufe erreicht.'
        )),
        el('p.muted', {}, text(def.description))
      ));
    }
    this.body.appendChild(btn('Verträge ansehen', () => this.game.ui.openPanel('contracts'), 'btn-ghost'));
  }
}
