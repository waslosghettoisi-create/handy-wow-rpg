# ETERNIA — Zonen, Reisen und die Alpha-Grenze

> Stand: achter Entwicklungszyklus, Alpha-Ausbau.
> Jede Aussage hier ist durch einen Test belegt oder als *nicht ausgeführt* markiert.
> Ausführen: `node tools/run-all-tests.mjs` (22 Suiten, 300 Prüfungen).

## 1. Was die Alpha ist

Die Alpha ist **eine durchgehende Spielschleife**, kein Fensterkatalog:

Anmelden → Charakter wählen → in Ashenfall aufwachen → laufen → kämpfen →
sammeln → Beruf lernen → handeln → Stufen aufsteigen → **in eine andere Zone
reisen** → dort weiterkämpfen.

Jeder Schritt dieser Kette ist getestet. Was **nicht** getestet ist, steht in §7.

## 2. Fünf begehbare Zonen

| Zone | Stufe | Gegner | Übergänge | Städte |
|---|---|---|---|---|
| Ashenfall | 1–10 | 28 | Dunkelgrund, Frostmark, Sonnenwüste | Ashenmoor |
| Dunkelgrund | 10–24 | 12 | Ashenfall, Frostmark | Trollfurt |
| Frostmark | 25–42 | 10 | Ashenfall, Dunkelgrund, Sonnenwüste | Eisfestung |
| Sonnenwüste | 40–58 | 10 | Ashenfall, Frostmark, Glutkessel | Sandhafen |
| Glutkessel | 58–100 | 6 | Sonnenwüste | Schmiedestadt Vulk |

**60 Gegner** aus **18 Typen**, alle aus den Clientdaten abgeleitet — und jeder
Typ hat eine Beutetabelle. Vorher hatten 14 von 18 keine: In Frostmark,
Sonnenwüste und Glutkessel fiel **nie** etwas, nur in Ashenfall. Aufgefallen ist
es erst, als ein Test alle Typen blind durchwürfelte.
`moorherz` und `gipfelhall` sind Verlies-Ebenen und gehören ins Dungeon-System,
nicht in die Weltliste.

