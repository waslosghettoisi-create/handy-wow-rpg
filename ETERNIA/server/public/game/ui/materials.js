/**
 * ETERNIA · game/ui/materials.js
 *
 * Materialübersicht: Was liegt im Beutel, was fehlt, was ist es wert und
 * wo findet man es?
 *
 * Die Preise sind Händlerwerte aus `server/src/professions.js` (MATERIALS) —
 * die gleiche Grundlage, die der Server beim Verkauf ansetzt. Ein Ankauf
 * durch Spieler kann deutlich darüber liegen.
 */
import { Panel, el, text, clear, btn, toast, playUi, tabs, progressBar, fmtNumber, fmtGold } from './core.js';
import { PROFESSIONS, PROFESSION_ORDER, RECIPES, RECIPE_ORDER } from '../data/recipes.js';

/** Materialien 1:1 aus dem Server. */
export const MATERIALS = {
  ore_copper: { defId: 'ore_copper', name: 'Kupfererz', icon: '🟫', tier: 1, price: 6, gatherLevel: 1 },
  ore_iron: { defId: 'ore_iron', name: 'Eisenerz', icon: '⬜', tier: 2, price: 14, gatherLevel: 20 },
  ore_mithril: { defId: 'ore_mithril', name: 'Mithrilerz', icon: '🟦', tier: 3, price: 34, gatherLevel: 50 },
  ore_obsidian: { defId: 'ore_obsidian', name: 'Obsidianerz', icon: '⬛', tier: 4, price: 70, gatherLevel: 80 },

  herb_silberblatt: { defId: 'herb_silberblatt', name: 'Silberblatt', icon: '🌿', tier: 1, price: 5, gatherLevel: 1 },
  herb_mondblute: { defId: 'herb_mondblute', name: 'Mondblüte', icon: '🌙', tier: 2, price: 12, gatherLevel: 20 },
  herb_schattendorn: { defId: 'herb_schattendorn', name: 'Schattendorn', icon: '🥀', tier: 3, price: 30, gatherLevel: 50 },
  herb_sternenwurz: { defId: 'herb_sternenwurz', name: 'Sternenwurz', icon: '✨', tier: 4, price: 62, gatherLevel: 80 },

  hide_leicht: { defId: 'hide_leicht', name: 'Leichte Haut', icon: '🟤', tier: 1, price: 5, gatherLevel: 1 },
  hide_schwer: { defId: 'hide_schwer', name: 'Schwere Haut', icon: '🟠', tier: 2, price: 13, gatherLevel: 20 },
  hide_phantom: { defId: 'hide_phantom', name: 'Phantomschuppen', icon: '🟣', tier: 3, price: 32, gatherLevel: 50 },
  hide_drache: { defId: 'hide_drache', name: 'Drachenschuppen', icon: '🔴', tier: 4, price: 68, gatherLevel: 80 },

  essenz_gering: { defId: 'essenz_gering', name: 'Geringe Essenz', icon: '🔹', tier: 1, price: 8, gatherLevel: 1 },
  essenz_mächtig: { defId: 'essenz_mächtig', name: 'Mächtige Essenz', icon: '🔷', tier: 2, price: 20, gatherLevel: 20 },
  essenz_ewig: { defId: 'essenz_ewig', name: 'Ewige Essenz', icon: '💠', tier: 3, price: 48, gatherLevel: 50 }
};

export const MATERIAL_ORDER = Object.keys(MATERIALS);

const TIER_NAMES = { 1: 'Gering', 2: 'Mittel', 3: 'Hoch', 4: 'Meisterlich' };

