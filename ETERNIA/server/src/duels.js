/**
 * ETERNIA – Duelle.
 *
 * Ein Duell ist ein Zweikampf mit Vorbereitungszeit, klaren Regeln und ohne
 * Verlust von Gegenständen. Es ist **kein** PvP im offenen Feld (das ist
 * Glutkessel) und **kein** Arenakampf mit Teams — es ist das, was zwei Spieler
 * an einer Wegkreuzung machen: „Du und ich, jetzt."
 *
 * Regeln, die im Code stehen und nicht in der Anzeige:
 *   - beide müssen in derselben Zone stehen (sonst kein Kampf möglich)
 *   - Vorbereitungszeit nach Annahme: niemand wird überrascht
 *   - Schaden zwischen Duellanten ist reduziert (60 %), damit ein Duell nicht
 *     in zwei globalen Abklingzeiten endet
 *   - kein Verlust: keine items, kein Gold, keine Stufe
 *   - Abbruch durch Zonenwechsel, Tod oder Verlassen der Zone
 *
 * Der Schaden fließt durch `ZoneServer.damagePlayer`, nicht an ihm vorbei —
 * sonst gäbe es zwei Wahrheiten über Leben und Rüstung.
 */

export const DUEL_RULES = {
  /** Zeit zwischen Annahme und erstem Schlag. */
  countdownMs: 3000,
  /** Wie lange eine Forderung offen bleibt. */
  challengeMs: 30000,
  /** Schadensfaktor im Duell (1.0 = normal). */
  damageScale: 0.6,
  /** Maximale Distanz, ab der ein Duell abgebrochen wird. */
  maxDistance: 40,
  /** Belohnung: Der Sieger bekommt nichts außer Ruhm — und einen Zähler. */
  reward: null
};

/** „3:07" oder „12 s" — für Meldungen. */
export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total} s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return `${m}:${String(s).padStart(2, '0')} min`;
  const h = Math.floor(m / 60);
  return `${h}:${String(m % 60).padStart(2, '0')} h`;
}

/**
 * Verwaltet offene Forderungen und laufende Duelle.
 *
 * `now` ist injizierbar, damit Tests nicht warten müssen. Der Server ruft
 * `tick(now)` im Spieltakt; das ist die einzige Stelle, an der Zeit vergeht.
 */
export class DuelManager {
  constructor({ onEvent = () => {} } = {}) {
    /** charId → { id, challenger, target, at, expiresAt } */
    this.challenges = new Map();
    /** duelId → { id, a, b, startedAt, state, endsAt, winner } */
    this.duels = new Map();
    this.byChar = new Map();     // charId → duelId
    this.seq = 1;
    this.onEvent = onEvent;      // (msg) => void, an die Beteiligten
  }

  /** Nur für die Anzeige: laufendes Duell eines Charakters. */
  duelOf(charId) {
    const id = this.byChar.get(charId);
    return id ? this.duels.get(id) || null : null;
  }

  challenge(challenger, target, now = Date.now()) {
    if (!challenger || !target) return { ok: false, reason: 'player_not_found' };
    if (challenger.characterId === target.characterId) return { ok: false, reason: 'self' };
    if (challenger.dead) return { ok: false, reason: 'dead' };
    if (target.dead) return { ok: false, reason: 'target_dead' };
    if (challenger.zoneId !== target.zoneId) return { ok: false, reason: 'same_zone' };
    if (this.duelOf(challenger.characterId)) return { ok: false, reason: 'in_duel' };
    if (this.duelOf(target.characterId)) return { ok: false, reason: 'target_in_duel' };
    // Eine Forderung pro Paar: wer erneut fordert, verlängert nicht, sondern
    // ersetzt — sonst stapeln sich Forderungen und die Anzeige lügt.
    for (const [id, c] of this.challenges) {
      if (c.challenger === challenger.characterId && c.target === target.characterId) {
        this.challenges.delete(id);
      }
    }
    const ch = {
      id: 'duel' + (this.seq++),
      challenger: challenger.characterId,
      challengerName: challenger.name,
      target: target.characterId,
      targetName: target.name,
      at: now,
      expiresAt: now + DUEL_RULES.challengeMs
    };
    this.challenges.set(ch.id, ch);
    return { ok: true, challenge: ch };
  }

  /** Offene Forderung, die an diesen Charakter gerichtet ist. */
  incoming(charId, now = Date.now()) {
    for (const c of this.challenges.values()) {
      if (c.target === charId && c.expiresAt > now) return c;
    }
    return null;
  }

  outgoing(charId, now = Date.now()) {
    for (const c of this.challenges.values()) {
      if (c.challenger === charId && c.expiresAt > now) return c;
    }
    return null;
  }

