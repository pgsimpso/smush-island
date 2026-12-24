import { CRITTERS } from '../data/critters';
import type { BreedId, CritterCategory, DailyTaskKind, ToolId } from '../data/types';
import { createSeededRng, hashString, pickSeeded, type ClockState } from './clock';
import type { CollectionRegistryState } from './collection';
import type { ToolStatusMap } from './crafting';
import type { PlantedFlower } from './flowers';
import type { WeeklyMarketState } from './market';
import type { PatternLibraryState } from './patterns';
import type { MailboxLetter } from './roomScoring';
import type { SurfaceMaterialKind } from './surfaceMaterial';
import type { TaskManagerState } from './tasks';
import type { TerraformingState } from './terraforming';
import type { VisitorScheduleState } from './visitors';
import type { ZenGardenState } from './zenGarden';

export type SceneId = 'island' | 'tent' | 'house' | 'shop' | 'museum';
export type Rotation90 = 0 | 90 | 180 | 270;
export type TileKind = 'ocean' | 'sand' | 'grass' | 'cliff' | 'ramp' | 'river' | 'pond' | 'bridge' | 'plaza' | 'indoor_floor';
export type CharacterAnimState = 'idle' | 'walk' | 'happy_wiggle' | 'interact';
export type ToolActionKind = 'none' | 'fishing_cast' | 'fishing_reel' | 'net_swing' | 'shovel_dig' | 'axe_chop' | 'water_pour';
export type SfxName =
  | 'ui_click' | 'ui_pop' | 'ui_page' | 'ui_stamp' | 'ui_phone_open' | 'ui_phone_close'
  | 'cast' | 'nibble' | 'bite' | 'catch' | 'net_swing' | 'dig' | 'chop' | 'water_pour'
  | 'shake' | 'place' | 'pickup' | 'coin' | 'fanfare' | 'door' | 'talk'
  | 'terraform' | 'craft_done'
  | 'note_0' | 'note_1' | 'note_2' | 'note_3' | 'note_4'
  | 'puzzle_fail' | 'boulder_push' | 'plate_lock' | 'gacha_spin' | 'bark_joy' | 'radar_ping'
  | 'slot_bell_tick' | 'slot_bell_finish' | 'item_fly_pop' | 'bag_catch'
  | 'zen_rake' | 'zen_sweep' | 'zen_bamboo' | 'zen_chime';

export type PanelId =
  | 'shop'
  | 'museum'
  | 'loan'
  | 'islands'
  | 'breeds'
  | 'workbench'
  | 'kiosk'
  | 'mailbox'
  | 'visitor'
  | 'storage'
  | 'dreams';

export interface TileCell { x: number; z: number; kind: TileKind; elevation: number; walkable: boolean; buildable: boolean; }
export interface TileGrid { scene: SceneId; width: number; depth: number; tiles: TileCell[]; }
export interface BuildingInstance { id: string; kind: 'player_home' | 'shop' | 'museum'; label: string; originX: number; originZ: number; width: number; depth: number; doorTile: { x: number; z: number }; }
export interface TreeNode { id: string; x: number; z: number; kind: 'oak' | 'pine'; fruitItemId: string; hasFruit: boolean; woodRemaining: number; shakeTimer: number; }
export interface RockNode { id: string; x: number; z: number; hitsRemaining: number; hitTimer: number; }
export interface DigSpot { id: string; x: number; z: number; fossilId: string; dug: boolean; filled?: boolean; }
export interface PlacedFurniture { uid: string; furnitureId: string; scene: SceneId; x: number; z: number; rotation: Rotation90; }
export interface SpawnedCritter { uid: string; critterId: string; category: Exclude<CritterCategory, 'fossil'>; habitat: 'river' | 'pond' | 'ocean' | 'grass' | 'cliff'; x: number; y: number; z: number; yaw: number; homeX: number; homeZ: number; phase: number; airborne: boolean; }
export interface PlayerState { name: string; breedId: BreedId; coatId: string; scene: SceneId; x: number; y: number; z: number; yaw: number; equippedTool: ToolId | null; animState: CharacterAnimState; animTimer: number; toolSwingTimer: number; toolAction: ToolActionKind; toolActionDuration: number; }
export type VillagerActivityKind =
  | 'stroll'
  | 'sit_bench'
  | 'chase_critter'
  | 'fish_shore'
  | 'warm_fire'
  | 'admire_zen'
  | 'chat_neighbor'
  | 'inspect_nature'
  | 'window_shop'
  | 'plaza_stretch'
  | 'sing_plaza'
  | 'tend_flower';

