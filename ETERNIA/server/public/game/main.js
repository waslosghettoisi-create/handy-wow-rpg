/**
 * ETERNIA · game/main.js
 *
 * Der Startpunkt des 3D-Clients. Diese Datei ist der **einzige** Ort, an dem
 * Serverformen und Clientformen aufeinandertreffen.
 *
 * Warum diese Trennung?
 *   Der Server ist die Wahrheit und spricht snake_case (`bank_view`,
 *   `dungeon_list`, `damage`, `armor`, `durability: 100`). Die Oberfläche ist
 *   anders benannt (`bankView`, `dmg`, `arm`, `durability: 0…1`). Würde jedes
 *   der 25 Fenster selbst übersetzen, gäbe es 25 Stellen mit derselben
 *   Fehlerquelle. Deshalb fließt alles durch diese Datei:
 *
 *     Server-Nachricht --normalisieren--> Spielzustand --anzeigen--> Fenster
 *     Fenster-Absicht   --abbilden------> Server-Nachricht
 *
 * Aufbau:
 *   1. Tabellen (Absichten, Fehlertexte, Bekannte Nachrichten)
 *   2. Normalisierung (Gegenstand, Inventar, Spieler, Auktion)
 *   3. Klasse `Game` (Zustand, Netz, Welt, Frame)
 *   4. Start
 *
 * Grundsätze:
 *   - Der Client entscheidet nichts über Regeln. Er sendet Absichten und
 *     zeigt, was zurückkommt. Wo der Client rechnet (Prozente, Sortierung,
 *     Abklingzeiten, Minimap), steht es ausdrücklich dabei.
 *   - Kein Fehler darf die Schleife töten: Netzfehler, fehlende Felder und
 *     unbekannte Nachrichten werden protokolliert und übersprungen.
 *   - Alles läuft über relative Pfade; keine CDNs, keine externen Schriften.
 */
import * as THREE from './vendor/three.js';

import { GameRenderer } from './engine/renderer.js';
import { ThirdPersonCamera } from './engine/camera.js';
import { InputManager, VirtualJoystick } from './engine/input.js';
import { AudioEngine } from './engine/audio.js';
import { ParticleSystem } from './engine/particles.js';
import { GameLoop } from './engine/loop.js';
import { PostFX } from './engine/postfx.js';

import { el, text, clear, toast, fmtNumber, bindUiSound, currentDrag, itemTooltip } from './ui/core.js';
import { Ui } from './ui/index.js';
import { Screens, errorText, worldLoader } from './ui/screens.js';
import { SKILLS, classSkills, classAttackRange, hudSkills } from './data/skills.js';
import { ZONES, zoneOr, biomeOf } from './data/zones.js';
import { QUESTS } from './data/quests.js';
import { ITEMS, RARITIES } from './data/items.js';
import { MOBS } from './data/mobs.js';
import { NPCS } from './data/npcs.js';

import { World } from './world/world.js';
import { PlayerController } from './world/player.js';
import { DungeonScene } from './world/dungeons.js';
import { AUTO_TARGET_RANGE, NPC_INTERACT_RANGE } from './world/constants.js';
import { NetClient, MoveThrottle } from './net/client.js';
import { loadSettings, DEFAULTS } from './ui/settings.js';

export const VERSION = '0.5.0';

/* =========================================================================
   1. TABELLEN
   ========================================================================= */

/**
 * Absichtsabbildung Fenster → Server.
 *
 * Links steht, was die Fenster senden (`sendAction({ type: … })`), rechts die
 * Nachricht, die der Server unter `case '…'` versteht. `map` benennt Felder
 * um; `fn` darf die ganze Nachricht bauen (für Fälle, in denen ein Feld erst
 * aus dem Spielzustand entsteht, z. B. `itemUid` beim Einstellen).
 *
 * Wichtig: Der Server nimmt Item-Operationen über **Beutelindex** (`msg.index`)
 * oder **Gegenstands-Kennung** (`msg.itemUid`) entgegen — nie über `slotIndex`.
 */
const INTENTS = {
  /* --- Inventar --- */
  equip: { t: 'inv_equip', map: { slotIndex: 'index' } },
  unequip: { t: 'inv_unequip', map: { slot: 'slot' } },
  useItem: { t: 'inv_use', map: { slotIndex: 'index' } },
  sellItem: { t: 'inv_sell', map: { slotIndex: 'index' } },
  sellEquipped: { t: 'inv_sell_equipped', map: { slot: 'slot' } },
  dropItem: { t: 'inv_drop', map: { slotIndex: 'index' } },
  splitStack: { t: 'inv_split', map: { slotIndex: 'index', amount: 'count' } },
  moveItem: {
    t: 'inv_move',
    fn: (m, game) => {
      // `to` kommt vom Ablegen, `from` aus dem laufenden Ziehen — beim
      // Verschieben innerhalb des Beutels sind beide nötig.
      const drag = game.dragItem;
      const from = m.from ?? drag?.payload?.slotIndex;
      if (from == null || m.to == null) return null;
      if (from === m.to) return null;
      return { t: 'inv_move', from, to: m.to };
    }
  },
  sortInventory: { t: 'inv_sort' },
  setFilter: { t: 'inv_filter', map: { filter: 'filter' } },
  repairAll: { t: 'inv_repair' },
  refreshInventory: { t: 'inv_refresh' },

  /* --- Quests --- */
  acceptQuest: { t: 'quest_accept', map: { questId: 'quest' } },
  turnInQuest: { t: 'quest_complete', map: { questId: 'quest' } },

  /* --- Bank --- */
  bankView: { t: 'bank_view' },
  bankDeposit: {
    t: 'bank_deposit',
    // Der Server entnimmt den Gegenstand über seine Kennung; `bankSlot`
    // kennt er nicht (er nimmt das erste freie Fach).
    fn: (m, game) => {
      const item = game.itemAt(m.slotIndex);
      if (!item?.uid) return null;
      return { t: 'bank_deposit', itemUid: item.uid };
    }
  },
  bankWithdraw: { t: 'bank_withdraw', map: { bankSlot: 'index' } },
  bankDepositGold: { t: 'bank_gold', fn: m => ({ t: 'bank_gold', action: 'deposit', amount: Math.floor(m.amount) }) },
  bankWithdrawGold: { t: 'bank_gold', fn: m => ({ t: 'bank_gold', action: 'withdraw', amount: Math.floor(m.amount) }) },
  bankExpand: { t: 'bank_expand' },

  /* --- Auktion --- */
  auctionList: {
    t: 'auction_list',
    map: { query: 'query', slot: 'slot', rarity: 'rarity', maxPrice: 'maxPrice', onlyBuyout: 'onlyBuyout', sort: 'sort' }
  },
  auctionMine: { t: 'auction_mine' },
  auctionBid: { t: 'auction_bid', map: { auctionId: 'auctionId', amount: 'amount' } },
  auctionBuyout: { t: 'auction_buyout', map: { auctionId: 'auctionId' } },
  auctionCancel: { t: 'auction_cancel', map: { auctionId: 'auctionId' } },
  auctionCreate: {
    t: 'auction_create',
    fn: (m, game) => {
      const item = game.itemAt(m.slotIndex);
      const itemUid = m.itemUid || item?.uid;
      if (!itemUid) return null;
      return {
        t: 'auction_create',
        itemUid,
        startPrice: Math.max(1, Math.round(m.startPrice || 1)),
        buyoutPrice: m.buyoutPrice ? Math.round(m.buyoutPrice) : null,
        hours: Math.round(m.durationHours || 24)
      };
    }
  },

  /* --- Talente / Sockel --- */
  talentsView: { t: 'talent_view' },
  learnTalent: { t: 'talent_learn', map: { talentId: 'talentId' } },
  chooseSpec: { t: 'talent_spec', map: { specId: 'specId' } },
  respecTalents: { t: 'talent_reset' },
  socketView: { t: 'socket_view' },
  insertGem: {
    t: 'socket_insert',
    fn: m => ({ t: 'socket_insert', uid: m.uid, socketIndex: m.index, gemId: m.gemId })
  },
  removeGem: {
    t: 'socket_remove',
    fn: m => ({ t: 'socket_remove', uid: m.uid, socketIndex: m.index })
  },

  /* --- Reisen zwischen Zonen --- */
  travel: {
    t: 'travel',
    fn: m => ({ t: 'travel', zone: String(m.zone || '') })
  },

  /* --- Händler --- */
  vendorView: { t: 'vendor_view', map: { vendorId: 'vendorId' } },
  buyItem: {
    t: 'vendor_buy',
    map: { vendorId: 'vendorId', wareId: 'itemId', amount: 'amount' },
    fn: m => ({
      t: 'vendor_buy',
      vendorId: String(m.vendorId || ''),
      wareId: String(m.wareId || m.itemId || ''),
      amount: Math.max(1, Math.min(20, Math.round(m.amount || 1)))
    })
  },
  sellToVendor: {
    t: 'vendor_sell',
    fn: m => ({ t: 'vendor_sell', index: m.slotIndex ?? m.index, vendorId: m.vendorId || '' })
  },

  /* --- Berufe --- */
  professionsView: { t: 'profession_view' },
  learnProfession: { t: 'profession_learn', map: { profession: 'profession' } },
  gather: { t: 'gather', map: { nodeId: 'nodeId' } },
  gatherNodes: { t: 'gather_nodes' },
  craft: {
    t: 'craft',
    fn: m => ({ t: 'craft', recipeId: m.recipeId, amount: Math.max(1, Math.round(m.amount || 1)) })
  },

  /* --- Postfach / Verträge / Erfolge --- */
  mailboxView: { t: 'mailbox_view' },
  mailboxClaim: { t: 'mailbox_claim', map: { itemId: 'itemId' } },
  mailboxClaimAll: { t: 'mailbox_claim_all' },
  contracts: { t: 'contracts' },
  contractClaim: { t: 'contract_claim', map: { contractId: 'contractId' } },
  achievementsView: { t: 'achievements' },
  achievementClaim: { t: 'achievement_claim', map: { achievementId: 'achievementId' } },
  setTitle: { t: 'title_set', map: { title: 'title' } },
  bestiary: { t: 'bestiary' },

  /* --- Gruppe --- */
  groupInvite: { t: 'group_invite', map: { name: 'name' } },
  friendAdd: { t: 'friend_add', map: { name: 'name' } },
  groupLeave: { t: 'group_leave' },
  partyInvite: { t: 'group_invite', map: { name: 'name' } },
  partyLeave: { t: 'group_leave' },

  /* --- Verlies --- */
  dungeonList: { t: 'dungeon_list' },
  dungeonCreate: {
    t: 'dungeon_create',
    fn: m => ({ t: 'dungeon_create', dungeon: m.dungeon, difficulty: m.difficulty || 'normal' })
  },
  dungeonRaids: { t: 'dungeon_raids' },
  dungeonInfo: { t: 'dungeon_info', map: { instanceId: 'instanceId' } },
  dungeonReady: { t: 'dungeon_ready', map: { ready: 'ready' } },
  dungeonStart: { t: 'dungeon_start' },
  dungeonLeave: { t: 'dungeon_leave' },
  dungeonAbandon: { t: 'dungeon_abandon' },
  dungeonLfg: { t: 'dungeon_lfg', map: { dungeon: 'dungeon', difficulty: 'difficulty' } },
  dungeonLfgList: { t: 'dungeon_lfg_list' },
  dungeonLfgLeave: { t: 'dungeon_lfg_leave' },
  dungeonProgress: { t: 'dungeon_progress' },

  /* --- Arena --- */
  arenaView: { t: 'arena_view' },
  arenaQueue: { t: 'arena_queue', map: { format: 'format' } },
  arenaLeave: { t: 'arena_leave' },
  arenaForfeit: { t: 'arena_forfeit' },
  arenaLeaderboard: { t: 'arena_leaderboard' },

  /* --- Gilde --- */
  guildView: { t: 'guild' },
  guildList: { t: 'guild_list', map: { query: 'query' } },
  guildCreate: { t: 'guild_create', map: { name: 'name', tag: 'tag' } },
  guildInvite: { t: 'guild_invite', map: { name: 'name' } },
  guildAccept: { t: 'guild_accept', map: { guildId: 'guildId' } },
  guildApply: { t: 'guild_apply', map: { guildId: 'guildId' } },
  guildDecide: { t: 'guild_decide', map: { characterId: 'characterId', accept: 'accept' } },
  guildLeave: { t: 'guild_leave' },
  guildKick: { t: 'guild_kick', map: { characterId: 'characterId' } },
  guildRank: { t: 'guild_rank', map: { characterId: 'characterId', rank: 'rank' } },
  guildMotd: { t: 'guild_motd', map: { text: 'text' } },
  guildBank: { t: 'guild_bank' },
  guildBankWithdraw: { t: 'guild_bank_withdraw', map: { slot: 'slot' } },
  guildBankDeposit: {
    t: 'guild_bank_deposit',
    fn: (m, game) => {
      const item = game.itemAt(m.slotIndex);
      if (!item?.uid) return null;
      return { t: 'guild_bank_deposit', itemUid: item.uid };
    }
  },
  guildGold: { t: 'guild_gold', map: { action: 'action', amount: 'amount' } },
  guildQuests: { t: 'guild_quests' },
  guildQuestStart: { t: 'guild_quest_start', map: { questId: 'questId' } },
  guildQuestClaim: { t: 'guild_quest_claim' },
  guildDisband: { t: 'guild_disband' },

  /* --- Sonstiges --- */
  respawn: { t: 'respawn' }
};

/** Absichten ohne Servergegenstück — ehrlich sagen statt still schlucken. */
const INTENT_MISSING = {
  abandonQuest: 'Aufträge lassen sich derzeit nicht aufgeben.',
  friendAdd: 'Freundeslisten sind noch nicht freigeschaltet.',
  setWaypoint: 'Wegpunkte sind nur auf der Karte sichtbar.'
};

/**
 * Bekannte Nachrichten des Servers. Alles andere wird **einmal** protokolliert
 * (nicht bei jeder Wiederholung), damit die Konsole lesbar bleibt.
 */
const KNOWN_TYPES = new Set([
  /* Verbindung */
  'welcome', 'characters', 'entered_world', 'snapshot', 'state', 'self', 'correction',
  'zone_changed', 'travel',
  'error', 'action_rejected', 'pong', 'system', 'chat', 'anticheat',
  /* Kampf */
  'attack', 'skill', 'talent_skill', 'combat', 'damaged', 'heal', 'absorbed', 'potion',
  'enemy_attack', 'enemy_cast', 'enemy_died', 'enemy_spawn', 'dmg', 'victory',
  'player_died', 'player_respawned', 'player_join', 'player_leave', 'level_up',
  /* Inventar */
  'inventory', 'inventory_filter', 'equipped', 'unequipped', 'item_gained',
  'item_equipped', 'item_sold', 'item_dropped', 'bag_full', 'durability_broken', 'repaired',
  /* Quests */
  'quest_accepted', 'quest_progress', 'quest_completed',
  /* Soziales */
  'group_update', 'group_joined', 'group_loot', 'friends',
  /* Befehle, Flüstern, Duelle (Zyklus 11) */
  'whisper', 'open_window', 'emote', 'duel_challenge', 'duel_start', 'duel_end',
  'duel_declined', 'duel_state', 'pvp_hit', 'logout_prompt',
  /* Wirtschaft */
  'bank', 'auctions', 'auctions_mine', 'auction_outbid', 'auction_sold', 'auction_price',
  'mailbox', 'mailbox_claimed', 'mailbox_item', 'vendor_bought',
  /* Sammeln */
  'contracts', 'contract_progress', 'contract_complete', 'reputation', 'reputation_tier',
  'achievements', 'achievement', 'bestiary', 'profile', 'talents', 'sockets',
  'vendor', 'vendor_bought', 'vendor_sold',
  'professions', 'profession_rank', 'gather_nodes', 'gather_result', 'craft_result',
  /* Verlies */
  'dungeon_list', 'dungeon_info', 'dungeon_created', 'dungeon_room', 'dungeon_progress',
  'dungeon_started', 'dungeon_cleared', 'dungeon_left', 'dungeon_abandoned', 'dungeon_error',
  'dungeon_members', 'dungeon_wipe', 'dungeon_kill', 'dungeon_collect', 'dungeon_raids',
  'dungeon_lfg_update', 'dungeon_trap', 'dungeon_ground_trigger',
  'dungeon_boss_spawn', 'dungeon_boss_down', 'dungeon_boss_reset',
  'dungeon_mob_attack', 'dungeon_mob_cast', 'dungeon_mob_heal',
  'boss_spawn', 'boss_attack', 'boss_cast', 'boss_cast_done', 'boss_dash', 'boss_enrage',
  'boss_ground', 'boss_phase', 'boss_summon', 'boss_telegraph', 'boss_error',
  /* Arena */
  'arena', 'arena_queue', 'arena_start', 'arena_running', 'arena_result', 'arena_leaderboard',
  /* Gilde */
  'guild', 'guild_list', 'guild_bank', 'guild_quests', 'guild_notice', 'guild_invite',
  'guild_roster_changed', 'guild_motd', 'guild_quest', 'guild_quest_done', 'guild_quest_progress',
  'guild_gold', 'guild_created',
  /* Sonstiges */
  'socket_error', 'pet_summoned', 'hot_applied', 'boss_spawn'
]);

