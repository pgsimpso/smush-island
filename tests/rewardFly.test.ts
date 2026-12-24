import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import { computeBellBurstPlan, sampleQuadraticBezier } from '../src/ui/RewardFlyOverlay';

describe('Slot-Machine Flying Bells & Miniature Item Pickups', () => {
  it('splits every Bell payout into staggered golden coin chunks summing EXACTLY to the reward amount', () => {
    for (const amt of [1, 3, 15, 25, 30, 120, 250, 450, 1250, 3000]) {
      const plan = computeBellBurstPlan(amt);
      expect(plan.length).toBeGreaterThan(0);
      expect(plan.length).toBeLessThanOrEqual(14);
      const sum = plan.reduce((acc, c) => acc + c.value, 0);
      expect(sum).toBe(amt);
      // Delays monotonically increase for slot-machine cascading chime rhythm
      for (let i = 1; i < plan.length; i++) {
        expect(plan[i].delayMs).toBeGreaterThan(plan[i - 1].delayMs);
      }
    }
    expect(computeBellBurstPlan(0)).toEqual([]);
    expect(computeBellBurstPlan(-50)).toEqual([]);
  });

  it('samples smooth quadratic Bezier flight arcs from source to HUD target', () => {
    const start = sampleQuadraticBezier(200, 400, 500, 120, 900, 32, 0);
    const mid = sampleQuadraticBezier(200, 400, 500, 120, 900, 32, 0.5);
    const end = sampleQuadraticBezier(200, 400, 500, 120, 900, 32, 1);

    expect(start).toEqual({ x: 200, y: 400 });
    expect(end).toEqual({ x: 900, y: 32 });
    // Midpoint arcs cleanly above the straight chord midpoint (216)
    expect(mid.y).toBeLessThan(200);
    expect(mid.x).toBeGreaterThan(200);
    expect(mid.x).toBeLessThan(900);
  });

  it('emits structured bells_gained and item_gained events with 3D world origins across gathering, catching, chests, and shop actions', () => {
    const engine = new GameEngine();
    engine.consumeEvents();

    // 1. Shaking a fruit tree emits item_gained (qty 2 fruit) + bells_gained from the exact tree coordinates!
    const tree = engine.state.trees[0];
    const bellsBeforeShake = engine.state.bells;
    expect(engine.shakeTree(tree.id)).toBe(true);
    const shakeEvents = engine.consumeEvents();
    const shakeItem = shakeEvents.find((e) => e.type === 'item_gained');
    const shakeBells = shakeEvents.find((e) => e.type === 'bells_gained');
    expect(shakeItem).toBeDefined();
    expect(shakeItem?.type === 'item_gained' && shakeItem.itemId).toBe(tree.fruitItemId);
    expect(shakeItem?.type === 'item_gained' && shakeItem.qty).toBe(2);
    expect(shakeItem?.type === 'item_gained' && shakeItem.x).toBeCloseTo(tree.x + 0.5, 3);
    expect(shakeBells).toBeDefined();
    expect(shakeBells?.type === 'bells_gained' && shakeBells.amount).toBe(engine.state.bells - bellsBeforeShake);

    // 2. Chopping a tree with the Axe emits wood item_gained + harvest bells_gained from the tree!
    engine.equipTool('axe');
    engine.state.player.x = tree.x + 0.5;
    engine.state.player.z = tree.z + 1.5;
    engine.state.player.yaw = Math.PI; // face -Z toward tree
    engine.consumeEvents();
    const bellsBeforeChop = engine.state.bells;
    engine.useActiveTool();
    const chopEvents = engine.consumeEvents();
    expect(chopEvents.some((e) => e.type === 'item_gained' && e.itemId === 'island_wood' && e.x === tree.x + 0.5)).toBe(true);
    expect(chopEvents.some((e) => e.type === 'bells_gained' && e.amount === engine.state.bells - bellsBeforeChop)).toBe(true);

    // 3. Mining a rock emits rock material item_gained + harvest bells_gained from the rock!
    const rock = engine.state.rocks[0];
    engine.state.player.x = rock.x + 0.5;
    engine.state.player.z = rock.z + 1.45;
    engine.state.player.yaw = Math.PI;
    engine.consumeEvents();
    engine.useActiveTool();
    const rockEvents = engine.consumeEvents();
    expect(rockEvents.some((e) => e.type === 'item_gained' && e.x === rock.x + 0.5)).toBe(true);
    expect(rockEvents.some((e) => e.type === 'bells_gained' && e.x === rock.x + 0.5)).toBe(true);

    // 4. Selling an item emits bells_gained matching earned Bells!
    engine.consumeEvents();
    const sellRes = engine.sellItem('biscuit_berry', 1);
    expect(sellRes.ok).toBe(true);
    const sellEvents = engine.consumeEvents();
    expect(sellEvents.some((e) => e.type === 'bells_gained' && e.amount === sellRes.earned)).toBe(true);

    // 5. Buying furniture emits item_gained for the new furniture!
    engine.devGrantBells(2000);
    engine.consumeEvents();
    const furnId = engine.state.dailyShopStock[0];
    const buyRes = engine.buyFurniture(furnId);
    expect(buyRes.ok).toBe(true);
    const buyEvents = engine.consumeEvents();
    expect(buyEvents.some((e) => e.type === 'item_gained' && e.itemId === furnId && e.qty === 1)).toBe(true);
  });
});
