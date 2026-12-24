import { DAILY_TASK_COUNT, DAILY_TASK_POOL } from '../data/items';
import type { DailyTaskKind } from '../data/types';
import { createSeededRng, hashString } from './clock';
import type { DailyTaskState, GameEvent } from './worldMap';

export interface LifetimeMilestoneDef {
  id: string;
  kind: DailyTaskKind;
  title: string;
  icon: string;
  description: string;
  tiers: readonly { target: number; rewardMiles: number; rewardBells: number }[];
}

export interface LifetimeMilestoneProgress {
  id: string;
  count: number;
  claimedTier: number; // number of tiers already claimed (0..tiers.length)
}

export interface TaskManagerState {
  miles: number;
  rollingNonce: number;
  bonusClaimsToday: number;
  milestones: Record<string, LifetimeMilestoneProgress>;
}

export interface PugStopRewardDef {
  id: string;
  name: string;
  icon: string;
  costMiles: number;
  description: string;
  kind: 'item' | 'storage_upgrade' | 'sculptor_permit';
  itemId?: string;
  qty?: number;
}

export const LIFETIME_MILESTONES: readonly LifetimeMilestoneDef[] = [
  {
    id: 'ms_angler',
    kind: 'catch_water',
    title: 'Island Angler',
    icon: '🎣',
    description: 'Reel in water critters across river, pond, and ocean.',
    tiers: [
      { target: 3, rewardMiles: 300, rewardBells: 300 },
      { target: 15, rewardMiles: 700, rewardBells: 800 },
      { target: 50, rewardMiles: 1500, rewardBells: 2000 }
    ]
  },
  {
    id: 'ms_entomologist',
    kind: 'catch_land',
    title: 'Meadow Netter',
    icon: '🦋',
    description: 'Catch buzzing and crawling critters with your felt net.',
    tiers: [
      { target: 3, rewardMiles: 300, rewardBells: 300 },
      { target: 15, rewardMiles: 700, rewardBells: 800 },
      { target: 50, rewardMiles: 1500, rewardBells: 2000 }
    ]
  },
  {
    id: 'ms_fossil_hunter',
    kind: 'dig_fossil',
    title: 'Pugocene Digger',
    icon: '🦴',
    description: 'Unearth ancient island fossils and buried treasures.',
    tiers: [
      { target: 4, rewardMiles: 350, rewardBells: 400 },
      { target: 16, rewardMiles: 800, rewardBells: 1000 },
      { target: 40, rewardMiles: 1600, rewardBells: 2200 }
    ]
  },
  {
    id: 'ms_craftsman',
    kind: 'craft_item',
    title: 'Needle-Felt Crafter',
    icon: '🛠️',
    description: 'Craft tools, wall decor, and furniture at DIY workbenches.',
    tiers: [
      { target: 2, rewardMiles: 300, rewardBells: 350 },
      { target: 10, rewardMiles: 750, rewardBells: 900 },
      { target: 30, rewardMiles: 1600, rewardBells: 2200 }
    ]
  },
  {
    id: 'ms_gardener',
    kind: 'water_flower',
    title: 'Botanical Breeder',
    icon: '🌹',
    description: 'Tend and water island flowers to cultivate rare hybrids.',
    tiers: [
      { target: 5, rewardMiles: 300, rewardBells: 300 },
      { target: 25, rewardMiles: 750, rewardBells: 850 },
      { target: 75, rewardMiles: 1600, rewardBells: 2000 }
    ]
  },
  {
    id: 'ms_decorator',
    kind: 'place_furniture',
    title: 'Cozy Designer',
    icon: '🛋️',
    description: 'Decorate your island meadows and cozy cottage rooms.',
    tiers: [
      { target: 3, rewardMiles: 300, rewardBells: 350 },
      { target: 12, rewardMiles: 700, rewardBells: 900 },
      { target: 30, rewardMiles: 1500, rewardBells: 2000 }
    ]
  },
  {
    id: 'ms_sculptor',
    kind: 'terraform',
    title: 'Island Architect',
    icon: '🧱',
    description: 'Sculpt cliffs, carve streams, and lay autotiled wool paths.',
    tiers: [
      { target: 3, rewardMiles: 350, rewardBells: 400 },
      { target: 15, rewardMiles: 800, rewardBells: 1000 },
      { target: 50, rewardMiles: 1800, rewardBells: 2400 }
    ]
  },
  {
    id: 'ms_neighbor',
    kind: 'talk_villager',
    title: 'Friendly Snoot',
    icon: '🐾',
    description: 'Chat with Smush Island neighbors and visiting guests.',
    tiers: [
      { target: 5, rewardMiles: 250, rewardBells: 250 },
      { target: 25, rewardMiles: 650, rewardBells: 750 },
      { target: 75, rewardMiles: 1400, rewardBells: 1800 }
    ]
  }
] as const;

