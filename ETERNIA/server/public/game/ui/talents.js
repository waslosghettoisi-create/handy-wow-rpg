/**
 * ETERNIA · game/ui/talents.js
 *
 * Talentfenster: drei Spezialisierungen je Klasse, je sechs Talente in drei
 * Tiers. Zeigt verfügbare und verbrauchte Punkte, Sperren (Tier N braucht
 * 3 Punkte in Tier N−1, Spec ab Stufe 10), Kosten fürs Umskillen und die
 * Vorschau, was ein weiterer Rang bringt.
 *
 * Die Daten stammen aus `data/talents.js`, das wiederum aus der Serverdatei
 * erzeugt wurde. Geändert wird nur über den Server (`SendTalentLearn`).
 */
import { Panel, el, text, clear, btn, toast, attachTooltip, fmtGold, confirmDialog, progressBar } from './core.js';
import { TALENT_TREES, TALENT_RULES, talentPointsFor } from '../data/talents.js';
import { classOf } from './classes.js';

export class TalentPanel extends Panel {
  constructor(game) {
    super(game, { id: 'talents', title: 'Talente', icon: '✦', size: 'full' });
    this.activeSpec = null;
    this.hoverTalent = null;
    this.previewRank = 0;
  }

  render() {
    clear(this.body);
    const state = this.state();
    const tree = TALENT_TREES[state.classId] || TALENT_TREES.warrior;

    this.body.appendChild(this.buildHeader(state, tree));

    if (state.level < TALENT_RULES.specLevel) {
      this.body.appendChild(el('div.talent-locked', {},
        el('h3', {}, text('Spezialisierung noch gesperrt')),
        el('p', {}, text(
          `Ab Stufe ${TALENT_RULES.specLevel} kannst du eine von drei Spezialisierungen wählen. ` +
          `Aktuell: Stufe ${state.level}. Talentpunkte kannst du schon jetzt verteilen — ` +
          `aber erst ab Stufe ${TALENT_RULES.specLevel} zählt die Wahl.`
        ))
      ));
    }

    const specBar = el('div.spec-bar');
    for (const spec of tree.specs) {
      const points = this.pointsInSpec(state, spec.id);
      const isActive = (this.activeSpec || state.specId) === spec.id;
      const card = el('button.spec-card' + (isActive ? '.active' : ''), {
        type: 'button',
        on: {
          click: () => {
            if (state.level < TALENT_RULES.specLevel) {
              toast(`Spezialisierung erst ab Stufe ${TALENT_RULES.specLevel}.`, 'warn');
              return;
            }
            this.activeSpec = spec.id;
            this.game.sendAction({ type: 'chooseSpec', specId: spec.id });
            this.render();
          }
        }
      },
        el('span.spec-icon', {}, text(spec.icon)),
        el('span.spec-name', {}, text(spec.name)),
        el('span.spec-points', {}, text(`${points} Punkte`))
      );
      if (spec.description) {
        attachTooltip(card, el('div.tt-item', {}, el('div.tt-desc', {}, text(spec.description))));
      }
      specBar.appendChild(card);
    }
    this.body.appendChild(specBar);

    const active = tree.specs.find(s => s.id === (this.activeSpec || state.specId)) || tree.specs[0];
    const columns = el('div.talent-columns');
    columns.appendChild(this.buildTree(state, active));
    columns.appendChild(this.buildSidebar(state, active));
    this.body.appendChild(columns);
    this.body.appendChild(this.buildFooter(state));
  }

  state() {
    const p = this.game.player || {};
    const level = p.level || 1;
    return {
      classId: p.class || 'warrior',
      level,
      specId: p.specId || this.game.specId || null,
      allocation: p.talents || this.game.talentAllocation || {},
      total: talentPointsFor(level),
      spent: this.game.talentPointsSpent ?? this.countSpent(p.talents || {}),
      respecCooldown: this.game.respecCooldown || 0
    };
  }

  countSpent(allocation) {
    let n = 0;
    for (const spec of Object.values(allocation || {})) {
      for (const r of Object.values(spec || {})) n += Math.max(0, Number(r) || 0);
    }
    return n;
  }

  pointsInSpec(state, specId) {
    const spec = (state.allocation || {})[specId] || {};
    return Object.values(spec).reduce((sum, r) => sum + (Number(r) || 0), 0);
  }

