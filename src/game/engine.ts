import { ART_PIECES, ART_PIECES_BY_ID } from '../data/art';
import { getBreedConfig, getCoatVariant } from '../data/breeds';
import { CRITTERS, CRITTERS_BY_ID, getActiveCrittersByCategory, isCritterActiveAtHour } from '../data/critters';
import { pickVillagerDialogue } from '../data/dialogue';
import { FLOWER_SPECIES_BY_ID, type FlowerSpeciesId } from '../data/flowers';
import { FURNITURE_BY_ID } from '../data/furniture';
import { getActiveHoliday, HOLIDAYS_BY_ID, type HolidayEventDef } from '../data/holidays';
import {
  generateRandomFlightCode,
  HOME_ISLAND_SPEC,
  resolveIslandSpec,
  type IslandSpec
} from '../data/islands';
import { getItemDef } from '../data/items';
import { DIY_RECIPES } from '../data/recipes';
import { MUSIC_RECORDS, MUSIC_RECORDS_BY_ID } from '../data/records';
import type { BreedId, DailyTaskKind, ToolId } from '../data/types';
import { getVillagerDef, NPC_VILLAGERS } from '../data/villagers';
import { VISITORS_BY_ID, type VisitorDef } from '../data/visitors';
import { advanceDays, advanceHours, fastForwardMinutes, getGameTime, setTimeOfDayHour, WorldClock } from './clock';
import { getCollectionSummary, markCollectionDiscovered } from './collection';
import {
  consumeToolDurability,
  craftDiyRecipe,
  FLIMSY_TOOL_BUY_PRICE,
  learnRecipe,
  TOOL_TIER_RANK,
  TOOL_TIER_SPECS
} from './crafting';
import { createDreamSnapshotFromState, decodeDreamSnapshot, encodeDreamSnapshot, type DreamSnapshot } from './dreams';
import {
  addItemToInventory, buyFurnitureItem, buyShopItemDirect, claimDailyTaskReward, donateArtToMuseum,
  donateCritterToMuseum, GACHA_SPIN_COST, getDailyHotItemId, getHomeStorageUsed, getItemCount, payHomeLoan,
  progressDailyTask, redeemPugStopReward, removeItemFromInventory, rolloverDayIfNeeded, sellInventoryItem,
  spinGachaMachine, startNextHomeExpansion as startNextHomeExpansionState, storeItemInHomeStorage,
  withdrawItemFromHomeStorage
} from './economy';
import { canPlantFlowerAt, inspectFlowerAtTile, resolveFlowerPhenotype, type PlantedFlower } from './flowers';
import {
  generateExplorationIsland,
  type GeneratedIslandWorld,
  type IslandBridgeNode,
  type IslandChallengeNode,
  type IslandChestNode,
  type IslandLandmarkNode,
  type IslandNpcDef,
  type IslandPuzzleMeta,
  type IslandRampNode,
  type IslandWaterfallNode
} from './islandGen';
import { calculateIslandRating, type IslandRatingReport } from './islandRating';
import { getCurrentBiscuitSellPrice, isSundayBiscuitVendorOpen } from './market';
import { canPlaceFurniture, findFurnitureAtTile, getRotatedFootprint, isTileBlockedByFurniture, normalizeRotation } from './placement';
import {
  CHARACTER_ELEV_BAND,
  MIN_CHARACTER_SEPARATION,
  NPC_LOOKAHEAD_DIST,
  computeSteeredDirection,
  findBlockingCharacter,
  isClearOfCharacters,
  isRouteBlockedAhead,
  pickClearWanderRoute,
  planNpcRoute,
  type CharacterObstacle,
  type Waypoint
} from './npcRouting';
import { decodePatternShareCode, encodePatternShareCode, type CustomPattern } from './patterns';
import { evaluateHomeInterior, getHomeStorageCapacity, type InteriorScoreBreakdown } from './roomScoring';
import { createInitialGameState, deserializeGameState, serializeGameState } from './save';
import { getSurfacePuffColor, sampleSurfaceMaterial } from './surfaceMaterial';
import { claimLifetimeMilestone, LIFETIME_MILESTONES } from './tasks';
import {
  applyHomeTerrainEdit,
  buildHomeGridWithOverrides,
  computeAutotiledPaths,
  createInitialTerraformingState,
  type PathOverlayType,
  type TerraformingState,
  type TerraformToolMode
} from './terraforming';
import { buildIslandTerrainField, type IslandTerrainField } from './terrainField';
import {
  buildActivityDialoguePrefix,
  chooseNextVillagerGoal,
  createInitialVillagerNeeds,
  getActivityEmoji,
  tickVillagerNeeds,
  type VillagerNeeds,
  type VillagerRoutineGoal
} from './villagerLife';
import { resolveActiveVisitorForTime } from './visitors';
import {
  CLIFF_ELEVATION, getExitTilesForScene, getGridForScene, getTile,
  HOME_HOUSING_PLOTS, HOME_PIER, HOME_STATION_COORDS, ISLAND_BUILDINGS, ISLAND_GRID,
  isIndoorScene, isTileInsideBuilding,
  type BuildingInstance, type DigSpot, type EmoteId, type GameEvent, type GameState,
  type PlacedFurniture, type RockNode, type Rotation90, type SceneId, type SfxName,
  type SpawnedCritter, type TileGrid, type TreeNode, type VillagerActivityKind, type VillagerRuntime
} from './worldMap';
import {
  appendZenStroke,
  findNearbyZenStone,
  HOME_ZEN_GARDEN,
  HOME_ZEN_STONES,
  isPointInZenGarden,
  isTileInZenGarden,
  nextZenPatternPreset,
  setZenPattern,
  stampZenRipple,
  worldToZenUv,
  ZEN_PATTERN_LABELS,
  type ZenPatternPreset
} from './zenGarden';

const HOME_BRIDGES: readonly IslandBridgeNode[] = [
  { x: 18, z: 16, orientation: 'ew' },
  { x: 18, z: 24, orientation: 'ew' }
];
const HOME_RAMPS: readonly IslandRampNode[] = [
  { x: 14, z: 10 },
  { x: 32, z: 16 }
];
const HOME_WATERFALLS: readonly IslandWaterfallNode[] = [{ x: 18, z: 10 }];

/** Exact world-space top surface Y of `wooden_pier.glb` planks when placed at `(pierX, -0.34, pierZ)`. */
export const PIER_DECK_WORLD_Y = 0.142;

/** Checks whether `(wx, wz)` lies within the walkable inner wooden plank corridor of a Seaplane Pier. */
export function isOnPierDeck(wx: number, wz: number, pierX: number, pierZ: number, padX = 0, padZ = 0): boolean {
  return (
    wx >= pierX - 0.68 - padX &&
    wx <= pierX + 0.56 + padX &&
    wz >= pierZ - 1.56 - padZ &&
    wz <= pierZ + 1.12 + padZ
  );
}

const smoothstep01 = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Exact 7-step timber staircase elevation profile matching `cliff_ramp.glb` (localZ ∈ [-1..+1], ±1.6cm precision).
 * Steps rise from south (+1.0) to north (-1.0) meeting the flat 1.40m cliff plateau seamlessly at localZ = -1.0!
 */
export function sampleCliffRampSurfaceY(localZ: number): number {
  const treads: readonly [number, number, number][] = [
    // [northEndOfRiser, southStartOfRiser, upperTreadY] ascending from step 1 (0.100m) -> step 7 (1.402m)
    [0.77, 0.85, 0.334],
    [0.48, 0.56, 0.552],
    [0.18, 0.26, 0.773],
    [-0.11, -0.02, 0.994],
    [-0.41, -0.32, 1.210],
    [-0.74, -0.62, 1.402]
  ];
  let y = 0.100;
  for (let i = 0; i < treads.length; i++) {
    const [zHigh, zLow, yNext] = treads[i];
    if (localZ < zLow) {
      const blend = smoothstep01(zLow, zHigh, localZ);
      y += (yNext - y) * blend;
    }
  }
  return y;
}

/** Exact arched wooden plank elevation profile matching `wooden_bridge.glb` (ends 0.098m -> center crown 0.136m). */
export function sampleWoodenBridgeSurfaceY(along: number, terrainY: number): number {
  const absA = Math.abs(along);
  if (absA <= 2.0) {
    const u = absA * 0.5;
    return 0.098 + 0.038 * (1 - u * u);
  }
  // Smooth 28cm shore entry/exit ramp eliminating any floating pop past the bridge plank ends!
  const t = smoothstep01(2.0, 2.28, absA);
  return 0.098 + (terrainY - 0.098) * t;
}

let cachedHomeTerrainField: IslandTerrainField | null = null;
export function getHomeTerrainField(): IslandTerrainField {
  if (!cachedHomeTerrainField) {
    cachedHomeTerrainField = buildIslandTerrainField({
      grid: ISLAND_GRID,
      seed: HOME_ISLAND_SPEC.seed,
      isHome: true,
      pierX: HOME_PIER.pierX,
      pierZ: HOME_PIER.pierZ,
      seaplaneX: HOME_PIER.seaplaneX,
      seaplaneZ: HOME_PIER.seaplaneZ,
      bridges: HOME_BRIDGES,
      ramps: HOME_RAMPS,
      waterfalls: HOME_WATERFALLS
    });
  }
  return cachedHomeTerrainField;
}

/** Exact rendered physical half-widths & nose-to-tail half-lengths (m) measured from all 8 critter GLBs + render scales. */
export const CRITTER_BOUNDS: Record<string, { radius: number; halfLength: number }> = {
  pug_fish: { radius: 0.36, halfLength: 0.36 },
  bulldog_seal: { radius: 0.44, halfLength: 0.44 },
  tuxedo_boston_otter: { radius: 0.36, halfLength: 0.56 },
  puffer_pekingese: { radius: 0.38, halfLength: 0.38 },
  teacup_bumble_pug: { radius: 0.34, halfLength: 0.34 },
  bat_eared_frenchie_moth: { radius: 0.36, halfLength: 0.36 },
  bearded_griffon_caterpillar: { radius: 0.42, halfLength: 0.42 },
  roly_poly_bulldog_beetle: { radius: 0.34, halfLength: 0.34 }
};
const getCritterBounds = (id: string) => CRITTER_BOUNDS[id] ?? { radius: 0.38, halfLength: 0.38 };

/** Canonical interior station anchors shared cleanly with WorldRenderer. */
export const INTERIOR_STATIONS = {
  tent: {
    spawn: { x: 3.0, z: 4.35 },
    bed: { x: 1.5, z: 1.5 },
    loan: { x: 3.0, z: 1.45 },
    wardrobe: { x: 4.5, z: 1.5 }
  },
  house: {
    spawn: { x: 4.0, z: 6.2 },
    bed: { x: 1.5, z: 1.6 },
    loan: { x: 4.0, z: 1.45 },
    workbench: { x: 1.5, z: 4.35 },
    wardrobe: { x: 6.5, z: 1.6 },
    storage: { x: 6.5, z: 4.15 }
  },
  shop: {
    spawn: { x: 5.0, z: 6.3 },
    counter: { x: 5.0, z: 2.35 },
    barnaby: { x: 5.0, z: 1.38 },
    hotBoard: { x: 1.5, z: 2.15 },
    gacha: { x: 8.5, z: 2.3 },
    displays: [
      { x: 2.5, z: 4.3 },
      { x: 5.0, z: 4.45 },
      { x: 7.5, z: 4.3 }
    ] as const
  },
  museum: {
    spawn: { x: 7.0, z: 8.3 },
    desk: { x: 7.0, z: 6.95 },
    rufus: { x: 7.0, z: 5.65 },
    aquarium: { x: 3.3, z: 4.5 },
    terrarium: { x: 10.7, z: 4.5 },
    fossils: [
      { x: 5.0, z: 3.15 },
      { x: 6.35, z: 3.15 },
      { x: 7.65, z: 3.15 },
      { x: 9.0, z: 3.15 }
    ] as const
  }
} as const;

export const MUSEUM_FOSSIL_IDS = CRITTERS.filter((c) => c.category === 'fossil').map((c) => c.id);

const near = (ax: number, az: number, bx: number, bz: number, r: number) => Math.hypot(ax - bx, az - bz) <= r;
const wrapAngleRad = (a: number): number => {
  if (!Number.isFinite(a)) return 0;
  return Math.atan2(Math.sin(a), Math.cos(a));
};

export interface ActiveWorldView {
  spec: IslandSpec;
  grid: TileGrid;
  terrainField: IslandTerrainField;
  isHome: boolean;
  pierX: number;
  pierZ: number;
  seaplaneX: number;
  seaplaneZ: number;
  bridges: readonly IslandBridgeNode[];
  ramps: readonly IslandRampNode[];
  waterfalls: readonly IslandWaterfallNode[];
  landmark: IslandLandmarkNode | null;
  chest: IslandChestNode | null;
  challengeNodes: readonly IslandChallengeNode[];
  targetedChallengeNodeId: string | null;
  puzzleMeta: IslandPuzzleMeta | null;
  challengeProgress: number;
  challengeTarget: number;
  trees: readonly TreeNode[];
  rocks: readonly RockNode[];
  digSpots: readonly DigSpot[];
  critters: readonly SpawnedCritter[];
  villagers: readonly VillagerRuntime[];
  npcDefs: ReadonlyMap<string, IslandNpcDef>;
}

export interface ContextPrompt {
  icon: string;
  label: string;
  action: 'interact' | 'use_tool';
}

export interface RadarState {
  active: boolean;
  proximity: number;
  nearestX: number;
  nearestZ: number;
  label: string;
}

export class GameEngine {
  public state: GameState;
  public readonly worldClock: WorldClock;
  private events: GameEvent[] = [];
  private move = { x: 0, z: 0 };
  private sprintActive = false;
  private creepActive = false;
  private swimming = false;
  private swimStrokeTimer = 0;
  private swimDiveTimer = 0;
  private zenRakeActive = false;
  private zenExitHoldTimer = 0;
  private zenLastRakeX: number = HOME_ZEN_GARDEN.centerX;
  private zenLastRakeZ: number = HOME_ZEN_GARDEN.centerZ;
  private zenStrokeAccum = 0;
  private zenFountainPulse = 0;
  private zenRakeSfxCd = 0;
  private zenDustCd = 0;
  private doorPushTimer = 0;
  private doorTransitionCooldown = 0;
  private footstepAccum = 0;
  private indoorArrangeMode = false;
  private selectedArrangeUid: string | null = null;
  private inventoryOrder: string[] = [];
  private playerSpeedRatio = 0;
  private playerGroundSpeed = 0;
  private spawnT = 0;
  private moveSaveT = 0;
  private dirty = false;
  private rng = 1337;
  private mysteryNonce = 1;

  // Dynamic Home Terraforming terrain/grid cache + Read-only Async Nap Dream session!
  private homeGridRev = -1;
  private homeGridCache: TileGrid = ISLAND_GRID;
  private homeFieldRev = -1;
  private homeFieldCache: IslandTerrainField | null = null;
  private activeDream: DreamSnapshot | null = null;
  private dreamGridCache: TileGrid | null = null;
  private dreamFieldCache: IslandTerrainField | null = null;
  private dreamTerraformingCache: TerraformingState | null = null;
  private dreamReturnPos: { scene: SceneId; x: number; y: number; z: number; yaw: number } | null = null;

  // Live temporary exploration island state (Home Island state in `this.state` stays untouched!)
  private activeWorld: GeneratedIslandWorld | null = null;
  private expTrees: TreeNode[] = [];
  private expRocks: RockNode[] = [];
  private expDigSpots: DigSpot[] = [];
  private expCritters: SpawnedCritter[] = [];
  private expVillagers: VillagerRuntime[] = [];
  private expNpcMap = new Map<string, IslandNpcDef>();
  private expChallengeNodes: IslandChallengeNode[] = [];
  private expChest: IslandChestNode | null = null;
  private expChallengeProgress = 0;

  // Obstacle-aware NPC route planner & autonomous daily-routine simulation state (non-serialized live runtime)
  private npcRoutes = new Map<string, Waypoint[]>();
  private npcReplanCooldown = new Map<string, number>();
  private npcVelocities = new Map<string, { vx: number; vz: number }>();
  private npcProgress = new Map<string, { anchorX: number; anchorZ: number; stallTime: number; deflectTime: number; replanCount: number }>();
  private npcGoals = new Map<string, VillagerRoutineGoal>();
  private npcNeeds = new Map<string, VillagerNeeds>();
  private npcLastActivity = new Map<string, VillagerActivityKind>();
  private npcIdleBadgeClock = new Map<string, number>();
  private critterDetourSide = new Map<string, -1 | 1>();
  private critterTurnRate = new Map<string, number>();
  private playerVelX = 0;
  private playerVelZ = 0;

  // Tactile puzzle runtimes
  private melodyOrder: number[] = [];
  private melodyProgress = 0;
  private melodyDemoPlaying = false;
  private melodyDemoStep = 0;
  private melodyDemoTimer = 0;
  private melodyAutoDemoDone = false;
  private boulderPushHold = 0;
  private boulderPushTargetId: string | null = null;
  private boulderBlockedToastCd = 0;
  private boulderPuzzleLocked = false;
  private starComboCount = 0;
  private starComboTimer = 0;
  private radarProximity = 0;
  private radarBeepTimer = 0;
  private radarNearest = { x: 0, z: 0 };

  constructor(initialState?: GameState, now = Date.now(), seed?: number) {
    if (seed !== undefined && Number.isFinite(seed)) {
      this.rng = (Math.floor(seed) >>> 0) || 1;
    }
    this.state = initialState ?? createInitialGameState(now);
    this.worldClock = new WorldClock(this.state.clock, now);
    const savedIsland = this.state.currentIslandId || 'home';
    rolloverDayIfNeeded(this.state, now);
    this.worldClock.syncBaseline(this.state.clock, now);
    if (savedIsland !== 'home') {
      this.activateExplorationIsland(savedIsland, true, now, Boolean(this.state.currentIslandIsMystery));
    } else {
      this.state.currentIslandId = 'home';
      this.state.currentIslandIsMystery = false;
      this.ensurePlayerOnSafeDryLand();
      this.refreshCritterSpawns(now);
    }
  }

  private rnd = () => ((this.rng = (this.rng * 1664525 + 1013904223) >>> 0) / 4294967296);
  private pick = <T>(a: readonly T[]) => a[Math.floor(this.rnd() * a.length)];
  private toast(message: string, tone: 'info' | 'success' | 'warn' = 'info', sfx?: SfxName) {
    if (sfx) this.events.push({ type: 'sfx', name: sfx });
    this.events.push({ type: 'toast', message, tone });
  }
  private burst(kind: 'stars' | 'hearts' | 'dust' | 'confetti', x: number, y: number, z: number, color?: string) {
    this.events.push({ type: 'burst', kind, x, y, z, color });
  }
  private award(
    id: string,
    qty: number,
    task: DailyTaskKind,
    msg: string,
    sfx: SfxName,
    wig = 0,
    origin?: { x: number; y: number; z: number },
    harvestBells = 0
  ) {
    const p = this.state.player;
    const ox = origin?.x ?? p.x;
    const oy = origin?.y ?? p.y + 0.9;
    const oz = origin?.z ?? p.z;
    addItemToInventory(this.state, id, qty);
    if (this.state.collection && (id in CRITTERS_BY_ID || id in ART_PIECES_BY_ID)) {
      markCollectionDiscovered(this.state.collection, id);
    }
    this.events.push({ type: 'item_gained', itemId: id, qty, x: ox, y: oy, z: oz });
    if (harvestBells > 0) {
      this.state.bells += harvestBells;
      this.events.push({ type: 'bells_gained', amount: harvestBells, x: ox, y: oy, z: oz });
    }
    progressDailyTask(this.state, task, qty, this.events);
    if (wig) {
      this.state.player.animState = 'happy_wiggle';
      this.state.player.animTimer = wig;
      this.burst('stars', p.x, p.y + 1.1, p.z);
    }
    this.toast(msg, 'success', sfx);
    this.dirty = true;
  }

  public isHomeIsland = () => !this.activeWorld || this.state.currentIslandId === 'home';
  public isDreaming = () => this.activeDream !== null;
  public getActiveDream = () => this.activeDream;
  public getActiveTerraforming(): TerraformingState {
    if (this.activeDream && this.dreamTerraformingCache) return this.dreamTerraformingCache;
    return this.state.terraforming;
  }
  public getActivePlacedFurniture(): readonly PlacedFurniture[] {
    if (this.activeDream) return this.activeDream.placedFurniture;
    return this.state.placedFurniture;
  }
  public getActiveFlowers(): readonly PlantedFlower[] {
    if (this.activeDream) return this.activeDream.flowers;
    return this.state.flowers;
  }
  public getActiveAutotiledPaths() {
    if (!this.isHomeIsland()) return [];
    const tf = this.getActiveTerraforming();
    return computeAutotiledPaths(tf, this.getActiveGrid('island'));
  }

  private getHomeDynamicGrid(): TileGrid {
    const rev = this.state.terraforming?.revision ?? 0;
    if (this.homeGridRev !== rev) {
      this.homeGridCache = buildHomeGridWithOverrides(this.state.terraforming);
      this.homeGridRev = rev;
    }
    return this.homeGridCache;
  }

  private getHomeDynamicTerrainField(): IslandTerrainField {
    const rev = this.state.terraforming?.revision ?? 0;
    const overrides = this.state.terraforming?.overrides ?? {};
    const hasSculpt = Object.values(overrides).some((ov) => ov.elevation !== undefined || ov.terrainType !== undefined);
    if (!hasSculpt) {
      return getHomeTerrainField();
    }
    if (this.homeFieldRev !== rev || !this.homeFieldCache) {
      const sculptedTiles = new Set<string>();
      for (const [k, ov] of Object.entries(overrides)) {
        if (ov.elevation !== undefined || ov.terrainType !== undefined) sculptedTiles.add(k);
      }
      this.homeFieldCache = buildIslandTerrainField({
        grid: this.getHomeDynamicGrid(),
        seed: HOME_ISLAND_SPEC.seed,
        isHome: true,
        pierX: HOME_PIER.pierX,
        pierZ: HOME_PIER.pierZ,
        seaplaneX: HOME_PIER.seaplaneX,
        seaplaneZ: HOME_PIER.seaplaneZ,
        bridges: HOME_BRIDGES,
        ramps: HOME_RAMPS,
        waterfalls: HOME_WATERFALLS,
        sculptedTiles
      });
      this.homeFieldRev = rev;
    }
    return this.homeFieldCache;
  }

  public getActiveTerrainField(): IslandTerrainField {
    if (this.activeDream && this.dreamFieldCache) return this.dreamFieldCache;
    return this.activeWorld ? this.activeWorld.terrainField : this.getHomeDynamicTerrainField();
  }

  public getActiveGrid(scene: SceneId = this.state.player.scene): TileGrid {
    if (isIndoorScene(scene)) return getGridForScene(scene);
    if (this.activeDream && this.dreamGridCache) return this.dreamGridCache;
    return this.activeWorld ? this.activeWorld.grid : this.getHomeDynamicGrid();
  }

  public getElevationAtCurrent(worldX: number, worldZ: number, scene: SceneId = this.state.player.scene): number {
    const walkableFurnitureLift = (): number => {
      if (!this.isHomeIsland()) return 0;
      let lift = 0;
      const furns = this.getActivePlacedFurniture();
      for (let i = 0; i < furns.length; i++) {
        const f = furns[i];
        if (f.scene !== scene) continue;
        const def = FURNITURE_BY_ID[f.furnitureId];
        if (!def?.walkable) continue;
        const fp = getRotatedFootprint(f.furnitureId, f.rotation);
        if (worldX >= f.x + 0.04 && worldX <= f.x + fp.width - 0.04 && worldZ >= f.z + 0.04 && worldZ <= f.z + fp.depth - 0.04) {
          const furnLift = f.furnitureId === 'picnic_blanket' ? 0.048 : 0.036;
          if (furnLift > lift) lift = furnLift;
        }
      }
      return lift;
    };

    if (isIndoorScene(scene)) return walkableFurnitureLift();

    const field = this.getActiveTerrainField();
    const terrainY = field.sampleHeight(worldX, worldZ);

    // 1. Seaplane Wooden Pier Deck (Home + ALL Exploration Islands) with smooth beach-to-plank entry step!
    const pierX = this.activeWorld ? this.activeWorld.pierX : HOME_PIER.pierX;
    const pierZ = this.activeWorld ? this.activeWorld.pierZ : HOME_PIER.pierZ;
    if (worldX >= pierX - 0.88 && worldX <= pierX + 0.74 && worldZ >= pierZ - 1.92 && worldZ <= pierZ + 1.32) {
      if (worldZ >= pierZ - 1.48) return PIER_DECK_WORLD_Y;
      const t = smoothstep01(pierZ - 1.92, pierZ - 1.48, worldZ);
      return terrainY + (PIER_DECK_WORLD_Y - terrainY) * t;
    }

    // 2. Timber Cliff Ramps — exact 7-tread stair profile matching cliff_ramp.glb + smooth bottom lip & flush top landing!
    const ramps = this.activeWorld ? this.activeWorld.ramps : HOME_RAMPS;
    for (const r of ramps) {
      if (worldX >= r.x && worldX <= r.x + 2) {
        if (worldZ >= r.z && worldZ <= r.z + 2) {
          return sampleCliffRampSurfaceY(worldZ - (r.z + 1));
        }
        // Smooth 22cm bottom-step transition from grass onto step #1 (0.10m)
        if (worldZ > r.z + 2 && worldZ <= r.z + 2.22) {
          const t = smoothstep01(r.z + 2.22, r.z + 2.0, worldZ);
          return terrainY + (0.100 - terrainY) * t;
        }
        // Seamless flush top landing lip meeting cliff_ramp.glb's 1.402m top step
        if (worldZ >= r.z - 0.90 && worldZ < r.z) {
          return Math.max(terrainY, CLIFF_ELEVATION);
        }
      }
    }

    // 3. Arched Wooden Bridges (supports both EW & NS orientations with smooth 28cm shore entry!)
    const bridges = this.activeWorld ? this.activeWorld.bridges : HOME_BRIDGES;
    for (const b of bridges) {
      const along = b.orientation === 'ns' ? worldZ - b.z : worldX - b.x;
      const across = b.orientation === 'ns' ? worldX - b.x : worldZ - b.z;
      if (Math.abs(along) <= 2.28 && Math.abs(across) <= 0.78) {
        return sampleWoodenBridgeSurfaceY(along, terrainY);
      }
    }

    // 4. Home Island Kyoto Zen Garden combed sand bed (gentle 1.6cm plush cushion below 1.490m nominal sand!)
    if (this.isHomeIsland()) {
      const pad = 0.14;
      if (
        worldX >= HOME_ZEN_GARDEN.minX - pad &&
        worldX <= HOME_ZEN_GARDEN.maxX + pad &&
        worldZ >= HOME_ZEN_GARDEN.minZ - pad &&
        worldZ <= HOME_ZEN_GARDEN.maxZ + pad
      ) {
        const mx =
          smoothstep01(HOME_ZEN_GARDEN.minX - pad, HOME_ZEN_GARDEN.minX + 0.08, worldX) *
          (1 - smoothstep01(HOME_ZEN_GARDEN.maxX - 0.08, HOME_ZEN_GARDEN.maxX + pad, worldX));
        const mz =
          smoothstep01(HOME_ZEN_GARDEN.minZ - pad, HOME_ZEN_GARDEN.minZ + 0.08, worldZ) *
          (1 - smoothstep01(HOME_ZEN_GARDEN.maxZ - 0.08, HOME_ZEN_GARDEN.maxZ + pad, worldZ));
        const sandY = HOME_ZEN_GARDEN.elevation + 0.074;
        return terrainY + (sandY - terrainY) * (mx * mz);
      }
    }

    return terrainY + walkableFurnitureLift();
  }

  /**
   * Ensures Pip NEVER spawns or reloads trapped in ocean/river water, out of bounds, or floating off a cliff!
   * Preserves Pip's exact saved (x, z, yaw) whenever it's already safe dry ground.
   */
  public ensurePlayerOnSafeDryLand(): boolean {
    const p = this.state.player;
    if (isIndoorScene(p.scene)) {
      const g = getGridForScene(p.scene);
      const inBounds = p.x >= 0.4 && p.x <= g.width - 0.4 && p.z >= 0.4 && p.z <= g.depth - 0.4;
      if (inBounds && this.canWalkStatic(p.scene, p.x, p.z, 0)) {
        p.y = this.getElevationAtCurrent(p.x, p.z, p.scene);
        return false;
      }
      if (inBounds) {
        for (let r = 0.4; r <= 4.0; r += 0.4) {
          for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * Math.PI * 2;
            const cx = p.x + Math.cos(ang) * r;
            const cz = p.z + Math.sin(ang) * r;
            if (cx >= 0.4 && cx <= g.width - 0.4 && cz >= 0.4 && cz <= g.depth - 0.4 && this.canWalkStatic(p.scene, cx, cz, 0)) {
              p.x = cx; p.z = cz; p.y = this.getElevationAtCurrent(cx, cz, p.scene);
              return true;
            }
          }
        }
      }
      const sp =
        p.scene === 'tent' ? INTERIOR_STATIONS.tent.spawn
          : p.scene === 'shop' ? INTERIOR_STATIONS.shop.spawn
            : p.scene === 'museum' ? INTERIOR_STATIONS.museum.spawn
              : INTERIOR_STATIONS.house.spawn;
      p.x = sp.x; p.z = sp.z; p.y = 0;
      return true;
    }

    const field = this.getActiveTerrainField();
    const g = this.getActiveGrid('island');
    const pierX = this.activeWorld ? this.activeWorld.pierX : HOME_PIER.pierX;
    const pierZ = this.activeWorld ? this.activeWorld.pierZ : HOME_PIER.pierZ;
    const isSpotSafe = (x: number, z: number): boolean => {
      if (isOnPierDeck(x, z, pierX, pierZ)) return true;
      if (x < 1.2 || x > g.width - 1.2 || z < 1.2 || z > g.depth - 1.2) return false;
      const tile = getTile(g, Math.floor(x), Math.floor(z));
      if (!tile?.walkable) return false;
      if (tile.kind === 'bridge' || tile.kind === 'ramp') return true;
      if (field.sampleWaterHabitat(x, z) !== null) return false;
      const h = field.sampleHeight(x, z);
      if (h < -0.05) return false;
      return this.canWalkTo('island', x, z, h);
    };

    if (isSpotSafe(p.x, p.z)) {
      p.y = this.getElevationAtCurrent(p.x, p.z, 'island');
      return false;
    }

