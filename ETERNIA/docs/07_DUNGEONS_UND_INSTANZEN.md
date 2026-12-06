# ETERNIA · Dungeon-, Instanz- und Raid-System

Vollständige Beschreibung des in diesem Zyklus gebauten Dungeon-Systems:
Architektur, Inhalte, Boss-Mechaniken, Schwierigkeiten, Loot, Gruppen, Client, Tests, Grenzen.

**Grenze vorweg, unverändert:** Der Server-Teil ist ausgeführt und getestet (164 Tests
in diesem Zyklus). Der Unity-Teil ist **nicht kompiliert** — es gibt hier kein Unity 6,
keinen Android-/iOS-Build und keine 3D-Assets. Nichts davon wird behauptet.

---

## 1. Architektur

```
server/src/dungeons/
  definitions.js   Daten: 5 Dungeons, 4 Schwierigkeiten, Gegner, Bosse, Fallen
  scaling.js       reine Funktionen: Schwierigkeit × Gruppengröße → Kampfwerte
  bosses.js        modulare Boss-Muster + BossController (Phasen, Enrage, Casts)
  instances.js     DungeonInstance (Simulation) + DungeonManager (Verwaltung, Lobby)
```

**Grundentscheidung:** Eine Instanz ist *keine* zweite Spielwelt, sondern ein
eigener Simulationsraum **innerhalb** des bestehenden `ZoneServer`. Damit bleiben
Positionen, Kampf, Inventar, Postfach und Persistenz an genau einer Stelle
autoritativ. Ein zweiter Serverprozess pro Instanz wäre für 5-Spieler-Inhalte
reine Verschwendung.

Isolation entsteht über zwei Felder:

| Stelle | Wirkung |
|---|---|
| `enemy.instanceId` | Instanzgegner gehören genau einer Instanz |
| `player.instanceId` | Spieler ist entweder in der Hauptwelt (`null`) oder in einer Instanz |
| `ZoneServer.canTarget(player, enemy)` | beide IDs müssen übereinstimmen — sonst kein Schaden |

Dadurch kann ein Spieler **nie** einen Gegner einer fremden Instanz treffen, und
Hauptwelt-Gegner greifen Instanzspieler nicht an. Getestet in
`Instanz-Isolation: Spieler trifft nur Gegner seiner Instanz`.

### Lebenszyklus einer Instanz

```
create ──▶ waiting ──(alle bereit + Leader startet)──▶ active ──(Boss tot)──▶ cleared
                │                                          │
                │                                          ├─(alle tot)──▶ Wipe → Reset nach 6 s
                └──(Leader bricht ab)──▶ destroyed         └─(nach 120 s)──▶ aufgeräumt
```

* **Eigene Instanz-ID** (`di1`, `di2`, …), Spielerzuordnung in `DungeonManager.byCharacter`.
* **Eintritt** nur, wenn Stufe (Dungeon *und* Schwierigkeit) passen und Platz frei ist.
* **Austritt** (`dungeon_leave`) entfernt das Mitglied; der Instanzfortschritt bleibt.
* **Disconnect** markiert das Mitglied nur als `offline` — **kein** Fortschrittsverlust.
* **Wiederbeitritt** (`rejoin` beim Login) setzt den Spieler an den Instanz-Eingang.
* **Abbruch** (`dungeon_abandon`, nur Leader) entfernt alle Gegner aus der Welt.
* **Bereinigung** abgeschlossener Instanzen nach 120 s (`cleanupTimer`).

---

## 2. Inhalte: fünf Dungeons

| Dungeon | Stufe | Räume | Elite | Fallen | Endboss |
|---|---|---|---|---|---|
| Verfluchte Katakomben | 3 | 4 | Grabwächter | Stachelgruben, Giftnebel | Mortis, Hüter der Gebeine |
| Blutrote Festung | 10 | 4 | Festungschampion | Feuerzungen | Vaskar der Blutmarschall |
| Vergessene Zwergenminen | 18 | 4 | Minenaufseher | Grubengas, Lavastrom | Durak, der Schmiedekönig |
| Schattenkloster | 26 | 4 | Abt der Stille | Leerenrisse, Giftnebel | Mutter Vela, die Stille |
| Höllenschlund | 40 | 4 | Herold des Abgrunds | Lavaströme, Feuerzungen | Kael'thar, der Schlund |

Jeder Dungeon hat eigene Atmosphäre, eigene Gegnertypen (16 Vorlagen), eigene
Belohnungstabelle (`bossLoot`) und eigene Bossmechaniken. Die Bosse sind **alle
unterschiedlich** — kein Boss ist eine Kopie mit anderen Zahlen (eigener Test).

