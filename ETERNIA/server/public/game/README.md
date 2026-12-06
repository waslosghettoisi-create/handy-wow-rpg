# ETERNIA · Web-Client (3D)

Browser-Client des MMORPG-Prototyps. Reines ES-Modul-Setup, kein Bundler,
keine Build-Kette: der Dev-Server liefert die Dateien direkt aus.

```
node ETERNIA/server/bin/dev-server.js
#   → http://0.0.0.0:8080/game/        3D-Client
#   → http://0.0.0.0:8080/              Dev-Konsole (Serverzustand)
```

## Aufbau

```
game/
  index.html        Einstiegspunkt, lädt drei.js (lokal) + main.js
  main.js           Spielschleife, Zustandsmaschine, Verbindung zum Server
  engine/           Technik ohne Spielwissen
    math.js         deterministischer Zufall, Rauschen, Vektorhelfer, Formatierung
    textures.js     prozedurale Canvas-Texturen (Gras, Stein, Holz, Wasser …)
    materials.js    Materialbibliothek, Trefferblitz, Aufräumen
    renderer.js     WebGL, Licht, Tag/Nacht, Wetter, Sternenhimmel
    camera.js       Third-Person-Kamera, Zoom, Screenshake
    input.js        Tastatur/Maus/Touch/Gamepad → Aktionen
    audio.js        komplett synthetischer Klang (Ambiente, generative Musik, SFX)
    particles.js    Partikelsystem mit fester Puffergröße + Wetter
  data/             Stammdaten (reine Daten, kein Verhalten)
    zones.js        Zonen, Biome, Wettertafeln, Orte
    mobs.js         Gegner: Körperbau, Farben, Kampfstil, Bestiarium
    npcs.js         Bürger, Händler, Dialoge, Tagesablauf
    items.js        Gegenstände, Qualitäten, Tooltip-Zeilen
    quests.js       Quests und Zieltypen
    recipes.js      Berufe und Rezepte
  world/            sichtbare Welt
    figures.js      Figurenbau (Zweibeiner, Vierbeiner, Golem …) + Animation
    terrain.js      Geländehöhen, Biome, Wasser
    towns.js        Städte, Häuser, Requisiten
    props.js        Bäume, Felsen, Gras, Sammelknoten
    main.js         ? (folgt)
  ui/               HUD und Fenster
```

## Regeln

- **Kein Fremd-Asset**: Texturen und Klänge entstehen zur Laufzeit
  (`engine/textures.js`, `engine/audio.js`). Einzige externe Datei ist
  `vendor/three.module.min.js` (MIT-Lizenz, lokal mitgeliefert — kein CDN,
  damit die Vorschau ohne Internet funktioniert).
- **Server bleibt autoritativ**: Der Client schickt Absichten (`move`, `attack`,
  `cast`) und zeigt, was der Server zurückmeldet. Er rechnet keine Treffer,
  keine Beute, keine Belohnungen.
- **Deutsch** in allen sichtbaren Texten und Kommentaren.

## Bekannte Grenzen

- Nur im Browser getestet (Desktop-Chrome/Firefox); Touch-Bedienung ist
  eingebaut, aber nicht auf echten Geräten geprüft.
- Die Zonen außer `ashenfall` existieren im Client, aber die Serverwelt kennt
  sie noch nicht — dort gibt es Darstellung, aber kein Kampfverhalten.
