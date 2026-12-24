import './ui/styles.css';
import { MusicEngine } from './audio';
import { FURNITURE_BY_ID } from './data/furniture';
import { TOOLS } from './data/items';
import { MUSIC_RECORDS_BY_ID } from './data/records';
import { getDynamicWeather, type WeatherOverride } from './game/clock';
import { GameEngine } from './game/engine';
import { rotateClockwise } from './game/placement';
import { deserializeGameState } from './game/save';
import { getGridForScene, type SfxName } from './game/worldMap';
import { SoundManager, WorldRenderer, type PlacementPreviewState } from './render/WorldRenderer';
import { GamepadController } from './ui/GamepadController';
import { HudController } from './ui/HudController';
import { SCHEME_LABELS } from './ui/inputPrompts';
import { routeKeyboardCommand } from './ui/keyboardRouter';
import type { QaTriageController } from './dev/qaTriage';

const STORAGE_KEY = 'smush_island_save_v1';
const baseUrl = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
document.documentElement.style.setProperty('--felt-tex', `url("${baseUrl}assets/textures/felt_mottle.png")`);
let savePending = false;
let saveIdleHandle: number | null = null;

const flushSaveNow = () => {
  savePending = false;
  if (saveIdleHandle !== null) {
    if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(saveIdleHandle);
    else window.clearTimeout(saveIdleHandle);
    saveIdleHandle = null;
  }
  try { localStorage.setItem(STORAGE_KEY, engine.exportSaveJson()); } catch { /* ignore */ }
};

/**
 * Coalesces saves into browser idle time so localStorage serialization NEVER stalls a live gameplay frame.
 */
const scheduleSave = () => {
  if (savePending) return;
  savePending = true;
  if (typeof window.requestIdleCallback === 'function') {
    saveIdleHandle = window.requestIdleCallback(() => { saveIdleHandle = null; if (savePending) flushSaveNow(); }, { timeout: 800 });
  } else {
    saveIdleHandle = window.setTimeout(() => { saveIdleHandle = null; if (savePending) flushSaveNow(); }, 250);
  }
};

const loadState = () => { try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? deserializeGameState(raw) : null; } catch { return null; } };

const canvasRoot = document.getElementById('canvas-root')!;
const uiRoot = document.getElementById('ui-root')!;
const engine = new GameEngine(loadState() ?? undefined);
const sound = new SoundManager();
let weatherOverride: WeatherOverride = 'auto';
const initialTime = engine.getTimeInfo();
const music = new MusicEngine(initialTime.hour, getDynamicWeather(initialTime, weatherOverride), engine.state.player.scene);
const unlockAudio = () => {
  sound.unlock();
  void music.ensureStarted();
};
const renderer = new WorldRenderer(canvasRoot);

let preview: PlacementPreviewState | null = null;
let manualAim = false;
let stickVec = { x: 0, z: 0 };
const keys = new Set<string>();

const updateMove = () => {
  if (hud.isOverlayBlockingMovement() || hud.isDialogueOpen()) {
    if (keys.size > 0) keys.clear();
    engine.setMoveInput(0, 0);
    engine.setMoveModifiers({ sprint: false, creep: false });
    return;
  }
  const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const kz = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  if (kx !== 0 || kz !== 0) {
    const kLen = Math.hypot(kx, kz);
    engine.setMoveInput(kx / kLen, kz / kLen);
    const kbCreep = keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('AltLeft') || keys.has('AltRight');
    engine.setMoveModifiers({
      sprint: !kbCreep && (keys.has('ShiftLeft') || keys.has('ShiftRight')),
      creep: kbCreep
    });
    if (preview && manualAim) manualAim = false;
  } else if (gamepad.isStickMoving()) {
    engine.setMoveInput(stickVec.x, stickVec.z);
    if (preview && manualAim) manualAim = false;
  } else {
    engine.setMoveInput(0, 0);
  }
};

const confirmPlace = () => {
  if (!preview) return;
  if (engine.placeFurniture(preview.furnitureId, preview.x, preview.z, preview.rotation).ok) {
    if ((engine.state.inventory[preview.furnitureId] ?? 0) <= 0) preview = null;
    scheduleSave();
  }
};

