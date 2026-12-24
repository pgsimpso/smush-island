import { BREED_IDS, getCoatVariant } from '../data/breeds';
import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import { HOLIDAYS_BY_ID } from '../data/holidays';
import { getItemDef, TOOLS_BY_ID } from '../data/items';
import { DIY_RECIPES_BY_ID, STARTER_RECIPE_IDS } from '../data/recipes';
import { MUSIC_RECORDS_BY_ID } from '../data/records';
import type { BreedId, DailyTaskKind, ToolId } from '../data/types';
import { NPC_VILLAGERS } from '../data/villagers';
import { createDefaultClock, getGameTime } from './clock';
import { createInitialCollectionRegistry, sanitizeCollectionRegistry } from './collection';
import { createInitialToolStatus, pickBottleRecipeForDay, sanitizeToolStatus } from './crafting';
import { generateDailyTasks, getDailyShopStock, HOME_LOAN_TOTAL, migrateTentFurnitureToHouse, STARTER_BELLS } from './economy';
import { createStarterHomeFlowers, sanitizeFlowers } from './flowers';
import { calculateIslandRating } from './islandRating';
import { generateWeeklyMarket, sanitizeWeeklyMarketState } from './market';
import { createDefaultPatternLibrary, sanitizePatternLibrary } from './patterns';
import { normalizeRotation } from './placement';
import type { InteriorRank, MailboxLetter } from './roomScoring';
import { createInitialTaskManagerState, sanitizeTaskManagerState } from './tasks';
import { buildHomeGridWithOverrides, createInitialTerraformingState, sanitizeTerraformingState } from './terraforming';
import { createInitialVisitorSchedule, sanitizeVisitorScheduleState } from './visitors';
import {
  createDailyDigSpots,
  createDailyGlowingSpot,
  createDailyShorelineBottle,
  createInitialRocks,
  createInitialTrees,
  getElevationAt,
  getElevationOnGrid,
  type BellTreeNode,
  type GameState,
  type RecruitedVillagerEntry
} from './worldMap';
import { createInitialZenGardenState, sanitizeZenGardenState } from './zenGarden';

export const SAVE_VERSION = 2;
const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const clamp = (v: unknown, lo: number, hi: number, fb = lo) => Math.max(lo, Math.min(hi, Math.floor(num(v, fb))));

