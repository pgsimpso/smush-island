import type { ToolId } from '../data/types';
import type { RadialKind } from './GamepadController';
import type { ActiveModal } from './HudController';

export const MODAL_KEY_MAP: Record<string, ActiveModal> = {
  Tab: 'phone',
  KeyP: 'phone',
  KeyI: 'inventory',
  KeyM: 'critterpedia',
  KeyT: 'tasks'
};

export const TOOL_KEY_MAP: Record<string, ToolId> = {
  Digit1: 'fishing_rod',
  Digit2: 'critter_net',
  Digit3: 'shovel',
  Digit4: 'axe',
  Digit5: 'watering_can'
};

export interface KeyboardRouterState {
  isTextInputFocused: boolean;
  isDialogueOpen: boolean;
  isRadialOpen: boolean;
  radialKind: RadialKind | null;
  isChatOpen: boolean;
  activeModal: ActiveModal;
  isDevOpen: boolean;
  isPlacementActive: boolean;
  isIndoors: boolean;
  hasFocusedModalButton: boolean;
}

export interface KeyboardRouterActions {
  blurActiveElement: () => void;
  handleBackAction: () => void;
  confirmDialogue: () => void;
  openModal: (modal: ActiveModal) => void;
  cycleModalTab: (dir: -1 | 1) => void;
  scrollModal: (deltaPx: number) => void;
  handleBulkConfirm: () => void;
  clickFocusedModalButton: () => void;
  openRadial: (kind: RadialKind) => void;
  closeRadial: () => void;
  aimRadial: (x: number, y: number) => void;
  stepRadial?: (dir: -1 | 1) => void;
  confirmRadial: () => void;
  openChat: () => void;
  cyclePhotoFilter: () => void;
  cycleIndoorLighting: () => void;
  cycleZoom: () => void;
  equipTool: (tool: ToolId) => void;
  unequipTool: () => void;
  confirmPlacement: () => void;
  rotatePlacement: () => void;
  cancelPlacement: () => void;
  primaryAction: () => void;
  secondaryInteract: () => void;
}

export interface KeyboardRouteResult {
  handled: boolean;
  preventDefault: boolean;
}

/**
 * Pure, deterministic keyboard command router ensuring every on-screen button prompt
 * (Dialogue Space/Esc, Radial Wheel, Modals, Chat, Placement, World) executes its exact action.
 */
