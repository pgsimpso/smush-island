/**
 * Autonomous Living Daily-Routine Villager Life Simulation.
 * Pure TypeScript (zero Three.js / Tone.js / DOM imports) so it stays 100% deterministic and unit-testable.
 *
 * Combines:
 *  - Per-villager continuous cellular need states (rest, social, curiosity, vigor)
 *  - Circadian time-of-day weighting (morning stretches & gardening -> afternoon bug-chasing & shopping -> evening campfire & fishing -> night stargazing)
 *  - Personality archetypes (Napper, Trendsetter, Zen Gardener, Jogger, Island Explorer)
 *  - Real world affordance scanning (unoccupied benches/stools/beds, live critters, dry river/pond/ocean banks, campfires, Zen Garden, trees, shops, neighbors)
 *  - Strict ZERO resource depletion guarantee (villagers playfully net-swoop, fish-bob, and admire trees without ever consuming player critters, fruit, rocks, or fossils!)
 */

import { FURNITURE_BY_ID } from '../data/furniture';
import type { TimePeriod } from '../data/types';
import type { PlantedFlower } from './flowers';
import type { IslandLandmarkNode } from './islandGen';
import { getRotatedFootprint } from './placement';
import type { IslandTerrainField } from './terrainField';
import {
  ISLAND_BUILDINGS,
  type PlacedFurniture,
  type SpawnedCritter,
  type TileGrid,
  type TreeNode,
  type VillagerActivityKind,
  type VillagerRuntime
} from './worldMap';
import { HOME_ZEN_GARDEN } from './zenGarden';

export interface VillagerNeeds {
  /** 0 = tired/ready to sit or warm up, 1 = fully rested */
  rest: number;
  /** 0 = lonely/wants to chat, 1 = socially fulfilled */
  social: number;
  /** 0 = restless/wants to explore, fish, or chase bugs, 1 = satisfied */
  curiosity: number;
  /** 0 = wants to stretch/exercise, 1 = limber */
  vigor: number;
}

export interface VillagerRoutineGoal {
  kind: VillagerActivityKind;
  phase: 'travel' | 'perform';
  /** Walkable approach point to route toward via A*. */
  approachX: number;
  approachZ: number;
  /** Direction to face once performing the activity. */
  faceX: number;
  faceZ: number;
  /** Total duration (s) to perform once arrived. */
  performDuration: number;
  /** Elapsed time (s) in perform phase. */
  performElapsed: number;
  /** Optional furniture UID reserved (e.g., bench/stool/campfire). */
  furnitureUid?: string;
  /** Exact seat perch coordinates when sitting on furniture. */
  seatX?: number;
  seatY?: number;
  seatZ?: number;
  seatYaw?: number;
  /** Saved safe walkable point to step back onto when standing up from a seat. */
  unseatX?: number;
  unseatZ?: number;
  /** Optional target critter UID (purely playful — NEVER removes critter!). */
  critterUid?: string;
  /** Optional water target point for NPC fishing bobber. */
  waterX?: number;
  waterY?: number;
  waterZ?: number;
  /** Optional paired neighbor ID for two-way chats. */
  partnerId?: string;
  /** Periodic internal pulse timer (net swing, nibble, chat turn). */
  actionPulseTimer: number;
  /** True once a playful swing/cast has triggered this activity. */
  actionTriggered: boolean;
  /** Human-readable context snippet for dialogue. */
  label: string;
}

export interface VillagerLifeContext {
  isHome: boolean;
  period: TimePeriod;
  grid: TileGrid;
  field: IslandTerrainField;
  placedFurniture: readonly PlacedFurniture[];
  trees: readonly TreeNode[];
  flowers?: readonly PlantedFlower[];
  critters: readonly SpawnedCritter[];
  landmark: IslandLandmarkNode | null;
  villagers: readonly VillagerRuntime[];
  player: { x: number; y: number; z: number };
  canStandStatic: (wx: number, wz: number, elev: number) => boolean;
  rnd: () => number;
  activeGoals: ReadonlyMap<string, VillagerRoutineGoal>;
  lastActivityById: ReadonlyMap<string, VillagerActivityKind>;
}

const SEAT_HEIGHT_BY_FURNITURE: Record<string, number> = {
  bone_bench: 0.40,
  wooden_stool: 0.49,
  cozy_dog_bed: 0.24,
  picnic_blanket: 0.05
};

export function isSeatableFurniture(furnitureId: string): boolean {
  return furnitureId in SEAT_HEIGHT_BY_FURNITURE;
}

