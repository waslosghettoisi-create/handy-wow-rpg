/**
 * ETERNIA · Inventarverwaltung (Server, verbindlich)
 * ===================================================
 * Einzige Stelle, an der Ausrüstung/Beutel/Währungen geändert werden.
 *
 * Format im Spielerzustand:
 *   equipment: { weapon: item|null, helm: …, ring: … }   (8 Slots)
 *   bag:       [ (item|null) × BAG_SIZE ]
 *   bagFilter: 'all' | 'weapon' | 'armor' | 'trinket' | 'material' | 'consumable'
 *   nextItemId: Zahl, nur für deterministische Vergabe in Tests/Migration
 *
 * `itemId` ist eindeutig über Ausrüstung + Beutel (ein Item existiert nie doppelt).
 * Alle Funktionen sind rein (kein Emit, kein Persist) — das macht sie testbar;
 * ZoneServer übernimmt das Versenden von Ereignissen.
 */

import {
  SLOTS, SLOT_META, RARITIES, RARITY_BY_ID, ATTRIBUTE_KEYS, ATTRIBUTE_SCALING,
  PRIMARY_ATTRIBUTE, normalizeSlot, itemScore, validateItem, newItemId,
  makeEquipment, makeStackable, STACKABLES, LOOT_TABLES
} from './items.js';

export const BAG_SIZE = 48;
export const MAX_STACK_SLOTS = 0; // Stapel liegen in einem Slot, nie über mehrere

/* =========================================================
   HILFEN
   ========================================================= */

export function emptyEquipment() {
  const eq = {};
  for (const s of SLOTS) eq[s] = null;
  return eq;
}

export function emptyInventoryState() {
  return {
    equipment: emptyEquipment(),
    bag: new Array(BAG_SIZE).fill(null),
    bagFilter: 'all'
  };
}

/** Migriert alte Spielstände (Prototyp: {weapon, armor, amulet} + [item,…]) verlustfrei. */
export function migrateLegacyInventory(legacyEquip = {}, legacyBag = []) {
  if (Array.isArray(legacyEquip)) { legacyBag = legacyEquip; legacyEquip = {}; }
  if (!legacyEquip || typeof legacyEquip !== 'object') legacyEquip = {};
  if (!Array.isArray(legacyBag)) legacyBag = [];
  const inv = emptyInventoryState();
  const upgrades = {};

  for (const [oldSlot, item] of Object.entries(legacyEquip || {})) {
    if (!item) continue;
    const slot = normalizeSlot(oldSlot);
    if (!slot) continue;
    const fixed = fixLegacyItem(item, slot, upgrades);
    inv.equipment[slot] = fixed;
  }

  for (const item of (legacyBag || [])) {
    if (!item) continue;
    const slot = normalizeSlot(item.slot);
    const fixed = fixLegacyItem(item, slot || 'chest', upgrades);
    if (fixed.kind !== 'equipment') {
      addStackable(inv, fixed, { silent: true });
    } else {
      const idx = inv.bag.findIndex(s => s === null);
      if (idx >= 0) inv.bag[idx] = fixed;
      else return { inventory: inv, overflow: [fixed], upgrades };
    }
  }
  return { inventory: inv, overflow: [], upgrades };
}

