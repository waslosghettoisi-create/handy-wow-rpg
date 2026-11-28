# ETERNIA — Bestandsanalyse, Übernahmeplan & Architektur

> Stand: erster Entwicklungszyklus. Dieses Dokument ist der verbindliche Plan;
> Umsetzungsstand je Punkt steht in `03_UMSETZUNGSSTAND.md`.

---

## 0. Vorab: Was diese Umgebung kann — und was nicht

Bevor irgendein Fortschritt behauptet wird, die harte Grenze:

| Fähigkeit | Status | Konsequenz |
|---|---|---|
| Git-Repo, Code schreiben | ✅ verfügbar | Ich kann vollständigen Quellcode liefern |
| Node.js 22, `node:sqlite`, `ws` (npm) | ✅ verfügbar | Backend + Tests **wirklich ausführbar und getestet** |
| Unity 6 Editor installieren | ❌ nicht verfügbar | C#-Code **nicht kompilierbar** in dieser Umgebung |
| Android SDK / Gradle / APK bauen | ❌ nicht verfügbar | **Keine installierbare Test-APK** in dieser Umgebung |
| Xcode / iOS-Build | ❌ nicht verfügbar (Linux) | Kein `.ipa` |
| 3D-Modellierung, PBR-Texturen, Animationen, Musik | ❌ nicht verfügbar | Assets müssen extern erstellt/eingekauft werden |
| Dedizierte Server, PostgreSQL, Apple/Google-Konten | ❌ nicht verfügbar | Infrastruktur ist Vertrags-/Infra-Arbeit |

