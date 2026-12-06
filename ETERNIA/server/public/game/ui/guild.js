/**
 * ETERNIA · game/ui/guild.js
 *
 * Gildenfenster mit fünf Reitern: Übersicht, Mitglieder, Bank, Aufträge, Suche.
 *
 * Rechte werden **nicht** hier entschieden. Der Server schickt mit jedem
 * Gildenstand `myRights`; nur was dort steht, wird als Knopf angeboten. Ein
 * manipulierter Client käme damit nicht weiter, weil der Server jede Aktion
 * erneut prüft (`server/src/guilds.js#hasRight`).
 */
import {
  Panel, el, text, clear, btn, toast, playUi, tabs, progressBar,
  fmtNumber, fmtGold, fmtAgo, confirmDialog, attachTooltip
} from './core.js';
import { itemTooltip } from './core.js';

export const GUILD_RANKS = [
  { id: 'leader', name: 'Gildenmeister', order: 0, icon: '👑', rights: ['invite', 'kick', 'promote', 'bank_view', 'bank_deposit', 'bank_withdraw', 'gold_deposit', 'gold_withdraw', 'edit_motd', 'start_quest', 'disband', 'set_rank'] },
  { id: 'officer', name: 'Offizier', order: 1, icon: '🎖️', rights: ['invite', 'kick', 'bank_view', 'bank_deposit', 'bank_withdraw', 'gold_deposit', 'edit_motd', 'start_quest', 'set_rank'] },
  { id: 'member', name: 'Mitglied', order: 2, icon: '⚔️', rights: ['invite', 'bank_view', 'bank_deposit', 'gold_deposit'] },
  { id: 'recruit', name: 'Rekrut', order: 3, icon: '🌱', rights: ['bank_view', 'bank_deposit'] }
];

export const RANK_BY_ID = Object.fromEntries(GUILD_RANKS.map(r => [r.id, r]));

export const GUILD_RULES = {
  nameMin: 3,
  nameMax: 24,
  tagMin: 2,
  tagMax: 5,
  maxMembers: 50,
  minLevel: 10,
  creationCost: 500,
  bankSlots: 60,
  bankWithdrawGoldPerItem: 1,
  maxBankWithdrawPerDay: 40,
  motdMax: 200
};

export const GUILD_QUESTS = [
  { id: 'gq_hunt', name: 'Gemeinsame Jagd', icon: '🏹', description: 'Die Gilde erlegt gemeinsam Gegner.', target: { type: 'kills', count: 200 }, rewards: { gold: 1500, xp: 8000, guildXp: 2500 } },
  { id: 'gq_dungeon', name: 'Tiefenwacht', icon: '🕳️', description: 'Die Gilde schließt Dungeons ab.', target: { type: 'dungeon', count: 8 }, rewards: { gold: 2400, xp: 12000, guildXp: 4000 } },
  { id: 'gq_gather', name: 'Versorgungslager', icon: '📦', description: 'Die Gilde sammelt Materialien.', target: { type: 'gather', count: 300 }, rewards: { gold: 1800, xp: 6000, guildXp: 3000 } },
  { id: 'gq_craft', name: 'Zunftauftrag', icon: '⚒️', description: 'Die Gilde stellt Gegenstände her.', target: { type: 'craft', count: 60 }, rewards: { gold: 2000, xp: 7000, guildXp: 3200 } },
  { id: 'gq_boss', name: 'Kronenbrecher', icon: '💀', description: 'Die Gilde besiegt Dungeon-Endbosse.', target: { type: 'boss', count: 5 }, rewards: { gold: 3000, xp: 15000, guildXp: 5000 } }
];

export class GuildPanel extends Panel {
  constructor(game) {
    super(game, { id: 'guild', title: 'Gilde', icon: '🏰', size: 'large' });
    this.guild = null;
    this.bank = null;
    this.searchResults = null;
    this.tab = 'overview';
    this.createName = '';
    this.createTag = '';
    this.searchQuery = '';
    this.goldAmount = 100;
  }

  /** Vom Netzwerkteil bei `guild`-Nachricht aufgerufen. */
  setGuild(guild) {
    this.guild = guild;
    if (guild && this.game.player) {
      const me = (guild.members || []).find(m => m.name === this.game.player.name);
      this.myRank = me?.rank || guild.myRank || 'recruit';
      this.myRights = guild.myRights || RANK_BY_ID[this.myRank]?.rights || [];
    } else {
      this.myRank = null;
      this.myRights = [];
      this.bank = null;
    }
    if (this.open) this.render();
  }

