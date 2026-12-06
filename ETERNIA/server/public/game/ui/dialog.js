/**
 * ETERNIA · game/ui/dialog.js
 *
 * Dialogfenster für NPC-Gespräche. Erscheint unten am Bildschirm, wie in
 * klassischen Rollenspielen: Porträt, Name, Rolle, Text mit Schreibmaschinen-
 * effekt, Antwortmöglichkeiten und optional eine Questliste des NPCs.
 *
 * Die Texte stammen aus `data/npcs.js`; die Quests aus `data/quests.js`.
 * Annehmen/Abgeben läuft über den Server.
 */
import { el, text, clear, btn, fmtNumber, playUi } from './core.js';
import { NPCS, pickDialogue, ROLE_LOOKS } from '../data/npcs.js';
import { questsOfGiver, rewardText } from '../data/quests.js';

export class DialogController {
  constructor(game, host) {
    this.game = game;
    this.host = host;
    this.root = null;
    this.npc = null;
    this.typing = null;
    this.queue = [];
    this.options = [];
  }

  open(npcId) {
    const npc = NPCS[npcId];
    if (!npc) return;
    this.npc = npc;
    this.close();
    this.build();
    this.rotateGreeting();
    playUi('open');
  }

  close() {
    if (this.root) {
      this.root.classList.add('is-closing');
      const node = this.root;
      setTimeout(() => node.remove(), 250);
      this.root = null;
    }
    this.npc = null;
    if (this.typing) clearInterval(this.typing);
  }

  build() {
    const npc = this.npc;
    const look = npc.look || ROLE_LOOKS.haendler;
    this.root = el('div.npc-dialog', { role: 'dialog', 'aria-label': npc.name });

    const portrait = el('div.dialog-portrait', {
      style: {
        background: `radial-gradient(circle at 50% 30%, ${look.cloth}, #0c1018 78%)`
      }
    });
    portrait.appendChild(el('span.dialog-face', {}, text(roleIcon(npc.role))));
    this.root.appendChild(portrait);

    const main = el('div.dialog-main');

    const head = el('div.dialog-head');
    head.appendChild(el('span.dialog-name', {}, text(npc.name)));
    head.appendChild(el('span.dialog-role', {}, text(roleLabel(npc.role))));
    if (npc.level) head.appendChild(el('span.dialog-level', {}, text(`Stufe ${npc.level}`)));
    const closeBtn = el('button.dialog-close', {
      type: 'button', 'aria-label': 'Dialog schließen',
      on: { click: () => this.close() }
    }, text('✕'));
    head.appendChild(closeBtn);
    main.appendChild(head);

    this.textEl = el('div.dialog-text');
    main.appendChild(this.textEl);

    this.optionEl = el('div.dialog-options');
    main.appendChild(this.optionEl);

    this.root.appendChild(main);
    this.host.appendChild(this.root);
    this.root.classList.add('is-open');
  }

  rotateGreeting() {
    const npc = this.npc;
    const dlg = npc.dialog || {};
    this.say(dlg.greeting || 'Ja?', () => this.showMainOptions());
  }

  say(message, onDone) {
    if (!this.textEl) return;
    clear(this.textEl);
    const span = el('span.dialog-typed');
    this.textEl.appendChild(span);
    let i = 0;
    if (this.typing) clearInterval(this.typing);
    const speed = 18;
    this.typing = setInterval(() => {
      i += 2;
      span.textContent = message.slice(0, i);
      if (i >= message.length) {
        clearInterval(this.typing);
        this.typing = null;
        if (onDone) onDone();
      }
    }, speed);
    // Klick auf den Text überspringt die Animation
    this.textEl.onclick = () => {
      if (this.typing) {
        clearInterval(this.typing);
        this.typing = null;
        span.textContent = message;
        if (onDone) onDone();
      }
    };
  }