export function createInitialGameState(now = Date.now()): GameState {
  const clock = createDefaultClock();
  const time = getGameTime(clock, now);
  const dayKey = time.islandDayKey;
  const learnedRecipes = [...STARTER_RECIPE_IDS];

  return {
    version: SAVE_VERSION,
    bells: STARTER_BELLS,
    inventory: {
      pug_plushie: 1,
      fire_hydrant_lamp: 1,
      biscuit_berry: 2,
      seed_rose: 2,
      seed_mum: 2
    },
    museumDonations: [],
    loan: { totalAmount: HOME_LOAN_TOTAL, paidAmount: 0, houseUpgraded: false },
    clock,
    lastDayKey: dayKey,
    lastWeekKey: time.weekKey,
    dailyShopStock: getDailyShopStock(dayKey),
    dailyTasks: generateDailyTasks(dayKey),
    talkedToday: [],
    player: {
      name: 'Pip',
      breedId: 'pug',
      coatId: 'fawn',
      scene: 'island',
      x: 9.5,
      y: getElevationAt('island', 9.5, 16.5),
      z: 16.5,
      yaw: 0,
      equippedTool: 'fishing_rod',
      animState: 'idle',
      animTimer: 0,
      toolSwingTimer: 0,
      toolAction: 'none',
      toolActionDuration: 0.32
    },
    placedFurniture: [
      { uid: 'furn_starter_bench', furnitureId: 'bone_bench', scene: 'island', x: 12, z: 14, rotation: 0 },
      { uid: 'furn_starter_campfire', furnitureId: 'campfire_pit', scene: 'island', x: 12, z: 27, rotation: 0 },
      { uid: 'furn_starter_stereo', furnitureId: 'cozy_stereo_radio', scene: 'island', x: 14, z: 14, rotation: 0 }
    ],
    trees: createInitialTrees(),
    rocks: createInitialRocks(),
    digSpots: createDailyDigSpots(dayKey),
    villagers: NPC_VILLAGERS.map((v, idx) => {
      const x = v.homeTile.x + 0.5, z = v.homeTile.z + 0.5;
      return { id: v.id, x, y: getElevationAt('island', x, z), z, yaw: 0, targetX: x, targetZ: z, pauseTimer: 0.35 + idx * 0.42, animState: 'idle', animTimer: 0, talkCount: 0 };
    }),
    spawnedCritters: [],
    fishing: { phase: 'idle', bobberX: 0, bobberY: 0, bobberZ: 0, habitat: 'river', timer: 0, nibblesLeft: 0, biteWindow: 0, targetCritterId: null, targetSpawnUid: null },
    nextUid: 20,
    currentIslandId: 'home',
    visitedIslands: ['home'],
    completedIslands: [],
    friendships: {},
    barkedToday: [],
    museumMilestonesClaimed: [],
    gachaSpinsToday: 0,
    zenGarden: createInitialZenGardenState(),
    // Phase 1–4 Engagement Systems
    terraforming: createInitialTerraformingState(),
    patterns: createDefaultPatternLibrary(),
    homeTier: 0,
    extraStorageSlots: 0,
    homeStorage: {},
    mailbox: [
      {
        id: 'welcome_cka',
        weekKey: time.weekKey,
        sender: 'Cozy Kennel Academy',
        subject: 'Welcome to Smush Island!',
        body: 'Decorate your home with floor, wall, and ceiling felt pieces! Every Sunday morning we score your room and send Bell prizes & trophies right to your Doghouse Mailbox.',
        rewardBells: 200,
        read: false,
        claimed: false
      }
    ],
    taskManager: createInitialTaskManagerState(),
    market: generateWeeklyMarket(time.weekKey),
    learnedRecipes,
    toolStatus: createInitialToolStatus(),
    visitors: createInitialVisitorSchedule(time),
    collection: createInitialCollectionRegistry(),
    flowers: createStarterHomeFlowers(),
    ownedRecords: ['rec_kk_bossa'],
    activeRecordId: null,
    recruitedVillagers: [],
    housingPlotsUnlocked: 2,
    dailyBottle: createDailyShorelineBottle(dayKey, pickBottleRecipeForDay(dayKey, time.season, learnedRecipes)),
    glowingSpot: createDailyGlowingSpot(dayKey),
    bellTrees: [],
    holidayClaimedIds: [],
    holidayOverride: null
  };
}

export function serializeGameState(s: GameState): string {
  const { name, breedId, coatId, scene, x, z, yaw, equippedTool } = s.player;
  return JSON.stringify({
    version: SAVE_VERSION,
    bells: s.bells,
    inventory: s.inventory,
    museumDonations: s.museumDonations,
    loan: s.loan,
    clock: s.clock,
    lastDayKey: s.lastDayKey,
    lastWeekKey: s.lastWeekKey,
    dailyTasks: s.dailyTasks,
    talkedToday: s.talkedToday,
    player: { name, breedId, coatId, scene, x, z, yaw, equippedTool },
    placedFurniture: s.placedFurniture,
    treesState: s.trees.map(({ id, hasFruit, woodRemaining }) => ({ id, hasFruit, woodRemaining })),
    rocksState: s.rocks.map(({ id, hitsRemaining }) => ({ id, hitsRemaining })),
    digSpotsDugIds: s.digSpots.filter((d) => d.dug).map((d) => d.id),
    digSpotsFilledIds: s.digSpots.filter((d) => d.filled).map((d) => d.id),
    nextUid: s.nextUid,
    currentIslandId: s.currentIslandId,
    currentIslandIsMystery: Boolean(s.currentIslandIsMystery),
    visitedIslands: s.visitedIslands,
    completedIslands: s.completedIslands,
    friendships: s.friendships,
    barkedToday: s.barkedToday,
    museumMilestonesClaimed: s.museumMilestonesClaimed,
    gachaSpinsToday: s.gachaSpinsToday,
    zenGarden: s.zenGarden,
    // Engagement systems v2
    terraforming: s.terraforming,
    patterns: s.patterns,
    homeTier: s.homeTier,
    extraStorageSlots: s.extraStorageSlots,
    homeStorage: s.homeStorage,
    mailbox: s.mailbox,
    taskManager: s.taskManager,
    market: s.market,
    learnedRecipes: s.learnedRecipes,
    toolStatus: s.toolStatus,
    visitors: s.visitors,
    collection: s.collection,
    flowers: s.flowers,
    ownedRecords: s.ownedRecords,
    activeRecordId: s.activeRecordId,
    recruitedVillagers: s.recruitedVillagers,
    housingPlotsUnlocked: s.housingPlotsUnlocked,
    dailyBottle: s.dailyBottle,
    glowingSpot: s.glowingSpot,
    bellTrees: s.bellTrees.filter((bt) => !bt.harvested),
    holidayClaimedIds: s.holidayClaimedIds,
    holidayOverride: s.holidayOverride
  });
}

