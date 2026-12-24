import { describe, expect, it } from 'vitest';
import { FRIEND_ISLANDS } from '../src/data/islands';
import { GameEngine, INTERIOR_STATIONS } from '../src/game/engine';
import { HOME_PIER, ISLAND_BUILDINGS, getExitTilesForScene, type SceneId } from '../src/game/worldMap';

interface NavAuditResult {
  reachable: Map<string, { x: number; z: number; y: number }>;
  trapped: Array<{ x: number; z: number; y: number }>;
  edgeCount: number;
}

/**
 * High-resolution (0.5m lattice, 3x 0.167m physics micro-steps per edge) directed navigation graph auditor.
 * Uses the EXACT runtime `engine.canWalkTo` + `engine.getElevationAtCurrent` physics!
 * Computes:
 *  1) Forward reachable set from (startX, startZ)
 *  2) Reverse reachable set back to (startX, startZ) -> ANY difference is a real ONE-WAY TRAP!
 */
function auditNavigationGraph(engine: GameEngine, scene: SceneId, startX: number, startZ: number, stepSize = 0.5): NavAuditResult {
  const keyOf = (ix: number, iz: number) => `${ix},${iz}`;
  const sx = Math.round(startX / stepSize);
  const sz = Math.round(startZ / stepSize);
  const startKey = keyOf(sx, sz);

  const startWorldX = sx * stepSize;
  const startWorldZ = sz * stepSize;
  const startY = engine.getElevationAtCurrent(startWorldX, startWorldZ, scene);

  const reachable = new Map<string, { x: number; z: number; y: number }>();
  const reverseAdj = new Map<string, string[]>();
  const queue: Array<[number, number, number]> = [[sx, sz, startY]];
  reachable.set(startKey, { x: startWorldX, z: startWorldZ, y: startY });

  const canStepMicro = (ax: number, az: number, ay: number, bx: number, bz: number): { ok: boolean; endY: number } => {
    const subs = 3;
    let cx = ax, cz = az, cy = ay;
    for (let s = 1; s <= subs; s++) {
      const t = s / subs;
      const nx = ax + (bx - ax) * t;
      const nz = az + (bz - az) * t;
      if (!engine.canWalkTo(scene, nx, nz, cy)) return { ok: false, endY: cy };
      cx = nx;
      cz = nz;
      cy = engine.getElevationAtCurrent(cx, cz, scene);
    }
    return { ok: true, endY: cy };
  };

  let edgeCount = 0;
  const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let head = 0;

  while (head < queue.length) {
    const [ix, iz, cy] = queue[head++];
    const uKey = keyOf(ix, iz);
    const ux = ix * stepSize, uz = iz * stepSize;

    for (const [dx, dz] of dirs) {
      const nix = ix + dx, niz = iz + dz;
      const vx = nix * stepSize, vz = niz * stepSize;
      const res = canStepMicro(ux, uz, cy, vx, vz);
      if (!res.ok) continue;
      edgeCount++;
      const vKey = keyOf(nix, niz);
      let rev = reverseAdj.get(vKey);
      if (!rev) { rev = []; reverseAdj.set(vKey, rev); }
      rev.push(uKey);

      if (!reachable.has(vKey)) {
        reachable.set(vKey, { x: vx, z: vz, y: res.endY });
        queue.push([nix, niz, res.endY]);
      }
    }
  }

  // Reverse BFS from startKey along reversed directed edges: every reachable node MUST be able to return to start!
  const canReturn = new Set<string>([startKey]);
  const rQueue: string[] = [startKey];
  let rHead = 0;
  while (rHead < rQueue.length) {
    const cur = rQueue[rHead++];
    const preds = reverseAdj.get(cur);
    if (!preds) continue;
    for (const p of preds) {
      if (!canReturn.has(p)) {
        canReturn.add(p);
        rQueue.push(p);
      }
    }
  }

  const trapped: Array<{ x: number; z: number; y: number }> = [];
  for (const [k, pos] of reachable) {
    if (!canReturn.has(k)) trapped.push(pos);
  }
  return { reachable, trapped, edgeCount };
}

function nearestReachableDist(reachable: Map<string, { x: number; z: number; y: number }>, tx: number, tz: number, reqElev?: number): number {
  let best = Infinity;
  for (const p of reachable.values()) {
    if (reqElev !== undefined && Math.abs(p.y - reqElev) > 0.55) continue;
    const d = Math.hypot(p.x - tx, p.z - tz);
    if (d < best) best = d;
  }
  return best;
}

