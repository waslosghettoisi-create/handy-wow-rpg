/**
 * ETERNIA – Gilden.
 *
 * Eine Gilde ist eine dauerhafte Spielergemeinschaft mit:
 *   - Rängen und Rechten (Anführer, Offizier, Mitglied, Rekrut)
 *   - Gildenkasse (Gold) und Gildenbank (Items)
 *   - Einladungen, Bewerbungen, Kündigung
 *   - Gildenquests (Fortschritt durch alle Mitglieder)
 *   - Gildenlevel aus gesammelter Erfahrung
 *
 * Autoritätsregel: Jede Aktion wird serverseitig auf Rang und Berechtigung
 * geprüft. Der Client schickt Absichten ("lade X ein", "entnimm Item Y"),
 * niemals Ergebnisse. Ein Mitglied ohne Recht kann nichts entnehmen — auch
 * nicht durch eine manipulierte Nachricht.
 */

import { randomUUID } from 'node:crypto';

/* =========================================================
   RÄNGE UND RECHTE
   ========================================================= */

export const GUILD_RANKS = [
  {
    id: 'leader', name: 'Gildenmeister', order: 0, icon: '👑',
    rights: ['invite', 'kick', 'promote', 'bank_view', 'bank_deposit', 'bank_withdraw',
      'gold_deposit', 'gold_withdraw', 'edit_motd', 'start_quest', 'disband', 'set_rank']
  },
  {
    id: 'officer', name: 'Offizier', order: 1, icon: '🎖️',
    rights: ['invite', 'kick', 'bank_view', 'bank_deposit', 'bank_withdraw',
      'gold_deposit', 'edit_motd', 'start_quest', 'set_rank']
  },
  {
    id: 'member', name: 'Mitglied', order: 2, icon: '⚔️',
    rights: ['invite', 'bank_view', 'bank_deposit', 'gold_deposit']
  },
  {
    id: 'recruit', name: 'Rekrut', order: 3, icon: '🌱',
    rights: ['bank_view', 'bank_deposit']
  }
];

export const RANK_BY_ID = Object.fromEntries(GUILD_RANKS.map(r => [r.id, r]));

export function rankOf(rankId) {
  return RANK_BY_ID[rankId] || RANK_BY_ID.recruit;
}

export function hasRight(rankId, right) {
  return rankOf(rankId).rights.includes(right);
}

/* =========================================================
   GRENZEN
   ========================================================= */

export const GUILD_RULES = {
  nameMin: 3,
  nameMax: 24,
  tagMin: 2,
  tagMax: 5,
  maxMembers: 50,
  minLevel: 10,               // Charakterstufe für Gründung/Beitritt
  creationCost: 500,          // Gold
  bankSlots: 60,              // Items in der Gildenbank
  bankWithdrawGoldPerItem: 1, // Gold pro entnommenem Item (Kampf gegen reine Lagerhaltung)
  maxBankWithdrawPerDay: 40,
  motdMax: 200,
  // Gildenlevel: XP-Schwellen
  levelXp: (level) => Math.round(5000 * Math.pow(level, 1.6))
};

/* =========================================================
   VALIDIERUNG
   ========================================================= */