  rankOf(state, talentId, specId) {
    return ((state.allocation || {})[specId] || {})[talentId] || 0;
  }

  /* ---------------------------------------------------------
     Kopf
     --------------------------------------------------------- */

  buildHeader(state, tree) {
    const cls = classOf(state.classId);
    const head = el('div.talent-header');
    head.appendChild(el('div.talent-class', { style: { borderColor: cls.color } },
      el('span', {}, text(cls.icon)),
      el('div', {},
        el('strong', {}, text(cls.name)),
        el('span.talent-sub', {}, text(`Stufe ${state.level}`))
      )
    ));

    const points = el('div.talent-points');
    points.appendChild(el('span.points-big', {}, text(`${state.total - state.spent}`)));
    points.appendChild(el('span.points-label', {}, text('verfügbare Punkte')));
    head.appendChild(points);

    head.appendChild(el('div.talent-info', {},
      el('div', {}, text(`Gesamt: ${state.total} · Verbraucht: ${state.spent}`)),
      el('div.small', {}, text(
        `Ein Punkt alle ${TALENT_RULES.pointsPerLevels} Stufen. Tier N braucht ` +
        `${TALENT_RULES.pointsRequiredPerTier} Punkte in Tier N−1.`
      ))
    ));
    return head;
  }

  /* ---------------------------------------------------------
     Baum
     --------------------------------------------------------- */

  buildTree(state, spec) {
    const treeCol = el('div.talent-tree');
    treeCol.appendChild(el('h4.tree-title', {}, text(`${spec.icon} ${spec.name}`)));

    const tiers = [1, 2, 3];
    for (const tier of tiers) {
      const talents = spec.talents.filter(t => t.tier === tier);
      const pointsBefore = this.pointsInTierBefore(state, spec, tier);
      const unlocked = tier === 1 || pointsBefore >= TALENT_RULES.pointsRequiredPerTier;

      const row = el('div.talent-tier' + (unlocked ? '' : '.locked'));
      row.appendChild(el('div.tier-label', {}, text(`Tier ${tier}`)));
      const grid = el('div.tier-talents');

      for (const talent of talents) {
        grid.appendChild(this.buildTalentNode(state, spec, talent, unlocked));
      }
      row.appendChild(grid);
      if (!unlocked) {
        row.appendChild(el('div.tier-lock-note', {}, text(
          `Braucht ${TALENT_RULES.pointsRequiredPerTier} Punkte in Tier ${tier - 1} ` +
          `(aktuell ${pointsBefore}).`
        )));
      }
      treeCol.appendChild(row);
    }
    return treeCol;
  }

  pointsInTierBefore(state, spec, tier) {
    let n = 0;
    for (const t of spec.talents) {
      if (t.tier < tier) n += this.rankOf(state, t.id, spec.id);
    }
    return n;
  }