type PersonalityKey = 'napper' | 'trendsetter' | 'zen' | 'jogger' | 'explorer';

function getPersonality(villagerId: string): PersonalityKey {
  if (villagerId === 'villager_winston') return 'napper';
  if (villagerId === 'villager_fifi') return 'trendsetter';
  if (villagerId === 'villager_mochi') return 'zen';
  if (villagerId === 'villager_rocky') return 'jogger';
  return 'explorer';
}

export function createInitialVillagerNeeds(villagerId: string): VillagerNeeds {
  const p = getPersonality(villagerId);
  if (p === 'napper') return { rest: 0.32, social: 0.65, curiosity: 0.52, vigor: 0.78 };
  if (p === 'trendsetter') return { rest: 0.72, social: 0.34, curiosity: 0.42, vigor: 0.58 };
  if (p === 'zen') return { rest: 0.55, social: 0.62, curiosity: 0.35, vigor: 0.65 };
  if (p === 'jogger') return { rest: 0.80, social: 0.55, curiosity: 0.44, vigor: 0.28 };
  return { rest: 0.60, social: 0.52, curiosity: 0.38, vigor: 0.52 };
}

/** Updates cellular internal needs over `dt` seconds based on what the villager is currently doing. */
export function tickVillagerNeeds(needs: VillagerNeeds, activity: VillagerActivityKind | undefined, performing: boolean, dt: number): void {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  // Baseline gentle drift toward wanting activities
  needs.rest = clamp(needs.rest - dt * 0.012);
  needs.social = clamp(needs.social - dt * 0.011);
  needs.curiosity = clamp(needs.curiosity - dt * 0.014);
  needs.vigor = clamp(needs.vigor - dt * 0.010);

  if (!performing) return;
  switch (activity) {
    case 'sit_bench':
      needs.rest = clamp(needs.rest + dt * 0.095);
      break;
    case 'warm_fire':
      needs.rest = clamp(needs.rest + dt * 0.075);
      needs.social = clamp(needs.social + dt * 0.03);
      break;
    case 'chat_neighbor':
      needs.social = clamp(needs.social + dt * 0.11);
      break;
    case 'chase_critter':
      needs.curiosity = clamp(needs.curiosity + dt * 0.09);
      needs.rest = clamp(needs.rest - dt * 0.018);
      break;
    case 'fish_shore':
      needs.curiosity = clamp(needs.curiosity + dt * 0.075);
      needs.rest = clamp(needs.rest + dt * 0.035);
      break;
    case 'admire_zen':
      needs.rest = clamp(needs.rest + dt * 0.06);
      needs.curiosity = clamp(needs.curiosity + dt * 0.055);
      break;
    case 'inspect_nature':
    case 'window_shop':
      needs.curiosity = clamp(needs.curiosity + dt * 0.08);
      break;
    case 'plaza_stretch':
      needs.vigor = clamp(needs.vigor + dt * 0.12);
      needs.rest = clamp(needs.rest - dt * 0.014);
      break;
    case 'sing_plaza':
      needs.social = clamp(needs.social + dt * 0.09);
      needs.vigor = clamp(needs.vigor + dt * 0.05);
      break;
    case 'tend_flower':
      needs.curiosity = clamp(needs.curiosity + dt * 0.09);
      needs.rest = clamp(needs.rest + dt * 0.02);
      break;
    default:
      break;
  }
}

