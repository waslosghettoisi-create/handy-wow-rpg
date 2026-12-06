/**
 * ETERNIA · game/ui/dungeon.js
 *
 * Verlies- und Raidfenster. Drei Zustände:
 *
 *   1. **Auswahl** — Liste aller Verliese und Raids mit Stufe, Größe,
 *      Boss und Belohnung. Schwierigkeit und Gruppengröße wählbar.
 *   2. **Wartezimmer** — die Instanz steht, Mitglieder bereit? Der
 *      Gruppenführer startet.
 *   3. **Laufend** — Raum, Gegner, Boss mit Lebensbalken, Phasen und
 *      angekündigten Mustern.
 *
 * Die Instanz gehört dem Server. Der Client liest `instance` aus den
 * Nachrichten `dungeon_list`, `dungeon_created`, `dungeon_info` und
 * `dungeon_room` und sendet nur `dungeon_create`, `dungeon_ready`,
 * `dungeon_start`, `dungeon_leave`.
 */
import {
  Panel, el, text, clear, btn, toast, playUi, tabs, progressBar,
  fmtNumber, fmtGold, attachTooltip, confirmDialog
} from './core.js';
import {
  DUNGEONS, RAIDS, DUNGEON_ORDER, RAID_ORDER, DIFFICULTIES, DIFFICULTY_ORDER,
  BOSSES, TRAP_TYPES, BOSS_PATTERNS, MOB_ROLE_NAMES,
  dungeonSummary, difficultiesFor, rewardPreview, mobCount, patternTooltip, trapTooltip,
  DUNGEON_MOBS
} from '../data/dungeons.js';

const DIFFICULTY_ICONS = { normal: '🌿', schwer: '⚔️', albtraum: '💀', hoelle: '🔥' };

export class DungeonPanel extends Panel {
  constructor(game) {
    super(game, { id: 'dungeons', title: 'Verliese', icon: '🏰', size: 'large' });
    this.list = null;            // Serverantwort dungeon_list
    this.instance = null;        // aktive Instanz (dungeon_created / dungeon_info)
    this.selectedId = 'katakomben';
    this.difficulty = 'normal';
    this.groupSize = 1;
    this.tab = 'dungeons';
    this.filter = 'all';
  }

  /* ---------------------------------------------------------
     Daten vom Netz
     --------------------------------------------------------- */

  setList(data) {
    this.list = data;
    if (this.open) this.render();
  }

  setInstance(instance) {
    this.instance = instance;
    if (instance) {
      this.selectedId = instance.dungeon || this.selectedId;
      this.difficulty = instance.difficulty || this.difficulty;
    }
    if (this.open) this.render();
  }

  setRoom(room) {
    if (this.instance && room) {
      this.instance.room = room;
      if (this.open) this.render();
    }
  }

  setBoss(boss) {
    if (this.instance) {
      this.instance.boss = boss;
      if (this.open) this.renderHeader();
    }
  }

  clearInstance() {
    this.instance = null;
    if (this.open) this.render();
  }