const pickupAt = (tile = engine.getFrontTile()) => {
  if (engine.pickupFurnitureAt(tile.x, tile.z).ok) scheduleSave();
  else hud.pushToast('Face placed furniture (or right-click it) to pick it up.');
};

const cycleTool = (dir: -1 | 1) => {
  const cur = engine.state.player.equippedTool;
  const idx = cur ? TOOLS.findIndex((t) => t.id === cur) : -1;
  const next = idx < 0 ? (dir > 0 ? 0 : TOOLS.length - 1) : (idx + dir + TOOLS.length) % TOOLS.length;
  engine.setEquippedTool(TOOLS[next].id);
  scheduleSave();
};

const toggleIndoorArrangeMode = () => {
  if (preview) {
    preview = null;
    sound.play('ui_phone_close');
    return;
  }
  const sc = engine.state.player.scene;
  if (sc !== 'tent' && sc !== 'house') {
    hud.openModal('inventory');
    return;
  }
  const firstFurn = engine.getOrderedInventoryEntries().find(([id]) => Boolean(FURNITURE_BY_ID[id]));
  if (firstFurn) {
    hud.openModal('inventory');
    hud.pushToast('🛋️ Pick furniture to arrange!', 'info');
  } else {
    hud.pushToast('🛋️ Buy furniture at Smush Mart to decorate!', 'info');
  }
};

const nudgePlacement = (dx: number, dz: number) => {
  if (!preview) return;
  const grid = getGridForScene(engine.state.player.scene);
  preview.x = Math.max(0, Math.min(grid.width - 1, preview.x + dx));
  preview.z = Math.max(0, Math.min(grid.depth - 1, preview.z + dz));
  manualAim = true;
  sound.play('ui_click');
};

const rumbleForSfx = (name: SfxName) => {
  if (name === 'bite') gamepad.rumble(180, 0.75, 0.55);
  else if (name === 'nibble') gamepad.rumble(55, 0.28, 0.08);
  else if (name === 'catch' || name === 'fanfare' || name === 'gacha_spin') gamepad.rumble(150, 0.45, 0.35);
  else if (name === 'chop' || name === 'dig' || name === 'boulder_push') gamepad.rumble(75, 0.35, 0.25);
  else if (name === 'place' || name === 'pickup' || name === 'plate_lock' || name === 'bark_joy') gamepad.rumble(48, 0.22, 0.12);
};

