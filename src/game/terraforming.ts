import { getOccupiedTiles, isTileBlockedByFurniture } from './placement';
import {
  CLIFF_ELEVATION,
  HOME_HOUSING_PLOTS,
  HOME_PIER,
  HOME_STATION_COORDS,
  ISLAND_BUILDINGS,
  ISLAND_GRID,
  isDoorTile,
  isTileInsideBuilding,
  type PlacedFurniture,
  type RockNode,
  type TileCell,
  type TileGrid,
  type TileKind,
  type TreeNode
} from './worldMap';
import { isTileInZenGarden } from './zenGarden';

export type TerrainSurfaceType = 'grass' | 'dirt' | 'sand' | 'water';
export type PathOverlayType = 'none' | 'stone' | 'brick' | 'wood' | 'dirt' | 'custom';
export type TerraformToolMode = 'none' | 'cliff_up' | 'cliff_down' | 'water_carve' | 'water_fill' | 'path_paint' | 'path_erase';

export interface TerrainTileOverride {
  elevation?: 0 | 1 | 2 | 3;
  terrainType?: TerrainSurfaceType;
  pathOverlay?: PathOverlayType;
  customPatternId?: string;
}

export interface TerraformingState {
  permitUnlocked: boolean;
  activeTool: TerraformToolMode;
  selectedPath: Exclude<PathOverlayType, 'none'>;
  selectedCustomPatternId: string | null;
  /** Keyed by `${x},${z}` on Home Island */
  overrides: Record<string, TerrainTileOverride>;
  revision: number;
}

export interface PathAutotileInfo {
  x: number;
  z: number;
  pathType: Exclude<PathOverlayType, 'none'>;
  customPatternId?: string;
  /** 4-bit cardinal mask: N=1, E=2, S=4, W=8 */
  cardinalMask: number;
  /** True when each corner should round smoothly */
  roundNW: boolean;
  roundNE: boolean;
  roundSW: boolean;
  roundSE: boolean;
  elevation: number;
}

export const ELEVATION_STEP_METERS = [0, CLIFF_ELEVATION, CLIFF_ELEVATION + 1.05, CLIFF_ELEVATION + 2.1] as const;

export const tileKey = (x: number, z: number) => `${x},${z}`;

export function createInitialTerraformingState(): TerraformingState {
  return {
    permitUnlocked: true, // Cozy zero-gate sandbox access (also expandable via Pug Stop permits!)
    activeTool: 'none',
    selectedPath: 'stone',
    selectedCustomPatternId: null,
    overrides: {},
    revision: 0
  };
}

export function sanitizeTerraformingState(raw: unknown): TerraformingState {
  const base = createInitialTerraformingState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  base.permitUnlocked = r.permitUnlocked === undefined ? true : Boolean(r.permitUnlocked);
  const validTools: readonly TerraformToolMode[] = ['none', 'cliff_up', 'cliff_down', 'water_carve', 'water_fill', 'path_paint', 'path_erase'];
  if (typeof r.activeTool === 'string' && validTools.includes(r.activeTool as TerraformToolMode)) {
    base.activeTool = r.activeTool as TerraformToolMode;
  }
  const validPaths: readonly Exclude<PathOverlayType, 'none'>[] = ['stone', 'brick', 'wood', 'dirt', 'custom'];
  if (typeof r.selectedPath === 'string' && validPaths.includes(r.selectedPath as Exclude<PathOverlayType, 'none'>)) {
    base.selectedPath = r.selectedPath as Exclude<PathOverlayType, 'none'>;
  }
  if (typeof r.selectedCustomPatternId === 'string') base.selectedCustomPatternId = r.selectedCustomPatternId.slice(0, 48);
  if (r.overrides && typeof r.overrides === 'object') {
    for (const [k, val] of Object.entries(r.overrides as Record<string, unknown>)) {
      const m = /^(\d+),(\d+)$/.exec(k);
      if (!m || !val || typeof val !== 'object') continue;
      const x = Number(m[1]), z = Number(m[2]);
      if (x < 3 || x >= ISLAND_GRID.width - 3 || z < 3 || z >= ISLAND_GRID.depth - 3) continue;
      const v = val as Record<string, unknown>;
      const clean: TerrainTileOverride = {};
      if (typeof v.elevation === 'number' && [0, 1, 2, 3].includes(v.elevation)) {
        clean.elevation = v.elevation as 0 | 1 | 2 | 3;
      }
      if (typeof v.terrainType === 'string' && ['grass', 'dirt', 'sand', 'water'].includes(v.terrainType)) {
        clean.terrainType = v.terrainType as TerrainSurfaceType;
      }
      if (typeof v.pathOverlay === 'string' && ['none', 'stone', 'brick', 'wood', 'dirt', 'custom'].includes(v.pathOverlay)) {
        clean.pathOverlay = v.pathOverlay as PathOverlayType;
      }
      if (typeof v.customPatternId === 'string' && v.customPatternId.trim()) {
        clean.customPatternId = v.customPatternId.slice(0, 48);
      }
      if (Object.keys(clean).length > 0) base.overrides[k] = clean;
    }
  }
  if (typeof r.revision === 'number' && Number.isFinite(r.revision)) {
    base.revision = Math.max(0, Math.floor(r.revision));
  }
  return base;
}

