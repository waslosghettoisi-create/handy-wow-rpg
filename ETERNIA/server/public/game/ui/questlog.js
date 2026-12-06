/**
 * ETERNIA · game/ui/questlog.js
 *
 * Questlog: aktive, abschließbare, verfügbare und erledigte Quests.
 * Zeigt Ziele, Fortschritt, Belohnungen, Wegpunkte und die Dialogtexte des
 * Questgebers. Ein Klick auf einen Wegpunkt setzt ihn auf der Karte.
 *
 * Der Fortschritt kommt vom Server (`questProgress`); der Client zählt
 * nichts selbst.
 */
import { Panel, el, text, clear, btn, progressBar, toast, fmtNumber } from './core.js';
import { QUESTS, questsOfZone, objectiveText, rewardText } from '../data/quests.js';
import { NPCS } from '../data/npcs.js';

const GROUPS = [
  { id: 'active', label: 'Aktiv', icon: '▶' },
  { id: 'complete', label: 'Abholbereit', icon: '✔' },
  { id: 'available', label: 'Verfügbar', icon: '✚' },
  { id: 'done', label: 'Erledigt', icon: '☑' }
];

export class QuestLogPanel extends Panel {
  constructor(game) {
    super(game, { id: 'questlog', title: 'Aufträge', icon: '📜', size: 'large' });
    this.selected = null;
    this.group = 'active';
    this.tracking = new Set();
  }

  render() {
    clear(this.body);
    const wrap = el('div.questlog');

    // Linke Spalte: Liste
    const list = el('div.quest-list');
    const state = this.questState();

    for (const group of GROUPS) {
      const quests = this.questsInGroup(group.id, state);
      if (!quests.length && group.id !== 'active') continue;
      list.appendChild(el('h4.quest-group-title', {},
        text(`${group.icon} ${group.label} (${quests.length})`)));
      if (!quests.length) {
        list.appendChild(el('p.quest-empty', {}, text('Keine Aufträge in dieser Gruppe.')));
      }
      for (const q of quests) {
        const active = state.active?.[q.id];
        const row = el('div.quest-entry' + (this.selected === q.id ? '.selected' : '') + (q.elite ? '.elite' : ''),
          { on: { click: () => { this.selected = q.id; this.render(); } } });
        row.appendChild(el('span.quest-icon', {}, text(q.elite ? '☠' : q.raid ? '🔥' : '📜')));
        const body = el('div.quest-entry-body');
        body.appendChild(el('div.quest-title', {}, text(q.title)));
        const meta = [`Stufe ${q.level}`];
        if (q.category) meta.push(categoryLabel(q.category));
        body.appendChild(el('div.quest-meta', {}, text(meta.join(' · '))));
        if (active && active.objectives) {
          for (const o of active.objectives) {
            const pct = Math.min(1, (o.count || 0) / Math.max(1, o.need || 1));
            body.appendChild(progressBar(pct, {
              color: pct >= 1 ? '#6ad86a' : '#60a5fa', height: 4,
              label: `${o.label || o.target} ${o.count}/${o.need}`
            }));
          }
        }
        row.appendChild(body);
        if (this.tracking.has(q.id)) row.appendChild(el('span.quest-track', {}, text('◎')));
        list.appendChild(row);
      }
    }
    wrap.appendChild(list);

    // Rechte Spalte: Details
    wrap.appendChild(this.buildDetail());
    this.body.appendChild(wrap);
    this.body.appendChild(this.buildFooter());
  }

  questState() {
    // Aus dem Spielzustand: aktive Quests mit Fortschritt, abgeschlossene IDs
    const g = this.game;
    return {
      level: g.player?.level || 1,
      active: g.activeQuests || {},
      done: g.doneQuests || [],
      professions: g.professions || {}
    };
  }

  questsInGroup(group, state) {
    const all = Object.values(QUESTS);
    return all.filter(q => {
      const active = state.active?.[q.id];
      switch (group) {
        case 'active': return !!active && !this.isComplete(active);
        case 'complete': return !!active && this.isComplete(active);
        case 'available':
          return !active && !state.done.includes(q.id)
            && (!q.requires || q.requires.every(r => state.done.includes(r)))
            && (q.level || 1) <= state.level + 2;
        case 'done': return state.done.includes(q.id);
        default: return false;
      }
    }).sort((a, b) => (a.level || 0) - (b.level || 0));
  }

  isComplete(active) {
    if (!active) return false;
    if (active.complete != null) return active.complete;
    return (active.objectives || []).every(o => (o.count || 0) >= (o.need || 1));
  }

