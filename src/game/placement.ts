import { FURNITURE_BY_ID } from '../data/furniture';
import type { IslandTerrainField } from './terrainField';
import {
  getGridForScene,
  getTile,
  HOME_STATION_COORDS,
  isDoorTile,
  isTileInsideBuilding,
  type GameState,
  type PlacedFurniture,
  type Rotation90,
  type SceneId,
  type TileGrid
} from './worldMap';
import { isTileInZenGarden } from './zenGarden';

export const normalizeRotation = (rot: number): Rotation90 =>
  ((((Math.round(rot / 90) * 90) % 360) + 360) % 360) as Rotation90;

export const rotateClockwise = (rot: Rotation90): Rotation90 => normalizeRotation(rot + 90);

export function getRotatedFootprint(furnitureId: string, rotation: Rotation90) {
  const fp = FURNITURE_BY_ID[furnitureId]?.footprint ?? { width: 1, depth: 1 };
  return rotation === 90 || rotation === 270 ? { width: fp.depth, depth: fp.width } : { ...fp };
}

export function getOccupiedTiles(furnitureId: string, x: number, z: number, rotation: Rotation90) {
  const { width, depth } = getRotatedFootprint(furnitureId, rotation);
  const tiles: Array<{ x: number; z: number }> = [];
  for (let dz = 0; dz < depth; dz++) for (let dx = 0; dx < width; dx++) tiles.push({ x: x + dx, z: z + dz });
  return tiles;
}