export function getElevationLevelFromMeters(meters: number): 0 | 1 | 2 | 3 {
  if (meters >= ELEVATION_STEP_METERS[3] - 0.3) return 3;
  if (meters >= ELEVATION_STEP_METERS[2] - 0.3) return 2;
  if (meters >= ELEVATION_STEP_METERS[1] - 0.3) return 1;
  return 0;
}

const PROTECTED_BRIDGES = [
  { xMin: 16, xMax: 19, zMin: 15, zMax: 16 },
  { xMin: 16, xMax: 19, zMin: 23, zMax: 24 }
];
const PROTECTED_RAMPS = [
  { xMin: 13, xMax: 16, zMin: 9, zMax: 12 },
  { xMin: 31, xMax: 34, zMin: 15, zMax: 18 }
];

export function isProtectedHomeTile(x: number, z: number): string | null {
  if (x <= 3 || x >= ISLAND_GRID.width - 4 || z <= 3 || z >= ISLAND_GRID.depth - 5) {
    return 'Cannot terraform coastal shoreline or ocean border.';
  }
  if (isTileInsideBuilding(x, z) || isDoorTile('island', x, z)) {
    return 'Keep buildings and doorways intact!';
  }
  if (Math.abs(x - Math.floor(HOME_PIER.pierX)) <= 2 && z >= HOME_PIER.dockZ - 2) {
    return 'Keep the Seaplane Pier landing clear!';
  }
  if (isTileInZenGarden(x, z)) {
    return 'Keep the Zen Garden sanctuary untouched!';
  }
  for (const b of PROTECTED_BRIDGES) {
    if (x >= b.xMin && x <= b.xMax && z >= b.zMin && z <= b.zMax) return 'Cannot edit under a bridge!';
  }
  for (const r of PROTECTED_RAMPS) {
    if (x >= r.xMin && x <= r.xMax && z >= r.zMin && z <= r.zMax) return 'Cannot edit on or beside a cliff ramp!';
  }
  // Protect physical Home Island stations (Mailbox, Outdoor Workbench, Pug Stop Kiosk) and Recruit Housing Plots!
  if (
    (x === Math.floor(HOME_STATION_COORDS.mailbox.x) && z === Math.floor(HOME_STATION_COORDS.mailbox.z)) ||
    (x === Math.floor(HOME_STATION_COORDS.workbench.x) && z === Math.floor(HOME_STATION_COORDS.workbench.z)) ||
    (x === Math.floor(HOME_STATION_COORDS.kiosk.x) && z === Math.floor(HOME_STATION_COORDS.kiosk.z))
  ) {
    return 'Keep island stations intact!';
  }
  if (HOME_HOUSING_PLOTS.some((hp) => Math.abs(hp.x - x) <= 1 && Math.abs(hp.z - z) <= 1)) {
    return 'Keep neighbor housing plots level!';
  }
  // Protect main waterfall source
  if (x >= 17 && x <= 19 && z >= 9 && z <= 11) return 'Cannot block the island waterfall!';
  return null;
}

/**
 * Produces a fresh Home Island `TileGrid` with all saved terraforming overrides applied cleanly
 * without mutating the immutable base `ISLAND_GRID`!
 */
