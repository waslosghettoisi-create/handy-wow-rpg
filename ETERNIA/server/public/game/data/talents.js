/**
 * ETERNIA · game/data/talents.js
 *
 * Talentbäume für die Talent-UI. Die Struktur (Spezialisierungen, Talente,
 * Ränge, Beschreibungen) ist automatisch aus `server/src/talents.js` erzeugt
 * und damit deckungsgleich mit der Serverlogik:
 *
 *   Punkte:   ein Punkt alle 2 Stufen ab Stufe 1 (Stufe 100 → 50 Punkte)
 *   Specs:    ab Stufe 10 wählbar, je 3 Spezialisierungen pro Klasse
 *   Bäume:    6 Talente je Spec, Tier 1–3, Tier N braucht 3 Punkte in Tier N-1
 *   Umskillen: 50 Gold Grundkosten, 300 s Abklingzeit
 *
 * Der Client rechnet NICHT mit diesen Werten — er zeigt sie nur an und
 * schickt „lerne Talent X" an den Server, der Punkte und Ränge prüft.
 */

export const TALENT_RULES = {
  pointsPerLevels: 2,
  specLevel: 10,
  specUnlockTier: 1,
  pointsRequiredPerTier: 3,
  respecCostBase: 50,
  respecCooldownSeconds: 300
};

/** Talentpunkte, die auf einer Stufe verdient wurden (1:1 Server). */
export function talentPointsFor(level) {
  return Math.floor(Math.max(0, level - 1) / TALENT_RULES.pointsPerLevels) + 1;
}

