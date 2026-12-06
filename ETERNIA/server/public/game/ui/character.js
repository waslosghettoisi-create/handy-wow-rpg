/**
 * ETERNIA · game/ui/character.js
 *
 * Charakterfenster:
 *  - links: Papier-Figur (Vorschau) mit allen angelegten Gegenständen
 *  - mitte: Werte (Schaden, Rüstung, Leben, Mana, Krit, Tempo) und
 *           abgeleitete Angaben (Überlebenszeit, effektives Leben)
 *  - rechts: Ausrüstungsplätze mit Tooltips, Sockelanzeige, Vergleich
 *  - unten: Klasse, Rolle und Kurzbeschreibung
 *
 * Alle Werte kommen vom Server; die Vergleichsrechnung ist reine Anzeige
 * und wird als „geschätzt" markiert, wo sie es ist.
 */
import {
  Panel, el, text, clear, fmtNumber, fmtPercent, itemTooltip,
  attachTooltip, makeDropTarget, startDragItem, endDragItem, slotName, btn
} from './core.js';
import { CLASSES, classOf, roleOf, classGradient } from './classes.js';

const SLOT_LAYOUT = [
  { id: 'helm', label: 'Kopf', icon: '⛑' },
  { id: 'amulet', label: 'Amulett', icon: '📿' },
  { id: 'chest', label: 'Brust', icon: '🥋' },
  { id: 'cloak', label: 'Umhang', icon: '🧣' },
  { id: 'weapon', label: 'Waffe', icon: '⚔' },
  { id: 'shield', label: 'Schild', icon: '🔰' },
  { id: 'gloves', label: 'Hände', icon: '🧤' },
  { id: 'belt', label: 'Gürtel', icon: '🎗' },
  { id: 'legs', label: 'Beine', icon: '👖' },
  { id: 'boots', label: 'Stiefel', icon: '👢' },
  { id: 'ring', label: 'Ring', icon: '💍' },
  { id: 'armor', label: 'Rüstung', icon: '🛡' }
];

const STAT_ORDER = [
  { key: 'dmg', label: 'Schaden', color: '#e8a05a', format: v => fmtNumber(v) },
  { key: 'arm', label: 'Rüstung', color: '#8ab8e8', format: v => fmtNumber(v) },
  { key: 'hp', label: 'Leben', color: '#e06a6a', format: v => fmtNumber(v) },
  { key: 'mp', label: 'Mana', color: '#6a9ae0', format: v => fmtNumber(v) },
  { key: 'crit', label: 'Kritische Chance', color: '#e0c060', format: v => fmtPercent(v) },
  { key: 'speed', label: 'Tempo', color: '#8ad88a', format: v => v.toFixed(2) + '×' }
];

export class CharacterPanel extends Panel {
  constructor(game) {
    super(game, { id: 'character', title: 'Charakter', icon: '👤', size: 'large' });
    this.selectedSlot = null;
    this.hoveredItem = null;
  }

  render() {
    clear(this.body);
    const player = this.game.player || {};
    this.body.appendChild(this.buildHeader(player));

    const layout = el('div.char-layout');

    const left = el('div.char-left');
    left.appendChild(this.buildPaperdoll(player));
    layout.appendChild(left);

    const mid = el('div.char-mid');
    mid.appendChild(this.buildStats(player));
    layout.appendChild(mid);

    const right = el('div.char-right');
    right.appendChild(this.buildEquipList(player));
    layout.appendChild(right);

    this.body.appendChild(layout);
    this.body.appendChild(this.buildFooter(player));
  }

  buildHeader(player) {
    const cls = classOf(player.class || 'warrior');
    const role = roleOf(player.class || 'warrior');
    const header = el('div.char-header');
    header.appendChild(el('div.char-portrait', {
      style: { background: classGradient(cls.id) }
    }, el('span.char-portrait-icon', {}, text(cls.icon)),
      el('span.char-portrait-level', {}, text(String(player.level || 1)))));

    const info = el('div.char-info');
    info.appendChild(el('h3', {}, text(player.name || 'Wanderer')));
    info.appendChild(el('div.char-sub', {},
      el('span.class-tag', { style: { color: cls.color } }, text(cls.name)),
      el('span.role-tag', { style: { color: role.color } }, text(role.name)),
      el('span.char-level', {}, text(`Stufe ${player.level || 1}`))
    ));
    const xpPct = (player.xp || 0) / Math.max(1, player.xpNeed || 1);
    info.appendChild(el('div.xp-line', {},
      el('div.xp-bar', {}, el('div.xp-fill', { style: { width: (xpPct * 100) + '%' } })),
      el('span.xp-text', {}, text(`${fmtNumber(player.xp || 0)} / ${fmtNumber(player.xpNeed || 0)} EP`))
    ));
    info.appendChild(el('div.char-place', {}, text(
      `Zone: ${this.game.currentZoneName || 'Ashenfall'} · Gold: ${fmtNumber(player.gold || 0)} · Spielzeit: ${this.playtime()}`
    )));
    header.appendChild(info);
    return header;
  }

  playtime() {
    const sec = Math.floor((this.game.stats?.sessionSeconds) || 0);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  }