export function validateGuildName(name) {
  const clean = String(name || '').trim();
  if (clean.length < GUILD_RULES.nameMin) return { ok: false, reason: 'name_too_short', min: GUILD_RULES.nameMin };
  if (clean.length > GUILD_RULES.nameMax) return { ok: false, reason: 'name_too_long', max: GUILD_RULES.nameMax };
  if (!/^[\p{L}\p{N} '\-]+$/u.test(clean)) return { ok: false, reason: 'name_invalid_chars' };
  return { ok: true, name: clean };
}

export function validateGuildTag(tag) {
  const clean = String(tag || '').trim().toUpperCase();
  if (clean.length < GUILD_RULES.tagMin) return { ok: false, reason: 'tag_too_short', min: GUILD_RULES.tagMin };
  if (clean.length > GUILD_RULES.tagMax) return { ok: false, reason: 'tag_too_long', max: GUILD_RULES.tagMax };
  if (!/^[A-Z0-9ÄÖÜ]+$/.test(clean)) return { ok: false, reason: 'tag_invalid_chars' };
  return { ok: true, tag: clean };
}

/* =========================================================
   GILDENQUEST
   ========================================================= */

export const GUILD_QUESTS = [
  {
    id: 'gq_hunt', name: 'Gemeinsame Jagd', icon: '🏹',
    description: 'Die Gilde erlegt gemeinsam Gegner.',
    target: { type: 'kills', count: 200 },
    rewards: { gold: 1500, xp: 8000, guildXp: 2500 }
  },
  {
    id: 'gq_dungeon', name: 'Tiefenwacht', icon: '🕳️',
    description: 'Die Gilde schließt Dungeons ab.',
    target: { type: 'dungeon', count: 8 },
    rewards: { gold: 2400, xp: 12000, guildXp: 4000 }
  },
  {
    id: 'gq_gather', name: 'Versorgungslager', icon: '📦',
    description: 'Die Gilde sammelt Materialien.',
    target: { type: 'gather', count: 300 },
    rewards: { gold: 1800, xp: 6000, guildXp: 3000 }
  },
  {
    id: 'gq_craft', name: 'Zunftauftrag', icon: '⚒️',
    description: 'Die Gilde stellt Gegenstände her.',
    target: { type: 'craft', count: 60 },
    rewards: { gold: 2000, xp: 7000, guildXp: 3200 }
  },
  {
    id: 'gq_boss', name: 'Kronenbrecher', icon: '💀',
    description: 'Die Gilde besiegt Dungeon-Endbosse.',
    target: { type: 'boss', count: 5 },
    rewards: { gold: 3000, xp: 15000, guildXp: 5000 }
  }
];

export function guildQuestOf(id) {
  return GUILD_QUESTS.find(q => q.id === id) || null;
}

/* =========================================================
   GILDE
   ========================================================= */

export function createGuild({ name, tag, leaderCharId, leaderName, now = Date.now() }) {
  const n = validateGuildName(name);
  if (!n.ok) return n;
  const t = validateGuildTag(tag);
  if (!t.ok) return t;

  return {
    ok: true,
    guild: {
      id: 'g' + randomUUID().slice(0, 8),
      name: n.name,
      tag: t.tag,
      leaderCharId,
      createdAt: now,
      motd: `Willkommen bei ${n.name}!`,
      xp: 0,
      level: 1,
      gold: 0,
      members: [{ charId: leaderCharId, name: leaderName, rank: 'leader', joinedAt: now, contributed: 0 }],
      bank: [],                       // { item, depositedBy, depositedAt }
      log: [{ at: now, type: 'created', text: `${leaderName} gründete die Gilde ${n.name}` }],
      quest: null,                    // aktive Gildenquest
      invites: [],                    // { charId, name, by, at }
      applications: []                // { charId, name, level, at }
    }
  };
}

export function guildLevel(xp) {
  let level = 1;
  while (level < 100 && xp >= GUILD_RULES.levelXp(level + 1)) level++;
  return {
    level,
    xp,
    next: GUILD_RULES.levelXp(level + 1),
    progress: Math.min(1, xp / GUILD_RULES.levelXp(level + 1))
  };
}

export function memberOf(guild, charId) {
  return guild.members.find(m => m.charId === charId) || null;
}

export function addLog(guild, type, text, now = Date.now()) {
  guild.log.unshift({ at: now, type, text });
  if (guild.log.length > 100) guild.log.length = 100;
}

/* =========================================================
   MITGLIEDSCHAFT
   ========================================================= */

export function canJoin(guild, { charId, level }) {
  if (!guild) return { ok: false, reason: 'unknown_guild' };
  if (memberOf(guild, charId)) return { ok: false, reason: 'already_member' };
  if (guild.members.length >= GUILD_RULES.maxMembers) return { ok: false, reason: 'guild_full', max: GUILD_RULES.maxMembers };
  if (level < GUILD_RULES.minLevel) return { ok: false, reason: 'level_too_low', required: GUILD_RULES.minLevel };
  return { ok: true };
}

export function addMember(guild, { charId, name, rank = 'recruit', now = Date.now() }) {
  if (memberOf(guild, charId)) return { ok: false, reason: 'already_member' };
  guild.members.push({ charId, name, rank, joinedAt: now, contributed: 0 });
  guild.invites = guild.invites.filter(i => i.charId !== charId);
  guild.applications = guild.applications.filter(a => a.charId !== charId);
  addLog(guild, 'join', `${name} trat der Gilde bei`, now);
  return { ok: true };
}

export function removeMember(guild, charId, { by = null, now = Date.now() } = {}) {
  const member = memberOf(guild, charId);
  if (!member) return { ok: false, reason: 'not_member' };
  if (member.rank === 'leader' && guild.members.length > 1) {
    return { ok: false, reason: 'leader_must_transfer' };
  }
  guild.members = guild.members.filter(m => m.charId !== charId);
  addLog(guild, 'leave', `${member.name} verließ die Gilde${by ? ' (' + by + ')' : ''}`, now);
  // Ist der Anführer gegangen und die Gilde nicht leer → ältestes Mitglied übernimmt
  if (!guild.members.some(m => m.rank === 'leader') && guild.members.length) {
    const next = [...guild.members].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0];
    next.rank = 'leader';
    guild.leaderCharId = next.charId;
    addLog(guild, 'promote', `${next.name} ist jetzt Gildenmeister`, now);
  }
  return { ok: true, empty: guild.members.length === 0 };
}

export function setRank(guild, charId, rankId, { byRank = 'member' } = {}) {
  const target = memberOf(guild, charId);
  if (!target) return { ok: false, reason: 'not_member' };
  if (!RANK_BY_ID[rankId]) return { ok: false, reason: 'unknown_rank' };
  if (rankId === 'leader') return { ok: false, reason: 'leader_must_transfer' };
  // Nur ein Anführer darf Offiziere machen; Offiziere nur Mitglieder/Rekruten
  if (byRank !== 'leader' && RANK_BY_ID[rankId].order < RANK_BY_ID.officer.order) {
    return { ok: false, reason: 'insufficient_rank' };
  }
  target.rank = rankId;
  addLog(guild, 'promote', `${target.name} ist jetzt ${rankOf(rankId).name}`);
  return { ok: true, member: target };
}

/** Anführerschaft übertragen (nur aktueller Anführer). */
export function transferLeadership(guild, toCharId) {
  const to = memberOf(guild, toCharId);
  if (!to) return { ok: false, reason: 'not_member' };
  for (const m of guild.members) if (m.rank === 'leader') m.rank = 'officer';
  to.rank = 'leader';
  guild.leaderCharId = to.charId;
  addLog(guild, 'promote', `${to.name} ist jetzt Gildenmeister`);
  return { ok: true };
}

/* =========================================================
   GILDENBANK
   ========================================================= */

export function bankDeposit(guild, { item, charId, name, now = Date.now() }) {
  if (guild.bank.length >= GUILD_RULES.bankSlots) {
    return { ok: false, reason: 'bank_full', max: GUILD_RULES.bankSlots };
  }
  guild.bank.push({ item, depositedBy: charId, depositedByName: name, depositedAt: now });
  addLog(guild, 'bank', `${name} lagerte ${item.name} ein`, now);
  return { ok: true, slots: guild.bank.length };
}

export function bankWithdraw(guild, { slot, charId, rank, now = Date.now() }) {
  if (!hasRight(rank, 'bank_withdraw')) return { ok: false, reason: 'no_right' };
  const entry = guild.bank[slot];
  if (!entry) return { ok: false, reason: 'empty_slot' };
  guild.bank.splice(slot, 1);
  addLog(guild, 'bank', `${charId} entnahm ${entry.item.name}`, now);
  return { ok: true, entry };
}

/* =========================================================
   GILDENQUEST-FORTSCHRITT
   ========================================================= */

export function startGuildQuest(guild, questId, { rank }) {
  if (!hasRight(rank, 'start_quest')) return { ok: false, reason: 'no_right' };
  const def = guildQuestOf(questId);
  if (!def) return { ok: false, reason: 'unknown_quest' };
  if (guild.quest && !guild.quest.completed) {
    return { ok: false, reason: 'quest_active', active: guild.quest.id };
  }
  guild.quest = {
    id: def.id, name: def.name, icon: def.icon,
    target: { ...def.target },
    progress: 0, completed: false, claimed: false, startedAt: Date.now(),
    rewards: { ...def.rewards }
  };
  addLog(guild, 'quest', `Gildenquest "${def.name}" gestartet`);
  return { ok: true, quest: guild.quest };
}

export function guildQuestProgress(guild, event) {
  const q = guild.quest;
  if (!q || q.completed) return null;
  if (q.target.type !== event.type) return null;
  const inc = event.count ?? event.amount ?? 1;
  const before = q.progress;
  q.progress = Math.min(q.target.count, q.progress + inc);
  const completed = !q.completed && q.progress >= q.target.count;
  if (completed) q.completed = true;
  return { progress: q.progress, target: q.target.count, completed, gained: q.progress - before };
}

/* =========================================================
   ANSICHTEN
   ========================================================= */

export function guildView(guild, forCharId = null, onlineIds = new Set()) {
  if (!guild) return null;
  const lvl = guildLevel(guild.xp);
  const me = forCharId ? memberOf(guild, forCharId) : null;
  return {
    id: guild.id,
    name: guild.name,
    tag: guild.tag,
    leader: guild.leaderCharId,
    motd: guild.motd,
    level: lvl.level,
    xp: guild.xp,
    xpNext: lvl.next,
    levelProgress: lvl.progress,
    gold: guild.gold,
    memberCount: guild.members.length,
    maxMembers: GUILD_RULES.maxMembers,
    bankSlots: guild.bank.length,
    maxBankSlots: GUILD_RULES.bankSlots,
    myRank: me?.rank || null,
    myRights: me ? rankOf(me.rank).rights : [],
    members: guild.members
      .slice()
      .sort((a, b) => rankOf(a.rank).order - rankOf(b.rank).order || (a.joinedAt || 0) - (b.joinedAt || 0))
      .map(m => ({
        charId: m.charId, name: m.name, rank: m.rank,
        rankName: rankOf(m.rank).name, rankIcon: rankOf(m.rank).icon,
        online: onlineIds.has(m.charId),
        joinedAt: m.joinedAt, contributed: m.contributed || 0
      })),
    quest: guild.quest ? {
      id: guild.quest.id, name: guild.quest.name, icon: guild.quest.icon,
      progress: guild.quest.progress, target: guild.quest.target.count,
      completed: guild.quest.completed, rewards: guild.quest.rewards
    } : null,
    log: guild.log.slice(0, 30)
  };
}

export function bankView(guild) {
  return {
    guildId: guild.id,
    slots: guild.bank.map((e, i) => ({
      index: i,
      item: e.item,
      depositedBy: e.depositedByName || e.depositedBy,
      depositedAt: e.depositedAt
    })),
    max: GUILD_RULES.bankSlots,
    gold: guild.gold
  };
}

export function guildSearchView(guild) {
  const lvl = guildLevel(guild.xp);
  return {
    id: guild.id,
    name: guild.name,
    tag: guild.tag,
    level: lvl.level,
    members: guild.members.length,
    maxMembers: GUILD_RULES.maxMembers,
    motd: guild.motd
  };
}
