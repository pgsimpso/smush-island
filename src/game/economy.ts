import { ART_PIECES, ART_PIECES_BY_ID } from '../data/art';
import { CRITTERS, CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE, FURNITURE_BY_ID } from '../data/furniture';
import { DAILY_TASK_COUNT, DAILY_TASK_POOL, GATHERING_ITEMS, getItemDef } from '../data/items';
import type { DailyTaskKind } from '../data/types';
import { createSeededRng, getDynamicWeather, getGameTime, hashString, pickSeeded } from './clock';
import { markCollectionDiscovered } from './collection';
import { pickBottleRecipeForDay } from './crafting';
import { stepDailyFlowerBreeding } from './flowers';
import { calculateIslandRating } from './islandRating';
import { generateWeeklyMarket } from './market';
import {
  createWeeklyCkaLetter,
  evaluateHomeInterior,
  getHomeExpansionTier,
  getHomeStorageCapacity,
  HOME_EXPANSION_TIERS
} from './roomScoring';
import {
  advanceLifetimeMilestones,
  PUG_STOP_REWARDS,
  rollReplacementMicroTask
} from './tasks';
import { buildHomeGridWithOverrides } from './terraforming';
import { refreshVisitorScheduleForDay } from './visitors';
import {
  createDailyDigSpots,
  createDailyGlowingSpot,
  createDailyShorelineBottle,
  type DailyTaskState,
  type GameEvent,
  type GameState,
  type SfxName
} from './worldMap';

export const STARTER_BELLS = 500;
export const HOME_LOAN_TOTAL = 3000;
export const DAILY_SHOP_STOCK_COUNT = 6;
export const GACHA_SPIN_COST = 250;
export const GACHA_DAILY_LIMIT = 5;
export const MAX_EXTRA_STORAGE_SLOTS = 400;
export const MUSEUM_MILESTONES: ReadonlyArray<{ count: number; rewardBells: number; title: string }> = [
  { count: 3, rewardBells: 400, title: 'Junior Curator' },
  { count: 6, rewardBells: 750, title: 'Wing Patron' },
  { count: 9, rewardBells: 1200, title: 'Master Naturalist' },
  { count: 12, rewardBells: 2500, title: 'Smush Legend' }
];

const emitNotice = (events: GameEvent[] | undefined, message: string, tone: 'info' | 'success' | 'warn', sfx?: SfxName) => {
  if (sfx) events?.push({ type: 'sfx', name: sfx });
  events?.push({ type: 'toast', message, tone });
};

export const getItemCount = (state: Pick<GameState, 'inventory'>, itemId: string) => state.inventory[itemId] ?? 0;

export function addItemToInventory(state: GameState, itemId: string, qty = 1): void {
  if (qty > 0) state.inventory[itemId] = (state.inventory[itemId] ?? 0) + qty;
}

export function removeItemFromInventory(state: GameState, itemId: string, qty = 1): boolean {
  if (qty <= 0) return true;
  const cur = state.inventory[itemId] ?? 0;
  if (cur < qty) return false;
  if (cur === qty) delete state.inventory[itemId];
  else state.inventory[itemId] = cur - qty;
  return true;
}

export const getDailyShopStock = (dayKey: string): string[] =>
  pickSeeded(FURNITURE.map((f) => f.id), DAILY_SHOP_STOCK_COUNT, `shop_${dayKey}`);

/** Deterministic daily 2x Hot Item at Barnaby's Smush Mart! */
export const getDailyHotItemId = (dayKey: string): string => {
  const pool = [...GATHERING_ITEMS.map((g) => g.id), ...CRITTERS.filter((c) => c.category !== 'fossil').map((c) => c.id)];
  return pool[hashString(`hot_item_${dayKey}`) % pool.length];
};

export const getSellUnitPrice = (itemId: string, dayKey: string): { price: number; isHot: boolean } => {
  const def = getItemDef(itemId);
  if (!def) return { price: 0, isHot: false };
  const isHot = itemId === getDailyHotItemId(dayKey);
  return { price: isHot ? def.sellPrice * 2 : def.sellPrice, isHot };
};

