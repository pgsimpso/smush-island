import { describe, expect, it } from 'vitest';
import { FRIEND_ISLANDS } from '../src/data/islands';
import {
  GameEngine,
  INTERIOR_STATIONS,
  PIER_DECK_WORLD_Y,
  isOnPierDeck,
  sampleCliffRampSurfaceY,
  sampleWoodenBridgeSurfaceY
} from '../src/game/engine';
import { CLIFF_ELEVATION, HOME_PIER } from '../src/game/worldMap';
import { HOME_ZEN_GARDEN, HOME_ZEN_STONES } from '../src/game/zenGarden';

describe('Multi-Island Surface Elevation & Zero-Foot-Clipping Audit', () => {
  const fixedNow = new Date('2026-06-15T11:00:00Z').getTime();

  it('grounds Pip cleanly on top of the Home Island wooden pier planks all the way out to the ocean tip', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const p = engine.state.player;

    // Start on dry beach just north of the Home Pier and walk straight South all the way out to the pier tip!
    p.x = HOME_PIER.pierX;
    p.z = HOME_PIER.pierZ - 2.3;
    p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');

    engine.setMoveInput(0, 1);
    for (let i = 0; i < 65; i++) engine.step(0.05, fixedNow);
    engine.setMoveInput(0, 0);

    // Must be able to walk well out onto the ocean half of the pier (past z=30.0 shoreline!)
    expect(p.z).toBeGreaterThan(HOME_PIER.pierZ + 0.6);
    expect(p.z).toBeLessThanOrEqual(HOME_PIER.pierZ + 1.15);
    expect(isOnPierDeck(p.x, p.z, HOME_PIER.pierX, HOME_PIER.pierZ)).toBe(true);
    // Feet MUST stand cleanly on top of wooden_pier.glb planks (+0.141m world top) — zero sinking!
    expect(Math.abs(p.y - PIER_DECK_WORLD_Y)).toBeLessThan(0.005);
    expect(engine.getContextPrompt()?.label).toBe('Fly');

    // Reloading while standing on the ocean tip of the pier preserves Pip's pier footing (never warps away!)
    expect(engine.ensurePlayerOnSafeDryLand()).toBe(false);
    expect(Math.abs(p.y - PIER_DECK_WORLD_Y)).toBeLessThan(0.005);

    // flyHome() spawns Pip on the pier deck at exact plank top Y (never y=0 buried in planks!)
    engine.flyToIsland('sakura_shrine', fixedNow);
    engine.flyHome();
    expect(Math.abs(engine.state.player.y - PIER_DECK_WORLD_Y)).toBeLessThan(0.005);
  });

  it('walks onto the wooden pier, bridges, and cliff ramps with zero foot clipping or top-lip floating across ALL 6 Friend Islands + Mystery Islands', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const targets = [...FRIEND_ISLANDS.map((i) => i.id), 'MAGIC', 'CORAL', 'PEACH'];

    for (const idOrCode of targets) {
      engine.flyToIsland(idOrCode, fixedNow);
      const world = engine.getWorldView();
      const p = engine.state.player;

      // 1. Walk South onto the Exploration Island wooden pier all the way out over the ocean!
      p.x = world.pierX;
      p.z = world.pierZ - 2.2;
      p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');
      engine.setMoveInput(0, 1);
      for (let i = 0; i < 65; i++) engine.step(0.05, fixedNow);
      engine.setMoveInput(0, 0);

      expect(p.z, `${idOrCode} pier ocean walk`).toBeGreaterThan(world.pierZ + 0.6);
      expect(Math.abs(p.y - PIER_DECK_WORLD_Y), `${idOrCode} pier plank Y`).toBeLessThan(0.005);
      expect(engine.getContextPrompt()?.label, `${idOrCode} pier prompt`).toBe('Fly');

      // 2. Verify every timber cliff ramp has a FLUSH sculpted cliff top landing (ZERO recessed floating gap!)
      for (const r of world.ramps) {
        const cx = r.x + 1.0;
        for (const dz of [-0.65, -0.35, -0.10, -0.02]) {
          const terrainTop = world.terrainField.sampleHeight(cx, r.z + dz);
          const physTop = engine.getElevationAtCurrent(cx, r.z + dz, 'island');
          expect(Math.abs(terrainTop - physTop), `${idOrCode} ramp top lip dz=${dz}`).toBeLessThan(0.045);
          expect(terrainTop, `${idOrCode} solid cliff apron dz=${dz}`).toBeGreaterThan(CLIFF_ELEVATION - 0.045);
        }
      }

      // 3. Verify every wooden bridge has smooth shore transitions (ZERO 12cm approach overshoot pop!)
      for (const br of world.bridges) {
        const crownY = engine.getElevationAtCurrent(br.x, br.z, 'island');
        expect(Math.abs(crownY - 0.136), `${idOrCode} bridge crown`).toBeLessThan(0.005);

        const outsideX = br.orientation === 'ns' ? br.x : br.x + 2.26;
        const outsideZ = br.orientation === 'ns' ? br.z + 2.26 : br.z;
        const outsidePhys = engine.getElevationAtCurrent(outsideX, outsideZ, 'island');
        const outsideTerrain = world.terrainField.sampleHeight(outsideX, outsideZ);
        expect(Math.abs(outsidePhys - outsideTerrain), `${idOrCode} bridge shore blend`).toBeLessThan(0.025);
      }
    }
  });

  it('matches cliff_ramp.glb 7-step treads and wooden_bridge.glb arch profile to within 1.6cm', () => {
    // Verified binary vertex tops of cliff_ramp.glb along center lane
    const expectedTreads: Array<[number, number]> = [
      [1.0, 0.099],
      [0.9, 0.100],
      [0.7, 0.332],
      [0.4, 0.550],
      [0.1, 0.771],
      [-0.2, 0.992],
      [-0.5, 1.208],
      [-0.8, 1.401],
      [-1.0, 1.401]
    ];
    for (const [lz, topY] of expectedTreads) {
      expect(Math.abs(sampleCliffRampSurfaceY(lz) - topY), `ramp localZ=${lz}`).toBeLessThan(0.016);
    }

    // Verified wooden_bridge.glb arched deck (ends ~0.098m -> center ~0.136m) + smooth shore exit
    expect(sampleWoodenBridgeSurfaceY(0, 0)).toBeCloseTo(0.136, 3);
    expect(sampleWoodenBridgeSurfaceY(2.0, 0)).toBeCloseTo(0.098, 3);
    expect(sampleWoodenBridgeSurfaceY(2.28, 0)).toBeCloseTo(0, 3);
  });

  it('grounds Pip cleanly on Home Island Zen Garden sand and blocks clipping into Zen stones, landmarks, picnic baskets, and indoor furniture', () => {
    const engine = new GameEngine(undefined, fixedNow);

    // 1. Zen Garden sand surface elevation (1.474m = 1.6cm plush cushion below 1.490m nominal combed sand!)
    const zenY = engine.getElevationAtCurrent(HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.centerZ, 'island');
    expect(zenY).toBeCloseTo(HOME_ZEN_GARDEN.elevation + 0.074, 3);

    // Zen Garden stones & bamboo fountain block walking straight through them
    for (const st of HOME_ZEN_STONES) {
      expect(engine.canWalkTo('island', st.x, st.z, zenY)).toBe(false);
    }
    expect(engine.canWalkTo('island', HOME_ZEN_GARDEN.fountainPos.x, HOME_ZEN_GARDEN.fountainPos.z, zenY)).toBe(false);

    // 2. Built-in Tent & House furniture colliders prevent walking straight through bed/crate/wardrobe
    engine.enterBuilding('player_home');
    expect(engine.state.player.scene).toBe('tent');
    expect(engine.canWalkTo('tent', INTERIOR_STATIONS.tent.bed.x, INTERIOR_STATIONS.tent.bed.z, 0)).toBe(false);
    expect(engine.canWalkTo('tent', INTERIOR_STATIONS.tent.loan.x, INTERIOR_STATIONS.tent.loan.z, 0)).toBe(false);
    expect(engine.canWalkTo('tent', INTERIOR_STATIONS.tent.wardrobe.x, INTERIOR_STATIONS.tent.wardrobe.z, 0)).toBe(false);

    // 3. Walkable paw_print_rug & picnic_blanket lift Pip cleanly onto cloth, while picnic basket stays solid!
    engine.exitBuilding();
    engine.state.inventory.paw_print_rug = 1;
    engine.state.inventory.picnic_blanket = 1;
    expect(engine.placeFurniture('paw_print_rug', 12, 16, 0).ok).toBe(true);
    const bareY = engine.getActiveTerrainField().sampleHeight(13.0, 16.5);
    const rugY = engine.getElevationAtCurrent(13.0, 16.5, 'island');
    expect(rugY - bareY).toBeCloseTo(0.036, 3);

    expect(engine.placeFurniture('picnic_blanket', 12, 20, 0).ok).toBe(true);
    const blanketClothY = engine.getElevationAtCurrent(12.4, 21.5, 'island');
    const blanketBareY = engine.getActiveTerrainField().sampleHeight(12.4, 21.5);
    expect(blanketClothY - blanketBareY).toBeCloseTo(0.048, 3);
    // Wicker basket near (cx + 0.11, cz - 0.25) = (13.11, 20.75) blocks walking right through it!
    expect(engine.canWalkTo('island', 13.11, 20.75, blanketClothY)).toBe(false);

    // 4. Exploration landmarks: mushroom_gazebo & coastal_lighthouse stay solid; shrine_torii archway is walkable between pillars!
    engine.flyToIsland('starlight_hollow', fixedNow);
    const gazebo = engine.getWorldView().landmark!;
    expect(gazebo.kind).toBe('mushroom_gazebo');
    expect(engine.canWalkTo('island', gazebo.x + 0.5, gazebo.z + 0.5, gazebo.elevation)).toBe(false);

    engine.flyToIsland('sakura_shrine', fixedNow);
    const torii = engine.getWorldView().landmark!;
    expect(torii.kind).toBe('shrine_torii');
    expect(engine.canWalkTo('island', torii.x + 0.5, torii.z + 0.5, torii.elevation)).toBe(true);
    expect(engine.canWalkTo('island', torii.x + 0.5 - 1.12, torii.z + 0.5, torii.elevation)).toBe(false);
    expect(engine.canWalkTo('island', torii.x + 0.5 + 1.12, torii.z + 0.5, torii.elevation)).toBe(false);
  });
});
