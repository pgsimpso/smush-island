import fs from 'node:fs';
import path from 'node:path';
import { createSeededRng } from '../src/game/clock';
import { TOOL_TIER_SPECS } from '../src/game/crafting';
import { GameEngine } from '../src/game/engine';
import { MIN_CHARACTER_SEPARATION } from '../src/game/npcRouting';
import { isTileBlockedByFurniture } from '../src/game/placement';
import { applyHomeTerrainEdit, type TerraformToolMode } from '../src/game/terraforming';
import {
  getTile,
  HOME_PIER,
  HOME_STATION_COORDS,
  ISLAND_BUILDINGS,
  type TileGrid
} from '../src/game/worldMap';

interface FuzzFinding {
  scenario: string;
  severity: 'defect' | 'warning';
  detail: string;
  reproCmd: string;
}

interface ScenarioSummary {
  name: string;
  trials: number;
  defects: number;
  warnings: number;
  notes: string;
}

function parseArgs() {
  let seed = 9001;
  let iterations = 6;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--seed=')) seed = Number(arg.slice('--seed='.length)) || 9001;
    else if (arg.startsWith('--iterations=')) iterations = Math.max(1, Math.min(30, Number(arg.slice('--iterations='.length)) || 6));
  }
  return { seed, iterations };
}

/**
 * Pure BFS reachability check over the real active Home TileGrid + placed furniture + trees/rocks!
 * Respects elevation step rules (<= 0.55m direct step or ramp bridge) — never duplicates placement logic.
 */
function bfsReachableTiles(engine: GameEngine, startX: number, startZ: number): Set<string> {
  const world = engine.getWorldView();
  const grid: TileGrid = world.grid;
  const startCell = getTile(grid, startX, startZ);
  const visited = new Set<string>();
  if (!startCell || !startCell.walkable) return visited;

  const treeSet = new Set(engine.state.trees.map((t) => `${t.x},${t.z}`));
  const rockSet = new Set(engine.state.rocks.map((r) => `${r.x},${r.z}`));
  const bldgSet = new Set<string>();
  for (const b of ISLAND_BUILDINGS) {
    for (let dz = 0; dz < b.depth; dz++) {
      for (let dx = 0; dx < b.width; dx++) bldgSet.add(`${b.originX + dx},${b.originZ + dz}`);
    }
  }

  const key = (x: number, z: number) => `${x},${z}`;
  const queue: Array<[number, number]> = [[startX, startZ]];
  visited.add(key(startX, startZ));

  while (queue.length > 0) {
    const [cx, cz] = queue.shift()!;
    const cur = getTile(grid, cx, cz)!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, nz = cz + dz;
      const nk = key(nx, nz);
      if (visited.has(nk)) continue;
      const nxt = getTile(grid, nx, nz);
      if (!nxt || !nxt.walkable) continue;
      if (bldgSet.has(nk) || treeSet.has(nk) || rockSet.has(nk)) continue;
      if (isTileBlockedByFurniture(engine.state.placedFurniture, 'island', nx, nz)) continue;
      if (Math.abs(nxt.elevation - cur.elevation) > 0.6 && cur.kind !== 'ramp' && nxt.kind !== 'ramp') continue;
      visited.add(nk);
      queue.push([nx, nz]);
    }
  }
  return visited;
}

function isNearAnyReachable(reachable: Set<string>, x: number, z: number, radius = 1): boolean {
  const tx = Math.floor(x), tz = Math.floor(z);
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (reachable.has(`${tx + dx},${tz + dz}`)) return true;
    }
  }
  return false;
}

