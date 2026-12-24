import { describe, expect, it } from 'vitest';
import { CRITTERS_BY_ID } from '../src/data/critters';
import { FRIEND_ISLANDS } from '../src/data/islands';
import { CRITTER_BOUNDS, GameEngine, getHomeTerrainField } from '../src/game/engine';
import { deserializeGameState, serializeGameState } from '../src/game/save';
import { CLIFF_ELEVATION, createDailyDigSpots } from '../src/game/worldMap';

const TEST_HOURS = [9, 14, 19, 22] as const;

describe('Strict land-vs-water habitat integrity, cliff rim boundaries, and reload location persistence', () => {
  it('places ALL Home Island trees, rocks, dig spots, starter furniture, and villagers strictly on dry land', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());
    const field = getHomeTerrainField();
    const bad: string[] = [];

    for (const tr of engine.state.trees) {
      const wx = tr.x + 0.5, wz = tr.z + 0.5;
      if (field.sampleWaterHabitat(wx, wz) !== null || !field.isSafeForLandProp(wx, wz, 0.36)) {
        bad.push(`tree ${tr.id} (${tr.x},${tr.z}) cl=${field.sampleLandClearance(wx, wz).toFixed(2)} st=${field.sampleStream(wx, wz).toFixed(2)} cf=${field.sampleCliff(wx, wz).toFixed(2)} h=${field.sampleHeight(wx, wz).toFixed(2)}`);
      }
    }
    for (const rk of engine.state.rocks) {
      const wx = rk.x + 0.5, wz = rk.z + 0.5;
      if (field.sampleWaterHabitat(wx, wz) !== null || !field.isSafeForLandProp(wx, wz, 0.36)) {
        bad.push(`rock ${rk.id} (${rk.x},${rk.z}) cl=${field.sampleLandClearance(wx, wz).toFixed(2)} st=${field.sampleStream(wx, wz).toFixed(2)} cf=${field.sampleCliff(wx, wz).toFixed(2)} h=${field.sampleHeight(wx, wz).toFixed(2)}`);
      }
    }
    const seenDig = new Set<string>();
    for (let day = 1; day <= 30; day++) {
      for (const sp of createDailyDigSpots(`2026-06-${String(day).padStart(2, '0')}`)) {
        const k = `${sp.x},${sp.z}`;
        if (seenDig.has(k)) continue;
        seenDig.add(k);
        const wx = sp.x + 0.5, wz = sp.z + 0.5;
        if (field.sampleWaterHabitat(wx, wz) !== null || !field.isSafeForLandProp(wx, wz, 0.42)) {
          bad.push(`dig (${sp.x},${sp.z}) cl=${field.sampleLandClearance(wx, wz).toFixed(2)} st=${field.sampleStream(wx, wz).toFixed(2)} cf=${field.sampleCliff(wx, wz).toFixed(2)} h=${field.sampleHeight(wx, wz).toFixed(2)}`);
        }
      }
    }
    for (const f of engine.state.placedFurniture) {
      if (f.scene !== 'island') continue;
      const wx = f.x + 0.5, wz = f.z + 0.5;
      if (field.sampleWaterHabitat(wx, wz) !== null || !field.isSafeForLandProp(wx, wz, 0.32)) {
        bad.push(`furn ${f.furnitureId} (${f.x},${f.z}) cl=${field.sampleLandClearance(wx, wz).toFixed(2)}`);
      }
    }
    for (const v of engine.state.villagers) {
      if (field.sampleWaterHabitat(v.x, v.z) !== null || field.sampleLandClearance(v.x, v.z) < 0.28) {
        bad.push(`villager ${v.id} (${v.x},${v.z}) cl=${field.sampleLandClearance(v.x, v.z).toFixed(2)}`);
      }
    }
    expect(bad, `Home Island land items clipping water/banks:\n${bad.join('\n')}`).toEqual([]);
  });

  it('places ALL Exploration Island dig spots, trees, rocks, puzzle nodes, chests, and landmarks strictly on dry land across all 6 Friend Islands + 5 Mystery Islands', () => {
    const engine = new GameEngine();
    const islandIds = [...FRIEND_ISLANDS.map((i) => i.id), 'MERRY', 'PUG42', 'SNOW1', 'COZY9', 'GIFT7'];

    for (const id of islandIds) {
      engine.flyToIsland(id);
      const w = engine.getWorldView();
      const field = w.terrainField;

      expect(w.digSpots.length, `${id} dig spots`).toBeGreaterThanOrEqual(w.spec.challengeKind === 'dig_relics' ? w.spec.challengeTarget : 5);
      for (const sp of w.digSpots) {
        const wx = sp.x + 0.5, wz = sp.z + 0.5;
        expect(field.sampleWaterHabitat(wx, wz), `${id} digSpot (${sp.x},${sp.z}) in water`).toBeNull();
        expect(field.isSafeForLandProp(wx, wz, 0.42), `${id} digSpot (${sp.x},${sp.z}) clips water/bank`).toBe(true);
      }
      for (const tr of w.trees) {
        const wx = tr.x + 0.5, wz = tr.z + 0.5;
        expect(field.sampleWaterHabitat(wx, wz), `${id} tree (${tr.x},${tr.z}) in water`).toBeNull();
        expect(field.isSafeForLandProp(wx, wz, 0.42), `${id} tree (${tr.x},${tr.z}) clips water/bank`).toBe(true);
      }
      for (const rk of w.rocks) {
        const wx = rk.x + 0.5, wz = rk.z + 0.5;
        expect(field.sampleWaterHabitat(wx, wz), `${id} rock (${rk.x},${rk.z}) in water`).toBeNull();
        expect(field.isSafeForLandProp(wx, wz, 0.42), `${id} rock (${rk.x},${rk.z}) clips water/bank`).toBe(true);
      }
      for (const node of w.challengeNodes) {
        expect(field.sampleWaterHabitat(node.x + 0.5, node.z + 0.5), `${id} node ${node.kind} in water`).toBeNull();
      }
      if (w.chest) expect(field.sampleWaterHabitat(w.chest.x + 0.5, w.chest.z + 0.5), `${id} chest in water`).toBeNull();
      if (w.landmark) expect(field.sampleWaterHabitat(w.landmark.x + 0.5, w.landmark.z + 0.5), `${id} landmark in water`).toBeNull();
    }
  }, 15_000);

  it('guarantees ZERO water-critter land clipping AND ZERO land-critter water clipping across Home + Friend + Mystery islands & all 4 times of day', () => {
    const islandsToStress = ['home', 'sakura_shrine', 'lighthouse_cove', 'pine_peaks', 'starlight_hollow', 'bazaar_atoll', 'MERRY'];
    const baseNow = new Date('2026-06-15T09:30:00').getTime();

    for (const islId of islandsToStress) {
      const engine = new GameEngine(undefined, baseNow);
      if (islId !== 'home') engine.flyToIsland(islId, baseNow);
      const field = engine.getActiveTerrainField();

      for (const hour of TEST_HOURS) {
        engine.devSetHour(hour, baseNow);
        const w = engine.getWorldView();
        expect(w.critters.filter((c) => c.category === 'water').length, `${islId} @ ${hour}h water count`).toBeGreaterThanOrEqual(4);
        expect(w.critters.filter((c) => c.category === 'land_air').length, `${islId} @ ${hour}h land count`).toBeGreaterThanOrEqual(4);

        for (let frame = 0; frame < 180; frame++) {
          engine.step(0.05, baseNow);
          const cur = engine.getWorldView();
          for (const c of cur.critters) {
            const def = CRITTERS_BY_ID[c.critterId];
            const b = CRITTER_BOUNDS[c.critterId];
            if (c.category === 'water') {
              expect(
                field.isSafeForWaterCritter(c.x, c.z, b.radius, def.habitats, c.yaw, b.halfLength),
                `Water critter ${c.critterId} clipped land on ${islId} @ ${hour}h frame ${frame}`
              ).toBe(true);
            } else {
              expect(
                field.isSafeForLandCritter(c.x, c.z, b.radius, def.habitats),
                `Land critter ${c.critterId} clipped water on ${islId} @ ${hour}h frame ${frame}`
              ).toBe(true);
            }
          }
        }
      }
    }
  }, 15_000);

  it('prevents walking past raised mesa/cliff rims (zero floating!) while keeping timber cliff ramps smoothly walkable', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());
    const field = engine.getActiveTerrainField();

    // Place Pip cleanly atop the Home Island northern mesa (x=10.5, z=7.5)
    engine.state.player.x = 10.5;
    engine.state.player.z = 7.5;
    engine.state.player.y = engine.getElevationAtCurrent(10.5, 7.5, 'island');
    expect(engine.state.player.y).toBeGreaterThan(CLIFF_ELEVATION - 0.12);

    // Push straight South toward the southern cliff edge (x=10.5 is NOT a ramp!) for 3 full seconds
    engine.setMoveInput(0, 1);
    for (let i = 0; i < 90; i++) {
      engine.step(0.05);
      const px = engine.state.player.x, pz = engine.state.player.z, py = engine.state.player.y;
      const groundH = field.sampleHeight(px, pz);
      expect(Math.abs(py - groundH), `Player floated over cliff edge at (${px.toFixed(2)},${pz.toFixed(2)}) py=${py.toFixed(2)} ground=${groundH.toFixed(2)}`).toBeLessThan(0.15);
      expect(groundH, 'Player slipped off mesa rim').toBeGreaterThanOrEqual(CLIFF_ELEVATION - 0.22);
    }

    // Now test walking smoothly UP the timber ramp from bottom (15.0, 12.6) to mesa top (15.0, 8.2)!
    engine.state.player.x = 15.0;
    engine.state.player.z = 12.6;
    engine.state.player.y = engine.getElevationAtCurrent(15.0, 12.6, 'island');
    engine.setMoveInput(0, -1);
    for (let i = 0; i < 65; i++) engine.step(0.05);
    expect(engine.state.player.z).toBeLessThan(9.2);
    expect(engine.state.player.y).toBeGreaterThan(CLIFF_ELEVATION - 0.15);
  });

  it('persists exact island & player location across dev-server reload and rescues out-of-bounds/water saves onto dry land', () => {
    const now = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, now);

    // 1. Fly to 64x64 Sakura Shrine, walk to a specific courtyard position, save & reload!
    engine.flyToIsland('sakura_shrine', now);
    const pm = engine.getWorldView().puzzleMeta!;
    const targetX = pm.courtyardX + 0.5;
    const targetZ = pm.courtyardZ + 0.5;
    engine.state.player.x = targetX;
    engine.state.player.z = targetZ;
    engine.state.player.y = engine.getElevationAtCurrent(targetX, targetZ, 'island');
    engine.state.player.yaw = 1.25;

    const savedJson = serializeGameState(engine.state);
    const reloadedState = deserializeGameState(savedJson, now);
    expect(reloadedState?.currentIslandId).toBe('sakura_shrine');

    const reloadedEngine = new GameEngine(reloadedState!, now);
    expect(reloadedEngine.state.currentIslandId).toBe('sakura_shrine');
    expect(reloadedEngine.isHomeIsland()).toBe(false);
    expect(reloadedEngine.state.player.x).toBeCloseTo(targetX, 2);
    expect(reloadedEngine.state.player.z).toBeCloseTo(targetZ, 2);
    expect(reloadedEngine.state.player.yaw).toBeCloseTo(1.25, 2);

    // 2. Corrupt a legacy Home Island save so Pip would spawn out in the deep ocean (31.5, 54.5) or river (18.0, 18.5)!
    const oceanTrappedState = deserializeGameState(serializeGameState(new GameEngine(undefined, now).state), now)!;
    oceanTrappedState.currentIslandId = 'home';
    oceanTrappedState.player.x = 31.5;
    oceanTrappedState.player.z = 54.5;
    const rescuedEngine = new GameEngine(oceanTrappedState, now);
    const homeField = rescuedEngine.getActiveTerrainField();
    expect(homeField.sampleWaterHabitat(rescuedEngine.state.player.x, rescuedEngine.state.player.z)).toBeNull();
    expect(homeField.sampleHeight(rescuedEngine.state.player.x, rescuedEngine.state.player.z)).toBeGreaterThanOrEqual(-0.05);
  });

  it('self-heals out-of-bounds legacy critters and guarantees fishing bobber always lands strictly in sculpted open water', () => {
    const now = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, now);
    const field = engine.getActiveTerrainField();

    engine.state.spawnedCritters.push(
      { uid: 'bad_water', critterId: 'pug_fish', category: 'water', habitat: 'river', x: 10.5, y: 0, z: 16.5, yaw: 0, homeX: 10.5, homeZ: 16.5, phase: 0, airborne: false },
      { uid: 'bad_land', critterId: 'teacup_bumble_pug', category: 'land_air', habitat: 'grass', x: 18.0, y: 0.6, z: 18.5, yaw: 0, homeX: 18.0, homeZ: 18.5, phase: 0, airborne: true }
    );
    engine.refreshCritterSpawns(now);
    expect(engine.state.spawnedCritters.some((c) => c.uid === 'bad_water')).toBe(false);
    expect(engine.state.spawnedCritters.some((c) => c.uid === 'bad_land')).toBe(false);

    engine.state.player.x = 16.3;
    engine.state.player.z = 19.5;
    engine.state.player.yaw = Math.PI / 2;
    engine.state.player.equippedTool = 'fishing_rod';
    engine.useActiveTool(now);
    expect(engine.state.fishing.phase).toBe('casting');
    expect(field.sampleWaterHabitat(engine.state.fishing.bobberX, engine.state.fishing.bobberZ)).toBe('river');
    expect(field.sampleWaterClearance(engine.state.fishing.bobberX, engine.state.fishing.bobberZ)).toBeGreaterThanOrEqual(0.18);
  });

  it('steers Brussels Griffon caterpillars smoothly around trees with ZERO yaw-snapping or trunk-bumping spazzes', () => {
    const now = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, now);
    const tree = engine.state.trees.find((t) => t.x === 7 && t.z === 22) ?? engine.state.trees[0];
    const tx = tree.x + 0.5, tz = tree.z + 0.5;

    // Worst-case trap: caterpillar starts 1.05m south of the oak trunk, aimed dead-center north into the trunk,
    // with its home anchor on the far opposite side of the trunk!
    const cat = {
      uid: 'test_griffon_cat',
      critterId: 'bearded_griffon_caterpillar',
      category: 'land_air' as const,
      habitat: 'grass' as const,
      x: tx,
      y: 0,
      z: tz + 1.05,
      yaw: Math.PI, // aimed straight into the tree trunk (-Z)
      homeX: tx,
      homeZ: tz - 2.2, // home anchor directly behind the tree!
      phase: 0.4,
      airborne: false
    };
    engine.state.spawnedCritters = [cat];

    let maxYawJump = 0;
    let signFlips = 0;
    let prevTurnSign = 0;
    let minTreeDist = Infinity;
    let totalTravel = 0;

    for (let i = 0; i < 600; i++) {
      const prevYaw = cat.yaw;
      const prevX = cat.x, prevZ = cat.z;
      engine.step(1 / 60, now + Math.round((i * 1000) / 60));

      let dyaw = cat.yaw - prevYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      maxYawJump = Math.max(maxYawJump, Math.abs(dyaw));

      if (Math.abs(dyaw) > 0.015) {
        const sign = dyaw > 0 ? 1 : -1;
        if (prevTurnSign !== 0 && sign !== prevTurnSign) signFlips++;
        prevTurnSign = sign;
      }

      minTreeDist = Math.min(minTreeDist, Math.hypot(cat.x - tx, cat.z - tz));
      totalTravel += Math.hypot(cat.x - prevX, cat.z - prevZ);
    }

    // Never whips/snaps yaw instantaneously (smooth rate-limited steering!)
    expect(maxYawJump, `Caterpillar yaw snapped (${maxYawJump.toFixed(3)} rad in 1 frame)`).toBeLessThan(0.06);
    // Smooth committed arc around the tree rather than vibrating back and forth!
    expect(signFlips, `Caterpillar oscillated back-and-forth ${signFlips} times`).toBeLessThanOrEqual(8);
    // Never clips inside the tree trunk!
    expect(minTreeDist, `Caterpillar clipped tree trunk (${minTreeDist.toFixed(3)}m)`).toBeGreaterThanOrEqual(0.77);
    // Actually kept crawling cleanly around the meadow (not frozen!)
    expect(totalTravel).toBeGreaterThan(1.2);
  });
});
