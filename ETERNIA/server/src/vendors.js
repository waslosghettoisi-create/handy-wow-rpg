/**
 * ETERNIA · server/src/vendors.js
 *
 * Händler: Warenkatalog, Preise, Kauf und Verkauf.
 *
 * Bis hierher hatte der Client ein vollständiges Händlerfenster, aber keinen
 * Server dahinter — `buyItem` landete im Nichts. Dieses Modul schließt die
 * Lücke. Grundsätze:
 *
 *  - **Der Server bestimmt den Preis.** Der Client darf ihn anzeigen, aber
 *    nicht mitschicken; sonst könnte man sich alles für 1 Gold kaufen.
 *  - **Der Server bestimmt das Sortiment.** Welcher Händler was führt, steht
 *    hier — nicht in den NPC-Daten des Clients, die nur der Anzeige dienen.
 *  - **Ruf senkt Preise, aber gedeckelt.** Der Rabatt kommt aus
 *    `contracts.js#factionDiscount` und ist auf 25 % begrenzt.
 *  - **Verkaufen bleibt beim vorhandenen Weg** (`zone.invSell`): Es gibt
 *    keinen Grund, dieselbe Regel zweimal zu schreiben.
 */
import { STACKABLES, newItemId } from './items.js';
import { factionDiscount } from './contracts.js';

/* =========================================================
   SORTIMENT
   ========================================================= */

/**
 * Kaufbare Waren: Kennung → Grundpreis in Gold.
 *
 * Name, Symbol, Stapelgröße und Wirkung stehen **einmal** in
 * `items.js#STACKABLES`; hier steht nur, was ein Händler dafür verlangt.
 * Eine zweite Definition daneben würde früher oder später auseinanderlaufen
 * (anderer Name im Fenster als im Beutel), deshalb der Verweis.
 */
export const WARES = {
  // Der Grundpreis steht **einmal** hier, aber nicht allein: `items.js` führt
  // denselben Wert als `value` eines Gegenstands, und der Client liest die
  // Gegenstandsdefinition. Liefen beide auseinander, zeigte das Händlerfenster
  // einen anderen Preis als den, der abgebucht wird (Brot stand bei 3 Gold,
  // die Clienttabelle sagte 4). `server/tests/vendor-test.js` hält die Zahlen
  // jetzt zusammen — bei einer Änderung hier gehört sie auch dorthin.
  //
  // Kramladen
  bread: { price: 4 },
  waterskin: { price: 8 },
  torch: { price: 3 },
  rope: { price: 15 },
  elixir_regen: { price: 24 },
  elixir_mana: { price: 24 },

  // Schmied
  repair_kit: { price: 30 },
  whetstone: { price: 15 },

  // Kräuterladen
  antidote: { price: 22 },
  herb_silberblatt: { price: 5 },

  // Taverne
  ale: { price: 6 },
  stew: { price: 12 },

  // Tempel
  holy_water: { price: 22 },

  // Handwerkszunft: Material
  wolf_pelt: { price: 14 },
  bone_dust: { price: 16 },

  // Reisezubehör der Fernstraßen — teurer als in Ashenmoor, weil der Weg
  // dorthin gefährlich ist. Ein Krug Bier für 6 Gold in Ashenmoor, 14 in
  // Trollfurt: der Preis erzählt die Reise mit.
  frostbeere: { price: 36 },
  duftsalbe: { price: 42 },
  drachenschuppe: { price: 68 },
  glutfeder: { price: 55 }
};

/** Gegenstandsdefinition zu einer Ware (aus `items.js#STACKABLES`). */
export function wareDef(wareId) {
  return STACKABLES[wareId] || null;
}

/**
 * Händler und ihr Sortiment.
 *
 * Die Kennungen sind die NPC-Kennungen aus den Clientdaten
 * (`game/data/npcs.js`). Fehlt ein NPC hier, kann er nichts verkaufen — der
 * Server ist die Wahrheit, nicht die Anzeige.
 */
