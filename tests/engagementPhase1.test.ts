import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import {
  decodePatternShareCode,
  encodePatternShareCode,
  floodFillPattern,
  mirrorPatternHorizontal,
  paintPatternPixel,
  PATTERN_PIXEL_COUNT
} from '../src/game/patterns';
import { evaluateHomeInterior, HOME_EXPANSION_TIERS } from '../src/game/roomScoring';
import { deserializeGameState, SAVE_VERSION, serializeGameState } from '../src/game/save';
import {
  applyHomeTerrainEdit,
  buildHomeGridWithOverrides,
  computeAutotiledPaths,
  createInitialTerraformingState
} from '../src/game/terraforming';
import { ISLAND_BUILDINGS } from '../src/game/worldMap';

describe('Phase 1 — Terraforming, Placement, Home Expansion, CKA Scoring, Stitch Studio & v2 Save', () => {
  it('supports elevation 0-3 terraforming, water carving/filling, autotiled paths, and anti-trap / protected-zone safety', () => {
    const tf = createInitialTerraformingState();
    const playerTile = { x: 13, z: 16 };

    // Protected building door tile must reject editing
    const homeDoor = ISLAND_BUILDINGS[0].doorTile;
    const doorRes = applyHomeTerrainEdit({
      tf,
      x: homeDoor.x,
      z: homeDoor.z,
      tool: 'water_carve',
      playerTile,
      placedFurniture: [],
      trees: [],
      rocks: []
    });
    expect(doorRes.ok).toBe(false);

    // Raise an open grass tile progressively to tier 3, then lower back down
    const tx = 14, tz = 18;
    for (let targetElev = 1; targetElev <= 3; targetElev++) {
      const r = applyHomeTerrainEdit({
        tf, x: tx, z: tz, tool: 'cliff_up', playerTile,
        placedFurniture: [], trees: [], rocks: []
      });
      expect(r.ok).toBe(true);
      expect(tf.overrides[`${tx},${tz}`]?.elevation).toBe(targetElev);
    }
    const downRes = applyHomeTerrainEdit({
      tf, x: tx, z: tz, tool: 'cliff_down', playerTile,
      placedFurniture: [], trees: [], rocks: []
    });
    expect(downRes.ok).toBe(true);
    expect(tf.overrides[`${tx},${tz}`]?.elevation).toBe(2);

    // Paint adjacent path tiles and verify cardinal autotile connectivity bitmask!
    const p1 = applyHomeTerrainEdit({ tf, x: 15, z: 18, tool: 'path_paint', playerTile, placedFurniture: [], trees: [], rocks: [] });
    const p2 = applyHomeTerrainEdit({ tf, x: 16, z: 18, tool: 'path_paint', playerTile, placedFurniture: [], trees: [], rocks: [] });
    expect(p1.ok && p2.ok).toBe(true);
    const grid = buildHomeGridWithOverrides(tf);
    const autotiled = computeAutotiledPaths(tf, grid);
    const t15 = autotiled.find((t) => t.x === 15 && t.z === 18);
    const t16 = autotiled.find((t) => t.x === 16 && t.z === 18);
    expect(t15).toBeDefined();
    expect(t16).toBeDefined();
    expect((t15!.cardinalMask & 2) !== 0).toBe(true); // Connected East
    expect((t16!.cardinalMask & 8) !== 0).toBe(true); // Connected West

    // Water carve & fill round-trip
    const carve = applyHomeTerrainEdit({ tf, x: 15, z: 19, tool: 'water_carve', playerTile, placedFurniture: [], trees: [], rocks: [] });
    expect(carve.ok).toBe(true);
    expect(tf.overrides['15,19']?.terrainType).toBe('water');
    const fill = applyHomeTerrainEdit({ tf, x: 15, z: 19, tool: 'water_fill', playerTile, placedFurniture: [], trees: [], rocks: [] });
    expect(fill.ok).toBe(true);
    expect(tf.overrides['15,19']?.terrainType).toBe('grass');
  });

  it('supports floor, wall, and ceiling indoor furniture placement, Move/Rotate/Stow, Home Storage, and CKA Room Scoring', () => {
    const fixedNow = new Date('2026-06-15T10:00:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);
    engine.devGrantBells(10000);
    // Upgrade Tent -> Cozy Cottage so we have full indoor space
    expect(engine.payLoan(3000).ok).toBe(true);
    expect(engine.state.homeTier).toBe(1);
    expect(engine.enterBuilding('player_home')).toBe(true);

    // Give Pip floor + wall + ceiling furniture items from matching cozy sets
    engine.state.inventory.cozy_dog_bed = 1;
    engine.state.inventory.felt_wall_wreath = 1;
    engine.state.inventory.pendant_yarn_lamp = 1;
    engine.state.inventory.fire_hydrant_lamp = 1;

    // Place floor, wall (z=0), and ceiling furniture cleanly!
    expect(engine.placeFurniture('cozy_dog_bed', 2, 3, 0).ok).toBe(true);
    expect(engine.placeFurniture('felt_wall_wreath', 2, 0, 0).ok).toBe(true);
    expect(engine.placeFurniture('pendant_yarn_lamp', 4, 4, 0).ok).toBe(true);
    expect(engine.placeFurniture('fire_hydrant_lamp', 5, 3, 0).ok).toBe(true);

    // Move & Rotate indoor furniture in Arrange Mode
    const bed = engine.state.placedFurniture.find((f) => f.furnitureId === 'cozy_dog_bed')!;
    expect(engine.moveIndoorFurniture(bed.uid, 3, 3, 90).ok).toBe(true);
    expect(bed.x).toBe(3);
    expect(bed.rotation).toBe(90);

    // CKA evaluator awards slot-balance + set cohesion + warm lighting bonuses!
    const score = evaluateHomeInterior(engine.state.placedFurniture, engine.state.homeTier);
    expect(score.itemCount).toBe(4);
    expect(score.slotBalanceBonus).toBeGreaterThan(0);
    expect(score.lightingBonus).toBeGreaterThan(0);
    expect(score.totalScore).toBeGreaterThan(1500);

    // Stow furniture directly into Home Storage, then withdraw back into pockets
    expect(engine.stowIndoorFurnitureToStorage(bed.uid).ok).toBe(true);
    expect(engine.state.homeStorage.cozy_dog_bed).toBe(1);
    expect(engine.withdrawItem('cozy_dog_bed', 1).ok).toBe(true);
    expect(engine.state.inventory.cozy_dog_bed).toBe(1);

    // Multi-tier interest-free expansion progresses cleanly through Home Tier 2+
    const expRes = engine.startNextHomeExpansion();
    expect(expRes.ok).toBe(true);
    expect(engine.state.loan.totalAmount).toBe(HOME_EXPANSION_TIERS[1].loanAmount);
    expect(engine.payLoan(HOME_EXPANSION_TIERS[1].loanAmount).ok).toBe(true);
    expect(engine.state.homeTier).toBe(2);
  });

  it('supports 32x32 Stitch Studio paint/fill/mirror and lossless SMUSH-PAT share code round-trip + v1->v2 save migration', () => {
    const basePixels = new Array<number>(PATTERN_PIXEL_COUNT).fill(0);
    const painted = paintPatternPixel(basePixels, 2, 3, 6);
    expect(painted[3 * 32 + 2]).toBe(6);

    const filled = floodFillPattern(painted, 0, 0, 11);
    expect(filled[0]).toBe(11);
    expect(filled[3 * 32 + 2]).toBe(6); // Island pixel preserved

    const mirrored = mirrorPatternHorizontal(filled);
    expect(mirrored[3 * 32 + 29]).toBe(6);

    const code = encodePatternShareCode({ name: 'PugPlaid', pixels: mirrored });
    expect(code.startsWith('SMUSH-PAT-PugPlaid-')).toBe(true);
    const decoded = decodePatternShareCode(code, 'pat_test');
    expect(decoded).not.toBeNull();
    expect(decoded!.pixels).toEqual(mirrored);

    // Full v2 save persistence round-trip including terraforming, patterns, storage & flowers
    const fixedNow = new Date('2026-06-15T10:00:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);
    engine.state.terraforming.overrides['14,18'] = { elevation: 2, pathOverlay: 'brick' };
    engine.state.homeStorage.island_wood = 12;
    engine.saveCustomPattern(decoded!);
    const rawV2 = serializeGameState(engine.state);
    expect(JSON.parse(rawV2).version).toBe(SAVE_VERSION);
    const reloaded = deserializeGameState(rawV2, fixedNow);
    expect(reloaded).not.toBeNull();
    expect(reloaded!.terraforming.overrides['14,18']).toEqual({ elevation: 2, pathOverlay: 'brick' });
    expect(reloaded!.homeStorage.island_wood).toBe(12);
    expect(reloaded!.patterns.patterns.some((p) => p.id === 'pat_test')).toBe(true);

    // Seamless v1 -> v2 migration preserves bells & loan without crashing!
    const legacyV1 = JSON.stringify({
      version: 1,
      bells: 4321,
      loan: { totalAmount: 3000, paidAmount: 3000, houseUpgraded: true },
      museumDonations: ['pug_fish']
    });
    const migrated = deserializeGameState(legacyV1, fixedNow);
    expect(migrated).not.toBeNull();
    expect(migrated!.bells).toBe(4321);
    expect(migrated!.homeTier).toBe(1);
    expect(migrated!.collection.discovered).toContain('pug_fish');
    expect(migrated!.flowers.length).toBeGreaterThan(0);
    expect(migrated!.patterns.patterns.length).toBeGreaterThanOrEqual(3);
  });
});
