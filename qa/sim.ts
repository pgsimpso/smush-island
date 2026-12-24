import fs from 'node:fs';
import path from 'node:path';
import { CRITTERS_BY_ID } from '../src/data/critters';
import { FLOWER_SPECIES } from '../src/data/flowers';
import { DIY_RECIPES } from '../src/data/recipes';
import { createSeededRng } from '../src/game/clock';
import { canCraftRecipe } from '../src/game/crafting';
import { GameEngine } from '../src/game/engine';
import { deserializeGameState, serializeGameState } from '../src/game/save';
import type { GameState } from '../src/game/worldMap';

type PersonaId = 'rusher' | 'collector' | 'casual';

interface AnomalyRecord {
  persona: PersonaId;
  day: number;
  category: 'nan_or_negative' | 'persistence' | 'daily_reset' | 'stall' | 'exploit' | 'visitor_repeat' | 'tool_softlock';
  detail: string;
  reproCmd: string;
}

interface DaySnapshotRow {
  day: number;
  date: string;
  dayOfWeek: string;
  played: boolean;
  bells: number;
  miles: number;
  homeTier: number;
  loanLeft: number;
  exhibits: number;
  recipes: number;
  flowers: number;
  stars: number;
  visitor: string;
  notes: string;
}

const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function parseArgs() {
  let seed = 4242;
  let days = 30;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--seed=')) seed = Number(arg.slice('--seed='.length)) || 4242;
    else if (arg.startsWith('--days=')) days = Math.max(1, Math.min(90, Number(arg.slice('--days='.length)) || 30));
  }
  return { seed, days };
}

function findNonFinitePaths(obj: unknown, prefix = 'state', out: string[] = []): string[] {
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) out.push(`${prefix}=${String(obj)}`);
    return out;
  }
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) findNonFinitePaths(obj[i], `${prefix}[${i}]`, out);
  } else {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      findNonFinitePaths(v, `${prefix}.${k}`, out);
    }
  }
  return out;
}

function sumInventory(inv: Record<string, number>): number {
  return Object.values(inv).reduce((a, b) => a + b, 0);
}

/**
 * Simulates a single fishing attempt using the real engine cast -> step -> bite -> reel state machine!
 */
function playFishingSession(engine: GameEngine, simNow: number, maxCasts: number): number {
  let caught = 0;
  const p = engine.state.player;
  engine.equipTool('fishing_rod');
  for (let c = 0; c < maxCasts; c++) {
    // Position Pip on the west bank of the Home river facing +X straight into water
    p.scene = 'island';
    p.x = 15.6;
    p.z = 19.5 + (c % 3) * 1.4;
    p.y = 0;
    p.yaw = Math.PI * 0.5;
    engine.useActiveTool(simNow);
    if (engine.state.fishing.phase === 'idle') continue;
    for (let stepIdx = 0; stepIdx < 240; stepIdx++) {
      engine.step(0.05, simNow);
      if (engine.state.fishing.phase === 'biting') {
        engine.useActiveTool(simNow);
        caught++;
        break;
      }
      if (engine.state.fishing.phase === 'idle') break;
    }
    if (engine.state.fishing.phase !== 'idle') engine.cancelFishing();
  }
  return caught;
}

/**
 * Walks directly up to active land/air critters and nets them via real engine.useActiveTool().
 */
function playBugCatchingSession(engine: GameEngine, simNow: number, maxAttempts: number): number {
  let caught = 0;
  const p = engine.state.player;
  engine.equipTool('critter_net');
  for (let i = 0; i < maxAttempts; i++) {
    const land = engine.state.spawnedCritters.find((c) => c.category === 'land_air' && c.y < 1.2);
    if (!land) break;
    p.scene = 'island';
    p.x = land.x - 0.9;
    p.z = land.z;
    p.y = 0;
    p.yaw = Math.PI * 0.5;
    engine.setMoveModifiers({ creep: true });
    const invBefore = sumInventory(engine.state.inventory);
    engine.useActiveTool(simNow);
    engine.setMoveModifiers({ creep: false });
    for (let k = 0; k < 14; k++) engine.step(0.05, simNow);
    if (sumInventory(engine.state.inventory) > invBefore) caught++;
  }
  return caught;
}