let lastToastedScheme = 'kb_mouse';
const gamepad: GamepadController = new GamepadController({
  isRadialOpen: () => hud.isRadialOpen(),
  isMenuOpen: () => hud.isMenuOpen() || hud.isDevOpen(),
  isDialogueOpen: () => hud.isDialogueOpen(),
  isChatOpen: () => hud.isChatOpen(),
  isSwimming: () => engine.isPlayerSwimming(),
  isIndoors: () => engine.state.player.scene !== 'island',
  isPlacementActive: () => preview !== null,
  canCreepWithPrimary: () =>
    engine.state.player.scene === 'island' &&
    !engine.isPlayerSwimming() &&
    engine.state.player.equippedTool === 'critter_net' &&
    !engine.hasHighPriorityWorldTarget(),
  onSchemeChange: (scheme) => {
    hud.setInputScheme(scheme, gamepad.getOverride());
    if (scheme !== 'kb_mouse' && scheme !== lastToastedScheme) {
      lastToastedScheme = scheme;
      hud.pushToast(`🎮 ${SCHEME_LABELS[scheme]} active!`, 'info');
    } else if (scheme === 'kb_mouse') {
      lastToastedScheme = 'kb_mouse';
    }
  },
  onMoveStick: (x, z) => { stickVec = { x, z }; },
  onMoveModifiers: (mods) => { engine.setMoveModifiers(mods); },
  onPrimaryAction: () => {
    unlockAudio();
    if (hud.isGachaRevealOpen()) { hud.dismissGachaReveal(); return; }
    engine.primaryAction();
    scheduleSave();
  },
  onSecondaryInteract: () => { unlockAudio(); engine.secondaryInteract(); scheduleSave(); },
  onCancelAction: () => {
    unlockAudio();
    if (engine.state.fishing.phase !== 'idle') {
      engine.cancelFishing();
      sound.play('ui_phone_close');
    } else if (engine.isZenRaking()) {
      engine.toggleZenRakeMode();
      scheduleSave();
    } else if (engine.isPlayerSwimming()) {
      engine.exitOceanSwimToShore();
    }
  },
  onToggleBag: () => { unlockAudio(); preview = null; hud.openModal('inventory'); },
  onOpenRadial: (kind) => { unlockAudio(); preview = null; hud.openRadial(kind); },
  onCycleTool: (dir) => { unlockAudio(); cycleTool(dir); },
  onUnequipTool: () => { unlockAudio(); engine.unequipTool(); scheduleSave(); },
  onToggleIndoorLights: () => {
    unlockAudio();
    const res = renderer.cycleIndoorLighting();
    sound.play('ui_click');
    hud.pushToast(res.label, 'info');
  },
  onToggleArrangeMode: () => { unlockAudio(); toggleIndoorArrangeMode(); },
  onOpenHomeStorage: () => {
    unlockAudio();
    preview = null;
    const sc = engine.state.player.scene;
    hud.openModal(sc === 'tent' || sc === 'house' ? 'storage' : 'inventory');
  },
  onRadialAim: (x, y) => { hud.aimRadial(x, y); },
  onRadialConfirm: () => { unlockAudio(); hud.confirmRadial(); },
  onRadialCancel: () => { hud.closeRadial(); },
  onOpenHub: () => { unlockAudio(); preview = null; hud.openModal('phone'); },
  onOpenChat: () => { unlockAudio(); preview = null; hud.openChat(); },
  onCyclePhotoFilter: () => {
    unlockAudio();
    const f = renderer.cyclePhotoFilter();
    sound.play('ui_pop');
    hud.pushToast(f.label, 'info');
  },
  onOpenSaveExit: () => { unlockAudio(); preview = null; hud.openSaveExit(); },
  onOpenTasks: () => { unlockAudio(); preview = null; hud.openModal('tasks'); },
  onBulkConfirm: () => { unlockAudio(); hud.handleBulkConfirm(); },
  onSnapCameraTilt: (dir) => {
    const res = renderer.snapCameraTilt(dir);
    sound.play('ui_click');
    hud.pushToast(`📷 ${res.label}`, 'info');
  },
  onOrbitIndoorCamera: (dx, dy, dt) => { renderer.orbitIndoorCamera(dx, dy, dt); },
  onCycleModalTab: (dir) => { unlockAudio(); hud.cycleModalTab(dir); },
  onCloseOverlay: () => { unlockAudio(); hud.handleBackAction(); },
  onDialogueConfirm: () => {
    unlockAudio();
    if (hud.isGachaRevealOpen()) { hud.dismissGachaReveal(); return; }
    hud.confirmDialogue();
  },
  onPlacementNudge: nudgePlacement,
  onPlacementRotate: () => { if (preview) { preview.rotation = rotateClockwise(preview.rotation); sound.play('ui_pop'); } },
  onPlacementConfirm: () => { unlockAudio(); confirmPlace(); },
  onPlacementCancel: () => { preview = null; sound.play('ui_phone_close'); },
  onMenuNavigate: (dx, dy) => { hud.navigateModalFocus(dx, dy); sound.play('ui_pop'); },
  onMenuConfirm: () => {
    unlockAudio();
    if (hud.isGachaRevealOpen()) { hud.dismissGachaReveal(); return; }
    hud.confirmModalFocus();
  },
  onMenuSecondary: () => { unlockAudio(); hud.handleMenuSecondary(); },
  onMenuScroll: (deltaPx) => hud.scrollModal(deltaPx),
  onCycleZoom: () => { renderer.cycleZoom(); sound.play('ui_pop'); }
});