/* =========================================================================
   2. NORMALISIERUNG
   ========================================================================= */

/**
 * Servergegenstand → Clientgegenstand.
 *
 * Der Server liefert `damage`, `armor`, `iconId`, `sellValue`, `stackSize`,
 * `durability` (0…100) und `sockets` als Farbnamen (`['red','meta']`).
 * Die Fenster erwarten `dmg`, `arm`, `icon`, `value`, `stack`, `durability`
 * als Anteil (0…1) und `sockets` als Objekte mit `{ color, gem }`.
 *
 * @param {object} raw  Gegenstand, wie der Server ihn schickt
 * @param {number|null} slotIndex  Beutelplatz (nur im Beutel)
 */
export function normalizeItem(raw, slotIndex = null) {
  if (!raw) return null;
  const def = ITEMS[raw.defId] || {};
  const rarity = RARITIES[raw.rarity] || RARITIES.common;

  // Sockel: der Server schickt Farben; eingesetzte Juwelen stecken in
  // `sockets` bereits als `{ color, gemId, gem }` (siehe sockets.js#jewelView)
  // oder als reine Farbe. Beides wird auf dieselbe Form gebracht.
  const sockets = Array.isArray(raw.sockets)
    ? raw.sockets.map((s) => {
      if (!s) return null;
      if (typeof s === 'string') return { color: s, gem: null, gemId: null };
      return {
        color: typeof s.color === 'string' ? s.color : (s.color?.color || 'red'),
        gem: s.gem || (s.gemId ? { id: s.gemId, name: s.gemName || s.gemId, icon: s.gemIcon || '💎', color: s.color } : null),
        gemId: s.gemId || null
      };
    }).filter(Boolean)
    : [];

  const maxDur = raw.maxDurability || 0;
  const dur = raw.durability ?? maxDur;

  return {
    /* Identität */
    id: raw.defId || raw.itemId || 'unbekannt',
    itemId: raw.itemId || null,
    uid: raw.uid || raw.itemId || null,
    defId: raw.defId || null,
    name: raw.name || def.name || 'Unbekannt',
    displayName: raw.name || def.name || 'Unbekannt',
    desc: raw.description || def.desc || '',
    /* Art */
    kind: raw.kind || (raw.slot ? 'equipment' : 'material'),
    type: raw.type || def.type || (raw.slot ? 'equipment' : 'material'),
    slot: raw.slot || null,
    rarity: raw.rarity || 'common',
    rarityInfo: rarity,
    tier: raw.tier ?? rarity.tier ?? 0,
    ilvl: raw.ilvl ?? def.ilvl ?? 1,
    levelReq: raw.levelReq ?? 1,
    /* Werte (beide Schreibweisen, damit ältere Fenster nicht brechen) */
    dmg: raw.damage ?? def.dmg ?? 0,
    damage: raw.damage ?? def.dmg ?? 0,
    arm: raw.armor ?? def.arm ?? 0,
    armor: raw.armor ?? def.arm ?? 0,
    hp: raw.hp ?? def.hp ?? 0,
    mp: raw.mp ?? def.mp ?? 0,
    crit: raw.crit ?? def.crit ?? 0,
    strength: raw.strength || 0,
    intelligence: raw.intelligence || 0,
    agility: raw.agility || 0,
    stamina: raw.stamina || 0,
    /* Anzeige */
    icon: raw.icon || def.icon || iconForKind(raw),
    color: raw.color || def.color || rarity.color,
    value: raw.sellValue ?? def.value ?? 0,
    count: raw.count ?? 1,
    stack: raw.stackSize ?? 1,
    /* Haltbarkeit als Anteil (0…1) für Balken in Inventar/Charakter */
    durability: maxDur > 0 ? Math.max(0, Math.min(1, dur / maxDur)) : null,
    durabilityRaw: dur,
    maxDurability: maxDur,
    /* Sockel / Juwelen */
    sockets,
    gemId: raw.gemId || null,
    gemStats: raw.stats || null,
    /* Platz */
    slotIndex,
    bankSlot: raw.bankSlot ?? null,
    /* Verbrauch */
    effect: raw.use
      ? {
        heal: raw.use.healPercent != null ? Math.round(raw.use.healPercent * 100) + ' %' : raw.use.heal,
        mana: raw.use.manaPercent != null ? Math.round(raw.use.manaPercent * 100) + ' %' : raw.use.mana
      }
      : (def.effect || null),
    cooldown: def.cooldown || 0
  };
}

function iconForKind(raw) {
  if (raw.kind === 'gem') return '💎';
  if (raw.kind === 'material') return '🪨';
  if (raw.kind === 'consumable') return '🧪';
  const slot = raw.slot;
  if (slot === 'weapon') return '⚔';
  if (slot === 'chest') return '🥋';
  if (slot === 'helm') return '⛑';
  if (slot === 'boots') return '🥾';
  if (slot === 'gloves') return '🧤';
  if (slot === 'legs') return '👖';
  if (slot === 'ring') return '💍';
  if (slot === 'amulet') return '📿';
  return '◆';
}

/**
 * Serverinventar → Clientinventar.
 *
 * `bag` kommt als Array **mit `null`-Platzhaltern**; die Fenster erwarten eine
 * dichte Liste mit `slotIndex`, weil sie nach Platz sortieren und Lücken
 * selbst zeichnen.
 */
export function normalizeInventory(view, currentSize = 14) {
  const items = [];
  let size = currentSize;
  if (!view) return { items, size };
  size = view.bagSize || view.usage?.size || size;
  const bag = Array.isArray(view.bag) ? view.bag : [];
  for (let i = 0; i < bag.length; i++) {
    if (bag[i]) items.push(normalizeItem(bag[i], i));
  }
  return { items, size };
}

/** Ausrüstung als Objekt Slot → Clientgegenstand (nur belegte Plätze). */
export function normalizeEquipment(equipment) {
  const out = {};
  for (const [slot, item] of Object.entries(equipment || {})) {
    if (item) out[slot] = normalizeItem(item, null);
  }
  return out;
}

/**
 * `selfView` (voll) bzw. Tick-`self` (schlank) → Client-Spieler.
 * Beide Quellen werden unterschieden, weil der Tick nur die beweglichen
 * Zahlen schickt und das volle Bild Ausrüstung, Quests und Talente trägt.
 */
export function mergePlayer(previous, full, tick = null) {
  const p = previous || {
    id: null, characterId: null, name: 'Wanderer', class: 'warrior',
    level: 1, hp: 100, hpMax: 100, mp: 40, mpMax: 40, xp: 0, xpNeed: 100,
    gold: 0, stats: {}, equipment: {}, potions: { hp: 0, mp: 0 },
    quests: {}, kills: 0, dead: false, cooldowns: [0, 0, 0]
  };

  if (full) {
    p.id = full.id ?? p.id;
    p.characterId = full.characterId ?? p.characterId;
    p.name = full.name ?? p.name;
    p.class = full.cls ?? p.class;
    p.level = full.level ?? p.level;
    p.hp = full.hp ?? p.hp;
    p.hpMax = full.maxHp ?? p.hpMax;
    p.mp = full.mp ?? p.mp;
    p.mpMax = full.maxMp ?? p.mpMax;
    p.xp = full.xp ?? p.xp;
    p.xpNeed = full.xpNext ?? p.xpNeed;
    p.gold = full.gold ?? p.gold;
    p.potions = full.potions || p.potions;
    p.quests = full.quests || p.quests;
    p.kills = full.kills ?? p.kills;
    p.dead = !!full.dead;
    p.cooldowns = full.cooldowns || p.cooldowns;
    p.buff = full.buff ?? p.buff ?? null;
    p.hots = full.hots || p.hots || [];
    p.barkskin = full.barkskin ?? p.barkskin ?? 0;
    p.instanceId = full.instanceId ?? p.instanceId ?? null;
    p.mailboxCount = full.mailboxCount ?? p.mailboxCount ?? 0;
    p.activeSpec = full.activeSpec ?? p.activeSpec ?? null;
    p.talentActives = full.talentActives || p.talentActives || [];
    p.talentBonus = full.talentBonus || p.talentBonus || null;
    p.talentCooldowns = full.talentCooldowns || p.talentCooldowns || {};
    p.talentBuff = full.talentBuff ?? p.talentBuff ?? null;
    p.absorb = full.absorb ?? p.absorb ?? 0;
    if (full.stats) {
      p.stats = {
        dmg: full.stats.dmg ?? p.stats.dmg ?? 0,
        hp: full.stats.hp ?? p.hpMax,
        mp: full.stats.mp ?? p.mpMax,
        arm: full.stats.arm ?? p.stats.arm ?? 0,
        crit: full.stats.crit ?? p.stats.crit ?? 0,
        speed: full.stats.speed ?? 1,
        attributes: full.stats.attributes || p.stats.attributes || {}
      };
    }
    if (full.inventory) p.inventoryView = full.inventory;
  }

  if (tick) {
    p.hp = tick.hp ?? p.hp;
    p.hpMax = tick.maxHp ?? p.hpMax;
    p.mp = tick.mp ?? p.mp;
    p.mpMax = tick.maxMp ?? p.mpMax;
    p.xp = tick.xp ?? p.xp;
    p.xpNeed = tick.xpNext ?? p.xpNeed;
    p.level = tick.level ?? p.level;
    p.gold = tick.gold ?? p.gold;
    if (tick.potions) p.potions = tick.potions;
    if (tick.cooldowns) p.cooldowns = tick.cooldowns;
    if (tick.buff !== undefined) p.buff = tick.buff;
    p.inCombat = !!tick.inCombat;
    p.dead = !!tick.dead;
    if (tick.cls) p.class = tick.cls;
    p.mailboxCount = tick.mailboxCount ?? p.mailboxCount;
    p.instanceId = tick.instanceId ?? p.instanceId;
  }

  // Bequemlichkeit für die Fenster: `cls` ist die Server-Schreibweise
  p.cls = p.class;
  return p;
}

/** Serverauktion → Clientauktion. */
export function normalizeAuction(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    item: normalizeItem(raw.item),
    sellerId: raw.sellerId,
    sellerName: raw.sellerName || 'Unbekannt',
    startPrice: raw.startPrice ?? 0,
    buyoutPrice: raw.buyoutPrice ?? null,
    lastBid: raw.currentBid ?? null,
    bidderId: raw.currentBidder ?? null,
    currentBid: raw.currentBid ?? null,
    bidCount: raw.bidCount ?? 0,
    minBid: raw.minBid ?? null,
    createdAt: raw.createdAt || null,
    endsAt: raw.endsAt || null,
    secondsLeft: raw.secondsLeft ?? 0,
    status: raw.status || 'active',
    quality: raw.quality || 'common'
  };
}

/* =========================================================================
   3. DIE SPIELKLASSE
   ========================================================================= */

class Game {
  constructor() {
    /* --- Identität und Verbindung --- */
    this.version = VERSION;
    this.serverUrl = defaultServerUrl();
    this.connected = false;
    this.authIntent = null;

    /* --- Spieler (Clientform) --- */
    this.player = null;
    this.inventory = [];
    this.inventorySize = 14;
    this.targetActor = null;
    this.waypoint = null;
    this.visitedZones = new Set();
    this.trackedQuest = null;

    /* --- Fensterdaten --- */
    this.reputation = {};
    this.materials = {};
    this.professions = {};
    this.highestProfessionRank = 0;
    this.materialList = [];
    this.bank = [];
    this.bankGold = 0;
    this.bankExpansions = 0;
    this.bankCapacity = 60;
    this.friends = [];
    this.vendorStock = null;
    /**
     * Übergänge der aktuellen Zone: `[{ to, name, x, z, level, blocked }]`.
     * Der Server schickt sie mit `entered_world` und `zone_changed`; ohne sie
     * kennt der Client keine Grenze, an der er eine Reise anbieten könnte.
     */
    this.zoneLinks = [];
    this.auctions = [];
    this.myAuctions = [];
    this.myBids = [];
    this.auctionRules = null;
    this.achievementsData = null;
    this.bestiaryCache = null;
    this.contractsData = null;
    this.guildData = null;
    this.guildGold = 0;
    this.arenaData = null;
    this.dungeonData = null;
    this.raidData = null;
    this.lfgData = null;
    this.talentView = null;
    this.specId = null;
    this.talentAllocation = {};
    this.talentPointsSpent = 0;
    this.respecCooldown = 0;
    this.socketData = null;
    this.mailboxCount = 0;
    this.titles = [];
    this.activeTitle = null;

    /* --- Umgebung --- */
    this.currentZone = null;
    this.currentZoneName = 'Ashenfall';
    this.weather = 'clear';
    this.onlineCount = 1;
    this.playerPosition = { x: 0, z: 0 };
    this.haveServerPosition = false;
    this.playerFacing = 0;
    this.cameraYaw = Math.PI;
    this.nearbyEnemies = [];
    this.nearbyAllies = [];
    this.nearbyResources = [];
    this.gatherNodes = [];
    this.instanceId = null;
    this.stamina = 100;

    /* --- Oberfläche --- */
    this.uiState = { chatFocused: false };
    this.uiRoot = null;

    /* --- Laufzeit --- */
    this.stats = { sessionSeconds: 0, drawCalls: 0, triangles: 0, fps: 60 };
    this.settings = loadSettings();
    this.world = null;
    this.dungeonScene = null;
    this.playerController = null;
    this.inWorld = false;
    this.nearbyTimer = 0;
    this.hudTimer = 0;
    this.unknownTypes = new Set();
    this.enteredAt = 0;
  }

  /* ---------------------------------------------------------------------
     Start
     --------------------------------------------------------------------- */

  async boot() {
    const canvas = document.getElementById('game-canvas');
    const uiRoot = document.getElementById('ui');
    const screensHost = document.getElementById('screens');
    const bootNode = document.getElementById('boot');

    bindUiSound((name) => {
      this.audio?.sfx(name === 'open' ? 'open' : name === 'close' ? 'close' : 'click');
    });

    this.renderer = new GameRenderer(canvas, {
      shadows: this.settings.graphics.shadows,
      shadowSize: this.settings.graphics.shadowSize,
      maxPixelRatio: this.settings.graphics.pixelRatio,
      antialias: this.settings.graphics.antialias
    });
    this.camera = new ThirdPersonCamera(this.renderer.camera, {
      distance: 9.5, sensitivity: 0.0035, pitch: 0.36
    });
    this.input = new InputManager({ canvas });
    this.audio = new AudioEngine();
    this.particles = new ParticleSystem(this.renderer.scene);
    this.postfx = new PostFX(this.renderer.renderer, this.renderer.scene, this.renderer.camera, {
      enabled: this.settings.graphics.postfx,
      quality: 'high'
    });
    this.joystick = new VirtualJoystick(this.input);

    this.ui = new Ui(this);
    this.ui.build(uiRoot);
    this.screens = new Screens(this, screensHost);

    /* Netz */
    this.net = new NetClient({
      url: this.serverUrl,
      onStatus: (state, extra) => this.onNetStatus(state, extra)
    });
    this.move = new MoveThrottle(this.net, 100);
    this.bindNet();
    this.bindInput();

    /* Darstellung */
    this.onResize();
    window.addEventListener('resize', () => this.onResize());
    this.renderer.applyTimeOfDay(this.renderer.currentHour(), true);
    this.renderer.setWeather(this.weather);
    this.particles.setWeather(this.weather);
    this.applySettings(this.settings);

    /* Erste Nutzergeste startet Ton (Browser-Regel) */
    const startAudio = () => {
      this.audio.start()
        .then(() => { this.applyVolumes(); this.audio.playMusic(this.currentTrackKey()); })
        .catch(() => { /* Ton ist optional */ });
      window.removeEventListener('pointerdown', startAudio);
      window.removeEventListener('keydown', startAudio);
    };
    window.addEventListener('pointerdown', startAudio);
    window.addEventListener('keydown', startAudio);

    /* Bildschirm und Verbindung */
    this.screens.start();
    this.net.connect();

    /* Schleife */
    this.loop = new GameLoop({
      update: (dt, t) => this.update(dt, t),
      render: (dt, t) => this.render(dt, t),
      maxDelta: 0.1
    });
    this.loop.onQualityDrop = () => {
      this.renderer.options.shadows = false;
      this.renderer.renderer.shadowMap.enabled = false;
      this.postfx.setQuality('low');
      toast('Bildrate niedrig — Schatten und Nachbearbeitung reduziert.', 'warn');
    };
    this.loop.start();

    if (bootNode) {
      bootNode.classList.add('is-hidden');
      setTimeout(() => bootNode.remove(), 600);
    }

    window.addEventListener('beforeunload', () => { /* Einstellungen sind bereits gespeichert */ });
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.resize(w, h);
    const ratio = Math.min(window.devicePixelRatio || 1, this.settings.graphics.pixelRatio || 2);
    this.postfx.resize(w, h, ratio);
    this.joystick?.resize();
  }