export const generateDailyTasks = (dayKey: string): DailyTaskState[] =>
  pickSeeded(DAILY_TASK_POOL, DAILY_TASK_COUNT, `tasks_${dayKey}`).map((t, idx) => ({
    ...t,
    id: `${t.id}_${dayKey}`,
    progress: 0,
    claimed: false,
    rewardMiles: (t.rewardMiles ?? 150) * (idx < 2 ? 2 : 1),
    bonusMultiplier: idx < 2 ? 2 : 1
  }));

export function progressDailyTask(state: GameState, kind: DailyTaskKind, amount = 1, events?: GameEvent[]): void {
  if (state.taskManager) {
    advanceLifetimeMilestones(state.taskManager, kind, amount, events);
  }
  for (const task of state.dailyTasks) {
    if (task.kind !== kind || task.claimed) continue;
    const prev = task.progress;
    task.progress = Math.min(task.target, task.progress + amount);
    if (prev < task.target && task.progress >= task.target) {
      const milesText = task.rewardMiles ? ` + ${task.rewardMiles} Miles` : '';
      emitNotice(events, `Pug Miles+ Ready! "${task.title}" (+${task.rewardBells}🔔${milesText})`, 'success', 'fanfare');
    }
  }
}

export function claimDailyTaskReward(state: GameState, taskId: string, events?: GameEvent[]) {
  const idx = state.dailyTasks.findIndex((t) => t.id === taskId);
  const task = idx >= 0 ? state.dailyTasks[idx] : undefined;
  if (!task || task.claimed || task.progress < task.target) {
    return { ok: false, reward: 0, milesReward: 0, reason: 'Task unavailable.' };
  }
  task.claimed = true;
  state.bells += task.rewardBells;
  const milesReward = task.rewardMiles ?? 150;
  if (state.taskManager) {
    state.taskManager.miles += milesReward;
    state.taskManager.bonusClaimsToday++;
    // Immediately roll a fresh replacement micro-task into this slot (ACNH Nook Miles+ loop!)
    const is2x = state.taskManager.bonusClaimsToday < 5;
    const replacement = rollReplacementMicroTask(
      state.lastDayKey,
      state.taskManager.rollingNonce++,
      state.dailyTasks,
      is2x
    );
    state.dailyTasks[idx] = replacement;
  }
  events?.push({ type: 'bells_gained', amount: task.rewardBells });
  emitNotice(events, `Claimed +${task.rewardBells}🔔 & +${milesReward} Miles for "${task.title}"!`, 'success', 'ui_stamp');
  return { ok: true, reward: task.rewardBells, milesReward };
}

export function buyFurnitureItem(state: GameState, furnitureId: string, events?: GameEvent[]) {
  const def = FURNITURE_BY_ID[furnitureId];
  if (!def || !state.dailyShopStock.includes(furnitureId)) return { ok: false, reason: 'Not in today’s stock.' };
  if (state.bells < def.buyPrice) return { ok: false, reason: `Need ${def.buyPrice} Bells.` };
  state.bells -= def.buyPrice;
  addItemToInventory(state, furnitureId, 1);
  events?.push({ type: 'item_gained', itemId: furnitureId, qty: 1 });
  emitNotice(events, `Bought ${def.name} for ${def.buyPrice} Bells!`, 'success', 'coin');
  return { ok: true };
}

export function buyShopItemDirect(state: GameState, itemId: string, price: number, qty = 1, events?: GameEvent[]) {
  const def = getItemDef(itemId);
  if (!def || qty <= 0) return { ok: false, reason: 'Unknown item.' };
  const total = price * qty;
  if (state.bells < total) return { ok: false, reason: `Need ${total} Bells.` };
  state.bells -= total;
  addItemToInventory(state, itemId, qty);
  events?.push({ type: 'item_gained', itemId, qty });
  emitNotice(events, `Bought ${qty}× ${def.name} for ${total}🔔!`, 'success', 'coin');
  return { ok: true };
}