const hud: HudController = new HudController(uiRoot, engine, {
  onStartPlacement: (id) => { const f = engine.getFrontTile(); preview = { furnitureId: id, x: f.x, z: f.z, rotation: 0, valid: false }; manualAim = false; sound.play('ui_pop'); },
  onRotatePlacement: () => { if (preview) { preview.rotation = rotateClockwise(preview.rotation); sound.play('ui_pop'); } },
  onConfirmPlacement: confirmPlace,
  onCancelPlacement: () => { preview = null; sound.play('ui_phone_close'); },
  onPickupFront: () => { engine.secondaryInteract(); scheduleSave(); },
  onCycleZoom: () => { renderer.cycleZoom(); sound.play('ui_pop'); },
  onToggleMute: () => {
    unlockAudio();
    const muted = sound.toggleMute();
    music.setMuted(muted);
    return muted;
  },
  onSetWeatherOverride: (ov) => {
    unlockAudio();
    weatherOverride = ov;
    music.setWeather(getDynamicWeather(engine.getTimeInfo(), weatherOverride));
  },
  onSetMusicVolume: (vol) => {
    unlockAudio();
    music.setVolume(vol);
  },
  onGetMusicState: () => music.getState(),
  onSetInputOverride: (ov) => gamepad.setOverride(ov),
  onSetLbBinding: (b) => gamepad.setLbWorldBinding(b),
  onGetLbBinding: () => gamepad.getLbWorldBinding(),
  onGetGraphicsQuality: () => renderer.getGraphicsQuality(),
  onSetGraphicsQuality: (tier) => { renderer.setGraphicsQuality(tier); },
  onFlushSaveNow: flushSaveNow,
  onResetSave: () => { preview = null; try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ } engine.resetSave(); flushSaveNow(); },
  onImportSave: (raw) => { const ok = engine.importSaveJson(raw); if (ok) { preview = null; flushSaveNow(); } return ok; },
  onPersistNow: scheduleSave,
  onPlaySfx: (name) => { unlockAudio(); sound.play(name); },
  onPlaySlotBellTick: (step, total) => { unlockAudio(); sound.playSlotBellTick(step, total); },
  onPlaySlotBellFinish: () => { unlockAudio(); sound.playSlotBellFinish(); },
  onPlayItemFlyPop: () => { unlockAudio(); sound.playItemFlyPop(); },
  onPlayBagCatch: () => { unlockAudio(); sound.playBagCatch(); },
  onProjectWorldToScreen: (x, y, z) => renderer.projectWorldToScreen(x, y, z),
  onRequestItemThumb: (itemId) => renderer.requestItemThumbnail(itemId),
  onRequestBreedThumb: (breedId, coatId) => renderer.requestBreedThumbnail(breedId, coatId)
});
renderer.onThumbnailReady((key, dataUrl) => hud.applyThumbnailReady(key, dataUrl));
(window as unknown as { __smushPerf?: () => ReturnType<WorldRenderer['getPerfStats']> }).__smushPerf = () => renderer.getPerfStats();
(window as unknown as { __smushMusic?: () => ReturnType<MusicEngine['getState']> }).__smushMusic = () => music.getState();
(window as unknown as { __smushEngine?: GameEngine }).__smushEngine = engine;

let qaTriage: QaTriageController | null = null;
if (import.meta.env.DEV) {
  (window as unknown as { __smushDebugCam?: WorldRenderer['setDebugCameraOverride'] }).__smushDebugCam = (ov) =>
    renderer.setDebugCameraOverride(ov);
  (window as unknown as { __smushHud?: HudController }).__smushHud = hud;
  void import('./dev/qaTriage').then(({ QaTriageController: TriageCtor }) => {
    if (disposed) return;
    qaTriage = new TriageCtor({
      root: uiRoot,
      engine,
      requestScreenshot: (cb) => renderer.requestFramePngCapture(cb),
      getWeather: () => getDynamicWeather(engine.getTimeInfo(), weatherOverride),
      getMusicState: () => music.getState(),
      getPerfStats: () => ({ ...renderer.getPerfStats(), fps: perfFps }),
      getInputSnapshot: () => ({
        contextState: gamepad.resolveContextState(),
        inputScheme: gamepad.getEffectiveScheme(),
        activeModal: hud.getActiveModal(),
        radialKind: hud.getRadialKind(),
        dialogueOpen: hud.isDialogueOpen(),
        placementActive: preview !== null
      }),
      pushToast: (msg, tone) => hud.pushToast(msg, tone)
    });
  });
}

