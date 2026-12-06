/**
 * ETERNIA – Verträge, Fraktionen und Ruf.
 *
 * Das bestehende Quest-System (`config.js` → `QUESTS`) bleibt unverändert.
 * Hier kommt eine zweite, generative Ebene dazu: **Verträge** werden pro
 * Charakter und Zeitfenster (täglich/wöchentlich) deterministisch erzeugt.
 *
 * Warum generativ statt fest verdrahtet:
 *   - 5er/Gruppen-Inhalte brauchen wiederholbare Aufgaben ohne Redaktionsaufwand.
 *   - Ein Vertrag ist an einen Seed gebunden (charId + Zeitfenster), damit der
 *     Server ihn jederzeit identisch neu berechnen kann — kein Speicherbedarf
 *     für "welche Aufgabe hatte ich gestern", keine Manipulation möglich.
 *   - Belohnungen (Gold, XP, Ruf) vergibt ausschließlich der Server; der Client
 *     sieht nur die Aufgabe und den Fortschritt.
 *
 * Zeitfenster sind UTC-basiert und damit zeitzonenunabhängig.
 */

/* =========================================================
   FRAKTIONEN
   ========================================================= */

export const FACTIONS = {
  waechter: {
    id: 'waechter', name: 'Wächter der Stadt', icon: '🛡️', color: '#60a5fa',
    description: 'Bürgerwehr und Stadtwache. Belohnt Ordnung und Schutz der Schwachen.',
    sells: ['ring', 'amulet'],
    rewards: [
      { rank: 'neutral', discount: 0 },
      { rank: 'freundlich', discount: 0.05 },
      { rank: 'wohlwollend', discount: 0.1 },
      { rank: 'respektiert', discount: 0.15 },
      { rank: 'verehrt', discount: 0.25 }
    ]
  },
  zunft: {
    id: 'zunft', name: 'Handwerkerzunft', icon: '⚒️', color: '#f59e0b',
    description: 'Schmiede, Alchemisten und Lederer. Belohnt Handwerk und Sammeln.',
    sells: ['weapon', 'gloves'],
    rewards: [
      { rank: 'neutral', discount: 0 },
      { rank: 'freundlich', discount: 0.05 },
      { rank: 'wohlwollend', discount: 0.1 },
      { rank: 'respektiert', discount: 0.15 },
      { rank: 'verehrt', discount: 0.25 }
    ]
  },
  kirche: {
    id: 'kirche', name: 'Kirche des Lichts', icon: '✨', color: '#fde68a',
    description: 'Priester und Heiler. Belohnt Heilung und Barmherzigkeit.',
    sells: ['helm', 'chest'],
    rewards: [
      { rank: 'neutral', discount: 0 },
      { rank: 'freundlich', discount: 0.05 },
      { rank: 'wohlwollend', discount: 0.1 },
      { rank: 'respektiert', discount: 0.15 },
      { rank: 'verehrt', discount: 0.25 }
    ]
  },
  schattenbund: {
    id: 'schattenbund', name: 'Schattenbund', icon: '🌑', color: '#a78bfa',
    description: 'Die Diebesgilde. Belohnt Heimlichkeit und schnelle Arbeit.',
    sells: ['boots', 'legs'],
    rewards: [
      { rank: 'neutral', discount: 0 },
      { rank: 'freundlich', discount: 0.05 },
      { rank: 'wohlwollend', discount: 0.1 },
      { rank: 'respektiert', discount: 0.15 },
      { rank: 'verehrt', discount: 0.25 }
    ]
  }
};

export const FACTION_ORDER = Object.keys(FACTIONS);

/** Rufstufen mit Schwellen (aufsteigend). */
export const REPUTATION_TIERS = [
  { id: 'feindlich', name: 'Feindlich', min: -6000, max: -3000, color: '#ef4444' },
  { id: 'unfreundlich', name: 'Unfreundlich', min: -3000, max: 0, color: '#f97316' },
  { id: 'neutral', name: 'Neutral', min: 0, max: 3000, color: '#a3a3a3' },
  { id: 'freundlich', name: 'Freundlich', min: 3000, max: 9000, color: '#84cc16' },
  { id: 'wohlwollend', name: 'Wohlwollend', min: 9000, max: 21000, color: '#22c55e' },
  { id: 'respektiert', name: 'Respektiert', min: 21000, max: 42000, color: '#3b82f6' },
  { id: 'verehrt', name: 'Verehrt', min: 42000, max: 999999, color: '#a855f7' }
];

