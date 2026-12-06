/**
 * ETERNIA – Wirtschaft: Bankfach, Kontor und Auktionshaus.
 *
 * Drei getrennte Dienste mit unterschiedlicher Absicht:
 *
 *  1. BANK (Kontor) – persönliche Fächer. Gegenstände bleiben erhalten,
 *     Gold kann eingelagert werden. Kein Handel, kein Verfall.
 *
 *  2. AUKTION – Spielerhandel. Ein Verkäufer stellt ein Item ein (Gebühr),
 *     Käufer bieten oder kaufen sofort. Der Server verwahrt das Item während
 *     der Auktion (nie im Besitz des Verkäufers oder Käufers), sodass
 *     Duplizieren nicht möglich ist.
 *
 *  3. HÄNDLER-RABATT – Fraktionsruf senkt Preise (aus `contracts.js`).
 *
 * Alle Preise sind Ganzzahlen in Gold. Es gibt keine Negativbeträge, keine
 * Gebührenumgehung: jede Auktion wird mit einer Anfangsgebühr belegt und
 * abgelaufene Auktionen wandern ins Postfach des Verkäufers.
 */

import { randomUUID } from 'node:crypto';

/* =========================================================
   CONTEN
   ========================================================= */

export const BANK_RULES = {
  slots: 60,                    // persönliche Fächer
  slotsPerExpansion: 20,        // kaufbare Erweiterung
  expansionCost: 2500,
  maxExpansions: 3,
  goldDepositFeeRate: 0,        // Einlagern von Gold ist kostenlos
  goldWithdrawFeeRate: 0        // Auszahlen ebenfalls
};

export const AUCTION_RULES = {
  slots: 10,                    // gleichzeitige Auktionen pro Spieler
  minDurationHours: 2,
  maxDurationHours: 48,
  defaultDurationHours: 24,
  listingFeeRate: 0.05,         // 5 % des Startpreises, mindestens 1 Gold
  minListingFee: 1,
  cutRate: 0.10,                // 10 % Verkaufsprovision
  minBidIncrement: 0.05,        // mindestens 5 % über dem letzten Gebot
  minBidIncrementGold: 1,
  maxPrice: 1000000,
  // Auktionsdauer in Stunden, die angeboten werden
  durations: [2, 8, 24, 48]
};

export const AUCTION_STATUS = {
  ACTIVE: 'active',
  SOLD: 'sold',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled'
};

/* =========================================================
   BANK
   ========================================================= */

export function bankCapacity(bank) {
  const expansions = bank?.expansions || 0;
  return BANK_RULES.slots + expansions * BANK_RULES.slotsPerExpansion;
}

export function bankUsed(bank) {
  return (bank?.slots || []).filter(Boolean).length;
}

/**
 * Gegenstand einlagern. Gibt einen neuen Bankzustand zurück (unveränderlich).
 */
export function bankDeposit(bank, item, { now = Date.now() } = {}) {
  if (!item) return { ok: false, reason: 'no_item' };
  const state = normalizeBank(bank);
  const cap = bankCapacity(state);
  const free = state.slots.findIndex(s => s === null);
  if (free < 0 && bankUsed(state) >= cap) {
    return { ok: false, reason: 'bank_full', capacity: cap };
  }
  const idx = free >= 0 ? free : state.slots.length;
  state.slots[idx] = { item, depositedAt: now };
  return { ok: true, bank: state, index: idx };
}

export function bankWithdraw(bank, index) {
  const state = normalizeBank(bank);
  const entry = state.slots[index];
  if (!entry) return { ok: false, reason: 'empty_slot' };
  state.slots[index] = null;
  return { ok: true, bank: state, item: entry.item };
}

export function bankExpand(bank, { gold = 0 } = {}) {
  const state = normalizeBank(bank);
  if ((state.expansions || 0) >= BANK_RULES.maxExpansions) {
    return { ok: false, reason: 'max_expansions', max: BANK_RULES.maxExpansions };
  }
  if (gold < BANK_RULES.expansionCost) {
    return { ok: false, reason: 'not_enough_gold', cost: BANK_RULES.expansionCost, gold };
  }
  state.expansions = (state.expansions || 0) + 1;
  return { ok: true, bank: state, cost: BANK_RULES.expansionCost, capacity: bankCapacity(state) };
}

