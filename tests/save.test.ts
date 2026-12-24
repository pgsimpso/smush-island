import { describe, expect, it } from 'vitest';
import { addItemToInventory } from '../src/game/economy';
import { GameEngine } from '../src/game/engine';
import { deserializeGameState, serializeGameState } from '../src/game/save';

describe('Save / load / reset serialization round-trip', () => {
  const fixedNow = new Date('2026-06-15T14:30:00').getTime();

  it('round-trips full island progress without losing data', () => {
    const engine = new GameEngine(undefined, fixedNow);

    engine.devGrantBells(4500);
    engine.setPlayerAppearance('brussels_griffon', 'black_tan');
    engine.payLoan(3000);
    addItemToInventory(engine.state, 'ancient_smush_skull', 1);
    engine.donateToMuseum('ancient_smush_skull');
    engine.placeFurniture('fire_hydrant_lamp', 11, 15, 90);
    engine.enterHouse();
    engine.placeFurniture('pug_plushie', 3, 3, 270);
    engine.devFastForwardMinutes(180, fixedNow);

    const raw = serializeGameState(engine.state);
    const restored = deserializeGameState(raw, fixedNow);
    expect(restored).not.toBeNull();
    if (!restored) return;

    expect(restored.bells).toBe(engine.state.bells);
    expect(restored.player.breedId).toBe('brussels_griffon');
    expect(restored.player.coatId).toBe('black_tan');
    expect(restored.loan.houseUpgraded).toBe(true);
    expect(restored.player.scene).toBe('house');
    expect(restored.museumDonations).toContain('ancient_smush_skull');
    expect(restored.clock.offsetMinutes).toBe(180);

    expect(
      restored.placedFurniture.some(
        (f) => f.scene === 'island' && f.furnitureId === 'fire_hydrant_lamp' && f.rotation === 90
      )
    ).toBe(true);
    expect(
      restored.placedFurniture.some(
        (f) => f.scene === 'house' && f.furnitureId === 'pug_plushie' && f.rotation === 270
      )
    ).toBe(true);
  });

  it('handles malformed JSON cleanly and resets state back to defaults', () => {
    expect(deserializeGameState('{bad json', fixedNow)).toBeNull();
    expect(deserializeGameState(JSON.stringify({ version: 999 }), fixedNow)).toBeNull();

    const engine = new GameEngine(undefined, fixedNow);
    engine.devGrantBells(9000);
    engine.setPlayerAppearance('pekingese');
    engine.resetSave(fixedNow);

    expect(engine.state.bells).toBe(500);
    expect(engine.state.player.breedId).toBe('pug');
    expect(engine.state.museumDonations).toHaveLength(0);
    expect(engine.state.loan.houseUpgraded).toBe(false);
  });
});