export function tierOf(rep) {
  for (let i = REPUTATION_TIERS.length - 1; i >= 0; i--) {
    if (rep >= REPUTATION_TIERS[i].min) return REPUTATION_TIERS[i];
  }
  return REPUTATION_TIERS[0];
}

/** Händlerrabatt einer Fraktion nach Rufstufe. */
export function factionDiscount(factionId, rep) {
  const faction = FACTIONS[factionId];
  if (!faction) return 0;
  const tier = tierOf(rep);
  const found = faction.rewards.find(r => r.rank === tier.id);
  return found ? found.discount : 0;
}

/* =========================================================
   ZEITFENSTER
   ========================================================= */

/** Tagesfenster: Index seit Epoche (UTC). */
export function dailyWindow(now = Date.now()) {
  return Math.floor(now / 86400000);
}

/** Wochenfenster: Index seit Epoche, Woche beginnt Montag 00:00 UTC. */
export function weeklyWindow(now = Date.now()) {
  // 1970-01-01 war ein Donnerstag → +3 Tage verschieben, damit Montag der Start ist
  return Math.floor((Math.floor(now / 86400000) + 3) / 7);
}

/** Restliche Sekunden bis zum nächsten Fensterwechsel. */
export function secondsUntilNext(kind, now = Date.now()) {
  if (kind === 'daily') {
    const next = (dailyWindow(now) + 1) * 86400000;
    return Math.max(0, Math.ceil((next - now) / 1000));
  }
  const next = (weeklyWindow(now) + 1) * 7 * 86400000 - 3 * 86400000;
  return Math.max(0, Math.ceil((next - now) / 1000));
}

/* =========================================================
   DETERMINISTISCHER ZUFALL
   Damit derselbe Charakter im selben Zeitfenster immer dieselben
   Verträge sieht — ohne sie speichern zu müssen.
   ========================================================= */

export function seededRandom(seedText) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return () => {
    h ^= h << 13; h >>>= 0;
    h ^= h >> 17;
    h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}

/* =========================================================
   VERTRAGS-VORLAGEN
   ========================================================= */

/**
 * `target` beschreibt, was gezählt wird:
 *   kills       – Gegner töten (optional Typ)
 *   dungeon     – Dungeon abschließen
 *   boss        – Boss besiegen
 *   gather      – Material sammeln (Anzahl)
 *   craft       – Rezept herstellen
 *   heal        – Verbündete heilen (Menge)
 *   gold_spend  – Gold ausgeben
 */
export const CONTRACT_TEMPLATES = [
  /* ---- Täglich ---- */
  {
    id: 'daily_hunt_wolves', kind: 'daily', faction: 'waechter',
    name: 'Wolfsplage', description: 'Erlege {n} Wölfe im Umland.',
    target: { type: 'kills', enemy: 'wolf' }, ranges: [5, 9],
    rewards: { gold: 60, xp: 180, rep: 120 }
  },
  {
    id: 'daily_hunt_skeletons', kind: 'daily', faction: 'kirche',
    name: 'Gebeine zur Ruhe', description: 'Zerstöre {n} Skelette.',
    target: { type: 'kills', enemy: 'skeleton' }, ranges: [6, 10],
    rewards: { gold: 70, xp: 200, rep: 130 }
  },
  {
    id: 'daily_dungeon', kind: 'daily', faction: 'waechter',
    name: 'Säubere die Tiefe', description: 'Schließe einen Dungeon ab.',
    target: { type: 'dungeon', count: 1 }, ranges: [1, 1],
    rewards: { gold: 220, xp: 900, rep: 300 }
  },
  {
    id: 'daily_gather_ore', kind: 'daily', faction: 'zunft',
    name: 'Erz für die Esse', description: 'Sammle {n} Erz.',
    target: { type: 'gather', material: 'ore' }, ranges: [8, 14],
    rewards: { gold: 90, xp: 150, rep: 140 }
  },
  {
    id: 'daily_gather_herb', kind: 'daily', faction: 'zunft',
    name: 'Kräuter für den Kessel', description: 'Sammle {n} Kräuter.',
    target: { type: 'gather', material: 'herb' }, ranges: [6, 10],
    rewards: { gold: 80, xp: 140, rep: 130 }
  },
  {
    id: 'daily_craft', kind: 'daily', faction: 'zunft',
    name: 'Arbeit der Hände', description: 'Stelle {n} Gegenstände her.',
    target: { type: 'craft' }, ranges: [2, 4],
    rewards: { gold: 110, xp: 200, rep: 160 }
  },
  {
    id: 'daily_heal', kind: 'daily', faction: 'kirche',
    name: 'Barmherzigkeit', description: 'Heile Verbündete um insgesamt {n} Leben.',
    target: { type: 'heal' }, ranges: [300, 800],
    rewards: { gold: 70, xp: 160, rep: 150 }
  },
  {
    id: 'daily_spend', kind: 'daily', faction: 'schattenbund',
    name: 'Schwarze Kasse', description: 'Gib {n} Gold aus.',
    target: { type: 'gold_spend' }, ranges: [100, 300],
    rewards: { gold: 150, xp: 120, rep: 120 }
  },

  /* ---- Wöchentlich ---- */
  {
    id: 'weekly_boss', kind: 'weekly', faction: 'waechter',
    name: 'Die Krone der Tiefe', description: 'Besiege {n} Dungeon-Endbosse.',
    target: { type: 'boss' }, ranges: [2, 3],
    rewards: { gold: 900, xp: 4000, rep: 900 }
  },
  {
    id: 'weekly_raid', kind: 'weekly', faction: 'schattenbund',
    name: 'Der Turm schweigt', description: 'Schließe {n} Raid ab.',
    target: { type: 'raid' }, ranges: [1, 1],
    rewards: { gold: 1800, xp: 9000, rep: 1500 }
  },
  {
    id: 'weekly_gather', kind: 'weekly', faction: 'zunft',
    name: 'Großauftrag', description: 'Sammle {n} Materialien.',
    target: { type: 'gather' }, ranges: [50, 80],
    rewards: { gold: 700, xp: 2200, rep: 800 }
  },
  {
    id: 'weekly_craft', kind: 'weekly', faction: 'zunft',
    name: 'Meisterwerk', description: 'Stelle {n} Gegenstände her.',
    target: { type: 'craft' }, ranges: [10, 16],
    rewards: { gold: 800, xp: 2600, rep: 850 }
  },
  {
    id: 'weekly_kill', kind: 'weekly', faction: 'waechter',
    name: 'Feldzug', description: 'Erlege {n} Gegner.',
    target: { type: 'kills' }, ranges: [80, 120],
    rewards: { gold: 750, xp: 3000, rep: 700 }
  }
];

