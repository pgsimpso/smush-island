export type InputScheme = 'kb_mouse' | 'xbox' | 'playstation' | 'nintendo' | 'generic';
export type ControllerFamily = Exclude<InputScheme, 'kb_mouse'>;
export type InputOverride = 'auto' | InputScheme;

export type InputContextState =
  | 'OVERWORLD'
  | 'INDOORS'
  | 'SWIMMING'
  | 'RADIAL_OVERLAY'
  | 'MENU';

export type HintContext =
  | InputContextState
  | 'placement'
  | 'dialogue'
  | 'world'
  | 'modal';

export type PromptAction =
  | 'move'
  | 'use_tool'
  | 'interact'
  | 'bark'
  | 'pickup'
  | 'confirm'
  | 'cancel'
  | 'sprint'
  | 'rotate'
  | 'bag'
  | 'menus'
  | 'tasks'
  | 'save_exit'
  | 'breeds'
  | 'zoom'
  | 'camera_tilt'
  | 'camera_orbit'
  | 'tool_ring'
  | 'emotes'
  | 'chat'
  | 'photo_filter'
  | 'stow_tool'
  | 'prev_tool'
  | 'next_tool'
  | 'prev_tab'
  | 'next_tab'
  | 'indoor_light'
  | 'indoor_arrange'
  | 'indoor_storage'
  | 'tool_1'
  | 'tool_2'
  | 'tool_3'
  | 'tool_4'
  | 'tool_5';

export interface GlyphSpec {
  label: string;
  cls: string;
  text: string;
}

export interface ControllerMapping {
  /** Switch A (1) / Xbox A (0) / PS Cross (0) — universal contextual primary action & confirm */
  primaryActionBtn: number;
  /** Switch B (0) / Xbox B (1) / PS Circle (1) — tap cancel, hold sprint */
  cancelRunBtn: number;
  /** Switch Y (2) / Xbox X (2) / PS Square (2) — non-tool physical interact, pickup, dive, reorder, rotate */
  secondaryInteractBtn: number;
  /** Switch X (3) / Xbox Y (3) / PS Triangle (3) — toggle Pocket Bag / Inventory */
  inventoryBtn: number;
  // Backward-compatible aliases so existing callers & tests remain clean
  confirmBtn: number;
  cancelBtn: number;
  interactBtn: number;
  bagBtn: number;
  rotateBtn: number;
  pickupBtn: number;
}

/**
 * Detects controller hardware family from W3C Gamepad.id string.
 * Covers USB vendor IDs (045e Microsoft, 054c Sony, 057e Nintendo) and common driver names.
 */
export function detectControllerFamily(gamepadId: string): ControllerFamily {
  const id = (gamepadId || '').toLowerCase();
  if (
    id.includes('nintendo') ||
    id.includes('switch') ||
    id.includes('joy-con') ||
    id.includes('joycon') ||
    id.includes('pro controller') ||
    id.includes('057e')
  ) {
    return 'nintendo';
  }
  if (
    id.includes('xbox') ||
    id.includes('xinput') ||
    id.includes('microsoft') ||
    id.includes('045e') ||
    id.includes('x-box')
  ) {
    return 'xbox';
  }
  if (
    id.includes('playstation') ||
    id.includes('dualshock') ||
    id.includes('dualsense') ||
    id.includes('sony') ||
    id.includes('054c') ||
    id.includes('ps4') ||
    id.includes('ps5') ||
    id.includes('wireless controller')
  ) {
    return 'playstation';
  }
  return 'generic';
}

export function getControllerMapping(family: ControllerFamily): ControllerMapping {
  // Standard W3C indices: 0=South, 1=East, 2=West, 3=North
  if (family === 'nintendo') {
    // Authentic ACNH Switch mapping:
    // A (East=1) Primary Action/Confirm, B (South=0) Cancel/Run, Y (West=2) Secondary Interact/Pickup/Dive, X (North=3) Inventory
    return {
      primaryActionBtn: 1,
      cancelRunBtn: 0,
      secondaryInteractBtn: 2,
      inventoryBtn: 3,
      confirmBtn: 1,
      cancelBtn: 0,
      interactBtn: 2,
      bagBtn: 3,
      rotateBtn: 2,
      pickupBtn: 2
    };
  }
  // Xbox / PlayStation / Generic:
  // A/✕ (South=0) Primary Action/Confirm, B/○ (East=1) Cancel/Run, X/□ (West=2) Secondary Interact/Pickup/Dive, Y/△ (North=3) Inventory
  return {
    primaryActionBtn: 0,
    cancelRunBtn: 1,
    secondaryInteractBtn: 2,
    inventoryBtn: 3,
    confirmBtn: 0,
    cancelBtn: 1,
    interactBtn: 2,
    bagBtn: 3,
    rotateBtn: 2,
    pickupBtn: 2
  };
}

