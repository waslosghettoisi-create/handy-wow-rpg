# ETERNIA — Umsetzungsstand (ehrlich, prüfbar)

> Letzte Aktualisierung: fünfter Entwicklungszyklus (Raids mit 10/20 Spielern).
> Jede Zeile hat einen Status. `✅ getestet` heißt: ein Test in diesem Repo lief durch.
> `⚠️ ungetestet` heißt: Code existiert, konnte hier aber nicht ausgeführt/kompiliert werden.

## 0. Die eine Wahrheit vorweg

| Was | Status |
|---|---|
| Server spielbar (Auth, Welt, Kampf, Quests, Loot, Chat, Gruppen) | ✅ implementiert, **43/43 Tests grün** |
| Inventar/Items/Loot/Postfach | ✅ implementiert, **61/61 Tests grün** |
| Dungeons/Instanzen/Bosse/Matchmaking | ✅ implementiert, **56/56 Tests grün** |
| Raids (10 und 20 Spieler, Boss-Kette, Sammelphase) | ✅ implementiert, **28/28 Tests grün** |
| Formeln Client↔Server identisch | ✅ **13/13 Paritätsprüfungen grün** |
| Unity-Projekt (C#, Szenen, Settings) | ⚠️ Code geliefert, **hier nicht kompilierbar** (kein Unity) |
| Android-APK / AAB | ❌ **nicht gebaut** (kein Unity, kein Android SDK) |
| iOS-Build | ❌ **nicht gebaut** (kein macOS/Xcode) |
| 3D-Modelle, Texturen, Animationen, Musik, UI-Icons | ❌ **fehlen** (externe Assets nötig) |
| PostgreSQL im Betrieb | ❌ Schema liegt bei, DB in dieser Sandbox nicht verfügbar |

**Konsequenz:** Ein „installierbare Android-Test-App"-Meilenstein ist hier **nicht lieferbar**.
Was lieferbar ist: das vollständige, lauffähige Backend, das Unity-Projekt als Code, und eine
exakte Anleitung, wie daraus auf einem Rechner mit Unity 6 die APK wird (`04_BUILD_ANLEITUNG.md`).

## 1. Verifizierte Tests (nachvollziehbar ausführen)

```bash
cd ETERNIA/server && npm test                     # 43 Kern + 61 Inventar + 56 Dungeon + 28 Raid
cd ETERNIA && node tools/verify-formulas.mjs      # 13 Formel-Paritäten C# ↔ JS
cd ETERNIA && node tools/dungeon-protocol-tests.mjs  # 8 Protokoll-Paritäten Dungeon
cd ETERNIA && node tools/csharp-logic-tests.mjs   # 7 Client-Logik-/Attributparitäten
cd ETERNIA && node tools/lint-csharp.mjs          # statische C#-Strukturprüfung (kein Compiler!)
cd ETERNIA && node tools/run-all-tests.mjs        # alles zusammen
```

Aktuelles Ergebnis dieser drei Läufe:

```
server:           43/43 Tests grün
inventory:        61/61 Tests grün
dungeon:          56/56 Tests grün
raid:             28/28 Tests grün
verify-formulas:  13/13 grün
dungeon-protocol: 13/13 grün
csharp-logic:     7/7 grün (960 Attributvergleiche über 8 Klassen)
lint-csharp:      keine strukturellen Fehler (43 Dateien, 162 Typen)
```

### Was die Server-Tests wirklich abdecken

- **Formeln**: XP-Kurve, Rüstungsformel, Krit ×1.9, Statwachstum, Item-Score, Loot-Validität (200 Zufallsitems)
- **Bewegung**: legitimer Schritt, Speed-Hack-Ablehnung + Client-Korrektur, Weltgrenze
- **Kampf**: Angriffskegel (Gegner hinter dem Spieler wird *nicht* getroffen), Cooldowns, Manakosten,
  alle 24 Skills aller 8 Klassen (inkl. Gruppenheilung, HoT, Schadensreduktion)
- **Progression**: Level-Up mit voller Heilung, Maximallevel 100, verlustfreie XP über mehrere Stufen
- **Quests**: Kette annehmen → töten → abgeben, Abgabe ohne Fortschritt wird abgelehnt
- **Loot/Inventar**: Auto-Equip nach Score, 14er-Grenze, serverseitige Item-Erzeugung
- **Tod/Respawn**: 10 % Goldverlust, volle Heilung, Aggro-Reset
- **Gegner-KI**: Aggro, Leash, Wandern, Schadensausteilung, Respawn-Timer
- **Boss**: Spawn, Adds beschwören, Sieg-Event
- **Sicherheit**: Passwort-Hashing (scrypt), Session-Ablauf/-Widerruf, Audit-Log ohne Passwörter,
  Chat-Rate-Limit, „Client kann sich keine Items erschleichen"
- **Multiplayer E2E mit zwei echten Clients über WebSocket**: Registrierung, Charaktererstellung,
  gemeinsame Welt (beide sehen sich), Chat-Empfang, Gruppe, Bewegung, Quest, Persistenz, Reconnect

## 2. Was im Unity-Projekt liegt (Code, nicht kompiliert)

| Datei | Zweck | Reifegrad |
|---|---|---|
| `Scripts/Combat/CombatFormulas.cs` | geteilte Formeln (Parität getestet) | ✅ logisch identisch, ⚠️ unkompiliert |
| `Scripts/Net/NetProtocol.cs` | DTOs des Server-Protokolls | ✅ vollständig |
| `Scripts/Net/NetClient.cs` | WebSocket-Verbindung, Routing | ⚠️ braucht Paket `NativeWebSocket` |
| `Scripts/Player/PlayerMotor.cs` | Bewegung, Server-Korrektur | ⚠️ unkompiliert |
| `Scripts/Player/EterniaPlayerInput.cs` | Touch/WASD/Buttons | ⚠️ unkompiliert |
| `Scripts/Player/PlayerSpawner.cs` | Spieler aus Serverantwort erzeugen | ⚠️ unkompiliert |
| `Scripts/Player/CharacterAnimator.cs` | Animator-Schicht | ⚠️ braucht Animations-Assets |
| `Scripts/Enemies/EnemyManager.cs` | Server-Gegner in Szene, Pooling | ⚠️ unkompiliert |
| `Scripts/UI/HudController.cs` | HUD an Server-Werte gebunden | ⚠️ unkompiliert |
| `Scripts/UI/InventoryPanel.cs` | vollständiges Inventar (Raster, Detailkarte, Aktionen, Filter, Sortieren) | ⚠️ unkompiliert |
| `Scripts/UI/ConfirmDialog.cs` | Sicherheitsabfragen (Verkaufen/Wegwerfen/Reparieren) | ⚠️ unkompiliert |
| `Scripts/UI/MailboxPanel.cs` | Postfach für Überlauf-Beute | ⚠️ unkompiliert |
| `Scripts/Data/ItemData.cs` | Item-/Inventar-DTOs (JsonUtility-kompatibel) | ⚠️ unkompiliert |
| `Scripts/Inventory/*.cs` | Modell, Tooltip, Icons, Slot-Buttons, StatsBar | ⚠️ unkompiliert, Logik geprüft |
| `Scripts/Combat/AttributeRules.cs` | Vorschau-/Vergleichsrechnung | ✅ **Logik gegen Server geprüft** (7/7), ⚠️ nicht kompiliert |
| `Scripts/Combat/ClassBaseStats.cs` | Basiswerte + Rollen der 8 Klassen | ✅ **Parität gegen `config.js` geprüft**, ⚠️ nicht kompiliert |
| `Scripts/Core/GameBootstrap.cs` | Start, Qualitätsprofil | ⚠️ unkompiliert |
| `Scripts/Core/QualityProfile.cs` | 30-/60-FPS-Profile | ⚠️ Werte sind Schätzungen, keine Messungen |
| `Scripts/World/WorldStreamer.cs` | addititives Kachel-Streaming | ⚠️ Gerüst |
| `Scripts/World/DayNightCycle.cs` | Tag/Nacht | ⚠️ Gerüst |
| `Scripts/Data/*.cs` | ScriptableObject-Definitionen | ✅ Datenstruktur |
| `Assets/Scenes/Bootstrap.unity` | Startszene mit Bootstrap-Objekt | ⚠️ YAML handgeschrieben — **kann beim ersten Öffnen Warnungen erzeugen** |
| `Assets/Scenes/Zone_Ashenfall.unity` | Platzhalter-Zone (Licht) | ⚠️ YAML handgeschrieben |
| `Assets/Settings/Quality_*.asset` | Grafikprofile | ⚠️ handgeschrieben |
| `Packages/manifest.json`, `packages-lock.json` | Paketliste (URP, Input, Cinemachine, Addressables) | ✅ plausibel, ⚠️ nicht aufgelöst |
| `ProjectSettings/ProjectSettings.asset` | Player-Einstellungen (IL2CPP, ARM64, minSdk 26) | ⚠️ handgeschrieben |

**Ehrlicher Hinweis zu handgeschriebenem Unity-YAML:** Szenen- und Settings-Dateien sind hier von Hand
erzeugt. Unity ist beim Einlesen meist tolerant, kann aber Felder ergänzen oder Warnings melden.
Der Weg mit dem geringsten Risiko: Projekt öffnen → Warnungen akzeptieren → Szenen einmal speichern.
Wenn das nicht klappt, sind die Szenen in 10 Minuten im Editor neu angelegt (Anleitung im Build-Doc).

## 2b. Dungeon-System (Zyklus 3)

| Baustein | Status |
|---|---|
| `server/src/dungeons/definitions.js` | ✅ 5 Dungeons, 4 Schwierigkeiten, 16 Gegner, 5 Bosse, Fallen |
| `server/src/dungeons/scaling.js` | ✅ Schwierigkeit × Gruppengröße → Werte, getestet |
| `server/src/dungeons/bosses.js` | ✅ 10 Muster-Module, Phasen, Enrage, Vorwarnungen |
| `server/src/dungeons/instances.js` | ✅ Instanzen, Fortschritt, Loot, Wipe-Reset, Manager, Lobby |
| `server/src/{server,zone,store,social}.js` | ✅ 9 neue Nachrichten, Instanz-Isolation, 3 Tabellen, Gruppen-Kopplung |
| `server/tests/dungeon-tests.js` | ✅ **56/56 grün** (echte WebSocket-E2E enthalten) |
| `Scripts/Dungeons/*.cs` | ⚠️ unkompiliert: DTOs, Client, 8 UI-Komponenten |
| `tools/dungeon-protocol-tests.mjs` | ✅ 13/13 (Server-Ereignisse ↔ C#-Empfänger) |
| Dungeon-3D-Assets | ❌ nicht vorhanden (keine Art-Assets in dieser Umgebung) |

## 3. Bewusst NICHT gebaut (keine Fake-Funktionen)

- Kein Charaktereditor, keine Talentbäume (**8 Klassen sind implementiert und getestet**)
- Keine Dungeons/Raids/PvP/Auktionshaus/Berufe — Roadmap-Stufen 5–6
- Keine Gildenverwaltung im Client (DB-Tabellen + Server-Grundgerüst vorhanden)
- ~~Raid-Inhalte über 5 Spieler~~ → **umgesetzt**: 10er/20er-Raids mit Boss-Kette
  (`docs/08_RAIDS.md`); offen: wöchentliche ID-Locks, Raid-Gruppen im SocialHub > 5
- ~~Kein Matchmaking~~ → Gruppensuche + Auto-Zuweisung **mit Rollenauswahl** (1 Tank, 1 Heiler, Rest DPS) vorhanden; kein Skill-Gearscore-Matchmaking
- Keine Item-Icons (keine Art-Assets vorhanden, `IconLibrary` nutzt sichtbaren Platzhalter)
- Keine Monetarisierung/IAP (erst nach Store-Setup sinnvoll)
- Keine Client-Prediction (nur Server-Korrektur; Gerüst beschrieben)

## 4. Nächste Schritte in Reihenfolge

0. Raid-Feinschliff: wöchentlicher ID-Lock, Raid-Gruppen > 5 im `SocialHub`.
1. **Unity-Projekt auf einem Rechner mit Unity 6 öffnen** → Compile-Fehler beheben (die ersten
   werden mit hoher Wahrscheinlichkeit kleine Namens-/API-Details sein). Das ist der einzige Weg
   zu belastbaren Aussagen über den Client.
2. `NativeWebSocket`-Paket hinzufügen, Server lokal starten, Verbindung prüfen (Login → Welt).
3. Platzhalter-Assets durch echte ersetzen: siehe `05_ASSET_BESCHAFFUNG.md`.
4. ~~Item-DTO im Client fertigstellen~~ → erledigt in diesem Zyklus (siehe `06_INVENTAR_UND_ITEMS.md`);
   offen bleibt das **Verbinden der Felder im Inspector** und der Compile-Lauf.
5. Erste echte Geräte-Messung (FPS, Thermik, Akku) → Qualitätsprofile kalibrieren.
6. Android-Build (APK) → interner Test. Danach iOS via Xcode.
7. Erst dann Dungeons, PvP, Gilden ausbauen.