export interface VillagerRuntime {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  pauseTimer: number;
  animState: CharacterAnimState;
  animTimer: number;
  talkCount: number;
  /** Autonomous daily-life simulation state (non-serialized live runtime). */
  activity?: VillagerActivityKind;
  activityPhase?: 'travel' | 'perform';
  activityLabel?: string;
  activityTimer?: number;
  heldTool?: ToolId | null;
  toolAction?: ToolActionKind;
  toolSwingTimer?: number;
  toolActionDuration?: number;
  fishingPhase?: FishingState['phase'];
  bobberX?: number;
  bobberY?: number;
  bobberZ?: number;
  isCreeping?: boolean;
  sitting?: boolean;
  seatFurnitureUid?: string | null;
  thoughtEmoji?: string | null;
  chatPartnerId?: string | null;
}
export interface FishingState { phase: 'idle' | 'casting' | 'waiting' | 'nibbling' | 'biting'; bobberX: number; bobberY: number; bobberZ: number; habitat: 'river' | 'pond' | 'ocean'; timer: number; nibblesLeft: number; biteWindow: number; targetCritterId: string | null; targetSpawnUid: string | null; }
export interface DailyTaskState { id: string; kind: DailyTaskKind; title: string; description: string; target: number; progress: number; rewardBells: number; rewardMiles?: number; bonusMultiplier?: number; claimed: boolean; }
export interface LoanState { totalAmount: number; paidAmount: number; houseUpgraded: boolean; }
export interface ShorelineBottle { id: string; x: number; z: number; recipeId: string; picked: boolean; }
export interface GlowingBellSpot { id: string; x: number; z: number; dug: boolean; plantedBells: number; }
export interface BellTreeNode { id: string; x: number; z: number; plantedBells: number; daysRemaining: number; harvested: boolean; }
export interface RecruitedVillagerEntry { id: string; name: string; title: string; breedId: BreedId; coatId: string; homeX: number; homeZ: number; }
export type EmoteId =
  | 'joy_bark'
  | 'happy_spin'
  | 'wave'
  | 'applause'
  | 'giggle'
  | 'sigh'
  | 'surprise'
  | 'sleepy';

export type GameEvent =
  | { type: 'toast'; message: string; tone: 'info' | 'success' | 'warn' }
  | { type: 'sfx'; name: SfxName }
  | { type: 'burst'; kind: 'stars' | 'hearts' | 'dust' | 'confetti'; x: number; y: number; z: number; color?: string }
  | { type: 'dialogue'; villagerId: string; villagerName: string; title: string; text: string; actionButton?: { label: string; panel: PanelId } }
  | { type: 'open_panel'; panel: PanelId }
  | { type: 'bells_gained'; amount: number; x?: number; y?: number; z?: number }
  | { type: 'item_gained'; itemId: string; qty: number; x?: number; y?: number; z?: number }
  | { type: 'step_foley'; material: SurfaceMaterialKind; x: number; y: number; z: number }
  | { type: 'chat_bubble'; text: string }
  | {
      type: 'gacha_reveal';
      spinNumber: number;
      isGolden: boolean;
      itemId?: string;
      prizeLabel: string;
      bonusBells?: number;
    };

export interface GameState {
  version: number; bells: number; inventory: Record<string, number>; museumDonations: string[];
  loan: LoanState; clock: ClockState; lastDayKey: string; lastWeekKey: string; dailyShopStock: string[];
  dailyTasks: DailyTaskState[]; talkedToday: string[]; player: PlayerState;
  placedFurniture: PlacedFurniture[]; trees: TreeNode[]; rocks: RockNode[];
  digSpots: DigSpot[]; villagers: VillagerRuntime[]; spawnedCritters: SpawnedCritter[];
  fishing: FishingState; nextUid: number;
  currentIslandId: string;
  currentIslandIsMystery?: boolean;
  visitedIslands: string[];
  completedIslands: string[];
  friendships: Record<string, number>;
  barkedToday: string[];
  museumMilestonesClaimed: number[];
  gachaSpinsToday: number;
  zenGarden: ZenGardenState;
  // Phase 1–4 Cozy Life-Sim Engagement Systems
  terraforming: TerraformingState;
  patterns: PatternLibraryState;
  homeTier: number;
  extraStorageSlots: number;
  homeStorage: Record<string, number>;
  mailbox: MailboxLetter[];
  taskManager: TaskManagerState;
  market: WeeklyMarketState;
  learnedRecipes: string[];
  toolStatus: ToolStatusMap;
  visitors: VisitorScheduleState;
  collection: CollectionRegistryState;
  flowers: PlantedFlower[];
  ownedRecords: string[];
  activeRecordId: string | null;
  recruitedVillagers: RecruitedVillagerEntry[];
  housingPlotsUnlocked: number;
  dailyBottle: ShorelineBottle | null;
  glowingSpot: GlowingBellSpot | null;
  bellTrees: BellTreeNode[];
  holidayClaimedIds: string[];
  holidayOverride: string | null;
}

