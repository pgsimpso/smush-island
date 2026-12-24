import { BREEDS, BREED_IDS } from '../data/breeds';
import { CRITTERS } from '../data/critters';
import type { IslandSpec, LandmarkKind } from '../data/islands';
import type { BreedId } from '../data/types';
import { createSeededRng } from './clock';
import { buildIslandTerrainField, type IslandTerrainField } from './terrainField';
import {
  CLIFF_ELEVATION,
  type DigSpot,
  type RockNode,
  type TileCell,
  type TileGrid,
  type TileKind,
  type TreeNode
} from './worldMap';

export interface IslandBridgeNode {
  x: number;
  z: number;
  orientation: 'ew' | 'ns';
}

export interface IslandRampNode {
  x: number; // left tile X of 2-wide ramp
  z: number; // north tile Z of 2-deep ramp (z..z+1)
}

export interface IslandWaterfallNode {
  x: number;
  z: number;
}

export type ChallengeNodeKind =
  | 'melody_bell'
  | 'melody_conductor'
  | 'challenge_lantern'
  | 'puzzle_reset'
  | 'paw_plate'
  | 'paw_boulder'
  | 'star_shard';

export interface IslandChallengeNode {
  id: string;
  kind: ChallengeNodeKind;
  x: number;
  z: number;
  elevation: number;
  activated: boolean;
  index?: number;
  noteIndex?: number;
  colorHex?: number;
  linkedIndices?: number[];
  startX?: number;
  startZ?: number;
  pulseTimer?: number;
}

export interface IslandPuzzleMeta {
  melodyOrder: number[];
  initialLanternStates: boolean[];
  courtyardX: number;
  courtyardZ: number;
  courtyardElevation: number;
}

export const MELODY_BELL_COLORS: readonly number[] = [
  0xff8fab, // 0: Rose Pink (C5)
  0xffd166, // 1: Honey Gold (D5)
  0x7dd3fc, // 2: Sky Blue (E5)
  0x86efac, // 3: Mint Sage (G5)
  0xc4b5fd  // 4: Lavender Wool (A5)
];

export interface IslandLandmarkNode {
  kind: LandmarkKind;
  x: number;
  z: number;
  elevation: number;
}

export interface IslandChestNode {
  x: number;
  z: number;
  elevation: number;
  unlocked: boolean;
  opened: boolean;
}

export type MysteryTemplateKind = 'standard' | 'rare_resource' | 'high_value_critter' | 'hybrid_flower';

export interface IslandNpcDef {
  id: string;
  name: string;
  title: string;
  breedId: BreedId;
  coatId: string;
  homeX: number;
  homeZ: number;
  greeting: string;
  doneLine: string;
  isHost: boolean;
  /** True on Mystery Expeditions when the player has an open Home Island housing plot! */
  recruitable?: boolean;
}

export interface IslandGenOptions {
  isMysteryExpedition?: boolean;
  hasOpenHousingPlot?: boolean;
  recruitedBreedIds?: readonly BreedId[];
  excludedNames?: readonly string[];
}

export interface GeneratedIslandWorld {
  spec: IslandSpec;
  templateKind: MysteryTemplateKind;
  grid: TileGrid;
  terrainField: IslandTerrainField;
  spawnX: number;
  spawnZ: number;
  pierX: number;
  pierZ: number;
  seaplaneX: number;
  seaplaneZ: number;
  bridges: IslandBridgeNode[];
  ramps: IslandRampNode[];
  waterfalls: IslandWaterfallNode[];
  landmark: IslandLandmarkNode;
  chest: IslandChestNode;
  challengeNodes: IslandChallengeNode[];
  puzzleMeta: IslandPuzzleMeta;
  trees: TreeNode[];
  rocks: RockNode[];
  digSpots: DigSpot[];
  npcs: IslandNpcDef[];
  waterSpots: Array<[number, number, 'river' | 'pond' | 'ocean']>;
}

const WALKABLE_KINDS = new Set<TileKind>(['sand', 'grass', 'cliff', 'ramp', 'bridge', 'plaza', 'indoor_floor']);
const BUILDABLE_KINDS = new Set<TileKind>(['sand', 'grass', 'cliff', 'plaza', 'indoor_floor']);

function mkTile(x: number, z: number, kind: TileKind, elevation: number): TileCell {
  return {
    x,
    z,
    kind,
    elevation,
    walkable: WALKABLE_KINDS.has(kind),
    buildable: BUILDABLE_KINDS.has(kind)
  };
}