export const SCHEME_LABELS: Record<InputScheme, string> = {
  kb_mouse: 'Keyboard & Mouse',
  xbox: 'Xbox Controller',
  playstation: 'PlayStation Controller',
  nintendo: 'Nintendo Controller',
  generic: 'Gamepad'
};

const KB_GLYPHS: Record<PromptAction, GlyphSpec> = {
  move: { label: 'WASD', cls: 'keycap', text: 'WASD/Arrows' },
  use_tool: { label: 'Space', cls: 'keycap', text: 'Space / Click' },
  interact: { label: 'E', cls: 'keycap', text: 'E' },
  bark: { label: 'Q', cls: 'keycap', text: 'Q' },
  pickup: { label: 'F', cls: 'keycap', text: 'F' },
  confirm: { label: 'Space', cls: 'keycap', text: 'Space / Click' },
  cancel: { label: 'Esc', cls: 'keycap', text: 'Esc' },
  sprint: { label: 'Shift', cls: 'keycap', text: 'Shift' },
  rotate: { label: 'R', cls: 'keycap', text: 'R' },
  bag: { label: 'I', cls: 'keycap', text: 'I' },
  menus: { label: 'Tab', cls: 'keycap', text: 'Tab' },
  tasks: { label: 'T', cls: 'keycap', text: 'T' },
  save_exit: { label: 'Esc', cls: 'keycap', text: 'Esc' },
  breeds: { label: 'Click', cls: 'keycap', text: 'Click' },
  zoom: { label: 'Z', cls: 'keycap', text: 'Z' },
  camera_tilt: { label: 'Z', cls: 'keycap', text: 'Z' },
  camera_orbit: { label: 'Drag', cls: 'keycap', text: 'Drag' },
  tool_ring: { label: 'X', cls: 'keycap', text: 'X' },
  emotes: { label: 'Q', cls: 'keycap', text: 'Q' },
  chat: { label: 'C', cls: 'keycap', text: 'C' },
  photo_filter: { label: 'V', cls: 'keycap', text: 'V' },
  stow_tool: { label: '0', cls: 'keycap', text: '0' },
  prev_tool: { label: '1-5', cls: 'keycap', text: '1-5' },
  next_tool: { label: '1-5', cls: 'keycap', text: '1-5' },
  prev_tab: { label: '[', cls: 'keycap', text: '[' },
  next_tab: { label: ']', cls: 'keycap', text: ']' },
  indoor_light: { label: 'L', cls: 'keycap', text: 'L' },
  indoor_arrange: { label: 'I', cls: 'keycap', text: 'I' },
  indoor_storage: { label: 'I', cls: 'keycap', text: 'I' },
  tool_1: { label: '1', cls: 'keycap', text: '1' },
  tool_2: { label: '2', cls: 'keycap', text: '2' },
  tool_3: { label: '3', cls: 'keycap', text: '3' },
  tool_4: { label: '4', cls: 'keycap', text: '4' },
  tool_5: { label: '5', cls: 'keycap', text: '5' }
};

