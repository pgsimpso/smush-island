import { describe, expect, it } from 'vitest';
import { CRITTERS } from '../src/data/critters';
import { FURNITURE_BY_ID } from '../src/data/furniture';
import { addItemToInventory, HOME_LOAN_TOTAL, progressDailyTask } from '../src/game/economy';
import { GameEngine } from '../src/game/engine';

describe('Economy, home loan upgrade, museum deduplication, tasks, and day rollover', () => {
  const fixedNow = new Date('2026-06-15T10:00:00').getTime();

  it('handles selling items, buying rotating stock, loan payment, and tent-to-house upgrade', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const startBells = engine.state.bells;

    // Sell 2 starter Biscuit Berries (120 Bells each)
    const sellRes = engine.sellItem('biscuit_berry', 2);
    expect(sellRes.ok).toBe(true);
    expect(sellRes.earned).toBe(240);
    expect(engine.state.bells).toBe(startBells + 240);

    // Buy the first item in today's rotating stock
    engine.devGrantBells(2000);
    const stockedId = engine.state.dailyShopStock[0];
    const price = FURNITURE_BY_ID[stockedId].buyPrice;
    const bellsBeforeBuy = engine.state.bells;
    const buyRes = engine.buyFurniture(stockedId);
    expect(buyRes.ok).toBe(true);
    expect(engine.state.bells).toBe(bellsBeforeBuy - price);
    expect(engine.state.inventory[stockedId]).toBeGreaterThanOrEqual(1);

    // Tent starts un-upgraded and cannot be entered yet
    expect(engine.state.loan.houseUpgraded).toBe(false);
    expect(engine.enterHouse()).toBe(false);

    // Partial payment does not upgrade yet
    engine.devGrantBells(HOME_LOAN_TOTAL);
    const partial = engine.payLoan(1000);
    expect(partial.ok).toBe(true);
    expect(partial.upgradedNow).toBe(false);
    expect(engine.state.loan.houseUpgraded).toBe(false);

    // Paying the remaining balance transitions tent -> enterable cozy house
    const finalPay = engine.payLoan(HOME_LOAN_TOTAL);
    expect(finalPay.ok).toBe(true);
    expect(finalPay.paid).toBe(HOME_LOAN_TOTAL - 1000);
    expect(finalPay.upgradedNow).toBe(true);
    expect(engine.state.loan.houseUpgraded).toBe(true);
    expect(engine.enterHouse()).toBe(true);
    expect(engine.state.player.scene).toBe('house');
  });

  it('deduplicates museum donations and tracks completion from 0/12 to 12/12', () => {
    const engine = new GameEngine(undefined, fixedNow);
    expect(engine.state.museumDonations).toHaveLength(0);

    addItemToInventory(engine.state, 'pug_fish', 2);
    const first = engine.donateToMuseum('pug_fish');
    expect(first.ok).toBe(true);
    expect(first.totalDonated).toBe(1);
    expect(engine.state.inventory.pug_fish).toBe(1);

    // Duplicate donation of the same species is rejected without consuming item
    const dup = engine.donateToMuseum('pug_fish');
    expect(dup.ok).toBe(false);
    expect(engine.state.museumDonations).toHaveLength(1);
    expect(engine.state.inventory.pug_fish).toBe(1);

    // Donate all remaining 11 species
    for (const c of CRITTERS) {
      if (c.id === 'pug_fish') continue;
      addItemToInventory(engine.state, c.id, 1);
      const res = engine.donateToMuseum(c.id);
      expect(res.ok).toBe(true);
    }
    expect(engine.state.museumDonations).toHaveLength(12);
  });

  it('tracks daily checklist task completion and unlocks Bell rewards once', () => {
    const engine = new GameEngine(undefined, fixedNow);
    expect(engine.state.dailyTasks).toHaveLength(5);

    const task = engine.state.dailyTasks[0];
    // Cannot claim before reaching target
    expect(engine.claimTask(task.id).ok).toBe(false);

    progressDailyTask(engine.state, task.kind, task.target);
    const bellsBefore = engine.state.bells;
    const claimed = engine.claimTask(task.id);
    expect(claimed.ok).toBe(true);
    expect(claimed.reward).toBe(task.rewardBells);
    expect(engine.state.bells).toBe(bellsBefore + task.rewardBells);

    // Cannot claim twice
    expect(engine.claimTask(task.id).ok).toBe(false);
  });

  it('rolls over daily shop stock, daily tasks, trees, rocks, and dig spots when advancing days', () => {
    const engine = new GameEngine(undefined, fixedNow);
    const day1Key = engine.state.lastDayKey;
    const day1Tasks = engine.state.dailyTasks.map((t) => t.id);

    // Exhaust a tree, rock, and dig spot on day 1
    engine.state.trees[0].hasFruit = false;
    engine.state.trees[0].woodRemaining = 0;
    engine.state.rocks[0].hitsRemaining = 0;
    engine.state.digSpots[0].dug = true;

    // Advance 1 day via Dev clock
    engine.devAdvanceDays(1, fixedNow);

    expect(engine.state.lastDayKey).not.toBe(day1Key);
    expect(engine.state.dailyTasks.map((t) => t.id)).not.toEqual(day1Tasks);
    expect(engine.state.trees[0].hasFruit).toBe(true);
    expect(engine.state.trees[0].woodRemaining).toBe(3);
    expect(engine.state.rocks[0].hitsRemaining).toBe(3);
    expect(engine.state.digSpots.every((d) => !d.dug)).toBe(true);
  });
});
