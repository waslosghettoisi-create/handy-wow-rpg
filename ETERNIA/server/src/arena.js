/**
 * ETERNIA – Arena und PvP-Wertung.
 *
 * Zwei Formate:
 *  1v1 (Duell)   – zwei Spieler, feste Rundenzeit
 *  3v3 (Arena)   – zwei Teams à drei Spieler
 *
 * Bewertet wird mit einer Elo-Variante (K-Faktor sinkt mit der Erfahrung).
 * Der Server entscheidet über Sieg/Niederlage und rechnet die Wertung —
 * niemals der Client. Ein Match endet durch:
 *   - Tod aller Gegner
 *   - Zeitablauf (dann gewinnt das Team mit mehr Restleben in Prozent)
 *   - Aufgabe (forfeit)
 *
 * Wertung:
 *   startRating 1200, K = 32 (unter 30 Matches), danach 24, ab 100 Matches 16.
 *   Niederlage unter 1000 → Saison-Schutz: kein Abrutschen unter 800.
 *
 * Saison: 8 Wochen ab Epoche, Belohnung nach Rang am Saisonende
 * (wird vom Server beim ersten Login in der neuen Saison ausgezahlt).
 */

import { randomUUID } from 'node:crypto';

/* =========================================================
   REGELN
   ========================================================= */

export const ARENA_RULES = {
  startRating: 1200,
  minRating: 800,             // Saison-Schutz
  maxRating: 3500,
  kFactorNew: 32,             // < 30 Matches
  kFactorMid: 24,             // 30–99 Matches
  kFactorVeteran: 16,         // ≥ 100 Matches
  newThreshold: 30,
  veteranThreshold: 100,
  seasonLengthWeeks: 8,
  queueTimeoutSeconds: 120,
  matchDurationSeconds: 180,
  preparationSeconds: 10,
  maxTeamSize: 3,
  formats: {
    duel: { id: 'duel', name: 'Duell 1v1', size: 1, icon: '⚔️', minLevel: 10 },
    arena3: { id: 'arena3', name: 'Arena 3v3', size: 3, icon: '🛡️', minLevel: 20 }
  }
};

export const ARENA_FORMATS = Object.keys(ARENA_RULES.formats);

/* =========================================================
   RÄNGE
   ========================================================= */

export const ARENA_TIERS = [
  { id: 'holz', name: 'Holz', min: 0, max: 999, icon: '🪵', color: '#a16207' },
  { id: 'bronze', name: 'Bronze', min: 1000, max: 1399, icon: '🥉', color: '#b45309' },
  { id: 'silber', name: 'Silber', min: 1400, max: 1799, icon: '🥈', color: '#94a3b8' },
  { id: 'gold', name: 'Gold', min: 1800, max: 2199, icon: '🥇', color: '#eab308' },
  { id: 'platin', name: 'Platin', min: 2200, max: 2599, icon: '💠', color: '#22d3ee' },
  { id: 'diamant', name: 'Diamant', min: 2600, max: 2999, icon: '💎', color: '#60a5fa' },
  { id: 'legende', name: 'Legende', min: 3000, max: 99999, icon: '🌟', color: '#a855f7' }
];

export function tierForRating(rating) {
  for (let i = ARENA_TIERS.length - 1; i >= 0; i--) {
    if (rating >= ARENA_TIERS[i].min) return ARENA_TIERS[i];
  }
  return ARENA_TIERS[0];
}

/** Saison-Index (8 Wochen ab 1970, UTC). */
export function seasonIndex(now = Date.now()) {
  return Math.floor(now / (ARENA_RULES.seasonLengthWeeks * 7 * 86400000));
}

export function seasonEndsIn(now = Date.now()) {
  const next = (seasonIndex(now) + 1) * ARENA_RULES.seasonLengthWeeks * 7 * 86400000;
  return Math.max(0, Math.ceil((next - now) / 1000));
}

/* =========================================================
   ELO
   ========================================================= */

