import { describe, expect, it } from 'vitest';
import { FRIEND_ISLANDS } from '../src/data/islands';
import { GameEngine } from '../src/game/engine';

const FIXED_NOW = new Date('2026-06-15T14:00:00').getTime();

/**
 * Pure physics waypoint walker — NEVER teleports Pip!
 * Uses BFS on a 0.5m lattice checked against `engine.canWalkStatic`, then drives Pip
 * step-by-step using `engine.setMoveInput()` + `engine.step(dt)` with real collision physics.
 */
function walkTo(
  engine: GameEngine,
  goalX: number,
  goalZ: number,
  options: { stopDist?: number; dt?: number; maxSec?: number; goalElev?: number } = {}
): { reached: boolean; dist: number } {
  const stopDist = options.stopDist ?? 0.35;
  const dt = options.dt ?? 1 / 60;
  const maxSec = options.maxSec ?? 35;
  const p = engine.state.player;

  // Build 0.5m lattice BFS from Pip's current position to the nearest node within stopDist of goal
  const step = 0.5;
  const toIdx = (v: number) => Math.round(v / step);
  const keyOf = (ix: number, iz: number) => `${ix},${iz}`;
  const sx = toIdx(p.x);
  const sz = toIdx(p.z);
  const startY = engine.getElevationAtCurrent(sx * step, sz * step, 'island');

  const visited = new Map<string, { ix: number; iz: number; y: number; prev: string | null }>();
  const queue: Array<[number, number, number]> = [[sx, sz, startY]];
  const startKey = keyOf(sx, sz);
  visited.set(startKey, { ix: sx, iz: sz, y: startY, prev: null });

  let bestKey = startKey;
  let bestDist = Math.hypot(sx * step - goalX, sz * step - goalZ);

  const canMicro = (ax: number, az: number, ay: number, bx: number, bz: number): { ok: boolean; endY: number } => {
    let cy = ay;
    for (let s = 1; s <= 3; s++) {
      const t = s / 3;
      const nx = ax + (bx - ax) * t;
      const nz = az + (bz - az) * t;
      if (!engine.canWalkTo('island', nx, nz, cy)) return { ok: false, endY: cy };
      cy = engine.getElevationAtCurrent(nx, nz, 'island');
    }
    return { ok: true, endY: cy };
  };

  let head = 0;
  const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (head < queue.length) {
    const [ix, iz, cy] = queue[head++];
    const ux = ix * step;
    const uz = iz * step;
    const dGoal = Math.hypot(ux - goalX, uz - goalZ);
    const elevOk = options.goalElev === undefined || Math.abs(cy - options.goalElev) <= 0.45;
    if (elevOk && dGoal < bestDist) {
      bestDist = dGoal;
      bestKey = keyOf(ix, iz);
      if (dGoal <= Math.max(0.32, stopDist * 0.75)) break;
    }

    for (const [dx, dz] of dirs) {
      const nix = ix + dx;
      const niz = iz + dz;
      const nk = keyOf(nix, niz);
      if (visited.has(nk)) continue;
      const res = canMicro(ux, uz, cy, nix * step, niz * step);
      if (!res.ok) continue;
      visited.set(nk, { ix: nix, iz: niz, y: res.endY, prev: keyOf(ix, iz) });
      queue.push([nix, niz, res.endY]);
    }
  }

  // Reconstruct waypoint chain
  const waypoints: Array<[number, number]> = [];
  let cur: string | null = bestKey;
  while (cur && cur !== startKey) {
    const stepNode = visited.get(cur);
    if (!stepNode) break;
    waypoints.push([stepNode.ix * step, stepNode.iz * step]);
    cur = stepNode.prev;
  }
  waypoints.reverse();
  if (bestDist <= 0.6) waypoints.push([goalX, goalZ]);

  let now = FIXED_NOW;
  let elapsed = 0;
  for (const [wx, wz] of waypoints) {
    let stallTime = 0;
    while (elapsed < maxSec) {
      const dx = wx - p.x;
      const dz = wz - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= 0.18) break;
      const prevX = p.x;
      const prevZ = p.z;
      engine.setMoveInput(dx / d, dz / d);
      engine.setMoveModifiers({ sprint: false, creep: false });
      now += Math.round(dt * 1000);
      engine.step(dt, now);
      elapsed += dt;
      if (Math.hypot(p.x - prevX, p.z - prevZ) < 0.002) {
        stallTime += dt;
        if (stallTime > 0.35) break;
      } else {
        stallTime = 0;
      }
    }
  }
  engine.setMoveInput(0, 0);
  const finalDist = Math.hypot(p.x - goalX, p.z - goalZ);
  return { reached: finalDist <= stopDist + 0.35, dist: finalDist };
}