const XBOX_GLYPHS: Record<PromptAction, GlyphSpec> = {
  move: { label: 'LS', cls: 'gp-glyph gp-stick', text: 'LS' },
  use_tool: { label: 'A', cls: 'gp-glyph xb-a', text: 'A' },
  interact: { label: 'A', cls: 'gp-glyph xb-a', text: 'A' },
  bark: { label: 'RT', cls: 'gp-glyph gp-bumper', text: 'RT' },
  pickup: { label: 'X', cls: 'gp-glyph xb-x', text: 'X' },
  confirm: { label: 'A', cls: 'gp-glyph xb-a', text: 'A' },
  cancel: { label: 'B', cls: 'gp-glyph xb-b', text: 'B' },
  sprint: { label: 'B', cls: 'gp-glyph xb-b', text: 'Hold B' },
  rotate: { label: 'X', cls: 'gp-glyph xb-x', text: 'X' },
  bag: { label: 'Y', cls: 'gp-glyph xb-y', text: 'Y' },
  menus: { label: 'LT', cls: 'gp-glyph gp-bumper', text: 'LT' },
  tasks: { label: '☰', cls: 'gp-glyph gp-pill', text: 'Menu' },
  save_exit: { label: '⧉', cls: 'gp-glyph gp-pill', text: 'View' },
  breeds: { label: 'LT', cls: 'gp-glyph gp-bumper', text: 'LT' },
  zoom: { label: 'RS↕', cls: 'gp-glyph gp-stick', text: 'RS↕' },
  camera_tilt: { label: 'RS↕', cls: 'gp-glyph gp-stick', text: 'RS↕' },
  camera_orbit: { label: 'RS', cls: 'gp-glyph gp-stick', text: 'RS' },
  tool_ring: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  emotes: { label: 'RT', cls: 'gp-glyph gp-bumper', text: 'RT' },
  chat: { label: 'RB', cls: 'gp-glyph gp-bumper', text: 'RB' },
  photo_filter: { label: 'LB', cls: 'gp-glyph gp-bumper', text: 'LB' },
  stow_tool: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  prev_tool: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  next_tool: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  prev_tab: { label: 'LB', cls: 'gp-glyph gp-bumper', text: 'LB' },
  next_tab: { label: 'RB', cls: 'gp-glyph gp-bumper', text: 'RB' },
  indoor_light: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  indoor_arrange: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  indoor_storage: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_1: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  tool_2: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  tool_3: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_4: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  tool_5: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'Tool Ring' }
};

const PS_GLYPHS: Record<PromptAction, GlyphSpec> = {
  move: { label: 'L', cls: 'gp-glyph gp-stick', text: 'L-Stick' },
  use_tool: { label: '✕', cls: 'gp-glyph ps-cross', text: '✕' },
  interact: { label: '✕', cls: 'gp-glyph ps-cross', text: '✕' },
  bark: { label: 'R2', cls: 'gp-glyph gp-bumper', text: 'R2' },
  pickup: { label: '□', cls: 'gp-glyph ps-square', text: '□' },
  confirm: { label: '✕', cls: 'gp-glyph ps-cross', text: '✕' },
  cancel: { label: '○', cls: 'gp-glyph ps-circle', text: '○' },
  sprint: { label: '○', cls: 'gp-glyph ps-circle', text: 'Hold ○' },
  rotate: { label: '□', cls: 'gp-glyph ps-square', text: '□' },
  bag: { label: '△', cls: 'gp-glyph ps-tri', text: '△' },
  menus: { label: 'L2', cls: 'gp-glyph gp-bumper', text: 'L2' },
  tasks: { label: 'Opt', cls: 'gp-glyph gp-pill', text: 'Options' },
  save_exit: { label: 'Create', cls: 'gp-glyph gp-pill', text: 'Create' },
  breeds: { label: 'L2', cls: 'gp-glyph gp-bumper', text: 'L2' },
  zoom: { label: 'R↕', cls: 'gp-glyph gp-stick', text: 'R-Stick' },
  camera_tilt: { label: 'R↕', cls: 'gp-glyph gp-stick', text: 'R-Stick↕' },
  camera_orbit: { label: 'R', cls: 'gp-glyph gp-stick', text: 'R-Stick' },
  tool_ring: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  emotes: { label: 'R2', cls: 'gp-glyph gp-bumper', text: 'R2' },
  chat: { label: 'R1', cls: 'gp-glyph gp-bumper', text: 'R1' },
  photo_filter: { label: 'L1', cls: 'gp-glyph gp-bumper', text: 'L1' },
  stow_tool: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  prev_tool: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  next_tool: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  prev_tab: { label: 'L1', cls: 'gp-glyph gp-bumper', text: 'L1' },
  next_tab: { label: 'R1', cls: 'gp-glyph gp-bumper', text: 'R1' },
  indoor_light: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  indoor_arrange: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  indoor_storage: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_1: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  tool_2: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  tool_3: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_4: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  tool_5: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'Tool Ring' }
};