    // Spiral outward from the saved coordinate to find the nearest valid dry walkable land
    for (let r = 0.5; r <= 10; r += 0.5) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const cx = p.x + Math.cos(ang) * r;
        const cz = p.z + Math.sin(ang) * r;
        if (isSpotSafe(cx, cz)) {
          p.x = cx;
          p.z = cz;
          p.y = this.getElevationAtCurrent(cx, cz, 'island');
          return true;
        }
      }
    }

    // Guaranteed dry fallback spawn (Home front yard or Exploration landing pier)
    const fx = this.activeWorld ? this.activeWorld.spawnX : 9.5;
    const fz = this.activeWorld ? this.activeWorld.spawnZ : 16.5;
    p.x = fx;
    p.z = fz;
    p.y = this.getElevationAtCurrent(fx, fz, 'island');
    return true;
  }

  public getWorldView(): ActiveWorldView {
    if (this.activeWorld) {
      return {
        spec: this.activeWorld.spec,
        grid: this.activeWorld.grid,
        terrainField: this.activeWorld.terrainField,
        isHome: false,
        pierX: this.activeWorld.pierX,
        pierZ: this.activeWorld.pierZ,
        seaplaneX: this.activeWorld.seaplaneX,
        seaplaneZ: this.activeWorld.seaplaneZ,
        bridges: this.activeWorld.bridges,
        ramps: this.activeWorld.ramps,
        waterfalls: this.activeWorld.waterfalls,
        landmark: this.activeWorld.landmark,
        chest: this.expChest,
        challengeNodes: this.expChallengeNodes,
        targetedChallengeNodeId: this.getTargetedChallengeNode()?.id ?? null,
        puzzleMeta: this.activeWorld.puzzleMeta,
        challengeProgress: this.expChallengeProgress,
        challengeTarget: this.activeWorld.spec.challengeTarget,
        trees: this.expTrees,
        rocks: this.expRocks,
        digSpots: this.expDigSpots,
        critters: this.expCritters,
        villagers: this.expVillagers,
        npcDefs: this.expNpcMap
      };
    }
    return {
      spec: this.activeDream
        ? { ...HOME_ISLAND_SPEC, name: this.activeDream.islandTitle, icon: '☁️' }
        : HOME_ISLAND_SPEC,
      grid: this.getActiveGrid('island'),
      terrainField: this.getActiveTerrainField(),
      isHome: true,
      pierX: HOME_PIER.pierX,
      pierZ: HOME_PIER.pierZ,
      seaplaneX: HOME_PIER.seaplaneX,
      seaplaneZ: HOME_PIER.seaplaneZ,
      bridges: HOME_BRIDGES,
      ramps: HOME_RAMPS,
      waterfalls: HOME_WATERFALLS,
      landmark: null,
      chest: null,
      challengeNodes: [],
      targetedChallengeNodeId: null,
      puzzleMeta: null,
      challengeProgress: 0,
      challengeTarget: 0,
      trees: this.state.trees,
      rocks: this.state.rocks,
      digSpots: this.activeDream ? [] : this.state.digSpots,
      critters: this.activeDream ? [] : this.state.spawnedCritters,
      villagers: this.activeDream ? [] : this.state.villagers,
      npcDefs: new Map()
    };
  }

  public getRadarState(): RadarState {
    if (!this.activeWorld || this.activeWorld.spec.challengeKind !== 'dig_relics' || this.expChest?.unlocked) {
      return { active: false, proximity: 0, nearestX: 0, nearestZ: 0, label: '' };
    }
    const p = this.radarProximity;
    const label = p >= 0.85 ? '🐾 Dig Here!' : p >= 0.58 ? '🔥 Hot!' : p >= 0.25 ? '✨ Warm' : '❄️ Sniffing...';
    return { active: true, proximity: p, nearestX: this.radarNearest.x, nearestZ: this.radarNearest.z, label };
  }

  public getMelodyOrder(): readonly number[] {
    return this.melodyOrder;
  }

  private clearTransientWorldModes() {
    this.swimming = false;
    this.swimStrokeTimer = 0;
    this.swimDiveTimer = 0;
    this.zenRakeActive = false;
    this.zenExitHoldTimer = 0;
    this.indoorArrangeMode = false;
    this.selectedArrangeUid = null;
  }

  private clearActiveDreamCache() {
    this.activeDream = null;
    this.dreamGridCache = null;
    this.dreamFieldCache = null;
    this.dreamTerraformingCache = null;
    this.dreamReturnPos = null;
  }

  private activateExplorationIsland(
    idOrCode: string,
    preservePlayerPos: boolean,
    now = Date.now(),
    isMysteryExpedition = false
  ): IslandSpec {
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    const spec = resolveIslandSpec(idOrCode);
    const recruitedBreedIds: BreedId[] = [
      this.state.player.breedId,
      ...this.state.recruitedVillagers.map((r) => r.breedId)
    ];
    const excludedNames: string[] = [
      this.state.player.name,
      ...NPC_VILLAGERS.map((v) => v.name),
      ...this.state.recruitedVillagers.map((r) => r.name)
    ];
    const gen = generateExplorationIsland(spec, {
      isMysteryExpedition,
      hasOpenHousingPlot: this.hasOpenHousingPlot(),
      recruitedBreedIds,
      excludedNames
    });
    this.activeWorld = gen;
    this.state.currentIslandId = spec.id;
    this.state.currentIslandIsMystery = Boolean(isMysteryExpedition);
    if (!this.state.visitedIslands.includes(spec.id)) {
      this.state.visitedIslands.push(spec.id);
    }

    this.expTrees = gen.trees;
    this.expRocks = gen.rocks;
    this.expDigSpots = gen.digSpots;
    this.expCritters = [];
    this.expChallengeNodes = gen.challengeNodes;

    this.melodyOrder = [...gen.puzzleMeta.melodyOrder];
    this.melodyProgress = 0;
    this.melodyDemoPlaying = false;
    this.melodyDemoStep = 0;
    this.melodyDemoTimer = 0;
    this.melodyAutoDemoDone = false;
    this.boulderPushHold = 0;
    this.boulderPushTargetId = null;
    this.boulderBlockedToastCd = 0;
    this.boulderPuzzleLocked = false;
    this.starComboCount = 0;
    this.starComboTimer = 0;
    this.radarProximity = 0;
    this.radarBeepTimer = 0;

    const alreadyDone = this.state.completedIslands.includes(spec.id);
    if (alreadyDone) {
      this.expChallengeProgress = spec.challengeTarget;
      if (spec.challengeKind === 'boulder_plates') {
        const plates = this.expChallengeNodes.filter((n) => n.kind === 'paw_plate');
        const boulders = this.expChallengeNodes.filter((n) => n.kind === 'paw_boulder');
        plates.forEach((pl, idx) => {
          pl.activated = true;
          const b = boulders[idx];
          if (b) {
            b.x = pl.x;
            b.z = pl.z;
            b.activated = true;
          }
        });
        this.boulderPuzzleLocked = true;
      } else {
        this.expChallengeNodes.forEach((n) => { n.activated = true; });
      }
    } else if (spec.challengeKind === 'linked_lanterns') {
      this.expChallengeProgress = this.expChallengeNodes.filter((n) => n.kind === 'challenge_lantern' && n.activated).length;
    } else {
      this.expChallengeProgress = 0;
    }
    this.expChest = {
      ...gen.chest,
      unlocked: alreadyDone || spec.challengeTarget <= 0,
      opened: alreadyDone
    };

    this.clearNpcLifeRuntime();
    this.expNpcMap = new Map(gen.npcs.map((n) => [n.id, n]));
    this.expVillagers = gen.npcs.map((n, idx) => {
      const x = n.homeX + 0.5, z = n.homeZ + 0.5;
      const y = gen.terrainField.sampleHeight(x, z);
      return { id: n.id, x, y, z, yaw: 0, targetX: x, targetZ: z, pauseTimer: 0.45 + idx * 0.4, animState: 'idle', animTimer: 0, talkCount: 0 };
    });

    if (preservePlayerPos) {
      this.state.player.scene = 'island';
      this.ensurePlayerOnSafeDryLand();
    } else {
      Object.assign(this.state.player, {
        scene: 'island' as SceneId,
        x: gen.spawnX,
        z: gen.spawnZ,
        y: this.getElevationAtCurrent(gen.spawnX, gen.spawnZ, 'island'),
        yaw: Math.PI,
        animState: 'happy_wiggle' as const,
        animTimer: 0.6
      });
    }
    this.clearOverlappingVillagersFromPlayer();
    this.refreshCritterSpawns(now);
    return spec;
  }

  public flyToIsland(idOrCode: string, now = Date.now()): IslandSpec {
    const spec = resolveIslandSpec(idOrCode);
    this.cancelFishing();
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    if (spec.isHome) {
      this.flyHome();
      return HOME_ISLAND_SPEC;
    }
    const activated = this.activateExplorationIsland(idOrCode, false, now);
    this.toast(`✈️ ${activated.icon} ${activated.name}`, 'success', 'door');
    this.dirty = true;
    return activated;
  }

  public flyToMysteryIsland(now = Date.now(), useMileTicket = false): IslandSpec {
    if (useMileTicket) {
      if (!removeItemFromInventory(this.state, 'mile_ticket', 1)) {
        this.toast('Need a Smush Air Mile Ticket (redeem at Pug Stop Kiosk)!', 'warn');
        return this.getWorldView().spec;
      }
    }
    this.cancelFishing();
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    const code = generateRandomFlightCode((now >>> 0) + this.mysteryNonce++ * 7919);
    const activated = this.activateExplorationIsland(code, false, now, true);
    const tplLabel: Record<string, string> = {
      standard: 'Scenic Cove',
      rare_resource: '💎 Rare Ore & Fossil Isle',
      high_value_critter: '🦋 Rare Critter Sanctuary',
      hybrid_flower: '🌹 Wild Blossom Isle'
    };
    const tpl = this.activeWorld?.templateKind ?? 'standard';
    const hasCamper = this.activeWorld?.npcs.some((n) => n.recruitable);
    this.toast(
      `✈️ ${activated.icon} ${activated.name} (${tplLabel[tpl]})${hasCamper ? ' • Recruitable pup spotted!' : ''}`,
      'success',
      'door'
    );
    this.dirty = true;
    return activated;
  }

  public flyHome() {
    this.cancelFishing();
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    this.activeWorld = null;
    this.clearNpcLifeRuntime();
    this.melodyDemoPlaying = false;
    this.radarProximity = 0;
    this.state.currentIslandId = 'home';
    this.state.currentIslandIsMystery = false;
    Object.assign(this.state.player, {
      scene: 'island' as SceneId,
      x: HOME_PIER.dockX,
      z: HOME_PIER.dockZ,
      y: this.getElevationAtCurrent(HOME_PIER.dockX, HOME_PIER.dockZ, 'island'),
      yaw: Math.PI,
      animState: 'happy_wiggle' as const,
      animTimer: 0.5
    });
    this.clearOverlappingVillagersFromPlayer();
    this.toast('🏝️ Smush Island', 'info', 'door');
    this.dirty = true;
  }

  /**
   * Single deterministic facing-aware + proximity target resolver for all Exploration Island puzzle nodes.
   * Shared identically by `interact()`, `getContextPrompt()`, and `WorldRenderer` so the visually highlighted
   * bell / lantern / conductor / boulder / reset stone is ALWAYS the exact one that triggers!
   */
  public getTargetedChallengeNode(): IslandChallengeNode | null {
    const p = this.state.player;
    if (p.scene !== 'island' || !this.activeWorld) return null;

    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const aimX = p.x + fx * 0.48;
    const aimZ = p.z + fz * 0.48;

    let bestNode: IslandChallengeNode | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.expChallengeNodes.length; i++) {
      const n = this.expChallengeNodes[i];
      if (n.kind === 'paw_plate') continue;
      if (n.kind === 'star_shard' && n.activated) continue;
      if (n.kind === 'paw_boulder' && (this.boulderPuzzleLocked || this.isBoulderSeated(n))) continue;
      if (Math.abs(n.elevation - p.y) > 0.75) continue;

      const maxR =
        n.kind === 'melody_bell' ? 1.65
          : n.kind === 'melody_conductor' ? 1.75
            : n.kind === 'challenge_lantern' ? 1.75
              : n.kind === 'paw_boulder' ? 1.70
                : n.kind === 'puzzle_reset' ? 1.65
                  : 1.80;

      const nx = n.x + 0.5;
      const nz = n.z + 0.5;
      const dx = nx - p.x;
      const dz = nz - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxR) continue;

      const align = dist < 0.25 ? 1.0 : (dx * fx + dz * fz) / dist;
      // Never accidentally trigger a far-away node behind Pip's back!
      if (dist > 1.05 && align < -0.30) continue;

      const aimDist = Math.hypot(nx - aimX, nz - aimZ);
      // Standing directly on top of a node (dist <= 0.55) always wins; otherwise favor both proximity and facing!
      const facingPenalty = dist <= 0.55 ? 0 : (1 - align) * 0.42;
      const score = dist * 0.55 + aimDist * 0.45 + facingPenalty;

      if (score < bestScore) {
        bestScore = score;
        bestNode = n;
      }
    }

    return bestNode;
  }

  /**
   * Single deterministic nearby-dig-spot finder shared identically by `getContextPrompt()`,
   * `useActiveTool('shovel')`, and `interact()` so standing on top of or facing any visible star
   * dig spot ALWAYS succeeds whenever the HUD shows `Dig` / `Dig Here!`.
   */
  private findNearbyDigSpot(): DigSpot | null {
    const p = this.state.player;
    if (p.scene !== 'island') return null;
    const spots = this.isHomeIsland() ? this.state.digSpots : this.expDigSpots;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const aimX = p.x + fx * 1.05, aimZ = p.z + fz * 1.05;
    const front = this.getFrontTile();

    let best: DigSpot | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < spots.length; i++) {
      const d = spots[i];
      if (d.dug) continue;
      const sx = d.x + 0.5, sz = d.z + 0.5;
      const elev = this.getElevationAtCurrent(sx, sz, 'island');
      if (Math.abs(elev - p.y) > 0.75) continue;
      const dAim = Math.hypot(sx - aimX, sz - aimZ);
      const dBody = Math.hypot(sx - p.x, sz - p.z);
      const isFront = d.x === front.x && d.z === front.z;
      if (!isFront && dAim > 1.25 && dBody > 1.08) continue;
      const score = Math.min(dBody, dAim) + dAim * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  /** Context-sensitive micro-prompt for HUD so players always know the active 1-tap action. */
  public getContextPrompt(now = Date.now()): ContextPrompt | null {
    const p = this.state.player;
    const sc = p.scene;

    if (this.swimming && sc === 'island') {
      return { icon: '🏊', label: this.swimDiveTimer > 0 ? 'Diving...' : 'Stroke', action: 'use_tool' };
    }
    if (sc === 'island' && this.state.fishing.phase !== 'idle') {
      return {
        icon: '🎣',
        label: this.state.fishing.phase === 'biting' ? 'REEL!' : 'Pull In',
        action: 'use_tool'
      };
    }

    if (isIndoorScene(sc)) {
      if (getExitTilesForScene(sc).some((t) => near(t.x + 0.5, t.z + 0.5, p.x, p.z, 1.45))) {
        return { icon: '🌳', label: 'Exit', action: 'interact' };
      }
      if (sc === 'tent' || sc === 'house') {
        const ft = this.getFrontTile();
        const frontFurn = findFurnitureAtTile(this.state.placedFurniture, sc, ft.x, ft.z);
        if (frontFurn) {
          const fDef = FURNITURE_BY_ID[frontFurn.furnitureId];
          if (fDef?.isWorkbench) return { icon: '🛠️', label: 'Craft', action: 'interact' };
          if (fDef?.isStereo) return { icon: '📻', label: 'Stereo', action: 'interact' };
          if (fDef?.supportsCustomPattern) return { icon: '🎨', label: 'Next Pattern', action: 'interact' };
        }
      }
      if (sc === 'tent') {
        if (near(INTERIOR_STATIONS.tent.bed.x, INTERIOR_STATIONS.tent.bed.z, p.x, p.z, 1.45)) return { icon: '🛏️', label: 'Nap', action: 'interact' };
        if (near(INTERIOR_STATIONS.tent.loan.x, INTERIOR_STATIONS.tent.loan.z, p.x, p.z, 1.35)) return { icon: '🏡', label: 'Loan', action: 'interact' };
        if (near(INTERIOR_STATIONS.tent.wardrobe.x, INTERIOR_STATIONS.tent.wardrobe.z, p.x, p.z, 1.45)) return { icon: '🪞', label: 'Breed', action: 'interact' };
        return null;
      }
      if (sc === 'house') {
        if (near(INTERIOR_STATIONS.house.bed.x, INTERIOR_STATIONS.house.bed.z, p.x, p.z, 1.55)) return { icon: '🛏️', label: 'Nap', action: 'interact' };
        if (near(INTERIOR_STATIONS.house.loan.x, INTERIOR_STATIONS.house.loan.z, p.x, p.z, 1.35)) return { icon: '🏡', label: 'Expand', action: 'interact' };
        if (near(INTERIOR_STATIONS.house.workbench.x, INTERIOR_STATIONS.house.workbench.z, p.x, p.z, 1.45)) return { icon: '🛠️', label: 'Craft', action: 'interact' };
        if (near(INTERIOR_STATIONS.house.storage.x, INTERIOR_STATIONS.house.storage.z, p.x, p.z, 1.45)) return { icon: '📦', label: 'Storage', action: 'interact' };
        if (near(INTERIOR_STATIONS.house.wardrobe.x, INTERIOR_STATIONS.house.wardrobe.z, p.x, p.z, 1.55)) return { icon: '🪞', label: 'Breed', action: 'interact' };
        return null;
      }
      if (sc === 'shop') {
        if (near(INTERIOR_STATIONS.shop.gacha.x, INTERIOR_STATIONS.shop.gacha.z, p.x, p.z, 1.7)) {
          return { icon: '🎰', label: `Gacha ${GACHA_SPIN_COST}🔔`, action: 'interact' };
        }
        if (near(INTERIOR_STATIONS.shop.counter.x, INTERIOR_STATIONS.shop.counter.z, p.x, p.z, 1.85)) {
          return { icon: '🛍️', label: 'Barnaby', action: 'interact' };
        }
        if (near(INTERIOR_STATIONS.shop.hotBoard.x, INTERIOR_STATIONS.shop.hotBoard.z, p.x, p.z, 1.55)) {
          return { icon: '🔥', label: '2× Hot Item', action: 'interact' };
        }
        for (let i = 0; i < INTERIOR_STATIONS.shop.displays.length; i++) {
          const d = INTERIOR_STATIONS.shop.displays[i];
          if (near(d.x, d.z, p.x, p.z, 1.35)) {
            const fid = this.state.dailyShopStock[i];
            const furn = fid ? FURNITURE_BY_ID[fid] : null;
            if (furn) return { icon: '🪑', label: `Buy ${furn.buyPrice}🔔`, action: 'interact' };
          }
        }
        return null;
      }
      if (sc === 'museum') {
        if (near(INTERIOR_STATIONS.museum.desk.x, INTERIOR_STATIONS.museum.desk.z, p.x, p.z, 1.75)) {
          return { icon: '🦉', label: 'Donate', action: 'interact' };
        }
        if (near(INTERIOR_STATIONS.museum.aquarium.x, INTERIOR_STATIONS.museum.aquarium.z, p.x, p.z, 2.35)) {
          return { icon: '🐟', label: 'Aquarium', action: 'interact' };
        }
        if (near(INTERIOR_STATIONS.museum.terrarium.x, INTERIOR_STATIONS.museum.terrarium.z, p.x, p.z, 2.35)) {
          return { icon: '🦋', label: 'Terrarium', action: 'interact' };
        }
        for (let i = 0; i < INTERIOR_STATIONS.museum.fossils.length; i++) {
          const fp = INTERIOR_STATIONS.museum.fossils[i];
          if (near(fp.x, fp.z, p.x, p.z, 1.2)) {
            return { icon: '🦴', label: 'Fossil', action: 'interact' };
          }
        }
        return null;
      }
      return null;
    }

    const w = this.getWorldView();
    const onPier = isOnPierDeck(p.x, p.z, w.pierX, w.pierZ, 0.25, 0.35);
    const nearPierRamp = near(w.pierX, w.pierZ - 1.2, p.x, p.z, 1.85);
    if (this.activeDream) {
      if (onPier || nearPierRamp) return { icon: '☁️', label: 'Wake Up', action: 'interact' };
      return null;
    }
    if (onPier) {
      return { icon: '✈️', label: 'Fly', action: 'interact' };
    }
    if (w.isHome) {
      const bottle = this.state.dailyBottle;
      if (bottle && !bottle.picked && near(bottle.x + 0.5, bottle.z + 0.5, p.x, p.z, 1.6)) {
        return { icon: '🍾', label: 'Bottle DIY', action: 'interact' };
      }
    }
    if (nearPierRamp) {
      return { icon: '✈️', label: 'Fly', action: 'interact' };
    }
    if (w.chest && near(w.chest.x + 0.5, w.chest.z + 0.5, p.x, p.z, 1.85) && !w.chest.opened) {
      return { icon: '🎁', label: w.chest.unlocked ? 'Open' : 'Locked', action: 'interact' };
    }
    // Puzzle nodes — resolved via the exact same facing-aware target selector used by interact() & WorldRenderer!
    const targetNode = this.getTargetedChallengeNode();
    if (targetNode) {
      if (targetNode.kind === 'melody_conductor') return { icon: '🎵', label: this.melodyAutoDemoDone ? 'Replay' : 'Listen', action: 'interact' };
      if (targetNode.kind === 'melody_bell') return { icon: '🔔', label: `Ring #${(targetNode.index ?? 0) + 1}`, action: 'interact' };
      if (targetNode.kind === 'puzzle_reset') return { icon: '🔄', label: 'Reset', action: 'interact' };
      if (targetNode.kind === 'paw_boulder') return { icon: '🐾', label: 'Push', action: 'interact' };
      if (targetNode.kind === 'challenge_lantern') return { icon: '🏮', label: `Toggle #${(targetNode.index ?? 0) + 1}`, action: 'interact' };
      if (targetNode.kind === 'star_shard') return { icon: '⭐', label: 'Take', action: 'interact' };
    }

    const frontNpc = this.findNearbyVillager(w.villagers, true);
    if (frontNpc) {
      return { icon: '💬', label: 'Talk', action: 'interact' };
    }
    if (w.isHome) {
      for (const b of ISLAND_BUILDINGS) {
        if (near(b.doorTile.x + 0.5, b.doorTile.z + 0.5, p.x, p.z, 1.5)) {
          if (b.kind === 'player_home') {
            return { icon: this.state.loan.houseUpgraded ? '🏡' : '⛺', label: 'Enter', action: 'interact' };
          }
          return { icon: b.kind === 'shop' ? '🏪' : '🏛️', label: 'Enter', action: 'interact' };
        }
      }
      // Active Daily Visiting NPC on Home Island!
      const activeVisitor = this.getActiveVisitor(now);
      if (
        activeVisitor &&
        near(activeVisitor.spotX, activeVisitor.spotZ, p.x, p.z, 2.15) &&
        Math.abs(this.getElevationAtCurrent(activeVisitor.spotX, activeVisitor.spotZ, 'island') - p.y) <= 0.75
      ) {
        return { icon: activeVisitor.icon, label: activeVisitor.name, action: 'interact' };
      }
      // Physical Home Island Engagement Stations (Mailbox, Outdoor DIY Workbench, Pug Stop Kiosk!)
      if (near(HOME_STATION_COORDS.mailbox.x, HOME_STATION_COORDS.mailbox.z, p.x, p.z, 1.45)) {
        const unread = this.getUnreadMailCount();
        return { icon: '📬', label: unread > 0 ? `Mail (${unread})` : 'Mailbox', action: 'interact' };
      }
      if (near(HOME_STATION_COORDS.workbench.x, HOME_STATION_COORDS.workbench.z, p.x, p.z, 1.45)) {
        return { icon: '🛠️', label: 'Craft', action: 'interact' };
      }
      if (near(HOME_STATION_COORDS.kiosk.x, HOME_STATION_COORDS.kiosk.z, p.x, p.z, 1.5)) {
        return { icon: '🐾', label: 'Pug Stop', action: 'interact' };
      }
      // Daily Glowing Bell-Spot & Mature Bell-Blossom Trees!
      const glow = this.state.glowingSpot;
      if (glow && near(glow.x + 0.5, glow.z + 0.5, p.x, p.z, 1.55)) {
        if (!glow.dug) return { icon: '✨', label: 'Dig Bells', action: 'interact' };
        if (glow.plantedBells === 0) {
          const plantAmt = Math.min(1000, this.state.bells);
          return { icon: '🌱', label: plantAmt >= 100 ? `Plant ${plantAmt}🔔` : 'Need 100🔔', action: 'interact' };
        }
      }
      const readyBellTree = this.state.bellTrees.find(
        (bt) => !bt.harvested && bt.daysRemaining <= 0 && near(bt.x + 0.5, bt.z + 0.5, p.x, p.z, 1.65)
      );
      if (readyBellTree) {
        return { icon: '💰', label: 'Harvest Bells', action: 'interact' };
      }
      // Placed Interactive Furniture (DIY Workbench, Felt Hi-Fi Stereo, Pattern Easel)
      const frontTile = this.getFrontTile();
      const frontFurn = findFurnitureAtTile(this.state.placedFurniture, 'island', frontTile.x, frontTile.z);
      if (frontFurn) {
        const fDef = FURNITURE_BY_ID[frontFurn.furnitureId];
        if (fDef?.isWorkbench) return { icon: '🛠️', label: 'Craft', action: 'interact' };
        if (fDef?.isStereo) return { icon: '📻', label: 'Stereo', action: 'interact' };
        if (fDef?.supportsCustomPattern) return { icon: '🎨', label: 'Next Pattern', action: 'interact' };
      }
    }
    const zenPromptMargin = this.getZenInteractionMargin();
    if (w.isHome && isPointInZenGarden(p.x, p.z, zenPromptMargin)) {
      if (near(HOME_ZEN_GARDEN.rakeStandPos.x, HOME_ZEN_GARDEN.rakeStandPos.z, p.x, p.z, 1.05)) {
        return this.zenRakeActive
          ? { icon: '✨', label: 'Done', action: 'interact' }
          : { icon: '🪵', label: 'Rake', action: 'interact' };
      }
      if (near(HOME_ZEN_GARDEN.fountainPos.x, HOME_ZEN_GARDEN.fountainPos.z, p.x, p.z, 1.05)) {
        return { icon: '🎋', label: 'Chime', action: 'interact' };
      }
      if (findNearbyZenStone(p.x, p.z, 0.92)) {
        return { icon: '🪨', label: 'Ripple', action: 'interact' };
      }
      return this.zenRakeActive
        ? { icon: '✨', label: 'Done', action: 'interact' }
        : { icon: '🪵', label: 'Rake', action: 'interact' };
    }
    if (w.isHome && this.state.terraforming.activeTool !== 'none') {
      const labels: Record<Exclude<TerraformToolMode, 'none'>, { icon: string; label: string }> = {
        cliff_up: { icon: '⛰️', label: 'Raise Cliff' },
        cliff_down: { icon: '⛏️', label: 'Lower Cliff' },
        water_carve: { icon: '💧', label: 'Carve Water' },
        water_fill: { icon: '🌱', label: 'Fill Water' },
        path_paint: { icon: '🧱', label: 'Paint Path' },
        path_erase: { icon: '🧹', label: 'Erase Path' }
      };
      const tSpec = labels[this.state.terraforming.activeTool];
      return { icon: tSpec.icon, label: tSpec.label, action: 'use_tool' };
    }
    const aimX = p.x + Math.sin(p.yaw) * 1.05;
    const aimZ = p.z + Math.cos(p.yaw) * 1.05;
    // Active equipped tool target in front of Pip takes priority over a villager standing behind Pip!
    if (w.isHome && p.equippedTool === 'watering_can') {
      const ft = this.getFrontTile();
      const fl = this.state.flowers.find((f) => (f.x === ft.x && f.z === ft.z) || near(f.x + 0.5, f.z + 0.5, aimX, aimZ, 1.05));
      if (fl) return { icon: '🚿', label: fl.watered ? 'Watered ✓' : 'Water', action: 'use_tool' };
    }
    if (p.equippedTool === 'shovel' && this.findNearbyDigSpot()) {
      return { icon: '⛏️', label: 'Dig', action: 'use_tool' };
    }
    if (p.equippedTool === 'critter_net' && w.critters.some((c) => c.category === 'land_air' && near(c.x, c.z, aimX, aimZ, 1.55) && Math.abs(this.getElevationAtCurrent(c.x, c.z, 'island') - p.y) <= 0.75)) {
      return { icon: '🦋', label: 'Catch!', action: 'use_tool' };
    }
    if (p.equippedTool === 'fishing_rod') {
      const field = this.getActiveTerrainField();
      for (const d of [1.4, 2.0, 2.6, 3.2, 3.7]) {
        const fx = p.x + Math.sin(p.yaw) * d, fz = p.z + Math.cos(p.yaw) * d;
        if (field.sampleWaterHabitat(fx, fz) && field.sampleWaterClearance(fx, fz) >= 0.18 && Math.abs(field.sampleWaterSurfaceY(fx, fz) - p.y) <= 0.85) {
          return { icon: '🎣', label: 'Cast', action: 'use_tool' };
        }
      }
    }
    if (p.equippedTool === 'axe' && w.trees.some((t) => near(t.x + 0.5, t.z + 0.5, aimX, aimZ, 1.35) && Math.abs(this.getElevationAtCurrent(t.x + 0.5, t.z + 0.5, 'island') - p.y) <= 0.75)) {
      return { icon: '🌳', label: 'Chop', action: 'use_tool' };
    }
    if ((p.equippedTool === 'shovel' || p.equippedTool === 'axe') && w.rocks.some((r) => r.hitsRemaining > 0 && near(r.x + 0.5, r.z + 0.5, aimX, aimZ, 1.35) && Math.abs(this.getElevationAtCurrent(r.x + 0.5, r.z + 0.5, 'island') - p.y) <= 0.75)) {
      return { icon: '🪨', label: 'Mine', action: 'use_tool' };
    }
    if (this.findNearbyVillager(w.villagers, false)) {
      return { icon: '💬', label: 'Talk', action: 'interact' };
    }
    if (this.findNearbyDigSpot()) {
      return { icon: '⛏️', label: 'Dig', action: 'interact' };
    }
    if (w.trees.some((t) => near(t.x + 0.5, t.z + 0.5, aimX, aimZ, 1.35) && Math.abs(this.getElevationAtCurrent(t.x + 0.5, t.z + 0.5, 'island') - p.y) <= 0.75)) {
      return { icon: '🌳', label: 'Shake', action: 'interact' };
    }
    if (!p.equippedTool && this.canEnterOceanAhead()) {
      return { icon: '🏊', label: 'Swim', action: 'interact' };
    }
    return null;
  }

  /**
   * Returns an optional contextual secondary action (`F` / Switch `Y` / Xbox `X`)
   * ONLY when genuinely relevant (diving, Zen sand pattern cycling, picking up placed furniture/flowers, or filling a dug hole).
   */
  public getSecondaryPrompt(): { icon: string; label: string } | null {
    const p = this.state.player;
    if (this.swimming && p.scene === 'island') {
      return { icon: '🤿', label: 'Dive' };
    }
    if (this.activeDream) return null;
    if (this.isHomeIsland()) {
      const front = this.getFrontTile();
      if (findFurnitureAtTile(this.state.placedFurniture, p.scene, front.x, front.z)) {
        return { icon: '✋', label: 'Pick Up' };
      }
      if (p.scene === 'island' && this.findFrontFlower()) {
        return { icon: '🌸', label: 'Pick Flower' };
      }
    }
    if (isIndoorScene(p.scene)) {
      if ((p.scene === 'tent' || p.scene === 'house') && near(INTERIOR_STATIONS[p.scene].bed.x, INTERIOR_STATIONS[p.scene].bed.z, p.x, p.z, 1.6)) {
        return { icon: '☁️', label: 'Nap Dream' };
      }
      return null;
    }
    if (this.isHomeIsland() && isPointInZenGarden(p.x, p.z, this.getZenInteractionMargin())) {
      return { icon: '🪷', label: 'Pattern' };
    }
    const spots = this.isHomeIsland() ? this.state.digSpots : this.expDigSpots;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const aimX = p.x + fx * 0.95, aimZ = p.z + fz * 0.95;
    if (
      spots.some(
        (sp) =>
          sp.dug &&
          !sp.filled &&
          Math.abs(this.getElevationAtCurrent(sp.x + 0.5, sp.z + 0.5, 'island') - p.y) <= 0.75 &&
          (near(sp.x + 0.5, sp.z + 0.5, aimX, aimZ, 1.15) || near(sp.x + 0.5, sp.z + 0.5, p.x, p.z, 0.95))
      )
    ) {
      return { icon: '🐾', label: 'Fill' };
    }
    return null;
  }

  public consumeEvents() { const o = this.events; this.events = []; return o; }
  public consumeDirtyFlag() { const d = this.dirty; this.dirty = false; return d; }
  public setMoveInput(x: number, z: number) { this.move = { x, z }; }
  public setMoveModifiers(mods: { sprint?: boolean; creep?: boolean }) {
    if (mods.sprint !== undefined) this.sprintActive = mods.sprint;
    if (mods.creep !== undefined) this.creepActive = mods.creep;
  }
  public getMoveModifiers() { return { sprint: this.sprintActive, creep: this.creepActive }; }
  public isPlayerSwimming() { return this.swimming && this.state.player.scene === 'island'; }
  public isPlayerDiving() { return this.swimming && this.swimDiveTimer > 0; }
  public isPlayerInZenGarden(margin = 0.25) {
    return this.isHomeIsland() && this.state.player.scene === 'island' && isPointInZenGarden(this.state.player.x, this.state.player.z, margin);
  }
  public isZenRaking() {
    return this.zenRakeActive && !this.swimming && this.isPlayerInZenGarden(1.05);
  }
  public getZenRakeCatchRatio() {
    return this.zenRakeActive ? Math.max(0, Math.min(1, this.zenExitHoldTimer / 0.55)) : 0;
  }
  public getZenFountainPulse() { return this.zenFountainPulse; }

  private cheerNearbyMochi() {
    if (!this.isHomeIsland()) return;
    const mochi = this.state.villagers.find((v) => v.id === 'villager_mochi');
    if (!mochi || !near(mochi.x, mochi.z, HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.centerZ, 8.5)) return;
    mochi.yaw = Math.atan2(this.state.player.x - mochi.x, this.state.player.z - mochi.z);
    mochi.animState = 'happy_wiggle';
    mochi.animTimer = 0.9;
    this.burst('hearts', mochi.x, mochi.y + 1.25, mochi.z);
  }

  public toggleZenRakeMode(): boolean {
    if (this.activeDream) {
      this.zenRakeActive = false;
      this.zenExitHoldTimer = 0;
      return false;
    }
    const allowedMargin = this.zenRakeActive ? 1.05 : 0.55;
    if (!this.isPlayerInZenGarden(allowedMargin)) {
      this.zenRakeActive = false;
      this.zenExitHoldTimer = 0;
      return false;
    }
    this.zenRakeActive = !this.zenRakeActive;
    this.zenExitHoldTimer = 0;
    const p = this.state.player;
    if (this.zenRakeActive) {
      this.cancelFishing();
      p.equippedTool = null;
      p.toolAction = 'none';
      p.toolSwingTimer = 0;
      this.zenLastRakeX = p.x - Math.sin(p.yaw) * 0.78;
      this.zenLastRakeZ = p.z - Math.cos(p.yaw) * 0.78;
      this.zenStrokeAccum = 0;
      this.toast('🪵 Drag along the sand or edges • Push out to return rake', 'info', 'zen_rake');
    } else {
      this.toast('✨ Returned Zen rake to stand', 'info', 'ui_pop');
    }
    return this.zenRakeActive;
  }

  public rakeZenSegmentWorld(x0: number, z0: number, x1: number, z1: number, now = Date.now()): boolean {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') return false;
    if (!isPointInZenGarden(x0, z0, 0.25) && !isPointInZenGarden(x1, z1, 0.25)) return false;
    const a = worldToZenUv(x0, z0);
    const b = worldToZenUv(x1, z1);
    if (!appendZenStroke(this.state.zenGarden, a.u, a.v, b.u, b.v, 0.115)) return false;

    if (this.zenRakeSfxCd <= 0) {
      this.events.push({ type: 'sfx', name: 'zen_rake' });
      this.zenRakeSfxCd = 0.22;
    }
    if (this.zenDustCd <= 0) {
      this.burst('dust', x1, HOME_ZEN_GARDEN.elevation + 0.08, z1, '#f3ebd8');
      this.zenDustCd = 0.18;
    }

    this.zenStrokeAccum++;
    const dayKey = getGameTime(this.state.clock, now).islandDayKey;
    if (this.zenStrokeAccum >= 6 && this.state.zenGarden.bonusDayKey !== dayKey) {
      this.state.zenGarden.bonusDayKey = dayKey;
      this.state.zenGarden.serenitySessions++;
      const bonus = 150;
      this.state.bells += bonus;
      this.events.push({
        type: 'bells_gained',
        amount: bonus,
        x: HOME_ZEN_GARDEN.centerX,
        y: HOME_ZEN_GARDEN.elevation + 0.75,
        z: HOME_ZEN_GARDEN.centerZ
      });
      this.burst('stars', HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.elevation + 0.65, HOME_ZEN_GARDEN.centerZ, '#ffe9a8');
      this.cheerNearbyMochi();
      this.toast(`🪷 Zen Harmony achieved! +${bonus}🔔`, 'success', 'zen_chime');
    }
    this.dirty = true;
    return true;
  }

  public cycleZenGardenPattern(): ZenPatternPreset {
    if (this.activeDream) return this.state.zenGarden.preset;
    const next = nextZenPatternPreset(this.state.zenGarden.preset);
    setZenPattern(this.state.zenGarden, next);
    this.zenStrokeAccum = 0;
    this.burst('dust', HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.elevation + 0.15, HOME_ZEN_GARDEN.centerZ, '#f6eedc');
    this.toast(`🪷 Zen Sand: ${ZEN_PATTERN_LABELS[next]}`, 'info', 'zen_sweep');
    this.cheerNearbyMochi();
    this.dirty = true;
    return next;
  }

  public tapZenStone(stoneId: string): boolean {
    if (this.activeDream) return false;
    const stone = HOME_ZEN_STONES.find((s) => s.id === stoneId);
    if (!stone || !this.isHomeIsland()) return false;
    stampZenRipple(this.state.zenGarden, stone.u, stone.v, 0.27);
    this.state.player.animState = 'interact';
    this.state.player.animTimer = 0.36;
    this.burst('stars', stone.x, HOME_ZEN_GARDEN.elevation + stone.height + 0.18, stone.z, '#f7e5b4');
    this.toast('🪨 Combed concentric Zen ripples!', 'success', 'zen_chime');
    this.cheerNearbyMochi();
    this.dirty = true;
    return true;
  }

  public triggerZenFountain(): boolean {
    if (!this.isHomeIsland()) return false;
    this.zenFountainPulse = 1.0;
    this.state.player.animState = 'happy_wiggle';
    this.state.player.animTimer = 0.55;
    this.burst('dust', HOME_ZEN_GARDEN.fountainPos.x + 0.14, HOME_ZEN_GARDEN.elevation + 0.34, HOME_ZEN_GARDEN.fountainPos.z + 0.12, '#d8f4ff');
    this.toast('🎋 *Tok!* Peaceful bamboo spring', 'info', 'zen_bamboo');
    this.cheerNearbyMochi();
    return true;
  }
  public getPlayerSpeedRatio() { return this.playerSpeedRatio; }
  public getPlayerGroundSpeed() { return this.playerGroundSpeed; }
  public getTimeInfo(now = Date.now()) { return getGameTime(this.state.clock, now); }
  public getFrontTile(d = 1.05) { const p = this.state.player; return { x: Math.floor(p.x + Math.sin(p.yaw) * d), z: Math.floor(p.z + Math.cos(p.yaw) * d) }; }
  public getNpcRoute(villagerId: string): readonly Waypoint[] { return this.npcRoutes.get(villagerId) ?? []; }

  private getCharacterObstacles(sc: SceneId): CharacterObstacle[] {
    const p = this.state.player;
    const out: CharacterObstacle[] = [];
    if (p.scene === sc) {
      out.push({
        id: 'player',
        x: p.x,
        y: p.y,
        z: p.z,
        vx: this.playerVelX,
        vz: this.playerVelZ,
        isPlayer: true
      });
    }
    if (sc === 'island' && !this.activeDream) {
      const isHome = this.isHomeIsland();
      const villagers = isHome ? this.state.villagers : this.expVillagers;
      for (let i = 0; i < villagers.length; i++) {
        const v = villagers[i];
        const vel = this.npcVelocities.get(v.id);
        out.push({
          id: v.id,
          x: v.x,
          y: v.y,
          z: v.z,
          vx: vel?.vx ?? 0,
          vz: vel?.vz ?? 0,
          targetX: v.pauseTimer <= 0 ? v.targetX : undefined,
          targetZ: v.pauseTimer <= 0 ? v.targetZ : undefined
        });
      }
      if (isHome) {
        const visId = this.state.visitors?.activeVisitorId;
        const vis = visId ? VISITORS_BY_ID[visId] : null;
        if (vis) {
          out.push({
            id: vis.id,
            x: vis.spotX,
            y: this.getElevationAtCurrent(vis.spotX, vis.spotZ, 'island'),
            z: vis.spotZ
          });
        }
      }
    } else if (sc === 'shop') {
      out.push({ id: 'shopkeeper_barnaby', x: INTERIOR_STATIONS.shop.barnaby.x, y: 0, z: INTERIOR_STATIONS.shop.barnaby.z });
    } else if (sc === 'museum') {
      out.push({ id: 'curator_rufus', x: INTERIOR_STATIONS.museum.rufus.x, y: 0, z: INTERIOR_STATIONS.museum.rufus.z });
    }
    return out;
  }

  private clearNpcLifeRuntime() {
    this.npcRoutes.clear();
    this.npcReplanCooldown.clear();
    this.npcVelocities.clear();
    this.npcProgress.clear();
    this.npcGoals.clear();
    this.npcNeeds.clear();
    this.npcLastActivity.clear();
    this.npcIdleBadgeClock.clear();
    this.critterDetourSide.clear();
    this.critterTurnRate.clear();
  }

  private unseatVillagerCleanly(v: VillagerRuntime, goal?: VillagerRoutineGoal) {
    if (!v.sitting) return;
    const field = this.getActiveTerrainField();
    const candidates: Array<[number, number]> = [];
    if (goal?.unseatX !== undefined && goal?.unseatZ !== undefined) {
      candidates.push([goal.unseatX, goal.unseatZ]);
    }
    const baseY = field.sampleHeight(v.x, v.z);
    for (const r of [0.85, 1.25, 1.65]) {
      for (let i = 0; i < 8; i++) {
        const a = v.yaw + (i / 8) * Math.PI * 2;
        candidates.push([v.x + Math.sin(a) * r, v.z + Math.cos(a) * r]);
      }
    }
    const obstacles = this.getCharacterObstacles('island');
    for (const [cx, cz] of candidates) {
      if (this.canWalkStatic('island', cx, cz, baseY) && field.sampleWaterHabitat(cx, cz) === null && isClearOfCharacters(cx, cz, baseY, obstacles, MIN_CHARACTER_SEPARATION, v.id)) {
        v.x = cx;
        v.z = cz;
        v.y = this.getElevationAtCurrent(cx, cz, 'island');
        break;
      }
    }
    v.sitting = false;
    v.seatFurnitureUid = null;
  }

  private clearVillagerActivity(v: VillagerRuntime, recordLast = true) {
    const goal = this.npcGoals.get(v.id);
    if (v.sitting) this.unseatVillagerCleanly(v, goal);
    if (recordLast && goal && goal.kind !== 'stroll') {
      this.npcLastActivity.set(v.id, goal.kind);
    }
    this.npcGoals.delete(v.id);
    this.npcRoutes.delete(v.id);
    this.npcProgress.delete(v.id);
    v.activity = undefined;
    v.activityPhase = undefined;
    v.activityLabel = undefined;
    v.activityTimer = 0;
    v.heldTool = null;
    v.toolAction = 'none';
    v.toolSwingTimer = 0;
    v.toolActionDuration = 0.32;
    v.fishingPhase = 'idle';
    v.isCreeping = false;
    v.thoughtEmoji = null;
    v.chatPartnerId = null;
  }

  private getVillagerWanderRadius(v: VillagerRuntime): number {
    if (this.isHomeIsland()) {
      const base = getVillagerDef(v.id);
      if (base) return base.wanderRadius;
      if (this.state.recruitedVillagers.some((rv) => rv.id === v.id)) return 5;
      return 0;
    }
    return this.expNpcMap.has(v.id) ? 3 : 0;
  }

  /** Ensures no wandering villager starts or overlaps on top of Pip after door exits or island arrivals. */
  private clearOverlappingVillagersFromPlayer() {
    const p = this.state.player;
    if (p.scene !== 'island') return;
    const villagers = this.isHomeIsland() ? this.state.villagers : this.expVillagers;
    const field = this.getActiveTerrainField();
    const grid = this.getActiveGrid('island');

    for (const v of villagers) {
      if (Math.abs(v.y - p.y) > CHARACTER_ELEV_BAND) continue;
      if (Math.hypot(v.x - p.x, v.z - p.z) >= MIN_CHARACTER_SEPARATION + 0.08) continue;
      if (this.getVillagerWanderRadius(v) <= 0) continue;

      for (let r = 1.05; r <= 3.5; r += 0.35) {
        let moved = false;
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          const cx = p.x + Math.cos(ang) * r;
          const cz = p.z + Math.sin(ang) * r;
          const tile = getTile(grid, Math.floor(cx), Math.floor(cz));
          const dryOk = tile?.kind === 'bridge' || tile?.kind === 'ramp' || (field.sampleWaterHabitat(cx, cz) === null && field.sampleLandClearance(cx, cz) >= 0.28);
          if (dryOk && this.canWalkTo('island', cx, cz, v.y, v.id)) {
            v.x = cx;
            v.z = cz;
            v.y = this.getElevationAtCurrent(cx, cz, 'island');
            v.targetX = cx;
            v.targetZ = cz;
            v.pauseTimer = Math.max(v.pauseTimer, 0.8);
            this.npcRoutes.delete(v.id);
            moved = true;
            break;
          }
        }
        if (moved) break;
      }
    }
  }

  private canWalkStatic(sc: SceneId, nx: number, nz: number, cy: number): boolean {
    const g = this.getActiveGrid(sc), s = this.state, isHome = this.isHomeIsland();
    const trees = isHome ? s.trees : this.expTrees;
    const rocks = isHome ? s.rocks : this.expRocks;

    // Indoor architectural colliders (built-in beds, wardrobes, loan crate, counters, aquarium, terrarium, pedestals)
    if (sc === 'tent') {
      const b = INTERIOR_STATIONS.tent.bed;
      if (Math.abs(nx - b.x) < 0.72 && Math.abs(nz - b.z) < 0.58) return false;
      const l = INTERIOR_STATIONS.tent.loan;
      if (Math.abs(nx - l.x) < 0.52 && Math.abs(nz - l.z) < 0.42) return false;
      const w = INTERIOR_STATIONS.tent.wardrobe;
      if (Math.abs(nx - w.x) < 0.48 && Math.abs(nz - w.z) < 0.38) return false;
    } else if (sc === 'house') {
      const b = INTERIOR_STATIONS.house.bed;
      if (Math.abs(nx - b.x) < 0.72 && Math.abs(nz - b.z) < 0.58) return false;
      const l = INTERIOR_STATIONS.house.loan;
      if (Math.abs(nx - l.x) < 0.50 && Math.abs(nz - l.z) < 0.40) return false;
      const wb = INTERIOR_STATIONS.house.workbench;
      if (Math.abs(nx - wb.x) < 0.52 && Math.abs(nz - wb.z) < 0.42) return false;
      const st = INTERIOR_STATIONS.house.storage;
      if (Math.abs(nx - st.x) < 0.48 && Math.abs(nz - st.z) < 0.38) return false;
      const w = INTERIOR_STATIONS.house.wardrobe;
      if (Math.abs(nx - w.x) < 0.48 && Math.abs(nz - w.z) < 0.38) return false;
    } else if (sc === 'shop') {
      if (nx >= 3.05 && nx <= 6.95 && nz <= 2.2) return false; // Barnaby's counter
      if (nx >= 8.05 && nz <= 2.4) return false; // Gacha machine base
      const hb = INTERIOR_STATIONS.shop.hotBoard;
      if (Math.abs(nx - hb.x) < 0.44 && Math.abs(nz - hb.z) < 0.34) return false;
      if (INTERIOR_STATIONS.shop.displays.some((d) => Math.hypot(nx - d.x, nz - d.z) < 0.45)) return false;
    } else if (sc === 'museum') {
      if (nx <= 3.15 && nz >= 1.4 && nz <= 7.2) return false; // Left Glass Aquarium
      if (nx >= 10.85 && nz >= 1.4 && nz <= 7.2) return false; // Right Meadow Terrarium
      if (nx >= 5.95 && nx <= 8.05 && nz >= 5.2 && nz <= 6.78) return false; // Rufus + reception desk
      if (INTERIOR_STATIONS.museum.fossils.some((f) => Math.hypot(nx - f.x, nz - f.z) < 0.44)) return false;
    }

    const activeFurn = this.getActivePlacedFurniture();
    // Solid wicker basket collider on walkable picnic blankets (prevents walking straight through the 0.48m basket!)
    if ((sc === 'island' || sc === 'tent' || sc === 'house') && isHome) {
      for (let i = 0; i < activeFurn.length; i++) {
        const f = activeFurn[i];
        if (f.scene !== sc || f.furnitureId !== 'picnic_blanket') continue;
        const fp = getRotatedFootprint(f.furnitureId, f.rotation);
        const cx = f.x + fp.width * 0.5;
        const cz = f.z + fp.depth * 0.5;
        const rad = (f.rotation * Math.PI) / 180;
        const bx = 0.11, bz = -0.25;
        const rx = bx * Math.cos(rad) + bz * Math.sin(rad);
        const rz = -bx * Math.sin(rad) + bz * Math.cos(rad);
        if (Math.hypot(nx - (cx + rx), nz - (cz + rz)) < 0.40) return false;
      }
    }

    const pierX = this.activeWorld ? this.activeWorld.pierX : HOME_PIER.pierX;
    const pierZ = this.activeWorld ? this.activeWorld.pierZ : HOME_PIER.pierZ;
    const onPierCorridor = sc === 'island' && isOnPierDeck(nx, nz, pierX, pierZ);

    for (const [ox, oz] of [[0, 0], [0.28, 0], [-0.28, 0], [0, 0.28], [0, -0.28]]) {
      const px = nx + ox, pz = nz + oz;
      const tx = Math.floor(px), tz = Math.floor(pz);
      const probeOnPier = sc === 'island' && (onPierCorridor || isOnPierDeck(px, pz, pierX, pierZ, 0.04, 0.04));
      if (!probeOnPier && !getTile(g, tx, tz)?.walkable) return false;
      if ((sc === 'island' || sc === 'tent' || sc === 'house') && isHome && isTileBlockedByFurniture(activeFurn, sc, tx, tz)) return false;
      if (sc === 'island') {
        if (isHome && isTileInsideBuilding(tx, tz)) return false;
        if (trees.some((t) => t.x === tx && t.z === tz) || rocks.some((r) => r.x === tx && r.z === tz)) return false;
        if (!isHome && this.expChallengeNodes.some((n) => n.kind === 'paw_boulder' && n.x === tx && n.z === tz)) return false;
      }
    }

    if (sc === 'island') {
      // Home Island outdoor station colliders (Mailbox, Outdoor DIY Workbench, Pug Stop Kiosk)
      if (isHome && !this.activeDream && cy < 0.72) {
        if (Math.hypot(nx - HOME_STATION_COORDS.mailbox.x, nz - HOME_STATION_COORDS.mailbox.z) < 0.34) return false;
        if (Math.hypot(nx - HOME_STATION_COORDS.workbench.x, nz - HOME_STATION_COORDS.workbench.z) < 0.40) return false;
        if (Math.hypot(nx - HOME_STATION_COORDS.kiosk.x, nz - HOME_STATION_COORDS.kiosk.z) < 0.42) return false;
      }
      // Home Island Zen Garden boulders, bamboo fountain, lantern & rake stand colliders (never walk straight through Zen props!)
      if (isHome && cy >= CLIFF_ELEVATION - 0.3) {
        for (let i = 0; i < HOME_ZEN_STONES.length; i++) {
          const st = HOME_ZEN_STONES[i];
          if (Math.hypot(nx - st.x, nz - st.z) < st.radius + 0.08) return false;
        }
        if (Math.hypot(nx - HOME_ZEN_GARDEN.fountainPos.x, nz - HOME_ZEN_GARDEN.fountainPos.z) < 0.30) return false;
        if (Math.hypot(nx - HOME_ZEN_GARDEN.lanternPos.x, nz - HOME_ZEN_GARDEN.lanternPos.z) < 0.28) return false;
        if (Math.hypot(nx - HOME_ZEN_GARDEN.rakeStandPos.x, nz - HOME_ZEN_GARDEN.rakeStandPos.z) < 0.26) return false;
      }

      // Exploration Island landmark solid colliders (prevents sinking +0.47m into mushroom_gazebo or clipping lighthouse/torii pillars!)
      if (!isHome && this.activeWorld?.landmark) {
        const lm = this.activeWorld.landmark;
        const lcx = lm.x + 0.5, lcz = lm.z + 0.5;
        if (Math.abs(lm.elevation - cy) <= 0.65) {
          if (lm.kind === 'mushroom_gazebo' && Math.hypot(nx - lcx, nz - lcz) < 1.42) return false;
          if (lm.kind === 'coastal_lighthouse' && Math.hypot(nx - lcx, nz - lcz) < 1.12) return false;
          if (lm.kind === 'shrine_torii') {
            // Walk proudly UNDER the Torii archway while colliding crisply with its two vermilion pillars!
            if (Math.hypot(nx - (lcx - 1.12), nz - lcz) < 0.32 || Math.hypot(nx - (lcx + 1.12), nz - lcz) < 0.32) return false;
          }
        }
      }

      const field = this.getActiveTerrainField();
      const ramps = this.activeWorld ? this.activeWorld.ramps : HOME_RAMPS;
      const bridges = this.activeWorld ? this.activeWorld.bridges : HOME_BRIDGES;
      const onRampCorridor = ramps.some(
        (r) => nx >= r.x + 0.14 && nx <= r.x + 1.86 && nz >= r.z - 0.90 && nz <= r.z + 2.30
      );
      const onBridgeCorridor = bridges.some((b) => {
        const along = b.orientation === 'ns' ? nz - b.z : nx - b.x;
        const across = b.orientation === 'ns' ? nx - b.x : nz - b.z;
        return Math.abs(along) <= 2.32 && Math.abs(across) <= 0.72;
      });

      const nextY = this.getElevationAtCurrent(nx, nz, sc);
      // Explicitly block the outer timber side-rail strips along every cliff ramp so Pip never catches on step 1!
      if (
        !onRampCorridor &&
        ramps.some(
          (r) =>
            nz >= r.z - 0.05 &&
            nz <= r.z + 2.05 &&
            ((nx >= r.x - 0.12 && nx < r.x + 0.14) || (nx > r.x + 1.86 && nx <= r.x + 2.12))
        )
      ) {
        return false;
      }
      // Keep characters cleanly between timber side rails while mid-ramp (can only enter/exit via open top/bottom!)
      if (!onRampCorridor) {
        const curMidRamp = cy > 0.24 && cy < CLIFF_ELEVATION - 0.24;
        const nextMidRamp = nextY > 0.24 && nextY < CLIFF_ELEVATION - 0.24;
        if (curMidRamp || nextMidRamp) {
          return false;
        }
      }

      if (!onRampCorridor && !onBridgeCorridor && !onPierCorridor) {
        const probes: readonly [number, number][] = [[0, 0], [0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]];
        for (const [ox, oz] of probes) {
          const px = nx + ox, pz = nz + oz;
          const pt = getTile(g, Math.floor(px), Math.floor(pz));
          if (pt?.kind === 'bridge' || pt?.kind === 'ramp' || isOnPierDeck(px, pz, pierX, pierZ, 0.04, 0.04)) continue;
          // Never allow wading into sculpted water, curved river bends, or ocean surf!
          if (field.sampleWaterHabitat(px, pz) !== null || field.sampleHeight(px, pz) < -0.07) return false;
          // Crisp mesa/cliff rim boundary so character NEVER floats past the sloped edge of a raised cliff!
          const ph = field.sampleHeight(px, pz);
          const pc = field.sampleCliff(px, pz);
          if (cy >= 0.72) {
            if (ph < CLIFF_ELEVATION - 0.18 || pc < 0.78) return false;
          } else {
            if (ph > 0.24 || pc > 0.22) return false;
          }
        }
      }
    }

    return Math.abs(this.getElevationAtCurrent(nx, nz, sc) - cy) <= 0.72;
  }

  public canWalkTo(sc: SceneId, nx: number, nz: number, cy: number, excludeActorId = 'player'): boolean {
    if (!this.canWalkStatic(sc, nx, nz, cy)) return false;
    return isClearOfCharacters(nx, nz, cy, this.getCharacterObstacles(sc), MIN_CHARACTER_SEPARATION, excludeActorId);
  }

  private unlockChestCelebration(msg: string) {
    if (!this.expChest || this.expChest.unlocked) return;
    this.expChest.unlocked = true;
    this.state.player.animState = 'happy_wiggle';
    this.state.player.animTimer = 0.9;
    this.burst('confetti', this.state.player.x, this.state.player.y + 1.2, this.state.player.z);
    this.burst('stars', this.expChest.x + 0.5, this.expChest.elevation + 1.1, this.expChest.z + 0.5);
    this.toast(msg, 'success', 'fanfare');
    this.dirty = true;
  }

  private advanceIslandChallenge(icon: string) {
    if (!this.activeWorld || !this.expChest) return;
    if (this.expChest.unlocked) return;
    const target = this.activeWorld.spec.challengeTarget;
    this.expChallengeProgress = Math.min(target, this.expChallengeProgress + 1);
    if (this.expChallengeProgress >= target) {
      this.unlockChestCelebration('🎁 Chest unlocked! Check map!');
    } else {
      this.toast(`${icon} ${this.expChallengeProgress}/${target} → 🎁`, 'info', 'coin');
    }
    this.dirty = true;
  }

  public startMelodyDemo(delay = 0.08) {
    if (!this.activeWorld || this.activeWorld.spec.challengeKind !== 'melody_chimes' || this.melodyOrder.length === 0) return;
    this.melodyDemoPlaying = true;
    this.melodyDemoStep = 0;
    this.melodyDemoTimer = delay;
    if (!this.expChest?.unlocked) {
      this.melodyProgress = 0;
      this.expChallengeProgress = 0;
      this.expChallengeNodes.forEach((n) => {
        if (n.kind === 'melody_bell') n.activated = false;
      });
    }
  }

  private ringMelodyBell(bell: IslandChallengeNode) {
    this.melodyDemoPlaying = false;
    this.melodyAutoDemoDone = true;
    const note = (bell.noteIndex ?? bell.index ?? 0) % 5;
    bell.pulseTimer = 0.55;
    this.events.push({ type: 'sfx', name: `note_${note}` as SfxName });
    this.burst('stars', bell.x + 0.5, bell.elevation + 1.35, bell.z + 0.5);

    if (this.expChest?.unlocked) return;

    const expected = this.melodyOrder[this.melodyProgress];
    if (bell.index === expected) {
      bell.activated = true;
      this.melodyProgress++;
      this.expChallengeProgress = this.melodyProgress;
      if (this.melodyProgress >= this.melodyOrder.length) {
        this.unlockChestCelebration('🔔 Melody complete! Chest unlocked!');
      } else {
        this.toast(`🔔 ${this.melodyProgress}/${this.melodyOrder.length}`, 'info');
      }
    } else {
      this.melodyProgress = 0;
      this.expChallengeProgress = 0;
      this.expChallengeNodes.forEach((n) => {
        if (n.kind === 'melody_bell') n.activated = false;
      });
      this.toast('🔔 Listen again...', 'warn', 'puzzle_fail');
      this.startMelodyDemo(0.65);
    }
    this.dirty = true;
  }

  private toggleLinkedLantern(node: IslandChallengeNode) {
    const lanterns = this.expChallengeNodes.filter((n) => n.kind === 'challenge_lantern');
    const flipIndices = new Set<number>([node.index ?? 0, ...(node.linkedIndices ?? [])]);
    for (const l of lanterns) {
      if (l.index !== undefined && flipIndices.has(l.index)) {
        l.activated = !l.activated;
        l.pulseTimer = 0.45;
        this.burst('stars', l.x + 0.5, l.elevation + 1.25, l.z + 0.5);
      }
    }
    const note = (node.noteIndex ?? node.index ?? 0) % 5;
    this.events.push({ type: 'sfx', name: `note_${note}` as SfxName });
    const litCount = lanterns.filter((l) => l.activated).length;
    this.expChallengeProgress = this.expChest?.unlocked ? lanterns.length : litCount;
    if (litCount >= lanterns.length && !this.expChest?.unlocked) {
      this.unlockChestCelebration('🏮 Constellation lit! Chest unlocked!');
    } else {
      this.toast(`🏮 ${litCount}/${lanterns.length} lit`, 'info');
    }
    this.dirty = true;
  }

  private isBoulderSeated(boulder: IslandChallengeNode): boolean {
    if (boulder.kind !== 'paw_boulder') return false;
    return this.expChallengeNodes.some(
      (pl) => pl.kind === 'paw_plate' && pl.x === boulder.x && pl.z === boulder.z
    );
  }

  /**
   * Finds the unseated Paw-Boulder directly in front of Pip's push ray across Pip's full ±0.28m collision shoulder.
   * Eliminates lateral shoulder dead-zones and sprint/low-FPS stop gaps during walk-pushing.
   */
  private findWalkPushedBoulder(px: number, pz: number, pushDx: number, pushDz: number): IslandChallengeNode | null {
    if (!this.activeWorld || this.activeWorld.spec.challengeKind !== 'boulder_plates') return null;
    if (this.boulderPuzzleLocked) return null;
    if (pushDx === 0 && pushDz === 0) return null;

    let best: IslandChallengeNode | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.expChallengeNodes.length; i++) {
      const b = this.expChallengeNodes[i];
      if (b.kind !== 'paw_boulder' || this.isBoulderSeated(b)) continue;
      const rx = b.x + 0.5 - px;
      const rz = b.z + 0.5 - pz;
      const along = rx * pushDx + rz * pushDz;
      if (along < 0.42 || along > 1.18) continue;
      const lateral = Math.abs(rx * pushDz - rz * pushDx);
      if (lateral > 0.78) continue;
      const score = along + lateral * 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return best;
  }

  public tryPushBoulder(boulder: IslandChallengeNode, dx: number, dz: number): boolean {
    if (!this.activeWorld || boulder.kind !== 'paw_boulder') return false;
    // Once seated on a plate or all plates are locked, keep solved boulders proudly in place (tap Reset to replay!)
    if (this.boulderPuzzleLocked || this.isBoulderSeated(boulder)) return false;
    const tx = boulder.x + dx;
    const tz = boulder.z + dz;
    const tile = getTile(this.activeWorld.grid, tx, tz);
    if (!tile || !tile.walkable || tile.kind === 'bridge' || tile.kind === 'ramp' || Math.abs(tile.elevation - boulder.elevation) > 0.12) return false;
    // Never allow pushing a boulder into sculpted riverbanks, ponds, ocean surf, cliff slopes, landmarks, or dig spots!
    const field = this.activeWorld.terrainField;
    if (
      field.sampleWaterHabitat(tx + 0.5, tz + 0.5) !== null ||
      field.sampleHeight(tx + 0.5, tz + 0.5) < -0.07 ||
      field.sampleCliff(tx + 0.5, tz + 0.5) >= 0.22
    ) {
      return false;
    }
    if (this.activeWorld.landmark && Math.hypot(tx - this.activeWorld.landmark.x, tz - this.activeWorld.landmark.z) <= 1.2) return false;
    if (this.expDigSpots.some((d) => !d.dug && d.x === tx && d.z === tz)) return false;
    if (this.expTrees.some((t) => t.x === tx && t.z === tz) || this.expRocks.some((r) => r.x === tx && r.z === tz)) return false;
    if (this.expChest && this.expChest.x === tx && this.expChest.z === tz) return false;
    if (this.expChallengeNodes.some((n) => n !== boulder && (n.kind === 'paw_boulder' || n.kind === 'puzzle_reset') && n.x === tx && n.z === tz)) return false;

    boulder.x = tx;
    boulder.z = tz;
    boulder.pulseTimer = 0.32;
    this.events.push({ type: 'sfx', name: 'boulder_push' });
    this.burst('dust', tx + 0.5, boulder.elevation + 0.25, tz + 0.5);

    // Politely step aside any wandering island villager who happened to stand on the boulder's target tile
    for (const v of this.expVillagers) {
      if (Math.floor(v.x) === tx && Math.floor(v.z) === tz) {
        const dirs: readonly [number, number][] = [[dx, dz], [dz, dx], [-dz, -dx], [-dx, -dz]];
        for (const [ox, oz] of dirs) {
          const nx = tx + 0.5 + ox;
          const nz = tz + 0.5 + oz;
          if (this.canWalkStatic('island', nx, nz, boulder.elevation)) {
            v.x = nx;
            v.z = nz;
            v.y = this.getElevationAtCurrent(nx, nz, 'island');
            this.npcRoutes.delete(v.id);
            break;
          }
        }
      }
    }

    // Check pressure plates
    const plates = this.expChallengeNodes.filter((n) => n.kind === 'paw_plate');
    const boulders = this.expChallengeNodes.filter((n) => n.kind === 'paw_boulder');
    let newlyLocked = false;
    let covered = 0;
    for (const pl of plates) {
      const hasBoulder = boulders.some((b) => b.x === pl.x && b.z === pl.z);
      if (hasBoulder && !pl.activated) {
        newlyLocked = true;
        pl.pulseTimer = 0.55;
        this.burst('stars', pl.x + 0.5, pl.elevation + 0.6, pl.z + 0.5);
      }
      pl.activated = hasBoulder;
      if (hasBoulder) covered++;
    }
    for (const b of boulders) {
      b.activated = plates.some((pl) => pl.x === b.x && pl.z === b.z);
    }
    this.expChallengeProgress = covered;

    if (covered >= plates.length) {
      this.boulderPuzzleLocked = true;
      this.events.push({ type: 'sfx', name: 'plate_lock' });
      if (this.expChest && !this.expChest.unlocked) {
        this.unlockChestCelebration('🐾 All plates locked! Chest unlocked!');
      } else {
        this.toast('🐾 All plates locked! Great replay!', 'success', 'fanfare');
      }
    } else if (newlyLocked) {
      this.toast(`🐾 Plate ${covered}/${plates.length}!`, 'success', 'plate_lock');
    }
    this.dirty = true;
    return true;
  }

  private resetActivePuzzle() {
    if (!this.activeWorld) return;
    const kind = this.activeWorld.spec.challengeKind;
    if (kind === 'linked_lanterns') {
      const init = this.activeWorld.puzzleMeta.initialLanternStates;
      const lanterns = this.expChallengeNodes.filter((n) => n.kind === 'challenge_lantern');
      lanterns.forEach((l, i) => {
        l.activated = init[i] ?? false;
        l.pulseTimer = 0.35;
      });
      this.expChallengeProgress = lanterns.filter((l) => l.activated).length;
      this.toast('🔄 Lanterns reset', 'info', 'ui_click');
    } else if (kind === 'boulder_plates') {
      this.boulderPuzzleLocked = false;
      this.boulderPushHold = 0;
      this.boulderPushTargetId = null;
      for (const n of this.expChallengeNodes) {
        if (n.kind === 'paw_boulder' && n.startX !== undefined && n.startZ !== undefined) {
          n.x = n.startX;
          n.z = n.startZ;
          n.activated = false;
          n.pulseTimer = 0.35;
        } else if (n.kind === 'paw_plate') {
          n.activated = false;
        }
      }
      this.expChallengeProgress = 0;
      if (!this.canWalkStatic('island', this.state.player.x, this.state.player.z, this.state.player.y)) {
        this.ensurePlayerOnSafeDryLand();
      }
      // Step aside any wandering villager standing on a reset boulder tile!
      for (const v of this.expVillagers) {
        if (!this.canWalkStatic('island', v.x, v.z, v.y)) {
          for (let r = 0.8; r <= 3.2; r += 0.4) {
            let moved = false;
            for (let i = 0; i < 8; i++) {
              const a = (i / 8) * Math.PI * 2;
              const vx = v.x + Math.cos(a) * r, vz = v.z + Math.sin(a) * r;
              if (this.canWalkStatic('island', vx, vz, v.y)) {
                v.x = vx; v.z = vz; v.y = this.getElevationAtCurrent(vx, vz, 'island');
                this.npcRoutes.delete(v.id);
                moved = true;
                break;
              }
            }
            if (moved) break;
          }
        }
      }
      this.toast('🔄 Boulders reset', 'info', 'ui_click');
    }
    this.dirty = true;
  }

  private collectStarShard(shard: IslandChallengeNode) {
    if (shard.activated) return;
    shard.activated = true;
    const note = Math.min(4, this.expChallengeProgress);
    this.events.push({ type: 'sfx', name: `note_${note}` as SfxName });
    this.burst('stars', shard.x + 0.5, shard.elevation + 1.0, shard.z + 0.5);

    // Timed musical combo bonus!
    if (this.starComboTimer > 0) this.starComboCount = Math.min(5, this.starComboCount + 1);
    else this.starComboCount = 1;
    this.starComboTimer = 9.0;
    const comboBonus = this.starComboCount * 50;
    this.state.bells += comboBonus;
    this.events.push({ type: 'bells_gained', amount: comboBonus, x: shard.x + 0.5, y: shard.elevation + 0.9, z: shard.z + 0.5 });

    const target = this.activeWorld?.spec.challengeTarget ?? 5;
    this.expChallengeProgress = Math.min(target, this.expChallengeProgress + 1);
    if (this.expChallengeProgress >= target && !this.expChest?.unlocked) {
      this.unlockChestCelebration(`⭐ Trail complete! +${comboBonus}🔔 & Chest unlocked!`);
    } else {
      const comboText = this.starComboCount > 1 ? ` • ${this.starComboCount}× +${comboBonus}🔔` : ` +${comboBonus}🔔`;
      this.toast(`⭐ ${this.expChallengeProgress}/${target}${comboText}`, 'success');
    }
    this.dirty = true;
  }

  /** Joyful Bark / Emote (Q / ❤️ button): Pip spins & barks; nearby friends cheer back with wool hearts & gifts! */
  public triggerJoyBark() {
    const s = this.state, p = s.player;
    p.animState = 'happy_wiggle';
    p.animTimer = 0.78;
    this.events.push({ type: 'sfx', name: 'bark_joy' });
    this.burst('hearts', p.x, p.y + 1.15, p.z);

    // Check indoor shopkeeper/curator too!
    const cheered: Array<{ id: string; name: string; x: number; y: number; z: number }> = [];
    if (p.scene === 'shop') {
      cheered.push({ id: 'shopkeeper_barnaby', name: 'Barnaby', x: INTERIOR_STATIONS.shop.barnaby.x, y: 0, z: INTERIOR_STATIONS.shop.barnaby.z });
    } else if (p.scene === 'museum') {
      cheered.push({ id: 'curator_rufus', name: 'Prof. Rufus', x: INTERIOR_STATIONS.museum.rufus.x, y: 0, z: INTERIOR_STATIONS.museum.rufus.z });
    } else if (p.scene === 'island' && !this.activeDream) {
      const isHome = this.isHomeIsland();
      const villagers = isHome ? s.villagers : this.expVillagers;
      for (const v of villagers) {
        if (!near(v.x, v.z, p.x, p.z, 4.8)) continue;
        v.yaw = Math.atan2(p.x - v.x, p.z - v.z);
        v.animState = 'happy_wiggle';
        v.animTimer = 0.95;
        v.pauseTimer = Math.max(v.pauseTimer, 2.5);
        const name = isHome
          ? (getVillagerDef(v.id)?.name ?? s.recruitedVillagers.find((rv) => rv.id === v.id)?.name ?? v.id)
          : (this.expNpcMap.get(v.id)?.name ?? v.id);
        cheered.push({ id: v.id, name, x: v.x, y: v.y, z: v.z });
      }
    }

    if (cheered.length === 0) {
      this.toast('🐾 Arf! Happy tail wags!', 'info');
      return { cheeredCount: 0, giftBells: 0 };
    }

    let giftBells = 0;
    let toastMsg = '';
    for (const friend of cheered) {
      this.burst('hearts', friend.x, friend.y + 1.25, friend.z);
      if (!s.barkedToday.includes(friend.id)) {
        s.barkedToday.push(friend.id);
        const level = Math.min(5, (s.friendships[friend.id] ?? 0) + 1);
        s.friendships[friend.id] = level;
        const reward = 120 * level;
        s.bells += reward;
        giftBells += reward;
        this.events.push({ type: 'bells_gained', amount: reward, x: friend.x, y: friend.y + 1.15, z: friend.z });
        if (level === 3 || level === 5) {
          addItemToInventory(s, 'biscuit_berry', 1);
          this.events.push({ type: 'item_gained', itemId: 'biscuit_berry', qty: 1, x: friend.x, y: friend.y + 1.2, z: friend.z });
        }
        toastMsg = `🐾❤️ ${friend.name} cheered! (♥ ${level}/5 • +${reward}🔔)`;
        this.dirty = true;
      } else if (!toastMsg) {
        const level = s.friendships[friend.id] ?? 1;
        toastMsg = `🐾❤️ ${friend.name} wiggled happily! (♥ ${level}/5)`;
      }
    }
    this.toast(toastMsg, 'success', giftBells > 0 ? 'coin' : undefined);
    return { cheeredCount: cheered.length, giftBells };
  }

  /**
   * Emotes / Reactions triggered from the Radial Emotes Wheel (ZR / RT).
   * `joy_bark` awards friendship & Bells; other reactions animate Pip and prompt nearby villagers to react!
   */
  public triggerEmote(emote: EmoteId) {
    if (emote === 'joy_bark') return this.triggerJoyBark();
    const s = this.state, p = s.player;
    p.animState = emote === 'surprise' || emote === 'applause' ? 'interact' : 'happy_wiggle';
    p.animTimer = 0.85;
    const fxMap: Record<Exclude<EmoteId, 'joy_bark'>, { msg: string; burst: 'stars' | 'hearts' | 'dust' | 'confetti'; sfx: SfxName }> = {
      happy_spin: { msg: '✨ Happy twirl!', burst: 'confetti', sfx: 'bark_joy' },
      wave: { msg: '👋 Pip waved hello!', burst: 'stars', sfx: 'talk' },
      applause: { msg: '👏 Yay! Bravo!', burst: 'stars', sfx: 'ui_pop' },
      giggle: { msg: '😆 Hehe!', burst: 'hearts', sfx: 'talk' },
      sigh: { msg: '💨 Ahhh... island breeze~', burst: 'dust', sfx: 'ui_page' },
      surprise: { msg: '❗ Woah!!', burst: 'stars', sfx: 'nibble' },
      sleepy: { msg: '💤 *yawn* Cozy nap time...', burst: 'dust', sfx: 'ui_page' }
    };
    const spec = fxMap[emote];
    this.events.push({ type: 'sfx', name: spec.sfx });
    this.burst(spec.burst, p.x, p.y + 1.15, p.z);
    if (p.scene === 'island' && !this.activeDream) {
      const villagers = this.isHomeIsland() ? s.villagers : this.expVillagers;
      for (const v of villagers) {
        if (!near(v.x, v.z, p.x, p.z, 4.5)) continue;
        v.yaw = Math.atan2(p.x - v.x, p.z - v.z);
        v.animState = 'happy_wiggle';
        v.animTimer = 0.8;
        this.burst(spec.burst, v.x, v.y + 1.2, v.z);
      }
    }
    this.toast(spec.msg, 'info');
    return { cheeredCount: 0, giftBells: 0 };
  }

  public sayChatMessage(rawText: string) {
    const clean = rawText.trim().slice(0, 64);
    if (!clean) return;
    const p = this.state.player;
    p.animState = 'happy_wiggle';
    p.animTimer = 0.6;
    this.events.push({ type: 'sfx', name: 'talk' }, { type: 'chat_bubble', text: clean });
    if (p.scene === 'island') {
      const villagers = this.isHomeIsland() ? this.state.villagers : this.expVillagers;
      for (const v of villagers) {
        if (near(v.x, v.z, p.x, p.z, 5.2)) {
          v.yaw = Math.atan2(p.x - v.x, p.z - v.z);
          v.animState = 'happy_wiggle';
          v.animTimer = 0.7;
        }
      }
    }
  }

  private findNearbyVillager(villagers: readonly VillagerRuntime[], requireFrontOrClose: boolean): VillagerRuntime | null {
    const p = this.state.player;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    return villagers
      .filter((v) => {
        if (Math.abs(v.y - p.y) > 0.75) return false;
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d > 2.15) return false;
        if (!requireFrontOrClose) return true;
        const dot = d > 0.1 ? ((v.x - p.x) * fx + (v.z - p.z) * fz) / d : 1;
        return d < 1.45 || dot > 0.35;
      })
      .sort((a, b) => {
        const da = Math.hypot(a.x - p.x, a.z - p.z);
        const db = Math.hypot(b.x - p.x, b.z - p.z);
        const aa = da > 0.1 ? ((a.x - p.x) * fx + (a.z - p.z) * fz) / da : 1;
        const ab = db > 0.1 ? ((b.x - p.x) * fx + (b.z - p.z) * fz) / db : 1;
        return (da - aa * 0.45) - (db - ab * 0.45);
      })[0] ?? null;
  }

  public canEnterOceanAhead(): boolean {
    const p = this.state.player;
    if (p.scene !== 'island' || this.swimming || this.activeDream || p.y > 0.35) return false;
    const field = this.getActiveTerrainField();
    const g = this.getActiveGrid('island');
    for (const dist of [1.1, 1.65, 2.2]) {
      const wx = p.x + Math.sin(p.yaw) * dist;
      const wz = p.z + Math.cos(p.yaw) * dist;
      if (wx < 0.85 || wx > g.width - 0.85 || wz < 0.85 || wz > g.depth - 0.85) continue;
      if (field.sampleWaterHabitat(wx, wz) === 'ocean' && field.sampleWaterClearance(wx, wz) >= 0.12) {
        return true;
      }
    }
    return false;
  }

  public enterOceanSwim(): boolean {
    const p = this.state.player;
    if (p.scene !== 'island' || this.swimming || this.activeDream || p.y > 0.35) return false;
    const field = this.getActiveTerrainField();
    const g = this.getActiveGrid('island');
    for (const dist of [1.1, 1.65, 2.2]) {
      const wx = p.x + Math.sin(p.yaw) * dist;
      const wz = p.z + Math.cos(p.yaw) * dist;
      if (wx < 0.85 || wx > g.width - 0.85 || wz < 0.85 || wz > g.depth - 0.85) continue;
      if (field.sampleWaterHabitat(wx, wz) === 'ocean' && field.sampleWaterClearance(wx, wz) >= 0.12) {
        this.cancelFishing();
        p.equippedTool = null;
        p.toolAction = 'none';
        p.toolSwingTimer = 0;
        p.x = wx;
        p.z = wz;
        p.y = field.sampleWaterSurfaceY(wx, wz) - 0.16;
        this.swimming = true;
        this.swimStrokeTimer = 0.45;
        this.swimDiveTimer = 0;
        this.burst('dust', wx, p.y + 0.25, wz, '#e0f7ff');
        this.toast('🏊 Splash! Swim freely or dive for sea treasures!', 'info', 'cast');
        return true;
      }
    }
    return false;
  }

  public exitOceanSwimToShore(): boolean {
    if (!this.swimming) return false;
    const p = this.state.player;
    const field = this.getActiveTerrainField();
    const g = this.getActiveGrid('island');
    for (let r = 0.6; r <= 6.0; r += 0.4) {
      for (let i = 0; i < 16; i++) {
        const ang = p.yaw + (i / 16) * Math.PI * 2;
        const sx = p.x + Math.sin(ang) * r;
        const sz = p.z + Math.cos(ang) * r;
        if (sx < 1.5 || sx > g.width - 1.5 || sz < 1.5 || sz > g.depth - 1.5) continue;
        if (field.sampleWaterHabitat(sx, sz) === null && this.canWalkStatic('island', sx, sz, 0)) {
          p.x = sx;
          p.z = sz;
          p.y = this.getElevationAtCurrent(sx, sz, 'island');
          this.swimming = false;
          this.swimStrokeTimer = 0;
          this.swimDiveTimer = 0;
          this.clearOverlappingVillagersFromPlayer();
          this.burst('dust', sx, p.y + 0.18, sz, '#e0f7ff');
          this.events.push({ type: 'sfx', name: 'pickup' });
          this.dirty = true;
          return true;
        }
      }
    }
    this.toast('🏊 Swim closer to the sandy beach to climb out!', 'info');
    return false;
  }

  public triggerSwimStroke(): boolean {
    if (!this.swimming) return false;
    const p = this.state.player;
    this.swimStrokeTimer = 0.48;
    p.animState = 'walk';
    this.burst('dust', p.x, p.y + 0.2, p.z, '#e0f7ff');
    this.events.push({ type: 'sfx', name: 'cast' });
    return true;
  }

  public triggerSwimDive(now = Date.now()): boolean {
    if (!this.swimming || this.swimDiveTimer > 0) return false;
    if (this.activeDream) {
      this.toast('☁️ Just floating in a cozy Dream!', 'info');
      return false;
    }
    const p = this.state.player;
    this.swimDiveTimer = 0.85;
    p.animState = 'interact';
    p.animTimer = 0.85;
    this.burst('dust', p.x, p.y + 0.15, p.z, '#d0f4ff');
    this.events.push({ type: 'sfx', name: 'nibble' });

    const field = this.getActiveTerrainField();
    const clearance = field.sampleWaterClearance(p.x, p.z);
    if (clearance >= 0.45 && this.rnd() < 0.72) {
      const hr = getGameTime(this.state.clock, now).hour;
      const oceanPool = getActiveCrittersByCategory('water', hr).filter((c) => c.habitats.includes('ocean'));
      const found = oceanPool.length ? this.pick(oceanPool) : CRITTERS_BY_ID.pug_fish;
      if (found) {
        this.award(found.id, 1, 'catch_water', `🫧 Dove up a ${found.name}!`, 'catch', 0.9, { x: p.x, y: p.y + 0.45, z: p.z }, 40);
        return true;
      }
    }
    this.toast('🫧 Splish! Look for deeper bubbles!', 'info');
    return true;
  }

  public step(dt: number, now = Date.now()) {
    const d = Math.min(0.1, Math.max(0, dt)), s = this.state, p = s.player;
    this.worldClock.tick(s.clock, now);
    if (rolloverDayIfNeeded(s, now, this.events)) { this.refreshCritterSpawns(now); this.dirty = true; }
    if (p.toolSwingTimer > 0) {
      p.toolSwingTimer = Math.max(0, p.toolSwingTimer - d);
      if (p.toolSwingTimer === 0) p.toolAction = 'none';
    }
    if (p.animTimer > 0 && (p.animTimer = Math.max(0, p.animTimer - d)) === 0 && p.animState !== 'walk') p.animState = 'idle';
    if (this.swimStrokeTimer > 0) this.swimStrokeTimer = Math.max(0, this.swimStrokeTimer - d);
    if (this.swimDiveTimer > 0) this.swimDiveTimer = Math.max(0, this.swimDiveTimer - d);
    if (this.zenFountainPulse > 0) this.zenFountainPulse = Math.max(0, this.zenFountainPulse - d * 0.72);
    if (this.zenRakeSfxCd > 0) this.zenRakeSfxCd = Math.max(0, this.zenRakeSfxCd - d);
    if (this.zenDustCd > 0) this.zenDustCd = Math.max(0, this.zenDustCd - d);
    if (this.doorTransitionCooldown > 0) this.doorTransitionCooldown = Math.max(0, this.doorTransitionCooldown - d);
    if (p.scene !== 'island') {
      this.swimming = false;
      this.swimStrokeTimer = 0;
      this.swimDiveTimer = 0;
      this.zenRakeActive = false;
    }

    const isHome = this.isHomeIsland();
    const trees = isHome ? s.trees : this.expTrees;
    const rocks = isHome ? s.rocks : this.expRocks;
    const villagers = this.activeDream ? [] : (isHome ? s.villagers : this.expVillagers);
    const critters = this.activeDream ? [] : (isHome ? s.spawnedCritters : this.expCritters);

    trees.forEach((t) => { t.shakeTimer = Math.max(0, t.shakeTimer - d); });
    rocks.forEach((r) => { r.hitTimer = Math.max(0, r.hitTimer - d); });
    if (!isHome) {
      this.expChallengeNodes.forEach((n) => {
        if (n.pulseTimer && n.pulseTimer > 0) n.pulseTimer = Math.max(0, n.pulseTimer - d);
      });
      if (this.starComboTimer > 0) {
        this.starComboTimer = Math.max(0, this.starComboTimer - d);
        if (this.starComboTimer === 0) this.starComboCount = 0;
      }
    }

    const len = Math.hypot(this.move.x, this.move.z);
    if (this.swimming && p.scene === 'island') {
      const field = this.getActiveTerrainField();
      const grid = this.getActiveGrid('island');
      const surfY = field.sampleWaterSurfaceY(p.x, p.z);
      const diveSink = this.swimDiveTimer > 0 ? Math.sin((this.swimDiveTimer / 0.85) * Math.PI) * 0.42 : 0;
      const strokeBoost = this.swimStrokeTimer > 0 ? 1.55 : 1.0;

      if (len > 0.01) {
        const mag = Math.min(1, len);
        const mx = this.move.x / len, mz = this.move.z / len;
        const targetYaw = Math.atan2(mx, mz);
        const yawDiff = wrapAngleRad(targetYaw - p.yaw);
        p.yaw = wrapAngleRad(p.yaw + yawDiff * Math.min(1, d * 9));

        const swimSpeed = (1.55 + 0.9 * mag) * strokeBoost;
        const nx = Math.max(0.9, Math.min(grid.width - 0.9, p.x + mx * swimSpeed * d));
        const nz = Math.max(0.9, Math.min(grid.depth - 0.9, p.z + mz * swimSpeed * d));
        if (field.sampleWaterHabitat(nx, nz) === 'ocean') {
          p.x = nx;
          p.z = nz;
          this.playerGroundSpeed = swimSpeed;
          this.playerSpeedRatio = mag;
        } else if (this.canWalkStatic('island', nx, nz, 0) && field.sampleHeight(nx, nz) >= -0.02) {
          // Smoothly climb right back onto the sandy beach!
          p.x = nx;
          p.z = nz;
          p.y = this.getElevationAtCurrent(nx, nz, 'island');
          this.swimming = false;
          this.swimStrokeTimer = 0;
          this.swimDiveTimer = 0;
          this.clearOverlappingVillagersFromPlayer();
          this.burst('dust', nx, p.y + 0.16, nz, '#e0f7ff');
          this.events.push({ type: 'sfx', name: 'pickup' });
          this.dirty = true;
        } else {
          // Wade across the shallow surf-transition strip (~1.2m) & climb cleanly onto dry sand!
          let climbed = false;
          for (const dist of [0.35, 0.7, 1.1, 1.5, 1.95, 2.4]) {
            const sx = p.x + mx * dist;
            const sz = p.z + mz * dist;
            if (
              sx >= 1.2 && sx <= grid.width - 1.2 &&
              sz >= 1.2 && sz <= grid.depth - 1.2 &&
              field.sampleWaterHabitat(sx, sz) === null &&
              field.sampleHeight(sx, sz) >= -0.02 &&
              this.canWalkStatic('island', sx, sz, 0)
            ) {
              p.x = sx;
              p.z = sz;
              p.y = this.getElevationAtCurrent(sx, sz, 'island');
              this.swimming = false;
              this.swimStrokeTimer = 0;
              this.swimDiveTimer = 0;
              this.clearOverlappingVillagersFromPlayer();
              this.burst('dust', sx, p.y + 0.16, sz, '#e0f7ff');
              this.events.push({ type: 'sfx', name: 'pickup' });
              this.dirty = true;
              climbed = true;
              break;
            }
          }
          if (!climbed && field.sampleLand(nx, nz) > field.sampleLand(p.x, p.z) + 0.002 && field.sampleHeight(nx, nz) < 0.25) {
            p.x = nx;
            p.z = nz;
            this.playerGroundSpeed = swimSpeed;
            this.playerSpeedRatio = mag;
          }
        }
        if (this.swimming && p.animTimer <= 0) p.animState = 'walk';
      } else {
        this.playerGroundSpeed = 0;
        this.playerSpeedRatio = 0;
        if (p.animTimer <= 0) p.animState = 'idle';
      }
      if (this.swimming) {
        p.y = surfY - 0.16 - diveSink;
      }
    } else if (len > 0.01 && s.fishing.phase === 'idle') {
      const mag = Math.min(1, len);
      const baseRatio = 0.14 + 0.86 * Math.pow(mag, 1.55);
      const isZenDrag = this.isZenRaking();
      const isCreeping = !isIndoorScene(p.scene) && !isZenDrag && this.creepActive && p.equippedTool === 'critter_net';
      const isSprinting = !isIndoorScene(p.scene) && !isZenDrag && !isCreeping && this.sprintActive;
      const modScale = isZenDrag ? 0.58 : isCreeping ? 0.36 : isSprinting ? 1.42 : 1.0;
      const speedRatio = baseRatio * modScale;
      const maxSpeed = isIndoorScene(p.scene) ? 2.85 : isHome ? 3.1 : 3.7;
      const speed = maxSpeed * speedRatio;
      const mx = this.move.x / len, mz = this.move.z / len;
      const targetYaw = Math.atan2(mx, mz);
      const yawDiff = wrapAngleRad(targetYaw - p.yaw);
      p.yaw = wrapAngleRad(p.yaw + yawDiff * Math.min(1, d * (isZenDrag ? 6.5 : 12 + 10 * mag)));

      const prevX = p.x, prevZ = p.z;
      let stepX = mx * speed * d;
      let stepZ = mz * speed * d;

      // Tactile Zen sandbox rim catch: lets Pip pull the trailing rake all the way to all 4 cedar edges
      // and slide effortlessly along the perimeter! Trying to walk away catches & holds for ~0.55s before
      // smoothly auto-returning the rake to its corner stand if the player persists in walking away.
      if (isZenDrag) {
        const catchMargin = 0.90;
        const cMinX = HOME_ZEN_GARDEN.minX - catchMargin;
        const cMaxX = HOME_ZEN_GARDEN.maxX + catchMargin;
        const cMinZ = HOME_ZEN_GARDEN.minZ - catchMargin;
        const cMaxZ = HOME_ZEN_GARDEN.maxZ + catchMargin;

        const nextX = p.x + stepX;
        const nextZ = p.z + stepZ;
        const hitW = nextX < cMinX && mx < -0.10;
        const hitE = nextX > cMaxX && mx > 0.10;
        const hitN = nextZ < cMinZ && mz < -0.10;
        const hitS = nextZ > cMaxZ && mz > 0.10;

        if (hitW || hitE || hitN || hitS) {
          const outwardPush = Math.max(hitW ? -mx : 0, hitE ? mx : 0, hitN ? -mz : 0, hitS ? mz : 0);
          if (outwardPush > 0.35) {
            if (this.zenExitHoldTimer <= 0.001) {
              this.events.push({ type: 'sfx', name: 'zen_rake' });
            }
            this.zenExitHoldTimer += d;
          } else {
            // Sliding parallel along the rim decays any previous outward push so edge-raking never drops!
            this.zenExitHoldTimer = Math.max(0, this.zenExitHoldTimer - d * 3.0);
          }

          if (this.zenExitHoldTimer >= 0.55) {
            // Player persisted in walking away for >0.55s -> release & return rake cleanly!
            this.zenRakeActive = false;
            this.zenExitHoldTimer = 0;
            this.toast('🪵 Returned Zen rake to stand', 'info', 'ui_pop');
          } else {
            // Catch firmly on the sandbox border while keeping tangential edge sliding 100% silky!
            if (hitW) stepX = p.x > cMinX ? cMinX - p.x : 0;
            else if (hitE) stepX = p.x < cMaxX ? cMaxX - p.x : 0;
            if (hitN) stepZ = p.z > cMinZ ? cMinZ - p.z : 0;
            else if (hitS) stepZ = p.z < cMaxZ ? cMaxZ - p.z : 0;
          }
        } else {
          this.zenExitHoldTimer = Math.max(0, this.zenExitHoldTimer - d * 3.5);
        }
      } else {
        this.zenExitHoldTimer = 0;
      }

      const stepDist = Math.hypot(stepX, stepZ);
      const obstacles = this.getCharacterObstacles(p.scene);
      const canStepPlayer = (nx: number, nz: number): boolean => {
        if (!this.canWalkStatic(p.scene, nx, nz, p.y)) return false;
        const blk = findBlockingCharacter(nx, nz, p.y, obstacles, MIN_CHARACTER_SEPARATION, 'player');
        if (!blk) return true;
        // Anti-stuck escape: if somehow already overlapping an NPC, allow stepping strictly away from them
        const curD = Math.hypot(p.x - blk.x, p.z - blk.z);
        const nxtD = Math.hypot(nx - blk.x, nz - blk.z);
        return curD < MIN_CHARACTER_SEPARATION - 0.01 && nxtD > curD + 0.001;
      };

      const fullX = p.x + stepX, fullZ = p.z + stepZ;
      if (canStepPlayer(fullX, fullZ)) {
        p.x = fullX;
        p.z = fullZ;
        p.y = this.getElevationAtCurrent(p.x, p.z, p.scene);
      } else {
        // Check if a character is what blocked us -> smooth circular shoulder-slide along their perimeter!
        const blocker = findBlockingCharacter(fullX, fullZ, p.y, obstacles, MIN_CHARACTER_SEPARATION, 'player');
        let slid = false;
        if (blocker && stepDist > 1e-5) {
          const rx = p.x - blocker.x;
          const rz = p.z - blocker.z;
          const rLen = Math.hypot(rx, rz);
          if (rLen > 1e-4) {
            const nxDir = rx / rLen;
            const nzDir = rz / rLen;
            const tx = -nzDir;
            const tz = nxDir;
            const proj = stepX * tx + stepZ * tz;
            // Only slide smoothly when walking slightly off-center (dead-center straight bumps solidly!)
            if (Math.abs(proj) > stepDist * 0.16) {
              const sx = p.x + tx * proj;
              const sz = p.z + tz * proj;
              if (canStepPlayer(sx, sz)) {
                p.x = sx;
                p.z = sz;
                p.y = this.getElevationAtCurrent(p.x, p.z, p.scene);
                slid = true;
              }
            }
          }
          // Politely cue an idling wandering villager to stroll aside if Pip keeps bumping them
          if (!slid && p.scene === 'island') {
            const vBlk = villagers.find((v) => v.id === blocker.id);
            if (vBlk && this.getVillagerWanderRadius(vBlk) > 0 && vBlk.animTimer <= 0 && vBlk.pauseTimer > 0.32) {
              vBlk.pauseTimer = 0.32;
            }
          }
        }
        if (!slid) {
          const pushDx = Math.abs(mx) >= Math.abs(mz) ? Math.sign(mx) : 0;
          const pushDz = Math.abs(mz) > Math.abs(mx) ? Math.sign(mz) : 0;
          const pushAlign = mx * pushDx + mz * pushDz;
          const gripBoulder =
            !isHome && p.scene === 'island' && pushAlign >= 0.76
              ? this.findWalkPushedBoulder(p.x, p.z, pushDx, pushDz)
              : null;

          if (gripBoulder) {
            // Press snugly up to the boulder face (eliminates sprint/low-FPS gap) and grip instead of butter-sliding off on slight stick tilts!
            const fwdX = pushDx !== 0 ? stepX : 0;
            const fwdZ = pushDz !== 0 ? stepZ : 0;
            for (const frac of [0.5, 0.25, 0.1]) {
              if (canStepPlayer(p.x + fwdX * frac, p.z + fwdZ * frac)) {
                p.x += fwdX * frac;
                p.z += fwdZ * frac;
                p.y = this.getElevationAtCurrent(p.x, p.z, p.scene);
                break;
              }
            }
            // Gently self-center onto the boulder face so analog-stick pushes within ±40° feel rock-solid!
            const targetCenterX = gripBoulder.x + 0.5;
            const targetCenterZ = gripBoulder.z + 0.5;
            const centerPull = 1.85 * d;
            if (pushDx !== 0) {
              const dzCenter = targetCenterZ - p.z;
              const adjZ = Math.sign(dzCenter) * Math.min(Math.abs(dzCenter), centerPull) + stepZ * 0.12;
              if (canStepPlayer(p.x, p.z + adjZ)) { p.z += adjZ; p.y = this.getElevationAtCurrent(p.x, p.z, p.scene); }
            } else {
              const dxCenter = targetCenterX - p.x;
              const adjX = Math.sign(dxCenter) * Math.min(Math.abs(dxCenter), centerPull) + stepX * 0.12;
              if (canStepPlayer(p.x + adjX, p.z)) { p.x += adjX; p.y = this.getElevationAtCurrent(p.x, p.z, p.scene); }
            }
          } else {
            if (canStepPlayer(p.x + stepX, p.z)) { p.x += stepX; p.y = this.getElevationAtCurrent(p.x, p.z, p.scene); }
            if (canStepPlayer(p.x, p.z + stepZ)) { p.z += stepZ; p.y = this.getElevationAtCurrent(p.x, p.z, p.scene); }
          }
        }
      }

      // Tactile walk-push against Paw-Boulders (wide shoulder contact + ±40° stick grip + instant creak feedback!)
      if (this.boulderBlockedToastCd > 0) this.boulderBlockedToastCd = Math.max(0, this.boulderBlockedToastCd - d);
      if (!isHome && p.scene === 'island' && this.activeWorld?.spec.challengeKind === 'boulder_plates' && !this.boulderPuzzleLocked) {
        const pushDx = Math.abs(mx) >= Math.abs(mz) ? Math.sign(mx) : 0;
        const pushDz = Math.abs(mz) > Math.abs(mx) ? Math.sign(mz) : 0;
        const pushAlign = mx * pushDx + mz * pushDz;
        const pushedBoulder = pushAlign >= 0.76 ? this.findWalkPushedBoulder(p.x, p.z, pushDx, pushDz) : null;
        if (pushedBoulder) {
          if (this.boulderPushTargetId !== pushedBoulder.id) {
            this.boulderPushTargetId = pushedBoulder.id;
            this.boulderPushHold = 0;
          }
          this.boulderPushHold += d;
          pushedBoulder.pulseTimer = Math.max(pushedBoulder.pulseTimer ?? 0, 0.08);
          if (p.animTimer <= 0.02) {
            p.animState = 'interact';
            p.animTimer = 0.12;
          }
          if (this.boulderPushHold >= 0.20) {
            this.boulderPushHold = 0;
            if (!this.tryPushBoulder(pushedBoulder, pushDx, pushDz) && this.boulderBlockedToastCd <= 0) {
              this.boulderBlockedToastCd = 1.25;
              this.toast('Blocked! Push from another side or tap Reset', 'warn', 'ui_click');
            }
          }
        } else {
          this.boulderPushHold = Math.max(0, this.boulderPushHold - d * 3.0);
          if (this.boulderPushHold <= 0) this.boulderPushTargetId = null;
        }
      }

      const actualSpeed = d > 1e-5 ? Math.hypot(p.x - prevX, p.z - prevZ) / d : 0;
      this.playerVelX = d > 1e-5 ? (p.x - prevX) / d : 0;
      this.playerVelZ = d > 1e-5 ? (p.z - prevZ) / d : 0;
      this.playerGroundSpeed = actualSpeed;
      this.playerSpeedRatio = actualSpeed > 0.05 ? speedRatio : 0;
      // Stride-synced per-surface procedural footstep foley & colored dust/splash puffs!
      if (actualSpeed > 0.12) {
        const strideMeters = isSprinting ? 0.68 : isCreeping ? 0.92 : 0.78;
        this.footstepAccum += actualSpeed * d;
        if (this.footstepAccum >= strideMeters) {
          this.footstepAccum -= strideMeters;
          const pierX = this.activeWorld ? this.activeWorld.pierX : HOME_PIER.pierX;
          const pierZ = this.activeWorld ? this.activeWorld.pierZ : HOME_PIER.pierZ;
          const mat = sampleSurfaceMaterial({
            scene: p.scene,
            isHome,
            isSwimming: this.swimming,
            isOnPier: p.scene === 'island' && isOnPierDeck(p.x, p.z, pierX, pierZ),
            x: p.x,
            z: p.z,
            grid: this.getActiveGrid(p.scene),
            field: this.getActiveTerrainField(),
            terraforming: isHome ? this.getActiveTerraforming() : null
          });
          this.events.push({ type: 'step_foley', material: mat, x: p.x, y: p.y, z: p.z });
          if (actualSpeed > 1.35 && !isIndoorScene(p.scene)) {
            this.burst('dust', p.x, p.y + 0.08, p.z, getSurfacePuffColor(mat));
          }
        }
      }
      if (actualSpeed > 0.05 && (this.moveSaveT += d) >= 0.65) {
        this.moveSaveT = 0;
        this.dirty = true;
      }
      if (p.animTimer <= 0) p.animState = actualSpeed > 0.05 ? 'walk' : 'idle';

      // Intentional walk-into-door entry (Home Island) & walk-out-exit (Interiors):
      // Requires standing squarely on the door threshold AND holding movement straight into/out of it
      // (so strolling past a door sideways NEVER grabs you, while purposefully walking in/out feels effortless!)
      if (this.doorTransitionCooldown <= 0 && !this.zenRakeActive && mag >= 0.45) {
        if (p.scene === 'island' && isHome && !this.activeDream) {
          let pushingDoor: BuildingInstance | null = null;
          if (mz <= -0.58) {
            for (const b of ISLAND_BUILDINGS) {
              const doorCx = b.doorTile.x + 0.5;
              const wallZ = b.originZ + b.depth;
              if (Math.abs(p.x - doorCx) <= 0.68 && p.z >= wallZ - 0.1 && p.z <= wallZ + 0.62) {
                pushingDoor = b;
                break;
              }
            }
          }
          if (pushingDoor) {
            this.doorPushTimer += d;
            if (this.doorPushTimer >= 0.24) {
              this.doorPushTimer = 0;
              this.enterBuilding(pushingDoor.kind);
              return;
            }
          } else {
            this.doorPushTimer = Math.max(0, this.doorPushTimer - d * 4.5);
          }
        } else if (isIndoorScene(p.scene)) {
          const exitTiles = getExitTilesForScene(p.scene);
          const g = getGridForScene(p.scene);
          const minExitX = exitTiles.reduce((m, t) => Math.min(m, t.x), Infinity);
          const maxExitX = exitTiles.reduce((m, t) => Math.max(m, t.x + 1), -Infinity);
          const onExitThreshold = p.x >= minExitX - 0.12 && p.x <= maxExitX + 0.12 && p.z >= g.depth - 0.90;
          if (onExitThreshold && mz >= 0.58) {
            this.doorPushTimer += d;
            if (this.doorPushTimer >= 0.22) {
              this.doorPushTimer = 0;
              this.exitBuilding();
              return;
            }
          } else {
            this.doorPushTimer = Math.max(0, this.doorPushTimer - d * 4.5);
          }
        }
      } else {
        this.doorPushTimer = Math.max(0, this.doorPushTimer - d * 4.5);
      }
    } else {
      this.boulderPushHold = 0;
      this.boulderPushTargetId = null;
      this.zenExitHoldTimer = Math.max(0, this.zenExitHoldTimer - d * 3.5);
      this.doorPushTimer = Math.max(0, this.doorPushTimer - d * 4.5);
      this.playerVelX = 0;
      this.playerVelZ = 0;
      this.playerGroundSpeed = 0;
      this.playerSpeedRatio = 0;
      if (p.animTimer <= 0) p.animState = 'idle';
    }

    if (p.scene !== 'island') return;

    // Live interactive Zen Garden trailing-rake walk carving on Home Island!
    if (this.zenRakeActive) {
      if (!isHome || this.swimming || !isPointInZenGarden(p.x, p.z, 1.15)) {
        this.zenRakeActive = false;
        this.zenExitHoldTimer = 0;
      } else {
        const trailX = Math.max(HOME_ZEN_GARDEN.minX + 0.16, Math.min(HOME_ZEN_GARDEN.maxX - 0.16, p.x - Math.sin(p.yaw) * 0.78));
        const trailZ = Math.max(HOME_ZEN_GARDEN.minZ + 0.16, Math.min(HOME_ZEN_GARDEN.maxZ - 0.16, p.z - Math.cos(p.yaw) * 0.78));
        const rakeDist = Math.hypot(trailX - this.zenLastRakeX, trailZ - this.zenLastRakeZ);
        if (rakeDist >= 0.16) {
          this.rakeZenSegmentWorld(this.zenLastRakeX, this.zenLastRakeZ, trailX, trailZ, now);
          this.zenLastRakeX = trailX;
          this.zenLastRakeZ = trailZ;
        }
      }
    }

    // Exploration island live puzzle mechanics
    if (!isHome && this.activeWorld) {
      const ck = this.activeWorld.spec.challengeKind;

      // 1. Melody Chimes auto-demo once Pip actually enters the courtyard (all bells framed on camera!)
      if (ck === 'melody_chimes') {
        if (!this.melodyAutoDemoDone && !this.expChest?.unlocked) {
          const pm = this.activeWorld.puzzleMeta;
          if (near(pm.courtyardX + 0.5, pm.courtyardZ + 0.5, p.x, p.z, 3.8)) {
            this.melodyAutoDemoDone = true;
            this.startMelodyDemo(0.45);
          }
        }
        if (this.melodyDemoPlaying) {
          this.melodyDemoTimer -= d;
          if (this.melodyDemoTimer <= 0) {
            if (this.melodyDemoStep < this.melodyOrder.length) {
              const idx = this.melodyOrder[this.melodyDemoStep++];
              const bell = this.expChallengeNodes.find((n) => n.kind === 'melody_bell' && n.index === idx);
              if (bell) {
                bell.pulseTimer = 0.70;
                this.events.push({ type: 'sfx', name: `note_${(bell.noteIndex ?? idx) % 5}` as SfxName });
                this.burst('stars', bell.x + 0.5, bell.elevation + 1.4, bell.z + 0.5);
              }
              this.melodyDemoTimer = 0.78;
            } else {
              this.melodyDemoPlaying = false;
              this.toast('🔔 Echo the melody!', 'info');
            }
          }
        }
      }

      // 2. Musical Star-Shard Trail walk-over pickup
      if (ck === 'star_trails') {
        for (const n of this.expChallengeNodes) {
          if (n.kind === 'star_shard' && !n.activated && near(n.x + 0.5, n.z + 0.5, p.x, p.z, 1.2) && Math.abs(n.elevation - p.y) <= 0.7) {
            this.collectStarShard(n);
          }
        }
      }

      // 3. Buried Relic Hot-and-Cold Sniff Radar
      if (ck === 'dig_relics' && !this.expChest?.unlocked) {
        let bestDist = Infinity;
        let bx = 0, bz = 0;
        for (const spot of this.expDigSpots) {
          if (spot.dug) continue;
          const spotY = this.getElevationAtCurrent(spot.x + 0.5, spot.z + 0.5, 'island');
          const dist = Math.hypot(spot.x + 0.5 - p.x, spot.z + 0.5 - p.z, (spotY - p.y) * 3.0);
          if (dist < bestDist) { bestDist = dist; bx = spot.x + 0.5; bz = spot.z + 0.5; }
        }
        if (bestDist < 12) {
          this.radarProximity = Math.max(0, Math.min(1, 1 - bestDist / 12));
          this.radarNearest = { x: bx, z: bz };
          this.radarBeepTimer -= d;
          if (this.radarProximity >= 0.22 && this.radarBeepTimer <= 0) {
            this.events.push({ type: 'sfx', name: 'radar_ping' });
            this.radarBeepTimer = Math.max(0.35, 1.4 - this.radarProximity * 1.0);
          }
        } else {
          this.radarProximity = 0;
        }
      }
    }

    const field = this.getActiveTerrainField();
    const grid = this.getActiveGrid('island');
    const period = getGameTime(s.clock, now).period;
    const isSafeDryVillagerStep = (nx: number, nz: number) => {
      const tile = getTile(grid, Math.floor(nx), Math.floor(nz));
      if (tile?.kind === 'bridge' || tile?.kind === 'ramp') return true;
      return field.sampleWaterHabitat(nx, nz) === null && field.sampleLandClearance(nx, nz) >= 0.36;
    };
    const isDoorRestTile = (tx: number, tz: number) =>
      isHome && ISLAND_BUILDINGS.some((b) => Math.abs(b.doorTile.x - tx) <= 1 && b.doorTile.z === tz);
    const turnYawSmooth = (cur: number, desired: number, speed: number) => {
      const diff = wrapAngleRad(desired - cur);
      return wrapAngleRad(cur + diff * Math.min(1, d * speed));
    };

    for (const v of villagers) {
      if (v.animTimer > 0 && (v.animTimer = Math.max(0, v.animTimer - d)) === 0) v.animState = 'idle';
      if ((v.toolSwingTimer ?? 0) > 0) {
        v.toolSwingTimer = Math.max(0, (v.toolSwingTimer ?? 0) - d);
        if (v.toolSwingTimer === 0) v.toolAction = 'none';
      }
      const cd = this.npcReplanCooldown.get(v.id) ?? 0;
      if (cd > 0) this.npcReplanCooldown.set(v.id, Math.max(0, cd - d));

      const def = isHome ? getVillagerDef(v.id) : null;
      const recruitedDef = isHome && !def ? s.recruitedVillagers.find((rv) => rv.id === v.id) ?? null : null;
      const expDef = !isHome ? this.expNpcMap.get(v.id) : null;
      const homeX = def ? def.homeTile.x : (recruitedDef ? recruitedDef.homeX : (expDef?.homeX ?? Math.floor(v.x)));
      const homeZ = def ? def.homeTile.z : (recruitedDef ? recruitedDef.homeZ : (expDef?.homeZ ?? Math.floor(v.z)));
      const wanderR = def ? def.wanderRadius : recruitedDef ? 5 : (expDef ? 3 : 0);

      if (wanderR <= 0) {
        this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
        if (near(p.x, p.z, v.x, v.z, 3.5)) v.yaw = turnYawSmooth(v.yaw, Math.atan2(p.x - v.x, p.z - v.z), 8);
        // Subtle ambient life badges for stationary shopkeepers / curators / island hosts
        const clk = (this.npcIdleBadgeClock.get(v.id) ?? (v.x * 0.7 % 7)) + d;
        this.npcIdleBadgeClock.set(v.id, clk);
        const mod = clk % 11.5;
        if (mod < 2.6) {
          v.thoughtEmoji = def?.role === 'curator' ? '🦴' : def?.role === 'shopkeeper' ? '🛍️' : period === 'night' ? '✨' : '☕';
        } else {
          v.thoughtEmoji = null;
        }
        continue;
      }

      let needs = this.npcNeeds.get(v.id);
      if (!needs) {
        needs = createInitialVillagerNeeds(v.id);
        this.npcNeeds.set(v.id, needs);
      }

      const canStandStaticForNpc = (wx: number, wz: number) =>
        Math.abs(this.getElevationAtCurrent(wx, wz, 'island') - v.y) <= 0.48 &&
        this.canWalkStatic('island', wx, wz, v.y) &&
        isSafeDryVillagerStep(wx, wz);

      const canStandStaticElev = (wx: number, wz: number, elev: number) =>
        Math.abs(this.getElevationAtCurrent(wx, wz, 'island') - elev) <= 0.48 &&
        this.canWalkStatic('island', wx, wz, elev) &&
        isSafeDryVillagerStep(wx, wz) &&
        !(isHome ? s.digSpots : this.expDigSpots).some((ds) => !ds.dug && Math.hypot(ds.x + 0.5 - wx, ds.z + 0.5 - wz) < 1.35);

      const collectReservedWaypoints = (): Waypoint[] => {
        const res: Waypoint[] = [];
        for (const [oid, r] of this.npcRoutes) {
          if (oid === v.id) continue;
          for (let k = 0; k < Math.min(4, r.length); k++) res.push(r[k]);
        }
        return res;
      };

      const plotFreshWander = (): boolean => {
        this.clearVillagerActivity(v, false);
        const obstacles = this.getCharacterObstacles('island');
        const planned = pickClearWanderRoute({
          homeX,
          homeZ,
          curX: v.x,
          curZ: v.z,
          elevation: v.y,
          wanderRadius: wanderR,
          gridW: grid.width,
          gridD: grid.depth,
          rnd: this.rnd,
          canStandStatic: canStandStaticForNpc,
          isForbiddenRestTile: isDoorRestTile,
          obstacles,
          excludeId: v.id,
          reservedWaypoints: collectReservedWaypoints()
        });
        if (planned) {
          v.targetX = planned.targetX;
          v.targetZ = planned.targetZ;
          v.activity = 'stroll';
          v.activityPhase = 'travel';
          this.npcRoutes.set(v.id, planned.route);
          this.npcReplanCooldown.set(v.id, 0.35);
          return true;
        }
        this.npcRoutes.delete(v.id);
        return false;
      };

      const startAutonomousGoal = (): boolean => {
        const chosen = chooseNextVillagerGoal(v, needs!, homeX, homeZ, wanderR, {
          isHome,
          period,
          grid,
          field,
          placedFurniture: s.placedFurniture,
          trees,
          flowers: isHome ? this.getActiveFlowers() : [],
          critters,
          landmark: this.activeWorld?.landmark ?? null,
          villagers,
          player: p,
          canStandStatic: canStandStaticElev,
          rnd: this.rnd,
          activeGoals: this.npcGoals,
          lastActivityById: this.npcLastActivity
        });
        if (!chosen) return false;

        const alreadyNear = Math.hypot(chosen.approachX - v.x, chosen.approachZ - v.z) < 0.32;
        let route: Waypoint[] | null = alreadyNear ? [{ x: chosen.approachX, z: chosen.approachZ }] : null;
        if (!route) {
          const obstacles = this.getCharacterObstacles('island');
          route = planNpcRoute({
            startX: v.x,
            startZ: v.z,
            goalX: chosen.approachX,
            goalZ: chosen.approachZ,
            elevation: v.y,
            gridW: grid.width,
            gridD: grid.depth,
            canStandStatic: canStandStaticForNpc,
            obstacles,
            excludeId: v.id,
            reservedWaypoints: collectReservedWaypoints(),
            maxSearchPad: 10
          });
        }
        if (!route || route.length === 0) return false;

        this.npcGoals.set(v.id, chosen);
        this.npcRoutes.set(v.id, route);
        this.npcReplanCooldown.set(v.id, 0.35);
        v.targetX = chosen.approachX;
        v.targetZ = chosen.approachZ;
        v.activity = chosen.kind;
        v.activityPhase = 'travel';
        v.activityLabel = chosen.label;
        v.activityTimer = chosen.performDuration;
        v.heldTool = chosen.kind === 'chase_critter'
          ? 'critter_net'
          : chosen.kind === 'fish_shore'
            ? 'fishing_rod'
            : chosen.kind === 'tend_flower'
              ? 'watering_can'
              : null;
        v.toolAction = 'none';
        v.toolSwingTimer = 0;
        v.fishingPhase = 'idle';
        v.isCreeping = false;
        v.thoughtEmoji = null;
        v.chatPartnerId = chosen.partnerId ?? null;
        return true;
      };

      const enterPerformPhase = (goal: VillagerRoutineGoal) => {
        goal.phase = 'perform';
        goal.performElapsed = 0;
        this.npcRoutes.delete(v.id);
        this.npcProgress.delete(v.id);
        this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
        v.activityPhase = 'perform';
        v.activityTimer = goal.performDuration;
        v.isCreeping = false;
        v.animState = 'idle';
        v.animTimer = 0;
        v.thoughtEmoji = getActivityEmoji(goal.kind, period);

        if (goal.kind === 'sit_bench' && goal.seatX !== undefined && goal.seatY !== undefined && goal.seatZ !== undefined) {
          goal.unseatX = v.x;
          goal.unseatZ = v.z;
          v.x = goal.seatX;
          v.y = goal.seatY;
          v.z = goal.seatZ;
          v.yaw = goal.seatYaw ?? v.yaw;
          v.sitting = true;
          v.seatFurnitureUid = goal.furnitureUid ?? null;
          v.animState = 'idle';
          v.animTimer = 0;
        } else if (goal.kind === 'fish_shore' && goal.waterX !== undefined && goal.waterZ !== undefined) {
          v.heldTool = 'fishing_rod';
          v.bobberX = goal.waterX;
          v.bobberY = goal.waterY ?? 0;
          v.bobberZ = goal.waterZ;
          v.yaw = Math.atan2(goal.waterX - v.x, goal.waterZ - v.z);
          v.toolAction = 'fishing_cast';
          v.toolActionDuration = v.toolSwingTimer = 0.52;
          v.fishingPhase = 'casting';
          v.animState = 'idle';
          v.animTimer = 0;
          goal.actionPulseTimer = 0.55;
        } else if (goal.kind === 'chase_critter') {
          v.heldTool = 'critter_net';
          v.isCreeping = true;
          goal.actionPulseTimer = 0.75;
        } else if (goal.kind === 'chat_neighbor' && goal.partnerId) {
          const partner = villagers.find((o) => o.id === goal.partnerId);
          if (partner && !partner.sitting && Math.hypot(partner.x - v.x, partner.z - v.z) < 2.8) {
            const pGoal = this.npcGoals.get(partner.id);
            if (!pGoal || pGoal.kind === 'stroll') {
              const partnerChat: VillagerRoutineGoal = {
                kind: 'chat_neighbor',
                phase: 'perform',
                approachX: partner.x,
                approachZ: partner.z,
                faceX: v.x,
                faceZ: v.z,
                performDuration: goal.performDuration,
                performElapsed: 0,
                partnerId: v.id,
                actionPulseTimer: 0.9,
                actionTriggered: false,
                label: 'catching up with a neighbor'
              };
              this.npcGoals.set(partner.id, partnerChat);
              this.npcRoutes.delete(partner.id);
              partner.pauseTimer = 0;
              partner.activity = 'chat_neighbor';
              partner.activityPhase = 'perform';
              partner.activityLabel = partnerChat.label;
              partner.thoughtEmoji = '💬';
              partner.chatPartnerId = v.id;
            }
          }
        }
      };

      const activeGoal = this.npcGoals.get(v.id);
      tickVillagerNeeds(needs, activeGoal?.kind ?? v.activity, activeGoal?.phase === 'perform', d);

      // 1. PERFORMING AN AUTONOMOUS DAILY ACTIVITY
      if (activeGoal && activeGoal.phase === 'perform') {
        this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
        activeGoal.performElapsed += d;
        activeGoal.actionPulseTimer -= d;
        v.activityTimer = Math.max(0, activeGoal.performDuration - activeGoal.performElapsed);

        if (activeGoal.kind === 'sit_bench') {
          const stillThere = isHome && s.placedFurniture.some((f) => f.uid === activeGoal.furnitureUid && f.scene === 'island');
          if (!stillThere) {
            this.clearVillagerActivity(v, false);
            v.pauseTimer = 0.8;
            continue;
          }
          v.sitting = true;
          v.x = activeGoal.seatX!;
          v.y = activeGoal.seatY!;
          v.z = activeGoal.seatZ!;
          v.yaw = activeGoal.seatYaw ?? v.yaw;
          v.animState = 'idle';
          v.thoughtEmoji = getActivityEmoji('sit_bench', period);
        } else if (activeGoal.kind === 'fish_shore') {
          if (v.animTimer <= 0) v.animState = 'idle';
          // Guard: if somehow bumped onto wet shoreline, wrap up fishing peacefully instead of standing in water
          if (field.sampleWaterHabitat(v.x, v.z) !== null || field.sampleLandClearance(v.x, v.z) < 0.25) {
            this.clearVillagerActivity(v, false);
            v.animState = 'idle';
            v.pauseTimer = 0.6;
            continue;
          }
          v.yaw = turnYawSmooth(v.yaw, Math.atan2(activeGoal.faceX - v.x, activeGoal.faceZ - v.z), 7);
          if (v.fishingPhase === 'casting' && (v.toolSwingTimer ?? 0) <= 0) {
            v.fishingPhase = 'waiting';
            activeGoal.actionPulseTimer = 2.6 + this.rnd() * 2.4;
          } else if (activeGoal.performDuration - activeGoal.performElapsed <= 0.65 && !activeGoal.actionTriggered) {
            activeGoal.actionTriggered = true;
            v.fishingPhase = 'idle';
            v.toolAction = 'fishing_reel';
            v.toolActionDuration = v.toolSwingTimer = 0.54;
            v.thoughtEmoji = '✨';
          } else if (activeGoal.actionPulseTimer <= 0 && (v.fishingPhase === 'waiting' || v.fishingPhase === 'nibbling')) {
            if (v.fishingPhase === 'waiting') {
              v.fishingPhase = 'nibbling';
              v.thoughtEmoji = '🐟';
              activeGoal.actionPulseTimer = 1.1;
            } else {
              v.fishingPhase = 'waiting';
              v.thoughtEmoji = '🎣';
              activeGoal.actionPulseTimer = 2.8 + this.rnd() * 2.5;
            }
          }
        } else if (activeGoal.kind === 'chase_critter') {
          const liveCritter = activeGoal.critterUid ? critters.find((c) => c.uid === activeGoal.critterUid) : null;
          if (liveCritter) {
            activeGoal.faceX = liveCritter.x;
            activeGoal.faceZ = liveCritter.z;
          }
          v.yaw = turnYawSmooth(v.yaw, Math.atan2(activeGoal.faceX - v.x, activeGoal.faceZ - v.z), 8);
          if (!activeGoal.actionTriggered && activeGoal.actionPulseTimer <= 0) {
            activeGoal.actionTriggered = true;
            v.isCreeping = false;
            v.toolAction = 'net_swing';
            v.toolActionDuration = v.toolSwingTimer = 0.56;
            v.animState = 'interact';
            v.animTimer = 0.56;
            v.thoughtEmoji = '😆';
            // Purely playful swoop — NEVER removes the critter so players keep 100% of island critters!
          } else if (activeGoal.actionTriggered && (v.toolSwingTimer ?? 0) <= 0 && v.animTimer <= 0) {
            v.animState = 'happy_wiggle';
            v.animTimer = 0.7;
          }
        } else if (activeGoal.kind === 'chat_neighbor') {
          const partner = activeGoal.partnerId ? villagers.find((o) => o.id === activeGoal.partnerId) : null;
          if (!partner || Math.hypot(partner.x - v.x, partner.z - v.z) > 3.2) {
            this.clearVillagerActivity(v, true);
            v.pauseTimer = 0.9;
            continue;
          }
          v.yaw = turnYawSmooth(v.yaw, Math.atan2(partner.x - v.x, partner.z - v.z), 7);
          if (activeGoal.actionPulseTimer <= 0) {
            activeGoal.actionPulseTimer = 1.9 + this.rnd() * 1.4;
            v.animState = this.rnd() < 0.55 ? 'happy_wiggle' : 'interact';
            v.animTimer = 0.75;
            const chatIcons = ['💬', '🎵', '🐾', '❤️'];
            v.thoughtEmoji = chatIcons[Math.floor(this.rnd() * chatIcons.length)];
          }
        } else {
          // warm_fire, admire_zen, inspect_nature, window_shop, plaza_stretch
          v.yaw = turnYawSmooth(v.yaw, Math.atan2(activeGoal.faceX - v.x, activeGoal.faceZ - v.z), 6);
          if (activeGoal.actionPulseTimer <= 0) {
            activeGoal.actionPulseTimer = activeGoal.kind === 'plaza_stretch' ? 1.65 : 2.6 + this.rnd() * 1.8;
            if (activeGoal.kind === 'plaza_stretch') {
              v.animState = this.rnd() < 0.55 ? 'happy_wiggle' : 'interact';
              v.animTimer = 0.8;
              v.thoughtEmoji = this.rnd() < 0.5 ? '🎵' : '💪';
            } else if (activeGoal.kind === 'warm_fire') {
              v.animState = 'interact';
              v.animTimer = 0.65;
              v.thoughtEmoji = this.rnd() < 0.6 ? '🔥' : '☕';
            } else if (activeGoal.kind === 'sing_plaza') {
              v.animState = 'happy_wiggle';
              v.animTimer = 0.85;
              v.thoughtEmoji = this.rnd() < 0.5 ? '🎶' : '🎵';
            } else if (activeGoal.kind === 'tend_flower') {
              v.heldTool = 'watering_can';
              v.toolAction = 'water_pour';
              v.toolActionDuration = v.toolSwingTimer = 0.62;
              v.animState = 'interact';
              v.animTimer = 0.62;
              v.thoughtEmoji = '🌷';
            } else {
              v.animState = this.rnd() < 0.5 ? 'happy_wiggle' : 'interact';
              v.animTimer = 0.65;
            }
          }
        }

        if (activeGoal.performElapsed >= activeGoal.performDuration) {
          this.clearVillagerActivity(v, true);
          v.pauseTimer = 0.9 + this.rnd() * 1.4;
          if (v.animTimer <= 0) v.animState = 'idle';
        }
        continue;
      }

      // 2. SHORT BREATHER BETWEEN ACTIVITIES
      if (v.pauseTimer > 0) {
        this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
        v.pauseTimer = Math.max(0, v.pauseTimer - d);
        if (v.pauseTimer === 0) {
          if (!startAutonomousGoal() && !plotFreshWander()) {
            v.pauseTimer = 1.2 + this.rnd() * 1.5;
          }
        }
        if (v.animTimer <= 0) v.animState = 'idle';
        continue;
      }

      // 3. TRAVELING TO TARGET (supports both autonomous daily-routine goals AND externally set targets!)
      let route = this.npcRoutes.get(v.id);
      if (!route || route.length === 0) {
        const distGoal = Math.hypot(v.targetX - v.x, v.targetZ - v.z);
        if (distGoal < 0.24) {
          if (activeGoal) {
            enterPerformPhase(activeGoal);
          } else {
            v.pauseTimer = 1.4 + this.rnd() * 2.2;
            this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
            if (v.animTimer <= 0) v.animState = 'idle';
          }
          continue;
        }
        const obstacles = this.getCharacterObstacles('island');
        const replanned = planNpcRoute({
          startX: v.x,
          startZ: v.z,
          goalX: v.targetX,
          goalZ: v.targetZ,
          elevation: v.y,
          gridW: grid.width,
          gridD: grid.depth,
          canStandStatic: canStandStaticForNpc,
          obstacles,
          excludeId: v.id,
          reservedWaypoints: collectReservedWaypoints(),
          maxSearchPad: activeGoal ? 10 : 6
        });
        if (replanned && replanned.length > 0) {
          route = replanned;
          this.npcRoutes.set(v.id, route);
        } else if (!plotFreshWander()) {
          v.pauseTimer = 1.2 + this.rnd() * 1.8;
          this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
          if (v.animTimer <= 0) v.animState = 'idle';
          continue;
        } else {
          route = this.npcRoutes.get(v.id)!;
        }
      }

      // Advance past reached intermediate waypoints
      while (route.length > 0 && Math.hypot(route[0].x - v.x, route[0].z - v.z) < 0.18) {
        route.shift();
      }
      if (route.length === 0) {
        this.npcRoutes.delete(v.id);
        if (activeGoal) {
          enterPerformPhase(activeGoal);
        } else {
          v.pauseTimer = 1.4 + this.rnd() * 2.2;
          this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
          if (v.animTimer <= 0) v.animState = 'idle';
        }
        continue;
      }

      // If sneaking up on a critter with a net, engage cute slow creep-walk for the final 2.3 meters!
      if (activeGoal?.kind === 'chase_critter') {
        const distGoal = Math.hypot(v.targetX - v.x, v.targetZ - v.z);
        v.isCreeping = distGoal < 2.35;
      } else {
        v.isCreeping = false;
      }

      // Proactive lookahead scan: if Pip or another NPC steps into our plotted route, re-plot around them!
      const liveObstacles = this.getCharacterObstacles('island');
      const blockerAhead = isRouteBlockedAhead(v.x, v.z, v.y, route, liveObstacles, v.id, 1.08, NPC_LOOKAHEAD_DIST);
      if (blockerAhead && (this.npcReplanCooldown.get(v.id) ?? 0) <= 0) {
        this.npcReplanCooldown.set(v.id, 0.35);
        const goalStillClear = isClearOfCharacters(v.targetX, v.targetZ, v.y, liveObstacles, 1.35, v.id);
        const detour = goalStillClear
          ? planNpcRoute({
              startX: v.x,
              startZ: v.z,
              goalX: v.targetX,
              goalZ: v.targetZ,
              elevation: v.y,
              gridW: grid.width,
              gridD: grid.depth,
              canStandStatic: canStandStaticForNpc,
              obstacles: liveObstacles,
              excludeId: v.id,
              reservedWaypoints: collectReservedWaypoints(),
              maxSearchPad: activeGoal ? 10 : 6
            })
          : null;

        if (detour && detour.length > 0) {
          route = detour;
          this.npcRoutes.set(v.id, route);
        } else if (plotFreshWander()) {
          route = this.npcRoutes.get(v.id)!;
        } else {
          // Boxed in briefly: pause politely and face the character rather than bumping!
          this.clearVillagerActivity(v, false);
          v.pauseTimer = 0.8 + this.rnd() * 0.9;
          v.yaw = Math.atan2(blockerAhead.x - v.x, blockerAhead.z - v.z);
          this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
          if (v.animTimer <= 0) v.animState = 'idle';
          continue;
        }
      }

      const wp = route[0];
      const wpDist = Math.hypot(wp.x - v.x, wp.z - v.z);
      const walkSpeed = v.isCreeping ? 0.88 : 1.45;
      const st = Math.min(wpDist, walkSpeed * d);
      const steered = computeSteeredDirection(v.x, v.z, v.y, wp.x, wp.z, liveObstacles, v.id);

      const tryStepAngles = [0, 0.42, -0.42, 0.88, -0.88];
      let moved = false;
      let usedAngleIdx = 0;
      const baseAng = Math.atan2(steered.dx, steered.dz);
      const prevVx = v.x, prevVz = v.z;

      for (let ai = 0; ai < tryStepAngles.length; ai++) {
        const ang = baseAng + tryStepAngles[ai];
        const nx = v.x + Math.sin(ang) * st;
        const nz = v.z + Math.cos(ang) * st;
        if (this.canWalkTo('island', nx, nz, v.y, v.id) && isSafeDryVillagerStep(nx, nz)) {
          v.x = nx;
          v.z = nz;
          v.y = this.getElevationAtCurrent(nx, nz, 'island');
          v.yaw = turnYawSmooth(v.yaw, ang, 10);
          if (v.animTimer <= 0) v.animState = 'walk';
          moved = true;
          usedAngleIdx = ai;
          break;
        }
      }

      // Travel progress & wall-oscillation watchdog: prevents NPCs from ever grinding into walls/benches/trees!
      let prog = this.npcProgress.get(v.id);
      if (!prog) {
        prog = { anchorX: prevVx, anchorZ: prevVz, stallTime: 0, deflectTime: 0, replanCount: 0 };
        this.npcProgress.set(v.id, prog);
      }

      if (moved) {
        this.npcVelocities.set(v.id, { vx: d > 1e-5 ? (v.x - prevVx) / d : 0, vz: d > 1e-5 ? (v.z - prevVz) / d : 0 });
        if (Math.hypot(v.x - prog.anchorX, v.z - prog.anchorZ) >= 0.28) {
          prog.anchorX = v.x;
          prog.anchorZ = v.z;
          prog.stallTime = 0;
          prog.deflectTime = 0;
          prog.replanCount = 0;
        } else {
          prog.stallTime += d;
          prog.deflectTime = usedAngleIdx > 0 ? prog.deflectTime + d : Math.max(0, prog.deflectTime - d * 2);
        }
      } else {
        this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
        prog.stallTime += d * 2.5;
        prog.deflectTime += d * 2.5;
      }

      const isStalledOrScraping = !moved || prog.stallTime >= 0.72 || prog.deflectTime >= 0.36;
      if (isStalledOrScraping) {
        prog.anchorX = v.x;
        prog.anchorZ = v.z;
        prog.stallTime = 0;
        prog.deflectTime = 0;
        prog.replanCount++;

        let recovered = false;
        if (prog.replanCount === 1) {
          const freshDetour = planNpcRoute({
            startX: v.x,
            startZ: v.z,
            goalX: v.targetX,
            goalZ: v.targetZ,
            elevation: v.y,
            gridW: grid.width,
            gridD: grid.depth,
            canStandStatic: canStandStaticForNpc,
            obstacles: liveObstacles,
            excludeId: v.id,
            reservedWaypoints: collectReservedWaypoints(),
            maxSearchPad: 14
          });
          if (freshDetour && freshDetour.length > 0) {
            this.npcRoutes.set(v.id, freshDetour);
            this.npcReplanCooldown.set(v.id, 0.45);
            recovered = true;
          }
        }
        if (!recovered) {
          this.npcProgress.delete(v.id);
          if (!plotFreshWander()) {
            this.clearVillagerActivity(v, false);
            v.pauseTimer = 1.0 + this.rnd() * 1.4;
            this.npcVelocities.set(v.id, { vx: 0, vz: 0 });
            if (v.animTimer <= 0) v.animState = 'idle';
          }
        }
      }
    }

    // Hard depenetration safety net: guarantees zero character overlap even after simultaneous steps
    this.resolveCharacterOverlaps(villagers, isSafeDryVillagerStep);

    // Zero-clip critter simulation synced to exact continuous sculpted waterlines & dry-land clearance!
    const isLandObstacleFree = (nx: number, nz: number) => {
      const tx = Math.floor(nx), tz = Math.floor(nz);
      if (isHome && isTileInsideBuilding(tx, tz)) return false;
      if (trees.some((t) => Math.hypot(t.x + 0.5 - nx, t.z + 0.5 - nz) < 0.78)) return false;
      if (rocks.some((r) => Math.hypot(r.x + 0.5 - nx, r.z + 0.5 - nz) < 0.74)) return false;
      return true;
    };

    const findNearestLandObstacle = (nx: number, nz: number): { ox: number; oz: number; dist: number; hardR: number; avoidR: number } | null => {
      let best: { ox: number; oz: number; dist: number; hardR: number; avoidR: number } | null = null;
      let bestRatio = 1.0;
      for (let i = 0; i < trees.length; i++) {
        const ox = trees[i].x + 0.5, oz = trees[i].z + 0.5;
        const dist = Math.hypot(nx - ox, nz - oz);
        const avoidR = 1.72;
        if (dist < avoidR && dist / avoidR < bestRatio) {
          bestRatio = dist / avoidR;
          best = { ox, oz, dist, hardR: 0.80, avoidR };
        }
      }
      for (let i = 0; i < rocks.length; i++) {
        const ox = rocks[i].x + 0.5, oz = rocks[i].z + 0.5;
        const dist = Math.hypot(nx - ox, nz - oz);
        const avoidR = 1.54;
        if (dist < avoidR && dist / avoidR < bestRatio) {
          bestRatio = dist / avoidR;
          best = { ox, oz, dist, hardR: 0.76, avoidR };
        }
      }
      if (isHome) {
        for (let i = 0; i < ISLAND_BUILDINGS.length; i++) {
          const b = ISLAND_BUILDINGS[i];
          const cx = Math.max(b.originX, Math.min(b.originX + b.width, nx));
          const cz = Math.max(b.originZ, Math.min(b.originZ + b.depth, nz));
          const dist = Math.hypot(nx - cx, nz - cz);
          const avoidR = 1.15;
          if (dist < avoidR && dist / avoidR < bestRatio) {
            bestRatio = dist / avoidR;
            best = { ox: cx, oz: cz, dist, hardR: 0.28, avoidR };
          }
        }
      }
      return best;
    };

    const wrapAngle = wrapAngleRad;

    const spookedUids = new Set<string>();
    const playerCreepingNow = this.creepActive && p.equippedTool === 'critter_net';
    for (const c of critters) {
      const def = CRITTERS_BY_ID[c.critterId];
      if (!def) continue;
      // Skill-based rare bug skittishness: sprinting/running loudly past skittish critters startles them away!
      // Holding Primary Action with Net (creep-walk) or walking gently (< 1.55 m/s) lets Pip approach stealthily!
      if (
        c.category === 'land_air' &&
        (def.skittishness ?? 0) >= 0.45 &&
        !playerCreepingNow &&
        this.playerGroundSpeed > 2.35 &&
        Math.abs(c.y - p.y) < 1.25
      ) {
        const spookDist = 1.45 + (def.skittishness ?? 0.5) * 1.65;
        if (Math.hypot(c.x - p.x, c.z - p.z) < spookDist) {
          spookedUids.add(c.uid);
          this.burst('dust', c.x, c.y + 0.35, c.z, '#ffe4a3');
          this.toast(`💨 Spooked ${def.name}! Hold Ctrl/Alt (or Net button) to creep slowly!`, 'warn', 'ui_pop');
          continue;
        }
      }
      const bounds = getCritterBounds(c.critterId);
      c.phase += d * (c.airborne ? 2.4 : c.critterId === 'tuxedo_boston_otter' ? 1.55 : 1.3);

      if (c.category === 'water') {
        const isOtter = c.critterId === 'tuxedo_boston_otter';
        const speed = isOtter ? 0.62 : c.habitat === 'ocean' ? 0.42 : 0.34;
        const lookDist = bounds.halfLength + 0.42;
        const minLook = c.habitat === 'ocean' ? 0.55 : 0.32;

        // Gentle organic meander + soft return pull when drifting far from home anchor
        const dxHome = c.homeX - c.x, dzHome = c.homeZ - c.z;
        const distHome = Math.hypot(dxHome, dzHome);
        let turnRate = Math.sin(c.phase * 0.95) * (isOtter ? 0.52 : 0.75);
        if (distHome > (c.habitat === 'ocean' ? 2.1 : 1.85)) {
          const homeAng = Math.atan2(dxHome, dzHome);
          const diff = wrapAngleRad(homeAng - c.yaw);
          turnRate += Math.max(-1.6, Math.min(1.6, diff * 1.4));
        }

        // Proactive 3-feeler shoreline avoidance along sculpted waterClearance field
        const probeClear = (ang: number, dist: number) => {
          const px = c.x + Math.sin(ang) * dist, pz = c.z + Math.cos(ang) * dist;
          const hab = field.sampleWaterHabitat(px, pz);
          if (!hab || !def.habitats.includes(hab)) return 0;
          return field.sampleWaterClearance(px, pz);
        };
        const aheadCl = probeClear(c.yaw, lookDist);
        const leftCl = probeClear(c.yaw + 0.68, lookDist);
        const rightCl = probeClear(c.yaw - 0.68, lookDist);
        if (aheadCl < minLook) {
          turnRate = leftCl >= rightCl ? 2.45 : -2.45;
        } else if (Math.abs(leftCl - rightCl) > 0.14) {
          turnRate += (leftCl > rightCl ? 0.9 : -0.9);
        }

        const nextYaw = c.yaw + turnRate * d;
        const nx = c.x + Math.sin(nextYaw) * speed * d;
        const nz = c.z + Math.cos(nextYaw) * speed * d;

        if (field.isSafeForWaterCritter(nx, nz, bounds.radius, def.habitats, nextYaw, bounds.halfLength)) {
          c.x = nx;
          c.z = nz;
          c.yaw = nextYaw;
        } else {
          // Try turning toward deeper open water without crossing any bank/shoreline!
          let escaped = false;
          for (const turnOff of [0.55, -0.55, 1.15, -1.15, 1.8, -1.8, Math.PI]) {
            const tryYaw = c.yaw + turnOff;
            const tx = c.x + Math.sin(tryYaw) * speed * d;
            const tz = c.z + Math.cos(tryYaw) * speed * d;
            if (field.isSafeForWaterCritter(tx, tz, bounds.radius, def.habitats, tryYaw, bounds.halfLength)) {
              c.x = tx;
              c.z = tz;
              const diff = wrapAngleRad(tryYaw - c.yaw);
              const smoothYaw = wrapAngleRad(c.yaw + Math.max(-2.6 * d, Math.min(2.6 * d, diff)));
              if (field.isSafeForWaterCritter(c.x, c.z, bounds.radius, def.habitats, smoothYaw, bounds.halfLength)) {
                c.yaw = smoothYaw;
              } else {
                c.yaw = tryYaw;
              }
              escaped = true;
              break;
            }
          }
          if (!escaped && field.isSafeForWaterCritter(c.x, c.z, bounds.radius, def.habitats, nextYaw, bounds.halfLength)) {
            c.yaw = nextYaw;
          }
        }
        c.y = field.sampleWaterSurfaceY(c.x, c.z) - 0.12;
      } else {
        // Land & Air critter: C1-smooth meadow motion with committed tangent-glide around trees/rocks & ZERO yaw snapping!
        const isCaterpillar = c.critterId === 'bearded_griffon_caterpillar';
        const baseSpeed = c.airborne ? 0.56 : isCaterpillar ? 0.30 : 0.34;
        // Organic inch-and-glide cadence for the Brussels Griffon caterpillar!
        const inchPulse = isCaterpillar ? (0.48 + 0.52 * Math.pow(Math.max(0, Math.sin(c.phase * 2.0)), 0.75)) : 1.0;
        const speed = baseSpeed * inchPulse;
        const maxRange = c.airborne ? 1.65 : 1.25;
        const lookDist = bounds.radius + 0.65;
        const maxTurnRate = c.airborne ? 2.6 : 2.1; // strictly bounded angular speed -> ZERO head-whipping/spazzing!

        // Start from smooth natural forward meander + soft home-anchor desire vector
        let wantX = Math.sin(c.yaw) + Math.sin(c.phase * 0.85) * (c.airborne ? 0.42 : 0.24) * Math.cos(c.yaw);
        let wantZ = Math.cos(c.yaw) - Math.sin(c.phase * 0.85) * (c.airborne ? 0.42 : 0.24) * Math.sin(c.yaw);

        const dxHome = c.homeX - c.x, dzHome = c.homeZ - c.z;
        const distHome = Math.hypot(dxHome, dzHome);
        if (distHome > maxRange) {
          const pull = Math.min(1.25, (distHome - maxRange) * 0.75);
          wantX += (dxHome / distHome) * pull;
          wantZ += (dzHome / distHome) * pull;
        }

        // Smooth continuous obstacle tangent-glide field (trees, rocks, buildings) with sticky detour-side hysteresis!
        const nearObs = findNearestLandObstacle(c.x, c.z);
        if (nearObs) {
          const uRaw = Math.max(0, Math.min(1, (nearObs.avoidR - nearObs.dist) / Math.max(0.2, nearObs.avoidR - nearObs.hardR)));
          const avoidWeight = uRaw * uRaw * (3 - 2 * uRaw); // C1 smoothstep ramp!
          const rxRaw = c.x - nearObs.ox;
          const rzRaw = c.z - nearObs.oz;
          const rLen = Math.hypot(rxRaw, rzRaw);
          const rx = rLen > 1e-4 ? rxRaw / rLen : Math.sin(c.yaw + Math.PI);
          const rz = rLen > 1e-4 ? rzRaw / rLen : Math.cos(c.yaw + Math.PI);

          // Commit persistently to one skirting side until completely past the obstacle!
          let side = this.critterDetourSide.get(c.uid);
          if (!side) {
            const leftTx = -rz, leftTz = rx;
            const rightTx = rz, rightTz = -rx;
            const fwdX = Math.sin(c.yaw), fwdZ = Math.cos(c.yaw);
            const leftScore = (fwdX * leftTx + fwdZ * leftTz)
              + 0.4 * field.sampleLandClearance(c.x + leftTx * 0.9, c.z + leftTz * 0.9);
            const rightScore = (fwdX * rightTx + fwdZ * rightTz)
              + 0.4 * field.sampleLandClearance(c.x + rightTx * 0.9, c.z + rightTz * 0.9);
            side = leftScore >= rightScore ? 1 : -1;
            this.critterDetourSide.set(c.uid, side);
          }

          // Project out ONLY any inward radial push into the trunk so home-pull glides seamlessly AROUND it!
          const inward = -(wantX * rx + wantZ * rz);
          if (inward > 0) {
            wantX += rx * inward * (0.65 + 0.55 * avoidWeight);
            wantZ += rz * inward * (0.65 + 0.55 * avoidWeight);
          }

          const tanX = side * -rz;
          const tanZ = side * rx;
          wantX += tanX * (0.45 + 1.45 * avoidWeight) + rx * (0.15 + 1.35 * avoidWeight * avoidWeight);
          wantZ += tanZ * (0.45 + 1.45 * avoidWeight) + rz * (0.15 + 1.35 * avoidWeight * avoidWeight);
        } else {
          // Only release committed detour side once well clear (prevents boundary toggling!)
          const wideObs = findNearestLandObstacle(c.x + Math.sin(c.yaw) * 0.35, c.z + Math.cos(c.yaw) * 0.35);
          if (!wideObs) this.critterDetourSide.delete(c.uid);
        }

        // Smooth shoreline & cliff feeler avoidance (checks TERRAIN clearance ONLY so trees never hijack water feelers!)
        const probeTerrain = (ang: number, dist: number) =>
          field.sampleLandClearance(c.x + Math.sin(ang) * dist, c.z + Math.cos(ang) * dist);
        const aheadCl = probeTerrain(c.yaw, lookDist);
        if (aheadCl < 0.62) {
          const leftCl = probeTerrain(c.yaw + 0.85, lookDist);
          const rightCl = probeTerrain(c.yaw - 0.85, lookDist);
          const turnAng = c.yaw + (leftCl >= rightCl ? 1.35 : -1.35);
          const wWater = Math.max(0, Math.min(1, (0.62 - aheadCl) / 0.42));
          wantX += Math.sin(turnAng) * (1.8 * wWater);
          wantZ += Math.cos(turnAng) * (1.8 * wWater);
        }

        const desiredYaw = Math.hypot(wantX, wantZ) > 1e-4 ? Math.atan2(wantX, wantZ) : c.yaw;
        const rawErr = wrapAngle(desiredYaw - c.yaw);
        const targetOmega = Math.max(-maxTurnRate, Math.min(maxTurnRate, rawErr * 2.5));

        // C1 low-pass filter on angular velocity so heading NEVER jerks or oscillates!
        const prevOmega = this.critterTurnRate.get(c.uid) ?? 0;
        const omega = prevOmega + (targetOmega - prevOmega) * Math.min(1, d * 8.5);
        this.critterTurnRate.set(c.uid, omega);

        const nextYaw = wrapAngle(c.yaw + omega * d);
        const turnSlowdown = 1 - Math.min(0.45, (Math.abs(omega) / maxTurnRate) * 0.35);
        const stepSpeed = speed * turnSlowdown;
        const nx = c.x + Math.sin(nextYaw) * stepSpeed * d;
        const nz = c.z + Math.cos(nextYaw) * stepSpeed * d;

        if (isLandObstacleFree(nx, nz) && field.isSafeForLandCritter(nx, nz, bounds.radius, def.habitats)) {
          c.x = nx;
          c.z = nz;
          c.yaw = nextYaw;
        } else {
          // NEVER snap yaw instantaneously! Turn smoothly along committed side until facing clear dry land.
          const pref = this.critterDetourSide.get(c.uid) ?? (omega >= 0 ? 1 : -1);
          const escapeOmega = pref * maxTurnRate * 0.9;
          const smoothEscape = prevOmega + (escapeOmega - prevOmega) * Math.min(1, d * 8.5);
          this.critterTurnRate.set(c.uid, smoothEscape);
          c.yaw = wrapAngle(c.yaw + smoothEscape * d);
          const gx = c.x + Math.sin(c.yaw) * stepSpeed * 0.65 * d;
          const gz = c.z + Math.cos(c.yaw) * stepSpeed * 0.65 * d;
          if (isLandObstacleFree(gx, gz) && field.isSafeForLandCritter(gx, gz, bounds.radius, def.habitats)) {
            c.x = gx;
            c.z = gz;
          }
        }
        const gy = field.sampleHeight(c.x, c.z);
        c.y = c.airborne ? gy + 0.65 + Math.sin(c.phase * 2.2) * 0.14 : gy;
      }
    }
    if (spookedUids.size > 0) {
      if (isHome) s.spawnedCritters = s.spawnedCritters.filter((c) => !spookedUids.has(c.uid));
      else this.expCritters = this.expCritters.filter((c) => !spookedUids.has(c.uid));
    }

    const f = s.fishing;
    if (f.phase !== 'idle' && (f.timer -= d) <= 0) {
      if (f.phase === 'casting' || f.phase === 'nibbling') { f.phase = 'waiting'; f.timer = 0.7 + this.rnd(); }
      else if (f.phase === 'waiting') {
        if (f.nibblesLeft-- > 0) { f.phase = 'nibbling'; f.timer = 0.65 + this.rnd() * 0.55; this.events.push({ type: 'sfx', name: 'nibble' }); }
        else { f.phase = 'biting'; f.timer = f.biteWindow; this.toast('A bite!! Press Space / Click NOW!', 'warn', 'bite'); }
      } else { this.cancelFishing(); this.toast('Slipped away!'); }
    }
    if ((this.spawnT += d) >= 2.5) { this.spawnT = 0; this.refreshCritterSpawns(now); }
  }

  public refreshCritterSpawns(now = Date.now()) {
    const s = this.state, hr = getGameTime(s.clock, now).hour;
    const isHome = this.isHomeIsland();
    const grid = this.getActiveGrid('island');
    const field = this.getActiveTerrainField();
    const trees = isHome ? s.trees : this.expTrees;
    const rocks = isHome ? s.rocks : this.expRocks;
    const target = isHome ? s.spawnedCritters : this.expCritters;
    const maxLand = isHome ? 6 : 12;
    const maxWater = isHome ? 6 : 12;

    // Prune off-hour critters AND self-heal any critter violating strict sculpted water/land bounds!
    const filtered = target.filter((c) => {
      const def = CRITTERS_BY_ID[c.critterId];
      if (!def || !isCritterActiveAtHour(def, hr)) return false;
      const bounds = getCritterBounds(c.critterId);
      if (c.category === 'water') {
        return field.isSafeForWaterCritter(c.x, c.z, bounds.radius, def.habitats, c.yaw, bounds.halfLength);
      }
      return field.isSafeForLandCritter(c.x, c.z, bounds.radius, def.habitats);
    });
    if (isHome) s.spawnedCritters = filtered;
    else this.expCritters = filtered;
    const list = isHome ? s.spawnedCritters : this.expCritters;

    const lPool = getActiveCrittersByCategory('land_air', hr), wPool = getActiveCrittersByCategory('water', hr);
    let lN = list.filter((c) => c.category === 'land_air').length, wN = list.length - lN;

    // Spawn land & air critters strictly on dry sculpted meadow/cliff well clear of ALL water, surf, and banks!
    for (let i = 0; i < 180 && lN < maxLand && lPool.length; i++) {
      const def = this.pick(lPool);
      const bounds = getCritterBounds(def.id);
      const tx = 3 + Math.floor(this.rnd() * (grid.width - 6));
      const tz = 3 + Math.floor(this.rnd() * (grid.depth - 6));
      const k = getTile(grid, tx, tz)?.kind, hab = k === 'cliff' || k === 'grass' ? k : null, x = tx + 0.5, z = tz + 0.5;
      if (!hab || !def.habitats.includes(hab)) continue;
      if (isHome && (isTileInsideBuilding(tx, tz) || isTileInZenGarden(tx, tz))) continue;
      if (trees.some((t) => Math.hypot(t.x + 0.5 - x, t.z + 0.5 - z) < 1.48)) continue;
      if (rocks.some((r) => Math.hypot(r.x + 0.5 - x, r.z + 0.5 - z) < 1.32)) continue;
      if (!field.isSafeForLandCritter(x, z, bounds.radius + 0.10, def.habitats)) continue;
      if (list.some((o) => near(o.x, o.z, x, z, 3.0))) continue;
      const gy = field.sampleHeight(x, z);
      list.push({
        uid: `c_${s.nextUid++}`, critterId: def.id, category: 'land_air', habitat: hab,
        x, y: gy + (def.airborne ? 0.65 : 0), z, yaw: this.rnd() * 6.28,
        homeX: x, homeZ: z, phase: this.rnd() * 6.28, airborne: def.airborne
      });
      lN++;
    }

    // Spawn water critters strictly at vetted open-water anchors synced to exact sculpted coastlines & meandering rivers!
    const safeAnchors = field.getSafeWaterAnchors();
    for (let i = 0; i < 140 && wN < maxWater && wPool.length && safeAnchors.length; i++) {
      const anchor = this.pick(safeAnchors);
      const matching = wPool.filter((c) => c.habitats.includes(anchor.habitat));
      if (!matching.length) continue;
      if (list.some((o) => near(o.x, o.z, anchor.x, anchor.z, 2.2))) continue;
      const def = this.pick(matching);
      const bounds = getCritterBounds(def.id);

      // Pick an initial heading aligned with the widest open water channel (crucial for elongated Tuxedo Boston-Otter!)
      let bestYaw: number | null = null;
      let bestScore = -1;
      for (let a = 0; a < 8; a++) {
        const tryYaw = (a / 8) * Math.PI * 2;
        if (!field.isSafeForWaterCritter(anchor.x, anchor.z, bounds.radius, def.habitats, tryYaw, bounds.halfLength)) continue;
        const fx = Math.sin(tryYaw), fz = Math.cos(tryYaw);
        const sc = Math.min(
          field.sampleWaterClearance(anchor.x + fx * bounds.halfLength, anchor.z + fz * bounds.halfLength),
          field.sampleWaterClearance(anchor.x - fx * bounds.halfLength, anchor.z - fz * bounds.halfLength)
        );
        if (sc > bestScore) { bestScore = sc; bestYaw = tryYaw; }
      }
      if (bestYaw === null) continue;

      list.push({
        uid: `f_${s.nextUid++}`, critterId: def.id, category: 'water', habitat: anchor.habitat,
        x: anchor.x, y: anchor.surfaceY - 0.12, z: anchor.z, yaw: bestYaw,
        homeX: anchor.x, homeZ: anchor.z, phase: this.rnd() * 6.28, airborne: false
      });
      wN++;
    }
  }

  public cancelFishing() { this.state.fishing.phase = 'idle'; this.state.fishing.targetCritterId = this.state.fishing.targetSpawnUid = null; }
  public equipTool(tool: ToolId | null) {
    this.cancelFishing();
    this.state.player.toolAction = 'none';
    this.state.player.toolSwingTimer = 0;
    const next = this.state.player.equippedTool === tool ? null : tool;
    this.state.player.equippedTool = next;
    if (next !== null && this.state.terraforming) {
      this.state.terraforming.activeTool = 'none';
    }
    this.events.push({ type: 'sfx', name: 'ui_click' });
    this.dirty = true;
  }
  public setEquippedTool(tool: ToolId | null) {
    this.cancelFishing();
    this.state.player.toolAction = 'none';
    this.state.player.toolSwingTimer = 0;
    if (tool !== null && this.state.terraforming) {
      this.state.terraforming.activeTool = 'none';
    }
    if (this.state.player.equippedTool !== tool) {
      this.state.player.equippedTool = tool;
      this.events.push({ type: 'sfx', name: 'ui_click' });
      this.dirty = true;
    }
  }
  public unequipTool() {
    if (this.state.player.equippedTool !== null) {
      this.setEquippedTool(null);
      this.toast('✋ Tool stowed', 'info');
    }
  }

  private getZenInteractionMargin(): number {
    return this.zenRakeActive ? 1.05 : 0.52;
  }

  /**
   * Checks whether a higher-priority non-tool world target (NPC, door, puzzle node, dock, chest)
   * is immediately in front of Pip — used by ACNH Universal Primary Action & net hold-to-creep!
   */
  public hasHighPriorityWorldTarget(): boolean {
    const p = this.state.player;
    if (p.scene !== 'island' || this.swimming) return true;
    const w = this.getWorldView();
    if (isOnPierDeck(p.x, p.z, w.pierX, w.pierZ, 0.25, 0.35) || near(w.pierX, w.pierZ - 1.2, p.x, p.z, 1.85)) return true;
    if (this.activeDream) return false;
    if (w.chest && !w.chest.opened && near(w.chest.x + 0.5, w.chest.z + 0.5, p.x, p.z, 1.95)) return true;
    if (this.getTargetedChallengeNode()) return true;
    if (w.villagers.some((v) => Math.abs(v.y - p.y) <= 0.75 && near(v.x, v.z, p.x, p.z, 2.15))) return true;
    if (w.isHome && ISLAND_BUILDINGS.some((b) => near(b.doorTile.x + 0.5, b.doorTile.z + 0.5, p.x, p.z, 1.5))) return true;
    if (w.isHome && isPointInZenGarden(p.x, p.z, this.getZenInteractionMargin())) return true;
    return false;
  }

  /**
   * ACNH Universal Contextual Primary Action (Space / Switch A / Xbox A):
   * Strictly mirrors `getContextPrompt()` so every floating button prompt performs the EXACT promised action!
   */
  public primaryAction(now = Date.now()) {
    const p = this.state.player;
    if (this.swimming && p.scene === 'island') {
      this.triggerSwimStroke();
      return;
    }
    if (isIndoorScene(p.scene)) {
      this.interactIndoor(now);
      return;
    }
    if (this.state.fishing.phase !== 'idle') {
      this.fish(now);
      return;
    }
    const prompt = this.getContextPrompt(now);
    if (prompt) {
      if (prompt.label === 'Swim') {
        this.enterOceanSwim();
        return;
      }
      if (prompt.action === 'interact') {
        this.interact(now);
        return;
      }
      if (prompt.action === 'use_tool') {
        this.useActiveTool(now);
        return;
      }
    }
    if (this.hasHighPriorityWorldTarget()) {
      this.interact(now);
      return;
    }
    if (p.equippedTool) {
      this.useActiveTool(now);
      return;
    }
    if (this.canEnterOceanAhead()) {
      this.enterOceanSwim();
      return;
    }
    this.interact(now);
  }

  /**
   * ACNH Secondary Physical Interact (Switch Y / Xbox X):
   * Non-tool physical actions: Dive in ocean > Pick up placed item > Kick dirt into dug hole > Shake tree > Enter ocean swim!
   */
  public secondaryInteract(now = Date.now()): boolean {
    const p = this.state.player;
    if (this.swimming && p.scene === 'island') {
      return this.triggerSwimDive(now);
    }
    if (this.activeDream) {
      this.toast('☁️ Exploring a read-only Nap Dream — walk to the Pier to wake up!', 'info');
      return false;
    }
    const front = this.getFrontTile();
    if (this.pickupFurnitureAt(front.x, front.z).ok) return true;
    if (isIndoorScene(p.scene)) {
      if ((p.scene === 'tent' || p.scene === 'house') && near(INTERIOR_STATIONS[p.scene].bed.x, INTERIOR_STATIONS[p.scene].bed.z, p.x, p.z, 1.6)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'dreams' });
        return true;
      }
      this.toast('Face furniture to pick it up');
      return false;
    }

    // Pick up planted Home Island flower directly in front of Pip so flowers can always be rearranged!
    if (this.isHomeIsland()) {
      const fl = this.findFrontFlower();
      if (fl && this.pickupFlowerAt(fl.x, fl.z).ok) return true;
    }

    // Inside Home Island's Zen Garden (including the outer rim-catch lane!): Secondary Interact cycles Kyoto sand patterns!
    if (this.isPlayerInZenGarden(this.getZenInteractionMargin())) {
      this.cycleZenGardenPattern();
      return true;
    }

    // Kick dirt back into a dug fossil hole right in front of or beneath Pip!
    const spots = this.isHomeIsland() ? this.state.digSpots : this.expDigSpots;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const aimX = p.x + fx * 0.95, aimZ = p.z + fz * 0.95;
    const dugHole = spots.find(
      (sp) =>
        sp.dug &&
        !sp.filled &&
        Math.abs(this.getElevationAtCurrent(sp.x + 0.5, sp.z + 0.5, 'island') - p.y) <= 0.75 &&
        (near(sp.x + 0.5, sp.z + 0.5, aimX, aimZ, 1.15) || near(sp.x + 0.5, sp.z + 0.5, p.x, p.z, 0.95))
    );
    if (dugHole) {
      dugHole.filled = true;
      this.burst('dust', dugHole.x + 0.5, p.y + 0.18, dugHole.z + 0.5);
      p.animState = 'interact';
      p.animTimer = 0.32;
      this.toast('🐾 Kicked dirt back into the hole!', 'info', 'dig');
      this.dirty = true;
      return true;
    }

    // Bare-hand tree shake!
    const w = this.getWorldView();
    const tr = w.trees.find((t) => near(t.x + 0.5, t.z + 0.5, aimX, aimZ, 1.35) && Math.abs(this.getElevationAtCurrent(t.x + 0.5, t.z + 0.5, 'island') - p.y) <= 0.75);
    if (tr) {
      return this.shakeTree(tr.id);
    }

    // Enter ocean swim if standing on beach facing surf!
    if (this.canEnterOceanAhead()) {
      return this.enterOceanSwim();
    }
    this.toast('Nothing to pick up nearby');
    return false;
  }

  /** Ordered Pocket Bag entries supporting Switch Y / Xbox X grab & reorder! */
  public getOrderedInventoryEntries(): Array<[string, number]> {
    const active = Object.entries(this.state.inventory).filter(([, q]) => q > 0);
    const activeIds = new Set(active.map(([id]) => id));
    this.inventoryOrder = this.inventoryOrder.filter((id) => activeIds.has(id));
    for (const [id] of active) {
      if (!this.inventoryOrder.includes(id)) this.inventoryOrder.push(id);
    }
    return this.inventoryOrder.map((id) => [id, this.state.inventory[id]]);
  }

  public reorderInventoryItem(fromIndex: number, toIndex: number): boolean {
    const entries = this.getOrderedInventoryEntries();
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= entries.length || toIndex >= entries.length || fromIndex === toIndex) {
      return false;
    }
    const [moved] = this.inventoryOrder.splice(fromIndex, 1);
    this.inventoryOrder.splice(toIndex, 0, moved);
    this.events.push({ type: 'sfx', name: 'ui_pop' });
    return true;
  }

  /** Contextual Plus/Menu Bulk-Confirm actions for Shop (sell foraged), Museum (donate all critters & genuine art), and Tasks (claim all)! */
  public bulkDonateMuseum(): number {
    let donated = 0;
    for (const c of CRITTERS) {
      if (!this.state.museumDonations.includes(c.id) && (this.state.inventory[c.id] ?? 0) > 0) {
        if (this.donateToMuseum(c.id).ok) donated++;
      }
    }
    for (const art of ART_PIECES) {
      if (!this.state.collection.artDonations.includes(art.id) && (this.state.inventory[art.id] ?? 0) > 0) {
        if (this.donateArt(art.id).ok) donated++;
      }
    }
    if (donated === 0) this.toast('No new critters, fossils, or art in bag to donate', 'info');
    return donated;
  }

  public bulkSellForaged(): number {
    let sold = 0;
    for (const [id, qty] of Object.entries({ ...this.state.inventory })) {
      if (qty <= 0 || FURNITURE_BY_ID[id]) continue;
      const def = getItemDef(id);
      if (!def || def.sellPrice <= 0) continue;
      if (def.kind !== 'critter' && def.kind !== 'fossil' && def.kind !== 'material' && def.kind !== 'treat') continue;
      if (this.sellItem(id, qty).ok) sold += qty;
    }
    if (sold === 0) this.toast('No critters or resources in bag to sell', 'info');
    return sold;
  }

  public bulkClaimTasks(): number {
    let claimed = 0;
    const readyTaskIds = this.state.dailyTasks
      .filter((t) => !t.claimed && t.progress >= t.target)
      .map((t) => t.id);
    for (const id of readyTaskIds) {
      if (this.claimTask(id).ok) claimed++;
    }
    for (const ms of LIFETIME_MILESTONES) {
      const prog = this.state.taskManager?.milestones?.[ms.id];
      if (!prog) continue;
      while (prog.claimedTier < ms.tiers.length && prog.count >= ms.tiers[prog.claimedTier].target) {
        if (!this.claimMilestone(ms.id).ok) break;
        claimed++;
      }
    }
    if (claimed === 0) this.toast('No completed Pug Miles ready to stamp', 'info');
    return claimed;
  }

  public useActiveTool(now = Date.now()) {
    const s = this.state, p = s.player;
    // Indoors, pressing the primary Confirm/Tool button naturally interacts with stations & exits!
    if (p.scene !== 'island') { this.interact(now); return; }
    if (this.activeDream) { this.toast('☁️ Exploring a read-only Nap Dream — walk to the Pier to wake up!', 'info'); return; }
    // Active Island Sculptor Terraforming tool on Home Island!
    if (this.isHomeIsland() && s.terraforming.activeTool !== 'none') {
      this.applyTerraformFront();
      return;
    }
    if (!p.equippedTool) { this.interact(now); return; }
    if (p.equippedTool === 'fishing_rod') { this.fish(now); return; }

    const isHome = this.isHomeIsland();
    const tierSpec = TOOL_TIER_SPECS[s.toolStatus?.[p.equippedTool]?.tier ?? 'standard'];
    const reach = 1.05 + tierSpec.reachBonus;
    const px = p.x + Math.sin(p.yaw) * reach, pz = p.z + Math.cos(p.yaw) * reach, tgt = this.getFrontTile(reach);
    const critters = isHome ? s.spawnedCritters : this.expCritters;
    const trees = isHome ? s.trees : this.expTrees;

    if (p.equippedTool === 'watering_can') {
      p.toolAction = 'water_pour';
      p.toolActionDuration = p.toolSwingTimer = Math.max(0.38, 0.58 / tierSpec.speedMult);
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, p.toolSwingTimer);
      this.waterFrontFlower();
      return;
    }

    if (p.equippedTool === 'critter_net') {
      p.toolAction = 'net_swing';
      p.toolActionDuration = p.toolSwingTimer = Math.max(0.36, 0.54 / tierSpec.speedMult);
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, p.toolSwingTimer);
      this.events.push({ type: 'sfx', name: 'net_swing' });
      const netRadius = 1.55 + tierSpec.reachBonus;
      const idx = critters.findIndex((c) => c.category === 'land_air' && near(c.x, c.z, px, pz, netRadius) && Math.abs(this.getElevationAtCurrent(c.x, c.z, 'island') - p.y) <= 0.75);
      const caught = idx >= 0 ? critters.splice(idx, 1)[0] : null;
      const def = caught ? CRITTERS_BY_ID[caught.critterId] : null;
      if (def && caught) {
        this.award(def.id, 1, 'catch_land', `+1 ${def.name}!`, 'catch', 1.12, { x: caught.x, y: caught.y + 0.3, z: caught.z }, 30);
        consumeToolDurability(s.toolStatus, 'critter_net', this.events, { x: p.x, y: p.y, z: p.z });
      } else this.toast('Missed!');
    } else if (p.equippedTool === 'shovel') {
      p.toolAction = 'shovel_dig';
      p.toolActionDuration = p.toolSwingTimer = Math.max(0.45, 0.72 / tierSpec.speedMult);
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, p.toolSwingTimer);
      // 1. Check daily Glowing Bell-Spot first on Home Island!
      if (isHome && !this.activeDream && s.glowingSpot && !s.glowingSpot.dug && near(s.glowingSpot.x + 0.5, s.glowingSpot.z + 0.5, px, pz, 1.35)) {
        this.digGlowingSpot();
        consumeToolDurability(s.toolStatus, 'shovel', this.events, { x: p.x, y: p.y, z: p.z });
        return;
      }
      const spot = this.findNearbyDigSpot();
      if (spot) {
        spot.dug = true;
        const ddx = spot.x + 0.5 - p.x, ddz = spot.z + 0.5 - p.z;
        if (Math.hypot(ddx, ddz) > 0.15) p.yaw = Math.atan2(ddx, ddz);
        this.burst('dust', spot.x + 0.5, p.y + 0.22, spot.z + 0.5);
        const fos = CRITTERS_BY_ID[spot.fossilId];
        if (fos) this.award(fos.id, 1, 'dig_fossil', `+1 ${fos.name}!`, 'catch', 1.15, { x: spot.x + 0.5, y: p.y + 0.35, z: spot.z + 0.5 }, 30);
        consumeToolDurability(s.toolStatus, 'shovel', this.events, { x: p.x, y: p.y, z: p.z });
        // Bonus Capt. Barnacle Communicator Gear when his quest is active!
        if (isHome && s.visitors.sailorQuestAccepted && !s.visitors.sailorQuestRewarded && getItemCount(s, 'communicator_gear') < 3) {
          addItemToInventory(s, 'communicator_gear', 1);
          this.events.push({ type: 'item_gained', itemId: 'communicator_gear', qty: 1, x: spot.x + 0.5, y: p.y + 0.5, z: spot.z + 0.5 });
          this.toast(`⚙️ Found a Sailor's Communicator Gear! (${getItemCount(s, 'communicator_gear')}/3)`, 'success', 'coin');
        }
        if (!isHome && this.activeWorld?.spec.challengeKind === 'dig_relics') {
          this.advanceIslandChallenge('⛏️');
        }
      } else if (isHome && s.visitors.sailorQuestAccepted && !s.visitors.sailorQuestRewarded && getItemCount(s, 'communicator_gear') < 3 && getTile(this.getActiveGrid('island'), tgt.x, tgt.z)?.kind === 'sand') {
        // Digging anywhere along the sandy beach finds washed-up Sailor Gears cleanly!
        this.burst('dust', px, p.y + 0.18, pz, '#f2dec0');
        addItemToInventory(s, 'communicator_gear', 1);
        this.events.push({ type: 'item_gained', itemId: 'communicator_gear', qty: 1, x: px, y: p.y + 0.4, z: pz });
        this.toast(`⚙️ Dug up a Brass Communicator Gear from the sand! (${getItemCount(s, 'communicator_gear')}/3)`, 'success', 'catch');
        consumeToolDurability(s.toolStatus, 'shovel', this.events, { x: p.x, y: p.y, z: p.z });
        this.dirty = true;
      } else if (isHome && this.findFrontFlower()) {
        const fl = this.findFrontFlower()!;
        this.pickupFlowerAt(fl.x, fl.z);
        consumeToolDurability(s.toolStatus, 'shovel', this.events, { x: p.x, y: p.y, z: p.z });
      } else if (!this.hitRock(px, pz, tgt, tierSpec.reachBonus)) {
        this.burst('dust', px, p.y + 0.15, pz);
        this.toast('No dig spot!', 'info', 'dig');
      } else {
        consumeToolDurability(s.toolStatus, 'shovel', this.events, { x: p.x, y: p.y, z: p.z });
      }
    } else {
      p.toolAction = 'axe_chop';
      p.toolActionDuration = p.toolSwingTimer = Math.max(0.36, 0.56 / tierSpec.speedMult);
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, p.toolSwingTimer);
      const tr = trees.find(
        (t) =>
          Math.abs(this.getElevationAtCurrent(t.x + 0.5, t.z + 0.5, 'island') - p.y) <= 0.75 &&
          ((t.x === tgt.x && t.z === tgt.z) || near(t.x + 0.5, t.z + 0.5, px, pz, 1.25 + tierSpec.reachBonus))
      );
      if (tr) {
        tr.shakeTimer = 0.48;
        this.burst('dust', tr.x + 0.5, p.y + 0.8, tr.z + 0.5);
        if (tr.woodRemaining > 0) {
          this.award('island_wood', 1, 'gather_resource', `+1 Wood (${--tr.woodRemaining} left)`, 'chop', 0, { x: tr.x + 0.5, y: p.y + 0.9, z: tr.z + 0.5 }, 15);
          consumeToolDurability(s.toolStatus, 'axe', this.events, { x: p.x, y: p.y, z: p.z });
        } else this.toast('No wood left', 'info', 'chop');
      } else if (!this.hitRock(px, pz, tgt, tierSpec.reachBonus)) this.toast('Aim at tree or rock', 'info', 'chop');
      else consumeToolDurability(s.toolStatus, 'axe', this.events, { x: p.x, y: p.y, z: p.z });
    }
  }

  private fish(now: number) {
    const s = this.state, f = s.fishing, p = s.player;
    const isHome = this.isHomeIsland();
    const field = this.getActiveTerrainField();
    const critters = isHome ? s.spawnedCritters : this.expCritters;

    if (f.phase !== 'idle') {
      p.toolAction = 'fishing_reel';
      p.toolActionDuration = p.toolSwingTimer = 0.54;
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, 0.54);
      if (f.phase === 'biting' && f.targetCritterId && CRITTERS_BY_ID[f.targetCritterId]) {
        if (f.targetSpawnUid) {
          if (isHome) s.spawnedCritters = s.spawnedCritters.filter((c) => c.uid !== f.targetSpawnUid);
          else this.expCritters = this.expCritters.filter((c) => c.uid !== f.targetSpawnUid);
        }
        this.award(f.targetCritterId, 1, 'catch_water', `+1 ${CRITTERS_BY_ID[f.targetCritterId].name}!`, 'catch', 1.15, { x: f.bobberX, y: f.bobberY + 0.35, z: f.bobberZ }, 30);
        consumeToolDurability(s.toolStatus, 'fishing_rod', this.events, { x: p.x, y: p.y, z: p.z });
      } else {
        this.toast('Too early!', 'info', 'cast');
      }
      this.cancelFishing(); return;
    }
    const rodSpec = TOOL_TIER_SPECS[s.toolStatus?.fishing_rod?.tier ?? 'standard'];
    for (const d of [1.4, 2.0, 2.6, 3.2, 3.7 + rodSpec.reachBonus]) {
      const bx = p.x + Math.sin(p.yaw) * d, bz = p.z + Math.cos(p.yaw) * d;
      const hab = field.sampleWaterHabitat(bx, bz);
      if (!hab || field.sampleWaterClearance(bx, bz) < 0.18) continue;
      const surfY = field.sampleWaterSurfaceY(bx, bz);
      if (Math.abs(surfY - p.y) > 0.85) continue;
      const act = getActiveCrittersByCategory('water', getGameTime(s.clock, now).hour), pool = act.filter((c) => c.habitats.includes(hab));
      const sh = critters.find((c) => c.category === 'water' && near(c.x, c.z, bx, bz, 3.2));
      const finalX = sh?.x ?? bx, finalZ = sh?.z ?? bz;
      // Randomized 1–5 total nibbles (0..4 fake nibbles before the real plunk bite!) with tier-scaled bite window!
      const fakeNibbles = Math.floor(this.rnd() * 5);
      Object.assign(f, {
        phase: 'casting', bobberX: finalX, bobberZ: finalZ, bobberY: field.sampleWaterSurfaceY(finalX, finalZ),
        habitat: hab, timer: 0.52, nibblesLeft: fakeNibbles, biteWindow: 1.25 + (rodSpec.speedMult - 1) * 0.65,
        targetCritterId: sh?.critterId ?? this.pick(pool.length ? pool : act)?.id ?? 'pug_fish', targetSpawnUid: sh?.uid ?? null
      });
      p.toolAction = 'fishing_cast';
      p.toolActionDuration = p.toolSwingTimer = 0.52;
      p.animState = 'interact';
      p.animTimer = Math.max(p.animTimer, 0.52);
      this.toast('🎣 Cast!', 'info', 'cast'); return;
    }
    p.toolAction = 'fishing_cast';
    p.toolActionDuration = p.toolSwingTimer = 0.44;
    p.animState = 'interact';
    p.animTimer = Math.max(p.animTimer, 0.44);
    this.toast('Face water to cast', 'info', 'cast');
  }

  private hitRock(px: number, pz: number, tgt: { x: number; z: number }, reachBonus = 0): boolean {
    const p = this.state.player;
    const rocks = this.isHomeIsland() ? this.state.rocks : this.expRocks;
    const rk = rocks.find(
      (r) =>
        Math.abs(this.getElevationAtCurrent(r.x + 0.5, r.z + 0.5, 'island') - p.y) <= 0.75 &&
        ((r.x === tgt.x && r.z === tgt.z) || near(r.x + 0.5, r.z + 0.5, px, pz, 1.25 + reachBonus))
    );
    if (!rk) return false;
    rk.hitTimer = 0.35;
    this.burst('dust', rk.x + 0.5, p.y + 0.35, rk.z + 0.5);
    if (rk.hitsRemaining <= 0) { this.toast('Empty rock', 'info', 'chop'); return false; }
    rk.hitsRemaining--;
    const r = this.rnd(), id = r < 0.2 ? 'shiny_nugget' : r < 0.55 ? 'cozy_clay' : 'smooth_pebble';
    this.award(id, 1, 'gather_resource', `+1 ${getItemDef(id)?.name ?? id}`, 'chop', 0, { x: rk.x + 0.5, y: p.y + 0.5, z: rk.z + 0.5 }, 25);
    return true;
  }

  /** Cozy Nap inside Tent or House: advances smoothly to the next time-of-day period so players can catch evening/night/morning critters naturally! */
  public takeCozyNap(now = Date.now()) {
    const sc = this.state.player.scene;
    if (sc !== 'tent' && sc !== 'house') {
      this.toast('Nap in your Tent or House!', 'warn');
      return null;
    }
    const cur = getGameTime(this.state.clock, now);
    // Target period hours: Morning 9 -> Afternoon 14 -> Evening 18.5 -> Night 22 -> Next Morning 9
    const curMin = cur.hour * 60 + cur.minute;
    let deltaMin = 0;
    if (cur.period === 'morning') deltaMin = Math.max(60, 14 * 60 - curMin);
    else if (cur.period === 'afternoon') deltaMin = Math.max(60, 18 * 60 + 30 - curMin);
    else if (cur.period === 'evening') deltaMin = Math.max(60, 22 * 60 - curMin);
    else deltaMin = curMin < 9 * 60 ? Math.max(60, 9 * 60 - curMin) : (24 * 60 - curMin) + 9 * 60; // Sleep through the night to 9:00 AM!

    this.state.clock = fastForwardMinutes(this.state.clock, deltaMin);
    rolloverDayIfNeeded(this.state, now, this.events);
    this.refreshCritterSpawns(now);
    this.state.player.animState = 'happy_wiggle';
    this.state.player.animTimer = 0.85;
    this.burst('stars', this.state.player.x, 1.0, this.state.player.z);
    const next = getGameTime(this.state.clock, now);
    this.toast(`🛏️ Cozy nap! Now ${next.period} (${next.formattedTime})`, 'success', 'fanfare');
    this.dirty = true;
    return next;
  }

  public buyShopDisplay(slotIndex: number) {
    const id = this.state.dailyShopStock[slotIndex];
    if (!id) return { ok: false, reason: 'Display empty.' };
    const beforeLen = this.events.length;
    const res = this.buyFurniture(id);
    if (res.ok) {
      const d = INTERIOR_STATIONS.shop.displays[slotIndex];
      if (d) {
        this.burst('confetti', d.x, 1.1, d.z);
        for (let i = beforeLen; i < this.events.length; i++) {
          const ev = this.events[i];
          if (ev.type === 'item_gained') {
            ev.x = d.x; ev.y = 0.95; ev.z = d.z;
          }
        }
      }
    }
    return res;
  }

  public spinGacha() {
    const origin = { x: INTERIOR_STATIONS.shop.gacha.x, y: 1.18, z: INTERIOR_STATIONS.shop.gacha.z };
    const res = spinGachaMachine(this.state, this.events, origin);
    if (res.ok) {
      this.state.player.animState = 'happy_wiggle';
      this.state.player.animTimer = 0.9;
      this.burst('confetti', INTERIOR_STATIONS.shop.gacha.x, 1.35, INTERIOR_STATIONS.shop.gacha.z);
      this.dirty = true;
    }
    return res;
  }

  private interactIndoor(now: number) {
    const p = this.state.player;
    const sc = p.scene;

    if (getExitTilesForScene(sc).some((t) => near(t.x + 0.5, t.z + 0.5, p.x, p.z, 1.45))) {
      this.exitBuilding();
      return;
    }

    if (sc === 'tent' || sc === 'house') {
      const ft = this.getFrontTile();
      const frontFurn = findFurnitureAtTile(this.state.placedFurniture, sc, ft.x, ft.z);
      if (frontFurn) {
        const fDef = FURNITURE_BY_ID[frontFurn.furnitureId];
        if (fDef?.isWorkbench) {
          this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'workbench' });
          return;
        }
        if (fDef?.isStereo) {
          this.cycleStereoRecord();
          return;
        }
        if (fDef?.supportsCustomPattern) {
          this.cycleEaselPattern();
          return;
        }
      }
    }

    if (sc === 'tent') {
      if (near(INTERIOR_STATIONS.tent.bed.x, INTERIOR_STATIONS.tent.bed.z, p.x, p.z, 1.45)) { this.takeCozyNap(now); return; }
      if (near(INTERIOR_STATIONS.tent.loan.x, INTERIOR_STATIONS.tent.loan.z, p.x, p.z, 1.35)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'loan' });
        return;
      }
      if (near(INTERIOR_STATIONS.tent.wardrobe.x, INTERIOR_STATIONS.tent.wardrobe.z, p.x, p.z, 1.45)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'breeds' });
        return;
      }
      this.toast('Nap on bed, check Loan, or press Space at exit');
      return;
    }

    if (sc === 'house') {
      if (near(INTERIOR_STATIONS.house.bed.x, INTERIOR_STATIONS.house.bed.z, p.x, p.z, 1.55)) { this.takeCozyNap(now); return; }
      if (near(INTERIOR_STATIONS.house.loan.x, INTERIOR_STATIONS.house.loan.z, p.x, p.z, 1.35)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'loan' });
        return;
      }
      if (near(INTERIOR_STATIONS.house.workbench.x, INTERIOR_STATIONS.house.workbench.z, p.x, p.z, 1.45)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'workbench' });
        return;
      }
      if (near(INTERIOR_STATIONS.house.storage.x, INTERIOR_STATIONS.house.storage.z, p.x, p.z, 1.45)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'storage' });
        return;
      }
      if (near(INTERIOR_STATIONS.house.wardrobe.x, INTERIOR_STATIONS.house.wardrobe.z, p.x, p.z, 1.55)) {
        this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'breeds' });
        return;
      }
      this.toast('Press I to decorate, use Workbench/Storage/Bed, or Space on mat to exit');
      return;
    }

    if (sc === 'shop') {
      if (near(INTERIOR_STATIONS.shop.gacha.x, INTERIOR_STATIONS.shop.gacha.z, p.x, p.z, 1.7)) {
        this.spinGacha();
        return;
      }
      if (near(INTERIOR_STATIONS.shop.counter.x, INTERIOR_STATIONS.shop.counter.z, p.x, p.z, 1.85)) {
        this.talkToVillager('shopkeeper_barnaby', now);
        return;
      }
      if (near(INTERIOR_STATIONS.shop.hotBoard.x, INTERIOR_STATIONS.shop.hotBoard.z, p.x, p.z, 1.55)) {
        const hotId = getDailyHotItemId(this.state.lastDayKey);
        const def = getItemDef(hotId);
        this.toast(`🔥 Today's 2× Hot Item: ${def?.name ?? hotId} (${(def?.sellPrice ?? 100) * 2}🔔!)`, 'info', 'ui_click');
        return;
      }
      for (let i = 0; i < INTERIOR_STATIONS.shop.displays.length; i++) {
        const d = INTERIOR_STATIONS.shop.displays[i];
        if (near(d.x, d.z, p.x, p.z, 1.35)) {
          this.buyShopDisplay(i);
          return;
        }
      }
      this.toast('Walk up to a display, Gacha, or Barnaby!');
      return;
    }

    if (sc === 'museum') {
      if (near(INTERIOR_STATIONS.museum.desk.x, INTERIOR_STATIONS.museum.desk.z, p.x, p.z, 1.75)) {
        this.talkToVillager('curator_rufus', now);
        return;
      }
      if (near(INTERIOR_STATIONS.museum.aquarium.x, INTERIOR_STATIONS.museum.aquarium.z, p.x, p.z, 2.35)) {
        const water = this.state.museumDonations.map((id) => CRITTERS_BY_ID[id]).filter((c) => c && c.category === 'water');
        if (water.length === 0) this.toast('🐟 Aquarium Wing: Catch & donate river/ocean friends!', 'info', 'ui_click');
        else {
          const sample = this.pick(water);
          this.toast(`🐟 Aquarium (${water.length}/4): ${sample.name} — ${sample.curatorFact}`, 'info', 'talk');
        }
        return;
      }
      if (near(INTERIOR_STATIONS.museum.terrarium.x, INTERIOR_STATIONS.museum.terrarium.z, p.x, p.z, 2.35)) {
        const land = this.state.museumDonations.map((id) => CRITTERS_BY_ID[id]).filter((c) => c && c.category === 'land_air');
        if (land.length === 0) this.toast('🦋 Meadow Wing: Net & donate critters to bring it alive!', 'info', 'ui_click');
        else {
          const sample = this.pick(land);
          this.toast(`🦋 Terrarium (${land.length}/4): ${sample.name} — ${sample.curatorFact}`, 'info', 'talk');
        }
        return;
      }
      for (let i = 0; i < INTERIOR_STATIONS.museum.fossils.length; i++) {
        const fp = INTERIOR_STATIONS.museum.fossils[i];
        if (near(fp.x, fp.z, p.x, p.z, 1.2)) {
          const fid = MUSEUM_FOSSIL_IDS[i];
          const def = fid ? CRITTERS_BY_ID[fid] : null;
          if (!def) continue;
          if (this.state.museumDonations.includes(fid)) {
            this.toast(`🦴 ${def.name}: ${def.curatorFact}`, 'success', 'talk');
          } else {
            this.toast(`🦴 Empty Plinth — Dig & donate ${def.name}!`, 'info', 'ui_click');
          }
          return;
        }
      }
      this.toast('Inspect wings, fossil plinths, or talk to Prof. Rufus!');
    }
  }

  public interact(now = Date.now()) {
    const s = this.state, p = s.player;
    if (isIndoorScene(p.scene)) {
      this.interactIndoor(now);
      return;
    }

    const w = this.getWorldView();

    // 1. Seaplane Dock -> Wake up from Dream OR Open Smush Air Boarding Pass!
    const onPier = isOnPierDeck(p.x, p.z, w.pierX, w.pierZ, 0.25, 0.35);
    const nearPierRamp = near(w.pierX, w.pierZ - 1.2, p.x, p.z, 1.85);
    if (this.activeDream) {
      if (onPier || nearPierRamp) {
        this.exitDreamSnapshot();
      } else {
        this.toast('☁️ Exploring a Nap Dream — walk to the Pier to wake up!', 'info');
      }
      return;
    }
    if (onPier) {
      this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'islands' });
      return;
    }
    if (w.isHome && s.dailyBottle && !s.dailyBottle.picked && near(s.dailyBottle.x + 0.5, s.dailyBottle.z + 0.5, p.x, p.z, 1.6)) {
      this.pickupShorelineBottle();
      return;
    }
    if (nearPierRamp) {
      this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'islands' });
      return;
    }

    // 2. Exploration Island Treasure Chest
    if (this.activeWorld && this.expChest && near(this.expChest.x + 0.5, this.expChest.z + 0.5, p.x, p.z, 1.95)) {
      if (this.expChest.opened) { this.toast('Already claimed!'); return; }
      if (!this.expChest.unlocked) {
        this.toast(`Puzzle ${this.expChallengeProgress}/${this.activeWorld.spec.challengeTarget}`, 'warn');
        return;
      }
      this.expChest.opened = true;
      const spec = this.activeWorld.spec;
      s.bells += spec.rewardBells;
      addItemToInventory(s, spec.rewardFurnitureId, 1);
      this.events.push(
        { type: 'bells_gained', amount: spec.rewardBells, x: this.expChest.x + 0.5, y: this.expChest.elevation + 0.92, z: this.expChest.z + 0.5 },
        { type: 'item_gained', itemId: spec.rewardFurnitureId, qty: 1, x: this.expChest.x + 0.5, y: this.expChest.elevation + 0.98, z: this.expChest.z + 0.5 }
      );
      if (!s.completedIslands.includes(spec.id)) s.completedIslands.push(spec.id);
      p.animState = 'happy_wiggle'; p.animTimer = 1.0;
      this.burst('confetti', this.expChest.x + 0.5, this.expChest.elevation + 1.0, this.expChest.z + 0.5);
      const furnName = FURNITURE_BY_ID[spec.rewardFurnitureId]?.name ?? spec.rewardFurnitureId;
      this.toast(`🎁 +${spec.rewardBells.toLocaleString()} Bells & ${furnName}!`, 'success', 'fanfare');
      this.dirty = true;
      return;
    }

    // 3. Tactile Exploration Puzzle Nodes (exact facing + proximity target matching HUD & 3D highlight!)
    const targetNode = this.getTargetedChallengeNode();
    if (targetNode) {
      if (targetNode.kind === 'melody_conductor') {
        targetNode.pulseTimer = 0.5;
        this.toast('🎵 Listen closely...', 'info');
        this.startMelodyDemo(0.15);
        return;
      }
      if (targetNode.kind === 'melody_bell') {
        p.animState = 'interact'; p.animTimer = 0.3;
        this.ringMelodyBell(targetNode);
        return;
      }
      if (targetNode.kind === 'puzzle_reset') {
        targetNode.pulseTimer = 0.4;
        this.resetActivePuzzle();
        return;
      }
      if (targetNode.kind === 'paw_boulder') {
        const dxRaw = targetNode.x + 0.5 - p.x;
        const dzRaw = targetNode.z + 0.5 - p.z;
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const faceDx = Math.abs(fx) >= Math.abs(fz) ? Math.sign(fx || 1) : 0;
        const faceDz = Math.abs(fz) > Math.abs(fx) ? Math.sign(fz || 1) : 0;
        const vecDx = Math.abs(dxRaw) >= Math.abs(dzRaw) ? Math.sign(dxRaw || 1) : 0;
        const vecDz = Math.abs(dzRaw) > Math.abs(dxRaw) ? Math.sign(dzRaw || 1) : 0;
        const behindAlongFacing = dxRaw * faceDx + dzRaw * faceDz > 0.12;
        const primaryDx = behindAlongFacing ? faceDx : vecDx;
        const primaryDz = behindAlongFacing ? faceDz : vecDz;
        p.animState = 'interact'; p.animTimer = 0.28;
        let pushed = this.tryPushBoulder(targetNode, primaryDx, primaryDz);
        if (!pushed && !behindAlongFacing && (primaryDx !== vecDx || primaryDz !== vecDz)) {
          pushed = this.tryPushBoulder(targetNode, vecDx, vecDz);
        }
        if (!pushed) {
          this.toast('Blocked! Push from another side or tap Reset', 'warn');
        }
        return;
      }
      if (targetNode.kind === 'challenge_lantern') {
        p.animState = 'interact'; p.animTimer = 0.32;
        this.toggleLinkedLantern(targetNode);
        return;
      }
      if (targetNode.kind === 'star_shard') {
        p.animState = 'interact'; p.animTimer = 0.3;
        this.collectStarShard(targetNode);
        return;
      }
    }

    // 4. Talk to Villager directly in front / close (ACNH Contextual Priority: NPC dialogue > door transition > tool use!)
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const frontNpc = this.findNearbyVillager(w.villagers, true);
    if (frontNpc) { this.talkToVillager(frontNpc.id, now); return; }

    // 5. Home Island Building Doors & Physical Engagement Stations!
    if (w.isHome) {
      for (const b of ISLAND_BUILDINGS) {
        if (near(b.doorTile.x + 0.5, b.doorTile.z + 0.5, p.x, p.z, 1.5)) {
          if (this.activeDream) {
            this.toast('☁️ Exploring a Nap Dream — walk to the Pier to wake up!', 'info');
            return;
          }
          this.enterBuilding(b.kind);
          return;
        }
      }
      if (!this.activeDream) {
        const activeVisitor = this.getActiveVisitor(now);
        if (
          activeVisitor &&
          near(activeVisitor.spotX, activeVisitor.spotZ, p.x, p.z, 2.15) &&
          Math.abs(this.getElevationAtCurrent(activeVisitor.spotX, activeVisitor.spotZ, 'island') - p.y) <= 0.75
        ) {
          this.interactWithVisitor(now);
          return;
        }
        if (near(HOME_STATION_COORDS.mailbox.x, HOME_STATION_COORDS.mailbox.z, p.x, p.z, 1.45)) {
          this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'mailbox' });
          return;
        }
        if (near(HOME_STATION_COORDS.workbench.x, HOME_STATION_COORDS.workbench.z, p.x, p.z, 1.45)) {
          this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'workbench' });
          return;
        }
        if (near(HOME_STATION_COORDS.kiosk.x, HOME_STATION_COORDS.kiosk.z, p.x, p.z, 1.5)) {
          this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'kiosk' });
          return;
        }
        if (s.dailyBottle && !s.dailyBottle.picked && near(s.dailyBottle.x + 0.5, s.dailyBottle.z + 0.5, p.x, p.z, 1.6)) {
          this.pickupShorelineBottle();
          return;
        }
        if (s.glowingSpot && near(s.glowingSpot.x + 0.5, s.glowingSpot.z + 0.5, p.x, p.z, 1.55)) {
          if (!s.glowingSpot.dug) {
            this.digGlowingSpot();
            return;
          }
          if (s.glowingSpot.plantedBells === 0) {
            this.plantBellTree(Math.min(1000, s.bells));
            return;
          }
        }
        const readyBellTree = s.bellTrees.find(
          (bt) => !bt.harvested && bt.daysRemaining <= 0 && near(bt.x + 0.5, bt.z + 0.5, p.x, p.z, 1.65)
        );
        if (readyBellTree) {
          this.harvestBellTree(readyBellTree.id);
          return;
        }
        const ft = this.getFrontTile();
        const frontFurn = findFurnitureAtTile(s.placedFurniture, 'island', ft.x, ft.z);
        if (frontFurn) {
          const fDef = FURNITURE_BY_ID[frontFurn.furnitureId];
          if (fDef?.isWorkbench) {
            this.events.push({ type: 'sfx', name: 'ui_click' }, { type: 'open_panel', panel: 'workbench' });
            return;
          }
          if (fDef?.isStereo) {
            this.cycleStereoRecord();
            return;
          }
          if (fDef?.supportsCustomPattern) {
            this.cycleEaselPattern();
            return;
          }
        }
      }
    }

    // 5b. Fallback talk to any nearby Villager when not on a building door mat
    const nearbyNpc = this.findNearbyVillager(w.villagers, false);
    if (nearbyNpc) { this.talkToVillager(nearbyNpc.id, now); return; }

    // 5c. Home Island Virtual Zen Garden (Rake Stand -> Bamboo Fountain -> Mossy Stones -> Toggle Sand Rake!)
    if (w.isHome && isPointInZenGarden(p.x, p.z, this.getZenInteractionMargin())) {
      if (near(HOME_ZEN_GARDEN.rakeStandPos.x, HOME_ZEN_GARDEN.rakeStandPos.z, p.x, p.z, 1.05)) {
        this.toggleZenRakeMode();
        return;
      }
      if (near(HOME_ZEN_GARDEN.fountainPos.x, HOME_ZEN_GARDEN.fountainPos.z, p.x, p.z, 1.05)) {
        this.triggerZenFountain();
        return;
      }
      const stone = findNearbyZenStone(p.x, p.z, 0.92);
      if (stone) {
        this.tapZenStone(stone.id);
        return;
      }
      this.toggleZenRakeMode();
      return;
    }

    // 6. Auto-equip Shovel & Dig when pressing Interact right next to a visible star dig spot!
    const aimTx = p.x + fx * 1.05, aimTz = p.z + fz * 1.05;
    const nearDig = this.findNearbyDigSpot();
    if (nearDig) {
      p.equippedTool = 'shovel';
      this.useActiveTool(now);
      return;
    }

    // 7. Shake Fruit Trees (closest to Pip's forward aim point on matching elevation)
    const tr = w.trees
      .filter((t) => near(t.x + 0.5, t.z + 0.5, aimTx, aimTz, 1.35) && Math.abs(this.getElevationAtCurrent(t.x + 0.5, t.z + 0.5, 'island') - p.y) <= 0.75)
      .sort((a, b) => Math.hypot(a.x + 0.5 - aimTx, a.z + 0.5 - aimTz) - Math.hypot(b.x + 0.5 - aimTx, b.z + 0.5 - aimTz))[0];
    if (tr) this.shakeTree(tr.id); else this.toast('Nothing nearby');
  }

  public talkToVillager(id: string, now = Date.now()) {
    const s = this.state;
    const isHome = this.isHomeIsland();
    const villagers = isHome ? s.villagers : this.expVillagers;
    const v = villagers.find((i) => i.id === id);

    if (v) {
      if (!v.sitting) {
        v.yaw = Math.atan2(s.player.x - v.x, s.player.z - v.z);
        v.animState = 'happy_wiggle';
        v.animTimer = 0.85;
      }
      v.pauseTimer = Math.max(v.pauseTimer, 3);
      const needs = this.npcNeeds.get(v.id);
      if (needs) needs.social = Math.min(1, needs.social + 0.45);
    }
    if (!s.talkedToday.includes(id)) {
      s.talkedToday.push(id);
      progressDailyTask(s, 'talk_villager', 1, this.events);
      this.dirty = true;
    }

    if (!isHome) {
      const expDef = this.expNpcMap.get(id);
      if (!expDef) return;
      if (expDef.recruitable) {
        const invited = this.inviteMysteryVillager(expDef.id);
        this.events.push(
          { type: 'sfx', name: invited.ok ? 'fanfare' : 'talk' },
          {
            type: 'dialogue',
            villagerId: expDef.id,
            villagerName: expDef.name,
            title: expDef.title,
            text: invited.ok
              ? `YES!! I'll pack my favorite knitted scarf right away—see you back on Smush Island, neighbor!`
              : expDef.greeting
          }
        );
        return;
      }
      const done = Boolean(this.expChest?.unlocked);
      this.events.push(
        { type: 'sfx', name: 'talk' },
        {
          type: 'dialogue',
          villagerId: expDef.id,
          villagerName: expDef.name,
          title: expDef.title,
          text: done ? expDef.doneLine : expDef.greeting,
          actionButton: expDef.isHost ? { label: 'Fly ✈️', panel: 'islands' } : undefined
        }
      );
      return;
    }

    const def = getVillagerDef(id);
    if (!def) {
      const rv = s.recruitedVillagers.find((r) => r.id === id);
      if (!rv) return;
      const activityPrefix = v ? buildActivityDialoguePrefix(v) : null;
      const line = `So happy I moved here from the Mystery Cove, ${s.player.name}! Smush Island is the coziest home ever!`;
      this.events.push(
        { type: 'sfx', name: 'talk' },
        { type: 'dialogue', villagerId: rv.id, villagerName: rv.name, title: rv.title, text: activityPrefix ? `${activityPrefix}${line}` : line }
      );
      return;
    }
    const count = v ? v.talkCount++ : 0;
    const baseText = pickVillagerDialogue(id, { period: getGameTime(s.clock, now).period, houseUpgraded: s.loan.houseUpgraded, museumCount: s.museumDonations.length, museumTotal: Object.keys(CRITTERS_BY_ID).length, playerBreedName: getBreedConfig(s.player.breedId).name }, count);
    const activityPrefix = v ? buildActivityDialoguePrefix(v) : null;
    const text = activityPrefix ? `${activityPrefix}${baseText}` : baseText;
    const actionButton = def.role === 'shopkeeper' ? { label: 'Shop', panel: 'shop' as const } : def.role === 'curator' ? { label: 'Museum', panel: 'museum' as const } : undefined;
    this.events.push({ type: 'sfx', name: 'talk' }, { type: 'dialogue', villagerId: def.id, villagerName: def.name, title: def.title, text, actionButton });
  }

  public shakeTree(id: string) {
    if (this.activeDream) return false;
    const trees = this.isHomeIsland() ? this.state.trees : this.expTrees;
    const tr = trees.find((t) => t.id === id); if (!tr) return false;
    tr.shakeTimer = 0.55;
    if (!tr.hasFruit) { this.toast('Empty tree', 'info', 'shake'); return false; }
    tr.hasFruit = false;
    this.award(tr.fruitItemId, 2, 'gather_resource', `+2 ${getItemDef(tr.fruitItemId)?.name ?? tr.fruitItemId}!`, 'shake', 0.6, { x: tr.x + 0.5, y: this.state.player.y + 1.55, z: tr.z + 0.5 }, 20);
    return true;
  }

  /** Enter ANY Home Island building: Starter Tent / Cozy Cottage, Smush Mart, or Smush Museum! */
  public enterBuilding(kind: BuildingInstance['kind']): boolean {
    if (!this.isHomeIsland()) { this.toast('Fly home first!', 'warn'); return false; }
    if (this.activeDream) { this.toast('☁️ Exploring a Nap Dream — walk to the Pier to wake up!', 'info'); return false; }
    this.cancelFishing();
    this.doorPushTimer = 0;
    this.doorTransitionCooldown = 0.65;

    if (kind === 'player_home') {
      const upgraded = this.state.loan.houseUpgraded;
      const targetScene: SceneId = upgraded ? 'house' : 'tent';
      const sp = upgraded ? INTERIOR_STATIONS.house.spawn : INTERIOR_STATIONS.tent.spawn;
      Object.assign(this.state.player, { scene: targetScene, x: sp.x, y: 0, z: sp.z, yaw: Math.PI });
      this.toast(
        upgraded ? '🏡 Home Sweet Home! Bed naps • Mirror changes breed' : '⛺ Cozy Tent! Nap on mat, check Loan, or press I to decorate',
        'info',
        'door'
      );
      this.dirty = true;
      return true;
    }

    if (kind === 'shop') {
      const sp = INTERIOR_STATIONS.shop.spawn;
      Object.assign(this.state.player, { scene: 'shop' as SceneId, x: sp.x, y: 0, z: sp.z, yaw: Math.PI });
      const hotName = getItemDef(getDailyHotItemId(this.state.lastDayKey))?.name ?? 'Hot Item';
      this.toast(`🏪 Smush Mart! 2× Hot: ${hotName} • Try the Gacha!`, 'info', 'door');
      this.dirty = true;
      return true;
    }

    if (kind === 'museum') {
      const sp = INTERIOR_STATIONS.museum.spawn;
      Object.assign(this.state.player, { scene: 'museum' as SceneId, x: sp.x, y: 0, z: sp.z, yaw: Math.PI });
      this.toast(`🏛️ Smush Museum (${this.state.museumDonations.length}/12 exhibits)`, 'info', 'door');
      this.dirty = true;
      return true;
    }

    return false;
  }

  /** Backward-compatible helper specifically for entering the upgraded Cozy House. */
  public enterHouse() {
    if (!this.isHomeIsland()) { this.toast('Fly home first!', 'warn'); return false; }
    if (!this.state.loan.houseUpgraded) { this.toast('Pay 3,000 Bell loan first', 'warn'); this.events.push({ type: 'open_panel', panel: 'loan' }); return false; }
    return this.enterBuilding('player_home');
  }

  public exitBuilding() {
    const sc = this.state.player.scene;
    const bKind: BuildingInstance['kind'] = sc === 'shop' ? 'shop' : sc === 'museum' ? 'museum' : 'player_home';
    const b = ISLAND_BUILDINGS.find((item) => item.kind === bKind) ?? ISLAND_BUILDINGS[0];
    const x = b.doorTile.x + 0.5, z = b.doorTile.z + 0.75;
    this.doorPushTimer = 0;
    this.doorTransitionCooldown = 0.65;
    Object.assign(this.state.player, { scene: 'island' as SceneId, x, z, y: this.getElevationAtCurrent(x, z, 'island'), yaw: 0 });
    this.clearOverlappingVillagersFromPlayer();
    this.events.push({ type: 'sfx', name: 'door' });
    this.dirty = true;
  }

  /** Guarantees zero character overlap even after simultaneous steps or external position adjustments. */
  private resolveCharacterOverlaps(villagers: VillagerRuntime[], isDryOk: (nx: number, nz: number) => boolean) {
    const p = this.state.player;
    const minSep = MIN_CHARACTER_SEPARATION;

    // 1. Player vs Villagers (prefer moving wandering villager aside; otherwise push player gently out)
    for (let i = 0; i < villagers.length; i++) {
      const v = villagers[i];
      if (Math.abs(v.y - p.y) > CHARACTER_ELEV_BAND) continue;
      let dx = v.x - p.x;
      let dz = v.z - p.z;
      let dist = Math.hypot(dx, dz);
      if (dist >= minSep - 0.004) continue;
      if (dist < 1e-4) { dx = 1; dz = 0; dist = 1; }
      const push = minSep - dist + 0.01;
      const ux = dx / dist, uz = dz / dist;
      const canMoveNpc = !v.sitting && this.getVillagerWanderRadius(v) > 0;
      if (canMoveNpc) {
        const vx = v.x + ux * push, vz = v.z + uz * push;
        if (this.canWalkStatic('island', vx, vz, v.y) && isDryOk(vx, vz)) {
          v.x = vx; v.z = vz; v.y = this.getElevationAtCurrent(vx, vz, 'island');
          continue;
        }
      }
      const px = p.x - ux * push, pz = p.z - uz * push;
      if (this.canWalkStatic('island', px, pz, p.y)) {
        p.x = px; p.z = pz; p.y = this.getElevationAtCurrent(px, pz, 'island');
      }
    }

    // 2. Villager vs Villager pairwise separation
    for (let i = 0; i < villagers.length; i++) {
      for (let j = i + 1; j < villagers.length; j++) {
        const a = villagers[i], b = villagers[j];
        if (Math.abs(a.y - b.y) > CHARACTER_ELEV_BAND) continue;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let dist = Math.hypot(dx, dz);
        if (dist >= minSep - 0.004) continue;
        if (dist < 1e-4) { dx = 1; dz = 0; dist = 1; }
        const push = (minSep - dist) * 0.5 + 0.01;
        const ux = dx / dist, uz = dz / dist;
        const aMob = !a.sitting && this.getVillagerWanderRadius(a) > 0;
        const bMob = !b.sitting && this.getVillagerWanderRadius(b) > 0;
        if (aMob && bMob) {
          const ax = a.x - ux * push, az = a.z - uz * push;
          const bx = b.x + ux * push, bz = b.z + uz * push;
          if (this.canWalkStatic('island', ax, az, a.y) && isDryOk(ax, az)) { a.x = ax; a.z = az; a.y = this.getElevationAtCurrent(ax, az, 'island'); }
          if (this.canWalkStatic('island', bx, bz, b.y) && isDryOk(bx, bz)) { b.x = bx; b.z = bz; b.y = this.getElevationAtCurrent(bx, bz, 'island'); }
        } else if (aMob) {
          const ax = a.x - ux * push * 2, az = a.z - uz * push * 2;
          if (this.canWalkStatic('island', ax, az, a.y) && isDryOk(ax, az)) { a.x = ax; a.z = az; a.y = this.getElevationAtCurrent(ax, az, 'island'); }
        } else if (bMob) {
          const bx = b.x + ux * push * 2, bz = b.z + uz * push * 2;
          if (this.canWalkStatic('island', bx, bz, b.y) && isDryOk(bx, bz)) { b.x = bx; b.z = bz; b.y = this.getElevationAtCurrent(bx, bz, 'island'); }
        }
      }
    }
  }

  public exitHouse() {
    this.exitBuilding();
  }

  public placeFurniture(id: string, x: number, z: number, rot: Rotation90) {
    const s = this.state;
    if (!this.isHomeIsland() || this.activeDream) { this.toast('Place on Home Island!', 'warn'); return { ok: false, reason: 'Home only.' }; }
    if (getItemCount(s, id) <= 0) return { ok: false, reason: 'Item not in bag.' };
    const chk = canPlaceFurniture(
      s, s.player.scene, id, x, z, rot,
      s.player.scene === 'island' ? this.getActiveTerrainField() : undefined,
      { x: s.player.x, z: s.player.z },
      this.getActiveGrid(s.player.scene)
    );
    if (!chk.ok) { this.toast(chk.reason ?? 'Blocked.', 'warn'); return { ok: false, reason: chk.reason }; }
    removeItemFromInventory(s, id, 1);
    s.placedFurniture.push({ uid: `furn_${s.nextUid++}`, furnitureId: id, scene: s.player.scene, x, z, rotation: rot });
    progressDailyTask(s, 'place_furniture', 1, this.events);
    this.burst('stars', x + 0.5, this.getElevationAtCurrent(x + 0.5, z + 0.5, s.player.scene) + 0.6, z + 0.5);
    this.toast(`Placed ${FURNITURE_BY_ID[id]?.name ?? id}`, 'success', 'place'); this.dirty = true; return { ok: true };
  }

  public pickupFurnitureAt(x: number, z: number) {
    if (!this.isHomeIsland() || this.activeDream) return { ok: false };
    const s = this.state, found = findFurnitureAtTile(s.placedFurniture, s.player.scene, x, z);
    if (!found) return { ok: false };
    // Gently stand up any villager currently seated on or walking to this furniture before picking it up!
    if (s.player.scene === 'island') {
      for (const v of s.villagers) {
        const g = this.npcGoals.get(v.id);
        if (v.seatFurnitureUid === found.uid || g?.furnitureUid === found.uid) {
          this.clearVillagerActivity(v, false);
          v.pauseTimer = 0.8;
        }
      }
    }
    s.placedFurniture = s.placedFurniture.filter((f) => f.uid !== found.uid);
    addItemToInventory(s, found.furnitureId, 1);
    const elev = this.getElevationAtCurrent(found.x + 0.5, found.z + 0.5, s.player.scene);
    this.events.push({ type: 'item_gained', itemId: found.furnitureId, qty: 1, x: found.x + 0.5, y: elev + 0.55, z: found.z + 0.5 });
    this.toast(`Picked up ${FURNITURE_BY_ID[found.furnitureId]?.name ?? found.furnitureId}`, 'info', 'pickup'); this.dirty = true;
    return { ok: true, furnitureId: found.furnitureId };
  }

  private mark<T extends { ok: boolean }>(r: T) { if (r.ok) this.dirty = true; return r; }
  public buyFurniture = (id: string) => this.mark(buyFurnitureItem(this.state, id, this.events));
  public sellItem = (id: string, qty = 1) => this.mark(sellInventoryItem(this.state, id, qty, this.events));
  public payLoan(n: number) {
    const wasInTent = this.state.player.scene === 'tent';
    const res = this.mark(payHomeLoan(this.state, n, this.events));
    // If paid off while standing inside the starter Tent, seamlessly upgrade right into the Cozy Cottage!
    if (res.ok && res.upgradedNow && res.wasTent && wasInTent) {
      const sp = INTERIOR_STATIONS.house.spawn;
      Object.assign(this.state.player, { scene: 'house' as SceneId, x: sp.x, y: 0, z: sp.z, yaw: Math.PI });
      this.burst('confetti', sp.x, 1.3, sp.z);
    }
    return res;
  }
  public donateToMuseum(id: string) {
    const res = this.mark(donateCritterToMuseum(this.state, id, this.events));
    if (res.ok) this.burst('confetti', this.state.player.x, this.state.player.y + 1.2, this.state.player.z);
    return res;
  }
  public claimTask = (id: string) => this.mark(claimDailyTaskReward(this.state, id, this.events));

  public setPlayerAppearance(breedId: BreedId, coatId?: string) {
    const coat = getCoatVariant(breedId, coatId);
    Object.assign(this.state.player, { breedId, coatId: coat.id, animState: 'happy_wiggle', animTimer: 0.7 });
    this.burst('stars', this.state.player.x, this.state.player.y + 1.1, this.state.player.z);
    this.toast(`🐾 ${getBreedConfig(breedId).name}`, 'success', 'ui_click'); this.dirty = true;
  }

  private shift(c: GameState['clock'], now: number) {
    this.state.clock = c;
    this.worldClock.tick(this.state.clock, now);
    rolloverDayIfNeeded(this.state, now, this.events);
    this.refreshCritterSpawns(now);
    this.events.push({ type: 'sfx', name: 'ui_click' }); this.dirty = true;
  }
  public devFastForwardMinutes = (m: number, now = Date.now()) => this.shift(fastForwardMinutes(this.state.clock, m), now);
  public devAdvanceHours = (h: number, now = Date.now()) => this.shift(advanceHours(this.state.clock, h), now);
  public devSetHour = (h: number, now = Date.now()) => this.shift(setTimeOfDayHour(this.state.clock, h, now), now);
  public devAdvanceDays = (d: number, now = Date.now()) => this.shift(advanceDays(this.state.clock, d), now);
  public devTriggerDailyReset(now = Date.now()) {
    // Advance straight to the very next 05:05 AM reset boundary (never double-skipping a day before 5 AM)!
    const cur = getGameTime(this.state.clock, now);
    const curMin = cur.hour * 60 + cur.minute;
    const targetMin = 5 * 60 + 5;
    const deltaMin = curMin < targetMin ? targetMin - curMin : (24 * 60 - curMin) + targetMin;
    this.shift(fastForwardMinutes(this.state.clock, deltaMin), now);
  }
  public devTriggerWeekReset(now = Date.now()) {
    this.shift(advanceDays(this.state.clock, 7), now);
  }
  public devGrantBells(n: number) {
    const amt = Math.max(0, Math.floor(n));
    this.state.bells += amt;
    if (amt > 0) this.events.push({ type: 'bells_gained', amount: amt });
    this.toast(`+${amt} Bells`, 'success', 'coin');
    this.dirty = true;
  }
  public devGrantMiles(n: number) {
    const amt = Math.max(0, Math.floor(n));
    this.state.taskManager.miles += amt;
    this.toast(`+${amt} Pug Miles`, 'success', 'ui_stamp');
    this.dirty = true;
  }
  public devForceVisitor(visitorId: string | null) {
    this.state.visitors.forcedVisitorId = visitorId && VISITORS_BY_ID[visitorId] ? visitorId : null;
    this.state.visitors.activeVisitorId = this.getActiveVisitor()?.id ?? null;
    const def = this.getActiveVisitor();
    this.toast(def ? `${def.icon} ${def.name} arrived on Smush Island!` : 'Visitor reset to normal schedule', 'info', 'ui_pop');
    this.dirty = true;
  }
  public devSetHolidayOverride(holidayId: string | null) {
    this.state.holidayOverride = holidayId && HOLIDAYS_BY_ID[holidayId] ? holidayId : null;
    const h = this.getActiveHolidayInfo();
    this.toast(h ? `${h.icon} Holiday Preview: ${h.name}` : 'Holiday set to Real Calendar', 'info', 'fanfare');
    this.dirty = true;
  }
  public devForceSpawnRareCritter(now = Date.now()) {
    const p = this.state.player;
    if (p.scene !== 'island') return false;
    const list = this.isHomeIsland() ? this.state.spawnedCritters : this.expCritters;
    const rareLand = CRITTERS.find((c) => c.id === 'bat_eared_frenchie_moth') ?? CRITTERS.find((c) => c.category === 'land_air')!;
    const fx = p.x + Math.sin(p.yaw) * 2.2, fz = p.z + Math.cos(p.yaw) * 2.2;
    const gy = this.getElevationAtCurrent(fx, fz, 'island');
    list.push({
      uid: `c_dev_${this.state.nextUid++}`,
      critterId: rareLand.id,
      category: 'land_air',
      habitat: gy > 0.5 ? 'cliff' : 'grass',
      x: fx,
      y: gy + (rareLand.airborne ? 0.65 : 0),
      z: fz,
      yaw: p.yaw + Math.PI,
      homeX: fx,
      homeZ: fz,
      phase: 0,
      airborne: rareLand.airborne
    });
    this.burst('stars', fx, gy + 0.9, fz);
    this.toast(`✨ Spawned rare ${rareLand.name} ahead! (${getGameTime(this.state.clock, now).formattedTime})`, 'success', 'ui_pop');
    return true;
  }

  // =========================================================================
  // PHASE 1: TERRAFORMING, INDOOR ARRANGE/STORAGE, CKA SCORING & STITCH STUDIO
  // =========================================================================
  public setTerraformTool(tool: TerraformToolMode) {
    if (this.activeDream) { this.toast('Cannot edit inside a Dream!', 'warn'); return; }
    this.state.terraforming.activeTool = this.state.terraforming.activeTool === tool ? 'none' : tool;
    if (this.state.terraforming.activeTool !== 'none') {
      this.cancelFishing();
      this.state.player.equippedTool = null;
    }
    this.events.push({ type: 'sfx', name: 'ui_click' });
    this.dirty = true;
  }

  public setTerraformPath(pathType: Exclude<PathOverlayType, 'none'>, customPatternId?: string) {
    this.state.terraforming.selectedPath = pathType;
    if (pathType === 'custom' && customPatternId) {
      this.state.terraforming.selectedCustomPatternId = customPatternId;
    }
    this.dirty = true;
  }

  public applyTerraformFront(): { ok: boolean; reason?: string } {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') {
      return { ok: false, reason: 'Sculpting is available outdoors on Home Island!' };
    }
    const tool = this.state.terraforming.activeTool;
    if (tool === 'none') return { ok: false, reason: 'Pick an Island Sculptor tool first!' };
    const p = this.state.player;
    const front = this.getFrontTile(1.15);
    const flowerTiles = new Set(this.state.flowers.map((f) => `${f.x},${f.z}`));
    const res = applyHomeTerrainEdit({
      tf: this.state.terraforming,
      x: front.x,
      z: front.z,
      tool,
      playerTile: { x: Math.floor(p.x), z: Math.floor(p.z) },
      placedFurniture: this.state.placedFurniture,
      trees: this.state.trees,
      rocks: this.state.rocks,
      flowerTiles
    });
    if (!res.ok) {
      this.toast(res.reason ?? 'Cannot terraform here.', 'warn', 'puzzle_fail');
      return res;
    }
    if (res.changed) {
      p.animState = 'interact';
      p.animTimer = 0.36;
      const elev = this.getElevationAtCurrent(front.x + 0.5, front.z + 0.5, 'island');
      this.burst('dust', front.x + 0.5, elev + 0.25, front.z + 0.5, '#e8d8b8');
      this.events.push({ type: 'sfx', name: 'terraform' });
      if (tool !== 'path_erase') {
        progressDailyTask(this.state, 'terraform', 1, this.events);
      }
      this.dirty = true;
    }
    return { ok: true };
  }

  public isIndoorArrangeMode = () => this.indoorArrangeMode && (this.state.player.scene === 'tent' || this.state.player.scene === 'house');
  public getSelectedArrangeUid = () => this.selectedArrangeUid;

  public toggleIndoorArrangeMode(): boolean {
    const sc = this.state.player.scene;
    if (sc !== 'tent' && sc !== 'house') {
      this.indoorArrangeMode = false;
      this.selectedArrangeUid = null;
      return false;
    }
    this.indoorArrangeMode = !this.indoorArrangeMode;
    this.selectedArrangeUid = null;
    this.toast(this.indoorArrangeMode ? '🛋️ Room Arrange Mode ON — Move / Rotate / Stow!' : '🛋️ Room Arrange Mode OFF', 'info', 'ui_click');
    return this.indoorArrangeMode;
  }

  public moveIndoorFurniture(uid: string, nextX: number, nextZ: number, nextRot?: Rotation90): { ok: boolean; reason?: string } {
    if (this.activeDream) return { ok: false, reason: 'Read-only Dream.' };
    const idx = this.state.placedFurniture.findIndex((f) => f.uid === uid);
    if (idx < 0) return { ok: false, reason: 'Furniture not found.' };
    const cur = this.state.placedFurniture[idx];
    const rot = nextRot !== undefined ? normalizeRotation(nextRot) : cur.rotation;
    // Temporarily exclude self while validating destination tile!
    const others = this.state.placedFurniture.filter((f) => f.uid !== uid);
    const chk = canPlaceFurniture(
      { ...this.state, placedFurniture: others },
      cur.scene,
      cur.furnitureId,
      nextX,
      nextZ,
      rot,
      cur.scene === 'island' ? this.getActiveTerrainField() : undefined,
      cur.scene === this.state.player.scene ? { x: this.state.player.x, z: this.state.player.z } : undefined,
      this.getActiveGrid(cur.scene)
    );
    if (!chk.ok) {
      this.toast(chk.reason ?? 'Blocked.', 'warn');
      return chk;
    }
    cur.x = nextX;
    cur.z = nextZ;
    cur.rotation = rot;
    this.events.push({ type: 'sfx', name: 'place' });
    this.dirty = true;
    return { ok: true };
  }

  public stowIndoorFurnitureToStorage(uid: string): { ok: boolean; reason?: string } {
    if (this.activeDream) return { ok: false, reason: 'Read-only Dream.' };
    const cur = this.state.placedFurniture.find((f) => f.uid === uid);
    if (!cur) return { ok: false, reason: 'Furniture not found.' };
    const cap = getHomeStorageCapacity(this.state.homeTier, this.state.extraStorageSlots);
    if (getHomeStorageUsed(this.state) + 1 > cap) {
      this.toast('📦 Home Storage is full!', 'warn');
      return { ok: false, reason: 'Home Storage is full!' };
    }
    this.state.placedFurniture = this.state.placedFurniture.filter((f) => f.uid !== uid);
    this.state.homeStorage[cur.furnitureId] = (this.state.homeStorage[cur.furnitureId] ?? 0) + 1;
    this.toast(`📦 Stowed ${FURNITURE_BY_ID[cur.furnitureId]?.name ?? cur.furnitureId} in Home Storage!`, 'info', 'pickup');
    this.dirty = true;
    return { ok: true };
  }

  public storeItem = (itemId: string, qty = 1) => this.mark(storeItemInHomeStorage(this.state, itemId, qty, this.events));
  public withdrawItem = (itemId: string, qty = 1) => this.mark(withdrawItemFromHomeStorage(this.state, itemId, qty, this.events));
  public getStorageStats() {
    return {
      used: getHomeStorageUsed(this.state),
      capacity: getHomeStorageCapacity(this.state.homeTier ?? 0, this.state.extraStorageSlots ?? 0)
    };
  }

  public startNextHomeExpansion = () => this.mark(startNextHomeExpansionState(this.state, this.events));
  public evaluateMyInterior = (): InteriorScoreBreakdown => evaluateHomeInterior(this.state.placedFurniture, this.state.homeTier ?? 0);
  public getUnreadMailCount = () => this.state.mailbox.filter((m) => !m.claimed || !m.read).length;

  public claimMailboxLetter(letterId: string): { ok: boolean } {
    const letter = this.state.mailbox.find((m) => m.id === letterId);
    if (!letter) return { ok: false };
    letter.read = true;
    if (!letter.claimed) {
      letter.claimed = true;
      if (letter.rewardBells > 0) {
        this.state.bells += letter.rewardBells;
        this.events.push({ type: 'bells_gained', amount: letter.rewardBells });
      }
      if (letter.rewardItemId) {
        addItemToInventory(this.state, letter.rewardItemId, 1);
        this.events.push({ type: 'item_gained', itemId: letter.rewardItemId, qty: 1 });
      }
      this.toast(`📬 Claimed mail gift from ${letter.sender}!`, 'success', 'fanfare');
    }
    this.dirty = true;
    return { ok: true };
  }

  public saveCustomPattern(pattern: CustomPattern, silent = false) {
    const idx = this.state.patterns.patterns.findIndex((p) => p.id === pattern.id);
    const copy: CustomPattern = { ...pattern, pixels: [...pattern.pixels], updatedAt: Date.now() };
    if (idx >= 0) this.state.patterns.patterns[idx] = copy;
    else this.state.patterns.patterns.push(copy);
    if (!silent) {
      this.toast(`🧵 Saved Stitch Pattern "${copy.name}"!`, 'success', 'ui_pop');
    }
    this.dirty = true;
  }

  public exportCustomPattern(patternId: string): string | null {
    const pat = this.state.patterns.patterns.find((p) => p.id === patternId);
    return pat ? encodePatternShareCode(pat) : null;
  }

  public importCustomPattern(shareCode: string): CustomPattern | null {
    const decoded = decodePatternShareCode(shareCode, `pat_imp_${this.state.nextUid++}`);
    if (!decoded) {
      this.toast('Invalid Stitch Pattern code (starts with SMUSH-PAT-)', 'warn');
      return null;
    }
    this.state.patterns.patterns.push(decoded);
    this.toast(`🧵 Imported "${decoded.name}"!`, 'success', 'fanfare');
    this.dirty = true;
    return decoded;
  }

  public applyPatternToSweater(patternId: string | null) {
    this.state.patterns.sweaterPatternId = patternId;
    this.toast(patternId ? '🧶 Applied custom knit to Pip’s sweater!' : '🎄 Restored classic Holiday Sweater!', 'success', 'ui_pop');
    this.dirty = true;
  }

  public applyPatternToEasel(patternId: string) {
    this.state.patterns.easelPatternId = patternId;
    this.toast('🎨 Updated Stitch Studio Easel artwork!', 'success', 'ui_pop');
    this.dirty = true;
  }

  private cycleEaselPattern() {
    const pats = this.state.patterns.patterns;
    if (pats.length === 0) return;
    const curIdx = pats.findIndex((p) => p.id === this.state.patterns.easelPatternId);
    const next = pats[(curIdx + 1) % pats.length];
    this.applyPatternToEasel(next.id);
  }

  // =========================================================================
  // PHASE 2: DAILY SPAWNS, PUG MILES+, BISCUIT MARKET, DIY CRAFTING & VISITORS
  // =========================================================================
  public pickupShorelineBottle(): boolean {
    const b = this.state.dailyBottle;
    if (!b || b.picked || this.activeDream) return false;
    b.picked = true;
    learnRecipe(this.state, b.recipeId, this.events);
    this.burst('stars', b.x + 0.5, 0.5, b.z + 0.5, '#ffe599');
    this.state.player.animState = 'happy_wiggle';
    this.state.player.animTimer = 0.85;
    this.dirty = true;
    return true;
  }

  public digGlowingSpot(): boolean {
    const g = this.state.glowingSpot;
    if (!g || g.dug || this.activeDream) return false;
    g.dug = true;
    this.state.bells += 1000;
    this.events.push({ type: 'bells_gained', amount: 1000, x: g.x + 0.5, y: 0.5, z: g.z + 0.5 });
    this.burst('stars', g.x + 0.5, 0.4, g.z + 0.5, '#ffd95e');
    this.toast('✨ Dug up 1,000 Bells from the Glowing Spot! Interact again to plant a Bell-Blossom Tree!', 'success', 'fanfare');
    this.dirty = true;
    return true;
  }

  public plantBellTree(amount: number): boolean {
    const g = this.state.glowingSpot;
    if (!g || !g.dug || g.plantedBells > 0 || this.activeDream) return false;
    const plant = Math.max(100, Math.min(10000, Math.floor(amount)));
    if (this.state.bells < plant) {
      this.toast(`Need ${plant} Bells to plant!`, 'warn');
      return false;
    }
    this.state.bells -= plant;
    g.plantedBells = plant;
    this.state.bellTrees.push({
      id: `belltree_${this.state.nextUid++}`,
      x: g.x,
      z: g.z,
      plantedBells: plant,
      daysRemaining: 3,
      harvested: false
    });
    this.burst('stars', g.x + 0.5, 0.5, g.z + 0.5, '#a8e68a');
    this.toast(`🌱 Planted ${plant.toLocaleString()}🔔! In 3 mornings it will bloom into ${(plant * 3).toLocaleString()}🔔!`, 'success', 'place');
    this.dirty = true;
    return true;
  }

  public harvestBellTree(treeId: string): boolean {
    const bt = this.state.bellTrees.find((t) => t.id === treeId);
    if (!bt || bt.harvested || bt.daysRemaining > 0) return false;
    bt.harvested = true;
    const payout = bt.plantedBells * 3;
    this.state.bells += payout;
    this.state.bellTrees = this.state.bellTrees.filter((t) => t.id !== treeId);
    this.events.push({ type: 'bells_gained', amount: payout, x: bt.x + 0.5, y: 1.5, z: bt.z + 0.5 });
    this.burst('confetti', bt.x + 0.5, 1.5, bt.z + 0.5);
    this.toast(`💰 Harvested Bell-Blossom Tree for +${payout.toLocaleString()} Bells!`, 'success', 'fanfare');
    this.dirty = true;
    return true;
  }

  public claimMilestone(milestoneId: string) {
    const res = claimLifetimeMilestone(this.state.taskManager, milestoneId, this.events);
    if (res.ok) {
      this.state.bells += res.rewardBells;
      if (res.rewardBells > 0) this.events.push({ type: 'bells_gained', amount: res.rewardBells });
      this.dirty = true;
    }
    return res;
  }

  public redeemPugStop = (rewardId: string) => this.mark(redeemPugStopReward(this.state, rewardId, this.events));

  public getBiscuitMarketInfo(now = Date.now()) {
    const time = getGameTime(this.state.clock, now);
    return {
      weekKey: this.state.market.weekKey,
      archetype: this.state.market.archetype,
      sundayBuyPrice: this.state.market.sundayBuyPrice,
      currentSellPrice: getCurrentBiscuitSellPrice(this.state.market, time),
      isSundayOpen: isSundayBiscuitVendorOpen(time),
      halfDayPrices: this.state.market.halfDayPrices,
      heldCount: getItemCount(this.state, 'crisp_biscuits'),
      heldAvgBuyPrice: this.state.market.heldAvgBuyPrice,
      isAm: time.isAm,
      dayOfWeek: time.dayOfWeek
    };
  }

  public buyCrispBiscuits(qty: number, now = Date.now()): { ok: boolean; reason?: string } {
    const time = getGameTime(this.state.clock, now);
    const forcedTruffle = this.state.visitors.forcedVisitorId === 'visitor_truffle_biscuits';
    if (!isSundayBiscuitVendorOpen(time) && !forcedTruffle) {
      return { ok: false, reason: 'Truffle only sells Crisp Biscuits on Sunday mornings (5 AM–12 PM)!' };
    }
    if (qty <= 0) return { ok: false, reason: 'Choose a positive quantity.' };
    const unit = this.state.market.sundayBuyPrice;
    const cost = unit * qty;
    if (this.state.bells < cost) return { ok: false, reason: `Need ${cost.toLocaleString()} Bells.` };
    const prevQty = getItemCount(this.state, 'crisp_biscuits');
    const prevAvg = this.state.market.heldAvgBuyPrice || unit;
    this.state.bells -= cost;
    addItemToInventory(this.state, 'crisp_biscuits', qty);
    this.state.market.heldPurchaseWeekKey = time.weekKey;
    this.state.market.heldAvgBuyPrice = Math.round((prevQty * prevAvg + qty * unit) / (prevQty + qty));
    this.events.push({ type: 'item_gained', itemId: 'crisp_biscuits', qty });
    this.toast(`🥐 Bought ${qty}× Crisp Biscuit Bunch at ${unit}🔔 each!`, 'success', 'coin');
    this.dirty = true;
    return { ok: true };
  }

  public sellCrispBiscuits(qty: number, now = Date.now()): { ok: boolean; earned: number; reason?: string } {
    const time = getGameTime(this.state.clock, now);
    const unit = getCurrentBiscuitSellPrice(this.state.market, time);
    if (unit === null) return { ok: false, earned: 0, reason: 'Barnaby buys Crisp Biscuits Monday–Saturday (AM & PM quotes)!' };
    if (qty <= 0 || !removeItemFromInventory(this.state, 'crisp_biscuits', qty)) {
      return { ok: false, earned: 0, reason: 'Not enough Crisp Biscuits in pockets.' };
    }
    const earned = unit * qty;
    this.state.bells += earned;
    this.events.push({ type: 'bells_gained', amount: earned });
    progressDailyTask(this.state, 'sell_item', qty, this.events);
    this.toast(`📈 Sold ${qty}× Crisp Biscuits at ${unit}🔔 each (+${earned.toLocaleString()}🔔)!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true, earned };
  }

  public buyShopSeed(speciesId: FlowerSpeciesId, qty = 1) {
    const sp = FLOWER_SPECIES_BY_ID[speciesId];
    return this.mark(buyShopItemDirect(this.state, sp.seedItemId, sp.seedBuyPrice, qty, this.events));
  }

  public buyFlimsyTool(toolId: ToolId): { ok: boolean; reason?: string } {
    const cur = this.state.toolStatus?.[toolId];
    if (cur && TOOL_TIER_RANK[cur.tier] > TOOL_TIER_RANK.flimsy) {
      const reason = `Your ${TOOL_TIER_SPECS[cur.tier].label} ${toolId.replace('_', ' ')} is already stronger than Flimsy!`;
      this.toast(reason, 'info');
      return { ok: false, reason };
    }
    const maxDur = TOOL_TIER_SPECS.flimsy.maxDurability;
    if (cur && cur.tier === 'flimsy' && cur.durability >= maxDur) {
      return { ok: false, reason: 'Already at full durability!' };
    }
    if (this.state.bells < FLIMSY_TOOL_BUY_PRICE) return { ok: false, reason: `Need ${FLIMSY_TOOL_BUY_PRICE} Bells.` };
    this.state.bells -= FLIMSY_TOOL_BUY_PRICE;
    this.state.toolStatus[toolId] = { tier: 'flimsy', durability: maxDur, maxDurability: maxDur };
    this.toast(`🪵 Restocked fresh Flimsy ${toolId.replace('_', ' ')} (${maxDur} uses)!`, 'success', 'coin');
    this.dirty = true;
    return { ok: true };
  }

  public craftRecipe(recipeId: string) {
    const p = this.state.player;
    const res = craftDiyRecipe(this.state, recipeId, this.events, { x: p.x, y: p.y + 0.8, z: p.z });
    if (res.ok) {
      progressDailyTask(this.state, 'craft_item', 1, this.events);
      this.events.push({ type: 'sfx', name: 'craft_done' });
      this.burst('confetti', p.x, p.y + 1.0, p.z);
      this.dirty = true;
    } else if (res.reason) {
      this.toast(res.reason, 'warn');
    }
    return res;
  }

  public getActiveVisitor(now = Date.now()): VisitorDef | null {
    if (!this.isHomeIsland() || this.activeDream) return null;
    const time = getGameTime(this.state.clock, now);
    const stars = this.getIslandRating().stars;
    const v = resolveActiveVisitorForTime(this.state.visitors, time, stars);
    this.state.visitors.activeVisitorId = v?.id ?? null;
    return v;
  }

  public interactWithVisitor(now = Date.now()): boolean {
    const v = this.getActiveVisitor(now);
    if (!v) return false;
    this.events.push(
      { type: 'sfx', name: 'talk' },
      {
        type: 'dialogue',
        villagerId: v.id,
        villagerName: v.name,
        title: v.title,
        text: v.greeting,
        actionButton: { label: `${v.icon} Open`, panel: 'visitor' }
      }
    );
    return true;
  }

  public buyArtOffer(slotIndex: number): { ok: boolean; isGenuine?: boolean; reason?: string } {
    const offer = this.state.visitors.artOffers[slotIndex];
    if (!offer || offer.bought) return { ok: false, reason: 'Already sold today!' };
    const def = ART_PIECES_BY_ID[offer.artId];
    if (!def) return { ok: false, reason: 'Unknown artwork.' };
    if (this.state.bells < def.buyPrice) return { ok: false, reason: `Need ${def.buyPrice.toLocaleString()} Bells.` };
    this.state.bells -= def.buyPrice;
    offer.bought = true;
    const itemId = offer.isGenuine ? def.id : `${def.id}_fake`;
    addItemToInventory(this.state, itemId, 1);
    if (offer.isGenuine) markCollectionDiscovered(this.state.collection, def.id);
    this.events.push({ type: 'item_gained', itemId, qty: 1 });
    this.toast(`🖼️ Bought "${def.name}"! Take it to Prof. Rufus to verify & hang in the Museum!`, 'success', 'coin');
    this.dirty = true;
    return { ok: true, isGenuine: offer.isGenuine };
  }

  public commissionCritterPlush(critterId: string): { ok: boolean; reason?: string } {
    if (this.state.visitors.sculptorCommissionedToday) {
      return { ok: false, reason: 'Pippa already sculpted your plush commission for today — visit again next week!' };
    }
    const def = CRITTERS_BY_ID[critterId];
    if (!def || def.category === 'fossil') return { ok: false, reason: 'Pick a caught fish or bug!' };
    if (getItemCount(this.state, critterId) < 3) return { ok: false, reason: `Need 3× ${def.name} for a plush commission!` };
    removeItemFromInventory(this.state, critterId, 3);
    const payout = Math.round(def.sellPrice * 3 * 1.5);
    this.state.bells += payout;
    addItemToInventory(this.state, 'pug_plushie', 1);
    this.state.visitors.sculptorCommissionedToday = true;
    this.events.push({ type: 'bells_gained', amount: payout }, { type: 'item_gained', itemId: 'pug_plushie', qty: 1 });
    this.toast(`🧶 Pippa sculpted your ${def.name} Plush & paid +${payout.toLocaleString()}🔔!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public claimStargazerGift(): { ok: boolean; reason?: string } {
    if (this.state.visitors.stargazerGiftedToday) return { ok: false, reason: 'Already claimed Luna’s celestial gift today!' };
    this.state.visitors.stargazerGiftedToday = true;
    const rareUnlearned = DIY_RECIPES.find((r) => !this.state.learnedRecipes.includes(r.id) && (r.category === 'decor' || r.category === 'seasonal' || r.id.includes('gold')));
    if (rareUnlearned) learnRecipe(this.state, rareUnlearned.id, this.events);
    addItemToInventory(this.state, 'shiny_nugget', 1);
    this.events.push({ type: 'item_gained', itemId: 'shiny_nugget', qty: 1 });
    this.toast('🌠 Luna gifted a Starlight Nugget & celestial DIY inspiration!', 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public acceptSailorQuest(): boolean {
    this.state.visitors.sailorQuestAccepted = true;
    this.toast('⚓ Dig 3 Brass Communicator Gears along the beach sand & bring them back to Capt. Barnacle!', 'info', 'ui_pop');
    this.dirty = true;
    return true;
  }

  public deliverSailorGears(): { ok: boolean; reason?: string } {
    if (this.state.visitors.sailorQuestRewarded) return { ok: false, reason: 'Already helped Capt. Barnacle today!' };
    if (getItemCount(this.state, 'communicator_gear') < 3) {
      return { ok: false, reason: `Find 3 Communicator Gears first (${getItemCount(this.state, 'communicator_gear')}/3).` };
    }
    removeItemFromInventory(this.state, 'communicator_gear', 3);
    this.state.visitors.sailorQuestRewarded = true;
    this.state.bells += 1500;
    learnRecipe(this.state, 'diy_gold_shovel', this.events);
    this.events.push({ type: 'bells_gained', amount: 1500 });
    this.toast('⚓ Blimey, thanks matey! +1,500🔔 & Golden Shovel DIY learned!', 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public claimConcertRecord(now = Date.now()): { ok: boolean; recordId?: string; reason?: string } {
    const time = getGameTime(this.state.clock, now);
    if (this.state.visitors.concertClaimedWeekKey === time.weekKey) {
      return { ok: false, reason: 'Already collected this week’s K.K. Snort Vinyl Record!' };
    }
    const nextRec = MUSIC_RECORDS.find((r) => !this.state.ownedRecords.includes(r.id)) ?? MUSIC_RECORDS[0];
    if (!this.state.ownedRecords.includes(nextRec.id)) {
      this.state.ownedRecords.push(nextRec.id);
    }
    this.state.visitors.concertClaimedWeekKey = time.weekKey;
    this.state.activeRecordId = nextRec.id;
    this.events.push({ type: 'item_gained', itemId: nextRec.id, qty: 1 });
    this.toast(`🎸 Encore! Collected & spinning "${nextRec.title}"!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true, recordId: nextRec.id };
  }

  // =========================================================================
  // PHASE 3: ART WING, MYSTERY RECRUITMENT, FLOWERS, ISLAND RATING & RECORDS
  // =========================================================================
  public donateArt(artId: string) {
    const res = this.mark(donateArtToMuseum(this.state, artId, this.events));
    if (res.ok) this.burst('confetti', this.state.player.x, this.state.player.y + 1.2, this.state.player.z);
    return res;
  }

  public getCollectionSummary() {
    return getCollectionSummary(this.state.collection, this.state.museumDonations);
  }

  public hasOpenHousingPlot(): boolean {
    const unlocked = Math.min(HOME_HOUSING_PLOTS.length, this.state.housingPlotsUnlocked ?? 2);
    return this.state.recruitedVillagers.length < unlocked;
  }

  public unlockHousingPlot(): { ok: boolean; reason?: string } {
    if (this.state.housingPlotsUnlocked >= HOME_HOUSING_PLOTS.length) {
      return { ok: false, reason: 'All 3 Smush Island housing plots are already prepared!' };
    }
    const cost = 1000;
    if (this.state.bells < cost) return { ok: false, reason: `Need ${cost} Bells to prep a new housing plot.` };
    this.state.bells -= cost;
    this.state.housingPlotsUnlocked++;
    this.toast(`🏡 Prepared Housing Plot #${this.state.housingPlotsUnlocked}! Fly to a Mystery Island to invite a new neighbor!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public inviteMysteryVillager(npcId: string): { ok: boolean; reason?: string } {
    if (!this.activeWorld || !this.hasOpenHousingPlot()) {
      return { ok: false, reason: 'No open housing plots on Home Island!' };
    }
    const npc = this.expNpcMap.get(npcId);
    if (!npc || !npc.recruitable) return { ok: false, reason: 'Not a recruitable camper.' };
    const plot = HOME_HOUSING_PLOTS[this.state.recruitedVillagers.length];
    if (!plot) return { ok: false, reason: 'No open plot coordinates.' };
    npc.recruitable = false;
    const recruitedId = `recruited_${npc.breedId}_${this.state.recruitedVillagers.length + 1}`;
    this.state.recruitedVillagers.push({
      id: recruitedId,
      name: npc.name,
      title: 'Island Neighbor',
      breedId: npc.breedId,
      coatId: npc.coatId,
      homeX: plot.x,
      homeZ: plot.z
    });
    const hx = plot.x + 0.5, hz = plot.z + 0.5;
    this.state.villagers.push({
      id: recruitedId,
      x: hx,
      y: this.getHomeDynamicTerrainField().sampleHeight(hx, hz),
      z: hz,
      yaw: 0,
      targetX: hx,
      targetZ: hz,
      pauseTimer: 0.5,
      animState: 'idle',
      animTimer: 0,
      talkCount: 0
    });
    this.burst('confetti', this.state.player.x, this.state.player.y + 1.2, this.state.player.z);
    this.toast(`🏡 ${npc.name} (${getBreedConfig(npc.breedId).name}) is moving to Smush Island!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public plantFlowerSeed(speciesId: FlowerSpeciesId, genotypeOverride?: string): { ok: boolean; reason?: string } {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') {
      return { ok: false, reason: 'Plant seeds outdoors on Home Island!' };
    }
    if (this.state.flowers.length >= 96) {
      return { ok: false, reason: 'Garden is full (96 blossoms)! Pick up a flower first.' };
    }
    const sp = FLOWER_SPECIES_BY_ID[speciesId];
    if (!sp) return { ok: false, reason: 'Unknown flower species.' };
    if (getItemCount(this.state, sp.seedItemId) <= 0) return { ok: false, reason: `Buy ${sp.name} Seeds at Smush Mart!` };
    const ft = this.getFrontTile();
    const grid = this.getActiveGrid('island');
    if (!canPlantFlowerAt(grid, ft.x, ft.z, this.state.flowers, this.state.trees, this.state.rocks, this.state.placedFurniture)) {
      return { ok: false, reason: 'Face an empty grass or cliff tile to plant!' };
    }
    removeItemFromInventory(this.state, sp.seedItemId, 1);
    const pickStarter = sp.starterGenotypes[Math.floor(this.rnd() * sp.starterGenotypes.length)];
    const genotype = genotypeOverride && genotypeOverride.length === sp.lociCount ? genotypeOverride : pickStarter.genotype;
    this.state.flowers.push({
      uid: `flw_${this.state.nextUid++}`,
      speciesId,
      x: ft.x,
      z: ft.z,
      genotype,
      watered: false,
      growthStage: 2
    });
    const pheno = resolveFlowerPhenotype({ speciesId, genotype });
    this.burst('stars', ft.x + 0.5, this.getElevationAtCurrent(ft.x + 0.5, ft.z + 0.5, 'island') + 0.35, ft.z + 0.5, pheno.hex);
    this.toast(`🌱 Planted ${pheno.colorName} ${sp.name}! Water adjacent pairs to breed hybrids at 5 AM!`, 'success', 'place');
    this.dirty = true;
    return { ok: true };
  }

  private findFrontFlower(): PlantedFlower | null {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') return null;
    const p = this.state.player;
    const ft = this.getFrontTile();
    const aimX = p.x + Math.sin(p.yaw) * 1.05;
    const aimZ = p.z + Math.cos(p.yaw) * 1.05;
    return (
      this.state.flowers.find((f) => f.x === ft.x && f.z === ft.z) ??
      this.state.flowers.find((f) => near(f.x + 0.5, f.z + 0.5, aimX, aimZ, 0.85)) ??
      null
    );
  }

  public pickupFlowerAt(x: number, z: number): { ok: boolean; speciesId?: FlowerSpeciesId } {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') return { ok: false };
    const idx = this.state.flowers.findIndex((f) => f.x === x && f.z === z);
    if (idx < 0) return { ok: false };
    const [removed] = this.state.flowers.splice(idx, 1);
    const sp = FLOWER_SPECIES_BY_ID[removed.speciesId];
    const pheno = resolveFlowerPhenotype(removed);
    if (sp) {
      addItemToInventory(this.state, sp.seedItemId, 1);
      const elev = this.getElevationAtCurrent(removed.x + 0.5, removed.z + 0.5, 'island');
      this.events.push({ type: 'item_gained', itemId: sp.seedItemId, qty: 1, x: removed.x + 0.5, y: elev + 0.45, z: removed.z + 0.5 });
      this.burst('dust', removed.x + 0.5, elev + 0.2, removed.z + 0.5, pheno.hex);
      this.toast(`🌸 Picked up ${pheno.colorName} ${sp.name} (+1 Seed Bag)`, 'info', 'pickup');
    }
    this.dirty = true;
    return { ok: true, speciesId: removed.speciesId };
  }

  public waterFrontFlower(): number {
    if (!this.isHomeIsland() || this.activeDream || this.state.player.scene !== 'island') return 0;
    const p = this.state.player;
    const ft = this.getFrontTile();
    const aimX = p.x + Math.sin(p.yaw) * 1.05;
    const aimZ = p.z + Math.cos(p.yaw) * 1.05;
    const isGold = this.state.toolStatus?.watering_can?.tier === 'gold';
    const radius = isGold ? 1 : 0;
    let wateredNow = 0;
    for (const fl of this.state.flowers) {
      const inZone =
        (Math.abs(fl.x - ft.x) <= radius && Math.abs(fl.z - ft.z) <= radius) ||
        near(fl.x + 0.5, fl.z + 0.5, aimX, aimZ, isGold ? 1.65 : 1.05);
      if (inZone) {
        if (!fl.watered) {
          fl.watered = true;
          wateredNow++;
        }
        const elev = this.getElevationAtCurrent(fl.x + 0.5, fl.z + 0.5, 'island');
        this.burst('stars', fl.x + 0.5, elev + 0.35, fl.z + 0.5, '#9ee6ff');
      }
    }
    this.events.push({ type: 'sfx', name: 'water_pour' });
    if (wateredNow > 0) {
      progressDailyTask(this.state, 'water_flower', wateredNow, this.events);
      consumeToolDurability(this.state.toolStatus, 'watering_can', this.events, { x: p.x, y: p.y, z: p.z });
      this.toast(`🚿 Watered ${wateredNow} blossom${wateredNow > 1 ? 's' : ''}! Ready for 5 AM Mendelian breeding!`, 'success');
      this.dirty = true;
    } else {
      this.burst('dust', ft.x + 0.5, this.getElevationAtCurrent(ft.x + 0.5, ft.z + 0.5, 'island') + 0.15, ft.z + 0.5, '#b8ecff');
      this.toast('🚿 Spritz! Face unwatered flowers to help them breed.', 'info');
    }
    return wateredNow;
  }

  public inspectFrontFlower() {
    const ft = this.getFrontTile();
    const atFront = inspectFlowerAtTile(this.getActiveFlowers(), ft.x, ft.z);
    if (atFront) return atFront;
    const p = this.state.player;
    return inspectFlowerAtTile(this.getActiveFlowers(), Math.floor(p.x), Math.floor(p.z));
  }

  public getIslandRating(): IslandRatingReport {
    return calculateIslandRating({
      placedFurniture: this.state.placedFurniture,
      trees: this.state.trees,
      flowers: this.state.flowers,
      terraforming: this.state.terraforming,
      villagers: this.state.villagers,
      recruitedCount: this.state.recruitedVillagers?.length ?? 0,
      bridgesCount: HOME_BRIDGES.length,
      rampsCount: HOME_RAMPS.length
    });
  }

  public playStereoRecord(recordId: string | null): boolean {
    if (recordId === null) {
      this.state.activeRecordId = null;
      this.toast('🎵 Returned to 24-Hour Live Island Soundtrack', 'info', 'ui_click');
      this.dirty = true;
      return true;
    }
    const def = MUSIC_RECORDS_BY_ID[recordId];
    if (!def || !this.state.ownedRecords.includes(recordId)) return false;
    this.state.activeRecordId = recordId;
    this.toast(`📻 Now Spinning: ${def.title} (${def.vibe})`, 'success', 'ui_pop');
    this.dirty = true;
    return true;
  }

  private cycleStereoRecord() {
    const owned = this.state.ownedRecords;
    if (owned.length === 0) return;
    if (!this.state.activeRecordId) {
      this.playStereoRecord(owned[0]);
      return;
    }
    const idx = owned.indexOf(this.state.activeRecordId);
    if (idx < 0 || idx === owned.length - 1) this.playStereoRecord(null);
    else this.playStereoRecord(owned[idx + 1]);
  }

  // =========================================================================
  // PHASE 4: CALENDAR HOLIDAYS & ASYNC READ-ONLY NAP DREAMS
  // =========================================================================
  public getActiveHolidayInfo(now = Date.now()): HolidayEventDef | null {
    const t = getGameTime(this.state.clock, now);
    return getActiveHoliday(t.month, t.day, this.state.holidayOverride);
  }

  public claimHolidayGift(now = Date.now()): { ok: boolean; reason?: string } {
    const h = this.getActiveHolidayInfo(now);
    if (!h) return { ok: false, reason: 'No holiday event active today.' };
    const yearKey = `${h.id}_${getGameTime(this.state.clock, now).year}`;
    if (this.state.holidayClaimedIds.includes(yearKey) || this.state.holidayClaimedIds.includes(h.id)) {
      return { ok: false, reason: `Already claimed ${h.name} gift this year!` };
    }
    this.state.holidayClaimedIds.push(yearKey);
    this.state.bells += h.rewardBells;
    this.state.taskManager.miles += h.rewardMiles;
    this.events.push({ type: 'bells_gained', amount: h.rewardBells });
    if (h.rewardRecipeId) learnRecipe(this.state, h.rewardRecipeId, this.events);
    if (h.rewardFurnitureId) {
      addItemToInventory(this.state, h.rewardFurnitureId, 1);
      this.events.push({ type: 'item_gained', itemId: h.rewardFurnitureId, qty: 1 });
    }
    this.burst('confetti', this.state.player.x, this.state.player.y + 1.2, this.state.player.z);
    this.toast(`${h.icon} Happy ${h.name}! +${h.rewardBells}🔔 & +${h.rewardMiles} Miles!`, 'success', 'fanfare');
    this.dirty = true;
    return { ok: true };
  }

  public exportDreamCode(): { dreamCode: string; shareString: string } {
    const snap = createDreamSnapshotFromState(this.state, this.getIslandRating().stars);
    return { dreamCode: snap.dreamCode, shareString: encodeDreamSnapshot(snap) };
  }

  public enterDreamSnapshot(rawCode: string): { ok: boolean; snapshot?: DreamSnapshot; reason?: string } {
    const snap = decodeDreamSnapshot(rawCode);
    if (!snap) return { ok: false, reason: 'Invalid Nap Dream string (must start with SMUSH-DREAM-).' };
    this.cancelFishing();
    this.clearTransientWorldModes();
    this.activeWorld = null;
    if (!this.dreamReturnPos) {
      this.dreamReturnPos = {
        scene: this.state.player.scene,
        x: this.state.player.x,
        y: this.state.player.y,
        z: this.state.player.z,
        yaw: this.state.player.yaw
      };
    }
    const tf = createInitialTerraformingState();
    tf.overrides = JSON.parse(JSON.stringify(snap.overrides ?? {}));
    tf.revision = 9999;
    this.dreamTerraformingCache = tf;
    this.dreamGridCache = buildHomeGridWithOverrides(tf);
    const sculptedTiles = new Set<string>(
      Object.entries(tf.overrides)
        .filter(([, ov]) => ov.elevation !== undefined || ov.terrainType !== undefined)
        .map(([k]) => k)
    );
    this.dreamFieldCache = sculptedTiles.size > 0
      ? buildIslandTerrainField({
          grid: this.dreamGridCache,
          seed: HOME_ISLAND_SPEC.seed,
          isHome: true,
          pierX: HOME_PIER.pierX,
          pierZ: HOME_PIER.pierZ,
          seaplaneX: HOME_PIER.seaplaneX,
          seaplaneZ: HOME_PIER.seaplaneZ,
          bridges: HOME_BRIDGES,
          ramps: HOME_RAMPS,
          waterfalls: HOME_WATERFALLS,
          sculptedTiles
        })
      : getHomeTerrainField();
    this.activeDream = snap;
    Object.assign(this.state.player, {
      scene: 'island' as SceneId,
      x: 13.5,
      z: 16.5,
      y: this.getElevationAtCurrent(13.5, 16.5, 'island'),
      yaw: 0,
      animState: 'happy_wiggle' as const,
      animTimer: 0.7
    });
    this.burst('stars', 13.5, 1.2, 16.5, '#d6c7ff');
    this.toast(`☁️ Drifted into ${snap.islandTitle} (${snap.dreamCode}) — Read-only Dream! Walk to Pier or Wake Up anytime.`, 'success', 'fanfare');
    return { ok: true, snapshot: snap };
  }

  public exitDreamSnapshot(): boolean {
    if (!this.activeDream) return false;
    this.clearTransientWorldModes();
    const ret = this.dreamReturnPos;
    this.clearActiveDreamCache();
    if (ret) {
      Object.assign(this.state.player, ret);
    } else {
      Object.assign(this.state.player, { scene: 'island' as SceneId, x: 9.5, z: 16.5, y: this.getElevationAtCurrent(9.5, 16.5, 'island'), yaw: 0 });
    }
    this.toast('☀️ Woke up safely in your own cozy Smush Island!', 'info', 'door');
    return true;
  }
  public exportSaveJson = () => {
    if (this.activeDream && this.dreamReturnPos) {
      return serializeGameState({
        ...this.state,
        player: { ...this.state.player, ...this.dreamReturnPos }
      });
    }
    return serializeGameState(this.state);
  };
  public importSaveJson(raw: string, now = Date.now()) {
    const s = deserializeGameState(raw, now); if (!s) return false;
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    this.activeWorld = null;
    this.homeGridRev = -1;
    this.homeFieldRev = -1;
    this.clearNpcLifeRuntime();
    this.state = s;
    this.worldClock.syncBaseline(s.clock, now);
    rolloverDayIfNeeded(s, now);
    if (s.currentIslandId && s.currentIslandId !== 'home') {
      this.activateExplorationIsland(s.currentIslandId, true, now, Boolean(s.currentIslandIsMystery));
    } else {
      this.state.currentIslandId = 'home';
      this.state.currentIslandIsMystery = false;
      this.ensurePlayerOnSafeDryLand();
      this.clearOverlappingVillagersFromPlayer();
      this.refreshCritterSpawns(now);
    }
    this.dirty = true; return true;
  }
  public resetSave(now = Date.now()) {
    this.clearTransientWorldModes();
    this.clearActiveDreamCache();
    this.activeWorld = null;
    this.homeGridRev = -1;
    this.homeFieldRev = -1;
    this.clearNpcLifeRuntime();
    this.state = createInitialGameState(now);
    this.worldClock.syncBaseline(this.state.clock, now);
    this.refreshCritterSpawns(now);
    this.toast('Save reset');
    this.dirty = true;
  }
}