/** Computes the seat surface position, outward facing angle, and walkable front approach tile for a seatable furniture piece. */
export function computeSeatSpot(
  furn: PlacedFurniture,
  field: IslandTerrainField,
  canStandStatic: (wx: number, wz: number, elev: number) => boolean,
  villagerElev: number
): { seatX: number; seatY: number; seatZ: number; seatYaw: number; approachX: number; approachZ: number } | null {
  const def = FURNITURE_BY_ID[furn.furnitureId];
  const seatOffY = SEAT_HEIGHT_BY_FURNITURE[furn.furnitureId];
  if (!def || seatOffY === undefined) return null;

  const fp = getRotatedFootprint(furn.furnitureId, furn.rotation);
  const cx = furn.x + fp.width * 0.5;
  const cz = furn.z + fp.depth * 0.5;
  const baseElev = field.sampleHeight(cx, cz);
  if (Math.abs(baseElev - villagerElev) > 0.25) return null;

  // Furniture local +Z rotated by -(rotation * PI / 180) matches WorldRenderer's root.rotation.y!
  const rotRad = -(furn.rotation * Math.PI) / 180;
  const fwdX = Math.sin(rotRad);
  const fwdZ = Math.cos(rotRad);

  // Try front side first, then all 4 cardinal sides in case furniture sits near a wall/path
  const tryDirs: Array<[number, number, number]> = [
    [fwdX, fwdZ, Math.atan2(fwdX, fwdZ)],
    [-fwdX, -fwdZ, Math.atan2(-fwdX, -fwdZ)],
    [fwdZ, -fwdX, Math.atan2(fwdZ, -fwdX)],
    [-fwdZ, fwdX, Math.atan2(-fwdZ, fwdX)]
  ];

  for (const [dx, dz, yaw] of tryDirs) {
    const reach = (Math.abs(dx) > 0.5 ? fp.width : fp.depth) * 0.5 + 0.62;
    const ax = cx + dx * reach;
    const az = cz + dz * reach;
    if (canStandStatic(ax, az, villagerElev)) {
      return {
        seatX: cx + dx * 0.06,
        seatY: baseElev + seatOffY,
        seatZ: cz + dz * 0.06,
        seatYaw: yaw,
        approachX: ax,
        approachZ: az
      };
    }
  }
  return null;
}

/** Finds a safe dry riverbank, pond bank, or beach stand-point facing clear open water for peaceful NPC fishing. */
export function findNearbyFishingSpot(
  originX: number,
  originZ: number,
  elev: number,
  grid: TileGrid,
  field: IslandTerrainField,
  canStandStatic: (wx: number, wz: number, elev: number) => boolean,
  rnd: () => number,
  maxRadius = 11
): { standX: number; standZ: number; waterX: number; waterY: number; waterZ: number } | null {
  const candidates: Array<{ standX: number; standZ: number; waterX: number; waterY: number; waterZ: number; dist: number }> = [];
  const cardinals: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const baseAng = rnd() * Math.PI * 2;
  const maxR = Math.min(maxRadius, 10);

  // Fast radial ring probe (~48 lightweight probes instead of scanning 529 tiles!)
  for (let r = 1.5; r <= maxR; r += 1.7) {
    const spokes = r < 4 ? 8 : 12;
    for (let k = 0; k < spokes; k++) {
      const ang = baseAng + (k / spokes) * Math.PI * 2;
      const sx = Math.floor(originX + Math.cos(ang) * r) + 0.5;
      const sz = Math.floor(originZ + Math.sin(ang) * r) + 0.5;
      if (sx < 2 || sx > grid.width - 2 || sz < 2 || sz > grid.depth - 2) continue;
      // Never fish from wooden bridges or cliff ramps; stand firmly on dry riverbank/beach!
      const standTile = grid.tiles[Math.floor(sz) * grid.width + Math.floor(sx)];
      if (!standTile || standTile.kind === 'bridge' || standTile.kind === 'ramp') continue;
      if (field.sampleWaterHabitat(sx, sz) !== null) continue;
      // Ultra-cheap O(1) dry shoreline filter BEFORE full static obstacle check!
      const landCl = field.sampleLandClearance(sx, sz);
      if (landCl < 0.48 || landCl > 1.62) continue;
      if (!canStandStatic(sx, sz, elev)) continue;

      for (const [dx, dz] of cardinals) {
        const wx = sx + dx * 2.25;
        const wz = sz + dz * 2.25;
        const hab = field.sampleWaterHabitat(wx, wz);
        if (!hab) continue;
        if (field.sampleWaterClearance(wx, wz) < 0.28) continue;
        const wy = field.sampleWaterSurfaceY(wx, wz);
        if (Math.abs(wy - elev) > 0.65) continue;
        // Make sure the cast line doesn't pass straight through a bridge, building, or cliff wall
        const midX = sx + dx * 1.1;
        const midZ = sz + dz * 1.1;
        const midTile = grid.tiles[Math.floor(midZ) * grid.width + Math.floor(midX)];
        if (midTile?.kind === 'bridge' || midTile?.kind === 'ramp') continue;
        candidates.push({ standX: sx, standZ: sz, waterX: wx, waterY: wy, waterZ: wz, dist: r });
        break;
      }
      if (candidates.length >= 6) break;
    }
    if (candidates.length >= 6) break;
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rnd() * candidates.length)] ?? candidates[0];
}

interface CandidateGoal {
  goal: VillagerRoutineGoal;
  score: number;
}

/**
 * Evaluates all real interactive world affordances around a villager and selects a purposeful,
 * personality- and time-of-day-appropriate daily activity using utility scoring.
 */