export const VENDORS = {
  haendlerin_lena: {
    name: 'Händlerin Lena', faction: 'zunft', kind: 'general',
    stock: ['bread', 'waterskin', 'torch', 'rope', 'elixir_regen', 'elixir_mana']
  },
  schmied_halvar: {
    name: 'Schmied Halvar', faction: 'zunft', kind: 'smith',
    stock: ['repair_kit', 'whetstone', 'rope']
  },
  kraeuterfrau_ida: {
    name: 'Kräuterfrau Ida', faction: 'zunft', kind: 'herbalist',
    stock: ['elixir_regen', 'elixir_mana', 'antidote', 'herb_silberblatt']
  },
  wirt_boris: {
    name: 'Wirt Boris', faction: 'zunft', kind: 'tavern',
    stock: ['ale', 'stew', 'bread']
  },
  // Achtung: der NPC in `npcs.js` heißt `priester_anselm` (Ashenmoor).
  // Vorher stand hier `priester_aldric` — ein Händler, den es im Client nicht
  // gibt. Der Tempel war damit nie erreichbar, ohne dass es auffiel.
  priester_anselm: {
    name: 'Priester Anselm', faction: 'kirche', kind: 'temple',
    stock: ['holy_water', 'elixir_regen']
  },

  /* --- Fernstraßen: Trollfurt, Eisfeste, Sandhafen, Schmiedestadt ---
     Die Kennungen sind die NPC-Kennungen aus `game/data/npcs.js`. Jeder
     dieser Händler führt etwas, das es in Ashenmoor nicht gibt — sonst wäre
     der Weg dorthin nur Kulisse. */
  wachmann_rosk: {
    name: 'Wachmann Rosk', faction: 'zunft', kind: 'general',
    stock: ['rope', 'torch', 'whetstone', 'glutfeder']
  },
  jaegerin_aura: {
    name: 'Jägerin Aura', faction: 'zunft', kind: 'herbalist',
    stock: ['duftsalbe', 'herb_silberblatt', 'antidote']
  },
  schamane_ulm: {
    name: 'Schamane Ulm', faction: 'kirche', kind: 'temple',
    stock: ['holy_water', 'elixir_mana', 'frostbeere']
  },
  priesterin_hilda: {
    name: 'Priesterin Hilda', faction: 'kirche', kind: 'temple',
    stock: ['holy_water', 'elixir_regen', 'frostbeere']
  },
  bergmann_klaus: {
    name: 'Bergmann Klaus', faction: 'zunft', kind: 'general',
    stock: ['rope', 'torch', 'whetstone', 'repair_kit']
  },
  nomadenfrau_zara: {
    name: 'Nomadin Zara', faction: 'zunft', kind: 'herbalist',
    stock: ['antidote', 'elixir_regen', 'duftsalbe']
  },
  jaeger_saadi: {
    name: 'Wildhüter Saadi', faction: 'zunft', kind: 'general',
    stock: ['waterskin', 'rope', 'glutfeder']
  },
  schmied_baldur: {
    name: 'Meisterschmied Baldur', faction: 'zunft', kind: 'smith',
    stock: ['repair_kit', 'whetstone', 'drachenschuppe']
  },
  drachenjaeger_kurna: {
    name: 'Drachenjägerin Kurna', faction: 'zunft', kind: 'smith',
    stock: ['drachenschuppe', 'glutfeder', 'elixir_regen']
  }
};

/** Höchstmenge pro Einkauf — verhindert, dass ein Klick den Beutel flutet. */
export const MAX_BUY_AMOUNT = 20;

/* =========================================================
   PREISE
   ========================================================= */

/** Ruf eines Spielers bei einer Fraktion (0, wenn unbekannt). */
export function reputationOf(player, factionId) {
  const entry = player?.reputation?.[factionId];
  if (typeof entry === 'number') return entry;
  if (entry && typeof entry === 'object') return Number(entry.value || 0);
  return 0;
}

/**
 * Endpreis für einen Spieler.
 * @returns {{base:number, discount:number, price:number}}
 */
export function priceFor(wareId, player, vendor) {
  const ware = WARES[wareId];
  if (!ware) return { base: 0, discount: 0, price: 0 };
  const base = ware.price;
  const rep = vendor ? reputationOf(player, vendor.faction) : 0;
  const discount = vendor ? factionDiscount(vendor.faction, rep) : 0;
  // Nie unter 1 Gold: Ein Händler verschenkt nichts, auch keine Bürste.
  return { base, discount, price: Math.max(1, Math.round(base * (1 - discount))) };
}

/** Verkaufswert: halber Grundpreis, mindestens 1 Gold. */
export function sellPriceOf(item) {
  if (!item) return 0;
  if (Number.isFinite(item.sellValue) && item.sellValue > 0) return Math.floor(item.sellValue);
  const ware = WARES[item.defId] || null;
  if (ware) return Math.max(1, Math.floor(ware.price / 2));
  return 0;
}

/* =========================================================
   ANSICHT FÜR DEN CLIENT
   ========================================================= */

/**
 * Sortiment eines Händlers in Clientform.
 *
 * Die Felder entsprechen dem, was `ui/vendor.js` liest: `id`, `name`, `icon`,
 * `type`, `rarity`, `price`, `affordable`.
 */
