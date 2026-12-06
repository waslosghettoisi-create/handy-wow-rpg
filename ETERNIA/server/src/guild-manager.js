/**
 * ETERNIA – Gildenverwaltung (Zustand + Persistenz).
 *
 * Diese Klasse hält alle Gilden im Speicher und schreibt Änderungen in die DB.
 * Sie ist die EINZIGE Stelle, die Gilden verändert — jeder Zugriff läuft über
 * geprüfte Methoden (Rang, Recht, Grenzen). Der Netzwerkteil (`server.js`) ruft
 * nur diese Methoden und übersetzt Ergebnisse in Nachrichten.
 */

import {
  createGuild as makeGuild, validateGuildName, validateGuildTag, GUILD_RULES, GUILD_QUESTS,
  guildQuestOf, hasRight, rankOf, memberOf, addMember, removeMember, setRank,
  transferLeadership, bankDeposit, bankWithdraw, startGuildQuest, guildQuestProgress,
  guildLevel, addLog, guildView, bankView, guildSearchView, canJoin
} from './guilds.js';

export class GuildManager {
  constructor({ store = null, log = () => {} } = {}) {
    this.store = store;
    this.log = log;
    this.guilds = new Map();       // guildId -> guild
    this.byCharacter = new Map();  // charId -> guildId
  }

  /* ---------- Laden / Speichern ---------- */

  restoreAll() {
    if (!this.store) return { restored: 0 };
    let n = 0;
    for (const guild of this.store.listGuilds()) {
      this.guilds.set(guild.id, guild);
      for (const m of guild.members) this.byCharacter.set(m.charId, guild.id);
      n++;
    }
    return { restored: n };
  }

  persist(guild) {
    if (!this.store || !guild) return;
    try { this.store.saveGuild(guild); }
    catch (e) { this.log('guild_persist_failed', e.message); }
  }

  /* ---------- Nachschlagen ---------- */

  get(id) {
    return this.guilds.get(String(id || '')) || null;
  }

  ofCharacter(charId) {
    const id = this.byCharacter.get(charId);
    return id ? this.guilds.get(id) : null;
  }

  byName(name) {
    const clean = String(name || '').toLowerCase();
    for (const g of this.guilds.values()) if (g.name.toLowerCase() === clean) return g;
    return null;
  }

  byTag(tag) {
    const clean = String(tag || '').toUpperCase();
    for (const g of this.guilds.values()) if (g.tag === clean) return g;
    return null;
  }

  list() {
    return [...this.guilds.values()].map(guildSearchView);
  }

  search(query) {
    const q = String(query || '').toLowerCase();
    return this.list().filter(g =>
      !q || g.name.toLowerCase().includes(q) || g.tag.toLowerCase().includes(q));
  }

  /* ---------- Gründung / Beitritt ---------- */

  /**
   * @returns {{ok:boolean, reason?:string, guild?:object}}
   */
  create({ name, tag, leader }) {
    if (this.ofCharacter(leader.characterId)) return { ok: false, reason: 'already_in_guild' };
    if (leader.level < GUILD_RULES.minLevel) {
      return { ok: false, reason: 'level_too_low', required: GUILD_RULES.minLevel };
    }
    if (leader.gold < GUILD_RULES.creationCost) {
      return { ok: false, reason: 'not_enough_gold', cost: GUILD_RULES.creationCost, gold: leader.gold };
    }
    if (this.byName(name)) return { ok: false, reason: 'guild_name_taken' };
    const tagCheck = validateGuildTag(tag);
    if (!tagCheck.ok) return tagCheck;
    if (this.byTag(tagCheck.tag)) return { ok: false, reason: 'guild_tag_taken' };

    const res = makeGuild({
      name, tag, leaderCharId: leader.characterId, leaderName: leader.name
    });
    if (!res.ok) return res;

    leader.gold -= GUILD_RULES.creationCost;
    leader.guildId = res.guild.id;
    leader.settleDirty = true;
    this.guilds.set(res.guild.id, res.guild);
    this.byCharacter.set(leader.characterId, res.guild.id);
    this.persist(res.guild);
    this.log('guild_created', `${res.guild.name} [${res.guild.tag}] von ${leader.name}`);
    return { ok: true, guild: res.guild, cost: GUILD_RULES.creationCost };
  }