  buildDetail() {
    const detail = el('div.quest-detail');
    const q = this.selected ? QUESTS[this.selected] : null;
    if (!q) {
      detail.appendChild(el('p.quest-hint', {}, text('Wähle links einen Auftrag aus.')));
      return detail;
    }
    const state = this.questState();
    const active = state.active?.[q.id];
    const giver = NPCS[q.giver];

    detail.appendChild(el('h3', {}, text(q.title)));
    detail.appendChild(el('div.quest-detail-meta', {},
      el('span', {}, text(`Stufe ${q.level}`)),
      el('span', {}, text(categoryLabel(q.category))),
      giver ? el('span', {}, text(`Geber: ${giver.name}`)) : null
    ));
    detail.appendChild(el('p.quest-summary', {}, text(q.summary || '')));

    detail.appendChild(el('h4', {}, text('Ziele')));
    const objs = active?.objectives || q.objectives.map(o => ({ ...o, count: 0, need: o.count }));
    for (const o of objs) {
      const done = (o.count || 0) >= (o.need || 1);
      detail.appendChild(el('div.quest-objective' + (done ? '.done' : ''),
        el('span.obj-check', {}, text(done ? '✔' : '○')),
        el('span.obj-text', {}, text(objectiveText(o)))
      ));
    }

    detail.appendChild(el('h4', {}, text('Belohnung')));
    const rewards = el('div.quest-rewards');
    if (q.rewards?.xp) rewards.appendChild(chip(`✨ ${fmtNumber(q.rewards.xp)} EP`));
    if (q.rewards?.gold) rewards.appendChild(chip(`🪙 ${fmtNumber(q.rewards.gold)} Gold`));
    if (q.rewards?.item) rewards.appendChild(chip(`🎁 ${q.rewards.item}`));
    if (q.rewards?.professionXp) {
      for (const [p, v] of Object.entries(q.rewards.professionXp)) {
        rewards.appendChild(chip(`🔨 ${p}: ${v}`));
      }
    }
    detail.appendChild(rewards);

    if (q.dialog) {
      detail.appendChild(el('h4', {}, text('Worte des Auftraggebers')));
      const dlg = el('blockquote.quest-dialog');
      dlg.appendChild(text(q.dialog.start));
      detail.appendChild(dlg);
    }

    if (q.waypoints?.length) {
      detail.appendChild(el('h4', {}, text('Wegpunkte')));
      const wpRow = el('div.quest-waypoints');
      for (const wp of q.waypoints) {
        wpRow.appendChild(btn(`📍 ${Math.round(wp.x)}, ${Math.round(wp.z)}`, () => {
          this.game.setWaypoint?.({ x: wp.x, z: wp.z, name: q.title });
          toast('Wegpunkt gesetzt.', 'info');
        }, 'btn-ghost'));
      }
      detail.appendChild(wpRow);
    }

    // Aktionen
    const actions = el('div.quest-actions');
    if (active && this.isComplete(active)) {
      actions.appendChild(btn('Belohnung abholen', () => {
        this.game.sendAction({ type: 'turnInQuest', questId: q.id });
      }, 'btn-primary'));
    } else if (active) {
      actions.appendChild(btn('Aufgeben', () => {
        this.game.sendAction({ type: 'abandonQuest', questId: q.id });
      }, 'btn-danger'));
    } else {
      actions.appendChild(btn('Wegpunkt setzen', () => {
        const wp = q.waypoints?.[0];
        if (wp) this.game.setWaypoint?.({ x: wp.x, z: wp.z, name: q.title });
      }, 'btn-ghost'));
    }
    actions.appendChild(btn(this.tracking.has(q.id) ? 'Nicht mehr verfolgen' : 'Verfolgen', () => {
      if (this.tracking.has(q.id)) this.tracking.delete(q.id);
      else this.tracking.add(q.id);
      this.game.setTrackedQuest?.(this.tracking.has(q.id) ? q.id : null);
      this.render();
    }, 'btn-ghost'));
    detail.appendChild(actions);
    return detail;
  }

  buildFooter() {
    const foot = el('div.quest-footer');
    foot.appendChild(btn('Questgeber finden', () => {
      const targets = Object.values(NPCS).filter(n => n.quests?.length);
      if (targets.length) {
        const n = targets[0];
        toast(`Nächster Questgeber: ${n.name} in ${n.town}`, 'info');
      }
    }, 'btn-ghost'));
    foot.appendChild(el('span.footer-hint', {}, text(
      'Der Fortschritt wird vom Server gezählt. Der Client zeigt nur an.'
    )));
    return foot;
  }
}

function categoryLabel(cat) {
  return ({
    story: 'Hauptgeschichte', side: 'Nebenquest', daily: 'Täglich',
    profession: 'Beruf', epic: 'Episch', elite: 'Elite', raid: 'Raid'
  })[cat] || cat || 'Auftrag';
}

function chip(label) {
  return el('span.reward-chip', {}, text(label));
}