/** Altes Item (dmg/arm/hp/mp) auf das neue Modell heben. */
function fixLegacyItem(item, slot, upgrades) {
  if (item.itemId && item.kind) {
    const v = validateItem(item);
    if (v.ok) return v.item;
  }
  const legacyDamage = item.damage ?? item.dmg ?? 0;
  const legacyArmor = item.armor ?? item.arm ?? 0;
  const health = item.health ?? item.hp ?? 0;
  const mana = item.mana ?? item.mp ?? 0;
  const rarity = RARITY_BY_ID[item.rarity || 'common'] || RARITY_BY_ID.common;
  const meta = SLOT_META[slot] || SLOT_META.chest;

  const migrated = {
    itemId: newItemId(),
    defId: null,
    name: item.name || 'Umbennantes Erbstück',
    description: 'Aus einer früheren Version übernommen.',
    kind: 'equipment',
    type: meta.type,
    slot,
    rarity: rarity.id,
    rarityName: rarity.name,
    tier: rarity.tier,
    ilvl: item.ilvl || 1,
    levelReq: Math.max(1, Math.round((item.ilvl || 1) * 0.8)),
    damage: meta.type === 'weapon' ? Math.round(legacyDamage) : 0,
    armor: Math.round(legacyArmor),
    strength: 0, intelligence: 0, agility: 0, stamina: 0,
    crit: item.crit || 0,
    sellValue: Math.max(1, Math.round(itemScore(item) * 0.9)),
    stackSize: 1,
    count: 1,
    iconId: `icon_${meta.icon}`,
    maxDurability: 100,
    durability: 100,
    affixes: []
  };
  // Lebens-/Mana-Boni werden zu Ausdauer/Intelligenz (gleiche Wirkung, neues Modell)
  if (health) { migrated.stamina = Math.max(1, Math.round(health / ATTRIBUTE_SCALING.healthPerStamina)); upgrades.stamina = true; }
  if (mana) { migrated.intelligence = Math.max(1, Math.round(mana / ATTRIBUTE_SCALING.manaPerIntelligence)); upgrades.intelligence = true; }
  return migrated;
}
export function equippedItems(inv) {
  const out = [];
  for (const s of SLOTS) if (inv.equipment[s]) out.push(inv.equipment[s]);
  return out;
}

export function allItems(inv) {
  const list = equippedItems(inv);
  for (const it of inv.bag) if (it) list.push(it);
  return list;
}

export function findItem(inv, itemId) {
  for (const s of SLOTS) {
    if (inv.equipment[s] && inv.equipment[s].itemId === itemId) {
      return { location: 'equipment', slot: s, item: inv.equipment[s] };
    }
  }
  for (let i = 0; i < inv.bag.length; i++) {
    if (inv.bag[i] && inv.bag[i].itemId === itemId) {
      return { location: 'bag', index: i, item: inv.bag[i] };
    }
  }
  return null;
}

export function freeSlots(inv) {
  let n = 0;
  for (const it of inv.bag) if (it === null) n++;
  return n;
}

export function usedSlots(inv) {
  return inv.bag.length - freeSlots(inv);
}

/** Voll? Stapelbare Ware zählt nur dann als „passt", wenn irgendwo Platz ist. */
export function canFit(inv, item) {
  if (freeSlots(inv) > 0) return true;
  if (item.kind === 'equipment') return false;
  return inv.bag.some(slot => slot && slot.defId === item.defId && slot.count < slot.stackSize);
}

export function stackableRoom(inv, defId, stackSize) {
  let room = freeSlots(inv) * stackSize;
  for (const slot of inv.bag) {
    if (slot && slot.defId === defId) room += Math.max(0, stackSize - slot.count);
  }
  return room;
}

/* =========================================================
   ABGELEITETE WERTE
   ========================================================= */

/**
 * Aggregierte Attribut- und Ausrüstungswerte.
 * Die Regeln hier MÜSSEN identisch in Unity stehen
 * (Assets/Scripts/Combat/AttributeRules.cs) — geprüft von tools/verify-formulas.mjs.
 */
