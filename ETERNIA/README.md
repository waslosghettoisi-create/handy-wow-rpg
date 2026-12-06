# ETERNIA — nativer Mobile-MMORPG-Aufbau

Dieses Verzeichnis enthält den ersten Entwicklungszyklus von **ETERNIA**: Analyse,
Unity-6-natives Projekt, autoritatives Backend und Tests.

> **Die harte Grenze zuerst:** Die Entwicklungsumgebung kann **kein Unity starten, nicht
> kompilieren, keine APK/AAB bauen und kein iOS-Projekt erzeugen**. Es gibt hier auch keine
> Modell-/Textur-/Animations-/Musik-Assets. Alles, was trotzdem geliefert wurde, ist unten
> mit Status versehen — erfunden wurde nichts. Details: `docs/03_UMSETZUNGSSTAND.md`.

## Was hier wirklich läuft (und getestet ist)

Das **Backend** ist lauffähig: ein autoritativer Zonen-Server mit Konten, Charakteren,
Bewegungsprüfung gegen Speed-Hacks, Kampf, Fähigkeiten, Loot, Quests, Gold, Level, Tod/Respawn,
Chat, Gruppen, Persistenz und Anti-Cheat-Log.

### Im Browser spielen (der eigentliche Einstieg)

```bash
cd server
npm install
node bin/dev-server.js   # dann http://localhost:8080/ öffnen
```

