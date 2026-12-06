/**
 * ETERNIA · game/ui/index.js
 *
 * Die Fensterverwaltung. Sie kennt alle Fenster, öffnet sie einzeln oder
 * nebeneinander, schließt sie mit Escape und verteilt Tastenkürzel.
 *
 * Außerdem hier: Dienste (Bank, Auktion, Gilde …) als Brücke zwischen
 * NPC-Dialog und Fenster, damit `dialog.js` nicht jedes Fenster kennen muss.
 *
 * Regeln:
 *  - Ein Fenster je `id`. Zweimal öffnen bringt es nach vorn, nicht doppelt.
 *  - Panels werden erst beim ersten Öffnen erzeugt (kein DOM-Ballast).
 *  - `uiState` bleibt die einzige Stelle, die weiß, was offen ist.
 */
import { panels, Panel, toast, playUi, el } from './core.js';
import { Hud } from './hud.js';
import { CharacterPanel } from './character.js';
import { InventoryPanel } from './inventory.js';
import { ChatPanel } from './chat.js';
import { MapPanel, MinimapRenderer } from './map.js';
import { QuestLogPanel } from './questlog.js';
import { AuctionPanel } from './auction.js';
import { BankPanel } from './bank.js';
import { TalentPanel } from './talents.js';
import { SocketPanel } from './socket.js';
import { ProfessionPanel } from './professions.js';
import { DialogController } from './dialog.js';
import { VendorPanel } from './vendor.js';
import { SettingsPanel } from './settings.js';
import { GroupPanel } from './group.js';
import { SocialPanel } from './social.js';
import { GuildPanel } from './guild.js';
import { DungeonPanel } from './dungeon.js';
import { ArenaPanel } from './arena.js';
import { ContractsPanel, ReputationPanel } from './contracts.js';
import { MailboxPanel } from './mailbox.js';
import { AchievementsPanel } from './achievements.js';
import { MaterialsPanel } from './materials.js';

/**
 * Fenstertabelle. `make` erzeugt das Fenster beim ersten Öffnen.
 * `key` ist das Tastenkürzel, `modal` verhindert gleichzeitige Fenster.
 */
const PANEL_DEFS = {
  character: { make: g => new CharacterPanel(g), key: 'c', label: 'Charakter', icon: '👤' },
  inventory: { make: g => new InventoryPanel(g), key: 'i', label: 'Beutel', icon: '🎒' },
  talents: { make: g => new TalentPanel(g), key: 't', label: 'Talente', icon: '✦' },
  socket: { make: g => new SocketPanel(g), key: null, label: 'Sockel', icon: '💎' },
  questlog: { make: g => new QuestLogPanel(g), key: 'l', label: 'Aufträge', icon: '📜' },
  map: { make: g => new MapPanel(g), key: 'm', label: 'Karte', icon: '🗺' },
  chat: { make: g => new ChatPanel(g), key: 'enter', label: 'Chat', icon: '💬' },
  auction: { make: g => new AuctionPanel(g), key: null, label: 'Auktion', icon: '⚖' },
  bank: { make: g => new BankPanel(g), key: null, label: 'Bank', icon: '🏦' },
  professions: { make: g => new ProfessionPanel(g), key: 'b', label: 'Berufe', icon: '🔨' },
  materials: { make: g => new MaterialsPanel(g), key: null, label: 'Materialien', icon: '📦' },
  settings: { make: g => new SettingsPanel(g), key: 'o', label: 'Einstellungen', icon: '⚙' },
  group: { make: g => new GroupPanel(g), key: 'g', label: 'Gruppe', icon: '👥' },
  social: { make: g => new SocialPanel(g), key: null, label: 'Soziales', icon: '🤝' },
  guild: { make: g => new GuildPanel(g), key: null, label: 'Gilde', icon: '🏰' },
  dungeons: { make: g => new DungeonPanel(g), key: null, label: 'Verliese', icon: '🏰' },
  arena: { make: g => new ArenaPanel(g), key: null, label: 'Arena', icon: '⚔️' },
  contracts: { make: g => new ContractsPanel(g), key: null, label: 'Verträge', icon: '📜' },
  reputation: { make: g => new ReputationPanel(g), key: null, label: 'Ruf', icon: '🤝' },
  mailbox: { make: g => new MailboxPanel(g), key: null, label: 'Postfach', icon: '📬' },
  achievements: { make: g => new AchievementsPanel(g), key: null, label: 'Erfolge', icon: '🏆' }
};

/** Dienste eines NPCs → Fenster. */
const SERVICES = {
  bank: { panel: 'bank', send: 'bankView' },
  auction: { panel: 'auction', send: 'auctionList' },
  guild: { panel: 'guild', send: 'guildView' },
  arena: { panel: 'arena', send: 'arenaView' },
  talents: { panel: 'talents' },
  socket: { panel: 'socket' },
  professions: { panel: 'professions' },
  dungeon: { panel: 'dungeons', send: 'dungeonList' },
  mailbox: { panel: 'mailbox', send: 'mailboxView' },
  contracts: { panel: 'contracts', send: 'contracts' },
  achievements: { panel: 'achievements' }
};

