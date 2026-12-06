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

Belegt sind Anmeldung, Charakterauswahl, Betreten der Welt, HUD, Bewegung,
Kampf, Inventar und **21 Fenster** (Charakter, Beutel, Talente, Sockel,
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
13/13  Formel-Paritäten grün      (C# ↔ JS: XP-Kurve, Rüstung, Krit, Stats, Item-Score)
13/13  Dungeon-/Raid-Protokoll grün (Server-Ereignisse ↔ C#-Empfänger, Feldnamen)
 7/7   Client-Logiktests grün     (C#-Attributformel 1:1 gegen den Server, 960 Stichproben,
                                  Rollen + Primärattribute aller 8 Klassen)
28/28  Raid-Suite grün            (2 Raids: 10er/20er, Boss-Kette mit Zwischenbossen,
                                  Sammelphase/Matchmaking, Wipe-Reset, Raid-Loot,
                                  Persistenz mit Boss-Fortschritt, E2E über WebSocket)
       statische C#-Prüfung ok    (43 Dateien, 162 Typen — aber NICHT kompiliert)
```

Alles auf einmal: `npm test` im Ordner `ETERNIA/` (führt alle sieben Prüfungen aus) — am Ende
steht eine ehrliche Liste, was **nicht** ausgeführt wurde (Unity-Compile, Builds, Geräte).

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
| `db/schema.postgres.sql` | Zielschema PostgreSQL (JSONB, Constraints) |
| `tools/lint-csharp.mjs` | statischer C#-Prüfer (Klammern, Namespaces, Typen, Szenen-GUIDs) |
| `tools/verify-formulas.mjs` | Formel-Parität Client ↔ Server |
| `tools/csharp-logic-tests.mjs` | Attribut-/Statistik-Parität Client ↔ Server (liest die C#-Konstanten) |
| `tools/run-all-tests.mjs` | Sammellauf aller Prüfungen inkl. Liste der nicht ausgeführten |
| `tools/dungeon-protocol-tests.mjs` | Protokoll-Parität Dungeon-System Client ↔ Server |
| `tools/headless-boot.mjs` | startet einen eigenen Server, lädt den Browser-Client mit DOM-/WebGL-Attrappe, legt ein Konto an, betritt die Welt und baut alle 21 Fenster |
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