export function sellInventoryItem(state: GameState, itemId: string, qty = 1, events?: GameEvent[]) {
  if (itemId === 'crisp_biscuits') {
    emitNotice(events, '🥐 Sell Crisp Biscuits through Barnaby’s Biscuit Market quote (Mon–Sat)!', 'info');
    return { ok: false, earned: 0, reason: 'Sell Crisp Biscuits via the Biscuit Market.' };
  }
  const def = getItemDef(itemId);
  if (!def || def.sellPrice <= 0 || !Number.isFinite(qty) || qty <= 0) {
    return { ok: false, earned: 0, reason: 'Cannot sell item.' };
  }
  const safeQty = Math.floor(qty);
  if (safeQty <= 0 || !removeItemFromInventory(state, itemId, safeQty)) {
    return { ok: false, earned: 0, reason: 'Cannot sell item.' };
  }
  const { price, isHot } = getSellUnitPrice(itemId, state.lastDayKey);
  const earned = price * safeQty;
  state.bells += earned;
  events?.push({ type: 'bells_gained', amount: earned });
  progressDailyTask(state, 'sell_item', safeQty, events);
  emitNotice(events, `${isHot ? '🔥 2× Hot! ' : ''}Sold ${safeQty}× ${def.name} (+${earned} 🔔)`, 'success', isHot ? 'fanfare' : 'coin');
  return { ok: true, earned, isHot };
}

function isFurnitureOwned(state: GameState, furnitureId: string): boolean {
  return (
    (state.inventory[furnitureId] ?? 0) > 0 ||
    (state.homeStorage?.[furnitureId] ?? 0) > 0 ||
    state.placedFurniture.some((f) => f.furnitureId === furnitureId)
  );
}