export const TALENT_TREES = {
  /* ================= WARRIOR ================= */
  warrior: {
    classId: 'warrior',
    className: 'Krieger',
    specs: [
      {
        id: 'war_krieger',
        name: 'Kriegsführung',
        icon: '⚔️',
        talents: [
          { id: 'wr_1a', name: "Waffenschärfe", tier: 1, maxRank: 5, icon: '🗡️', description: "+3 % Schaden pro Rang." },
          { id: 'wr_1b', name: "Zäher Wille", tier: 1, maxRank: 5, icon: '🛡️', description: "+4 % maximales Leben pro Rang." },
          { id: 'wr_2a', name: "Blutrausch", tier: 2, maxRank: 3, icon: '🩸', description: "Wirbelwind verursacht +12 % Schaden pro Rang." },
          { id: 'wr_2b', name: "Klingenwirbel", tier: 2, maxRank: 2, icon: '🌀', description: "+8 % Kritchance pro Rang." },
          { id: 'wr_3a', name: "Hinrichtung", tier: 3, maxRank: 1, icon: '💀', description: "Aktive Fähigkeit: Einzelziel mit 320 % Waffenschaden." },
          { id: 'wr_3b', name: "Kriegsrausch", tier: 3, maxRank: 3, icon: '🔥', description: "+5 % Angriffstempo pro Rang (wirkt auf Cooldowns)." }
        ]
      },
      {
        id: 'war_schutz',
        name: 'Schutz',
        icon: '🛡️',
        talents: [
          { id: 'ws_1a', name: "Schildhaltung", tier: 1, maxRank: 5, icon: '🪖', description: "+6 % Rüstung pro Rang." },
          { id: 'ws_1b', name: "Standhaft", tier: 1, maxRank: 5, icon: '⛰️', description: "+5 % maximales Leben pro Rang." },
          { id: 'ws_2a', name: "Schildstoß-Meisterschaft", tier: 2, maxRank: 3, icon: '💥', description: "Schildstoß betäubt 0,15 s länger pro Rang." },
          { id: 'ws_2b', name: "Gegenwehr", tier: 2, maxRank: 2, icon: '↩️', description: "Erlittener Schaden −6 % pro Rang." },
          { id: 'ws_3a', name: "Schildwall", tier: 3, maxRank: 1, icon: '🧱', description: "Aktive Fähigkeit: 8 s −40 % Schaden, heilt 15 % Leben." },
          { id: 'ws_3b', name: "Kriegsschrei-Meisterschaft", tier: 3, maxRank: 2, icon: '📣', description: "Kriegsschrei schwächt Gegner zusätzlich (−10 % Schaden)." }
        ]
      },
      {
        id: 'war_berserker',
        name: 'Berserker',
        icon: '🔥',
        talents: [
          { id: 'wb_1a', name: "Raserei", tier: 1, maxRank: 5, icon: '⚡', description: "+4 % Angriffstempo pro Rang." },
          { id: 'wb_1b', name: "Wut", tier: 1, maxRank: 5, icon: '😤', description: "+3 % Schaden pro Rang, −2 % Rüstung pro Rang." },
          { id: 'wb_2a', name: "Todeswunsch", tier: 2, maxRank: 3, icon: '☠️', description: "Unter 35 % Leben: +10 % Schaden pro Rang." },
          { id: 'wb_2b', name: "Blutdurst", tier: 2, maxRank: 2, icon: '🩸', description: "Kritische Treffer heilen 2 % Leben pro Rang." },
          { id: 'wb_3a', name: "Berserkerwut", tier: 3, maxRank: 1, icon: '💢', description: "Aktive Fähigkeit: 10 s +35 % Schaden, −25 % Rüstung." },
          { id: 'wb_3b', name: "Endloser Zorn", tier: 3, maxRank: 3, icon: '♾️', description: "Wirbelwind kostet 10 % weniger Mana pro Rang." }
        ]
      }
    ]
  },
  /* ================= PALADIN ================= */
  paladin: {
    classId: 'paladin',
    className: 'Paladin',
    specs: [
      {
        id: 'pal_heilig',
        name: 'Heiligkeit',
        icon: '✨',
        talents: [
          { id: 'ph_1a', name: "Segen des Lichts", tier: 1, maxRank: 5, icon: '🌟', description: "+5 % Heilung pro Rang." },
          { id: 'ph_1b', name: "Glaubensstärke", tier: 1, maxRank: 5, icon: '📖', description: "+3 % maximales Mana pro Rang." },
          { id: 'ph_2a', name: "Heiliger Boden", tier: 2, maxRank: 3, icon: '🕯️', description: "Weihe heilt +15 % mehr pro Rang." },
          { id: 'ph_2b', name: "Gnade", tier: 2, maxRank: 2, icon: '🕊️', description: "Handauflegen heilt +20 % mehr pro Rang." },
          { id: 'ph_3a', name: "Wiedergeburt", tier: 3, maxRank: 1, icon: '⚰️', description: "Aktive Fähigkeit: belebt einen gefallenen Verbündeten mit 50 % Leben." },
          { id: 'ph_3b', name: "Lichtschild", tier: 3, maxRank: 3, icon: '🔆', description: "+6 % Rüstung pro Rang." }
        ]
      },
      {
        id: 'pal_schutz',
        name: 'Schutz',
        icon: '🛡️',
        talents: [
          { id: 'ps_1a', name: "Schild des Glaubens", tier: 1, maxRank: 5, icon: '🛡️', description: "+7 % Rüstung pro Rang." },
          { id: 'ps_1b', name: "Standhaftigkeit", tier: 1, maxRank: 5, icon: '🗿', description: "+5 % maximales Leben pro Rang." },
          { id: 'ps_2a', name: "Vergeltung", tier: 2, maxRank: 3, icon: '⚡', description: "Angreifer erleiden 8 % des Schadens zurück (pro Rang)." },
          { id: 'ps_2b', name: "Heiliger Schild", tier: 2, maxRank: 2, icon: '💫', description: "Heiliger Stoß heilt zusätzlich 4 % Leben pro Rang." },
          { id: 'ps_3a', name: "Göttlicher Schild", tier: 3, maxRank: 1, icon: '🌟', description: "Aktive Fähigkeit: 6 s Immunität gegen Kontrolleffekte, +25 % Rüstung." },
          { id: 'ps_3b', name: "Aura der Beharrlichkeit", tier: 3, maxRank: 3, icon: '🌀', description: "Gruppenheilung +8 % pro Rang." }
        ]
      },
      {
        id: 'pal_vergelter',
        name: 'Vergelter',
        icon: '⚔️',
        talents: [
          { id: 'pv_1a', name: "Gerechter Zorn", tier: 1, maxRank: 5, icon: '😠', description: "+3 % Schaden pro Rang." },
          { id: 'pv_1b', name: "Urteilskraft", tier: 1, maxRank: 5, icon: '⚖️', description: "+4 % Kritchance pro Rang." },
          { id: 'pv_2a', name: "Heiliger Zorn", tier: 2, maxRank: 3, icon: '🔥', description: "Heiliger Stoß verursacht +15 % Schaden pro Rang." },
          { id: 'pv_2b', name: "Zelot", tier: 2, maxRank: 2, icon: '🕯️', description: "+3 % Angriffstempo pro Rang." },
          { id: 'pv_3a', name: "Göttliches Urteil", tier: 3, maxRank: 1, icon: '⚖️', description: "Aktive Fähigkeit: Flächenschaden 220 % auf 6 m." },
          { id: 'pv_3b', name: "Lichtbrand", tier: 3, maxRank: 3, icon: '☀️', description: "Heilige Züchtigung verursacht +10 % Schaden pro Rang." }
        ]
      }
    ]
  },
  /* ================= MAGE ================= */
  mage: {
    classId: 'mage',
    className: 'Magier',
    specs: [
      {
        id: 'ma_feuer',
        name: 'Feuer',
        icon: '🔥',
        talents: [
          { id: 'mf_1a', name: "Feuerbeherrschung", tier: 1, maxRank: 5, icon: '🔥', description: "+4 % Schaden pro Rang." },
          { id: 'mf_1b', name: "Pyromanie", tier: 1, maxRank: 5, icon: '🧨', description: "+5 % Kritchance pro Rang." },
          { id: 'mf_2a', name: "Brandstiftung", tier: 2, maxRank: 3, icon: '♨️', description: "Feuerball verursacht +15 % Schaden pro Rang." },
          { id: 'mf_2b', name: "Flammenwut", tier: 2, maxRank: 2, icon: '💥', description: "+4 % Angriffstempo pro Rang." },
          { id: 'mf_3a', name: "Feuersbrunst", tier: 3, maxRank: 1, icon: '🌋', description: "Aktive Fähigkeit: 260 % Schaden auf 5 m." },
          { id: 'mf_3b', name: "Verbrennung", tier: 3, maxRank: 3, icon: '🔥', description: "Feuerball kostet 8 % weniger Mana pro Rang." }
        ]
      },
      {
        id: 'ma_frost',
        name: 'Frost',
        icon: '❄️',
        talents: [
          { id: 'mfr_1a', name: "Frostmacht", tier: 1, maxRank: 5, icon: '❄️', description: "+3 % Schaden pro Rang." },
          { id: 'mfr_1b', name: "Eispanzer", tier: 1, maxRank: 5, icon: '🧊', description: "+6 % Rüstung pro Rang." },
          { id: 'mfr_2a', name: "Eiszeit", tier: 2, maxRank: 3, icon: '🌨️', description: "Frostnova hält 1 s länger pro Rang." },
          { id: 'mfr_2b', name: "Kälteresistenz", tier: 2, maxRank: 2, icon: '🥶', description: "−5 % erlittener Schaden pro Rang." },
          { id: 'mfr_3a', name: "Eisblock", tier: 3, maxRank: 1, icon: '🧱', description: "Aktive Fähigkeit: 5 s unverwundbar (kein Zauber möglich)." },
          { id: 'mfr_3b', name: "Frostblitz", tier: 3, maxRank: 3, icon: '⚡', description: "Feuerball verursacht +8 % Schaden pro Rang." }
        ]
      },
      {
        id: 'ma_arkan',
        name: 'Arkan',
        icon: '🔷',
        talents: [
          { id: 'mk_1a', name: "Arkane Macht", tier: 1, maxRank: 5, icon: '🔷', description: "+3 % Schaden pro Rang." },
          { id: 'mk_1b', name: "Manaschild", tier: 1, maxRank: 5, icon: '+6 % maximales Mana pro Rang.', description: {"mult":{"mp":0.06}} },
          { id: 'mk_2a', name: "Arkaner Fluss", tier: 2, maxRank: 3, icon: '💧', description: "−8 % Manakosten pro Rang." },
          { id: 'mk_2b', name: "Zeitverzerrung", tier: 2, maxRank: 2, icon: '⏳', description: "+6 % Angriffstempo pro Rang." },
          { id: 'mk_3a', name: "Arkane Explosion", tier: 3, maxRank: 1, icon: '💠', description: "Aktive Fähigkeit: 210 % Schaden, +50 % gegen verlangsamte Ziele." },
          { id: 'mk_3b', name: "Konzentration", tier: 3, maxRank: 3, icon: '🧘', description: "+4 % Kritchance pro Rang." }
        ]
      }
    ]
  },
  /* ================= WARLOCK ================= */
  warlock: {
    classId: 'warlock',
    className: 'Hexenmeister',
    specs: [
      {
        id: 'wx_gebote',
        name: 'Gebrechen',
        icon: '☠️',
        talents: [
          { id: 'wg_1a', name: "Verderbnis", tier: 1, maxRank: 5, icon: '☠️', description: "+4 % Schaden pro Rang." },
          { id: 'wg_1b', name: "Fluchkraft", tier: 1, maxRank: 5, icon: '🕯️', description: "+4 % Kritchance pro Rang." },
          { id: 'wg_2a', name: "Seelenbrand", tier: 2, maxRank: 3, icon: '🔥', description: "Schattenblitz verursacht +14 % Schaden pro Rang." },
          { id: 'wg_2b', name: "Schwäche", tier: 2, maxRank: 2, icon: '🪤', description: "Gegner nehmen 4 % mehr Schaden pro Rang." },
          { id: 'wg_3a', name: "Seelenfeuer", tier: 3, maxRank: 1, icon: '💀', description: "Aktive Fähigkeit: 280 % Schaden über 6 s zusätzlich." },
          { id: 'wg_3b', name: "Dämonenwille", tier: 3, maxRank: 3, icon: '👹', description: "+4 % maximales Leben pro Rang." }
        ]
      },
      {
        id: 'wx_daemon',
        name: 'Dämonologie',
        icon: '👹',
        talents: [
          { id: 'wd_1a', name: "Dämonische Kraft", tier: 1, maxRank: 5, icon: '👹', description: "+3 % Schaden pro Rang." },
          { id: 'wd_1b', name: "Opferung", tier: 1, maxRank: 5, icon: '+6 % maximales Leben pro Rang.', description: {"mult":{"hp":0.06}} },
          { id: 'wd_2a', name: "Dienerstärke", tier: 2, maxRank: 3, icon: '🐺', description: "Aderlass heilt +20 % mehr pro Rang." },
          { id: 'wd_2b', name: "Seelenstein", tier: 2, maxRank: 2, icon: '💎', description: "−5 % erlittener Schaden pro Rang." },
          { id: 'wd_3a', name: "Dämonenbeschwörung", tier: 3, maxRank: 1, icon: '🔥', description: "Aktive Fähigkeit: beschwört einen Diener (30 s, kämpft mit)." },
          { id: 'wd_3b', name: "Blutopfer", tier: 3, maxRank: 3, icon: '🩸', description: "Zauber kosten 5 % weniger Mana, kosten 1 % Leben." }
        ]
      },
      {
        id: 'wx_zerstoerung',
        name: 'Zerstörung',
        icon: '💥',
        talents: [
          { id: 'wz_1a', name: "Zerstörung", tier: 1, maxRank: 5, icon: '💥', description: "+5 % Schaden pro Rang." },
          { id: 'wz_1b', name: "Chaos", tier: 1, maxRank: 5, icon: '🌀', description: "+5 % Kritchance pro Rang." },
          { id: 'wz_2a', name: "Feuerregen", tier: 2, maxRank: 3, icon: '☄️', description: "Verderbnis verursacht +12 % Schaden pro Rang." },
          { id: 'wz_2b', name: "Pech", tier: 2, maxRank: 2, icon: '🕯️', description: "+4 % Angriffstempo pro Rang." },
          { id: 'wz_3a', name: "Chaosblitz", tier: 3, maxRank: 1, icon: '🌌', description: "Aktive Fähigkeit: 300 % Schaden auf ein Ziel." },
          { id: 'wz_3b', name: "Brennende Seele", tier: 3, maxRank: 3, icon: '🔥', description: "Aderlass heilt zusätzlich 3 % Leben pro Rang." }
        ]
      }
    ]
  },
  /* ================= PRIEST ================= */
  priest: {
    classId: 'priest',
    className: 'Priester',
    specs: [
      {
        id: 'pr_disziplin',
        name: 'Disziplin',
        icon: '🔮',
        talents: [
          { id: 'pd_1a', name: "Disziplin", tier: 1, maxRank: 5, icon: '🔮', description: "+5 % Heilung pro Rang." },
          { id: 'pd_1b', name: "geistige Klarheit", tier: 1, maxRank: 5, icon: '🧠', description: "−4 % Manakosten aller Fähigkeiten pro Rang." },
          { id: 'pd_2a', name: "Schild des Glaubens", tier: 2, maxRank: 3, icon: '🛡️', description: "Heilung über Zeit heilt +12 % mehr pro Rang." },
          { id: 'pd_2b', name: "Voraussicht", tier: 2, maxRank: 2, icon: '👁️', description: "+4 % Kritchance für Heilung pro Rang (als Kritwert)." },
          { id: 'pd_3a', name: "Machtwort", tier: 3, maxRank: 1, icon: '💫', description: "Aktive Fähigkeit: absorbierender Schild (35 % max. Leben, 10 s)." },
          { id: 'pd_3b', name: "Erleuchtung", tier: 3, maxRank: 3, icon: '✨', description: "+5 % maximales Mana pro Rang." }
        ]
      },
      {
        id: 'pr_heilig',
        name: 'Heilig',
        icon: '☀️',
        talents: [
          { id: 'ph2_1a', name: "Heilige Flamme", tier: 1, maxRank: 5, icon: '🕯️', description: "+6 % Heilung pro Rang." },
          { id: 'ph2_1b', name: "Fromm", tier: 1, maxRank: 5, icon: '🙏', description: "+4 % maximales Leben pro Rang." },
          { id: 'ph2_2a', name: "Wundersame Heilung", tier: 2, maxRank: 3, icon: '💚', description: "Wundheilung heilt +15 % mehr pro Rang." },
          { id: 'ph2_2b', name: "Segen der Erneuerung", tier: 2, maxRank: 2, icon: '🌿', description: "Erneuerung dauert 2 s länger pro Rang." },
          { id: 'ph2_3a', name: "Göttliche Hymne", tier: 3, maxRank: 1, icon: '🎶', description: "Aktive Fähigkeit: Gruppenheilung 30 % max. Leben über 6 s." },
          { id: 'ph2_3b', name: "Segen des Lichts", tier: 3, maxRank: 3, icon: '🌟', description: "+5 % Rüstung pro Rang." }
        ]
      },
      {
        id: 'pr_schatten',
        name: 'Schatten',
        icon: '🌑',
        talents: [
          { id: 'ps2_1a', name: "Schattenmacht", tier: 1, maxRank: 5, icon: '🌑', description: "+3 % Schaden pro Rang." },
          { id: 'ps2_1b', name: "Dunkle Gedanken", tier: 1, maxRank: 5, icon: '🧿', description: "+4 % Kritchance pro Rang." },
          { id: 'ps2_2a', name: "Verderbnis", tier: 2, maxRank: 3, icon: '☠️', description: "Heilige Züchtigung verursacht +12 % Schaden pro Rang." },
          { id: 'ps2_2b', name: "Vampirismus", tier: 2, maxRank: 2, icon: '🩸', description: "Zauber heilen 3 % des Schadens pro Rang." },
          { id: 'ps2_3a', name: "Schattenwort: Tod", tier: 3, maxRank: 1, icon: '💀', description: "Aktive Fähigkeit: 300 % Schaden, heilt 50 % davon." },
          { id: 'ps2_3b', name: "Schattenresistenz", tier: 3, maxRank: 3, icon: '🕸️', description: "−5 % erlittener Schaden pro Rang." }
        ]
      }
    ]
  },
  /* ================= DRUID ================= */
  druid: {
    classId: 'druid',
    className: 'Druide',
    specs: [
      {
        id: 'dr_gleichgewicht',
        name: 'Gleichgewicht',
        icon: '🌙',
        talents: [
          { id: 'dg_1a', name: "Mondlicht", tier: 1, maxRank: 5, icon: '🌙', description: "+4 % Schaden pro Rang." },
          { id: 'dg_1b', name: "Naturverbunden", tier: 1, maxRank: 5, icon: '🍃', description: "+4 % maximales Mana pro Rang." },
          { id: 'dg_2a', name: "Sonnenfeuer", tier: 2, maxRank: 3, icon: '☀️', description: "Mondfeuer verursacht +15 % Schaden pro Rang." },
          { id: 'dg_2b', name: "Sternenregen", tier: 2, maxRank: 2, icon: '✨', description: "+5 % Kritchance pro Rang." },
          { id: 'dg_3a', name: "Sonnensturm", tier: 3, maxRank: 1, icon: '🌪️', description: "Aktive Fähigkeit: Flächenschaden 200 % auf 7 m." },
          { id: 'dg_3b', name: "Arkaner Fluss", tier: 3, maxRank: 3, icon: '💧', description: "−6 % Manakosten pro Rang." }
        ]
      },
      {
        id: 'dr_wildheit',
        name: 'Wildheit',
        icon: '🐺',
        talents: [
          { id: 'dw_1a', name: "Besteialität", tier: 1, maxRank: 5, icon: '🐾', description: "+3 % Schaden pro Rang." },
          { id: 'dw_1b', name: "Fellpanzer", tier: 1, maxRank: 5, icon: '🛡️', description: "+5 % Rüstung pro Rang." },
          { id: 'dw_2a', name: "Klauenhieb", tier: 2, maxRank: 3, icon: '🦴', description: "Mondfeuer verursacht +10 % Schaden und kostet 5 % weniger." },
          { id: 'dw_2b', name: "Raubtierreflexe", tier: 2, maxRank: 2, icon: '⚡', description: "+5 % Angriffstempo pro Rang." },
          { id: 'dw_3a', name: "Berserker", tier: 3, maxRank: 1, icon: '🐻', description: "Aktive Fähigkeit: 10 s +30 % Schaden und +20 % Rüstung." },
          { id: 'dw_3b', name: "Ausdauer", tier: 3, maxRank: 3, icon: '❤️', description: "+4 % maximales Leben pro Rang." }
        ]
      },
      {
        id: 'dr_heilung',
        name: 'Heilung',
        icon: '🌿',
        talents: [
          { id: 'dh_1a', name: "Lebenskraft", tier: 1, maxRank: 5, icon: '🌿', description: "+6 % Heilung pro Rang." },
          { id: 'dh_1b', name: "Blütenpracht", tier: 1, maxRank: 5, icon: '🌸', description: "+4 % maximales Mana pro Rang." },
          { id: 'dh_2a', name: "Verjüngung", tier: 2, maxRank: 3, icon: '☘️', description: "Verjüngung heilt +14 % mehr pro Rang." },
          { id: 'dh_2b', name: "Borkenhaut", tier: 2, maxRank: 2, icon: '🪵', description: "Borkenhaut reduziert 3 % mehr Schaden pro Rang." },
          { id: 'dh_3a', name: "Blühendes Leben", tier: 3, maxRank: 1, icon: '🌳', description: "Aktive Fähigkeit: Gruppenheilung 25 % über 8 s + 15 % sofort." },
          { id: 'dh_3b', name: "Naturwacht", tier: 3, maxRank: 3, icon: '🍂', description: "−5 % erlittener Schaden pro Rang." }
        ]
      }
    ]
  },
  /* ================= ROGUE ================= */
  rogue: {
    classId: 'rogue',
    className: 'Schurke',
    specs: [
      {
        id: 'ro_meucheln',
        name: 'Meucheln',
        icon: '🗡️',
        talents: [
          { id: 'rm_1a', name: "Meucheln", tier: 1, maxRank: 5, icon: '🗡️', description: "+4 % Schaden pro Rang." },
          { id: 'rm_1b', name: "Flinkheit", tier: 1, maxRank: 5, icon: '👟', description: "+5 % Angriffstempo pro Rang." },
          { id: 'rm_2a', name: "Giftklinge", tier: 2, maxRank: 3, icon: '🧪', description: "Giftklinge verursacht +14 % Schaden pro Rang." },
          { id: 'rm_2b', name: "Tödliche Präzision", tier: 2, maxRank: 2, icon: '🎯', description: "+5 % Kritchance pro Rang." },
          { id: 'rm_3a', name: "Meuchelmord", tier: 3, maxRank: 1, icon: '💀', description: "Aktive Fähigkeit: 340 % Schaden, +50 % unter 30 % Ziel-Leben." },
          { id: 'rm_3b', name: "Blutgier", tier: 3, maxRank: 3, icon: '🩸', description: "Kritische Treffer heilen 2 % pro Rang." }
        ]
      },
      {
        id: 'ro_kampf',
        name: 'Kampf',
        icon: '⚔️',
        talents: [
          { id: 'rk_1a', name: "Kampfkunst", tier: 1, maxRank: 5, icon: '⚔️', description: "+3 % Schaden pro Rang." },
          { id: 'rk_1b', name: "Ausdauer", tier: 1, maxRank: 5, icon: '❤️', description: "+5 % maximales Leben pro Rang." },
          { id: 'rk_2a', name: "Wurfmesser", tier: 2, maxRank: 3, icon: '🔪', description: "Wurfmesser verursacht +15 % Schaden pro Rang." },
          { id: 'rk_2b', name: "Parade", tier: 2, maxRank: 2, icon: '🛡️', description: "+6 % Rüstung pro Rang." },
          { id: 'rk_3a', name: "Klingentanz", tier: 3, maxRank: 1, icon: '🌀', description: "Aktive Fähigkeit: 180 % Schaden auf alle Ziele in 5 m." },
          { id: 'rk_3b', name: "Beidhändigkeit", tier: 3, maxRank: 3, icon: '🤹', description: "+5 % Angriffstempo pro Rang." }
        ]
      },
      {
        id: 'ro_schatten',
        name: 'Schatten',
        icon: '🌑',
        talents: [
          { id: 'rs_1a', name: "Schattenkunst", tier: 1, maxRank: 5, icon: '🌑', description: "+4 % Schaden pro Rang." },
          { id: 'rs_1b', name: "Tarnung", tier: 1, maxRank: 5, icon: '👤', description: "−5 % erlittener Schaden pro Rang." },
          { id: 'rs_2a', name: "Hinterhalt", tier: 2, maxRank: 3, icon: '🗡️', description: "Schattenschritt verursacht +18 % Schaden pro Rang." },
          { id: 'rs_2b', name: "Flink", tier: 2, maxRank: 2, icon: '💨', description: "+6 % Angriffstempo pro Rang." },
          { id: 'rs_3a', name: "Schattentanz", tier: 3, maxRank: 1, icon: '🌘', description: "Aktive Fähigkeit: 6 s Unsichtbarkeit, nächster Treffer +150 %." },
          { id: 'rs_3b', name: "Nachtsicht", tier: 3, maxRank: 3, icon: '🌙', description: "+4 % Kritchance pro Rang." }
        ]
      }
    ]
  },
  /* ================= HUNTER ================= */
  hunter: {
    classId: 'hunter',
    className: 'Jäger',
    specs: [
      {
        id: 'hj_treffsicherheit',
        name: 'Treffsicherheit',
        icon: '🎯',
        talents: [
          { id: 'ht_1a', name: "Präzision", tier: 1, maxRank: 5, icon: '🎯', description: "+4 % Schaden pro Rang." },
          { id: 'ht_1b', name: "Ruhige Hand", tier: 1, maxRank: 5, icon: '✋', description: "+5 % Kritchance pro Rang." },
          { id: 'ht_2a', name: "Gezielter Schuss", tier: 2, maxRank: 3, icon: '🏹', description: "Gezielter Schuss verursacht +15 % Schaden pro Rang." },
          { id: 'ht_2b', name: "Weitsicht", tier: 2, maxRank: 2, icon: '🔭', description: "+2 m Reichweite für alle Schüsse pro Rang." },
          { id: 'ht_3a', name: "Todesmarke", tier: 3, maxRank: 1, icon: '💀', description: "Aktive Fähigkeit: markiertes Ziel erleidet 12 s +25 % Schaden." },
          { id: 'ht_3b', name: "Fokussierung", tier: 3, maxRank: 3, icon: '🧘', description: "−6 % Manakosten pro Rang." }
        ]
      },
      {
        id: 'hj_tierherrschaft',
        name: 'Tierherrschaft',
        icon: '🐺',
        talents: [
          { id: 'hh_1a', name: "Tierband", tier: 1, maxRank: 5, icon: '🐺', description: "+4 % Schaden pro Rang." },
          { id: 'hh_1b', name: "Wildnis", tier: 1, maxRank: 5, icon: '🌲', description: "+5 % maximales Leben pro Rang." },
          { id: 'hh_2a', name: "Fallenmeister", tier: 2, maxRank: 3, icon: '🪤', description: "Fallenfalle hält 1 s länger pro Rang." },
          { id: 'hh_2b', name: "Rudelführer", tier: 2, maxRank: 2, icon: '🐾', description: "+5 % Angriffstempo pro Rang." },
          { id: 'hh_3a', name: "Begleiter rufen", tier: 3, maxRank: 1, icon: '🐕', description: "Aktive Fähigkeit: Begleiter kämpft 30 s mit." },
          { id: 'hh_3b', name: "Überlebenskunst", tier: 3, maxRank: 3, icon: '🛡️', description: "−5 % erlittener Schaden pro Rang." }
        ]
      },
      {
        id: 'hj_ueberleben',
        name: 'Überleben',
        icon: '🗡️',
        talents: [
          { id: 'hu_1a', name: "Überlebenstrieb", tier: 1, maxRank: 5, icon: '🗡️', description: "+3 % Schaden pro Rang." },
          { id: 'hu_1b', name: "Zähigkeit", tier: 1, maxRank: 5, icon: '❤️', description: "+4 % maximales Leben pro Rang." },
          { id: 'hu_2a', name: "Giftschuss", tier: 2, maxRank: 3, icon: '🧪', description: "Salve verursacht +12 % Schaden pro Rang." },
          { id: 'hu_2b', name: "Reflexe", tier: 2, maxRank: 2, icon: '⚡', description: "+6 % Angriffstempo pro Rang." },
          { id: 'hu_3a', name: "Explosivfalle", tier: 3, maxRank: 1, icon: '💥', description: "Aktive Fähigkeit: 220 % Schaden auf 5 m + Betäubung 1 s." },
          { id: 'hu_3b', name: "Fallenexperte", tier: 3, maxRank: 3, icon: '🪤', description: "+4 % Kritchance pro Rang." }
        ]
      }
    ]
  }
};