describe('Exhaustive navigation, reachability, and zero-stuck-trap audit across EVERY island & interior', () => {
  it('audits Home Island: every area, beach, bridge, mesa plateau, building door, dig spot & villager is reachable with ZERO one-way traps', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());
    const nav = auditNavigationGraph(engine, 'island', engine.state.player.x, engine.state.player.z, 0.5);

    expect(nav.reachable.size).toBeGreaterThan(800);
    expect(nav.trapped, `Home Island one-way traps found: ${JSON.stringify(nav.trapped.slice(0, 10))}`).toEqual([]);

    // Key areas across all quadrants of Home Island
    const checkpoints: Array<[string, number, number, number, number?]> = [
      ['Seaplane Pier', HOME_PIER.dockX, HOME_PIER.dockZ, 1.0],
      ['West Beach', 4.5, 18.5, 1.0],
      ['South Beach Campfire', 12.5, 26.5, 1.2],
      ['East Side (Smush Mart)', 23.5, 16.5, 1.0],
      ['East Side (Museum)', 23.5, 23.5, 1.0],
      ['North Bridge West', 15.5, 15.5, 0.9],
      ['North Bridge East', 20.0, 15.5, 0.9],
      ['South Bridge West', 15.5, 23.5, 0.9],
      ['South Bridge East', 20.0, 23.5, 0.9],
      ['Mesa West Plateau', 8.5, 7.0, 1.0, 1.4],
      ['Mesa Center Top', 14.5, 7.5, 1.0, 1.4],
      ['Mesa East Near Pond', 20.5, 7.0, 1.2, 1.4],
      ['Zen Sanctuary West Lawn', 27.5, 10.0, 1.0, 1.4],
      ['Zen Garden Center', 33.0, 10.0, 1.0, 1.4],
      ['Zen Sanctuary East Lawn', 38.5, 10.0, 1.0, 1.4],
      ['Zen Sanctuary North Lawn', 33.0, 5.5, 1.0, 1.4],
      ['Zen Sanctuary South Ramp Base', 33.0, 19.0, 1.0, 0.0],
      ['Southeast Meadow', 36.0, 23.0, 1.2, 0.0]
    ];
    for (const [label, x, z, maxD, elev] of checkpoints) {
      const d = nearestReachableDist(nav.reachable, x, z, elev);
      expect(d, `Home Island unreachable area: ${label} (${x},${z}) nearest=${d.toFixed(2)}m`).toBeLessThanOrEqual(maxD);
    }

    for (const b of ISLAND_BUILDINGS) {
      const d = nearestReachableDist(nav.reachable, b.doorTile.x + 0.5, b.doorTile.z + 0.5);
      expect(d, `Home building door ${b.id} unreachable (nearest=${d.toFixed(2)}m)`).toBeLessThanOrEqual(1.2);
    }
    for (const sp of engine.state.digSpots) {
      const d = nearestReachableDist(nav.reachable, sp.x + 0.5, sp.z + 0.5);
      expect(d, `Home dig spot (${sp.x},${sp.z}) unreachable (nearest=${d.toFixed(2)}m)`).toBeLessThanOrEqual(1.25);
    }
    for (const v of engine.state.villagers) {
      const d = nearestReachableDist(nav.reachable, v.x, v.z);
      expect(d, `Home villager ${v.id} unreachable (nearest=${d.toFixed(2)}m)`).toBeLessThanOrEqual(1.8);
    }
  });

  it('audits ALL 4 enterable interiors (Tent, House, Smush Mart, Smush Museum): every station & exit mat reachable with ZERO traps', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());

    // 1. Starter Tent
    expect(engine.enterBuilding('player_home')).toBe(true);
    expect(engine.state.player.scene).toBe('tent');
    const tentNav = auditNavigationGraph(engine, 'tent', engine.state.player.x, engine.state.player.z, 0.25);
    expect(tentNav.trapped, `Tent traps: ${JSON.stringify(tentNav.trapped.slice(0, 5))}`).toEqual([]);
    for (const [name, st] of Object.entries(INTERIOR_STATIONS.tent)) {
      expect(nearestReachableDist(tentNav.reachable, st.x, st.z), `Tent station ${name}`).toBeLessThanOrEqual(1.2);
    }
    expect(getExitTilesForScene('tent').some((t) => nearestReachableDist(tentNav.reachable, t.x + 0.5, t.z + 0.5) <= 0.75)).toBe(true);
    engine.exitBuilding();

    // 2. Upgraded Cozy House
    engine.devGrantBells(3000);
    engine.payLoan(3000);
    expect(engine.enterBuilding('player_home')).toBe(true);
    expect(engine.state.player.scene).toBe('house');
    const houseNav = auditNavigationGraph(engine, 'house', engine.state.player.x, engine.state.player.z, 0.25);
    expect(houseNav.trapped, `House traps: ${JSON.stringify(houseNav.trapped.slice(0, 5))}`).toEqual([]);
    for (const [name, st] of Object.entries(INTERIOR_STATIONS.house)) {
      expect(nearestReachableDist(houseNav.reachable, st.x, st.z), `House station ${name}`).toBeLessThanOrEqual(1.2);
    }
    engine.exitBuilding();

    // 3. Smush Mart
    expect(engine.enterBuilding('shop')).toBe(true);
    const shopNav = auditNavigationGraph(engine, 'shop', engine.state.player.x, engine.state.player.z, 0.25);
    expect(shopNav.trapped, `Shop traps: ${JSON.stringify(shopNav.trapped.slice(0, 5))}`).toEqual([]);
    expect(nearestReachableDist(shopNav.reachable, INTERIOR_STATIONS.shop.counter.x, INTERIOR_STATIONS.shop.counter.z)).toBeLessThanOrEqual(1.2);
    expect(nearestReachableDist(shopNav.reachable, INTERIOR_STATIONS.shop.hotBoard.x, INTERIOR_STATIONS.shop.hotBoard.z)).toBeLessThanOrEqual(1.2);
    expect(nearestReachableDist(shopNav.reachable, INTERIOR_STATIONS.shop.gacha.x, INTERIOR_STATIONS.shop.gacha.z)).toBeLessThanOrEqual(1.3);
    for (let i = 0; i < INTERIOR_STATIONS.shop.displays.length; i++) {
      const d = INTERIOR_STATIONS.shop.displays[i];
      expect(nearestReachableDist(shopNav.reachable, d.x, d.z), `Shop pedestal ${i}`).toBeLessThanOrEqual(1.0);
    }
    engine.exitBuilding();

    // 4. Living Smush Museum
    expect(engine.enterBuilding('museum')).toBe(true);
    const musNav = auditNavigationGraph(engine, 'museum', engine.state.player.x, engine.state.player.z, 0.25);
    expect(musNav.trapped, `Museum traps: ${JSON.stringify(musNav.trapped.slice(0, 5))}`).toEqual([]);
    expect(nearestReachableDist(musNav.reachable, INTERIOR_STATIONS.museum.desk.x, INTERIOR_STATIONS.museum.desk.z)).toBeLessThanOrEqual(1.3);
    expect(nearestReachableDist(musNav.reachable, INTERIOR_STATIONS.museum.aquarium.x, INTERIOR_STATIONS.museum.aquarium.z)).toBeLessThanOrEqual(1.5);
    expect(nearestReachableDist(musNav.reachable, INTERIOR_STATIONS.museum.terrarium.x, INTERIOR_STATIONS.museum.terrarium.z)).toBeLessThanOrEqual(1.5);
    for (let i = 0; i < INTERIOR_STATIONS.museum.fossils.length; i++) {
      const f = INTERIOR_STATIONS.museum.fossils[i];
      expect(nearestReachableDist(musNav.reachable, f.x, f.z), `Museum fossil plinth ${i}`).toBeLessThanOrEqual(1.0);
    }
    engine.exitBuilding();
  });

  it('audits ALL 6 Curated Friend Islands + 20 Mystery Islands: every ramp, mesa, bridge, chest, puzzle node, dig spot & NPC reachable with ZERO one-way traps', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());
    const islandIds = [
      ...FRIEND_ISLANDS.map((i) => i.id),
      'MERRY', 'PUG42', 'SNOW1', 'COZY9', 'GIFT7', 'BARK1', 'WOOF2', 'PAWS3', 'FELT4', 'STAR5',
      'BELL6', 'PINE7', 'COVE8', 'MIST9', 'HOLLY', 'COCOA', 'MOCHI', 'SUNNY', 'MAPLE', 'PEARL'
    ];
    const failures: string[] = [];

    for (const id of islandIds) {
      engine.flyToIsland(id);
      const w = engine.getWorldView();
      const nav = auditNavigationGraph(engine, 'island', engine.state.player.x, engine.state.player.z, 0.5);

      if (nav.trapped.length > 0) {
        const sample = nav.trapped.slice(0, 4).map((p) => `(${p.x.toFixed(1)},${p.z.toFixed(1)},y=${p.y.toFixed(2)})`).join(' ');
        failures.push(`${id}: ${nav.trapped.length} ONE-WAY TRAP nodes! e.g. ${sample}`);
      }

      // Check EVERY ramp top & bottom landing is reachable (proving ALL raised mesas are climbable & descendable!)
      for (const r of w.ramps) {
        const dBot = nearestReachableDist(nav.reachable, r.x + 1, r.z + 2.5, 0);
        const dTop = nearestReachableDist(nav.reachable, r.x + 1, r.z - 1.0, 1.4);
        if (dBot > 1.2) failures.push(`${id}: ramp (${r.x},${r.z}) bottom unreachable (${dBot.toFixed(2)}m)`);
        if (dTop > 1.2) failures.push(`${id}: ramp (${r.x},${r.z}) top/mesa unreachable (${dTop.toFixed(2)}m)`);
      }

      // Check BOTH sides of EVERY bridge are reachable!
      for (const br of w.bridges) {
        const dW = nearestReachableDist(nav.reachable, br.x - 2.5, br.z);
        const dE = nearestReachableDist(nav.reachable, br.x + 2.5, br.z);
        if (dW > 1.5) failures.push(`${id}: bridge (${br.x},${br.z}) west approach unreachable (${dW.toFixed(2)}m)`);
        if (dE > 1.5) failures.push(`${id}: bridge (${br.x},${br.z}) east approach unreachable (${dE.toFixed(2)}m)`);
      }

      // Check treasure chest & landmark summit plaza are flush at elevation and directly walkable!
      if (w.landmark) {
        const lmH = w.terrainField.sampleHeight(w.landmark.x + 0.5, w.landmark.z + 0.5);
        if (Math.abs(lmH - w.landmark.elevation) > 0.16) {
          failures.push(`${id}: landmark plaza sunken/misaligned (sampleH=${lmH.toFixed(2)} vs elev=${w.landmark.elevation.toFixed(2)})`);
        }
      }
      if (w.chest) {
        const chH = w.terrainField.sampleHeight(w.chest.x + 0.5, w.chest.z + 0.5);
        if (Math.abs(chH - w.chest.elevation) > 0.16) {
          failures.push(`${id}: chest sunken/misaligned (sampleH=${chH.toFixed(2)} vs elev=${w.chest.elevation.toFixed(2)})`);
        }
        const dChest = nearestReachableDist(nav.reachable, w.chest.x + 0.5, w.chest.z + 0.5, w.chest.elevation);
        if (dChest > 0.85) failures.push(`${id}: chest (${w.chest.x},${w.chest.z}) unreachable (${dChest.toFixed(2)}m)`);
      }

      // Check EVERY puzzle node reachable!
      for (const n of w.challengeNodes) {
        const dNode = nearestReachableDist(nav.reachable, n.x + 0.5, n.z + 0.5, n.elevation);
        const maxD = n.kind === 'paw_boulder' ? 1.45 : 1.65;
        if (dNode > maxD) failures.push(`${id}: node ${n.kind} (${n.x},${n.z}) unreachable (${dNode.toFixed(2)}m)`);
      }

      // Check EVERY dig spot within shovel reach!
      for (const sp of w.digSpots) {
        const dDig = nearestReachableDist(nav.reachable, sp.x + 0.5, sp.z + 0.5);
        if (dDig > 1.35) failures.push(`${id}: digSpot (${sp.x},${sp.z}) unreachable (${dDig.toFixed(2)}m)`);
      }

      // Check EVERY NPC within talk reach!
      for (const v of w.villagers) {
        const dNpc = nearestReachableDist(nav.reachable, v.x, v.z);
        if (dNpc > 2.0) failures.push(`${id}: NPC ${v.id} (${v.x.toFixed(1)},${v.z.toFixed(1)}) unreachable (${dNpc.toFixed(2)}m)`);
      }
    }

    expect(failures, `Navigation/Trap failures found:\n${failures.join('\n')}`).toEqual([]);
  }, 60000);

  it('prevents self-trapping when placing furniture on Pip and keeps Pine Peaks 100% trap-free after pushing boulders', () => {
    const engine = new GameEngine(undefined, new Date('2026-06-15T14:00:00').getTime());
    // Cannot place non-walkable furniture directly on Pip's own standing tile!
    const pxTile = Math.floor(engine.state.player.x);
    const pzTile = Math.floor(engine.state.player.z);
    const selfTrap = engine.placeFurniture('pug_plushie', pxTile, pzTile, 0);
    expect(selfTrap.ok).toBe(false);

    // Push all 3 boulders on Pine Peaks and verify zero one-way traps remain AND Pip can walk right back to dock!
    engine.flyToIsland('pine_peaks');
    const boulders = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'paw_boulder');
    engine.tryPushBoulder(boulders[0], 0, -1);
    engine.tryPushBoulder(boulders[1], 1, 0);
    engine.tryPushBoulder(boulders[2], -1, 0);
    const navAfterPush = auditNavigationGraph(engine, 'island', engine.state.player.x, engine.state.player.z, 0.5);
    expect(navAfterPush.trapped).toEqual([]);
    const resetBell = engine.getWorldView().challengeNodes.find((n) => n.kind === 'puzzle_reset')!;
    expect(nearestReachableDist(navAfterPush.reachable, resetBell.x + 0.5, resetBell.z + 0.5)).toBeLessThanOrEqual(1.4);
  });
});