const NINTENDO_GLYPHS: Record<PromptAction, GlyphSpec> = {
  move: { label: 'L', cls: 'gp-glyph gp-stick', text: 'L-Stick' },
  use_tool: { label: 'A', cls: 'gp-glyph nin-a', text: 'A' },
  interact: { label: 'A', cls: 'gp-glyph nin-a', text: 'A' },
  bark: { label: 'ZR', cls: 'gp-glyph gp-bumper', text: 'ZR' },
  pickup: { label: 'Y', cls: 'gp-glyph nin-y', text: 'Y' },
  confirm: { label: 'A', cls: 'gp-glyph nin-a', text: 'A' },
  cancel: { label: 'B', cls: 'gp-glyph nin-b', text: 'B' },
  sprint: { label: 'B', cls: 'gp-glyph nin-b', text: 'Hold B' },
  rotate: { label: 'Y', cls: 'gp-glyph nin-y', text: 'Y' },
  bag: { label: 'X', cls: 'gp-glyph nin-x', text: 'X' },
  menus: { label: 'ZL', cls: 'gp-glyph gp-bumper', text: 'ZL' },
  tasks: { label: '+', cls: 'gp-glyph gp-pill', text: '+' },
  save_exit: { label: '−', cls: 'gp-glyph gp-pill', text: '-' },
  breeds: { label: 'ZL', cls: 'gp-glyph gp-bumper', text: 'ZL' },
  zoom: { label: 'R↕', cls: 'gp-glyph gp-stick', text: 'R-Stick' },
  camera_tilt: { label: 'R↕', cls: 'gp-glyph gp-stick', text: 'R-Stick↕' },
  camera_orbit: { label: 'R', cls: 'gp-glyph gp-stick', text: 'R-Stick' },
  tool_ring: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  emotes: { label: 'ZR', cls: 'gp-glyph gp-bumper', text: 'ZR' },
  chat: { label: 'R', cls: 'gp-glyph gp-bumper', text: 'R' },
  photo_filter: { label: 'L', cls: 'gp-glyph gp-bumper', text: 'L' },
  stow_tool: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  prev_tool: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  next_tool: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  prev_tab: { label: 'L', cls: 'gp-glyph gp-bumper', text: 'L' },
  next_tab: { label: 'R', cls: 'gp-glyph gp-bumper', text: 'R' },
  indoor_light: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  indoor_arrange: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  indoor_storage: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_1: { label: '◀', cls: 'gp-glyph gp-dpad', text: 'D-Left' },
  tool_2: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'D-Up' },
  tool_3: { label: '▶', cls: 'gp-glyph gp-dpad', text: 'D-Right' },
  tool_4: { label: '▼', cls: 'gp-glyph gp-dpad', text: 'D-Down' },
  tool_5: { label: '▲', cls: 'gp-glyph gp-dpad', text: 'Tool Ring' }
};

const GENERIC_GLYPHS: Record<PromptAction, GlyphSpec> = {
  ...XBOX_GLYPHS,
  use_tool: { label: 'B1', cls: 'gp-glyph gp-pill', text: 'Button 1' },
  interact: { label: 'B1', cls: 'gp-glyph gp-pill', text: 'Button 1' },
  confirm: { label: 'B1', cls: 'gp-glyph gp-pill', text: 'Button 1' },
  cancel: { label: 'B2', cls: 'gp-glyph gp-pill', text: 'Button 2' },
  sprint: { label: 'B2', cls: 'gp-glyph gp-pill', text: 'Hold B2' },
  pickup: { label: 'B3', cls: 'gp-glyph gp-pill', text: 'Button 3' },
  rotate: { label: 'B3', cls: 'gp-glyph gp-pill', text: 'Button 3' },
  bag: { label: 'B4', cls: 'gp-glyph gp-pill', text: 'Button 4' },
  menus: { label: 'L2', cls: 'gp-glyph gp-bumper', text: 'L2' },
  emotes: { label: 'R2', cls: 'gp-glyph gp-bumper', text: 'R2' },
  prev_tab: { label: 'L1', cls: 'gp-glyph gp-bumper', text: 'L1' },
  next_tab: { label: 'R1', cls: 'gp-glyph gp-bumper', text: 'R1' },
  photo_filter: { label: 'L1', cls: 'gp-glyph gp-bumper', text: 'L1' },
  chat: { label: 'R1', cls: 'gp-glyph gp-bumper', text: 'R1' }
};