  setBank(bank) {
    this.bank = bank;
    if (this.open && this.tab === 'bank') this.render();
  }

  setSearch(guilds) {
    this.searchResults = guilds;
    if (this.open && this.tab === 'search') this.render();
  }

  can(right) {
    return (this.myRights || []).includes(right);
  }

  render() {
    clear(this.body);
    if (!this.guild) return this.renderNoGuild();

    const g = this.guild;

    // Kopfzeile
    this.body.appendChild(el('div.guild-header', {},
      el('div.guild-badge', {}, text(g.tag || '?')),
      el('div.guild-titles', {},
        el('h3', {}, text(g.name)),
        el('span.muted', {}, text(`Stufe ${g.level} · ${g.memberCount}/${g.maxMembers} Mitglieder · ${fmtGold(g.gold)} in der Kasse`))
      ),
      progressBar(g.levelProgress || 0, { color: '#a78bfa', height: 6, label: `${fmtNumber(Math.round((g.xp || 0)))} / ${fmtNumber(g.xpNext || 0)} Gilden-EP` })
    ));

    // Aktueller Gildenauftrag
    if (g.quest) {
      const q = g.quest;
      this.body.appendChild(el('div.guild-quest-banner', {},
        el('span.guild-quest-icon', {}, text(q.icon || '📜')),
        el('div', {},
          el('strong', {}, text(q.name)),
          el('div.muted', {}, text(`${fmtNumber(q.progress)} / ${fmtNumber(q.target)}`)),
          progressBar(q.target ? q.progress / q.target : 0, { color: '#4ade80', height: 6 })
        )
      ));
    }

    this.body.appendChild(tabs([
      { id: 'overview', label: 'Übersicht', icon: '📋' },
      { id: 'members', label: 'Mitglieder', icon: '👥' },
      { id: 'bank', label: 'Bank', icon: '🏦' },
      { id: 'quests', label: 'Aufträge', icon: '📜' },
      { id: 'search', label: 'Suche', icon: '🔍' }
    ], (id) => {
      this.tab = id;
      if (id === 'bank') this.game.sendAction({ type: 'guildBank' });
      this.render();
    }, this.tab));

    const content = el('div.guild-content');
    this.body.appendChild(content);

    switch (this.tab) {
      case 'overview': this.renderOverview(content); break;
      case 'members': this.renderMembers(content); break;
      case 'bank': this.renderBank(content); break;
      case 'quests': this.renderQuests(content); break;
      case 'search': this.renderSearch(content); break;
    }
  }

  /* ---------------------------------------------------------
     Keine Gilde
     --------------------------------------------------------- */

  renderNoGuild() {
    const level = this.game.player?.level || 1;
    this.body.appendChild(el('h3', {}, text('Du bist in keiner Gilde')));
    this.body.appendChild(el('p.muted', {},
      text(`Gründung ab Stufe ${GUILD_RULES.minLevel}, Kosten ${fmtGold(GUILD_RULES.creationCost)}. Name ${GUILD_RULES.nameMin}–${GUILD_RULES.nameMax} Zeichen, Kürzel ${GUILD_RULES.tagMin}–${GUILD_RULES.tagMax}.`)));

    const form = el('div.guild-create-form');
    const nameInput = el('input.text-field', {
      type: 'text', maxLength: GUILD_RULES.nameMax, placeholder: 'Gildenname',
      value: this.createName,
      on: { input: (e) => { this.createName = e.target.value; } }
    });
    const tagInput = el('input.text-field.short', {
      type: 'text', maxLength: GUILD_RULES.tagMax, placeholder: 'Kürzel',
      value: this.createTag,
      on: { input: (e) => { this.createTag = e.target.value.toUpperCase(); } }
    });
    form.appendChild(nameInput);
    form.appendChild(tagInput);
    form.appendChild(btn('Gründen', () => {
      const name = this.createName.trim();
      const tag = this.createTag.trim();
      if (name.length < GUILD_RULES.nameMin) return toast('Name zu kurz.', 'warn');
      if (tag.length < GUILD_RULES.tagMin) return toast('Kürzel zu kurz.', 'warn');
      if (level < GUILD_RULES.minLevel) return toast(`Erst ab Stufe ${GUILD_RULES.minLevel}.`, 'warn');
      if ((this.game.player?.gold || 0) < GUILD_RULES.creationCost) return toast('Nicht genug Gold.', 'warn');
      playUi('click');
      this.game.sendAction({ type: 'guildCreate', name, tag });
    }, 'btn-primary'));
    this.body.appendChild(form);

    this.body.appendChild(btn('Gilden suchen', () => {
      this.tab = 'search';
      this.game.sendAction({ type: 'guildList', query: this.searchQuery });
      this.render();
    }, 'btn-ghost'));

    this.body.appendChild(el('p.hint', {},
      text('Gilden geben Zugriff auf eine gemeinsame Bank, Aufträge und Levelboni für alle Mitglieder.')));
  }