function pickWeightedFurniture(state: GameState, rng: () => number, pool = FURNITURE) {
  let totalWeight = 0;
  const weights = pool.map((f) => {
    const w = isFurnitureOwned(state, f.id) ? 1 : 3;
    totalWeight += w;
    return w;
  });
  let r = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function spinGachaMachine(
  state: GameState,
  events?: GameEvent[],
  origin?: { x: number; y: number; z: number }
) {
  if ((state.gachaSpinsToday ?? 0) >= GACHA_DAILY_LIMIT) {
    emitNotice(events, `🎰 Capsule machine is restocking! (${GACHA_DAILY_LIMIT}/${GACHA_DAILY_LIMIT} spins today — check back at 5 AM!)`, 'info');
    return { ok: false, prizeLabel: '' };
  }
  if (state.bells < GACHA_SPIN_COST) {
    emitNotice(events, `Need ${GACHA_SPIN_COST} Bells to spin!`, 'warn');
    return { ok: false, prizeLabel: '' };
  }
  state.bells -= GACHA_SPIN_COST;
  state.gachaSpinsToday = (state.gachaSpinsToday ?? 0) + 1;
  const spinNumber = state.gachaSpinsToday;
  const rng = createSeededRng(hashString(`gacha_${state.lastDayKey}_${spinNumber}_${state.nextUid}`));
  const isPitySpin = spinNumber >= GACHA_DAILY_LIMIT;

  if (isPitySpin) {
    const unowned = FURNITURE.filter((f) => !isFurnitureOwned(state, f.id));
    if (unowned.length > 0) {
      const furn = pickWeightedFurniture(state, rng, unowned);
      addItemToInventory(state, furn.id, 1);
      events?.push({ type: 'item_gained', itemId: furn.id, qty: 1, ...origin });
      events?.push({
        type: 'gacha_reveal',
        spinNumber,
        isGolden: true,
        itemId: furn.id,
        prizeLabel: furn.name,
        bonusBells: 0
      });
      emitNotice(events, `🌟 Golden Capsule! Won ${furn.name}!`, 'success', 'gacha_spin');
      return { ok: true, prizeLabel: furn.name, itemId: furn.id };
    }
    if (rng() < 0.5) {
      const bonus = 600;
      state.bells += bonus;
      events?.push({ type: 'bells_gained', amount: bonus, ...origin });
      events?.push({
        type: 'gacha_reveal',
        spinNumber,
        isGolden: true,
        prizeLabel: `${bonus} Bells`,
        bonusBells: bonus
      });
      emitNotice(events, `🌟 Golden Jackpot Capsule! +${bonus} 🔔`, 'success', 'gacha_spin');
      return { ok: true, prizeLabel: `${bonus} Bells` };
    }
    addItemToInventory(state, 'shiny_nugget', 1);
    addItemToInventory(state, 'biscuit_berry', 2);
    events?.push({ type: 'item_gained', itemId: 'shiny_nugget', qty: 1, ...origin });
    events?.push({ type: 'item_gained', itemId: 'biscuit_berry', qty: 2, ...origin });
    events?.push({
      type: 'gacha_reveal',
      spinNumber,
      isGolden: true,
      itemId: 'shiny_nugget',
      prizeLabel: 'Shiny Nugget Bundle',
      bonusBells: 0
    });
    emitNotice(events, '🌟 Golden Capsule! Rare Nugget + 2 Biscuit Berries!', 'success', 'gacha_spin');
    return { ok: true, prizeLabel: 'Shiny Nugget Bundle', itemId: 'shiny_nugget' };
  }

  const roll = rng();
  if (roll < 0.58) {
    const furn = pickWeightedFurniture(state, rng, FURNITURE);
    const isGolden = furn.buyPrice >= 450;
    addItemToInventory(state, furn.id, 1);
    events?.push({ type: 'item_gained', itemId: furn.id, qty: 1, ...origin });
    events?.push({
      type: 'gacha_reveal',
      spinNumber,
      isGolden,
      itemId: furn.id,
      prizeLabel: furn.name,
      bonusBells: 0
    });
    emitNotice(events, `${isGolden ? '🌟' : '🎰'} Won ${furn.name}!`, 'success', 'gacha_spin');
    return { ok: true, prizeLabel: furn.name, itemId: furn.id };
  }
  if (roll < 0.84) {
    const bonus = 400 + Math.floor(rng() * 5) * 50;
    const isGolden = bonus >= 550;
    state.bells += bonus;
    events?.push({ type: 'bells_gained', amount: bonus, ...origin });
    events?.push({
      type: 'gacha_reveal',
      spinNumber,
      isGolden,
      prizeLabel: `${bonus} Bells`,
      bonusBells: bonus
    });
    emitNotice(events, `${isGolden ? '🌟' : '🎰'} Jackpot Capsule! +${bonus} 🔔`, 'success', 'gacha_spin');
    return { ok: true, prizeLabel: `${bonus} Bells` };
  }
  addItemToInventory(state, 'shiny_nugget', 1);
  addItemToInventory(state, 'biscuit_berry', 2);
  events?.push({ type: 'item_gained', itemId: 'shiny_nugget', qty: 1, ...origin });
  events?.push({ type: 'item_gained', itemId: 'biscuit_berry', qty: 2, ...origin });
  events?.push({
    type: 'gacha_reveal',
    spinNumber,
    isGolden: true,
    itemId: 'shiny_nugget',
    prizeLabel: 'Shiny Nugget Bundle',
    bonusBells: 0
  });
  emitNotice(events, '🌟 Rare Nugget + 2 Biscuit Berries!', 'success', 'gacha_spin');
  return { ok: true, prizeLabel: 'Shiny Nugget Bundle', itemId: 'shiny_nugget' };
}

export function migrateTentFurnitureToHouse(f: GameState['placedFurniture'][number]): void {
  if (f.scene !== 'tent') return;
  f.scene = 'house';
  const def = FURNITURE_BY_ID[f.furnitureId];
  if (def?.slot === 'wall') {
    // Preserve true wall attachment when expanding 6×6 Tent -> 8×8 House!
    if (f.z === 0) {
      f.x = Math.max(0, Math.min(7, f.x + 1));
      f.z = 0;
    } else if (f.x === 0) {
      f.x = 0;
      f.z = Math.max(0, Math.min(6, f.z + 1));
    } else if (f.x === 5) {
      f.x = 7;
      f.z = Math.max(0, Math.min(6, f.z + 1));
    } else {
      f.x = Math.max(0, Math.min(7, f.x + 1));
      f.z = Math.max(0, Math.min(6, f.z + 1));
    }
  } else {
    f.x += 1;
    f.z += 1;
  }
}

export function payHomeLoan(state: GameState, requested: number, events?: GameEvent[]) {
  const remaining = Math.max(0, state.loan.totalAmount - state.loan.paidAmount);
  if (remaining <= 0 || requested <= 0 || state.bells <= 0) return { ok: false, paid: 0, upgradedNow: false, wasTent: false };
  const paid = Math.min(requested, state.bells, remaining);
  if (paid <= 0) return { ok: false, paid: 0, upgradedNow: false, wasTent: false };
  state.bells -= paid;
  state.loan.paidAmount += paid;
  const upgradedNow = state.loan.paidAmount >= state.loan.totalAmount;
  let wasTent = false;
  if (upgradedNow) {
    state.loan.paidAmount = state.loan.totalAmount;
    wasTent = !state.loan.houseUpgraded;
    state.loan.houseUpgraded = true;
    state.homeTier = Math.min(HOME_EXPANSION_TIERS.length - 1, Math.max(1, (state.homeTier ?? 0) + 1));
    const tierDef = getHomeExpansionTier(state.homeTier);
    if (wasTent) {
      for (const f of state.placedFurniture) {
        migrateTentFurnitureToHouse(f);
      }
      if (state.player.scene === 'tent') {
        state.player.scene = 'house';
        state.player.x += 1;
        state.player.z += 1;
      }
      emitNotice(events, `Home Loan Paid! Upgraded to ${tierDef.name} (${tierDef.storageCapacity} storage slots)!`, 'success', 'fanfare');
    } else {
      emitNotice(events, `🏠 Home Expanded! Now ${tierDef.name} (${tierDef.rooms} rooms, ${tierDef.storageCapacity} storage slots)!`, 'success', 'fanfare');
    }
  } else {
    emitNotice(events, `Paid ${paid} Bells toward your loan (${state.loan.totalAmount - state.loan.paidAmount} left).`, 'info', 'coin');
  }
  return { ok: true, paid, upgradedNow, wasTent };
}

/** Interest-free opt-in next home tier expansion (Cottage -> Sunroom -> Villa -> Grand Manor!). */
export function startNextHomeExpansion(state: GameState, events?: GameEvent[]): { ok: boolean; reason?: string } {
  if (state.loan.paidAmount < state.loan.totalAmount) {
    return { ok: false, reason: 'Finish paying your current interest-free loan first!' };
  }
  const curTier = Math.max(0, state.homeTier ?? (state.loan.houseUpgraded ? 1 : 0));
  if (curTier >= HOME_EXPANSION_TIERS.length - 1) {
    return { ok: false, reason: 'Your Grand Smush Manor is already fully expanded!' };
  }
  const tierDef = getHomeExpansionTier(curTier);
  const nextTier = getHomeExpansionTier(curTier + 1);
  if (tierDef.loanAmount <= 0) return { ok: false, reason: 'No further expansions available.' };
  state.loan.totalAmount = tierDef.loanAmount;
  state.loan.paidAmount = 0;
  emitNotice(events, `🔨 Started interest-free plan for ${nextTier.name} (${tierDef.loanAmount.toLocaleString()}🔔 — pay at your own pace!).`, 'success', 'fanfare');
  return { ok: true };
}

export function getHomeStorageUsed(state: Pick<GameState, 'homeStorage'>): number {
  let sum = 0;
  for (const qty of Object.values(state.homeStorage ?? {})) sum += qty;
  return sum;
}

export function storeItemInHomeStorage(state: GameState, itemId: string, qty = 1, events?: GameEvent[]): { ok: boolean; reason?: string } {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, reason: 'Invalid quantity.' };
  const safeQty = Math.floor(qty);
  if (safeQty <= 0) return { ok: false, reason: 'Invalid quantity.' };
  const cap = getHomeStorageCapacity(state.homeTier ?? 0, state.extraStorageSlots ?? 0);
  const used = getHomeStorageUsed(state);
  if (used + safeQty > cap) {
    const reason = `Storage full (${used}/${cap}). Expand home or redeem storage slots!`;
    emitNotice(events, `📦 ${reason}`, 'warn');
    return { ok: false, reason };
  }
  if (!removeItemFromInventory(state, itemId, safeQty)) return { ok: false, reason: 'Not in pockets.' };
  state.homeStorage[itemId] = (state.homeStorage[itemId] ?? 0) + safeQty;
  emitNotice(events, `Stored ${safeQty}× ${getItemDef(itemId)?.name ?? itemId} in Home Storage.`, 'info', 'place');
  return { ok: true };
}