export function buildHomeGridWithOverrides(tf?: TerraformingState | null): TileGrid {
  const overrides = tf?.overrides;
  if (!overrides || Object.keys(overrides).length === 0) {
    return ISLAND_GRID;
  }
  const tiles: TileCell[] = ISLAND_GRID.tiles.map((base) => {
    const ov = overrides[tileKey(base.x, base.z)];
    if (!ov) return base;
    let kind: TileKind = base.kind;
    let elevation = base.elevation;

    if (ov.elevation !== undefined) {
      elevation = ELEVATION_STEP_METERS[ov.elevation];
      if (ov.elevation > 0 && kind !== 'pond' && kind !== 'river') kind = 'cliff';
      else if (ov.elevation === 0 && kind === 'cliff') kind = 'grass';
    }
    if (ov.terrainType === 'water') {
      kind = elevation > 0.2 ? 'pond' : 'river';
    } else if (ov.terrainType === 'sand') {
      kind = 'sand';
    } else if (ov.terrainType === 'grass' || ov.terrainType === 'dirt') {
      kind = elevation > 0.2 ? 'cliff' : 'grass';
    }

    const walkable = kind !== 'ocean' && kind !== 'river' && kind !== 'pond';
    const buildable = walkable && kind !== 'bridge' && kind !== 'ramp';
    return { x: base.x, z: base.z, kind, elevation, walkable, buildable };
  });
  return { scene: 'island', width: ISLAND_GRID.width, depth: ISLAND_GRID.depth, tiles };
}

/**
 * Checks whether Pip can still reach core Home Island anchors (Home door, Shop, Museum & Seaplane Pier)
 * respecting buildings, trees, rocks, solid furniture, and anti-pinch water clearances so terraforming can NEVER trap Pip!
 */
function keepsPlayerConnected(
  grid: TileGrid,
  startX: number,
  startZ: number,
  trees: readonly TreeNode[],
  rocks: readonly RockNode[],
  placedFurniture: readonly PlacedFurniture[]
): boolean {
  const w = grid.width, d = grid.depth;
  const idx = (x: number, z: number) => z * w + x;
  const startCell = grid.tiles[idx(startX, startZ)];
  if (!startCell || !startCell.walkable) return false;

  const isWaterKind = (k: TileKind | undefined) => k === 'river' || k === 'pond' || k === 'ocean';
  const isPassable = (x: number, z: number): boolean => {
    const c = grid.tiles[idx(x, z)];
    if (!c || !c.walkable) return false;
    if (isTileInsideBuilding(x, z)) return false;
    if (trees.some((t) => t.x === x && t.z === z)) return false;
    if (rocks.some((r) => r.x === x && r.z === z)) return false;
    if (isTileBlockedByFurniture(placedFurniture, 'island', x, z)) return false;
    // A 1-tile dry strip pinched on opposite sides by water gets blurred below -0.07m by sculpted terrainField!
    if (c.kind !== 'bridge' && c.kind !== 'ramp') {
      const wW = isWaterKind(grid.tiles[idx(x - 1, z)]?.kind);
      const wE = isWaterKind(grid.tiles[idx(x + 1, z)]?.kind);
      const wN = isWaterKind(grid.tiles[idx(x, z - 1)]?.kind);
      const wS = isWaterKind(grid.tiles[idx(x, z + 1)]?.kind);
      if ((wW && wE) || (wN && wS)) return false;
    }
    return true;
  };

  if (!isPassable(startX, startZ)) return false;

  const visited = new Uint8Array(w * d);
  const queue: number[] = [idx(startX, startZ)];
  visited[idx(startX, startZ)] = 1;

  const anchors = [
    idx(ISLAND_BUILDINGS[0].doorTile.x, ISLAND_BUILDINGS[0].doorTile.z),
    idx(ISLAND_BUILDINGS[1].doorTile.x, ISLAND_BUILDINGS[1].doorTile.z),
    idx(ISLAND_BUILDINGS[2].doorTile.x, ISLAND_BUILDINGS[2].doorTile.z),
    idx(Math.floor(HOME_PIER.dockX), Math.floor(HOME_PIER.dockZ))
  ];
  const seen = new Set<number>();

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (anchors.includes(cur)) {
      seen.add(cur);
      if (seen.size === anchors.length) return true;
    }

    const cx = cur % w;
    const cz = (cur - cx) / w;
    const cell = grid.tiles[cur];

    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < 4; i++) {
      const nx = cx + dirs[i][0], nz = cz + dirs[i][1];
      if (nx < 0 || nx >= w || nz < 0 || nz >= d) continue;
      const ni = idx(nx, nz);
      if (visited[ni]) continue;
      if (!isPassable(nx, nz)) continue;
      const next = grid.tiles[ni];
      const elevDelta = Math.abs(next.elevation - cell.elevation);
      const onRamp = cell.kind === 'ramp' || next.kind === 'ramp';
      if (elevDelta > (onRamp ? 0.95 : 0.45)) continue;
      visited[ni] = 1;
      queue.push(ni);
    }
  }
  return seen.size === anchors.length;
}