export function kFactor(matches) {
  if (matches < ARENA_RULES.newThreshold) return ARENA_RULES.kFactorNew;
  if (matches < ARENA_RULES.veteranThreshold) return ARENA_RULES.kFactorMid;
  return ARENA_RULES.kFactorVeteran;
}

export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

/**
 * Neue Wertung nach einem Match.
 * @returns {number} neue Wertung (gerundet, innerhalb der Grenzen)
 */
export function applyResult(rating, matches, won, opponentRating) {
  const expected = expectedScore(rating, opponentRating);
  const score = won ? 1 : 0;
  const next = rating + kFactor(matches) * (score - expected);
  return Math.max(ARENA_RULES.minRating, Math.min(ARENA_RULES.maxRating, Math.round(next)));
}

/**
 * Team-Wertung: das Team mit der höheren Durchschnittswertung ist Favorit.
 * Es wird pro Spieler gegen den Teamdurchschnitt des Gegners gerechnet,
 * damit ein starker Spieler in einem schwachen Team nicht überproportional verliert.
 */
export function teamRatings(players) {
  const avg = players.length ? players.reduce((n, p) => n + (p.rating || ARENA_RULES.startRating), 0) / players.length : ARENA_RULES.startRating;
  return { average: Math.round(avg), players: players.map(p => p.rating || ARENA_RULES.startRating) };
}

/* =========================================================
   QUEUE
   ========================================================= */

/**
 * Warteschlange für Arena-Matches.
 * Ein Eintrag ist ein Team aus 1 oder 3 Spielern; Solo-Anmeldungen werden
 * mit anderen Solospielern desselben Formats zusammengelegt.
 */
export class ArenaQueue {
  constructor({ log = () => {} } = {}) {
    this.log = log;
    this.entries = [];      // { id, format, players:[{charId,name,rating,level}], enqueuedAt }
  }

  enqueue({ format, players }) {
    const def = ARENA_RULES.formats[format];
    if (!def) return { ok: false, reason: 'unknown_format' };
    if (players.length !== def.size) {
      return { ok: false, reason: 'wrong_group_size', expected: def.size, got: players.length };
    }
    const tooLow = players.filter(p => (p.level || 1) < def.minLevel);
    if (tooLow.length) return { ok: false, reason: 'level_too_low', required: def.minLevel };
    if (players.some(p => this.inQueue(p.charId))) return { ok: false, reason: 'already_queued' };
    const entry = { id: 'q' + randomUUID().slice(0, 6), format, players, enqueuedAt: Date.now() };
    this.entries.push(entry);
    return { ok: true, entry, position: this.entries.length };
  }

  leave(charId) {
    const before = this.entries.length;
    const entry = this.entries.find(e => e.players.some(p => p.charId === charId));
    if (!entry) return { ok: false, reason: 'not_queued' };
    // Ganze Gruppe verlässt die Warteschlange (Team bleibt zusammen)
    this.entries = this.entries.filter(e => e.id !== entry.id);
    return { ok: true, removed: before - this.entries.length };
  }

  inQueue(charId) {
    return this.entries.some(e => e.players.some(p => p.charId === charId));
  }

  /**
   * Versucht, ein Match zu bilden. Wartende Spieler werden nach Wartezeit
   * priorisiert (Fairness: niemand wartet ewig).
   */
  tryMatch(format, now = Date.now()) {
    const pool = this.entries
      .filter(e => e.format === format)
      .sort((a, b) => a.enqueuedAt - b.enqueuedAt);

    const def = ARENA_RULES.formats[format];
    if (!def) return null;
    if (pool.length < 2) return null;

    // Bester Paar-Kandidat: ähnlichste Wertung, sonst der am längsten wartende
    let best = null;
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const a = teamRatings(pool[i].players).average;
        const b = teamRatings(pool[j].players).average;
        const diff = Math.abs(a - b);
        const waited = Math.max(now - pool[i].enqueuedAt, now - pool[j].enqueuedAt);
        // Wartezeit darf die Wertungsdifferenz aufwiegen (max. 200 Punkte Aufschlag)
        const score = diff - Math.min(400, waited / 1000 * 2);
        if (!best || score < best.score) best = { a: pool[i], b: pool[j], score, diff };
      }
    }
    if (!best) return null;

    this.entries = this.entries.filter(e => e.id !== best.a.id && e.id !== best.b.id);
    return {
      format,
      teamA: best.a.players,
      teamB: best.b.players,
      ratingDiff: best.diff
    };
  }

  size(format) {
    return this.entries.filter(e => e.format === format).reduce((n, e) => n + e.players.length, 0);
  }

  snapshot() {
    return {
      queue: ARENA_FORMATS.map(f => ({
        format: f,
        name: ARENA_RULES.formats[f].name,
        players: this.size(f),
        groups: this.entries.filter(e => e.format === f).length
      }))
    };
  }
}