export function withdrawItemFromHomeStorage(state: GameState, itemId: string, qty = 1, events?: GameEvent[]): { ok: boolean; reason?: string } {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, reason: 'Invalid quantity.' };
  const safeQty = Math.floor(qty);
  const cur = state.homeStorage[itemId] ?? 0;
  if (cur < safeQty || safeQty <= 0) return { ok: false, reason: 'Not in Home Storage.' };
  if (cur === safeQty) delete state.homeStorage[itemId];
  else state.homeStorage[itemId] = cur - safeQty;
  addItemToInventory(state, itemId, safeQty);
  emitNotice(events, `Took ${safeQty}× ${getItemDef(itemId)?.name ?? itemId} from Home Storage.`, 'info', 'pickup');
  return { ok: true };
}

export function redeemPugStopReward(state: GameState, rewardId: string, events?: GameEvent[]): { ok: boolean; reason?: string } {
  const def = PUG_STOP_REWARDS.find((r) => r.id === rewardId);
  if (!def) return { ok: false, reason: 'Unknown Pug Stop reward.' };
  if (def.kind === 'storage_upgrade' && (state.extraStorageSlots ?? 0) >= MAX_EXTRA_STORAGE_SLOTS) {
    return { ok: false, reason: `Home Storage bonus is already maxed (+${MAX_EXTRA_STORAGE_SLOTS} slots)!` };
  }
  if (def.kind === 'sculptor_permit' && state.terraforming.permitUnlocked) {
    return { ok: false, reason: 'Island Sculptor Permit is already unlocked!' };
  }
  if (state.taskManager.miles < def.costMiles) return { ok: false, reason: `Need ${def.costMiles} Pug Miles.` };
  state.taskManager.miles -= def.costMiles;
  if (def.kind === 'storage_upgrade') {
    state.extraStorageSlots = Math.min(MAX_EXTRA_STORAGE_SLOTS, (state.extraStorageSlots ?? 0) + 40);
    emitNotice(events, `📦 Home Storage expanded by +40 slots!`, 'success', 'fanfare');
  } else if (def.kind === 'sculptor_permit') {
    state.terraforming.permitUnlocked = true;
    emitNotice(events, '🧱 Island Sculptor Permit unlocked!', 'success', 'fanfare');
  } else if (def.itemId) {
    addItemToInventory(state, def.itemId, def.qty ?? 1);
    events?.push({ type: 'item_gained', itemId: def.itemId, qty: def.qty ?? 1 });
    emitNotice(events, `🐾 Redeemed ${def.name} (-${def.costMiles} Miles)!`, 'success', 'fanfare');
  }
  return { ok: true };
}