  buildTalentNode(state, spec, talent, tierUnlocked) {
    const rank = this.rankOf(state, talent.id, spec.id);
    const maxed = rank >= talent.maxRank;
    const node = el('div.talent-node' + (rank > 0 ? '.learned' : '') + (maxed ? '.maxed' : '') + (tierUnlocked ? '' : '.disabled'), {
      tabindex: 0,
      role: 'button',
      'aria-label': `${talent.name}, Rang ${rank} von ${talent.maxRank}`
    },
      el('span.talent-icon', {}, text(talent.icon)),
      el('span.talent-rank', {}, text(`${rank}/${talent.maxRank}`)),
      el('span.talent-name', {}, text(talent.name))
    );

    attachTooltip(node, () => this.talentTooltip(state, spec, talent, rank, tierUnlocked));

    const learn = () => {
      if (!tierUnlocked) {
        toast(`Tier gesperrt: ${TALENT_RULES.pointsRequiredPerTier} Punkte in der vorigen Stufe nötig.`, 'warn');
        return;
      }
      if (maxed) {
        toast('Maximalrang erreicht.', 'warn');
        return;
      }
      const available = state.total - state.spent;
      if (available <= 0) {
        toast('Keine Talentpunkte übrig.', 'warn');
        return;
      }
      this.game.sendAction({ type: 'learnTalent', talentId: talent.id, specId: spec.id });
      this.game.ui.audio.sfx('click');
    };

    node.addEventListener('click', learn);
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); learn(); } });
    node.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      toast(`${talent.name}: ${talent.description}`, 'info', 4200);
    });
    return node;
  }

  talentTooltip(state, spec, talent, rank, tierUnlocked) {
    const wrap = el('div.tt-item');
    wrap.appendChild(el('div.tt-name', {}, text(talent.name)));
    wrap.appendChild(el('div.tt-meta', {}, text(`${spec.name} · Tier ${talent.tier} · Rang ${rank}/${talent.maxRank}`)));
    wrap.appendChild(el('div.tt-desc', {}, text(talent.description)));
    if (rank < talent.maxRank) {
      wrap.appendChild(el('div.tt-effect', {}, text(
        `Nächster Rang: ${rank + 1}/${talent.maxRank}`
      )));
    } else {
      wrap.appendChild(el('div.tt-effect', {}, text('Voll ausgebildet.')));
    }
    if (!tierUnlocked) {
      wrap.appendChild(el('div.warn', {}, text(`Gesperrt: ${TALENT_RULES.pointsRequiredPerTier} Punkte in der vorigen Tier.`)));
    }
    const pct = rank / talent.maxRank;
    wrap.appendChild(progressBar(pct, { color: pct >= 1 ? '#6ad86a' : '#e0c060', height: 6 }));
    return wrap;
  }

  /* ---------------------------------------------------------
     Seitenleiste
     --------------------------------------------------------- */

  buildSidebar(state, spec) {
    const side = el('div.talent-sidebar');

    side.appendChild(el('h4', {}, text('Wirkung')));
    const effects = el('div.effect-list');
    for (const t of spec.talents) {
      const rank = this.rankOf(state, t.id, spec.id);
      if (!rank) continue;
      effects.appendChild(el('div.effect-row', {},
        el('span', {}, text(t.icon)),
        el('span.effect-name', {}, text(t.name)),
        el('span.effect-rank', {}, text(`Rang ${rank}`)),
        el('span.effect-desc', {}, text(t.description))
      ));
    }
    if (!effects.children.length) effects.appendChild(el('p.hint', {}, text('Noch keine Talente gelernt.')));
    side.appendChild(effects);

    side.appendChild(el('h4', {}, text('Umskillen')));
    const cost = TALENT_RULES.respecCostBase;
    side.appendChild(el('p.hint', {}, text(
      `Alle Punkte zurücksetzen kostet ${fmtGold(cost)} und hat ` +
      `${TALENT_RULES.respecCooldownSeconds / 60} Minuten Abklingzeit.`
    )));
    const respecBtn = btn(`Umskillen (${fmtGold(cost)})`, () => {
      confirmDialog(document.body, {
        title: 'Talente zurücksetzen',
        message: `Alle ${state.spent} verbrauchten Punkte werden frei. Kosten: ${fmtGold(cost)}.`,
        okLabel: 'Umskillen', danger: true
      }).then(ok => {
        if (ok) this.game.sendAction({ type: 'respecTalents' });
      });
    }, state.respecCooldown > 0 ? 'btn-ghost' : 'btn-danger');
    if (state.respecCooldown > 0) {
      respecBtn.disabled = true;
      respecBtn.title = `Noch ${Math.ceil(state.respecCooldown)} s gesperrt.`;
    }
    side.appendChild(respecBtn);

    side.appendChild(el('h4', {}, text('Hinweise')));
    const tips = el('ul.talent-tips');
    for (const tip of [
      'Punkte lassen sich jederzeit verteilen — auch vor Stufe 10.',
      'Eine Spezialisierung wählt man einmal; sie bestimmt, welcher Baum zählt.',
      'Talente wirken passiv, sobald sie gelernt sind — kein Neustart nötig.',
      'Aktive Talente (Tier 3) erscheinen als zusätzliche Leiste über den Fertigkeiten.'
    ]) {
      tips.appendChild(el('li', {}, text(tip)));
    }
    side.appendChild(tips);
    return side;
  }

  buildFooter(state) {
    const foot = el('div.talent-footer');
    foot.appendChild(btn('Charakter', () => { this.close(); this.game.ui.openPanel('character'); }, 'btn-ghost'));
    foot.appendChild(btn('Sockel', () => { this.close(); this.game.ui.openPanel('socket'); }, 'btn-ghost'));
    foot.appendChild(el('span.footer-hint', {}, text(
      'Der Server prüft Punkte, Tiers und Maximalränge. Der Client zeigt nur an.'
    )));
    return foot;
  }
}