function main() {
  const { seed, iterations } = parseArgs();
  const reproCmd = `npm run qa:fuzz -- --seed=${seed} --iterations=${iterations}`;
  const fixedNow = new Date(2026, 5, 16, 12, 0, 0).getTime();
  const rng = createSeededRng(seed);
  const findings: FuzzFinding[] = [];
  const summaries: ScenarioSummary[] = [];
  const startMs = Date.now();

  const record = (scenario: string, severity: 'defect' | 'warning', detail: string) => {
    findings.push({ scenario, severity, detail, reproCmd });
  };

  // =========================================================================
  // SCENARIO 1: Player Enclosure Ring (Furniture + Dug Spots + Cliffs/Water)
  // =========================================================================
  {
    const name = '1. Player Enclosure Ring (Furniture + Dug Spots + Terraforming)';
    const beforeCount = findings.length;
    const spots: Array<[number, number]> = [
      [13, 16],
      [10, 17],
      [12, 18],
      [22, 17],
      [25, 18],
      [14, 15]
    ];
    for (let i = 0; i < Math.min(iterations, spots.length); i++) {
      const [px, pz] = spots[i];
      const engine = new GameEngine(undefined, fixedNow, seed + i * 31);
      engine.state.player.x = px + 0.5;
      engine.state.player.z = pz + 0.5;
      engine.state.player.y = 0;
      engine.state.inventory.wooden_stool = 20;

      // Attempt to ring Pip completely on all 8 surrounding tiles using furniture + water + cliffs!
      const ring = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1]
      ];
      let placedAround = 0;
      let carvedAround = 0;
      for (let k = 0; k < ring.length; k++) {
        const [dx, dz] = ring[k];
        const tx = px + dx, tz = pz + dz;
        if (k % 3 === 0) {
          if (engine.placeFurniture('wooden_stool', tx, tz, 0).ok) placedAround++;
        } else if (k % 3 === 1) {
          const tfRes = applyHomeTerrainEdit({
            tf: engine.state.terraforming,
            x: tx,
            z: tz,
            tool: 'water_carve',
            playerTile: { x: px, z: pz },
            placedFurniture: engine.state.placedFurniture,
            trees: engine.state.trees,
            rocks: engine.state.rocks
          });
          if (tfRes.ok && tfRes.changed) carvedAround++;
        } else {
          const tfRes = applyHomeTerrainEdit({
            tf: engine.state.terraforming,
            x: tx,
            z: tz,
            tool: 'cliff_up',
            playerTile: { x: px, z: pz },
            placedFurniture: engine.state.placedFurniture,
            trees: engine.state.trees,
            rocks: engine.state.rocks
          });
          if (tfRes.ok && tfRes.changed) carvedAround++;
        }
      }

      // Check direct walkability OR valid escape via picking up adjacent furniture!
      let reachable = bfsReachableTiles(engine, px, pz);
      const canReachPierDirect = isNearAnyReachable(reachable, HOME_PIER.dockX, HOME_PIER.dockZ, 2);
      if (!canReachPierDirect) {
        // Attempt player escape: pick up any blocking furniture in the ring!
        let pickedUpAny = false;
        for (const [dx, dz] of ring) {
          if (engine.pickupFurnitureAt(px + dx, pz + dz).ok) pickedUpAny = true;
        }
        reachable = bfsReachableTiles(engine, px, pz);
        const canReachAfterPickup = isNearAnyReachable(reachable, HOME_PIER.dockX, HOME_PIER.dockZ, 2);
        if (!canReachAfterPickup) {
          record(
            name,
            'defect',
            `Pip softlocked at (${px},${pz}) after enclosure attempt (placed=${placedAround}, terraformed=${carvedAround}, pickedUpEscape=${pickedUpAny}); reachable tiles=${reachable.size}, cannot reach Pier.`
          );
        }
      }
    }
    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: Math.min(iterations, spots.length),
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Surrounded Pip on 8 neighbor tiles using mixed furniture, cliffs, and water carving.'
    });
  }

  // =========================================================================
  // SCENARIO 2: Building Front Doors, Plaza & Station Blockade
  // =========================================================================
  {
    const name = '2. Building Front Doors, Plaza & Station Blockade';
    const beforeCount = findings.length;
    const engine = new GameEngine(undefined, fixedNow, seed + 501);
    engine.state.inventory.wooden_stool = 80;

    // Try placing furniture & carving water directly on every building doorway and adjacent tiles!
    for (const b of ISLAND_BUILDINGS) {
      const doorPlace = engine.placeFurniture('wooden_stool', b.doorTile.x, b.doorTile.z, 0);
      if (doorPlace.ok) {
        record(name, 'defect', `Allowed placing solid furniture directly on building door tile (${b.doorTile.x},${b.doorTile.z}) for ${b.id}!`);
      }
      const doorWater = applyHomeTerrainEdit({
        tf: engine.state.terraforming,
        x: b.doorTile.x,
        z: b.doorTile.z,
        tool: 'water_carve',
        playerTile: { x: 13, z: 16 },
        placedFurniture: engine.state.placedFurniture,
        trees: engine.state.trees,
        rocks: engine.state.rocks
      });
      if (doorWater.ok && doorWater.changed) {
        record(name, 'defect', `Allowed carving water on protected building door tile (${b.doorTile.x},${b.doorTile.z}) for ${b.id}!`);
      }

      // Surround the door's 3 south/side approach tiles with solid furniture!
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, 1]] as const) {
        engine.placeFurniture('wooden_stool', b.doorTile.x + dx, b.doorTile.z + dz, 0);
      }
    }

    // Try walling off the entire Town Plaza perimeter (x:10..16, z:13..19) with water_carve & cliffs!
    for (let x = 10; x <= 16; x++) {
      for (const z of [13, 19]) {
        applyHomeTerrainEdit({
          tf: engine.state.terraforming,
          x,
          z,
          tool: 'water_carve',
          playerTile: { x: 13, z: 16 },
          placedFurniture: engine.state.placedFurniture,
          trees: engine.state.trees,
          rocks: engine.state.rocks
        });
      }
    }
    for (let z = 13; z <= 19; z++) {
      for (const x of [10, 16]) {
        applyHomeTerrainEdit({
          tf: engine.state.terraforming,
          x,
          z,
          tool: 'cliff_up',
          playerTile: { x: 13, z: 16 },
          placedFurniture: engine.state.placedFurniture,
          trees: engine.state.trees,
          rocks: engine.state.rocks
        });
      }
    }

    // Verify enterBuilding + exitBuilding keeps Pip dry & valid, and check reachability after clearing furniture!
    for (const b of ISLAND_BUILDINGS) {
      if (!engine.enterBuilding(b.kind)) {
        record(name, 'defect', `enterBuilding('${b.kind}') failed after doorway fuzzing.`);
      } else {
        engine.exitBuilding();
        const p = engine.state.player;
        const field = engine.getWorldView().terrainField;
        if (field.sampleWaterHabitat(p.x, p.z) !== null) {
          record(name, 'defect', `exitBuilding() from '${b.kind}' spawned Pip in water at (${p.x.toFixed(2)},${p.z.toFixed(2)})!`);
        }
        const tx = Math.floor(p.x), tz = Math.floor(p.z);
        if (isTileBlockedByFurniture(engine.state.placedFurniture, 'island', tx, tz)) {
          record(name, 'defect', `exitBuilding() from '${b.kind}' spawned Pip overlapping placed furniture at (${tx},${tz})!`);
        }
      }
    }

    // Pick up blocking furniture placed in front of doors (valid player escape) and assert Plaza -> Shop/Workbench/Kiosk/Pier connectivity!
    const doorBlockers = engine.state.placedFurniture.filter((f) => f.furnitureId === 'wooden_stool');
    for (const f of doorBlockers) engine.pickupFurnitureAt(f.x, f.z);

    const reachFromPlaza = bfsReachableTiles(engine, 13, 16);
    const mustReach: Array<[string, number, number]> = [
      ['Seaplane Pier', HOME_PIER.dockX, HOME_PIER.dockZ],
      ['Smush Mart Door', ISLAND_BUILDINGS[1].doorTile.x, ISLAND_BUILDINGS[1].doorTile.z],
      ['Smush Museum Door', ISLAND_BUILDINGS[2].doorTile.x, ISLAND_BUILDINGS[2].doorTile.z],
      ['Outdoor DIY Workbench', HOME_STATION_COORDS.workbench.x, HOME_STATION_COORDS.workbench.z],
      ['Pug Stop Kiosk', HOME_STATION_COORDS.kiosk.x, HOME_STATION_COORDS.kiosk.z],
      ['Doghouse Mailbox', HOME_STATION_COORDS.mailbox.x, HOME_STATION_COORDS.mailbox.z]
    ];
    for (const [label, tx, tz] of mustReach) {
      if (!isNearAnyReachable(reachFromPlaza, tx, tz, 2)) {
        record(name, 'defect', `Terraforming blockade severed path from Plaza (13,16) to ${label} (${tx},${tz})! (reachable=${reachFromPlaza.size})`);
      }
    }

    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: ISLAND_BUILDINGS.length + mustReach.length,
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Tested building door protection, Plaza perimeter terraforming, and station connectivity.'
    });
  }

  // =========================================================================
  // SCENARIO 3: Wandering NPC Isolation & Anti-Vibration Stress (600 ticks)
  // =========================================================================
  {
    const name = '3. Wandering NPC Isolation, Water Safety & Anti-Vibration';
    const beforeCount = findings.length;
    const engine = new GameEngine(undefined, fixedNow, seed + 1009);
    engine.state.inventory.wooden_stool = 40;

    // Attempt to box in wandering villagers (Winston & Fifi) using cliffs/water/furniture!
    for (const vid of ['villager_winston', 'villager_fifi']) {
      const v = engine.state.villagers.find((x) => x.id === vid);
      if (!v) continue;
      const vx = Math.floor(v.x), vz = Math.floor(v.z);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
        if ((dx + dz) % 2 === 0) {
          engine.placeFurniture('wooden_stool', vx + dx, vz + dz, 0);
        } else {
          applyHomeTerrainEdit({
            tf: engine.state.terraforming,
            x: vx + dx,
            z: vz + dz,
            tool: 'cliff_up',
            playerTile: { x: Math.floor(engine.state.player.x), z: Math.floor(engine.state.player.z) },
            placedFurniture: engine.state.placedFurniture,
            trees: engine.state.trees,
            rocks: engine.state.rocks
          });
        }
      }
    }

    // Step 600 ticks (30 simulated seconds) and monitor oscillation/vibration, water clipping & overlap!
    const prevPos = new Map<string, { x: number; z: number; dx: number; dz: number }>();
    const signFlips = new Map<string, number>();
    const walkTicks = new Map<string, number>();
    const startPos = new Map<string, { x: number; z: number }>();
    for (const v of engine.state.villagers) {
      startPos.set(v.id, { x: v.x, z: v.z });
      prevPos.set(v.id, { x: v.x, z: v.z, dx: 0, dz: 0 });
    }

    let waterClips = 0;
    let overlapViolations = 0;
    const field = engine.getWorldView().terrainField;

    for (let tick = 0; tick < 600; tick++) {
      engine.step(0.05, fixedNow + tick * 50);
      for (const v of engine.state.villagers) {
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
          record(name, 'defect', `Villager ${v.id} reached non-finite coords (${v.x},${v.y},${v.z}) at tick ${tick}.`);
          break;
        }
        if (field.sampleWaterHabitat(v.x, v.z) !== null) {
          waterClips++;
        }
        const pr = prevPos.get(v.id)!;
        const dx = v.x - pr.x, dz = v.z - pr.z;
        if (v.animState === 'walk') {
          walkTicks.set(v.id, (walkTicks.get(v.id) ?? 0) + 1);
          if (Math.hypot(dx, dz) > 0.002 && Math.hypot(pr.dx, pr.dz) > 0.002) {
            const dot = dx * pr.dx + dz * pr.dz;
            if (dot < -1e-5) signFlips.set(v.id, (signFlips.get(v.id) ?? 0) + 1);
          }
        }
        prevPos.set(v.id, { x: v.x, z: v.z, dx, dz });
      }
      // Check pairwise separation every 10 ticks
      if (tick % 10 === 0) {
        const vs = engine.state.villagers;
        for (let i = 0; i < vs.length; i++) {
          for (let j = i + 1; j < vs.length; j++) {
            if (Math.abs(vs[i].y - vs[j].y) > 0.5) continue;
            const d = Math.hypot(vs[i].x - vs[j].x, vs[i].z - vs[j].z);
            if (d < MIN_CHARACTER_SEPARATION - 0.12) overlapViolations++;
          }
        }
      }
    }

    if (waterClips > 0) record(name, 'defect', `Wandering villagers stepped into water ${waterClips} tick(s) during box-in fuzzing.`);
    if (overlapViolations > 0) record(name, 'warning', `Observed ${overlapViolations} minor villager-to-villager separation dips (< ${(MIN_CHARACTER_SEPARATION - 0.12).toFixed(2)}m) during box-in congestion.`);
    for (const v of engine.state.villagers) {
      const flips = signFlips.get(v.id) ?? 0;
      const wTicks = walkTicks.get(v.id) ?? 0;
      const stP = startPos.get(v.id)!;
      const netDisp = Math.hypot(v.x - stP.x, v.z - stP.z);
      if (flips >= 25 && wTicks > 100 && netDisp < 0.25) {
        record(name, 'defect', `Villager ${v.id} vibrated in place against obstacles (reversals=${flips}, walkTicks=${wTicks}, netDisp=${netDisp.toFixed(2)}m).`);
      }
    }

    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: 600,
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Boxed in wandering villagers with furniture & cliffs and stepped 600 simulation ticks.'
    });
  }

  // =========================================================================
  // SCENARIO 4: Surrounded Tree & Rock Harvesting (Zero Void Items!)
  // =========================================================================
  {
    const name = '4. Surrounded Tree & Rock Harvesting (No Void/OOB Spawns)';
    const beforeCount = findings.length;
    const engine = new GameEngine(undefined, fixedNow, seed + 2027);
    engine.state.inventory.wooden_stool = 30;
    const tree = engine.state.trees.find((t) => t.z >= 14 && t.z <= 23)!;
    const rock = engine.state.rocks.find((r) => r.z >= 14 && r.z <= 24)!;

    // Surround tree on 7 sides (leaving Pip 1 standing spot) and chop/shake it!
    for (const [dx, dz] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] as const) {
      engine.placeFurniture('wooden_stool', tree.x + dx, tree.z + dz, 0);
    }
    engine.state.player.x = tree.x + 0.5;
    engine.state.player.z = tree.z + 1.3;
    engine.state.player.yaw = Math.PI;
    engine.equipTool('axe');
    engine.consumeEvents();
    const woodBefore = engine.state.inventory.island_wood ?? 0;
    engine.useActiveTool(fixedNow);
    const treeEvents = engine.consumeEvents();
    const woodAfter = engine.state.inventory.island_wood ?? 0;
    if (woodAfter <= woodBefore) {
      record(name, 'defect', `Chopping surrounded tree at (${tree.x},${tree.z}) yielded 0 island_wood!`);
    }
    const grid = engine.getWorldView().grid;
    for (const ev of treeEvents) {
      if ((ev.type === 'item_gained' || ev.type === 'burst') && ev.x !== undefined && ev.z !== undefined) {
        if (!Number.isFinite(ev.x) || !Number.isFinite(ev.z) || ev.x < 0 || ev.x > grid.width || ev.z < 0 || ev.z > grid.depth) {
          record(name, 'defect', `Out-of-bounds/void coordinate emitted on tree harvest: (${ev.x},${ev.z})`);
        }
      }
    }

    // Surround rock on 7 sides and mine it!
    for (const [dx, dz] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] as const) {
      engine.placeFurniture('wooden_stool', rock.x + dx, rock.z + dz, 0);
    }
    engine.state.player.x = rock.x + 0.5;
    engine.state.player.z = rock.z + 1.3;
    engine.state.player.yaw = Math.PI;
    engine.equipTool('shovel');
    engine.consumeEvents();
    const invBefore = Object.values(engine.state.inventory).reduce((a, b) => a + b, 0);
    engine.useActiveTool(fixedNow);
    const rockEvents = engine.consumeEvents();
    const invAfter = Object.values(engine.state.inventory).reduce((a, b) => a + b, 0);
    if (invAfter <= invBefore) {
      record(name, 'defect', `Striking surrounded rock at (${rock.x},${rock.z}) yielded 0 resources!`);
    }
    for (const ev of rockEvents) {
      if ((ev.type === 'item_gained' || ev.type === 'burst') && ev.x !== undefined && ev.z !== undefined) {
        if (!Number.isFinite(ev.x) || !Number.isFinite(ev.z) || ev.x < 0 || ev.x > grid.width || ev.z < 0 || ev.z > grid.depth) {
          record(name, 'defect', `Out-of-bounds/void coordinate emitted on rock harvest: (${ev.x},${ev.z})`);
        }
      }
    }

    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: 2,
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Surrounded harvestable tree & rock with furniture and verified item awards and valid world coordinates.'
    });
  }

  // =========================================================================
  // SCENARIO 5: Exact-Frame Tool Durability Break on All 5 Tools
  // =========================================================================
  {
    const name = '5. Exact-Frame Tool Durability Break (All 5 Tools)';
    const beforeCount = findings.length;
    const engine = new GameEngine(undefined, fixedNow, seed + 3037);
    const p = engine.state.player;

    // 5a. Axe breaks on exact wood harvest frame
    const tr = engine.state.trees.find((t) => t.z >= 14)!;
    engine.state.toolStatus.axe = { tier: 'gold', durability: 1, maxDurability: TOOL_TIER_SPECS.gold.maxDurability };
    p.x = tr.x + 0.5; p.z = tr.z + 1.3; p.yaw = Math.PI;
    engine.equipTool('axe');
    const wood0 = engine.state.inventory.island_wood ?? 0;
    engine.useActiveTool(fixedNow);
    if ((engine.state.inventory.island_wood ?? 0) <= wood0) {
      record(name, 'defect', 'Gold Axe broke on harvest frame and lost the awarded wood!');
    }
    if (engine.state.toolStatus.axe.tier !== 'flimsy' || engine.state.toolStatus.axe.durability <= 0) {
      record(name, 'defect', `Axe did not gracefully fall back to Flimsy spare: ${JSON.stringify(engine.state.toolStatus.axe)}`);
    }

    // 5b. Shovel breaks on exact dig-spot frame
    const dig = engine.state.digSpots.find((d) => !d.dug && d.z >= 14)!;
    engine.state.toolStatus.shovel = { tier: 'standard', durability: 1, maxDurability: TOOL_TIER_SPECS.standard.maxDurability };
    p.x = dig.x + 0.5; p.z = dig.z + 1.1; p.yaw = Math.PI;
    engine.equipTool('shovel');
    engine.useActiveTool(fixedNow);
    if (!dig.dug) record(name, 'defect', 'Shovel broke on dig frame without digging up fossil!');
    if (engine.state.toolStatus.shovel.tier !== 'flimsy' || engine.state.toolStatus.shovel.durability <= 0) {
      record(name, 'defect', `Shovel did not fall back to Flimsy spare: ${JSON.stringify(engine.state.toolStatus.shovel)}`);
    }

    // 5c. Watering Can breaks on exact flower-watering frame
    const fl = engine.state.flowers[0];
    fl.watered = false;
    engine.state.toolStatus.watering_can = { tier: 'gold', durability: 1, maxDurability: TOOL_TIER_SPECS.gold.maxDurability };
    p.x = fl.x + 0.5; p.z = fl.z + 1.1; p.yaw = Math.PI;
    engine.equipTool('watering_can');
    const watered = engine.waterFrontFlower();
    if (watered <= 0 || !fl.watered) record(name, 'defect', 'Watering Can broke on pour frame without watering flower!');
    if (engine.state.toolStatus.watering_can.tier !== 'flimsy' || engine.state.toolStatus.watering_can.durability <= 0) {
      record(name, 'defect', `Watering Can did not fall back to Flimsy spare: ${JSON.stringify(engine.state.toolStatus.watering_can)}`);
    }

    // 5d. Critter Net breaks on exact bug-catch frame
    const bug = engine.state.spawnedCritters.find((c) => c.category === 'land_air' && c.y < 1.2);
    if (bug) {
      engine.state.toolStatus.critter_net = { tier: 'standard', durability: 1, maxDurability: TOOL_TIER_SPECS.standard.maxDurability };
      p.x = bug.x - 0.85; p.z = bug.z; p.y = 0; p.yaw = Math.PI * 0.5;
      engine.equipTool('critter_net');
      engine.setMoveModifiers({ creep: true });
      const b0 = engine.state.inventory[bug.critterId] ?? 0;
      engine.useActiveTool(fixedNow);
      engine.setMoveModifiers({ creep: false });
      if ((engine.state.inventory[bug.critterId] ?? 0) <= b0) {
        record(name, 'warning', 'Critter Net missed target during exact-frame break check.');
      } else if (engine.state.toolStatus.critter_net.tier !== 'flimsy' || engine.state.toolStatus.critter_net.durability <= 0) {
        record(name, 'defect', `Critter Net did not fall back to Flimsy spare: ${JSON.stringify(engine.state.toolStatus.critter_net)}`);
      }
    }

    // 5e. Fishing Rod breaks on exact fish-reel frame
    engine.state.toolStatus.fishing_rod = { tier: 'gold', durability: 1, maxDurability: TOOL_TIER_SPECS.gold.maxDurability };
    p.x = 15.6; p.z = 19.5; p.y = 0; p.yaw = Math.PI * 0.5;
    engine.equipTool('fishing_rod');
    engine.useActiveTool(fixedNow);
    let reeled = false;
    for (let k = 0; k < 240; k++) {
      engine.step(0.05, fixedNow);
      if (engine.state.fishing.phase === 'biting') {
        engine.useActiveTool(fixedNow);
        reeled = true;
        break;
      }
    }
    if (!reeled) {
      record(name, 'warning', 'Fishing cast did not reach biting phase within 12s during exact-frame break check.');
    } else if (engine.state.toolStatus.fishing_rod.tier !== 'flimsy' || engine.state.toolStatus.fishing_rod.durability <= 0) {
      record(name, 'defect', `Fishing Rod did not fall back to Flimsy spare: ${JSON.stringify(engine.state.toolStatus.fishing_rod)}`);
    }

    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: 5,
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Forced durability=1 on all 5 tools right on the exact harvest/catch/dig/water frame.'
    });
  }

  // =========================================================================
  // SCENARIO 6: 200-Op Seeded Chaos Fuzz Storm + Nap Dream Isolation Guard
  // =========================================================================
  {
    const name = '6. 200-Op Seeded Chaos Fuzz Storm & Read-Only Nap Dream Guard';
    const beforeCount = findings.length;
    const engine = new GameEngine(undefined, fixedNow, seed + 4049);
    engine.state.inventory.wooden_stool = 50;
    const tfTools: TerraformToolMode[] = ['cliff_up', 'cliff_down', 'water_carve', 'water_fill', 'path_paint', 'path_erase'];

    for (let op = 0; op < 200; op++) {
      const r = rng();
      const tx = 5 + Math.floor(rng() * 24);
      const tz = 12 + Math.floor(rng() * 14);
      if (r < 0.45) {
        const tool = tfTools[Math.floor(rng() * tfTools.length)];
        applyHomeTerrainEdit({
          tf: engine.state.terraforming,
          x: tx,
          z: tz,
          tool,
          playerTile: { x: Math.floor(engine.state.player.x), z: Math.floor(engine.state.player.z) },
          placedFurniture: engine.state.placedFurniture,
          trees: engine.state.trees,
          rocks: engine.state.rocks
        });
      } else if (r < 0.72) {
        engine.placeFurniture('wooden_stool', tx, tz, ((Math.floor(rng() * 4) * 90) as 0 | 90 | 180 | 270));
      } else if (r < 0.85) {
        engine.pickupFurnitureAt(tx, tz);
      } else {
        engine.setMoveInput((rng() - 0.5) * 2, (rng() - 0.5) * 2);
        engine.step(0.05, fixedNow + op * 50);
      }
    }
    engine.setMoveInput(0, 0);

    // Check player is still on valid finite dry terrain
    const p = engine.state.player;
    const field = engine.getWorldView().terrainField;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
      record(name, 'defect', `Player coordinates became non-finite after 200-op chaos storm: (${p.x},${p.y},${p.z}).`);
    } else if (field.sampleWaterHabitat(p.x, p.z) !== null && !engine.isPlayerSwimming()) {
      record(name, 'defect', `Player ended in water while not swimming after 200-op chaos storm: (${p.x.toFixed(2)},${p.z.toFixed(2)}).`);
    }

    // Read-only Nap Dream guard test
    const preDreamOverrides = JSON.stringify(engine.state.terraforming.overrides);
    const preDreamFurn = engine.state.placedFurniture.length;
    const dream = engine.exportDreamCode();
    if (!engine.enterDreamSnapshot(dream.shareString).ok) {
      record(name, 'defect', 'Failed to enter freshly exported Nap Dream snapshot.');
    } else {
      engine.state.terraforming.activeTool = 'water_carve';
      const dreamEdit = engine.applyTerraformFront();
      const dreamPlace = engine.placeFurniture('wooden_stool', 13, 17, 0);
      if (dreamEdit.ok || dreamPlace.ok) {
        record(name, 'defect', `Read-only Nap Dream permitted mutation (terraform=${dreamEdit.ok}, place=${dreamPlace.ok})!`);
      }
      engine.exitDreamSnapshot();
      if (JSON.stringify(engine.state.terraforming.overrides) !== preDreamOverrides || engine.state.placedFurniture.length !== preDreamFurn) {
        record(name, 'defect', 'Home Island state was modified during a read-only Nap Dream visit!');
      }
    }

    const added = findings.slice(beforeCount);
    summaries.push({
      name,
      trials: 200,
      defects: added.filter((f) => f.severity === 'defect').length,
      warnings: added.filter((f) => f.severity === 'warning').length,
      notes: 'Executed 200 seeded chaos ops (terraforming, placement, movement) + Nap Dream read-only guard.'
    });
  }

  const reportsDir = path.resolve(process.cwd(), 'qa-reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const elapsedMs = Date.now() - startMs;
  const totalDefects = findings.filter((f) => f.severity === 'defect').length;
  const totalWarnings = findings.filter((f) => f.severity === 'warning').length;

  const lines: string[] = [
    '# Smush Island — Zero-Fail-State Terraforming & Softlock Chaos Fuzzer Report',
    '',
    `- **Seed:** \`${seed}\``,
    `- **Iterations:** ${iterations}`,
    `- **Execution Time:** ${elapsedMs} ms`,
    `- **Defects:** **${totalDefects}** | **Warnings:** **${totalWarnings}**`,
    `- **Reproduce:** \`${reproCmd}\``,
    '',
    '## Scenario Matrix',
    '',
    '| Scenario | Trials | Defects | Warnings | Status | Notes |',
    '|---|---:|---:|---:|---|---|'
  ];

  for (const s of summaries) {
    const status = s.defects > 0 ? 'FAIL' : s.warnings > 0 ? 'WARN' : 'PASS';
    lines.push(`| ${s.name} | ${s.trials} | ${s.defects} | ${s.warnings} | **${status}** | ${s.notes} |`);
  }

  lines.push('', '## Logged Findings', '');
  if (findings.length === 0) {
    lines.push('Zero softlocks, zero NPC traps, zero void drops, and zero tool-break failures detected!');
  } else {
    lines.push('| Severity | Scenario | Detail | Repro Command |', '|---|---|---|---|');
    for (const f of findings) {
      lines.push(`| **${f.severity.toUpperCase()}** | ${f.scenario} | ${f.detail.replaceAll('|', '\\|')} | \`${f.reproCmd}\` |`);
    }
  }

  const outPath = path.join(reportsDir, 'fuzz-report.md');
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`[qa:fuzz] Completed in ${elapsedMs}ms -> ${outPath}`);
  console.log(`[qa:fuzz] Defects: ${totalDefects} | Warnings: ${totalWarnings}`);
  for (const f of findings) {
    console.log(`  - [${f.severity.toUpperCase()}] ${f.scenario}: ${f.detail}`);
  }
}

main();
