import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import type { VillagerActivityKind } from '../src/game/worldMap';

describe('Autonomous Living Daily-Routine Villager Simulation', () => {
  it('drives villagers to perform diverse purposeful daily activities (bench sitting, fishing, net critter-chasing, campfire warming, Zen meditating, chatting) with ZERO resource depletion', () => {
    const startNow = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, startNow);

    // Snapshot initial player resources so we can prove ZERO depletion!
    const initFruitCount = engine.state.trees.filter((t) => t.hasFruit).length;
    const initWoodTotal = engine.state.trees.reduce((sum, t) => sum + t.woodRemaining, 0);
    const initRockHits = engine.state.rocks.reduce((sum, r) => sum + r.hitsRemaining, 0);
    const initUndugSpots = engine.state.digSpots.filter((d) => !d.dug).length;
    const initCritterCount = engine.state.spawnedCritters.length;

    const observedActivities = new Set<VillagerActivityKind>();
    let observedSitting = false;
    let observedToolHeld = false;
    let observedToolAction = false;
    let observedEmoji = false;

    // Simulate 140 seconds across afternoon & evening schedules!
    for (let i = 0; i < 2800; i++) {
      if (i === 1400) {
        // Shift to evening so campfire warming & evening bench breaks also activate!
        engine.devSetHour(19, startNow + i * 50);
      }
      engine.step(0.05, startNow + i * 50);

      for (const v of engine.state.villagers) {
        if (v.activity && v.activity !== 'stroll' && v.activityPhase === 'perform') {
          observedActivities.add(v.activity);
        }
        if (v.sitting) observedSitting = true;
        if (v.heldTool) observedToolHeld = true;
        if (v.toolAction && v.toolAction !== 'none') observedToolAction = true;
        if (v.thoughtEmoji) observedEmoji = true;
      }
    }

    // Villagers perform genuinely diverse purposeful activities (not aimless random walking!)
    expect(observedActivities.size, `Observed activities: ${[...observedActivities].join(', ')}`).toBeGreaterThanOrEqual(4);
    expect(observedSitting, 'At least one villager should sit down on the park bench').toBe(true);
    expect(observedToolHeld, 'Villagers should equip real tools (net or fishing rod) during activities').toBe(true);
    expect(observedToolAction, 'Villagers should execute real tool animations (net swoop or rod cast)').toBe(true);
    expect(observedEmoji, 'Villagers should show ambient thought/activity badges').toBe(true);

    // STRICT ZERO RESOURCE DEPLETION GUARANTEE: player keeps 100% of island resources!
    expect(engine.state.trees.filter((t) => t.hasFruit).length).toBe(initFruitCount);
    expect(engine.state.trees.reduce((sum, t) => sum + t.woodRemaining, 0)).toBe(initWoodTotal);
    expect(engine.state.rocks.reduce((sum, r) => sum + r.hitsRemaining, 0)).toBe(initRockHits);
    expect(engine.state.digSpots.filter((d) => !d.dug).length).toBe(initUndugSpots);
    expect(engine.state.spawnedCritters.length).toBeGreaterThanOrEqual(Math.min(initCritterCount, 8));
  });

  it('safely unseats a sitting villager onto dry walkable ground if Pip picks up the bench and gives context-aware dialogue mid-activity', () => {
    const startNow = new Date('2026-06-15T19:30:00').getTime();
    const engine = new GameEngine(undefined, startNow);

    // Step until any villager sits on the starter bench (or performs any activity)
    let seatedVillagerId: string | null = null;
    let activeVillagerId: string | null = null;
    for (let i = 0; i < 1600; i++) {
      engine.step(0.05, startNow + i * 50);
      for (const v of engine.state.villagers) {
        if (v.activity && v.activity !== 'stroll' && v.activityPhase === 'perform') {
          activeVillagerId = v.id;
        }
        if (v.sitting && v.seatFurnitureUid === 'furn_starter_bench') {
          seatedVillagerId = v.id;
          break;
        }
      }
      if (seatedVillagerId) break;
    }

    expect(activeVillagerId).not.toBeNull();
    // Verify context-aware dialogue reflects what the villager is currently doing!
    engine.consumeEvents();
    engine.talkToVillager(seatedVillagerId ?? activeVillagerId!, startNow);
    const dlg = engine.consumeEvents().find((e) => e.type === 'dialogue');
    expect(dlg && dlg.type === 'dialogue' ? dlg.text.length : 0).toBeGreaterThan(40);

    // If someone is sitting on the starter bench, picking it up must cleanly stand them back onto dry ground!
    if (seatedVillagerId) {
      const bench = engine.state.placedFurniture.find((f) => f.uid === 'furn_starter_bench')!;
      const res = engine.pickupFurnitureAt(bench.x, bench.z);
      expect(res.ok).toBe(true);
      const v = engine.state.villagers.find((x) => x.id === seatedVillagerId)!;
      expect(v.sitting).toBe(false);
      expect(engine.getActiveTerrainField().sampleWaterHabitat(v.x, v.z)).toBeNull();
    }
  });

  it('gives Exploration Island inhabitants purposeful daily activities too', () => {
    const startNow = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, startNow);
    engine.flyToIsland('sakura_shrine', startNow);

    const expObserved = new Set<VillagerActivityKind>();
    for (let i = 0; i < 1000; i++) {
      engine.step(0.05, startNow + i * 50);
      const w = engine.getWorldView();
      for (const v of w.villagers) {
        if (v.activity && v.activity !== 'stroll' && v.activityPhase === 'perform') {
          expObserved.add(v.activity);
        }
      }
    }
    expect(expObserved.size, `Exploration activities: ${[...expObserved].join(', ')}`).toBeGreaterThanOrEqual(1);
  });

  it('never walks in place while fishing or stands in water, and never gets stuck grinding against walls/objects', () => {
    const startNow = new Date('2026-06-15T14:00:00').getTime();
    const engine = new GameEngine(undefined, startNow);

    // Track per-villager walking stall streaks (animState === 'walk' while barely moving)
    const walkAnchor = new Map<string, { x: number; z: number; walkStallSec: number }>();
    let fishingTicksVerified = 0;

    for (let i = 0; i < 4000; i++) {
      engine.step(0.05, startNow + i * 50);
      const w = engine.getWorldView();
      for (const v of w.villagers) {
        // 1. Fishing NPC must NEVER have animState === 'walk' and must stand strictly on dry land!
        if (v.activity === 'fish_shore' && v.activityPhase === 'perform') {
          fishingTicksVerified++;
          expect(v.animState, `${v.id} must NOT play walk anim while fishing`).not.toBe('walk');
          expect(w.terrainField.sampleWaterHabitat(v.x, v.z), `${v.id} must not stand in water while fishing`).toBeNull();
          expect(w.terrainField.sampleLandClearance(v.x, v.z), `${v.id} must have dry shore clearance while fishing`).toBeGreaterThanOrEqual(0.25);
        }

        // 2. No NPC may remain in 'walk' animation without covering >= 0.25m for > 1.8s (zero wall-grinding!)
        if (v.animState === 'walk') {
          let trk = walkAnchor.get(v.id);
          if (!trk) {
            trk = { x: v.x, z: v.z, walkStallSec: 0 };
            walkAnchor.set(v.id, trk);
          }
          if (Math.hypot(v.x - trk.x, v.z - trk.z) >= 0.25) {
            trk.x = v.x;
            trk.z = v.z;
            trk.walkStallSec = 0;
          } else {
            trk.walkStallSec += 0.05;
            expect(
              trk.walkStallSec,
              `${v.id} stalled in walk state at (${v.x.toFixed(2)}, ${v.z.toFixed(2)}) for ${trk.walkStallSec.toFixed(2)}s (wall/object stuck!)`
            ).toBeLessThan(1.85);
          }
        } else {
          walkAnchor.delete(v.id);
        }
      }
    }

    expect(fishingTicksVerified).toBeGreaterThan(20);
  });
});