export function chooseNextVillagerGoal(
  v: VillagerRuntime,
  needs: VillagerNeeds,
  homeX: number,
  homeZ: number,
  wanderR: number,
  ctx: VillagerLifeContext
): VillagerRoutineGoal | null {
  const personality = getPersonality(v.id);
  const lastKind = ctx.lastActivityById.get(v.id);
  const searchR = Math.max(8, wanderR + 7.5);
  const candidates: CandidateGoal[] = [];

  const repeatPenalty = (kind: VillagerActivityKind) => (kind === lastKind ? 0.34 : 1.0);
  const isFurnitureReserved = (uid: string) => {
    for (const [oid, g] of ctx.activeGoals) {
      if (oid !== v.id && g.furnitureUid === uid) return true;
    }
    return false;
  };

  // 1. SIT ON BENCH / STOOL / CUSHION / PICNIC BLANKET (Home Island placed furniture)
  if (ctx.isHome) {
    let bestSeat: { furn: PlacedFurniture; spot: NonNullable<ReturnType<typeof computeSeatSpot>>; dist: number } | null = null;
    for (const furn of ctx.placedFurniture) {
      if (furn.scene !== 'island' || !isSeatableFurniture(furn.furnitureId)) continue;
      if (isFurnitureReserved(furn.uid)) continue;
      const dist = Math.hypot(furn.x + 0.5 - v.x, furn.z + 0.5 - v.z);
      if (dist > searchR + 4) continue;
      const spot = computeSeatSpot(furn, ctx.field, ctx.canStandStatic, v.y);
      if (!spot) continue;
      if (!bestSeat || dist < bestSeat.dist) bestSeat = { furn, spot, dist };
    }
    if (bestSeat) {
      const fName = FURNITURE_BY_ID[bestSeat.furn.furnitureId]?.name ?? 'bench';
      let w = 1.15 + (1 - needs.rest) * 2.2;
      if (personality === 'napper') w *= 1.65;
      if (ctx.period === 'evening' || ctx.period === 'night') w *= 1.35;
      candidates.push({
        score: w * repeatPenalty('sit_bench'),
        goal: {
          kind: 'sit_bench',
          phase: 'travel',
          approachX: bestSeat.spot.approachX,
          approachZ: bestSeat.spot.approachZ,
          faceX: bestSeat.spot.seatX + Math.sin(bestSeat.spot.seatYaw) * 2,
          faceZ: bestSeat.spot.seatZ + Math.cos(bestSeat.spot.seatYaw) * 2,
          performDuration: 10 + ctx.rnd() * 8,
          performElapsed: 0,
          furnitureUid: bestSeat.furn.uid,
          seatX: bestSeat.spot.seatX,
          seatY: bestSeat.spot.seatY,
          seatZ: bestSeat.spot.seatZ,
          seatYaw: bestSeat.spot.seatYaw,
          unseatX: bestSeat.spot.approachX,
          unseatZ: bestSeat.spot.approachZ,
          actionPulseTimer: 0,
          actionTriggered: false,
          label: `relaxing on the ${fName}`
        }
      });
    }
  }

  // 2. PLAYFUL CRITTER NET-CHASING (ZERO critter removal — purely lively observation & swoop!)
  const landCritters = ctx.critters.filter((c) => {
    if (c.category !== 'land_air') return false;
    const gElev = ctx.field.sampleHeight(c.x, c.z);
    if (Math.abs(gElev - v.y) > 0.35) return false;
    return Math.hypot(c.x - v.x, c.z - v.z) <= searchR + 2;
  });
  if (landCritters.length > 0) {
    const target = landCritters[Math.floor(ctx.rnd() * landCritters.length)];
    const dx = v.x - target.x, dz = v.z - target.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const ax = target.x + (dx / len) * 1.25;
    const az = target.z + (dz / len) * 1.25;
    if (ctx.canStandStatic(ax, az, v.y)) {
      let w = 1.05 + (1 - needs.curiosity) * 1.75;
      if (personality === 'jogger' || personality === 'trendsetter' || personality === 'explorer') w *= 1.35;
      if (ctx.period === 'afternoon') w *= 1.4;
      if (ctx.period === 'night') w *= 0.45;
      candidates.push({
        score: w * repeatPenalty('chase_critter'),
        goal: {
          kind: 'chase_critter',
          phase: 'travel',
          approachX: ax,
          approachZ: az,
          faceX: target.x,
          faceZ: target.z,
          performDuration: 4.5 + ctx.rnd() * 3.0,
          performElapsed: 0,
          critterUid: target.uid,
          actionPulseTimer: 1.0,
          actionTriggered: false,
          label: 'spotting island critters with a net'
        }
      });
    }
  }

  // 3. PEACEFUL SHORELINE FISHING (casts rod & bobs peacefully — NEVER depletes fish!)
  const fishSpot = findNearbyFishingSpot(v.x, v.z, v.y, ctx.grid, ctx.field, ctx.canStandStatic, ctx.rnd, Math.min(11, searchR));
  if (fishSpot) {
    let w = 0.98 + (1 - needs.curiosity) * 1.35 + (1 - needs.rest) * 0.7;
    if (personality === 'napper' || personality === 'zen' || personality === 'explorer') w *= 1.32;
    if (ctx.period === 'morning' || ctx.period === 'evening') w *= 1.35;
    candidates.push({
      score: w * repeatPenalty('fish_shore'),
      goal: {
        kind: 'fish_shore',
        phase: 'travel',
        approachX: fishSpot.standX,
        approachZ: fishSpot.standZ,
        faceX: fishSpot.waterX,
        faceZ: fishSpot.waterZ,
        performDuration: 11 + ctx.rnd() * 7,
        performElapsed: 0,
        waterX: fishSpot.waterX,
        waterY: fishSpot.waterY,
        waterZ: fishSpot.waterZ,
        actionPulseTimer: 0.65,
        actionTriggered: false,
        label: 'fishing peacefully by the water'
      }
    });
  }

  // 4. WARMING PAWS BY CAMPFIRE (Home Island placed campfires — huge evening/night favorite!)
  if (ctx.isHome) {
    for (const furn of ctx.placedFurniture) {
      if (furn.scene !== 'island' || furn.furnitureId !== 'campfire_pit') continue;
      const fx = furn.x + 0.5, fz = furn.z + 0.5;
      if (Math.abs(ctx.field.sampleHeight(fx, fz) - v.y) > 0.35) continue;
      if (Math.hypot(fx - v.x, fz - v.z) > searchR + 6) continue;
      // Pick a clear cozy spot around the fire ring
      const baseAng = ctx.rnd() * Math.PI * 2;
      for (let k = 0; k < 6; k++) {
        const ang = baseAng + (k * Math.PI) / 3;
        const ax = fx + Math.sin(ang) * 1.45;
        const az = fz + Math.cos(ang) * 1.45;
        if (!ctx.canStandStatic(ax, az, v.y)) continue;
        let w = 0.75 + (1 - needs.rest) * 1.2;
        if (ctx.period === 'evening') w *= 2.1;
        else if (ctx.period === 'night') w *= 2.8;
        else if (ctx.period === 'afternoon') w *= 0.48;
        if (personality === 'napper') w *= 1.3;
        candidates.push({
          score: w * repeatPenalty('warm_fire'),
          goal: {
            kind: 'warm_fire',
            phase: 'travel',
            approachX: ax,
            approachZ: az,
            faceX: fx,
            faceZ: fz,
            performDuration: 9 + ctx.rnd() * 7,
            performElapsed: 0,
            furnitureUid: furn.uid,
            actionPulseTimer: 2.2,
            actionTriggered: false,
            label: 'warming paws by the crackling campfire'
          }
        });
        break;
      }
      break;
    }
  }

  // 5. ADMIRE KYOTO ZEN GARDEN (Mochi's signature daily meditation on Home Island's upper mesa!)
  if (ctx.isHome && Math.abs(v.y - HOME_ZEN_GARDEN.elevation) < 0.3) {
    const spots: readonly [number, number][] = [
      [HOME_ZEN_GARDEN.minX - 1.15, HOME_ZEN_GARDEN.centerZ],
      [HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.maxZ + 1.15],
      [HOME_ZEN_GARDEN.maxX + 1.15, HOME_ZEN_GARDEN.centerZ - 0.4]
    ];
    const valid = spots.filter(([x, z]) => ctx.canStandStatic(x, z, v.y));
    if (valid.length > 0) {
      const [ax, az] = valid[Math.floor(ctx.rnd() * valid.length)];
      let w = personality === 'zen' ? 2.5 : 0.9;
      if (ctx.period === 'morning' || ctx.period === 'evening') w *= 1.35;
      candidates.push({
        score: w * repeatPenalty('admire_zen'),
        goal: {
          kind: 'admire_zen',
          phase: 'travel',
          approachX: ax,
          approachZ: az,
          faceX: HOME_ZEN_GARDEN.centerX,
          faceZ: HOME_ZEN_GARDEN.centerZ,
          performDuration: 8.5 + ctx.rnd() * 6,
          performElapsed: 0,
          actionPulseTimer: 2.5,
          actionTriggered: false,
          label: 'meditating beside the Zen Garden sand'
        }
      });
    }
  }

  // 6. NEIGHBOR CHAT (Pairs with another nearby free wandering villager at polite 1.55m conversational spacing!)
  const freePartner = ctx.villagers.find((other) => {
    if (other.id === v.id) return false;
    if (Math.abs(other.y - v.y) > 0.3) return false;
    if (other.sitting) return false;
    if (Math.hypot(other.x - v.x, other.z - v.z) > 9.5) return false;
    const og = ctx.activeGoals.get(other.id);
    // Join an idle or strolling neighbor (never interrupt someone busy fishing/sitting/already chatting!)
    return !og || og.kind === 'stroll';
  });
  if (freePartner) {
    const dx = v.x - freePartner.x, dz = v.z - freePartner.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    // Stand politely 1.55m away (> 2× solid separation!)
    const ax = freePartner.x + (dx / len) * 1.55;
    const az = freePartner.z + (dz / len) * 1.55;
    if (ctx.canStandStatic(ax, az, v.y)) {
      let w = 0.85 + (1 - needs.social) * 2.1;
      if (personality === 'trendsetter') w *= 1.55;
      if (ctx.period === 'afternoon') w *= 1.25;
      candidates.push({
        score: w * repeatPenalty('chat_neighbor'),
        goal: {
          kind: 'chat_neighbor',
          phase: 'travel',
          approachX: ax,
          approachZ: az,
          faceX: freePartner.x,
          faceZ: freePartner.z,
          performDuration: 7.5 + ctx.rnd() * 5,
          performElapsed: 0,
          partnerId: freePartner.id,
          actionPulseTimer: 1.6,
          actionTriggered: false,
          label: 'catching up with a neighbor'
        }
      });
    }
  }

  // 7. INSPECT TREES / ORCHARD / ISLAND LANDMARK (NEVER shakes fruit or chops wood!)
  const nearbyTrees = ctx.trees.filter((tr) => {
    const tx = tr.x + 0.5, tz = tr.z + 0.5;
    return Math.abs(ctx.field.sampleHeight(tx, tz) - v.y) <= 0.35 && Math.hypot(tx - v.x, tz - v.z) <= searchR;
  });
  if (nearbyTrees.length > 0) {
    const tr = nearbyTrees[Math.floor(ctx.rnd() * nearbyTrees.length)];
    const tx = tr.x + 0.5, tz = tr.z + 0.5;
    const ang = Math.atan2(v.x - tx, v.z - tz);
    const ax = tx + Math.sin(ang) * 1.38;
    const az = tz + Math.cos(ang) * 1.38;
    if (ctx.canStandStatic(ax, az, v.y)) {
      let w = 0.78 + (1 - needs.curiosity) * 1.1;
      if (personality === 'zen') w *= 1.25;
      candidates.push({
        score: w * repeatPenalty('inspect_nature'),
        goal: {
          kind: 'inspect_nature',
          phase: 'travel',
          approachX: ax,
          approachZ: az,
          faceX: tx,
          faceZ: tz,
          performDuration: 5.5 + ctx.rnd() * 4.5,
          performElapsed: 0,
          actionPulseTimer: 2.0,
          actionTriggered: false,
          label: 'admiring the island orchard'
        }
      });
    }
  } else if (!ctx.isHome && ctx.landmark && Math.abs(ctx.landmark.elevation - v.y) <= 0.35) {
    const lx = ctx.landmark.x + 0.5, lz = ctx.landmark.z + 0.5;
    const ang = Math.atan2(v.x - lx, v.z - lz);
    const ax = lx + Math.sin(ang) * 2.2;
    const az = lz + Math.cos(ang) * 2.2;
    if (ctx.canStandStatic(ax, az, v.y)) {
      candidates.push({
        score: 1.1 * repeatPenalty('inspect_nature'),
        goal: {
          kind: 'inspect_nature',
          phase: 'travel',
          approachX: ax,
          approachZ: az,
          faceX: lx,
          faceZ: lz,
          performDuration: 6.5 + ctx.rnd() * 4,
          performElapsed: 0,
          actionPulseTimer: 2.2,
          actionTriggered: false,
          label: 'taking in the island sights'
        }
      });
    }
  }

  // 8. WINDOW-SHOP AT SMUSH MART OR MUSEUM (Home Island lower meadow only, well clear of doors!)
  if (ctx.isHome && v.y < 0.35) {
    const shops = ISLAND_BUILDINGS.filter((b) => b.kind === 'shop' || b.kind === 'museum');
    const pickB = shops[Math.floor(ctx.rnd() * shops.length)];
    if (pickB) {
      // Stand off to the side of the door apron so Pip can ALWAYS enter cleanly!
      const ax = pickB.originX + 0.6;
      const az = pickB.originZ + pickB.depth + 0.9;
      if (Math.hypot(ax - v.x, az - v.z) <= searchR + 6 && ctx.canStandStatic(ax, az, v.y)) {
        let w = 0.72 + (1 - needs.curiosity) * 1.1;
        if (personality === 'trendsetter') w *= 1.85;
        if (ctx.period === 'afternoon') w *= 1.3;
        if (ctx.period === 'night') w *= 0.25;
        candidates.push({
          score: w * repeatPenalty('window_shop'),
          goal: {
            kind: 'window_shop',
            phase: 'travel',
            approachX: ax,
            approachZ: az,
            faceX: pickB.originX + pickB.width * 0.5,
            faceZ: pickB.originZ + pickB.depth * 0.5,
            performDuration: 6.5 + ctx.rnd() * 4.5,
            performElapsed: 0,
            actionPulseTimer: 2.1,
            actionTriggered: false,
            label: pickB.kind === 'shop' ? 'browsing displays at Smush Mart' : 'checking out the Museum exhibits'
          }
        });
      }
    }
  }

  // 9. MORNING PLAZA STRETCH / ISLAND EXERCISE!
  const stretchX = ctx.isHome && v.y < 0.35 ? 13.5 + (ctx.rnd() - 0.5) * 2.4 : homeX + (ctx.rnd() - 0.5) * 2.6;
  const stretchZ = ctx.isHome && v.y < 0.35 ? 16.5 + (ctx.rnd() - 0.5) * 2.4 : homeZ + (ctx.rnd() - 0.5) * 2.6;
  if (ctx.canStandStatic(stretchX, stretchZ, v.y)) {
    let w = 0.72 + (1 - needs.vigor) * 1.85;
    if (personality === 'jogger') w *= 1.85;
    if (ctx.period === 'morning') w *= 1.65;
    if (ctx.period === 'night') w *= 0.3;
    candidates.push({
      score: w * repeatPenalty('plaza_stretch'),
      goal: {
        kind: 'plaza_stretch',
        phase: 'travel',
        approachX: stretchX,
        approachZ: stretchZ,
        faceX: stretchX,
        faceZ: stretchZ + 2,
        performDuration: 6.5 + ctx.rnd() * 4,
        performElapsed: 0,
        actionPulseTimer: 1.5,
        actionTriggered: false,
        label: ctx.period === 'morning' ? 'doing morning island stretches' : 'getting in a playful stretch'
      }
    });
  }

  // 10. SINGING IN THE PLAZA / BESIDE A PLACED STEREO RADIO (ACNH classic cozy moment!)
  if (ctx.isHome && v.y < 0.35) {
    const stereo = ctx.placedFurniture.find((f) => f.scene === 'island' && f.furnitureId === 'cozy_stereo_radio');
    const sx = stereo ? stereo.x + 0.5 + (ctx.rnd() - 0.5) * 1.4 : 13.0 + (ctx.rnd() - 0.5) * 2.0;
    const sz = stereo ? stereo.z + 1.35 : 16.0 + (ctx.rnd() - 0.5) * 1.8;
    if (Math.hypot(sx - v.x, sz - v.z) <= searchR + 6 && ctx.canStandStatic(sx, sz, v.y)) {
      let w = 0.85 + (1 - needs.social) * 1.45;
      if (stereo) w *= 1.45;
      if (ctx.period === 'evening' || ctx.period === 'afternoon') w *= 1.35;
      candidates.push({
        score: w * repeatPenalty('sing_plaza'),
        goal: {
          kind: 'sing_plaza',
          phase: 'travel',
          approachX: sx,
          approachZ: sz,
          faceX: stereo ? stereo.x + 0.5 : sx,
          faceZ: stereo ? stereo.z + 0.5 : sz + 2,
          performDuration: 8.5 + ctx.rnd() * 5,
          performElapsed: 0,
          actionPulseTimer: 1.6,
          actionTriggered: false,
          label: stereo ? 'singing along with the island stereo' : 'humming a cozy plaza tune'
        }
      });
    }
  }

  // 11. INSPECT & PLAYFULLY WATER NEARBY FLOWERS (ZERO flower deletion!)
  if (ctx.isHome && ctx.flowers && ctx.flowers.length > 0) {
    const nearFlowers = ctx.flowers.filter((fl) => {
      const fx = fl.x + 0.5, fz = fl.z + 0.5;
      return Math.abs(ctx.field.sampleHeight(fx, fz) - v.y) <= 0.35 && Math.hypot(fx - v.x, fz - v.z) <= searchR + 2;
    });
    if (nearFlowers.length > 0) {
      const fl = nearFlowers[Math.floor(ctx.rnd() * nearFlowers.length)];
      const fx = fl.x + 0.5, fz = fl.z + 0.5;
      const ang = Math.atan2(v.x - fx, v.z - fz);
      const ax = fx + Math.sin(ang) * 1.1;
      const az = fz + Math.cos(ang) * 1.1;
      if (ctx.canStandStatic(ax, az, v.y)) {
        let w = 0.92 + (1 - needs.curiosity) * 1.4;
        if (personality === 'zen' || personality === 'trendsetter') w *= 1.35;
        if (ctx.period === 'morning' || ctx.period === 'afternoon') w *= 1.3;
        candidates.push({
          score: w * repeatPenalty('tend_flower'),
          goal: {
            kind: 'tend_flower',
            phase: 'travel',
            approachX: ax,
            approachZ: az,
            faceX: fx,
            faceZ: fz,
            performDuration: 6.0 + ctx.rnd() * 4.5,
            performElapsed: 0,
            actionPulseTimer: 1.8,
            actionTriggered: false,
            label: 'admiring and spritzing the felt blossoms'
          }
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  // Softmax-like weighted selection among top 3 highest-utility options so routines feel rich & organic (never robotic!)
  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, Math.min(3, candidates.length));
  let total = 0;
  for (const c of top) total += Math.max(0.05, c.score);
  let pick = ctx.rnd() * total;
  for (const c of top) {
    pick -= Math.max(0.05, c.score);
    if (pick <= 0) return c.goal;
  }
  return top[0].goal;
}

/** Returns a charming context-aware opening remark when Pip chats with a villager mid-activity! */
export function buildActivityDialoguePrefix(v: VillagerRuntime): string | null {
  if (!v.activity || v.activityPhase !== 'perform') return null;
  switch (v.activity) {
    case 'sit_bench':
      return 'Ahhh, this seat is pure wool heaven! Come take a breather anytime! ';
    case 'chase_critter':
      return 'Shhh—I spotted the cutest island critter! I always let them go so you can add them to the museum! ';
    case 'fish_shore':
      return 'Catch-and-release day! The water sparkles so nicely from right here—save the big ones for your rod! ';
    case 'warm_fire':
      return 'Nothing beats warming your paws by a crackling island campfire! ';
    case 'admire_zen':
      return 'The raked sand looks so peaceful today... every swirl calms the spirit. ';
    case 'chat_neighbor':
      return 'We were just trading island gossip! Always room for one more friend! ';
    case 'inspect_nature':
      return 'Look how plump the fruit looks today—I left every single berry for you to shake! ';
    case 'window_shop':
      return 'Ooh, Barnaby and Prof. Rufus have been sprucing up the displays again! ';
    case 'plaza_stretch':
      return 'One, two, tail-wag! Gotta keep those paws limber for island adventures! ';
    case 'sing_plaza':
      return 'La-la-boop! Nothing lifts my ears like humming along to Smush Island melodies! ';
    case 'tend_flower':
      return 'These needle-felted blossoms are glowing today—maybe a rare hybrid will sprout at 5 AM! ';
    default:
      return null;
  }
}

/** Default ambient thought badge icon while performing a purposeful activity. */
export function getActivityEmoji(kind: VillagerActivityKind, period: TimePeriod): string | null {
  switch (kind) {
    case 'sit_bench': return period === 'night' ? '💤' : '☕';
    case 'chase_critter': return '🦋';
    case 'fish_shore': return '🎣';
    case 'warm_fire': return '🔥';
    case 'admire_zen': return '🪷';
    case 'chat_neighbor': return '💬';
    case 'inspect_nature': return '🌸';
    case 'window_shop': return '🛍️';
    case 'plaza_stretch': return '💪';
    case 'sing_plaza': return '🎶';
    case 'tend_flower': return '🌷';
    default: return null;
  }
}
