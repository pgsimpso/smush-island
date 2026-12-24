import { describe, expect, it } from 'vitest';
import { getGameTime, WorldClock } from '../src/game/clock';
import { consumeToolDurability, TOOL_TIER_SPECS } from '../src/game/crafting';
import { GameEngine } from '../src/game/engine';
import { generateWeeklyMarket, getCurrentBiscuitSellPrice } from '../src/game/market';
import { buildWeeklyVisitorPlan } from '../src/game/visitors';

describe('Phase 2 — WorldClock Bus, 5AM Spawners, Pug Miles+, Biscuit Market, DIY Crafting & Visitors', () => {
  it('emits onHourChange, onDailyReset(05:00), onWeekStart, and onSeasonChange on WorldClock and spawns daily collectibles', () => {
    // Saturday 2026-06-20 04:30 local time -> +1 hour crosses 05:00 AM daily reset!
    const satPreDawn = new Date(2026, 5, 20, 4, 30, 0).getTime();
    const engine = new GameEngine(undefined, satPreDawn);
    const seen = { hour: 0, day: 0, week: 0, season: 0 };
    const clock = new WorldClock(engine.state.clock, satPreDawn);
    clock.on('onHourChange', () => { seen.hour++; });
    clock.on('onDailyReset', () => { seen.day++; });
    clock.on('onWeekStart', () => { seen.week++; });
    clock.on('onSeasonChange', () => { seen.season++; });

    // Advance 1 hour -> 05:30 AM Saturday (triggers hour + daily reset!)
    engine.devAdvanceHours(1, satPreDawn);
    clock.tick(engine.state.clock, satPreDawn);
    expect(seen.hour).toBeGreaterThanOrEqual(1);
    expect(seen.day).toBe(1);
    expect(engine.state.dailyBottle).not.toBeNull();
    expect(engine.state.glowingSpot).not.toBeNull();
    expect(engine.state.digSpots.length).toBeGreaterThanOrEqual(4);

    // Advance 1 day -> Sunday 05:30 AM (triggers week rollover + CKA weekly mailbox delivery!)
    engine.devAdvanceDays(1, satPreDawn);
    clock.tick(engine.state.clock, satPreDawn);
    expect(seen.week).toBe(1);
    expect(engine.state.mailbox.length).toBeGreaterThanOrEqual(1);

    // Shoreline bottle learns a recipe & Glowing Spot -> 3-day Bell-Blossom Tree yields 3x Bells!
    const bottleRecipe = engine.state.dailyBottle!.recipeId;
    expect(engine.pickupShorelineBottle()).toBe(true);
    expect(engine.state.learnedRecipes).toContain(bottleRecipe);

    expect(engine.digGlowingSpot()).toBe(true);
    expect(engine.plantBellTree(1000)).toBe(true);
    expect(engine.state.bellTrees.length).toBe(1);
    for (let i = 0; i < 3; i++) engine.devTriggerDailyReset(satPreDawn);
    expect(engine.state.bellTrees[0].daysRemaining).toBe(0);
    const beforeHarvest = engine.state.bells;
    expect(engine.harvestBellTree(engine.state.bellTrees[0].id)).toBe(true);
    expect(engine.state.bells - beforeHarvest).toBe(3000);
  });

  it('replaces claimed Pug Miles+ micro-tasks immediately, tracks Lifetime Milestones, and redeems Pug Stop rewards', () => {
    const fixedNow = new Date(2026, 5, 16, 10, 0, 0).getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const firstTask = engine.state.dailyTasks[0];
    firstTask.progress = firstTask.target;
    const oldId = firstTask.id;
    const milesBefore = engine.state.taskManager.miles;

    const claim = engine.claimTask(oldId);
    expect(claim.ok).toBe(true);
    expect(engine.state.taskManager.miles).toBeGreaterThan(milesBefore);
    // Immediately replaced with a brand-new rolling task so 5 remain active!
    expect(engine.state.dailyTasks.length).toBe(5);
    expect(engine.state.dailyTasks.some((t) => t.id === oldId)).toBe(false);

    // Lifetime milestone stamp claim
    engine.state.taskManager.milestones.ms_angler.count = 5;
    const msClaim = engine.claimMilestone('ms_angler');
    expect(msClaim.ok).toBe(true);
    expect(engine.state.taskManager.milestones.ms_angler.claimedTier).toBe(1);

    // Redeem Pug Stop Mile Ticket & Storage Boost
    engine.devGrantMiles(2000);
    const prevCap = engine.getStorageStats().capacity;
    expect(engine.redeemPugStop('ps_mile_ticket').ok).toBe(true);
    expect(engine.state.inventory.mile_ticket).toBeGreaterThanOrEqual(1);
    expect(engine.redeemPugStop('ps_storage_boost').ok).toBe(true);
    expect(engine.getStorageStats().capacity).toBe(prevCap + 40);
  });

  it('runs the Biscuit Stalk Market across all 4 archetypes, Sunday-only buying, Mon-Sat selling, and Sunday spoilage', () => {
    for (const arch of ['fluctuating', 'small_spike', 'large_spike', 'decreasing'] as const) {
      const m = generateWeeklyMarket('2026-06-14', 'fluctuating', arch);
      expect(m.halfDayPrices.length).toBe(12);
      expect(m.sundayBuyPrice).toBeGreaterThanOrEqual(90);
      expect(m.sundayBuyPrice).toBeLessThanOrEqual(110);
      if (arch === 'large_spike') {
        expect(Math.max(...m.halfDayPrices)).toBeGreaterThanOrEqual(m.sundayBuyPrice * 2.4);
      }
      if (arch === 'decreasing') {
        expect(m.halfDayPrices[11]).toBeLessThan(m.halfDayPrices[0]);
      }
    }

    // Sunday morning 2026-06-14 09:00 local -> Truffle sells Crisp Biscuits!
    const sundayAm = new Date(2026, 5, 14, 9, 0, 0).getTime();
    const engine = new GameEngine(undefined, sundayAm);
    engine.devGrantBells(3000);
    expect(engine.buyCrispBiscuits(5, sundayAm).ok).toBe(true);
    expect(engine.state.inventory.crisp_biscuits).toBe(5);
    // Cannot sell on Sunday
    expect(engine.sellCrispBiscuits(1, sundayAm).ok).toBe(false);

    // Advance 1 day -> Monday AM -> Barnaby buys at Monday AM quote!
    engine.devAdvanceDays(1, sundayAm);
    const monTime = getGameTime(engine.state.clock, sundayAm);
    const monPrice = getCurrentBiscuitSellPrice(engine.state.market, monTime);
    expect(monPrice).not.toBeNull();
    expect(engine.sellCrispBiscuits(2, sundayAm).ok).toBe(true);
    expect(engine.state.inventory.crisp_biscuits).toBe(3);

    // Advance 7 days -> next Sunday rollover spoils remaining Crisp Biscuits into Soggy Crumbs!
    engine.devAdvanceDays(7, sundayAm);
    expect(engine.state.inventory.crisp_biscuits ?? 0).toBe(0);
    expect(engine.state.inventory.soggy_crumbs).toBe(3);
  });

  it('supports DIY crafting, tiered tool durability zero-softlock fallback, and non-repeating weekly visitor rotation', () => {
    const monAm = new Date(2026, 5, 15, 10, 0, 0).getTime();
    const engine = new GameEngine(undefined, monAm);

    // Craft a Golden Fishing Rod after learning recipe & gathering ingredients
    engine.state.learnedRecipes.push('diy_gold_rod');
    engine.state.inventory.island_wood = 10;
    engine.state.inventory.shiny_nugget = 5;
    expect(engine.craftRecipe('diy_gold_rod').ok).toBe(true);
    expect(engine.state.toolStatus.fishing_rod.tier).toBe('gold');
    expect(engine.state.toolStatus.fishing_rod.durability).toBe(TOOL_TIER_SPECS.gold.maxDurability);

    // Zero-fail-state tool break: wearing durability to 0 gracefully restores a Flimsy spare!
    engine.state.toolStatus.fishing_rod.durability = 1;
    const brk = consumeToolDurability(engine.state.toolStatus, 'fishing_rod');
    expect(brk.broke).toBe(true);
    expect(engine.state.toolStatus.fishing_rod.tier).toBe('flimsy');
    expect(engine.state.toolStatus.fishing_rod.durability).toBe(TOOL_TIER_SPECS.flimsy.maxDurability);

    // Visitor weekly plan guarantees ZERO repeats within the same week & prioritizes unvisited NPCs!
    const week1Plan = buildWeeklyVisitorPlan('2026-06-14', []);
    const week1Values = Object.values(week1Plan);
    expect(new Set(week1Values).size).toBe(week1Values.length);

    // Force Finn, Luna, and Capt. Barnacle loops end-to-end
    engine.devForceVisitor('visitor_finn_art');
    expect(engine.getActiveVisitor(monAm)?.id).toBe('visitor_finn_art');
    expect(engine.state.visitors.artOffers.some((o) => o.isGenuine)).toBe(true);
    engine.devGrantBells(5000);
    const realSlot = engine.state.visitors.artOffers.find((o) => o.isGenuine)!;
    expect(engine.buyArtOffer(realSlot.slotIndex).ok).toBe(true);

    engine.devForceVisitor('visitor_luna_star');
    expect(engine.claimStargazerGift().ok).toBe(true);

    engine.devForceVisitor('visitor_barnacle_sailor');
    expect(engine.acceptSailorQuest()).toBe(true);
    engine.state.inventory.communicator_gear = 3;
    expect(engine.deliverSailorGears().ok).toBe(true);
    expect(engine.state.learnedRecipes).toContain('diy_gold_shovel');
  });
});