/**
 * Generates a rich, fully reachable, deterministic 64x64 exploration island
 * (4,096 tiles = 4x Home Island per destination; 100+ destinations = >100x world space!).
 * Pure simulation module: zero Three.js or DOM imports.
 */
export function generateExplorationIsland(spec: IslandSpec, options?: IslandGenOptions): GeneratedIslandWorld {
  const W = 64;
  const D = 64;
  const rng = createSeededRng(spec.seed);

  // Weighted Mystery Expedition template roll (standard 45%, rare_resource 22%, high_value_critter 20%, hybrid_flower 13%)
  let templateKind: MysteryTemplateKind = 'standard';
  if (options?.isMysteryExpedition) {
    const tr = rng();
    templateKind = tr < 0.45 ? 'standard' : tr < 0.67 ? 'rare_resource' : tr < 0.87 ? 'high_value_critter' : 'hybrid_flower';
  }

  const tiles: TileCell[] = new Array(W * D);
  const setT = (x: number, z: number, kind: TileKind, elev = 0) => {
    if (x < 0 || z < 0 || x >= W || z >= D) return;
    tiles[z * W + x] = mkTile(x, z, kind, elev);
  };
  const getT = (x: number, z: number): TileCell | null =>
    x < 0 || z < 0 || x >= W || z >= D ? null : tiles[z * W + x];

  // 1. Sculpt organic coastline silhouette with bays, peninsulas, and wide sandy beaches
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const phaseC = rng() * Math.PI * 2;
  const cx = W * 0.5;
  const cz = D * 0.5;

  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / 26.5;
      const dz = (z + 0.5 - cz) / 25.5;
      const ang = Math.atan2(dz, dx);
      // Rich multi-harmonic organic coastline with coves, peninsulas, and jagged bays
      const coastMod =
        Math.sin(ang * 3 + phaseA) * 0.11 +
        Math.cos(ang * 5 + phaseB) * 0.075 +
        Math.sin(ang * 7 - phaseC) * 0.045 +
        Math.cos(ang * 11 + phaseA * 1.7) * 0.028 +
        Math.sin(ang * 2 - phaseC) * 0.055;
      const r = Math.hypot(dx, dz) + coastMod;
      const edge = x <= 2 || x >= W - 3 || z <= 2 || z >= D - 3;
      let kind: TileKind = 'grass';
      if (edge || r > 1.02) kind = 'ocean';
      else if (r > 0.85) kind = 'sand';
      setT(x, z, kind, 0);
    }
  }

  // Ensure guaranteed southern landing cove & clean dock approach around x=28..35, z=52..63
  for (let z = 51; z <= 56; z++) {
    for (let x = 27; x <= 36; x++) {
      setT(x, z, z >= 53 ? 'sand' : 'grass', 0);
    }
  }
  for (let z = 57; z < D; z++) {
    for (let x = 25; x <= 38; x++) {
      setT(x, z, 'ocean', 0);
    }
  }

  // 2. Elevated Northern Sanctuary Cliff Plateau (generous explorable highland)
  const cliffX0 = 13 + Math.floor(rng() * 3);
  const cliffX1 = 49 - Math.floor(rng() * 3);
  const cliffZ0 = 11 + Math.floor(rng() * 2);
  const cliffZ1 = 23 + Math.floor(rng() * 2);

  for (let z = cliffZ0; z <= cliffZ1; z++) {
    for (let x = cliffX0; x <= cliffX1; x++) {
      const t = getT(x, z);
      if (t && t.kind === 'grass') {
        setT(x, z, 'cliff', CLIFF_ELEVATION);
      }
    }
  }

  // Optional secondary scenic western/eastern lookout cliff
  const sideEast = rng() > 0.5;
  const subX0 = sideEast ? 43 : 11;
  const subX1 = sideEast ? 52 : 20;
  const subZ0 = 29;
  const subZ1 = 37;
  for (let z = subZ0; z <= subZ1; z++) {
    for (let x = subX0; x <= subX1; x++) {
      const t = getT(x, z);
      if (t && t.kind === 'grass') {
        setT(x, z, 'cliff', CLIFF_ELEVATION);
      }
    }
  }

  // 3. Carve continuous smooth winding river cleanly beside the dock/welcome plaza (zero abrupt jumps!)
  const riverEast = !sideEast;
  const riverStartX = riverEast ? 39 + Math.floor(rng() * 3) : 21 + Math.floor(rng() * 3);
  const riverCols = new Map<number, number>();
  for (let z = cliffZ1 + 1; z < D - 2; z++) {
    const wave = Math.round(Math.sin((z - cliffZ1) * 0.14 + phaseA) * 2.4);
    const curRx = riverEast
      ? Math.max(37, Math.min(46, riverStartX + wave))
      : Math.max(16, Math.min(25, riverStartX + wave));
    riverCols.set(z, curRx);
    for (let rx = curRx; rx <= curRx + 1; rx++) {
      const t = getT(rx, z);
      if (t && t.kind !== 'ocean') {
        setT(rx, z, 'river', 0);
      }
    }
  }

  // Waterfall centered strictly where the cliff meets the exact carved river headwater
  const wfRx = riverCols.get(cliffZ1 + 1) ?? riverStartX;
  const waterfalls: IslandWaterfallNode[] = [{ x: wfRx + 1, z: cliffZ1 + 1 }];

  // Upper cliff pond (3x3 clear spring pool)
  const pondX = wfRx < 32 ? Math.min(cliffX1 - 5, 38) : Math.max(cliffX0 + 2, 19);
  const pondZ = cliffZ0 + 3;
  for (let z = pondZ; z <= pondZ + 2; z++) {
    for (let x = pondX; x <= pondX + 2; x++) {
      if (getT(x, z)?.kind === 'cliff') {
        setT(x, z, 'pond', CLIFF_ELEVATION);
      }
    }
  }

  // Second meadow pond on the opposite lower side for scenic fishing
  const lowPondX = sideEast ? 16 : 44;
  const lowPondZ = 42;
  for (let z = lowPondZ; z <= lowPondZ + 2; z++) {
    for (let x = lowPondX; x <= lowPondX + 2; x++) {
      if (getT(x, z)?.kind === 'grass') {
        setT(x, z, 'pond', 0);
      }
    }
  }

  // 4. Place guaranteed Timber Ramps connecting lower meadow to BOTH cliff plateaus
  const ramps: IslandRampNode[] = [];
  const placeRamp = (rx: number, rz: number) => {
    for (let dx = -1; dx <= 2; dx++) {
      // Generous 4-wide flat top & bottom approach landings so ramps can NEVER pinch or disconnect!
      const isRampCol = dx === 0 || dx === 1;
      setT(rx + dx, rz - 2, 'cliff', CLIFF_ELEVATION);
      setT(rx + dx, rz - 1, 'cliff', CLIFF_ELEVATION);
      if (isRampCol) {
        setT(rx + dx, rz, 'ramp', CLIFF_ELEVATION * 0.66);
        setT(rx + dx, rz + 1, 'ramp', CLIFF_ELEVATION * 0.33);
      }
      if (getT(rx + dx, rz + 2)?.kind !== 'ocean') {
        setT(rx + dx, rz + 2, 'grass', 0);
      }
      if (isRampCol && getT(rx + dx, rz + 3)?.kind !== 'ocean') {
        setT(rx + dx, rz + 3, 'grass', 0);
      }
    }
    ramps.push({ x: rx, z: rz });
  };

  // Two ramps on main northern cliff (west & east of the waterfall — guaranteed never to overlap river/waterfall!)
  const westRampX = Math.max(cliffX0 + 2, Math.min(wfRx - 5, 22));
  const eastRampX = Math.min(cliffX1 - 3, Math.max(wfRx + 4, 39));
  if (westRampX + 2 < wfRx) placeRamp(westRampX, cliffZ1 + 1);
  if (eastRampX - 1 > wfRx + 1) placeRamp(eastRampX, cliffZ1 + 1);
  // One ramp on secondary cliff plateau (ensure plateau spans cleanly around top landing)
  const subRampX = Math.floor((subX0 + subX1) * 0.5);
  for (let dz = -2; dz <= 0; dz++) {
    for (let dx = -1; dx <= 2; dx++) {
      if (getT(subRampX + dx, subZ1 + dz)?.kind !== 'ocean') {
        setT(subRampX + dx, subZ1 + dz, 'cliff', CLIFF_ELEVATION);
      }
    }
  }
  placeRamp(subRampX, subZ1 + 1);

  // 5. Place guaranteed Wooden Bridges spanning the winding river with verified DRY approaches on BOTH banks!
  const bridges: IslandBridgeNode[] = [];
  const isDryBankTile = (x: number, z: number) => {
    const k = getT(x, z)?.kind;
    return k === 'grass' || k === 'sand' || k === 'plaza';
  };
  const targetBridgeZs = [cliffZ1 + 8, cliffZ1 + 17, cliffZ1 + 24];
  for (const rawBz of targetBridgeZs) {
    // Slide slightly north if needed so BOTH east & west bridge ends land firmly on dry ground (never in ocean cove!)
    let chosenBz: number | null = null;
    for (const shift of [0, -2, -4, 2, -6]) {
      const bz = rawBz + shift;
      if (bz <= cliffZ1 + 3 || bz >= 50) continue;
      if (bridges.some((b) => Math.abs(b.z - (bz + 1)) < 5)) continue;
      const col = riverCols.get(bz);
      if (col === undefined) continue;
      const westDry = isDryBankTile(col - 2, bz) && isDryBankTile(col - 2, bz + 1) && isDryBankTile(col - 3, bz) && isDryBankTile(col - 3, bz + 1);
      const eastDry = isDryBankTile(col + 3, bz) && isDryBankTile(col + 3, bz + 1) && isDryBankTile(col + 4, bz) && isDryBankTile(col + 4, bz + 1);
      if (westDry && eastDry) {
        chosenBz = bz;
        break;
      }
    }
    if (chosenBz === null) continue;
    const col = riverCols.get(chosenBz)!;
    for (let dz = 0; dz < 2; dz++) {
      for (let bx = col - 1; bx <= col + 2; bx++) {
        setT(bx, chosenBz + dz, 'bridge', 0.12);
      }
      // Guarantee generous dry approaches on both ends
      for (const ax of [col - 3, col - 2, col + 3, col + 4]) {
        const ak = getT(ax, chosenBz + dz)?.kind;
        if (ak === 'river' || ak === 'pond') setT(ax, chosenBz + dz, 'grass', 0);
      }
    }
    bridges.push({ x: col + 1, z: chosenBz + 1, orientation: 'ew' });
  }

  // 6. Signature Landmark Plaza + Treasure Chest Location
  // Put landmark prominently in the northern cliff sanctuary (or coastal cape for lighthouse!)
  const landmarkOnCoast = spec.landmark === 'coastal_lighthouse';
  let lmX = landmarkOnCoast ? (sideEast ? 47 : 16) : Math.floor((cliffX0 + cliffX1) * 0.5);
  let lmZ = landmarkOnCoast ? 47 : cliffZ0 + 5;
  // Make sure landmark isn't on pond or waterfall
  if (Math.abs(lmX - pondX - 1) <= 3 && Math.abs(lmZ - pondZ - 1) <= 3) {
    lmX = cliffX0 + 5;
  }
  const lmElev = landmarkOnCoast ? 0 : CLIFF_ELEVATION;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      setT(lmX + dx, lmZ + dz, 'plaza', lmElev + 0.02);
    }
  }
  if (landmarkOnCoast) {
    // Guarantee dry coastal causeway connecting Lighthouse cape to inland meadow even on jagged cove seeds!
    const dirToCenter = lmX > 32 ? -1 : 1;
    for (let step = 0; step <= 8; step++) {
      const cxTile = lmX + dirToCenter * step;
      for (let dz = -1; dz <= 1; dz++) {
        const cur = getT(cxTile, lmZ + dz);
        if (cur && cur.kind === 'ocean') setT(cxTile, lmZ + dz, 'sand', 0);
      }
    }
  }
  const landmark: IslandLandmarkNode = { kind: spec.landmark, x: lmX, z: lmZ, elevation: lmElev };
  const chest: IslandChestNode = {
    x: lmX,
    z: lmZ + 2,
    elevation: lmElev,
    unlocked: spec.challengeTarget <= 0,
    opened: false
  };

  // Welcome landing plaza just north of the sandy pier
  const spawnX = 31.5;
  const spawnZ = 54.5;
  for (let z = 49; z <= 52; z++) {
    for (let x = 29; x <= 34; x++) {
      if (getT(x, z)?.kind === 'grass') setT(x, z, 'plaza', 0.02);
    }
  }

  // 6b. Carve dedicated paved Puzzle Courtyard for courtyard-based tactile puzzles
  // Positioned on the open non-river central meadow so it sits right along the player's path north!
  const usesCourtyard =
    spec.challengeKind === 'melody_chimes' ||
    spec.challengeKind === 'linked_lanterns' ||
    spec.challengeKind === 'boulder_plates';
  const courtyardX = riverEast ? 27 : 36;
  const courtyardZ = 38;
  const courtyardRadius =
    spec.challengeKind === 'boulder_plates' || spec.challengeKind === 'melody_chimes' ? 4 : 3;
  if (usesCourtyard) {
    for (let dz = -courtyardRadius; dz <= courtyardRadius; dz++) {
      for (let dx = -courtyardRadius; dx <= courtyardRadius; dx++) {
        const tx = courtyardX + dx;
        const tz = courtyardZ + dz;
        const cur = getT(tx, tz);
        if (cur && (cur.kind === 'grass' || cur.kind === 'sand' || cur.kind === 'plaza')) {
          setT(tx, tz, 'plaza', 0.02);
        }
      }
    }
  }

  // 7. BFS Reachability Flood-Fill from Spawn (guarantees 100% of challenges & items are reachable!)
  const grid: TileGrid = { scene: 'island', width: W, depth: D, tiles };
  const reachable = new Set<string>();
  const queue: Array<[number, number]> = [[Math.floor(spawnX), Math.floor(spawnZ)]];
  reachable.add(`${Math.floor(spawnX)},${Math.floor(spawnZ)}`);

  while (queue.length > 0) {
    const [qx, qz] = queue.shift()!;
    const cur = getT(qx, qz);
    if (!cur) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = qx + dx;
      const nz = qz + dz;
      const key = `${nx},${nz}`;
      if (reachable.has(key)) continue;
      const nt = getT(nx, nz);
      if (!nt || !nt.walkable) continue;
      if (Math.abs(nt.elevation - cur.elevation) <= 0.85) {
        reachable.add(key);
        queue.push([nx, nz]);
      }
    }
  }

  const occupied = new Set<string>();
  const markOccupied = (x: number, z: number, r = 0) => {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        occupied.add(`${x + dx},${z + dz}`);
      }
    }
  };
  markOccupied(lmX, lmZ, 2);
  markOccupied(chest.x, chest.z, 1);
  markOccupied(Math.floor(spawnX), Math.floor(spawnZ), 2);
  if (usesCourtyard) {
    markOccupied(courtyardX, courtyardZ, courtyardRadius + 1);
    // Keep southern camera sightline clear of tall tree canopies so every courtyard puzzle is 100% unobstructed!
    for (let dz = courtyardRadius + 1; dz <= courtyardRadius + 4; dz++) {
      for (let dx = -courtyardRadius; dx <= courtyardRadius; dx++) {
        occupied.add(`${courtyardX + dx},${courtyardZ + dz}`);
      }
    }
  }
  for (const r of ramps) markOccupied(r.x + 1, r.z + 1, 3);
  for (const b of bridges) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -4; dx <= 4; dx++) occupied.add(`${b.x + dx},${b.z + dz}`);
    }
  }

  // 7b. Build the exact continuous sculpted terrain & water/land clearance field ONCE for this island!
  // Every land prop (dig spots, trees, rocks, stars, pal) is strictly vetted against the real 3D curved shorelines & riverbanks!
  const pierX = 31.5;
  const pierZ = 57.5;
  const seaplaneX = 34.4;
  const seaplaneZ = 59.0;
  const terrainField = buildIslandTerrainField({
    grid,
    seed: spec.seed,
    isHome: false,
    pierX,
    pierZ,
    seaplaneX,
    seaplaneZ,
    bridges,
    ramps,
    waterfalls
  });

  // Collect categorized reachable candidate tiles strictly on dry sculpted land (ZERO water/surf/bank overlap!)
  const candAll: TileCell[] = [];
  const candGrassCliff: TileCell[] = [];
  for (const key of reachable) {
    if (occupied.has(key)) continue;
    const [sx, sz] = key.split(',').map(Number);
    const t = getT(sx, sz);
    if (!t) continue;
    if (t.kind !== 'grass' && t.kind !== 'cliff' && t.kind !== 'sand') continue;
    if (!terrainField.isSafeForLandProp(sx + 0.5, sz + 0.5, 0.48)) continue;
    candAll.push(t);
    if (t.kind === 'grass' || t.kind === 'cliff') candGrassCliff.push(t);
  }

  // Helper to pick well-spaced tiles across the 64x64 island
  const pickSpaced = (pool: TileCell[], count: number, minDist: number): TileCell[] => {
    const chosen: TileCell[] = [];
    for (let attempt = 0; attempt < 900 && chosen.length < count && pool.length > 0; attempt++) {
      const c = pool[Math.floor(rng() * pool.length)];
      const k = `${c.x},${c.z}`;
      if (occupied.has(k)) continue;
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < minDist)) continue;
      chosen.push(c);
      markOccupied(c.x, c.z, 1);
    }
    return chosen;
  };

  // 8. Place Tactile World Puzzle Nodes!
  const challengeNodes: IslandChallengeNode[] = [];
  const puzzleMeta: IslandPuzzleMeta = {
    melodyOrder: [],
    initialLanternStates: [],
    courtyardX,
    courtyardZ,
    courtyardElevation: 0.02
  };

  if (spec.challengeKind === 'melody_chimes') {
    const bellCount = Math.min(5, Math.max(4, spec.challengeTarget));
    const bellCoords: Array<[number, number]> =
      bellCount === 4
        ? [
            [courtyardX - 4, courtyardZ],
            [courtyardX - 2, courtyardZ - 3],
            [courtyardX + 2, courtyardZ - 3],
            [courtyardX + 4, courtyardZ]
          ]
        : [
            [courtyardX - 4, courtyardZ + 1],
            [courtyardX - 3, courtyardZ - 2],
            [courtyardX, courtyardZ - 4],
            [courtyardX + 3, courtyardZ - 2],
            [courtyardX + 4, courtyardZ + 1]
          ];
    bellCoords.forEach(([bx, bz], idx) => {
      challengeNodes.push({
        id: `bell_${spec.code}_${idx}`,
        kind: 'melody_bell',
        x: bx,
        z: bz,
        elevation: 0.02,
        activated: false,
        index: idx,
        noteIndex: idx,
        colorHex: MELODY_BELL_COLORS[idx % MELODY_BELL_COLORS.length],
        pulseTimer: 0
      });
    });
    challengeNodes.push({
      id: `conductor_${spec.code}`,
      kind: 'melody_conductor',
      x: courtyardX,
      z: courtyardZ + 2,
      elevation: 0.02,
      activated: false,
      colorHex: 0xffd166,
      pulseTimer: 0
    });
    // Build a catchy, deterministic pentatonic melody (never repeating the same bell back-to-back)
    const order: number[] = [];
    for (let step = 0; step < spec.challengeTarget; step++) {
      let pick = Math.floor(rng() * bellCount);
      if (order.length > 0 && pick === order[order.length - 1]) {
        pick = (pick + 1 + Math.floor(rng() * (bellCount - 1))) % bellCount;
      }
      order.push(pick);
    }
    puzzleMeta.melodyOrder = order;
  } else if (spec.challengeKind === 'linked_lanterns') {
    const ringCoords: Array<[number, number]> = [
      [courtyardX, courtyardZ - 3],
      [courtyardX + 3, courtyardZ - 1],
      [courtyardX + 2, courtyardZ + 2],
      [courtyardX - 2, courtyardZ + 2],
      [courtyardX - 3, courtyardZ - 1]
    ];
    // Generate guaranteed-solvable initial state by applying 2 distinct valid ring toggles backward from all-lit!
    const states = [true, true, true, true, true];
    const toggleRing = (idx: number) => {
      for (const k of [idx, (idx + 4) % 5, (idx + 1) % 5]) states[k] = !states[k];
    };
    const a = Math.floor(rng() * 5);
    const b = (a + 1 + Math.floor(rng() * 3)) % 5;
    toggleRing(a);
    toggleRing(b);
    if (states.every(Boolean)) {
      toggleRing(0);
      toggleRing(2);
    }
    puzzleMeta.initialLanternStates = [...states];

    ringCoords.forEach(([lx, lz], idx) => {
      challengeNodes.push({
        id: `lantern_${spec.code}_${idx}`,
        kind: 'challenge_lantern',
        x: lx,
        z: lz,
        elevation: 0.02,
        activated: states[idx],
        index: idx,
        noteIndex: idx,
        linkedIndices: [(idx + 4) % 5, (idx + 1) % 5],
        colorHex: MELODY_BELL_COLORS[idx % MELODY_BELL_COLORS.length],
        pulseTimer: 0
      });
    });
    challengeNodes.push({
      id: `reset_${spec.code}`,
      kind: 'puzzle_reset',
      x: courtyardX,
      z: courtyardZ,
      elevation: 0.02,
      activated: false,
      pulseTimer: 0
    });
  } else if (spec.challengeKind === 'boulder_plates') {
    // 3 guaranteed-solvable paw-boulder lanes inside the 9x9 stone courtyard (1-tile walk border around [-3..+3])
    const plateCoords: Array<[number, number]> = [
      [courtyardX - 3, courtyardZ - 2],
      [courtyardX + 3, courtyardZ - 2],
      [courtyardX, courtyardZ - 3]
    ];
    const boulderCoords: Array<[number, number]> = [
      [courtyardX - 3, courtyardZ + 1], // Lane A: Straight North 3 tiles -> Plate 0
      [courtyardX + 1, courtyardZ + 1], // Lane B: L-turn East 2, North 3 (or North 3, East 2) -> Plate 1
      [courtyardX + 2, courtyardZ - 3]  // Lane C: Straight West 2 tiles -> Plate 2
    ];
    plateCoords.forEach(([px, pz], idx) => {
      challengeNodes.push({
        id: `plate_${spec.code}_${idx}`,
        kind: 'paw_plate',
        x: px,
        z: pz,
        elevation: 0.02,
        activated: false,
        index: idx,
        noteIndex: idx,
        colorHex: 0x86efac,
        pulseTimer: 0
      });
    });
    boulderCoords.forEach(([bx, bz], idx) => {
      challengeNodes.push({
        id: `boulder_${spec.code}_${idx}`,
        kind: 'paw_boulder',
        x: bx,
        z: bz,
        startX: bx,
        startZ: bz,
        elevation: 0.02,
        activated: false,
        index: idx,
        pulseTimer: 0
      });
    });
    challengeNodes.push({
      id: `reset_${spec.code}`,
      kind: 'puzzle_reset',
      x: courtyardX,
      z: courtyardZ + 3,
      elevation: 0.02,
      activated: false,
      pulseTimer: 0
    });
  } else if (spec.challengeKind === 'star_trails') {
    // Connected musical Star-Shard trail leading from welcome plaza across scenic terrain toward the landmark!
    const trail: TileCell[] = [];
    let anchorX = Math.floor(spawnX);
    let anchorZ = Math.floor(spawnZ) - 6;
    for (let step = 0; step < spec.challengeTarget; step++) {
      let best: TileCell | null = null;
      let bestScore = Infinity;
      for (const c of candAll) {
        const k = `${c.x},${c.z}`;
        if (occupied.has(k)) continue;
        if (trail.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 6.5)) continue;
        const distAnchor = Math.hypot(c.x - anchorX, c.z - anchorZ);
        if (distAnchor < 6.5 || distAnchor > 14.5) continue;
        const distLandmark = Math.hypot(c.x - lmX, c.z - lmZ);
        // Prefer stepping gradually toward the landmark along a curved scenic arc
        const idealDist = 9.5;
        const score = Math.abs(distAnchor - idealDist) * 1.4 + distLandmark * 0.35 + rng() * 3.0;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (!best) {
        best = pickSpaced(candAll, 1, 7)[0] ?? candAll.find((c) => !occupied.has(`${c.x},${c.z}`)) ?? null;
      }
      if (best) {
        trail.push(best);
        // Generous 2-tile sky clearing around Star Shards so tall pine canopies never hide them!
        markOccupied(best.x, best.z, 2);
        anchorX = best.x;
        anchorZ = best.z;
      }
    }
    trail.forEach((t, idx) => {
      challengeNodes.push({
        id: `star_${spec.code}_${idx}`,
        kind: 'star_shard',
        x: t.x,
        z: t.z,
        elevation: t.elevation,
        activated: false,
        index: idx,
        noteIndex: idx % 5,
        colorHex: MELODY_BELL_COLORS[idx % MELODY_BELL_COLORS.length],
        pulseTimer: 0
      });
    });
  }

  // 9. Place Lush Trees (32), Mossy Rocks (14), and Buried Fossil/Relic Dig Spots (10)
  const treeSpots = pickSpaced(candGrassCliff, 32, 3.6);
  const trees: TreeNode[] = treeSpots.map((t, i) => {
    const kind: 'oak' | 'pine' =
      spec.biome === 'alpine' ? (rng() < 0.78 ? 'pine' : 'oak')
        : t.kind === 'cliff' ? 'pine'
          : (rng() < 0.35 ? 'pine' : 'oak');
    return {
      id: `tree_${spec.code}_${i + 1}`,
      x: t.x,
      z: t.z,
      kind,
      fruitItemId: kind === 'pine' ? 'peanut_pear' : 'biscuit_berry',
      hasFruit: true,
      woodRemaining: 3,
      shakeTimer: 0
    };
  });

  const rockCount = templateKind === 'rare_resource' ? 22 : 14;
  const rockSpots = pickSpaced(candAll, rockCount, templateKind === 'rare_resource' ? 4.2 : 5.2);
  const rocks: RockNode[] = rockSpots.map((t, i) => ({
    id: `rock_${spec.code}_${i + 1}`,
    x: t.x,
    z: t.z,
    hitsRemaining: templateKind === 'rare_resource' ? 4 : 3,
    hitTimer: 0
  }));

  const fossils = CRITTERS.filter((c) => c.category === 'fossil');
  const digCount = spec.challengeKind === 'dig_relics' ? Math.max(10, spec.challengeTarget + 5) : templateKind === 'rare_resource' ? 12 : 9;
  const digTileSpots = pickSpaced(candAll, digCount, 5.5);
  const digSpots: DigSpot[] = digTileSpots.map((t, i) => ({
    id: `dig_${spec.code}_${i + 1}`,
    x: t.x,
    z: t.z,
    fossilId: fossils[Math.floor(rng() * fossils.length)].id,
    dug: false
  }));

  // 10. Island Host + Secondary Visiting Friend Pal (or Recruitable Camper on Mystery Expeditions!)
  const alreadyBreeds = new Set<BreedId>(options?.recruitedBreedIds ?? []);
  const unrecruitedPool = BREED_IDS.filter((b) => !alreadyBreeds.has(b));
  const breedPool = options?.hasOpenHousingPlot && unrecruitedPool.length > 0 ? unrecruitedPool : BREED_IDS;
  const palBreed = breedPool[Math.floor(rng() * breedPool.length)];
  const palCoat = BREEDS[palBreed].coats[Math.floor(rng() * BREEDS[palBreed].coats.length)];
  const palSpot = pickSpaced(candGrassCliff, 1, 6)[0] ?? { x: lmX + 2, z: lmZ + 3, elevation: lmElev };
  const canRecruitHere = Boolean(options?.isMysteryExpedition && options?.hasOpenHousingPlot && unrecruitedPool.length > 0);
  const RECRUIT_NAMES = ['Biscuit', 'Waffles', 'Pebble', 'Clover', 'Noodle', 'Tofu', 'Olive', 'Maple', 'Pudding', 'Pickles', 'Cinnamon', 'Pretzel', 'Matcha', 'Dumpling'];
  const blockedNames = new Set((options?.excludedNames ?? []).map((n) => n.toLowerCase()));
  blockedNames.add(spec.host.name.toLowerCase());
  const availableNames = RECRUIT_NAMES.filter((n) => !blockedNames.has(n.toLowerCase()));
  const namePool = availableNames.length > 0 ? availableNames : RECRUIT_NAMES;
  const recruitName = namePool[Math.floor(rng() * namePool.length)];

  const npcs: IslandNpcDef[] = [
    {
      id: spec.host.id,
      name: spec.host.name,
      title: spec.host.title,
      breedId: spec.host.breedId,
      coatId: spec.host.coatId,
      homeX: 32,
      homeZ: 51,
      greeting: spec.host.greeting,
      doneLine: spec.host.doneLine,
      isHost: true
    },
    {
      id: canRecruitHere ? `recruit_${spec.code}_${palBreed}` : `pal_${spec.code}`,
      name: canRecruitHere ? recruitName : `${BREEDS[palBreed].name.split(' ')[0]} Pal`,
      title: canRecruitHere ? `Mystery Camper (${BREEDS[palBreed].name})` : 'Island Pal',
      breedId: palBreed,
      coatId: palCoat.id,
      homeX: palSpot.x,
      homeZ: palSpot.z,
      greeting: canRecruitHere
        ? `Whoa, another traveler! I'm ${recruitName}! Your Smush Island sounds dreamy—got an open plot for a cozy neighbor?`
        : `Love exploring ${spec.name}!`,
      doneLine: canRecruitHere ? `Packin' my wool suitcase for Smush Island!` : 'You conquered this island!',
      isHost: false,
      recruitable: canRecruitHere
    }
  ];

  // 11. Water Critter Spawn Spots (rivers, ponds, coastal ocean shallows)
  const waterSpots: Array<[number, number, 'river' | 'pond' | 'ocean']> = [];
  for (let z = 4; z < D - 4; z += 3) {
    for (let x = 4; x < W - 4; x += 3) {
      const t = getT(x, z);
      if (!t) continue;
      if (t.kind === 'river' || t.kind === 'pond') {
        waterSpots.push([x, z, t.kind]);
      } else if (t.kind === 'ocean') {
        const nearSand =
          getT(x + 2, z)?.kind === 'sand' || getT(x - 2, z)?.kind === 'sand' ||
          getT(x, z + 2)?.kind === 'sand' || getT(x, z - 2)?.kind === 'sand';
        if (nearSand) waterSpots.push([x, z, 'ocean']);
      }
    }
  }

  return {
    spec,
    templateKind,
    grid,
    terrainField,
    spawnX,
    spawnZ,
    pierX,
    pierZ,
    seaplaneX,
    seaplaneZ,
    bridges,
    ramps,
    waterfalls,
    landmark,
    chest,
    challengeNodes,
    puzzleMeta,
    trees,
    rocks,
    digSpots,
    npcs,
    waterSpots
  };
}
