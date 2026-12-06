# ETERNIA — Raids (10 und 20 Spieler)

> Stand: fünfter Entwicklungszyklus.
> Jede Aussage hier ist durch einen Test in diesem Repo belegt oder ausdrücklich als
> *nicht ausgeführt* markiert. Ausführen: `cd ETERNIA && npm test`.

## 1. Warum Raids keine zweite Baustelle sind

Ein Raid benutzt **dieselbe Instanz-Maschine** wie die 5er-Dungeons
(`server/src/dungeons/instances.js`, `bosses.js`, `scaling.js`). Neu sind nur vier Dinge:

| Unterschied | Dungeon | Raid |
|---|---|---|
| Gruppengröße | 1/2/3/5 (frei wählbar beim Erstellen) | **exakt 10 oder 20** |
| Skalierung | progressiv (`1 + (n-1)·0.475`) | nahezu linear (`1 + (n-1)·0.9`) |
| Bosse | genau einer | **Kette** (`bossOrder`), Endboss zuletzt |
| Start | sofort möglich | **Sammelphase** bis die Größe voll ist |

Alles andere — Phasen, Enrage, Wipe-Reset, personal Loot, Duplikatschutz, Persistenz,
Reconnect, Anti-Cheat — ist derselbe Code und dadurch automatisch raid-fähig.

## 2. Inhalte

### Kern des Aufstiegs (`aufstieg`) — 10 Spieler, ab Stufe 50, empfohlen 55
Ein Turm über den Wolken: schwebende Steinplatten, arkane Stille, vier Raumblöcke.

| Boss | Rolle | Muster |
|---|---|---|
| Sera, Wächterin der Schwelle | Zwischenboss | Splitterregen, Kettenblitz, Diener, Enrage |
| Nyx, der Astrale Tyrann | Endboss | Dimensionsriss, Kettenblitz, Splitterregen, Diener, Enrage |

Gegner: Wächter der Schwelle (Nahkampf), Arkanist der Stille (Fernkampf),
Schwellenhüter (Elite), Lichtpriesterin (Heilerin — heilt den Boss).

### Thronsaal der Asche (`thron`) — 20 Spieler, ab Stufe 70, empfohlen 75
Ein Saal aus schwarzem Glas, Asche fällt von oben, fünf Fallenfelder.

| Boss | Rolle | Muster |
|---|---|---|
| Roderic, Erster Ascheritter | Zwischenboss | Flammenwand, Tribunal, Diener, Enrage |
| Königin Vharis, die Aschekönigin | Endboss | Flammenwand, Tribunal, Dienerwelle, Kettenblitz, Enrage |

Gegner: Aschenlegionär, Pyromant (Bomber), Ascheritter (Elite), Ascheheilerin.

### Raid-spezifische Bossmuster (`RAID_PATTERNS`)

| Muster | Wirkung | Zweck |
|---|---|---|
| `shardRain` | Ring um den Boss, wer drinsteht nimmt Schaden | erzwingt Bewegung aus dem Nahkampf |
| `chainLightning` | springt auf nahe beieinanderstehende Spieler (bis 6) | bestraft Stapeln, belohnt Verteilen |
| `riftPull` | zieht alle Spieler zum Boss + Schadensfeld | erzwingt sofortiges Herauslaufen |
| `flameWall` | zwei Feuerlinien, ein sicherer Korridor | Positionierung im Raum |
| `tribunalMark` | markiert drei zufällige Spieler mit schwerem Einzeltreffer | verhindert reines Gruppenheilen |
| `summonWave` | Dienerwelle, skaliert mit lebenden Spielern | bestraft zu langsamen Schaden |

Registriert in `ALL_BOSS_PATTERNS` (`bosses.js`). Neue Bosse brauchen weiterhin
**keinen neuen Code**, nur eine neue Kombination in `raids.js`.

## 3. Gruppenpflicht und Sammelphase

Ein Raid startet **nie** mit halber Besetzung:

1. `dungeon_create` erzeugt die Instanz im Status `waiting` und antwortet mit
   `collecting: true`, `required: [10]` (bzw. `[20]`).
