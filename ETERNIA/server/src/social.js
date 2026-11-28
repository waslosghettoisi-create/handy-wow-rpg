/**
 * ETERNIA – Server-Kern, Teil 4: Chat, Gruppen, Freundesliste.
 * Alles serverseitig, alles ohne simulierte Mitspieler.
 */

export class SocialHub {
  constructor() {
    this.groups = new Map();     // groupId -> { id, leaderId, members:Set }
    this.friends = new Map();    // characterId -> Set<characterId>
    this.groupSeq = 1;
    this.dungeonQueue = null;    // DungeonManager (wird gesetzt, damit Gruppen gekoppelt sind)
    this.onGroupChanged = null;  // (group) => void — Server informiert Clients
  }

  /** Dungeon-Kopplung nachrüsten (Gruppen → Instanzmitglieder). */
  bindDungeons(manager, onGroupChanged = null) {
    this.dungeonQueue = manager;
    if (onGroupChanged) this.onGroupChanged = onGroupChanged;
  }

  notify(group) {
    if (this.onGroupChanged && group) this.onGroupChanged(group);
  }

  /* ---------- Gruppen ---------- */

  createGroup(leaderId) {
    const id = 'grp' + (this.groupSeq++);
    this.groups.set(id, { id, leaderId, members: new Set([leaderId]) });
    return this.groups.get(id);
  }

  getGroupOf(charId) {
    for (const g of this.groups.values()) if (g.members.has(charId)) return g;
    return null;
  }

  invite(targetId, leaderId) {
    let g = this.getGroupOf(leaderId);
    if (!g) g = this.createGroup(leaderId);
    if (g.members.size >= 5) return { ok: false, reason: 'group_full' };
    if (g.members.has(targetId)) return { ok: false, reason: 'already_member' };
    if (this.getGroupOf(targetId)) return { ok: false, reason: 'target_in_group' };
    g.members.add(targetId);
    // Läuft die Gruppe in einer Dungeon-Instanz, wird das neue Mitglied dort aufgenommen
    if (this.dungeonQueue) {
      const inst = this.dungeonQueue.instanceOfCharacter(leaderId);
      if (inst) {
        const player = this.dungeonQueue.world.findPlayerByCharacterId(targetId);
        if (player) {
          const res = this.dungeonQueue.join(inst.id, player);
          if (!res.ok) {
            g.members.delete(targetId);
            return { ok: false, reason: res.reason, required: res.required };
          }
        } else {
          inst.members.set(targetId, {
            charId: targetId, name: targetId, cls: 'warrior', level: 1,
            role: 'dps', ready: false, online: false, placeholder: true
          });
          this.dungeonQueue.byCharacter.set(targetId, inst.id);
        }
      }
    }
    this.notify(g);
    return { ok: true, group: g };
  }

  leaveGroup(charId) {
    const g = this.getGroupOf(charId);
    if (!g) return null;
    g.members.delete(charId);
    if (this.dungeonQueue) {
      const inst = this.dungeonQueue.instanceOfCharacter(charId);
      if (inst) this.dungeonQueue.removeMember(inst.id, charId);
    }
    if (g.members.size === 0) this.groups.delete(g.id);
    else if (g.leaderId === charId) g.leaderId = [...g.members][0];
    this.notify(g);
    return g;
  }

  /* ---------- Freunde ---------- */

  addFriend(charId, friendId) {
    if (charId === friendId) return { ok: false, reason: 'self' };
    if (!this.friends.has(charId)) this.friends.set(charId, new Set());
    if (this.friends.get(charId).has(friendId)) return { ok: false, reason: 'already' };
    this.friends.get(charId).add(friendId);
    return { ok: true };
  }

  removeFriend(charId, friendId) {
    const set = this.friends.get(charId);
    if (!set || !set.has(friendId)) return { ok: false, reason: 'not_friend' };
    set.delete(friendId);
    return { ok: true };
  }

  listFriends(charId) {
    return [...(this.friends.get(charId) || [])];
  }
}

/** Chat-Nachrichten prüfen: Länge, Zeichensatz, Spam-Bremse */
export class ChatGuard {
  constructor({ maxLen = 200, minIntervalMs = 400 } = {}) {
    this.maxLen = maxLen;
    this.minIntervalMs = minIntervalMs;
    this.lastMessage = new Map();
  }

  validate(charId, text, now = Date.now()) {
    const clean = String(text || '').replace(/[\u0000-\u001f]/g, '').trim();
    if (!clean) return { ok: false, reason: 'empty' };
    if (clean.length > this.maxLen) return { ok: false, reason: 'too_long' };
    const last = this.lastMessage.get(charId) || 0;
    if (now - last < this.minIntervalMs) return { ok: false, reason: 'rate_limited' };
    this.lastMessage.set(charId, now);
    return { ok: true, text: clean };
  }
}