  showMainOptions() {
    const npc = this.npc;
    clear(this.optionEl);
    const quests = questsOfGiver(npc.id);
    const state = this.game.questState?.() || { active: {}, done: [] };

    for (const q of quests) {
      const active = state.active?.[q.id];
      const done = (state.done || []).includes(q.id);
      if (done && !q.repeatable) continue;

      if (active) {
        const complete = (active.objectives || []).every(o => (o.count || 0) >= (o.need || 1));
        this.addOption(complete ? `${q.title} — abschließen` : `${q.title} — Fortschritt`, () => {
          this.say(complete ? (q.dialog?.complete || 'Gut gemacht.') : (q.dialog?.progress || 'Noch nicht so weit.'),
            () => {
              if (complete) this.addOption('Belohnung abholen', () => {
                this.game.sendAction({ type: 'turnInQuest', questId: q.id });
                this.say('Danke. Das gehört dir.', () => this.showMainOptions());
              });
              this.addOption('Zurück', () => this.showMainOptions());
            });
        }, 'quest');
      } else if (this.canAccept(q, state)) {
        this.addOption(`📜 ${q.title} (Stufe ${q.level})`, () => {
          this.say(q.dialog?.start || q.summary, () => {
            this.addOption('Annehmen', () => {
              this.game.sendAction({ type: 'acceptQuest', questId: q.id });
              this.say('Gut. Ich warte hier. Nicht lange, aber ich warte.', () => this.showMainOptions());
              playUi('quest');
            }, 'primary');
            this.addOption('Später', () => this.showMainOptions());
          });
        }, 'quest');
      }
    }

    if (npc.shop) {
      this.addOption(`🛒 Handeln (${shopLabel(npc.shop.kind)})`, () => {
        // Über `game.openVendor`: das fordert das Sortiment beim Server an
        // (`vendor_view`) und öffnet dann das Fenster. Ein direkter Aufruf von
        // `ui.openVendor` würde Preise ohne Serverdeckung anzeigen.
        this.game.openVendor(npc);
        this.say('Schau dich um. Alles hat seinen Preis, auch das Gute.', () => this.showMainOptions());
      });
    }
    if (npc.service) {
      const labels = {
        bank: '🏦 Bank öffnen', auction: '⚖ Auktion öffnen', guild: '🛡 Gildenverwaltung',
        arena: '🏟 Arena betreten', talents: '✦ Talente besprechen',
        socket: '💎 Sockel besprechen', professions: '🔨 Berufe besprechen'
      };
      this.addOption(labels[npc.service] || 'Dienstleistung', () => {
        this.game.ui.openService(npc.service);
        this.close();
      });
    }

    this.addOption('Erzähl mir mehr.', () => {
      const dlg = npc.dialog?.idle || [];
      const line = dlg.length ? dlg[Math.floor(Math.random() * dlg.length)] : pickDialogue(npc);
      this.say(line, () => this.showMainOptions());
    });
    this.addOption('Lebewohl.', () => {
      this.say(npc.dialog?.farewell || 'Bis bald.', () => this.close());
    }, 'ghost');
  }

  canAccept(q, state) {
    if ((state.done || []).includes(q.id)) return !!q.repeatable;
    if (q.requires && q.requires.some(r => !(state.done || []).includes(r))) return false;
    if (q.level && (this.game.player?.level || 1) < q.level) return false;
    return true;
  }

  addOption(label, onClick, cls = '') {
    const b = el('button.dialog-option' + (cls ? '.' + cls : ''), {
      type: 'button',
      on: { click: () => { onClick(); } }
    }, text(label));
    this.optionEl.appendChild(b);
  }
}

function roleIcon(role) {
  return ({
    wache: '🛡', hauptmann: '⚔', schmied: '🔨', haendler: '🪙', kraeuterfrau: '🌿',
    wirt: '🍺', barde: '🎻', priester: '🕯', magier: '🔮', alchemist: '⚗',
    bauer: '🌾', kind: '🧒', bettler: '🥣', wachmann: '🛡', kurier: '✉',
    jaeger: '🏹', fischer: '🎣', bergmann: '⛏', bankier: '🏦',
    auktionsmeister: '⚖', wappenherold: '🛡', drachenjaeger: '🐉'
  })[role] || '👤';
}

function roleLabel(role) {
  return ({
    wache: 'Wache', hauptmann: 'Hauptmann', schmied: 'Schmied', haendler: 'Händler',
    kraeuterfrau: 'Kräuterkundige', wirt: 'Wirt', barde: 'Barde', priester: 'Priester',
    magier: 'Magier', alchemist: 'Alchemistin', bauer: 'Bauer', kind: 'Kind',
    bettler: 'Bettler', wachmann: 'Wachmann', kurier: 'Kurier', jaeger: 'Jägerin',
    fischer: 'Fischer', bergmann: 'Bergmann', bankier: 'Bankier',
    auktionsmeister: 'Auktionator', wappenherold: 'Herold', drachenjaeger: 'Drachenjägerin'
  })[role] || role;
}

function shopLabel(kind) {
  return ({
    smith: 'Schmied', general: 'Kramladen', herbalist: 'Kräuterladen',
    tavern: 'Taverne', temple: 'Tempel'
  })[kind] || kind;
}