Fallen wirken prozentual auf das maximale Leben (unabhängig von Rüstung, damit sie
nicht mit hoher Rüstung wirkungslos werden) und haben einen Wiederholungsschutz
(1,5 s), damit niemand in einer Sekunde mehrfach Schaden nimmt.

---

## 3. Boss-System (modular)

Ein Boss ist eine **Komposition aus Verhaltensmodulen**. `definitions.js` nennt die
Muster, `bosses.js` implementiert sie einmal — neue Bosse brauchen keinen neuen Code.

| Modul | Wirkung | Vorwarnung |
|---|---|---|
| `cleave` | Kegelförmiger Hieb vor dem Boss | 0,65 s |
| `boneStorm` | Zieht Spieler zum Boss und schlägt zu | 1,2 s |
| `summonAdds` | Beschwört Diener | 0,9 s |
| `charge` | Sturmangriff auf den entferntesten Spieler, trifft alles auf der Linie | 1,0 s |
| `bloodPool` | Blutlachen: schaden Spielern, heilen den Boss | 0,8 s |
| `slam` | Betäubt alle in Nahkampfreichweite | 1,1 s |
| `lavaBombs` | Bomben landen mit 1,5 s Vorwarnung dort, wo Spieler stehen | 0,6 s |
| `shadowVolley` | Magischer Flächenschaden, halbiert Rüstungswirkung | 1,0 s |
| `silenceField` | Feld ohne Fähigkeiten im Umkreis | 1,3 s |
| `enrage` | Unter Lebensschwelle: +60 % Schaden, −30 % Angriffsintervall | sofort |

**Phasen:** 100–66 % = 1, 66–33 % = 2, < 33 % = 3. Beim Phasenwechsel werden alle
Muster wieder bereit und der Schaden steigt um 12 % je Phase.

**Enrage:** ab 20 % (Normal) bis 35 % (Hölle), einmalig (`cd = Infinity`).

**Boss-Reset nach Wipe:** Nach dem Tod aller Gruppenmitglieder startet ein 6-Sekunden-
Timer; danach hat der Boss volles Leben, Phase 1, keine Adds, keine Bodeneffekte,
und alle Spieler stehen mit 60 % Leben am Eingang.

**Schadensberechnung:** ausschließlich über `DungeonInstance.damagePlayer` →
`ZoneServer.mitigateFor` → bestehende Rüstungsformel. Kein Boss rechnet selbst.

---

## 4. Schwierigkeitsgrade

| Grad | Leben | Schaden | XP | Gold | Loot ×  | Zusatzmuster | Enrage ab | Mindeststufe |
|---|---|---|---|---|---|---|---|---|
| Normal | ×1,0 | ×1,0 | ×1,0 | ×1,0 | 1,0 | +0 | 20 % | 1 |
| Schwer | ×1,55 | ×1,4 | ×1,5 | ×1,6 | 1,8 | +1 | 25 % | 10 |
| Albtraum | ×2,4 | ×1,95 | ×2,4 | ×2,6 | 3,4 | +2 | 30 % | 25 |
| Hölle | ×3,8 | ×2,8 | ×3,8 | ×4,0 | 6,0 | +3 | 35 % | 45 |

Gruppengröße skaliert zusätzlich das Gegnerleben:
1 Spieler ×1,0 · 2 ×1,48 · 3 ×1,95 · 5 ×2,9.
Schaden pro Treffer bleibt gleich — sonst wären Gruppen unspielbar.

Höhere Schwierigkeit heißt konkret: **mehr Bossmuster aktiv**, früherer Enrage,
mehr garantierte Bossgegenstände (1 → 2 → 3 → 4, Hölle inklusive mythisch).

---

## 5. Loot und Belohnungen

Alles serverseitig, in `DungeonInstance.onEnemyKilled` und `complete()`:

* **Individuelle Drops**: jeder Spieler würfelt eigene Beute (personal loot).
* **Gruppenloot**: XP und Gold gehen an **alle** Mitglieder der Instanz.
* **Boss-exklusiv**: Gegenstände aus `bossLoot` mit eigenem Namen (`bossOnly: true`,
  `dungeon: '<id>'`).
* **Gold/XP** über die bestehenden Belohnungswege (`gainXp`, `p.gold`).
* **Duplikatschutz** auf drei Ebenen:
  1. `instance.rewarded` — ein Gegner belohnt einen Charakter nur einmal (auch wenn
     ein manipulierter Client den Kill wiederholt auslöst und neue Item-IDs entstünden).
  2. `player.lootRegister` — bestehender Schutz pro Quelle (persistiert).
  3. `dungeon_rewards`-Tabelle mit Primärschlüssel `instanceId:charId` — verhindert
     Doppelvergabe auch bei parallelen Anfragen und nach Serverneustart.