const appAbort = new AbortController();
const appSignal = appAbort.signal;
let rafId: number | null = null;
let disposed = false;

window.addEventListener('pointerdown', unlockAudio, { signal: appSignal });
window.addEventListener('keydown', unlockAudio, { signal: appSignal });
window.addEventListener('resize', () => renderer.resize(), { signal: appSignal });
window.addEventListener('blur', () => { keys.clear(); stickVec = { x: 0, z: 0 }; engine.setMoveInput(0, 0); }, { signal: appSignal });
window.addEventListener('beforeunload', () => { flushSaveNow(); }, { signal: appSignal });
window.addEventListener('pagehide', () => { flushSaveNow(); }, { signal: appSignal });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSaveNow(); }, { signal: appSignal });
const hotMeta = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
if (hotMeta) {
  hotMeta.dispose(() => {
    disposed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    flushSaveNow();
    keys.clear();
    stickVec = { x: 0, z: 0 };
    appAbort.abort();
    qaTriage?.dispose();
    qaTriage = null;
    gamepad.dispose();
    hud.dispose();
    music.dispose();
    renderer.dispose();
  });
}
window.addEventListener('keyup', (e) => { keys.delete(e.code); updateMove(); }, { signal: appSignal });

window.addEventListener('keydown', (e) => {
  if (qaTriage?.isPaused()) return;
  if (hud.isGachaRevealOpen()) {
    if (!e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
      e.preventDefault();
      hud.dismissGachaReveal();
    }
    return;
  }
  const targetEl = (e.target instanceof HTMLElement ? e.target : null) ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const isTextInputFocused = /INPUT|TEXTAREA|SELECT/.test(targetEl?.tagName ?? '');

  let res = { handled: false, preventDefault: /Arrow|Space|Tab/.test(e.code) };
  try {
    res = routeKeyboardCommand(
      e.code,
      e.repeat,
      {
        isTextInputFocused,
        isDialogueOpen: hud.isDialogueOpen(),
        isRadialOpen: hud.isRadialOpen(),
        radialKind: hud.getRadialKind(),
        isChatOpen: hud.isChatOpen(),
        activeModal: hud.getActiveModal(),
        isDevOpen: hud.isDevOpen(),
        isPlacementActive: preview !== null,
        isIndoors: engine.state.player.scene !== 'island',
        hasFocusedModalButton: hud.hasFocusedModalButton()
      },
      {
        blurActiveElement: () => { targetEl?.blur?.(); },
        handleBackAction: () => {
          const closedUi = hud.handleBackAction();
          if (!closedUi) {
            if (engine.state.fishing.phase !== 'idle') {
              engine.cancelFishing();
              sound.play('ui_phone_close');
            } else if (engine.isZenRaking()) {
              engine.toggleZenRakeMode();
              scheduleSave();
            } else if (engine.isPlayerSwimming()) {
              engine.exitOceanSwimToShore();
            }
          }
        },
        confirmDialogue: () => { hud.confirmDialogue(); },
        openModal: (m) => { preview = null; hud.openModal(m); },
        cycleModalTab: (dir) => { hud.cycleModalTab(dir); },
        scrollModal: (deltaPx) => { hud.scrollModal(deltaPx); },
        handleBulkConfirm: () => { hud.handleBulkConfirm(); },
        clickFocusedModalButton: () => { hud.clickFocusedModalButton(); },
        openRadial: (kind) => { preview = null; hud.openRadial(kind); },
        closeRadial: () => { hud.closeRadial(); },
        aimRadial: (x, y) => { hud.aimRadial(x, y); },
        stepRadial: (dir) => { hud.stepRadial(dir); },
        confirmRadial: () => { hud.confirmRadial(); },
        openChat: () => { preview = null; hud.openChat(); },
        cyclePhotoFilter: () => { const f = renderer.cyclePhotoFilter(); sound.play('ui_pop'); hud.pushToast(f.label, 'info'); },
        cycleIndoorLighting: () => { const r = renderer.cycleIndoorLighting(); sound.play('ui_click'); hud.pushToast(r.label, 'info'); },
        cycleZoom: () => { renderer.cycleZoom(); sound.play('ui_click'); },
        equipTool: (tool) => { engine.equipTool(tool); scheduleSave(); },
        unequipTool: () => { engine.unequipTool(); scheduleSave(); },
        confirmPlacement: () => { confirmPlace(); },
        rotatePlacement: () => { if (preview) { preview.rotation = rotateClockwise(preview.rotation); sound.play('ui_pop'); } },
        cancelPlacement: () => { preview = null; sound.play('ui_phone_close'); },
        primaryAction: () => { engine.primaryAction(); scheduleSave(); },
        secondaryInteract: () => { engine.secondaryInteract(); scheduleSave(); }
      }
    );
  } catch (err) {
    console.error('Keyboard command recovered:', err);
  }

  if (res.preventDefault) e.preventDefault();
  if (!isTextInputFocused) {
    keys.add(e.code);
    updateMove();
  }
}, { signal: appSignal });