2. `dungeon_automatch` (Raid-Pfad → `DungeonManager.raidMatch`) füllt **dieselbe offene
   Instanz** weiter auf. Rollen werden bevorzugt: erst Tanks, dann Heiler, dann DPS.
3. Erst `dungeon_start` prüft die exakte Größe. Bei 9/10 antwortet der Server mit
   `action_rejected`, `reason: "invalid_group_size"`, `required: [10]`.

Offene Sammlungen sind über `dungeon_raids` abfragbar (`open[]` mit `members`, `required`,
`collecting`).

## 4. Boss-Kette

`bossChainOf(id)` liefert die Kette; `DungeonInstance.bossIndex` zeigt auf den aktiven Boss.

- Letzter Raum eines Blocks geleert → aktueller Boss erscheint.
- Boss besiegt und **nicht** der letzte → Ereignis `dungeon_boss_down`
  (`nextBoss: true`), nächster Raumblock, `bossIndex++`. Die Instanz bleibt `active`.
- Letzter Boss besiegt → `dungeon_boss_down` (`nextBoss: false`) und `dungeon_cleared`.
- Ein **Wipe** setzt nur den aktuellen Boss zurück (`resetEncounter`). Bereits besiegte
  Bosse bleiben besiegt — `bossIndex` fällt nicht zurück (getestet).

Persistiert werden `boss_index` und `bosses_json`; nach einem Serverneustart läuft der
Raid beim richtigen Boss weiter (getestet).

## 5. Beute und Belohnung

- **Zwischenboss**: 1 Item (`normal`), 2 Items ab `schwer`.
- **Endboss**: 2–3 Items, Rarität `legendary` ab Albtraum, plus Pool-Spitze (mythisch).
- Jeder Spieler würfelt **unabhängig** (personal loot); `bossOnly`-Items tragen
  `dungeon: 'aufstieg' | 'thron'`.
- Abschlussbelohnung (`completionReward`) pro Spieler, durch `dungeon_rewards`
  (Primärschlüssel `instanceId:charId`) gegen Doppelvergabe gesichert — auch nach Neustart.
- Voller Beutel → Postfach (`grantLootItem` → `toMailbox`). Nichts geht verloren.

## 6. Netzwerk

### Neue Client-Nachricht
| Nachricht | Felder | Antwort |
|---|---|---|
| `dungeon_raids` | – | `dungeon_raids { raids[], open[] }` |

`dungeon_automatch` funktioniert für Raids unverändert, nutzt intern aber die Sammelphase.

### Neue / erweiterte Server-Ereignisse
| Ereignis | Felder | Bedeutung |
|---|---|---|
| `dungeon_raids` | `raids[]`, `open[]` | Raid-Liste + offene Sammlungen |
| `dungeon_boss_down` | `name`, `bossIndex`, `bossCount`, `nextBoss`, `defeated[]` | ein Boss der Kette ist gefallen |
| `dungeon_collect` | `instanceId`, `members`, `required[]`, `complete` | Sammelphase |
| `dungeon_created` (erweitert) | `collecting`, `required[]` | Raid angelegt, Gruppe noch unvollständig |
| `dungeon_list` (erweitert) | `dungeons[]` (5), `raids[]` (2) | strikt getrennt |
| `dungeon_info`/Instanzsicht (erweitert) | `kind`, `minGroupSize`, `bossIndex`, `bossCount`, `defeatedBosses[]` | Raid-Zustand |
| `dungeon_kill` (erweitert) | `bossIndex`, `bossCount` | welcher Boss der Kette fiel |
| `dungeon_boss_spawn` (erweitert) | `kind`, `bossIndex`, `bossCount` | welcher Boss der Kette erscheint |

## 7. Datenbank

`dungeon_instances` bekommt zwei Spalten; bestehende Datenbanken werden beim Start
nicht-destruktiv migriert (`Store.migrate()`):

```sql
ALTER TABLE dungeon_instances ADD COLUMN boss_index  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dungeon_instances ADD COLUMN bosses_json TEXT    NOT NULL DEFAULT '[]';
```