  get playerLevel() {
    return this.game.player?.level || 1;
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  render() {
    clear(this.body);
    if (this.instance) return this.renderInstance();

    this.body.appendChild(el('p.hint', {},
      text('Verliese sind eigene Instanzen. Fortschritt, Gegner und Beute verwaltet der Server — hier wählst du nur Ziel, Schwierigkeit und Gruppengröße.')));

    this.body.appendChild(tabs([
      { id: 'dungeons', label: 'Verliese', icon: '🏰' },
      { id: 'raids', label: 'Raids', icon: '🐉' }
    ], (id) => { this.tab = id; this.render(); }, this.tab));

    const pool = this.tab === 'raids' ? RAID_ORDER : DUNGEON_ORDER;
    const grid = el('div.dungeon-grid');

    for (const id of pool) {
      const def = (this.tab === 'raids' ? RAIDS : DUNGEONS)[id];
      if (!def) continue;
      grid.appendChild(this.buildCard(def));
    }
    this.body.appendChild(grid);
  }

  buildCard(def) {
    const boss = BOSSES[def.bossKey] || BOSSES[def.id];
    const locked = this.playerLevel < def.minLevel;
    const isSelected = this.selectedId === def.id;
    const card = el('button.dungeon-card' + (locked ? '.is-locked' : '') + (isSelected ? '.is-selected' : ''), {
      type: 'button',
      on: { click: () => { this.selectedId = def.id; playUi('click'); this.render(); } }
    });

    card.appendChild(el('div.dungeon-card-head', {},
      el('strong', {}, text(def.name)),
      el('span.dungeon-level', { title: 'Mindeststufe' }, text(locked ? `🔒 ${def.minLevel}` : `⭐ ${def.minLevel}`))
    ));
    card.appendChild(el('p.dungeon-atmo', {}, text(def.atmosphere)));

    const stats = el('div.dungeon-stats');
    stats.appendChild(el('span', {}, text(`🚪 ${def.rooms.length} Räume`)));
    stats.appendChild(el('span', {}, text(`👹 ${mobCount(def)} Gegner`)));
    stats.appendChild(el('span', {}, text(`👥 ${def.groupSizes.join('/')}`)));
    card.appendChild(stats);

    if (boss) {
      card.appendChild(el('div.dungeon-boss', {},
        el('span.dungeon-boss-icon', {}, text('☠')),
        el('div', {},
          el('strong', {}, text(boss.name)),
          el('div.muted', {}, text(boss.title))
        )
      ));
    }
    card.appendChild(el('div.dungeon-reward', {}, text(
      `${fmtNumber(def.rewards.xp)} EP · ${fmtGold(def.rewards.gold)}`)));
    if (locked) {
      card.appendChild(el('div.dungeon-lock-note', {}, text(`Ab Stufe ${def.minLevel}`)));
    }
    return card;
  }

  /* ---------------------------------------------------------
     Detail + Start
     --------------------------------------------------------- */

  renderInstance() {
    const inst = this.instance;
    this.renderHeader();

    if (inst.status === 'lobby' || inst.status === 'forming') {
      this.body.appendChild(el('p.hint', {}, text(
        'Wartezimmer: Alle Mitglieder müssen bereit sein, dann startet der Gruppenführer.')));
    }

    // Kopf mit Boss
    if (inst.boss) {
      const b = inst.boss;
      const wrap = el('div.boss-frame');
      wrap.appendChild(el('div.boss-name', {}, text(b.name)));
      wrap.appendChild(el('div.boss-sub', {}, text(
        `${b.title || ''}${b.phase ? ` · Phase ${b.phase}` : ''}${b.enraged ? ' · WÜTEND' : ''}`)));
      wrap.appendChild(progressBar(b.maxHp ? b.hp / b.maxHp : 0, {
        color: b.enraged ? '#ef4444' : '#c0392b', height: 14,
        label: `${fmtNumber(b.hp)} / ${fmtNumber(b.maxHp)}`
      }));
      if (b.casting) {
        wrap.appendChild(el('div.boss-cast', {},
          el('span.boss-cast-icon', {}, text('⚠')),
          text(`${b.casting.name} — ${b.casting.seconds.toFixed(1)} s`)
        ));
      }
      if (b.patterns?.length) {
        const row = el('div.boss-patterns');
        for (const pid of b.patterns) {
          const p = BOSS_PATTERNS[pid];
          if (!p) continue;
          const chip = el('span.pattern-chip', { title: patternTooltip(pid) }, text(p.name));
          row.appendChild(chip);
        }
        wrap.appendChild(row);
      }
      this.body.appendChild(wrap);
    }

    // Raumfortschritt
    if (inst.room) {
      const r = inst.room;
      this.body.appendChild(el('div.dungeon-room', {},
        el('strong', {}, text(r.name ? `Raum ${r.index + 1}: ${r.name}` : 'Vorbereitung')),
        el('div.muted', {}, text(`${r.enemiesAlive ?? 0} Gegner übrig · ${r.cleared ?? 0} von ${r.total ?? '?'} Räumen geschafft`)),
        progressBar(r.total ? (r.cleared || 0) / r.total : 0, { color: '#a78bfa', height: 6 })
      ));
    }

    // Mitglieder
    if (inst.members?.length) {
      this.body.appendChild(el('h4', {}, text('Gruppe')));
      const list = el('div.dungeon-members');
      for (const m of inst.members) {
        list.appendChild(el('div.dungeon-member' + (m.ready ? '.is-ready' : ''), {},
          el('span', {}, text(m.name)),
          el('span.muted', {}, text(`${m.cls || ''} · Stufe ${m.level || '?'}`)),
          el('span.ready-mark', {}, text(m.ready ? '✓ bereit' : m.online === false ? 'offline' : 'wartet'))
        ));
      }
      this.body.appendChild(list);
    }

    // Bodeneffekte (Bossmuster)
    if (inst.groundEffects?.length) {
      this.body.appendChild(el('h4', {}, text('Bodeneffekte')));
      const wrap = el('div.ground-effects');
      for (const eff of inst.groundEffects) {
        wrap.appendChild(el('span.ground-effect', {
          title: `${eff.kind} · Radius ${eff.radius} m`
        }, text(`${effectIcon(eff.kind)} ${eff.telegraph > 0 ? eff.telegraph.toFixed(1) + ' s' : ''}`)));
      }
      this.body.appendChild(wrap);
    }

    // Aktionen
    const actions = el('div.dungeon-actions');
    if (inst.status === 'lobby' || inst.status === 'forming') {
      actions.appendChild(btn('Bereit melden', () => {
        this.game.sendAction({ type: 'dungeonReady' });
        playUi('click');
        toast('Bereitschaft gemeldet.', 'success');
      }, 'btn-primary'));
      actions.appendChild(btn('Starten', () => {
        this.game.sendAction({ type: 'dungeonStart' });
      }, 'btn-primary'));
      actions.appendChild(btn('Verlassen', () => {
        this.game.sendAction({ type: 'dungeonLeave' });
        this.clearInstance();
      }, 'btn-ghost'));
    } else {
      actions.appendChild(btn('Instanz verlassen', () => {
        confirmDialog(this.body, {
          title: 'Instanz verlassen?',
          message: 'Der Fortschritt dieser Instanz geht verloren.',
          okLabel: 'Verlassen', danger: true
        }).then(ok => {
          if (!ok) return;
          this.game.sendAction({ type: 'dungeonAbandon' });
          this.clearInstance();
        });
      }, 'btn-danger'));
    }
    actions.appendChild(btn('Übersicht', () => this.clearInstance(), 'btn-ghost'));
    this.body.appendChild(actions);

    if (inst.elapsedSeconds != null) {
      this.body.appendChild(el('p.hint', {}, text(
        `Laufzeit: ${Math.floor(inst.elapsedSeconds / 60)}:${String(inst.elapsedSeconds % 60).padStart(2, '0')} min · Wipes: ${inst.wipeCount || 0}`)));
    }
  }

  renderHeader() {
    // Wird auch einzeln bei Boss-Updates aufgerufen: nur den Kopf ersetzen wäre
    // fehleranfällig, darum ein voller Neuaufbau, wenn das Fenster offen ist.
    if (this.open) this.render();
  }

  /* ---------------------------------------------------------
     Startdialog (Schwierigkeit + Größe)
     --------------------------------------------------------- */

  /**
   * Wird vom Knopf „Betreten" in der Welt oder vom Auswahlfenster aufgerufen.
   */
  openStartDialog(id) {
    this.selectedId = id;
    const def = DUNGEONS[id] || RAIDS[id];
    if (!def) return;
    if (this.playerLevel < def.minLevel) {
      return toast(`Erst ab Stufe ${def.minLevel} betretbar.`, 'warn');
    }

    const overlay = el('div.modal-overlay');
    const modal = el('div.modal.dungeon-start-modal', { role: 'dialog' });
    modal.appendChild(el('h3', {}, text(def.name)));
    modal.appendChild(el('p.muted', {}, text(def.atmosphere)));

    // Schwierigkeit
    modal.appendChild(el('h4', {}, text('Schwierigkeit')));
    const diffRow = el('div.difficulty-row');
    const open = difficultiesFor(this.playerLevel);
    for (const did of DIFFICULTY_ORDER) {
      const d = DIFFICULTIES[did];
      const allowed = open.includes(did);
      const b = el('button.difficulty-btn' + (this.difficulty === did ? '.is-active' : '') + (allowed ? '' : '.is-locked'), {
        type: 'button',
        disabled: !allowed,
        title: allowed ? d.description : `Ab Stufe ${d.minLevel}`,
        style: { borderColor: allowed ? d.color : undefined },
        on: {
          click: () => {
            if (!allowed) return;
            this.difficulty = did;
            for (const n of diffRow.children) n.classList.remove('is-active');
            b.classList.add('is-active');
            updatePreview();
          }
        }
      }, text(`${DIFFICULTY_ICONS[did]} ${d.name}`));
      diffRow.appendChild(b);
    }
    modal.appendChild(diffRow);

    // Gruppengröße
    modal.appendChild(el('h4', {}, text('Gruppengröße')));
    const sizeRow = el('div.size-row');
    for (const size of def.groupSizes) {
      const b = el('button.size-btn' + (this.groupSize === size ? '.is-active' : ''), {
        type: 'button',
        on: {
          click: () => {
            this.groupSize = size;
            for (const n of sizeRow.children) n.classList.remove('is-active');
            b.classList.add('is-active');
            updatePreview();
          }
        }
      }, text(`${size} ${size === 1 ? 'Spieler' : 'Spieler'}`));
      sizeRow.appendChild(b);
    }
    modal.appendChild(sizeRow);

    // Vorschau
    const preview = el('div.start-preview');
    modal.appendChild(preview);
    const updatePreview = () => {
      clear(preview);
      const r = rewardPreview(id, this.difficulty, this.groupSize);
      preview.appendChild(el('div.preview-reward', {}, text(`Belohnung: ${r.text}`)));
      const boss = BOSSES[def.bossKey] || BOSSES[def.id];
      if (boss) {
        preview.appendChild(el('div.preview-boss', {}, text(`Boss: ${boss.name}`)));
        for (const mech of boss.mechanics || []) {
          preview.appendChild(el('div.preview-mech', {}, text('• ' + mech)));
        }
      }
      for (const trap of def.traps || []) {
        const t = TRAP_TYPES[trap.type];
        if (t) preview.appendChild(el('div.preview-trap', { title: trapTooltip(trap.type) }, text(`⚠ ${t.name}`)));
      }
    };
    updatePreview();

    // Aktionen
    const actions = el('div.modal-actions');
    actions.appendChild(btn('Abbrechen', () => overlay.remove(), 'btn-ghost'));
    actions.appendChild(btn('Instanz erstellen', () => {
      this.game.sendAction({
        type: 'dungeonCreate',
        dungeon: id,
        difficulty: this.difficulty,
        size: this.groupSize
      });
      overlay.remove();
      playUi('open');
    }, 'btn-primary'));
    modal.appendChild(actions);

    overlay.appendChild(modal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    this.body.appendChild(overlay);
  }

  /* ---------------------------------------------------------
     Öffnen mit Vorauswahl (aus der Welt heraus)
     --------------------------------------------------------- */

  openWith(id) {
    this.selectedId = id;
    this.show();
    this.render();
    this.openStartDialog(id);
  }
}

function effectIcon(kind) {
  switch (kind) {
    case 'fire': return '🔥';
    case 'lava': return '🌋';
    case 'poison': return '☠';
    case 'void': return '🕳';
    case 'blood': return '🩸';
    case 'silence': return '🔇';
    default: return '⚠';
  }
}