  /** Einladung aussprechen (Recht: invite). */
  invite({ guild, byCharId, targetCharId, targetName, now = Date.now() }) {
    const me = memberOf(guild, byCharId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'invite')) return { ok: false, reason: 'no_right' };
    if (memberOf(guild, targetCharId)) return { ok: false, reason: 'already_member' };
    if (guild.members.length >= GUILD_RULES.maxMembers) return { ok: false, reason: 'guild_full' };
    guild.invites = (guild.invites || []).filter(i => i.charId !== targetCharId);
    guild.invites.push({ charId: targetCharId, name: targetName, by: byCharId, at: now });
    addLog(guild, 'invite', `${targetName} wurde eingeladen`, now);
    this.persist(guild);
    return { ok: true, invitations: guild.invites.length };
  }

  /** Einladung annehmen. */
  accept({ guild, player }) {
    const invite = (guild.invites || []).find(i => i.charId === player.characterId);
    if (!invite) return { ok: false, reason: 'no_invite' };
    if (this.ofCharacter(player.characterId)) return { ok: false, reason: 'already_in_guild' };
    const check = canJoin(guild, { charId: player.characterId, level: player.level });
    if (!check.ok) return check;
    const res = addMember(guild, { charId: player.characterId, name: player.name, rank: 'recruit' });
    if (!res.ok) return res;
    player.guildId = guild.id;
    player.settleDirty = true;
    this.byCharacter.set(player.characterId, guild.id);
    this.persist(guild);
    return { ok: true, guild };
  }

  /** Bewerbung (Spieler bewirbt sich bei einer Gilde). */
  apply({ guild, player, now = Date.now() }) {
    if (this.ofCharacter(player.characterId)) return { ok: false, reason: 'already_in_guild' };
    if (player.level < GUILD_RULES.minLevel) return { ok: false, reason: 'level_too_low', required: GUILD_RULES.minLevel };
    if (guild.members.length >= GUILD_RULES.maxMembers) return { ok: false, reason: 'guild_full' };
    guild.applications = (guild.applications || []).filter(a => a.charId !== player.characterId);
    guild.applications.push({ charId: player.characterId, name: player.name, level: player.level, at: now });
    addLog(guild, 'apply', `${player.name} (Stufe ${player.level}) bewirbt sich`, now);
    this.persist(guild);
    return { ok: true };
  }

  /** Bewerbung annehmen/ablehnen (Recht: invite). */
  decideApplication({ guild, byCharId, targetCharId, accept, player = null }) {
    const me = memberOf(guild, byCharId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'invite')) return { ok: false, reason: 'no_right' };
    const app = (guild.applications || []).find(a => a.charId === targetCharId);
    if (!app) return { ok: false, reason: 'no_application' };
    guild.applications = guild.applications.filter(a => a.charId !== targetCharId);

    if (!accept) {
      addLog(guild, 'apply', `Bewerbung von ${app.name} abgelehnt`);
      this.persist(guild);
      return { ok: true, accepted: false };
    }
    const check = canJoin(guild, { charId: targetCharId, level: app.level || 1 });
    if (!check.ok) return check;
    addMember(guild, { charId: targetCharId, name: app.name, rank: 'recruit' });
    if (player) { player.guildId = guild.id; player.settleDirty = true; }
    this.byCharacter.set(targetCharId, guild.id);
    this.persist(guild);
    return { ok: true, accepted: true, guild };
  }

  /** Gilde verlassen. */
  leave({ guild, player }) {
    const res = removeMember(guild, player.characterId, { by: player.name });
    if (!res.ok) return res;
    player.guildId = null;
    player.settleDirty = true;
    this.byCharacter.delete(player.characterId);
    if (res.empty) {
      this.store?.deleteGuild(guild.id);
      this.guilds.delete(guild.id);
      this.log('guild_disbanded', `${guild.name} ist leer`);
    } else {
      this.persist(guild);
    }
    return { ok: true, empty: !!res.empty };
  }

  /** Mitglied entfernen (Recht: kick, nur niedrigere Ränge). */
  kick({ guild, byCharId, targetCharId, targetPlayer = null }) {
    const me = memberOf(guild, byCharId);
    const target = memberOf(guild, targetCharId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'kick')) return { ok: false, reason: 'no_right' };
    if (!target) return { ok: false, reason: 'not_member' };
    if (rankOf(target.rank).order <= rankOf(me.rank).order) {
      return { ok: false, reason: 'insufficient_rank' };
    }
    removeMember(guild, targetCharId, { by: `${me.rank} ${byCharId}` });
    if (targetPlayer) { targetPlayer.guildId = null; targetPlayer.settleDirty = true; }
    this.byCharacter.delete(targetCharId);
    this.persist(guild);
    return { ok: true, kicked: target.name };
  }

  promote({ guild, byCharId, targetCharId, rankId }) {
    const me = memberOf(guild, byCharId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'set_rank')) return { ok: false, reason: 'no_right' };
    const res = setRank(guild, targetCharId, rankId, { byRank: me.rank });
    if (!res.ok) return res;
    this.persist(guild);
    return res;
  }

  transferLeader({ guild, byCharId, targetCharId }) {
    const me = memberOf(guild, byCharId);
    if (!me || me.rank !== 'leader') return { ok: false, reason: 'not_leader' };
    const res = transferLeadership(guild, targetCharId);
    if (!res.ok) return res;
    this.persist(guild);
    return res;
  }

  disband({ guild, byCharId }) {
    const me = memberOf(guild, byCharId);
    if (!me || me.rank !== 'leader') return { ok: false, reason: 'not_leader' };
    for (const m of guild.members) this.byCharacter.delete(m.charId);
    this.store?.deleteGuild(guild.id);
    this.guilds.delete(guild.id);
    this.log('guild_disbanded', `${guild.name} aufgelöst`);
    return { ok: true, members: guild.members.map(m => m.charId) };
  }

  /* ---------- Bank ---------- */

  depositItem({ guild, player, item }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'bank_deposit')) return { ok: false, reason: 'no_right' };
    const res = bankDeposit(guild, { item, charId: player.characterId, name: player.name });
    if (!res.ok) return res;
    this.persist(guild);
    return { ...res, view: bankView(guild) };
  }

  withdrawItem({ guild, player, slot }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    const res = bankWithdraw(guild, { slot, charId: player.characterId, rank: me.rank });
    if (!res.ok) return res;
    this.persist(guild);
    return { ...res, view: bankView(guild) };
  }

  depositGold({ guild, player, amount }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'gold_deposit')) return { ok: false, reason: 'no_right' };
    const n = Math.floor(Number(amount) || 0);
    if (n <= 0) return { ok: false, reason: 'invalid_amount' };
    if (player.gold < n) return { ok: false, reason: 'not_enough_gold', gold: player.gold };
    player.gold -= n;
    guild.gold += n;
    me.contributed = (me.contributed || 0) + n;
    guild.xp += Math.round(n * 0.5);       // Einzahlungen stärken die Gilde
    addLog(guild, 'gold', `${player.name} zahlte ${n} Gold ein`);
    player.settleDirty = true;
    this.persist(guild);
    return { ok: true, gold: guild.gold, guildXp: guild.xp };
  }

  withdrawGold({ guild, player, amount }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'gold_withdraw')) return { ok: false, reason: 'no_right' };
    const n = Math.floor(Number(amount) || 0);
    if (n <= 0) return { ok: false, reason: 'invalid_amount' };
    if (guild.gold < n) return { ok: false, reason: 'guild_gold_low', gold: guild.gold };
    guild.gold -= n;
    player.gold += n;
    addLog(guild, 'gold', `${player.name} entnahm ${n} Gold`);
    player.settleDirty = true;
    this.persist(guild);
    return { ok: true, gold: guild.gold };
  }

  /* ---------- MOTD / Quest ---------- */

  setMotd({ guild, player, text }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'edit_motd')) return { ok: false, reason: 'no_right' };
    const clean = String(text || '').slice(0, GUILD_RULES.motdMax);
    guild.motd = clean;
    addLog(guild, 'motd', `${player.name} änderte die Gildennachricht`);
    this.persist(guild);
    return { ok: true, motd: clean };
  }

  startQuest({ guild, player, questId }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    const res = startGuildQuest(guild, questId, { rank: me.rank });
    if (!res.ok) return res;
    this.persist(guild);
    return res;
  }

  claimQuest({ guild, player }) {
    const me = memberOf(guild, player.characterId);
    if (!me) return { ok: false, reason: 'not_member' };
    if (!hasRight(me.rank, 'start_quest')) return { ok: false, reason: 'no_right' };
    const q = guild.quest;
    if (!q) return { ok: false, reason: 'no_quest' };
    if (!q.completed) return { ok: false, reason: 'quest_incomplete', progress: q.progress, target: q.target.count };
    if (q.claimed) return { ok: false, reason: 'already_claimed' };
    q.claimed = true;
    guild.gold += q.rewards.gold || 0;
    guild.xp += q.rewards.guildXp || 0;
    addLog(guild, 'quest', `Gildenquest "${q.name}" abgeschlossen`);
    this.persist(guild);
    return { ok: true, rewards: q.rewards, gold: guild.gold, xp: guild.xp };
  }

  /**
   * Fortschritt für ALLE Gildenmitglieder verbuchen.
   * Wird aufgerufen, wenn ein Mitglied kämpft, sammelt, craftet oder abschließt.
   */
  progress({ player, event }) {
    const guild = this.ofCharacter(player.characterId);
    if (!guild || !guild.quest || guild.quest.completed) return null;
    const res = guildQuestProgress(guild, event);
    if (!res) return null;
    if (res.completed) {
      addLog(guild, 'quest', `Gildenquest "${guild.quest.name}" ist abgeschlossen`);
    }
    this.persist(guild);
    return { guildId: guild.id, ...res, name: guild.quest.name };
  }

  /** Gilden-XP hinzufügen (aus Aktivität). */
  addXp(guild, amount) {
    if (!guild || !amount) return null;
    const before = guildLevel(guild.xp).level;
    guild.xp += Math.max(0, Math.round(amount));
    const after = guildLevel(guild.xp);
    if (after.level > before) addLog(guild, 'level', `Gilde erreicht Level ${after.level}`);
    this.persist(guild);
    return { level: after.level, leveled: after.level > before };
  }

  view(guild, charId, onlineIds = new Set()) {
    return guildView(guild, charId, onlineIds);
  }

  bank(guild) {
    return bankView(guild);
  }

  quests() {
    return GUILD_QUESTS.map(q => ({ ...q }));
  }

  static get rules() { return GUILD_RULES; }
  static get ranks() { return this.rankList(); }

  rankList() {
    return ['leader', 'officer', 'member', 'recruit'].map(id => rankOf(id));
  }
}
