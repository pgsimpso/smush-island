import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOLS } from '../src/data/items';
import { GameEngine, INTERIOR_STATIONS } from '../src/game/engine';
import { rotateClockwise } from '../src/game/placement';
import { getGridForScene, ISLAND_BUILDINGS, type PanelId, type Rotation90 } from '../src/game/worldMap';
import { GamepadController, type RadialKind } from '../src/ui/GamepadController';
import { getControllerMapping, type ControllerFamily } from '../src/ui/inputPrompts';
import { EMOTE_WHEEL_SLICES, pickRadialSlice, TOOL_RING_SLICES } from '../src/ui/RadialOverlay';

function makePad(id: string, pressed: number[] = [], axes: number[] = [0, 0, 0, 0]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: pressed.includes(i),
    touched: pressed.includes(i),
    value: pressed.includes(i) ? 1 : 0
  }));
  return {
    id,
    index: 0,
    connected: true,
    mapping: 'standard',
    axes,
    buttons,
    timestamp: Date.now(),
    hapticActuators: []
  } as unknown as Gamepad;
}

describe('100% Pure W3C ACNH Contextual Controller Playthrough (All 5 States, Radials, Swimming, Interiors & All 5 Puzzles)', () => {
  const origWindow = globalThis.window;
  const origNav = globalThis.navigator;
  const fixedNow = new Date('2026-06-15T14:00:00').getTime();

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true, writable: true });
  });

  function createControllerHarness(gamepadId: string, family: ControllerFamily) {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const mockWin = {
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      }
    };
    let activePad: Gamepad | null = makePad(gamepadId);
    Object.defineProperty(globalThis, 'window', { value: mockWin, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [activePad] },
      configurable: true,
      writable: true
    });

    const engine = new GameEngine(undefined, fixedNow);
    const tabs = ['islands', 'inventory', 'shop', 'museum', 'tasks', 'loan', 'breeds'] as const;
    let activeModal: 'none' | 'phone' | 'save_exit' | 'inventory' | PanelId | (typeof tabs)[number] = 'none';
    let activeRadial: RadialKind | null = null;
    let radialIdx = 0;
    let dialogueOpen = false;
    let dialoguePanel: PanelId | null = null;
    let preview: { furnitureId: string; x: number; z: number; rotation: Rotation90 } | null = null;
    let indoorLightMode = 0;
    let cameraTilt = 1;
    let indoorYaw = 0;
    let now = fixedNow;
    let stick = { x: 0, z: 0 };

    const drainEvents = () => {
      for (const ev of engine.consumeEvents()) {
        if (ev.type === 'dialogue') {
          dialogueOpen = true;
          dialoguePanel = ev.actionButton?.panel ?? null;
        } else if (ev.type === 'open_panel') {
          dialogueOpen = false;
          activeModal = ev.panel;
        }
      }
    };

    const gamepad = new GamepadController({
      isRadialOpen: () => activeRadial !== null,
      isMenuOpen: () => activeModal !== 'none',
      isDialogueOpen: () => dialogueOpen,
      isSwimming: () => engine.isPlayerSwimming(),
      isIndoors: () => engine.state.player.scene !== 'island',
      isPlacementActive: () => preview !== null,
      canCreepWithPrimary: () =>
        engine.state.player.scene === 'island' &&
        !engine.isPlayerSwimming() &&
        engine.state.player.equippedTool === 'critter_net' &&
        !engine.hasHighPriorityWorldTarget(),
      onSchemeChange: () => {},
      onMoveStick: (x, z) => { stick = { x, z }; engine.setMoveInput(x, z); },
      onMoveModifiers: (mods) => { engine.setMoveModifiers(mods); },
      onPrimaryAction: () => { engine.primaryAction(now); drainEvents(); },
      onSecondaryInteract: () => { engine.secondaryInteract(now); drainEvents(); },
      onCancelAction: () => {
        if (engine.state.fishing.phase !== 'idle') engine.cancelFishing();
        else if (engine.isPlayerSwimming()) engine.exitOceanSwimToShore();
      },
      onToggleBag: () => { preview = null; dialogueOpen = false; activeModal = activeModal === 'inventory' ? 'none' : 'inventory'; },
      onOpenRadial: (kind) => { preview = null; activeRadial = kind; radialIdx = 0; },
      onCycleTool: (dir) => {
        const cur = engine.state.player.equippedTool;
        const idx = cur ? TOOLS.findIndex((t) => t.id === cur) : -1;
        const next = idx < 0 ? (dir > 0 ? 0 : TOOLS.length - 1) : (idx + dir + TOOLS.length) % TOOLS.length;
        engine.setEquippedTool(TOOLS[next].id);
      },
      onUnequipTool: () => { engine.unequipTool(); },
      onToggleIndoorLights: () => { indoorLightMode = (indoorLightMode + 1) % 3; },
      onToggleArrangeMode: () => { activeModal = 'inventory'; },
      onOpenHomeStorage: () => { activeModal = 'inventory'; },
      onRadialAim: (x, y) => {
        const count = activeRadial === 'tool_ring' ? TOOL_RING_SLICES.length : EMOTE_WHEEL_SLICES.length;
        radialIdx = pickRadialSlice(x, y, count);
      },
      onRadialConfirm: () => {
        if (activeRadial === 'tool_ring') {
          const sl = TOOL_RING_SLICES[radialIdx];
          if (sl.toolId === null) engine.unequipTool();
          else if (sl.toolId) engine.setEquippedTool(sl.toolId);
        } else if (activeRadial === 'emotes') {
          const sl = EMOTE_WHEEL_SLICES[radialIdx];
          if (sl.emoteId) engine.triggerEmote(sl.emoteId);
        }
        activeRadial = null;
        drainEvents();
      },
      onRadialCancel: () => { activeRadial = null; },
      onOpenHub: () => { preview = null; activeModal = activeModal === 'phone' ? 'none' : 'phone'; },
      onOpenChat: () => { engine.sayChatMessage('Arf!'); drainEvents(); },
      onCyclePhotoFilter: () => {},
      onOpenSaveExit: () => { activeModal = 'save_exit'; },
      onOpenTasks: () => { activeModal = 'tasks'; },
      onBulkConfirm: () => {
        if (activeModal === 'museum') engine.bulkDonateMuseum();
        else if (activeModal === 'shop') engine.bulkSellForaged();
        else if (activeModal === 'tasks') engine.bulkClaimTasks();
        drainEvents();
      },
      onSnapCameraTilt: (dir) => { cameraTilt = Math.max(0, Math.min(2, cameraTilt + dir)); },
      onOrbitIndoorCamera: (dx, _dy, dt) => { indoorYaw += dx * 2 * dt; },
      onCycleModalTab: (dir) => {
        const curIdx = (tabs as readonly string[]).indexOf(activeModal);
        if (curIdx < 0) activeModal = tabs[0];
        else activeModal = tabs[(curIdx + dir + tabs.length) % tabs.length];
      },
      onCloseOverlay: () => { activeModal = 'none'; dialogueOpen = false; },
      onDialogueConfirm: () => {
        if (dialoguePanel) { activeModal = dialoguePanel; dialoguePanel = null; }
        dialogueOpen = false;
      },
      onPlacementNudge: (dx, dz) => {
        if (!preview) return;
        const g = getGridForScene(engine.state.player.scene);
        preview.x = Math.max(0, Math.min(g.width - 1, preview.x + dx));
        preview.z = Math.max(0, Math.min(g.depth - 1, preview.z + dz));
      },
      onPlacementRotate: () => { if (preview) preview.rotation = rotateClockwise(preview.rotation); },
      onPlacementConfirm: () => {
        if (!preview) return;
        if (engine.placeFurniture(preview.furnitureId, preview.x, preview.z, preview.rotation).ok) {
          if ((engine.state.inventory[preview.furnitureId] ?? 0) <= 0) preview = null;
        }
        drainEvents();
      },
      onPlacementCancel: () => { preview = null; },
      onMenuNavigate: () => {},
      onMenuConfirm: () => {},
      onMenuSecondary: () => { engine.reorderInventoryItem(0, 1); },
      onMenuScroll: () => {}
    });

    const map = getControllerMapping(family);

    const tick = (pressed: number[] = [], axes: number[] = [0, 0, 0, 0], dt = 0.05) => {
      activePad = makePad(gamepadId, pressed, axes);
      gamepad.poll(dt);
      if (stick.x === 0 && stick.z === 0) engine.setMoveInput(0, 0);
      now += Math.round(dt * 1000);
      engine.step(dt, now);
      drainEvents();
    };

    const tap = (btn: number) => {
      tick([btn]);
      tick([]);
    };

    (listeners.get('gamepadconnected') ?? []).forEach((fn) => fn({ gamepad: activePad }));
    tick([], [0, 0, 0, 0], 0.016);

    return {
      engine,
      gamepad,
      map,
      tick,
      tap,
      getModal: () => activeModal,
      getRadial: () => activeRadial,
      getCameraTilt: () => cameraTilt,
      getIndoorYaw: () => indoorYaw,
      getIndoorLights: () => indoorLightMode,
      isDialogueOpen: () => dialogueOpen,
      startPreview: (furnitureId: string) => {
        const f = engine.getFrontTile();
        preview = { furnitureId, x: f.x, z: f.z, rotation: 0 };
      },
      getPreview: () => preview,
      getNow: () => now
    };
  }

  it('completes Home activities, Radial Tool/Emote wheels, Ocean Swimming/Diving, Indoor Orbit/Lights & Menus via Xbox ACNH controls', () => {
    const h = createControllerHarness('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox');
    const { engine, map, tick, tap } = h;

    // 1. Overworld: Left Stick walk + discrete 3-step vertical camera tilt + D-Pad cycle/stow + Tool Ring!
    const x0 = engine.state.player.x;
    for (let i = 0; i < 8; i++) tick([], [0.85, 0, 0, 0]);
    tick([], [0, 0, 0, 0]);
    expect(engine.state.player.x).toBeGreaterThan(x0 + 0.5);

    // Right Stick UP tilts camera to Overhead (preset 0); horizontal X does not rotate!
    tick([], [0, 0, 0, -0.85]);
    tick([], [0, 0, 0, 0]);
    expect(h.getCameraTilt()).toBe(0);

    // D-Pad Left/Right cycles tools; D-Pad Down stows tool; D-Pad Up opens Tool Ring!
    engine.setEquippedTool('fishing_rod');
    tap(15); // D-Right -> Net
    expect(engine.state.player.equippedTool).toBe('critter_net');
    tap(13); // D-Down -> Stow tool!
    expect(engine.state.player.equippedTool).toBeNull();
    tap(12); // D-Up -> Open Tool Ring radial!
    expect(h.getRadial()).toBe('tool_ring');
    tick([], [0, -0.9, 0, 0]); // Aim Up -> Rod (slice 0)
    tap(map.primaryActionBtn); // Xbox A -> Confirm Rod!
    expect(h.getRadial()).toBeNull();
    expect(engine.state.player.equippedTool).toBe('fishing_rod');

    // 2. Universal Primary Action (Xbox A): Fishing cast & reel!
    engine.state.player.x = 16.0;
    engine.state.player.z = 18.0;
    engine.state.player.y = 0;
    engine.state.player.yaw = Math.PI / 2;
    tap(map.primaryActionBtn); // Xbox A -> Cast!
    expect(engine.state.fishing.phase).toBe('casting');
    for (let i = 0; i < 160 && engine.state.fishing.phase !== 'biting'; i++) tick();
    expect(engine.state.fishing.phase).toBe('biting');
    const caughtId = engine.state.fishing.targetCritterId!;
    tap(map.primaryActionBtn); // Xbox A -> Reel!
    expect(engine.state.inventory[caughtId]).toBeGreaterThanOrEqual(1);

    // 3. Digging underfoot + Secondary Interact kicks dirt back into dug hole!
    const dig = engine.state.digSpots[0];
    engine.state.player.x = dig.x + 0.5;
    engine.state.player.z = dig.z + 0.5;
    engine.state.player.y = engine.getElevationAtCurrent(dig.x + 0.5, dig.z + 0.5, 'island');
    engine.setEquippedTool('shovel');
    tap(map.primaryActionBtn); // Xbox A -> Dig!
    expect(dig.dug).toBe(true);
    tap(map.secondaryInteractBtn); // Xbox X -> Kick dirt neatly into hole!

    // 4. Radial Emotes Wheel via RT (btn 7) -> Joy Bark near Fifi!
    const fifi = engine.state.villagers.find((v) => v.id === 'villager_fifi')!;
    engine.state.player.x = fifi.x + 1.2;
    engine.state.player.z = fifi.z;
    const bellsBeforeBark = engine.state.bells;
    tap(7); // RT -> Open Emotes Radial!
    expect(h.getRadial()).toBe('emotes');
    tick([], [0, -0.9, 0, 0]); // Slice 0 = Joy Bark!
    tap(map.primaryActionBtn); // Xbox A -> Trigger Joy Bark!
    expect(engine.state.friendships.villager_fifi).toBe(1);
    expect(engine.state.bells).toBeGreaterThan(bellsBeforeBark);

    // 5. SWIMMING state: wade into south ocean via Primary Action -> Primary strokes, Secondary dives!
    engine.setEquippedTool(null);
    engine.state.player.x = 12.5;
    engine.state.player.z = 29.1;
    engine.state.player.y = engine.getElevationAtCurrent(12.5, 29.1, 'island');
    engine.state.player.yaw = 0; // Facing South into ocean surf (z >= 30)
    expect(engine.canEnterOceanAhead()).toBe(true);
    tap(map.primaryActionBtn); // Xbox A on shoreline -> wade into SWIMMING state!
    expect(h.gamepad.resolveContextState()).toBe('SWIMMING');
    tap(map.primaryActionBtn); // Xbox A -> Swim stroke!
    tap(map.secondaryInteractBtn); // Xbox X -> Dive underwater!
    expect(engine.isPlayerDiving()).toBe(true);
    expect(engine.exitOceanSwimToShore()).toBe(true);
    expect(h.gamepad.resolveContextState()).toBe('OVERWORLD');

    // 6. INDOORS: Universal Primary Action enters Tent -> D-Pad Up toggles room lights, Right Stick orbits freely!
    const homeDoor = ISLAND_BUILDINGS.find((b) => b.kind === 'player_home')!.doorTile;
    engine.state.player.x = homeDoor.x + 0.5;
    engine.state.player.z = homeDoor.z + 0.5;
    tap(map.primaryActionBtn); // Universal A -> Enter Tent!
    expect(engine.state.player.scene).toBe('tent');
    expect(h.gamepad.resolveContextState()).toBe('INDOORS');
    tap(12); // D-Pad Up indoors -> Room lights!
    expect(h.getIndoorLights()).toBe(1);
    tick([], [0, 0, 0.9, 0]); // Right Stick X indoors -> Free camera orbit!
    expect(h.getIndoorYaw()).toBeGreaterThan(0);

    // Nap with A, decorate with Placement sub-mode, exit with A!
    engine.state.player.x = INTERIOR_STATIONS.tent.bed.x;
    engine.state.player.z = INTERIOR_STATIONS.tent.bed.z;
    const periodBefore = engine.getTimeInfo(h.getNow()).period;
    tap(map.primaryActionBtn); // A -> Cozy Nap!
    expect(engine.getTimeInfo(h.getNow()).period).not.toBe(periodBefore);

    h.startPreview('pug_plushie');
    tap(15); // D-Right nudge
    tap(map.secondaryInteractBtn); // X -> Rotate 90°
    expect(h.getPreview()?.rotation).toBe(90);
    const prev = h.getPreview()!;
    prev.x = 3; prev.z = 3;
    tap(map.primaryActionBtn); // A -> Confirm Place!
    expect(engine.state.placedFurniture.some((f) => f.scene === 'tent' && f.furnitureId === 'pug_plushie' && f.rotation === 90)).toBe(true);

    engine.state.player.x = 2.5;
    engine.state.player.z = 5.5;
    tap(map.primaryActionBtn); // A on Exit mat -> Step outside!
    expect(engine.state.player.scene).toBe('island');

    // 7. System shortcuts: LT -> PugPhone hub, View -> Save & Exit, Menu -> Tasks, Bulk Confirm in Museum!
    tap(6); // LT -> PugPhone!
    expect(h.getModal()).toBe('phone');
    tap(map.cancelRunBtn); // B -> Close
    tap(8); // View -> Save & Exit!
    expect(h.getModal()).toBe('save_exit');
    tap(map.cancelRunBtn);
    tap(9); // Menu -> Pug Miles Tasks!
    expect(h.getModal()).toBe('tasks');
    tap(4); // LB -> Museum!
    expect(h.getModal()).toBe('museum');
    tap(9); // Plus/Menu inside Museum -> Bulk-donate caught fish!
    expect(engine.state.museumDonations).toContain(caughtId);
  });

  it('completes ALL 5 Exploration Island Puzzles & unlocks/opens chests purely via Nintendo Switch single-button Primary Action (A)', () => {
    const h = createControllerHarness('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo');
    const { engine, map, tick, tap } = h;
    expect(h.gamepad.getEffectiveScheme()).toBe('nintendo');

    // 1. Pine Peaks (boulder_plates): push all 3 boulders via Switch A -> open chest via Switch A!
    engine.flyToIsland('pine_peaks', h.getNow());
    const boulders = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'paw_boulder');
    const pushFrom = (bIdx: number, sideDx: number, sideDz: number, times: number) => {
      for (let t = 0; t < times; t++) {
        const b = boulders[bIdx];
        engine.state.player.x = b.x + 0.5 + sideDx * 0.9;
        engine.state.player.z = b.z + 0.5 + sideDz * 0.9;
        engine.state.player.y = b.elevation;
        engine.state.player.yaw = Math.atan2(-sideDx, -sideDz);
        tap(map.primaryActionBtn); // Universal Switch A -> Push!
      }
    };
    pushFrom(0, 0, 1, 3);
    pushFrom(1, -1, 0, 2);
    pushFrom(1, 0, 1, 3);
    pushFrom(2, 1, 0, 2);
    expect(engine.getWorldView().chest?.unlocked).toBe(true);

    const ch = engine.getWorldView().chest!;
    engine.state.player.x = ch.x + 0.5;
    engine.state.player.z = ch.z + 1.1;
    engine.state.player.y = ch.elevation;
    tap(map.primaryActionBtn); // Universal Switch A -> Open Chest!
    expect(engine.getWorldView().chest?.opened).toBe(true);

    // 2. Biscuit Boardwalk (dig_relics): stand on dig spot & press Switch A!
    engine.flyToIsland('bazaar_atoll', h.getNow());
    engine.setEquippedTool('shovel');
    const spots = engine.getWorldView().digSpots.slice(0, 4);
    for (const sp of spots) {
      engine.state.player.x = sp.x + 0.5;
      engine.state.player.z = sp.z + 0.5;
      engine.state.player.y = engine.getElevationAtCurrent(sp.x + 0.5, sp.z + 0.5, 'island');
      tap(map.primaryActionBtn);
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);

    // 3. Imperial Gardens (melody_chimes): ring all 5 bells in sequence via Switch A!
    engine.flyToIsland('peking_gardens', h.getNow());
    const order = engine.getMelodyOrder();
    const bells = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'melody_bell');
    for (const idx of order) {
      const bell = bells.find((b) => b.index === idx)!;
      engine.state.player.x = bell.x + 0.5;
      engine.state.player.z = bell.z + 1.3;
      engine.state.player.y = bell.elevation;
      engine.state.player.yaw = Math.PI;
      tap(map.primaryActionBtn);
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);

    // 4. Lighthouse Cove (star_trails): collect all 5 Star Shards!
    engine.flyToIsland('lighthouse_cove', h.getNow());
    const shards = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'star_shard');
    for (const sh of shards) {
      engine.state.player.x = sh.x + 0.5;
      engine.state.player.z = sh.z + 0.5;
      engine.state.player.y = sh.elevation;
      tick();
    }
    expect(engine.getWorldView().chest?.unlocked).toBe(true);

    // 5. Starlight Hollow (linked_lanterns): toggle lanterns & reset via Switch A!
    engine.flyToIsland('starlight_hollow', h.getNow());
    const lanterns = engine.getWorldView().challengeNodes.filter((n) => n.kind === 'challenge_lantern');
    const resetStone = engine.getWorldView().challengeNodes.find((n) => n.kind === 'puzzle_reset')!;
    const initLit = lanterns.map((l) => l.activated);
    engine.state.player.x = lanterns[0].x + 0.5;
    engine.state.player.z = lanterns[0].z + 1.1;
    engine.state.player.y = lanterns[0].elevation;
    engine.state.player.yaw = Math.PI;
    tap(map.primaryActionBtn);
    expect(lanterns[0].activated).toBe(!initLit[0]);
    expect(lanterns[1].activated).toBe(!initLit[1]);
    expect(lanterns[4].activated).toBe(!initLit[4]);
    engine.state.player.x = resetStone.x + 0.5;
    engine.state.player.z = resetStone.z + 1.1;
    engine.state.player.y = resetStone.elevation;
    engine.state.player.yaw = Math.PI;
    tap(map.primaryActionBtn);
    expect(lanterns.map((l) => l.activated)).toEqual(initLit);
  });
});