const GLYPH_TABLES: Record<InputScheme, Record<PromptAction, GlyphSpec>> = {
  kb_mouse: KB_GLYPHS,
  xbox: XBOX_GLYPHS,
  playstation: PS_GLYPHS,
  nintendo: NINTENDO_GLYPHS,
  generic: GENERIC_GLYPHS
};

export function getGlyph(scheme: InputScheme, action: PromptAction): GlyphSpec {
  return GLYPH_TABLES[scheme][action];
}

export function renderGlyphHtml(scheme: InputScheme, action: PromptAction): string {
  const g = getGlyph(scheme, action);
  return `<span class="${g.cls}" data-glyph="${scheme}:${action}">${g.label}</span>`;
}

export interface ControlsHintDetail {
  modal?: string;
  chatOpen?: boolean;
  isHomeIndoor?: boolean;
  openedFromPhone?: boolean;
}

export function renderControlsHintBar(
  scheme: InputScheme,
  context: HintContext,
  detail?: ControlsHintDetail
): string {
  const g = (a: PromptAction) => renderGlyphHtml(scheme, a);
  if (detail?.chatOpen) {
    return scheme === 'kb_mouse'
      ? `<span class="keycap">Enter</span> Send • ${g('cancel')} Cancel`
      : `${g('confirm')} Send • ${g('cancel')} Cancel`;
  }
  if (scheme === 'kb_mouse') {
    if (context === 'placement') {
      return `${g('confirm')} Place • ${g('rotate')} Rotate 90° • ${g('cancel')} Cancel`;
    }
    if (context === 'dialogue') {
      return `${g('confirm')} OK • ${g('cancel')} Close`;
    }
    if (context === 'RADIAL_OVERLAY') {
      return `Click or ${g('confirm')} Pick • ${g('cancel')} Close`;
    }
    if (context === 'modal' || context === 'MENU') {
      const m = detail?.modal;
      if (m === 'save_exit') {
        return `${g('confirm')} Save • ${g('cancel')} Close`;
      }
      if (m === 'phone') {
        return `Click an app • ${g('cancel')} Put Away`;
      }
      if (m === 'critterpedia' || m === 'tasks' || m === 'passport' || m === 'patterns' || m === 'diy_book' || m === 'sculptor') {
        const backLbl = detail?.openedFromPhone ? 'Phone' : 'Close';
        return `${g('prev_tab')}${g('next_tab')} Tabs • ${g('cancel')} ${backLbl}`;
      }
      return `${g('cancel')} Close`;
    }
    if (context === 'SWIMMING') {
      return `WASD Swim • ${g('confirm')} Stroke • ${g('pickup')} Dive`;
    }
    if (context === 'INDOORS') {
      const bagLbl = detail?.isHomeIndoor === false ? 'Pockets' : 'Decorate';
      return `WASD • ${g('confirm')} Act • ${g('indoor_light')} Lights • ${g('bag')} ${bagLbl}`;
    }
    return `WASD/Arrows • ${g('use_tool')} Act/Tool • ${g('tool_ring')} Ring • ${g('emotes')} Emotes • ${g('menus')} PugPhone`;
  }

  if (context === 'placement') {
    return `${g('move')} Aim • ${g('confirm')} Place • ${g('rotate')} Rotate 90° • ${g('cancel')} Cancel`;
  }
  if (context === 'dialogue') {
    return `${g('confirm')} OK • ${g('cancel')} Close`;
  }
  if (context === 'RADIAL_OVERLAY') {
    return `${g('move')} Aim Slice • ${g('confirm')} Pick • ${g('cancel')} Close`;
  }
  if (context === 'modal' || context === 'MENU') {
    const m = detail?.modal;
    if (m === 'phone') {
      return `${g('move')} Nav • ${g('confirm')} Open • ${g('prev_tab')}${g('next_tab')} Apps • ${g('cancel')} Close`;
    }
    if (m === 'critterpedia' || m === 'passport' || m === 'diy_book') {
      return `${g('camera_orbit')} Scroll • ${g('prev_tab')}${g('next_tab')} Tabs • ${g('cancel')} ${detail?.openedFromPhone ? 'Phone' : 'Back'}`;
    }
    if (m === 'patterns' || m === 'sculptor') {
      return `${g('move')} Nav • ${g('confirm')} Select • ${g('prev_tab')}${g('next_tab')} Tabs • ${g('cancel')} ${detail?.openedFromPhone ? 'Phone' : 'Back'}`;
    }
    if (m === 'tasks') {
      return `${g('move')} Nav • ${g('confirm')} Claim • ${g('tasks')} All • ${g('prev_tab')}${g('next_tab')} Tabs • ${g('cancel')} ${detail?.openedFromPhone ? 'Phone' : 'Back'}`;
    }
    if (m === 'inventory') {
      return `${g('move')} Nav • ${g('confirm')} Select • ${g('pickup')} Grab • ${g('cancel')} Close`;
    }
    if (m === 'shop' || m === 'museum') {
      return `${g('move')} Nav • ${g('confirm')} Select • ${g('tasks')} ${m === 'shop' ? 'Sell All' : 'Donate All'} • ${g('cancel')} Close`;
    }
    if (m === 'save_exit') {
      return `${g('move')} Nav • ${g('confirm')} OK • ${g('tasks')} Save • ${g('cancel')} Close`;
    }
    if (
      m === 'islands' ||
      m === 'loan' ||
      m === 'breeds' ||
      m === 'workbench' ||
      m === 'kiosk' ||
      m === 'mailbox' ||
      m === 'storage' ||
      m === 'dreams' ||
      m === 'visitor'
    ) {
      return `${g('move')} Nav • ${g('confirm')} Select • ${g('cancel')} Close`;
    }
    return `${g('move')} Nav • ${g('confirm')} OK • ${g('pickup')} Grab • ${g('prev_tab')}${g('next_tab')} Tabs • ${g('tasks')} Bulk • ${g('cancel')} Back`;
  }
  if (context === 'SWIMMING') {
    return `${g('move')} Swim • ${g('confirm')} Stroke • ${g('pickup')} Dive • ${g('camera_tilt')} Cam`;
  }
  if (context === 'INDOORS') {
    if (detail?.isHomeIndoor === false) {
      return `${g('move')} • ${g('confirm')} Act • ${g('camera_orbit')} Orbit • ${g('indoor_light')} Light • ${g('bag')} Pockets`;
    }
    return `${g('move')} • ${g('confirm')} Act • ${g('camera_orbit')} Orbit • ${g('indoor_light')} Light • ${g('indoor_arrange')} Arrange • ${g('indoor_storage')} Storage`;
  }
  return `${g('move')} • ${g('confirm')} Act • ${g('sprint')} Run • ${g('pickup')} Pick • ${g('tool_ring')} Ring • ${g('bag')} Bag • ${g('menus')} Phone • ${g('emotes')} Emotes`;
}

/**
 * Translates simulation-layer toast text (which stays pure/engine-agnostic in src/game/)
 * so controller players see exact button names instead of keyboard keys.
 */
export function formatToastForScheme(message: string, scheme: InputScheme): string {
  if (scheme === 'kb_mouse') return message;
  const primaryTxt = getGlyph(scheme, 'confirm').text;
  const bagTxt = getGlyph(scheme, 'bag').text;
  const pickTxt = getGlyph(scheme, 'pickup').text;
  return message
    .replaceAll('Space / Click', primaryTxt)
    .replaceAll('press Space at exit', `press ${primaryTxt} at exit`)
    .replaceAll('press Space on mat to exit', `press ${primaryTxt} on mat to exit`)
    .replaceAll('press E to exit', `press ${primaryTxt} to exit`)
    .replaceAll('E at exit', `${primaryTxt} at exit`)
    .replaceAll('E on mat to exit', `${primaryTxt} on mat to exit`)
    .replaceAll('Press I to decorate', `Press ${bagTxt} to decorate`)
    .replaceAll('press I to decorate', `press ${bagTxt} to decorate`)
    .replaceAll('(or right-click it)', `(press ${pickTxt})`);
}
