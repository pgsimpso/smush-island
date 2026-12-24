import { createSeededRng, hashString, type GameTimeInfo } from './clock';

export type MarketArchetype = 'fluctuating' | 'small_spike' | 'large_spike' | 'decreasing';

export interface WeeklyMarketState {
  weekKey: string;
  archetype: MarketArchetype;
  prevArchetype: MarketArchetype;
  sundayBuyPrice: number;
  /** 12 half-day prices: Mon AM (0), Mon PM (1), ..., Sat AM (10), Sat PM (11) */
  halfDayPrices: number[];
  /** WeekKey when player bought their currently held Crisp Biscuit Bunches */
  heldPurchaseWeekKey: string | null;
  heldAvgBuyPrice: number;
}

const ARCHETYPE_TRANSITIONS: Record<MarketArchetype, readonly [MarketArchetype, number][]> = {
  fluctuating: [['fluctuating', 0.20], ['large_spike', 0.30], ['decreasing', 0.15], ['small_spike', 0.35]],
  large_spike: [['fluctuating', 0.50], ['large_spike', 0.05], ['decreasing', 0.20], ['small_spike', 0.25]],
  decreasing: [['fluctuating', 0.25], ['large_spike', 0.45], ['decreasing', 0.05], ['small_spike', 0.25]],
  small_spike: [['fluctuating', 0.45], ['large_spike', 0.25], ['decreasing', 0.15], ['small_spike', 0.15]]
};

function pickNextArchetype(prev: MarketArchetype, r: number): MarketArchetype {
  let acc = 0;
  for (const [arch, w] of ARCHETYPE_TRANSITIONS[prev]) {
    acc += w;
    if (r <= acc) return arch;
  }
  return 'fluctuating';
}

/**
 * Generates deterministic ACNH-inspired Mon–Sat AM/PM buyback curves across all 4 classic archetypes:
 * - `fluctuating`: oscillating highs (95%–140%) & gentle dips (60%–85%)
 * - `small_spike`: steady dip followed by a 5-step hump peaking around 140%–200%
 * - `large_spike`: steady dip followed by a thrilling 3-step moonshot peaking at 240%–560%
 * - `decreasing`: gentle downward slide (85% -> 45%, strongly boosting next week's Large Spike odds!)
 */
export function generateWeeklyMarket(
  weekKey: string,
  prevArchetype: MarketArchetype = 'fluctuating',
  forcedArchetype?: MarketArchetype
): WeeklyMarketState {
  const rng = createSeededRng(hashString(`biscuit_market_${weekKey}`));
  const sundayBuyPrice = 90 + Math.floor(rng() * 21); // 90..110 Bells
  const archetype = forcedArchetype ?? pickNextArchetype(prevArchetype, rng());
  const prices: number[] = new Array(12).fill(sundayBuyPrice);

  const mult = (lo: number, hi: number) => Math.max(35, Math.round(sundayBuyPrice * (lo + rng() * (hi - lo))));

  if (archetype === 'fluctuating') {
    for (let i = 0; i < 12; i++) {
      const highPhase = i % 4 === 0 || i % 4 === 2;
      prices[i] = highPhase ? mult(0.95, 1.40) : mult(0.60, 0.85);
    }
  } else if (archetype === 'decreasing') {
    let rate = 0.86 + rng() * 0.04;
    for (let i = 0; i < 12; i++) {
      prices[i] = Math.max(38, Math.round(sundayBuyPrice * rate));
      rate -= 0.03 + rng() * 0.025;
    }
  } else if (archetype === 'small_spike') {
    const start = 2 + Math.floor(rng() * 6); // 2..7
    let rate = 0.84;
    for (let i = 0; i < 12; i++) {
      if (i < start) {
        prices[i] = Math.round(sundayBuyPrice * rate);
        rate -= 0.035;
      } else if (i === start) {
        prices[i] = mult(0.92, 1.35);
      } else if (i === start + 1) {
        prices[i] = mult(1.05, 1.45);
      } else if (i === start + 2) {
        prices[i] = mult(1.45, 2.00); // Small Spike Peak!
      } else if (i === start + 3) {
        prices[i] = mult(1.25, 1.65);
      } else {
        prices[i] = mult(0.55, 0.85);
      }
    }
  } else {
    // Large Spike!
    const start = 2 + Math.floor(rng() * 6); // 2..7
    let rate = 0.85;
    for (let i = 0; i < 12; i++) {
      if (i < start) {
        prices[i] = Math.round(sundayBuyPrice * rate);
        rate -= 0.04;
      } else if (i === start) {
        prices[i] = mult(0.95, 1.40);
      } else if (i === start + 1) {
        prices[i] = mult(1.45, 2.10);
      } else if (i === start + 2) {
        prices[i] = mult(2.50, 5.50); // Huge Jackpot Peak!
      } else if (i === start + 3) {
        prices[i] = mult(1.40, 2.00);
      } else if (i === start + 4) {
        prices[i] = mult(0.90, 1.35);
      } else {
        prices[i] = mult(0.45, 0.78);
      }
    }
  }

  return {
    weekKey,
    archetype,
    prevArchetype,
    sundayBuyPrice,
    halfDayPrices: prices,
    heldPurchaseWeekKey: null,
    heldAvgBuyPrice: 0
  };
}