export function canPlaceFurniture(
  state: Pick<GameState, 'placedFurniture' | 'trees' | 'rocks'>,
  scene: SceneId, furnitureId: string, x: number, z: number, rotation: Rotation90,
  terrainField?: IslandTerrainField,
  playerPos?: { x: number; z: number },
  gridOverride?: TileGrid
): { ok: boolean; reason?: string; tiles: Array<{ x: number; z: number }> } {
  const def = FURNITURE_BY_ID[furnitureId];
  if (!def) return { ok: false, reason: 'Unknown furniture item.', tiles: [] };
  if (scene === 'shop' || scene === 'museum') {
    return { ok: false, reason: 'Shop & Museum cannot be edited.', tiles: [] };
  }
  const isHomeIndoor = scene === 'tent' || scene === 'house';
  if ((def.placement === 'indoor' && !isHomeIndoor) || (def.placement === 'outdoor' && scene !== 'island')) {
    return { ok: false, reason: `Only placeable ${def.placement}s.`, tiles: [] };
  }

  const grid = gridOverride ?? getGridForScene(scene);
  const tiles = getOccupiedTiles(furnitureId, x, z, rotation);
  let baseElev: number | null = null;

  const slot = def.slot ?? 'floor';
  if (slot !== 'floor' && !isHomeIndoor) {
    return { ok: false, reason: `${slot === 'wall' ? 'Wall' : 'Ceiling'} decor goes indoors!`, tiles };
  }

  for (const t of tiles) {
    const cell = getTile(grid, t.x, t.z);
    if (!cell) return { ok: false, reason: 'Out of bounds.', tiles };
    if (slot === 'wall') {
      // Wall items attach cleanly along North (z=0), West (x=0), or East (x=width-1) interior walls (never south cutaway edge!)
      const onWall = (t.z === 0 || t.x === 0 || t.x === grid.width - 1) && t.z < grid.depth - 1;
      if (!onWall) return { ok: false, reason: 'Place wall decor against an interior wall!', tiles };
      if (scene === 'house' && t.z === 0 && (t.x === 3 || t.x === 4)) {
        return { ok: false, reason: 'Keep the cottage wall view clear!', tiles };
      }
      continue;
    }
    if (slot === 'ceiling') {
      // Ceiling lamps hang freely overhead anywhere inside the room without blocking floor furniture!
      continue;
    }
    if (!cell.buildable) return { ok: false, reason: 'Cannot place on water, bridges, or ramps.', tiles };
    if (baseElev === null) baseElev = cell.elevation;
    else if (Math.abs(cell.elevation - baseElev) > 0.05) return { ok: false, reason: 'All tiles must be level.', tiles };
    if (isDoorTile(scene, t.x, t.z)) return { ok: false, reason: 'Keep doorways clear!', tiles };
    if (scene === 'tent' && t.z === 1 && (t.x === 1 || t.x === 2 || t.x === 3 || t.x === 4)) {
      return { ok: false, reason: 'Keep tent stations clear!', tiles };
    }
    if (scene === 'house') {
      const blockedHouseStation =
        (t.z === 1 && (t.x === 1 || t.x === 3 || t.x === 4 || t.x === 6)) ||
        (t.z === 4 && (t.x === 1 || t.x === 6));
      if (blockedHouseStation) {
        return { ok: false, reason: 'Keep home stations clear!', tiles };
      }
    }
    if (scene === 'island') {
      if (isTileInZenGarden(t.x, t.z)) {
        return { ok: false, reason: 'Keep the Zen Garden serene!', tiles };
      }
      const onHomeStation =
        (t.x === Math.floor(HOME_STATION_COORDS.mailbox.x) && t.z === Math.floor(HOME_STATION_COORDS.mailbox.z)) ||
        (t.x === Math.floor(HOME_STATION_COORDS.workbench.x) && t.z === Math.floor(HOME_STATION_COORDS.workbench.z)) ||
        (t.x === Math.floor(HOME_STATION_COORDS.kiosk.x) && t.z === Math.floor(HOME_STATION_COORDS.kiosk.z));
      if (onHomeStation) {
        return { ok: false, reason: 'Keep island stations clear!', tiles };
      }
    }
    if (scene === 'island' && (isTileInsideBuilding(t.x, t.z) || state.trees.some((tr) => tr.x === t.x && tr.z === t.z) || state.rocks.some((rk) => rk.x === t.x && rk.z === t.z))) {
      return { ok: false, reason: 'Tile blocked by obstacle.', tiles };
    }
    if (scene === 'island' && terrainField && !terrainField.isSafeForLandProp(t.x + 0.5, t.z + 0.5, 0.32)) {
      return { ok: false, reason: 'Too close to water or bank.', tiles };
    }
    if (playerPos && !def.walkable && Math.floor(playerPos.x) === t.x && Math.floor(playerPos.z) === t.z) {
      return { ok: false, reason: 'Step aside to place here!', tiles };
    }
  }

  for (const placed of state.placedFurniture) {
    if (placed.scene !== scene) continue;
    const placedSlot = FURNITURE_BY_ID[placed.furnitureId]?.slot ?? 'floor';
    // Floor, wall, and ceiling slots never collide with each other!
    if (placedSlot !== slot) continue;
    if (getOccupiedTiles(placed.furnitureId, placed.x, placed.z, placed.rotation).some((o) => tiles.some((t) => t.x === o.x && t.z === o.z))) {
      return { ok: false, reason: 'Space already occupied by furniture.', tiles };
    }
  }
  return { ok: true, tiles };
}

const SLOT_PICKUP_PRIORITY: Record<'floor' | 'wall' | 'ceiling', number> = { floor: 0, wall: 1, ceiling: 2 };

export const findFurnitureAtTile = (placed: readonly PlacedFurniture[], scene: SceneId, x: number, z: number): PlacedFurniture | null => {
  let best: PlacedFurniture | null = null;
  let bestPri = Infinity;
  for (const item of placed) {
    if (item.scene !== scene) continue;
    if (!getOccupiedTiles(item.furnitureId, item.x, item.z, item.rotation).some((t) => t.x === x && t.z === z)) continue;
    const slot = FURNITURE_BY_ID[item.furnitureId]?.slot ?? 'floor';
    const pri = SLOT_PICKUP_PRIORITY[slot];
    if (pri < bestPri) {
      bestPri = pri;
      best = item;
      if (pri === 0) break;
    }
  }
  return best;
};

export function isTileBlockedByFurniture(placed: readonly PlacedFurniture[], scene: SceneId, x: number, z: number): boolean {
  const item = placed.find(
    (f) => f.scene === scene && (FURNITURE_BY_ID[f.furnitureId]?.slot ?? 'floor') === 'floor' && getOccupiedTiles(f.furnitureId, f.x, f.z, f.rotation).some((t) => t.x === x && t.z === z)
  );
  return item ? !(FURNITURE_BY_ID[item.furnitureId]?.walkable ?? false) : false;
}