export function aggregateAttributes(inv, classId, socketBonusAttr = null) {
  const a = { strength: 0, intelligence: 0, agility: 0, stamina: 0, damage: 0, armor: 0, crit: 0 };
  for (const item of equippedItems(inv)) {
    for (const k of ATTRIBUTE_KEYS) a[k] += item[k] || 0;
    a.damage += item.damage || 0;
    a.armor += item.armor || 0;
    a.crit += item.crit || 0;
    // Haltbarkeit 0 = kaputt: wirkt mit halber Kraft
    if (item.maxDurability > 0 && item.durability <= 0) {
      for (const k of ATTRIBUTE_KEYS) a[k] -= Math.floor((item[k] || 0) / 2);
      a.damage -= Math.floor((item.damage || 0) / 2);
      a.armor -= Math.floor((item.armor || 0) / 2);
    }
  }
  // Sockeljuwelen (optional): additiv, nach der Ausrüstung. Ohne Juwelen exakt 0.
  if (socketBonusAttr) {
    for (const k of Object.keys(a)) if (typeof socketBonusAttr[k] === 'number') a[k] += socketBonusAttr[k];
  }
  return a;
}

/**
 * Endgültige Charakterwerte = Klassenbasis (Level) + Basiswerte aus Attributen
 * + Ausrüstungs-Direktwerte. Der Server berechnet das bei jedem Ausrüstungswechsel neu;
 * der Client rechnet dieselbe Formel nur für die Vorschau („+12 Schaden").
 */
export function deriveStats({ classDef, level, inv, socketBonusAttr = null }) {
  const lv = level - 1;
  const base = {
    hp: classDef.baseHp + lv * 17,
    mp: classDef.baseMp + lv * 7,
    dmg: classDef.baseDmg + lv * 2.3,
    arm: classDef.baseArmor + lv * 1.3,
    crit: classDef.baseCrit,
    speed: classDef.baseSpeed || 1
  };
  const a = aggregateAttributes(inv, classDef.id, socketBonusAttr);
  const primary = PRIMARY_ATTRIBUTE[classDef.id];
  const S = ATTRIBUTE_SCALING;

  let dmg = base.dmg + a.damage +
    a.strength * S.damagePerStrength +
    a.intelligence * S.damagePerIntelligence +
    a.agility * S.damagePerAgility;
  if (primary && a[primary]) dmg += a[primary] * S.primaryBonus;

  const hp = base.hp + a.stamina * S.healthPerStamina;
  const mp = base.mp + a.intelligence * S.manaPerIntelligence;
  const crit = base.crit + a.crit + a.agility * S.critPerAgility;
  const arm = base.arm + a.armor + a.agility * S.armorPerAgility;

  return {
    dmg: Math.round(dmg * 10) / 10,
    hp: Math.round(hp),
    mp: Math.round(mp),
    arm: Math.round(arm),
    crit: Math.min(0.75, Math.round(crit * 1000) / 1000),
    speed: base.speed,
    attributes: a
  };
}

/* =========================================================
   EINFÜGEN / ENTFERNEN
   ========================================================= */

/**
 * Item in den Beutel legen. Stapelbare Ware wird zuerst in vorhandene Stapel gelegt.
 * @returns {{ok:boolean, reason?:string, placed?:number[], partial?:number, item?:object}}
 */
export function addItem(inv, item) {
  const check = validateItem(item);
  if (!check.ok) return { ok: false, reason: check.reason };
  const it = check.item;

  if (it.kind === 'equipment') {
    const idx = inv.bag.findIndex(s => s === null);
    if (idx < 0) return { ok: false, reason: 'bag_full' };
    inv.bag[idx] = it;
    return { ok: true, placed: [idx], item: it };
  }

  let remaining = it.count;
  const placed = [];
  for (let i = 0; i < inv.bag.length && remaining > 0; i++) {
    const slot = inv.bag[i];
    if (slot && slot.defId === it.defId && slot.count < slot.stackSize) {
      const add = Math.min(slot.stackSize - slot.count, remaining);
      slot.count += add;
      remaining -= add;
      placed.push(i);
    }
  }
  while (remaining > 0) {
    const idx = inv.bag.findIndex(s => s === null);
    if (idx < 0) break;
    const take = Math.min(it.stackSize, remaining);
    inv.bag[idx] = { ...it, itemId: placed.length ? newItemId() : it.itemId, count: take };
    remaining -= take;
    placed.push(idx);
  }

  if (remaining > 0 && placed.length === 0) return { ok: false, reason: 'bag_full' };
  if (remaining > 0) return { ok: true, placed, partial: remaining };
  return { ok: true, placed };
}

