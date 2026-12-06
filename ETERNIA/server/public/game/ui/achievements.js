/**
 * ETERNIA · game/ui/achievements.js
 *
 * Erfolgsfenster mit Bestiarium.
 *
 * Zwei Reiter:
 *  - **Erfolge** — nach Kategorie gruppiert, mit Fortschrittsbalken, Punkten
 *    und Belohnungen. Versteckte Erfolge zeigen „???" bis sie fertig sind.
 *  - **Bestiarium** — Abschusszahlen je Gegnertyp, Stufe und Dauerbonus.
 *
 * Was „fertig" heißt, entscheidet der Server (`collectibles.js`). Der Client
 * rechnet nur die Anzeige; `achievementValue()` spiegelt dieselbe Logik.
 */
import {
  Panel, el, text, clear, btn, toast, playUi, tabs, progressBar,
  fmtNumber, fmtPercent, attachTooltip
} from './core.js';
import {
  ACHIEVEMENTS, ACHIEVEMENT_BY_ID, ACHIEVEMENT_CATEGORIES, CATEGORY_NAMES, CATEGORY_ICONS,
  TOTAL_POINTS, BESTIARY_TIERS,
  achievementValue, achievementPercent, achievementsView, bestiaryView, progressText
} from '../data/achievements.js';
import { MOBS } from '../data/mobs.js';
import { LOOT_TABLES, lootPreview } from '../data/loot-tables.js';

export class AchievementsPanel extends Panel {
  constructor(game) {
    super(game, { id: 'achievements', title: 'Erfolge', icon: '🏆', size: 'large' });
    this.progress = null;   // { completed: {}, claimed: {} }
    this.collectibles = null;
    this.tab = 'achievements';
    this.category = 'kampf';
    this.showCompleted = true;
  }

  setData({ progress, collectibles }) {
    if (progress) this.progress = progress;
    if (collectibles) this.collectibles = collectibles;
    if (this.open) this.render();
  }

  /** Kontext für Fortschrittsberechnung aus dem Spielzustand. */
  buildContext() {
    const p = this.game.player || {};
    const cols = this.collectibles || {};
    const counters = {
      kills: cols.counters?.kills || 0,
      boss: cols.counters?.boss || 0,
      dungeons: cols.counters?.dungeons || 0,
      raids: cols.counters?.raids || 0,
      gather: cols.counters?.gather || 0,
      craft: cols.counters?.craft || 0,
      deaths: cols.counters?.deaths || 0,
      flawless_boss: cols.counters?.flawless_boss || 0,
      contract: cols.counters?.contract || 0,
      socket: cols.counters?.socket || 0
    };
    const repValues = Object.values(this.game.reputation || {})
      .map(r => (typeof r === 'number' ? r : r?.value || 0));
    return {
      counters,
      level: p.level || 1,
      gold: p.gold || 0,
      talentPoints: this.game.talentPointsSpent || 0,
      professionRank: this.game.highestProfessionRank || 0,
      reputation: repValues.length ? Math.max(...repValues) : 0
    };
  }

  render() {
    clear(this.body);
    const ctx = this.buildContext();
    const view = achievementsView(this.progress || {}, ctx);

    // Kopf
    this.body.appendChild(el('div.achievements-header', {},
      el('div.points-badge', {},
        el('span.points-value', {}, text(fmtNumber(view.points))),
        el('span.points-total', {}, text(`/ ${fmtNumber(view.totalPoints)}`))
      ),
      el('div.header-info', {},
        el('strong', {}, text(`${view.completed} von ${view.total} Erfolgen`)),
        el('div.muted', {}, text(`${view.percent} % abgeschlossen`)),
        progressBar(view.total ? view.completed / view.total : 0, { color: '#facc15', height: 8 })
      ),
      view.activeTitle
        ? el('span.active-title', {}, text(`Titel: ${view.activeTitle}`))
        : null
    ));

    this.body.appendChild(tabs([
      { id: 'achievements', label: 'Erfolge', icon: '🏆' },
      { id: 'bestiary', label: 'Bestiarium', icon: '📖' },
      { id: 'titles', label: 'Titel', icon: '👑' }
    ], (id) => { this.tab = id; this.render(); }, this.tab));

    if (this.tab === 'achievements') this.renderAchievements(view, ctx);
    else if (this.tab === 'bestiary') this.renderBestiary();
    else this.renderTitles(view);
  }