export function bankDepositGold(bank, { amount, gold }) {
  const state = normalizeBank(bank);
  const n = Math.floor(Number(amount) || 0);
  if (n <= 0) return { ok: false, reason: 'invalid_amount' };
  if (gold < n) return { ok: false, reason: 'not_enough_gold', gold };
  state.gold = (state.gold || 0) + n;
  return { ok: true, bank: state, amount: n };
}

export function bankWithdrawGold(bank, { amount }) {
  const state = normalizeBank(bank);
  const n = Math.floor(Number(amount) || 0);
  if (n <= 0) return { ok: false, reason: 'invalid_amount' };
  if ((state.gold || 0) < n) return { ok: false, reason: 'not_enough_bank_gold', gold: state.gold || 0 };
  state.gold -= n;
  return { ok: true, bank: state, amount: n };
}

export function normalizeBank(bank) {
  const state = bank && typeof bank === 'object' ? { ...bank } : {};
  state.slots = Array.isArray(state.slots) ? [...state.slots] : [];
  state.expansions = state.expansions || 0;
  state.gold = state.gold || 0;
  // Auf volle Kapazität auffüllen, damit Indizes stabil bleiben
  const cap = bankCapacity(state);
  while (state.slots.length < cap) state.slots.push(null);
  if (state.slots.length > cap) state.slots.length = cap;
  return state;
}

export function bankView(bank) {
  const state = normalizeBank(bank);
  return {
    capacity: bankCapacity(state),
    used: bankUsed(state),
    gold: state.gold,
    expansions: state.expansions,
    nextExpansionCost: state.expansions >= BANK_RULES.maxExpansions ? null : BANK_RULES.expansionCost,
    slots: state.slots.map((e, i) => (e ? { index: i, item: e.item, depositedAt: e.depositedAt } : null))
  };
}

/* =========================================================
   AUKTIONSHAUS
   ========================================================= */

export function listingFee(startPrice) {
  return Math.max(AUCTION_RULES.minListingFee, Math.ceil(startPrice * AUCTION_RULES.listingFeeRate));
}

export function auctionCut(salePrice) {
  return Math.floor(salePrice * AUCTION_RULES.cutRate);
}

export function minBidFor(auction) {
  const base = auction.lastBid ?? auction.startPrice;
  const step = Math.max(AUCTION_RULES.minBidIncrementGold, Math.ceil(base * AUCTION_RULES.minBidIncrement) - base);
  return auction.lastBid ? auction.lastBid + Math.max(AUCTION_RULES.minBidIncrementGold, Math.ceil(auction.lastBid * AUCTION_RULES.minBidIncrement)) : auction.startPrice;
}

/**
 * Auktion einstellen.
 * Das Item wird sofort aus dem Inventar entfernt und in der Auktion verwahrt.
 */
export function createAuction({ sellerId, sellerName, item, startPrice, buyoutPrice = null, durationHours = AUCTION_RULES.defaultDurationHours, now = Date.now() }) {
  if (!item) return { ok: false, reason: 'no_item' };
  const start = Math.floor(Number(startPrice) || 0);
  if (start < 1 || start > AUCTION_RULES.maxPrice) return { ok: false, reason: 'bad_price', min: 1, max: AUCTION_RULES.maxPrice };
  if (buyoutPrice !== null && buyoutPrice !== undefined) {
    const buy = Math.floor(Number(buyoutPrice) || 0);
    if (buy <= start) return { ok: false, reason: 'buyout_too_low', startPrice: start };
    if (buy > AUCTION_RULES.maxPrice) return { ok: false, reason: 'bad_price', max: AUCTION_RULES.maxPrice };
  }
  const hours = Math.floor(Number(durationHours) || AUCTION_RULES.defaultDurationHours);
  if (hours < AUCTION_RULES.minDurationHours || hours > AUCTION_RULES.maxDurationHours) {
    return { ok: false, reason: 'bad_duration', min: AUCTION_RULES.minDurationHours, max: AUCTION_RULES.maxDurationHours };
  }

  return {
    ok: true,
    auction: {
      id: 'a' + randomUUID().slice(0, 8),
      sellerId, sellerName,
      item,
      startPrice: start,
      buyoutPrice: buyoutPrice === null || buyoutPrice === undefined ? null : Math.floor(Number(buyoutPrice)),
      lastBid: null,
      lastBidderId: null,
      lastBidderName: null,
      bidCount: 0,
      createdAt: now,
      endsAt: now + hours * 3600000,
      durationHours: hours,
      fee: listingFee(start),
      status: AUCTION_STATUS.ACTIVE,
      history: []
    }
  };
}