export const ISLAND_WIDTH = 46;
export const ISLAND_DEPTH = 32;
export const CLIFF_ELEVATION = 1.4;
export const TENT_WIDTH = 6;
export const TENT_DEPTH = 6;
export const TENT_EXIT_TILES = [{ x: 2, z: 5 }, { x: 3, z: 5 }] as const;
export const HOUSE_WIDTH = 8;
export const HOUSE_DEPTH = 8;
export const HOUSE_EXIT_TILES = [{ x: 3, z: 7 }, { x: 4, z: 7 }] as const;
export const SHOP_WIDTH = 10;
export const SHOP_DEPTH = 8;
export const SHOP_EXIT_TILES = [{ x: 4, z: 7 }, { x: 5, z: 7 }] as const;
export const MUSEUM_WIDTH = 14;
export const MUSEUM_DEPTH = 10;
export const MUSEUM_EXIT_TILES = [{ x: 6, z: 9 }, { x: 7, z: 9 }] as const;
export const HOME_PIER = { pierX: 6.5, pierZ: 29.8, seaplaneX: 8.8, seaplaneZ: 31.1, dockX: 6.5, dockZ: 28.5 } as const;

export const HOME_STATION_COORDS = {
  mailbox: { x: 7.45, z: 15.15 },
  workbench: { x: 8.8, z: 17.8 },
  kiosk: { x: 15.35, z: 14.35 }
} as const;

export const HOME_HOUSING_PLOTS: readonly { x: number; z: number }[] = [
  { x: 29, z: 22 },
  { x: 33, z: 22 },
  { x: 31, z: 25 }
] as const;

export const ISLAND_BUILDINGS: readonly BuildingInstance[] = [
  { id: 'building_player_home', kind: 'player_home', label: 'Your Home', originX: 8, originZ: 12, width: 3, depth: 3, doorTile: { x: 9, z: 15 } },
  { id: 'building_shop', kind: 'shop', label: 'Smush Mart', originX: 20, originZ: 12, width: 4, depth: 3, doorTile: { x: 21, z: 15 } },
  { id: 'building_museum', kind: 'museum', label: 'Museum Drop-Off', originX: 20, originZ: 19, width: 4, depth: 3, doorTile: { x: 21, z: 22 } }
];

const TREE_COORDS: readonly [number, number, 'oak' | 'pine'][] = [
  [6, 12, 'oak'], [5, 17, 'oak'], [7, 22, 'oak'], [12, 24, 'oak'], [15, 21, 'oak'], [25, 24, 'oak'],
  [28, 22, 'oak'], [36, 21, 'oak'], [38, 24, 'oak'],
  [7, 6, 'pine'], [12, 5, 'pine'], [19, 5, 'pine'], [20, 6, 'pine'], [6, 8, 'pine'], [13, 7, 'pine']
];
const ROCK_COORDS: readonly [number, number][] = [[6, 15], [9, 23], [24, 24], [8, 8], [20, 8], [36, 25]];
const DIG_CANDIDATES: readonly [number, number][] = [
  [6, 19], [10, 19], [13, 23], [22, 17], [25, 21], [8, 6], [11, 6], [14, 6], [15, 12], [7, 25], [29, 20], [37, 22]
];

const WALKABLE_KINDS = new Set<TileKind>(['sand', 'grass', 'cliff', 'ramp', 'bridge', 'plaza', 'indoor_floor']);
const BUILDABLE_KINDS = new Set<TileKind>(['sand', 'grass', 'cliff', 'plaza', 'indoor_floor']);
const mkTile = (x: number, z: number, kind: TileKind, elevation: number): TileCell =>
  ({ x, z, kind, elevation, walkable: WALKABLE_KINDS.has(kind), buildable: BUILDABLE_KINDS.has(kind) });