const GATHER_NODES = [
  { id: 'node_c1', type: 'ore_copper', x: -18, z: -12, tier: 1, respawn: 45 },
  { id: 'node_c2', type: 'ore_copper', x: -24, z: 6, tier: 1, respawn: 45 },
  { id: 'node_c3', type: 'ore_copper', x: 14, z: -20, tier: 1, respawn: 45 },
  { id: 'node_h1', type: 'herb_silberblatt', x: -8, z: 16, tier: 1, respawn: 40 },
  { id: 'node_h2', type: 'herb_silberblatt', x: 20, z: 10, tier: 1, respawn: 40 },
  { id: 'node_l1', type: 'hide_leicht', x: 26, z: -6, tier: 1, respawn: 50 },
  { id: 'node_l2', type: 'hide_leicht', x: -30, z: -24, tier: 1, respawn: 50 },
  { id: 'node_e1', type: 'essenz_gering', x: 6, z: 30, tier: 1, respawn: 60 },
  { id: 'node_i1', type: 'ore_iron', x: 34, z: 22, tier: 2, respawn: 70 },
  { id: 'node_i2', type: 'ore_iron', x: -38, z: 18, tier: 2, respawn: 70 },
  { id: 'node_m1', type: 'herb_mondblute', x: 12, z: -34, tier: 2, respawn: 65 },
  { id: 'node_m2', type: 'herb_mondblute', x: -14, z: 28, tier: 2, respawn: 65 },
  { id: 'node_sh1', type: 'hide_schwer', x: 40, z: -30, tier: 2, respawn: 75 },
  { id: 'node_e2', type: 'essenz_mächtig', x: -42, z: -8, tier: 2, respawn: 90 },
  { id: 'node_mth1', type: 'ore_mithril', x: 48, z: 4, tier: 3, respawn: 110 },
  { id: 'node_mth2', type: 'ore_mithril', x: -50, z: -32, tier: 3, respawn: 110 },
  { id: 'node_sd1', type: 'herb_schattendorn', x: 30, z: 42, tier: 3, respawn: 105 },
  { id: 'node_ph1', type: 'hide_phantom', x: -36, z: 40, tier: 3, respawn: 115 },
  { id: 'node_e3', type: 'essenz_ewig', x: 52, z: -44, tier: 3, respawn: 130 },
  { id: 'node_ob1', type: 'ore_obsidian', x: -56, z: 50, tier: 4, respawn: 160 },
  { id: 'node_sw1', type: 'herb_sternenwurz', x: 58, z: 48, tier: 4, respawn: 155 },
  { id: 'node_dr1', type: 'hide_drache', x: -58, z: -50, tier: 4, respawn: 170 }
];

export class MaterialsPanel extends Panel {
  constructor(game) {
    super(game, { id: 'materials', title: 'Materialien', icon: '📦', size: 'large' });
    this.tab = 'stock';
    this.sort = 'tier';
    this.filterTier = 0;
  }

  render() {
    clear(this.body);
    const stock = this.game.materials || {};

    // Kopfzahlen
    const totalValue = Object.entries(stock).reduce((sum, [id, count]) => {
      const def = MATERIALS[id];
      return sum + (def ? def.price * count : 0);
    }, 0);
    const kinds = Object.keys(stock).filter(id => stock[id] > 0).length;
    const totalCount = Object.values(stock).reduce((a, b) => a + (Number(b) || 0), 0);

    this.body.appendChild(el('div.materials-header', {},
      el('div.stat', {}, el('span.muted', {}, text('Verschiedene')), el('strong', {}, text(String(kinds)))),
      el('div.stat', {}, el('span.muted', {}, text('Gesamt')), el('strong', {}, text(fmtNumber(totalCount)))),
      el('div.stat', {}, el('span.muted', {}, text('Händlerwert')), el('strong', {}, text(fmtGold(totalValue))))
    ));

    this.body.appendChild(tabs([
      { id: 'stock', label: 'Bestand', icon: '📦' },
      { id: 'nodes', label: 'Fundorte', icon: '🗺' },
      { id: 'use', label: 'Verwendung', icon: '⚒' }
    ], (id) => { this.tab = id; this.render(); }, this.tab));

    if (this.tab === 'stock') this.renderStock(stock);
    else if (this.tab === 'nodes') this.renderNodes();
    else this.renderUse(stock);
  }