export interface TerrainEditContext {
  tf: TerraformingState;
  x: number;
  z: number;
  tool: Exclude<TerraformToolMode, 'none'>;
  playerTile: { x: number; z: number };
  placedFurniture: readonly PlacedFurniture[];
  trees: readonly TreeNode[];
  rocks: readonly RockNode[];
  flowerTiles?: ReadonlySet<string>;
}

export function applyHomeTerrainEdit(ctx: TerrainEditContext): { ok: boolean; reason?: string; changed: boolean } {
  const { tf, x, z, tool, playerTile } = ctx;
  if (!tf.permitUnlocked) return { ok: false, reason: 'Unlock the Island Sculptor Permit at Pug Stop!', changed: false };

  const isPathTool = tool === 'path_paint' || tool === 'path_erase';
  if (!isPathTool) {
    const prot = isProtectedHomeTile(x, z);
    if (prot) return { ok: false, reason: prot, changed: false };
  } else {
    if (x <= 3 || x >= ISLAND_GRID.width - 4 || z <= 3 || z >= ISLAND_GRID.depth - 5) {
      return { ok: false, reason: 'Cannot paint paths in the ocean!', changed: false };
    }
    if (isTileInsideBuilding(x, z) || isTileInZenGarden(x, z)) {
      return { ok: false, reason: 'Cannot paint path here!', changed: false };
    }
  }

  // Never clip through Pip, buildings, trees, rocks, furniture, or flowers when changing elevation/water
  if (!isPathTool) {
    if (playerTile.x === x && playerTile.z === z) {
      return { ok: false, reason: 'Step aside before sculpting this tile!', changed: false };
    }
    if (ctx.trees.some((t) => t.x === x && t.z === z) || ctx.rocks.some((r) => r.x === x && r.z === z)) {
      return { ok: false, reason: 'Clear trees or rocks on this tile first!', changed: false };
    }
    if (ctx.flowerTiles?.has(tileKey(x, z))) {
      return { ok: false, reason: 'Pick up flowers on this tile first!', changed: false };
    }
    if (ctx.placedFurniture.some((f) => f.scene === 'island' && getOccupiedTiles(f.furnitureId, f.x, f.z, f.rotation).some((t) => t.x === x && t.z === z))) {
      return { ok: false, reason: 'Pick up nearby furniture before sculpting!', changed: false };
    }
  }

  const currentGrid = buildHomeGridWithOverrides(tf);
  const curCell = currentGrid.tiles[z * currentGrid.width + x];
  if (!curCell) return { ok: false, reason: 'Out of bounds.', changed: false };

  const k = tileKey(x, z);
  const prevOv = tf.overrides[k] ? { ...tf.overrides[k] } : undefined;
  const nextOv: TerrainTileOverride = prevOv ? { ...prevOv } : {};

  if (tool === 'path_paint') {
    if (!curCell.walkable || curCell.kind === 'bridge' || curCell.kind === 'ramp') {
      return { ok: false, reason: 'Paths can only be laid on dry land!', changed: false };
    }
    nextOv.pathOverlay = tf.selectedPath;
    if (tf.selectedPath === 'custom' && tf.selectedCustomPatternId) {
      nextOv.customPatternId = tf.selectedCustomPatternId;
    } else {
      delete nextOv.customPatternId;
    }
  } else if (tool === 'path_erase') {
    if (!nextOv.pathOverlay || nextOv.pathOverlay === 'none') {
      return { ok: true, changed: false };
    }
    delete nextOv.pathOverlay;
    delete nextOv.customPatternId;
  } else if (tool === 'cliff_up') {
    if (!curCell.walkable) return { ok: false, reason: 'Fill water before raising a cliff!', changed: false };
    const curLv = getElevationLevelFromMeters(curCell.elevation);
    if (curLv >= 3) return { ok: false, reason: 'Already at max cliff elevation (Tier 3)!', changed: false };
    nextOv.elevation = (curLv + 1) as 1 | 2 | 3;
    nextOv.terrainType = 'grass';
    delete nextOv.pathOverlay;
    delete nextOv.customPatternId;
  } else if (tool === 'cliff_down') {
    if (!curCell.walkable) return { ok: false, reason: 'Not a cliff tile!', changed: false };
    const curLv = getElevationLevelFromMeters(curCell.elevation);
    if (curLv <= 0) return { ok: false, reason: 'Already at ground level!', changed: false };
    nextOv.elevation = (curLv - 1) as 0 | 1 | 2;
    nextOv.terrainType = 'grass';
    delete nextOv.pathOverlay;
    delete nextOv.customPatternId;
  } else if (tool === 'water_carve') {
    if (curCell.kind === 'river' || curCell.kind === 'pond' || curCell.kind === 'ocean') {
      return { ok: true, changed: false };
    }
    nextOv.terrainType = 'water';
    delete nextOv.pathOverlay;
    delete nextOv.customPatternId;
  } else if (tool === 'water_fill') {
    if (curCell.kind !== 'river' && curCell.kind !== 'pond') {
      return { ok: false, reason: 'Face a river or pond tile to fill!', changed: false };
    }
    nextOv.terrainType = 'grass';
  }

  // Tentatively apply & verify player connectivity so no trap can ever be created!
  if (Object.keys(nextOv).length === 0) delete tf.overrides[k];
  else tf.overrides[k] = nextOv;

  if (!isPathTool) {
    const candidateGrid = buildHomeGridWithOverrides(tf);
    if (!keepsPlayerConnected(candidateGrid, playerTile.x, playerTile.z, ctx.trees, ctx.rocks, ctx.placedFurniture)) {
      // Revert atomically!
      if (prevOv) tf.overrides[k] = prevOv;
      else delete tf.overrides[k];
      return { ok: false, reason: 'That edit would trap access to your Home, Shops, or Pier!', changed: false };
    }
  }

  tf.revision++;
  return { ok: true, changed: true };
}