  /* ---------------------------------------------------------
     Übersicht
     --------------------------------------------------------- */

  renderOverview(node) {
    const g = this.guild;
    node.appendChild(el('h4', {}, text('Mitteilung des Tages')));
    if (this.can('edit_motd')) {
      const input = el('textarea.text-area', { rows: 2, maxLength: GUILD_RULES.motdMax, value: g.motd || '' });
      node.appendChild(input);
      node.appendChild(btn('Speichern', () => {
        this.game.sendAction({ type: 'guildMotd', text: input.value });
        toast('Mitteilung gespeichert.', 'success');
      }, 'btn-primary'));
    } else {
      node.appendChild(el('blockquote.motd', {}, text(g.motd || '— keine Mitteilung —')));
    }

    node.appendChild(el('h4', {}, text('Eckdaten')));
    const kv = el('div.kv-grid');
    kv.appendChild(el('div.kv', {}, el('span', {}, text('Gegründet')), el('strong', {}, text(g.createdAt ? new Date(g.createdAt).toLocaleDateString('de-DE') : '—'))));
    kv.appendChild(el('div.kv', {}, el('span', {}, text('Mitglieder')), el('strong', {}, text(`${g.memberCount} / ${g.maxMembers}`))));
    kv.appendChild(el('div.kv', {}, el('span', {}, text('Gildenbank')), el('strong', {}, text(`${g.bankSlots} / ${g.maxBankSlots} Fächer`))));
    kv.appendChild(el('div.kv', {}, el('span', {}, text('Gildenkasse')), el('strong', {}, text(fmtGold(g.gold)))));
    kv.appendChild(el('div.kv', {}, el('span', {}, text('Mein Rang')), el('strong', {}, text(`${RANK_BY_ID[this.myRank]?.icon || ''} ${RANK_BY_ID[this.myRank]?.name || '—'}`))));
    node.appendChild(kv);

    if (this.can('gold_deposit') || this.can('gold_withdraw')) {
      node.appendChild(el('h4', {}, text('Kasse')));
      const row = el('div.inline-row');
      const amountInput = el('input.text-field.short', {
        type: 'number', min: 1, value: this.goldAmount,
        on: { input: (e) => { this.goldAmount = Math.max(1, parseInt(e.target.value, 10) || 1); } }
      });
      row.appendChild(amountInput);
      row.appendChild(btn('Einzahlen', () => {
        this.game.sendAction({ type: 'guildGold', action: 'deposit', amount: this.goldAmount });
      }, 'btn-primary'));
      if (this.can('gold_withdraw')) {
        row.appendChild(btn('Abheben', () => {
          confirmDialog(this.body, {
            title: 'Gold abheben?',
            message: `${fmtGold(this.goldAmount)} aus der Gildenkasse entnehmen?`,
            okLabel: 'Abheben'
          }).then(ok => {
            if (!ok) return;
            this.game.sendAction({ type: 'guildGold', action: 'withdraw', amount: this.goldAmount });
          });
        }, 'btn-ghost'));
      }
      node.appendChild(row);
    }

    if (this.can('disband')) {
      node.appendChild(el('h4', {}, text('Gefahrenbereich')));
      node.appendChild(btn('Gilde auflösen', () => {
        confirmDialog(this.body, {
          title: 'Gilde wirklich auflösen?',
          message: 'Alle Mitglieder verlieren ihren Rang. Die Gildenbank wird geleert. Das lässt sich nicht rückgängig machen.',
          okLabel: 'Auflösen',
          danger: true
        }).then(ok => { if (ok) this.game.sendAction({ type: 'guildDisband' }); });
      }, 'btn-danger'));
    }
  }

