import { describe, expect, it } from 'vitest';
import { createInitialTrees, ISLAND_GRID, getElevationOnGrid } from '../src/game/worldMap';
import { isPlayerOccludedIn3D } from '../src/render/playerOcclusion';

const HOME_TREES = createInitialTrees();
const sampleHomeGroundY = (x: number, z: number) => getElevationOnGrid(ISLAND_GRID, x, z);

// Exact WorldRenderer ACNH outdoor camera offsets (overhead: 12.6+0.25 / 6.2, standard: 8.8+0.52 / 10.2)
const CAM_PRESETS = [
  { name: 'overhead', dy: 12.85, dz: 6.2 },
  { name: 'standard', dy: 9.32, dz: 10.2 }
] as const;

describe('3D Player Occlusion Silhouette Accuracy', () => {
  it('NEVER triggers x-ray occlusion when crossing the Home Island main bridge or walking across open plaza & village paths', () => {
    // Walk across the entire main bridge (x: 16.0..19.8, z: 15.0..16.5) and plaza/road from house to Smush Mart
    const unobstructedSpots: Array<[number, number, string]> = [];
    for (let x = 16.0; x <= 19.8; x += 0.5) {
      for (const z of [15.2, 15.8, 16.4]) {
        unobstructedSpots.push([x, z, `main bridge (${x},${z})`]);
      }
    }
    // Village road from House door (9.5, 15.6) across main bridge to Smush Mart door (22.0, 15.6)
    for (let x = 9.5; x <= 22.0; x += 1.0) {
      unobstructedSpots.push([x, 15.6, `village road (${x},15.6)`]);
    }
    // Lower meadow south of Smush Museum, plaza center, & wooden pier
    unobstructedSpots.push([14.0, 27.0, 'pier approach'], [14.0, 31.0, 'pier deck'], [13.0, 17.0, 'plaza center']);

    for (const preset of CAM_PRESETS) {
      for (const [px, pz, label] of unobstructedSpots) {
        const py = sampleHomeGroundY(px, pz);
        const occ = isPlayerOccludedIn3D({
          px,
          py,
          pz,
          camX: px,
          camY: py + preset.dy,
          camZ: pz + preset.dz,
          trees: HOME_TREES,
          isHome: true,
          houseUpgraded: true,
          sampleGroundY: sampleHomeGroundY
        });
        expect(occ, `Expected NO occlusion at ${label} under ${preset.name} camera`).toBe(false);
      }
    }
  });

  it('DOES trigger occlusion when Pip is genuinely standing behind a tall Oak Tree, Pine Tree, Cozy House, Smush Mart, or Smush Museum', () => {
    const obstructedSpots: Array<[number, number, string]> = [
      [5.5, 16.35, 'behind Oak Tree at (5,17)'],
      [15.5, 20.35, 'behind Oak Tree at (15,21)'],
      [9.5, 11.45, 'behind Cozy House (8..11, 12..15)'],
      [22.0, 11.45, 'behind Smush Mart (20..24, 12..15)'],
      [22.0, 18.45, 'behind Smush Museum (20..24, 19..22)'],
      [7.5, 4.9, 'behind upper-mesa Pine Tree at (7,6)']
    ];

    for (const [px, pz, label] of obstructedSpots) {
      const py = sampleHomeGroundY(px, pz);
      const occ = isPlayerOccludedIn3D({
        px,
        py,
        pz,
        camX: px,
        camY: py + 10.6,
        camZ: pz + 9.8,
        trees: HOME_TREES,
        isHome: true,
        houseUpgraded: true,
        sampleGroundY: sampleHomeGroundY
      });
      expect(occ, `Expected TRUE occlusion at ${label}`).toBe(true);
    }
  });

  it('handles low-angle close-up cameras accurately: occluded behind trunk, clear when looking past trunk under canopy', () => {
    // 01_behind_tall_tree_closeup: camera looks straight through Oak (5.5, 17.5) trunk at Pip (5.5, 16.35)
    expect(
      isPlayerOccludedIn3D({
        px: 5.5, py: 0, pz: 16.35,
        camX: 5.85, camY: 0.65, camZ: 19.55,
        trees: HOME_TREES, isHome: true, houseUpgraded: true,
        sampleGroundY: sampleHomeGroundY
      })
    ).toBe(true);

    // 04_mid_fishing_cast_closeup: camera looks beside Oak (15.5, 21.5) trunk under canopy at Pip (15.7, 20.5)
    expect(
      isPlayerOccludedIn3D({
        px: 15.7, py: 0, pz: 20.5,
        camX: 16.9, camY: 0.52, camZ: 23.1,
        trees: HOME_TREES, isHome: true, houseUpgraded: true,
        sampleGroundY: sampleHomeGroundY
      })
    ).toBe(false);
  });
});