  renderStock(stock) {
    // Filter
    const filterRow = el('div.filter-row');
    const tiers = [0, 1, 2, 3, 4];
    for (const tier of tiers) {
      filterRow.appendChild(btn(
        tier === 0 ? 'Alle' : TIER_NAMES[tier],
        () => { this.filterTier = tier; this.render(); },
        this.filterTier === tier ? 'btn-primary.small' : 'btn-ghost.small'
      ));
    }
    this.body.appendChild(filterRow);

    const entries = MATERIAL_ORDER
      .map(id => ({ def: MATERIALS[id], count: stock[id] || 0 }))
      .filter(e => this.filterTier === 0 || e.def.tier === this.filterTier)
      .sort((a, b) => a.def.tier - b.def.tier || a.def.name.localeCompare(b.def.name, 'de'));

    const grid = el('div.materials-grid');
    for (const { def, count } of entries) {
      const cell = el('div.material-cell' + (count > 0 ? '.has-stock' : '.empty-stock'), {
        title: `${def.name}\nStufe ${def.tier} (${TIER_NAMES[def.tier]})\nHändlerwert: ${fmtGold(def.price)}\nSammelstufe: ${def.gatherLevel}`
      },
        el('span.material-icon', {}, text(def.icon)),
        el('div.material-info', {},
          el('strong', {}, text(def.name)),
          el('div.muted', {}, text(`Stufe ${def.tier} · ${fmtGold(def.price)}`))
        ),
        el('span.material-count', {}, text(count > 0 ? String(count) : '—'))
      );
      grid.appendChild(cell);
    }
    this.body.appendChild(grid);

    this.body.appendChild(el('p.hint', {}, text(
      'Händlerwert ist der Preis beim Verkauf an einen Händler. Im Auktionshaus erzielen seltene Materialien deutlich mehr.')));
  }

  renderNodes() {
    this.body.appendChild(el('p.hint', {}, text(
      'Sammelknoten erscheinen nach dem Abbau nach ihrer Nachwachszeit erneut. Die Sammelstufe des Berufs muss zur Stufe des Knotens passen.')));

    const table = el('table.data-table');
    table.appendChild(el('thead', {}, el('tr', {},
      el('th', {}, text('Ressource')),
      el('th', {}, text('Position')),
      el('th', {}, text('Stufe')),
      el('th', {}, text('Nachwuchs'))
    )));
    const tbody = el('tbody');
    const sorted = [...GATHER_NODES].sort((a, b) => a.tier - b.tier || a.type.localeCompare(b.type));
    for (const node of sorted) {
      const def = MATERIALS[node.type];
      if (!def) continue;
      tbody.appendChild(el('tr', {},
        el('td', {}, text(`${def.icon} ${def.name}`)),
        el('td.muted', {}, text(`${node.x}, ${node.z}`)),
        el('td', {}, text(String(node.tier))),
        el('td', {}, text(`${node.respawn} s`))
      ));
    }
    table.appendChild(tbody);
    this.body.appendChild(table);
  }

  renderUse(stock) {
    this.body.appendChild(el('p.hint', {}, text(
      'Welche Rezepte brauchen welches Material? Zeigt, wo Knappheit droht.')));

    const usage = new Map();
    for (const id of RECIPE_ORDER) {
      const recipe = RECIPES[id];
      for (const [mat, need] of Object.entries(recipe.requires || {})) {
        if (!usage.has(mat)) usage.set(mat, []);
        usage.get(mat).push({ recipe, need });
      }
    }

    for (const profId of PROFESSION_ORDER) {
      const prof = PROFESSIONS[profId];
      const mats = [...usage.keys()].filter(mat => {
        if (profId === 'schmiedekunst') return mat.startsWith('ore');
        if (profId === 'alchemie') return mat.startsWith('herb') || mat.startsWith('essenz');
        if (profId === 'lederverarbeitung') return mat.startsWith('hide');
        if (profId === 'verzauberung') return mat.startsWith('essenz');
        return mat.startsWith('herb');
      });
      if (!mats.length) continue;

      const block = el('div.usage-block');
      block.appendChild(el('h4', { style: { color: prof.color } }, text(`${prof.icon} ${prof.name}`)));
      for (const mat of mats) {
        const def = MATERIALS[mat];
        const have = stock[mat] || 0;
        const uses = usage.get(mat);
        block.appendChild(el('div.usage-row', {},
          el('span', {}, text(`${def?.icon || '•'} ${def?.name || mat}`)),
          el('span.muted', {}, text(`${have} im Beutel`)),
          el('span.usage-recipes', {}, text(uses.map(u => u.recipe.name).join(', ')))
        ));
      }
      this.body.appendChild(block);
    }
  }
}