/** Bieten. Gibt den Betrag zurück, der vom Bieter einbehalten werden muss. */
export function placeBid(auction, { bidderId, bidderName, amount, gold, now = Date.now() }) {
  if (auction.status !== AUCTION_STATUS.ACTIVE) return { ok: false, reason: 'auction_closed' };
  if (auction.endsAt <= now) return { ok: false, reason: 'auction_ended' };
  if (bidderId === auction.sellerId) return { ok: false, reason: 'own_auction' };
  const n = Math.floor(Number(amount) || 0);
  const min = minBidFor(auction);
  if (n < min) return { ok: false, reason: 'bid_too_low', min };
  if (gold < n) return { ok: false, reason: 'not_enough_gold', gold };
  if (auction.buyoutPrice && n >= auction.buyoutPrice) {
    return { ok: false, reason: 'use_buyout', buyout: auction.buyoutPrice };
  }
  // Bietet der gleiche Spieler erneut, zählt nur die Differenz zum alten Gebot
  const refund = auction.lastBidderId === bidderId ? (auction.lastBid || 0) : 0;
  const charge = n - refund;
  if (gold < charge) return { ok: false, reason: 'not_enough_gold', gold, charge };

  const previous = auction.lastBidderId
    ? { id: auction.lastBidderId, name: auction.lastBidderName, amount: auction.lastBid }
    : null;
  auction.lastBid = n;
  auction.lastBidderId = bidderId;
  auction.lastBidderName = bidderName;
  auction.bidCount += 1;
  auction.history.unshift({ at: now, bidderId, bidderName, amount: n });
  if (auction.history.length > 20) auction.history.length = 20;
  // Weiches Ende: letzte 5 Minuten verlängern um 2 Minuten (kein Sniping)
  if (auction.endsAt - now < 5 * 60000) auction.endsAt = now + 2 * 60000;

  return { ok: true, auction, charge, refund, previous };
}

/** Sofortkauf. */
export function buyout(auction, { buyerId, buyerName, gold, now = Date.now() }) {
  if (auction.status !== AUCTION_STATUS.ACTIVE) return { ok: false, reason: 'auction_closed' };
  if (auction.endsAt <= now) return { ok: false, reason: 'auction_ended' };
  if (!auction.buyoutPrice) return { ok: false, reason: 'no_buyout' };
  if (buyerId === auction.sellerId) return { ok: false, reason: 'own_auction' };
  if (gold < auction.buyoutPrice) return { ok: false, reason: 'not_enough_gold', gold, price: auction.buyoutPrice };

  const previous = auction.lastBidderId
    ? { id: auction.lastBidderId, name: auction.lastBidderName, amount: auction.lastBid }
    : null;
  const price = auction.buyoutPrice;
  const cut = auctionCut(price);
  auction.status = AUCTION_STATUS.SOLD;
  auction.soldAt = now;
  auction.buyerId = buyerId;
  auction.buyerName = buyerName;
  auction.finalPrice = price;
  auction.cut = cut;
  auction.endedAt = now;

  return {
    ok: true, auction,
    price, cut, sellerReceives: price - cut,
    // Der bisherige Höchstbieter bekommt sein Gold zurück
    refund: previous,
    item: auction.item
  };
}

/** Auktion abbrechen (nur vor dem ersten Gebot durch den Verkäufer). */
export function cancelAuction(auction, { sellerId }) {
  if (auction.sellerId !== sellerId) return { ok: false, reason: 'not_owner' };
  if (auction.status !== AUCTION_STATUS.ACTIVE) return { ok: false, reason: 'auction_closed' };
  if (auction.bidCount > 0) return { ok: false, reason: 'has_bids' };
  auction.status = AUCTION_STATUS.CANCELLED;
  auction.endedAt = Date.now();
  return { ok: true, auction, item: auction.item };
}

/**
 * Abgelaufene Auktionen abwickeln.
 * @returns {{sold: Array, expired: Array}}
 */
