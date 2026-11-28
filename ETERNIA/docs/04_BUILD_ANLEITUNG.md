# ETERNIA — Build-Anleitung (Android & iOS)

> **Diese Anleitung ist nicht ausgeführt worden.** Sie beschreibt den Weg vom gelieferten
> Code zur installierbaren App. Die Schritte brauchen einen Rechner mit Unity 6 — den gibt
> es in der Entwicklungsumgebung dieses Projekts nicht.

## Voraussetzungen

| | Android | iOS |
|---|---|---|
| OS | Windows/macOS/Linux | macOS (Pflicht) |
| Editor | Unity **6000.0.32f1** + Android Build Support (SDK, NDK, JDK) | Unity + iOS Build Support |
| Weitere | Android-Gerät mit USB-Debugging | Xcode 15+, Apple-Developer-Konto |

## 1. Projekt öffnen und kompilieren

```bash
# Repo klonen
git clone <repo-url> && cd handy-wow-rpg/ETERNIA/unity/ETERNIA
```

1. Unity Hub → **Add project from disk** → `ETERNIA/unity/ETERNIA`.
2. Editor-Version **6000.0.32f1** wählen (bei anderer 6000.x: bestätigen, wird migriert).
3. **Erwartete Meldungen:** Package-Auflösung, Import. Szenen sind handgeschrieben —
   falls Warnungen erscheinen, Szenen einmal öffnen und speichern.
4. **Compile-Fehler sind wahrscheinlich** (hier war kein Compiler verfügbar). Vorgehen:
   Fehlerliste von oben nach unten abarbeiten; es sind Detail-Anpassungen, keine Architekturprobleme.
5. Fehlendes Paket ergänzen:
   **Window → Package Manager → + → Add package from git URL:**
   `https://github.com/endel/NativeWebSocket.git#upm`

## 2. Server lokal starten

```bash
cd ../../../server && npm install && node bin/start.js   # Port 8080
```

Im Editor: Szene `Scenes/Bootstrap` → Objekt `Bootstrap` → Feld **Server Url**
auf `ws://<deine-LAN-IP>:8080` setzen (am Gerät nicht `127.0.0.1`!).

## 3. Android

**Player Settings prüfen** (bereits im Projekt gesetzt):
- Package Name: `com.eternia.studios.eternia`
- Minimum API Level: **26** (Android 8), Target: 34
- Scripting Backend: **IL2CPP**, Architecture: **ARM64** (+ ARMv7 optional)
- Internet Permission: **Require**
- Graphics API: **Vulkan** (Fallback OpenGL ES 3 automatisch)

**Build:**
1. **File → Build Profiles → Android → Switch Platform**
2. `File → Build Settings` → Scene `Scenes/Bootstrap` als Index 0
3. APK (interner Test): Build → `ETERNIA.apk` → `adb install -r ETERNIA.apk`
4. AAB (Play Store): Build → **Build App Bundle (Google Play)** → `ETERNIA.aab`
5. Release-Keystore anlegen und in **Publishing Settings** eintragen.

## 4. iOS

1. **File → Build Profiles → iOS → Switch Platform**
2. **Player Settings → Other Settings:** Bundle Identifier `com.eternia.studios.eternia`,
   Target minimum iOS **13.0**, Camera/Microphone-Beschreibungen leer lassen (nicht genutzt).
3. Build → Xcode-Projekt in `Builds/iOS/`.
4. In Xcode: Team wählen (Signing), `Unity-iPhone` → **Run** auf Gerät.
5. Für TestFlight: Archive → App Store Connect → externer Test.
6. ATS: nur `wss://`-Verbindungen in Produktion.

## 5. Was nach dem Build zwingend passieren muss

| Prüfung | Warum |
|---|---|
| Login → Charakter → Welt betreten | Grundfunktion |
| Bewegung + Kamera auf echtem Gerät | Touch-Feeling, Joystick-Größe |
| Kampf gegen Wolf, Skills 1–3 | Server-Events korrekt dargestellt? |
| FPS-Messung 10 Minuten | Qualitätsprofile kalibrieren (Werte sind Schätzungen) |
| Thermik/Akku nach 20 Minuten | Drosselung prüfen |
| Verbindungsabbruch (Flugmodus an/aus) | Reconnect-Logik |
| App in den Hintergrund/zurück | `OnApplicationPause`-Pfad |

Ohne diese Messungen sind Aussagen über „stabile 30/60 FPS" nicht belegt.