* **Postfach** bei vollem Beutel (`grantLootItem` → `toMailbox`), nichts geht verloren.
* **Offline-Mitglieder** erhalten ihre Abschlussbelohnung beim nächsten Login
  (`pendingDungeonRewards`).

---

## 6. Gruppen und Matchmaking

* **Gruppensuche** (`dungeon_lfg`): Warteliste je Dungeon+Schwierigkeit, mit Rolle,
  Stufe und gewünschter Gruppengröße.
* **Rollen- und Levelanforderungen**: Dungeon- und Schwierigkeitsstufe werden geprüft.
* **Einladungssystem**: bestehender `group_invite` nimmt neue Mitglieder **automatisch
  in die laufende Instanz** auf (im `SocialHub` gekoppelt).
* **Gruppenleiter**: startet, bricht ab; nur er darf `dungeon_start`/`dungeon_abandon`.
* **Bereitschaftsanzeige**: Start erst, wenn alle bereit sind.
* **Automatische Gruppenzuweisung** (`dungeon_automatch`): bündelt Wartende zu einer Instanz.
  Seit Zyklus 4 **rollenbewusst**: der Automatch füllt zuerst 1 Tank, dann 1 Heiler,
  den Rest mit DPS — die Rollen kommen aus `CLASS_ROLES` (niemals hart verdrahtet).
* **Rollen der 8 Klassen** (`server/src/config.js` → `CLASS_ROLES`):

  | Rolle | Klassen |
  |---|---|
  | Tank | Krieger (`warrior`), Paladin (`paladin`) |
  | Heiler | Priester (`priest`), Druide (`druid`) |
  | DPS | Magier (`mage`), Hexenmeister (`warlock`), Schurke (`rogue`), Jäger (`hunter`) |

  Die Instanzsicht liefert `roles[]` (Rolle je Mitglied), damit der Client die
  Gruppenübersicht korrekt beschriften kann (Symbol Tank/Heiler/DPS).
* **Heilung im Dungeon**: Priester und Druide bringen Gruppenheilung
  (`mend`, `rejuvenation`), Heilung über Zeit und Schadensreduktion (`barkskin`) mit —
  HoT-Ticks und `barkskin` laufen im Server-Tick, sind also nicht clientmanipulierbar.