/**
 * Harvests wood/fruit from trees, mines rocks, and digs all buried daily dig spots using real engine tools.
 */
function playForageAndDig(engine: GameEngine, simNow: number, treeLimit: number, rockLimit: number, digAll: boolean): void {
  const p = engine.state.player;
  p.scene = 'island';

  // Trees: shake for fruit + chop with axe
  let treesDone = 0;
  for (const tr of engine.state.trees) {
    if (treesDone >= treeLimit) break;
    if (tr.z < 10) continue; // stay on lower meadow for clean approach
    p.x = tr.x + 0.5;
    p.z = tr.z + 1.35;
    p.y = 0;
    p.yaw = Math.PI;
    engine.equipTool('axe');
    for (let h = 0; h < 3; h++) {
      engine.useActiveTool(simNow);
      for (let k = 0; k < 14; k++) engine.step(0.05, simNow);
    }
    treesDone++;
  }

  // Rocks: strike with shovel
  let rocksDone = 0;
  for (const rk of engine.state.rocks) {
    if (rocksDone >= rockLimit) break;
    if (rk.z < 10) continue;
    p.x = rk.x + 0.5;
    p.z = rk.z + 1.3;
    p.y = 0;
    p.yaw = Math.PI;
    engine.equipTool('shovel');
    for (let h = 0; h < 3; h++) {
      engine.useActiveTool(simNow);
      for (let k = 0; k < 15; k++) engine.step(0.05, simNow);
    }
    rocksDone++;
  }

  // Buried fossils
  if (digAll) {
    engine.equipTool('shovel');
    for (const sp of engine.state.digSpots) {
      if (sp.dug || sp.z < 10) continue;
      p.x = sp.x + 0.5;
      p.z = sp.z + 1.1;
      p.y = 0;
      p.yaw = Math.PI;
      engine.useActiveTool(simNow);
      for (let k = 0; k < 15; k++) engine.step(0.05, simNow);
    }
  }
}

function claimAllReadyTasksAndMail(engine: GameEngine): number {
  let claimed = 0;
  for (const t of [...engine.state.dailyTasks]) {
    if (!t.claimed && t.progress >= t.target) {
      if (engine.claimTask(t.id).ok) claimed++;
    }
  }
  for (const ms of Object.values(engine.state.taskManager.milestones)) {
    if (engine.claimMilestone(ms.id).ok) claimed++;
  }
  for (const m of engine.state.mailbox) {
    if (!m.claimed && engine.claimMailboxLetter(m.id).ok) claimed++;
  }
  return claimed;
}

function handleDailyCollectibles(engine: GameEngine, plantBellTrees: boolean): void {
  if (engine.state.dailyBottle && !engine.state.dailyBottle.picked) {
    engine.pickupShorelineBottle();
  }
  if (engine.state.glowingSpot && !engine.state.glowingSpot.dug) {
    engine.digGlowingSpot();
    if (plantBellTrees && engine.state.bells >= 1000) {
      engine.plantBellTree(1000);
    }
  }
  for (const bt of engine.state.bellTrees) {
    if (!bt.harvested && bt.daysRemaining <= 0) {
      engine.harvestBellTree(bt.id);
    }
  }
}

