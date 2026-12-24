import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/game/engine';
import { HOME_ZEN_GARDEN } from '../src/game/zenGarden';
import { GamepadController, type GamepadCallbacks } from '../src/ui/GamepadController';
import {
  detectControllerFamily,
  formatToastForScheme,
  getControllerMapping,
  getGlyph,
  renderControlsHintBar,
  renderGlyphHtml
} from '../src/ui/inputPrompts';
import { routeKeyboardCommand, type KeyboardRouterActions, type KeyboardRouterState } from '../src/ui/keyboardRouter';
import { EMOTE_WHEEL_SLICES, pickRadialSlice, TOOL_RING_SLICES } from '../src/ui/RadialOverlay';

describe('Controller detection & ACNH contextual UI button prompts', () => {
  it('detects Xbox, PlayStation, Nintendo, and Generic controller IDs accurately', () => {
    expect(detectControllerFamily('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(detectControllerFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('xbox');
    expect(detectControllerFamily('Microsoft X-Box One pad (Vendor: 045e Product: 02ea)')).toBe('xbox');
    expect(detectControllerFamily('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('playstation');
    expect(detectControllerFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation');
    expect(detectControllerFamily('Sony Interactive Entertainment Wireless Controller (054c-09cc)')).toBe('playstation');
    expect(detectControllerFamily('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo');
    expect(detectControllerFamily('Nintendo Switch Joy-Con (L/R)')).toBe('nintendo');
    expect(detectControllerFamily('USB Gamepad (Vendor: 1234 Product: 5678)')).toBe('generic');
  });

  it('uses authentic Switch (A=1, B=0, Y=2, X=3) vs Xbox/PS (A/✕=0, B/○=1, X/□=2, Y/△=3) face mappings', () => {
    const xbox = getControllerMapping('xbox');
    const ps = getControllerMapping('playstation');
    const nin = getControllerMapping('nintendo');

    expect(xbox.primaryActionBtn).toBe(0);
    expect(xbox.cancelRunBtn).toBe(1);
    expect(xbox.secondaryInteractBtn).toBe(2);
    expect(xbox.inventoryBtn).toBe(3);

    expect(ps.primaryActionBtn).toBe(0);
    expect(ps.cancelRunBtn).toBe(1);
    expect(ps.secondaryInteractBtn).toBe(2);
    expect(ps.inventoryBtn).toBe(3);

    expect(nin.primaryActionBtn).toBe(1);
    expect(nin.cancelRunBtn).toBe(0);
    expect(nin.secondaryInteractBtn).toBe(2);
    expect(nin.inventoryBtn).toBe(3);
  });

  it('renders distinct styled glyphs and context-aware hint bars across all 5 ACNH states', () => {
    expect(getGlyph('xbox', 'confirm').label).toBe('A');
    expect(getGlyph('xbox', 'menus').label).toBe('LT');
    expect(getGlyph('xbox', 'emotes').label).toBe('RT');
    expect(getGlyph('xbox', 'bag').label).toBe('Y');
    expect(getGlyph('xbox', 'pickup').label).toBe('X');

    expect(getGlyph('playstation', 'confirm').label).toBe('✕');
    expect(getGlyph('playstation', 'menus').label).toBe('L2');
    expect(getGlyph('playstation', 'emotes').label).toBe('R2');
    expect(getGlyph('playstation', 'bag').label).toBe('△');

    expect(getGlyph('nintendo', 'confirm').label).toBe('A');
    expect(getGlyph('nintendo', 'menus').label).toBe('ZL');
    expect(getGlyph('nintendo', 'emotes').label).toBe('ZR');
    expect(getGlyph('nintendo', 'bag').label).toBe('X');
    expect(getGlyph('nintendo', 'pickup').label).toBe('Y');

    expect(renderGlyphHtml('xbox', 'confirm')).toContain('xb-a');
    expect(renderGlyphHtml('playstation', 'cancel')).toContain('ps-circle');

    expect(renderControlsHintBar('kb_mouse', 'OVERWORLD')).toContain('WASD/Arrows');
    expect(renderControlsHintBar('xbox', 'OVERWORLD')).toContain('LT');
    expect(renderControlsHintBar('xbox', 'INDOORS')).toContain('Orbit');
    expect(renderControlsHintBar('nintendo', 'SWIMMING')).toContain('Dive');
    expect(renderControlsHintBar('nintendo', 'RADIAL_OVERLAY')).toContain('Aim Slice');
    expect(renderControlsHintBar('playstation', 'MENU')).toContain('L1');
    expect(renderControlsHintBar('playstation', 'MENU')).toContain('R1');
    expect(renderControlsHintBar('nintendo', 'placement')).toContain('Rotate 90°');
  });

  it('translates simulation-layer toast text cleanly for active controllers', () => {
    const bite = 'A bite!! Press Space / Click NOW!';
    const house = 'Welcome home! Press I to decorate, E on mat to exit.';

    expect(formatToastForScheme(bite, 'kb_mouse')).toBe(bite);
    expect(formatToastForScheme(bite, 'xbox')).toBe('A bite!! Press A NOW!');
    expect(formatToastForScheme(bite, 'playstation')).toBe('A bite!! Press ✕ NOW!');
    expect(formatToastForScheme(house, 'xbox')).toBe('Welcome home! Press Y to decorate, A on mat to exit.');
    expect(formatToastForScheme(house, 'nintendo')).toBe('Welcome home! Press X to decorate, A on mat to exit.');
  });

  it('selects radial Tool Ring & Emote Wheel slices cleanly across all 360° directions', () => {
    expect(TOOL_RING_SLICES).toHaveLength(6);
    expect(EMOTE_WHEEL_SLICES).toHaveLength(8);

    // Up (0, -1) -> slice 0; Right (1, 0) -> clockwise slice; Down (0, 1) -> opposite slice
    expect(pickRadialSlice(0, -1, 6)).toBe(0);
    expect(pickRadialSlice(0, -1, 8)).toBe(0);
    expect(pickRadialSlice(1, 0, 8)).toBe(2);
    expect(pickRadialSlice(0, 1, 8)).toBe(4);
    expect(pickRadialSlice(-1, 0, 8)).toBe(6);
  });
});

function makeMockGamepad(id: string, pressedButtons: number[] = [], axes: number[] = [0, 0, 0, 0]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: pressedButtons.includes(i),
    touched: pressedButtons.includes(i),
    value: pressedButtons.includes(i) ? 1 : 0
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

describe('ACNH 5-State GamepadController (OVERWORLD, INDOORS, SWIMMING, RADIAL_OVERLAY, MENU)', () => {
  const origWindow = globalThis.window;
  const origNav = globalThis.navigator;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true, writable: true });
  });

  function setupController() {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const mockWin = {
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatch: (type: string, ev: unknown = {}) => {
        (listeners.get(type) ?? []).forEach((fn) => fn(ev));
      }
    };
    let currentPads: Array<Gamepad | null> = [];
    Object.defineProperty(globalThis, 'window', { value: mockWin, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => currentPads },
      configurable: true,
      writable: true
    });

    const state = {
      radial: false,
      menu: false,
      dialogue: false,
      swimming: false,
      indoors: false,
      placement: false,
      canCreep: false
    };
    const log: string[] = [];
    const cb: GamepadCallbacks = {
      isRadialOpen: () => state.radial,
      isMenuOpen: () => state.menu,
      isDialogueOpen: () => state.dialogue,
      isSwimming: () => state.swimming,
      isIndoors: () => state.indoors,
      isPlacementActive: () => state.placement,
      canCreepWithPrimary: () => state.canCreep,
      onSchemeChange: (s) => log.push(`scheme:${s}`),
      onMoveStick: (x, z) => log.push(`move:${x.toFixed(2)},${z.toFixed(2)}`),
      onMoveModifiers: (m) => log.push(`mod:s${m.sprint ? 1 : 0}c${m.creep ? 1 : 0}`),
      onPrimaryAction: () => log.push('primary'),
      onSecondaryInteract: () => log.push('secondary'),
      onCancelAction: () => log.push('cancel'),
      onToggleBag: () => log.push('bag'),
      onOpenRadial: (k) => log.push(`radial:${k}`),
      onCycleTool: (d) => log.push(`cycle_tool:${d}`),
      onUnequipTool: () => log.push('stow_tool'),
      onToggleIndoorLights: () => log.push('indoor_lights'),
      onToggleArrangeMode: () => log.push('indoor_arrange'),
      onOpenHomeStorage: () => log.push('indoor_storage'),
      onRadialAim: (x, y) => log.push(`radial_aim:${x.toFixed(1)},${y.toFixed(1)}`),
      onRadialConfirm: () => log.push('radial_ok'),
      onRadialCancel: () => log.push('radial_cancel'),
      onOpenHub: () => log.push('hub'),
      onOpenChat: () => log.push('chat'),
      onCyclePhotoFilter: () => log.push('photo_filter'),
      onOpenSaveExit: () => log.push('save_exit'),
      onOpenTasks: () => log.push('tasks'),
      onBulkConfirm: () => log.push('bulk_confirm'),
      onSnapCameraTilt: (d) => log.push(`tilt:${d}`),
      onOrbitIndoorCamera: (dx, dy) => log.push(`orbit:${dx.toFixed(2)},${dy.toFixed(2)}`),
      onCycleModalTab: (d) => log.push(`tab:${d}`),
      onCloseOverlay: () => log.push('close'),
      onDialogueConfirm: () => log.push('dlg_ok'),
      onMenuNavigate: (dx, dy) => log.push(`nav:${dx},${dy}`),
      onMenuConfirm: () => log.push('menu_ok'),
      onMenuSecondary: () => log.push('menu_secondary'),
      onMenuScroll: (dy) => log.push(`scroll:${Math.round(dy)}`),
      onPlacementNudge: (dx, dz) => log.push(`nudge:${dx},${dz}`),
      onPlacementRotate: () => log.push('rotate'),
      onPlacementConfirm: () => log.push('place_ok'),
      onPlacementCancel: () => log.push('place_cancel')
    };

    const ctrl = new GamepadController(cb);
    return {
      ctrl,
      log,
      state,
      setPad: (gp: Gamepad | null) => { currentPads = gp ? [gp] : []; },
      dispatch: mockWin.dispatch
    };
  }

  it('auto-switches between Xbox, PlayStation, Nintendo, and Keyboard & Mouse seamlessly', () => {
    const { ctrl, log, setPad, dispatch } = setupController();
    expect(ctrl.getEffectiveScheme()).toBe('kb_mouse');

    // Xbox D-Right cycles tool + Left Stick movement
    setPad(makeMockGamepad('Xbox Wireless Controller (045e-0b13)', [15], [0.85, 0, 0, 0]));
    ctrl.poll(0.016);
    expect(ctrl.getEffectiveScheme()).toBe('xbox');
    expect(log).toContain('scheme:xbox');
    expect(log).toContain('cycle_tool:1');
    expect(log.some((e) => e.startsWith('move:0.81,0.00'))).toBe(true);

    // Switch to PlayStation DualSense Cross (btn 0) -> primary action
    setPad(makeMockGamepad('DualSense Wireless Controller (054c-0ce6)', [0]));
    ctrl.poll(0.016);
    expect(ctrl.getEffectiveScheme()).toBe('playstation');
    expect(log).toContain('primary');

    // Keyboard press immediately flips back to kb_mouse
    dispatch('keydown', { key: 'w' });
    expect(ctrl.getEffectiveScheme()).toBe('kb_mouse');
    expect(log[log.length - 1]).toBe('scheme:kb_mouse');
  });

  it('cleanly separates tap vs. hold for Cancel/Run (sprint) and Primary Action (precision net creep-walk)', () => {
    const { ctrl, log, state, setPad } = setupController();
    const ninId = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';

    // 1. Tap Nintendo B (btn 0) quickly -> triggers cancel, NOT sprint!
    setPad(makeMockGamepad(ninId, [0]));
    ctrl.poll(0.05);
    expect(ctrl.isSprinting()).toBe(false);
    setPad(makeMockGamepad(ninId, []));
    ctrl.poll(0.05);
    expect(log).toContain('cancel');
    expect(log).not.toContain('mod:s1c0');

    // 2. Hold Nintendo B (btn 0) >= 0.16s -> triggers sprint, releasing stops sprint WITHOUT firing cancel!
    log.length = 0;
    setPad(makeMockGamepad(ninId, [0], [0.8, 0, 0, 0]));
    ctrl.poll(0.05);
    ctrl.poll(0.10);
    ctrl.poll(0.10);
    expect(ctrl.isSprinting()).toBe(true);
    expect(log).toContain('mod:s1c0');
    setPad(makeMockGamepad(ninId, [], [0.8, 0, 0, 0]));
    ctrl.poll(0.05);
    expect(ctrl.isSprinting()).toBe(false);
    expect(log).toContain('mod:s0c0');
    expect(log).not.toContain('cancel');

    // 3. Precision Net equipped: Hold Nintendo A (btn 1) >= 0.20s -> enters creep-walk, releasing exits creep & swings!
    log.length = 0;
    state.canCreep = true;
    setPad(makeMockGamepad(ninId, [1], [0, -0.6, 0, 0]));
    ctrl.poll(0.05);
    expect(log).not.toContain('primary'); // Waiting to distinguish tap vs creep hold!
    ctrl.poll(0.12);
    ctrl.poll(0.12);
    expect(ctrl.isCreeping()).toBe(true);
    expect(log).toContain('mod:s0c1');
    setPad(makeMockGamepad(ninId, [], [0, -0.6, 0, 0]));
    ctrl.poll(0.05);
    expect(ctrl.isCreeping()).toBe(false);
    expect(log).toContain('mod:s0c0');
    expect(log).toContain('primary');
  });

  it('routes all 5 context states cleanly (OVERWORLD tilt vs INDOORS orbit, D-Pad shift, RADIAL_OVERLAY, SWIMMING, MENU bulk-confirm & L/LB ergonomic binding)', () => {
    const { ctrl, log, state, setPad } = setupController();
    const ninId = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';

    // OVERWORLD: Right Stick X does NOTHING; Right Stick Y snaps tilt discretely once per push!
    expect(ctrl.resolveContextState()).toBe('OVERWORLD');
    setPad(makeMockGamepad(ninId, [], [0, 0, 0.95, 0]));
    ctrl.poll(0.05);
    expect(log.some((e) => e.startsWith('orbit:'))).toBe(false);
    expect(log.some((e) => e.startsWith('tilt:'))).toBe(false);

    setPad(makeMockGamepad(ninId, [], [0, 0, 0, -0.85]));
    ctrl.poll(0.05);
    ctrl.poll(0.05); // Latched -> fires only ONCE until stick returns to center!
    expect(log.filter((e) => e === 'tilt:-1')).toHaveLength(1);
    setPad(makeMockGamepad(ninId, [], [0, 0, 0, 0]));
    ctrl.poll(0.05);

    // OVERWORLD D-Pad + Shoulders + Triggers + System:
    for (const [btn, expected] of [
      [12, 'radial:tool_ring'],
      [14, 'cycle_tool:-1'],
      [15, 'cycle_tool:1'],
      [13, 'stow_tool'],
      [6, 'hub'],
      [7, 'radial:emotes'],
      [5, 'chat'],
      [4, 'photo_filter'],
      [8, 'save_exit'],
      [9, 'tasks']
    ] as const) {
      setPad(makeMockGamepad(ninId, [btn]));
      ctrl.poll(0.016);
      setPad(makeMockGamepad(ninId, []));
      ctrl.poll(0.016);
      expect(log).toContain(expected);
    }

    // Optional ergonomic L/LB alternate Tool Ring shortcut!
    log.length = 0;
    ctrl.setLbWorldBinding('tool_ring');
    setPad(makeMockGamepad(ninId, [4]));
    ctrl.poll(0.016);
    expect(log).toContain('radial:tool_ring');

    // INDOORS: Right Stick freely orbits room; D-Pad shifts to Lights / Arrange / Storage!
    log.length = 0;
    state.indoors = true;
    expect(ctrl.resolveContextState()).toBe('INDOORS');
    setPad(makeMockGamepad(ninId, [], [0, 0, 0.8, -0.4]));
    ctrl.poll(0.05);
    expect(log.some((e) => e.startsWith('orbit:'))).toBe(true);
    for (const [btn, expected] of [[12, 'indoor_lights'], [13, 'indoor_arrange'], [15, 'indoor_storage']] as const) {
      setPad(makeMockGamepad(ninId, [btn]));
      ctrl.poll(0.016);
      setPad(makeMockGamepad(ninId, []));
      ctrl.poll(0.016);
      expect(log).toContain(expected);
    }

    // RADIAL_OVERLAY: Left Stick aims slice, Primary confirms, Cancel closes!
    log.length = 0;
    state.indoors = false;
    state.radial = true;
    expect(ctrl.resolveContextState()).toBe('RADIAL_OVERLAY');
    setPad(makeMockGamepad(ninId, [], [0.9, 0, 0, 0]));
    ctrl.poll(0.016);
    setPad(makeMockGamepad(ninId, [1], [0.9, 0, 0, 0]));
    ctrl.poll(0.016);
    expect(log.some((e) => e.startsWith('radial_aim:'))).toBe(true);
    expect(log).toContain('radial_ok');

    // MENU: Secondary grabs/reorders, L/R tabs, Plus bulk-confirms, Right Stick scrolls!
    log.length = 0;
    state.radial = false;
    state.menu = true;
    expect(ctrl.resolveContextState()).toBe('MENU');
    setPad(makeMockGamepad(ninId, []));
    ctrl.poll(0.016);
    setPad(makeMockGamepad(ninId, [2], [0, 0, 0, 0.7]));
    ctrl.poll(0.05);
    setPad(makeMockGamepad(ninId, [9], [0, 0, 0, 0.7]));
    ctrl.poll(0.05);
    expect(log).toContain('menu_secondary');
    expect(log).toContain('bulk_confirm');
    expect(log.some((e) => e.startsWith('scroll:'))).toBe(true);
  });

  it('applies smooth circular radial deadzone, proportional walking, sprint boost, and net creep-walk speed scaling', () => {
    const measure = (stickX: number, mods: { sprint?: boolean; creep?: boolean } = {}, tool: 'critter_net' | null = null) => {
      const eng = new GameEngine();
      eng.state.player.x = 12.5;
      eng.state.player.z = 16.5;
      eng.state.player.equippedTool = tool;
      eng.setMoveInput(stickX, 0);
      eng.setMoveModifiers(mods);
      eng.step(0.05);
      return { dist: Math.hypot(eng.state.player.x - 12.5, eng.state.player.z - 16.5), speed: eng.getPlayerGroundSpeed() };
    };

    const creep = measure(1.0, { creep: true }, 'critter_net');
    const stroll = measure(0.45);
    const walk = measure(1.0);
    const sprint = measure(1.0, { sprint: true });

    expect(creep.dist).toBeGreaterThan(0);
    expect(creep.dist).toBeLessThan(walk.dist * 0.45);
    expect(stroll.dist).toBeLessThan(walk.dist * 0.75);
    expect(sprint.dist).toBeGreaterThan(walk.dist * 1.35);
    expect(walk.speed).toBeCloseTo(3.1, 2);
  });
});

describe('Full Prompt-to-Action Parity Audit (Keyboard Router, Context Hints & Engine Prompts)', () => {
  function makeRouterHarness(overrides: Partial<KeyboardRouterState> = {}) {
    const log: string[] = [];
    const state: KeyboardRouterState = {
      isTextInputFocused: false,
      isDialogueOpen: false,
      isRadialOpen: false,
      radialKind: null,
      isChatOpen: false,
      activeModal: 'none',
      isDevOpen: false,
      isPlacementActive: false,
      isIndoors: false,
      hasFocusedModalButton: false,
      ...overrides
    };
    const actions: KeyboardRouterActions = {
      blurActiveElement: () => log.push('blur'),
      handleBackAction: () => log.push('back'),
      confirmDialogue: () => log.push('confirm_dialogue'),
      openModal: (m) => log.push(`modal:${m}`),
      cycleModalTab: (d) => log.push(`tab:${d}`),
      scrollModal: (dy) => log.push(`scroll:${dy}`),
      handleBulkConfirm: () => log.push('bulk_confirm'),
      clickFocusedModalButton: () => log.push('click_focused'),
      openRadial: (k) => log.push(`radial:${k}`),
      closeRadial: () => log.push('close_radial'),
      aimRadial: (x, y) => log.push(`aim:${x},${y}`),
      confirmRadial: () => log.push('confirm_radial'),
      openChat: () => log.push('open_chat'),
      cyclePhotoFilter: () => log.push('photo_filter'),
      cycleIndoorLighting: () => log.push('indoor_light'),
      cycleZoom: () => log.push('zoom'),
      equipTool: (t) => log.push(`tool:${t}`),
      unequipTool: () => log.push('unequip'),
      confirmPlacement: () => log.push('place_confirm'),
      rotatePlacement: () => log.push('place_rotate'),
      cancelPlacement: () => log.push('place_cancel'),
      primaryAction: () => log.push('primary'),
      secondaryInteract: () => log.push('secondary')
    };
    return { state, actions, log };
  }

  it('routes Dialogue Space/Enter/E to confirmDialogue (NEVER re-talking primaryAction) and Escape cleanly even inside text inputs', () => {
    const dlg = makeRouterHarness({ isDialogueOpen: true });
    expect(routeKeyboardCommand('Space', false, dlg.state, dlg.actions).preventDefault).toBe(true);
    expect(routeKeyboardCommand('Enter', false, dlg.state, dlg.actions).handled).toBe(true);
    expect(routeKeyboardCommand('KeyE', false, dlg.state, dlg.actions).handled).toBe(true);
    expect(routeKeyboardCommand('Escape', false, dlg.state, dlg.actions).handled).toBe(true);
    // World keys behind dialogue MUST be swallowed without triggering tools or radials!
    routeKeyboardCommand('Digit1', false, dlg.state, dlg.actions);
    routeKeyboardCommand('KeyX', false, dlg.state, dlg.actions);
    routeKeyboardCommand('KeyF', false, dlg.state, dlg.actions);
    expect(dlg.log).toEqual(['confirm_dialogue', 'confirm_dialogue', 'confirm_dialogue', 'back']);

    // Escape works even while typing inside Flight Code / Chat / Settings text inputs!
    const inp = makeRouterHarness({ isTextInputFocused: true, activeModal: 'islands' });
    expect(routeKeyboardCommand('KeyA', false, inp.state, inp.actions).handled).toBe(false);
    expect(routeKeyboardCommand('Space', false, inp.state, inp.actions).handled).toBe(false);
    expect(routeKeyboardCommand('Escape', false, inp.state, inp.actions).handled).toBe(true);
    expect(inp.log).toEqual(['blur', 'back']);
  });

  it('routes Radial Overlay toggle/aim/confirm/quick-pick, Modal tabs/scroll/confirm, and Placement Space/Enter/E/R/Esc cleanly', () => {
    // 1. Radial Overlay
    const rad = makeRouterHarness({ isRadialOpen: true, radialKind: 'tool_ring' });
    routeKeyboardCommand('KeyD', false, rad.state, rad.actions);
    routeKeyboardCommand('Space', false, rad.state, rad.actions);
    routeKeyboardCommand('KeyX', false, rad.state, rad.actions);
    routeKeyboardCommand('Digit2', false, rad.state, rad.actions);
    expect(rad.log).toEqual(['aim:1,0', 'confirm_radial', 'radial:tool_ring', 'tool:critter_net', 'close_radial']);

    // 2. Modal Screens ([ / ] tabs, Arrow scroll, Save & Exit Space confirm, Focused button Space click)
    const mod = makeRouterHarness({ activeModal: 'critterpedia' });
    routeKeyboardCommand('BracketLeft', false, mod.state, mod.actions);
    routeKeyboardCommand('BracketRight', false, mod.state, mod.actions);
    routeKeyboardCommand('ArrowDown', false, mod.state, mod.actions);
    expect(mod.log).toEqual(['tab:-1', 'tab:1', 'scroll:96']);

    const saveMod = makeRouterHarness({ activeModal: 'save_exit' });
    routeKeyboardCommand('Space', false, saveMod.state, saveMod.actions);
    expect(saveMod.log).toEqual(['bulk_confirm']);

    const btnMod = makeRouterHarness({ activeModal: 'shop', hasFocusedModalButton: true });
    routeKeyboardCommand('Space', false, btnMod.state, btnMod.actions);
    expect(btnMod.log).toEqual(['click_focused']);

    // 3. Placement Mode: Space, Enter, and E all confirm placement (NEVER world primaryAction!); R rotates; Esc cancels!
    const plc = makeRouterHarness({ isPlacementActive: true });
    routeKeyboardCommand('KeyR', false, plc.state, plc.actions);
    routeKeyboardCommand('KeyE', false, plc.state, plc.actions);
    routeKeyboardCommand('Enter', false, plc.state, plc.actions);
    routeKeyboardCommand('Space', false, plc.state, plc.actions);
    routeKeyboardCommand('Escape', false, plc.state, plc.actions);
    expect(plc.log).toEqual(['place_rotate', 'place_confirm', 'place_confirm', 'place_confirm', 'place_cancel']);
  });

  it('never displays dead/inactive buttons in controls hint bars across modals, chat, and indoor rooms', () => {
    // Shop/Museum indoor hints say Pockets (NOT Decorate) and Space (matching the floating pill!)
    const shopInKb = renderControlsHintBar('kb_mouse', 'INDOORS', { isHomeIndoor: false });
    expect(shopInKb).toContain('Space');
    expect(shopInKb).toContain('Pockets');
    expect(shopInKb).not.toContain('Decorate');

    const houseInKb = renderControlsHintBar('kb_mouse', 'INDOORS', { isHomeIndoor: true });
    expect(houseInKb).toContain('Space');
    expect(houseInKb).toContain('Decorate');

    // Controller modals ONLY show Grab inside Bag, Tabs inside PugPhone apps, Bulk inside Shop/Museum/Tasks/Save!
    const critXbox = renderControlsHintBar('xbox', 'MENU', { modal: 'critterpedia', openedFromPhone: true });
    expect(critXbox).toContain('Scroll');
    expect(critXbox).toContain('Tabs');
    expect(critXbox).not.toContain('Grab');
    expect(critXbox).not.toContain('Bulk');

    const shopXbox = renderControlsHintBar('xbox', 'MENU', { modal: 'shop' });
    expect(shopXbox).toContain('Sell All');
    expect(shopXbox).not.toContain('Tabs');
    expect(shopXbox).not.toContain('Grab');

    const bagXbox = renderControlsHintBar('xbox', 'MENU', { modal: 'inventory' });
    expect(bagXbox).toContain('Grab');
    expect(bagXbox).not.toContain('Tabs');

    const chatHint = renderControlsHintBar('kb_mouse', 'MENU', { chatOpen: true });
    expect(chatHint).toContain('Send');
    expect(chatHint).toContain('Cancel');
  });

  it('guarantees 1-to-1 engine parity: Dig, Tree Shake, and Zen Garden outer-rim prompts ALWAYS execute the promised action', () => {
    const fixedNow = new Date('2026-12-22T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);
    const p = engine.state.player;

    // 1. Holding Fishing Rod over a Dig Spot -> HUD prompts 'Dig' AND primaryAction() ACTUALLY digs the fossil!
    const spot = engine.state.digSpots.find((d) => !d.dug)!;
    p.equippedTool = 'fishing_rod';
    p.x = spot.x + 0.5;
    p.z = spot.z + 1.0;
    p.yaw = Math.PI; // Facing North straight at the dig spot
    p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');
    expect(engine.getContextPrompt()?.label).toBe('Dig');
    engine.primaryAction(fixedNow);
    expect(spot.dug).toBe(true);

    // 2. Holding Fishing Rod facing a Fruit Tree -> HUD prompts 'Shake' AND primaryAction() ACTUALLY shakes fruit!
    const tree = engine.state.trees.find((t) => t.hasFruit && t.kind === 'oak')!;
    p.equippedTool = 'fishing_rod';
    p.x = tree.x + 0.5;
    p.z = tree.z + 1.3;
    p.yaw = Math.PI;
    p.y = engine.getElevationAtCurrent(p.x, p.z, 'island');
    expect(engine.getContextPrompt()?.label).toBe('Shake');
    engine.primaryAction(fixedNow);
    expect(tree.hasFruit).toBe(false);

    // 3. Standing in the Zen Garden outer rim-catch lane while raking -> 'Pattern' (F) AND 'Done' (Space) BOTH work!
    p.x = HOME_ZEN_GARDEN.centerX;
    p.z = HOME_ZEN_GARDEN.maxZ - 0.5;
    p.y = HOME_ZEN_GARDEN.elevation;
    expect(engine.toggleZenRakeMode()).toBe(true);
    p.z = HOME_ZEN_GARDEN.maxZ + 0.75; // 0.75m outside rim (inside 0.90m catch lane!)
    expect(engine.getContextPrompt()?.label).toBe('Done');
    expect(engine.getSecondaryPrompt()?.label).toBe('Pattern');
    const prevPreset = engine.state.zenGarden.preset;
    expect(engine.secondaryInteract(fixedNow)).toBe(true);
    expect(engine.state.zenGarden.preset).not.toBe(prevPreset);
    engine.primaryAction(fixedNow);
    expect(engine.isZenRaking()).toBe(false);
  });

  it('hardens GamepadController against undefined/throwing rumble, NaN axes, pre-connected button baselines, stick-drift thrashing, and multi-slot HID devices', () => {
    const winListeners = new Map<string, Array<(e: unknown) => void>>();
    const origWindow = (globalThis as unknown as { window?: unknown }).window;
    const origNav = (globalThis as unknown as { navigator?: unknown }).navigator;
    let activePads: Array<Gamepad | null> = [];

    (globalThis as unknown as { window: unknown }).window = {
      addEventListener: (type: string, fn: (e: unknown) => void, opts?: { signal?: AbortSignal }) => {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
        opts?.signal?.addEventListener('abort', () => {
          const arr = winListeners.get(type);
          if (arr) winListeners.set(type, arr.filter((x) => x !== fn));
        });
      }
    };
    (globalThis as unknown as { navigator: unknown }).navigator = {
      getGamepads: () => activePads
    };

    const schemeChanges: string[] = [];
    const actions: string[] = [];
    const stickMoves: Array<[number, number]> = [];
    const noop = () => {};
    const cb: GamepadCallbacks = {
      isRadialOpen: () => false,
      isMenuOpen: () => false,
      isDialogueOpen: () => false,
      isSwimming: () => false,
      isIndoors: () => false,
      isPlacementActive: () => false,
      canCreepWithPrimary: () => false,
      onSchemeChange: (s) => schemeChanges.push(s),
      onMoveStick: (x, z) => stickMoves.push([x, z]),
      onMoveModifiers: noop,
      onPrimaryAction: () => actions.push('primary'),
      onSecondaryInteract: () => actions.push('secondary'),
      onCancelAction: noop,
      onToggleBag: () => actions.push('bag'),
      onOpenRadial: (k) => actions.push(`radial:${k}`),
      onCycleTool: noop,
      onUnequipTool: noop,
      onToggleIndoorLights: noop,
      onToggleArrangeMode: noop,
      onOpenHomeStorage: noop,
      onRadialAim: noop,
      onRadialConfirm: noop,
      onRadialCancel: noop,
      onOpenHub: () => actions.push('hub'),
      onOpenChat: () => actions.push('chat'),
      onCyclePhotoFilter: noop,
      onOpenSaveExit: noop,
      onOpenTasks: noop,
      onBulkConfirm: noop,
      onSnapCameraTilt: noop,
      onOrbitIndoorCamera: noop,
      onCycleModalTab: noop,
      onCloseOverlay: noop,
      onDialogueConfirm: noop,
      onPlacementNudge: noop,
      onPlacementRotate: noop,
      onPlacementConfirm: noop,
      onPlacementCancel: noop,
      onMenuNavigate: noop,
      onMenuConfirm: noop,
      onMenuSecondary: noop,
      onMenuScroll: noop
    };

    const makePad = (
      index: number,
      id: string,
      pressed: number[],
      axes: number[],
      vib?: { playEffect?: () => unknown },
      mapping: GamepadMappingType = 'standard'
    ): Gamepad => ({
      id,
      index,
      connected: true,
      mapping,
      axes,
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: pressed.includes(i),
        touched: pressed.includes(i),
        value: pressed.includes(i) ? 1 : 0
      })),
      timestamp: 0,
      hapticActuators: [],
      vibrationActuator: vib
    } as unknown as Gamepad);

    try {
      const gp = new GamepadController(cb);

      // 1. Pre-connected non-standard HID peripheral with a stuck resting button (btn 5) & drift MUST NOT fire phantom actions!
      activePads = [makePad(0, 'Generic DirectInput Device', [5], [0, 0, 0.28, 0], { playEffect: () => undefined }, '')];
      gp.poll(0.016);
      expect(actions).toEqual([]);

      // 2. Pressing keyboard keys while a standard Xbox stick has resting 0.28 drift MUST NOT ping-pong back to Xbox!
      activePads = [makePad(0, 'Xbox Wireless Controller (045e)', [], [0, 0, 0.28, 0], { playEffect: () => undefined }, 'standard')];
      const keydownHandlers = winListeners.get('keydown') ?? [];
      for (let i = 0; i < 6; i++) {
        keydownHandlers.forEach((fn) => fn({ key: 'd', repeat: i > 0 }));
        gp.poll(0.016);
      }
      expect(gp.getEffectiveScheme()).toBe('kb_mouse');

      // 3. Rumble when playEffect returns undefined OR throws synchronously MUST NEVER throw!
      activePads = [makePad(0, 'Xbox Wireless Controller (045e)', [0], [0, 0, 0, 0], { playEffect: () => undefined })];
      gp.poll(0.5);
      expect(gp.getEffectiveScheme()).toBe('xbox');
      expect(() => gp.rumble(120, 0.5, 0.3)).not.toThrow();

      activePads = [makePad(0, 'Xbox Wireless Controller (045e)', [], [NaN, Infinity, -Infinity, 0], {
        playEffect: () => { throw new Error('driver busy'); }
      })];
      expect(() => gp.poll(0.016)).not.toThrow();
      expect(() => gp.rumble(120, 0.5, 0.3)).not.toThrow();
      const lastStick = stickMoves[stickMoves.length - 1] ?? [0, 0];
      expect(Number.isFinite(lastStick[0])).toBe(true);
      expect(Number.isFinite(lastStick[1])).toBe(true);

      // 4. Slot 0 idle virtual HID device + Slot 1 real PlayStation controller pushing stick -> dynamically adopts Slot 1!
      activePads = [
        makePad(0, 'Generic Virtual HID Pedal', [], [0, 0, 0, 0]),
        makePad(1, 'Sony DualSense Wireless Controller (054c)', [], [0.85, 0, 0, 0])
      ];
      gp.poll(0.5);
      expect(gp.getEffectiveScheme()).toBe('playstation');
      expect(gp.isStickMoving()).toBe(true);

      // 5. Missing e.gamepad on gamepadconnected/disconnected & dispose() cleanup
      const connHandlers = winListeners.get('gamepadconnected') ?? [];
      expect(() => connHandlers.forEach((fn) => fn({}))).not.toThrow();
      gp.dispose();
      expect((winListeners.get('keydown') ?? []).length).toBe(0);
    } finally {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
      (globalThis as unknown as { navigator?: unknown }).navigator = origNav;
    }
  });
});
