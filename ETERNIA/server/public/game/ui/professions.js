/**
 * ETERNIA · game/ui/professions.js
 *
 * Berufefenster: fünf Berufe mit je fünf Rezepten, Materialbedarf,
 * Herstellungszeit, Erfolgsaussicht, Bonusware und Rangkontrolle.
 *
 * Datenquelle für Rezepte und Materialien: `data/recipes.js` (Spiegel von
 * `server/src/professions.js`). Die Herstellung selbst rechnet der Server.
 */
import {
  Panel, el, text, clear, btn, toast, progressBar, tabs, fmtNumber,
  attachTooltip, fmtDuration
} from './core.js';
import { PROFESSIONS, PROFESSION_ORDER, recipesOf, rankName, makeText, canCraftClient, sortedRecipes } from '../data/recipes.js';
import { ITEMS } from '../data/items.js';

export class ProfessionPanel extends Panel {
  constructor(game) {
    super(game, { id: 'professions', title: 'Berufe', icon: '🔨', size: 'full' });
    this.selectedProfession = 'schmiedekunst';
    this.sortRank = 'asc';
    this.showMissingOnly = false;
    this.crafting = null;
  }

  render() {
    clear(this.body);
    const state = this.state();

    this.body.appendChild(this.buildHeader(state));

    const layout = el('div.prof-layout');
    layout.appendChild(this.buildProfessionList(state));
    layout.appendChild(this.buildRecipeList(state));
    layout.appendChild(this.buildDetail(state));
    this.body.appendChild(layout);

    if (this.crafting) this.body.appendChild(this.buildCraftProgress());
  }

  state() {
    return {
      professions: this.game.professions || {},
      materials: this.game.materials || {},
      level: this.game.player?.level || 1
    };
  }

  professionRank(state, id) {
    const p = state.professions[id];
    if (!p) return { rank: 0, xp: 0, next: rankXpNeeded(1) };
    return { rank: p.rank || 0, xp: p.xp || 0, next: rankXpNeeded((p.rank || 1) + 1) };
  }

  buildHeader(state) {
    const head = el('div.prof-header');
    head.appendChild(el('h3', {}, text('Berufe')));
    const learned = Object.values(state.professions).filter(p => (p.rank || 0) > 0).length;
    head.appendChild(el('span.prof-count', {}, text(`${learned} von 5 Berufen erlernt`)));
    head.appendChild(el('span.spacer'));
    head.appendChild(btn('Materialübersicht', () => this.game.ui.openPanel('materials'), 'btn-ghost'));
    head.appendChild(btn('Sammelknoten', () => this.game.ui.openPanel('map'), 'btn-ghost'));
    return head;
  }

  buildProfessionList(state) {
    const col = el('div.prof-list');
    for (const id of PROFESSION_ORDER) {
      const def = PROFESSIONS[id];
      const info = this.professionRank(state, id);
      const selected = this.selectedProfession === id;
      const card = el('button.prof-card' + (selected ? '.selected' : ''), {
        type: 'button',
        style: { borderLeftColor: def.color },
        on: { click: () => { this.selectedProfession = id; this.render(); } }
      });
      card.appendChild(el('span.prof-icon', {}, text(def.icon)));
      const body = el('div.prof-card-body');
      body.appendChild(el('span.prof-name', {}, text(def.name)));
      if (info.rank > 0) {
        body.appendChild(el('span.prof-rank', {}, text(`${rankName(id, info.rank)} (${info.rank})`)));
        body.appendChild(progressBar(info.xp / Math.max(1, info.next), {
          color: def.color, height: 4, label: `${info.xp} / ${info.next}`
        }));
      } else {
        body.appendChild(el('span.prof-unlearned', {}, text('nicht erlernt')));
      }
      card.appendChild(body);
      attachTooltip(card, el('div.tt-item', {},
        el('div.tt-name', {}, text(def.name)),
        el('div.tt-desc', {}, text(def.description)),
        el('div.tt-meta', {}, text('Sammelt: ' + gatherLabel(def.gathers)))
      ));
      col.appendChild(card);

      if (info.rank === 0) {
        card.appendChild(btn('Lernen', (e) => {
          e.stopPropagation();
          this.game.sendAction({ type: 'learnProfession', profession: id });
        }, 'btn-primary'));
      }
    }
    return col;
  }

  buildRecipeList(state) {
    const col = el('div.recipe-list');
    const def = PROFESSIONS[this.selectedProfession];
    const rank = this.professionRank(state, this.selectedProfession).rank;

    const head = el('div.recipe-head');
    head.appendChild(el('h4', {}, text(`${def.icon} ${def.name}`)));
    const sortBtn = btn(this.sortRank === 'asc' ? 'Rang ↑' : 'Rang ↓', () => {
      this.sortRank = this.sortRank === 'asc' ? 'desc' : 'asc';
      this.render();
    }, 'btn-ghost');
    const missBtn = btn(this.showMissingOnly ? 'Alle zeigen' : 'Nur machbare', () => {
      this.showMissingOnly = !this.showMissingOnly;
      this.render();
    }, 'btn-ghost');
    head.append(sortBtn, missBtn);
    col.appendChild(head);

    let recipes = sortedRecipes(this.selectedProfession);
    if (this.sortRank === 'desc') recipes = recipes.reverse();
    if (this.showMissingOnly) {
      recipes = recipes.filter(r => canCraftClient(r, state.materials).ok && r.rank <= rank);
    }

    for (const recipe of recipes) {
      const check = canCraftClient(recipe, state.materials);
      const locked = rank < recipe.rank;
      const row = el('div.recipe-row' + (locked ? '.locked' : '') + (check.ok && !locked ? '.craftable' : ''), {
        on: { click: () => this.showRecipe(recipe) }
      });
      row.appendChild(el('span.recipe-icon', {}, text(recipe.icon || '🔧')));
      const body = el('div.recipe-body');
      body.appendChild(el('span.recipe-name', {}, text(recipe.name)));
      body.appendChild(el('span.recipe-meta', {}, text(
        `Rang ${recipe.rank} · ${recipe.time} s · ${makeText(recipe)}`
      )));
      const mats = el('span.recipe-mats');
      for (const [mat, need] of Object.entries(recipe.requires)) {
        const have = state.materials[mat] || 0;
        mats.appendChild(el('span.mat' + (have >= need ? '.ok' : '.missing'),
          text(`${ITEMS[mat]?.icon || '•'} ${have}/${need}`)));
      }
      body.appendChild(mats);
      row.appendChild(body);
      col.appendChild(row);
    }

    if (!recipes.length) col.appendChild(el('p.hint', {}, text('Keine Rezepte in dieser Auswahl.')));
    return col;
  }

