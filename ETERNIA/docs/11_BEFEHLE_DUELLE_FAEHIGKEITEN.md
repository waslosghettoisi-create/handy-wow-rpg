# ETERNIA — Befehle, Duelle und Fähigkeiten

> Zyklus 11. Ziel war „alles, was World of Warcraft auch hat" — nicht jedes
> Pixel, sondern jede **Funktion**, die man in den ersten Tagen vermisst.
> Jede Aussage hier ist durch einen Test belegt oder als *nicht umgesetzt*
> markiert. `node tools/run-all-tests.mjs` → 25 Suiten, 335 Prüfungen.

## 1. Warum die Befehle auf dem Server liegen

In World of Warcraft ist `/who` ein Fenster, `/invite` eine Einladung und
`/duel` ein Kampf. Alle drei lesen oder ändern Zustand. Im Client wäre das
eine Behauptung — jeder mit einem Debugger könnte sich Spielerlisten bauen,
die es nicht gibt, oder sich selbst zum Gruppenanführer machen.

Deshalb:

```
Client tippt „/wer"  →  {t:'cmd', line:'/wer'}  →  Server entscheidet
                     ←  {t:'system', text:'2 Spieler online …'}
```

Der Client kennt **keine** Befehlsliste mehr. Er schickt die Zeile und zeigt,
was zurückkommt. Damit ist dieselbe Regel eingehalten wie bei Preisen, Zonen
und Beute: eine Wahrheit, sie liegt beim Server.

**44 Befehle, 79 Kurzformen** in `server/src/commands.js` — an einer Stelle,
mit Aliassen, und jede mit einer Erklärung (`/hilfe <befehl>`).

## 2. Die Befehle

### Chat
| Befehl | Kurzform | Wirkung |
|---|---|---|
| `/welt <Text>` | `/world`, `/1` | an alle |
| `/lokal <Text>` | `/say`, `/s` | nur Spieler in Sichtweite (25 m) |
| `/gruppe <Text>` | `/g`, `/p` | an die eigene Gruppe |
| `/flüstern <Name> <Text>` | `/f`, `/whisper`, `/tell` | privat, mit Ignorier-Prüfung |
| `/antworten <Text>` | `/r`, `/reply` | an den letzten Flüsterer |

`/lokal` ist neu: Der Server schickt die Nachricht nur an Spieler im Umkreis
von 25 Einheiten — nicht an die Zone. „Sagen" heißt sagen, nicht rufen.

### Gruppe
`/einladen` · `/verlassen` · `/werfen <Name>` (nur Anführer) · `/anführer <Name>`
Alle prüfen die Rolle serverseitig. `/werfen` eines Nicht-Mitglieds ist ein
Fehler, keine stille Nichtaktion.

### Soziales
`/freund` · `/freunde` · `/entfreunden` · `/ignorieren` · `/entignorieren`

Die Freundesliste zeigt **online und offline getrennt** (`●`/`○`) mit Stufe
und Zone. Ignorieren wirkt in beide Richtungen: Wer ignoriert ist, kann nicht
flüstern — und wer ignoriert hat, bekommt es gesagt, statt zu schweigen.

### Kampf
`/duell <Name>` · `/annehmen` · `/abgelehnt`

### Welt
`/wer` · `/zeit` · `/zufall [min] [max]` · `/töten` · `/zeit_gespielt`
`/karte` `/beutel` `/charakter` … (16 Fenster) · `/tanz` `/winken` `/verbeugen`
`/hilfe` · `/kommandos` (Tastenbelegung) · `/abmelden`

## 3. Duelle

Ein Duell ist der Zweikampf, den zwei Spieler an einer Wegkreuzung machen —
kein Arenateam, kein offenes PvP.

```
/duell Brann   →  Brann bekommt eine Forderung (30 s gültig)
/annehmen      →  3 s Vorbereitung, dann Kampf
Tod / Zonenwechsel / 15 min  →  Ende
```

Regeln, die im Code stehen (`server/src/duels.js`) und nicht in der Anzeige:

| Regel | Wert | Warum |
|---|---|---|
| Nur dieselbe Zone | hart | Ein Duell über Zonen hinweg ist kein Duell |
| Vorbereitung | 3 s | Niemand wird überrascht |
| Schadensfaktor | 0,6 | Sonst endet ein Duell in zwei Schlägen |
| Forderung gültig | 30 s | Offene Forderungen dürfen nicht stapeln |
| Höchstdauer | 15 min | Zeitablauf = kein Sieger, kein Verlust |
| Verlust | keiner | Kein Gold, keine Gegenstände, keine Stufe |
| Zone verlassen | Niederlage | Sonst wäre Flucht eine Taktik |

Schaden läuft durch `hurtPlayerByPlayer` → `hurtPlayer`. Rüstung, Schilde und
Talentboni gelten also **genau wie gegen Gegner** — es gibt keinen zweiten
Rechenweg, der irgendwann auseinanderläuft.

`canAttackPlayer` entscheidet an einer Stelle, wer wen schlagen darf: Duell,
PvP-Zone (Glutkessel) oder Arenainstanz. Außerhalb davon ist Spielerschaden
unmöglich — nicht „abgeraten".

## 4. Fähigkeiten

Vorher hatte jede Klasse **drei** Fähigkeiten (24 insgesamt). Nach zehn
Minuten war das Spiel kämpferisch ausgeschöpft. Jetzt sind es **sechs je
Klasse — 48 Fähigkeiten**, alle mit Server-Effekt.

### Leistenbelegung