export const PUG_STOP_REWARDS: readonly PugStopRewardDef[] = [
  { id: 'ps_mile_ticket', name: 'Smush Air Mile Ticket', icon: '🎫', costMiles: 400, description: 'Fly to a resource-rich Mystery Expedition island (with recruitable dogs!).', kind: 'item', itemId: 'mile_ticket', qty: 1 },
  { id: 'ps_storage_boost', name: 'Home Storage +40 Slots', icon: '📦', costMiles: 650, description: 'Expand your cozy indoor Home Storage closet permanently by +40 slots.', kind: 'storage_upgrade' },
  { id: 'ps_stereo', name: 'Felt Hi-Fi Stereo', icon: '📻', costMiles: 550, description: 'Place indoors or outside to spin collectible K.K. Snort records.', kind: 'item', itemId: 'cozy_stereo_radio', qty: 1 },
  { id: 'ps_workbench', name: 'Cozy DIY Workbench', icon: '🛠️', costMiles: 350, description: 'Place a personal crafting station anywhere on Home Island or indoors.', kind: 'item', itemId: 'diy_workbench', qty: 1 },
  { id: 'ps_easel', name: 'Stitch Studio Easel', icon: '🎨', costMiles: 300, description: 'Showcase your custom 32×32 Stitch Studio patterns on a wooden easel.', kind: 'item', itemId: 'pattern_easel', qty: 1 },
  { id: 'ps_wreath', name: 'Blossom Felt Wreath', icon: '💐', costMiles: 320, description: 'Wall-mounted floral wreath for big Cozy Kennel Academy room bonuses.', kind: 'item', itemId: 'felt_wall_wreath', qty: 1 },
  { id: 'ps_pendant', name: 'Cozy Yarn Pendant Lamp', icon: '💡', costMiles: 380, description: 'Warm ceiling pendant lamp that illuminates your room without using floor space.', kind: 'item', itemId: 'pendant_yarn_lamp', qty: 1 }
] as const;

export function createInitialTaskManagerState(): TaskManagerState {
  const milestones: Record<string, LifetimeMilestoneProgress> = {};
  for (const ms of LIFETIME_MILESTONES) {
    milestones[ms.id] = { id: ms.id, count: 0, claimedTier: 0 };
  }
  return { miles: 500, rollingNonce: 1, bonusClaimsToday: 0, milestones };
}

export function sanitizeTaskManagerState(raw: unknown): TaskManagerState {
  const base = createInitialTaskManagerState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (typeof r.miles === 'number' && Number.isFinite(r.miles)) base.miles = Math.max(0, Math.floor(r.miles));
  if (typeof r.rollingNonce === 'number' && Number.isFinite(r.rollingNonce)) base.rollingNonce = Math.max(1, Math.floor(r.rollingNonce));
  if (typeof r.bonusClaimsToday === 'number' && Number.isFinite(r.bonusClaimsToday)) base.bonusClaimsToday = Math.max(0, Math.floor(r.bonusClaimsToday));
  if (r.milestones && typeof r.milestones === 'object') {
    for (const ms of LIFETIME_MILESTONES) {
      const sv = (r.milestones as Record<string, unknown>)[ms.id];
      if (sv && typeof sv === 'object') {
        const o = sv as Record<string, unknown>;
        base.milestones[ms.id] = {
          id: ms.id,
          count: typeof o.count === 'number' && Number.isFinite(o.count) ? Math.max(0, Math.floor(o.count)) : 0,
          claimedTier: typeof o.claimedTier === 'number' && Number.isFinite(o.claimedTier)
            ? Math.max(0, Math.min(ms.tiers.length, Math.floor(o.claimedTier)))
            : 0
        };
      }
    }
  }
  return base;
}

