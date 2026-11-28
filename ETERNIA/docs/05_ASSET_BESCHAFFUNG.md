# ETERNIA — Asset-Beschaffung

> In der Entwicklungsumgebung können **keine 3D-Modelle, Animationen, Texturen, Musik oder
> UI-Icons** erzeugt werden. Bis Assets vorliegen, läuft das Projekt mit Primitives
> (`// PLACEHOLDER` im Code). Diese Liste ist nach Beschaffungsreihenfolge sortiert.

## Sofort nötig (für den ersten spielbaren Build)

| Asset | Menge | Quelle | Lizenz |
|---|---|---|---|
| Spieler-Modell + Rüstungssets | 8 Klassen × 2 Rüstungen | Synty **POLYGON – Fantasy Kingdom** / **RPG Heroes** | Asset-Store (kommerziell) |
| Gegner-Modelle | Wolf, Skelett, Priester, Nekromant | Synty **POLYGON Dungeons**, Quaternius Monster Pack | Store / CC0 |
| Animationen (Idle, Run, Attack, Cast, Dodge, Hit, Death) | 7 Zustände je Figur | **Mixamo** (frei), Kevin Iglesias Humanoid Animations | Mixamo-Bedingungen |
| Umgebung Startzone | Bäume, Felsen, Ruinen, Lagerfeuer | Synty POLYGON, Kenney Nature Kit | Store / CC0 |
| UI-Rahmen & Buttons | 1 Set Gothic/Gold | Synty **POLYGON UI** oder eigenes UI-Paket | Store |
| Item-Icons | ~60 (Waffen/Rüstung/Schmuck) | **game-icons.net** | CC-BY 3.0 (Attribution) |
| Schrift | 1 Paar (Titel + Fließtext) | Google Fonts (Cinzel + Inter) | OFL |
| SFX (Treffer, Cast, Loot, Level-Up) | ~20 | Kenney Audio Packs | CC0 |
| Musik Startzone | 2 Stücke (ruhig/komisch) | Filmmusic.io / Incompetech | CC-BY |

## Danach (Regionen-Vielfalt)

Regionale Asset-Pakete für Elfenwald, Zwergenberge, Schattenlande, Vulkan, Eis, Wüste, Ruinen,
Dämonenland: je ein Synty-Paket oder ein CC0-Pendant. Faustregel: **1 Region = 1 Asset-Paket = 1 Musikstück.**

## Import-Regeln (wichtig für Performance)

1. **Modelle**: Skinned Mesh Renderer, max. 30k Dreiecke pro Held, 8k pro Gegner, 2 LOD-Stufen.
2. **Texturen**: 1024×1024 für Helden, 512 für Gegner, ASTC-Kompression (Android), PVRTC/ASTC (iOS).
3. **Materialien**: URP/Lit, ein Material pro Modell (kein Multi-Material), GPU-Instancing an.
4. **Animationen**: Humanoid-Rig, Animator-Controller mit 7 States, `Culling Mode: Cull Completely`.
5. **Audio**: OGG Vorbis, 44,1 kHz, Musik als Streaming, SFX decompressed on load.
6. **Addressables**: eine Gruppe pro Region, Fernladung über CDN (Store-Limit beachten).

## Was NICHT verwendet werden darf

Keine Assets, Namen, Klänge, UI-Elemente oder Designs aus **World of Warcraft** oder
**Diablo Immortal** (Blizzard). Keine gerippten Modelle. ETERNIA muss vollständig
eigenständig sein — sonst ist eine Store-Freigabe gefährdet.
