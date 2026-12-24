import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import { canPlaceFurniture } from '../src/game/placement';
import { deserializeGameState, serializeGameState } from '../src/game/save';
import { CLIFF_ELEVATION, getTile, ISLAND_BUILDINGS, ISLAND_GRID } from '../src/game/worldMap';
import {
  HOME_ZEN_GARDEN,
  HOME_ZEN_STONES,
  isTileInZenGarden,
  ZEN_PATTERN_ORDER
} from '../src/game/zenGarden';
import { evaluateZenSandHeightfield } from '../src/render/zenGardenVisuals';
import {
  BASE_SAND_DEPTH,
  SAND_INNER_D,
  SAND_INNER_W,
  SAND_SIM_NX,
  SAND_SIM_NZ,
  ZenSandSim
} from '../src/render/zenSandSim';

describe('Home Island Virtual Zen Garden', () => {
  it('sits cleanly on dry walkable upper-mesa cliff tiles at doubled 8x6 size with wide obstacle-free breathing space on all 4 sides', () => {
    const engine = new GameEngine();

    expect(HOME_ZEN_GARDEN.width).toBe(8);
    expect(HOME_ZEN_GARDEN.depth).toBe(6);

    for (let z = HOME_ZEN_GARDEN.originZ; z < HOME_ZEN_GARDEN.originZ + HOME_ZEN_GARDEN.depth; z++) {
      for (let x = HOME_ZEN_GARDEN.originX; x < HOME_ZEN_GARDEN.originX + HOME_ZEN_GARDEN.width; x++) {
        const cell = getTile(ISLAND_GRID, x, z);
        expect(cell?.kind).toBe('cliff');
        expect(cell?.walkable).toBe(true);
        expect(cell?.elevation).toBeCloseTo(CLIFF_ELEVATION, 4);
        expect(isTileInZenGarden(x, z)).toBe(true);
        expect(canPlaceFurniture(engine.state, 'island', 'pug_plushie', x, z, 0).ok).toBe(false);
      }
    }

    // Verify generous 2.5m+ open walkable cliff lawn surrounding ALL 4 sides (zero trees, rocks, dig spots, or buildings!)
    const inHalo = (tx: number, tz: number) =>
      tx >= HOME_ZEN_GARDEN.originX - 3 &&
      tx < HOME_ZEN_GARDEN.originX + HOME_ZEN_GARDEN.width + 3 &&
      tz >= HOME_ZEN_GARDEN.originZ - 3 &&
      tz < HOME_ZEN_GARDEN.originZ + HOME_ZEN_GARDEN.depth + 3;

    for (const tr of engine.state.trees) expect(inHalo(tr.x, tr.z), `Tree (${tr.x},${tr.z}) crowding Zen Garden`).toBe(false);
    for (const rk of engine.state.rocks) expect(inHalo(rk.x, rk.z), `Rock (${rk.x},${rk.z}) crowding Zen Garden`).toBe(false);
    for (const dg of engine.state.digSpots) expect(inHalo(dg.x, dg.z), `Dig spot (${dg.x},${dg.z}) crowding Zen Garden`).toBe(false);
    for (const b of ISLAND_BUILDINGS) {
      for (let dz = 0; dz < b.depth; dz++) {
        for (let dx = 0; dx < b.width; dx++) {
          expect(inHalo(b.originX + dx, b.originZ + dz)).toBe(false);
        }
      }
    }
    // Pip can stand freely 1.5m outside EVERY edge (North, South, East, West) without hitting cliffs or obstacles!
    for (const [bx, bz] of [
      [HOME_ZEN_GARDEN.minX - 1.5, HOME_ZEN_GARDEN.centerZ],
      [HOME_ZEN_GARDEN.maxX + 1.5, HOME_ZEN_GARDEN.centerZ],
      [HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.minZ - 1.5],
      [HOME_ZEN_GARDEN.centerX, HOME_ZEN_GARDEN.maxZ + 1.5]
    ] as const) {
      expect(engine.canWalkTo('island', bx, bz, CLIFF_ELEVATION), `Rim breathing lane blocked at (${bx},${bz})`).toBe(true);
    }
  });

  it('supports walk-raking, daily Zen Harmony bonus, stone ripples, bamboo fountain chimes, pattern cycling, and save/load persistence', () => {
    const fixedNow = new Date('2026-12-22T10:30:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const p = engine.state.player;

    // Step onto an open sand area inside the Zen Garden (away from stones & fountain)
    p.x = HOME_ZEN_GARDEN.maxX - 1.2;
    p.z = HOME_ZEN_GARDEN.maxZ - 0.8;
    p.y = CLIFF_ELEVATION;
    expect(engine.isPlayerInZenGarden()).toBe(true);
    expect(engine.getContextPrompt()?.label).toBe('Rake');
    expect(engine.getSecondaryPrompt()?.label).toBe('Pattern');

    // Primary Action toggles Zen Rake Mode ON and stows equipped tools
    engine.primaryAction(fixedNow);
    expect(engine.isZenRaking()).toBe(true);
    expect(p.equippedTool).toBeNull();
    expect(engine.getContextPrompt()?.label).toBe('Done');

    // Walking across the sand carves persistent rake strokes and awards the daily Zen Harmony bonus (+150 Bells)
    const bellsBefore = engine.state.bells;
    engine.setMoveInput(-1, 0);
    for (let i = 0; i < 36; i++) engine.step(0.05, fixedNow);
    engine.setMoveInput(0, 0);

    expect(engine.state.zenGarden.strokes.length).toBeGreaterThanOrEqual(6);
    expect(engine.state.bells).toBe(bellsBefore + 150);
    expect(engine.state.zenGarden.serenitySessions).toBe(1);

    // Stepping outside the Zen Garden automatically turns Rake Mode OFF
    p.x = HOME_ZEN_GARDEN.minX - 2.2;
    p.z = HOME_ZEN_GARDEN.centerZ;
    engine.step(0.05, fixedNow);
    expect(engine.isZenRaking()).toBe(false);

    // Walk up to a Mossy Zen Stone -> Primary Action stamps concentric ripples!
    const stone = HOME_ZEN_STONES[0];
    p.x = stone.x + 0.55;
    p.z = stone.z;
    expect(engine.getContextPrompt()?.label).toBe('Ripple');
    engine.consumeEvents();
    engine.primaryAction(fixedNow);
    expect(engine.state.zenGarden.ripples.length).toBe(1);
    expect(engine.consumeEvents().some((e) => e.type === 'sfx' && e.name === 'zen_chime')).toBe(true);

    // Walk up to the NW Bamboo Shishi-Odoshi Fountain -> Primary Action triggers bamboo knock!
    p.x = HOME_ZEN_GARDEN.fountainPos.x + 0.45;
    p.z = HOME_ZEN_GARDEN.fountainPos.z + 0.45;
    expect(engine.getContextPrompt()?.label).toBe('Chime');
    engine.primaryAction(fixedNow);
    expect(engine.getZenFountainPulse()).toBeGreaterThan(0.5);
    expect(engine.consumeEvents().some((e) => e.type === 'sfx' && e.name === 'zen_bamboo')).toBe(true);

    // Save & reload round-trip preserves strokes, ripples, preset, and serenity sessions!
    const json = serializeGameState(engine.state);
    const restored = deserializeGameState(json, fixedNow)!;
    expect(restored.zenGarden.preset).toBe('waves');
    expect(restored.zenGarden.strokes.length).toBe(engine.state.zenGarden.strokes.length);
    expect(restored.zenGarden.ripples.length).toBe(1);
    expect(restored.zenGarden.serenitySessions).toBe(1);

    // Secondary Interact inside Zen Garden cycles cleanly through all 5 Kyoto presets!
    p.x = HOME_ZEN_GARDEN.maxX - 1.2;
    p.z = HOME_ZEN_GARDEN.maxZ - 0.8;
    const seen = [engine.state.zenGarden.preset];
    for (let i = 0; i < ZEN_PATTERN_ORDER.length; i++) {
      expect(engine.secondaryInteract(fixedNow)).toBe(true);
      seen.push(engine.state.zenGarden.preset);
    }
    expect(seen.slice(0, ZEN_PATTERN_ORDER.length)).toEqual([...ZEN_PATTERN_ORDER]);
    expect(seen[ZEN_PATTERN_ORDER.length]).toBe('waves');
  });

  it('evaluates finite, high-contrast 5-tine sand ridges across all presets, ripple stamps, and freehand strokes', () => {
    const size = 64;
    const smoothBuf = new Float32Array(size * size);
    const strokedBuf = new Float32Array(size * size);
    const waveBuf = new Float32Array(size * size);

    evaluateZenSandHeightfield({ preset: 'smooth', strokes: [], ripples: [] }, smoothBuf, size);
    evaluateZenSandHeightfield(
      {
        preset: 'smooth',
        strokes: [{ u0: 0.2, v0: 0.5, u1: 0.8, v1: 0.5, width: 0.14 }],
        ripples: [{ u: 0.3, v: 0.3, radius: 0.22 }]
      },
      strokedBuf,
      size
    );
    evaluateZenSandHeightfield({ preset: 'waves', strokes: [], ripples: [] }, waveBuf, size);

    let maxDiff = 0;
    let waveRangeMin = 99;
    let waveRangeMax = -99;
    for (let i = 0; i < smoothBuf.length; i++) {
      expect(Number.isFinite(strokedBuf[i])).toBe(true);
      expect(Number.isFinite(waveBuf[i])).toBe(true);
      maxDiff = Math.max(maxDiff, Math.abs(strokedBuf[i] - smoothBuf[i]));
      waveRangeMin = Math.min(waveRangeMin, waveBuf[i]);
      waveRangeMax = Math.max(waveRangeMax, waveBuf[i]);
    }
    expect(maxDiff).toBeGreaterThan(0.75);
    expect(waveRangeMax - waveRangeMin).toBeGreaterThan(1.5);
  });

  it('simulates high-res mass-conserving granular sand: permanent 5-tine furrows, deep paw prints, bare-wood excavation, 33° avalanching cones, and sleep settling', () => {
    const sim = new ZenSandSim();
    expect(sim.cellCount).toBe(SAND_SIM_NX * SAND_SIM_NZ);

    // 1. Exact Mass Conservation + Permanent Crisp 5-Tine Furrows!
    sim.seedFromPreset('smooth', false);
    const volBeforeRake = sim.getMetrics().totalSandVolume;
    const sweep = sim.plowFiveTineRake(0.55, SAND_INNER_D * 0.55, 3.05, SAND_INNER_D * 0.55, 0.56, false);
    expect(sweep.scoopedVolume).toBeGreaterThan(0.002);
    expect(sweep.spawnedGrains).toBeGreaterThan(20);

    // Step forward until all airborne grains land & 33° avalanching fully settles -> ZERO idle cells/grains!
    let settled = sim.step(0.02);
    for (let k = 0; k < 200; k++) settled = sim.step(0.025);
    expect(settled.activeGrains).toBe(0);
    expect(settled.activeCells).toBe(0);
    // Strict volume conservation across plowing + ballistic spray + landing + avalanching!
    expect(settled.totalSandVolume).toBeCloseTo(volBeforeRake, 3);

    // The raked center tine trough MUST remain permanently deeply carved (NEVER self-erasing!) while ridges stay raised!
    const troughDepth = sim.sampleHeightLocal(1.8, SAND_INNER_D * 0.55);
    const ridgeDepth = sim.sampleHeightLocal(1.8, SAND_INNER_D * 0.55 + 0.07);
    expect(ridgeDepth - troughDepth).toBeGreaterThan(0.020);

    // 2. Deep Persistent Alternating Paw Print (mass-conserving crater + raised rim!)
    sim.seedFromPreset('smooth', false);
    const volBeforePaw = sim.getMetrics().totalSandVolume;
    const pawLx = SAND_INNER_W * 0.25;
    const pawLz = SAND_INNER_D * 0.78;
    const pawVol = sim.stampPawPrint(pawLx, pawLz, 0, 1, 1.4, 0);
    expect(pawVol).toBeGreaterThan(0.0002);
    for (let k = 0; k < 160; k++) settled = sim.step(0.025);
    expect(settled.activeGrains).toBe(0);
    expect(settled.totalSandVolume).toBeCloseTo(volBeforePaw, 3);
    const craterH = sim.sampleHeightLocal(pawLx + 0.105, pawLz);
    const rimH = sim.sampleHeightLocal(pawLx + 0.105 + 0.17, pawLz);
    expect(craterH).toBeLessThan(BASE_SAND_DEPTH - 0.015);
    expect(rimH).toBeGreaterThan(BASE_SAND_DEPTH + 0.002);

    // 3. Repeated bulldozing scoop carves all the way down to bare cedar wood (h ≈ 0) while conserving total volume!
    for (let pass = 0; pass < 4; pass++) {
      sim.plowScoop(0.5, SAND_INNER_D * 0.75, 1.5, SAND_INNER_D * 0.75, 0.16);
      for (let k = 0; k < 10; k++) sim.step(0.02);
    }
    expect(sim.getMetrics().minOpenDepthMeters).toBeLessThan(0.005);

    // 4. Right-Click Hourglass Pour builds a tall, real 33° avalanching 3D conical sand mountain!
    sim.seedFromPreset('smooth', false);
    const pourX = SAND_INNER_W * 0.24;
    const pourZ = SAND_INNER_D * 0.76;
    const beforePeak = sim.sampleHeightLocal(pourX, pourZ);
    const beforeFlank = sim.sampleHeightLocal(pourX + 0.14, pourZ);
    for (let k = 0; k < 35; k++) {
      sim.pourSandStream(pourX, pourZ, 24);
      sim.step(0.025);
    }
    for (let k = 0; k < 220; k++) settled = sim.step(0.025);
    expect(settled.activeGrains).toBe(0);
    expect(settled.activeCells).toBe(0);
    expect(sim.sampleHeightLocal(pourX, pourZ)).toBeGreaterThan(beforePeak + 0.08);
    expect(sim.sampleHeightLocal(pourX + 0.14, pourZ)).toBeGreaterThan(beforeFlank + 0.015);

    // 5. Sweeping preset comb wave + radial stone ripple execute cleanly & settle!
    sim.triggerStoneRippleWave(1.2, 1.0, 0.95);
    sim.seedFromPreset('spiral', true);
    let peakSpray = 0;
    for (let k = 0; k < 200; k++) {
      const m = sim.step(0.025);
      peakSpray = Math.max(peakSpray, m.activeGrains);
    }
    expect(peakSpray).toBeGreaterThan(30);
    expect(sim.getMetrics().activeGrains).toBe(0);
  });

  it('catches the Zen rake softly at the sandbox edge for ~0.55s, allows edge sliding, and only auto-returns when persisting away', () => {
    const fixedNow = new Date('2026-12-22T10:30:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const p = engine.state.player;

    // Pick up the rake inside the Zen Garden near the open southern rim
    p.x = HOME_ZEN_GARDEN.centerX;
    p.z = HOME_ZEN_GARDEN.maxZ - 0.6;
    p.y = CLIFF_ELEVATION;
    expect(engine.toggleZenRakeMode()).toBe(true);
    expect(engine.isZenRaking()).toBe(true);

    // 1. Walk South right onto & past the cedar border so the trailing comb reaches the very edge!
    engine.setMoveInput(0, 1);
    for (let i = 0; i < 18; i++) engine.step(0.05, fixedNow);
    expect(p.z).toBeGreaterThan(HOME_ZEN_GARDEN.maxZ + 0.55);
    expect(engine.isZenRaking()).toBe(true);

    // 2. Hit the catch collar (maxZ + 0.90): pressing outward for 0.35s catches & holds Pip at the rim without dropping!
    p.z = HOME_ZEN_GARDEN.maxZ + 0.89;
    engine.setMoveInput(0, 1);
    for (let i = 0; i < 7; i++) engine.step(0.05, fixedNow);
    expect(p.z).toBeLessThanOrEqual(HOME_ZEN_GARDEN.maxZ + 0.91);
    expect(engine.isZenRaking()).toBe(true);
    expect(engine.getZenRakeCatchRatio()).toBeGreaterThan(0.45);

    // 3. Sliding parallel along the southern rim (walking West with slight outward tilt) glides smoothly & resets catch!
    const xBeforeSlide = p.x;
    engine.setMoveInput(-1, 0.15);
    for (let i = 0; i < 12; i++) engine.step(0.05, fixedNow);
    expect(p.x).toBeLessThan(xBeforeSlide - 0.6);
    expect(engine.isZenRaking()).toBe(true);
    expect(engine.getZenRakeCatchRatio()).toBe(0);

    // 4. Persistently pushing straight outward (West from the open west edge) for >0.55s cleanly auto-returns the rake!
    p.x = HOME_ZEN_GARDEN.minX - 0.89;
    p.z = HOME_ZEN_GARDEN.centerZ;
    engine.setMoveInput(-1, 0);
    for (let i = 0; i < 16; i++) engine.step(0.05, fixedNow);
    expect(engine.isZenRaking()).toBe(false);
    expect(p.x).toBeLessThan(HOME_ZEN_GARDEN.minX - 1.0); // Pip walked freely away onto the wide open lawn!
  });
});