let zenDragPrev: { x: number; z: number } | null = null;
let zenDragParticlePrev: { x: number; z: number } | null = null;
let zenPourPoint: { x: number; z: number } | null = null;
let zenPourSfxTimer = 0;
let zenDragMoved = false;

const canvas = renderer.renderer.domElement;
canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal: appSignal });
canvas.addEventListener('wheel', (e) => { if (!hud.isOverlayBlockingMovement() && !hud.isDialogueOpen()) renderer.adjustZoom(e.deltaY > 0 ? 0.08 : -0.08); }, { passive: true, signal: appSignal });
canvas.addEventListener('pointermove', (e) => {
  if (hud.isOverlayBlockingMovement() || hud.isDialogueOpen()) return;
  if (zenPourPoint && (e.buttons & 2) && !engine.isDreaming()) {
    const pt = renderer.pickZenSandWorldPoint(e.clientX, e.clientY);
    if (pt) zenPourPoint = pt;
    return;
  }
  if (zenDragPrev && (e.buttons & 1) && !engine.isDreaming()) {
    const pt = renderer.pickZenSandWorldPoint(e.clientX, e.clientY);
    if (pt) {
      if (zenDragParticlePrev && Math.hypot(pt.x - zenDragParticlePrev.x, pt.z - zenDragParticlePrev.z) >= 0.024) {
        renderer.rakeZenParticlesWorld(zenDragParticlePrev.x, zenDragParticlePrev.z, pt.x, pt.z, e.shiftKey);
        zenDragParticlePrev = pt;
        zenDragMoved = true;
      }
      if (Math.hypot(pt.x - zenDragPrev.x, pt.z - zenDragPrev.z) >= 0.12) {
        if (engine.rakeZenSegmentWorld(zenDragPrev.x, zenDragPrev.z, pt.x, pt.z)) {
          zenDragMoved = true;
          scheduleSave();
        }
        zenDragPrev = pt;
      }
    }
    return;
  }
  if (!preview) return;
  const tile = renderer.pickTileFromClientPoint(e.clientX, e.clientY, engine.state.player.scene);
  if (tile) { preview.x = tile.x; preview.z = tile.z; manualAim = true; }
}, { signal: appSignal });
canvas.addEventListener('pointerdown', (e) => {
  if (hud.isOverlayBlockingMovement() || hud.isDialogueOpen()) return;
  const tile = renderer.pickTileFromClientPoint(e.clientX, e.clientY, engine.state.player.scene);
  if (e.button === 2) {
    // Right-click inside the Zen Garden pours a live stream of falling 3D sand voxels!
    const zenPt = renderer.pickZenSandWorldPoint(e.clientX, e.clientY);
    if (zenPt && engine.state.player.scene === 'island' && engine.isHomeIsland() && !engine.isDreaming()) {
      unlockAudio();
      zenPourPoint = zenPt;
      zenPourSfxTimer = 0;
      renderer.pourZenSandWorld(zenPt.x, zenPt.z, 22);
      sound.play('zen_rake');
      return;
    }
    if (tile) pickupAt(tile);
    return;
  }
  if (e.button !== 0) return;
  if (preview) { if (tile) { preview.x = tile.x; preview.z = tile.z; } confirmPlace(); return; }
  const zenPt = renderer.pickZenSandWorldPoint(e.clientX, e.clientY);
  if (zenPt && engine.state.player.scene === 'island' && engine.isHomeIsland() && !engine.isDreaming()) {
    unlockAudio();
    zenDragPrev = zenPt;
    zenDragParticlePrev = zenPt;
    zenDragMoved = false;
    return;
  }
  engine.primaryAction();
  scheduleSave();
}, { signal: appSignal });
const finishZenDrag = () => {
  zenPourPoint = null;
  renderer.endZenRakeCursor();
  if (!zenDragPrev) return;
  const wasDrag = zenDragMoved;
  zenDragPrev = null;
  zenDragParticlePrev = null;
  zenDragMoved = false;
  if (!wasDrag && !hud.isOverlayBlockingMovement() && !hud.isDialogueOpen()) {
    engine.primaryAction();
    scheduleSave();
  }
};
window.addEventListener('pointerup', finishZenDrag, { signal: appSignal });
window.addEventListener('pointercancel', finishZenDrag, { signal: appSignal });

