# Handy WoW RPG — Die Schatten von Ashenmoor

Ein **3D Action-RPG Prototyp** fürs Handy (und Desktop), komplett in einer einzigen `index.html`
mit Three.js — inspiriert von WoW / Diablo Immortal.

Ein Datei-Spiel: kein Build, kein Server, keine Assets. Einfach `index.html` öffnen.

## Jetzt spielen

1. GitHub Pages aktivieren (Settings → Pages → Branch `main` / root), **oder**
2. `index.html` lokal im Browser öffnen (Chrome/Safari/Firefox), **oder**
3. auf dem iPhone: Repo-Link in Safari öffnen → „Zum Home-Bildschirm".

Benötigt Internet nur für die Three.js-CDN (unpkg).

## Was drin ist

**Charaktere & Kampf**
- 3 spielbare Klassen mit eigener Optik, Startwerten und je 3 eigenen Skills:
  | Klasse | Rolle | Skills |
  |---|---|---|
  | 🛡 Krieger | Tank/Nahkampf | Wirbelwind, Schildstoß, Kriegsschrei |
  | 🔮 Magier | Fernkampf-AoE | Feuerball, Frostnova, Blinzeln |
  | 🗡 Schurke | Burst/Krit | Wurfmesser, Schattenschritt, Giftklinge |
- Mana, Cooldowns, kritische Treffer, Rüstungsschadensreduktion, Stun/Slow/Brand-Effekte
- Tödliche Treffer mit Zahlen-Popups, Partikeln, Schockwellen, Screenshake, Vibration, Synth-Sounds

**Welt**
- Lagerfeuer als sichere Basis, Moorwald, Ruinen im Norden
- 4 Gegnertypen: Moorwolf (Jäger), Skelettkrieger, Knochenpriester (Fernkampf),
  **Malakar der Nekromant** (Boss mit Adds, Boss-Leiste)
- Gegner patrouillieren, nehmen Aggro, halten Abstand (Fernkämpfer), respawnen nach dem Tod
- Freie Kamera-Verfolgung, Tag-/Nacht-Lichtstimmung, Nebel, Schatten

**Fortschritt**
- XP/Stufen mit steigender Stärke, Heilung bei Level-Up
- Loot mit 5 Seltenheiten (gewöhnlich → legendär), Affixen und Auto-Ausrüstung
  (Waffe / Rüstung / Amulett), Inventar-Panel mit Charakterwerten
- Gold, Heiltränke, Manatränke
- Quest-Kette bei NPC **Mira**: Wölfe → Skelette → Boss, mit Gold/XP/Ausrüstungs-Belohnungen
- **Autosave** im Browser (localStorage) + „Weiterspielen" auf dem Startbildschirm

**HUD**
- Lebens-, Mana- und XP-Balken, Gold, Questkarte, Minimap, Kampflog, Toasts
- Touch-Joystick, Angriffstaste, Skill-Buttons, Tränke — zusätzlich Tastatur (WASD, Leertaste, 1–3, I)

## Steuerung

| Aktion | Touch | Tastatur |
|---|---|---|
| Bewegen | Joystick links | WASD / Pfeiltasten |
| Angriff | ⚔-Taste rechts | Leertaste |
| Skills | Buttons 1–3 | 1, 2, 3 |
| Tränke | 🧪 / 💧 | – |
| Inventar | 🎒 | I |
| Reden | 💬-Prompt über Mira | – |

## Nächste Ideen

- Weitere Zonen (Sumpf, Friedhof) und ein zweiter Boss
- Skill-Punkte / Talentbaum beim Level-Up
- Händler bei Mira (Gold ausgeben), Ausrüstung verkaufen
- Härtemodus (New Game+) und Leaderboard
- Multiplayer über WebSocket

## Technik

- Eine Datei: `index.html` (HTML + CSS + JS-Modul), Three.js r170 via Importmap
- Prozedurale Modelle, Texturen und Sounds — keine externen Assets, keine Lizenzprobleme
- Getestet mit einem jsdom-Harness: Klassenwahl, alle 9 Skills, Questkette, Bosskampf,
  Loot, Tod/Respawn, Speichern/Laden

## Beste öffentliche Quellen (inspiriert / Referenz)

- [The-Ninth-Vigil](https://github.com/iamlukethedev/The-Ninth-Vigil) — Diablo-class isometric ARPG, MIT
- [Ashen Vow](https://github.com/BaronCyrus/ashen-vow) — Diablo-like Loot-Grind (Play: https://baroncyrus.github.io/ashen-vow/)
- [exilum](https://github.com/Sonali-Sharma-tech/exilum) — Isometric ARPG, prozedural
- [veilspire](https://github.com/Lunaneco/veilspire) — Open-World Action RPG, MIT
- [the-lost-storm](https://github.com/marginsystems/the-lost-storm) — Isometric ARPG mit Loot & Skilltree, MIT

## Lizenz

Original Projekt – inspiriert von Fantasy-MMOs / ARPGs, keine Blizzard-Assets.