function runPersonaSimulation(
  persona: PersonaId,
  baseSeed: number,
  days: number,
  reportsDir: string
): { rows: DaySnapshotRow[]; anomalies: AnomalyRecord[]; finalState: GameState } {
  // Start Sunday 2026-06-14 at 09:00 AM local so Week 1 starts cleanly on Sunday AM!
  const startNow = new Date(2026, 5, 14, 9, 0, 0).getTime();
  const personaOffset = persona === 'rusher' ? 101 : persona === 'collector' ? 202 : 303;
  const personaSeed = baseSeed + personaOffset;
  const reproCmd = `npm run qa:sim -- --seed=${baseSeed} --days=${days}`;
  const saveFile = path.join(reportsDir, `.sim-save-${persona}.json`);

  let engine = new GameEngine(undefined, startNow, personaSeed);
  const rows: DaySnapshotRow[] = [];
  const anomalies: AnomalyRecord[] = [];
  const weekVisitors = new Map<string, Set<string>>();

  const addAnomaly = (day: number, category: AnomalyRecord['category'], detail: string) => {
    anomalies.push({ persona, day, category, detail, reproCmd });
  };

  for (let day = 1; day <= days; day++) {
    const time = engine.getTimeInfo(startNow);
    const played = persona !== 'casual' || day === 1 || (day - 1) % 3 === 0;
    const notes: string[] = [];

    const before = {
      bells: engine.state.bells,
      miles: engine.state.taskManager.miles,
      loanPaid: engine.state.loan.paidAmount,
      homeTier: engine.state.homeTier,
      exhibits: engine.state.museumDonations.length + engine.state.collection.artDonations.length,
      recipes: engine.state.learnedRecipes.length,
      flowers: engine.state.flowers.length,
      recruits: engine.state.recruitedVillagers.length,
      tasksClaimed: 0
    };

    // Track weekly Mon-Sat visiting NPC uniqueness
    const activeVis = engine.getActiveVisitor(startNow);
    if (activeVis && time.dayOfWeek >= 1 && time.dayOfWeek <= 6 && activeVis.inWeeklyPool) {
      const set = weekVisitors.get(time.weekKey) ?? new Set<string>();
      if (set.has(activeVis.id)) {
        addAnomaly(day, 'visitor_repeat', `Weekly pool visitor "${activeVis.id}" repeated within week ${time.weekKey} (${time.islandDayKey}).`);
      }
      set.add(activeVis.id);
      weekVisitors.set(time.weekKey, set);
    }

    if (played) {
      handleDailyCollectibles(engine, persona !== 'casual' || day <= 15);

      if (persona === 'rusher') {
        // Rusher: grind fish + bugs + forage, play Biscuit Market aggressively, sell everything, pay loans ASAP!
        playFishingSession(engine, startNow, 5);
        playBugCatchingSession(engine, startNow, 4);
        playForageAndDig(engine, startNow, 4, 3, true);

        // Sunday AM: invest up to 40% of Bells in Crisp Biscuits
        const mkt = engine.getBiscuitMarketInfo(startNow);
        if (mkt.isSundayOpen && engine.state.bells >= mkt.sundayBuyPrice * 4) {
          const buyQty = Math.min(20, Math.floor((engine.state.bells * 0.4) / mkt.sundayBuyPrice));
          if (buyQty > 0 && engine.buyCrispBiscuits(buyQty, startNow).ok) {
            notes.push(`Bought ${buyQty} biscuits @${mkt.sundayBuyPrice}`);
          }
        } else if (mkt.heldCount > 0 && mkt.currentSellPrice !== null) {
          // Sell if profit >= 15% OR Friday/Saturday safety exit
          if (mkt.currentSellPrice >= mkt.heldAvgBuyPrice * 1.15 || mkt.dayOfWeek >= 5) {
            const sold = engine.sellCrispBiscuits(mkt.heldCount, startNow);
            if (sold.ok) notes.push(`Sold biscuits +${sold.earned}🔔`);
          }
        }

        // Sell gathered critters, berries, wood, pebbles, fossils, and soggy crumbs
        for (const [itemId, qty] of Object.entries({ ...engine.state.inventory })) {
          if (itemId === 'crisp_biscuits' || itemId === 'mile_ticket' || qty <= 0) continue;
          engine.sellItem(itemId, qty);
        }

        before.tasksClaimed += claimAllReadyTasksAndMail(engine);

        // Pay down active interest-free loan & immediately enroll in next expansion tier!
        const rem = Math.max(0, engine.state.loan.totalAmount - engine.state.loan.paidAmount);
        if (rem > 0 && engine.state.bells > 0) {
          const pay = engine.payLoan(Math.min(rem, engine.state.bells));
          if (pay.upgradedNow) notes.push(`Upgraded -> Tier ${engine.state.homeTier}`);
        }
        if (engine.state.loan.paidAmount >= engine.state.loan.totalAmount && engine.state.homeTier < 4) {
          if (engine.startNextHomeExpansion().ok) notes.push(`Started Tier ${engine.state.homeTier + 1} loan`);
        }
      } else if (persona === 'collector') {
        // Collector: donate critters/fossils/art, craft learned recipes, plant & water flowers, recruit neighbors!
        playFishingSession(engine, startNow, 4);
        playBugCatchingSession(engine, startNow, 4);
        playForageAndDig(engine, startNow, 3, 3, true);

        // Donate every undonated critter/fossil in pockets
        for (const id of Object.keys({ ...engine.state.inventory })) {
          if (CRITTERS_BY_ID[id] && !engine.state.museumDonations.includes(id)) {
            if (engine.donateToMuseum(id).ok) notes.push(`Donated ${id}`);
          }
        }

        // Interact with daily visitor loops (Finn genuine art, Luna gift, K.K. Snort concert)
        if (activeVis?.loopKind === 'art_dealer') {
          const genuine = engine.state.visitors.artOffers.find((o) => !o.bought && o.isGenuine);
          if (genuine && engine.buyArtOffer(genuine.slotIndex).ok) {
            if (engine.donateArt(genuine.artId).ok) notes.push(`Art Wing +${genuine.artId}`);
          }
        } else if (activeVis?.loopKind === 'stargazer' && !engine.state.visitors.stargazerGiftedToday) {
          engine.claimStargazerGift();
        } else if (activeVis?.loopKind === 'saturday_concert') {
          engine.claimConcertRecord(startNow);
        }

        // Craft any newly craftable DIY recipe (prioritizing tools & decor!)
        for (const rec of DIY_RECIPES) {
          if (canCraftRecipe(engine.state, rec.id).ok) {
            if (engine.craftRecipe(rec.id).ok) {
              notes.push(`Crafted ${rec.id}`);
              break;
            }
          }
        }

        // Water existing flowers + occasionally buy & plant a new flower seed!
        engine.equipTool('watering_can');
        for (const fl of engine.state.flowers.slice(0, 6)) {
          engine.state.player.scene = 'island';
          engine.state.player.x = fl.x + 0.5;
          engine.state.player.z = fl.z + 1.1;
          engine.state.player.yaw = Math.PI;
          engine.waterFrontFlower();
        }
        if (day % 3 === 1 && engine.state.bells >= 200) {
          const sp = FLOWER_SPECIES[day % FLOWER_SPECIES.length];
          if (engine.buyShopSeed(sp.id, 1).ok) {
            engine.state.player.x = 10.5 + (day % 5);
            engine.state.player.z = 19.5;
            engine.state.player.yaw = Math.PI;
            engine.plantFlowerSeed(sp.id);
          }
        }

        // Mystery Island villager recruitment when housing plot is open!
        if (day % 5 === 0 && engine.hasOpenHousingPlot()) {
          engine.flyToMysteryIsland(startNow);
          const world = engine.getWorldView();
          const camper = Array.from(world.npcDefs.values()).find((n) => n.recruitable);
          if (camper && engine.inviteMysteryVillager(camper.id).ok) {
            notes.push(`Recruited ${camper.name}`);
          }
          engine.flyHome(startNow);
        }

        // Sell spare duplicates (keeping crafting wood/clay/pebbles/nuggets)
        for (const [itemId, qty] of Object.entries({ ...engine.state.inventory })) {
          if (['island_wood', 'smooth_pebble', 'cozy_clay', 'shiny_nugget', 'mile_ticket'].includes(itemId)) continue;
          if (CRITTERS_BY_ID[itemId] && engine.state.museumDonations.includes(itemId) && qty > 0) {
            engine.sellItem(itemId, qty);
          }
        }

        before.tasksClaimed += claimAllReadyTasksAndMail(engine);
      } else {
        // Casual: ~10 minutes of cozy play every 3rd day (light fishing, 1-2 trees, watering, selling extras, claiming mail/tasks)
        playFishingSession(engine, startNow, 2);
        playBugCatchingSession(engine, startNow, 2);
        playForageAndDig(engine, startNow, 1, 1, false);
        for (let k = 0; k < 20; k++) engine.step(0.05, startNow);

        for (const [itemId, qty] of Object.entries({ ...engine.state.inventory })) {
          if (CRITTERS_BY_ID[itemId] && !engine.state.museumDonations.includes(itemId)) {
            engine.donateToMuseum(itemId);
          } else if (itemId === 'biscuit_berry' || itemId === 'peanut_pear' || (CRITTERS_BY_ID[itemId] && qty > 0)) {
            engine.sellItem(itemId, qty);
          }
        }
        before.tasksClaimed += claimAllReadyTasksAndMail(engine);
        const rem = Math.max(0, engine.state.loan.totalAmount - engine.state.loan.paidAmount);
        if (rem > 0 && engine.state.bells >= 500) {
          engine.payLoan(Math.min(rem, 500));
        }
      }

      // Meaningful progress assertion on played days
      const afterExhibits = engine.state.museumDonations.length + engine.state.collection.artDonations.length;
      const madeProgress =
        engine.state.bells !== before.bells ||
        engine.state.taskManager.miles > before.miles ||
        engine.state.loan.paidAmount > before.loanPaid ||
        engine.state.homeTier > before.homeTier ||
        afterExhibits > before.exhibits ||
        engine.state.learnedRecipes.length > before.recipes ||
        engine.state.flowers.length > before.flowers ||
        engine.state.recruitedVillagers.length > before.recruits ||
        before.tasksClaimed > 0;

      if (!madeProgress) {
        addAnomaly(day, 'stall', `No measurable progression on active play day ${day} (${time.islandDayKey}).`);
      }

      // Exploit sanity check: single-day net Bell jump > 60,000 without big biscuit payout
      const netBellGain = engine.state.bells - before.bells;
      if (netBellGain > 60_000) {
        addAnomaly(day, 'exploit', `Suspicious single-day Bell surge of +${netBellGain.toLocaleString()} Bells on day ${day}.`);
      }
    }

    // State hygiene checks: NaN / Infinity / negative values / broken tool softlocks
    const badNumbers = findNonFinitePaths(engine.state);
    if (badNumbers.length > 0) {
      addAnomaly(day, 'nan_or_negative', `Non-finite numbers detected: ${badNumbers.slice(0, 5).join(', ')}`);
    }
    if (engine.state.bells < 0 || engine.state.taskManager.miles < 0) {
      addAnomaly(day, 'nan_or_negative', `Negative currency: bells=${engine.state.bells}, miles=${engine.state.taskManager.miles}`);
    }
    for (const [k, q] of Object.entries(engine.state.inventory)) {
      if (q < 0) addAnomaly(day, 'nan_or_negative', `Negative inventory count for ${k}: ${q}`);
    }
    for (const [tid, ts] of Object.entries(engine.state.toolStatus)) {
      if (ts.durability <= 0) {
        addAnomaly(day, 'tool_softlock', `Tool "${tid}" left at durability=${ts.durability} instead of zero-softlock Flimsy spare!`);
      }
    }

    const rating = engine.getIslandRating();
    rows.push({
      day,
      date: time.islandDayKey,
      dayOfWeek: DOW_NAMES[time.dayOfWeek],
      played,
      bells: engine.state.bells,
      miles: engine.state.taskManager.miles,
      homeTier: engine.state.homeTier,
      loanLeft: Math.max(0, engine.state.loan.totalAmount - engine.state.loan.paidAmount),
      exhibits: engine.state.museumDonations.length + engine.state.collection.artDonations.length,
      recipes: engine.state.learnedRecipes.length,
      flowers: engine.state.flowers.length,
      stars: rating.stars,
      visitor: activeVis ? activeVis.name : '—',
      notes: notes.join('; ') || (played ? 'Active routine' : 'Skipped day')
    });

    if (day === days) break;

    // Advance across the 05:00 AM daily reset boundary & force full Save-to-Disk -> Reload!
    const prevDayKey = engine.state.lastDayKey;
    const prevWeekKey = engine.state.lastWeekKey;
    const prevBiscuits = engine.state.inventory.crisp_biscuits ?? 0;
    const prevPurchaseWeek = engine.state.market.heldPurchaseWeekKey;
    const prevMailCount = engine.state.mailbox.length;

    // Trigger 5:00 AM daily reset cleanly via real engine devTriggerDailyReset() (advances to next morning 05:00)
    // and then advance 4 hours to 09:00 AM so Truffle / shops / AM market prices are active!
    engine.devTriggerDailyReset(startNow);
    engine.devAdvanceHours(4, startNow);

    const nextTime = engine.getTimeInfo(startNow);
    if (engine.state.lastDayKey === prevDayKey) {
      addAnomaly(day + 1, 'daily_reset', `lastDayKey failed to roll over across 5:00 AM reset (stuck on ${prevDayKey}).`);
    }
    if (!engine.state.dailyBottle || engine.state.dailyBottle.picked) {
      addAnomaly(day + 1, 'daily_reset', 'Shoreline DIY Recipe Bottle failed to respawn fresh at 5:00 AM.');
    }
    if (!engine.state.glowingSpot || engine.state.glowingSpot.dug) {
      addAnomaly(day + 1, 'daily_reset', 'Daily Glowing Bell-Spot failed to respawn fresh at 5:00 AM.');
    }
    if (engine.state.digSpots.filter((d) => !d.dug).length < 4) {
      addAnomaly(day + 1, 'daily_reset', `Expected >=4 fresh dig spots after 5:00 AM reset, got ${engine.state.digSpots.filter((d) => !d.dug).length}.`);
    }
    if (engine.state.dailyShopStock.length === 0) {
      addAnomaly(day + 1, 'daily_reset', 'dailyShopStock was empty after 5:00 AM reset.');
    }
    if (engine.state.trees.some((t) => !t.hasFruit || t.woodRemaining !== 3)) {
      addAnomaly(day + 1, 'daily_reset', 'Not all trees restocked fruit & woodRemaining=3 at 5:00 AM.');
    }
    if (engine.state.rocks.some((r) => r.hitsRemaining !== 3)) {
      addAnomaly(day + 1, 'daily_reset', 'Not all rocks restocked hitsRemaining=3 at 5:00 AM.');
    }
    if (nextTime.weekKey !== prevWeekKey) {
      if (prevBiscuits > 0 && prevPurchaseWeek && prevPurchaseWeek !== nextTime.weekKey) {
        if ((engine.state.inventory.crisp_biscuits ?? 0) > 0) {
          addAnomaly(day + 1, 'daily_reset', `Prior-week Crisp Biscuits failed to spoil on Sunday 5:00 AM rollover!`);
        }
      }
      if (engine.state.mailbox.length <= prevMailCount) {
        addAnomaly(day + 1, 'daily_reset', `Weekly Sunday CKA Mailbox report failed to arrive for week ${nextTime.weekKey}.`);
      }
      if (engine.state.market.halfDayPrices.length !== 12) {
        addAnomaly(day + 1, 'daily_reset', `Weekly Biscuit Market missing 12 AM/PM price slots.`);
      }
    }

    // Force full JSON Save-to-Disk -> Read-from-Disk -> Reload!
    const preSaveSig = {
      bells: engine.state.bells,
      miles: engine.state.taskManager.miles,
      homeTier: engine.state.homeTier,
      loanPaid: engine.state.loan.paidAmount,
      loanTotal: engine.state.loan.totalAmount,
      donations: engine.state.museumDonations.length,
      artDonations: engine.state.collection.artDonations.length,
      recipes: engine.state.learnedRecipes.length,
      flowers: engine.state.flowers.length,
      bellTrees: engine.state.bellTrees.length,
      mail: engine.state.mailbox.length,
      invTotal: sumInventory(engine.state.inventory),
      lastDayKey: engine.state.lastDayKey,
      marketArch: engine.state.market.archetype
    };
    const rawJson = serializeGameState(engine.state);
    fs.writeFileSync(saveFile, rawJson, 'utf8');
    const diskJson = fs.readFileSync(saveFile, 'utf8');
    const reloaded = deserializeGameState(diskJson, startNow);
    if (!reloaded) {
      addAnomaly(day + 1, 'persistence', 'deserializeGameState() returned null after saving to disk!');
    } else {
      const rngForDay = createSeededRng(personaSeed + day * 7919);
      engine = new GameEngine(reloaded, startNow, Math.floor(rngForDay() * 0xffffffff));
      const postSaveSig = {
        bells: engine.state.bells,
        miles: engine.state.taskManager.miles,
        homeTier: engine.state.homeTier,
        loanPaid: engine.state.loan.paidAmount,
        loanTotal: engine.state.loan.totalAmount,
        donations: engine.state.museumDonations.length,
        artDonations: engine.state.collection.artDonations.length,
        recipes: engine.state.learnedRecipes.length,
        flowers: engine.state.flowers.length,
        bellTrees: engine.state.bellTrees.length,
        mail: engine.state.mailbox.length,
        invTotal: sumInventory(engine.state.inventory),
        lastDayKey: engine.state.lastDayKey,
        marketArch: engine.state.market.archetype
      };
      for (const key of Object.keys(preSaveSig) as (keyof typeof preSaveSig)[]) {
        if (preSaveSig[key] !== postSaveSig[key]) {
          addAnomaly(day + 1, 'persistence', `Field "${key}" drifted across 5:00 AM save/reload: before=${String(preSaveSig[key])}, after=${String(postSaveSig[key])}`);
        }
      }
    }
  }

  try { fs.rmSync(saveFile, { force: true }); } catch { /* ignore */ }
  return { rows, anomalies, finalState: engine.state };
}