  /* ---------------------------------------------------------
     Papier-Figur
     --------------------------------------------------------- */

  buildPaperdoll(player) {
    const wrap = el('div.paperdoll');
    const equips = player.equipment || {};

    // Silhouette mit Platzhaltern
    const body = el('div.doll-body');
    const slotBox = (slotId, clsName) => {
      const item = equips[slotId];
      const box = el('div.doll-slot' + (clsName ? '.' + clsName : '') + (item ? '.filled' : ''), {
        dataset: { slot: slotId }
      });
      box.appendChild(el('span.doll-icon', {}, text(item?.icon || SLOT_LAYOUT.find(s => s.id === slotId)?.icon || '◇')));
      if (item) {
        box.style.borderColor = item.rarityInfo?.color || '#555';
        attachTooltip(box, () => itemTooltip(item, {
          compare: this.slotCompare(slotId),
          actions: [{ label: 'Ablegen', cls: 'btn-ghost', onClick: () => this.unequip(slotId) }]
        }));
        box.addEventListener('pointerdown', (e) => {
          startDragItem('equip', { slot: slotId, item }, box, e);
        });
        box.addEventListener('pointerup', () => {
          if (this.game.currentDrag && this.game.currentDrag.kind !== 'equip') {
            this.game.ui.equipFromDrag(this.game.currentDrag);
            endDragItem();
          }
        });
      } else {
        attachTooltip(box, () => el('div.tt-item', {},
          el('div.tt-name', {}, text(slotName(slotId))),
          el('div.tt-meta', {}, text('Leer — ziehe einen Gegenstand hierher.'))
        ));
      }
      makeDropTarget(box, (drag) => {
        if (drag.kind === 'item') this.game.ui.equipItem(drag.payload);
      });
      return box;
    };

    // Anordnung: links Kopf/Amulett/Umhang, mitte Brust/Waffe, rechts Hände/Gürtel…
    body.appendChild(slotBox('helm', 'pos-head'));
    body.appendChild(slotBox('amulet', 'pos-neck'));
    body.appendChild(slotBox('cloak', 'pos-cloak'));
    body.appendChild(slotBox('chest', 'pos-chest'));
    body.appendChild(slotBox('weapon', 'pos-main'));
    body.appendChild(slotBox('shield', 'pos-off'));
    body.appendChild(slotBox('gloves', 'pos-hands'));
    body.appendChild(slotBox('belt', 'pos-belt'));
    body.appendChild(slotBox('legs', 'pos-legs'));
    body.appendChild(slotBox('boots', 'pos-feet'));
    body.appendChild(slotBox('ring', 'pos-ring'));
    body.appendChild(slotBox('armor', 'pos-armor'));

    wrap.appendChild(body);
    wrap.appendChild(el('div.doll-note', {}, text('Ziehen zum Anlegen · Rechtsklick für Optionen')));
    return wrap;
  }

  slotCompare(slotId) {
    // Vergleichswert des aktuell angelegten Gegenstands im selben Slot
    const equipped = this.game.player?.equipment?.[slotId];
    if (!equipped) return null;
    return this.hoveredCompare || null;
  }

  /* ---------------------------------------------------------
     Werte
     --------------------------------------------------------- */

  buildStats(player) {
    const wrap = el('div.stats-panel');
    wrap.appendChild(el('h4.section-title', {}, text('Werte')));

    const stats = player.stats || this.deriveFromEquip(player);
    for (const def of STAT_ORDER) {
      const value = stats[def.key];
      if (value == null) continue;
      const row = el('div.stat-row');
      row.appendChild(el('span.stat-label', {}, text(def.label)));
      row.appendChild(el('span.stat-value', { style: { color: def.color } }, text(def.format(value))));
      wrap.appendChild(row);
    }

    wrap.appendChild(el('h4.section-title', {}, text('Abgeleitet')));
    const armored = stats.arm || 0;
    const reduction = armored / (armored + 90);
    wrap.appendChild(infoRow('Schadensreduktion', fmtPercent(reduction),
      'Rüstung / (Rüstung + 90). Gilt nur gegen körperlichen Schaden.'));
    const eff = (stats.hp || 1) / Math.max(0.01, 1 - reduction);
    wrap.appendChild(infoRow('Effektives Leben', fmtNumber(eff),
      'Leben geteilt durch die verbleibende Schadensmenge — gegen körperlichen Schaden.'));
    const dps = (stats.dmg || 0) * (1 + (stats.crit || 0) * 0.9) * 1.15;
    wrap.appendChild(infoRow('Geschätzter Schaden/s', fmtNumber(dps),
      'Schaden × Kritfaktor × angenommene Schlagfolge. Reine Schätzung, kein Serverwert.'));
    wrap.appendChild(infoRow('Zauberkosten', `${fmtNumber(stats.mp || 0)} Mana`,
      'Mana-Vorrat für Fertigkeiten.'));

    wrap.appendChild(el('h4.section-title', {}, text('Ausrüstungswert')));
    const score = this.equipmentScore(player);
    const bar = el('div.score-bar', {}, el('div.score-fill', { style: { width: Math.min(100, score / 18) + '%' } }));
    wrap.appendChild(bar);
    wrap.appendChild(el('div.score-text', {}, text(`Stärke ${fmtNumber(score)} · Rang ${this.gearRank(score)}`)));
    return wrap;
  }

