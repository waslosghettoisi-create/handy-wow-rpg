# ETERNIA — Server-Protokoll & Betrieb

## Starten

```bash
cd ETERNIA/server
npm install
node bin/start.js                 # Port 8080, DB ./eternia.sqlite
PORT=9000 DB=/var/lib/eternia/db.sqlite node bin/start.js
npm test                          # 39 Tests
```

Für Produktion: TLS-Terminator (Caddy/nginx) davor, `systemd`-Unit, `pg_dump`-Backup-Job.
`ws://` nur im LAN-Entwicklung; im Store-Build ausschließlich `wss://`.

## Nachrichten (JSON, Feld `t` = Typ)

### Client → Server

| `t` | Felder | Zweck |
|---|---|---|
| `register` | `username`, `password` | Konto anlegen (3–20 Zeichen, a-z0-9_, Passwort ≥ 6) |
| `login` | `username`, `password` | Anmelden, liefert Token + Charakterliste |
| `resume` | `token` | Reconnect ohne Passwort |
| `create_character` | `name`, `cls` | Charakter. Klassen: `warrior` (Tank), `paladin` (Tank), `priest` (Heiler), `druid` (Heiler), `mage` (DPS), `warlock` (DPS), `rogue` (DPS), `hunter` (DPS) |
| `select_character` | `characterId` | Welt betreten |
| `move` | `x`, `z`, `dt` | Zielposition (Server prüft Geschwindigkeit) |
| `attack` | – | Grundangriff im 135°-Kegel |
| `skill` | `slot` 0–2 | Fähigkeit |
| `potion` | `kind` `hp`/`mp` | Trank |
| `equip` | `index` | Item aus Beutel anlegen |
| `quest_accept` | `quest` | Quest annehmen |
| `quest_complete` | `quest` | Quest abgeben (nur bei erfülltem Ziel) |
| `respawn` | – | Wiederbeleben |
| `chat` | `channel` `world`/`group`, `text` | Chat (Rate-Limit 400 ms) |
| `group_invite` | `name` | Spieler einladen (max. 5) |
| `group_leave` | – | Gruppe verlassen |
| `friend_add` | `name` | Freund hinzufügen |
| `ping` | – | Latenzmessung |

### Server → Client

| `t` | Inhalt |
|---|---|
| `welcome` | `token`, `account` |
| `characters` | Charakterliste |
| `entered_world` | `zone`, eigener Charakter |
| `snapshot` | Vollzustand: alle Spieler, alle Gegner, eigene Werte |
| `state` | 10×/s: Positionen/HP aller Spieler und Gegner |
| `self` | 10×/s: eigene HP/MP/XP/Gold/Cooldowns |
| `correction` | erzwungene Position (Anti-Cheat oder Wand) |
| `level_up`, `quest_progress`, `quest_completed`, `enemy_died` | Fortschrittsereignisse |
| `damaged`, `heal`, `potion`, `equipped` | Werteänderungen |
| `attack`, `skill`, `enemy_attack`, `boss_cast`, `boss_summon` | Kampfereignisse für VFX |
| `chat`, `group_update`, `friends` | Soziales |
| `error`, `action_rejected` | Ablehnungen mit Grund |

## Serverautoritative Regeln (im Code, nicht nur auf Papier)

| Regel | Ort | Wirkung |
|---|---|---|
| Maximalschritt = `speed · dt · 1.25` | `zone.js: movePlayer` | Speed-Hack → `correction` + `anticheat`-Event |
| Weltgrenze ±66 | `movePlayer` | Teleport aus der Zone unmöglich |
| Cooldown nach Server-Uhr | `useSkill` | Client kann nicht schneller casten |
| Manakosten nur serverseitig abgezogen | `useSkill` | kein „unendlich Mana" |
| Schaden/RNG serverseitig | `damageEnemy`, `killEnemy` | kein manipulierbarer Schaden |
| Loot nur serverseitig erzeugt | `rollLoot` in `killEnemy`/`completeQuest` | kein Item-Duping über den Client |
| Item-IDs nur serverseitig | `newItemId()` in `items.js` | Client kann keine Gegenstände erzeugen |
| Inventaraktionen geprüft | `invEquip`/`invUnequip`/`invMove`/`invSell`/`invDrop`/`invSplit` | Slot, Stufe, Platz, Menge, Gold |
| Beute-Duplikatschutz | `lootRegister` pro Charakter (persistiert) | Reconnect/wiederholte Anfragen erzeugen keine Duplikate |
| Beutel-Überlauf | `toMailbox()` statt Verlust | nichts verschwindet, Abholung nur mit Platz |
| Quest-Abgabe nur bei erfülltem Ziel | `completeQuest` | kein Quest-Skip |
| Positionsspeicherung beim Verlassen | `cleanupSocket` | kein Fortschrittsverlust |

## Betrieb

- **Zonen**: 1 Prozess = 1 Zone (`ashenfall`). Weitere Zonen = weitere Prozesse + Gateway.
- **Skalierung**: Zustand ist pro Zone im Speicher; horizontal über Zonen-Sharding.
- **Backups**: SQLite `VACUUM INTO` oder PostgreSQL `pg_dump`, stündlich + täglich, extern gelagert.
- **Monitoring**: `/health`-Endpunkt ist **noch nicht** implementiert (offener Punkt).
- **Logs**: strukturiert über `log(kind, msg)`; Audit-Tabelle in der DB.
- **Sicherheit im Betrieb**: TLS, Token-TTL 7 Tage, Bans über `accounts.banned`, Rate-Limits.

## Dungeon-Protokoll (Zyklus 3)

Neun Client-Nachrichten (`dungeon_list`, `dungeon_create`, `dungeon_info`, `dungeon_ready`,
`dungeon_start`, `dungeon_leave`, `dungeon_abandon`, `dungeon_progress`, `dungeon_lfg*`,
`dungeon_automatch`) und 29 Server-Ereignisse. Vollständige Liste mit Feldbedeutung:
`docs/07_DUNGEONS_UND_INSTANZEN.md`, Abschnitt 7.

Server-Regeln, die nur der Server kennt:
- Instanz-Isolation: `canTarget()` vergleicht `player.instanceId` mit `enemy.instanceId`.
- Nur der Leader darf starten und abbrechen.
- Belohnungen: genau einmal pro Instanz und Charakter (`dungeon_rewards`-Primärschlüssel),
  zusätzlich `rewarded`-Register pro Gegner.
- Disconnect behält die Mitgliedschaft (Fortschritt), erst `dungeon_leave`/`group_leave`
  entfernt sie.

## Bekannte Lücken

1. Kein `health`-Endpunkt, kein Metrik-Export.
2. Nur WebSocket (TCP). Für kompetitives PvP ist UDP/ENet nötig (Phase 6).
3. Keine Client-Prediction → bei 100 ms Latenz fühlt sich Bewegung leicht verzögert an.

5. Kein Handels-/Auktionshaus-Endpunkt.
6. Postfach hat keine Obergrenze (wächst unbegrenzt) — Deckel z. B. 200 Einträge vorgesehen.
7. Gruppenloot-Reichweite ist fest 40 m (keine Zonen-/Instanzlogik).