  /* ---------------------------------------------------------
     Mitglieder
     --------------------------------------------------------- */

  renderMembers(node) {
    const g = this.guild;
    const table = el('table.data-table');
    table.appendChild(el('thead', {}, el('tr', {},
      el('th', {}, text('Rang')),
      el('th', {}, text('Name')),
      el('th', {}, text('Beigetreten')),
      el('th', {}, text('Beitrag')),
      el('th', {}, text(''))
    )));
    const tbody = el('tbody');
    for (const m of g.members || []) {
      const tr = el('tr' + (m.online ? '.is-online' : ''), {},
        el('td', { title: m.rankName }, text(`${m.rankIcon || ''} ${m.rankName || m.rank}`)),
        el('td', {}, text(m.name)),
        el('td.muted', {}, text(m.joinedAt ? fmtAgo(m.joinedAt) : '—')),
        el('td', {}, text(fmtGold(m.contributed || 0))),
        el('td.actions')
      );
      const actions = tr.lastChild;
      if (this.can('set_rank') && m.name !== this.game.player?.name) {
        const select = el('select.mini-select', {
          on: {
            change: (e) => {
              this.game.sendAction({ type: 'guildRank', characterId: m.charId, rank: e.target.value });
              toast('Rang geändert.', 'success');
            }
          }
        });
        for (const r of GUILD_RANKS) {
          const opt = el('option', { value: r.id }, text(`${r.icon} ${r.name}`));
          if (r.id === m.rank) opt.selected = true;
          select.appendChild(opt);
        }
        actions.appendChild(select);
      }
      if (this.can('kick') && m.name !== this.game.player?.name) {
        actions.appendChild(btn('Entfernen', () => {
          confirmDialog(this.body, {
            title: `${m.name} entfernen?`,
            message: 'Das Mitglied wird aus der Gilde gewiesen.',
            okLabel: 'Entfernen', danger: true
          }).then(ok => {
            if (ok) this.game.sendAction({ type: 'guildKick', characterId: m.charId });
          });
        }, 'btn-ghost.small'));
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    node.appendChild(table);

    if (this.can('invite')) {
      const row = el('div.inline-row');
      const input = el('input.text-field', { type: 'text', maxLength: 20, placeholder: 'Spieler einladen …' });
      row.appendChild(input);
      row.appendChild(btn('Einladen', () => {
        const name = input.value.trim();
        if (!name) return;
        this.game.sendAction({ type: 'guildInvite', name });
        input.value = '';
        toast(`Einladung an ${name} gesendet.`, 'info');
      }, 'btn-primary'));
      node.appendChild(row);
    }
  }

  /* ---------------------------------------------------------
     Bank
     --------------------------------------------------------- */

  renderBank(node) {
    if (!this.bank) {
      node.appendChild(el('p.muted', {}, text('Gildenbank wird geladen …')));
      if (this.can('bank_view')) {
        node.appendChild(btn('Neu laden', () => this.game.sendAction({ type: 'guildBank' }), 'btn-ghost'));
      }
      return;
    }
    const bank = this.bank;
    node.appendChild(el('p.muted', {}, text(
      `${bank.slots.filter(s => s.item).length} von ${bank.max} Fächern belegt · ${fmtGold(bank.gold)} in der Kasse`)));
    node.appendChild(el('p.hint', {}, text(
      `Entnahme kostet ${GUILD_RULES.bankWithdrawGoldPerItem} Gold Gebühr pro Gegenstand; höchstens ${GUILD_RULES.maxBankWithdrawPerDay} pro Tag.`)));

    const grid = el('div.guild-bank-grid');
    for (let i = 0; i < Math.min(bank.max, 60); i++) {
      const entry = bank.slots.find(s => s.index === i);
      const item = entry?.item;
      const cell = el('button.bank-cell' + (item ? '.filled' : '.empty'), {
        type: 'button',
        title: item ? `${item.name}\nEingelagert von ${entry.depositedBy}` : 'Leeres Fach'
      });
      if (item) {
        cell.appendChild(el('span.bank-icon', {}, text(item.icon || '◆')));
        cell.appendChild(el('span.bank-name', {}, text(item.name)));
        attachTooltip(cell, () => itemTooltip(item));
        if (this.can('bank_withdraw')) {
          cell.addEventListener('click', () => {
            confirmDialog(this.body, {
              title: 'Gegenstand entnehmen?',
              message: `${item.name} für ${GUILD_RULES.bankWithdrawGoldPerItem} Gold entnehmen?`,
              okLabel: 'Entnehmen'
            }).then(ok => {
              if (ok) this.game.sendAction({ type: 'guildBankWithdraw', slot: i });
            });
          });
        }
      } else {
        cell.appendChild(el('span.bank-empty-mark', {}, text('·')));
      }
      grid.appendChild(cell);
    }
    node.appendChild(grid);

    if (this.can('bank_deposit')) {
      const row = el('div.inline-row');
      row.appendChild(el('span.muted', {}, text('Zum Einlagern einen Gegenstand im Inventar anklicken (nur mit Recht „Bank einlagern").')));
      node.appendChild(row);
    }
  }

  /* ---------------------------------------------------------
     Aufträge
     --------------------------------------------------------- */

  renderQuests(node) {
    const g = this.guild;
    const active = g.quest;
    node.appendChild(el('h4', {}, text(active ? 'Laufender Auftrag' : 'Kein Auftrag aktiv')));

    for (const quest of GUILD_QUESTS) {
      const isActive = active && active.id === quest.id;
      const card = el('div.quest-card' + (isActive ? '.is-active' : ''), {},
        el('div.quest-head', {},
          el('span.quest-icon', {}, text(quest.icon)),
          el('div', {},
            el('strong', {}, text(quest.name)),
            el('div.muted', {}, text(quest.description))
          )
        ),
        el('div.quest-goal', {}, text(`Ziel: ${quest.target.count} × ${targetLabel(quest.target.type)}`)),
        el('div.quest-rewards', {}, text(
          `Belohnung: ${fmtGold(quest.rewards.gold)} · ${fmtNumber(quest.rewards.xp)} EP · ${fmtNumber(quest.rewards.guildXp)} Gilden-EP`))
      );
      if (isActive) {
        card.appendChild(progressBar(active.target ? active.progress / active.target : 0, { color: '#4ade80', height: 8 }));
      } else if (!active && this.can('start_quest')) {
        card.appendChild(btn('Starten', () => {
          this.game.sendAction({ type: 'guildQuestStart', questId: quest.id });
          toast(`Auftrag „${quest.name}" gestartet.`, 'success');
        }, 'btn-primary'));
      }
      node.appendChild(card);
    }

    if (active && active.completed) {
      node.appendChild(btn('Belohnung abholen', () => {
        this.game.sendAction({ type: 'guildQuestClaim' });
      }, 'btn-primary'));
    }
  }

  /* ---------------------------------------------------------
     Suche
     --------------------------------------------------------- */

  renderSearch(node) {
    const row = el('div.inline-row');
    const input = el('input.text-field', {
      type: 'text', placeholder: 'Gildenname …', value: this.searchQuery,
      on: {
        input: (e) => { this.searchQuery = e.target.value; },
        keydown: (e) => { if (e.key === 'Enter') this.doSearch(); }
      }
    });
    row.appendChild(input);
    row.appendChild(btn('Suchen', () => this.doSearch(), 'btn-primary'));
    node.appendChild(row);

    if (!this.searchResults) {
      node.appendChild(el('p.muted', {}, text('Noch keine Suche ausgeführt.')));
      return;
    }
    if (!this.searchResults.length) {
      node.appendChild(el('p.muted', {}, text('Keine Gilde gefunden.')));
      return;
    }
    for (const g of this.searchResults) {
      node.appendChild(el('div.guild-result', {},
        el('div.guild-badge.small', {}, text(g.tag)),
        el('div', {},
          el('strong', {}, text(g.name)),
          el('div.muted', {}, text(`Stufe ${g.level} · ${g.memberCount}/${g.maxMembers} Mitglieder`))
        ),
        btn('Bewerben', () => {
          this.game.sendAction({ type: 'guildApply', guildId: g.id });
          toast('Bewerbung gesendet.', 'success');
        }, 'btn-ghost')
      ));
    }
  }

  doSearch() {
    this.game.sendAction({ type: 'guildList', query: this.searchQuery || '' });
    playUi('click');
  }
}

function targetLabel(type) {
  switch (type) {
    case 'kills': return 'Gegner';
    case 'dungeon': return 'Dungeons';
    case 'gather': return 'Materialien';
    case 'craft': return 'Gegenstände';
    case 'boss': return 'Endbosse';
    default: return type;
  }
}