/** Item aus dem Beutel nehmen (Slot wird leer). */
export function removeFromBag(inv, index) {
  if (!Number.isInteger(index) || index < 0 || index >= inv.bag.length) return { ok: false, reason: 'bad_index' };
  const item = inv.bag[index];
  if (!item) return { ok: false, reason: 'empty_slot' };
  inv.bag[index] = null;
  return { ok: true, item };
}

/** Teilmenge eines Stapels entnehmen. */
export function splitStack(inv, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= inv.bag.length) return { ok: false, reason: 'bad_index' };
  const item = inv.bag[index];
  if (!item) return { ok: false, reason: 'empty_slot' };
  if (item.kind === 'equipment') return { ok: false, reason: 'not_stackable' };
  if (!Number.isInteger(count) || count < 1 || count >= item.count) return { ok: false, reason: 'bad_count' };
  const target = inv.bag.findIndex(s => s === null);
  if (target < 0) return { ok: false, reason: 'bag_full' };
  item.count -= count;
  inv.bag[target] = { ...item, itemId: newItemId(), count };
  return { ok: true, from: index, to: target, item: inv.bag[target] };
}

/**
 * Ausrüsten mit allen Prüfungen:
 *  Slot passt, Level erreicht, Item nicht kaputt, Item existiert im Beutel.
 */
export function equipItem(inv, index, { level = 1 } = {}) {
  if (!Number.isInteger(index) || index < 0 || index >= inv.bag.length) return { ok: false, reason: 'bad_index' };
  const item = inv.bag[index];
  if (!item) return { ok: false, reason: 'empty_slot' };
  if (item.kind !== 'equipment') return { ok: false, reason: 'not_equipment' };
  if (!SLOTS.includes(item.slot)) return { ok: false, reason: 'bad_slot' };
  if (item.levelReq > level) return { ok: false, reason: 'level_too_low', required: item.levelReq, level };
  if (item.maxDurability > 0 && item.durability <= 0) return { ok: false, reason: 'broken' };

  const previous = inv.equipment[item.slot];
  inv.equipment[item.slot] = item;
  inv.bag[index] = previous || null;
  return { ok: true, item, slot: item.slot, replaced: previous || null, index };
}

export function unequip(inv, slot) {
  if (!SLOTS.includes(slot)) return { ok: false, reason: 'bad_slot' };
  const item = inv.equipment[slot];
  if (!item) return { ok: false, reason: 'slot_empty' };
  const idx = inv.bag.findIndex(s => s === null);
  if (idx < 0) return { ok: false, reason: 'bag_full' };
  inv.equipment[slot] = null;
  inv.bag[idx] = item;
  return { ok: true, item, index: idx };
}

/** Verschieben zwischen zwei Beutelplätzen (optional: mit Stapel zusammenlegen). */
export function moveInBag(inv, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to)) return { ok: false, reason: 'bad_index' };
  if (from < 0 || from >= inv.bag.length || to < 0 || to >= inv.bag.length) return { ok: false, reason: 'bad_index' };
  if (from === to) return { ok: false, reason: 'same_slot' };
  const item = inv.bag[from];
  if (!item) return { ok: false, reason: 'empty_slot' };
  const target = inv.bag[to];

  // Stapelgleiche Ware zusammenlegen
  if (target && item.kind !== 'equipment' && target.defId === item.defId &&
      target.itemId !== item.itemId && target.count < target.stackSize) {
    const add = Math.min(target.stackSize - target.count, item.count);
    target.count += add;
    inv.bag[from] = item.count - add > 0 ? { ...item, count: item.count - add } : null;
    return { ok: true, merged: add, from, to };
  }
  inv.bag[to] = item;
  inv.bag[from] = target || null;
  return { ok: true, swapped: !!target, from, to };
}