/* =========================================================
   VERTRAGS-ERZEUGUNG
   ========================================================= */

function pickCount(rng, range) {
  const [lo, hi] = range;
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/**
 * Erzeugt die Verträge eines Charakters für ein Zeitfenster.
 * Rein funktional: gleicher Seed → gleiches Ergebnis.
 *
 * @param {object} opts
 * @param {string} opts.charId
 * @param {number} opts.level
 * @param {number} opts.now
 */
export function generateContracts({ charId, level = 1, now = Date.now() }) {
  const day = dailyWindow(now);
  const week = weeklyWindow(now);

  const dailyRng = seededRandom(`${charId}:daily:${day}`);
  const weeklyRng = seededRandom(`${charId}:weekly:${week}`);

  // Ab Stufe 5 gibt es Verträge (vorher ist die Einführung noch nicht durch)
  const unlocked = level >= 5;

  const dailyPool = CONTRACT_TEMPLATES.filter(t => t.kind === 'daily');
  const weeklyPool = CONTRACT_TEMPLATES.filter(t => t.kind === 'weekly');

  const pickFrom = (pool, rng, count, offset = 0) => {
    const shuffled = [...pool].sort(() => rng() - 0.5);
    // sort() mit Zufall ist nicht stabil-deterministisch genug für gleiche Seeds,
    // daher zusätzlich nach einem Zufallsschlüssel sortieren.
    const withKeys = pool.map(t => ({ t, k: rng() }));
    withKeys.sort((a, b) => a.k - b.k);
    return withKeys.slice(offset, offset + count).map(({ t }) => t);
  };

  const dailyPicks = pickFrom(dailyPool, dailyRng, 3);
  const weeklyPicks = pickFrom(weeklyPool, weeklyRng, 2);

  const build = (template, rng, windowKind) => {
    const count = template.target.count && template.target.type !== 'kills'
      ? template.target.count
      : pickCount(rng, template.ranges);
    const id = `${windowKind}:${template.id}:${windowKind === 'daily' ? day : week}`;
    return {
      id,
      templateId: template.id,
      kind: windowKind,
      faction: template.faction,
      name: template.name,
      description: template.description.replace('{n}', count),
      target: { ...template.target, count },
      rewards: { ...template.rewards },
      progress: 0,
      completed: false,
      claimed: false,
      window: windowKind === 'daily' ? day : week,
      expiresIn: secondsUntilNext(windowKind, now)
    };
  };

  return {
    unlocked,
    level,
    window: { day, week },
    daily: unlocked ? dailyPicks.map(t => build(t, dailyRng, 'daily')) : [],
    weekly: unlocked ? weeklyPicks.map(t => build(t, weeklyRng, 'weekly')) : []
  };
}

/* =========================================================
   FORTSCHRITT
   ========================================================= */

/**
 * Prüft, ob ein Ereignis zu einem Vertragsziel passt, und liefert den Zuwachs.
 * Wird von ZoneServer bei Kill, Sammeln, Handwerk, Heilung und Abschluss gerufen.
 */
export function contractIncrement(contract, event) {
  const t = contract.target || {};
  if (t.type !== event.type) return 0;

  switch (t.type) {
    case 'kills':
      if (t.enemy && event.enemy !== t.enemy) return 0;
      return event.count ?? 1;
    case 'dungeon':
      return event.raid ? 0 : (event.count ?? 1);       // Dungeons zählen nicht als Raid
    case 'raid':
      // Raid-Verträge zählen nur Raid-Abschlüsse (eigener Ereignistyp)
      return event.count ?? 1;
    case 'boss':
      return event.boss ? (event.count ?? 1) : 0;
    case 'gather':
      if (t.material && !String(event.defId || '').startsWith(t.material)) return 0;
      return event.count ?? 1;
    case 'craft':
      return event.count ?? 1;
    case 'heal':
      return event.amount ?? 0;
    case 'gold_spend':
      return event.amount ?? 0;
    default:
      return 0;
  }
}

/**
 * Fortschritt anwenden. Gibt zurück, ob der Vertrag jetzt abgeschlossen ist
 * und welche Belohnung fällig wäre (Vergabe macht der Server).
 */
export function applyProgress(contract, event) {
  if (contract.completed) return { changed: false, completed: false };
  const inc = contractIncrement(contract, event);
  if (!inc) return { changed: false, completed: false };
  const before = contract.progress;
  contract.progress = Math.min(contract.target.count, contract.progress + inc);
  const completed = !contract.completed && contract.progress >= contract.target.count;
  if (completed) contract.completed = true;
  return { changed: contract.progress !== before, completed, gained: contract.progress - before };
}

/* =========================================================
   ANSICHT
   ========================================================= */

export function contractsView(state, playerReputation = {}) {
  const listOf = (arr) => arr.map(c => ({
    id: c.id,
    kind: c.kind,
    faction: c.faction,
    factionName: FACTIONS[c.faction]?.name || c.faction,
    factionIcon: FACTIONS[c.faction]?.icon || '❓',
    name: c.name,
    description: c.description,
    targetType: c.target.type,
    count: c.target.count,
    progress: c.progress,
    completed: c.completed,
    claimed: c.claimed,
    rewards: c.rewards,
    expiresIn: c.expiresIn
  }));

  return {
    unlocked: state.unlocked,
    daily: listOf(state.daily),
    weekly: listOf(state.weekly),
    reputation: FACTION_ORDER.map(id => {
      const rep = playerReputation[id] || 0;
      const tier = tierOf(rep);
      return {
        id,
        name: FACTIONS[id].name,
        icon: FACTIONS[id].icon,
        color: FACTIONS[id].color,
        value: rep,
        tier: tier.id,
        tierName: tier.name,
        tierColor: tier.color,
        next: nextTierProgress(rep),
        discount: factionDiscount(id, rep)
      };
    })
  };
}

/** Fortschritt zur nächsten Rufstufe (0..1) plus Restpunkte. */
export function nextTierProgress(rep) {
  for (const tier of REPUTATION_TIERS) {
    if (rep < tier.max) {
      const span = tier.max - tier.min;
      const done = Math.max(0, rep - tier.min);
      return {
        tier: tier.id,
        tierName: tier.name,
        current: done,
        needed: span,
        remaining: Math.max(0, tier.max - rep),
        fraction: span > 0 ? Math.min(1, done / span) : 0
      };
    }
  }
  return { tier: 'verehrt', tierName: 'Verehrt', current: 1, needed: 1, remaining: 0, fraction: 1 };
}

/** Ruf hinzufügen und Stufenwechsel melden. */
export function addReputation(reputation, factionId, amount) {
  if (!FACTIONS[factionId]) return { ok: false, reason: 'unknown_faction' };
  const before = reputation[factionId] || 0;
  const after = Math.max(-6000, before + Math.round(amount));
  reputation[factionId] = after;
  const beforeTier = tierOf(before);
  const afterTier = tierOf(after);
  return {
    ok: true, before, after,
    tierChanged: beforeTier.id !== afterTier.id,
    tier: afterTier.id, tierName: afterTier.name
  };
}

export { FACTIONS as FACTION_DEFS };
