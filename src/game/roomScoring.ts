import { FURNITURE_BY_ID } from '../data/furniture';
import type { FurnitureSetId } from '../data/types';
import type { PlacedFurniture } from './worldMap';

export interface HomeExpansionTier {
  tier: number;
  name: string;
  loanAmount: number;
  storageCapacity: number;
  rooms: number;
  description: string;
}

export const HOME_EXPANSION_TIERS: readonly HomeExpansionTier[] = [
  { tier: 0, name: 'Starter Camper Tent', loanAmount: 3000, storageCapacity: 40, rooms: 1, description: 'Cozy canvas starter tent with basic storage.' },
  { tier: 1, name: 'Cozy Doghouse Cottage', loanAmount: 6500, storageCapacity: 80, rooms: 1, description: 'Timber-framed cottage with sunny windows & warm fireplace.' },
  { tier: 2, name: 'Sunroom Cottage', loanAmount: 12000, storageCapacity: 140, rooms: 2, description: 'Adds a bright botanical sunroom nook & expanded storage.' },
  { tier: 3, name: 'Hearthside Villa', loanAmount: 20000, storageCapacity: 220, rooms: 3, description: 'Adds a cozy library side wing & generous wardrobe vault.' },
  { tier: 4, name: 'Grand Smush Manor', loanAmount: 0, storageCapacity: 360, rooms: 4, description: 'Peak island home with attic gallery & 360-slot storage!' }
] as const;

export type InteriorRank = 'B' | 'A' | 'S' | 'S+';

export interface InteriorScoreBreakdown {
  totalScore: number;
  rank: InteriorRank;
  itemCount: number;
  baseItemPoints: number;
  setCohesionBonus: number;
  colorHarmonyBonus: number;
  slotBalanceBonus: number;
  lightingBonus: number;
  bestSet: FurnitureSetId | null;
  tip: string;
}

export interface MailboxLetter {
  id: string;
  weekKey: string;
  sender: string;
  subject: string;
  body: string;
  rank?: InteriorRank;
  score?: number;
  rewardBells: number;
  rewardItemId?: string;
  read: boolean;
  claimed: boolean;
}

export function getHomeExpansionTier(tier: number): HomeExpansionTier {
  const idx = Math.max(0, Math.min(HOME_EXPANSION_TIERS.length - 1, Math.floor(tier)));
  return HOME_EXPANSION_TIERS[idx];
}

export function getHomeStorageCapacity(homeTier: number, extraSlots = 0): number {
  return getHomeExpansionTier(homeTier).storageCapacity + Math.max(0, extraSlots);
}

/**
 * Cozy Kennel Academy (CKA) weekly room evaluator:
 * Scores Pip's interior based on craft value, furniture set cohesion, color harmony,
 * floor/wall/ceiling slot balance, and warm lighting placement!
 */
