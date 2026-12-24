import { describe, expect, it } from 'vitest';
import { CRITTERS } from '../src/data/critters';
import { addItemToInventory, GACHA_SPIN_COST, getDailyHotItemId, getSellUnitPrice, HOME_LOAN_TOTAL } from '../src/game/economy';
import { GameEngine, INTERIOR_STATIONS } from '../src/game/engine';
import { canPlaceFurniture } from '../src/game/placement';
import { deserializeGameState, serializeGameState } from '../src/game/save';
import { ISLAND_BUILDINGS } from '../src/game/worldMap';

describe('Enterable buildings, living interiors, Gacha, 2x Hot Item, Museum milestones, and Joy Bark', () => {
  const fixedNow = new Date('2026-06-15T10:00:00').getTime();

  it('makes the Starter Tent enterable from minute 1, supports Cozy Nap, decor, and migrates furniture on upgrade', () => {
    const engine = new GameEngine(undefined, fixedNow);
    expect(engine.state.loan.houseUpgraded).toBe(false);

    // Walking to the Tent door and interacting enters the Starter Tent!
    const homeDoor = ISLAND_BUILDINGS.find((b) => b.kind === 'player_home')!.doorTile;
    engine.state.player.x = homeDoor.x + 0.5;
    engine.state.player.z = homeDoor.z + 0.5;
    engine.interact(fixedNow);
    expect(engine.state.player.scene).toBe('tent');

    // Place a Pug Plushie inside the Tent
    const placeRes = engine.placeFurniture('pug_plushie', 2, 3, 0);
    expect(placeRes.ok).toBe(true);
    expect(engine.state.placedFurniture.some((f) => f.scene === 'tent' && f.furnitureId === 'pug_plushie')).toBe(true);

    // Cozy Nap on the Tent sleeping mat advances Morning -> Afternoon!
    expect(engine.getTimeInfo(fixedNow).period).toBe('morning');
    engine.state.player.x = INTERIOR_STATIONS.tent.bed.x;
    engine.state.player.z = INTERIOR_STATIONS.tent.bed.z;
    engine.interact(fixedNow);
    expect(engine.getTimeInfo(fixedNow).period).toBe('afternoon');

    // Paying off the Home Loan while inside Tent seamlessly upgrades into Cozy House AND migrates Tent furniture!
    engine.devGrantBells(HOME_LOAN_TOTAL);
    const paid = engine.payLoan(HOME_LOAN_TOTAL);
    expect(paid.ok).toBe(true);
    expect(paid.upgradedNow).toBe(true);
    expect(engine.state.player.scene).toBe('house');
    expect(engine.state.placedFurniture.some((f) => f.scene === 'house' && f.furnitureId === 'pug_plushie')).toBe(true);
    expect(engine.state.placedFurniture.some((f) => f.scene === 'tent')).toBe(false);

    // Exit back outside the front door
    engine.exitBuilding();
    expect(engine.state.player.scene).toBe('island');
  });

  it('enters buildings on intentional push into a door (never on walk-by) and exits smoothly when pushing out the exit mat', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const homeDoor = ISLAND_BUILDINGS.find((b) => b.kind === 'player_home')!.doorTile;
    const p = engine.state.player;

    // 1. Strolling sideways past the front door MUST NOT accidentally grab Pip inside!
    p.x = homeDoor.x - 0.5;
    p.z = homeDoor.z + 0.35;
    engine.setMoveInput(1, 0);
    for (let i = 0; i < 16; i++) engine.step(0.05, fixedNow);
    expect(p.scene).toBe('island');

    // 2. Brief bump (< 0.15s) into the door MUST NOT prematurely trigger entry
    p.x = homeDoor.x + 0.5;
    p.z = homeDoor.z + 0.35;
    engine.setMoveInput(0, -1);
    for (let i = 0; i < 2; i++) engine.step(0.05, fixedNow);
    expect(p.scene).toBe('island');

    // 3. Continuing to push intentionally straight into the door enters the Tent!
    for (let i = 0; i < 6; i++) engine.step(0.05, fixedNow);
    expect(p.scene).toBe('tent');

    // 4. Post-entry cooldown prevents immediate bounce, then walking South onto the exit mat & pushing out exits cleanly!
    engine.setMoveInput(0, 1);
    for (let i = 0; i < 26; i++) engine.step(0.05, fixedNow); // walk down to exit mat + 0.22s push
    expect(p.scene).toBe('island');
  });

  it('makes Smush Mart enterable with 3D display buys, 2x Daily Hot Item, and Mystery Gacha Machine', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const shopDoor = ISLAND_BUILDINGS.find((b) => b.kind === 'shop')!.doorTile;
    engine.state.player.x = shopDoor.x + 0.5;
    engine.state.player.z = shopDoor.z + 0.5;
    engine.interact(fixedNow);
    expect(engine.state.player.scene).toBe('shop');

    // Cannot place player furniture inside the Shop
    expect(canPlaceFurniture(engine.state, 'shop', 'pug_plushie', 3, 5, 0).ok).toBe(false);

    // 2x Daily Hot Item sells for double price!
    const hotId = getDailyHotItemId(engine.state.lastDayKey);
    const { price, isHot } = getSellUnitPrice(hotId, engine.state.lastDayKey);
    expect(isHot).toBe(true);
    addItemToInventory(engine.state, hotId, 1);
    const sold = engine.sellItem(hotId, 1);
    expect(sold.ok).toBe(true);
    expect(sold.earned).toBe(price);

    // Buy furniture straight off pedestal 0
    engine.devGrantBells(3000);
    const slot0Id = engine.state.dailyShopStock[0];
    const bought = engine.buyShopDisplay(0);
    expect(bought.ok).toBe(true);
    expect(engine.state.inventory[slot0Id]).toBeGreaterThanOrEqual(1);

    // Spin the Mystery Gacha Machine (250 Bells)
    const bellsBefore = engine.state.bells;
    const spin = engine.spinGacha();
    expect(spin.ok).toBe(true);
    expect(engine.state.gachaSpinsToday).toBe(1);
    if (spin.itemId) {
      expect(engine.state.bells).toBe(bellsBefore - GACHA_SPIN_COST);
      expect(engine.state.inventory[spin.itemId]).toBeGreaterThanOrEqual(1);
    } else {
      expect(engine.state.bells).toBeGreaterThan(bellsBefore);
    }

    engine.exitBuilding();
    expect(engine.state.player.scene).toBe('island');
  });

  it('makes Smush Museum enterable with inspectable wings and awards milestone Bell bonuses', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const musDoor = ISLAND_BUILDINGS.find((b) => b.kind === 'museum')!.doorTile;
    engine.state.player.x = musDoor.x + 0.5;
    engine.state.player.z = musDoor.z + 0.5;
    engine.interact(fixedNow);
    expect(engine.state.player.scene).toBe('museum');
    expect(canPlaceFurniture(engine.state, 'museum', 'pug_plushie', 5, 5, 0).ok).toBe(false);

    // Donating 3 distinct critters unlocks the 3-exhibit Junior Curator milestone (+400 Bells)!
    const bellsStart = engine.state.bells;
    for (const c of CRITTERS.slice(0, 3)) {
      addItemToInventory(engine.state, c.id, 1);
      expect(engine.donateToMuseum(c.id).ok).toBe(true);
    }
    expect(engine.state.museumMilestonesClaimed).toContain(3);
    expect(engine.state.bells).toBe(bellsStart + 400);

    // Inspect Aquarium wing produces a curator fact toast
    engine.consumeEvents();
    engine.state.player.x = INTERIOR_STATIONS.museum.aquarium.x;
    engine.state.player.z = INTERIOR_STATIONS.museum.aquarium.z;
    engine.interact(fixedNow);
    const evs = engine.consumeEvents();
    expect(evs.some((e) => e.type === 'toast' && e.message.includes('Aquarium'))).toBe(true);
  });

  it('supports Joy Bark emote raising villager friendship hearts, gifting Bells, and persisting across save/load', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const winston = engine.state.villagers.find((v) => v.id === 'villager_winston')!;
    engine.state.player.x = winston.x + 1.2;
    engine.state.player.z = winston.z;
    const bellsBefore = engine.state.bells;

    const first = engine.triggerJoyBark();
    expect(first.cheeredCount).toBeGreaterThanOrEqual(1);
    expect(engine.state.friendships.villager_winston).toBe(1);
    expect(engine.state.bells).toBeGreaterThan(bellsBefore);

    // Barking a second time on the same day still cheers happily without double-gifting
    const bellsAfterFirst = engine.state.bells;
    const second = engine.triggerJoyBark();
    expect(second.cheeredCount).toBeGreaterThanOrEqual(1);
    expect(second.giftBells).toBe(0);
    expect(engine.state.bells).toBe(bellsAfterFirst);

    // Friendship & milestones survive save/load round-trip
    const restored = deserializeGameState(serializeGameState(engine.state), fixedNow);
    expect(restored?.friendships.villager_winston).toBe(1);
    expect(restored?.barkedToday).toContain('villager_winston');
  });
});