| Taste | Slot | Inhalt |
|---|---|---|
| 1 | – | Grundangriff |
| 2–4 | 0–2 | Klassenfähigkeiten 1–3 |
| 5 | 3 | **Talentfähigkeit** (aus dem Talentbaum) |
| 6–7 | 4–5 | Klassenfähigkeiten 4–5 |
| H / J | – | Heiltrank / Manatrank |
| 8 | – | frei |

Slot 3 ist dem Talent vorbehalten — im Server (`ZoneServer.skillAt`) und im
Client (`castSlot`) identisch. Das ist der Punkt, an dem Client und Server
gern auseinanderlaufen; ein Test vergleicht beide Listen inklusive Kosten und
Abklingzeiten.

### Neue Fähigkeiten (Auszug)

| Klasse | Neu |
|---|---|
| Krieger | Sturmangriff, Zerfleischen, Zerschmettern |
| Paladin | Zornhammer, Göttlicher Schild, Lichtblitz |
| Magier | Frostblitz, Arkane Intelligenz, Pyroschlag |
| Hexenmeister | Furcht, Feuerbrand, Seelenernte |
| Priester | Machtwort: Schild, Bannen, Heiliges Feuer |
| Druide | Zorn, Zerfetzen, Nachwachsen |
| Schurke | Finsterer Stoß, Entrinnen, Ausweiden |
| Jäger | Schlangenbiss, Aspekt des Geparden, Todeskommando |

Alle benutzen die vorhandenen Bausteine (`damageEnemy`, `healPlayer`, Buffs,
DoTs) — kein neuer Schadensweg.

## 5. Was die Tests gefunden haben

Auch dieser Zyklus war kein gerader Weg. Die Fehler, die nur ein Prüfstand
zeigt:

1. **Der Client sendete `//hilfe`.** Der Prüfstand tippte `/hilfe`, der
   Client-Test hängte noch einen Schrägstrich an. Zwei Stellen normalisieren
   jetzt (Client und Server).
2. **`reg.run()` erwartet die Zeile ohne Schrägstrich** — der Server gab sie
   mit. Jeder Befehl wäre „unbekannt" gewesen.
3. **Fehler im Befehlshandler waren unsichtbar.** `QUIET=1` schluckte auch
   `handler_error`; ein Absturz sah aus wie „keine Antwort". Jetzt schreibt
   der Dev-Server Fehler immer auf stderr.
4. **Der zweite Spieler stand in einer anderen Zone.** Ashenfall war voll, der
   Duell-Probe-Client landete anderswo — `same_zone` ist die richtige Antwort,
   aber die Fehlermeldung im Test war leer. Jetzt holt der Prüfstand beide
   zusammen und sagt, was der Server geantwortet hat.
5. **`/i` fehlte.** In WoW ist `/i` der Beutel. Der Alias-Test hat es gefunden,
   nicht ein Spieler.
6. **`skillAt(6)` lieferte eine Fähigkeit** — es gibt keinen siebten Platz.
   Jetzt ist der Bereich 0–5 hart begrenzt.
7. **`enemy_died` geht an die ganze Zone, `duel_*` an beide Beteiligten.** Zwei
   verschiedene Zustellregeln in einem Spiel — beide richtig, aber man muss sie
   kennen. Steht jetzt in `docs/10`.

## 6. Grenzen (ehrlich)

- **Unity wertet die neuen Nachrichten nicht aus.** `NetProtocol.cs` und
  `NetClient.cs` kennen alle 11 neuen Typen mit DTOs und Events, aber es gibt
  kein Unity-Chatfenster und keine Duellanzeige. Bekannt ≠ umgesetzt.
- **Keine Emote-Animation.** Der Server schickt Art und Position, der Client
  zeigt eine Meldung. Figuren tanzen nicht.
- **Ignorierliste ist nicht persistent.** Sie lebt im Speicher und ist nach
  einem Serverneustart weg. Freunde und Duelle-Zähler liegen dagegen in der
  Datenbank (`deaths`, `duels_won`, `duels_lost`).
- **Kein Auktionschat, kein Handelsfenster, kein Makro-System.** Drei Dinge aus
  WoW, die hier bewusst fehlen: Ein Handel zwischen Spielern braucht eine
  Bestätigung und ein Betrugsmodell; Makros brauchen eine Sandbox.
- **`/abmelden` fragt nicht nach.** Der Befehl geht sofort zur
  Charakterauswahl — in WoW kommt eine Sicherheitsabfrage.
- **Keine Erfolge für Duelle.** Der Zähler existiert, ein Achievement nicht.

## 7. Tests

| Prüfung | Inhalt |
|---|---|
| `command-tests.js` (29) | 44 Befehle ausführbar, 79 Aliase lösen auf, jede Antwort nicht leer, Duelle (Forderung, Countdown, Tod, Flucht, Timeout, Dämpfung), 48 Fähigkeiten mit Server-Effekt, Client↔Server-Deckung |
| `run-tests.js` (44) | u. a. alle 40 Klassenslots laufen fehlerfrei, Leistenbelegung fixiert |
| `headless-boot.mjs` | `/hilfe`, `/wer`, `/zufall`, `/zeit`, `/beutel`, unbekannter Befehl, Flüstern, `/r`, Duell mit zweitem echten Spieler inkl. Schaden und Sieger |
| `protocol-parity-tests.mjs` | 11 neue Nachrichtentypen im Unity-Client bekannt, keine doppelten `case`-Labels |
| `lint-csharp.mjs` | 48 Dateien, 200+ Typen strukturell geprüft (nicht kompiliert) |