`characters_progress` bleibt unverändert und speichert Raid-Clears je Schwierigkeit.

## 8. Unity

| Datei | Aufgabe |
|---|---|
| `Dungeons/DungeonData.cs` | `DungeonEntry.kind/bossCount/bosses`, `RaidBossInfo`, `RaidListMessage`, `OpenRaidEntry`, `InDungeonBossDown`, `InDungeonCollect`, `DungeonInstanceView.IsCollecting/BossProgressLabel` |
| `Dungeons/DungeonClient.cs` | Zweige `dungeon_raids`, `dungeon_boss_down`, `dungeon_collect`; Events `OnRaidList`, `OnBossDown`, `OnCollect`; `RequestRaids()`, `RequestRaidMatch()` |
| `Dungeons/UI/RaidPanel.cs` | Raid-Auswahl, Detail (Atmosphäre, Voraussetzungen, Boss-Kette), Sammelphase mit Fortschrittsbalken, Matchmaking |
| `Dungeons/UI/RaidRowView.cs` | Zeile mit Gruppengröße, Boss-Anzahl, Stufensperre |

**Smartphone:** vertikale Scroll-Liste, jede Zeile ≥ 96 px, keine Hover-Abhängigkeit,
Fortschritt als Balken + Text (auch ohne Farbe lesbar).

## 9. Tests

```
cd ETERNIA/server && node tests/raid-tests.js     → 28/28
```

Abgedeckt: Inhaltsexistenz · Größenpflicht (9/10 abgelehnt, 10 erlaubt; 20er) ·
Ablehnung überzähliger Spieler · Levelanforderung · Boss-Kette (Zwischenboss → Endboss) ·
Boss-Fortschritt in der Sicht · Phasen + Enrage · Kettenblitz · Dimensionsriss ·
Wipe-Reset (auch beim zweiten Boss) · Raid-Beute (gültig, boss-exklusiv) ·
Abschlussbelohnung idempotent · Sammelphase (6 → 10 in derselben Instanz) ·
Rollenpriorität · offene Sammlungen · Ablehnung von Dungeons im Raid-Pfad ·
Persistenz/Neustart mit Boss-Index · Reconnect · **E2E über echte WebSocket-Clients**
(Raid-Liste getrennt, Erstellung meldet Sammelphase, Start mit 1/10 serverseitig abgelehnt).

Zusätzlich erweitert: `dungeon-tests.js` bleibt bei **56/56** (Dungeons unverändert),
`dungeon-protocol-tests.mjs` jetzt **13/13** (drei Raid-Ereignisse + DTO-Felder + Muster),
`lint-csharp.mjs` 43 Dateien / 162 Typen ohne strukturelle Fehler.

## 10. Bekannte Grenzen

* **Kein ID-Lock**: ein Charakter kann einen Raid mehrfach pro Tag abschließen. Ein
  wöchentliches Lock ist eine eigene Entscheidung (Reset-Zeitpunkt, Zeitzone, Anzeige).
* **Kein Need/Greed**: personal loot ist bewusst gewählt; ein Bedarfsrollensystem ist offen.
* **Raid-Gruppen > 5 Spieler** werden über die Warteliste gebildet, nicht über die
  bestehende 5er-Gruppenfunktion — die Gruppenstruktur im `SocialHub` ist auf 5 begrenzt.
* **Balancing** der Raid-Werte ist aus der Formel hergeleitet, nicht über echte Spielzeit
  getunt (kein Lasttest mit 20 Personen in dieser Umgebung).
* **Keine Kompilierung**: `RaidPanel`/`RaidRowView` sind strukturell geprüft, nicht kompiliert.

## 11. Nächste Schritte

1. 5er-Gruppenstruktur auf Raid-Größen erweitern (ein Raid = eine Gruppe, nicht nur Warteliste).
2. Wöchentlicher ID-Lock mit sichtbarem Reset-Countdown im Client.
3. Raid-Schwierigkeit `mythisch` als fünfter Grad (eigene Mechanik statt nur Zahlen).
4. Echte Lastmessung: 20 Spieler, 4 Adds, 10 Bodenfelder — Tick-Zeit protokollieren.
