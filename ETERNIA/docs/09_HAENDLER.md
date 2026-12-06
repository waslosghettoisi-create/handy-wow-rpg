# ETERNIA — Händler, Preise und das Händlerfenster

> Stand: achter Entwicklungszyklus.
> Jede Aussage hier ist durch einen Test in diesem Repo belegt oder ausdrücklich als
> *nicht ausgeführt* markiert. Ausführen: `node tools/run-all-tests.mjs`.

## 1. Warum der Server die Preise führt

Der Händler ist die erste Stelle im Spiel, an der **Geld in beide Richtungen**
fließt. Genau dort ist ein Client, der rechnet, gefährlich:

| Was der Client früher tat | Was daraus folgte |
|---|---|
| Preis aus `data/items.js` (`value`) berechnet | Brot kostete im Fenster 4 Gold, der Server buchte 3 ab |
| Rabatt aus `game.reputation[...].discount` gelesen | Feld existiert nicht → Rabatt immer 0, Anzeige log |
| Sortiment aus `data/npcs.js` gezeichnet | enthielt `ironSword`, `healingPotion`, `blessing` — Kennungen, die es nicht gibt |
| Verkaufserlös selbst geschätzt | `sellValue × Stückzahl` statt halber Wert eines Stücks |
| Gold nach dem Klick sofort abgezogen | Anzeige eilte der Serverantwort voraus |

Heute gilt: **`vendor_view` ist die einzige Quelle für Sortiment und Preis.** Das
Fenster zeigt vor der Antwort „Sortiment wird geladen …" statt geratener Zeilen.

## 2. Wo die Zahlen stehen

```
server/src/items.js#STACKABLES     Name, Icon, rarity, stackSize, use   ← Definition
server/src/vendors.js#WARES        Grundpreis                            ← Preis
server/public/game/data/items.js   Anzeige im Client (value, icon, desc) ← Spiegel
```

Der Preis steht damit an zwei Stellen, und das ist Absicht: Der Client braucht
eine Zahl, bevor der Server antwortet (Tooltip, Inventarverkauf). Damit die
beiden nicht auseinanderlaufen, prüft `server/tests/vendor-tests.js`:

- jeder `WARES`-Eintrag hat eine Client-Definition, und `value` stimmt überein,
- jede Client-Definition einer Ware existiert auch serverseitig,
- kein NPC-Sortiment nennt eine Kennung, die es in `items.js` nicht gibt.

Diese drei Tests sind der Grund, warum die Preise in diesem Zyklus **auf die
Clientwerte angeglichen** wurden (`bread` 3 → 4, `torch` 6 → 3, `waterskin`
4 → 8 …). Die Alternative — Clientwerte auf Serverpreise ziehen — hätte
dieselbe Klasse von Fehlern nur verschoben: `data/items.js` speist auch
Tooltips und den Inventarverkauf.

## 3. Händler und Sortiment

| Kennung | Name | Art | Fraktion | Sortiment |
|---|---|---|---|---|
| `haendlerin_lena` | Händlerin Lena | Kramladen | zunft | Brot, Wasserschlauch, Fackel, Seil, Elixier der Regeneration, Elixier des Manas |
| `schmied_halvar` | Schmied Halvar | Schmied | zunft | Reparaturset, Wetzstein, Seil |
| `kraeuterfrau_ida` | Kräuterfrau Ida | Kräuterladen | zunft | beide Elixiere, Gegengift, Silberblatt |
| `wirt_boris` | Wirt Boris | Taverne | zunft | Krug Bier, Eintopf, Brot |
| `priester_aldric` | Priester Aldric | Tempel | kirche | Weihwasser, Elixier der Regeneration |

**Fünf** Händler, **15** Waren. Weitere NPCs mit `shop`-Feld in `data/npcs.js`
haben serverseitig kein Sortiment — sie öffnen ein leeres Fenster mit dem
Hinweis „Dieser Händler hat gerade nichts". Das ist ehrlich, aber eine Lücke:
Für Trollfurt, Eisfeste, Sandhafen und Schmiedestadt fehlen Händlerdaten.

## 4. Rechnen

```
Preis      = max(1, round(Grundpreis · (1 − Rabatt)))
Rabatt     = Rufstufe der Fraktion → 0 / 5 / 10 / 15 / 25 %
             (contracts.js#factionDiscount, gestaffelt nach Rang, nicht linear)
Kaufbetrag = Preis · Menge
Menge      = 1 … 20 (MAX_BUY_AMOUNT), zusätzlich auf stackSize begrenzt
Verkauf    = floor(sellValue) · Stückzahl        (ein Beutelplatz)
```

Der Rabatt springt also in Stufen: 1 500 Ruf geben noch nichts, 3 000 Ruf
5 %. Das ist bewusst so — ein linearer Rabatt hätte schon bei den ersten
Aufträgen den halben Laden verbilligt.