/** Item aus dem Beutel werfen (vernichtet es, serverseitig bestätigt). */
export function dropItem(inv, index) {
  const res = removeFromBag(inv, index);
  if (!res.ok) return res;
  return { ok: true, item: res.item };
}

/** Einfache Sortierung, damit das UI eine echte Funktion hat. */
export function sortBag(inv) {
  const items = inv.bag.filter(Boolean);
  items.sort((a, b) => {
    const ka = a.kind === 'equipment' ? 0 : 1;
    const kb = b.kind === 'equipment' ? 0 : 1;
    if (ka !== kb) return ka - kb;
    if (a.kind === 'equipment' && b.kind === 'equipment') {
      const ta = a.tier || 0, tb = b.tier || 0;
      if (ta !== tb) return tb - ta;
      if ((a.ilvl || 0) !== (b.ilvl || 0)) return (b.ilvl || 0) - (a.ilvl || 0);
    }
    return String(a.name).localeCompare(String(b.name), 'de');
  });
  inv.bag = [...items, ...new Array(BAG_SIZE - items.length).fill(null)];
  return { ok: true, count: items.length };
}

export function setFilter(inv, filter) {
  if (!['all', 'weapon', 'armor', 'trinket', 'material', 'consumable'].includes(filter)) {
    return { ok: false, reason: 'bad_filter' };
  }
  inv.bagFilter = filter;
  return { ok: true, filter };
}

/* =========================================================
   VERKAUF
   ========================================================= */

export function sellItem(inv, index, { gold = 0 } = {}) {
  const res = removeFromBag(inv, index);
  if (!res.ok) return res;
  const item = res.item;
  const unit = Math.max(0, Math.floor(item.sellValue || 0));
  const amount = unit * (item.count || 1);
  return { ok: true, item, amount, goldBefore: gold, goldAfter: gold + amount };
}

export function sellEquipped(inv, slot, { gold = 0 } = {}) {
  if (!SLOTS.includes(slot)) return { ok: false, reason: 'bad_slot' };
  const item = inv.equipment[slot];
  if (!item) return { ok: false, reason: 'slot_empty' };
  inv.equipment[slot] = null;
  const amount = Math.max(0, Math.floor(item.sellValue || 0));
  return { ok: true, item, amount, goldBefore: gold, goldAfter: gold + amount };
}

/* =========================================================
   VERBRAUCH & HALTBARKEIT
   ========================================================= */

/** Verbrauch aus dem Beutel anwenden. Gibt den Prozentsatz zurück, den der Aufrufer anwendet. */
export function consumeItem(inv, index, { hp = 1, mp = 1, maxHp = 1, maxMp = 1 } = {}) {
  if (!Number.isInteger(index) || index < 0 || index >= inv.bag.length) return { ok: false, reason: 'bad_index' };
  const item = inv.bag[index];
  if (!item) return { ok: false, reason: 'empty_slot' };
  if (item.kind !== 'consumable') return { ok: false, reason: 'not_consumable' };

  const heal = item.use && item.use.healPercent ? Math.round(maxHp * item.use.healPercent) : 0;
  const mana = item.use && item.use.manaPercent ? Math.round(maxMp * item.use.manaPercent) : 0;
  if (heal === 0 && mana === 0) return { ok: false, reason: 'no_effect' };
  if (heal > 0 && hp >= maxHp) return { ok: false, reason: 'full_health' };
  if (mana > 0 && mp >= maxMp) return { ok: false, reason: 'full_mana' };

  item.count -= 1;
  if (item.count <= 0) inv.bag[index] = null;
  return { ok: true, heal, mana, itemDefId: item.defId };
}

/** Haltbarkeit reduzieren (nach Tod oder starker Belastung). */
export function damageDurability(inv, amount = 10) {
  const broken = [];
  for (const s of SLOTS) {
    const item = inv.equipment[s];
    if (!item || !item.maxDurability) continue;
    item.durability = Math.max(0, item.durability - amount);
    if (item.durability === 0) broken.push(s);
  }
  return { broken };
}