  deriveFromEquip(player) {
    const cls = classOf(player.class || 'warrior');
    const lv = (player.level || 1) - 1;
    const st = {
      dmg: cls.baseDmg + lv * 2.3,
      hp: cls.baseHp + lv * 17,
      mp: cls.baseMp + lv * 7,
      arm: cls.baseArmor + lv * 1.3,
      crit: cls.baseCrit,
      speed: cls.baseSpeed || 1
    };
    const eq = player.equipment || {};
    for (const it of Object.values(eq)) {
      if (!it) continue;
      st.dmg += it.dmg || 0;
      st.hp += it.hp || 0;
      st.arm += it.arm || 0;
      st.mp += it.mp || 0;
      st.crit += it.crit || 0;
    }
    return st;
  }

  equipmentScore(player) {
    const eq = player.equipment || {};
    let score = 0;
    for (const it of Object.values(eq)) {
      if (!it) continue;
      score += (it.dmg || 0) * 2.2 + (it.arm || 0) * 1.4 + (it.hp || 0) * 0.45 + (it.mp || 0) * 0.35 + (it.crit || 0) * 70;
    }
    return Math.round(score);
  }

  gearRank(score) {
    if (score > 4200) return 'Mythisch';
    if (score > 2800) return 'Legendär';
    if (score > 1600) return 'Episch';
    if (score > 900) return 'Selten';
    if (score > 350) return 'Ungewöhnlich';
    return 'Gewöhnlich';
  }

  /* ---------------------------------------------------------
     Ausrüstungsliste
     --------------------------------------------------------- */

  buildEquipList(player) {
    const wrap = el('div.equip-list');
    wrap.appendChild(el('h4.section-title', {}, text('Angelegt')));
    const equips = player.equipment || {};
    let filled = 0;
    for (const slot of SLOT_LAYOUT) {
      const item = equips[slot.id];
      if (item) filled++;
      const row = el('div.equip-row' + (item ? '.filled' : '.empty'), {
        dataset: { slot: slot.id }
      });
      row.appendChild(el('span.equip-icon', {}, text(item?.icon || slot.icon)));
      row.appendChild(el('span.equip-slot', {}, text(slot.label)));
      row.appendChild(el('span.equip-name', {
        style: item ? { color: item.rarityInfo?.color || '#ddd' } : {}
      }, text(item ? (item.displayName || item.name) : '—')));
      if (item?.sockets?.length) {
        row.appendChild(el('span.equip-sockets', {}, ...item.sockets.map(s =>
          el('span.mini-socket', {}, text(s.gem ? '◆' : '◇')))));
      }
      if (item) {
        attachTooltip(row, () => itemTooltip(item, {
          showPrice: true,
          actions: [
            { label: 'Ablegen', cls: 'btn-ghost', onClick: () => this.unequip(slot.id) },
            { label: 'Sockel', onClick: () => this.game.ui.openPanel('socket', { item }) }
          ]
        }));
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.unequip(slot.id);
        });
      }
      wrap.appendChild(row);
    }
    wrap.appendChild(el('div.equip-summary', {},
      text(`${filled} von ${SLOT_LAYOUT.length} Plätzen belegt`)
    ));
    return wrap;
  }

  unequip(slotId) {
    this.game.sendAction({ type: 'unequip', slot: slotId });
    this.game.ui.audio.sfx('click');
    this.render();
  }

  buildFooter(player) {
    const cls = classOf(player.class || 'warrior');
    const role = roleOf(player.class || 'warrior');
    const foot = el('div.char-footer');
    foot.appendChild(el('div.footer-col', {},
      el('h5', {}, text('Klasse')),
      el('p', {}, text(cls.desc))
    ));
    foot.appendChild(el('div.footer-col', {},
      el('h5', {}, text('Stärken')),
      el('ul', {}, ...cls.strengths.map(s => el('li', {}, text(s))))
    ));
    foot.appendChild(el('div.footer-col', {},
      el('h5', {}, text('Schwächen')),
      el('ul', {}, ...cls.weaknesses.map(s => el('li', {}, text(s))))
    ));
    foot.appendChild(el('div.footer-col', {},
      el('h5', {}, text('Aktionen')),
      btn('Talente', () => { this.close(); this.game.ui.openPanel('talents'); }, 'btn-primary'),
      btn('Sockel', () => { this.close(); this.game.ui.openPanel('socket'); }, 'btn-ghost'),
      btn('Abmelden', () => this.game.disconnect(), 'btn-ghost')
    ));
    return foot;
  }
}

function infoRow(label, value, hint) {
  const row = el('div.stat-row.info');
  row.appendChild(el('span.stat-label', {}, text(label)));
  row.appendChild(el('span.stat-value', {}, text(value)));
  if (hint) attachTooltip(row, el('div.tt-item', {}, el('div.tt-desc', {}, text(hint))));
  return row;
}