  showRecipe(recipe) {
    this.selectedRecipe = recipe;
    this.render();
  }

  buildDetail(state) {
    const col = el('div.recipe-detail');
    const recipe = this.selectedRecipe;
    if (!recipe) {
      col.appendChild(el('p.hint', {}, text('Wähle links ein Rezept.')));
      return col;
    }
    const rank = this.professionRank(state, recipe.profession).rank;
    const check = canCraftClient(recipe, state.materials);

    col.appendChild(el('h4', {}, text(recipe.name)));
    col.appendChild(el('div.recipe-detail-meta', {}, text(
      `${PROFESSIONS[recipe.profession].name} · Rang ${recipe.rank} (${rankName(recipe.profession, recipe.rank)})`
    )));
    col.appendChild(el('p.recipe-desc', {}, text(recipe.desc || '')));

    col.appendChild(el('h5', {}, text('Material')));
    const mats = el('div.mat-list');
    for (const [mat, need] of Object.entries(recipe.requires)) {
      const have = state.materials[mat] || 0;
      const item = ITEMS[mat] || { name: mat, icon: '•' };
      mats.appendChild(el('div.mat-row' + (have >= need ? '.ok' : '.missing'),
        el('span', {}, text(`${item.icon} ${item.name}`)),
        el('span', {}, text(`${have} / ${need}`))
      ));
    }
    col.appendChild(mats);

    col.appendChild(el('h5', {}, text('Ergebnis')));
    col.appendChild(el('div.recipe-result', {}, text(makeText(recipe))));
    if (recipe.bonus) {
      col.appendChild(el('div.recipe-bonus', {}, text(
        `${Math.round(recipe.bonus.chance * 100)} % Chance auf ${ITEMS[recipe.bonus.item]?.name || recipe.bonus.item}`
      )));
    }

    col.appendChild(el('h5', {}, text('Zeit')));
    col.appendChild(el('div', {}, text(fmtDuration(recipe.time))));

    if (recipe.rank > rank) {
      col.appendChild(el('div.warn', {}, text(
        `Du bist ${rankName(recipe.profession, rank || 1)}. Dieses Rezept braucht Rang ${recipe.rank}.`
      )));
    } else if (!check.ok) {
      col.appendChild(el('div.warn', {}, text(
        'Es fehlt: ' + check.missing.map(m => `${ITEMS[m.mat]?.name || m.mat} ×${m.missing}`).join(', ')
      )));
    }

    const actions = el('div.recipe-actions');
    const craftBtn = btn('Herstellen', () => {
      if (recipe.rank > rank) return toast('Rang zu niedrig.', 'warn');
      if (!check.ok) return toast('Material fehlt.', 'warn');
      this.crafting = { recipe, start: performance.now(), duration: recipe.time * 1000 };
      this.game.sendAction({ type: 'craft', recipeId: recipe.id });
      this.render();
      if (this.craftTimer) clearTimeout(this.craftTimer);
      this.craftTimer = setTimeout(() => {
        this.crafting = null;
        this.render();
      }, recipe.time * 1000 + 300);
    }, 'btn-primary');
    craftBtn.disabled = recipe.rank > rank || !check.ok || !!this.crafting;
    actions.appendChild(craftBtn);
    actions.appendChild(btn('Alle herstellen', () => {
      const n = Math.min(5, Math.floor(Math.min(...Object.entries(recipe.requires)
        .map(([m, need]) => (state.materials[m] || 0) / need))));
      if (n < 1) return toast('Material reicht nicht.', 'warn');
      for (let i = 0; i < n; i++) this.game.sendAction({ type: 'craft', recipeId: recipe.id });
      toast(`${n}× ${recipe.name} in Auftrag gegeben.`, 'info');
    }, 'btn-ghost'));
    col.appendChild(actions);
    return col;
  }

  buildCraftProgress() {
    const wrap = el('div.craft-progress');
    const elapsed = performance.now() - this.crafting.start;
    const pct = Math.min(1, elapsed / this.crafting.duration);
    wrap.appendChild(el('span', {}, text(`Herstellung: ${this.crafting.recipe.name}`)));
    wrap.appendChild(progressBar(pct, { color: '#e0c060', height: 10 }));
    if (pct < 1) {
      requestAnimationFrame(() => {
        if (this.crafting && this.open) this.render();
      });
    }
    return wrap;
  }
}

function rankXpNeeded(rank) {
  return [0, 100, 250, 600, 1400, 3000][Math.min(5, rank)] || 3000;
}

function gatherLabel(kind) {
  return ({
    ore: 'Erzadern', herb: 'Kräuter', hide: 'Häute', essenz: 'Essenzen'
  })[kind] || kind;
}
