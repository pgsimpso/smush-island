import {
  detectControllerFamily,
  getControllerMapping,
  type ControllerFamily,
  type InputContextState,
  type InputOverride,
  type InputScheme
} from './inputPrompts';

export type RadialKind = 'tool_ring' | 'emotes';
export type LbWorldBinding = 'photo_filter' | 'tool_ring';

export interface GamepadCallbacks {
  // Explicit state queries driving the 5-state ACNH input state machine
  isRadialOpen: () => boolean;
  isMenuOpen: () => boolean;
  isDialogueOpen: () => boolean;
  isChatOpen?: () => boolean;
  isSwimming: () => boolean;
  isIndoors: () => boolean;
  isPlacementActive: () => boolean;
  /** True when precision tool (e.g. Critter Net) is held and no higher-priority NPC/door/puzzle target is in front. */
  canCreepWithPrimary: () => boolean;

  onSchemeChange: (scheme: InputScheme, controllerName: string | null) => void;
  onMoveStick: (x: number, z: number) => void;
  onMoveModifiers: (mods: { sprint: boolean; creep: boolean }) => void;

  // Universal Contextual Face Buttons
  onPrimaryAction: () => void;
  onSecondaryInteract: () => void;
  onCancelAction: () => void;
  onToggleBag: () => void;

  // D-Pad OVERWORLD (Tool Ring, Cycle, Stow)
  onOpenRadial: (kind: RadialKind) => void;
  onCycleTool: (dir: -1 | 1) => void;
  onUnequipTool: () => void;

  // D-Pad INDOORS (Lighting, Arrange, Storage)
  onToggleIndoorLights: () => void;
  onToggleArrangeMode: () => void;
  onOpenHomeStorage: () => void;

  // Radial Overlay controls
  onRadialAim: (x: number, y: number) => void;
  onRadialConfirm: () => void;
  onRadialCancel: () => void;

  // Shoulders, Triggers & System Buttons
  onOpenHub: () => void;
  onOpenChat: () => void;
  onCyclePhotoFilter: () => void;
  onOpenSaveExit: () => void;
  onOpenTasks: () => void;
  onBulkConfirm: () => void;

  // Right Stick Camera & Menu Scroll
  onSnapCameraTilt: (dir: -1 | 1) => void;
  onOrbitIndoorCamera: (dx: number, dy: number, dt: number) => void;

  // Menu & Dialogue
  onCycleModalTab: (dir: -1 | 1) => void;
  onCloseOverlay: () => void;
  onDialogueConfirm: () => void;
  onMenuNavigate: (dx: number, dy: number) => void;
  onMenuConfirm: () => void;
  onMenuSecondary: () => void;
  onMenuScroll: (deltaPx: number) => void;

  // Furniture Placement Sub-Mode
  onPlacementNudge: (dx: number, dz: number) => void;
  onPlacementRotate: () => void;
  onPlacementConfirm: () => void;
  onPlacementCancel: () => void;

  // Optional convenience stick clicks
  onCycleZoom?: () => void;
}

const DEADZONE = 0.2;
const SCHEME_STICK_THRESHOLD = 0.38;
const SCHEME_AXIS_DELTA = 0.14;
const SCHEME_SWITCH_COOLDOWN_SEC = 0.35;
const NAV_INITIAL_DELAY = 0.28;
const NAV_REPEAT_RATE = 0.125;
const SPRINT_HOLD_THRESHOLD = 0.16;
const CREEP_HOLD_THRESHOLD = 0.20;
const TILT_ENGAGE_THRESHOLD = 0.58;
const TILT_RELEASE_THRESHOLD = 0.25;

const readPadButtons = (pad: Gamepad): boolean[] => {
  const btns = pad.buttons;
  if (!btns || typeof btns.length !== 'number') return [];
  const out = new Array<boolean>(btns.length);
  for (let i = 0; i < btns.length; i++) {
    const b = btns[i];
    out[i] = Boolean(b?.pressed || (typeof b?.value === 'number' && Number.isFinite(b.value) && b.value > 0.55));
  }
  return out;
};

const safeAxis = (pad: Gamepad, idx: number): number => {
  const v = pad.axes?.[idx];
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
};

/**
 * Contextual, low-dexterity Gamepad Controller modeled after Animal Crossing: New Horizons.
 * Routes every input cleanly through explicit `InputContextState` handlers:
 * `OVERWORLD` | `INDOORS` | `SWIMMING` | `RADIAL_OVERLAY` | `MENU`.
 */
