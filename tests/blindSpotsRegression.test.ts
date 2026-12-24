import { describe, expect, it, vi } from 'vitest';
import { getGameTime, setTimeOfDayHour } from '../src/game/clock';
import { craftDiyRecipe } from '../src/game/crafting';
import { decodeDreamSnapshot } from '../src/game/dreams';
import { GACHA_DAILY_LIMIT, sellInventoryItem } from '../src/game/economy';
import { GameEngine } from '../src/game/engine';
import { canPlaceFurniture } from '../src/game/placement';
import { buildWeeklyVisitorPlan, createInitialVisitorSchedule, resolveActiveVisitorForTime } from '../src/game/visitors';
import { HOME_STATION_COORDS } from '../src/game/worldMap';
import { GamepadController, type GamepadCallbacks } from '../src/ui/GamepadController';
import { renderControlsHintBar } from '../src/ui/inputPrompts';
import { routeKeyboardCommand, type KeyboardRouterActions, type KeyboardRouterState } from '../src/ui/keyboardRouter';

describe('Comprehensive Blind-Spot Regressions (Physics, Swim, Economy, Dreams, Controls)', () => {
  it('allows entering ocean swim from sandy beach and swimming cleanly back onto dry shore without a surf trap', () => {
    const now = new Date('2026-12-22T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, now, 101);
    const p = engine.state.player;
    const field = engine.getActiveTerrainField();

    // Find a dry southern sandy shoreline spot facing directly south (+Z) into ocean surf
    let beachX = 0, beachZ = 0;
    for (let x = 14; x <= 32 && !beachX; x++) {
      for (let z = 25; z <= 30; z++) {
        const cx = x + 0.5, cz = z + 0.5;
        if (field.sampleWaterHabitat(cx, cz) === null && engine.canWalkTo('island', cx, cz, 0)) {
          p.x = cx; p.z = cz; p.y = engine.getElevationAtCurrent(cx, cz, 'island'); p.yaw = 0;
          if (engine.canEnterOceanAhead()) {
            beachX = cx; beachZ = cz;
            break;
          }
        }
      }
    }
    expect(beachX).toBeGreaterThan(0);

    // 1. Enter ocean swim & swim slightly further out
    expect(engine.enterOceanSwim()).toBe(true);
    expect(engine.isPlayerSwimming()).toBe(true);
    engine.setMoveInput(0, 1); // South into open ocean
    for (let i = 0; i < 20; i++) engine.step(0.05, now + i * 50);
    expect(engine.isPlayerSwimming()).toBe(true);

    // 2. Swim straight back north toward the beach via normal stick movement -> MUST cross the ~1.2m surf strip & climb ashore!
    engine.setMoveInput(0, -1);
    for (let i = 0; i < 80 && engine.isPlayerSwimming(); i++) {
      engine.step(0.05, now + 1000 + i * 50);
    }
    expect(engine.isPlayerSwimming()).toBe(false);
    expect(field.sampleWaterHabitat(p.x, p.z)).toBeNull();
    expect(engine.canWalkTo('island', p.x, p.z, p.y)).toBe(true);

    // 3. Also verify explicit Cancel/exitOceanSwimToShore works cleanly from offshore
    p.x = beachX; p.z = beachZ; p.y = engine.getElevationAtCurrent(beachX, beachZ, 'island'); p.yaw = 0;
    expect(engine.enterOceanSwim()).toBe(true);
    expect(engine.exitOceanSwimToShore()).toBe(true);
    expect(engine.isPlayerSwimming()).toBe(false);
  });

  it('prevents Bell Tree loss across 20+ days of planting, harvesting, and JSON save/reload round-trips', () => {
    const startNow = new Date('2026-12-22T09:00:00Z').getTime();
    let engine = new GameEngine(undefined, startNow, 202);
    engine.devGrantBells(50000);

    for (let day = 0; day < 22; day++) {
      // Harvest all mature Bell Trees first
      for (const bt of [...engine.state.bellTrees]) {
        if (!bt.harvested && bt.daysRemaining <= 0) {
          expect(engine.harvestBellTree(bt.id)).toBe(true);
        }
      }
      // Dig & plant today's glowing spot
      if (engine.state.glowingSpot && !engine.state.glowingSpot.dug) {
        expect(engine.digGlowingSpot()).toBe(true);
        expect(engine.plantBellTree(1000)).toBe(true);
      }
      const activeBefore = engine.state.bellTrees.filter((b) => !b.harvested).length;
      expect(activeBefore).toBeLessThanOrEqual(4); // Harvested trees are pruned!

      // Force save -> reload across 5:00 AM reset
      const json = engine.exportSaveJson();
      engine = new GameEngine(undefined, startNow, 202 + day);
      expect(engine.importSaveJson(json, startNow)).toBe(true);
      expect(engine.state.bellTrees.filter((b) => !b.harvested).length).toBe(activeBefore);

      engine.devTriggerDailyReset(startNow);
    }
  });

  it('protects tools from downgrades, enforces Gacha daily limit, and protects quest/market items from bulk sell', () => {
    const now = new Date('2026-12-22T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, now, 303);
    engine.devGrantBells(20000);

    // 1. Gold tool cannot be downgraded by DIY Standard craft OR Shop Flimsy buy
    engine.state.toolStatus.shovel = { tier: 'gold', durability: 190, maxDurability: 190 };
    engine.state.inventory.island_wood = 10;
    engine.state.inventory.smooth_pebble = 10;
    expect(craftDiyRecipe(engine.state, 'diy_std_shovel').ok).toBe(false);
    expect(engine.buyFlimsyTool('shovel').ok).toBe(false);
    expect(engine.state.toolStatus.shovel.tier).toBe('gold');

    // 2. Gacha caps at GACHA_DAILY_LIMIT per day and resets across 5:00 AM
    for (let i = 0; i < GACHA_DAILY_LIMIT; i++) {
      expect(engine.spinGacha().ok).toBe(true);
    }
    expect(engine.spinGacha().ok).toBe(false);
    engine.devTriggerDailyReset(now);
    expect(engine.spinGacha().ok).toBe(true);

    // 3. sellInventoryItem rejects crisp_biscuits & zero-price items; bulkSellForaged spares tickets/gears/seeds/art/biscuits
    engine.state.inventory.crisp_biscuits = 5;
    engine.state.inventory.mile_ticket = 2;
    engine.state.inventory.communicator_gear = 2;
    engine.state.inventory.seed_rose = 3;
    engine.state.inventory.art_starry_snoot = 1;
    engine.state.inventory.pug_fish = 2;
    expect(sellInventoryItem(engine.state, 'crisp_biscuits', 1).ok).toBe(false);
    expect(sellInventoryItem(engine.state, 'communicator_gear', 1).ok).toBe(false);

    const sold = engine.bulkSellForaged();
    expect(sold).toBeGreaterThanOrEqual(2);
    expect(engine.state.inventory.pug_fish ?? 0).toBe(0);
    expect(engine.state.inventory.crisp_biscuits).toBe(5);
    expect(engine.state.inventory.mile_ticket).toBe(2);
    expect(engine.state.inventory.communicator_gear).toBe(2);
    expect(engine.state.inventory.seed_rose).toBe(3);
    expect(engine.state.inventory.art_starry_snoot).toBe(1);
  });

  it('keeps 5:00 AM islandDayOfWeek consistent for Biscuit Market & Visitors, calibrates Day-1 rating to 1 star, and sanitizes dreams', () => {
    // Sunday 02:00 AM local -> still Saturday's island day!
    const sun2am = new Date(2026, 11, 27, 2, 0, 0).getTime();
    const engine = new GameEngine(undefined, sun2am, 404);
    const t = engine.getTimeInfo(sun2am);
    expect(t.dayOfWeek).toBe(0);
    expect(t.islandDayOfWeek).toBe(6);
    const mkt = engine.getBiscuitMarketInfo(sun2am);
    expect(mkt.isSundayOpen).toBe(false);
    expect(mkt.currentSellPrice).not.toBeNull(); // Still Saturday PM quote!

    // Fresh Day-1 island starts at 1 star (plenty of cozy room to grow to 3-5 stars!)
    expect(engine.getIslandRating().stars).toBe(1);

    // Week-1 visitor schedule has NO duplicate visitors across Mon-Fri (5 unique pool visitors)
    const plan = buildWeeklyVisitorPlan('2026-W52', []);
    const weekdayIds = Object.values(plan);
    expect(new Set(weekdayIds).size).toBe(weekdayIds.length);
    // Saturday 20:00 with 3★ unlocks K.K. Snort without evicting any Mon-Fri visitor
    const satNight = new Date(2026, 11, 26, 20, 0, 0).getTime();
    const sched = createInitialVisitorSchedule(getGameTime(engine.state.clock, satNight));
    const satVis = resolveActiveVisitorForTime(sched, getGameTime(engine.state.clock, satNight), 3);
    expect(satVis?.id).toBe('visitor_kk_snort');

    // Malformed / hostile Nap Dream payload is safely sanitized without throwing
    const bogus = 'SMUSH-DREAM-' + Buffer.from(JSON.stringify({
      version: 1,
      hostName: 'HackPup',
      dreamCode: 'DA-0000-0000',
      hostBreedId: 'nonexistent_breed',
      hostCoatId: 'bad_coat',
      overrides: { 'bad': { elevation: 999 }, '10,10': { elevation: 5, terrainType: 'lava', pathOverlay: 'gold' } },
      placedFurniture: [{ uid: 'x', furnitureId: 'fake_item', scene: 'island', x: 999, z: -5, rotation: 45 }],
      flowers: [{ uid: 'f', speciesId: 'alien', x: 5, z: 5, genotype: 'xyz' }]
    })).toString('base64url');
    const decoded = decodeDreamSnapshot(bogus);
    expect(decoded).not.toBeNull();
    expect(decoded!.hostBreedId).toBe('pug');
    expect(decoded!.placedFurniture).toHaveLength(0);
    expect(decoded!.flowers).toHaveLength(0);
  });

  it('enforces strict read-only Nap Dream isolation, safe Dream autosave, flower pickup, dug-hole fill, and Tent->House wall migration', () => {
    const now = new Date('2026-12-22T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, now, 505);
    const p = engine.state.player;

    // 1. Tent -> House migration preserves North & East wall attachment and snaps player inside House
    engine.devGrantBells(5000);
    engine.state.inventory.felt_wall_wreath = 2;
    expect(engine.enterBuilding('player_home')).toBe(true);
    expect(p.scene).toBe('tent');
    expect(engine.placeFurniture('felt_wall_wreath', 2, 0, 0).ok).toBe(true); // Tent North wall
    expect(engine.placeFurniture('felt_wall_wreath', 5, 2, 90).ok).toBe(true); // Tent East wall (x=5)
    expect(engine.payLoan(3000).ok).toBe(true);
    expect(p.scene).toBe('house');
    const wreaths = engine.state.placedFurniture.filter((f) => f.furnitureId === 'felt_wall_wreath');
    expect(wreaths.every((w) => w.scene === 'house')).toBe(true);
    expect(wreaths.some((w) => w.z === 0)).toBe(true); // Still North wall!
    expect(wreaths.some((w) => w.x === 7)).toBe(true); // Still East wall (x=7 in 8x8 House)!

    // House stations (workbench, storage, loan) and Outdoor Home stations are protected from placement
    expect(canPlaceFurniture(engine.state, 'house', 'wooden_stool', 1, 4, 0).ok).toBe(false);
    expect(canPlaceFurniture(engine.state, 'house', 'wooden_stool', 6, 4, 0).ok).toBe(false);
    expect(canPlaceFurniture(engine.state, 'island', 'wooden_stool', Math.floor(HOME_STATION_COORDS.kiosk.x), Math.floor(HOME_STATION_COORDS.kiosk.z), 0).ok).toBe(false);

    // 2. Flower pickup returns seed & dug-hole fill marks spot filled
    engine.exitBuilding();
    engine.state.inventory.seed_rose = 1;
    p.x = 12.5; p.z = 18.5; p.yaw = 0; p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');
    expect(engine.plantFlowerSeed('rose').ok).toBe(true);
    expect(engine.getSecondaryPrompt()?.label).toBe('Pick Flower');
    expect(engine.secondaryInteract(now)).toBe(true);
    expect(engine.state.inventory.seed_rose).toBe(1);

    const spot = engine.state.digSpots.find((d) => !d.dug)!;
    p.x = spot.x + 0.5; p.z = spot.z + 1.0; p.yaw = Math.PI;
    p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');
    engine.setEquippedTool('shovel');
    engine.useActiveTool(now);
    expect(spot.dug).toBe(true);
    expect(engine.getSecondaryPrompt()?.label).toBe('Fill');
    expect(engine.secondaryInteract(now)).toBe(true);
    expect(spot.filled).toBe(true);
    expect(engine.getSecondaryPrompt()?.label).not.toBe('Fill');

    // 3. Nap Dream strictly blocks mutations AND exportSaveJson preserves pre-dream player coords
    const preX = 11.5, preZ = 17.5;
    p.x = preX; p.z = preZ; p.y = engine.getElevationAtCurrent(preX, preZ, 'island');
    const preBells = engine.state.bells;
    const { shareString } = engine.exportDreamCode();
    expect(engine.enterDreamSnapshot(shareString).ok).toBe(true);
    expect(engine.isDreaming()).toBe(true);
    expect(engine.enterBuilding('shop')).toBe(false);
    expect(engine.shakeTree(engine.state.trees[0].id)).toBe(false);
    expect(engine.toggleZenRakeMode()).toBe(false);
    const barkRes = engine.triggerJoyBark();
    expect(barkRes.giftBells).toBe(0);
    expect(engine.state.bells).toBe(preBells);

    // Autosaving mid-dream MUST persist pre-dream return coordinates!
    const savedMidDream = JSON.parse(engine.exportSaveJson()) as { player: { x: number; z: number } };
    expect(savedMidDream.player.x).toBeCloseTo(preX, 2);
    expect(savedMidDream.player.z).toBeCloseTo(preZ, 2);

    // Flying home from a dream cleans up dream state completely
    engine.flyHome();
    expect(engine.isDreaming()).toBe(false);
  });

  it('fixes Melody Chimes revisit replay, 02:00 AM Cozy Nap & Daily Reset, empty-rock durability, and bulk donate/claim', () => {
    const now = new Date('2026-12-22T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, now, 606);

    const clockTotalMin = () => engine.state.clock.dayOffset * 1440 + engine.state.clock.offsetMinutes;

    // 1. 02:00 AM Cozy Nap sleeps to 09:00 AM same morning (~7 hours, NOT 31 hours!)
    engine.state.clock = setTimeOfDayHour(engine.state.clock, 2, now);
    const beforeMin = clockTotalMin();
    engine.enterBuilding('player_home');
    const afterNap = engine.takeCozyNap(now)!;
    expect(afterNap.hour).toBe(9);
    const napHours = (clockTotalMin() - beforeMin) / 60;
    expect(napHours).toBeGreaterThanOrEqual(6.5);
    expect(napHours).toBeLessThanOrEqual(7.5);

    // 2. 02:00 AM devTriggerDailyReset advances to 05:05 AM (3h, never skipping 27h!)
    engine.state.clock = setTimeOfDayHour(engine.state.clock, 2, now);
    const beforeResetMin = clockTotalMin();
    engine.devTriggerDailyReset(now);
    const afterReset = engine.getTimeInfo(now);
    expect(afterReset.hour).toBe(5);
    expect((clockTotalMin() - beforeResetMin) / 60).toBeLessThan(4);

    // 3. Empty rock does not consume shovel durability
    engine.exitBuilding();
    const rk = engine.state.rocks[0];
    rk.hitsRemaining = 0;
    engine.state.player.x = rk.x + 0.5;
    engine.state.player.z = rk.z + 1.0;
    engine.state.player.yaw = Math.PI;
    engine.state.player.y = engine.getElevationAtCurrent(rk.x + 0.5, rk.z + 1.0, 'island');
    engine.setEquippedTool('shovel');
    const durBefore = engine.state.toolStatus.shovel.durability;
    engine.useActiveTool(now);
    expect(engine.state.toolStatus.shovel.durability).toBe(durBefore);

    // 4. Bulk Donate includes genuine Art & Bulk Claim includes Lifetime Milestones
    engine.state.inventory.art_starry_snoot = 1;
    expect(engine.bulkDonateMuseum()).toBeGreaterThanOrEqual(1);
    expect(engine.state.collection.artDonations).toContain('art_starry_snoot');

    engine.state.taskManager.milestones.ms_angler.count = 10;
    expect(engine.bulkClaimTasks()).toBeGreaterThanOrEqual(1);
    expect(engine.state.taskManager.milestones.ms_angler.claimedTier).toBeGreaterThanOrEqual(1);

    // 5. Melody Chimes revisit: clicking Conductor replays demo WITHOUT wiping completed progress/bells!
    engine.state.completedIslands.push('sakura_shrine');
    engine.flyToIsland('sakura_shrine', now);
    const targetBefore = engine.getWorldView().challengeProgress;
    engine.startMelodyDemo(0.05);
    expect(engine.getWorldView().challengeProgress).toBe(targetBefore);
    expect(engine.getWorldView().chest?.unlocked).toBe(true);
  });

  it('blocks world keys behind Radio/Settings drawer, frees Tab in modals, steps all radial slices, and fixes Gamepad D-Up/Swimming LB', () => {
    const log: string[] = [];
    const baseState: KeyboardRouterState = {
      isTextInputFocused: false,
      isDialogueOpen: false,
      isRadialOpen: false,
      radialKind: null,
      isChatOpen: false,
      activeModal: 'none',
      isDevOpen: false,
      isPlacementActive: false,
      isIndoors: false,
      hasFocusedModalButton: false
    };
    const act: KeyboardRouterActions = {
      blurActiveElement: () => log.push('blur'),
      handleBackAction: () => log.push('back'),
      confirmDialogue: () => log.push('dlg'),
      openModal: (m) => log.push(`modal:${m}`),
      cycleModalTab: (d) => log.push(`tab:${d}`),
      scrollModal: (dy) => log.push(`scroll:${dy}`),
      handleBulkConfirm: () => log.push('bulk'),
      clickFocusedModalButton: () => log.push('click'),
      openRadial: (k) => log.push(`radial:${k}`),
      closeRadial: () => log.push('close_rad'),
      aimRadial: (x, y) => log.push(`aim:${x},${y}`),
      stepRadial: (d) => log.push(`step:${d}`),
      confirmRadial: () => log.push('ok_rad'),
      openChat: () => log.push('chat'),
      cyclePhotoFilter: () => log.push('filter'),
      cycleIndoorLighting: () => log.push('light'),
      cycleZoom: () => log.push('zoom'),
      equipTool: (t) => log.push(`tool:${t}`),
      unequipTool: () => log.push('unequip'),
      confirmPlacement: () => log.push('place'),
      rotatePlacement: () => log.push('rot'),
      cancelPlacement: () => log.push('cancel_place'),
      primaryAction: () => log.push('primary'),
      secondaryInteract: () => log.push('secondary')
    };

    // 1. Radio/Settings drawer blocks tool/world keys behind it!
    routeKeyboardCommand('Digit1', false, { ...baseState, isDevOpen: true }, act);
    routeKeyboardCommand('KeyX', false, { ...baseState, isDevOpen: true }, act);
    routeKeyboardCommand('Space', false, { ...baseState, isDevOpen: true }, act);
    expect(log).toEqual([]);

    // 2. Native Tab inside open modal does NOT hijack back to PugPhone
    const tabRes = routeKeyboardCommand('Tab', false, { ...baseState, activeModal: 'shop' }, act);
    expect(tabRes.handled).toBe(false);
    expect(tabRes.preventDefault).toBe(false);

    // 3. Radial Left/Right steps cleanly through all slices when stepRadial is wired
    routeKeyboardCommand('ArrowRight', false, { ...baseState, isRadialOpen: true, radialKind: 'emotes' }, act);
    routeKeyboardCommand('ArrowLeft', false, { ...baseState, isRadialOpen: true, radialKind: 'emotes' }, act);
    expect(log).toEqual(['step:1', 'step:-1']);

    // 4. Phase 1-4 modals render clean non-generic hints (no misleading Grab/Bulk on workbench/kiosk/dreams/sculptor!)
    for (const m of ['workbench', 'kiosk', 'mailbox', 'storage', 'dreams', 'visitor', 'patterns', 'diy_book', 'sculptor']) {
      const hint = renderControlsHintBar('xbox', 'MENU', { modal: m, openedFromPhone: true });
      expect(hint).not.toContain('Grab');
      expect(hint).not.toContain('Bulk');
    }
    expect(renderControlsHintBar('kb_mouse', 'MENU', { modal: 'phone' })).not.toContain('Tabs');

    // 5. Gamepad D-Pad Up in RADIAL_OVERLAY aims slice 0 (does NOT cancel!), and LB in SWIMMING does NOT open Tool Ring
    const origWin = globalThis.window;
    const origNav = globalThis.navigator;
    let pad: Gamepad | null = null;
    try {
      Object.defineProperty(globalThis, 'window', { value: { addEventListener: vi.fn() }, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => (pad ? [pad] : []) }, configurable: true, writable: true });
      const gpLog: string[] = [];
      let inRadial = true, inSwim = false;
      const noop = () => {};
      const cb: GamepadCallbacks = {
        isRadialOpen: () => inRadial,
        isMenuOpen: () => false,
        isDialogueOpen: () => false,
        isSwimming: () => inSwim,
        isIndoors: () => false,
        isPlacementActive: () => false,
        canCreepWithPrimary: () => false,
        onSchemeChange: noop,
        onMoveStick: noop,
        onMoveModifiers: noop,
        onPrimaryAction: noop,
        onSecondaryInteract: noop,
        onCancelAction: noop,
        onToggleBag: noop,
        onOpenRadial: (k) => gpLog.push(`open:${k}`),
        onCycleTool: noop,
        onUnequipTool: noop,
        onToggleIndoorLights: noop,
        onToggleArrangeMode: noop,
        onOpenHomeStorage: noop,
        onRadialAim: (x, y) => gpLog.push(`aim:${x},${y}`),
        onRadialConfirm: noop,
        onRadialCancel: () => gpLog.push('radial_cancel'),
        onOpenHub: noop,
        onOpenChat: noop,
        onCyclePhotoFilter: noop,
        onOpenSaveExit: noop,
        onOpenTasks: noop,
        onBulkConfirm: noop,
        onSnapCameraTilt: noop,
        onOrbitIndoorCamera: noop,
        onCycleModalTab: noop,
        onCloseOverlay: noop,
        onDialogueConfirm: noop,
        onMenuNavigate: noop,
        onMenuConfirm: noop,
        onMenuSecondary: noop,
        onMenuScroll: noop,
        onPlacementNudge: noop,
        onPlacementRotate: noop,
        onPlacementConfirm: noop,
        onPlacementCancel: noop
      };
      const mkPad = (btns: number[]): Gamepad => ({
        id: 'Xbox Wireless Controller (045e)',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: btns.includes(i), touched: btns.includes(i), value: btns.includes(i) ? 1 : 0 })),
        timestamp: 0,
        hapticActuators: []
      } as unknown as Gamepad);

      const ctrl = new GamepadController(cb);
      pad = mkPad([]);
      ctrl.poll(0.016);
      // Press D-Pad Up (btn 12) while radial is open -> aims (0,-1), NEVER cancels!
      pad = mkPad([12]);
      ctrl.poll(0.016);
      expect(gpLog).toContain('aim:0,-1');
      expect(gpLog).not.toContain('radial_cancel');

      // Switch to SWIMMING with LB bound to tool_ring -> LB must NOT open tool ring underwater!
      gpLog.length = 0;
      inRadial = false;
      inSwim = true;
      ctrl.setLbWorldBinding('tool_ring');
      pad = mkPad([]);
      ctrl.poll(0.016);
      pad = mkPad([4]);
      ctrl.poll(0.016);
      expect(gpLog).not.toContain('open:tool_ring');
    } finally {
      Object.defineProperty(globalThis, 'window', { value: origWin, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true, writable: true });
    }
  });
});