/* =========================================================
   MATCH
   ========================================================= */

export function createMatch({ format, teamA, teamB, now = Date.now() }) {
  const def = ARENA_RULES.formats[format];
  if (!def) return { ok: false, reason: 'unknown_format' };
  if (teamA.length !== def.size || teamB.length !== def.size) {
    return { ok: false, reason: 'wrong_group_size' };
  }
  return {
    ok: true,
    match: {
      id: 'm' + randomUUID().slice(0, 8),
      format,
      teamA: teamA.map(p => ({ ...p })),
      teamB: teamB.map(p => ({ ...p })),
      state: 'preparation',        // preparation → running → finished
      createdAt: now,
      startedAt: null,
      endedAt: null,
      preparationEndsAt: now + ARENA_RULES.preparationSeconds * 1000,
      durationSeconds: ARENA_RULES.matchDurationSeconds,
      winner: null,                // 'A' | 'B' | 'draw'
      reason: null,                // 'kills' | 'timeout' | 'forfeit'
      health: { A: 1, B: 1 },      // Restleben als Anteil (für Zeitablauf)
      ratingChanges: null
    }
  };
}

/** Match starten (Vorbereitungszeit vorbei). */
export function startMatch(match, now = Date.now()) {
  if (match.state !== 'preparation') return { ok: false, reason: 'wrong_state' };
  match.state = 'running';
  match.startedAt = now;
  match.preparationEndsAt = null;
  return { ok: true };
}

/** Restleben eines Teams als Anteil (0..1). */
export function teamHealthFraction(players) {
  let hp = 0;
  let max = 0;
  for (const p of players) {
    hp += Math.max(0, p.hp || 0);
    max += Math.max(1, p.maxHp || 1);
  }
  return max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
}

/**
 * Match beenden und Wertung berechnen.
 * @param {object} match
 * @param {{winner:'A'|'B'|'draw', reason:string, healthA?:number, healthB?:number}} result
 */
export function finishMatch(match, result) {
  if (match.state === 'finished') return { ok: false, reason: 'already_finished' };
  match.state = 'finished';
  match.endedAt = Date.now();
  match.winner = result.winner;
  match.reason = result.reason || 'kills';
  if (typeof result.healthA === 'number') match.health.A = result.healthA;
  if (typeof result.healthB === 'number') match.health.B = result.healthB;

  const avgA = teamRatings(match.teamA).average;
  const avgB = teamRatings(match.teamB).average;

  const changes = { A: [], B: [] };
  for (const [key, team, opponent] of [['A', match.teamA, avgB], ['B', match.teamB, avgA]]) {
    const won = match.winner === key;
    for (const p of team) {
      const before = p.rating || ARENA_RULES.startRating;
      const after = match.winner === 'draw'
        ? before
        : applyResult(before, p.matches || 0, won, opponent);
      changes[key].push({
        charId: p.charId, name: p.name,
        before, after, delta: after - before,
        tier: tierForRating(after).id,
        tierName: tierForRating(after).name
      });
    }
  }
  match.ratingChanges = changes;
  return { ok: true, changes };
}

/** Zeitablauf: wer mehr Restleben hat, gewinnt. */
export function timeoutResult(match, healthA, healthB) {
  if (Math.abs(healthA - healthB) < 0.02) return { winner: 'draw', reason: 'timeout', healthA, healthB };
  return { winner: healthA > healthB ? 'A' : 'B', reason: 'timeout', healthA, healthB };
}

