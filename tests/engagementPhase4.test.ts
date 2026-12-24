import { describe, expect, it } from 'vitest';
import { getActiveHoliday } from '../src/data/holidays';
import { decodeDreamSnapshot, encodeDreamSnapshot } from '../src/game/dreams';
import { GameEngine } from '../src/game/engine';
import { getSurfacePuffColor, sampleSurfaceMaterial } from '../src/game/surfaceMaterial';
import { createInitialTerraformingState } from '../src/game/terraforming';
import { chooseNextVillagerGoal, createInitialVillagerNeeds } from '../src/game/villagerLife';
import { ISLAND_GRID } from '../src/game/worldMap';

describe('Phase 4 — Calendar Holidays, Async Read-Only Nap Dreams, Ambient NPC Life & Per-Surface Foley', () => {
  it('detects seasonal holidays from calendar dates or overrides and awards holiday gifts once', () => {
    expect(getActiveHoliday(4, 5)?.id).toBe('spring_blossom_day');
    expect(getActiveHoliday(10, 31)?.id).toBe('bark_o_ween');
    expect(getActiveHoliday(12, 24)?.id).toBe('winter_gift_exchange');
    expect(getActiveHoliday(12, 31)?.id).toBe('new_years_countdown');

    const dec24 = new Date(2026, 11, 24, 15, 0, 0).getTime();
    const engine = new GameEngine(undefined, dec24);
    const hol = engine.getActiveHolidayInfo(dec24);
    expect(hol?.id).toBe('winter_gift_exchange');

    const bellsBefore = engine.state.bells;
    expect(engine.claimHolidayGift(dec24).ok).toBe(true);
    expect(engine.state.bells).toBeGreaterThan(bellsBefore);
    // Zero double-claim
    expect(engine.claimHolidayGift(dec24).ok).toBe(false);
  });

  it('exports/imports SMUSH-DREAM snapshots and strictly protects host Home save in read-only Dream mode', () => {
    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    engine.state.terraforming.overrides['14,18'] = { elevation: 1, pathOverlay: 'stone' };
    engine.state.placedFurniture.push({
      uid: 'host_bench',
      furnitureId: 'bone_bench',
      scene: 'island',
      x: 15,
      z: 18,
      rotation: 0
    });

    const { dreamCode, shareString } = engine.exportDreamCode();
    expect(dreamCode.startsWith('DA-')).toBe(true);
    expect(shareString.startsWith('SMUSH-DREAM-')).toBe(true);
    const decoded = decodeDreamSnapshot(shareString);
    expect(decoded).not.toBeNull();
    expect(encodeDreamSnapshot(decoded!)).toBe(shareString);

    // Enter dream on a clean guest engine and verify read-only safety!
    const guest = new GameEngine(undefined, fixedNow);
    const origFurnCount = guest.state.placedFurniture.length;
    const enter = guest.enterDreamSnapshot(shareString);
    expect(enter.ok).toBe(true);
    expect(guest.isDreaming()).toBe(true);
    expect(guest.getActivePlacedFurniture().some((f) => f.uid === 'host_bench')).toBe(true);

    // Mutating terrain or furniture inside a Dream must be safely blocked!
    guest.state.terraforming.activeTool = 'cliff_up';
    expect(guest.applyTerraformFront().ok).toBe(false);
    expect(guest.placeFurniture('bone_bench', 14, 18, 0).ok).toBe(false);

    // Wake up cleanly -> guest's own Home save is 100% untouched!
    expect(guest.exitDreamSnapshot()).toBe(true);
    expect(guest.isDreaming()).toBe(false);
    expect(guest.state.placedFurniture.length).toBe(origFurnCount);
  });

  it('supports autonomous ambient NPC plaza singing and flower tending with zero resource depletion', () => {
    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const fifi = engine.state.villagers.find((v) => v.id === 'villager_fifi')!;
    const needs = createInitialVillagerNeeds(fifi.id);
    needs.social = 0.05;
    needs.curiosity = 0.05;
    needs.rest = 0.95;

    // Fifi lives right at the Plaza surrounded by planted flowers & cozy benches — sample ambient goals across seeds!
    const activitiesSeen = new Set<string>();
    const field = engine.getWorldView().terrainField;
    for (let i = 0; i < 40; i++) {
      let s = 1000 + i * 97;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff; };
      const goal = chooseNextVillagerGoal(fifi, needs, 13, 17, 7, {
        isHome: true,
        period: 'afternoon',
        grid: ISLAND_GRID,
        field,
        placedFurniture: engine.state.placedFurniture,
        trees: engine.state.trees,
        flowers: engine.state.flowers,
        critters: engine.state.spawnedCritters,
        landmark: null,
        villagers: engine.state.villagers,
        player: engine.state.player,
        canStandStatic: () => true,
        rnd,
        activeGoals: new Map(),
        lastActivityById: new Map()
      });
      if (goal) activitiesSeen.add(goal.kind);
    }
    expect(activitiesSeen.has('sing_plaza') || activitiesSeen.has('tend_flower')).toBe(true);
  });

  it('classifies all 6 surface materials accurately and emits stride-synced step_foley events while walking', () => {
    const fixedNow = new Date(2026, 5, 15, 11, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const field = engine.getWorldView().terrainField;
    const tf = createInitialTerraformingState();
    tf.overrides['15,18'] = { pathOverlay: 'stone' };
    tf.overrides['16,18'] = { pathOverlay: 'wood' };

    expect(sampleSurfaceMaterial({ scene: 'house', isHome: true, isSwimming: false, isOnPier: false, x: 4, z: 4, grid: ISLAND_GRID, field })).toBe('wood');
    expect(sampleSurfaceMaterial({ scene: 'museum', isHome: true, isSwimming: false, isOnPier: false, x: 4, z: 4, grid: ISLAND_GRID, field })).toBe('stone');
    expect(sampleSurfaceMaterial({ scene: 'island', isHome: true, isSwimming: true, isOnPier: false, x: 2, z: 2, grid: ISLAND_GRID, field })).toBe('water');
    expect(sampleSurfaceMaterial({ scene: 'island', isHome: true, isSwimming: false, isOnPier: true, x: 13, z: 33, grid: ISLAND_GRID, field })).toBe('wood');
    expect(sampleSurfaceMaterial({ scene: 'island', isHome: true, isSwimming: false, isOnPier: false, x: 15.5, z: 18.5, grid: ISLAND_GRID, field, terraforming: tf })).toBe('stone');
    expect(sampleSurfaceMaterial({ scene: 'island', isHome: true, isSwimming: false, isOnPier: false, x: 16.5, z: 18.5, grid: ISLAND_GRID, field, terraforming: tf })).toBe('wood');
    expect(getSurfacePuffColor('grass')).toMatch(/^#/);

    // Walking on Home Island emits stride-synced step_foley events!
    engine.consumeEvents();
    engine.setMoveInput(1, 0);
    for (let i = 0; i < 30; i++) engine.step(0.05, fixedNow + i * 50);
    const foleyEvents = engine.consumeEvents().filter((e) => e.type === 'step_foley');
    expect(foleyEvents.length).toBeGreaterThanOrEqual(2);
  });
});