export function donateCritterToMuseum(state: GameState, critterId: string, events?: GameEvent[]) {
  const critter = CRITTERS_BY_ID[critterId];
  const totalRequired = CRITTERS.length;
  if (!critter || state.museumDonations.includes(critterId) || !removeItemFromInventory(state, critterId, 1)) {
    return { ok: false, totalDonated: state.museumDonations.length, totalRequired };
  }
  state.museumDonations.push(critterId);
  if (state.collection) markCollectionDiscovered(state.collection, critterId);
  progressDailyTask(state, 'donate_museum', 1, events);
  emitNotice(events, `Donated ${critter.name} to the Museum! (${state.museumDonations.length}/${totalRequired})`, 'success', 'fanfare');
  const claimed = state.museumMilestonesClaimed ?? (state.museumMilestonesClaimed = []);
  for (const ms of MUSEUM_MILESTONES) {
    if (state.museumDonations.length >= ms.count && !claimed.includes(ms.count)) {
      claimed.push(ms.count);
      state.bells += ms.rewardBells;
      events?.push({ type: 'bells_gained', amount: ms.rewardBells });
      emitNotice(events, `🏛️ ${ms.title}! +${ms.rewardBells} 🔔`, 'success', 'fanfare');
    }
  }
  return { ok: true, totalDonated: state.museumDonations.length, totalRequired };
}