function main() {
  const { seed, days } = parseArgs();
  const reportsDir = path.resolve(process.cwd(), 'qa-reports');
  fs.mkdirSync(reportsDir, { recursive: true });

  const startedAt = Date.now();
  const personas: PersonaId[] = ['rusher', 'collector', 'casual'];
  const results = personas.map((p) => ({ persona: p, ...runPersonaSimulation(p, seed, days, reportsDir) }));
  const allAnomalies = results.flatMap((r) => r.anomalies);
  const elapsedMs = Date.now() - startedAt;

  const lines: string[] = [
    '# Smush Island — 30-Day Headless 5:00 AM Reset & Economy Simulation Report',
    '',
    `- **Seed:** \`${seed}\``,
    `- **Simulated Days per Persona:** ${days}`,
    `- **Execution Time:** ${elapsedMs} ms`,
    `- **Total Anomalies Flagged:** **${allAnomalies.length}**`,
    `- **Reproduce:** \`npm run qa:sim -- --seed=${seed} --days=${days}\``,
    '',
    '## Executive Persona Summary',
    '',
    '| Persona | Final Bells | Final Pug Miles | Home Tier | Museum Exhibits | Learned Recipes | Flowers | Island Stars | Recruits | Anomalies |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
  ];

  for (const r of results) {
    const last = r.rows[r.rows.length - 1];
    lines.push(
      `| **${r.persona}** | ${last.bells.toLocaleString()} | ${last.miles.toLocaleString()} | Tier ${last.homeTier} | ${last.exhibits} | ${last.recipes} | ${last.flowers} | ${last.stars}★ | ${r.finalState.recruitedVillagers.length} | ${r.anomalies.length} |`
    );
  }

  lines.push('', '## Flagged Anomalies', '');
  if (allAnomalies.length === 0) {
    lines.push('No anomalies detected across all 3 personas, 5:00 AM daily resets, Sunday weekly rollovers, and disk save/reload cycles.');
  } else {
    lines.push('| Persona | Day | Category | Detail | Repro Command |', '|---|---:|---|---|---|');
    for (const a of allAnomalies) {
      lines.push(`| ${a.persona} | ${a.day} | \`${a.category}\` | ${a.detail.replaceAll('|', '\\|')} | \`${a.reproCmd}\` |`);
    }
  }

  for (const r of results) {
    lines.push(
      '',
      `## Day-by-Day Progression: ${r.persona.toUpperCase()}`,
      '',
      '| Day | Date | DOW | Played | Bells | Miles | Tier | Loan Left | Exhibits | DIYs | Flowers | Stars | Visitor | Notes |',
      '|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|'
    );
    for (const row of r.rows) {
      lines.push(
        `| ${row.day} | ${row.date} | ${row.dayOfWeek} | ${row.played ? 'Yes' : 'Skip'} | ${row.bells.toLocaleString()} | ${row.miles.toLocaleString()} | ${row.homeTier} | ${row.loanLeft.toLocaleString()} | ${row.exhibits} | ${row.recipes} | ${row.flowers} | ${row.stars}★ | ${row.visitor} | ${row.notes.replaceAll('|', '\\|')} |`
      );
    }
  }

  const outPath = path.join(reportsDir, 'sim-report.md');
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`[qa:sim] Completed ${days} days x 3 personas in ${elapsedMs}ms -> ${outPath}`);
  console.log(`[qa:sim] Anomalies flagged: ${allAnomalies.length}`);
  if (allAnomalies.length > 0) {
    for (const a of allAnomalies.slice(0, 10)) {
      console.log(`  - [${a.persona} day ${a.day} ${a.category}] ${a.detail}`);
    }
  }
}

main();