export function vendorView(player, vendorId) {
  const vendor = VENDORS[vendorId];
  if (!vendor) return null;
  return {
    id: vendorId,
    name: vendor.name,
    kind: vendor.kind,
    faction: vendor.faction,
    reputation: reputationOf(player, vendor.faction),
    gold: player?.gold || 0,
    stock: vendor.stock.map((wareId) => {
      const ware = WARES[wareId];
      const def = wareDef(wareId) || {};
      const { base, discount, price } = priceFor(wareId, player, vendor);
      return {
        id: wareId,
        name: def.name || wareId,
        // Der Server hat **keine** Symbole — `STACKABLES` führt eine
        // `iconId` für den Renderer, keinen Emoji. Früher stand hier ein
        // `◆`-Platzhalter, der im Fenster den Clientwert (🍞) überschrieb,
        // weil sich beide Seiten beim Zusammenführen auf den Serverwert
        // einigten. Jetzt bleibt das Feld weg, wenn es nichts zu sagen gibt.
        icon: def.icon || null,
        description: def.description || '',
        type: def.kind || 'consumable',
        kind: def.kind || 'consumable',
        stackSize: def.stackSize || 1,
        rarity: def.rarity || 'common',
        basePrice: base,
        discount,
        price,
        affordable: (player?.gold || 0) >= price
      };
    })
  };
}

/* =========================================================
   KAUF
   ========================================================= */

/**
 * Kauf prüfen und ausführen.
 *
 * @param {object} player  Spielerfigur (Zonenobjekt)
 * @param {object} opts    { vendorId, wareId, amount }
 * @param {object} api     { addToInventory(item) → {ok, left} }  vom Aufrufer
 * @returns {{ok:boolean, reason?:string, gold?:number, price?:number, item?:object, count?:number}}
 *
 * Fehlergründe decken sich mit den Texten in `main.js#onRejected`
 * (`unknown_vendor`, `unknown_ware`, `not_enough_gold`, `inventory_full`,
 * `bad_amount`).
 */
export function buy(player, { vendorId, wareId, amount = 1 }, api) {
  const vendor = VENDORS[vendorId];
  if (!vendor) return { ok: false, reason: 'unknown_vendor' };
  if (!vendor.stock.includes(wareId)) return { ok: false, reason: 'unknown_ware', vendor: vendorId };
  const ware = WARES[wareId];
  if (!ware) return { ok: false, reason: 'unknown_ware' };

  // `Number(amount) || 1` wäre falsch: 0 ist falsch und würde zu 1 werden.
  const rawAmount = amount === undefined || amount === null ? 1 : Number(amount);
  const count = Math.floor(rawAmount);
  if (!Number.isFinite(count) || count < 1) return { ok: false, reason: 'bad_amount' };
  if (count > MAX_BUY_AMOUNT) return { ok: false, reason: 'bad_amount', max: MAX_BUY_AMOUNT };

  const def = wareDef(wareId);
  if (!def) return { ok: false, reason: 'unknown_ware' };
  // Nicht mehr als ein Stapel pro Einkauf. Die Stapelgröße steht in der
  // Gegenstandsdefinition (`items.js`), nicht in der Preistabelle.
  const stackLimit = def.stackSize || 1;
  const wanted = Math.min(count, stackLimit);

  const { price: unitPrice, discount } = priceFor(wareId, player, vendor);
  const total = unitPrice * wanted;
  if ((player.gold || 0) < total) {
    return { ok: false, reason: 'not_enough_gold', cost: total, missing: total - (player.gold || 0) };
  }

  // Der Gegenstand wird aus der zentralen Definition gebaut — dieselbe Form
  // wie Beute. `validateItem` verlangt Kennung und Itemlevel; beides setzt
  // `makeStackable` bzw. wird hier ergänzt.
  const item = {
    itemId: newItemId(),
    defId: def.defId,
    name: def.name,
    iconId: def.iconId,
    kind: def.kind,
    type: def.kind,
    rarity: def.rarity || 'common',
    ilvl: 1,
    levelReq: 1,
    stackSize: def.stackSize,
    count: wanted,
    sellValue: Math.max(1, Math.floor(unitPrice / 2)),
    description: def.description || '',
    use: def.use || null
  };

  // erst einlagern, dann abbuchen: schlägt das Einlagern fehl, kostet es nichts
  const placed = api.addToInventory(item);
  if (!placed || !placed.ok) {
    return { ok: false, reason: 'inventory_full' };
  }

  player.gold -= total;
  if (typeof player.settleDirty === 'boolean') player.settleDirty = true;
  return {
    ok: true,
    gold: player.gold,
    price: unitPrice,
    discount,
    total,
    count: wanted,
    vendor: vendorId,
    item
  };
}

/** Alle Waren als Liste (für Tests und Doku). */
export function allWares() {
  return Object.entries(WARES).map(([id, w]) => ({ id, ...w }));
}

/** Existiert die Kennung als stapelbare Ware in `items.js`? (Konsistenzprüfung) */
export function wareIsKnownStackable(wareId) {
  return Object.prototype.hasOwnProperty.call(STACKABLES, wareId);
}