Die Wurzel liefert den **3D-Client** aus: Anmeldung, Charakterauswahl, Welt.
Ein Konto legt man direkt im ersten Formular an (Reiter „Neu"), danach einen
Charakter — Startausrüstung und zwei Tränke liegen schon im Beutel. Die
Entwickler-Konsole des Backends liegt unter `/konsole/`.

Belegt sind Anmeldung, Charakterauswahl, Betreten der Welt, HUD, **Bewegung**
(mit Speed-Hack-Abwehr), **Kampf mit Beute**, **Tod und Respawn**, **Sammeln**
(Beruf lernen, Material ernten), Inventar, **Händler** (Sortiment, Kauf, Verkauf — Preis und Bestand
kommen vom Server), **Reisen zwischen fünf Zonen** (Ashenfall, Dunkelgrund,
Frostmark, Sonnenwüste, Glutkessel — mit Stufensperre, Rückwegen und
gespeicherter Position) und **21 Fenster** (Charakter, Beutel, Talente, Sockel,
Aufträge, Karte, Chat, Auktion, Bank, Berufe, Materialien, Einstellungen,
Gruppe, Soziales, Gilde, Verliese, Arena, Verträge, Ruf, Postfach, Erfolge).
Das prüft `node tools/headless-boot.mjs` (siehe unten) — es ist **kein**
Ersatz für einen echten Browser: WebGL, Farben und Shader bleiben dort
ungeprüft.

```bash
cd server
npm test                # 43 Server-Tests, echte WebSocket-Clients, echte SQLite-DB
npm run test:inventory  # 61 Inventar-/Item-/Loot-Tests
npm run test:dungeon    # 56 Dungeon-/Instanz-/Boss-/Matchmaking-Tests
npm run test:raid       # 28 Raid-Tests (10/20 Spieler, Boss-Kette, Sammelphase)
node bin/start.js       # Port 8080 (reiner Game-Server)
node bin/dev-server.js  # Port 8080 + Live-Konsole im Browser + /health
```

```
43/43  Server-Tests grün          (Formeln, Zone, Kampf, KI, Boss, Auth, DB, 2-Client-E2E)
61/61  Inventar-Suite grün        (Item-Modell, Ops, Ausrüstung, Verkauf, Loot, Gruppenloot,
                                  Überlauf/Postfach, Persistenz, Migration, Reconnect, Manipulation)
56/56  Dungeon-Suite grün        (5 Dungeons, 4 Schwierigkeiten, Bossphasen/Enrage/Reset,
                                  Instanz-Isolation, Gruppenloot, Persistenz, Neustart,
                                  Reconnect, Rollen-Matchmaking, Manipulationsversuche)
28/28  Raid-Suite grün            (2 Raids: 10er/20er, Boss-Kette, Sammelphase, Wipe-Reset,
                                  Persistenz mit Boss-Fortschritt, E2E über WebSocket)
22/22  Talente grün               19/19  Sockel/Juwelen grün
19/19  Berufe/Sammeln/Handwerk    16/16  Verträge/Ruf grün
18/18  Gilden/Bank/Quest          16/16  Erfolge/Bestiary grün
22/22  Bank/Auktionen             25/25  Arena/PvP grün
32/32  Händler/Kauf/Verkauf grün  (Preise, Rufrabatt, Beutelgrenzen, Manipulationsversuche,
                                  E2E mit Reconnect, Client↔Server-Abgleich)
22/22  Zonen/Reisen grün          (5 Zonen, Rückwege, Erreichbarkeit, Gegner je Zone,
                                  8 E2E-Reisen inkl. Sperre, Persistenz, Instanz-Schutz,
                                  Respawn je Zone, Loot im Beutel, Beute für jeden Typ)
29/29  Befehle/Duelle/Fähigkeiten (44 Befehle, 79 Aliase, Duelle mit Countdown/Tod/Flucht/Timeout,
                                  48 Fähigkeiten mit Effekt, Client↔Server-Deckung)
 6/6   Karte grün                 (Canvas-Stub: Übergänge beschriftet, Stufe nur bei Sperre)
13/13  Formel-Paritäten grün       (C# ↔ JS: XP-Kurve, Rüstung, Krit, Stats, Item-Score)
13/13  Dungeon-/Raid-Protokoll grün (Server-Ereignisse ↔ C#-Empfänger, Feldnamen)
 7/7   Client-Logiktests grün      (C#-Attributformel 1:1 gegen den Server, 960 Stichproben)
 7/7   Protokoll-Parität grün      (doppelte case-Labels, Server-Typen ↔ Client, DTO-Felder)
       statische C#-Prüfung ok     (48 Dateien, 190 Typen — aber NICHT kompiliert)
```

**25 Suiten, 335 Einzelprüfungen, alle grün** (`node tools/run-all-tests.mjs`).

Alles auf einmal: `node tools/run-all-tests.mjs` im Ordner `ETERNIA/` — am Ende steht eine
ehrliche Liste, was **nicht** ausgeführt wurde (Unity-Compile, Builds, Geräte).

## Was als Code vorliegt, aber hier nicht kompiliert wurde

`unity/ETERNIA/` ist ein Unity-6-Projekt (URP, Input System, Cinemachine, Addressables,
IL2CPP/ARM64, minSdk 26): Bewegung, Server-Korrektur, Kamera-Umschaltung
(Third-Person ↔ Isometric), Gegner-Spiegelung mit Pooling, HUD an Serverwerte gebunden,
**8 Klassen** mit 24 Fähigkeiten (inkl. Gruppenheilung, Heilung über Zeit, Schadensreduktion),
Item-/Quest-Daten, Qualitätsprofile 30/60 FPS, Welt-Streaming-Gerüst.

**Der erste echte Compile-Lauf muss bei dir passieren** — Anleitung: `docs/04_BUILD_ANLEITUNG.md`.

## Dokumente

| Datei | Inhalt |
|---|---|
| `docs/01_ANALYSE_UND_ARCHITEKTUR.md` | Bestandsanalyse des Web-Prototyps, Übernahmeplan, Unity-/Backend-Architektur, Asset-Strategie, Steuerung, Roadmap, Risiken |
| `docs/02_PROTOKOLL_UND_BETRIEB.md` | komplettes Netzwerkprotokoll, Serverregeln, Betrieb, Lücken |
| `docs/03_UMSETZUNGSSTAND.md` | ehrliche Statusliste je Baustein, Testergebnisse, was fehlt |
| `docs/04_BUILD_ANLEITUNG.md` | Schritt für Schritt zu APK/AAB und iOS (nicht ausgeführt) |
| `docs/05_ASSET_BESCHAFFUNG.md` | welche Assets woher, Lizenzen, Importregeln |
| `docs/06_INVENTAR_UND_ITEMS.md` | Item-Datenmodell, Server-Autorität, Inventar-UI, Loot/Gruppenloot, Tests, Grenzen |
| `docs/07_DUNGEONS_UND_INSTANZEN.md` | Dungeon-/Instanz-Architektur, 5 Dungeons, Boss-System, Schwierigkeiten, Loot, Matchmaking, Client-UI, Tests, Grenzen |
| `docs/08_RAIDS.md` | Raids (10/20 Spieler): Inhalte, Boss-Kette, Sammelphase, Protokoll, Datenbank, UI, Tests, Grenzen |
| `docs/09_HAENDLER.md` | Händler: Waren, Preise, Rufrabatt, Kauf/Verkauf, Client-Fenster, warum der Server die Preise führt, Tests, Grenzen |
| `docs/10_ZONEN_UND_REISEN.md` | Alpha-Umfang: fünf Zonen, Reisen, erzeugte Zonendaten, was die Alpha nicht ist |
| `docs/11_BEFEHLE_DUELLE_FAEHIGKEITEN.md` | 44 Slash-Befehle, Duelle, 48 Fähigkeiten, Leistenbelegung, Grenzen |
| `db/schema.postgres.sql` | Zielschema PostgreSQL (JSONB, Constraints) |
| `tools/lint-csharp.mjs` | statischer C#-Prüfer (Klammern, Namespaces, Typen, Szenen-GUIDs) |
| `tools/verify-formulas.mjs` | Formel-Parität Client ↔ Server |
| `tools/csharp-logic-tests.mjs` | Attribut-/Statistik-Parität Client ↔ Server (liest die C#-Konstanten) |
| `tools/run-all-tests.mjs` | Sammellauf aller Prüfungen inkl. Liste der nicht ausgeführten |
| `tools/dungeon-protocol-tests.mjs` | Protokoll-Parität Dungeon-System Client ↔ Server |
| `tools/protocol-parity-tests.mjs` | Protokoll-Parität: doppelte `case`-Labels, Server-Nachrichten ↔ Client-Zweige, DTO-Feldnamen |
| `tools/generate-zones.mjs` | erzeugt `server/src/zones.data.js` aus den Clientdaten; `--check` prüft im Testlauf |
| `tools/headless-boot.mjs` | startet einen eigenen Server, lädt den Browser-Client mit DOM-/WebGL-Attrappe, legt ein Konto an, betritt die Welt, baut alle 21 Fenster, bedient den **Händler über die Oberfläche** und spielt **Bewegung, Kampf, Sammeln, Zonenwechsel** durch |
| `ETERNIA/server/public/game/` | der 3D-Browser-Client (Three.js, ohne Netz-Ressourcen) |

## Übernahme aus dem Web-Prototyp

Konzept, Zahlen und Spielgefühl sind übernommen (XP-Kurve `55·lvl^1.52`, Rüstung `arm/(arm+90)`,
Krit ×1.9, Loot-Gewichte, Gegnerwerte, 135°-Angriffskegel, Joystick-Bewegung, Kameraabstand).
**Der Code ist neu geschrieben** und die Autorität liegt jetzt beim Server statt im Browser.
Der Prototyp (`/index.html` im Repo-Root) bleibt als spielbare Referenz erhalten, ist aber
ausdrücklich **nicht** das Produkt.

## Nächste Schritte

1. Unity 6 installieren, Projekt öffnen, Compile-Fehler beheben (erwartbar: Kleinigkeiten).
2. `NativeWebSocket`-Paket hinzufügen, Server lokal starten, Login → Welt prüfen.
3. Platzhalter durch echte Assets ersetzen (`docs/05_ASSET_BESCHAFFUNG.md`).
4. ~~Item-DTO im Client fertigstellen~~ → erledigt: `ItemData.cs`, `InventoryModel.cs`,
   `InventoryPanel.cs`, `StatsBar.cs`, `MailboxPanel.cs` (Compile steht noch aus).
5. ~~Dungeon-System~~ → erledigt in `docs/07_DUNGEONS_UND_INSTANZEN.md`:
   Server vollständig getestet (56 Tests), Unity-Panels geschrieben (Compile steht aus).
6. ~~Raids 10/20 Spieler~~ → erledigt in `docs/08_RAIDS.md`:
   28 Tests grün; offen sind wöchentliche ID-Locks und Raid-Gruppen > 5 im SocialHub.
7. Erste Gerätemessung → Qualitätsprofile kalibrieren.
8. Android-APK → interner Test → iOS.

## Rechtlicher Hinweis

„World of Warcraft" und „Diablo Immortal" dienen nur als Richtungsbeschreibung. Marken, Assets,
Namen und Designs von Blizzard dürfen nicht übernommen werden. ETERNIA muss eigenständig sein.