export const ISLAND_GRID: TileGrid = {
  scene: 'island', width: ISLAND_WIDTH, depth: ISLAND_DEPTH,
  tiles: Array.from({ length: ISLAND_WIDTH * ISLAND_DEPTH }, (_, i) => {
    const x = i % ISLAND_WIDTH, z = Math.floor(i / ISLAND_WIDTH);
    const corner = Math.min(x, ISLAND_WIDTH - 1 - x) + Math.min(z, ISLAND_DEPTH - 1 - z);
    let kind: TileKind = x <= 1 || x >= ISLAND_WIDTH - 2 || z <= 1 || z >= ISLAND_DEPTH - 2 || corner <= 4 ? 'ocean'
      : x <= 3 || x >= ISLAND_WIDTH - 4 || z <= 3 || z >= ISLAND_DEPTH - 5 || corner <= 6 ? 'sand' : 'grass';
    let elev = 0;
    // Original north mesa (x: 5..25, z: 4..9) seamlessly joined to the spacious East Zen Sanctuary Plateau (x: 26..39, z: 4..15)!
    if ((x >= 5 && x <= 25 && z >= 4 && z <= 9) || (x >= 26 && x <= 39 && z >= 4 && z <= 15)) {
      kind = 'cliff';
      elev = CLIFF_ELEVATION;
    }
    if ((x === 14 || x === 15) && (z === 10 || z === 11)) { kind = 'ramp'; elev = CLIFF_ELEVATION * (z === 10 ? 0.66 : 0.33); }
    if ((x === 32 || x === 33) && (z === 16 || z === 17)) { kind = 'ramp'; elev = CLIFF_ELEVATION * (z === 16 ? 0.66 : 0.33); }
    if (x >= 22 && x <= 24 && z >= 5 && z <= 7) { kind = 'pond'; elev = CLIFF_ELEVATION; }
    if ((x === 17 || x === 18) && z >= 10 && z <= 29) { kind = 'river'; elev = 0; }
    if (x >= 16 && x <= 19 && (z === 15 || z === 16 || z === 23 || z === 24)) { kind = 'bridge'; elev = 0.12; }
    if (x >= 11 && x <= 15 && z >= 14 && z <= 18) { kind = 'plaza'; elev = 0.02; }
    return mkTile(x, z, kind, elev);
  })
};

const mkIndoorGrid = (scene: SceneId, width: number, depth: number): TileGrid => ({
  scene, width, depth,
  tiles: Array.from({ length: width * depth }, (_, i) =>
    mkTile(i % width, Math.floor(i / width), 'indoor_floor', 0))
});

export const TENT_GRID: TileGrid = mkIndoorGrid('tent', TENT_WIDTH, TENT_DEPTH);
export const HOUSE_GRID: TileGrid = mkIndoorGrid('house', HOUSE_WIDTH, HOUSE_DEPTH);
export const SHOP_GRID: TileGrid = mkIndoorGrid('shop', SHOP_WIDTH, SHOP_DEPTH);
export const MUSEUM_GRID: TileGrid = mkIndoorGrid('museum', MUSEUM_WIDTH, MUSEUM_DEPTH);

export const isIndoorScene = (scene: SceneId) => scene !== 'island';

export const getGridForScene = (scene: SceneId): TileGrid =>
  scene === 'island' ? ISLAND_GRID
    : scene === 'tent' ? TENT_GRID
      : scene === 'shop' ? SHOP_GRID
        : scene === 'museum' ? MUSEUM_GRID
          : HOUSE_GRID;

export const getExitTilesForScene = (scene: SceneId): readonly { x: number; z: number }[] =>
  scene === 'tent' ? TENT_EXIT_TILES
    : scene === 'shop' ? SHOP_EXIT_TILES
      : scene === 'museum' ? MUSEUM_EXIT_TILES
        : scene === 'house' ? HOUSE_EXIT_TILES
          : [];
export const getTile = (grid: TileGrid, x: number, z: number): TileCell | null =>
  x < 0 || z < 0 || x >= grid.width || z >= grid.depth ? null : grid.tiles[z * grid.width + x];

export function getElevationOnGrid(
  grid: TileGrid,
  worldX: number,
  worldZ: number,
  ramps?: readonly { x: number; z: number }[]
): number {
  const tx = Math.floor(worldX), tz = Math.floor(worldZ);
  const tile = getTile(grid, tx, tz);
  if (!tile) return 0;
  if (grid.scene === 'island' && tile.kind === 'ramp') {
    if (ramps && ramps.length > 0) {
      const ramp = ramps.find((r) => tx >= r.x && tx <= r.x + 1 && tz >= r.z && tz <= r.z + 1);
      if (ramp) {
        return Math.max(0, Math.min(1, (ramp.z + 2 - worldZ) / 2)) * CLIFF_ELEVATION;
      }
    }
    const defaultRampBottomZ = tx >= 30 ? 18 : 12;
    return Math.max(0, Math.min(1, (defaultRampBottomZ - worldZ) / 2)) * CLIFF_ELEVATION;
  }
  return tile.elevation;
}