`MAX_BUY_AMOUNT` verhindert, dass ein Klick den Beutel flutet; die
`stackSize`-Grenze verhindert, dass ein Stapel überläuft. Beides wird
serverseitig geprüft, nicht nur im Fenster.

## 5. Ablauf einer Nachricht

```
Client: sendAction({ type: 'buyItem', vendorId, itemId, amount })
        → main.js#INTENTS.buyItem → { t: 'vendor_buy', vendorId, wareId, amount }
Server: case 'vendor_buy' → vendors.js#buy() prüft Händler, Ware, Menge, Gold,
        Beutelplatz → bucht ab, lagert ein, markiert settleDirty
        → { t: 'vendor_bought', count, price, total, gold, vendor, item,
            inventory, you, vendor: <neue Ansicht> }
Client: main.js setzt Inventar, Gold und Sortiment neu, ui/vendor.js#onBought
        meldet den Kauf und zeichnet das Fenster neu.
```

Der Client schickt **nie** einen Preis mit. Ein manipulierter `price` im Paket
wird ignoriert — geprüft in „E2E: Manipulationsversuch mit falschem Preis".

## 6. Das Fenster (`ui/vendor.js`)

- **Drei Reiter:** Kaufen, Verkaufen, Rückkauf (Rückkauf ist reine Anzeige der
  letzten fünf Verkäufe; der Server kennt keinen Rückkauf, die Ware ist weg).
- **Mengenwahl:** ×1, ×5, ×10 — begrenzt auf `stackSize` der Ware.
- **Preiszeile je Ware:** Preis · Stapelgröße · Rabatt (nur wenn > 0).
- **Knopf „Zu teuer":** deaktiviert, sobald `Gold < Preis · Menge`.
- **Verkaufsseite:** ein Beutelplatz = ein Verkauf, Erlös `sellValue · Anzahl`.

### Zwei Fehler, die der Prüfstand gefunden hat

1. **Stilles Nichts.** Vor der ersten Serverantwort zeichnete das Fenster die
   Clientliste. Ein Klick auf eine erfundene Ware endete in
   `action_rejected: unknown_ware` — ohne sichtbare Erklärung.
2. **Falsches Fenster neu gezeichnet.** `refresh('vendor')` suchte ein Fenster
   mit der Kennung `vendor`; die offenen heißen `vendor-<npcId>`. Nach einem
   Kauf blieb das Fenster daher auf dem alten Goldstand. Behoben über
   `ui.refreshByPrefix('vendor-')`.

## 7. Tests

`server/tests/vendor-tests.js` — **28 Tests**:

| Bereich | Geprüft |
|---|---|
| Daten | jede Ware hat eine Definition, jeder Preis ist positiv und ganzzahlig |
| Preise | Rufstufen senken den Preis, nie unter 1 Gold, fremde Fraktion ohne Rabatt |
| Kauf | Abbuchung exakt, zu wenig Gold, voller Beutel, Menge 0/negativ/riesig/Kommazahl |
| Stapel | ein Stapel pro Ware, Nachkauf füllt auf, `stackSize`-Grenze |
| Ansicht | `vendorView` mit Preisen, Kaufbarkeit, unbekannter Händler → `null` |
| Abgleich | Clienttabelle ↔ Serverpreise, Client kennt jede Ware, NPC-Sortimente ohne Fantasiekennungen |
| E2E | Sortiment, Kauf, Verkauf, Manipulation, unbekannter Händler, Ware außerhalb des Sortiments, Reconnect |

`tools/headless-boot.mjs` bedient das **Fenster** (Klick auf „Kaufen"), nicht nur
die Serveraktion: Es prüft, dass die Zahl der Warenzeilen dem Server-Sortiment
entspricht und dass der angezeigte Preis der Serverpreis ist
(„Preisbindung: Fenster zeigt 3 Gold (Clienttabelle hätte 4 gesagt)").

`tools/protocol-parity-tests.mjs` prüft, dass `VendorView` im Unity-Client
dieselben Felder liest, die `vendors.js#vendorView` schreibt, und dass das
Kauffeld auf beiden Seiten `wareId` heißt.

## 8. Grenzen

- **Nicht im Browser angesehen.** Der Prüfstand ersetzt WebGL und DOM; Farben,
  Layout und echte Klicks mit Maus/Touch sind ungeprüft.
- **Unity-Panel unkompiliert.** `NetClient` kennt die Händlernachrichten, ein
  Unity-Händlerfenster gibt es nicht.
- **Kein Rückkauf.** Der Reiter zeigt nur, was verkauft wurde; zurückkaufen
  lässt sich nichts.
- **Kein Ruhestand/keine Begrenzung.** Sortimente sind statisch, es gibt keinen
  Nachschub und keinen Wettbewerb zwischen Spielern.
- **Nur fünf Händler.** Die übrigen Städte haben keine Händlerdaten.