export class GamepadController {
  private detectedScheme: InputScheme = 'kb_mouse';
  private override: InputOverride = 'auto';
  private lbWorldBinding: LbWorldBinding = 'photo_filter';
  private connectedFamily: ControllerFamily | null = null;
  private connectedName: string | null = null;
  private activePadIndex: number | null = null;

  private prevButtons: boolean[] = [];
  private padInitializedIndex: number | null = null;
  private restAxes: [number, number, number, number] = [0, 0, 0, 0];
  private schemeCooldown = 0;
  private eventAbort = new AbortController();
  private navDirKey = '';
  private navHoldTimer = 0;
  private navRepeatTimer = 0;
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;
  private stickActive = false;

  // Clean tap-vs-hold state trackers for Cancel/Run (sprint) and Primary Action (net creep-walk)
  private cancelHoldTime = 0;
  private cancelHeld = false;
  private sprinting = false;

  private primaryHoldTime = 0;
  private primaryHeldForCreep = false;
  private creeping = false;

  // Edge-triggered discrete 3-step Overworld vertical camera tilt latch
  private tiltLatched = false;
  private lastContext: InputContextState = 'OVERWORLD';

  constructor(private cb: GamepadCallbacks) {
    this.bindEvents();
  }

  public getEffectiveScheme(): InputScheme {
    return this.override === 'auto' ? this.detectedScheme : this.override;
  }

  public getOverride(): InputOverride {
    return this.override;
  }

  public getLbWorldBinding(): LbWorldBinding {
    return this.lbWorldBinding;
  }

  public setLbWorldBinding(binding: LbWorldBinding): void {
    this.lbWorldBinding = binding;
  }

  public getConnectedName(): string | null {
    return this.connectedName;
  }

  public setOverride(next: InputOverride): void {
    this.override = next;
    this.cb.onSchemeChange(this.getEffectiveScheme(), this.connectedName);
  }

  public resolveContextState(): InputContextState {
    if (this.cb.isRadialOpen()) return 'RADIAL_OVERLAY';
    if (this.cb.isMenuOpen() || this.cb.isDialogueOpen()) return 'MENU';
    if (this.cb.isSwimming()) return 'SWIMMING';
    if (this.cb.isIndoors()) return 'INDOORS';
    return 'OVERWORLD';
  }

  public isSprinting(): boolean { return this.sprinting; }
  public isCreeping(): boolean { return this.creeping; }
  public isStickMoving(): boolean { return this.stickActive; }

  public dispose(): void {
    this.eventAbort.abort();
    this.activePadIndex = null;
    this.padInitializedIndex = null;
    this.connectedFamily = null;
    this.connectedName = null;
    this.prevButtons = [];
    this.stickActive = false;
    this.clearModifiers();
  }