export function getElevationAt(scene: SceneId, worldX: number, worldZ: number): number {
  return getElevationOnGrid(getGridForScene(scene), worldX, worldZ);
}

export function getWaterHabitatOnGrid(grid: TileGrid, x: number, z: number): 'river' | 'pond' | 'ocean' | null {
  const k = getTile(grid, x, z)?.kind;
  return k === 'river' || k === 'pond' || k === 'ocean' ? k : null;
}

export const isTileInsideBuilding = (x: number, z: number) =>
  ISLAND_BUILDINGS.find((b) => x >= b.originX && x < b.originX + b.width && z >= b.originZ && z < b.originZ + b.depth) ?? null;

export const isDoorTile = (scene: SceneId, x: number, z: number) =>
  scene !== 'island'
    ? getExitTilesForScene(scene).some((t) => t.x === x && t.z === z)
    : ISLAND_BUILDINGS.some((b) => b.doorTile.x === x && b.doorTile.z === z);

export const createInitialTrees = (): TreeNode[] =>
  TREE_COORDS.map(([x, z, kind], i) => ({
    id: `tree_${i + 1}`, x, z, kind, fruitItemId: kind === 'pine' ? 'peanut_pear' : 'biscuit_berry',
    hasFruit: true, woodRemaining: 3, shakeTimer: 0
  }));

export const createInitialRocks = (): RockNode[] =>
  ROCK_COORDS.map(([x, z], i) => ({ id: `rock_${i + 1}`, x, z, hitsRemaining: 3, hitTimer: 0 }));

export function createDailyDigSpots(
  dayKey: string,
  grid: TileGrid = ISLAND_GRID,
  blockedKeys?: ReadonlySet<string>
): DigSpot[] {
  const fossils = CRITTERS.filter((c) => c.category === 'fossil');
  const rng = createSeededRng(hashString(`fossil_${dayKey}`));
  const validPool = DIG_CANDIDATES.filter(([x, z]) => {
    const t = getTile(grid, x, z);
    if (!t || !t.walkable || (t.kind !== 'grass' && t.kind !== 'cliff' && t.kind !== 'sand')) return false;
    if (blockedKeys?.has(`${x},${z}`)) return false;
    return true;
  });
  const pool = validPool.length > 0 ? validPool : DIG_CANDIDATES;
  return pickSeeded(pool, Math.min(4, pool.length), `dig_${dayKey}`).map(([x, z], idx) => ({
    id: `dig_${dayKey}_${idx}`, x, z, fossilId: fossils[Math.floor(rng() * fossils.length)].id, dug: false, filled: false
  }));
}

const SHORELINE_BOTTLE_SPOTS: readonly [number, number][] = [
  [10, 28], [14, 28], [24, 28], [31, 28], [38, 28]
];

export function createDailyShorelineBottle(dayKey: string, recipeId: string): ShorelineBottle {
  const [x, z] = SHORELINE_BOTTLE_SPOTS[hashString(`bottle_${dayKey}`) % SHORELINE_BOTTLE_SPOTS.length];
  return { id: `bottle_${dayKey}`, x, z, recipeId, picked: false };
}

const GLOWING_SPOT_CANDIDATES: readonly [number, number][] = [
  [11, 22], [14, 24], [26, 20], [31, 21], [35, 22], [23, 25]
];

export function createDailyGlowingSpot(
  dayKey: string,
  grid: TileGrid = ISLAND_GRID,
  blockedKeys?: ReadonlySet<string>
): GlowingBellSpot {
  const validPool = GLOWING_SPOT_CANDIDATES.filter(([x, z]) => {
    const t = getTile(grid, x, z);
    if (!t || !t.walkable || (t.kind !== 'grass' && t.kind !== 'cliff')) return false;
    if (blockedKeys?.has(`${x},${z}`)) return false;
    return true;
  });
  const pool = validPool.length > 0 ? validPool : GLOWING_SPOT_CANDIDATES;
  const [x, z] = pool[hashString(`glow_${dayKey}`) % pool.length];
  return { id: `glow_${dayKey}`, x, z, dug: false, plantedBells: 0 };
}

export function getWaterHabitatAtTile(x: number, z: number): 'river' | 'pond' | 'ocean' | null {
  const k = getTile(ISLAND_GRID, x, z)?.kind;
  return k === 'river' || k === 'pond' || k === 'ocean' ? k : null;
}
