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

```bash
cd server
npm install
npm test                # 39 Tests, echte WebSocket-Clients, echte SQLite-DB
node bin/start.js       # Port 8080 (reiner Game-Server)
node bin/dev-server.js  # Port 8080 + Live-Konsole im Browser + /health
```

```
39/39 Server-Tests grün          (Formeln, Zone, Kampf, KI, Boss, Auth, DB, 2-Client-E2E)
13/13 Formel-Paritäten grün      (C# ↔ JS: XP-Kurve, Rüstung, Krit, Stats, Item-Score)
     statische C#-Prüfung ok     (21 Dateien, 63 Typen — aber NICHT kompiliert)
```

## Was als Code vorliegt, aber hier nicht kompiliert wurde

`unity/ETERNIA/` ist ein Unity-6-Projekt (URP, Input System, Cinemachine, Addressables,
IL2CPP/ARM64, minSdk 26): Bewegung, Server-Korrektur, Kamera-Umschaltung
(Third-Person ↔ Isometric), Gegner-Spiegelung mit Pooling, HUD an Serverwerte gebunden,
Klassen-/Fähigkeits-/Item-/Quest-Daten, Qualitätsprofile 30/60 FPS, Welt-Streaming-Gerüst.

**Der erste echte Compile-Lauf muss bei dir passieren** — Anleitung: `docs/04_BUILD_ANLEITUNG.md`.

## Dokumente

| Datei | Inhalt |
|---|---|
| `docs/01_ANALYSE_UND_ARCHITEKTUR.md` | Bestandsanalyse des Web-Prototyps, Übernahmeplan, Unity-/Backend-Architektur, Asset-Strategie, Steuerung, Roadmap, Risiken |
| `docs/02_PROTOKOLL_UND_BETRIEB.md` | komplettes Netzwerkprotokoll, Serverregeln, Betrieb, Lücken |
| `docs/03_UMSETZUNGSSTAND.md` | ehrliche Statusliste je Baustein, Testergebnisse, was fehlt |
| `docs/04_BUILD_ANLEITUNG.md` | Schritt für Schritt zu APK/AAB und iOS (nicht ausgeführt) |
| `docs/05_ASSET_BESCHAFFUNG.md` | welche Assets woher, Lizenzen, Importregeln |
| `db/schema.postgres.sql` | Zielschema PostgreSQL (JSONB, Constraints) |
| `tools/lint-csharp.mjs` | statischer C#-Prüfer (Klammern, Namespaces, Typen, Szenen-GUIDs) |
| `tools/verify-formulas.mjs` | Formel-Parität Client ↔ Server |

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
4. Item-DTO im Client fertigstellen (Inventar).
5. Erste Gerätemessung → Qualitätsprofile kalibrieren.
6. Android-APK → interner Test → iOS.

## Rechtlicher Hinweis

„World of Warcraft" und „Diablo Immortal" dienen nur als Richtungsbeschreibung. Marken, Assets,
Namen und Designs von Blizzard dürfen nicht übernommen werden. ETERNIA muss eigenständig sein.