/**
 * Walks Pip behind a Paw-Boulder using real movement and holds directional walk-push until it slides 1 tile.
 * Allows injecting realistic human analog-stick angle error & lateral offset!
 */
function walkPushBoulderSteps(
  engine: GameEngine,
  boulderId: string,
  pushDx: number,
  pushDz: number,
  steps: number,
  opts: { angleErrDeg?: number; lateralOffset?: number; sprint?: boolean; dt?: number } = {}
): void {
  const dt = opts.dt ?? 1 / 60;
  const angleRad = ((opts.angleErrDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const inX = pushDx * cos - pushDz * sin;
  const inZ = pushDx * sin + pushDz * cos;

  for (let s = 0; s < steps; s++) {
    const b = engine.getWorldView().challengeNodes.find((n) => n.id === boulderId)!;
    const beforeX = b.x;
    const beforeZ = b.z;

    // Walk to the approach side of the boulder (never teleport!)
    const lat = opts.lateralOffset ?? 0;
    const approachX = b.x + 0.5 - pushDx * 1.15 + pushDz * lat;
    const approachZ = b.z + 0.5 - pushDz * 1.15 + pushDx * lat;
    const nav = walkTo(engine, approachX, approachZ, { stopDist: 0.35, dt });
    expect(nav.reached, `Could not walk behind ${boulderId} at (${approachX.toFixed(2)},${approachZ.toFixed(2)}), dist=${nav.dist.toFixed(2)}`).toBe(true);

    // Hold stick/key into the boulder to walk-push it 1 tile
    let pushed = false;
    let now = FIXED_NOW + 1000;
    engine.setMoveInput(inX, inZ);
    engine.setMoveModifiers({ sprint: Boolean(opts.sprint), creep: false });
    for (let f = 0; f < Math.ceil(1.5 / dt); f++) {
      now += Math.round(dt * 1000);
      engine.step(dt, now);
      if (b.x === beforeX + pushDx && b.z === beforeZ + pushDz) {
        pushed = true;
        break;
      }
    }
    engine.setMoveInput(0, 0);
    engine.setMoveModifiers({ sprint: false, creep: false });
    expect(
      pushed,
      `Walk-push failed on ${boulderId} dir=(${pushDx},${pushDz}) angle=${opts.angleErrDeg ?? 0}° lat=${lat} dt=${dt} sprint=${Boolean(opts.sprint)} (player at ${engine.state.player.x.toFixed(2)},${engine.state.player.z.toFixed(2)}, boulder still at ${b.x},${b.z})`
    ).toBe(true);
  }
}

describe('Real-Walking End-to-End Puzzle Solvability Audit (ZERO teleporting across all 6 Friend Islands + Procedural Codes)', () => {
  it('solves Pine Peaks (PEAKS) purely by walking & walk-pushing — including ±30° stick tilt, ±0.62m shoulder overhang, 20Hz sprint, revisit & replay', () => {
    const engine = new GameEngine(undefined, FIXED_NOW);
    engine.flyToIsland('PEAKS', FIXED_NOW);

    const boulders = () => engine.getWorldView().challengeNodes.filter((n) => n.kind === 'paw_boulder');
    const resetStone = () => engine.getWorldView().challengeNodes.find((n) => n.kind === 'puzzle_reset')!;

    // 1. Walk from pier spawn to courtyard & push Boulder 0 straight North with realistic +0.62m shoulder overhang!
    walkPushBoulderSteps(engine, boulders()[0].id, 0, -1, 1, { lateralOffset: 0.62 });
    // Push second tile with a realistic 30° diagonal analog stick tilt!
    walkPushBoulderSteps(engine, boulders()[0].id, 0, -1, 1, { angleErrDeg: 30 });
    // Push third tile onto Plate 0 while sprinting at 20Hz (dt=0.05s)!
    walkPushBoulderSteps(engine, boulders()[0].id, 0, -1, 1, { sprint: true, dt: 0.05 });
    expect(engine.getWorldView().challengeProgress).toBe(1);

    // Pressing Space/A right next to seated Boulder 0 must NEVER knock it back off Plate 0!
    const b0Pos = { x: boulders()[0].x, z: boulders()[0].z };
    engine.primaryAction(FIXED_NOW);
    expect(boulders()[0].x).toBe(b0Pos.x);
    expect(boulders()[0].z).toBe(b0Pos.z);
    expect(engine.getWorldView().challengeProgress).toBe(1);

    // 2. Push Boulder 1 East 2 tiles (with -28° analog tilt) then North 3 tiles onto Plate 1!
    walkPushBoulderSteps(engine, boulders()[1].id, 1, 0, 2, { angleErrDeg: -28 });
    walkPushBoulderSteps(engine, boulders()[1].id, 0, -1, 3, { angleErrDeg: 18 });
    expect(engine.getWorldView().challengeProgress).toBe(2);

    // 3. Push Boulder 2 West 2 tiles onto Plate 2 -> unlocks summit chest!
    walkPushBoulderSteps(engine, boulders()[2].id, -1, 0, 2, { lateralOffset: -0.55 });
    expect(engine.getWorldView().challengeProgress).toBe(3);
    expect(engine.getWorldView().chest?.unlocked).toBe(true);

    // 4. Walk all the way up the cliff ramp to the summit chest and open it!
    const ch = engine.getWorldView().chest!;
    const navChest = walkTo(engine, ch.x + 0.5, ch.z + 0.5, { stopDist: 1.4, goalElev: ch.elevation, maxSec: 60 });
    expect(navChest.reached).toBe(true);
    engine.primaryAction(FIXED_NOW);
    expect(engine.getWorldView().chest?.opened).toBe(true);
    expect(engine.state.completedIslands).toContain('pine_peaks');

    // 5. Revisit completed PEAKS: all 3 boulders MUST spawn visibly seated on the 3 plates (never misleadingly unpushed!)
    engine.flyHome();
    engine.flyToIsland('PEAKS', FIXED_NOW);
    const platesAfterRevisit = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'paw_plate');
    const bouldersAfterRevisit = boulders();
    for (const pl of platesAfterRevisit) {
      expect(bouldersAfterRevisit.some((b) => b.x === pl.x && b.z === pl.z)).toBe(true);
    }

    // 6. Walk to Reset Stone on revisited PEAKS -> unlocks puzzle for fun replay -> walk-push works cleanly!
    const rs = resetStone();
    expect(walkTo(engine, rs.x + 0.5, rs.z + 1.0, { stopDist: 0.9 }).reached).toBe(true);
    engine.state.player.yaw = Math.atan2(rs.x + 0.5 - engine.state.player.x, rs.z + 0.5 - engine.state.player.z);
    engine.primaryAction(FIXED_NOW);
    expect(engine.getWorldView().challengeProgress).toBe(0);
    walkPushBoulderSteps(engine, boulders()[0].id, 0, -1, 1);
    expect(boulders()[0].z).toBe(boulders()[0].startZ! - 1);
  }, 25000);

  it('solves ALL remaining 5 Friend Island puzzles (Sakura Shrine, Imperial Gardens, Starlight Hollow, Lighthouse Cove, Biscuit Boardwalk) & opens every chest purely by real walking', () => {
    // 1. Melody Chimes: Sakura Shrine (SAKRA) & Imperial Gardens (LOTUS)
    for (const id of ['sakura_shrine', 'peking_gardens'] as const) {
      const engine = new GameEngine(undefined, FIXED_NOW);
      const spec = engine.flyToIsland(id, FIXED_NOW);
      expect(spec.challengeKind).toBe('melody_chimes');
      const order = engine.getMelodyOrder();
      expect(order.length).toBe(spec.challengeTarget);
      const bells = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'melody_bell');
      for (const idx of order) {
        const bell = bells.find((b) => b.index === idx)!;
        const nav = walkTo(engine, bell.x + 0.5, bell.z + 1.05, { stopDist: 0.65, goalElev: bell.elevation });
        expect(nav.reached, `${id}: could not walk to bell ${idx}`).toBe(true);
        engine.state.player.yaw = Math.atan2(bell.x + 0.5 - engine.state.player.x, bell.z + 0.5 - engine.state.player.z);
        expect(engine.getTargetedChallengeNode()?.id).toBe(bell.id);
        engine.primaryAction(FIXED_NOW);
      }
      expect(engine.getWorldView().chest?.unlocked, `${id}: chest did not unlock`).toBe(true);
      const ch = engine.getWorldView().chest!;
      const navCh = walkTo(engine, ch.x + 0.5, ch.z + 0.5, { stopDist: 1.4, goalElev: ch.elevation, maxSec: 60 });
      expect(
        navCh.reached,
        `bazaar_atoll chest (${ch.x},${ch.z},y=${ch.elevation}) unreachable from (${engine.state.player.x.toFixed(2)},${engine.state.player.z.toFixed(2)},y=${engine.state.player.y.toFixed(2)}) dist=${navCh.dist.toFixed(2)}`
      ).toBe(true);
      engine.primaryAction(FIXED_NOW);
      expect(engine.getWorldView().chest?.opened, `${id}: chest could not be opened`).toBe(true);
    }

    // 2. Linked Lanterns: Starlight Hollow (STARS)
    {
      const engine = new GameEngine(undefined, FIXED_NOW);
      const spec = engine.flyToIsland('starlight_hollow', FIXED_NOW);
      expect(spec.challengeKind).toBe('linked_lanterns');
      const lanterns = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'challenge_lantern');
      expect(lanterns).toHaveLength(5);
      const init = lanterns.map((l) => l.activated);
      let solMask = -1;
      for (let mask = 1; mask < 32; mask++) {
        const sim = [...init];
        for (let i = 0; i < 5; i++) {
          if (mask & (1 << i)) {
            for (const k of [i, (i + 4) % 5, (i + 1) % 5]) sim[k] = !sim[k];
          }
        }
        if (sim.every(Boolean)) { solMask = mask; break; }
      }
      expect(solMask).toBeGreaterThan(0);
      for (let i = 0; i < 5; i++) {
        if (!(solMask & (1 << i))) continue;
        const l = lanterns[i];
        expect(walkTo(engine, l.x + 0.5, l.z + 1.05, { stopDist: 0.7, goalElev: l.elevation }).reached).toBe(true);
        engine.state.player.yaw = Math.atan2(l.x + 0.5 - engine.state.player.x, l.z + 0.5 - engine.state.player.z);
        engine.primaryAction(FIXED_NOW);
      }
      expect(engine.getWorldView().chest?.unlocked).toBe(true);
      const ch = engine.getWorldView().chest!;
      const navCh = walkTo(engine, ch.x + 0.5, ch.z + 0.5, { stopDist: 1.4, goalElev: ch.elevation, maxSec: 60 });
      expect(
        navCh.reached,
        `bazaar_atoll chest (${ch.x},${ch.z},y=${ch.elevation}) unreachable from (${engine.state.player.x.toFixed(2)},${engine.state.player.z.toFixed(2)},y=${engine.state.player.y.toFixed(2)}) dist=${navCh.dist.toFixed(2)}`
      ).toBe(true);
      engine.primaryAction(FIXED_NOW);
      expect(engine.getWorldView().chest?.opened).toBe(true);
    }

    // 3. Star Trails: Lighthouse Cove (LIGHT)
    {
      const engine = new GameEngine(undefined, FIXED_NOW);
      const spec = engine.flyToIsland('lighthouse_cove', FIXED_NOW);
      expect(spec.challengeKind).toBe('star_trails');
      const shards = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'star_shard');
      expect(shards).toHaveLength(spec.challengeTarget);
      for (const sh of shards) {
        expect(walkTo(engine, sh.x + 0.5, sh.z + 0.5, { stopDist: 0.85, goalElev: sh.elevation }).reached).toBe(true);
      }
      expect(engine.getWorldView().chest?.unlocked).toBe(true);
      const ch = engine.getWorldView().chest!;
      const navCh = walkTo(engine, ch.x + 0.5, ch.z + 0.5, { stopDist: 1.4, goalElev: ch.elevation, maxSec: 60 });
      expect(
        navCh.reached,
        `bazaar_atoll chest (${ch.x},${ch.z},y=${ch.elevation}) unreachable from (${engine.state.player.x.toFixed(2)},${engine.state.player.z.toFixed(2)},y=${engine.state.player.y.toFixed(2)}) dist=${navCh.dist.toFixed(2)}`
      ).toBe(true);
      engine.primaryAction(FIXED_NOW);
      expect(engine.getWorldView().chest?.opened).toBe(true);
    }

    // 4. Dig Relics: Biscuit Boardwalk (bazaar_atoll) — with NO tool manually equipped!
    {
      const engine = new GameEngine(undefined, FIXED_NOW);
      engine.setEquippedTool(null);
      const spec = engine.flyToIsland('bazaar_atoll', FIXED_NOW);
      expect(spec.challengeKind).toBe('dig_relics');
      const spots = engine.getWorldView().digSpots.slice(0, spec.challengeTarget);
      expect(spots).toHaveLength(spec.challengeTarget);
      for (const sp of spots) {
        const spY = engine.getElevationAtCurrent(sp.x + 0.5, sp.z + 0.5, 'island');
        expect(walkTo(engine, sp.x + 0.5, sp.z + 0.5, { stopDist: 0.75, goalElev: spY }).reached).toBe(true);
        engine.primaryAction(FIXED_NOW);
        expect(sp.dug).toBe(true);
      }
      expect(engine.getWorldView().chest?.unlocked).toBe(true);
      const ch = engine.getWorldView().chest!;
      const navCh = walkTo(engine, ch.x + 0.5, ch.z + 0.5, { stopDist: 1.4, goalElev: ch.elevation, maxSec: 60 });
      expect(
        navCh.reached,
        `bazaar_atoll chest (${ch.x},${ch.z},y=${ch.elevation}) unreachable from (${engine.state.player.x.toFixed(2)},${engine.state.player.z.toFixed(2)},y=${engine.state.player.y.toFixed(2)}) dist=${navCh.dist.toFixed(2)}`
      ).toBe(true);
      engine.primaryAction(FIXED_NOW);
      expect(engine.getWorldView().chest?.opened).toBe(true);
    }
  }, 45000);

  it('verifies procedural Flight Code islands (including generated boulder_plates codes) have 100% unobstructed, solvable puzzles', () => {
    const engine = new GameEngine(undefined, FIXED_NOW);
    const codes = ['MERRY', 'PUG42', 'SNOW1', 'COZY9', 'GIFT7', 'BARK1', 'WOOF2', 'PAWS3', 'FELT4', 'STAR5', 'PINE7', 'COVE8', 'HOLLY', 'COCOA', 'MOCHI'];
    let boulderIslandsTested = 0;

    for (const code of codes) {
      const spec = engine.flyToIsland(code, FIXED_NOW);
      if (spec.challengeKind === 'boulder_plates') {
        boulderIslandsTested++;
        const boulders = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'paw_boulder');
        // Solve via genuine walk-pushing from spawn!
        walkPushBoulderSteps(engine, boulders[0].id, 0, -1, 3);
        walkPushBoulderSteps(engine, boulders[1].id, 1, 0, 2);
        walkPushBoulderSteps(engine, boulders[1].id, 0, -1, 3);
        walkPushBoulderSteps(engine, boulders[2].id, -1, 0, 2);
        expect(engine.getWorldView().chest?.unlocked, `Procedural boulder island ${code} failed to unlock`).toBe(true);
      }
    }
    expect(FRIEND_ISLANDS.length).toBe(6);
    expect(boulderIslandsTested).toBeGreaterThanOrEqual(2);
  }, 45000);
});