let lastMs = performance.now(), saveTimer = 0, perfTimer = 0, perfFrames = 0, perfFps = 60, bootReady = false, lastGamepadErrMs = 0;
let lastPreviewScene = engine.state.player.scene;
let lastPreviewIsland = engine.state.currentIslandId;

function renderFrame(dt: number): void {
  if (disposed) return;
  const qaPaused = Boolean(qaTriage?.isPaused());
  if (!qaPaused) {
    try {
      gamepad.poll(dt);
    } catch (err) {
      stickVec = { x: 0, z: 0 };
      const now = performance.now();
      if (now - lastGamepadErrMs > 2000) {
        lastGamepadErrMs = now;
        console.error('Gamepad poll recovered:', err);
      }
    }
    updateMove();
    engine.step(dt);
  } else {
    engine.setMoveInput(0, 0);
  }
  if (engine.state.player.scene !== lastPreviewScene || engine.state.currentIslandId !== lastPreviewIsland) {
    lastPreviewScene = engine.state.player.scene;
    lastPreviewIsland = engine.state.currentIslandId;
    preview = null;
  }
  const front = engine.getFrontTile();
  if (preview && !manualAim) { preview.x = front.x; preview.z = front.z; }
  for (const ev of engine.consumeEvents()) {
    qaTriage?.recordEvent(ev);
    if (ev.type === 'sfx') {
      sound.play(ev.name);
      try { rumbleForSfx(ev.name); } catch { /* ignore unsupported controller haptics */ }
      if (ev.name === 'gacha_spin') renderer.triggerGachaSpin();
    } else if (ev.type === 'step_foley') {
      sound.playStepFoley(ev.material);
    } else if (ev.type === 'burst') {
      renderer.spawnBurst(ev.kind, ev.x, ev.y, ev.z, ev.color);
    } else {
      try { hud.handleEvent(ev); } catch (err) { console.error('HUD event recovered:', err); }
    }
  }
  if (engine.consumeDirtyFlag() || (saveTimer += dt) >= 12) { saveTimer = 0; scheduleSave(); }
  const time = engine.getTimeInfo();
  const weather = getDynamicWeather(time, weatherOverride);
  const world = engine.getWorldView();
  const activeRec = engine.state.activeRecordId ? MUSIC_RECORDS_BY_ID[engine.state.activeRecordId] : null;
  music.setRecordOverride(activeRec ? activeRec.arrangementHour : null);
  music.setTimeOfDay(time.timeOfDayHours);
  music.setWeather(weather);
  music.setScene(engine.state.player.scene);
  let minFireDist = Infinity;
  if (world.isHome || engine.state.player.scene === 'house') {
    for (const furn of engine.state.placedFurniture) {
      if (furn.furnitureId === 'campfire_pit' && furn.scene === engine.state.player.scene) {
        const d = Math.hypot(furn.x + 0.5 - engine.state.player.x, furn.z + 0.5 - engine.state.player.z);
        if (d < minFireDist) minFireDist = d;
      }
    }
  }
  sound.updateAmbience(minFireDist < 6.5 ? 1 - minFireDist / 6.5 : 0, dt);
  if (zenPourPoint && world.isHome && engine.state.player.scene === 'island' && !hud.isOverlayBlockingMovement()) {
    renderer.pourZenSandWorld(zenPourPoint.x, zenPourPoint.z, Math.max(6, Math.round(dt * 440)));
    zenPourSfxTimer += dt;
    if (zenPourSfxTimer >= 0.24) {
      zenPourSfxTimer = 0;
      sound.play('zen_rake');
    }
  }
  renderer.render(
    engine.state, world, time, dt, front, preview,
    engine.getPlayerGroundSpeed(), weather, engine.getMoveModifiers(),
    { raking: engine.isZenRaking(), fountainPulse: engine.getZenFountainPulse(), catchRatio: engine.getZenRakeCatchRatio() },
    {
      activeVisitorId: engine.getActiveVisitor()?.id ?? null,
      activeTerraform: engine.getActiveTerraforming(),
      activePlacedFurniture: engine.getActivePlacedFurniture(),
      activeFlowers: engine.getActiveFlowers(),
      dreamCode: engine.getActiveDream()?.dreamCode ?? null,
      unreadMailCount: engine.getUnreadMailCount()
    }
  );
  hud.sync(time, preview, dt, weather);
}