**Was das bedeutet:** Ich baue dir ein **echtes, vollständiges Unity-6-Projekt** (Szenen-Definitionen,
Prefabs, C#-Architektur, serverseitig validiertes Kampfsystem) plus ein **lauffähiges, getestetes
Backend**. Ich kann es dir hier aber **nicht kompilieren, nicht bauen und keine APK ausliefern**.
Den letzten Schritt — „Unity 6 mit Android-Modul installieren, Projekt öffnen, Build drücken" —
musst du (oder ein Rechner mit Unity) machen. Das ist kein Schönheitsfehler: Ich markiere jeden
Punkt, der ungetestet ist, ausdrücklich als ungetestet. Erfundene „Build erfolgreich"-Meldungen
gibt es hier nicht.

Ein vollwertiges WoW- + Diablo-Immortal-MMORPG ist ein Projekt von **40–120 Personenjahren**.
Ich liefere in diesem Zyklus die **Architektur und einen vertikalen Durchstich**, nicht das Endprodukt.
Der ehrliche Weg zu „spielbar" ist Stufe für Stufe — jede Stufe hier ist überprüfbar.

---

## 1. Technische Bestandsanalyse des Prototyps

Analysiert: `index.html` (Stand Commit `724582d`, 3D-Prototyp „Die Schatten von Ashenmoor", 99 KB,
Three.js r170, kein Build).

### 1.1 Was existiert — Feature-Inventar

| # | System | Umfang | Wiederverwendbarkeit in Unity |
|---|---|---|---|
| 1 | Startbildschirm + Klassenwahl | **8 Klassen** (Krieger, Paladin, Priester, Druide, Magier, Hexenmeister, Schurke, Jäger) mit Werten, Rollen, Beschreibung | **Daten 1:1** → `ClassDefinition` + `ClassBaseStats.cs` |
| 2 | Bewegung | Joystick/Klick → Weltkoordinaten, Kamera-relativ, `clamp` auf ±66 | **Logik 1:1** → `PlayerMotor` |
| 3 | Kamera | Feste isometrische Verfolgung (`height 19`, `dist 15`, `lerp`-Glättung, Shake) | **Parameter 1:1** → Cinemachine-Profile |
| 4 | Klassen-Skills | **24 Skills (3 pro Klasse)**: Wirbelwind/Schildstoß/Kriegsschrei · Heiliger Stoß/Weihe/Handauflegen · Wundersame Heilung/Erneuerung/Heiliges Licht · Verjüngung/Mondfeuer/Borkenhaut · Feuerball/Frostnova/Blinzeln · Schattenblitz/Verderbnis/Aderlass · Wurfmesser/Schattenschritt/Giftklinge · Gezielter Schuss/Salve/Fallenfalle | **Mechanik 1:1** → `AbilityDefinition` + Server-Validierung |
| 5 | Ressourcen | Mana mit Regen 4.5/s, Cooldowns pro Slot, Cast-Lock 0.25 s | **Formeln 1:1** |
| 6 | Kampf | Kegel-Angriff (Reichweite 2.8/3.2, Winkel 135°), Krit ×1.9, Rüstungsformel `arm/(arm+90)` | **Formeln 1:1** → `CombatFormulas` (server- und clientseitig identisch) |
| 7 | Gegner | 4 Typen (Wolf, Skelett, Priester, Boss Nekromant), Aggro-Radius, Leash, Wandern, Trennung, Respawn 14–26 s, Boss mit Adds (max 4, alle 9 s) und 3er-Projektil-Fächer | **Daten + KI 1:1** → `EnemyDefinition`, Server-AI |
| 8 | Loot | 5 Seltenheiten gewichtet (52/28/13/6/1), 5 Affixe, Item-Score-Vergleich, Auto-Equip, 14 Inventarplätze | **Formeln 1:1** → `LootRoller` (autoritativ serverseitig) |
| 9 | Progression | XP-Kurve `55 * lvl^1.52`, Level-Up healed voll, Statwachstum pro Level | **Formeln 1:1**, auf Level 100 streckbar |
| 10 | Quests | 3-stufige Kette (Kill-Zähler), NPC Mira mit Dialogzuständen (annehmen/abgeben/erinnern), Belohnungen | **Quest-Daten 1:1** → `QuestDefinition` + Server-State |
| 11 | Welt | Lagerfeuer, Moorwald (150 Bäume), Ruinen (16 Säulen), Felsen; Zonen-Banner (camp/wilds/ruins) | **Konzept 1:1**, Geometrie ersetzt durch echte Assets |
| 12 | HUD | HP/MP/XP-Balken, Gold, Questkarte, Minimap, Kampflog, Toasts, Schadens-Popups, Cooldown-Räder | **Layout 1:1** → UXML/USS |
| 13 | Steuerung | Touch-Joystick, 3 Skill-Buttons, Angriff, Tränke, Inventar; Tastatur WASD/1-3/I/Leertaste | **Konzept 1:1** → Input-System-Action-Map |
| 14 | Persistenz | localStorage-Autosave, „Weiterspielen" | **ersetzt** durch Account + PostgreSQL |
| 15 | Audio | 8 synthetische Effekte (Oszillator-Hüllkurven) | **Parameter 1:1** → `AudioCue`-Assets |

### 1.2 Was der Prototyp **nicht** hat (echte Neubauten)

Charaktereditor, Talentbäume, Raids, PvP, Gilden, Berufe,
Chat, Handel, Auktionshaus, Berufe, Multiplayer (der Prototyp ist reines Singleplayer-lokal),
Tag-Nacht, Wetter, Instancing, Anti-Cheat, Monetarisierung.

### 1.3 Technische Schulden des Prototyps (nicht einfach „portieren")

- **Alles clientseitig autoritativ.** Schaden, Loot, XP, Gold, Position — alles im Browser.
  → Für ein MMORPG unbrauchbar. Muss vollständig in den Server wandern.
- **Eine 2.500-Zeilen-Datei**, kein Modul-, kein Test-Setup → in Unity in Komponenten aufteilen.
- **Prozedurale Primitiv-Meshes** (Capsule/Box) — als Platzhalter brauchbar, als Endgrafik nicht.
- **Kamera ist isometrisch**, nicht Third-Person → Wunschziel „Diablo-Presentation" passt,
  „Third-Person-Kamera" aus Kap. 25 ist eine andere Kamerarichtung. Lösung: **beides**, umschaltbar
  (Cinemachine Isometric- und Follow-Rig).

---

## 2. Übernahmeplan Prototyp → Unity

Grundsatz: **Konzept und Formeln werden übernommen, Code wird neu geschrieben.**
Kein WebGL-Durchreichen, kein Browser-Wrapper.

| Prototyp-Element | Unity-Ziel | Übertragung |
|---|---|---|
| `CLASSES`-Objekt (Werte, Skills) | `ClassDefinition` ScriptableObject | Werte kopieren, Felder umbenennen |
| `SKILL_IMPL`-Funktionen | `AbilityDefinition` + `AbilityRunner` | Je Skill ein Datenobjekt + Server-Resolver |
| `computeStats()` | `StatBlock` (client Vorschau / Server autoritativ) | Formel identisch, Server gewinnt |
| `damageEnemy()`, `hurtPlayer()` | `CombatFormulas` + `CombatService` (Server) | Formeln 1:1, Ausführung serverseitig |
| `makeItem()`, `itemScore()` | `LootRoller` (Server) + `ItemDefinition` | RNG wandert in den Server |
| `ENEMY_TYPES`, `updateEnemies()` | `EnemyDefinition` + `ZoneServer`-AI-Tick | gleiche Zustände (wander/aggro/attack/respawn) |
| `QUESTS`, `talkToMira()` | `QuestDefinition` + Server-Quest-Tracker | Zähler serverseitig |
| `#hud`/CSS-Panels | UI Toolkit (UXML/USS) | Layout nachbauen, Optik neu (Gothic/Gold) |
| `joystick`-Handler | Input System (OnScreenStick) | 1:1 Verhalten |
| `localStorage`-Save | PostgreSQL `characters`/`inventory` | JSONB für flexible Felder |
| Prozedurale Meshes | echte Assets (siehe Kap. 5) | Platzhalter bis Assets da sind |
| Kamera `height 19 / dist 15` | Cinemachine Isometric-Rig | Parameter kopiert |

**Dokumentiert offen:** Eine automatische Code-Übertragung gibt es nicht und ist auch nicht sinnvoll
(JS-Modul → C#-Komponenten mit anderem Lebenszyklus). Die Übertragung ist bewusst manuell,
dafür sind alle Zahlen (XP-Kurve, Krit-Multiplikator, Rüstungsformel, Loot-Gewichte) übernommen
und im Code mit Herkunftskommentar versehen.

---

## 3. Unity-6-Projektarchitektur

```
unity/ETERNIA/
├─ Packages/manifest.json          # URP, Input System, Cinemachine, Addressables, Newtonsoft
├─ ProjectSettings/ProjectVersion.txt
└─ Assets/
   ├─ Scripts/
   │  ├─ Core/        GameBootstrap, ServiceLocator, AppLifecycle, Settings
   │  ├─ Data/        ClassDefinition, AbilityDefinition, EnemyDefinition, QuestDefinition, ItemDefinition
   │  ├─ Player/      PlayerMotor, PlayerCombat, PlayerStats, PlayerAnimator
   │  ├─ Combat/      CombatFormulas  ← DIE gemeinsame Formelschicht
   │  ├─ Enemies/     EnemyController, EnemySpawner
   │  ├─ Net/         NetClient, NetProtocol, SnapshotBuffer, Prediction
   │  ├─ World/       ZoneManager, WorldStreamer, DayNightCycle, WeatherSystem
   │  └─ UI/          HudController, AbilityButton, JoystickInput, CharacterPanel
   ├─ Scenes/         Bootstrap, Zone_Ashenfall (Szenen-YAML)
   └─ UI/             HUD.uxml
server/ETERNIA.Server/...        ← läuft in dieser Umgebung, getestet
docs/                            ← diese Dokumente
```

**Schichtregeln**
1. `Core` kennt nichts. `Data` kennt nur `Core`. `Combat` ist reine Mathematik (keine Unity-Abhängigkeit
   im Formelteil) → kann server- und clientseitig identisch laufen.
2. Client sagt **„ich möchte Skill X auf Ziel Y"**. Server entscheidet Treffer, Schaden, Loot, XP.
3. Nichts im Client darf Fortschritt schreiben.

## 4. Backend-Architektur

**Ehrliche Technologie-Entscheidung (Auftrag: „Eignung prüfen"):**

| Baustein | Auftrag | Entscheidung jetzt | Begründung |
|---|---|---|---|
| Game-Logik-Server | dediziert | **Node.js + `ws`** (implementiert, getestet) | läuft in der Sandbox, autoritativ, gleiche Sprache wie Tests |
| Langfrist-Zielserver | – | **C#/.NET 8** mit derselben `Combat`-Formelschicht | ein Formelsatz, zwei Hosts; Migrationspfad dokumentiert |
| Datenbank | PostgreSQL | **SQLite jetzt / PostgreSQL-Schema beigelegt** | PG in dieser Umgebung nicht lauffähig; Schema ist 1:1 portierbar (JSONB) |
| Zonen-Server | dediziert | **1 Prozess = 1 Zone**, In-Process jetzt, prozessgetrennt später | sauberer Schnitt über `ZoneServer`-Klasse |
| Instanzen | Dungeon/Raid | Interface `InstanceManager` vorgesehen | Phase 10 |
| Auth | sicher | **Scrypt-Passwort-Hash + Bearer-Token**, Accounts serverseitig | kein Klartext, kein Client-Trust |
| Matchmaking/Gilden/Chat | – | Chat + Gruppen **implementiert**, Gilden/Matchmaking Phase 11 | keine Fake-Endpunkte |

**Zonen-Server-Schnittstelle (implementiert):**
`ZoneServer` tickt 10 Hz, hält autoritativ Spielerposition (Speed-Clamp), Gegner-KI, Skill-Cooldowns,
Schaden, Loot-Drops, Respawn. Clients schicken *Absichten*, nie Ergebnisse.

**Serverautoritative Regeln im Code**
- Bewegung: maximale Schrittweite = `speed * dt * 1.25` (Speed-Hack-Schutz)
- Skill: Cooldown nach Server-Uhr, Reichweite/Radius aus `AbilityDefinition`
- Loot: RNG nur im Server, Item-Erzeugung nur im Server
- XP/Gold: nur aus Server-Events
- Konten: kein Passwort im Log, Token mit Ablauf

## 5. Asset- und Grafikstrategie

**Nicht in dieser Umgebung herstellbar** — deshalb konkret beschaffbar statt „machen wir später":

| Asset-Klasse | Quelle | Lizenz-Hinweis |
|---|---|---|
| Charaktermodelle (7 Völker, 8 Klassen) | **Synty POLYGON Fantasy Kingdom / RPG Heroes**, **Kevin Iglesias** (Animationen) | kommerzielle Asset-Store-Lizenz nötig |
| Gegner/Monster | **Quaternius** (CC0), **Synty POLYGON Dungeons** | CC0 bzw. Store-Lizenz |
| Umgebungen/Props | **Synty POLYGON**, **Kenney Kit** (CC0) | wie oben |
| Animationen | **Mixamo** (frei), **Kevin Iglesias** | Mixamo-Nutzungsbedingungen |
| Partikel/VFX | **Unity VFX Graph**, **Hovl Studio** VFX-Pakete | Store-Lizenz |
| PBR-Texturen | **Poly Haven** (CC0) | CC0 |
| Musik/SFX | **Incompetech/Filmmusic** (CC-BY), **Kenney Audio** (CC0) | Attribution beachten |
| UI-Icons | **Game-icons.net** (CC-BY 3.0) | Attribution |

**Bis Assets vorliegen:** Platzhalter = prozedurale Primitives (wie im Prototyp), klar im Code als
`// PLACEHOLDER` markiert. Kein Platzhalter wird als Endgrafik deklariert.

**Performance-Ziele (Kap. 18)** als URP-Konfiguration vorgegeben: 2 Qualitätsstufen
(`Low`: Schatten aus, 512er Shadowmap, 30 FPS-Lock, halbe Auflösung, LOD-Bias 2; `High`: Schatten an,
1024, 60 FPS, native Auflösung), Addressables-Gruppen pro Region, Objekt-Pooling für Gegner/VFX.

## 6. Mobile-Steuerungskonzept

Links: OnScreen-Stick (Deadzone 0.15, Max 46 px wie im Prototyp).
Rechts unten: großer Angriff-Button, darüber 3 Skill-Buttons mit Cooldown-Rad, Ausweich-Button.
Rechts oben: Minimap, Menü-Buttons. Safe-Area-Insets für Notch/Home-Indicator.
Alle Elemente ≥ 44 pt, umschaltbare Layouts (`Settings.uiScale`), Links-/Rechtshänder-Spiegelung.
Kamera: Third-Person-Follow (Default) **oder** Isometric (Diablo-Stil) — umschaltbar, weil das
Briefing beide Richtungen verlangt (Kap. 3 vs. Kap. 25).

## 7. Entwicklungs-Roadmap (mit echtem Testkriterium je Stufe)

| Stufe | Inhalt | Testkriterium | Status jetzt |
|---|---|---|---|
| **0** | Analyse, Architektur, Übernahmeplan | dieses Dokument | ✅ fertig |
| **1** | Server-Kern: Auth, Zonen, Bewegung, Kampf, Loot, Quests, Chat/Gruppe | automatisierte Server-Tests grün | ✅ fertig, getestet |
| **2** | Unity-Skelett: Boot, Motor, Kamera, Eingabe, Netzanbindung | Unity-Editor startet Zone | ⚠️ Code geliefert, **nicht kompilierbar hier** |
| **3** | Charakter-Erstellung, 8 Klassen, Talente | 8 Klassen + 24 Skills ✅ | 🟡 Talente offen |
| **4** | Asset-Pipeline, echtes Startgebiet | – | ⬜ offen (Assets nötig) |
| **5** | Instanzen: 3er/5er-Dungeon | – | ⬜ offen |
| **6** | PvP, Gilden, Auktionshaus | – | ⬜ offen |
| **7** | Android-Build (APK/AAB), iOS/Xcode | Build auf Build-Rechner | ⬜ offen (Umgebung fehlt) |
| **8** | Performance-Pass, QA, Store-Vorbereitung | – | ⬜ offen |

## 8. Risiken und technische Einschränkungen

1. **Kein Unity hier** → jeder C#-Stand ist unkompiliert. Erstes echtes Kompilieren passiert bei dir.
   Risiko: kleine API-Abweichungen (Version, Namespace). Gegenmaßnahme: schlanker Code,
   keine exotischen APIs, Version gepinnt (Unity 6000.0.x).
2. **Netcode ist der größte Brocken.** Client-Prediction + Server-Reconciliation sauber zu bauen
   dauert Wochen. Zyklus 1: Server autoritativ, Client interpoliert (SnapshotBuffer vorhanden,
   Prediction nur als Gerüst).
3. **Assets sind der größte Kostenpunkt.** Ohne Modell-/Animations-/UI-Pakete bleibt es bei Primitives.
4. **Rechtliches:** „World of Warcraft"/„Diablo Immortal"-Namen, -Marken, -Assets und -Designs dürfen
   nicht übernommen werden. ETERNIA muss eigenständig sein — eigene Namen, eigene Modelle,
   eigene UI. Das ist kein Hinweis am Rand, sondern eine harte Anforderung für Store-Freigaben.
5. **Backend-Betrieb** (PostgreSQL, Dedicated Server, Monitoring, Backups) ist Infrastruktur,
   die Geld und Zugänge braucht — nicht Code.
6. **30/60-FPS + kein Überhitzen** lässt sich nur auf echten Geräten messen. Ich liefere Profile,
   keine Messwerte.
7. **Scope:** „Spielumfang wie WoW" ist nicht in einem Zyklus lieferbar. Die Roadmap ist bewusst
   stufenweise und jede Stufe einzeln abnehmbar.