/** Bei 0 Haltbarkeit reparieren (kostet Gold, Preis serverseitig berechnet). */
export function repairAll(inv, { gold = 0 } = {}) {
  let cost = 0;
  const repaired = [];
  for (const s of SLOTS) {
    const item = inv.equipment[s];
    if (!item || !item.maxDurability) continue;
    const missing = item.maxDurability - item.durability;
    if (missing <= 0) continue;
    const price = Math.max(1, Math.round((missing / item.maxDurability) * (item.ilvl * 2 + 5)));
    cost += price;
    repaired.push({ slot: s, missing, price });
  }
  if (cost > gold) return { ok: false, reason: 'not_enough_gold', cost, gold };
  for (const r of repaired) inv.equipment[r.slot].durability = inv.equipment[r.slot].maxDurability;
  return { ok: true, cost, repaired };
}

/* =========================================================
   LOOT-ERZEUGUNG
   ========================================================= */

/**
 * Loot für einen Gegner würfeln — ausschließlich serverseitig.
 * @param {string} enemyType
 * @param {object} ctx { playerLevel, rng, pity }
 */
export function rollLoot(enemyType, { playerLevel = 1, rng = Math.random } = {}) {
  const table = LOOT_TABLES[enemyType];
  if (!table) return { items: [] };
  const items = [];

  const equipCount = table.equipmentCount || 1;
  for (let i = 0; i < equipCount; i++) {
    if (rng() < (table.equipmentChance ?? 0)) {
      const ilvl = Math.max(1, playerLevel + Math.floor(rng() * 4) - 1);
      items.push(makeEquipment(ilvl, {
        rarity: table.forcedEquipmentRarity ? table.forcedEquipmentRarity : undefined,
        rng
      }));
    }
  }
  for (const mat of table.materials || []) {
    if (rng() < mat.chance) {
      const count = mat.min + Math.floor(rng() * (mat.max - mat.min + 1));
      items.push(makeStackable(mat.defId, count));
    }
  }
  return { items };
}

/**
 * Loot an einen Spieler verteilen. Alles, was nicht passt, wird in `overflow` gemeldet
 * (ZoneServer schickt es als Postfach – nichts verschwindet still).
 */
export function grantLoot(inv, items) {
  const placed = [];
  const overflow = [];
  for (const item of items) {
    const res = addItem(inv, item);
    if (res.ok && !res.partial) placed.push({ item: res.item || item, slots: res.placed });
    else {
      if (res.partial) {
        const partialItem = { ...item, count: res.partial };
        overflow.push(partialItem);
      } else {
        overflow.push(item);
      }
    }
  }
  return { placed, overflow };
}

/** Inventarbelegung (immer berechnet, nie aus dem Client übernommen). */
export function bagUsage(inv) {
  const equipmentCount = equippedItems(inv).length;
  return {
    used: usedSlots(inv),
    size: inv.bag.length,
    free: freeSlots(inv),
    equipmentSlots: SLOTS.length,
    equipped: equipmentCount
  };
}

/** Vollständige, clientlesbare Sicht auf das Inventar. */
export function inventoryView(inv, { classDef, level } = {}) {
  const stats = classDef ? deriveStats({ classDef, level, inv }) : null;
  return {
    equipment: { ...inv.equipment },
    bag: inv.bag.slice(),
    bagFilter: inv.bagFilter,
    bagSize: inv.bag.length,
    usage: bagUsage(inv),
    stats,
    equipmentSlots: SLOTS.map(s => ({ slot: s, label: SLOT_META[s].label, item: inv.equipment[s] || null }))
  };
}

export { SLOTS, SLOT_META, RARITIES, ATTRIBUTE_KEYS, itemScore, makeEquipment, makeStackable, STACKABLES, validateItem };