export function rollReplacementMicroTask(
  dayKey: string,
  nonce: number,
  existingTasks: readonly DailyTaskState[],
  is2xBonus: boolean
): DailyTaskState {
  const activeKinds = new Set(existingTasks.filter((t) => !t.claimed).map((t) => t.kind));
  const candidates = DAILY_TASK_POOL.filter((t) => !activeKinds.has(t.kind));
  const pool = candidates.length > 0 ? candidates : DAILY_TASK_POOL;
  const rng = createSeededRng(hashString(`plus_${dayKey}_${nonce}`));
  const pick = pool[Math.floor(rng() * pool.length)];
  const mult = is2xBonus ? 2 : 1;
  return {
    ...pick,
    id: `${pick.id}_${dayKey}_r${nonce}`,
    progress: 0,
    claimed: false,
    rewardBells: pick.rewardBells,
    rewardMiles: (pick.rewardMiles ?? 150) * mult,
    bonusMultiplier: mult
  };
}

export function advanceLifetimeMilestones(
  tm: TaskManagerState,
  kind: DailyTaskKind,
  amount = 1,
  events?: GameEvent[]
): void {
  for (const def of LIFETIME_MILESTONES) {
    if (def.kind !== kind) continue;
    const prog = tm.milestones[def.id] ?? (tm.milestones[def.id] = { id: def.id, count: 0, claimedTier: 0 });
    const prev = prog.count;
    prog.count += amount;
    const nextTier = def.tiers[prog.claimedTier];
    if (nextTier && prev < nextTier.target && prog.count >= nextTier.target) {
      events?.push(
        { type: 'sfx', name: 'fanfare' },
        { type: 'toast', message: `🏅 Milestone Stamp Ready: ${def.title}!`, tone: 'success' }
      );
    }
  }
}

export function claimLifetimeMilestone(
  tm: TaskManagerState,
  milestoneId: string,
  events?: GameEvent[]
): { ok: boolean; rewardMiles: number; rewardBells: number } {
  const def = LIFETIME_MILESTONES.find((m) => m.id === milestoneId);
  if (!def) return { ok: false, rewardMiles: 0, rewardBells: 0 };
  const prog = tm.milestones[def.id];
  if (!prog) return { ok: false, rewardMiles: 0, rewardBells: 0 };
  const tier = def.tiers[prog.claimedTier];
  if (!tier || prog.count < tier.target) return { ok: false, rewardMiles: 0, rewardBells: 0 };

  prog.claimedTier++;
  tm.miles += tier.rewardMiles;
  events?.push(
    { type: 'sfx', name: 'ui_stamp' },
    { type: 'toast', message: `🏅 ${def.title} Tier ${prog.claimedTier}! +${tier.rewardMiles} Miles & +${tier.rewardBells}🔔`, tone: 'success' }
  );
  return { ok: true, rewardMiles: tier.rewardMiles, rewardBells: tier.rewardBells };
}

export function ensureActiveMicroTasks(tasks: DailyTaskState[], dayKey: string, tm: TaskManagerState): DailyTaskState[] {
  const active = tasks.filter((t) => !t.claimed);
  while (active.length < DAILY_TASK_COUNT) {
    const is2x = tm.bonusClaimsToday + active.length < 5;
    active.push(rollReplacementMicroTask(dayKey, tm.rollingNonce++, active, is2x));
  }
  return active;
}