Der Weg ist ein Netz, kein Baum: Man kann von Frostmark nach Sonnenwüste
querfeldein, ohne über Ashenfall zurückzumüssen. Das prüft
`zone-tests.js` („Alle Zonen sind von der Startzone aus erreichbar").

## 3. Warum die Zonendaten erzeugt werden

```
server/public/game/data/zones.js   ← Zonen, Gegnerpunkte, Übergänge (Client)
server/public/game/data/mobs.js    ← Gegnerwerte (Client)
              ↓  node tools/generate-zones.mjs
server/src/zones.data.js           ← Weltzonen + Gegner für den Server
```

Die Datei ist **erzeugt** und trägt das im Kopf. `node tools/generate-zones.mjs --check`
läuft im Testlauf mit und schlägt fehl, wenn jemand die Clientdaten ändert, ohne
neu zu erzeugen — dieselbe Fehlerklasse, die uns bei den Händlerpreisen
(`Brot 4 vs. 3`) und beim Priester (`priester_aldric` statt `priester_anselm`)
eingeholt hat: zwei Stellen, eine Wahrheit, niemand gleicht ab.

Was der Generator prüft, bevor er schreibt:

- jeder Gegnertyp hat eine Client-Darstellung (`mobs.js`),
- jeder Gegner steht innerhalb der Zonengrenzen,
- jeder Übergang zeigt auf eine existierende Zone,
- **jeder Übergang hat einen Rückweg** (sonst strandet man),
- jede Stadt mit Laden hat NPCs, die dort wohnen.

## 4. Reisen

### Ablauf

```
Client: läuft an eine Grenze → `checkZoneExit()` findet den Übergang
        → Hinweis „Weiter nach Dunkelgrund — [E] drücken"
        → Taste E → sendAction({ type: 'travel', zone })
Server: prüft Ziel, Weg, Stufe → hängt den Spieler in die andere Zone um
        → schickt `zone_changed` mit Position, Übergängen und Selbstbild
Client: baut die Welt neu (Terrain, Gegner, Licht, Wetter, Karte)
```

### Regeln (serverseitig, nicht im Client)

| Fall | Antwort |
|---|---|
| Zone existiert nicht | `unknown_zone` |
| Kein Übergang dorthin | `no_route` |
| Empfehlungsstufe mehr als 2 über dem Spieler | `level_too_low` (mit `required`) |
| Schon dort | `already_there` |
| Im Verlies | `in_instance` |
| Tot | `dead` |

Die zwei Stufen Nachsicht sind Absicht: Wer Stufe 8 ist, darf nach Dunkelgrund
(Empfehlung 10) — die Empfehlung ist ein Hinweis, keine Mauer.

### Wo man ankommt

Am **Rückweg** der Zielzone, zwei Einheiten von der Grenze weg. Sonst löst die
nächste Bewegung sofort wieder eine Reise aus.

## 5. Der Stand überlebt das Ausloggen

`characters.zone_id` (neue Spalte, per Migration) speichert die Zone. Wer in
Frostmark ausloggt, wacht in Frostmark auf. Ohne diese Spalte wäre jede Reise
nach dem nächsten Login verloren — der Fehler wäre erst nach einem Neustart
aufgefallen.

## 6. Was der Alpha-Ausbau an Fehlern gefunden hat

Alle sechs fand der Prüfstand, nicht der Mensch beim Spielen:

1. **`[net] unbekannte Nachricht: zone_changed`** — der Typ fehlte in
   `KNOWN_TYPES`. Der Client hätte den Zonenwechsel ignoriert.
2. **Client zählte ungelernte Berufe als gelernt.** `professions` enthält alle
   fünf Berufe (damit das Fenster sie anbieten kann); `Object.keys()` zählte sie
   alle. Folge: „Beruf gelernt" stand da, Sammeln scheiterte an `no_profession`.
   Jetzt gibt es `learned` und `learnedProfessions`.
3. **`MoveThrottle` schickte beim ersten Paket `dt: 400`** (Maximum), danach
   kurze Zeiten. Der Server erlaubte den Riesenschritt und lehnte den nächsten
   ab. Jetzt wird die gemessene Zeit geschickt, mindestens ein Tick.
4. **`priester_aldric` existierte im Client nicht** — der NPC heißt
   `priester_anselm`. Der Tempel war nie erreichbar.
5. **`eisfeste` hieß als Zonenpunkt `eisfestung`**, `schmiedestadt_vulk` hieß
   `schmiedestadt`. Die NPC-Zuordnung lief ins Leere, die Städte waren leer.
6. **Der Server schickte keinen Warennamen mehr** — nach dem Umbau auf
   `icon: null` fehlte im Test die Name-Prüfung; aufgefallen, weil die
   Paritätsprüfung anschlug.
7. **14 von 18 Gegnertypen hatten keine Beutetabelle** — Frostmark,
   Sonnenwüste und Glutkessel waren beuteleer. Jetzt hat jeder Typ eine, mit
   zonenpassenden Materialien; Weltbosse werfen garantierte legendäre Ausrüstung.
8. **`respawnPlayer` setzte fest auf `(2, 8)`** — den Ashenfall-Startpunkt. Wer
   in Frostmark starb, wäre an Koordinaten einer anderen Zone aufgewacht. Jetzt
   gilt `startPoint` der eigenen Zone.
9. **`enemy_died` geht an die ganze Zone, nicht nur an den Killer.** Der neue
   Loot-Test fing deshalb gelegentlich den Tod eines *anderen* Spielers ab —
   dessen `drops` sind leer, weil Beute nur dem Killer gehört. Der Test war
   fünf Läufe grün, dann rot; erst der `by`-Filter machte ihn stabil. Das ist
   keine Spieleigenheit, sondern ein Verhalten, das man beim Bauen von
   Client-Effekten kennen muss: Wer auf `enemy_died` hört, muss `by` prüfen.
10. **Die Karte beschriftete Übergänge mit `target.level`** — das Feld gibt es
   nicht, die Stufe steht in `recommendedLevel`. Ohne Stub-Test wäre jedes
   gesperrte Ziel als „Stufe undefined" erschienen.

## 7. Grenzen der Alpha (ehrlich)

- **Kein Browser-Durchlauf.** Der Prüfstand ersetzt WebGL und DOM. Farben,
  Layout, echte Maus-/Touch-Eingaben und die Bildrate sind ungeprüft. Die
  Reise ist über den Netzweg getestet, nicht über einen Klick auf der Karte.
- **Unity bleibt unkompiliert.** `NetClient` kennt `travel`/`zone_changed` mit
  DTOs, ein Unity-Zonenwechsel existiert nicht.
- **Kein Rucksack über Zonen hinweg getestet.** Inventar, Gold und Beute sind
  zonenunabhängig gespeichert; ein Test, der Gegenstände über eine Reise
  mitnimmt, fehlt.
- **Dropchancen sind gesetzt, nicht ausbalanciert.** Die Zahlen sind plausibel,
  aber niemand hat gemessen, wie lange man für ein volles Set braucht.
- **Kein Respawn-Timer.** Wer stirbt, steht sofort wieder auf — kein Warten,
  keine Strafe außer dem Weg zurück.
- **Gegner skalieren nicht mit der Gruppengröße** in der offenen Welt (nur in
  Instanzen).
- **Keine Wachstumsgrenzen pro Zone.** 28 Gegner in Ashenfall, 6 im Glutkessel —
  die Endgame-Zone ist dünn besetzt.
- **Kein Wetterwechsel pro Zone** über den Anfangszustand hinaus.
- **Die Karte zeichnet Übergänge**, aber ein Klick darauf reist nicht — man
  muss hinlaufen.

## 8. Tests

| Prüfung | Inhalt |
|---|---|
| `generate-zones.mjs --check` | Zonendaten aktuell? |
| `zone-tests.js` (22) | 5 Zonen, Startpunkt in den Grenzen, Rückwege, Erreichbarkeit, Gegnerdarstellung, NPC-Zuordnung, 8 E2E-Reisen, Respawn je Zone, Loot im Beutel, Beutetabelle für jeden Typ |
| `map-tests.mjs` (6) | Karte zeichnet (Canvas-Stub), Übergänge beschriftet, Stufe nur bei Sperre, keine `undefined`-Texte |
| `headless-boot.mjs` | Bewegung (3 Einheiten), Speed-Hack-Abwehr, Angriff (Schaden), Sammeln (Beruf + Material), Zonenwechsel (Sperre + Reise) |
| `protocol-parity-tests.mjs` | `zone_changed` im Unity-Client bekannt, `ZoneLink`-Felder |

Der Prüfstand meldet wörtlich:

```
✓ Bewegung: 3.0 von 3.0 Einheiten gelaufen
✓ Speed-Hack abgelehnt (Sprung um 2.4 statt 40)
✓ Angriff: 34 Schaden an Moorwolf
✓ Loot: Anhänger der Seele (angelegt), Wolfspelz (im Beutel)
✓ Tod und Respawn: 190/190 Leben, Zone ashenfall
✓ Sammeln: 1× ore_copper an node_c1
✓ Beruf gelernt: schmiedekunst
✓ Zonenwechsel: Dunkelgrund korrekt gesperrt (Stufe 10 nötig)
✓ Zonenwechsel: nach Stufenaufstieg in Dunkelgrund
```

Damit ist die Alpha-Schleife vollständig belegt: aufwachen, laufen, kämpfen,
Beute nehmen, sterben, wieder aufstehen, sammeln, Beruf lernen, handeln, reisen.