export class Ui {
  constructor(game) {
    this.game = game;
    this.uiRoot = null;
    this.panelHost = null;
    this.dialogHost = null;
    this.hud = null;
    this.dialog = null;
    this.minimap = null;
    this.audio = game.audio;
    this.instances = new Map();
    this.lastPanel = null;
    this.keyHandler = null;
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  build(root) {
    this.uiRoot = root;
    this.game.uiRoot = root;

    // HUD unten in der Schichtfolge
    this.hud = new Hud(this.game);
    this.game.hud = this.hud;
    this.hud.mount(root);

    // Fensterbereich
    this.panelHost = el('div.panel-host');
    root.appendChild(this.panelHost);
    this.game.uiState.panelHost = this.panelHost;

    // Dialogbereich (NPC-Gespräche)
    this.dialogHost = el('div.dialog-host');
    root.appendChild(this.dialogHost);
    this.dialog = new DialogController(this.game, this.dialogHost);
    this.game.dialog = this.dialog;

    // Minikarte
    this.minimap = new MinimapRenderer(this.game);

    this.bindKeys();
    return this;
  }

  /* ---------------------------------------------------------
     Fenster
     --------------------------------------------------------- */

  /** Erzeugt (falls nötig) und liefert ein Fenster. */
  get(id) {
    if (this.instances.has(id)) return this.instances.get(id);
    const def = PANEL_DEFS[id];
    if (!def) {
      console.warn('[ui] Unbekanntes Fenster:', id);
      return null;
    }
    const panel = def.make(this.game);
    panel.mount(this.panelHost);
    this.instances.set(id, panel);
    panels.set(panel.id, panel);
    return panel;
  }

  /**
   * Öffnet ein Fenster.
   * @param {string} id
   * @param {object} [options] wird an das Fenster gereicht (z. B. `item`)
   */
  openPanel(id, options = null) {
    // `social` ist seit `ui/social.js` ein eigenes Fenster (Freunde, Suche).
    // Früher war es ein Alias auf `group`; der Alias hätte das neue Fenster
    // nie erreicht.
    const panel = this.get(id);
    if (!panel) {
      toast(`Fenster „${id}" gibt es nicht.`, 'warn');
      return null;
    }
    if (options && Object.keys(options).length) {
      Object.assign(panel, options);
    }
    if (panel.open) {
      panel.render();
      panel.root?.classList.add('is-front');
      return panel;
    }
    // Panels, die den Bildschirm füllen, schließen andere
    if (panel.size === 'full') this.closeAll({ except: id });
    panel.show();
    this.lastPanel = id;
    this.sendOpeningData(id, panel);
    return panel;
  }

  /** Schickt die Daten, die ein Fenster beim Öffnen braucht. */
  sendOpeningData(id, panel) {
    switch (id) {
      case 'auction':
        this.game.sendAction({ type: 'auctionList' });
        break;
      case 'bank':
        this.game.sendAction({ type: 'bankView' });
        break;
      case 'guild':
        this.game.sendAction({ type: 'guildView' });
        break;
      case 'dungeons':
        this.game.sendAction({ type: 'dungeonList' });
        break;
      case 'arena':
        this.game.sendAction({ type: 'arenaView' });
        break;
      case 'contracts':
        this.game.sendAction({ type: 'contracts' });
        break;
      case 'mailbox':
        this.game.sendAction({ type: 'mailboxView' });
        break;
      case 'achievements':
        this.game.sendAction({ type: 'achievementsView' });
        break;
      case 'professions':
        this.game.sendAction({ type: 'professionsView' });
        break;
      case 'talents':
        this.game.sendAction({ type: 'talentsView' });
        break;
      default:
        break;
    }
  }

  closePanel(id) {
    const panel = this.instances.get(id);
    if (panel) panel.close();
  }

  /**
   * Zeichnet ein Fenster neu. `refresh` in `main.js` erreicht nur Fenster,
   * deren Kennung in `instances` steht — Händlerfenster laufen dort unter
   * `vendor-<npcId>`. Ohne diese Ausnahme bliebe das Fenster nach einem Kauf
   * auf dem alten Stand.
   */
  refreshByPrefix(prefix) {
    for (const [id, panel] of this.instances) {
      if (String(id).startsWith(prefix) && panel.open) panel.render();
    }
  }

  togglePanel(id) {
    const panel = this.get(id);
    if (!panel) return;
    if (panel.open) panel.close();
    else this.openPanel(id);
  }

  closeAll({ except = null } = {}) {
    for (const [id, panel] of this.instances) {
      if (id !== except && panel.open) panel.close();
    }
  }

  get openPanels() {
    return [...this.instances.values()].filter(p => p.open).map(p => p.id);
  }

  get anyOpen() {
    return [...this.instances.values()].some(p => p.open) || !!this.dialog?.npc;
  }

  /* ---------------------------------------------------------
     Dienste (Bank, Auktion, Gilde …)
     --------------------------------------------------------- */

  openService(service) {
    const def = SERVICES[service];
    if (!def) {
      toast(`Dienst „${service}" ist nicht verfügbar.`, 'warn');
      return null;
    }
    if (def.send) this.game.sendAction({ type: def.send });
    return this.openPanel(def.panel);
  }

  openVendor(npc) {
    if (!npc) return null;
    // `get()` würde für eine unbekannte Kennung `[ui] Unbekanntes Fenster`
    // melden — Händlerfenster entstehen aber erst beim ersten Gespräch.
    // Deshalb erst nachsehen, dann anlegen.
    const key = 'vendor-' + npc.id;
    const panel = this.instances.get(key) || this.createVendor(npc);
    panel.npc = npc;
    panel.setTitle(`${npc.name} — Handel`);
    if (panel.open) panel.render();
    else panel.show();
    return panel;
  }

  createVendor(npc) {
    const panel = new VendorPanel(this.game, npc);
    panel.mount(this.panelHost);
    this.instances.set('vendor-' + npc.id, panel);
    panels.set(panel.id + '-' + npc.id, panel);
    // `panels` darf pro Grund-ID nur ein Fenster führen; das letzte gewinnt
    panels.set('vendor', panel);
    return panel;
  }

  /* ---------------------------------------------------------
     Dialoge
     --------------------------------------------------------- */

  openDialog(npcId) {
    this.dialog?.open(npcId);
  }

  closeDialog() {
    this.dialog?.close();
  }

  /* ---------------------------------------------------------
     Gegenstände
     --------------------------------------------------------- */

  /** Anlegen aus dem Beutel (Doppelklick, Knopf, Drag). */
  equipItem(item) {
    if (!item) return;
    const index = item.slotIndex ?? item.index;
    if (index == null) {
      toast('Gegenstand nicht im Beutel.', 'warn');
      return;
    }
    playUi('click');
    this.game.sendAction({ type: 'equip', index });
  }

  equipFromDrag(drag) {
    if (!drag) return;
    const item = drag.payload;
    if (!item) return;
    this.equipItem(item);
  }

  unequip(slotId) {
    playUi('click');
    this.game.sendAction({ type: 'unequip', slot: slotId });
  }

  /* ---------------------------------------------------------
     Tastatur
     --------------------------------------------------------- */

  bindKeys() {
    this.keyHandler = (e) => {
      // In Textfeldern nichts abfangen (außer Escape)
      const tag = document.activeElement?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
      if (e.key === 'Escape') {
        if (typing) {
          document.activeElement.blur();
          return;
        }
        if (this.dialog?.npc) return this.dialog.close();
        const open = this.openPanels;
        if (open.length) this.closePanel(open[open.length - 1]);
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      for (const [id, def] of Object.entries(PANEL_DEFS)) {
        if (def.key && def.key === key && def.key !== 'enter') {
          e.preventDefault();
          this.togglePanel(id);
          return;
        }
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  /* ---------------------------------------------------------
     Frame
     --------------------------------------------------------- */

  update(dt) {
    this.hud?.update(dt);
    // Laufende Arena-Matches brauchen die Uhr
    const arena = this.instances.get('arena');
    if (arena?.open && arena.tick) arena.tick(dt);
  }

  drawMinimap() {
    // Die Minikarte zeichnet das HUD selbst; hier nur der Zustand.
    if (!this.hud) return;
    const g = this.game;
    this.hud.drawMinimap({
      player: g.playerPosition || { x: 0, z: 0 },
      playerFacing: g.playerFacing || 0,
      cameraYaw: g.cameraYaw || 0,
      range: 55,
      bgColor: g.currentZone?.biome === 'desert' ? '#3a3118' : '#1e2a18',
      paths: g.currentZonePaths || [],
      points: (g.currentZone?.points || []).map(p => ({
        x: p.x, z: p.z,
        color: p.kind === 'town' ? '#e0c060' : p.kind === 'dungeon' ? '#a070e0' : '#8899aa',
        size: p.kind === 'town' ? 8 : 5
      })),
      enemies: (g.nearbyEnemies || []).map(e => ({ x: e.x, z: e.z, boss: !!e.boss, elite: !!e.elite }))
    });
  }

  dispose() {
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    for (const panel of this.instances.values()) panel.root?.remove();
    this.instances.clear();
    this.dialog?.close();
    this.hud?.root?.remove();
  }
}

export { PANEL_DEFS, SERVICES };
export { Panel, panels };
