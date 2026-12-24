import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import {
  CHARACTER_ELEV_BAND,
  MIN_CHARACTER_SEPARATION,
  planNpcRoute
} from '../src/game/npcRouting';

function minCharPairDist(engine: GameEngine): { minDist: number; pair: string } {
  const p = engine.state.player;
  const view = engine.getWorldView();
  const actors = [
    { id: 'player', x: p.x, y: p.y, z: p.z },
    ...view.villagers.map((v) => ({ id: v.id, x: v.x, y: v.y, z: v.z }))
  ];
  let minDist = Infinity;
  let pair = '';
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i], b = actors[j];
      if (Math.abs(a.y - b.y) > CHARACTER_ELEV_BAND) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < minDist) {
        minDist = d;
        pair = `${a.id}<->${b.id}`;
      }
    }
  }
  return { minDist, pair };
}

describe('Character-to-character solid collision and obstacle-aware NPC routing', () => {
  const fixedNow = new Date('2026-06-15T14:00:00').getTime();

  it('blocks the player from passing through stationary or wandering NPCs while allowing smooth off-center sliding', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const barnaby = engine.state.villagers.find((v) => v.id === 'shopkeeper_barnaby')!;

    // 1. Walk dead-center straight east into stationary Barnaby
    engine.state.player.x = barnaby.x - 1.5;
    engine.state.player.z = barnaby.z;
    engine.state.player.y = barnaby.y;

    engine.setMoveInput(1, 0);
    for (let i = 0; i < 60; i++) {
      engine.step(0.05, fixedNow + i * 50);
      const dist = Math.hypot(engine.state.player.x - barnaby.x, engine.state.player.z - barnaby.z);
      expect(dist, `Tick ${i}: Pip clipped into Barnaby (dist=${dist.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    }
    // Pip stayed strictly west of Barnaby (never passed through!)
    expect(engine.state.player.x).toBeLessThan(barnaby.x);

    // 2. Walk slightly off-center (south of Barnaby's center) -> smoothly slides past without ever clipping!
    engine.state.player.x = barnaby.x - 1.4;
    engine.state.player.z = barnaby.z + 0.32;
    engine.setMoveInput(1, 0);
    let minSlideDist = Infinity;
    for (let i = 0; i < 60; i++) {
      engine.step(0.05, fixedNow + 3000 + i * 50);
      const d = Math.hypot(engine.state.player.x - barnaby.x, engine.state.player.z - barnaby.z);
      minSlideDist = Math.min(minSlideDist, d);
    }
    expect(minSlideDist).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    expect(engine.state.player.x).toBeGreaterThan(barnaby.x + 0.4);
  });

  it('plots A* detour routes around the player and other NPCs rather than walking straight into them', () => {
    const route = planNpcRoute({
      startX: 11.5,
      startZ: 16.5,
      goalX: 15.5,
      goalZ: 16.5,
      elevation: 0,
      gridW: 32,
      gridD: 32,
      canStandStatic: (wx, wz) => wx >= 10 && wx <= 17 && wz >= 14 && wz <= 19,
      obstacles: [{ id: 'player', x: 13.5, y: 0, z: 16.5, isPlayer: true }],
      excludeId: 'villager_fifi'
    });

    expect(route).not.toBeNull();
    expect(route!.length).toBeGreaterThanOrEqual(2); // Curves around player with intermediate detour waypoint(s)!
    // Route curves off the z=16.5 line around Pip and lands cleanly at (15.5, 16.5)
    expect(route!.some((wp) => Math.abs(wp.z - 16.5) >= 0.8)).toBe(true);
    expect(Math.hypot(route![route!.length - 1].x - 15.5, route![route!.length - 1].z - 16.5)).toBeLessThan(0.1);
  });

  it('dynamically re-routes a walking NPC when the player steps directly into its path', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const fifi = engine.state.villagers.find((v) => v.id === 'villager_fifi')!;
    const winston = engine.state.villagers.find((v) => v.id === 'villager_winston')!;
    // Move Winston far out of the test corridor
    winston.x = 11.5; winston.z = 22.5; winston.pauseTimer = 99;

    // Place Fifi walking east across the open central plaza, with Pip initially out of the way
    fifi.x = 11.5; fifi.z = 16.5; fifi.y = 0.02;
    fifi.targetX = 15.5; fifi.targetZ = 16.5; fifi.pauseTimer = 0;
    engine.state.player.x = 11.5; engine.state.player.z = 19.5; engine.state.player.y = 0;
    engine.setMoveInput(0, 0);

    // Let Fifi start walking cleanly east
    for (let i = 0; i < 6; i++) engine.step(0.05, fixedNow + i * 50);
    expect(fifi.x).toBeGreaterThan(11.7);

    // Suddenly place Pip directly ahead in Fifi's path!
    engine.state.player.x = 13.5;
    engine.state.player.z = 16.5;
    engine.state.player.y = 0.02;

    let minDist = Infinity;
    let curvedAround = false;
    for (let i = 0; i < 90; i++) {
      engine.step(0.05, fixedNow + 400 + i * 50);
      const d = Math.hypot(fifi.x - engine.state.player.x, fifi.z - engine.state.player.z);
      minDist = Math.min(minDist, d);
      if (Math.abs(fifi.z - 16.5) > 0.55) curvedAround = true;
    }

    expect(minDist, `Fifi bumped/clipped into Pip (minDist=${minDist.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    expect(curvedAround, 'Fifi should dynamically steer/re-route off z=16.5 to pass cleanly around Pip').toBe(true);
  });

  it('handles two oncoming NPCs head-on without clipping or deadlocking', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const fifi = engine.state.villagers.find((v) => v.id === 'villager_fifi')!;
    const winston = engine.state.villagers.find((v) => v.id === 'villager_winston')!;

    // Keep player out of the plaza corridor
    engine.state.player.x = 9.5; engine.state.player.z = 21.5;
    engine.setMoveInput(0, 0);

    // Put Fifi & Winston directly head-on on the open plaza (z=16.5)
    fifi.x = 11.5; fifi.z = 16.5; fifi.y = 0.02;
    fifi.targetX = 15.5; fifi.targetZ = 16.5; fifi.pauseTimer = 0;
    winston.x = 15.5; winston.z = 16.5; winston.y = 0.02;
    winston.targetX = 11.5; winston.targetZ = 16.5; winston.pauseTimer = 0;

    let minPair = Infinity;
    for (let i = 0; i < 120; i++) {
      engine.step(0.05, fixedNow + i * 50);
      const d = Math.hypot(fifi.x - winston.x, fifi.z - winston.z);
      minPair = Math.min(minPair, d);
    }

    expect(minPair, `Oncoming NPCs clipped (minDist=${minPair.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    // Both made real progress past the center (no permanent head-on deadlock)
    expect(fifi.x).toBeGreaterThan(13.2);
    expect(winston.x).toBeLessThan(13.8);
  });

  it('maintains zero character overlap during long free-wandering simulations and building exits', () => {
    const engine = new GameEngine(undefined, fixedNow);

    // 1. Entering & exiting Smush Mart and Museum never overlaps Barnaby or Prof. Rufus!
    for (const kind of ['shop', 'museum', 'player_home'] as const) {
      expect(engine.enterBuilding(kind)).toBe(true);
      engine.exitBuilding();
      const { minDist, pair } = minCharPairDist(engine);
      expect(minDist, `Exit ${kind} overlapped ${pair} (dist=${minDist.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.01);
    }

    // 2. 400-tick (20s) Home Island free-wander simulation with zero overlaps!
    for (let i = 0; i < 400; i++) {
      engine.step(0.05, fixedNow + i * 50);
      const { minDist, pair } = minCharPairDist(engine);
      expect(minDist, `Home tick ${i}: overlap on ${pair} (dist=${minDist.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    }

    // 3. 200-tick (10s) Exploration Island (Sakura Shrine) free-wander simulation with zero overlaps!
    engine.flyToIsland('sakura_shrine', fixedNow + 25000);
    for (let i = 0; i < 200; i++) {
      engine.step(0.05, fixedNow + 25000 + i * 50);
      const { minDist, pair } = minCharPairDist(engine);
      expect(minDist, `Sakura tick ${i}: overlap on ${pair} (dist=${minDist.toFixed(3)})`).toBeGreaterThanOrEqual(MIN_CHARACTER_SEPARATION - 0.015);
    }
  });
});