export function routeKeyboardCommand(
  code: string,
  repeat: boolean,
  state: KeyboardRouterState,
  act: KeyboardRouterActions
): KeyboardRouteResult {
  // 1. Escape ALWAYS works (even while typing in Flight Code, Chat, or Settings inputs!)
  if (code === 'Escape') {
    if (repeat) return { handled: true, preventDefault: true };
    if (state.isTextInputFocused) act.blurActiveElement();
    if (state.isPlacementActive) act.cancelPlacement();
    else act.handleBackAction();
    return { handled: true, preventDefault: true };
  }

  // 2. While typing in a text input, textarea, or select dropdown, let native input handle everything else
  if (state.isTextInputFocused) {
    return { handled: false, preventDefault: false };
  }

  // 3. Dialogue Box: Space / Enter / E confirms (advances/opens station or closes); block world keys behind dialogue!
  if (state.isDialogueOpen) {
    const prevent = /Arrow|Space|Tab|Enter/.test(code);
    if (repeat) return { handled: true, preventDefault: prevent };
    if (code === 'Space' || code === 'Enter' || code === 'KeyE') {
      act.confirmDialogue();
      return { handled: true, preventDefault: true };
    }
    return { handled: true, preventDefault: prevent };
  }

  // 4. Radial Overlay (Tool Ring & Emotes Wheel): X/Q toggle, WASD/Arrows aim, Space/Enter confirm, 1-4/0 quick-pick!
  if (state.isRadialOpen) {
    const prevent = /Arrow|Space|Tab|Enter/.test(code);
    if (repeat) return { handled: true, preventDefault: prevent };
    if (code === 'KeyX') {
      act.openRadial('tool_ring');
      return { handled: true, preventDefault: true };
    }
    if (code === 'KeyQ') {
      act.openRadial('emotes');
      return { handled: true, preventDefault: true };
    }
    if (code === 'Space' || code === 'Enter' || code === 'KeyE') {
      act.confirmRadial();
      return { handled: true, preventDefault: true };
    }
    if (code === 'KeyW' || code === 'ArrowUp') { act.aimRadial(0, -1); return { handled: true, preventDefault: true }; }
    if (code === 'KeyS' || code === 'ArrowDown') { act.aimRadial(0, 1); return { handled: true, preventDefault: true }; }
    if (code === 'KeyA' || code === 'ArrowLeft') {
      if (act.stepRadial) act.stepRadial(-1);
      else act.aimRadial(-1, 0);
      return { handled: true, preventDefault: true };
    }
    if (code === 'KeyD' || code === 'ArrowRight') {
      if (act.stepRadial) act.stepRadial(1);
      else act.aimRadial(1, 0);
      return { handled: true, preventDefault: true };
    }
    if (state.radialKind === 'tool_ring') {
      if (code in TOOL_KEY_MAP) {
        act.equipTool(TOOL_KEY_MAP[code]);
        act.closeRadial();
        return { handled: true, preventDefault: true };
      }
      if (code === 'Digit0') {
        act.unequipTool();
        act.closeRadial();
        return { handled: true, preventDefault: true };
      }
    }
    if (code in MODAL_KEY_MAP) {
      act.closeRadial();
      act.openModal(MODAL_KEY_MAP[code]);
      return { handled: true, preventDefault: true };
    }
    return { handled: true, preventDefault: prevent };
  }

  // 5. Chat bar (if open without input focus somehow)
  if (state.isChatOpen) {
    return { handled: true, preventDefault: /Arrow|Space|Tab/.test(code) };
  }

  // 6. Modal Screens (PugPhone, Critterpedia, Pug Miles, Passport, Bag, Shop, Museum, Loan, Mirror, Save & Exit)
  if (state.activeModal !== 'none') {
    if (code === 'ArrowUp') {
      act.scrollModal(-96);
      return { handled: true, preventDefault: true };
    }
    if (code === 'ArrowDown') {
      act.scrollModal(96);
      return { handled: true, preventDefault: true };
    }
    if (repeat) return { handled: true, preventDefault: code === 'Space' };
    // Let native browser Tab move focus inside open modals instead of hijacking to PugPhone!
    if (code === 'Tab') {
      return { handled: false, preventDefault: false };
    }
    if (code in MODAL_KEY_MAP) {
      act.openModal(MODAL_KEY_MAP[code]);
      return { handled: true, preventDefault: true };
    }
    if (code === 'BracketLeft') {
      act.cycleModalTab(-1);
      return { handled: true, preventDefault: true };
    }
    if (code === 'BracketRight') {
      act.cycleModalTab(1);
      return { handled: true, preventDefault: true };
    }
    if (code === 'Space' || code === 'Enter') {
      if (state.activeModal === 'save_exit') {
        act.handleBulkConfirm();
        return { handled: true, preventDefault: true };
      }
      if (state.hasFocusedModalButton) {
        act.clickFocusedModalButton();
        return { handled: true, preventDefault: true };
      }
      return { handled: false, preventDefault: code === 'Space' };
    }
    return { handled: false, preventDefault: false };
  }

  // 6b. Radio & Settings Drawer: block world keys behind the drawer while allowing scroll & modal shortcuts!
  if (state.isDevOpen) {
    if (code === 'ArrowUp') {
      act.scrollModal(-96);
      return { handled: true, preventDefault: true };
    }
    if (code === 'ArrowDown') {
      act.scrollModal(96);
      return { handled: true, preventDefault: true };
    }
    if (code === 'Tab') {
      return { handled: false, preventDefault: false };
    }
    if (repeat) return { handled: true, preventDefault: /Arrow|Space/.test(code) };
    if (code in MODAL_KEY_MAP) {
      act.openModal(MODAL_KEY_MAP[code]);
      return { handled: true, preventDefault: true };
    }
    if ((code === 'Space' || code === 'Enter') && state.hasFocusedModalButton) {
      act.clickFocusedModalButton();
      return { handled: true, preventDefault: true };
    }
    return { handled: true, preventDefault: /Arrow|Space/.test(code) };
  }

  // 7. Furniture Placement Mode
  if (state.isPlacementActive) {
    const prevent = /Arrow|Space|Tab/.test(code);
    if (repeat) return { handled: false, preventDefault: prevent };
    if (code in MODAL_KEY_MAP) {
      act.cancelPlacement();
      act.openModal(MODAL_KEY_MAP[code]);
      return { handled: true, preventDefault: true };
    }
    if (code === 'Space' || code === 'Enter' || code === 'KeyE') {
      act.confirmPlacement();
      return { handled: true, preventDefault: true };
    }
    if (code === 'KeyR') {
      act.rotatePlacement();
      return { handled: true, preventDefault: false };
    }
    if (code === 'KeyZ') {
      act.cycleZoom();
      return { handled: true, preventDefault: false };
    }
    if (code === 'KeyL' && state.isIndoors) {
      act.cycleIndoorLighting();
      return { handled: true, preventDefault: false };
    }
    return { handled: false, preventDefault: prevent };
  }

  // 8. Live World Gameplay (OVERWORLD / INDOORS / SWIMMING)
  const prevent = /Arrow|Space|Tab/.test(code);
  if (repeat) return { handled: false, preventDefault: prevent };

  if (code in MODAL_KEY_MAP) {
    act.openModal(MODAL_KEY_MAP[code]);
    return { handled: true, preventDefault: true };
  }
  if (code in TOOL_KEY_MAP) {
    act.equipTool(TOOL_KEY_MAP[code]);
    return { handled: true, preventDefault: false };
  }
  if (code === 'Digit0') { act.unequipTool(); return { handled: true, preventDefault: false }; }
  if (code === 'KeyX') { act.openRadial('tool_ring'); return { handled: true, preventDefault: false }; }
  if (code === 'KeyQ') { act.openRadial('emotes'); return { handled: true, preventDefault: false }; }
  if (code === 'KeyC') { act.openChat(); return { handled: true, preventDefault: true }; }
  if (code === 'KeyV') { act.cyclePhotoFilter(); return { handled: true, preventDefault: false }; }
  if (code === 'KeyL' && state.isIndoors) { act.cycleIndoorLighting(); return { handled: true, preventDefault: false }; }
  if (code === 'KeyZ') { act.cycleZoom(); return { handled: true, preventDefault: false }; }
  if (code === 'KeyF') { act.secondaryInteract(); return { handled: true, preventDefault: false }; }
  if (code === 'KeyE' || code === 'Space') { act.primaryAction(); return { handled: true, preventDefault: code === 'Space' }; }

  return { handled: false, preventDefault: prevent };
}
