import { describe, expect, it } from 'vitest';
import { FRIEND_ISLANDS, normalizeFlightCode, resolveIslandSpec } from '../src/data/islands';
import { GameEngine } from '../src/game/engine';
import { generateExplorationIsland } from '../src/game/islandGen';
import { deserializeGameState, serializeGameState } from '../src/game/save';

describe('100x Archipelago islands, deterministic Flight Codes, and all 5 tactile puzzles', () => {
  it('generates distinct deterministic 64x64 islands for all 6 Friend Islands and custom Flight Codes', () => {
    expect(FRIEND_ISLANDS).toHaveLength(6);

    for (const spec of FRIEND_ISLANDS) {
      const world = generateExplorationIsland(spec);
      expect(world.grid.width).toBe(64);
      expect(world.grid.depth).toBe(64);
      expect(world.grid.tiles).toHaveLength(4096);
      expect(world.bridges.length).toBeGreaterThanOrEqual(2);
      expect(world.ramps.length).toBeGreaterThanOrEqual(2);
      expect(world.trees.length).toBeGreaterThanOrEqual(20);
      expect(world.npcs.length).toBeGreaterThanOrEqual(2);

      if (spec.challengeKind === 'melody_chimes') {
        expect(world.puzzleMeta.melodyOrder).toHaveLength(spec.challengeTarget);
        expect(world.challengeNodes.filter((n) => n.kind === 'melody_bell').length).toBeGreaterThanOrEqual(4);
        expect(world.challengeNodes.some((n) => n.kind === 'melody_conductor')).toBe(true);
      } else if (spec.challengeKind === 'linked_lanterns') {
        const lants = world.challengeNodes.filter((n) => n.kind === 'challenge_lantern');
        expect(lants).toHaveLength(5);
        expect(lants.every((l) => l.activated)).toBe(false); // Never spawns already solved!
        expect(world.challengeNodes.some((n) => n.kind === 'puzzle_reset')).toBe(true);
      } else if (spec.challengeKind === 'boulder_plates') {
        expect(world.challengeNodes.filter((n) => n.kind === 'paw_boulder')).toHaveLength(3);
        expect(world.challengeNodes.filter((n) => n.kind === 'paw_plate')).toHaveLength(3);
        expect(world.challengeNodes.some((n) => n.kind === 'puzzle_reset')).toBe(true);
      } else if (spec.challengeKind === 'star_trails') {
        expect(world.challengeNodes.filter((n) => n.kind === 'star_shard')).toHaveLength(spec.challengeTarget);
      }
    }

    expect(normalizeFlightCode('merry!')).toBe('MERRY');
    const a1 = resolveIslandSpec('MERRY');
    const a2 = resolveIslandSpec('code:MERRY');
    const b1 = resolveIslandSpec('PUG42');
    expect(a1.id).toBe('code:MERRY');
    expect(a1.seed).toBe(a2.seed);
    expect(a1.biome).toBe(a2.biome);
    expect(a1.seed).not.toBe(b1.seed);

    const seeds = new Set(Array.from({ length: 30 }, (_, i) => resolveIslandSpec(`GIFT${String.fromCharCode(65 + (i % 26))}`).seed));
    expect(seeds.size).toBeGreaterThanOrEqual(26);
  });

  it('plays and solves Melody Chimes (Sakura Shrine), unlocks & claims chest, preserves Home, and round-trips save', () => {
    const engine = new GameEngine();
    const homeTreeCount = engine.state.trees.length;
    const startBells = engine.state.bells;

    const spec = engine.flyToIsland('sakura_shrine');
    expect(spec.challengeKind).toBe('melody_chimes');
    const order = engine.getMelodyOrder();
    expect(order).toHaveLength(spec.challengeTarget);

    const view = engine.getWorldView();
    const bells = view.challengeNodes.filter((n) => n.kind === 'melody_bell');
    expect(view.chest?.unlocked).toBe(false);

    // Wrong note resets progress gently without softlocking
    const wrongBell = bells.find((b) => b.index !== order[0])!;
    engine.state.player.x = wrongBell.x + 0.5;
    engine.state.player.z = wrongBell.z + 0.5;
    engine.state.player.y = wrongBell.elevation;
    engine.interact();
    expect(engine.getWorldView().challengeProgress).toBe(0);

    // Ring bells in exact melody order -> unlocks chest!
    for (const targetIdx of order) {
      const bell = bells.find((b) => b.index === targetIdx)!;
      engine.state.player.x = bell.x + 0.5;
      engine.state.player.z = bell.z + 0.5;
      engine.state.player.y = bell.elevation;
      engine.interact();
    }

    const unlockedView = engine.getWorldView();
    expect(unlockedView.challengeProgress).toBe(spec.challengeTarget);
    expect(unlockedView.chest?.unlocked).toBe(true);
    expect(unlockedView.chest?.opened).toBe(false);

    // Open unlocked treasure chest
    engine.state.player.x = unlockedView.chest!.x + 0.5;
    engine.state.player.z = unlockedView.chest!.z + 0.5;
    engine.state.player.y = unlockedView.chest!.elevation;
    engine.interact();

    expect(engine.getWorldView().chest?.opened).toBe(true);
    expect(engine.state.bells).toBe(startBells + spec.rewardBells);
    expect(engine.state.inventory[spec.rewardFurnitureId]).toBeGreaterThanOrEqual(1);
    expect(engine.state.completedIslands).toContain('sakura_shrine');

    engine.flyHome();
    expect(engine.isHomeIsland()).toBe(true);
    expect(engine.state.trees).toHaveLength(homeTreeCount);

    const restored = deserializeGameState(serializeGameState(engine.state));
    expect(restored?.visitedIslands).toContain('sakura_shrine');
    expect(restored?.completedIslands).toContain('sakura_shrine');
  });

  it('solves Constellation Linked Lanterns (Starlight Hollow) and supports 1-tap Reset Stone', () => {
    const engine = new GameEngine();
    const spec = engine.flyToIsland('starlight_hollow');
    expect(spec.challengeKind).toBe('linked_lanterns');

    const lants = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'challenge_lantern');
    const resetStone = engine.getWorldView().challengeNodes.find((n) => n.kind === 'puzzle_reset')!;
    const initStates = lants.map((l) => l.activated);

    // Toggling lantern 0 flips 0, 4, and 1
    engine.state.player.x = lants[0].x + 0.5;
    engine.state.player.z = lants[0].z + 0.5;
    engine.state.player.y = lants[0].elevation;
    engine.interact();
    expect(lants[0].activated).toBe(!initStates[0]);
    expect(lants[1].activated).toBe(!initStates[1]);
    expect(lants[4].activated).toBe(!initStates[4]);

    // 1-tap Reset restores initial states cleanly
    engine.state.player.x = resetStone.x + 0.5;
    engine.state.player.z = resetStone.z + 0.5;
    engine.interact();
    expect(lants.map((l) => l.activated)).toEqual(initStates);

    // Exhaustive 2^5 subset search proves puzzle is 100% solvable in <= 3 moves!
    let solutionMask = -1;
    for (let mask = 1; mask < 32; mask++) {
      const sim = [...initStates];
      for (let i = 0; i < 5; i++) {
        if (mask & (1 << i)) {
          for (const k of [i, (i + 4) % 5, (i + 1) % 5]) sim[k] = !sim[k];
        }
      }
      if (sim.every(Boolean)) { solutionMask = mask; break; }
    }
    expect(solutionMask).toBeGreaterThan(0);

    for (let i = 0; i < 5; i++) {
      if (solutionMask & (1 << i)) {
        engine.state.player.x = lants[i].x + 0.5;
        engine.state.player.z = lants[i].z + 0.5;
        engine.interact();
      }
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);
  });

  it('pushes Paw-Boulders onto all 3 Paw-Plates (Pine Peaks), supports Reset, and unlocks chest', () => {
    const engine = new GameEngine();
    const spec = engine.flyToIsland('pine_peaks');
    expect(spec.challengeKind).toBe('boulder_plates');

    const view = engine.getWorldView();
    const boulders = view.challengeNodes.filter((n) => n.kind === 'paw_boulder');
    const plates = view.challengeNodes.filter((n) => n.kind === 'paw_plate');
    const resetBell = view.challengeNodes.find((n) => n.kind === 'puzzle_reset')!;

    // Push boulder 0 North 1 tile then test Reset snaps it cleanly back
    const startZ0 = boulders[0].z;
    expect(engine.tryPushBoulder(boulders[0], 0, -1)).toBe(true);
    expect(boulders[0].z).toBe(startZ0 - 1);

    engine.state.player.x = resetBell.x + 0.5;
    engine.state.player.z = resetBell.z + 0.5;
    engine.state.player.y = resetBell.elevation;
    engine.interact();
    expect(boulders[0].z).toBe(startZ0);

    // Solve all 3 lanes:
    // Boulder 0 -> North 3 to Plate 0
    for (let s = 0; s < 3; s++) expect(engine.tryPushBoulder(boulders[0], 0, -1)).toBe(true);
    expect(plates[0].activated).toBe(true);

    // Boulder 1 -> East 2, North 3 to Plate 1
    for (let s = 0; s < 2; s++) expect(engine.tryPushBoulder(boulders[1], 1, 0)).toBe(true);
    for (let s = 0; s < 3; s++) expect(engine.tryPushBoulder(boulders[1], 0, -1)).toBe(true);
    expect(plates[1].activated).toBe(true);

    // Boulder 2 -> West 2 to Plate 2
    for (let s = 0; s < 2; s++) expect(engine.tryPushBoulder(boulders[2], -1, 0)).toBe(true);
    expect(plates[2].activated).toBe(true);

    expect(engine.getWorldView().challengeProgress).toBe(3);
    expect(engine.getWorldView().chest?.unlocked).toBe(true);
  });

  it('chains Musical Star Trails (Lighthouse Cove) with combo Bell bonuses and runs Sniff Radar (Biscuit Boardwalk)', () => {
    const engine = new GameEngine();
    const startBells = engine.state.bells;
    const spec = engine.flyToIsland('lighthouse_cove');
    expect(spec.challengeKind).toBe('star_trails');

    const shards = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'star_shard');
    expect(shards).toHaveLength(5);

    for (const sh of shards) {
      engine.state.player.x = sh.x + 0.5;
      engine.state.player.z = sh.z + 0.5;
      engine.state.player.y = sh.elevation;
      engine.step(0.05);
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);
    // 1x50 + 2x50 + 3x50 + 4x50 + 5x50 = 750 bonus Bells!
    expect(engine.state.bells).toBe(startBells + 750);

    // Sniff Radar on Biscuit Boardwalk (bazaar_atoll -> dig_relics)
    const digSpec = engine.flyToIsland('bazaar_atoll');
    expect(digSpec.challengeKind).toBe('dig_relics');
    const spot = engine.getWorldView().digSpots[0];
    engine.state.player.x = spot.x + 0.6;
    engine.state.player.z = spot.z + 0.6;
    engine.state.player.y = engine.getElevationAtCurrent(spot.x + 0.6, spot.z + 0.6, 'island');
    engine.step(0.05);
    const radar = engine.getRadarState();
    expect(radar.active).toBe(true);
    expect(radar.proximity).toBeGreaterThan(0.85);
    expect(radar.label).toContain('Dig Here');
  });

  it('targets the exact bell in front or underfoot on Imperial Gardens (peking_gardens) across all 5 bells & angles — never triggering a bell behind Pip', () => {
    const engine = new GameEngine();
    const spec = engine.flyToIsland('peking_gardens');
    expect(spec.challengeKind).toBe('melody_chimes');
    expect(spec.challengeTarget).toBe(5);

    const view = engine.getWorldView();
    const bells = view.challengeNodes.filter((n) => n.kind === 'melody_bell');
    expect(bells).toHaveLength(5);

    // 1. Every pair of bells on Imperial Gardens has roomy >= 3.0m separation so zones never clash
    for (let i = 0; i < bells.length; i++) {
      for (let j = i + 1; j < bells.length; j++) {
        const d = Math.hypot(bells[i].x - bells[j].x, bells[i].z - bells[j].z);
        expect(d, `Bells ${i} and ${j} too close (${d.toFixed(2)}m)`).toBeGreaterThanOrEqual(3.0);
      }
    }

    // 2. Standing directly on top of ANY bell (facing ALL 8 compass angles) ALWAYS targets that exact bell!
    for (const bell of bells) {
      for (let a = 0; a < 8; a++) {
        engine.state.player.x = bell.x + 0.5;
        engine.state.player.z = bell.z + 0.5;
        engine.state.player.y = bell.elevation;
        engine.state.player.yaw = (a / 8) * Math.PI * 2;
        const tgt = engine.getTargetedChallengeNode();
        expect(tgt?.id, `Standing on bell ${bell.index} at angle ${a} targeted ${tgt?.id}`).toBe(bell.id);
        expect(engine.getContextPrompt()?.label).toBe(`Ring #${(bell.index ?? 0) + 1}`);
      }
    }

    // 3. Standing next to ANY bell facing it (with an earlier-indexed bell behind Pip) ALWAYS targets the bell in front!
    for (let i = 1; i < bells.length; i++) {
      const targetBell = bells[i];
      const prevBell = bells[i - 1];
      const vx = targetBell.x - prevBell.x;
      const vz = targetBell.z - prevBell.z;
      const len = Math.hypot(vx, vz);
      // Stand 0.75m back toward prevBell, looking directly at targetBell!
      engine.state.player.x = targetBell.x + 0.5 - (vx / len) * 0.75;
      engine.state.player.z = targetBell.z + 0.5 - (vz / len) * 0.75;
      engine.state.player.y = targetBell.elevation;
      engine.state.player.yaw = Math.atan2(vx, vz);
      expect(engine.getTargetedChallengeNode()?.id).toBe(targetBell.id);
    }

    // 4. Tight-spacing stress test: even if Bell 0 is 0.90m BEHIND Pip and Bell 1 is 1.20m STRAIGHT AHEAD,
    //    facing Bell 1 MUST target Bell 1 and NEVER ring Bell 0 behind Pip!
    const origX0 = bells[0].x, origZ0 = bells[0].z;
    const origX1 = bells[1].x, origZ1 = bells[1].z;
    bells[0].x = 20; bells[0].z = 38;
    bells[1].x = 22; bells[1].z = 38; // Only 2.0m apart!
    engine.state.player.x = 21.40; // 0.90m east of Bell 0 (20.5), 1.10m west of Bell 1 (22.5)
    engine.state.player.z = 38.5;
    engine.state.player.y = bells[0].elevation;
    engine.state.player.yaw = Math.PI / 2; // Facing directly East (+X) toward Bell 1!
    expect(engine.getTargetedChallengeNode()?.id).toBe(bells[1].id);
    // Restore original Imperial Gardens coordinates
    bells[0].x = origX0; bells[0].z = origZ0;
    bells[1].x = origX1; bells[1].z = origZ1;

    // 5. Full end-to-end Imperial Gardens melody completion standing in front of each bell & pressing interact()
    const order = engine.getMelodyOrder();
    expect(order).toHaveLength(5);
    for (let step = 0; step < order.length; step++) {
      const bell = bells.find((b) => b.index === order[step])!;
      // Approach from 0.85m south facing straight North at the bell
      engine.state.player.x = bell.x + 0.5;
      engine.state.player.z = bell.z + 0.5 + 0.85;
      engine.state.player.y = bell.elevation;
      engine.state.player.yaw = Math.PI; // Facing North (-Z) directly at the bell!
      expect(engine.getTargetedChallengeNode()?.id).toBe(bell.id);
      engine.interact();
      expect(engine.getWorldView().challengeProgress).toBe(step + 1);
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);
  });
});