export function getMarketSlotIndex(time: Pick<GameTimeInfo, 'dayOfWeek' | 'isAm'> & { islandDayOfWeek?: number }): number {
  const dow = time.islandDayOfWeek ?? time.dayOfWeek;
  if (dow === 0) return -1; // Sunday: Truffle sells in AM, Barnaby doesn't buy biscuits on Sunday
  return (dow - 1) * 2 + (time.isAm ? 0 : 1); // 0..11
}

export function getCurrentBiscuitSellPrice(
  market: WeeklyMarketState,
  time: Pick<GameTimeInfo, 'dayOfWeek' | 'isAm'> & { islandDayOfWeek?: number }
): number | null {
  const slot = getMarketSlotIndex(time);
  if (slot < 0 || slot >= market.halfDayPrices.length) return null;
  return market.halfDayPrices[slot];
}

export function isSundayBiscuitVendorOpen(
  time: Pick<GameTimeInfo, 'dayOfWeek' | 'isAm'> & { islandDayOfWeek?: number }
): boolean {
  const dow = time.islandDayOfWeek ?? time.dayOfWeek;
  return dow === 0 && time.isAm;
}

export function sanitizeWeeklyMarketState(raw: unknown, fallbackWeekKey: string): WeeklyMarketState {
  const fresh = generateWeeklyMarket(fallbackWeekKey);
  if (!raw || typeof raw !== 'object') return fresh;
  const r = raw as Record<string, unknown>;
  const validArch: readonly MarketArchetype[] = ['fluctuating', 'small_spike', 'large_spike', 'decreasing'];
  if (typeof r.weekKey === 'string' && r.weekKey.trim()) fresh.weekKey = r.weekKey;
  if (typeof r.archetype === 'string' && validArch.includes(r.archetype as MarketArchetype)) fresh.archetype = r.archetype as MarketArchetype;
  if (typeof r.prevArchetype === 'string' && validArch.includes(r.prevArchetype as MarketArchetype)) fresh.prevArchetype = r.prevArchetype as MarketArchetype;
  if (typeof r.sundayBuyPrice === 'number' && Number.isFinite(r.sundayBuyPrice)) {
    fresh.sundayBuyPrice = Math.max(50, Math.min(200, Math.floor(r.sundayBuyPrice)));
  }
  if (Array.isArray(r.halfDayPrices) && r.halfDayPrices.length === 12) {
    fresh.halfDayPrices = r.halfDayPrices.map((n) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1200, Math.max(20, Math.floor(n))) : 100));
  }
  if (typeof r.heldPurchaseWeekKey === 'string') fresh.heldPurchaseWeekKey = r.heldPurchaseWeekKey;
  if (typeof r.heldAvgBuyPrice === 'number' && Number.isFinite(r.heldAvgBuyPrice)) fresh.heldAvgBuyPrice = Math.max(0, Math.floor(r.heldAvgBuyPrice));
  return fresh;
}