// Prevent stale/cleared canvas flashes or dt jumps when returning from another browser tab!
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    lastMs = performance.now();
    if (bootReady && !disposed) {
      try { renderFrame(0.001); } catch { /* ignore */ }
    }
  }
}, { signal: appSignal });

function tick(nowMs: number): void {
  if (disposed) return;
  rafId = requestAnimationFrame(tick);
  try {
    const dt = Math.min(0.05, Math.max(0.0005, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    perfFrames++;
    perfTimer += dt;
    if (perfTimer >= 0.5) {
      perfFps = Math.round(perfFrames / perfTimer);
      perfFrames = 0;
      perfTimer = 0;
      document.documentElement.dataset.smushPerf = JSON.stringify({ ...renderer.getPerfStats(), fps: perfFps });
      document.documentElement.dataset.smushMusic = JSON.stringify(music.getState());
      document.documentElement.dataset.smushInput = JSON.stringify({
        ctx: gamepad.resolveContextState(),
        scheme: gamepad.getEffectiveScheme(),
        tilt: renderer.getCameraTiltPreset(),
        swimming: engine.isPlayerSwimming(),
        mods: engine.getMoveModifiers(),
        lbBinding: gamepad.getLbWorldBinding()
      });
    }
    renderFrame(dt);
  } catch (err) {
    console.error('Frame error recovered:', err);
  }
}

void renderer.init(engine.state, engine.getWorldView())
  .catch((err) => {
    console.error('Renderer init recovered:', err);
  })
  .finally(() => {
    if (disposed) return;
    bootReady = true;
    lastMs = performance.now();
    // Paint the very first complete needle-felted frame BEFORE fading out the warm cream boot veil!
    try { renderFrame(0.016); } catch (err) { console.error('Initial frame error:', err); }
    const veil = document.getElementById('boot-veil');
    if (veil) {
      veil.classList.add('ready');
      window.setTimeout(() => veil.remove(), 260);
    }
    rafId = requestAnimationFrame(tick);
  });