export function donateArtToMuseum(state: GameState, artId: string, events?: GameEvent[]) {
  const art = ART_PIECES_BY_ID[artId];
  const totalRequired = ART_PIECES.length;
  if (!art) {
    // Helpful playful message if player tries to donate a fake!
    if (artId.endsWith('_fake')) {
      emitNotice(events, 'Prof. Rufus peers through his spectacles: "Oh my! That stitchwork is a cheeky forgery—still cute on your cottage wall though!"', 'warn', 'puzzle_fail');
    }
    return { ok: false, totalDonated: state.collection.artDonations.length, totalRequired };
  }
  if (state.collection.artDonations.includes(artId) || !removeItemFromInventory(state, artId, 1)) {
    return { ok: false, totalDonated: state.collection.artDonations.length, totalRequired };
  }
  state.collection.artDonations.push(artId);
  markCollectionDiscovered(state.collection, artId);
  progressDailyTask(state, 'donate_museum', 1, events);
  emitNotice(events, `🖼️ Hung genuine "${art.name}" in the Fine Felt Art Wing! (${state.collection.artDonations.length}/${totalRequired})`, 'success', 'fanfare');
  return { ok: true, totalDonated: state.collection.artDonations.length, totalRequired };
}

function diffIsoDayKeys(prevKey: string, nextKey: string): number {
  const a = Date.parse(`${prevKey}T00:00:00Z`);
  const b = Date.parse(`${nextKey}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  return Math.max(1, Math.min(30, Math.round((b - a) / 86_400_000)));
}

export function rolloverDayIfNeeded(state: GameState, nowMs = Date.now(), events?: GameEvent[]): boolean {
  const info = getGameTime(state.clock, nowMs);
  if (info.islandDayKey === state.lastDayKey) return false;
  // Never run daily growth/breeding/spoilage backwards if local clock or devSetHour stepped behind lastDayKey!
  if (info.islandDayKey < state.lastDayKey) {
    state.lastDayKey = info.islandDayKey;
    return false;
  }
  const elapsedDays = diffIsoDayKeys(state.lastDayKey, info.islandDayKey);
  state.lastDayKey = info.islandDayKey;
  state.dailyShopStock = getDailyShopStock(info.islandDayKey);
  state.dailyTasks = generateDailyTasks(info.islandDayKey);
  if (state.taskManager) {
    state.taskManager.bonusClaimsToday = 0;
  }
  state.talkedToday = [];
  state.barkedToday = [];
  state.gachaSpinsToday = 0;
  // Clear leftover Capt. Barnacle quest gears from previous days so they never clutter pockets
  delete state.inventory.communicator_gear;
  state.trees.forEach((t) => { t.hasFruit = true; t.woodRemaining = 3; });
  state.rocks.forEach((r) => { r.hitsRemaining = 3; });

  const homeGrid = buildHomeGridWithOverrides(state.terraforming);
  // Prune already-harvested Bell Trees so they never accumulate or trigger save truncation!
  if (Array.isArray(state.bellTrees)) {
    state.bellTrees = state.bellTrees.filter((bt) => !bt.harvested);
    for (const bt of state.bellTrees) {
      if (bt.daysRemaining > 0) {
        bt.daysRemaining = Math.max(0, bt.daysRemaining - elapsedDays);
      }
    }
  }

  const occupiedSpawnKeys = new Set<string>();
  for (const f of state.placedFurniture) {
    if (f.scene === 'island') occupiedSpawnKeys.add(`${f.x},${f.z}`);
  }
  for (const bt of state.bellTrees) {
    occupiedSpawnKeys.add(`${bt.x},${bt.z}`);
  }
  state.digSpots = createDailyDigSpots(info.islandDayKey, homeGrid, occupiedSpawnKeys);

  // Daily Shoreline DIY Recipe Bottle & Glowing Bell-Spot!
  const bottleRecipe = pickBottleRecipeForDay(info.islandDayKey, info.season, state.learnedRecipes ?? []);
  state.dailyBottle = createDailyShorelineBottle(info.islandDayKey, bottleRecipe);
  state.glowingSpot = createDailyGlowingSpot(info.islandDayKey, homeGrid, occupiedSpawnKeys);

  // Mendelian Daily Hybrid Flower Breeding! (Advance multi-day sprouts cleanly when returning after absence)
  if (elapsedDays > 1) {
    for (const fl of state.flowers) {
      if (fl.growthStage < 2) {
        fl.growthStage = Math.min(2, fl.growthStage + (elapsedDays - 1)) as 0 | 1 | 2;
      }
    }
  }
  const rainWatered = getDynamicWeather(info, 'auto') === 'rain';
  const breedRes = stepDailyFlowerBreeding(
    state.flowers,
    homeGrid,
    state.trees,
    state.rocks,
    state.placedFurniture,
    info.islandDayKey,
    () => `flw_${state.nextUid++}`,
    rainWatered
  );

  // Weekly Sunday 05:00 AM Rollover: Biscuit Stalk Market + Spoilage (pockets AND storage!) + Weekly CKA Mailbox Report!
  const weekRolled = info.weekKey > state.lastWeekKey;
  if (weekRolled) {
    state.lastWeekKey = info.weekKey;
    const heldPocket = getItemCount(state, 'crisp_biscuits');
    const heldStorage = state.homeStorage.crisp_biscuits ?? 0;
    const totalHeld = heldPocket + heldStorage;
    if (totalHeld > 0 && state.market.heldPurchaseWeekKey && state.market.heldPurchaseWeekKey !== info.weekKey) {
      if (heldPocket > 0) {
        removeItemFromInventory(state, 'crisp_biscuits', heldPocket);
        addItemToInventory(state, 'soggy_crumbs', heldPocket);
      }
      if (heldStorage > 0) {
        delete state.homeStorage.crisp_biscuits;
        state.homeStorage.soggy_crumbs = (state.homeStorage.soggy_crumbs ?? 0) + heldStorage;
      }
      emitNotice(events, `🥐 Last week's ${totalHeld} Crisp Biscuits turned into Soggy Crumbs (still sellable or ant-bait!).`, 'warn');
    }
    state.market = generateWeeklyMarket(info.weekKey, state.market.archetype);

    // Cozy Kennel Academy Weekly Interior Report!
    const score = evaluateHomeInterior(state.placedFurniture, state.homeTier ?? 0);
    const letter = createWeeklyCkaLetter(info.weekKey, score, state.player.name);
    if (!state.mailbox.some((m) => m.id === letter.id)) {
      state.mailbox.unshift(letter);
      if (state.mailbox.length > 20) state.mailbox.pop();
    }
  }

  // Refresh Daily Rotating Visitor Scheduler with live island star rating!
  const rating = calculateIslandRating({
    placedFurniture: state.placedFurniture,
    trees: state.trees,
    flowers: state.flowers,
    terraforming: state.terraforming,
    villagers: state.villagers,
    recruitedCount: state.recruitedVillagers?.length ?? 0,
    bridgesCount: 2,
    rampsCount: 2
  });
  refreshVisitorScheduleForDay(state.visitors, info, rating.stars);

  const flowerMsg = breedRes.spawned.length > 0 ? ` ${breedRes.spawned.length} new hybrid bloom(s) sprouted!` : '';
  const weekMsg = weekRolled ? ' New Sunday Biscuit Market & CKA Mail arrived!' : '';
  emitNotice(events, `🌅 5:00 AM Island Reset (${info.formattedDate})! Fossils, shoreline bottle, glowing spot & visitors refreshed.${flowerMsg}${weekMsg}`, 'info');
  return true;
}
