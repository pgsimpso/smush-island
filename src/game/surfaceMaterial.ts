import type { IslandTerrainField } from './terrainField';
import { tileKey, type TerraformingState } from './terraforming';
import { getTile, isIndoorScene, type SceneId, type TileGrid } from './worldMap';
import { isPointInZenGarden } from './zenGarden';

export type SurfaceMaterialKind = 'grass' | 'sand' | 'stone' | 'wood' | 'zen_sand' | 'water';

/**
 * Pure per-tile/continuous surface material classifier driving material-specific procedural
 * footstep foley (`SoundManager`) and matching colored wool dust/splash particle puffs!
 */
export function sampleSurfaceMaterial(params: {
  scene: SceneId;
  isHome: boolean;
  isSwimming: boolean;
  isOnPier: boolean;
  x: number;
  z: number;
  grid: TileGrid;
  field: IslandTerrainField;
  terraforming?: TerraformingState | null;
}): SurfaceMaterialKind {
  if (isIndoorScene(params.scene)) {
    return params.scene === 'museum' ? 'stone' : 'wood';
  }
  if (params.isSwimming) return 'water';
  if (params.isOnPier) return 'wood';
  if (params.isHome && isPointInZenGarden(params.x, params.z, 0.0)) return 'zen_sand';

  const tx = Math.floor(params.x);
  const tz = Math.floor(params.z);

  // Check painted path overlay first on Home Island!
  if (params.isHome && params.terraforming) {
    const ov = params.terraforming.overrides[tileKey(tx, tz)];
    if (ov?.pathOverlay && ov.pathOverlay !== 'none') {
      if (ov.pathOverlay === 'wood') return 'wood';
      if (ov.pathOverlay === 'dirt') return 'sand';
      return 'stone';
    }
  }

  const tile = getTile(params.grid, tx, tz);
  if (tile) {
    if (tile.kind === 'bridge' || tile.kind === 'ramp') return 'wood';
    if (tile.kind === 'plaza') return 'stone';
    if (tile.kind === 'ocean' || tile.kind === 'river' || tile.kind === 'pond') return 'water';
  }

  if (params.field.sampleWaterHabitat(params.x, params.z) !== null) return 'water';
  return params.field.sampleGrass(params.x, params.z) >= 0.42 ? 'grass' : 'sand';
}

export function getSurfacePuffColor(material: SurfaceMaterialKind): string {
  switch (material) {
    case 'grass': return '#a8d984';
    case 'sand': return '#f2dec0';
    case 'zen_sand': return '#f6efe0';
    case 'stone': return '#d9d4cc';
    case 'wood': return '#d9b589';
    case 'water': return '#d6f5ff';
  }
}