  renderAchievements(view, ctx) {
    // Kategorieauswahl
    const chips = el('div.category-chips');
    for (const cat of ACHIEVEMENT_CATEGORIES) {
      const group = view.categories.find(c => c.id === cat);
      const done = group.achievements.filter(a => a.completed).length;
      const chip = el('button.category-chip' + (this.category === cat ? '.is-active' : ''), {
        type: 'button',
        on: { click: () => { this.category = cat; playUi('click'); this.render(); } }
      },
        el('span', {}, text(CATEGORY_ICONS[cat] || '•')),
        el('span', {}, text(CATEGORY_NAMES[cat])),
        el('span.chip-count', {}, text(`${done}/${group.achievements.length}`))
      );
      chips.appendChild(chip);
    }
    this.body.appendChild(chips);

    const group = view.categories.find(c => c.id === this.category);
    if (!group) return;

    let list = group.achievements;
    if (!this.showCompleted) list = list.filter(a => !a.completed);

    const wrap = el('div.achievement-grid');
    for (const ach of list) {
      const card = el('div.achievement-card' + (ach.completed ? '.is-complete' : ''), {},
        el('div.achievement-top', {},
          el('span.achievement-icon', {}, text(ach.icon)),
          el('div.achievement-text', {},
            el('strong', {}, text(ach.name)),
            el('div.muted', {}, text(ach.description))
          ),
          el('span.achievement-points', { title: 'Erfolgspunkte' }, text(`${ach.points} P`))
        )
      );

      if (!ach.completed) {
        const achDef = ACHIEVEMENT_BY_ID[ach.id];
        card.appendChild(el('div.achievement-progress-row', {},
          progressBar(achievementPercent(achDef, ctx), { color: '#60a5fa', height: 6 }),
          el('span.achievement-progress-text', {}, text(progressText(achDef, ctx)))
        ));
      } else {
        card.appendChild(el('div.achievement-done', {}, text('✓ Abgeschlossen')));
        if (ach.reward) {
          const parts = [];
          if (ach.reward.gold) parts.push(`${fmtNumber(ach.reward.gold)} Gold`);
          if (ach.reward.xp) parts.push(`${fmtNumber(ach.reward.xp)} EP`);
          if (ach.reward.title) parts.push(`Titel „${ach.reward.title}"`);
          if (parts.length) {
            card.appendChild(el('div.achievement-reward', {}, text('Belohnung: ' + parts.join(' · '))));
          }
        }
      }
      wrap.appendChild(card);
    }
    this.body.appendChild(wrap);

    this.body.appendChild(el('label.checkbox-row', {},
      el('input', {
        type: 'checkbox', checked: this.showCompleted,
        on: { change: (e) => { this.showCompleted = e.target.checked; this.render(); } }
      }),
      el('span', {}, text('Abgeschlossene Erfolge anzeigen'))
    ));
  }

  renderBestiary() {
    const view = bestiaryView(this.collectibles || {}, MOBS);

    this.body.appendChild(el('p.hint', {}, text(
      `${view.known} von ${view.total} Gegnertypen erforscht (${view.percent} %). Höhere Stufen geben dauerhaft mehr Schaden und bessere Beute.`)));

    // Stufenübersicht
    const tierRow = el('div.bestiary-tiers');
    for (const tier of BESTIARY_TIERS) {
      tierRow.appendChild(el('div.bestiary-tier', {},
        el('strong', {}, text(tier.name)),
        el('div.muted', {}, text(`${tier.kills} Kills`)),
        tier.damageBonus > 0
          ? el('div.bonus', {}, text(`+${Math.round(tier.damageBonus * 100)} % Schaden · +${Math.round(tier.lootBonus * 100)} % Beute`))
          : el('div.muted', {}, text('kein Bonus'))
      ));
    }
    this.body.appendChild(tierRow);

    // Einträge
    for (const entry of view.entries) {
      const row = el('div.bestiary-row' + (entry.kills > 0 ? '.is-known' : ''), {},
        el('span.bestiary-icon', {}, text(entry.icon)),
        el('div.bestiary-info', {},
          el('strong', {}, text(entry.name)),
          el('div.muted', {}, text(
            `${fmtNumber(entry.kills)} Kills · Stufe ${entry.level} (${entry.levelName})`))
        ),
        el('div.bestiary-progress', {},
          progressBar(entry.progress, { color: '#a78bfa', height: 6 }),
          entry.nextName
            ? el('span.bestiary-next', {}, text(`bis „${entry.nextName}": ${fmtNumber(entry.nextKills)}`))
            : el('span.bestiary-next', {}, text('vollendet'))
        )
      );
      const loot = LOOT_TABLES[entry.type];
      if (loot) attachTooltip(row, () => `Beute:\n${lootPreview(entry.type)}`);
      this.body.appendChild(row);
    }
  }

  renderTitles(view) {
    const titles = view.titles || [];
    if (!titles.length) {
      this.body.appendChild(el('p.muted', {}, text('Noch kein Titel freigeschaltet. Titel gibt es für besondere Erfolge.')));
      return;
    }
    this.body.appendChild(el('p.hint', {}, text('Angezeigte Titel erscheinen unter deinem Namen.')));
    for (const title of titles) {
      this.body.appendChild(el('div.title-row', {},
        el('span.title-name', {}, text(title)),
        btn(view.activeTitle === title ? 'Aktiv' : 'Anlegen', () => {
          this.game.sendAction({ type: 'setTitle', title });
          toast(`Titel „${title}" angelegt.`, 'success');
        }, view.activeTitle === title ? 'btn-ghost' : 'btn-primary')
      ));
    }
  }
}