/* =========================================================
   SAISON-BELOHNUNG
   ========================================================= */

export const SEASON_REWARDS = [
  { tier: 'legende', gold: 6000, xp: 30000, title: 'Arenalegende', mount: true },
  { tier: 'diamant', gold: 4000, xp: 20000, title: 'Arenachampion', mount: true },
  { tier: 'platin', gold: 2600, xp: 13000, title: 'Arenastürmer', mount: false },
  { tier: 'gold', gold: 1600, xp: 8000, title: 'Arenakämpfer', mount: false },
  { tier: 'silber', gold: 900, xp: 4500, title: 'Arenaschüler', mount: false },
  { tier: 'bronze', gold: 400, xp: 2000, title: null, mount: false },
  { tier: 'holz', gold: 150, xp: 800, title: null, mount: false }
];

export function seasonRewardFor(rating) {
  const tier = tierForRating(rating);
  const found = SEASON_REWARDS.find(r => r.tier === tier.id);
  return { tier: tier.id, tierName: tier.name, ...(found || SEASON_REWARDS[SEASON_REWARDS.length - 1]) };
}

/* =========================================================
   ANSICHT
   ========================================================= */

export function arenaView(player, { leaderboard = [], queue = null, match = null } = {}) {
  const rating = player.arenaRating || ARENA_RULES.startRating;
  const wins = player.arenaWins || 0;
  const losses = player.arenaLosses || 0;
  const total = wins + losses;
  const tier = tierForRating(rating);
  const next = ARENA_TIERS.find(t => t.min > rating) || null;

  return {
    rating,
    tier: tier.id,
    tierName: tier.name,
    tierIcon: tier.icon,
    tierColor: tier.color,
    nextTier: next ? { id: next.id, name: next.name, min: next.min, remaining: next.min - rating } : null,
    wins, losses, total,
    winRate: total ? Math.round((wins / total) * 1000) / 10 : 0,
    streak: player.arenaStreak || 0,
    bestRating: player.arenaBest || rating,
    season: seasonIndex(),
    seasonEndsIn: seasonEndsIn(),
    seasonReward: seasonRewardFor(rating),
    leaderboard: leaderboard.slice(0, 20),
    queue,
    match: match ? matchView(match) : null,
    formats: ARENA_FORMATS.map(id => ({
      ...ARENA_RULES.formats[id],
      queued: queue ? (queue.queue.find(q => q.format === id)?.players || 0) : 0
    }))
  };
}

export function matchView(match) {
  if (!match) return null;
  return {
    id: match.id,
    format: match.format,
    state: match.state,
    teamA: match.teamA.map(p => ({ charId: p.charId, name: p.name, rating: p.rating || ARENA_RULES.startRating })),
    teamB: match.teamB.map(p => ({ charId: p.charId, name: p.name, rating: p.rating || ARENA_RULES.startRating })),
    preparationEndsAt: match.preparationEndsAt,
    startedAt: match.startedAt,
    durationSeconds: match.durationSeconds,
    health: match.health,
    winner: match.winner,
    reason: match.reason,
    ratingChanges: match.ratingChanges
  };
}

/** Bestenliste aus Charakterdaten (absteigend nach Wertung). */
export function leaderboard(entries) {
  return [...entries]
    .filter(e => e.arenaRating || e.arenaWins || e.arenaLosses)
    .sort((a, b) => (b.arenaRating || 0) - (a.arenaRating || 0) || (b.arenaWins || 0) - (a.arenaWins || 0))
    .map((e, i) => ({
      rank: i + 1,
      characterId: e.characterId || e.id,
      name: e.name,
      cls: e.cls,
      level: e.level,
      rating: e.arenaRating || ARENA_RULES.startRating,
      wins: e.arenaWins || 0,
      losses: e.arenaLosses || 0,
      tier: tierForRating(e.arenaRating || ARENA_RULES.startRating).name
    }));
}