export function settleAuctions(auctions, now = Date.now()) {
  const sold = [];
  const expired = [];
  for (const a of auctions) {
    if (a.status !== AUCTION_STATUS.ACTIVE) continue;
    if (a.endsAt > now) continue;
    if (a.lastBid && a.lastBidderId) {
      // Mit Gebot: verkauft an den Höchstbieter
      const cut = auctionCut(a.lastBid);
      a.status = AUCTION_STATUS.SOLD;
      a.soldAt = now;
      a.endedAt = now;
      a.buyerId = a.lastBidderId;
      a.buyerName = a.lastBidderName;
      a.finalPrice = a.lastBid;
      a.cut = cut;
      sold.push({ auction: a, sellerReceives: a.lastBid - cut });
    } else {
      a.status = AUCTION_STATUS.EXPIRED;
      a.endedAt = now;
      expired.push({ auction: a, item: a.item });
    }
  }
  return { sold, expired };
}

/* =========================================================
   ANSICHT
   ========================================================= */

export function auctionView(a, now = Date.now()) {
  return {
    id: a.id,
    sellerId: a.sellerId,
    sellerName: a.sellerName,
    item: a.item,
    startPrice: a.startPrice,
    buyoutPrice: a.buyoutPrice,
    currentBid: a.lastBid,
    currentBidder: a.lastBidderName,
    bidCount: a.bidCount,
    minBid: a.status === AUCTION_STATUS.ACTIVE ? minBidFor(a) : null,
    createdAt: a.createdAt,
    endsAt: a.endsAt,
    secondsLeft: Math.max(0, Math.ceil((a.endsAt - now) / 1000)),
    status: a.status,
    quality: a.item?.rarity || 'common'
  };
}

/**
 * Marktübersicht mit Filtern (Suche nach Name, Slot, Rarität, Preis).
 * Der Client filtert nicht selbst — sonst wäre die Datenmenge unehrlich.
 */
export function auctionsView(auctions, { query = '', slot = null, rarity = null, maxPrice = null, onlyBuyout = false, sort = 'ending', now = Date.now() } = {}) {
  let list = auctions.filter(a => a.status === AUCTION_STATUS.ACTIVE && a.endsAt > now);
  const q = String(query || '').toLowerCase();
  if (q) list = list.filter(a => String(a.item?.name || '').toLowerCase().includes(q));
  if (slot) list = list.filter(a => a.item?.slot === slot);
  if (rarity) list = list.filter(a => a.item?.rarity === rarity);
  if (maxPrice) list = list.filter(a => (a.buyoutPrice ?? a.startPrice) <= maxPrice);
  if (onlyBuyout) list = list.filter(a => !!a.buyoutPrice);

  const sorters = {
    ending: (a, b) => a.endsAt - b.endsAt,
    newest: (a, b) => b.createdAt - a.createdAt,
    priceAsc: (a, b) => (a.buyoutPrice ?? a.startPrice) - (b.buyoutPrice ?? b.startPrice),
    priceDesc: (a, b) => (b.buyoutPrice ?? b.startPrice) - (a.buyoutPrice ?? a.startPrice),
    bids: (a, b) => b.bidCount - a.bidCount
  };
  list.sort(sorters[sort] || sorters.ending);

  return {
    count: list.length,
    auctions: list.slice(0, 100).map(a => auctionView(a, now)),
    filters: { query, slot, rarity, maxPrice, onlyBuyout, sort }
  };
}

/** Eigene Auktionen und Gebote eines Spielers. */
export function myAuctionsView(auctions, charId, now = Date.now()) {
  const mine = auctions.filter(a => a.sellerId === charId);
  const bids = auctions.filter(a => a.lastBidderId === charId);
  return {
    listing: mine.map(a => auctionView(a, now)),
    bidding: bids.map(a => auctionView(a, now)),
    activeCount: mine.filter(a => a.status === AUCTION_STATUS.ACTIVE).length,
    maxSlots: AUCTION_RULES.slots
  };
}

/** Vorschlagspreis für ein Item (Händler- und Auktionsrichtwert). */
export function suggestedPrice(item) {
  if (!item) return 1;
  const base = Math.max(1, item.sellValue || 1);
  const rarityFactor = { common: 1, uncommon: 1.8, rare: 3.2, epic: 6, legendary: 12, mythic: 24 }[item.rarity] || 1;
  const ilvl = Math.max(1, item.ilvl || 1);
  return Math.round(base * rarityFactor * (1 + ilvl / 40));
}