/**
 * Computes clean 4-neighbor autotiling bitmasks & corner rounding for every painted Home Island path tile.
 */
export function computeAutotiledPaths(tf: TerraformingState, grid: TileGrid): PathAutotileInfo[] {
  const out: PathAutotileInfo[] = [];
  const hasSamePath = (x: number, z: number, pType: PathOverlayType, patId?: string): boolean => {
    const ov = tf.overrides[tileKey(x, z)];
    if (!ov || !ov.pathOverlay || ov.pathOverlay === 'none') return false;
    if (ov.pathOverlay !== pType) return false;
    return pType !== 'custom' || ov.customPatternId === patId;
  };

  for (const [k, ov] of Object.entries(tf.overrides)) {
    if (!ov.pathOverlay || ov.pathOverlay === 'none') continue;
    const [xs, zs] = k.split(',');
    const x = Number(xs), z = Number(zs);
    const cell = grid.tiles[z * grid.width + x];
    if (!cell || !cell.walkable) continue;

    const n = hasSamePath(x, z - 1, ov.pathOverlay, ov.customPatternId);
    const e = hasSamePath(x + 1, z, ov.pathOverlay, ov.customPatternId);
    const s = hasSamePath(x, z + 1, ov.pathOverlay, ov.customPatternId);
    const w = hasSamePath(x - 1, z, ov.pathOverlay, ov.customPatternId);
    const mask = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);

    out.push({
      x,
      z,
      pathType: ov.pathOverlay,
      customPatternId: ov.customPatternId,
      cardinalMask: mask,
      roundNW: !n && !w,
      roundNE: !n && !e,
      roundSW: !s && !w,
      roundSE: !s && !e,
      elevation: cell.elevation
    });
  }
  return out;
}