  currentTrackKey() {
    if (!this.currentZone) return 'plains';
    return this.currentZone.music || biomeOf(this.currentZone).music || 'plains';
  }

  /* ---------------------------------------------------------------------
     Netzverbindung
     --------------------------------------------------------------------- */

  onNetStatus(state, extra) {
    this.connected = state === 'open';
    if (this.screens) this.screens.setStatus(state, extra);
    if (state === 'closed' && this.inWorld) {
      toast('Verbindung verloren — neuer Versuch läuft.', 'warn');
    }
  }

  bindNet() {
    const net = this.net;

    /* --- Anmeldung --- */
    net.on('welcome', (msg) => {
      if (msg.token) safeSet('eternia.token', msg.token);
      if (msg.account) this.account = msg.account;
      // `register` liefert nur `welcome`; danach muss der Charakterbildschirm
      // kommen, sonst bliebe der Nutzer auf der Ladeanzeige stehen.
      if (this.authIntent === 'register' && !msg.characters) {
        this.screens.showCreate();
      }
      this.authIntent = null;
      this.audio?.sfx('open');
    });

    net.on('characters', (msg) => {
      const list = msg.characters || [];
      if (list.length) this.screens.showCharacters(list, msg.account || this.account);
      else this.screens.showCreate();
      this.authIntent = null;
    });

    net.on('entered_world', (msg) => this.enterWorld(msg));

    /* --- Weltzustand --- */
    net.on('snapshot', (msg) => {
      if (!this.world) return;
      this.player = mergePlayer(this.player, msg.you);
      this.applyWorldState(msg);
      if (msg.you?.inventory) this.setInventory(msg.you.inventory);
      this.syncQuests();
      this.pushHud();
    });

    net.on('state', (msg) => {
      if (!this.world) return;
      this.applyWorldState(msg);
      if (msg.instanceId) this.instanceId = msg.instanceId;
    });

    /**
     * Zonenwechsel bestätigt. Der Server hat den Spieler schon umgesetzt; der
     * Client baut nur die Welt neu — mit denselben Schritten wie beim ersten
     * Betreten, sonst fehlen Terrain, Gegner, Licht und Wetter.
     */
    net.on('zone_changed', (msg) => {
      if (!this.inWorld) return;
      const zone = zoneOr(msg.zone);
      this.currentZone = zone;
      this.currentZoneName = zone.name;
      this.visitedZones.add(zone.id);
      this.zoneLinks = msg.links || [];
      this.weather = zone.weather || this.weather;

      // Position übernehmen, bevor die Welt den Startpunkt bestimmt.
      this.playerPosition = { x: msg.x, z: msg.z };
      this.haveServerPosition = true;
      if (msg.you) this.player = mergePlayer(this.player, msg.you);

      const loader = worldLoader(`${zone.name} …`);
      loader.step(0.1, 'Gelände formen …');
      this.teardownWorld();
      this.world = new World(this, this.renderer.scene);
      this.world.build(zone.id, (progress, label) => loader.set(0.1 + progress * 0.7, label));
      this.playerController = new PlayerController(this, this.world);
      this.playerController.moveThrottle = this.move;
      this.playerController.teleport(msg.x, msg.z);

      this.renderer.setWeather(this.weather);
      this.particles.setWeather(this.weather);
      this.renderer.applyTimeOfDay(this.renderer.currentHour(), true);
      this.postfx.applyPreset(zone.biome || 'default', 0);
      this.camera.target.copy(this.playerController.position);
      this.camera.smoothTarget.copy(this.playerController.position);

      loader.step(1, 'Fertig');
      loader.done();
      // Karte und Minimap zeigen sonst weiter die alte Zone.
      this.refresh('map');
      this.send({ t: 'gather_nodes' });
      this.audio?.playMusic(this.currentTrackKey());
      toast(`Du betrittst ${zone.name}.`, 'ok');
    });

    net.on('self', (msg) => {
      const firstSelf = !this.player;
      this.player = mergePlayer(this.player, firstSelf ? null : null, msg);
      this.pushHud();
      if (firstSelf) this.rebuildAbilities();
    });

    net.on('correction', (msg) => {
      if (msg.x != null) this.playerController?.setServerPosition(msg.x, msg.z);
      if (msg.reason === 'speed') console.debug('[net] Positionskorrektur (zu schnell)');
    });

    net.on('error', (msg) => this.onError(msg));
    net.on('action_rejected', (msg) => this.onRejected(msg));
    net.on('anticheat', (msg) => console.debug('[anticheat]', msg));

    /* --- Inventar --- */
    net.on('inventory', (msg) => this.setInventory(msg.inventory));

    /* --- Händler --- */
    net.on('vendor', (msg) => {
      this.vendorStock = msg.vendor || null;
      // Das Händlerfenster liegt unter `vendor-<npcId>`, nicht unter `vendor`.
      // Es wird über das offene Fenster gesucht — und nur, wenn eines offen
      // ist; sonst würde hier ein leeres Fenster erzeugt.
      this.openVendorPanel?.()?.onVendorView?.(msg.vendor);
    });
    net.on('vendor_bought', (msg) => {
      if (msg.inventory) this.setInventory(msg.inventory);
      if (msg.you) this.player = mergePlayer(this.player, msg.you);
      else if (Number.isFinite(msg.gold) && this.player) this.player.gold = msg.gold;
      this.vendorStock = msg.vendor || this.vendorStock;
      this.openVendorPanel?.()?.onBought?.(msg);
    });
    net.on('vendor_sold', (msg) => {
      if (msg.inventory) this.setInventory(msg.inventory);
      if (msg.you) this.player = mergePlayer(this.player, msg.you);
      else if (Number.isFinite(msg.gold) && this.player) this.player.gold = msg.gold;
      this.openVendorPanel?.()?.onSold?.(msg);
    });
    net.on('inventory_filter', () => this.refresh('inventory'));
    net.on('equipped', (msg) => {
      if (msg.stats && this.player) this.player.stats = { ...this.player.stats, ...msg.stats };
      this.audio?.sfx('click');
      this.refresh('character');
      this.refresh('socket');
    });
    net.on('unequipped', () => {
      this.refresh('character');
      this.refresh('socket');
    });
    net.on('item_gained', (msg) => {
      const item = normalizeItem(msg.item);
      if (!item) return;
      this.hud.pushEvent({
        icon: '🎁', kind: 'loot',
        text: `${item.name}${item.count > 1 ? ' ×' + item.count : ''} erhalten`
      });
      if (msg.partial) toast('Beutel voll — Rest geht ins Postfach.', 'warn');
      this.audio?.sfx('loot');
    });
    net.on('item_sold', (msg) => {
      this.hud.pushEvent({ icon: '🪙', kind: 'gold', text: `Verkauft: ${msg.itemName} · +${fmtNumber(msg.amount)} Gold` });
      this.audio?.sfx('coin');
    });
    net.on('bag_full', () => toast('Beutel voll — Beute geht ins Postfach.', 'warn'));
    net.on('durability_broken', (msg) => toast(`Gegenstand beschädigt${msg.name ? ': ' + msg.name : ''}.`, 'warn'));
    net.on('repaired', (msg) => toast(`Repariert${msg.cost ? ' für ' + fmtNumber(msg.cost) + ' Gold' : ''}.`, 'ok'));

    /* --- Kampf --- */
    net.on('attack', (msg) => this.onAttackEvent(msg));
    net.on('skill', (msg) => this.onSkillEvent(msg));
    net.on('talent_skill', (msg) => this.onSkillEvent(msg));
    net.on('enemy_attack', (msg) => this.onEnemyAttack(msg));
    net.on('enemy_cast', (msg) => this.onEnemyCast(msg));
    net.on('enemy_died', (msg) => this.onEnemyDied(msg));
    net.on('enemy_spawn', () => { /* erscheint mit dem nächsten `state` */ });
    net.on('combat', (msg) => this.onCombat(msg));
    net.on('damaged', (msg) => this.onDamaged(msg));
    net.on('dmg', (msg) => this.onDamaged(msg));
    net.on('heal', (msg) => this.onHeal(msg));
    net.on('absorbed', (msg) => this.onAbsorbed(msg));
    net.on('potion', (msg) => {
      if (!this.player) return;
      this.player.potions = msg.potions || this.player.potions;
      this.player.hp = msg.hp ?? this.player.hp;
      this.player.mp = msg.mp ?? this.player.mp;
      this.pushHud();
    });
    net.on('level_up', (msg) => this.onLevelUp(msg));
    net.on('player_died', (msg) => this.onPlayerDied(msg));
    net.on('player_respawned', (msg) => {
      if (this.player) {
        this.player.dead = false;
        this.player.hp = msg.hp ?? this.player.hpMax;
      }
      if (msg.x != null) this.playerController?.teleport(msg.x, msg.z);
      this.hideDeathScreen();
      this.pushHud();
      toast('Wieder auf den Beinen.', 'ok');
    });
    net.on('victory', (msg) => {
      this.hud.pushEvent({ icon: '🏆', kind: 'kill', text: msg.text || 'Sieg!' });
    });

    /* --- Quests --- */
    net.on('quest_accepted', (msg) => {
      const q = QUESTS[msg.quest];
      this.hud.pushEvent({ icon: '📜', kind: 'quest', text: `Angenommen: ${q?.title || msg.quest}` });
      this.audio?.sfx('quest');
      this.syncQuests();
      this.refresh('questlog');
    });
    net.on('quest_progress', (msg) => {
      const q = QUESTS[msg.quest];
      this.hud.pushEvent({
        icon: '📜', kind: 'quest',
        text: `${q?.title || msg.quest}: ${msg.count} / ${msg.goal}`
      });
      if (msg.done) toast(`Ziel erreicht: ${q?.title || msg.quest}`, 'ok');
      this.syncQuests();
      this.refresh('questlog');
    });
    net.on('quest_completed', (msg) => {
      const q = QUESTS[msg.quest];
      this.hud.pushEvent({ icon: '✔', kind: 'quest', text: `Abgeschlossen: ${q?.title || msg.quest}` });
      this.audio?.sfx('levelup');
      this.syncQuests();
      this.refresh('questlog');
    });

    /* --- Chat --- */
    net.on('chat', (msg) => {
      // Drei Kanäle, drei Farben: sagen (nah), Gruppe, Welt. „sagen" kam mit
      // dem Befehlssatz dazu — vorher gab es nur Gruppe und Welt.
      const channel = msg.channel === 'group' ? 'party' : msg.channel === 'say' ? 'say' : 'world';
      const own = msg.from === this.player?.name || !!msg.own;
      const label = channel === 'party' ? '[Gruppe]' : channel === 'say' ? '[Sagen]' : '[Welt]';
      this.hud.pushChat({
        channel: label,
        author: msg.from || '',
        text: msg.text,
        color: own ? '#9ad0ff' : channel === 'party' ? '#8ce0a0' : channel === 'say' ? '#d8d8c0' : '#e8e8e8'
      });
      const chat = this.ui.instances.get('chat');
      if (chat?.push && !own) chat.push({ channel, author: msg.from, text: msg.text });
    });

    /* --- Befehle, Flüstern, Duelle (Zyklus 11) --- */
    net.on('system', (msg) => this.onSystem(msg));
    net.on('whisper', (msg) => this.onWhisper(msg));
    net.on('duel_challenge', (msg) => this.onDuelChallenge(msg));
    net.on('duel_start', (msg) => this.onDuelStart(msg));
    net.on('duel_end', (msg) => this.onDuelEnd(msg));
    net.on('duel_declined', (msg) => {
      this.hud.pushChat({ channel: '[Duell]', text: `${msg.by} hat abgelehnt.` });
      this.refresh('social');
    });
    net.on('duel_state', (msg) => {
      this.pendingDuel = msg.incoming ? { from: msg.incoming.from, expiresIn: msg.incoming.expiresIn } : null;
      this.activeDuel = msg.duel ? { id: msg.duel.id, against: msg.duel.against, state: msg.duel.state } : null;
      this.refresh('social');
    });
    net.on('open_window', (msg) => {
      // Der Server darf Fenster öffnen (Befehle wie /beutel). Der Client
      // entscheidet nicht, was es gibt — er öffnet nur, was er kennt.
      if (msg?.panel) this.ui.openPanel(msg.panel);
    });
    net.on('emote', (msg) => this.onEmote(msg));
    net.on('pvp_hit', (msg) => {
      this.hud.pushEvent({ icon: '⚔', kind: 'combat', text: `${msg.fromName} → ${msg.toName}: ${msg.dmg}` });
      if (msg.to === this.player?.id) {
        this.postfx?.flashDamage?.(Math.min(1, msg.dmg / Math.max(1, this.player.hpMax || 200)) * 4 + 0.2);
      }
    });
    // `/abmelden`: Der Server hat den Befehl angenommen — jetzt zurück zur
    // Charakterauswahl. Der Token wird gelöscht, wie beim Klick auf „Abmelden".
    net.on('logout_prompt', () => {
      this.hud.pushChat({ channel: '[System]', text: 'Bis bald in Ashenmoor.' });
      this.screens?.logout?.();
    });

    /* --- Gruppe --- */
    net.on('friends', (msg) => {
      this.friends = (msg.friends || []).map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean);
      this.ui?.get?.('social')?.setFriends?.(this.friends);
      toast(`${this.friends.length} Freund(e) eingetragen.`, 'info');
    });
    net.on('group_update', (msg) => {
      const members = msg.members || [];
      const panel = this.ui.get('group');
      if (panel?.setGroup) panel.setGroup(members, msg.leader);
      if (members.length > 1) {
        this.hud.pushEvent({ icon: '👥', kind: 'group', text: `Gruppe: ${members.join(', ')}` });
      }
      this.hud.setGroup?.(panel?.buildSummary ? panel.buildSummary() : null);
    });
    net.on('group_joined', () => toast('Gruppe betreten.', 'ok'));

    /* --- Wirtschaft --- */
    net.on('bank', (msg) => this.onBank(msg));
    net.on('auctions', (msg) => {
      this.auctions = (msg.auctions || []).map(normalizeAuction);
      this.auctionCount = msg.count ?? this.auctions.length;
      this.auctionRules = msg.rules || this.auctionRules;
      this.refresh('auction');
    });
    net.on('auctions_mine', (msg) => {
      this.myAuctions = (msg.listing || []).map(normalizeAuction);
      this.myBids = (msg.bidding || []).map(normalizeAuction);
      this.refresh('auction');
    });
    net.on('auction_outbid', (msg) => {
      toast(`Überboten: ${msg.itemName || 'eine Auktion'}.`, 'warn');
      this.send({ t: 'auction_mine' });
    });
    net.on('auction_sold', (msg) => {
      toast(`Verkauft: ${msg.itemName || 'Auktion'} für ${fmtNumber(msg.price || 0)} Gold.`, 'ok');
      this.audio?.sfx('coin');
    });
    net.on('mailbox', (msg) => {
      this.mailboxCount = msg.mailboxCount ?? 0;
      this.ui.get('mailbox')?.setMailbox?.(msg.mailbox || [], this.mailboxCount);
    });
    net.on('mailbox_claimed', (msg) => {
      toast(msg.count > 1 ? `${msg.count} Sendungen abgeholt.` : 'Sendung abgeholt.', 'ok');
      this.mailboxCount = msg.mailboxCount ?? this.mailboxCount;
      if (msg.mailbox) this.ui.get('mailbox')?.setMailbox?.(msg.mailbox, this.mailboxCount);
      else this.send({ t: 'mailbox_view' });
    });
    net.on('mailbox_item', (msg) => toast(`Postfach: ${msg.item?.name || 'Gegenstand'}`, 'info'));