function patchById<T extends { id: string }, S extends { id: string }>(arr: T[], saved: unknown, apply: (t: T, s: S) => void) {
  if (!Array.isArray(saved)) return;
  const map = new Map((saved as S[]).map((x) => [x.id, x]));
  arr.forEach((t) => { const sv = map.get(t.id); if (sv) apply(t, sv); });
}

function sanitizeItemMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) continue;
    if (!getItemDef(k) && !k.endsWith('_fake')) continue;
    out[k] = Math.min(999_999, Math.floor(v));
  }
  return out;
}

const VALID_TASK_KINDS = new Set<DailyTaskKind>([
  'catch_water', 'catch_land', 'dig_fossil', 'gather_resource',
  'talk_villager', 'sell_item', 'place_furniture', 'donate_museum',
  'craft_item', 'water_flower', 'terraform', 'buy_commodity', 'invite_villager'
]);
const VALID_RANKS = new Set<InteriorRank>(['B', 'A', 'S', 'S+']);

export function deserializeGameState(raw: string, now = Date.now()): GameState | null {
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (!p || typeof p !== 'object' || (p.version !== 1 && p.version !== SAVE_VERSION)) return null;
    const s = createInitialGameState(now);
    s.bells = clamp(p.bells, 0, 1e9, s.bells);
    if (p.inventory && typeof p.inventory === 'object') {
      s.inventory = sanitizeItemMap(p.inventory);
    }
    if (Array.isArray(p.museumDonations)) {
      s.museumDonations = [...new Set(p.museumDonations.filter((id): id is string => typeof id === 'string' && id in CRITTERS_BY_ID))];
    }
    if (p.loan && typeof p.loan === 'object') {
      const l = p.loan as Record<string, unknown>, total = clamp(l.totalAmount, 1, 1e9, HOME_LOAN_TOTAL), paid = clamp(l.paidAmount, 0, total, 0);
      s.loan = { totalAmount: total, paidAmount: paid, houseUpgraded: Boolean(l.houseUpgraded) || paid >= total };
    }
    const rawTier = clamp(p.homeTier, 0, 4, s.loan.houseUpgraded ? 1 : 0);
    s.homeTier = s.loan.houseUpgraded ? Math.max(1, rawTier) : 0;
    s.extraStorageSlots = clamp(p.extraStorageSlots, 0, 400, 0);
    if (p.homeStorage && typeof p.homeStorage === 'object') {
      s.homeStorage = sanitizeItemMap(p.homeStorage);
    }
    if (p.clock && typeof p.clock === 'object') {
      const c = p.clock as Record<string, unknown>;
      s.clock = {
        offsetMinutes: clamp(c.offsetMinutes, -52_560_000, 52_560_000, 0),
        dayOffset: clamp(c.dayOffset, -36500, 36500, 0)
      };
    }
    const time = getGameTime(s.clock, now);
    const dayKey = typeof p.lastDayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.lastDayKey) ? p.lastDayKey : time.islandDayKey;
    s.lastDayKey = dayKey;
    s.lastWeekKey = typeof p.lastWeekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.lastWeekKey) ? p.lastWeekKey : time.weekKey;
    s.dailyShopStock = getDailyShopStock(dayKey);

    // Terraforming before dig spots, player, and villager elevation calc so everyone sits accurately on sculpted cliffs!
    s.terraforming = sanitizeTerraformingState(p.terraforming);
    const homeGrid = buildHomeGridWithOverrides(s.terraforming);
    s.digSpots = createDailyDigSpots(dayKey, homeGrid);

    if (Array.isArray(p.dailyTasks) && p.dailyTasks.length) {
      const validTasks = (p.dailyTasks as unknown[])
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && VALID_TASK_KINDS.has((t as Record<string, unknown>).kind as DailyTaskKind)))
        .slice(0, 8)
        .map((t) => {
          const target = clamp(t.target, 1, 999, 1);
          return {
            id: String(t.id ?? 'task'),
            kind: t.kind as DailyTaskKind,
            title: String(t.title ?? 'Cozy Goal').slice(0, 64),
            description: String(t.description ?? '').slice(0, 140),
            target,
            progress: clamp(t.progress, 0, target, 0),
            rewardBells: clamp(t.rewardBells, 0, 1e6, 0),
            rewardMiles: clamp(t.rewardMiles, 0, 1e5, 150),
            bonusMultiplier: clamp(t.bonusMultiplier, 1, 5, 1),
            claimed: Boolean(t.claimed)
          };
        });
      if (validTasks.length > 0) s.dailyTasks = validTasks;
    }
    if (Array.isArray(p.talkedToday)) s.talkedToday = p.talkedToday.filter((v): v is string => typeof v === 'string');

    // Sync starter villager Y elevation with deserialized terraforming grid
    for (const v of s.villagers) {
      v.y = getElevationOnGrid(homeGrid, v.x, v.z);
    }

    if (p.player && typeof p.player === 'object') {
      const pl = p.player as Record<string, unknown>, breedId = (BREED_IDS as readonly string[]).includes(String(pl.breedId)) ? (pl.breedId as BreedId) : 'pug';
      const rawScene = String(pl.scene ?? 'island');
      const scene =
        rawScene === 'house' && s.loan.houseUpgraded ? 'house'
          : rawScene === 'tent' && !s.loan.houseUpgraded ? 'tent'
            : rawScene === 'shop' ? 'shop'
              : rawScene === 'museum' ? 'museum'
                : 'island';
      // If a mismatched indoor scene fell back to 'island', spawn safely at Home front door instead of raw indoor coords (3, 4)!
      const fellBackToIsland = scene === 'island' && rawScene !== 'island';
      const x = fellBackToIsland ? 9.5 : num(pl.x, s.player.x);
      const z = fellBackToIsland ? 16.5 : num(pl.z, s.player.z);
      const y = scene === 'island' ? getElevationOnGrid(homeGrid, x, z) : getElevationAt(scene, x, z);
      Object.assign(s.player, {
        breedId,
        coatId: getCoatVariant(breedId, typeof pl.coatId === 'string' ? pl.coatId : undefined).id,
        name: typeof pl.name === 'string' && pl.name.trim() ? pl.name.slice(0, 20) : s.player.name,
        scene,
        x,
        z,
        y,
        yaw: num(pl.yaw, 0),
        equippedTool: pl.equippedTool === null ? null : typeof pl.equippedTool === 'string' && pl.equippedTool in TOOLS_BY_ID ? (pl.equippedTool as ToolId) : 'fishing_rod'
      });
    }
    if (Array.isArray(p.placedFurniture)) {
      s.placedFurniture = (p.placedFurniture as GameState['placedFurniture'])
        .filter((f) => f && typeof f.uid === 'string' && f.furnitureId in FURNITURE_BY_ID && (f.scene === 'island' || f.scene === 'house' || f.scene === 'tent'))
        .map((f) => {
          const item: GameState['placedFurniture'][number] = {
            uid: f.uid,
            furnitureId: f.furnitureId,
            scene: f.scene,
            x: Math.floor(num(f.x, 0)),
            z: Math.floor(num(f.z, 0)),
            rotation: normalizeRotation(num(f.rotation, 0))
          };
          if (item.scene === 'tent' && s.loan.houseUpgraded) {
            migrateTentFurnitureToHouse(item);
          }
          return item;
        });
    }
    patchById(s.trees, p.treesState, (t, sv: { id: string; hasFruit: boolean; woodRemaining: number }) => { t.hasFruit = Boolean(sv.hasFruit); t.woodRemaining = clamp(sv.woodRemaining, 0, 3, 0); });
    patchById(s.rocks, p.rocksState, (r, sv: { id: string; hitsRemaining: number }) => { r.hitsRemaining = clamp(sv.hitsRemaining, 0, 3, 0); });
    if (Array.isArray(p.digSpotsDugIds)) { const d = new Set(p.digSpotsDugIds); s.digSpots.forEach((x) => { if (d.has(x.id)) x.dug = true; }); }
    if (Array.isArray(p.digSpotsFilledIds)) { const fl = new Set(p.digSpotsFilledIds); s.digSpots.forEach((x) => { if (fl.has(x.id)) x.filled = true; }); }
    if (typeof p.currentIslandId === 'string' && p.currentIslandId.trim()) {
      s.currentIslandId = p.currentIslandId.trim();
    }
    s.currentIslandIsMystery = Boolean(p.currentIslandIsMystery) && s.currentIslandId !== 'home';
    if (Array.isArray(p.visitedIslands)) s.visitedIslands = [...new Set(['home', ...p.visitedIslands.filter((v): v is string => typeof v === 'string')])];
    if (Array.isArray(p.completedIslands)) s.completedIslands = [...new Set(p.completedIslands.filter((v): v is string => typeof v === 'string'))];
    if (p.friendships && typeof p.friendships === 'object') {
      s.friendships = Object.fromEntries(Object.entries(p.friendships as Record<string, unknown>).map(([k, v]) => [k, clamp(v, 0, 5, 0)]));
    }
    if (Array.isArray(p.barkedToday)) s.barkedToday = p.barkedToday.filter((v): v is string => typeof v === 'string');
    if (Array.isArray(p.museumMilestonesClaimed)) {
      s.museumMilestonesClaimed = p.museumMilestonesClaimed.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    }
    s.gachaSpinsToday = clamp(p.gachaSpinsToday, 0, 99, 0);
    s.zenGarden = sanitizeZenGardenState(p.zenGarden);

    // Engagement systems v2 sanitization (gracefully hydrates v1 saves!)
    s.patterns = sanitizePatternLibrary(p.patterns);
    if (Array.isArray(p.mailbox)) {
      s.mailbox = (p.mailbox as MailboxLetter[])
        .filter((m) => m && typeof m.id === 'string' && typeof m.subject === 'string')
        .slice(0, 24)
        .map((m) => ({
          id: m.id.slice(0, 48),
          weekKey: typeof m.weekKey === 'string' ? m.weekKey : time.weekKey,
          sender: typeof m.sender === 'string' ? m.sender : 'Cozy Kennel Academy',
          subject: m.subject.slice(0, 120),
          body: typeof m.body === 'string' ? m.body.slice(0, 600) : '',
          rank: typeof m.rank === 'string' && VALID_RANKS.has(m.rank as InteriorRank) ? (m.rank as InteriorRank) : undefined,
          score: typeof m.score === 'number' && Number.isFinite(m.score) ? Math.max(0, Math.floor(m.score)) : undefined,
          rewardBells: clamp(m.rewardBells, 0, 50000, 0),
          rewardItemId: typeof m.rewardItemId === 'string' && Boolean(getItemDef(m.rewardItemId)) ? m.rewardItemId : undefined,
          read: Boolean(m.read),
          claimed: Boolean(m.claimed)
        }));
    }
    s.taskManager = sanitizeTaskManagerState(p.taskManager);
    s.market = sanitizeWeeklyMarketState(p.market, s.lastWeekKey);
    if (Array.isArray(p.learnedRecipes)) {
      const valid = p.learnedRecipes.filter((id): id is string => typeof id === 'string' && id in DIY_RECIPES_BY_ID);
      s.learnedRecipes = [...new Set([...STARTER_RECIPE_IDS, ...valid])];
    }
    s.toolStatus = sanitizeToolStatus(p.toolStatus);
    s.collection = sanitizeCollectionRegistry(p.collection, s.museumDonations);
    s.flowers = sanitizeFlowers(p.flowers);
    if (Array.isArray(p.ownedRecords)) {
      s.ownedRecords = [...new Set(['rec_kk_bossa', ...p.ownedRecords.filter((id): id is string => typeof id === 'string' && id in MUSIC_RECORDS_BY_ID)])];
    }
    s.activeRecordId = typeof p.activeRecordId === 'string' && s.ownedRecords.includes(p.activeRecordId) ? p.activeRecordId : null;
    if (Array.isArray(p.recruitedVillagers)) {
      s.recruitedVillagers = (p.recruitedVillagers as RecruitedVillagerEntry[])
        .filter((rv) => rv && typeof rv.id === 'string' && (BREED_IDS as readonly string[]).includes(rv.breedId))
        .slice(0, 3)
        .map((rv) => ({
          id: rv.id.slice(0, 48),
          name: typeof rv.name === 'string' ? rv.name.slice(0, 24) : 'Island Pal',
          title: typeof rv.title === 'string' ? rv.title.slice(0, 32) : 'Island Neighbor',
          breedId: rv.breedId,
          coatId: getCoatVariant(rv.breedId, rv.coatId).id,
          homeX: clamp(rv.homeX, 4, 42, 30),
          homeZ: clamp(rv.homeZ, 4, 28, 22)
        }));
      // Ensure recruited villagers are present in Home Island's runtime villagers array!
      for (const rv of s.recruitedVillagers) {
        if (!s.villagers.some((v) => v.id === rv.id)) {
          const x = rv.homeX + 0.5, z = rv.homeZ + 0.5;
          s.villagers.push({
            id: rv.id,
            x,
            y: getElevationOnGrid(homeGrid, x, z),
            z,
            yaw: 0,
            targetX: x,
            targetZ: z,
            pauseTimer: 0.6,
            animState: 'idle',
            animTimer: 0,
            talkCount: 0
          });
        }
      }
    }
    // Compute live star rating BEFORE sanitizing visitors so Saturday 3★+ K.K. Snort persists cleanly across reloads!
    const restoredRating = calculateIslandRating({
      placedFurniture: s.placedFurniture,
      trees: s.trees,
      flowers: s.flowers,
      terraforming: s.terraforming,
      villagers: s.villagers,
      recruitedCount: s.recruitedVillagers.length,
      bridgesCount: 2,
      rampsCount: 2
    });
    s.visitors = sanitizeVisitorScheduleState(p.visitors, time, restoredRating.stars);

    s.housingPlotsUnlocked = clamp(p.housingPlotsUnlocked, 0, 3, 2);
    if (p.dailyBottle === null) {
      s.dailyBottle = null;
    } else if (p.dailyBottle && typeof p.dailyBottle === 'object') {
      const b = p.dailyBottle as Record<string, unknown>;
      if (typeof b.id === 'string' && typeof b.recipeId === 'string' && b.recipeId in DIY_RECIPES_BY_ID) {
        s.dailyBottle = { id: b.id, x: clamp(b.x, 4, 42, 14), z: clamp(b.z, 4, 30, 28), recipeId: b.recipeId, picked: Boolean(b.picked) };
      }
    }
    if (p.glowingSpot === null) {
      s.glowingSpot = null;
    } else if (p.glowingSpot && typeof p.glowingSpot === 'object') {
      const g = p.glowingSpot as Record<string, unknown>;
      if (typeof g.id === 'string') {
        s.glowingSpot = { id: g.id, x: clamp(g.x, 4, 42, 14), z: clamp(g.z, 4, 28, 24), dug: Boolean(g.dug), plantedBells: clamp(g.plantedBells, 0, 10000, 0) };
      }
    }
    if (Array.isArray(p.bellTrees)) {
      s.bellTrees = (p.bellTrees as BellTreeNode[])
        .filter((bt) => bt && typeof bt.id === 'string' && !bt.harvested)
        .slice(-16)
        .map((bt) => ({
          id: bt.id.slice(0, 48),
          x: clamp(bt.x, 4, 42, 14),
          z: clamp(bt.z, 4, 28, 24),
          plantedBells: clamp(bt.plantedBells, 100, 10000, 1000),
          daysRemaining: clamp(bt.daysRemaining, 0, 3, 0),
          harvested: false
        }));
    }
    if (Array.isArray(p.holidayClaimedIds)) {
      s.holidayClaimedIds = [...new Set(p.holidayClaimedIds.filter((v): v is string => typeof v === 'string'))];
    }
    s.holidayOverride = typeof p.holidayOverride === 'string' && p.holidayOverride in HOLIDAYS_BY_ID ? p.holidayOverride : null;

    // Raise nextUid cleanly above any existing numeric suffix across restored collections
    let minNextUid = s.nextUid;
    const scanUid = (id: string) => {
      const m = /(\d+)$/.exec(id);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= minNextUid) minNextUid = n + 1;
      }
    };
    s.placedFurniture.forEach((f) => scanUid(f.uid));
    s.flowers.forEach((f) => scanUid(f.uid));
    s.bellTrees.forEach((bt) => scanUid(bt.id));
    s.patterns.patterns.forEach((pt) => scanUid(pt.id));
    s.nextUid = clamp(p.nextUid, minNextUid, 1e9, minNextUid);
    return s;
  } catch { return null; }
}