* **Verlassen und Nachbesetzen**: Austritt lässt die Instanz weiterlaufen; neue
  Spieler können in eine laufende Instanz einsteigen (Getestet: „Nachbesetzen").

---

## 7. Netzwerkprotokoll (neu)

**Client → Server**

| Nachricht | Zweck |
|---|---|
| `dungeon_list` | Dungeons, Schwierigkeiten, Fortschritt |
| `dungeon_create {dungeon, difficulty}` | Instanz anlegen und betreten |
| `dungeon_info {instanceId}` | Zustand abfragen |
| `dungeon_ready {ready}` | Bereitschaft melden |
| `dungeon_start` / `dungeon_leave` / `dungeon_abandon` | Start / Austritt / Abbruch |
| `dungeon_progress` | eigene Abschlüsse und Bestzeiten |
| `dungeon_lfg {dungeon, difficulty}` / `dungeon_lfg_leave` / `dungeon_lfg_list` | Gruppensuche |
| `dungeon_automatch {dungeon, difficulty}` | automatische Zuweisung |

**Server → Client**

`dungeon_list` · `dungeon_created` · `dungeon_info` · `dungeon_members` · `dungeon_started`
· `dungeon_room` · `dungeon_boss_spawn` · `dungeon_kill` · `dungeon_cleared` · `dungeon_wipe`
· `dungeon_boss_reset` · `dungeon_trap` · `dungeon_ground_trigger` · `dungeon_mob_attack`
· `dungeon_mob_cast` · `dungeon_mob_heal` · `dungeon_left` · `dungeon_abandoned`
· `dungeon_lfg_update` · `dungeon_progress` · `boss_phase` · `boss_telegraph`
· `boss_cast_done` · `boss_attack` · `boss_dash` · `boss_ground` · `boss_summon`
· `boss_enrage` · `boss_error`

Zusätzlich in bestehenden Nachrichten: `self.instanceId`, `self.mailboxCount`,
`entered_world.instance` (Reconnect), `entered_world.pendingRewards`.

Die Parität dieser Namen wird **automatisch** geprüft (`tools/dungeon-protocol-tests.mjs`):
jedes vom Server gesendete Ereignis muss im C#-Client einen Zweig haben.

---

## 8. Datenbankänderungen

Drei neue Tabellen, ausschließlich zusätzlich (nichts Bestehendes verändert):

```sql
CREATE TABLE dungeon_instances (       -- laufende/wartende Instanzen
  id, dungeon_id, difficulty, status, leader_id, members_json,
  room_index, rooms_cleared, boss_json, rewards_json, loot_json,
  wipe_count, created_at, updated_at
);

CREATE TABLE dungeon_rewards (         -- Belohnung genau einmal pro Instanz+Charakter
  id TEXT PRIMARY KEY,                 -- "<instanceId>:<charId>"
  instance_id, character_id, xp, gold, granted_at, pending
);

CREATE TABLE characters_progress (     -- Abschlüsse und Bestzeit je Dungeon+Schwierigkeit
  character_id, dungeon_id, difficulty, clears, best_time_s, last_clear,
  PRIMARY KEY (character_id, dungeon_id, difficulty)
);
```

Beim Start stellt `DungeonManager.restoreAll()` laufende Instanzen wieder her
(Raum, Boss-Leben, Mitglieder). Abgeschlossene Instanzen werden entfernt.

---

## 8b. Raids (10/20 Spieler)

Raids benutzen dieselbe Instanz-Maschine. Die vollständige Dokumentation steht in
`08_RAIDS.md` (Inhalte, Boss-Kette, Sammelphase, neue Ereignisse, Datenbank, Tests).

Kurzfassung: `server/src/dungeons/raids.js` (Inhalte + Muster), `content.js` (gemeinsame
Registry), `scaling.js` (`groupScaling(n, 'raid')`, `raidBossLootPlan`), Instanz mit
`bossIndex`/`bossChain`, UI in `Dungeons/UI/RaidPanel.cs`.

---

## 9. Unity-Integration

| Datei | Aufgabe |
|---|---|
| `Dungeons/DungeonData.cs` | alle DTOs (Auswahl, Instanz, Boss, Loot, Wipe, Matchmaking) |
| `Dungeons/DungeonClient.cs` | Nachrichten senden, Ereignisse typisieren, Auswahlzustand |
| `Dungeons/UI/DungeonPanel.cs` | Dungeon-Auswahl, Infos, Schwierigkeit, Gruppe, Warteschlange, Eintrittsbestätigung |
| `Dungeons/UI/DungeonRowView.cs` | eine Zeile der Auswahl (gesperrt ab Stufe X) |
| `Dungeons/UI/DifficultyButtonView.cs` | Schwierigkeitsknopf mit Loot-Faktor |
| `Dungeons/UI/DungeonMemberRowView.cs` | Gruppenmitglied: Rolle, Stufe, bereit, offline, Leader |
| `Dungeons/UI/LfgRowView.cs` | Eintrag der Gruppensuche |
| `Dungeons/UI/BossHud.cs` | Boss-Leben, Phase 1–3, Enrage, Cast-Vorwarnung mit Fortschrittsbalken |
| `Dungeons/UI/DungeonResultScreen.cs` | Abschluss- (XP/Gold/Items/Dauer) und Niederlagenbildschirm (Wipe-Countdown) |
| `Dungeons/UI/DungeonTrapAndGroundView.cs` | Fallen und Bodeneffekte; Vorwarnungen pulsieren |
| `Net/NetClient.cs` | `OnRawDungeonMessage`, `SendJson`, `instanceId` in `self` |

**Smartphone-Tauglichkeit:** große Knöpfe, ScrollViews für Listen, zwei getrennte
Bestätigungsdialoge (Betreten / Abbrechen der Instanz), Auto-Abbruch nach 12 s,
kein Hover nötig. Der Boss-Balken sitzt oben und verdeckt keine Steuerung.

**Keine Fake-Anzeige:** Der Lebensbalken zeigt den letzten Serverwert; er wird nicht
interpoliert fortgeschrieben. Der optische Nachlauf (`healthFillSmooth`) ist rein
grafisch und als solcher kommentiert.

---

## 10. Tests

| Suite | Ergebnis |
|---|---|
| `server/tests/run-tests.js` (bestehend) | **43/43** |
| `server/tests/inventory-tests.js` (bestehend) | **61/61** |
| `server/tests/dungeon-tests.js` (**neu**) | **56/56** |
| `server/tests/raid-tests.js` (**neu, Raids 10/20**) | **28/28** |
| `tools/verify-formulas.mjs` | 13/13 |
| `tools/dungeon-protocol-tests.mjs` (**neu**) | 13/13 |
| `tools/csharp-logic-tests.mjs` | 7/7 (960 Attributvergleiche, 8 Klassen) |
| `tools/lint-csharp.mjs` | 43 Dateien, 162 Typen, keine strukturellen Fehler |

Sammellauf: `cd ETERNIA && npm test` (`node tools/run-all-tests.mjs`).

Abgedeckt durch die Dungeon-Suite (alle geforderten Punkte):
Dungeon-Erstellung · Instanzverwaltung · Gruppenbeitritt · Schwierigkeitsgrade ·
Bossphasen · Boss-Reset · Lootvergabe · Gruppenloot · Disconnect/Reconnect ·
gleichzeitige Belohnungsanfragen · Duplikatschutz · Persistenz · Serverneustart ·
Manipulationsversuche · E2E über echte WebSocket-Verbindungen.

Der Test „E2E: Sichtbarkeit" prüft zusätzlich, dass Instanzspieler **nicht** in der
Hauptwelt auftauchen und die Instanz nur ihre eigenen Gegner sieht.

### Drei echte Fehler, die die Tests gefunden haben
1. `BossController` rief `instance.aliveMobs()` auf, das es nicht gab → Absturz beim
   ersten Add-Zähler. Ergänzt.
2. Der Client hatte **keine** Zweige für `dungeon_boss_reset`, `dungeon_ground_trigger`,
   `dungeon_mob_*`, `boss_attack`, `boss_dash`, `boss_ground`, `boss_error` — die
   Ereignisse wären stillschweigend verloren gegangen. Der Protokolltest hat es
   aufgedeckt, die Zweige sind jetzt vorhanden.

3. **Primärattribut-Lücke**: `PRIMARY_ATTRIBUTE` in `server/src/items.js` kannte nur die
   drei Prototyp-Klassen. Paladin, Priester, Druide, Jäger und Hexenmeister bekamen den
   0,6-Bonus daher gar nicht, während `AttributeRules.cs` ihn für sie berechnete
   (Priester Lvl 1: 45,0 statt 40,8 Schaden). Server und C# sind jetzt für alle 8 Klassen
   identisch; der Test liest die Zuordnung **aus der C#-Datei**, statt sie nachzubauen,
   und läuft mit festem Seed (vorher `Math.random()` → nicht reproduzierbar).

Zusätzlich korrigiert: der statische Prüfer löste verschachtelte Namespaces
(`Eternia.Dungeons.UI`) falsch auf und meldete Phantomfehler. Der Prüfer scannt jetzt
Präfixe statt nur das letzte Segment.

---

## 11. Bekannte Fehler / offene Punkte

* **Keine Kompilierung**: der C#-Code ist nur strukturell geprüft.
* Keine Boss-Audio-/VFX-Assets; Vorwarnungen sind Farbflächen (kein Ton).
* Die Instanzen laufen im selben Prozess wie die Hauptwelt. Für viele gleichzeitige
  Instanzen ist Sharding nötig (ein Prozess = eine Zone bleibt die Regel).
* Gruppenloot unterscheidet nicht nach Bedarf (Need/Greed) — personal loot ist bewusst
  gewählt, ein Bedarfsrollensystem ist ein eigener Schritt.
* ~~Raid-Inhalte über 5 Spieler~~ → **Raids sind implementiert**: 10er und 20er mit
  Boss-Kette, Sammelphase und eigenem Loot. Details: `08_RAIDS.md`.
* Die 5er-Gruppenstruktur im `SocialHub` ist weiterhin auf 5 Mitglieder begrenzt; Raids
  werden über die Warteliste gebildet.
* Der Dungeon-Fortschritt ist an den Charakter gebunden, nicht an die Gruppe (kein
  ID-Lock pro Woche).

## 12. Nächste Schritte

1. Unity 6 öffnen, kompilieren, die neuen Panels in der Szene verdrahten.
2. 3D-Umgebungen und VFX für die fünf Dungeons beschaffen (`docs/05_ASSET_BESCHAFFUNG.md`).
3. Lasttest mit 5 echten Spielern und Messung der Tick-Zeit.
4. Need/Greed oder Loot-Rat einführen, wenn Gruppeninhalte wichtiger werden.
5. ~~Raid-Größen (10/20)~~ ✅ umgesetzt (`08_RAIDS.md`); offen sind **wöchentliche ID-Locks**.
6. Danach: PvP-Arenen auf derselben Instanz-Infrastruktur.