    /* --- Verträge, Ruf, Erfolge --- */
    net.on('contracts', (msg) => {
      this.contractsData = msg;
      this.ui.get('contracts')?.setView?.(msg);
    });
    net.on('contract_progress', () => {
      if (this.ui.instances.get('contracts')?.open) this.send({ t: 'contracts' });
    });
    net.on('contract_complete', (msg) => {
      toast(`Vertrag erfüllt${msg.name ? ': ' + msg.name : ''}`, 'ok');
      this.send({ t: 'contracts' });
    });
    net.on('reputation', (msg) => this.setReputation(msg.reputation));
    net.on('reputation_tier', (msg) => toast(
      `Neuer Rang bei ${msg.factionName || msg.faction || 'einer Fraktion'}: ${msg.tierName || ''}`.trim(), 'ok'));

    net.on('achievements', (msg) => {
      this.achievementsData = msg;
      if (msg.summary) this.collectiblesSummary = msg.summary;
      if (msg.bestiary) this.bestiaryCache = msg.bestiary;
      this.ui.get('achievements')?.setData?.({
        progress: { completed: msg.completedIds || msg.completedMap || {}, claimed: msg.claimedMap || {} },
        view: msg,
        collectibles: this.collectiblesForPanel()
      });
      if (msg.claimed) toast('Erfolgsbelohnung abgeholt.', 'ok');
    });
    net.on('achievement', (msg) => {
      toast(`Erfolg: ${msg.name || msg.id}`, 'ok');
      this.audio?.sfx('levelup');
    });
    net.on('bestiary', (msg) => {
      this.bestiaryCache = msg;
      this.ui.get('achievements')?.setData?.({ collectibles: this.collectiblesForPanel() });
    });
    net.on('profile', (msg) => {
      if (Array.isArray(msg.titles)) this.titles = msg.titles;
      if (msg.title !== undefined) this.activeTitle = msg.title;
      this.refresh('achievements');
    });

    /* --- Talente, Sockel, Berufe --- */
    net.on('talents', (msg) => this.onTalentView(msg));
    net.on('sockets', (msg) => {
      this.socketData = msg;
      if (msg.you) {
        this.player = mergePlayer(this.player, msg.you);
        if (msg.you.inventory) this.setInventory(msg.you.inventory);
      }
      for (const jewel of msg.items || []) this.applyJewelsToEquipment(jewel.uid, jewel.sockets);
      if (msg.cost) toast(`Ausbau: ${fmtNumber(msg.cost)} Gold.`, 'info');
      this.refresh('socket');
      this.refresh('inventory');
    });
    net.on('socket_error', (msg) => toast(`Sockel: ${errorText(msg.reason)}`, 'warn'));

    net.on('professions', (msg) => this.onProfessionView(msg));
    net.on('profession_rank', (msg) => toast(`Berufsrang gestiegen: ${msg.name || msg.profession || ''}`.trim(), 'ok'));
    net.on('gather_nodes', (msg) => {
      this.gatherNodes = msg.nodes || [];
      this.syncGatherNodes();
    });
    net.on('gather_result', (msg) => {
      this.hud.pushEvent({ icon: '⛏', kind: 'loot', text: `${msg.name || msg.defId || 'Material'} gesammelt` });
      this.audio?.sfx('loot');
      this.send({ t: 'gather_nodes' });
    });
    net.on('craft_result', (msg) => {
      const item = normalizeItem(msg.item || {});
      this.hud.pushEvent({
        icon: '🔨', kind: 'loot',
        text: `Hergestellt: ${item?.name || msg.recipeId || 'Gegenstand'}${msg.quality ? ' · ' + msg.quality : ''}`
      });
      this.audio?.sfx('open');
    });

    /* --- Verliese --- */
    net.on('dungeon_list', (msg) => {
      this.dungeonData = msg;
      this.ui.get('dungeons')?.setList?.(msg);
    });
    net.on('dungeon_info', (msg) => this.adoptInstance(msg.instance, false));
    net.on('dungeon_created', (msg) => {
      this.adoptInstance(msg.instance, true);
      if (msg.collecting) {
        toast(`Sammelphase: ${msg.required ? msg.required.join('/') : '?'} Spieler nötig.`, 'info');
      }
    });
    net.on('dungeon_started', (msg) => {
      this.ui.get('dungeons')?.setRoom?.(msg.room);
      this.hud.pushEvent({ icon: '🏰', kind: 'dungeon', text: 'Verlies begonnen' });
      this.audio?.playMusic('dungeon');
    });
    net.on('dungeon_room', (msg) => {
      this.ui.get('dungeons')?.setRoom?.(msg.room);
      if (msg.name) this.hud.pushEvent({ icon: '🚪', kind: 'dungeon', text: `Raum: ${msg.name}` });
    });
    net.on('dungeon_progress', (msg) => this.ui.get('dungeons')?.setRoom?.(msg.room || msg));
    net.on('dungeon_boss_spawn', (msg) => this.onBoss('spawn', msg));
    net.on('dungeon_boss_down', (msg) => this.onBoss('down', msg));
    net.on('dungeon_boss_reset', () => toast('Der Boss ist zurückgesetzt.', 'warn'));
    net.on('dungeon_cleared', (msg) => {
      this.hud.pushEvent({ icon: '🏆', kind: 'dungeon', text: 'Verlies abgeschlossen' });
      toast('Verlies abgeschlossen.', 'ok');
      if (msg.rewards) toast(`Belohnung: ${fmtNumber(msg.rewards.gold || 0)} Gold, ${fmtNumber(msg.rewards.xp || 0)} EP`, 'ok');
      this.audio?.playMusic(this.currentTrackKey());
      this.leaveInstance();
    });
    net.on('dungeon_left', (msg) => {
      this.leaveInstance();
      if (msg.you) this.player = mergePlayer(this.player, msg.you);
      toast('Verlies verlassen.', 'info');
    });
    net.on('dungeon_abandoned', () => {
      this.leaveInstance();
      toast('Verlies abgebrochen.', 'warn');
    });
    net.on('dungeon_error', (msg) => toast(`Verlies: ${errorText(msg.error || msg.reason)}`, 'error'));
    net.on('dungeon_wipe', (msg) => {
      toast(`Gruppe gefallen (Versuch ${msg.wipeCount || 1}).`, 'warn');
      this.camera.addShake(0.6, 0.7);
    });
    net.on('dungeon_members', (msg) => {
      if (this.dungeonData?.instance && msg.members) this.dungeonData.instance.members = msg.members;
    });
    net.on('dungeon_trap', (msg) => this.onTrap(msg));
    net.on('dungeon_ground_trigger', (msg) => this.onTrap(msg));
    net.on('dungeon_raids', (msg) => {
      this.raidData = msg;
      this.ui.get('dungeons')?.setRaids?.(msg);
    });
    net.on('dungeon_lfg_update', (msg) => {
      this.lfgData = msg;
      this.ui.get('dungeons')?.setLfg?.(msg);
    });
    net.on('dungeon_kill', (msg) => this.hud.pushEvent({ icon: '☠', kind: 'dungeon', text: 'Gegner im Verlies besiegt' }));
    net.on('dungeon_mob_attack', (msg) => this.onEnemyAttack(msg));
    net.on('dungeon_mob_cast', (msg) => this.onEnemyCast(msg));
    net.on('dungeon_mob_heal', (msg) => this.onEnemyHeal(msg));
    net.on('boss_spawn', (msg) => this.onBoss('spawn', msg));
    net.on('boss_phase', (msg) => this.onBoss('phase', msg));
    net.on('boss_telegraph', (msg) => this.onBoss('telegraph', msg));
    net.on('boss_ground', (msg) => this.onBoss('ground', msg));
    net.on('boss_summon', (msg) => this.onBoss('summon', msg));
    net.on('boss_enrage', (msg) => this.onBoss('enrage', msg));

    /* --- Arena --- */
    net.on('arena', (msg) => {
      this.arenaData = msg;
      this.ui.get('arena')?.setView?.(msg);
    });
    net.on('arena_queue', (msg) => this.ui.get('arena')?.setQueue?.(msg));
    net.on('arena_start', (msg) => {
      this.ui.get('arena')?.setMatch?.(msg.match);
      toast(`Arena beginnt${msg.format ? ': ' + msg.format : ''}`, 'ok');
      this.audio?.playMusic('boss');
    });
    net.on('arena_running', (msg) => this.ui.get('arena')?.setMatch?.(msg.match));
    net.on('arena_result', (msg) => {
      const won = !!msg.won;
      toast(won ? `Arena gewonnen (+${msg.delta || 0})` : `Arena verloren (${msg.delta || 0})`, won ? 'ok' : 'warn');
      this.ui.get('arena')?.setMatch?.(null);
      this.audio?.playMusic(this.currentTrackKey());
      this.send({ t: 'arena_view' });
    });
    net.on('arena_leaderboard', (msg) => {
      if (this.arenaData) this.arenaData.leaderboard = msg.entries || msg.leaderboard || [];
      this.refresh('arena');
    });

    /* --- Gilde --- */
    net.on('guild', (msg) => {
      this.guildData = msg.guild || null;
      if (msg.gold != null) this.guildGold = msg.gold;
      this.ui.get('guild')?.setGuild?.(msg.guild || null);
    });
    net.on('guild_list', (msg) => this.ui.get('guild')?.setSearch?.(msg.guilds || []));
    net.on('guild_bank', (msg) => this.ui.get('guild')?.setBank?.(msg));
    net.on('guild_quests', (msg) => {
      this.guildQuests = msg.quests || [];
      this.guildQuest = msg.quest || null;
      this.refresh('guild');
    });
    net.on('guild_notice', (msg) => toast(msg.text || 'Gilde', 'info'));
    net.on('guild_invite', (msg) => this.hud.pushEvent({
      icon: '🏰', kind: 'guild', text: `${msg.from || 'Jemand'} lädt dich in die Gilde ${msg.name || ''} ein`
    }));
    net.on('guild_roster_changed', (msg) => {
      if (msg.name) {
        this.hud.pushEvent({ icon: '🏰', kind: 'guild', text: `${msg.name} ${msg.left ? 'hat verlassen' : 'ist beigetreten'}` });
      }
      this.send({ t: 'guild' });
    });
    net.on('guild_motd', (msg) => this.hud.pushEvent({ icon: '📣', kind: 'guild', text: msg.text }));
    net.on('guild_quest', (msg) => {
      this.guildQuest = msg.quest || null;
      this.refresh('guild');
    });
    net.on('guild_quest_done', (msg) => toast(`Gildenquest erfüllt${msg.gold ? ' · +' + fmtNumber(msg.gold) + ' Gold' : ''}`, 'ok'));
    net.on('guild_gold', (msg) => {
      if (msg.gold != null) this.guildGold = msg.gold;
      this.refresh('guild');
    });
    net.on('guild_created', (msg) => toast(`Gilde gegründet: ${msg.name || ''}`.trim(), 'ok'));

