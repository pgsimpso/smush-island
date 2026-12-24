import { describe, expect, it } from 'vitest';
import { addItemToInventory } from '../src/game/economy';
import { GameEngine } from '../src/game/engine';
import {
  canPlaceFurniture,
  getOccupiedTiles,
  getRotatedFootprint,
  rotateClockwise
} from '../src/game/placement';
import { ISLAND_DEPTH, ISLAND_WIDTH } from '../src/game/worldMap';

describe('Grid furniture placement, rotation, bounds, and occupancy', () => {
  it('rotates 2x1 furniture footprints cleanly in 90-degree increments', () => {
    expect(getRotatedFootprint('bone_bench', 0)).toEqual({ width: 2, depth: 1 });
    expect(getRotatedFootprint('bone_bench', 90)).toEqual({ width: 1, depth: 2 });
    expect(getRotatedFootprint('bone_bench', 180)).toEqual({ width: 2, depth: 1 });
    expect(getRotatedFootprint('bone_bench', 270)).toEqual({ width: 1, depth: 2 });

    expect(rotateClockwise(0)).toBe(90);
    expect(rotateClockwise(90)).toBe(180);
    expect(rotateClockwise(180)).toBe(270);
    expect(rotateClockwise(270)).toBe(0);

    expect(getOccupiedTiles('bone_bench', 10, 15, 90)).toEqual([
      { x: 10, z: 15 },
      { x: 10, z: 16 }
    ]);
  });

  it('rejects out-of-bounds, water, doorway, building, and tree tiles', () => {
    const engine = new GameEngine();

    // Out of bounds
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', -1, 10, 0).ok).toBe(false);
    expect(
      canPlaceFurniture(engine.state, 'island', 'pug_plushie', ISLAND_WIDTH, 10, 0).ok
    ).toBe(false);
    expect(
      canPlaceFurniture(engine.state, 'island', 'bone_bench', ISLAND_WIDTH - 1, 15, 0).ok
    ).toBe(false);
    expect(
      canPlaceFurniture(engine.state, 'island', 'pug_plushie', 5, ISLAND_DEPTH, 0).ok
    ).toBe(false);

    // Ocean and river tiles
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 0, 0, 0).ok).toBe(false);
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 17, 13, 0).ok).toBe(false);

    // Building footprint and front door clearance
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 8, 12, 0).ok).toBe(false);
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 9, 15, 0).ok).toBe(false);

    // Tree tile (tree_1 at x=6, z=12)
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 6, 12, 0).ok).toBe(false);
  });

  it('places, blocks overlapping tiles, and picks up furniture back into inventory', () => {
    const engine = new GameEngine();
    addItemToInventory(engine.state, 'bone_bench', 2);
    const beforeCount = engine.state.inventory.bone_bench;

    // Place a 2x1 bench rotated 90° at (10, 17) -> occupies (10, 17) & (10, 18)
    const placed = engine.placeFurniture('bone_bench', 10, 17, 90);
    expect(placed.ok).toBe(true);
    expect(engine.state.inventory.bone_bench).toBe(beforeCount - 1);

    // Overlapping second placement on either occupied tile must fail
    const conflictA = engine.placeFurniture('pug_plushie', 10, 17, 0);
    const conflictB = engine.placeFurniture('pug_plushie', 10, 18, 0);
    expect(conflictA.ok).toBe(false);
    expect(conflictB.ok).toBe(false);

    // Picking up from the secondary occupied tile (10, 18) removes the bench and restores inventory
    const picked = engine.pickupFurnitureAt(10, 18);
    expect(picked.ok).toBe(true);
    expect(picked.furnitureId).toBe('bone_bench');
    expect(engine.state.inventory.bone_bench).toBe(beforeCount);

    // Tile is now free again
    expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', 10, 18, 0).ok).toBe(true);
  });

  it('supports indoor placement inside the upgraded house while keeping the exit mat clear', () => {
    const engine = new GameEngine();
    engine.devGrantBells(3000);
    engine.payLoan(3000);
    expect(engine.enterHouse()).toBe(true);

    // Exit doormat tiles (3, 7) and (4, 7) must stay clear
    expect(canPlaceFurniture(engine.state, 'house', 'pug_plushie', 3, 7, 0).ok).toBe(false);
    expect(canPlaceFurniture(engine.state, 'house', 'pug_plushie', 4, 7, 0).ok).toBe(false);

    // Placing indoors on valid tile (2, 2) works cleanly
    const res = engine.placeFurniture('pug_plushie', 2, 2, 180);
    expect(res.ok).toBe(true);
    expect(
      engine.state.placedFurniture.some(
        (f) => f.scene === 'house' && f.furnitureId === 'pug_plushie' && f.x === 2 && f.z === 2
      )
    ).toBe(true);
  });
});
