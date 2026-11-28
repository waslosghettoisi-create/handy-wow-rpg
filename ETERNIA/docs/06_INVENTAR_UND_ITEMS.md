# ETERNIA · Inventar, Items und Loot

Diese Datei beschreibt das in diesem Zyklus gebaute Item- und Inventarsystem:
Datenmodell, Server-Autorität, Client-Oberfläche, Tests und die Grenzen.

**Grenze vorweg:** Alles hier ist Code. Der Server-Teil ist ausgeführt und getestet
(101 Tests). Der Unity-Teil ist **nicht kompiliert** — in dieser Umgebung gibt es kein
Unity 6 und keinen Android-/iOS-Build. Es wurden keine Assets erfunden.

---

## 1. Datenmodell (`server/src/items.js`)

Ein Gegenstand hat genau diese Felder (identisch im C#-DTO `Data/ItemData.cs`):

| Feld | Bedeutung |
|---|---|
| `itemId` | eindeutige ID, serverseitig erzeugt (`i` + Zähler/Zufall) |
| `defId` | Vorlagen-ID bei Stapelware (`wolf_pelt`); bei Ausrüstung `null` |
| `name`, `description` | Anzeigename, Flavor-Text |
| `kind` | `equipment` \| `material` \| `consumable` |
| `type` | `weapon` \| `armor` \| `trinket` |
| `slot` | `weapon, helm, chest, gloves, legs, boots, ring, amulet` |
| `rarity` | `common, uncommon, rare, epic, legendary, mythic` |
| `tier` | Raritätsstufe 0–5 |
| `ilvl` | Itemlevel |
| `levelReq` | `max(1, floor(ilvl * 0.5))` — halbes Itemlevel, damit Drops tragbar bleiben |
| `damage`, `armor` | direkte Kampfwerte |
| `strength`, `intelligence`, `agility`, `stamina` | Attribute |
| `crit` | kritische Trefferchance als Dezimalwert (0.02 = 2 %) |
| `sellValue` | Verkaufswert in Gold |
| `stackSize`, `count` | Stapelgröße und aktuelle Menge |
| `iconId` | Referenz auf `Resources/Icons/Items/<iconId>.png` |
| `maxDurability`, `durability` | Haltbarkeit (Ausrüstung); 0 = halbe Wirkung |
| `affixes[]` | Zusatzwerte (`{k, v}`) |

Formeln, die Client und Server **identisch** rechnen müssen:

```
statBudget = (6 + ilvl*2.4) * rarityMult
rarityMult = common 1.0 · uncommon 1.3 · rare 1.7 · epic 2.2 · legendary 3.0 · mythic 3.8
ATTRIBUTE_SCALING = { damagePerStrength 0.4, damagePerIntelligence 0.3, damagePerAgility 0.3,
                      primaryBonus 0.6, healthPerStamina 6, manaPerIntelligence 3,
                      critPerAgility 0.0009, armorPerAgility 0.2 }
```

Parität wird automatisch geprüft: `tools/csharp-logic-tests.mjs` liest die Konstanten
**aus den C#-Dateien** (Klassenbasis + Primärattribut) und vergleicht 960 Stichproben (8 Klassen × Level 1–100 × Zufallssets)
gegen `deriveStats()` des Servers.

## 2. Server-Autorität

Grundsatz: **Der Client kann keine Items erzeugen, verändern oder besitzen.**
Er sendet Absichten, der Server entscheidet.

| Nachricht (Client → Server) | Wirkung |
|---|---|
| `inv_equip {index}` | Item aus dem Beutel anlegen (Slot, Stufe, Klasse geprüft) |
| `inv_unequip {slot}` | ablegen; schlägt fehl, wenn kein Platz (`bag_full`) |
| `inv_move {from,to}` | Plätze tauschen/verschieben |
| `inv_split {index,count}` | Stapel teilen |
| `inv_drop {index}` | wegwerfen |
| `inv_sell {index}` / `inv_sell_equipped {slot}` | verkaufen (Gold serverseitig) |
| `inv_sort`, `inv_filter {filter}` | Sortierung/Filter (Serversicht) |
| `inv_use {index}` | Verbrauchsgegenstand benutzen |
| `inv_repair` | Ausrüstung reparieren (Goldkosten) |
| `inv_refresh` | erneute Synchronisierung anfordern |
| `mailbox_view`, `mailbox_claim {itemId}`, `mailbox_claim_all` | Postfach |

| Nachricht (Server → Client) | Inhalt |
|---|---|
| `inventory` | vollständige Sicht: `equipment`, `bag[48]`, `usage`, `stats`, `equipmentSlots` |
| `equipped`, `unequipped` | Ereignis inkl. neuer Serverwerte |
| `item_gained`, `item_equipped`, `item_sold`, `repaired` | Einzelereignisse für Toasts |
| `bag_full` | Beutel voll → Gegenstand liegt im Postfach |
| `mailbox`, `mailbox_claimed` | Postfach-Inhalt / Abholung |
| `group_loot` | Gruppenbeute (Liste der Gegenstände) |
| `durability_broken` | Ausrüstung zerbrochen (Wirkung halbiert) |
| `action_rejected` | mit `reason` (`level_too_low`, `bag_full`, `wrong_slot`, …) |

Regeln, die **nur** der Server kennt und durchsetzt:

* Stufenanforderung beim Anlegen (`levelReq`).
* Slot-Zuordnung (ein Helm kann nicht in die Waffenzeile).
* Beutelgröße 48; Überlauf geht ins **Postfach**, nichts wird gelöscht.
* Stapelgrenzen je Material.
* Gold beim Verkauf/Reparieren (kein negativer Kontostand).
* Haltbarkeit sinkt bei Tod (−10), unter 0 wirkt der Gegenstand halb.
* Item-IDs werden ausschließlich serverseitig vergeben.

### Duplikatschutz

Jede Beute hat eine **Quellenkennung** (`enemy:<id>` bzw. `enemy:<id>:<charId>` für
Gruppenmitglieder). `grantLootItem()` prüft `player.lootRegister` und verwirft eine
zweite Vergabe derselben Quelle. Das Register wird mitgespeichert, übersteht also
Reconnect und Serverneustart. Wiederholte Anfragen erzeugen keine Duplikate.

### Gruppenloot

`ZoneServer.grantGroupLoot()` vergibt an jedes Gruppenmitglied **in der Zone**
(max. 40 m Entfernung zur Beute, nicht tot) unabhängig gewürfelte Beute
(personal loot) und meldet sie per `group_loot`. Kein gemeinsames Register:
niemand kann einem anderen die Beute wegnehmen. Ohne Gruppen-Haken bleibt das
Einzelspieler-Verhalten unverändert.

### Persistenz

SQLite, Tabelle `characters` mit `inv_json`, `mailbox_json`, `loot_json`.
`store.migrate()` ergänzt fehlende Spalten ohne Datenverlust. Beim Laden erkennt
`migrateLegacyInventory()` alte Spielstände (Prototyp: `{weapon, armor, amulet}` +
flache Liste) und übersetzt sie: `armor → chest`, Werte werden auf das neue Schema
abgebildet, jedes Alt-Item bekommt eine neue `itemId`.

## 3. Unity-Client

| Datei | Aufgabe |
|---|---|
| `Data/ItemData.cs` | DTOs: `ItemData`, `InventoryView`, `EquipmentView`, `StatBlockView`, `BagUsage` |
| `Inventory/InventoryModel.cs` | Zustand + Filter/Sortierung/Blocksgründe; sendet nur Aufträge |
| `Inventory/TooltipBuilder.cs` | deutscher Tooltiptext, Vergleichsblock, Bestätigungstexte |
| `Inventory/IconLibrary.cs` | lädt `Resources/Icons/Items/<iconId>.png`, Platzhalter + Warnung bei fehlendem Asset |
| `Inventory/ItemSlotButton.cs` | Beutelplatz: Tippen, Doppeltippen, Langdruck (0,45 s), Ziehen |
| `Inventory/EquipmentSlotButton.cs` | Ausrüstungsslot mit Rarerahmen, Stufen-/Kaputt-Markierung |
| `Inventory/StatsBar.cs` | 8 Slots + Serverwerte (Schaden, Leben, Mana, Rüstung, Krit) |
| `UI/InventoryPanel.cs` | vollständiges Panel: Raster, Detailkarte, Aktionen, Filter, Sortieren |
| `UI/ConfirmDialog.cs` | Sicherheitsabfrage (Bestätigen getrennt von Abbrechen, Auto-Abbruch 12 s) |
| `UI/MailboxPanel.cs` | Postfach-Liste mit Einzel-/Sammelabholung |
| `Combat/AttributeRules.cs` | Vorschau-/Vergleichsrechnung, identisch zum Server |
| `Combat/ClassBaseStats.cs` | Klassenbasiswerte (= `config.js`) |

**Touch-Bedienung:** kurzer Tipper wählt aus, Doppeltippen schließt die Detailkarte,
Langdruck (0,45 s) löst die Schnellaktion aus (Ausrüsten/Benutzen), Ziehen verschiebt
innerhalb des Beutels (Raycast mit Rechteck-Fallback).

**Sicherheit:** Verkaufen und Wegwerfen laufen ausschließlich über den
Bestätigungsdialog. Fehlt der Dialog in der Szene, wird die Aktion **nicht** ausgeführt
(Log-Warnung) — kein stilles Durchwinken.

## 4. Tests (alle ausführbar, Stand dieses Zyklus)

| Suite | Ergebnis | Inhalt |
|---|---|---|
| `server/tests/run-tests.js` | **43/43** | Kern: Formeln, Zone, Kampf, KI, Boss, Auth, DB, 2-Client-E2E, Stufenanforderung, 48 Plätze |
| `server/tests/inventory-tests.js` | **61/61** | Item-Modell/Validierung, Inventar-Ops, Ausrüstung+Wirkung, Verkauf/Verbrauch/Überlauf, Loot+Duplikate, Zonen-Aktionen, Gruppenloot, Persistenz/Migration, WebSocket-E2E, Manipulationsversuche, Reconnect |
| `tools/verify-formulas.mjs` | **13/13** | C#↔JS-Formelparität (XP, Rüstung, Krit, Stats, Item-Score) |
| `tools/csharp-logic-tests.mjs` | **7/7** | Attributkonstanten, Klassenbasis + Rollen (8 Klassen), 960 Stichproben, Kaputt-Halbierung, Vergleichsfunktion |
| `tools/lint-csharp.mjs` | ok | 30 Dateien, 95 Typen, keine strukturellen Fehler |

Sammellauf: `cd ETERNIA && npm test` (bzw. `node tools/run-all-tests.mjs`).

## 5. Was hier **nicht** ausgeführt wurde

* **Keine Unity-Kompilierung.** Der C#-Code ist syntaktisch geprüft (Klammern,
  Namespaces, doppelte Typen, Szenen-GUIDs), aber nie von Roslyn/Unity übersetzt.
* Keine PlayMode-/EditMode-Tests, keine UI-Prefab-Prüfung (Szenen sind nicht im Repo).
* Kein APK/AAB, kein iOS-Build, kein Gerätetest.
* **Keine Icon-Assets** — `IconLibrary` lädt `Resources/Icons/Items/*.png`; die Dateien
  existieren nicht und werden durch einen sichtbaren Platzhalter ersetzt (mit Warnung).

## 6. Nächster Schritt

1. Unity 6 öffnen, Projekt kompilieren, Fehler beheben (erwartbar: Kleinigkeiten in
   `InventoryPanel`-Feldzuweisungen).
2. Szene `Arena` mit `InventoryPanel` + 48 `ItemSlotButton` + `ConfirmDialog` +
   `MailboxPanel` bestücken und Felder im Inspector verbinden.
3. Icons nach `Assets/Resources/Icons/Items/` legen (Namensschema = `iconId`).
4. Gerätetest: Langdruck/Ziehen auf echtem Touchscreen kalibrieren.
5. Danach: Auktionshaus und Berufe auf demselben Item-Modell aufsetzen.