    /* --- Unbekanntes --- */
    net.on('*', (msg) => {
      if (!msg?.t || KNOWN_TYPES.has(msg.t)) return;
      if (this.unknownTypes.has(msg.t)) return;
      this.unknownTypes.add(msg.t);
      console.debug('[net] unbekannte Nachricht:', msg.t);
    });
  }

  /* ---------------------------------------------------------------------
     Zustandsübernahme
     --------------------------------------------------------------------- */

  /**
   * `state`/`snapshot` → Welt, Umgebung, Nähe-Listen.
   * Der eigene Spieler kommt bei `state` **mit** in der Liste, bei `snapshot`
   * nicht — deshalb wird `you` vorher gesetzt und hier nur die Position
   * übernommen.
   */
  applyWorldState(msg) {
    const selfId = this.player?.id ?? msg.you?.id ?? null;
    if (msg.you) this.player = mergePlayer(this.player, msg.you);
    this.world.applyPlayers(msg.players || [], selfId);
    this.world.applyEnemies(msg.enemies || []);

    const me = (msg.players || []).find(p => p.id === selfId);
    if (me) {
      this.playerPosition = { x: me.x, z: me.z };
      this.haveServerPosition = true;
      this.playerFacing = me.facing || 0;
      this.playerController?.setServerPosition(me.x, me.z);
    }

    this.onlineCount = Math.max(1, (msg.players || []).length);
    this.nearbyTimer += 1;
    if (this.nearbyTimer >= 3) {
      this.nearbyTimer = 0;
      this.refreshNearby(msg, selfId);
    }
  }

  refreshNearby(msg, selfId) {
    this.nearbyEnemies = (msg.enemies || []).map(e => ({
      id: e.id, type: e.type, name: e.name, x: e.x, z: e.z,
      hp: e.hp, hpMax: e.maxHp, aggro: e.aggro,
      boss: !!MOBS[e.type]?.boss, elite: !!MOBS[e.type]?.elite
    }));
    this.nearbyAllies = (msg.players || [])
      .filter(p => p.id !== selfId)
      .map(p => ({
        id: p.id, name: p.name, cls: p.cls, level: p.level,
        hp: p.hp, hpMax: p.maxHp, x: p.x, z: p.z
      }));
    this.nearbyResources = (this.zoneResources() || []).map(r => ({ x: r.x, z: r.z, type: r.type }));
  }

  zoneResources() {
    return this.world?.zone?.resources || this.currentZone?.resources || [];
  }

  /**
   * Inventarbild des Servers übernehmen.
   *
   * Der Server schickt Sockel als reine Farbnamen; welcher Juwel wo steckt,
   * steht nur im Sockelfenster (`socket_view` → `jewels`). Damit das
   * Sockelfenster trotzdem vollständig ist, werden die Juwelen hier in die
   * Ausrüstung eingetragen — sonst zeigt es lauter leere Sockel.
   */
  applyJewelsToEquipment(uid, sockets) {
    if (!uid || !Array.isArray(sockets)) return;
    const equips = this.player?.equipment;
    if (!equips) return;
    const item = Object.values(equips).find(it => it && (it.uid === uid || it.itemId === uid));
    if (!item) return;
    item.sockets = sockets.map((s) => ({
      index: s.index,
      color: typeof s.color === 'string' ? s.color : (s.color?.color || 'red'),
      gemId: s.gemId || null,
      gem: s.gemId ? {
        id: s.gemId, name: s.gemName || s.gemId, icon: s.gemIcon || '💎', color: s.color, stats: s.stats
      } : null
    }));
  }

  setInventory(view) {
    if (!view) return;
    const { items, size } = normalizeInventory(view, this.inventorySize);
    this.inventory = items;
    this.inventorySize = size;
    if (this.player) {
      this.player.equipment = normalizeEquipment(view.equipment);
      this.player.inventoryView = view;
      if (view.stats) {
        this.player.stats = {
          dmg: view.stats.dmg ?? this.player.stats.dmg,
          hp: view.stats.hp ?? this.player.stats.hp,
          mp: view.stats.mp ?? this.player.stats.mp,
          arm: view.stats.arm ?? this.player.stats.arm,
          crit: view.stats.crit ?? this.player.stats.crit,
          speed: view.stats.speed ?? 1,
          attributes: view.stats.attributes || this.player.stats.attributes || {}
        };
      }
    }
    // Juwelen aus dem letzten Sockelbild nachtragen (das Inventar kennt nur Farben).
    for (const jewel of this.socketData?.jewels || this.socketData?.items || []) {
      this.applyJewelsToEquipment(jewel.uid, jewel.sockets);
    }
    for (const id of ['inventory', 'bank', 'character', 'socket', 'auction', 'materials']) this.refresh(id);
  }

  /** Beutelgegenstand an einem Platz (für Absichten, die eine Kennung brauchen). */
  itemAt(slotIndex) {
    if (slotIndex == null) return null;
    return this.inventory.find(it => it.slotIndex === slotIndex) || null;
  }

  onBank(msg) {
    const list = [];
    for (const entry of msg.slots || []) {
      if (!entry || !entry.item) continue;
      const item = normalizeItem(entry.item);
      if (!item) continue;
      item.bankSlot = entry.index;
      item.depositedAt = entry.depositedAt;
      list.push(item);
    }
    this.bank = list;
    this.bankGold = msg.gold ?? 0;
    this.bankExpansions = msg.expansions ?? 0;
    this.bankCapacity = msg.capacity ?? 60;
    this.bankNextCost = msg.nextExpansionCost ?? null;
    this.refresh('bank');
  }

  setReputation(list) {
    if (!Array.isArray(list)) return;
    const map = {};
    for (const entry of list) {
      if (!entry) continue;
      map[entry.id] = typeof entry === 'number' ? { value: entry } : entry;
    }
    this.reputation = map;
    this.refresh('vendor');
    this.refresh('contracts');
    this.refresh('achievements');
  }

  onTalentView(msg) {
    this.talentView = msg;
    this.talentPointsSpent = msg.pointsSpent ?? 0;
    this.talentPointsFree = msg.pointsFree ?? 0;
    this.talentPointsTotal = msg.pointsTotal ?? 0;
    this.specId = msg.activeSpec || null;
    this.respecCost = msg.respecCost ?? null;
    this.talentAllocation = allocationFromView(msg);
    if (this.player) {
      this.player.specId = this.specId;
      this.player.talents = this.talentAllocation;
      if (Array.isArray(msg.actives)) {
        this.player.talentActives = msg.actives;
        this.rebuildAbilities();
      }
    }
    if (msg.learned) toast(`Talent gelernt: ${msg.learned}`, 'ok');
    this.refresh('talents');
  }

  /**
   * `professionView` (Server) → Zustand für `ui/professions.js`.
   *
   * Alle Berufe kommen ins Verzeichnis, auch die nicht erlernten: Das Fenster
   * zeigt sie ausgegraut und bietet „lernen" an (`buildProfessionList` prüft
   * `rank`). Vorher wurden nicht erlernte Berufe verworfen, und bei einem
   * frischen Charakter war die Liste deshalb leer.
   */
  onProfessionView(msg) {
    const map = {};
    for (const prof of msg.professions || []) {
      map[prof.id] = {
        rank: prof.rank, xp: prof.xp, xpNext: prof.xpNext, name: prof.name,
        rankName: prof.rankName, maxRank: prof.maxRank, recipes: prof.recipes,
        // `learned` kommt vom Server und ist **nicht** dasselbe wie „steht im
        // Verzeichnis": alle Berufe stehen dort, damit das Fenster sie
        // anbieten kann. Ohne dieses Feld hielt der Client jeden Beruf für
        // gelernt — und Sammeln scheiterte dann an `no_profession`, ohne dass
        // die Anzeige das erklärte.
        learned: !!prof.learned
      };
    }
    this.professions = map;
    this.materials = msg.materials || {};
    this.materialList = msg.materialList || [];
    this.professionView = msg;
    this.learnedProfessions = Object.fromEntries(
      Object.entries(map).filter(([, p]) => p.learned));
    this.highestProfessionRank = Math.max(0, ...Object.values(map).map(p => p.rank || 0));
    if (msg.gathered) {
      this.hud.pushEvent({
        icon: '⛏', kind: 'loot',
        text: `${msg.gathered.count || 1}× ${msg.gathered.defId || 'Material'}`
      });
    }
    this.refresh('professions');
    this.refresh('materials');
  }

  /**
   * Questzustand für die Fenster.
   * Der Server führt `{ stage, count }` je Auftrag; die Fenster erwarten
   * Ziele mit `count`/`need` und ein `complete`-Kennzeichen. Das wird hier
   * einmal berechnet statt in jedem Fenster.
   */
  syncQuests() {
    const raw = this.player?.quests || {};
    const active = {};
    const done = [];
    const available = [];
    for (const [id, state] of Object.entries(raw)) {
      const def = QUESTS[id];
      if (!def) continue;
      if (state.stage === 'done') { done.push(id); continue; }
      if (state.stage === 'available') { available.push(id); continue; }
      if (state.stage !== 'active') continue;
      const goal = def.objectives?.[0]?.count || 1;
      const count = Math.min(goal, state.count || 0);
      active[id] = {
        objectives: (def.objectives || [{ count: 1, label: 'Ziel' }]).map((o, i) => ({
          ...o,
          count: i === 0 ? count : 0,
          need: o.count || 1
        })),
        complete: count >= goal
      };
    }
    this.activeQuests = active;
    this.doneQuests = done;
    this.availableQuests = available;
  }

  /** Was `dialog.js` und `questlog.js` abfragen. */
  questState() {
    this.syncQuests();
    return {
      level: this.player?.level || 1,
      active: this.activeQuests,
      done: this.doneQuests,
      available: this.availableQuests,
      professions: this.professions
    };
  }

  /** Sammelzustand für Erfolgs-/Bestiariumanzeige. */
  collectiblesForPanel() {
    const summary = this.collectiblesSummary || {};
    return {
      counters: {
        kills: summary.kills || 0,
        boss: summary.boss || 0,
        dungeons: summary.dungeons || 0,
        raids: summary.raids || 0,
        gather: summary.gather || 0,
        craft: summary.craft || 0,
        deaths: summary.deaths || 0,
        contract: summary.contract || 0,
        socket: summary.socket || 0
      },
      kills: summary.perEnemy || {},
      materials: {},
      bestiary: this.bestiaryCache || null
    };
  }

  /* ---------------------------------------------------------------------
     Welt betreten und verlassen
     --------------------------------------------------------------------- */

  async enterWorld(msg) {
    const loader = worldLoader('Welt wird gebaut …');
    try {
      await loader.step(0.05, 'Charakterdaten lesen …');

      this.player = mergePlayer(null, msg.you);
      this.syncQuests();

      const zoneId = msg.zone || 'ashenfall';
      const zone = zoneOr(zoneId);
      this.currentZone = zone;
      this.currentZoneName = zone.name;
      this.visitedZones.add(zone.id);
      this.weather = zone.weather || this.weather;
      this.zoneLinks = msg.links || [];

      await loader.step(0.1, `${zone.name}: Gelände formen …`);
      this.teardownWorld();

      this.world = new World(this, this.renderer.scene);
      this.world.build(zone.id, (progress, label) => {
        loader.set(0.1 + progress * 0.62, label);
      });

      await loader.step(0.76, 'Spielfigur aufstellen …');
      this.playerController = new PlayerController(this, this.world);
      this.playerController.moveThrottle = this.move;
      const spawn = this.startPosition();
      this.playerController.teleport(spawn.x, spawn.z);
      this.playerFacing = this.playerController.facing;
      this.camera.setYaw(Math.PI);
      this.camera.target.copy(this.playerController.position);
      this.camera.smoothTarget.copy(this.playerController.position);

      this.renderer.setWeather(this.weather);
      this.particles.setWeather(this.weather);
      this.renderer.applyTimeOfDay(this.renderer.currentHour(), true);
      this.postfx.applyPreset(zone.biome || 'default', 0);

      if (msg.you?.inventory) this.setInventory(msg.you.inventory);

      await loader.step(0.86, 'Laufende Instanz prüfen …');
      if (msg.instance) this.adoptInstance(msg.instance, true);

      if (msg.pendingRewards) {
        toast(`${msg.pendingRewards} offene Verliesbelohnung(en) ausgezahlt.`, 'ok');
      }

      await loader.step(0.94, 'Oberfläche …');
      this.screens.hide();
      this.inWorld = true;
      this.enteredAt = performance.now();
      this.hud.root.classList.remove('is-hidden');
      this.hud.setVisible(true);
      this.pushHud();
      this.rebuildAbilities();
      this.hud.setGroup(null);
      this.audio.start()
        .then(() => { this.applyVolumes(); this.audio.playMusic(this.currentTrackKey()); })
        .catch(() => { });

      /* Fenster mit Daten versorgen */
      for (const t of ['inv_refresh', 'talent_view', 'profession_view', 'mailbox_view', 'gather_nodes', 'achievements']) {
        this.send({ t });
      }
      this.send({ t: 'arena_view' });
      this.send({ t: 'contracts' });
      this.send({ t: 'guild' });

      await loader.step(1, 'Fertig');
      loader.done();
      toast(`Willkommen in ${zone.name}, ${this.player.name}.`, 'ok');
    } catch (e) {
      console.error('[world] Aufbau fehlgeschlagen', e);
      loader.fail('Die Welt ließ sich nicht aufbauen — Details in der Konsole.');
      this.inWorld = false;
      this.screens.showLogin('Die Welt ließ sich nicht aufbauen.');
    }
  }

  /**
   * Startpunkt beim Betreten der Welt.
   *
   * `selfView` trägt **keine** Koordinaten (der Server schickt sie erst im
   * `state`). Deshalb: Position aus dem letzten `state`, falls vorhanden —
   * sonst der Platzhalter der Zone (Stadt, sonst Zonenmitte). Sobald der erste
   * `state` kommt, korrigiert `setServerPosition` die Figur; bei über vier
   * Metern Abweichung setzt sie hart.
   */
  startPosition() {
    if (this.haveServerPosition) return { x: this.playerPosition.x, z: this.playerPosition.z };
    return this.world?.spawnPoint || { x: 0, z: 0 };
  }

  teardownWorld() {
    if (this.dungeonScene) { this.dungeonScene.dispose(); this.dungeonScene = null; }
    if (this.world) { this.world.dispose(); this.world = null; }
    this.playerController = null;
    this.targetActor = null;
  }

  leaveInstance() {
    if (this.dungeonScene) {
      this.dungeonScene.dispose();
      this.dungeonScene = null;
    }
    this.instanceId = null;
    if (this.player) this.player.instanceId = null;
    this.ui.get('dungeons')?.clearInstance?.();
  }

  /** Serverinstanz übernehmen (Betreten, Wiederaufnahme nach Reconnect). */
  adoptInstance(instance, entering) {
    if (!instance) return;
    this.instanceId = instance.id;
    if (this.player) this.player.instanceId = instance.id;
    this.dungeonData = { ...(this.dungeonData || {}), instance };
    this.ui.get('dungeons')?.setInstance?.(instance);
    if (entering) {
      toast(
        `${instance.dungeonName || instance.dungeon || 'Verlies'} betreten` +
        (instance.difficultyName ? ` (${instance.difficultyName})` : ''),
        'ok'
      );
      this.buildDungeonScene(instance);
    }
  }

  /**
   * Verlieskulisse aufbauen. Sie ist reine Darstellung: Türen, Fackeln,
   * Raumform. Gegner und Beute kommen weiterhin vom Serverzustand.
   */
  buildDungeonScene(instance) {
    const id = instance.dungeon || 'katakomben';
    try {
      if (this.dungeonScene) this.dungeonScene.dispose();
      const layoutId = DUNGEON_LAYOUT_IDS.has(id) ? id : 'katakomben';
      this.dungeonScene = new DungeonScene(this.renderer.scene, layoutId, { seed: 4711 });
      const entry = this.dungeonScene.entryPoint();
      if (entry && this.playerController) this.playerController.teleport(entry.x, entry.z);
      this.audio.playMusic('dungeon');
      this.postfx.applyPreset('dungeon', 1.2);
      this.renderer.setUnderwater?.(false);
    } catch (e) {
      console.warn('[dungeon] Kulisse nicht aufgebaut:', e);
    }
  }

  disconnect() {
    try { this.net.disconnect(); } catch { /* egal */ }
    this.inWorld = false;
    this.player = null;
    this.inventory = [];
    this.instanceId = null;
    this.teardownWorld();
    this.hud?.root?.classList.add('is-hidden');
    this.ui?.closeAll();
    this.ui?.dialog?.close?.();
    safeRemove('eternia.token');
    if (this.screens) this.screens.showLogin();
  }

  returnToMenu() {
    this.disconnect();
  }

  /* ---------------------------------------------------------------------
     Absichten senden
     --------------------------------------------------------------------- */

  send(msg) {
    if (!msg) return;
    this.net.send(msg);
  }

  /**
   * Absicht aus der Oberfläche. Übersetzt camelCase → snake_case, ergänzt
   * fehlende Felder und meldet Absichten, die es serverseitig nicht gibt.
   */
  sendAction(action) {
    if (!action || !action.type) return;
    const def = INTENTS[action.type];
    if (!def) {
      if (INTENT_MISSING[action.type]) toast(INTENT_MISSING[action.type], 'info');
      else console.debug('[action] unbekannte Absicht:', action.type);
      return;
    }
    let msg;
    if (def.fn) {
      msg = def.fn(action, this);
      if (!msg) {
        if (INTENT_MISSING[action.type]) toast(INTENT_MISSING[action.type], 'warn');
        else console.debug('[action] Absicht ohne Ziel:', action.type);
        return;
      }
    } else {
      msg = { t: def.t };
      for (const [from, to] of Object.entries(def.map || {})) {
        if (action[from] !== undefined && action[from] !== null) msg[to] = action[from];
      }
    }
    this.net.send(msg);
  }

  /** Chat: Der Server kennt die Kanäle `world` und `group`. */
  sendChat(value, channel = null) {
    const clean = String(value || '').trim();
    if (!clean) return;
    if (clean.startsWith('/')) return this.chatCommand(clean);
    this.net.send({
      t: 'chat',
      text: clean.slice(0, 200),
      channel: channel === 'party' || channel === 'group' ? 'group' : 'world'
    });
  }

  /**
   * Slash-Befehle gehen an den **Server** (`{t:'cmd'}`), nicht in den Client.
   *
   * Warum: Ein Befehl wie `/wer` liest Spielerlisten, `/freund` ändert
   * Freundschaften, `/duell` startet einen Kampf. Im Client wäre das eine
   * Behauptung; auf dem Server ist es eine Tatsache — und dieselbe Regel gilt
   * dann auch für jeden, der den Client manipuliert.
   *
   * Der Client kennt nur den Sonderfall `/fensterbezogen`: Fenster, die er
   * selbst öffnen kann, öffnet er sofort, damit es keinen Umweg über das Netz
   * gibt. Alles andere wird gesendet.
   */
  chatCommand(value) {
    let line = String(value || '').trim();
    if (!line || !line.startsWith('/')) return;
    // Ein doppelter Schrägstrich („//hilfe") ist ein Tippfehler, kein Befehl —
    // vor dem Senden normalisieren, statt den Server mit „//hilfe" zu füttern.
    line = '/' + line.replace(/^\/+/, '');
    const [word, ...rest] = line.slice(1).split(' ');
    const cmd = word.toLowerCase();

    // Chatkanäle bleiben lokal: Sie sind nur eine andere Adresse für `chat`.
    const arg = rest.join(' ').trim();
    if (['g', 'gruppe', 'p', 'party'].includes(cmd) && arg) {
      this.net.send({ t: 'chat', channel: 'group', text: arg });
      return;
    }
    if (['s', 'say', 'lokal'].includes(cmd) && arg) {
      this.net.send({ t: 'chat', channel: 'say', text: arg });
      return;
    }
    if (['w', 'welt', 'world'].includes(cmd) && arg) {
      this.net.send({ t: 'chat', channel: 'world', text: arg });
      return;
    }

    // Alles andere entscheidet der Server.
    this.net.send({ t: 'cmd', line });
  }

  /**
   * Emote eines Spielers (aus `/tanz`, `/winken`, `/verbeugen`).
   *
   * Der Server schickt Position und Art; der Client zeigt es. Die Animation
   * selbst gibt es nicht als Skelett-Animation — also wird das gesagt, statt
   * so zu tun, als würde die Figur tanzen: eine Sprechblase mit Symbol.
   */
  onEmote(msg) {
    if (!msg) return;
    const icon = { dance: '💃', wave: '👋', bow: '🙇' }[msg.kind] || '💬';
    const own = msg.name === this.player?.name;
    this.hud.pushEvent({
      icon, kind: 'emote',
      text: own ? `Du ${msg.kind === 'dance' ? 'tanzt' : msg.kind === 'wave' ? 'winkst' : 'verbeugst dich'}.`
        : `${msg.name} ${msg.kind === 'dance' ? 'tanzt' : msg.kind === 'wave' ? 'winkt' : 'verbeugt sich'}.`
    });
    this.world?.showEmote?.(msg.id, msg.kind, icon);
  }

  /**
   * `system` vom Server: eine Zeile für den Chat. Das ist der Kanal, über den
   * Befehle antworten — auch mehrzeilig (z. B. `/wer` mit 20 Spielern).
   */
  onSystem(msg) {
    if (!msg?.text) return;
    this.hud.pushChat({ channel: msg.channel || '[System]', text: msg.text });
  }

  /** Flüstern: eingehend und die eigene Kopie. */
  onWhisper(msg) {
    if (!msg) return;
    const channel = '[Flüstern]';
    if (msg.own) {
      // Eigene Zeile — der Client zeigt sie, hat sie aber nicht erfunden.
      this.hud.pushChat({ channel, text: `An ${msg.to}: ${msg.text}`, own: true });
      this.audio?.sfx('click');
      return;
    }
    this.hud.pushChat({ channel, text: `${msg.from} flüstert: ${msg.text}`, from: msg.from });
    this.lastWhisperFrom = msg.from;
    this.audio?.sfx('tell');
    // Wer im Chatfenster antworten will: /r reicht, aber der Name steht bereit.
    this.hud.setReplyTarget?.(msg.from);
  }

  /** Duellmeldungen: Forderung, Start, Ende. */
  onDuelChallenge(msg) {
    this.pendingDuel = { from: msg.from, expiresIn: msg.expiresIn || 30 };
    this.hud.pushChat({
      channel: '[Duell]',
      text: `${msg.from} fordert dich zum Duell. /annehmen oder /abgelehnt (${this.pendingDuel.expiresIn} s)`
    });
    toast(`${msg.from} fordert dich zum Duell!`, 'info');
    this.refresh('social');
  }

  onDuelStart(msg) {
    this.pendingDuel = null;
    this.activeDuel = { id: msg.id, a: msg.a, b: msg.b, countdown: msg.countdown };
    this.duelCountdown = msg.countdown || 0;
    this.hud.pushChat({ channel: '[Duell]', text: `Duell ${msg.a} gegen ${msg.b} — ${msg.countdown} s Vorbereitung.` });
    this.audio?.sfx('horn');
  }

  onDuelEnd(msg) {
    this.activeDuel = null;
    this.pendingDuel = null;
    const text = msg.reason === 'timeout'
      ? 'Duell beendet: Zeit abgelaufen, kein Sieger.'
      : msg.winner
        ? `Duell beendet: ${msg.winner} gewinnt gegen ${msg.loser}.`
        : 'Duell beendet.';
    this.hud.pushChat({ channel: '[Duell]', text });
    toast(text, msg.winner === this.player?.name ? 'success' : 'info');
    this.refresh('social');
  }

  /* ---------------------------------------------------------------------
     Eingabe
     --------------------------------------------------------------------- */

  bindInput() {
    const input = this.input;

    input.on('target', () => this.cycleTarget());
    input.on('targetNext', () => this.cycleTarget());
    // `interact` (E) bedient Sprechen, Sammeln, Kämpfen — und die Zonengrenze.
    // Die Grenze zuerst, sonst würde ein Gegner daneben die Reise schlucken.
    input.on('interact', () => {
      if (this.pendingTravel && this.travelToLinkedZone()) return;
      this.interact();
    });
    input.on('attack', () => this.castSlot(0));
    input.on('skill2', () => this.castSlot(1));
    input.on('skill3', () => this.castSlot(2));
    input.on('skill4', () => this.castSlot(3));
    input.on('skill5', () => this.castSlot(4));
    input.on('skill6', () => this.castSlot(5));
    input.on('skill7', () => this.castSlot(6));
    input.on('dodge', () => this.dodge());
    input.on('jump', () => this.playerController?.jump());
    input.on('inventory', () => this.ui.togglePanel('inventory'));
    input.on('character', () => this.ui.togglePanel('character'));
    input.on('talents', () => this.ui.togglePanel('talents'));
    input.on('map', () => this.ui.togglePanel('map'));
    input.on('questlog', () => this.ui.togglePanel('questlog'));
    input.on('escape', () => this.ui.closeAll());
    input.on('chat', () => {
      if (this.uiState.chatFocused) return;
      const field = this.hud?.elements?.chatInput;
      if (field) { field.focus(); field.select?.(); }
      else this.ui.openPanel('chat');
    });

    /* Tasten, die keine Aktion belegen: Tränke, Verliese, Gilde */
    window.addEventListener('keydown', (e) => {
      if (!this.inWorld) return;
      if (this.uiState.chatFocused || isTextFocus()) return;
      if (e.repeat) return;
      switch (e.code) {
        case 'KeyH': this.usePotion('hp'); break;
        case 'KeyJ': this.usePotion('mp'); break;
        case 'KeyV': this.ui.togglePanel('dungeons'); break;
        case 'KeyU': this.ui.togglePanel('guild'); break;
        case 'KeyN': this.ui.togglePanel('mailbox'); break;
        default: break;
      }
    });

    /* Klick in die Welt: Figuren, NPCs, Sammelknoten */
    window.addEventListener('pointerup', (e) => {
      if (!this.inWorld) return;
      if (e.target.closest('#ui, .panel, .tooltip, .toast-host, #screens, .modal-overlay, .npc-dialog')) return;
      this.handleWorldClick(e.clientX, e.clientY);
    });
  }

  /** Klick/Tap in die 3D-Ansicht auswerten. */
  handleWorldClick(clientX, clientY) {
    if (!this.world) return;
    const ray = this.renderer.raycasterFromScreen(clientX, clientY);
    const manager = this.world.actors;
    const targets = [];
    for (const actor of manager.actors.values()) {
      if (actor.root) targets.push(actor.root);
    }
    if (this.world.props?.resourceGroup) targets.push(this.world.props.resourceGroup);

    const hits = ray.intersectObjects(targets, true);
    if (!hits.length) {
      // Kein Treffer: Ziel aufheben, wie in klassischen Rollenspielen.
      if (this.targetActor) this.setTarget(null);
      return;
    }

    // Zur Figur hochlaufen (der Treffer kann eine Hand oder ein Schwert sein)
    let node = hits[0].object;
    let actor = null;
    while (node && !actor) {
      if (node.userData?.clickTarget) node = node.userData.clickTarget;
      for (const candidate of manager.actors.values()) {
        if (candidate.root === node) { actor = candidate; break; }
      }
      node = node?.parent;
    }

    if (actor) {
      if (actor.kind === 'enemy') {
        this.setTarget(actor);
        this.attackNearest(actor);
      } else if (actor.kind === 'npc') {
        this.openNpc(actor.npc || NPCS[String(actor.id || '').slice(1)]);
      } else if (actor.kind === 'player' && !actor.isSelf) {
        this.hud.pushChat({ channel: '[System]', text: `${actor.name} · Stufe ${actor.level}` });
      }
      return;
    }

    // Sammelknoten?
    let res = hits[0].object;
    while (res && !res.userData?.nodeId) res = res.parent;
    if (res?.userData?.nodeId) this.gatherNode(res.userData.nodeId);
  }

  /* ---------------------------------------------------------------------
     Kampf und Interaktion
     --------------------------------------------------------------------- */

  cycleTarget() {
    if (!this.world) return;
    const self = this.playerController;
    const list = this.world.actors.enemies();
    if (!list.length) { this.setTarget(null); return; }
    const px = self?.position.x || 0;
    const pz = self?.position.z || 0;
    const sorted = list
      .map(a => ({ a, d: Math.hypot(a.position.x - px, a.position.z - pz) }))
      .filter(entry => entry.d <= AUTO_TARGET_RANGE * 1.8)
      .sort((x, y) => x.d - y.d);
    if (!sorted.length) { this.setTarget(null); return; }
    const idx = sorted.findIndex(entry => entry.a === this.targetActor);
    this.setTarget(sorted[(idx + 1) % sorted.length].a);
  }

  setTarget(actor) {
    this.targetActor = actor || null;
    this.world?.actors.select(actor || null);
    if (!actor) {
      this.hud.setTarget(null);
      return;
    }
    this.pushTarget();
  }

  pushTarget() {
    const a = this.targetActor;
    if (!a) { this.hud.setTarget(null); return; }
    this.hud.setTarget({
      name: a.name || a.def?.name || 'Gegner',
      level: a.level || a.def?.level?.[0] || 1,
      hp: Math.round(a.hp || 0),
      hpMax: Math.round(a.hpMax || 1),
      boss: !!a.def?.boss,
      elite: !!a.def?.elite,
      hostile: true,
      icon: a.def?.icon || '☠',
      auras: this.aurasFor(a)
    });
  }

  aurasFor(actor) {
    const auras = [];
    if (actor.burn > 0) auras.push({ icon: '🔥', label: 'Brennt' });
    if (actor.slow > 0) auras.push({ icon: '❄', label: 'Verlangsamt' });
    if (actor.stun > 0) auras.push({ icon: '💫', label: 'Betäubt' });
    return auras;
  }

  /** Angriff: Absicht senden, Figur drehen. Schaden rechnet der Server. */
  attackNearest(actor = null) {
    if (!this.inWorld) return;
    if (this.player?.dead) { toast('Tot kämpft es sich schlecht.', 'warn'); return; }
    const target = actor || this.targetActor;
    if (target && this.playerController) {
      const dx = target.position.x - this.playerController.position.x;
      const dz = target.position.z - this.playerController.position.z;
      const range = classAttackRange(this.player?.class || 'warrior') + 1.4;
      if (Math.hypot(dx, dz) <= range) this.playerController.facing = Math.atan2(dx, dz);
    }
    this.playerController?.triggerAttack();
    this.net.attack();
    this.audio?.sfx('swing');
  }

  /**
   * Leiste: Platz 0 ist der Grundangriff, 1–3 sind die Klassenskills
   * (Serverslots 0–2), 4 ist die Talentfähigkeit (Serverslot 3).
   */
  /**
   * Leistenfeld auslösen. Die Zuordnung steht in `rebuildAbilities` —
   * Feld 6/7 sind Tränke (kein Servernummer), Feld 8 ist leer.
   */
  castSlot(index) {
    if (!this.inWorld) return;
    if (this.player?.dead) { toast('Tot kämpft es sich schlecht.', 'warn'); return; }
    // Belegung der Leiste (siehe `rebuildAbilities`):
    //   0 Angriff · 1–3 Skills 0–2 · 4 Talent (Server 3)
    //   5–6 Skills 3–4 (Server 4–5) · 7 Heiltrank · 8 Manatrank · 9 frei
    if (index === 0) { this.attackNearest(); return; }
    if (index === 7) { this.usePotion('hp'); return; }
    if (index === 8) { this.usePotion('mp'); return; }
    if (index === 9) return;                     // Feld 10 bleibt frei
    let serverSlot;
    if (index <= 3) serverSlot = index - 1;      // 1,2,3 → 0,1,2
    else if (index === 4) serverSlot = 3;        // Talent
    else if (index === 5) serverSlot = 4;        // vierte Klassenfähigkeit
    else serverSlot = 5;                         // sechste
    this.playerController?.triggerAttack();
    this.net.skill(serverSlot);
    const cls = this.player?.class || 'warrior';
    const skill = serverSlot === 3
      ? (this.player?.talentActives?.[0] || null)
      : (SKILLS[cls] || [])[serverSlot > 3 ? serverSlot - 1 : serverSlot];
    if (skill) this.audio?.sfx(skillHeal(skill) ? 'heal' : 'swing');
  }

  usePotion(kind) {
    if (!this.inWorld) return;
    const left = this.player?.potions?.[kind] ?? 0;
    if (left <= 0) {
      toast(kind === 'hp' ? 'Kein Heiltrank mehr.' : 'Kein Manatrank mehr.', 'warn');
      return;
    }
    this.net.potion(kind);
    this.audio?.sfx('loot');
  }

  dodge() {
    const move = this.input.moveVector();
    const dir = this.camera.screenToWorldDirection(move.x || 0, move.z || -1);
    this.playerController?.tryDodge(new THREE.Vector3(dir.x, 0, dir.z));
  }

  interact() {
    if (!this.inWorld || !this.playerController) return;
    const self = this.playerController;

    const npc = this.world.actors.nearestNpc(self.position.x, self.position.z, NPC_INTERACT_RANGE);
    if (npc) { this.openNpc(npc.npc); return; }

    const node = this.nearestGatherNode(self.position.x, self.position.z, 5);
    if (node) { this.gatherNode(node.id); return; }

    const enemy = this.world.actors.nearestEnemy(self.position.x, self.position.z, 4);
    if (enemy) { this.setTarget(enemy); this.attackNearest(enemy); return; }

    toast('Nichts in Reichweite.', 'info');
  }

  /**
   * Dialog mit einem Bewohner öffnen.
   *
   * Übergabe ist der **Actor** aus `world/actors.js` (`actor.npc` trägt die
   * Daten aus `data/npcs.js`), nicht der Datensatz selbst — `nearestNpc`
   * liefert den Actor. `ui.openDialog` erwartet die Kennung, unter der der
   * Datensatz in `NPCS` steht; fehlt sie, bleibt der Dialog aus und das wäre
   * ein stiller Fehlschlag, deshalb die Rückmeldung.
   */
  /** Händlerfenster öffnen und Sortiment vom Server holen. */
  openVendor(npc) {
    if (!npc?.id) return;
    this.sendAction({ type: 'vendorView', vendorId: npc.id });
    this.ui.openVendor(npc);
  }

  /**
   * Das gerade offene Händlerfenster (oder `null`).
   *
   * Händlerfenster liegen pro NPC unter `vendor-<id>`; ein einfaches
   * `ui.get('vendor')` würde stattdessen ein neues, leeres Fenster anlegen
   * („Unbekanntes Fenster: vendor").
   */
  openVendorPanel() {
    const instances = this.ui?.instances;
    if (!instances) return null;
    for (const [id, panel] of instances) {
      if (String(id).startsWith('vendor-') && panel?.open) return panel;
    }
    return null;
  }

  openNpc(actor) {
    const npc = actor?.npc || actor;
    const npcId = npc?.id;
    if (!npcId || !NPCS[npcId]) {
      toast('Dieser Bewohner hat nichts zu sagen.', 'info');
      return;
    }
    this.ui.openDialog(npcId);
    this.audio?.sfx('open');
  }

  nearestGatherNode(x, z, maxDist = 5) {
    let best = null;
    let bestD = maxDist;
    for (const node of this.gatherNodes.length ? this.gatherNodes : this.zoneResources()) {
      const d = Math.hypot(node.x - x, node.z - z);
      if (d < bestD) { bestD = d; best = node; }
    }
    return best;
  }

  gatherNode(nodeId) {
    const node = this.gatherNodes.find(n => n.id === nodeId);
    if (node && node.available === false) {
      toast(`Erschöpft — wieder in ${node.respawnIn || 0} s.`, 'warn');
      return;
    }
    if (node && node.rankTooLow) {
      toast('Der Berufsrang ist zu niedrig für diesen Knoten.', 'warn');
      return;
    }
    this.sendAction({ type: 'gather', nodeId });
    this.audio?.sfx('click');
    this.postfx.pulseDistort(0.2, [0.6, 1.0, 0.7]);
  }

  /**
   * Rückruf des Weltaufbaus für Sammelknoten (`world.js` gibt ihn an
   * `props.buildResourceNodes`). Er ist der Rückfallweg, wenn ein Klick nicht
   * über das Raycasting in `handleWorldClick` läuft — etwa auf Geräten ohne
   * Zeiger, die den Knoten direkt anwählen.
   */
  onResourceClick(node) {
    const id = typeof node === 'string' ? node : node?.id;
    if (id) this.gatherNode(id);
  }

  /** Erschöpfte Knoten verschwinden, bis der Server sie wieder anbietet. */
  syncGatherNodes() {
    const nodes = this.gatherNodes.length ? this.gatherNodes : this.zoneResources();
    if (!this.world?.props) return;
    for (const node of nodes) {
      const depleted = node.available === false;
      this.world.props.setNodeState?.(node.id, depleted ? 'depleted' : 'ready');
    }
  }

  /* ---------------------------------------------------------------------
     Ereignisse aus dem Kampf
     --------------------------------------------------------------------- */

  enemyById(id) {
    return this.world?.actors?.get('e' + id) || null;
  }

  playerActorById(id) {
    return this.world?.actors?.get('p' + id) || null;
  }

  onAttackEvent(msg) {
    const attacker = this.playerActorById(msg.id);
    if (attacker) attacker.attackT = 1;
    let total = 0;
    for (const hit of msg.hits || []) {
      if (!hit) continue;
      const actor = this.enemyById(hit.enemyId);
      if (!actor) continue;
      const pos = actor.root?.position || actor.position;
      this.particles.burst(hit.crit ? 'crit' : 'hit', pos, { scale: hit.crit ? 1.3 : 0.9 });
      this.particles.burst('blood', pos, { scale: 0.5 });
      flashActor(actor);
      actor.hp = hit.hp;
      total += hit.dmg || 0;
      this.camera.addShake(hit.crit ? 0.22 : 0.1, 0.12);
      this.audio?.sfx(hit.crit ? 'crit' : 'hit');
      this.showFloatingNumber(pos, hit.dmg, hit.crit ? 'crit' : 'dmg');
    }
    if (this.targetActor) this.pushTarget();
    if (total > 0) this.playerController?.triggerAttack();
  }

  onSkillEvent(msg) {
    const actor = this.playerActorById(msg.id);
    if (actor) actor.attackT = 1;
    const cls = this.player?.class || 'warrior';
    const skill = msg.skill ? findSkill(cls, msg.skill) : null;
    const origin = this.playerController?.position;
    if (origin) {
      const preset = skill ? presetForSkill(skill) : 'holy';
      this.particles.burst(preset, origin, { scale: 1.3 });
      this.audio?.sfx(sfxForSkill(skill));
    }
    for (const effect of msg.effects || []) {
      if (!effect || effect.enemyId == null) continue;
      const target = this.enemyById(effect.enemyId);
      if (!target) continue;
      const pos = target.root?.position || target.position;
      this.particles.burst(effect.crit ? 'crit' : 'hit', pos, { scale: 1.1 });
      target.hp = effect.hp;
      if (target.root) flashActor(target);
      this.showFloatingNumber(pos, effect.dmg, effect.crit ? 'crit' : 'dmg');
      if (effect.burn) this.particles.burst('fire', pos, { scale: 0.8 });
      if (effect.slow || effect.stun) this.particles.burst('ice', pos, { scale: 0.8 });
    }
    if (msg.dash && this.playerController && msg.id === this.player?.id) {
      this.playerController.teleport(msg.dash.x, msg.dash.z);
    }
    if (this.targetActor) this.pushTarget();
  }

  onEnemyAttack(msg) {
    const enemy = this.enemyById(msg.id);
    if (enemy) {
      enemy.attackT = 1;
      this.audio?.sfx('swing');
    }
    // Ob getroffen wurde, sagt der Server über `damaged` — hier nur Optik.
  }

  onEnemyCast(msg) {
    const enemy = this.enemyById(msg.id);
    if (!enemy) return;
    const pos = enemy.root?.position || enemy.position;
    this.particles.burst(presetForSkill({ id: msg.skill || '', heal: msg.heal }), pos, { scale: 1.1 });
    this.audio?.sfx('lightning');
  }

  onEnemyHeal(msg) {
    const enemy = this.enemyById(msg.id);
    if (!enemy) return;
    enemy.hp = msg.hp ?? enemy.hp;
    const pos = enemy.root?.position || enemy.position;
    this.particles.burst('heal', pos, { scale: 1 });
    if (this.targetActor === enemy) this.pushTarget();
  }

  onEnemyDied(msg) {
    const actor = this.enemyById(msg.enemyId);
    if (actor) {
      const pos = actor.root?.position || actor.position;
      this.particles.burst('death', pos, { scale: msg.boss ? 2.2 : 1 });
      if (msg.boss) {
        this.particles.burst('explosion', pos, { scale: 2 });
        this.camera.addShake(0.5, 0.5);
      }
      this.world.actors.removeEnemy(msg.enemyId, true);
      if (this.targetActor === actor) this.setTarget(null);
    }
    if (msg.xp || msg.gold) {
      this.hud.pushEvent({
        icon: '⚔', kind: 'kill',
        text: `${msg.boss ? 'Boss' : 'Gegner'} besiegt` +
          (msg.xp ? ` · +${fmtNumber(msg.xp)} EP` : '') +
          (msg.gold ? ` · +${fmtNumber(msg.gold)} Gold` : '')
      });
    }
    this.audio?.sfx('death');
  }

  onCombat(msg) {
    const actor = this.playerActorById(msg.id);
    if (actor && msg.hp != null) actor.hp = msg.hp;
    if (this.player && msg.id === this.player.id && msg.hp != null) {
      this.player.hp = msg.hp;
      this.pushHud();
    }
  }

  onDamaged(msg) {
    if (!this.player) return;
    if (msg.id != null && this.player.id != null && msg.id !== this.player.id) {
      // Treffer an einem Mitspieler: nur Optik an dessen Figur
      const actor = this.playerActorById(msg.id);
      if (actor?.root) flashActor(actor);
      return;
    }
    const before = this.player.hp;
    this.player.hp = msg.hp ?? Math.max(0, this.player.hp - (msg.dmg || 0));
    const lost = Math.max(0, before - this.player.hp);
    this.postfx.flashDamage(Math.min(1, lost / Math.max(1, this.player.hpMax)) * 4 + 0.25);
    this.camera.addShake(0.2, 0.2);
    this.audio?.sfx('hit');
    if (this.playerController) this.showFloatingNumber(this.playerController.position, lost, 'self');
    this.pushHud();
  }

  onHeal(msg) {
    if (!this.player) return;
    if (msg.id != null && this.player.id != null && msg.id !== this.player.id) return;
    this.player.hp = msg.hp ?? this.player.hp;
    if (msg.mp != null) this.player.mp = msg.mp;
    this.postfx.flashHeal(0.35);
    if (this.playerController) {
      this.particles.burst('heal', this.playerController.position, { scale: 1 });
      this.showFloatingNumber(this.playerController.position, msg.amount, 'heal');
    }
    this.pushHud();
  }

  onAbsorbed(msg) {
    if (!this.player) return;
    this.player.absorb = Math.max(0, (this.player.absorb || 0) - (msg.amount || 0));
    this.postfx.pulseDistort(0.3, [1.0, 0.9, 0.5]);
    this.showFloatingNumber(this.playerController?.position, msg.amount, 'absorb');
  }

  onLevelUp(msg) {
    if (this.player) {
      this.player.level = msg.level ?? this.player.level;
      this.player.hp = msg.hp ?? this.player.hp;
      this.player.hpMax = msg.maxHp ?? this.player.hpMax;
    }
    this.audio?.sfx('levelup');
    this.particles.burst('levelUp', this.playerController?.position || new THREE.Vector3(), { scale: 2 });
    this.postfx.flashHeal(0.8);
    this.hud.pushEvent({ icon: '✨', kind: 'level', text: `Stufe ${msg.level} erreicht` });
    toast(`Stufe ${msg.level}!`, 'ok');
    this.rebuildAbilities();
    this.pushHud();
    this.send({ t: 'talent_view' });
  }

  onPlayerDied(msg) {
    if (!this.player) return;
    this.player.dead = true;
    this.player.hp = 0;
    this.postfx.applyPreset('night', 1.5);
    this.pushHud();
    this.showDeathScreen(msg.lost || 0);
    this.audio?.sfx('death');
  }

  onBoss(kind, msg) {
    switch (kind) {
      case 'spawn': {
        const panel = this.ui.get('dungeons');
        panel?.setBoss?.(msg.boss || msg);
        this.hud.pushEvent({
          icon: '☠', kind: 'dungeon',
          text: `Boss: ${msg.boss?.name || msg.name || 'Endgegner'}`
        });
        this.audio?.playMusic('boss');
        this.camera.addShake(0.5, 0.6);
        break;
      }
      case 'down':
        this.hud.pushEvent({ icon: '🏆', kind: 'dungeon', text: `Boss besiegt: ${msg.name || ''}`.trim() });
        this.camera.addShake(0.4, 0.5);
        break;
      case 'phase':
        this.hud.pushEvent({ icon: '⚡', kind: 'dungeon', text: `Phase ${msg.phase || '?'}` });
        this.camera.addShake(0.3, 0.4);
        break;
      case 'telegraph':
        if (msg.x != null) {
          this.particles.burst('smoke', new THREE.Vector3(msg.x, 0, msg.z), { scale: 1.2 });
          this.postfx.pulseDistort(0.2, [1, 0.6, 0.4]);
        }
        break;
      case 'ground':
        if (msg.x != null) {
          this.particles.burst('explosion', new THREE.Vector3(msg.x, 0, msg.z), { scale: 1.6 });
          this.camera.addShake(0.35, 0.35);
        }
        break;
      case 'summon':
        this.hud.pushEvent({ icon: '👹', kind: 'dungeon', text: 'Der Boss ruft Verstärkung' });
        break;
      case 'enrage':
        toast('Der Boss wird wütend!', 'warn');
        this.postfx.applyPreset('volcanic', 1.2);
        break;
      default: break;
    }
  }

  onTrap(msg) {
    if (msg.x == null) return;
    const pos = new THREE.Vector3(msg.x, 0, msg.z);
    const preset = msg.kind === 'poison' || msg.type === 'poison' ? 'shadow' : 'hit';
    this.particles.burst(preset, pos, { scale: 1.2 });
    if (msg.id != null && msg.id === this.player?.id) this.camera.addShake(0.25, 0.2);
  }

  /* ---------------------------------------------------------------------
     Todesbildschirm
     --------------------------------------------------------------------- */

  showDeathScreen(lostGold) {
    if (this.deathNode) return;
    const node = el('div.death-screen', { role: 'dialog', 'aria-label': 'Gestorben' },
      el('div.death-box', {},
        el('h2', {}, text('Du bist gefallen')),
        el('p', {}, text('Ashenmoor wartet nicht gern, aber es wartet.')),
        lostGold ? el('p.warn', {}, text(`Verloren: ${fmtNumber(lostGold)} Gold.`)) : null,
        el('button.btn.btn-primary', {
          type: 'button',
          on: { click: () => { this.net.respawn(); this.hideDeathScreen(); } }
        }, text('Am Schrein wiederkehren'))
      )
    );
    document.getElementById('ui')?.appendChild(node);
    this.deathNode = node;
    document.exitPointerLock?.();
  }

  hideDeathScreen() {
    if (this.deathNode) {
      this.deathNode.remove();
      this.deathNode = null;
    }
    this.postfx.applyPreset(this.currentZone?.biome || 'default', 1.0);
  }

  /* ---------------------------------------------------------------------
     Schwebende Zahlen
     --------------------------------------------------------------------- */

  showFloatingNumber(worldPos, value, kind = 'dmg') {
    if (!worldPos || !value) return;
    const layer = this.hud?.root;
    if (!layer) return;
    const v = new THREE.Vector3(worldPos.x, (worldPos.y || 0) + 2.2, worldPos.z).project(this.renderer.camera);
    if (v.z > 1 || v.z < -1) return;
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const node = el('div.float-text.float-' + kind, { style: { left: `${x}px`, top: `${y}px` } },
      text(kind === 'heal' ? `+${Math.round(value)}` : kind === 'absorb' ? `⛨ ${Math.round(value)}` : String(Math.round(value))));
    layer.appendChild(node);
    requestAnimationFrame(() => node.classList.add('is-up'));
    setTimeout(() => node.remove(), 1150);
  }

  /* ---------------------------------------------------------------------
     HUD
     --------------------------------------------------------------------- */

  pushHud() {
    const p = this.player;
    if (!p) return;
    this.hud.setPlayer({
      name: p.name, class: p.class, level: p.level,
      hp: p.hp, hpMax: p.hpMax, mp: p.mp, mpMax: p.mpMax,
      xp: p.xp, xpNeed: p.xpNeed, gold: p.gold
    });
    this.hud.state.dead = p.dead;
    this.hud.state.stamina = this.stamina;
  }

  /** Fertigkeitenleiste neu aufbauen (Klassenwahl, Talent gelernt). */
  /**
   * Fähigkeitsleiste füllen — nach der Belegung des **Servers**.
   *
   * Der Server kennt vier Slots (`useSkill`: 0–2 = Klassenfähigkeiten,
   * 3 = Talentfähigkeit). Die Leiste zeigt acht Felder; die letzten drei sind
   * bewusst leer, damit keine Taste etwas anderes tut, als sie anzeigt:
   *
   *   1 Angriff        → `castSlot(0)`  = Taste 1
   *   2–4 Klasse       → `castSlot(1..3)` = Server-Slots 0–2
   *   5 Talent         → `castSlot(4)`  = Server-Slot 3
   *   6 Heiltrank (H)  → `usePotion('hp')`, keine Servernummer
   *   7 Manatrank (J)  → `usePotion('mp')`, keine Servernummer
   *   8 leer           – wirklich leer, nicht nur unsichtbar
   */
  rebuildAbilities() {
    const cls = this.player?.class || 'warrior';
    // Sechs Klassenfähigkeiten, verteilt auf zwei Blöcke: Leiste 2–4 und 6–7.
    // Dazwischen liegt die Talentfähigkeit (Leiste 5) — dieselbe Anordnung wie
    // serverseitig (Slot 3 ist das Talent, nicht die vierte Fähigkeit).
    const all = classSkills(cls);
    const keyFor = [2, 3, 4, 6, 7];
    const skills = all.slice(0, 5).map((s, i) => ({
      icon: s.icon, name: s.name, cost: s.cost, desc: `${s.desc || ''} (Taste ${keyFor[i]})`, usable: true
    }));
    const talent = (this.player?.talentActives || [])[0];
    const basic = { icon: '⚔', name: 'Angriff', cost: 0, desc: 'Schlägt das Ziel vor dir (Taste 1).' };
    const talentSlot = talent
      ? { icon: talent.icon || '🌳', name: talent.name, cost: talent.cost || 0, desc: 'Talentfähigkeit (Taste 5)' }
      : { icon: '🌳', name: 'Talentfähigkeit', cost: 0, desc: 'Erst über den Talentbaum freischalten (Taste 5).', usable: false };
    const potions = [
      { icon: '🧪', name: 'Heiltrank', cost: 0, desc: 'Heiltrank trinken (Taste H). Übrig: ' + (this.player?.potions?.hp ?? 0) },
      { icon: '💙', name: 'Manatrank', cost: 0, desc: 'Manatrank trinken (Taste J). Übrig: ' + (this.player?.potions?.mp ?? 0) }
    ];
    // Reihenfolge: Angriff · Fähigkeit 1–3 · Talent · Fähigkeit 4–5 · Tränke.
    // `skills` hat bis zu fünf Einträge; fehlt einer, bleibt das Feld leer,
    // statt die Tränke nach links zu schieben.
    const row = [basic, ...skills.slice(0, 3), talentSlot, ...skills.slice(3, 5), ...potions];
    while (row.length < 10) row.push({ icon: '·', name: '—', cost: 0, desc: 'Frei', usable: false });
    this.hud.setAbilities(row.slice(0, 10));
    this.hud.setAbilityKeys?.(['1', '2', '3', '4', '5', '6', '7', 'H', 'J', '']);
  }

  /**
   * Abklingzeiten. Der Server schickt Restsekunden für die Slots 0–2 und
   * separat die Talentfähigkeiten; die Gesamtdauer stammt aus `data/skills.js`
   * (Anzeige only — der Server rechnet mit TalentModifikatoren).
   */
  pushCooldowns() {
    const cls = this.player?.class || 'warrior';
    const cd = this.player?.cooldowns || [0, 0, 0, 0, 0, 0];
    const defs = SKILLS[cls] || [];
    const talent = (this.player?.talentActives || [])[0];
    const talentCd = talent ? (this.player?.talentCooldowns?.[talent.id] || 0) : 0;
    // Reihenfolge wie die Leiste: Angriff · Skill 1–3 · Talent · Skill 4–5 · Tränke.
    this.hud.setCooldowns([
      { remaining: 0, total: 1 },
      { remaining: cd[0] || 0, total: defs[0]?.cd || 1 },
      { remaining: cd[1] || 0, total: defs[1]?.cd || 1 },
      { remaining: cd[2] || 0, total: defs[2]?.cd || 1 },
      { remaining: talentCd, total: talent?.cd || 1 },
      { remaining: cd[4] || 0, total: defs[3]?.cd || 1 },
      { remaining: cd[5] || 0, total: defs[4]?.cd || 1 },
      { remaining: 0, total: 1 },
      { remaining: 0, total: 1 },
      { remaining: 0, total: 1 }
    ]);
  }

  /* ---------------------------------------------------------------------
     Frame
     --------------------------------------------------------------------- */

  /**
   * Steht der Spieler an einer Zonengrenze?
   *
   * Die Übergänge kommen vom Server (`links`), die Position vom Server
   * (Bewegung ist autoritativ). Der Client entscheidet **nicht**, ob gereist
   * wird — er bietet es an. Ohne diese Prüfung könnte man an einer Grenze
   * vorbeilaufen, ohne je zu erfahren, dass es dort weitergeht.
   */
  checkZoneExit(x, z) {
    const links = this.zoneLinks || [];
    const radius = 4.5;
    const near = links.find(l => Math.hypot(l.x - x, l.z - z) <= radius) || null;
    if (!near) { this.pendingTravel = null; return; }
    if (this.pendingTravel?.to === near.to) return;   // schon angeboten
    this.pendingTravel = near;

    if (near.blocked) {
      toast(`${near.name} ist noch zu gefährlich (Stufe ${Math.max(1, near.level - 2)} nötig).`, 'warn');
    } else {
      toast(`Weiter nach ${near.name} — [E] drücken.`, 'info');
      this.audio?.sfx('click');
    }
  }

  /** Reise anbieten bzw. ausführen (Taste E nahe einer Grenze). */
  travelToLinkedZone() {
    const link = this.pendingTravel;
    if (!link) { toast('Hier ist keine Grenze.', 'info'); return false; }
    if (link.blocked) {
      toast(`Nach ${link.name} fehlen dir Stufen (ab Stufe ${Math.max(1, link.level - 2)}).`, 'warn');
      return false;
    }
    this.sendAction({ type: 'travel', zone: link.to });
    this.pendingTravel = null;
    return true;
  }

  update(dt, time) {
    this.stats.sessionSeconds = time || 0;
    this.stats.fps = this.renderer.stats.fps;
    this.stats.drawCalls = this.renderer.stats.drawCalls;
    this.stats.triangles = this.renderer.stats.triangles;
    this.latencyMs = this.net?.ping || 0;
    this.stamina = Math.max(0, Math.min(100, this.stamina));

    if (!this.inWorld) {
      /* Menü: langsam kreisende Kamera, sonst nichts */
      this.camera.yaw += dt * 0.02;
      this.camera.update(dt, {
        position: new THREE.Vector3(0, 1.6, 0),
        velocity: new THREE.Vector3()
      });
      this.particles.update(dt, this.renderer.camera.position);
      this.ui.update(dt);
      this.input.endFrame();
      return;
    }

    /* Kamera */
    const look = this.input.lookDelta();
    if (look.dx || look.dy) this.camera.orbit(look.dx, look.dy);
    const wheel = this.input.consumeWheel();
    if (wheel) this.camera.zoom(wheel * 0.01);
    this.cameraYaw = this.camera.getYaw();

    /* Spieler */
    if (this.playerController) {
      this.playerController.actor = this.world?.actors.getPlayerActor() || null;
      this.playerController.update(dt, this.input, this.camera);
      const pos = this.playerController.position;
      this.playerPosition = { x: pos.x, z: pos.z };
      this.playerFacing = this.playerController.facing;
      this.checkZoneExit(pos.x, pos.z);
      this.camera.update(dt, this.playerController.asCameraTarget(), (x, z) => this.world.heightAt(x, z));
    }

    /* Welt, Kulisse, Partikel */
    this.world?.update(dt, time);
    this.dungeonScene?.update?.(dt, time);
    this.particles.update(dt, this.renderer.camera.position);

    /* Berührungstipps (Tippen auf die Welt) */
    for (const tap of this.input.consumeTaps?.() || []) {
      if (tap.x != null) this.handleWorldClick(tap.x, tap.y);
    }

    /* Sehr nahe Gegner automatisch anvisieren (Einstellung) */
    if (this.settings.controls.autoTarget && !this.targetActor && this.playerController) {
      const near = this.world?.actors.nearestEnemy(
        this.playerController.position.x, this.playerController.position.z, 6);
      if (near) this.setTarget(near);
    }

    /* Zielanzeige nachführen */
    if (this.targetActor) {
      if (this.targetActor.dead || !this.world?.actors.actors.has(this.targetActor.id)) {
        this.setTarget(null);
      } else {
        this.pushTarget();
      }
    }

    /* HUD im Zehntelsekundentakt */
    this.hudTimer += dt;
    if (this.hudTimer > 0.1) {
      this.hudTimer = 0;
      this.pushHud();
      this.pushCooldowns();
      this.hud.setEnvironment({
        hour: this.renderer.currentHour(),
        weather: this.weather,
        ping: Math.round(this.latencyMs),
        fps: Math.round(this.stats.fps),
        online: this.onlineCount
      });
      this.hud.setZone(
        this.currentZoneName,
        this.world?.placeNameAt(this.playerPosition.x, this.playerPosition.z) || ''
      );
      this.ui.drawMinimap();
    }

    this.ui.update(dt);
    this.input.endFrame();

    /* Statistik für das Charakterfenster */
    this.stats.sessionSeconds = (performance.now() - this.enteredAt) / 1000;
  }

  render(dt) {
    if (this.inWorld) {
      if (this.settings.graphics.postfx) {
        this.postfx.update(dt);
        this.postfx.render(dt);
        // PostFX zeichnet selbst; die Sonne muss trotzdem mitwandern
        this.renderer.frame(dt, { target: this.playerController?.position, skipRender: true });
      } else {
        this.renderer.frame(dt, { target: this.playerController?.position });
      }
    } else {
      this.renderer.frame(dt, { target: new THREE.Vector3(0, 1.6, 0) });
    }
    this.joystick?.draw();
  }

  /* ---------------------------------------------------------------------
     Einstellungen
     --------------------------------------------------------------------- */

  applySettings(settings) {
    if (!settings) return;
    this.settings = settings;
    const g = settings.graphics || DEFAULTS.graphics;

    this.renderer.options.shadows = g.shadows !== false;
    this.renderer.renderer.shadowMap.enabled = g.shadows !== false;
    this.renderer.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, g.pixelRatio || 2));
    this.postfx.setEnabled(g.postfx !== false);
    this.postfx.setQuality(g.pixelRatio >= 2 ? 'high' : 'low');
    this.camera.sensitivity = 0.0035 * (settings.controls?.sensitivity || 1);
    this.camera.invertY = !!settings.controls?.invertY;

    document.documentElement.style.setProperty('--ui-scale', String(settings.interface?.scale || 1));
    document.body.classList.toggle('colorblind', !!settings.interface?.colorblind);
    document.body.classList.toggle('hide-fps', settings.interface?.showFps === false);

    this.applyVolumes();
    this.onResize();
  }

  applyVolumes() {
    const a = this.settings?.audio || DEFAULTS.audio;
    this.audio?.setVolume('master', a.master);
    this.audio?.setVolume('music', a.music);
    this.audio?.setVolume('sfx', a.sfx);
    this.audio?.setVolume('ambience', a.ambience);
  }

  /* ---------------------------------------------------------------------
     Zugriffe für die Fenster
     --------------------------------------------------------------------- */

  get currentDrag() { return currentDrag(); }

  get isTouch() { return matchMedia('(pointer: coarse)').matches; }

  currentHour() { return this.renderer?.currentHour() ?? 9; }

  currentHourString() {
    const h = this.currentHour();
    const hh = Math.floor(h);
    const mm = Math.floor((h - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  setWaypoint(point) {
    if (!point) { this.waypoint = null; return; }
    this.waypoint = point;
    this.hud.pushChat({
      channel: '[System]',
      text: `Wegpunkt: ${point.name || 'markiert'} (${Math.round(point.x)}, ${Math.round(point.z)})`
    });
  }

  setTrackedQuest(id) {
    this.trackedQuest = id || null;
  }

  /** Werkzeugtip im Beutel: Vergleich mit dem angelegten Teil. */
  inventoryTooltip(item, options = {}) {
    if (!item) return null;
    const equipped = item.slot ? this.player?.equipment?.[item.slot] : null;
    return itemTooltip(item, { showPrice: true, compare: equipped, equipped, ...options });
  }

  refresh(id) {
    // `vendor` ist ein Panel-*Typ*; die offenen Fenster heißen `vendor-<npcId>`.
    if (id === 'vendor') { this.ui?.refreshByPrefix?.('vendor-'); return; }
    const panel = this.ui?.instances?.get(id);
    if (!panel || !panel.open) return;
    try { panel.render(); } catch (e) { console.warn('[ui] render', id, e); }
  }

  refreshAll() {
    for (const id of this.ui?.instances?.keys() || []) this.refresh(id);
  }

  /** Fehler vom Server (global, nicht an eine Aktion gebunden). */
  onError(msg) {
    const reason = msg.reason || msg.error;
    const textValue = errorText(reason);
    if (reason === 'session_expired') {
      safeRemove('eternia.token');
      this.inWorld = false;
      this.teardownWorld();
      this.hud?.root?.classList.add('is-hidden');
      this.screens.showLogin(reason);
      return;
    }
    if (!this.inWorld) {
      this.screens.showError(reason);
      return;
    }
    toast(textValue, 'error');
  }

  /** Abgelehnte Aktion: Der Grund entscheidet über die Rückmeldung. */
  onRejected(msg) {
    const reason = msg.reason;
    const reasons = {
      cooldown: msg.left ? `Noch ${Number(msg.left).toFixed(1)} s` : 'Noch nicht bereit.',
      mana: 'Zu wenig Mana.',
      dead: 'Du bist tot.',
      stunned: 'Betäubt.',
      silenced: 'Zauber blockiert.',
      casting: 'Noch am Wirken.',
      too_far: 'Zu weit weg.',
      out_of_range: 'Außer Reichweite.',
      no_target: 'Kein Ziel.',
      unknown_skill: 'Diese Fertigkeit gibt es für deine Klasse nicht.',
      no_talent: 'Keine Talentfähigkeit geskillt.',
      bag_full: 'Beutel voll.',
      inventory_full: 'Beutel voll.',
      empty_slot: 'Der Platz ist leer.',
      bad_index: 'Ungültiger Platz.',
      no_instance: 'Du bist in keinem Verlies.',
      not_in_instance: 'Du bist in keinem Verlies.',
      not_leader: 'Nur der Anführer entscheidet das.',
      level_too_low: `Stufe ${msg.required ?? '?'} nötig.`,
      difficulty_too_low: `Diese Schwierigkeit ab Stufe ${msg.required ?? '?'}.`,
      not_enough_gold: `Es fehlen ${fmtNumber(msg.cost || 0)} Gold.`,
      unknown_vendor: 'Dieser Händler führt nichts.',
      unknown_ware: 'Diese Ware führt der Händler nicht.',
      bad_amount: 'Ungültige Menge.',
      already_in_instance: 'Du bist schon in einem Verlies.',
      already_in_match: 'Du bist schon im Arenamatch.',
      not_in_guild: 'Du bist in keiner Gilde.',
      not_in_group: 'Du bist in keiner Gruppe.',
      no_group: 'Dafür brauchst du eine Gruppe.',
      player_not_found: 'Spieler nicht gefunden.',
      player_offline: 'Der Spieler ist nicht online.',
      unknown_dungeon: 'Dieses Verlies gibt es nicht.',
      unknown_difficulty: 'Diese Schwierigkeit gibt es nicht.',
      invalid_group_size: 'Diese Gruppengröße passt nicht.',
      invalid_group_sizes: 'Diese Gruppengröße passt nicht.',
      group_too_small: 'Die Gruppe ist zu klein für dieses Verlies.',
      no_match: 'Kein laufendes Arenamatch.',
      quest_incomplete: 'Der Auftrag ist noch nicht erfüllt.',
      not_active: 'Dieser Auftrag läuft nicht.',
      already_claimed: 'Das wurde schon abgeholt.',
      not_completed: 'Noch nicht abgeschlossen.',
      not_in_mailbox: 'Die Sendung ist nicht mehr im Postfach.',
      unknown_instance: 'Diese Instanz gibt es nicht.',
      too_many_auctions: `Höchstens ${msg.max || 10} Auktionen gleichzeitig.`,
      too_many_jewels: 'Zu viele Juwelen im Beutel.',
      gem_not_owned: 'Dieses Juwel liegt nicht im Beutel.',
      not_equipped: 'Der Gegenstand ist nicht angelegt.',
      wrong_socket: 'Der Juwel passt nicht in diesen Sockel.',
      socket_occupied: 'Der Sockel ist belegt.',
      socket_empty: 'Der Sockel ist leer.',
      not_craftable: 'Dafür fehlen Material oder Rang.',
      rank_too_low: 'Der Berufsrang reicht nicht.',
      depleted: 'Der Knoten ist erschöpft.',
      rank_too_low_node: 'Der Berufsrang ist zu niedrig für diesen Knoten.',
      no_profession: 'Du hast den passenden Beruf nicht gelernt.',
      not_learned: 'Du hast das nicht gelernt.',
      not_unlocked: 'Noch nicht freigeschaltet.',
      no_points: 'Keine Talentpunkte übrig.',
      spec_locked: 'Spezialisierung erst ab Stufe 10.',
      tier_locked: 'Vorher Punkte im unteren Rang verteilen.',
      max_rank: 'Höchster Rang bereits erreicht.',
      wrong_spec: 'Das Talent gehört zu einer anderen Spezialisierung.',
      not_online: 'Der Spieler ist nicht online.'
    };
    const textValue = reasons[reason] || errorText(reason);
    if (msg.action === 'chat' && reason === 'no_group') {
      toast('Dafür brauchst du eine Gruppe.', 'warn');
      return;
    }
    toast(textValue, reason === 'cooldown' ? 'info' : 'warn');
    console.debug('[action_rejected]', msg.action, reason);
  }
}

/* =========================================================================
   4. HILFEN
   ========================================================================= */

/** Layoutkennungen, für die es eine Verlieskulisse gibt. */
const DUNGEON_LAYOUT_IDS = new Set(['katakomben', 'festung', 'minen', 'kloster', 'hoellenschlund', 'drachenhort', 'schattenriss']);

/** Effekt über der Figur aufblitzen lassen (Treffer). */
function flashActor(actor) {
  if (!actor) return;
  actor.hitFlash = 0.18;
  const root = actor.root;
  if (!root) return;
  root.traverse?.((o) => {
    if (o.isMesh && o.material && o.material.emissive) {
      if (!o.material.userData?.baseEmissive) {
        o.material.userData = o.material.userData || {};
        o.material.userData.baseEmissive = o.material.emissive.getHex();
      }
      o.material.emissive.setHex(0x882222);
    }
  });
}

function findSkill(classId, id) {
  return (SKILLS[classId] || []).find(s => s.id === id) || null;
}

function skillHeal(skill) {
  return !!skill && (skill.heal === true || /heal|mend|renew|rejuv/i.test(String(skill.id || '')));
}

function sfxForSkill(skill) {
  if (!skill) return 'swing';
  if (skillHeal(skill)) return 'heal';
  if (/fire|meteor/i.test(skill.id)) return 'fire';
  if (/frost|ice|nova/i.test(skill.id)) return 'ice';
  if (/light|smite|holy/i.test(skill.id)) return 'lightning';
  if (/arrow|shot|knife/i.test(skill.id)) return 'arrow';
  return 'swing';
}

function presetForSkill(skill) {
  const id = String(skill?.id || '');
  if (skillHeal(skill)) return 'heal';
  if (/fire|meteor|consecrat/i.test(id)) return 'fire';
  if (/frost|ice|nova/i.test(id)) return 'ice';
  if (/light|smite|holy/i.test(id)) return 'holy';
  if (/shadow|corrupt|drain|poison/i.test(id)) return 'shadow';
  if (/arrow|shot|knife/i.test(id)) return 'hit';
  return 'hit';
}

function weatherName(weather) {
  return ({
    clear: 'klar', cloudy: 'bewölkt', rain: 'Regen', storm: 'Sturm',
    snow: 'Schneefall', ash: 'Ascheregen'
  })[weather] || weather;
}

/** Aus der Server-Talentansicht die Verteilung rekonstruieren (Spec → Talent → Rang). */
function allocationFromView(view) {
  const out = {};
  for (const spec of view?.specs || []) {
    const ranks = {};
    for (const talent of spec.talents || []) {
      if (talent.rank > 0) ranks[talent.id] = talent.rank;
    }
    if (Object.keys(ranks).length) out[spec.id] = ranks;
  }
  return out;
}

function isTextFocus() {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
}

/** WebSocket-Adresse aus der Seite ableiten (funktioniert auch im Proxy). */
/**
 * WebSocket-Adresse des Servers.
 *
 * Die Seite wird unter derselben Adresse ausgeliefert wie der WebSocket
 * (`/game/` und `/ws` liegen auf demselben Server), deshalb genügt der
 * Hostname der Seite. `localhost` wird bewusst nicht verwendet: In der
 * Vorschau läuft der Browser des Nutzers nicht im Container, `localhost` zeigt
 * dort auf seinen eigenen Rechner.
 */
function defaultServerUrl() {
  if (typeof location === 'undefined') return 'ws://localhost:8080/ws';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

function safeGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function safeSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* privater Modus */ }
}

function safeRemove(key) {
  try { localStorage.removeItem(key); } catch { /* egal */ }
}

/* =========================================================================
   5. START
   ========================================================================= */

const game = new Game();
window.game = game;

window.addEventListener('error', (e) => {
  console.error('[eternia] Fehler:', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[eternia] unbehandelte Zusage:', e.reason);
});

game.boot().catch((e) => {
  console.error('[eternia] Start fehlgeschlagen', e);
  const boot = document.getElementById('boot');
  if (boot) {
    clear(boot);
    boot.appendChild(el('div.screen-card', {},
      el('h2', {}, text('ETERNIA konnte nicht starten')),
      el('p', {}, text(String(e?.message || e))),
      el('p.hint', {}, text('Meist fehlt WebGL oder ein Modul. Die Browser-Konsole nennt die Datei.'))
    ));
  }
});

export { game, Game };