  public rumble(durationMs = 80, weak = 0.25, strong = 0.15): void {
    if (this.detectedScheme === 'kb_mouse' || this.activePadIndex === null) return;
    const pad = this.getActiveGamepad();
    const act = (pad as unknown as {
      vibrationActuator?: { playEffect?: (t: string, p: Record<string, number>) => Promise<unknown> | void };
    })?.vibrationActuator;
    if (typeof act?.playEffect === 'function') {
      try {
        const res = act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: Math.min(1, Math.max(0, weak)),
          strongMagnitude: Math.min(1, Math.max(0, strong))
        });
        if (res && typeof (res as Promise<unknown>).catch === 'function') {
          void (res as Promise<unknown>).catch(() => {});
        }
      } catch {
        /* Ignore unsupported or busy browser haptic drivers */
      }
    }
  }

  private switchDetected(scheme: InputScheme, bypassCooldown = false): void {
    if (this.detectedScheme === scheme) return;
    if (!bypassCooldown && this.schemeCooldown > 0) return;
    this.detectedScheme = scheme;
    this.schemeCooldown = SCHEME_SWITCH_COOLDOWN_SEC;
    if (this.override === 'auto') {
      this.cb.onSchemeChange(scheme, this.connectedName);
    }
  }

  private clearModifiers(): void {
    if (this.sprinting || this.creeping) {
      this.sprinting = false;
      this.creeping = false;
      this.cb.onMoveModifiers({ sprint: false, creep: false });
    }
    this.cancelHeld = false;
    this.cancelHoldTime = 0;
    this.primaryHeldForCreep = false;
    this.primaryHoldTime = 0;
  }

  private bindEvents(): void {
    const signal = this.eventAbort.signal;
    window.addEventListener('keydown', (e) => {
      if (e.repeat || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      this.switchDetected('kb_mouse', true);
    }, { signal });
    window.addEventListener('pointerdown', () => this.switchDetected('kb_mouse', true), { signal });
    window.addEventListener('wheel', () => this.switchDetected('kb_mouse'), { passive: true, signal });
    window.addEventListener('pointermove', (e) => {
      if (this.lastPointerX === null || this.lastPointerY === null) {
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        return;
      }
      if (Math.hypot(e.clientX - this.lastPointerX, e.clientY - this.lastPointerY) > 16) {
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.switchDetected('kb_mouse');
      }
    }, { passive: true, signal });

    window.addEventListener('gamepadconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      if (!gp) return;
      this.activePadIndex = gp.index;
      this.padInitializedIndex = gp.index;
      this.connectedFamily = detectControllerFamily(gp.id);
      this.connectedName = gp.id;
      this.prevButtons = readPadButtons(gp);
      this.restAxes = [safeAxis(gp, 0), safeAxis(gp, 1), safeAxis(gp, 2), safeAxis(gp, 3)];
      this.switchDetected(this.connectedFamily, true);
    }, { signal });

    window.addEventListener('gamepaddisconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      if (!gp) return;
      if (this.activePadIndex === gp.index) {
        this.activePadIndex = null;
        this.padInitializedIndex = null;
        this.connectedFamily = null;
        this.connectedName = null;
        this.prevButtons = [];
        this.restAxes = [0, 0, 0, 0];
        this.stickActive = false;
        this.clearModifiers();
        this.cb.onMoveStick(0, 0);
        this.switchDetected('kb_mouse', true);
      }
    }, { signal });
  }

  private getActiveGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    let pads: (Gamepad | null)[] | ArrayLike<Gamepad | null>;
    try {
      pads = navigator.getGamepads();
    } catch {
      return null;
    }
    if (!pads) return null;

    // Prefer a connected pad that actually has deliberate input so virtual/idle HID slots never shadow a real controller
    let fallback: Gamepad | null = null;
    if (this.activePadIndex !== null && pads[this.activePadIndex]?.connected) {
      fallback = pads[this.activePadIndex];
    }
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      if (!fallback) fallback = gp;
      if (gp.index !== this.activePadIndex) {
        const hasBtn = readPadButtons(gp).some(Boolean);
        const hasStick = Math.hypot(safeAxis(gp, 0), safeAxis(gp, 1)) > SCHEME_STICK_THRESHOLD;
        if (hasBtn || hasStick) {
          this.activePadIndex = gp.index;
          this.connectedFamily = detectControllerFamily(gp.id);
          this.connectedName = gp.id;
          return gp;
        }
      }
    }
    if (fallback) {
      this.activePadIndex = fallback.index;
      this.connectedFamily = detectControllerFamily(fallback.id);
      this.connectedName = fallback.id;
    }
    return fallback;
  }

  /**
   * True circular radial deadzone so 360° analog movement ramps smoothly from 0.0 -> 1.0.
   */
  private radialStick(pad: Gamepad, ix: number, iy: number): [number, number] {
    const rawX = safeAxis(pad, ix);
    const rawY = safeAxis(pad, iy);
    const rawMag = Math.hypot(rawX, rawY);
    if (!Number.isFinite(rawMag) || rawMag <= DEADZONE) return [0, 0];
    const scaled = Math.min(1, (rawMag - DEADZONE) / (1 - DEADZONE));
    return [(rawX / rawMag) * scaled, (rawY / rawMag) * scaled];
  }

  public poll(dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.1, dt) : 0.016;
    if (this.schemeCooldown > 0) this.schemeCooldown = Math.max(0, this.schemeCooldown - safeDt);

    const pad = this.getActiveGamepad();
    if (!pad) {
      if (this.stickActive) {
        this.stickActive = false;
        this.cb.onMoveStick(0, 0);
      }
      this.padInitializedIndex = null;
      this.clearModifiers();
      return;
    }

    const family = detectControllerFamily(pad.id);
    if (this.connectedFamily !== family || this.connectedName !== pad.id) {
      this.connectedFamily = family;
      this.connectedName = pad.id;
    }

    const curr = readPadButtons(pad);
    const rawAx: [number, number, number, number] = [safeAxis(pad, 0), safeAxis(pad, 1), safeAxis(pad, 2), safeAxis(pad, 3)];
    const [lx, ly] = this.radialStick(pad, 0, 1);
    const [rx, ry] = this.radialStick(pad, 2, 3);

    // Seed baseline on first sight: calibrate small resting stick drift (<= 0.38) immediately,
    // and seed button baseline for non-standard HID devices so resting DirectInput buttons never fire phantom clicks.
    const switchedPad = this.padInitializedIndex !== pad.index;
    if (switchedPad) {
      this.padInitializedIndex = pad.index;
      if (pad.mapping !== 'standard') {
        this.prevButtons = curr;
      }
      this.restAxes = [
        Math.abs(rawAx[0]) <= SCHEME_STICK_THRESHOLD ? rawAx[0] : 0,
        Math.abs(rawAx[1]) <= SCHEME_STICK_THRESHOLD ? rawAx[1] : 0,
        Math.abs(rawAx[2]) <= SCHEME_STICK_THRESHOLD ? rawAx[2] : 0,
        Math.abs(rawAx[3]) <= SCHEME_STICK_THRESHOLD ? rawAx[3] : 0
      ];
    }

    const justPressed = (idx: number) => Boolean(curr[idx]) && !Boolean(this.prevButtons[idx]);
    const justReleased = (idx: number) => !Boolean(curr[idx]) && Boolean(this.prevButtons[idx]);

    // Require a fresh button press or deliberate stick deflection away from resting drift before switching scheme from kb_mouse
    const anyNewPress = curr.some((v, i) => v && !Boolean(this.prevButtons[i]));
    const leftMag = Math.hypot(lx, ly);
    const rightMag = Math.hypot(rx, ry);
    const axisMovedFromRest =
      Math.hypot(rawAx[0] - this.restAxes[0], rawAx[1] - this.restAxes[1]) > SCHEME_AXIS_DELTA ||
      Math.hypot(rawAx[2] - this.restAxes[2], rawAx[3] - this.restAxes[3]) > SCHEME_AXIS_DELTA;
    const deliberateStick = (leftMag > SCHEME_STICK_THRESHOLD || rightMag > SCHEME_STICK_THRESHOLD) && axisMovedFromRest;

    if (anyNewPress || deliberateStick) {
      const switchingBetweenControllers = this.detectedScheme !== 'kb_mouse' && this.detectedScheme !== family;
      this.switchDetected(family, anyNewPress || switchedPad || switchingBetweenControllers);
    } else if (this.detectedScheme === 'kb_mouse' && leftMag === 0 && rightMag === 0) {
      // Gently track idle resting axes while user is on keyboard/mouse so tiny drift stays calibrated
      this.restAxes = rawAx;
    }

    const mappingFamily: ControllerFamily =
      this.override !== 'auto' && this.override !== 'kb_mouse' ? this.override : family;
    const map = getControllerMapping(mappingFamily);

    const ctx = this.resolveContextState();
    if (ctx !== this.lastContext) {
      this.lastContext = ctx;
      this.resetRepeatNav();
      if (ctx !== 'OVERWORLD') this.clearModifiers();
    }

    switch (ctx) {
      case 'RADIAL_OVERLAY':
        this.handleRadialOverlayState(curr, justPressed, lx, ly, map);
        break;
      case 'MENU':
        this.handleMenuState(curr, justPressed, lx, ly, ry, safeDt, map);
        break;
      case 'SWIMMING':
        this.handleSwimmingState(curr, justPressed, lx, ly, ry, map);
        break;
      case 'INDOORS':
        this.handleIndoorsState(curr, justPressed, lx, ly, rx, ry, safeDt, map);
        break;
      case 'OVERWORLD':
        this.handleOverworldState(curr, justPressed, justReleased, lx, ly, ry, safeDt, map);
        break;
    }

    this.prevButtons = curr;
  }

  private handleRadialOverlayState(
    curr: boolean[],
    justPressed: (i: number) => boolean,
    lx: number,
    ly: number,
    map: ReturnType<typeof getControllerMapping>
  ): void {
    if (this.stickActive) {
      this.stickActive = false;
      this.cb.onMoveStick(0, 0);
    }

    // Left Stick 360° directional slice selection (plus D-Pad accessibility fallback!)
    const dX = (curr[15] ? 1 : 0) - (curr[14] ? 1 : 0);
    const dY = (curr[13] ? 1 : 0) - (curr[12] ? 1 : 0);
    if (Math.hypot(lx, ly) > 0.25) {
      this.cb.onRadialAim(lx, ly);
    } else if (dX !== 0 || dY !== 0) {
      this.cb.onRadialAim(dX, dY);
    }

    if (justPressed(map.primaryActionBtn)) this.cb.onRadialConfirm();
    else if (
      justPressed(map.cancelRunBtn) ||
      justPressed(7) ||
      (this.lbWorldBinding === 'tool_ring' && justPressed(4))
    ) {
      this.cb.onRadialCancel();
    }
  }

  private handleMenuState(
    curr: boolean[],
    justPressed: (i: number) => boolean,
    lx: number,
    ly: number,
    ry: number,
    dt: number,
    map: ReturnType<typeof getControllerMapping>
  ): void {
    if (this.stickActive) {
      this.stickActive = false;
      this.cb.onMoveStick(0, 0);
    }

    if (this.cb.isDialogueOpen()) {
      this.resetRepeatNav();
      if (justPressed(map.primaryActionBtn)) this.cb.onDialogueConfirm();
      else if (justPressed(map.cancelRunBtn)) this.cb.onCloseOverlay();
      return;
    }

    if (justPressed(map.cancelRunBtn)) this.cb.onCloseOverlay();
    else if (justPressed(map.primaryActionBtn)) this.cb.onMenuConfirm();
    else if (!this.cb.isChatOpen?.()) {
      if (justPressed(map.secondaryInteractBtn)) this.cb.onMenuSecondary();
      else if (justPressed(4)) this.cb.onCycleModalTab(-1);
      else if (justPressed(5)) this.cb.onCycleModalTab(1);
      else if (justPressed(map.inventoryBtn)) this.cb.onToggleBag();
      else if (justPressed(6)) this.cb.onOpenHub();
      else if (justPressed(9)) this.cb.onBulkConfirm();
      else if (justPressed(8)) this.cb.onOpenSaveExit();
    }

    // Right stick scrolls lists smoothly
    if (Math.abs(ry) > 0.05) this.cb.onMenuScroll(ry * 520 * dt);

    // Left stick or D-pad navigates spatial cursor/focus
    const nx = (curr[15] || lx > 0.45 ? 1 : 0) - (curr[14] || lx < -0.45 ? 1 : 0);
    const ny = (curr[13] || ly > 0.45 ? 1 : 0) - (curr[12] || ly < -0.45 ? 1 : 0);
    this.stepRepeatNav(nx, ny, dt, (dx, dy) => this.cb.onMenuNavigate(dx, dy));
  }

  private handleSwimmingState(
    _curr: boolean[],
    justPressed: (i: number) => boolean,
    lx: number,
    ly: number,
    ry: number,
    map: ReturnType<typeof getControllerMapping>
  ): void {
    this.resetRepeatNav();
    this.updateStickMovement(lx, ly);
    this.stepOverworldCameraTilt(ry);

    if (justPressed(map.primaryActionBtn)) this.cb.onPrimaryAction(); // Swim stroke!
    else if (justPressed(map.secondaryInteractBtn)) this.cb.onSecondaryInteract(); // Dive!
    else if (justPressed(map.cancelRunBtn)) this.cb.onCancelAction();
    else if (justPressed(map.inventoryBtn)) this.cb.onToggleBag();
    else if (justPressed(6)) this.cb.onOpenHub();
    else if (justPressed(7)) this.cb.onOpenRadial('emotes');
    else if (justPressed(5)) this.cb.onOpenChat();
    else if (justPressed(4)) { if (this.lbWorldBinding === 'photo_filter') this.cb.onCyclePhotoFilter(); }
    else if (justPressed(8)) this.cb.onOpenSaveExit();
    else if (justPressed(9)) this.cb.onOpenTasks();
  }

  private handleIndoorsState(
    curr: boolean[],
    justPressed: (i: number) => boolean,
    lx: number,
    ly: number,
    rx: number,
    ry: number,
    dt: number,
    map: ReturnType<typeof getControllerMapping>
  ): void {
    this.updateStickMovement(lx, ly);

    // Right Stick: Free 360° room camera orbit indoors!
    if (Math.hypot(rx, ry) > 0.05) {
      this.cb.onOrbitIndoorCamera(rx, ry, dt);
    }

    if (this.cb.isPlacementActive()) {
      const dx = (curr[15] ? 1 : 0) - (curr[14] ? 1 : 0);
      const dz = (curr[13] ? 1 : 0) - (curr[12] ? 1 : 0);
      this.stepRepeatNav(dx, dz, dt, (mx, mz) => this.cb.onPlacementNudge(mx, mz));
      if (justPressed(map.primaryActionBtn)) this.cb.onPlacementConfirm();
      else if (justPressed(map.secondaryInteractBtn) || justPressed(5)) this.cb.onPlacementRotate();
      else if (justPressed(map.cancelRunBtn)) this.cb.onPlacementCancel();
      return;
    }

    this.resetRepeatNav();

    // Face Buttons
    if (justPressed(map.primaryActionBtn)) this.cb.onPrimaryAction();
    else if (justPressed(map.secondaryInteractBtn)) this.cb.onSecondaryInteract();
    else if (justPressed(map.inventoryBtn)) this.cb.onToggleBag();
    else if (justPressed(map.cancelRunBtn)) this.cb.onCancelAction();
    // D-Pad INDOORS: Up = Room Lights, Down = Arrange Furniture, Right = Home Storage!
    else if (justPressed(12)) this.cb.onToggleIndoorLights();
    else if (justPressed(13)) this.cb.onToggleArrangeMode();
    else if (justPressed(15)) this.cb.onOpenHomeStorage();
    // Shoulders, Triggers & System
    else if (justPressed(6)) this.cb.onOpenHub();
    else if (justPressed(7)) this.cb.onOpenRadial('emotes');
    else if (justPressed(5)) this.cb.onOpenChat();
    else if (justPressed(4)) { if (this.lbWorldBinding === 'photo_filter') this.cb.onCyclePhotoFilter(); }
    else if (justPressed(8)) this.cb.onOpenSaveExit();
    else if (justPressed(9)) this.cb.onOpenTasks();
    else if (justPressed(11)) this.cb.onCycleZoom?.();
  }

  private handleOverworldState(
    curr: boolean[],
    justPressed: (i: number) => boolean,
    justReleased: (i: number) => boolean,
    lx: number,
    ly: number,
    ry: number,
    dt: number,
    map: ReturnType<typeof getControllerMapping>
  ): void {
    this.updateStickMovement(lx, ly);

    // Right Stick: 3 discrete vertical camera presets (Overhead / Standard / Sky; NO horizontal spin!)
    this.stepOverworldCameraTilt(ry);

    if (this.cb.isPlacementActive()) {
      this.clearModifiers();
      const dx = (curr[15] ? 1 : 0) - (curr[14] ? 1 : 0);
      const dz = (curr[13] ? 1 : 0) - (curr[12] ? 1 : 0);
      this.stepRepeatNav(dx, dz, dt, (mx, mz) => this.cb.onPlacementNudge(mx, mz));
      if (justPressed(map.primaryActionBtn)) this.cb.onPlacementConfirm();
      else if (justPressed(map.secondaryInteractBtn) || justPressed(5)) this.cb.onPlacementRotate();
      else if (justPressed(map.cancelRunBtn)) this.cb.onPlacementCancel();
      return;
    }

    this.resetRepeatNav();

    // 1. Clean Tap-vs-Hold for Cancel/Run (Hold = Sprint, Tap = Cancel!)
    if (justPressed(map.cancelRunBtn)) {
      this.cancelHeld = true;
      this.cancelHoldTime = 0;
    } else if (curr[map.cancelRunBtn] && this.cancelHeld) {
      this.cancelHoldTime += dt;
      if (this.cancelHoldTime >= SPRINT_HOLD_THRESHOLD && !this.sprinting) {
        this.sprinting = true;
        this.cb.onMoveModifiers({ sprint: true, creep: this.creeping });
      }
    } else if (justReleased(map.cancelRunBtn) && this.cancelHeld) {
      const wasSprint = this.sprinting;
      this.cancelHeld = false;
      this.cancelHoldTime = 0;
      if (wasSprint) {
        this.sprinting = false;
        this.cb.onMoveModifiers({ sprint: false, creep: this.creeping });
      } else {
        this.cb.onCancelAction();
      }
    }

    // 2. Clean Tap-vs-Hold for Primary Action (Hold w/ precision Net = Creep-Walk, Release = Swing; all other targets = instant press!)
    if (justPressed(map.primaryActionBtn)) {
      if (this.cb.canCreepWithPrimary()) {
        this.primaryHeldForCreep = true;
        this.primaryHoldTime = 0;
      } else {
        this.cb.onPrimaryAction();
      }
    } else if (curr[map.primaryActionBtn] && this.primaryHeldForCreep) {
      this.primaryHoldTime += dt;
      if (this.primaryHoldTime >= CREEP_HOLD_THRESHOLD && !this.creeping) {
        this.creeping = true;
        this.cb.onMoveModifiers({ sprint: this.sprinting, creep: true });
      }
    } else if (justReleased(map.primaryActionBtn) && this.primaryHeldForCreep) {
      const wasCreeping = this.creeping;
      this.primaryHeldForCreep = false;
      this.primaryHoldTime = 0;
      if (wasCreeping) {
        this.creeping = false;
        this.cb.onMoveModifiers({ sprint: this.sprinting, creep: false });
      }
      // Both quick tap (<0.20s) AND releasing from creep-walk cleanly trigger the tool swing!
      this.cb.onPrimaryAction();
    }

    // 3. Secondary Face Buttons, D-Pad Overworld, Shoulders, Triggers & System
    if (justPressed(map.secondaryInteractBtn)) this.cb.onSecondaryInteract();
    else if (justPressed(map.inventoryBtn)) this.cb.onToggleBag();
    // D-Pad OVERWORLD: Up = Tool Ring, Left/Right = Cycle Tools, Down = Stow Tool!
    else if (justPressed(12)) this.cb.onOpenRadial('tool_ring');
    else if (justPressed(14)) this.cb.onCycleTool(-1);
    else if (justPressed(15)) this.cb.onCycleTool(1);
    else if (justPressed(13)) this.cb.onUnequipTool();
    // Shoulders & Triggers
    else if (justPressed(6)) this.cb.onOpenHub();
    else if (justPressed(7)) this.cb.onOpenRadial('emotes');
    else if (justPressed(5)) this.cb.onOpenChat();
    else if (justPressed(4)) this.triggerLbWorldShortcut();
    // System Buttons
    else if (justPressed(8)) this.cb.onOpenSaveExit();
    else if (justPressed(9)) this.cb.onOpenTasks();
    else if (justPressed(11)) this.cb.onCycleZoom?.();
  }

  private triggerLbWorldShortcut(): void {
    if (this.lbWorldBinding === 'tool_ring') {
      this.cb.onOpenRadial('tool_ring');
    } else {
      this.cb.onCyclePhotoFilter();
    }
  }

  private updateStickMovement(lx: number, ly: number): void {
    const moving = Math.hypot(lx, ly) > 0.01;
    if (moving || this.stickActive) {
      this.stickActive = moving;
      this.cb.onMoveStick(lx, ly);
    }
  }

  private stepOverworldCameraTilt(ry: number): void {
    if (Math.abs(ry) <= TILT_RELEASE_THRESHOLD) {
      this.tiltLatched = false;
      return;
    }
    if (!this.tiltLatched && Math.abs(ry) >= TILT_ENGAGE_THRESHOLD) {
      this.tiltLatched = true;
      // Push Right Stick UP (ry < 0) -> tilt higher toward Overhead (-1); DOWN (ry > 0) -> lower toward Sky View (+1)
      this.cb.onSnapCameraTilt(ry < 0 ? -1 : 1);
    }
  }

  private resetRepeatNav(): void {
    this.navDirKey = '';
    this.navHoldTimer = 0;
    this.navRepeatTimer = 0;
  }

  private stepRepeatNav(dx: number, dy: number, dt: number, fire: (x: number, y: number) => void): void {
    if (dx === 0 && dy === 0) {
      this.resetRepeatNav();
      return;
    }
    const key = `${dx},${dy}`;
    if (key !== this.navDirKey) {
      this.navDirKey = key;
      this.navHoldTimer = 0;
      this.navRepeatTimer = 0;
      fire(dx, dy);
      return;
    }
    this.navHoldTimer += dt;
    if (this.navHoldTimer >= NAV_INITIAL_DELAY) {
      this.navRepeatTimer += dt;
      if (this.navRepeatTimer >= NAV_REPEAT_RATE) {
        this.navRepeatTimer -= NAV_REPEAT_RATE;
        fire(dx, dy);
      }
    }
  }
}