export function evaluateHomeInterior(placedFurniture: readonly PlacedFurniture[], homeTier = 1): InteriorScoreBreakdown {
  const indoor = placedFurniture.filter((f) => f.scene === 'tent' || f.scene === 'house');
  if (indoor.length === 0) {
    return {
      totalScore: 500,
      rank: 'B',
      itemCount: 0,
      baseItemPoints: 500,
      setCohesionBonus: 0,
      colorHarmonyBonus: 0,
      slotBalanceBonus: 0,
      lightingBonus: 0,
      bestSet: null,
      tip: 'Place cozy furniture, wall decor, or a lamp inside your home to raise your CKA rank!'
    };
  }

  let baseItemPoints = 0;
  let uniqueLightCount = 0;
  const setCounts = new Map<FurnitureSetId, number>();
  const colorFamilies = new Map<string, number>();
  const slotsUsed = new Set<'floor' | 'wall' | 'ceiling'>();
  const uniqueIds = new Set<string>();

  const classifyColor = (hex: string): string => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return 'warm';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (r > 190 && g > 175 && b > 140) return 'cream';
    if (r >= g && r >= b) return g > 150 ? 'warm_gold' : 'coral_wood';
    if (g >= r && g >= b) return 'sage_mint';
    return 'sky_slate';
  };

  for (const item of indoor) {
    const def = FURNITURE_BY_ID[item.furnitureId];
    if (!def) continue;
    const isDuplicate = uniqueIds.has(item.furnitureId);
    uniqueIds.add(item.furnitureId);
    baseItemPoints += isDuplicate ? 320 : 680 + Math.round(def.buyPrice * 0.45);
    const slot = def.slot ?? 'floor';
    slotsUsed.add(slot);
    if (!isDuplicate) {
      if (def.emitsLight) uniqueLightCount++;
      if (def.setId) setCounts.set(def.setId, (setCounts.get(def.setId) ?? 0) + 1);
    }
    const fam = classifyColor(def.colors.primary);
    colorFamilies.set(fam, (colorFamilies.get(fam) ?? 0) + 1);
  }
  const lightingBonus = Math.min(2, uniqueLightCount) * 650;

  let setCohesionBonus = 0;
  let bestSet: FurnitureSetId | null = null;
  let bestSetCount = 0;
  for (const [sid, count] of setCounts) {
    if (count > bestSetCount) { bestSetCount = count; bestSet = sid; }
    if (count >= 2) setCohesionBonus += (count - 1) * 950;
  }

  // Color harmony: strong bonus when >= 55% of items share 1–2 complementary palettes
  const sortedColors = Array.from(colorFamilies.values()).sort((a, b) => b - a);
  const topTwo = (sortedColors[0] ?? 0) + (sortedColors[1] ?? 0);
  const harmonyRatio = topTwo / Math.max(1, indoor.length);
  const colorHarmonyBonus = indoor.length >= 2 && harmonyRatio >= 0.65 ? Math.round(harmonyRatio * 1400) : 0;

  // Multi-layer balance bonus (floor + wall + ceiling!)
  const slotBalanceBonus =
    slotsUsed.size >= 3 ? 2200
      : slotsUsed.size === 2 ? 950
        : 0;

  const tierBonus = Math.max(0, homeTier) * 450;
  const totalScore = baseItemPoints + setCohesionBonus + colorHarmonyBonus + slotBalanceBonus + lightingBonus + tierBonus;
  const rank: InteriorRank =
    totalScore >= 13500 ? 'S+'
      : totalScore >= 8000 ? 'S'
        : totalScore >= 4000 ? 'A'
          : 'B';

  let tip = 'Your cozy home radiates top-notch needle-felted harmony!';
  if (slotsUsed.size < 2) tip = 'Hang a felt wall wreath or pendant lamp for a huge multi-layer bonus!';
  else if (setCohesionBonus === 0) tip = 'Group 2+ pieces from the same furniture set for a Set Cohesion bonus!';
  else if (lightingBonus === 0) tip = 'Add a warm lamp or lantern to illuminate your room!';
  else if (rank !== 'S+') tip = 'Mix matching set pieces across floor, walls, and ceiling to reach S+ Rank!';

  return {
    totalScore,
    rank,
    itemCount: indoor.length,
    baseItemPoints,
    setCohesionBonus,
    colorHarmonyBonus,
    slotBalanceBonus,
    lightingBonus,
    bestSet,
    tip
  };
}

export function createWeeklyCkaLetter(weekKey: string, score: InteriorScoreBreakdown, playerName = 'Pip'): MailboxLetter {
  const safeName = playerName.trim() || 'Pip';
  const rewardBells =
    score.rank === 'S+' ? 1500
      : score.rank === 'S' ? 900
        : score.rank === 'A' ? 500
          : 250;
  const rewardItemId = score.rank === 'S+' ? 'felt_wall_wreath' : score.rank === 'S' ? 'pug_plushie' : undefined;
  return {
    id: `cka_${weekKey}`,
    weekKey,
    sender: 'Cozy Kennel Academy',
    subject: `Weekly Home Report — Rank ${score.rank} (${score.totalScore.toLocaleString()} pts!)`,
    body: `Dear ${safeName}, your home scored ${score.totalScore.toLocaleString()} points (Base ${score.baseItemPoints}, Set +${score.setCohesionBonus}, Harmony +${score.colorHarmonyBonus}, Layers +${score.slotBalanceBonus}, Lighting +${score.lightingBonus}). Tip: ${score.tip}`,
    rank: score.rank,
    score: score.totalScore,
    rewardBells,
    rewardItemId,
    read: false,
    claimed: false
  };
}