  accept(charId, now = Date.now()) {
    const ch = this.incoming(charId, now);
    if (!ch) return { ok: false, reason: 'none' };
    this.challenges.delete(ch.id);
    const duel = {
      id: 'duel-' + (this.seq++),
      a: ch.challenger,
      b: ch.target,
      aName: ch.challengerName,
      bName: ch.targetName,
      startedAt: now,
      state: 'countdown',          // countdown → active → done
      startsAt: now + DUEL_RULES.countdownMs,
      endsAt: null,
      winner: null
    };
    this.duels.set(duel.id, duel);
    this.byChar.set(duel.a, duel.id);
    this.byChar.set(duel.b, duel.id);
    return { ok: true, duel, against: ch.challengerName };
  }

  decline(charId, now = Date.now()) {
    const ch = this.incoming(charId, now);
    if (!ch) return { ok: false, reason: 'none' };
    this.challenges.delete(ch.id);
    return { ok: true, challenge: ch, against: ch.challengerName };
  }

  /** Ein Duellant ist gestorben: der andere gewinnt. */
  onDeath(charId, now = Date.now()) {
    const duel = this.duelOf(charId);
    if (!duel || duel.state === 'done') return null;
    const winner = duel.a === charId ? duel.b : duel.a;
    return this.finish(duel, winner, now);
  }

  /** Ein Duellant hat die Zone verlassen oder sich abgemeldet. */
  onLeave(charId, now = Date.now()) {
    const duel = this.duelOf(charId);
    if (!duel || duel.state === 'done') return null;
    const winner = duel.a === charId ? duel.b : duel.a;
    return this.finish(duel, winner, now, 'left');
  }

  finish(duel, winnerId, now = Date.now(), reason = 'kill') {
    duel.state = 'done';
    duel.endedAt = now;
    duel.winner = winnerId;
    duel.reason = reason;
    this.byChar.delete(duel.a);
    this.byChar.delete(duel.b);
    // Der Verlierer ist der andere — bei „left" ist es der, der ging.
    const loser = winnerId === duel.a ? duel.b : duel.a;
    return {
      duel,
      winner: winnerId,
      winnerName: winnerId === duel.a ? duel.aName : duel.bName,
      loser,
      loserName: loser === duel.a ? duel.aName : duel.bName,
      reason
    };
  }

  /**
   * Spieltakt. Gibt Ereignisse zurück, damit der Aufrufer sie verschicken kann:
   *   { type: 'started', duel }  { type: 'expired', challenge }
   *   { type: 'timeout', duel }  (nach `maxMs` ohne Entscheid)
   */
  tick(now = Date.now(), maxMs = 15 * 60 * 1000) {
    const events = [];
    for (const [id, du] of this.duels) {
      if (du.state === 'countdown' && now >= du.startsAt) {
        du.state = 'active';
        du.endsAt = now + maxMs;
        events.push({ type: 'started', duel: du });
      } else if (du.state === 'active' && du.endsAt && now >= du.endsAt) {
        // Zeit abgelaufen: niemand stirbt, das Duell endet unentschieden.
        du.state = 'done';
        du.endedAt = now;
        du.winner = null;
        du.reason = 'timeout';
        this.byChar.delete(du.a);
        this.byChar.delete(du.b);
        events.push({ type: 'timeout', duel: du });
      }
    }
    for (const [id, ch] of this.challenges) {
      if (now >= ch.expiresAt) {
        this.challenges.delete(id);
        events.push({ type: 'expired', challenge: ch });
      }
    }
    // Aufräumen alter Duelle (Anzeige braucht nur die letzten Minuten).
    for (const [id, du] of this.duels) {
      if (du.state === 'done' && now - du.endedAt > 60_000) this.duels.delete(id);
    }
    return events;
  }

  /**
   * Darf A auf B schlagen? Nur im laufenden Duell, nur gegeneinander und nur
   * in Reichweite. Alles andere geht über den normalen Kampf.
   */
  damageScaleFor(aCharId, bCharId) {
    const duel = this.duelOf(aCharId);
    if (!duel || duel.state !== 'active') return null;
    if (duel.a !== bCharId && duel.b !== bCharId) return null;
    return DUEL_RULES.damageScale;
  }

  viewFor(charId, now = Date.now()) {
    const duel = this.duelOf(charId);
    const incoming = this.incoming(charId, now);
    const outgoing = this.outgoing(charId, now);
    return {
      duel: duel ? {
        id: duel.id, state: duel.state, against: duel.a === charId ? duel.bName : duel.aName,
        inSeconds: duel.state === 'countdown' ? Math.max(0, Math.ceil((duel.startsAt - now) / 1000)) : 0,
        endsIn: duel.endsAt ? Math.max(0, Math.ceil((duel.endsAt - now) / 1000)) : 0
      } : null,
      incoming: incoming ? { from: incoming.challengerName, expiresIn: Math.max(0, Math.ceil((incoming.expiresAt - now) / 1000)) } : null,
      outgoing: outgoing ? { to: outgoing.targetName, expiresIn: Math.max(0, Math.ceil((outgoing.expiresAt - now) / 1000)) } : null
    };
  }
}
