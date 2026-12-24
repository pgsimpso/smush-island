import { ART_PIECES, ART_PIECES_BY_ID } from '../data/art';
import { BREEDS, BREED_IDS } from '../data/breeds';
import { CRITTERS } from '../data/critters';
import {
  copyTextToClipboard,
  formatDreamDiscordShare,
  formatFlightDiscordShare,
  formatStitchDiscordShare,
  NORTH_POLE_DREAMS
} from '../data/dreams';
import { FLOWER_SPECIES, type FlowerSpeciesId } from '../data/flowers';
import { FURNITURE_BY_ID } from '../data/furniture';
import { HOLIDAY_EVENTS } from '../data/holidays';
import { BIOME_PALETTES, FRIEND_ISLANDS, normalizeFlightCode } from '../data/islands';
import { getItemDef, TOOLS } from '../data/items';
import { DIY_RECIPES } from '../data/recipes';
import { MUSIC_RECORDS, MUSIC_RECORDS_BY_ID } from '../data/records';
import type { BreedId, ToolId } from '../data/types';
import { VISITORS } from '../data/visitors';
import type { MusicEngineSnapshot } from '../audio/types';
import type { GameTimeInfo, WeatherKind, WeatherOverride } from '../game/clock';
import { canCraftRecipe, FLIMSY_TOOL_BUY_PRICE, TOOL_TIER_SPECS } from '../game/crafting';
import { GACHA_DAILY_LIMIT, GACHA_SPIN_COST, getDailyHotItemId, getSellUnitPrice, MUSEUM_MILESTONES } from '../game/economy';
import type { GraphicsQualityTier } from '../graphics/postProcessing';
import type { ActiveWorldView, GameEngine } from '../game/engine';
import {
  floodFillPattern,
  mirrorPatternHorizontal,
  paintPatternPixel,
  PATTERN_PALETTE,
  PATTERN_PIXEL_COUNT,
  PATTERN_SIZE,
  type CustomPattern
} from '../game/patterns';
import { getHomeExpansionTier, HOME_EXPANSION_TIERS } from '../game/roomScoring';
import { LIFETIME_MILESTONES, PUG_STOP_REWARDS } from '../game/tasks';
import type { PathOverlayType, TerraformToolMode } from '../game/terraforming';
import { HOME_HOUSING_PLOTS, isIndoorScene, type GameEvent, type PanelId, type SfxName } from '../game/worldMap';
import { ZEN_PATTERN_LABELS } from '../game/zenGarden';
import { getActiveWorldRenderer, PHOTO_FILTERS, type PhotoFilterId, type PlacementPreviewState } from '../render/WorldRenderer';
import type { LbWorldBinding, RadialKind } from './GamepadController';
import {
  formatToastForScheme,
  renderControlsHintBar,
  renderGlyphHtml,
  SCHEME_LABELS,
  type HintContext,
  type InputOverride,
  type InputScheme,
  type PromptAction
} from './inputPrompts';
import { RadialOverlay } from './RadialOverlay';
import { RewardFlyOverlay } from './RewardFlyOverlay';

export type PhoneAppModal = 'critterpedia' | 'tasks' | 'passport' | 'patterns' | 'diy_book' | 'sculptor';
export type WorldStationModal =
  | 'islands'
  | 'shop'
  | 'museum'
  | 'loan'
  | 'breeds'
  | 'workbench'
  | 'kiosk'
  | 'mailbox'
  | 'visitor'
  | 'storage'
  | 'dreams';
export type ActiveModal = 'none' | 'phone' | 'save_exit' | 'inventory' | PhoneAppModal | WorldStationModal;
type SheetModal = Exclude<ActiveModal, 'none' | 'phone' | 'save_exit'>;

export const PHONE_APP_MODALS: readonly PhoneAppModal[] = [
  'critterpedia',
  'tasks',
  'passport',
  'patterns',
  'diy_book',
  'sculptor'
];
export const WORLD_STATION_MODALS: readonly WorldStationModal[] = [
  'islands',
  'shop',
  'museum',
  'loan',
  'breeds',
  'workbench',
  'kiosk',
  'mailbox',
  'visitor',
  'storage',
  'dreams'
];
export const isPhoneAppModal = (m: ActiveModal): m is PhoneAppModal =>
  (PHONE_APP_MODALS as readonly string[]).includes(m);

const PHONE_TAB_LABELS: Record<PhoneAppModal, string> = {
  critterpedia: '🦋 Critterpedia',
  tasks: '🏅 Pug Miles',
  passport: '🗺️ Passport',
  patterns: '🧵 Stitch Studio',
  diy_book: '📖 DIY Book',
  sculptor: '🧱 Sculptor'
};

const STATIONERY_CLASS: Record<SheetModal, string> = {
  critterpedia: 'stationery-museum',
  tasks: 'stationery-miles',
  passport: 'stationery-passport',
  patterns: 'stationery-breeds',
  diy_book: 'stationery-ledger',
  sculptor: 'stationery-passport',
  islands: 'stationery-boarding',
  inventory: 'stationery-bag',
  shop: 'stationery-shop',
  museum: 'stationery-museum',
  loan: 'stationery-ledger',
  breeds: 'stationery-breeds',
  workbench: 'stationery-ledger',
  kiosk: 'stationery-miles',
  mailbox: 'stationery-passport',
  visitor: 'stationery-shop',
  storage: 'stationery-bag',
  dreams: 'stationery-boarding'
};

export interface HudCallbacks {
  onStartPlacement: (id: string) => void;
  onRotatePlacement: () => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
  onPickupFront: () => void;
  onCycleZoom: () => void;
  onToggleMute: () => boolean;
  onSetWeatherOverride: (override: WeatherOverride) => void;
  onSetMusicVolume: (volume: number) => void;
  onGetMusicState: () => MusicEngineSnapshot;
  onSetInputOverride: (override: InputOverride) => void;
  onSetLbBinding: (binding: LbWorldBinding) => void;
  onGetLbBinding: () => LbWorldBinding;
  onGetGraphicsQuality: () => GraphicsQualityTier;
  onSetGraphicsQuality: (tier: GraphicsQualityTier) => void;
  onFlushSaveNow: () => void;
  onResetSave: () => void;
  onImportSave: (raw: string) => boolean;
  onPersistNow: () => void;
  onPlaySfx: (name: SfxName) => void;
  onPlaySlotBellTick: (stepIndex: number, totalSteps: number) => void;
  onPlaySlotBellFinish: () => void;
  onPlayItemFlyPop: () => void;
  onPlayBagCatch: () => void;
  onProjectWorldToScreen: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };
  onRequestItemThumb: (itemId: string) => string | null;
  onRequestBreedThumb: (breedId: BreedId, coatId: string) => string | null;
  onCaptureSnapshot?: (cb: (dataUrl: string) => void) => void;
  onGetPhotoFilter?: () => { id: PhotoFilterId; label: string; css: string };
  onSetPhotoFilter?: (id: PhotoFilterId) => { id: PhotoFilterId; label: string; css: string };
}

export function formatSnapshotDiscordCaption(islandName: string, filterLabel: string, formattedTime: string): string {
  return `📸 **${islandName}** (${formattedTime}) • Filter: ${filterLabel}\n> *"The graphics are unreal!"*`;
}

const ICONS: Record<GameTimeInfo['period'], string> = { morning: '🌅', afternoon: '☀️', evening: '🌇', night: '🌙' };
const WEATHER_ICONS: Record<WeatherKind, string> = { clear: '', rain: '🌧️', snow: '❄️' };
const CHAL_ICONS = {
  melody_chimes: '🔔',
  linked_lanterns: '🏮',
  boulder_plates: '🐾',
  star_trails: '⭐',
  dig_relics: '⛏️'
} as const;
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const div = (c = '') => { const d = document.createElement('div'); if (c) d.className = c; return d; };
const btn = (lbl: string, act: string, tid = '', extra = '', cls = 'small-btn') =>
  `<button type="button" class="${cls}" data-action="${act}"${tid ? ` data-testid="${tid}"` : ''}${extra ? ` ${extra}` : ''}>${lbl}</button>`;
const row = (s: string, st = '') => `<div class="btn-row"${st ? ` style="${st}"` : ''}>${s}</div>`;
const bar = (p: number) => `<div class="progress-bar"><div class="progress-fill" style="width:${p}%"></div></div>`;
const fmt = (n: number) => n.toLocaleString();

export class HudController {
  private activeModal: ActiveModal = 'none';
  private openedFromPhone = false;
  private devOpen = false;
  private muted = false;
  private weather: WeatherKind = 'clear';
  private weatherOverride: WeatherOverride = 'auto';
  private inputScheme: InputScheme = 'kb_mouse';
  private inputOverride: InputOverride = 'auto';
  private focusIdx = 0;
  private flightCodeDraft = '';
  private lastTimeText = '12:00';
  private lastPeriodIcon = '☀️';
  private dialogue: { villagerId?: string; villagerName: string; title: string; text: string; actionButton?: { label: string; panel: PanelId } } | null = null;
  private toasts: Array<{ message: string; tone: 'info' | 'success' | 'warn'; expiresAt: number; el: HTMLDivElement }> = [];
  private exportedJson = '';
  private lastRenderedModalType: ActiveModal = 'none';
  private devMounted = false;
  private speechNode: HTMLDivElement | null = null;
  // Stitch Studio 32×32 pixel editor state
  private stitchPatternId = 'pat_paw_cobble';
  private stitchColorIdx = 6;
  private stitchTool: 'paint' | 'fill' = 'paint';
  private stitchUndo: number[][] = [];
  private stitchRedo: number[][] = [];
  private stitchDrawing = false;
  private stitchShareDraft = '';
  private stitchCursorX = 16;
  private stitchCursorY = 16;
  // Nap Dreams share string draft
  private dreamExportCode = '';
  private dreamExportString = '';
  private dreamImportDraft = '';

  private topLeft = div('hud-top-left');
  private topRight = div('hud-top-right');
  private clockEl = div('hud-clock-corner');
  private ctxPromptEl = div('ctx-prompt-float');
  private bottom = div('hud-bottom');
  private overlayHintEl = div('overlay-hint-wrap');
  private placeEl = div();
  private devEl = div();
  private dlgEl = div();
  private modalEl = div();
  private toastEl = div('toast-stack');
  private minimapWrap = div('minimap-wrap');
  private minimapCanvas = document.createElement('canvas');
  private minimapBaseCanvas = document.createElement('canvas');
  private minimapBaseId = '';
  private chatEl = div();
  private speechEl = div();
  private gachaRevealEl = div();
  private snapshotEl = div();
  private gachaRevealActive = false;
  private gachaRevealTimers: number[] = [];
  private snapshotModalOpen = false;
  private snapshotDataUrl: string | null = null;
  private chatOpen = false;
  private speechBubble: { text: string; expiresAt: number } | null = null;
  private grabbedInvIdx: number | null = null;
  private radial: RadialOverlay;
  private sigs = { topLeft: '', clock: '', topRight: '', ctxPrompt: '', bottom: '', overlayHint: '', modal: '', dev: '', place: '', dlg: '' };
  private rewardFly: RewardFlyOverlay;
  private eventAbort = new AbortController();
  private lastDisplayedBells = -1;
  private lastClickOrigin: { x: number; y: number; time: number } | null = null;

  constructor(private root: HTMLElement, private engine: GameEngine, private cb: HudCallbacks) {
    this.minimapCanvas.width = this.minimapCanvas.height = 112;
    this.minimapBaseCanvas.width = this.minimapBaseCanvas.height = 112;
    this.minimapWrap.setAttribute('data-testid', 'island-minimap');
    this.minimapWrap.appendChild(this.minimapCanvas);
    this.minimapWrap.style.display = 'none';
    root.append(this.topLeft, this.topRight, this.clockEl, this.placeEl, this.devEl, this.toastEl, this.speechEl, this.chatEl, this.dlgEl, this.ctxPromptEl, this.bottom, this.overlayHintEl, this.minimapWrap, this.modalEl, this.gachaRevealEl, this.snapshotEl);
    this.radial = new RadialOverlay(root, {
      onSelectTool: (tool) => {
        if (tool === null) this.engine.unequipTool();
        else this.engine.setEquippedTool(tool);
        this.cb.onPersistNow();
        this.invalidateHud();
      },
      onSelectEmote: (emote) => {
        this.engine.triggerEmote(emote);
        this.cb.onPersistNow();
      },
      onClose: () => { this.invalidateHud(); },
      onPlaySfx: (name) => this.cb.onPlaySfx(name)
    });
    this.rewardFly = new RewardFlyOverlay(root, {
      getBellsTargetEl: () => this.topRight.querySelector<HTMLElement>('[data-testid="bells-display"]'),
      getBagTargetEl: () => this.topRight.querySelector<HTMLElement>('[data-testid="btn-inventory"]'),
      onUpdateDisplayedBells: (val) => this.updateBellsDisplayText(val),
      onBellTick: (step, total) => this.cb.onPlaySlotBellTick(step, total),
      onBellFinish: () => this.cb.onPlaySlotBellFinish(),
      onItemLaunch: () => this.cb.onPlayItemFlyPop(),
      onBagCatch: () => this.cb.onPlayBagCatch()
    });
    this.bind();
  }

  private updateBellsDisplayText(displayedBells: number) {
    if (displayedBells === this.lastDisplayedBells) return;
    this.lastDisplayedBells = displayedBells;
    const valEl = this.topRight.querySelector<HTMLElement>('.bells-value');
    if (valEl) valEl.textContent = fmt(displayedBells);
  }

  private invalidateHud() {
    this.sigs.topLeft = this.sigs.clock = this.sigs.topRight = this.sigs.ctxPrompt = this.sigs.bottom = this.sigs.overlayHint = '';
  }
  public isOverlayBlockingMovement = () => this.activeModal !== 'none' || this.devOpen || this.radial.isOpen() || this.chatOpen || this.gachaRevealActive || this.snapshotModalOpen;
  public isMenuOpen = () => this.activeModal !== 'none' || this.chatOpen || this.snapshotModalOpen;
  public isRadialOpen = () => this.radial.isOpen();
  public getRadialKind = () => this.radial.getKind();
  public getActiveModal = () => this.activeModal;
  public isDevOpen = () => this.devOpen;
  public isDialogueOpen = () => this.dialogue !== null;
  public isChatOpen = () => this.chatOpen;
  public isGachaRevealOpen = () => this.gachaRevealActive;
  public isSnapshotOpen = () => this.snapshotModalOpen;
  public getInputScheme = () => this.inputScheme;

  public hasFocusedModalButton(): boolean {
    const active = document.activeElement as HTMLElement | null;
    return Boolean(
      active &&
      active.tagName === 'BUTTON' &&
      (this.modalEl.contains(active) || this.devEl.contains(active))
    );
  }

  public clickFocusedModalButton(): void {
    const active = document.activeElement as HTMLButtonElement | null;
    if (
      active &&
      active.tagName === 'BUTTON' &&
      (this.modalEl.contains(active) || this.devEl.contains(active)) &&
      !active.disabled
    ) {
      active.click();
    }
  }

  public openRadial(kind: RadialKind): void {
    this.closeChat();
    if (this.devOpen) this.closeDevPanel();
    if (this.activeModal !== 'none' || this.dialogue) this.closeModal();
    this.radial.open(kind, this.engine.state.player.equippedTool);
    this.invalidateHud();
  }
  public closeRadial(): void { this.radial.close(); }
  public aimRadial(x: number, y: number): void { this.radial.aim(x, y); }
  public stepRadial(dir: -1 | 1): void { this.radial.step(dir); }
  public confirmRadial(): void { this.radial.confirm(); }

  private closeDevPanel(): void {
    if (!this.devOpen) return;
    this.devOpen = false;
    this.devMounted = false;
    this.sigs.dev = 'closed';
    this.sigs.topRight = '';
    this.blurFocusedInsideRoot();
    this.devEl.innerHTML = '';
  }

  public openChat(): void {
    if (this.radial.isOpen()) this.radial.close();
    if (this.devOpen) this.closeDevPanel();
    if (this.activeModal !== 'none') this.closeModal();
    this.chatOpen = true;
    this.focusIdx = 0;
    this.cb.onPlaySfx('ui_pop');
    const quickPhrases = ['Arf! 🐾', 'Cozy day! ☀️', 'Let’s fish! 🎣', 'Love this island! 🏝️'];
    const quickBtns = quickPhrases
      .map((phrase, i) => btn(esc(phrase), 'chat-quick', `btn-chat-quick-${i}`, `data-v="${esc(phrase)}"`))
      .join('');
    this.chatEl.innerHTML = `<form class="chat-overlay-bar" id="chat-form" data-testid="chat-overlay">
      <div class="chat-main-row">
        <input class="chat-input" id="chat-input" data-testid="chat-input" maxlength="64" placeholder="Say something cozy..." autocomplete="off" />
        ${btn('💬 Say', 'chat-send', 'btn-chat-send', '', 'small-btn primary')}
        ${btn('✕', 'chat-close', 'btn-chat-close')}
      </div>
      <div class="chat-quick-row">${quickBtns}</div>
    </form>`;
    this.invalidateHud();
    if (this.inputScheme === 'kb_mouse') {
      setTimeout(() => this.chatEl.querySelector<HTMLInputElement>('#chat-input')?.focus(), 10);
    } else {
      this.applyModalFocus(false);
    }
  }

  public dispose(): void {
    this.clearGachaRevealTimers();
    this.eventAbort.abort();
    this.radial.dispose();
    this.root.innerHTML = '';
  }

  private clearGachaRevealTimers(): void {
    for (const tid of this.gachaRevealTimers) window.clearTimeout(tid);
    this.gachaRevealTimers = [];
  }

  public dismissGachaReveal(silent = false): void {
    if (!this.gachaRevealActive) return;
    this.clearGachaRevealTimers();
    this.gachaRevealActive = false;
    this.gachaRevealEl.innerHTML = '';
    if (!silent) this.cb.onPlaySfx('ui_pop');
  }

  public closeSnapshotModal(silent = false): void {
    if (!this.snapshotModalOpen) return;
    this.snapshotModalOpen = false;
    this.snapshotEl.innerHTML = '';
    this.sigs.topRight = '';
    if (!silent) this.cb.onPlaySfx('ui_phone_close');
  }

  private getActivePhotoFilter(): { id: PhotoFilterId; label: string; css: string } {
    return (
      this.cb.onGetPhotoFilter?.() ??
      getActiveWorldRenderer()?.getPhotoFilter() ?? { ...PHOTO_FILTERS[0] }
    );
  }

  private setActivePhotoFilter(id: PhotoFilterId): { id: PhotoFilterId; label: string; css: string } {
    return (
      this.cb.onSetPhotoFilter?.(id) ??
      getActiveWorldRenderer()?.setPhotoFilter(id) ??
      (PHOTO_FILTERS.find((f) => f.id === id) ?? PHOTO_FILTERS[0])
    );
  }

  public captureTabletopSnapshot(openModal = true): void {
    const capture =
      this.cb.onCaptureSnapshot ??
      ((cb: (dataUrl: string) => void) => {
        const wr = getActiveWorldRenderer();
        if (wr) wr.requestFramePngCapture(cb);
        else cb('');
      });

    capture((dataUrl) => {
      this.snapshotDataUrl = dataUrl;
      this.cb.onPlaySfx('ui_pop');
      this.pushToast('📸 Tabletop Snapshot! "The graphics are unreal!"', 'success');
      if (openModal) {
        this.snapshotModalOpen = true;
        this.sigs.topRight = '';
        this.renderSnapshotModal();
      }
    });
  }

  private renderSnapshotModal(): void {
    if (!this.snapshotModalOpen) {
      this.snapshotEl.innerHTML = '';
      return;
    }
    const active = this.getActivePhotoFilter();
    const worldName = this.engine.getWorldView().spec.name;
    const timeText = this.lastTimeText || '12:00 PM';
    const filterButtons = PHOTO_FILTERS.map((f) =>
      btn(esc(f.label), 'set-photo-filter', `btn-filter-${f.id}`, `data-v="${f.id}"`, `small-btn ${active.id === f.id ? 'primary' : ''}`)
    ).join('');
    const previewHtml = this.snapshotDataUrl
      ? `<img class="snapshot-preview-img" src="${this.snapshotDataUrl}" alt="Smush Island Tabletop Snapshot" data-testid="snapshot-preview-img" />`
      : `<div class="snapshot-preview-placeholder">📸 ${esc(worldName)} • ${esc(active.label)}</div>`;

    this.snapshotEl.innerHTML = `<div class="modal-backdrop snapshot-backdrop" data-action="close-snapshot-backdrop" data-testid="snapshot-modal">
      <div class="modal-card stationery-passport snapshot-card">
        <div class="modal-header">
          <div class="modal-title-group">
            <span class="modal-title-icon">📸</span>
            <div>
              <h2>Tabletop Snapshot</h2>
              <span class="stationery-tag">${esc(worldName.toUpperCase())} • ${esc(timeText)}</span>
            </div>
          </div>
          ${btn('✕', 'close-snapshot', 'btn-close-snapshot')}
        </div>
        <div class="modal-body" style="text-align:center">
          <div class="snapshot-polaroid">
            ${previewHtml}
            <div class="snapshot-caption" data-testid="snapshot-caption">"The graphics are unreal!"</div>
          </div>
          <div class="btn-row" style="justify-content:center;margin-top:10px" data-testid="snapshot-filters">${filterButtons}</div>
          <div class="btn-row" style="justify-content:center;margin-top:12px">
            ${btn('💾 Save PNG', 'download-snapshot', 'btn-download-snapshot', this.snapshotDataUrl ? '' : 'disabled', 'small-btn primary')}
            ${btn('📋 Copy Discord Caption', 'copy-snapshot-discord', 'btn-copy-snapshot', '', 'small-btn')}
          </div>
        </div>
      </div>
    </div>`;
  }

  private showGachaReveal(ev: Extract<GameEvent, { type: 'gacha_reveal' }>): void {
    this.clearGachaRevealTimers();
    this.gachaRevealActive = true;
    const thumbUrl = ev.itemId ? this.cb.onRequestItemThumb(ev.itemId) : null;
    const def = ev.itemId ? getItemDef(ev.itemId) : null;
    const icon = ev.itemId ? (def?.icon ?? '🎁') : '🔔';
    const thumbHtml = ev.itemId
      ? this.renderThumbHtml(`item:${ev.itemId}`, thumbUrl, icon, ev.isGolden ? '🌟 GOLD' : '')
      : `<div class="thumb-stage has-3d"><span class="thumb-fallback" style="opacity:1;font-size:44px" aria-hidden="true">🔔</span>${ev.isGolden ? '<span class="thumb-badge">🌟 GOLD</span>' : ''}</div>`;
    const confettiDots = Array.from({ length: 12 }, (_, idx) => {
      const ang = (idx / 12) * Math.PI * 2;
      const dist = 62 + (idx % 3) * 18;
      const dx = Math.round(Math.cos(ang) * dist);
      const dy = Math.round(Math.sin(ang) * dist - 10);
      const colors = ['#ffd84d', '#ff7b8a', '#68d391', '#63b3ed', '#f6ad55', '#d6bcfa'];
      return `<span class="gacha-confetti-pip" style="--dx:${dx}px;--dy:${dy}px;background:${colors[idx % colors.length]}"></span>`;
    }).join('');
    const titleTxt = ev.isGolden ? '🌟 Golden Capsule — Noice!' : '🎰 Mystery Capsule!';
    const spinTag = `Spin ${ev.spinNumber}/${GACHA_DAILY_LIMIT}`;
    this.gachaRevealEl.innerHTML = `<div class="gacha-reveal-backdrop" data-action="skip-gacha-reveal" data-testid="gacha-reveal">
      <div class="gacha-reveal-card${ev.isGolden ? ' is-golden' : ''}" data-testid="gacha-reveal-card">
        <div class="gacha-reveal-head">
          <span class="gacha-reveal-title">${titleTxt}</span>
          <span class="status-pill">${spinTag}</span>
        </div>
        <div class="gacha-capsule-stage">
          <div class="gacha-confetti-burst" aria-hidden="true">${confettiDots}</div>
          <div class="gacha-capsule" aria-hidden="true">
            <div class="gacha-cap-top"></div>
            <div class="gacha-cap-band"></div>
            <div class="gacha-cap-bot"></div>
          </div>
          <div class="gacha-prize-reveal">
            ${thumbHtml}
          </div>
        </div>
        <div class="gacha-prize-label">${esc(ev.prizeLabel)}</div>
        <div class="gacha-skip-hint">Click or press Space / Enter to continue</div>
      </div>
    </div>`;

    const popTimer = window.setTimeout(() => {
      if (!this.gachaRevealActive) return;
      const card = this.gachaRevealEl.querySelector<HTMLElement>('.gacha-reveal-card');
      card?.classList.add('is-opened');
      this.cb.onPlaySfx(ev.isGolden ? 'fanfare' : 'ui_stamp');
      if (ev.isGolden) {
        this.pushToast('✨ Noice! Golden Felt Capsule!', 'success');
      }
    }, 820);
    const closeTimer = window.setTimeout(() => {
      this.dismissGachaReveal(true);
    }, 2200);
    this.gachaRevealTimers.push(popTimer, closeTimer);
  }

  private blurFocusedInsideRoot(): void {
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae !== document.body && this.root.contains(ae)) {
      ae.blur();
    }
  }

  public closeChat(): void {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    this.blurFocusedInsideRoot();
    this.chatEl.innerHTML = '';
    this.invalidateHud();
  }

  public openSaveExit(): void {
    this.closeChat();
    if (this.radial.isOpen()) this.radial.close();
    this.openModal('save_exit', false);
  }

  public handleMenuSecondary(): void {
    if (this.activeModal !== 'inventory') return;
    const cards = Array.from(this.modalEl.querySelectorAll<HTMLElement>('[data-inv-idx]'));
    if (cards.length < 2) return;
    const focusables = this.getModalFocusables();
    const focused = focusables[Math.max(0, Math.min(focusables.length - 1, this.focusIdx))];
    const curCard = focused?.closest<HTMLElement>('[data-inv-idx]') ?? cards[Math.min(this.focusIdx, cards.length - 1)];
    const curIdx = Number(curCard?.dataset.invIdx ?? 0);
    if (this.grabbedInvIdx === null) {
      this.grabbedInvIdx = curIdx;
      this.cb.onPlaySfx('ui_pop');
      this.sigs.modal = '';
      this.pushToast('✋ Grabbed! Aim at another item & press Grab again to reorder', 'info');
    } else if (this.grabbedInvIdx === curIdx) {
      this.grabbedInvIdx = null;
      this.sigs.modal = '';
    } else {
      this.engine.reorderInventoryItem(this.grabbedInvIdx, curIdx);
      this.grabbedInvIdx = null;
      this.sigs.modal = '';
    }
  }

  public handleBulkConfirm(): void {
    if (this.activeModal === 'shop') {
      const sold = this.engine.bulkSellForaged();
      if (sold > 0) this.cb.onPersistNow();
    } else if (this.activeModal === 'museum') {
      const donated = this.engine.bulkDonateMuseum();
      if (donated > 0) this.cb.onPersistNow();
    } else if (this.activeModal === 'tasks') {
      const claimed = this.engine.bulkClaimTasks();
      if (claimed > 0) this.cb.onPersistNow();
    } else if (this.activeModal === 'save_exit') {
      this.cb.onFlushSaveNow();
      this.pushToast('💾 Progress saved safely!', 'success');
      this.closeModal();
    } else {
      this.confirmModalFocus();
    }
  }

  public setInputScheme(scheme: InputScheme, override?: InputOverride) {
    const changed = this.inputScheme !== scheme || (override !== undefined && this.inputOverride !== override);
    this.inputScheme = scheme;
    if (override !== undefined) this.inputOverride = override;
    this.radial.setScheme(scheme);
    if (changed) {
      this.invalidateHud();
      this.sigs.modal = this.sigs.dev = this.sigs.place = this.sigs.dlg = '';
      if (this.activeModal !== 'none' || this.devOpen || this.chatOpen) this.applyModalFocus();
    }
  }

  /**
   * Seamlessly swaps freshly rendered 3D PNG thumbnails right into open cards
   * without rebuilding modal DOM or disturbing gamepad focus or animations!
   */
  public applyThumbnailReady(key: string, dataUrl: string): void {
    for (const scope of [this.modalEl, this.gachaRevealEl]) {
      const imgs = scope.querySelectorAll<HTMLImageElement>(`img[data-thumb-key="${CSS.escape(key)}"]`);
      imgs.forEach((img) => {
        img.src = dataUrl;
        img.classList.add('loaded');
        img.closest('.thumb-stage')?.classList.add('has-3d');
      });
    }
    this.rewardFly.applyThumbnailReady(key, dataUrl);
  }

  public openModal(m: ActiveModal, fromPhone = false) {
    this.dialogue = null;
    if (this.devOpen) this.closeDevPanel();
    if (this.activeModal === m) {
      this.closeModal();
      return;
    }
    this.openedFromPhone = fromPhone;
    this.activeModal = m;
    this.focusIdx = 0;
    this.sigs.modal = '';
    this.invalidateHud();
    if (m === 'phone') this.cb.onPlaySfx('ui_phone_open');
    else if (m !== 'none') this.cb.onPlaySfx(fromPhone ? 'ui_page' : 'ui_pop');
  }

  /**
   * Smart ACNH back action: inside an app opened from PugPhone, returns smoothly to the
   * PugPhone home grid; otherwise tucks the overlay away cleanly!
   */
  public handleBackAction(): boolean {
    if (this.gachaRevealActive) {
      this.dismissGachaReveal();
      return true;
    }
    if (this.snapshotModalOpen) {
      this.closeSnapshotModal();
      return true;
    }
    if (this.radial.isOpen()) {
      this.radial.close();
      return true;
    }
    if (this.chatOpen) {
      this.closeChat();
      this.cb.onPlaySfx('ui_phone_close');
      return true;
    }
    if (this.grabbedInvIdx !== null) {
      this.grabbedInvIdx = null;
      this.sigs.modal = '';
      this.cb.onPlaySfx('ui_click');
      return true;
    }
    if (this.dialogue) {
      this.dialogue = null;
      this.sigs.dlg = this.sigs.bottom = '';
      this.cb.onPlaySfx('ui_phone_close');
      return true;
    }
    if (this.activeModal !== 'none' && this.activeModal !== 'phone' && this.activeModal !== 'save_exit' && this.openedFromPhone) {
      this.activeModal = 'phone';
      this.openedFromPhone = false;
      this.focusIdx = 0;
      this.sigs.modal = '';
      this.invalidateHud();
      this.cb.onPlaySfx('ui_page');
      return true;
    }
    if (this.activeModal !== 'none') {
      this.closeModal();
      return true;
    }
    if (this.devOpen) {
      this.devOpen = false;
      this.devMounted = false;
      this.sigs.dev = 'closed';
      this.sigs.topRight = '';
      this.blurFocusedInsideRoot();
      this.devEl.innerHTML = '';
      this.cb.onPlaySfx('ui_phone_close');
      return true;
    }
    return false;
  }

  public closeModal() {
    const wasOpen = this.activeModal !== 'none' || this.dialogue !== null || this.chatOpen;
    this.activeModal = 'none';
    this.openedFromPhone = false;
    this.dialogue = null;
    this.grabbedInvIdx = null;
    this.closeChat();
    this.blurFocusedInsideRoot();
    this.focusIdx = 0;
    this.sigs.modal = this.sigs.dlg = '';
    this.invalidateHud();
    if (wasOpen) this.cb.onPlaySfx('ui_phone_close');
  }

  public cycleModalTab(dir: -1 | 1) {
    // Only PugPhone apps share the phone tab bar; physical in-world stations & Pocket Bag stay self-contained!
    if (this.activeModal === 'phone') {
      this.activeModal = dir > 0 ? PHONE_APP_MODALS[0] : PHONE_APP_MODALS[PHONE_APP_MODALS.length - 1];
      this.openedFromPhone = true;
    } else if (isPhoneAppModal(this.activeModal)) {
      const idx = PHONE_APP_MODALS.indexOf(this.activeModal);
      this.activeModal = PHONE_APP_MODALS[(idx + dir + PHONE_APP_MODALS.length) % PHONE_APP_MODALS.length];
    } else {
      return;
    }
    this.grabbedInvIdx = null;
    this.focusIdx = 0;
    this.sigs.modal = '';
    this.invalidateHud();
    this.cb.onPlaySfx('ui_page');
  }

  public confirmDialogue() {
    if (!this.dialogue) return;
    if (this.dialogue.actionButton) {
      this.activeModal = this.dialogue.actionButton.panel;
      this.openedFromPhone = false;
      this.dialogue = null;
      this.focusIdx = 0;
      this.sigs.modal = this.sigs.dlg = '';
      this.invalidateHud();
      this.cb.onPlaySfx('ui_page');
    } else {
      this.dialogue = null;
      this.sigs.dlg = this.sigs.bottom = '';
      this.cb.onPlaySfx('ui_pop');
    }
  }

  private getModalFocusables(): HTMLElement[] {
    if (this.chatOpen) {
      return Array.from(this.chatEl.querySelectorAll<HTMLElement>('button:not(:disabled)'));
    }
    if (this.activeModal === 'none') {
      if (this.devOpen) {
        const all = Array.from(
          this.devEl.querySelectorAll<HTMLElement>('.dev-section button:not(:disabled), .dev-section select:not(:disabled)')
        );
        if (all.length > 0) return all;
        return Array.from(this.devEl.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)'));
      }
      return [];
    }
    const scope = this.modalEl.querySelector('.pugphone-grid') ?? this.modalEl.querySelector('.modal-body');
    if (!scope) return [];
    return Array.from(scope.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)'));
  }

  private applyModalFocus(scroll = true) {
    const items = this.getModalFocusables();
    items.forEach((el) => el.classList.remove('gp-focus'));
    if (this.inputScheme === 'kb_mouse' || items.length === 0) return;
    this.focusIdx = Math.max(0, Math.min(items.length - 1, this.focusIdx));
    const active = items[this.focusIdx];
    active.classList.add('gp-focus');
    if (scroll) active.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }

  public navigateModalFocus(dx: number, dy: number) {
    const items = this.getModalFocusables();
    if (items.length === 0) {
      if (dy !== 0) this.scrollModal(dy * 96);
      return;
    }
    this.focusIdx = Math.max(0, Math.min(items.length - 1, this.focusIdx));
    const cur = items[this.focusIdx].getBoundingClientRect();
    const cx = cur.left + cur.width * 0.5, cy = cur.top + cur.height * 0.5;
    let bestIdx = -1, bestScore = Infinity;

    for (let i = 0; i < items.length; i++) {
      if (i === this.focusIdx) continue;
      const r = items[i].getBoundingClientRect();
      const vx = r.left + r.width * 0.5 - cx, vy = r.top + r.height * 0.5 - cy;
      if ((dx > 0 && vx <= 4) || (dx < 0 && vx >= -4) || (dy > 0 && vy <= 4) || (dy < 0 && vy >= -4)) continue;
      const score = (dx !== 0 ? Math.abs(vx) : Math.abs(vy)) + (dx !== 0 ? Math.abs(vy) : Math.abs(vx)) * 2.2;
      if (score < bestScore) { bestScore = score; bestIdx = i; }
    }
    this.focusIdx = bestIdx === -1 ? (this.focusIdx + (dx !== 0 ? dx : dy) + items.length) % items.length : bestIdx;
    this.applyModalFocus(true);
  }

  public confirmModalFocus() {
    const items = this.getModalFocusables();
    if (items.length === 0) return;
    this.focusIdx = Math.max(0, Math.min(items.length - 1, this.focusIdx));
    const el = items[this.focusIdx];
    if (el instanceof HTMLSelectElement) {
      if (el.options.length > 0) {
        el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    el.click();
  }

  public scrollModal(deltaPx: number) {
    const body =
      this.modalEl.querySelector<HTMLElement>('.modal-body') ??
      this.devEl.querySelector<HTMLElement>('.dev-panel');
    if (body) body.scrollTop += deltaPx;
  }

  private resolveRewardOrigin(x?: number, y?: number, z?: number): { x: number; y: number } {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const clampPt = (px: number, py: number) => ({
      x: Math.max(48, Math.min(w - 48, px)),
      y: Math.max(64, Math.min(h - 64, py))
    });
    if (x !== undefined && y !== undefined && z !== undefined) {
      const proj = this.cb.onProjectWorldToScreen(x, y, z);
      if (proj.visible) return clampPt(proj.x, proj.y);
    }
    if (this.lastClickOrigin && Date.now() - this.lastClickOrigin.time < 550) {
      return clampPt(this.lastClickOrigin.x, this.lastClickOrigin.y);
    }
    const p = this.engine.state.player;
    const playerProj = this.cb.onProjectWorldToScreen(p.x, p.y + 0.9, p.z);
    if (playerProj.visible) return clampPt(playerProj.x, playerProj.y);
    return { x: w * 0.5, y: h * 0.5 };
  }

  public handleEvent(ev: GameEvent) {
    if (ev.type === 'toast') this.pushToast(ev.message, ev.tone);
    else if (ev.type === 'bells_gained') {
      const origin = this.resolveRewardOrigin(ev.x, ev.y, ev.z);
      this.rewardFly.spawnBellGain(ev.amount, origin);
      this.updateBellsDisplayText(this.rewardFly.getDisplayedBells(this.engine.state.bells));
    } else if (ev.type === 'item_gained') {
      const origin = this.resolveRewardOrigin(ev.x, ev.y, ev.z);
      const def = getItemDef(ev.itemId);
      const thumbUrl = this.cb.onRequestItemThumb(ev.itemId);
      this.rewardFly.spawnItemGain(ev.itemId, ev.qty, origin, thumbUrl, def?.icon ?? '✨');
    } else if (ev.type === 'chat_bubble') {
      this.speechBubble = { text: ev.text, expiresAt: Date.now() + 3800 };
      if (!this.speechNode) {
        this.speechNode = document.createElement('div');
        this.speechNode.className = 'player-speech-bubble';
        this.speechNode.setAttribute('data-testid', 'player-speech-bubble');
        this.speechEl.appendChild(this.speechNode);
      }
      this.speechNode.textContent = ev.text;
    } else if (ev.type === 'dialogue') {
      // Blur any clicked floating prompt button so Space/Enter cleanly confirm the dialogue without ghost clicks!
      const ae = document.activeElement as HTMLElement | null;
      if (ae && ae !== document.body) ae.blur();
      this.dialogue = ev;
      this.sigs.bottom = this.sigs.ctxPrompt = '';
      this.renderDialogue();
    } else if (ev.type === 'gacha_reveal') {
      this.showGachaReveal(ev);
    } else if (ev.type === 'open_panel') {
      this.activeModal = ev.panel;
      this.openedFromPhone = false;
      this.dialogue = null;
      this.focusIdx = 0;
      this.sigs.modal = '';
      this.invalidateHud();
      this.cb.onPlaySfx('ui_pop');
    }
  }

  public pushToast(message: string, tone: 'info' | 'success' | 'warn' = 'info') {
    const localized = formatToastForScheme(message, this.inputScheme);
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = localized;
    this.toasts.push({ message: localized, tone, expiresAt: Date.now() + 3200, el });
    this.toastEl.appendChild(el);
    while (this.toasts.length > 2) {
      this.toasts.shift()?.el.remove();
    }
  }

  private g = (action: PromptAction) => renderGlyphHtml(this.inputScheme, action);

  private renderThumbHtml(key: string, url: string | null, fallbackIcon: string, badge = ''): string {
    const loadedCls = url ? ' loaded' : '';
    const stageCls = url ? ' has-3d' : '';
    const srcAttr = url ? ` src="${url}"` : '';
    return `<div class="thumb-stage${stageCls}"><span class="thumb-fallback" aria-hidden="true">${fallbackIcon}</span><img class="thumb-3d-img${loadedCls}" data-thumb-key="${esc(key)}"${srcAttr} alt="" />${badge ? `<span class="thumb-badge">${badge}</span>` : ''}</div>`;
  }

  private drawStarMarker(ctx: CanvasRenderingContext2D, cx: number, cy: number, outerR: number, innerR: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private renderMinimapBase(world: ActiveWorldView) {
    const bctx = this.minimapBaseCanvas.getContext('2d');
    if (!bctx) return;
    this.minimapBaseId = world.spec.id;
    const W = world.grid.width, D = world.grid.depth, S = 112;
    const pal = BIOME_PALETTES[world.spec.biome];
    bctx.fillStyle = pal.waterDeep;
    bctx.fillRect(0, 0, S, S);

    const sx = S / W, sz = S / D;
    for (const c of world.grid.tiles) {
      if (c.kind === 'ocean') continue;
      bctx.fillStyle =
        c.kind === 'river' || c.kind === 'pond' ? pal.waterShallow
          : c.kind === 'sand' ? pal.sand
            : c.kind === 'cliff' ? pal.cliffTop
              : c.kind === 'plaza' ? pal.plaza
                : c.kind === 'bridge' || c.kind === 'ramp' ? '#b8834d'
                  : pal.grassA;
      bctx.fillRect(c.x * sx, c.z * sz, Math.ceil(sx), Math.ceil(sz));
    }

    bctx.fillStyle = '#ffffff';
    bctx.fillRect(world.pierX * sx - 3, (world.pierZ - 1) * sz - 3, 6, 6);
    bctx.fillStyle = '#38a7c7';
    bctx.fillRect(world.pierX * sx - 2, (world.pierZ - 1) * sz - 2, 4, 4);
  }

  private renderMinimap(world: ActiveWorldView, nowMs: number) {
    const show = !world.isHome && this.engine.state.player.scene === 'island' && this.activeModal === 'none';
    this.minimapWrap.style.display = show ? 'flex' : 'none';
    if (!show) return;
    const ctx = this.minimapCanvas.getContext('2d');
    if (!ctx) return;

    if (this.minimapBaseId !== world.spec.id) {
      this.renderMinimapBase(world);
    }
    ctx.drawImage(this.minimapBaseCanvas, 0, 0);

    const S = 112;
    const sx = S / world.grid.width, sz = S / world.grid.depth;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);

    if (world.spec.challengeKind === 'linked_lanterns') {
      const lants = world.challengeNodes.filter((n) => n.kind === 'challenge_lantern');
      ctx.strokeStyle = 'rgba(255, 224, 118, 0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      lants.forEach((l, i) => {
        const mx = (l.x + 0.5) * sx, my = (l.z + 0.5) * sz;
        if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      ctx.stroke();
    }

    for (const n of world.challengeNodes) {
      const mx = (n.x + 0.5) * sx, my = (n.z + 0.5) * sz;
      if (n.kind === 'star_shard') {
        if (n.activated) continue;
        ctx.fillStyle = 'rgba(255, 226, 92, 0.32)';
        ctx.beginPath(); ctx.arc(mx, my, 5.2 + pulse * 1.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe04d';
        ctx.strokeStyle = '#8a5200';
        ctx.lineWidth = 0.9;
        this.drawStarMarker(ctx, mx, my, 4.6, 2.1);
      } else if (n.kind === 'melody_bell' || n.kind === 'melody_conductor') {
        const hex = n.colorHex ? `#${n.colorHex.toString(16).padStart(6, '0')}` : '#ffd166';
        ctx.fillStyle = hex;
        ctx.strokeStyle = '#5c3c18';
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(mx, my, n.kind === 'melody_conductor' ? 3.8 : 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (n.kind === 'paw_plate') {
        ctx.fillStyle = n.activated ? '#4ef29b' : '#ffe066';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (n.kind === 'paw_boulder') {
        ctx.fillStyle = '#8e8a82';
        ctx.strokeStyle = '#f0cf7b';
        ctx.lineWidth = 1;
        ctx.fillRect(mx - 2.6, my - 2.6, 5.2, 5.2);
        ctx.strokeRect(mx - 2.6, my - 2.6, 5.2, 5.2);
      } else if (n.kind === 'puzzle_reset') {
        ctx.fillStyle = '#7dd3fc';
        ctx.beginPath(); ctx.arc(mx, my, 2.5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = n.activated ? 'rgba(255, 210, 90, 0.45)' : 'rgba(130, 225, 255, 0.34)';
        ctx.beginPath(); ctx.arc(mx, my, 4.4 + pulse * 1.1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = n.activated ? '#ffd452' : '#85c7de';
        ctx.strokeStyle = '#5c3d1e';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(mx, my - 3.6); ctx.lineTo(mx + 3.2, my); ctx.lineTo(mx, my + 3.6); ctx.lineTo(mx - 3.2, my);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    if (world.spec.challengeKind === 'dig_relics') {
      ctx.strokeStyle = '#ffe052';
      ctx.lineWidth = 1.6;
      for (const sp of world.digSpots) {
        if (sp.dug) continue;
        const mx = (sp.x + 0.5) * sx, my = (sp.z + 0.5) * sz;
        ctx.beginPath();
        ctx.moveTo(mx - 2.6, my - 2.6); ctx.lineTo(mx + 2.6, my + 2.6);
        ctx.moveTo(mx + 2.6, my - 2.6); ctx.lineTo(mx - 2.6, my + 2.6);
        ctx.stroke();
      }
    }

    if (world.chest && !world.chest.opened) {
      const cx = (world.chest.x + 0.5) * sx, cy = (world.chest.z + 0.5) * sz;
      if (world.chest.unlocked) {
        ctx.strokeStyle = '#ffe259';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, 5.5 + pulse * 2.4, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = world.chest.unlocked ? '#ff9f1c' : '#8d5524';
      ctx.fillRect(cx - 4, cy - 3.2, 8, 6.4);
      ctx.fillStyle = '#ffe26a';
      ctx.fillRect(cx - 4, cy - 0.6, 8, 1.4);
      ctx.fillRect(cx - 1.1, cy - 1.4, 2.2, 2.8);
    }

    const p = this.engine.state.player;
    ctx.fillStyle = '#ff4b3e';
    ctx.beginPath(); ctx.arc(p.x * sx, p.z * sz, 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x * sx, p.z * sz, 1.6, 0, Math.PI * 2); ctx.fill();
  }

  public sync(time: GameTimeInfo, preview: PlacementPreviewState | null, dt = 1 / 60, weather: WeatherKind = 'clear') {
    const now = Date.now(), st = this.engine.state;
    const world = this.engine.getWorldView();
    this.weather = weather;
    this.lastTimeText = time.formattedTime;
    this.lastPeriodIcon = WEATHER_ICONS[weather] || ICONS[time.period];
    this.rewardFly.update(dt * 1000, st.bells);

    if (this.toasts.some((t) => t.expiresAt <= now)) {
      const keep: typeof this.toasts = [];
      for (const t of this.toasts) {
        if (t.expiresAt <= now) t.el.remove();
        else keep.push(t);
      }
      this.toasts = keep;
    }
    const readyMilestones = LIFETIME_MILESTONES.filter((ms) => {
      const prog = st.taskManager?.milestones?.[ms.id];
      const nextTier = prog ? ms.tiers[prog.claimedTier] : undefined;
      return Boolean(prog && nextTier && prog.count >= nextTier.target);
    }).length;
    const ready = st.dailyTasks.filter((t) => !t.claimed && t.progress >= t.target).length + readyMilestones;
    const ctxPrompt = this.engine.getContextPrompt();
    const secPrompt = this.engine.getSecondaryPrompt();
    const overlayActive = this.activeModal !== 'none' || this.radial.isOpen() || this.chatOpen || this.dialogue !== null;
    const hintCtx: HintContext = this.radial.isOpen()
      ? 'RADIAL_OVERLAY'
      : this.activeModal !== 'none' || this.chatOpen
        ? 'MENU'
        : this.dialogue
          ? 'dialogue'
          : preview
            ? 'placement'
            : this.engine.isPlayerSwimming()
              ? 'SWIMMING'
              : isIndoorScene(st.player.scene)
                ? 'INDOORS'
                : 'OVERWORLD';

    if (this.speechBubble) {
      if (now >= this.speechBubble.expiresAt) {
        this.speechBubble = null;
        this.speechNode?.remove();
        this.speechNode = null;
      } else if (this.speechNode) {
        const pt = this.cb.onProjectWorldToScreen(st.player.x, st.player.y + 1.55, st.player.z);
        this.speechNode.style.display = pt.visible ? 'block' : 'none';
        if (pt.visible) {
          this.speechNode.style.left = `${Math.round(pt.x)}px`;
          this.speechNode.style.top = `${Math.round(pt.y)}px`;
        }
      }
    }

    const mods = this.engine.getMoveModifiers();
    const radar = this.engine.getRadarState();
    const inZen = this.engine.isPlayerInZenGarden(0.42);
    const tlSig = `${world.spec.id}|${world.isHome}|${world.challengeProgress}/${world.challengeTarget}|${world.chest?.unlocked}|${world.chest?.opened}|${radar.label}|${overlayActive}`;
    if (tlSig !== this.sigs.topLeft) { this.sigs.topLeft = tlSig; this.renderTopLeft(world, overlayActive); }

    const clkSig = `${time.formattedTime}|${weather}|${st.player.scene}|${world.spec.id}|${this.engine.isPlayerSwimming()}|${this.engine.isZenRaking()}|${inZen}|${st.zenGarden.preset}|${mods.creep}|${overlayActive}`;
    if (clkSig !== this.sigs.clock) { this.sigs.clock = clkSig; this.renderClockCorner(time, world, overlayActive); }

    const trSig = `${world.isHome}|${st.player.scene}|${ready}|${this.activeModal}|${this.devOpen}|${this.muted}|${this.snapshotModalOpen}|${this.inputScheme}`;
    if (trSig !== this.sigs.topRight) { this.sigs.topRight = trSig; this.renderTopRight(world, ready); }
    this.updateBellsDisplayText(this.rewardFly.getDisplayedBells(st.bells));

    const showPrompts = !overlayActive && !preview;
    const ctxSig = `${showPrompts}|${this.inputScheme}|${ctxPrompt?.label ?? ''}|${ctxPrompt?.icon ?? ''}|${secPrompt?.label ?? ''}|${secPrompt?.icon ?? ''}`;
    if (ctxSig !== this.sigs.ctxPrompt) {
      this.sigs.ctxPrompt = ctxSig;
      this.renderContextPrompt(showPrompts ? ctxPrompt : null, showPrompts ? secPrompt : null);
    }

    const dockHidden = overlayActive || Boolean(preview) || isIndoorScene(st.player.scene);
    const toolStatusSig = TOOLS.map((t) => `${st.toolStatus?.[t.id]?.tier ?? ''}:${st.toolStatus?.[t.id]?.durability ?? 0}`).join(',');
    const botSig = `${st.player.equippedTool}|${toolStatusSig}|${this.inputScheme}|${dockHidden}`;
    if (botSig !== this.sigs.bottom) { this.sigs.bottom = botSig; this.renderBottom(dockHidden); }

    const isHomeIndoor = st.player.scene === 'tent' || st.player.scene === 'house';
    // PugPhone already displays its own in-bezel footer hint; avoid duplicating it right below the phone!
    const showOverlayHint = (hintCtx === 'MENU' && this.activeModal !== 'phone') || hintCtx === 'placement' || (hintCtx === 'INDOORS' && !overlayActive);
    const hintSig = `${showOverlayHint}|${hintCtx}|${this.activeModal}|${this.chatOpen}|${this.openedFromPhone}|${isHomeIndoor}|${this.inputScheme}`;
    if (hintSig !== this.sigs.overlayHint) {
      this.sigs.overlayHint = hintSig;
      this.overlayHintEl.innerHTML = showOverlayHint
        ? `<div class="controls-hint" data-testid="controls-hint">${renderControlsHintBar(this.inputScheme, hintCtx, {
            modal: this.activeModal,
            chatOpen: this.chatOpen,
            isHomeIndoor,
            openedFromPhone: this.openedFromPhone
          })}</div>`
        : '';
    }

    this.renderMinimap(world, now);

    const pSig = preview ? `${preview.furnitureId}|${preview.rotation}|${preview.valid}|${this.inputScheme}` : 'none';
    if (pSig !== this.sigs.place) {
      const hadPlace = this.sigs.place !== 'none' && this.sigs.place !== '';
      this.sigs.place = pSig;
      this.placeEl.innerHTML = !preview ? '' : `<div class="placement-banner ${preview.valid ? '' : 'invalid'}${hadPlace ? ' no-enter-anim' : ''}" data-testid="placement-banner">
        <span>${esc(FURNITURE_BY_ID[preview.furnitureId]?.name ?? preview.furnitureId)} • ${preview.rotation}°</span>
        ${btn(`${this.g('rotate')} 90°`, 'place-rotate', 'btn-place-rotate')}${btn(`${this.g('confirm')} Place`, 'place-confirm', 'btn-place-confirm', preview.valid ? '' : 'disabled', 'small-btn primary')}${btn(`${this.g('cancel')} Cancel`, 'place-cancel', 'btn-place-cancel', '', 'small-btn danger')}</div>`;
    }

    this.renderDialogue();
    if (this.devOpen) {
      const mState = this.cb.onGetMusicState();
      // Exclude live-ticking chord/clock strings from structural signature so Settings NEVER flickers or closes dropdowns!
      const dSig = `open|${st.player.breedId}|${this.weather}|${this.weatherOverride}|${this.cb.onGetLbBinding()}|${this.cb.onGetGraphicsQuality()}|${Math.round(mState.volume * 10)}|${mState.muted}|${this.exportedJson.length}|${this.inputOverride}|${this.inputScheme}|${st.activeRecordId ?? ''}|${st.ownedRecords.length}|${st.visitors.forcedVisitorId ?? ''}|${st.holidayOverride ?? ''}`;
      if (dSig !== this.sigs.dev) {
        this.sigs.dev = dSig;
        this.renderDev(time, mState);
      } else {
        this.patchDevLiveFields(time, mState);
      }
    } else if (this.sigs.dev !== 'closed') {
      this.sigs.dev = 'closed';
      this.devMounted = false;
      this.devEl.innerHTML = '';
    }

    if (this.activeModal === 'none') {
      if (this.sigs.modal !== 'none') {
        this.sigs.modal = 'none';
        this.lastRenderedModalType = 'none';
        this.modalEl.innerHTML = '';
      }
    } else {
      // Exclude clock minute ticks from modal signature so open modals NEVER flicker, reset scroll, or blur inputs!
      const mSig = [
        this.activeModal,
        this.openedFromPhone,
        this.grabbedInvIdx,
        st.currentIslandId,
        st.visitedIslands.length,
        st.completedIslands.length,
        st.bells,
        JSON.stringify(st.inventory),
        st.museumDonations.length,
        st.collection.artDonations.length,
        st.loan.paidAmount,
        st.loan.houseUpgraded,
        st.homeTier,
        st.dailyShopStock.join(','),
        st.gachaSpinsToday ?? 0,
        st.dailyTasks.map((t) => `${t.id}:${t.progress}/${t.claimed}`).join(','),
        st.taskManager.miles,
        Object.values(st.taskManager.milestones).map((m) => `${m.count}/${m.claimedTier}`).join(','),
        st.player.breedId,
        st.player.coatId,
        st.player.scene,
        this.inputScheme,
        st.learnedRecipes.length,
        st.terraforming.activeTool,
        st.terraforming.selectedPath,
        st.terraforming.selectedCustomPatternId ?? '',
        st.terraforming.revision,
        st.patterns.patterns.length,
        st.patterns.sweaterPatternId ?? '',
        st.patterns.easelPatternId ?? '',
        this.stitchPatternId,
        this.stitchColorIdx,
        this.stitchTool,
        this.stitchDrawing ? -1 : this.stitchUndo.length,
        this.stitchDrawing ? -1 : this.stitchRedo.length,
        this.stitchCursorX,
        this.stitchCursorY,
        st.mailbox.map((m) => `${m.id}:${m.claimed ? 1 : 0}`).join(','),
        st.visitors.activeVisitorId ?? '',
        st.visitors.forcedVisitorId ?? '',
        st.visitors.artOffers.map((o) => (o.bought ? '1' : '0')).join(''),
        st.visitors.sailorQuestAccepted,
        st.visitors.sailorQuestRewarded,
        st.visitors.stargazerGiftedToday,
        st.visitors.concertClaimedWeekKey ?? '',
        JSON.stringify(st.homeStorage),
        st.placedFurniture.map((f) => `${f.uid}:${f.x},${f.z},${f.rotation}`).join(';'),
        st.ownedRecords.length,
        st.activeRecordId ?? '',
        st.holidayClaimedIds.length,
        st.holidayOverride ?? '',
        st.housingPlotsUnlocked,
        st.recruitedVillagers.length,
        this.engine.isDreaming(),
        this.dreamExportCode
      ].join('|');
      if (mSig !== this.sigs.modal) {
        this.sigs.modal = mSig;
        this.renderModal();
      } else if (this.activeModal === 'phone') {
        const clk = this.modalEl.querySelector<HTMLElement>('.phone-clock');
        const nextClk = `${this.lastPeriodIcon} ${this.lastTimeText}`;
        if (clk && clk.textContent !== nextClk) clk.textContent = nextClk;
      }
    }
  }

  private renderDialogue() {
    const d = this.dialogue;
    const hearts = d?.villagerId ? (this.engine.state.friendships[d.villagerId] ?? 0) : 0;
    const sig = d ? `${d.villagerName}|${hearts}|${d.text}|${d.actionButton?.panel ?? ''}|${this.inputScheme}` : 'none';
    if (sig === this.sigs.dlg) return;
    this.sigs.dlg = sig;
    const heartTag = hearts > 0 ? `<span class="speaker-hearts">♥ ${hearts}</span>` : '';
    const dlgBtns = d?.actionButton
      ? `${btn(`${this.g('confirm')} ${esc(d.actionButton.label)}`, 'dialogue-panel', 'btn-dialogue-confirm', `data-panel="${d.actionButton.panel}"`, 'small-btn primary')}${btn(`${this.g('cancel')} Close`, 'close-dialogue', 'btn-dialogue-close')}`
      : btn(`${this.g('confirm')} OK`, 'close-dialogue', 'btn-dialogue-confirm', '', 'small-btn primary');
    this.dlgEl.innerHTML = !d
      ? ''
      : `<div class="dialogue-box" data-testid="dialogue-box"><div class="dialogue-speaker">${esc(d.villagerName)}${heartTag}</div><p class="dialogue-text">${esc(d.text)}</p><div class="dialogue-actions">${dlgBtns}</div></div>`;
  }

  private renderTopLeft(world: ActiveWorldView, overlayActive: boolean) {
    // Keep top-left completely spotless on Home Island; show only Exploration Island puzzle progress!
    if (overlayActive || world.isHome || world.challengeTarget <= 0) {
      this.topLeft.innerHTML = '';
      return;
    }
    const done = Boolean(world.chest?.opened);
    const unlocked = Boolean(world.chest?.unlocked);
    const ci = CHAL_ICONS[world.spec.challengeKind];
    const radar = this.engine.getRadarState();
    const radarTxt = radar.active && !unlocked ? ` • ${radar.label}` : '';
    const lbl = done ? '✅ Stamped' : unlocked ? '🎁 Open Chest!' : `${ci} ${world.challengeProgress}/${world.challengeTarget} → 🎁${radarTxt}`;
    this.topLeft.innerHTML = `<div class="challenge-pill ${done || unlocked ? 'done' : ''}" data-testid="challenge-pill">${lbl} • ${esc(world.spec.code)}</div>`;
  }

  private renderClockCorner(time: GameTimeInfo, world: ActiveWorldView, overlayActive: boolean) {
    this.clockEl.classList.toggle('hud-faded', overlayActive);
    const st = this.engine.state;
    const clockIcon = WEATHER_ICONS[this.weather] || ICONS[time.period];
    const mods = this.engine.getMoveModifiers();
    const subLabel =
      st.player.scene === 'tent' ? 'Cozy Tent'
        : st.player.scene === 'house' ? 'Cozy House'
          : st.player.scene === 'shop' ? 'Smush Mart'
            : st.player.scene === 'museum' ? 'Smush Museum'
              : this.engine.isPlayerSwimming() ? '🏊 Swimming'
                : this.engine.isZenRaking() ? `🪵 ${ZEN_PATTERN_LABELS[st.zenGarden.preset]}`
                  : this.engine.isPlayerInZenGarden(0.42) ? `🪷 ${ZEN_PATTERN_LABELS[st.zenGarden.preset]}`
                    : mods.creep ? '🦋 Sneaking'
                      : world.spec.name;
    this.clockEl.innerHTML = `<div class="acnh-clock" data-testid="clock-pill"><div class="acnh-clock-row"><span class="acnh-clock-time">${esc(time.formattedTime)}</span><span class="acnh-clock-icon">${clockIcon}</span></div><div class="acnh-clock-sub">${esc(subLabel)}</div></div>`;
  }

  private renderTopRight(_world: ActiveWorldView, ready: number) {
    const st = this.engine.state;
    const iconBadge = (action: PromptAction) => `<span class="corner-glyph">${this.g(action)}</span>`;
    const isPhoneActive = this.activeModal === 'phone' || isPhoneAppModal(this.activeModal);

    const displayedBells = this.rewardFly.getDisplayedBells(st.bells);
    this.lastDisplayedBells = displayedBells;
    this.topRight.innerHTML = `<div class="bells-badge" data-testid="bells-display">🔔 <span class="bells-value">${fmt(displayedBells)}</span></div><button class="hud-circle ${this.activeModal === 'inventory' ? 'active' : ''}" data-action="open-modal" data-modal="inventory" data-testid="btn-inventory" title="Pockets">🎒${iconBadge('bag')}</button><button class="hud-circle phone-circle ${isPhoneActive ? 'active' : ''}" data-action="open-modal" data-modal="phone" data-testid="btn-phone" title="PugPhone">📱${iconBadge('menus')}${ready ? `<span class="circle-dot">${ready}</span>` : ''}</button><div class="hud-quiet-pair">${btn('📸', 'take-snapshot', 'btn-snapshot', 'title="Tabletop Snapshot (F12)"', `hud-mini ${this.snapshotModalOpen ? 'active' : ''}`)}${btn(this.muted ? '🔇' : '🔊', 'toggle-mute', 'btn-mute', 'title="Mute / Unmute"', 'hud-mini')}${btn('⚙️', 'toggle-dev', 'btn-dev', 'title="Radio & Settings"', `hud-mini ${this.devOpen ? 'active' : ''}`)}</div>`;
  }

  private renderContextPrompt(
    ctxPrompt: { icon: string; label: string; action: 'interact' | 'use_tool' } | null,
    secPrompt: { icon: string; label: string } | null
  ) {
    const hasAny = Boolean(ctxPrompt || secPrompt);
    this.ctxPromptEl.classList.toggle('visible', hasAny);
    if (!hasAny) return;
    const primaryHtml = ctxPrompt
      ? `<button class="ctx-pill primary-ctx" data-action="primary-act-btn" data-testid="btn-interact">${this.g('confirm')}<span class="ctx-ico">${ctxPrompt.icon}</span><span class="ctx-lbl">${esc(ctxPrompt.label)}</span></button>`
      : '';
    const secondaryHtml = secPrompt
      ? `<button class="ctx-pill secondary-ctx" data-action="pickup-btn" data-testid="btn-pickup">${this.g('pickup')}<span class="ctx-ico">${secPrompt.icon}</span><span class="ctx-lbl">${esc(secPrompt.label)}</span></button>`
      : '';
    this.ctxPromptEl.innerHTML = `${primaryHtml}${secondaryHtml}`;
  }

  private renderBottom(dockHidden: boolean) {
    const st = this.engine.state;
    const isGp = this.inputScheme !== 'kb_mouse';
    const toolActions: PromptAction[] = ['tool_1', 'tool_2', 'tool_3', 'tool_4', 'tool_5'];
    this.bottom.classList.toggle('dock-hidden', dockHidden);

    const toolSlots = TOOLS.map((t, i) => {
      const badge = isGp ? '' : `<span class="dock-badge">${this.g(toolActions[i])}</span>`;
      const tier = st.toolStatus?.[t.id]?.tier ?? 'standard';
      const tierMark = tier === 'gold' ? '✨' : tier === 'flimsy' ? '🪵' : '';
      return `<button class="dock-slot ${st.player.equippedTool === t.id ? 'equipped' : ''}" data-action="equip-tool" data-testid="tool-${t.id}" data-tool="${t.id}" title="${esc(t.name)} (${TOOL_TIER_SPECS[tier].label} • ${st.toolStatus?.[t.id]?.durability ?? 0} uses)"><span class="dock-ico">${t.icon}${tierMark ? `<sup style="font-size:10px">${tierMark}</sup>` : ''}</span>${badge}</button>`;
    }).join('');

    const gpPrev = isGp ? `<span class="dock-cycle">${this.g('prev_tool')}</span>` : '';
    const gpNext = isGp ? `<span class="dock-cycle">${this.g('next_tool')}</span>` : '';

    this.bottom.innerHTML = `<div class="nintendo-dock" data-testid="bottom-dock">${gpPrev}<div class="dock-group">${toolSlots}</div>${gpNext}<div class="dock-spacer" aria-hidden="true"></div><div class="dock-group"><button class="dock-slot" data-action="open-tool-ring" data-testid="btn-tool-ring" title="Tool Ring"><span class="dock-ico">🎡</span><span class="dock-badge">${this.g('tool_ring')}</span></button><button class="dock-slot heart-slot" data-action="open-emotes" data-testid="btn-bark" title="Reactions"><span class="dock-ico">❤️</span><span class="dock-badge">${this.g('emotes')}</span></button><button class="dock-slot" data-action="zoom-btn" data-testid="btn-zoom" title="Camera"><span class="dock-ico">📷</span><span class="dock-badge">${this.g('camera_tilt')}</span></button></div></div>`;
  }

  private patchDevLiveFields(time: GameTimeInfo, m: MusicEngineSnapshot) {
    const labelEl = this.devEl.querySelector<HTMLElement>('[data-dev-music-label]');
    const nextLbl = `🎵 ${m.label}`;
    if (labelEl && labelEl.textContent !== nextLbl) labelEl.textContent = nextLbl;

    const playingEl = this.devEl.querySelector<HTMLElement>('[data-testid="music-now-playing"]');
    const nextPlaying = `${m.currentChord} • ${m.effectiveBpm} BPM • Key ${m.keyRoot}`;
    if (playingEl && playingEl.textContent !== nextPlaying) playingEl.textContent = nextPlaying;

    const clockEl = this.devEl.querySelector<HTMLElement>('[data-dev-clock]');
    if (clockEl && clockEl.textContent !== time.formattedTime) clockEl.textContent = time.formattedTime;
  }

  private renderDev(time: GameTimeInfo, m: MusicEngineSnapshot) {
    if (!this.devOpen) {
      this.devMounted = false;
      this.devEl.innerHTML = '';
      return;
    }
    const prevScroll = this.devEl.querySelector<HTMLElement>('.dev-panel')?.scrollTop ?? 0;
    const isRefresh = this.devMounted;
    this.devMounted = true;

    const sec = (lbl: string, c: string, lblAttr = '') =>
      `<div class="dev-section"><div class="dev-section-label"${lblAttr ? ` ${lblAttr}` : ''}>${lbl}</div>${c}</div>`;
    const opts = BREED_IDS.map((id) => `<option value="${id}" ${this.engine.state.player.breedId === id ? 'selected' : ''}>${esc(BREEDS[id].name)}</option>`).join('');
    const inputChoices: Array<[InputOverride, string]> = [
      ['auto', `Auto (${SCHEME_LABELS[this.inputScheme]})`],
      ['kb_mouse', 'Keyboard & Mouse'],
      ['xbox', 'Xbox'],
      ['playstation', 'PlayStation'],
      ['nintendo', 'Nintendo'],
      ['generic', 'Gamepad']
    ];
    const inOpts = inputChoices.map(([v, l]) => `<option value="${v}" ${this.inputOverride === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const wBtn = (ov: WeatherOverride, lbl: string) =>
      btn(lbl, 'dev-weather', `dev-weather-${ov}`, `data-v="${ov}"`, `small-btn ${this.weatherOverride === ov ? 'primary' : ''}`);
    const volBtn = (v: number, lbl: string) =>
      btn(lbl, 'dev-music-vol', `dev-vol-${Math.round(v * 100)}`, `data-v="${v}"`, `small-btn ${Math.abs(m.volume - v) < 0.08 && !m.muted ? 'primary' : ''}`);
    const lbBind = this.cb.onGetLbBinding();
    const lbBtn = (val: LbWorldBinding, lbl: string) =>
      btn(lbl, 'dev-lb-bind', `dev-lb-${val}`, `data-v="${val}"`, `small-btn ${lbBind === val ? 'primary' : ''}`);
    const gfxQuality = this.cb.onGetGraphicsQuality();
    const gfxBtn = (tier: GraphicsQualityTier, lbl: string) =>
      btn(lbl, 'dev-gfx', `dev-gfx-${tier}`, `data-v="${tier}"`, `small-btn ${gfxQuality === tier ? 'primary' : ''}`);
    const st = this.engine.state;
    const visOpts = `<option value="">Auto Schedule</option>` + VISITORS.map((v) => `<option value="${v.id}" ${st.visitors.forcedVisitorId === v.id ? 'selected' : ''}>${v.icon} ${esc(v.name)}</option>`).join('');
    const holOpts = `<option value="">Real Calendar</option>` + HOLIDAY_EVENTS.map((h) => `<option value="${h.id}" ${st.holidayOverride === h.id ? 'selected' : ''}>${h.icon} ${esc(h.name)}</option>`).join('');
    const recOpts = `<option value="">Live 24h Soundtrack</option>` + st.ownedRecords.map((id) => {
      const r = MUSIC_RECORDS_BY_ID[id];
      return r ? `<option value="${r.id}" ${st.activeRecordId === r.id ? 'selected' : ''}>${r.icon} ${esc(r.title)}</option>` : '';
    }).join('');
    this.devEl.innerHTML = `<div class="dev-panel${isRefresh ? ' no-enter-anim' : ''}" data-testid="dev-panel"><h3><span>⚙️ Radio & Dev</span>${btn('✕', 'toggle-dev')}</h3>
      ${sec(`🎵 ${esc(m.label)}`, `<div class="card-meta" data-testid="music-now-playing">${esc(m.currentChord)} • ${m.effectiveBpm} BPM • Key ${esc(m.keyRoot)}</div>` + row(wBtn('auto', 'Auto') + wBtn('clear', '☀️') + wBtn('rain', '🌧️') + wBtn('snow', '❄️')) + row(volBtn(0.35, 'Soft') + volBtn(0.72, 'Cozy') + volBtn(1.0, 'Full')) + (st.ownedRecords.length > 0 ? `<select class="dev-select" data-action="dev-record" data-testid="dev-record-select">${recOpts}</select>` : ''), 'data-dev-music-label')}
      ${sec(`${esc(time.formattedTime)} (${time.season})`, row(btn('+1h', 'dev-ff', 'dev-plus-1h', 'data-v="60"') + btn('+4h', 'dev-ff', 'dev-plus-4h', 'data-v="240"') + btn('+1d', 'dev-day', 'dev-next-day', 'data-v="1"')) + row(btn('🌅 5AM Reset', 'dev-daily-reset', 'dev-daily-reset', '', 'small-btn primary') + btn('📅 +1 Week', 'dev-week-reset', 'dev-week-reset')) + row(btn('5a', 'dev-hour', 'dev-dawn', 'data-v="5"') + btn('9a', 'dev-hour', '', 'data-v="9"') + btn('5p', 'dev-hour', 'dev-sunset', 'data-v="17"') + btn('10p', 'dev-hour', 'dev-night', 'data-v="22"') + btn('2a', 'dev-hour', 'dev-late', 'data-v="2"')), 'data-dev-clock')}
      ${sec('Bells & Miles', row(btn('+1,000🔔', 'dev-bells', 'dev-grant-1000', 'data-v="1000"', 'small-btn primary') + btn('+3,000🔔', 'dev-bells', 'dev-grant-3000', 'data-v="3000"', 'small-btn primary') + btn('+500 Miles', 'dev-miles', 'dev-grant-miles', 'data-v="500"')))}
      ${sec('World Debug', `<select class="dev-select" data-action="dev-visitor" data-testid="dev-visitor-select">${visOpts}</select><select class="dev-select" data-action="dev-holiday" data-testid="dev-holiday-select">${holOpts}</select>` + row(btn('🌹 Inspect Flower', 'dev-inspect-flower', 'dev-inspect-flower') + btn('🦋 Spawn Rare', 'dev-spawn-rare', 'dev-spawn-rare')))}
      ${sec('Breed', `<select class="dev-select" data-action="dev-breed" data-testid="dev-breed-select">${opts}</select>`)}
      ${sec('Graphics', row(gfxBtn('eco', 'Eco') + gfxBtn('balanced', 'Balanced') + gfxBtn('high', 'High')))}
      ${sec('Controls', `<select class="dev-select" data-action="dev-input" data-testid="dev-input-select">${inOpts}</select>` + row(lbBtn('photo_filter', 'L/LB: Filter') + lbBtn('tool_ring', 'L/LB: Tool Ring')))}
      ${sec('Save', row(btn('Export', 'save-export', 'dev-export-save') + btn('Import', 'save-import', 'dev-import-save') + btn('Reset', 'save-reset', 'dev-reset-save', '', 'small-btn danger')) + `<textarea class="save-textarea" id="dev-save-json" placeholder="JSON...">${esc(this.exportedJson)}</textarea>`)}</div>`;
    if (isRefresh && prevScroll > 0) {
      const panel = this.devEl.querySelector<HTMLElement>('.dev-panel');
      if (panel) panel.scrollTop = prevScroll;
    }
    this.applyModalFocus(!isRefresh);
  }

  private renderPugPhone(isRefresh: boolean): string {
    const st = this.engine.state;
    const readyMs = LIFETIME_MILESTONES.filter((ms) => {
      const prog = st.taskManager?.milestones?.[ms.id];
      const nextTier = prog ? ms.tiers[prog.claimedTier] : undefined;
      return Boolean(prog && nextTier && prog.count >= nextTier.target);
    }).length;
    const readyMiles = st.dailyTasks.filter((t) => !t.claimed && t.progress >= t.target).length + readyMs;
    const donatable = CRITTERS.filter((c) => !st.museumDonations.includes(c.id) && (st.inventory[c.id] ?? 0) > 0).length;
    const stampedCount = FRIEND_ISLANDS.filter((i) => st.completedIslands.includes(i.id)).length;
    const isGp = this.inputScheme !== 'kb_mouse';

    const appBtn = (
      id: string,
      icon: string,
      label: string,
      colorCls: string,
      action: string,
      extra = '',
      badge = ''
    ) => `<button class="pugphone-app ${colorCls}" data-action="${action}" data-testid="phone-app-${id}" ${extra}>
        <span class="app-squircle">${icon}${badge ? `<span class="app-badge">${badge}</span>` : ''}</span>
        <span class="app-label">${esc(label)}</span>
      </button>`;

    // Strictly PugPhone-exclusive personal apps — zero overlap with in-world Pier, Mart, Museum Desk, Loan Crate, Mirror, Workbench, Kiosk, Mailbox, Visitor, Storage, Dreams, or Pocket Bag!
    const apps = [
      appBtn('critterpedia', '🦋', 'Critterpedia', 'app-mint', 'phone-open-app', 'data-modal="critterpedia"', donatable ? `${donatable}` : ''),
      appBtn('tasks', '🏅', 'Pug Miles', 'app-butter', 'phone-open-app', 'data-modal="tasks"', readyMiles ? `${readyMiles}` : ''),
      appBtn('passport', '🗺️', 'Passport', 'app-sky', 'phone-open-app', 'data-modal="passport"', stampedCount ? `${stampedCount}/${FRIEND_ISLANDS.length}` : ''),
      appBtn('patterns', '🧵', 'Stitch Studio', 'app-blossom', 'phone-open-app', 'data-modal="patterns"'),
      appBtn('diy_book', '📖', 'DIY Book', 'app-peach', 'phone-open-app', 'data-modal="diy_book"', `${st.learnedRecipes.length}`),
      appBtn('sculptor', '🧱', 'Sculptor', 'app-sage', 'phone-open-app', 'data-modal="sculptor"', st.terraforming.activeTool !== 'none' ? 'ON' : ''),
      appBtn('radio', '📻', 'Island Radio', 'app-lavender', 'phone-open-radio')
    ].join('');

    return `<div class="modal-backdrop phone-backdrop" data-action="modal-backdrop" data-testid="modal-phone">
      <div class="pugphone-shell${isRefresh ? ' no-enter-anim' : ''}" role="dialog" aria-label="PugPhone">
        <div class="pugphone-ears" aria-hidden="true"><span class="pug-ear left"></span><span class="pug-ear right"></span></div>
        <div class="pugphone-bezel">
          <div class="pugphone-notch"><span class="notch-speaker"></span><span class="notch-cam"></span></div>
          <div class="pugphone-screen">
            <div class="pugphone-status">
              <span>🐾•••</span>
              <span class="phone-clock">${this.lastPeriodIcon} ${esc(this.lastTimeText)}</span>
              <span>🔔 ${fmt(st.bells)}</span>
            </div>
            <div class="pugphone-hero">
              <div class="phone-greeting">PugPhone</div>
              <div class="phone-sub">Tap an app to open</div>
            </div>
            <div class="pugphone-grid">${apps}</div>
            <div class="pugphone-footer">
              <span>${isGp ? `${this.g('confirm')} Open • ${this.g('cancel')} Put Away` : `Click an app • ${this.g('cancel')} Put Away`}</span>
              ${btn(isGp ? `${this.g('cancel')}` : '✕', 'close-modal', 'btn-close-modal', '', 'small-btn phone-close-btn')}
            </div>
          </div>
          <div class="pugphone-homebar" aria-hidden="true"></div>
        </div>
      </div>
    </div>`;
  }

  private renderModal() {
    if (this.activeModal === 'none') {
      this.lastRenderedModalType = 'none';
      this.modalEl.innerHTML = '';
      return;
    }
    const isRefresh = this.activeModal === this.lastRenderedModalType;
    const prevScroll = isRefresh ? (this.modalEl.querySelector<HTMLElement>('.modal-body')?.scrollTop ?? 0) : 0;
    const activeEl = document.activeElement as HTMLInputElement | null;
    const preservedInputId =
      isRefresh && activeEl && (activeEl.id === 'flight-code-input' || activeEl.id === 'stitch-share-input' || activeEl.id === 'dream-code-input')
        ? activeEl.id
        : null;
    const selStart = preservedInputId ? activeEl?.selectionStart ?? null : null;
    const selEnd = preservedInputId ? activeEl?.selectionEnd ?? null : null;
    this.lastRenderedModalType = this.activeModal;

    if (this.activeModal === 'phone') {
      this.modalEl.innerHTML = this.renderPugPhone(isRefresh);
      this.applyModalFocus(!isRefresh);
      return;
    }
    if (this.activeModal === 'save_exit') {
      this.modalEl.innerHTML = `<div class="modal-backdrop" data-action="modal-backdrop" data-testid="modal-save-exit">
        <div class="modal-card stationery-ledger${isRefresh ? ' no-enter-anim' : ''}" style="max-width:420px">
          <div class="modal-header">
            <div class="modal-title-group">
              <span class="modal-title-icon">💾</span>
              <div><h2>Save & Exit</h2><span class="stationery-tag">SMUSH ISLAND</span></div>
            </div>
            ${btn('✕', 'close-modal', 'btn-close-modal')}
          </div>
          <div class="modal-body" style="text-align:center">
            <p class="card-meta" style="margin:0;font-size:14px">Quick dog walk — BRB! Save your island memories and progress right now?</p>
            <div class="btn-row" style="justify-content:center">
              ${btn('💾 Save Now', 'save-now-close', 'btn-save-now', '', 'small-btn primary')}
              ${btn('Keep Playing', 'close-modal', 'btn-keep-playing')}
            </div>
          </div>
        </div>
      </div>`;
      this.applyModalFocus(!isRefresh);
      return;
    }

    const st = this.engine.state;
    const inv = this.engine.getOrderedInventoryEntries();
    const isGp = this.inputScheme !== 'kb_mouse';
    const appModal: SheetModal = this.activeModal;
    const isPhoneApp = isPhoneAppModal(appModal);

    const titles: Record<SheetModal, { icon: string; name: string; tag: string }> = {
      critterpedia: { icon: '🦋', name: 'Critterpedia', tag: `${st.museumDonations.length}/${CRITTERS.length} CRITTERS • ${st.collection.artDonations.length}/${ART_PIECES.length} ART` },
      tasks: { icon: '🏅', name: 'Pug Miles+', tag: `🐾 ${fmt(st.taskManager.miles)} MILES` },
      passport: { icon: '🗺️', name: 'Island Passport', tag: `${'★'.repeat(this.engine.getIslandRating().stars)}${'☆'.repeat(5 - this.engine.getIslandRating().stars)} ISLAND` },
      patterns: { icon: '🧵', name: 'Stitch Studio', tag: '32×32 WOOL PIXEL ART' },
      diy_book: { icon: '📖', name: 'DIY Recipe Book', tag: `${st.learnedRecipes.length}/${DIY_RECIPES.length} LEARNED` },
      sculptor: { icon: '🧱', name: 'Island Sculptor', tag: st.terraforming.activeTool === 'none' ? 'READY' : st.terraforming.activeTool.toUpperCase() },
      islands: { icon: '✈️', name: 'Smush Air Pier', tag: 'BOARDING PASS' },
      inventory: { icon: '🎒', name: 'Pocket Bag', tag: `${inv.length} ITEMS` },
      shop: { icon: '🏪', name: 'Smush Mart', tag: `🔔 ${fmt(st.bells)}` },
      museum: { icon: '🏛️', name: 'Museum Donation Desk', tag: `${st.museumDonations.length + st.collection.artDonations.length}/${CRITTERS.length + ART_PIECES.length} EXHIBITS` },
      loan: { icon: '🏡', name: getHomeExpansionTier(st.homeTier).name, tag: st.loan.paidAmount >= st.loan.totalAmount ? 'PAID IN FULL' : 'INTEREST-FREE LEDGER' },
      breeds: { icon: '🪞', name: 'Pug Mirror', tag: 'COAT ALBUM' },
      workbench: { icon: '🛠️', name: 'DIY Workbench', tag: `${st.learnedRecipes.length} RECIPES` },
      kiosk: { icon: '🐾', name: 'Pug Stop Kiosk', tag: `🐾 ${fmt(st.taskManager.miles)} MILES` },
      mailbox: { icon: '📬', name: 'Doghouse Mailbox', tag: `${st.mailbox.length} LETTERS` },
      visitor: { icon: this.engine.getActiveVisitor()?.icon ?? '🌟', name: this.engine.getActiveVisitor()?.name ?? 'Island Visitor', tag: (this.engine.getActiveVisitor()?.title ?? 'SPECIAL GUEST').toUpperCase() },
      storage: { icon: '📦', name: 'Home Storage & Arrange', tag: `${this.engine.getStorageStats().used}/${this.engine.getStorageStats().capacity} SLOTS` },
      dreams: { icon: '☁️', name: 'Nap Dreams', tag: this.engine.isDreaming() ? 'DREAMING NOW' : 'READ-ONLY SNAPSHOTS' }
    };

    let body = '';

    if (appModal === 'critterpedia') {
      const colSum = this.engine.getCollectionSummary();
      const pct = Math.round((colSum.totalDonated / Math.max(1, colSum.grandTotal)) * 100);
      const undonatedInBag = CRITTERS.filter((c) => !st.museumDonations.includes(c.id) && (st.inventory[c.id] ?? 0) > 0).length;
      const guideBanner = `<div class="craft-banner museum-banner">
        <div class="banner-info">
          <div class="banner-title">🦋 Field Guide • ${colSum.totalDiscovered} Discovered • ${colSum.totalDonated} / ${colSum.grandTotal} Donated</div>
          <div class="card-meta">${undonatedInBag > 0 ? `You have ${undonatedInBag} new discovery in your bag — visit Prof. Rufus at Smush Museum to donate!` : 'Catch critters, dig fossils & collect Fine Felt Art from Finn to fill every museum wing.'}</div>
        </div>
      </div>`;

      const grp = (h: string, cat: 'water' | 'land_air' | 'fossil') =>
        `<h4 class="section-heading">${h}</h4><div class="stationery-grid plaque-grid">${CRITTERS.filter((c) => c.category === cat).map((c) => {
          const don = st.museumDonations.includes(c.id);
          const disc = don || st.collection.discovered.includes(c.id);
          const hrs = c.activeHours.start === 0 && c.activeHours.end === 23 ? 'All Day' : `${c.activeHours.start}:00–${c.activeHours.end}:00`;
          const hasInBag = (st.inventory[c.id] ?? 0) > 0;
          const thumbUrl = this.cb.onRequestItemThumb(c.id);
          const fallbackIcon = cat === 'water' ? '🐟' : cat === 'land_air' ? '🦋' : '🦴';
          const statusNote = don ? '' : hasInBag ? `<div class="card-footer"><span class="status-pill here">🏛️ Bring to Museum</span></div>` : disc ? `<div class="card-footer"><span class="status-pill">✓ Discovered</span></div>` : '';
          return `<div class="craft-card plaque-card ${don ? 'done' : ''}" data-testid="critterpedia-entry-${c.id}">
            <span class="brass-pin tl" aria-hidden="true"></span>
            <span class="brass-pin tr" aria-hidden="true"></span>
            ${this.renderThumbHtml(`item:${c.id}`, thumbUrl, fallbackIcon, `🔔 ${fmt(c.sellPrice)}`)}
            <div class="plush-item-name">${esc(c.name)}</div>
            <div class="card-meta">${esc(c.habitats.join(' • '))} • ${hrs}</div>
            ${statusNote}
            ${don ? '<div class="ink-stamp emerald">DONATED</div>' : ''}
          </div>`;
        }).join('')}</div>`;

      const artSec = `<h4 class="section-heading">🖼️ Fine Felt Art Gallery (${st.collection.artDonations.length}/${ART_PIECES.length})</h4>
        <div class="stationery-grid plaque-grid">${ART_PIECES.map((a) => {
          const don = st.collection.artDonations.includes(a.id);
          return `<div class="craft-card plaque-card ${don ? 'done' : ''}" data-testid="critterpedia-art-${a.id}">
            <div style="height:44px;border-radius:14px;background:linear-gradient(135deg,${a.palette[0]},${a.palette[1]},${a.palette[2]});display:flex;align-items:center;justify-content:center;font-size:24px">${a.icon}</div>
            <div class="plush-item-name">${esc(a.name)}</div>
            <div class="card-meta">${esc(a.artistNote)}</div>
            ${don ? '<div class="ink-stamp emerald">HUNG IN WING</div>' : '<div class="card-meta">Genuine Clue: ' + esc(a.genuineClue) + '</div>'}
          </div>`;
        }).join('')}</div>`;

      body = guideBanner + bar(pct) + grp('🌊 Water Critters', 'water') + grp('🦋 Land & Air Critters', 'land_air') + grp('🦴 Island Fossils', 'fossil') + artSec;
    } else if (appModal === 'passport') {
      const stamps = FRIEND_ISLANDS.filter((i) => st.completedIslands.includes(i.id)).length;
      const remLoan = Math.max(0, st.loan.totalAmount - st.loan.paidAmount);
      const breedName = BREEDS[st.player.breedId]?.name ?? 'Pug';
      const worldName = this.engine.getWorldView().spec.name;
      const totalHearts = Object.values(st.friendships).reduce((a, b) => a + b, 0);
      const rating = this.engine.getIslandRating();
      const visitor = this.engine.getActiveVisitor();
      const holiday = this.engine.getActiveHolidayInfo();
      const holYearKey = holiday ? `${holiday.id}_${this.engine.getTimeInfo().year}` : '';
      const holClaimed = holiday ? (st.holidayClaimedIds.includes(holYearKey) || st.holidayClaimedIds.includes(holiday.id)) : false;

      const summary = `<div class="craft-banner passport-banner">
        <div class="banner-info">
          <div class="banner-title">🐾 ${esc(st.player.name)} • ${esc(breedName)} • <span class="star-rating-row" style="font-size:16px">${'★'.repeat(rating.stars)}${'☆'.repeat(5 - rating.stars)}</span></div>
          <div class="card-meta">📍 ${esc(worldName)} • 🏛️ ${st.museumDonations.length + st.collection.artDonations.length} Exhibits • 🏡 ${esc(getHomeExpansionTier(st.homeTier).name)}${remLoan > 0 ? ` (${fmt(remLoan)}🔔 left)` : ' ★'} • ♥ ${totalHearts}</div>
          <div class="card-meta">🌟 Today's Visitor: ${visitor ? `${visitor.icon} ${esc(visitor.name)} (${esc(visitor.title)})` : 'Quiet Island Day'} • 🏘️ Plots: ${st.recruitedVillagers.length}/${st.housingPlotsUnlocked} Neighbors</div>
        </div>
        <span class="status-pill here">✈️ Walk to Pier to Fly</span>
      </div>`;

      const holidayCard = holiday
        ? `<div class="craft-banner shop-banner" data-testid="holiday-banner">
            <div class="banner-info">
              <div class="banner-title">${holiday.icon} ${esc(holiday.name)}</div>
              <div class="card-meta">${esc(holiday.questPrompt)}</div>
            </div>
            ${holClaimed ? '<span class="status-pill here">✓ Gift Claimed</span>' : btn(`🎁 Claim Gift (+${holiday.rewardBells}🔔)`, 'claim-holiday', 'btn-claim-holiday', '', 'small-btn primary')}
          </div>`
        : '';

      const stampCards = `<h4 class="section-heading">Friend Island Stamps & Flight Codes (${stamps}/${FRIEND_ISLANDS.length})</h4>
        <div class="stationery-grid boarding-grid">${FRIEND_ISLANDS.map((isl) => {
          const pal = BIOME_PALETTES[isl.biome];
          const done = st.completedIslands.includes(isl.id);
          const visited = st.visitedIslands.includes(isl.id);
          const ci = CHAL_ICONS[isl.challengeKind];
          return `<div class="craft-card ticket-card ${done ? 'done' : ''}" data-testid="passport-island-${isl.id}">
            <div class="ticket-banner" style="background:${pal.accentSwatch}">
              <span class="ticket-icon">${isl.icon}</span>
              <span class="ticket-code">${esc(isl.code)}</span>
            </div>
            <div class="ticket-body">
              <div class="card-title"><span>${esc(isl.name)}</span></div>
              <div class="card-meta">🐾 ${esc(isl.host.name)} • ${ci} ${isl.challengeTarget} • 🔔 ${fmt(isl.rewardBells)}</div>
              <div class="ticket-perf-line" aria-hidden="true"></div>
              <div class="card-footer"><span class="status-pill">${done ? '★ Completed' : visited ? '🧭 Explored' : '✈️ Code: ' + esc(isl.code)}</span></div>
            </div>
            ${done ? '<div class="ink-stamp emerald">STAMPED ★</div>' : ''}
          </div>`;
        }).join('')}</div>`;
      body = summary + holidayCard + stampCards;
    } else if (appModal === 'patterns') {
      const pats = st.patterns.patterns;
      const curPat = pats.find((x) => x.id === this.stitchPatternId) ?? pats[0];
      if (curPat && curPat.id !== this.stitchPatternId) this.stitchPatternId = curPat.id;
      const swatches = PATTERN_PALETTE.map((col, idx) =>
        `<button class="stitch-swatch ${idx === 0 ? 'transparent-swatch' : ''} ${this.stitchColorIdx === idx ? 'active' : ''}" data-action="stitch-color" data-idx="${idx}" data-testid="stitch-color-${idx}" style="${idx > 0 ? `background:${col}` : ''}" title="${idx === 0 ? 'Transparent' : col}"></button>`
      ).join('');
      const patList = pats.map((pt) =>
        btn(esc(pt.name), 'stitch-select', `stitch-pat-${pt.id}`, `data-v="${pt.id}"`, `small-btn ${pt.id === curPat?.id ? 'primary' : ''}`)
      ).join('');
      const isOnSweater = st.patterns.sweaterPatternId === curPat?.id;
      const isOnEasel = st.patterns.easelPatternId === curPat?.id;
      body = `<div class="stitch-studio-layout" data-testid="stitch-studio">
        <div class="stitch-canvas-wrap">
          <canvas id="stitch-canvas" class="stitch-canvas" data-testid="stitch-canvas" width="${PATTERN_SIZE}" height="${PATTERN_SIZE}"></canvas>
          <div class="stitch-palette">${swatches}</div>
          <div class="btn-row" style="justify-content:center">
            ${btn('🖌️ Paint', 'stitch-tool', 'btn-stitch-paint', 'data-v="paint"', `small-btn ${this.stitchTool === 'paint' ? 'primary' : ''}`)}
            ${btn('🪣 Fill', 'stitch-tool', 'btn-stitch-fill', 'data-v="fill"', `small-btn ${this.stitchTool === 'fill' ? 'primary' : ''}`)}
            ${btn('↩️ Undo', 'stitch-undo', 'btn-stitch-undo', this.stitchUndo.length ? '' : 'disabled')}
            ${btn('↪️ Redo', 'stitch-redo', 'btn-stitch-redo', this.stitchRedo.length ? '' : 'disabled')}
            ${btn('🪞 Mirror', 'stitch-mirror', 'btn-stitch-mirror')}
          </div>
          <div class="btn-row" style="justify-content:center" data-testid="stitch-pad">
            ${btn('←', 'stitch-cursor', 'btn-stitch-left', 'data-dx="-1" data-dz="0"')}
            ${btn('↑', 'stitch-cursor', 'btn-stitch-up', 'data-dx="0" data-dz="-1"')}
            ${btn('↓', 'stitch-cursor', 'btn-stitch-down', 'data-dx="0" data-dz="1"')}
            ${btn('→', 'stitch-cursor', 'btn-stitch-right', 'data-dx="1" data-dz="0"')}
            ${btn(`✨ Pixel (${this.stitchCursorX},${this.stitchCursorY})`, 'stitch-stamp', 'btn-stitch-stamp', '', 'small-btn primary')}
          </div>
        </div>
        <div class="stitch-controls">
          <div class="craft-card">
            <div class="plush-item-name">Patterns (${pats.length})</div>
            <div class="btn-row" style="margin-top:8px">${patList}${btn('＋ New', 'stitch-new', 'btn-stitch-new')}</div>
          </div>
          <div class="craft-card">
            <div class="plush-item-name">Apply "${esc(curPat?.name ?? '')}"</div>
            <div class="btn-row" style="margin-top:8px">
              ${btn(isOnSweater ? '🎄 Classic Holiday Sweater' : '🧶 Wear on Pip’s Sweater', 'stitch-apply-sweater', 'btn-stitch-sweater', '', 'small-btn primary')}
              ${btn(isOnEasel ? '🎨 Displayed on Easel ✓' : '🎨 Display on Easel', 'stitch-apply-easel', 'btn-stitch-easel')}
              ${btn('🧱 Use as Ground Path', 'stitch-apply-path', 'btn-stitch-path')}
            </div>
          </div>
          <div class="craft-card">
            <div class="plush-item-name">Share Code (SMUSH-PAT) • Hand-crafted by poking wool!</div>
            <input id="stitch-share-input" class="share-code-input" data-testid="stitch-share-input" placeholder="SMUSH-PAT-..." value="${esc(this.stitchShareDraft)}" />
            <div class="btn-row" style="margin-top:8px">
              ${btn('📤 Export Code', 'stitch-export', 'btn-stitch-export')}
              ${this.stitchShareDraft.startsWith('SMUSH-PAT-') ? btn('📋 Copy Discord', 'copy-stitch-code', 'btn-copy-stitch') : ''}
              ${btn('📥 Import Code', 'stitch-import', 'btn-stitch-import', '', 'small-btn primary')}
            </div>
          </div>
        </div>
      </div>`;
    } else if (appModal === 'diy_book') {
      const learnedSet = new Set(st.learnedRecipes);
      body = `<div class="craft-banner museum-banner">
        <div class="banner-info">
          <div class="banner-title">📖 DIY Recipe Reference • ${st.learnedRecipes.length}/${DIY_RECIPES.length} Learned</div>
          <div class="card-meta">Walk up to any DIY Workbench (by the plaza or inside your house) to craft learned recipes!</div>
        </div>
      </div>
      <div class="stationery-grid plush-grid">${DIY_RECIPES.map((rec) => {
        const learned = learnedSet.has(rec.id);
        const ingTxt = rec.ingredients.map((i) => `${getItemDef(i.itemId)?.icon ?? '•'} ${i.qty}× ${getItemDef(i.itemId)?.name ?? i.itemId}`).join(' • ');
        return `<div class="craft-card plush-item-card ${learned ? 'done' : ''}" data-testid="diy-book-${rec.id}">
          <div style="font-size:32px;text-align:center">${rec.icon}</div>
          <div class="plush-item-name">${esc(rec.name)}</div>
          <div class="card-meta">${esc(ingTxt)}</div>
          <div class="card-meta">Source: ${esc(rec.sourceHint)}</div>
          ${learned ? '<div class="ink-stamp emerald">LEARNED</div>' : '<div class="card-footer"><span class="status-pill">🔒 Undiscovered</span></div>'}
        </div>`;
      }).join('')}</div>`;
    } else if (appModal === 'sculptor') {
      const tf = st.terraforming;
      const toolCards: Array<{ id: TerraformToolMode; icon: string; name: string; desc: string }> = [
        { id: 'cliff_up', icon: '⛰️', name: 'Raise Cliff', desc: 'Raise tile up to elevation tier 3' },
        { id: 'cliff_down', icon: '🪨', name: 'Lower Cliff', desc: 'Step cliff tile gently down' },
        { id: 'water_carve', icon: '💧', name: 'Carve Water', desc: 'Carve cozy river/pond channels' },
        { id: 'water_fill', icon: '🌿', name: 'Fill Water', desc: 'Fill carved water back to grass' },
        { id: 'path_paint', icon: '🧱', name: 'Paint Path', desc: 'Lay autotiled rounded paths' },
        { id: 'path_erase', icon: '🧹', name: 'Erase Path', desc: 'Clear path overlay to natural grass' }
      ];
      const pathChoices: Array<{ id: Exclude<PathOverlayType, 'none'>; label: string }> = [
        { id: 'stone', label: '🪨 Stone' },
        { id: 'brick', label: '🧱 Brick' },
        { id: 'wood', label: '🪵 Wood' },
        { id: 'dirt', label: '🌱 Dirt' }
      ];
      body = `<div class="craft-banner passport-banner">
        <div class="banner-info">
          <div class="banner-title">🧱 Island Sculptor Permit • ${tf.activeTool === 'none' ? 'Stowed' : tf.activeTool.replace('_', ' ')}</div>
          <div class="card-meta">Pick a sculpting tool below, close your phone, and press Action outdoors on Home Island to sculpt the tile ahead! (Zero-trap safety guaranteed!)</div>
        </div>
        ${tf.activeTool !== 'none' ? btn('Put Away Tool', 'tf-tool', 'btn-tf-none', 'data-v="none"') : ''}
      </div>
      <div class="stationery-grid plush-grid">${toolCards.map((tc) =>
        `<div class="craft-card plush-item-card ${tf.activeTool === tc.id ? 'done' : ''}" data-testid="tf-card-${tc.id}">
          <div style="font-size:32px;text-align:center">${tc.icon}</div>
          <div class="plush-item-name">${esc(tc.name)}</div>
          <div class="card-meta">${esc(tc.desc)}</div>
          <div class="card-footer">${btn(tf.activeTool === tc.id ? '✓ Equipped' : 'Equip', 'tf-tool', `btn-tf-${tc.id}`, `data-v="${tc.id}"`, `small-btn ${tf.activeTool === tc.id ? 'primary' : ''}`)}</div>
        </div>`
      ).join('')}</div>
      <h4 class="section-heading">Path Brush Material</h4>
      <div class="btn-row">${pathChoices.map((pc) =>
        btn(pc.label, 'tf-path', `btn-tf-path-${pc.id}`, `data-v="${pc.id}"`, `small-btn ${tf.selectedPath === pc.id ? 'primary' : ''}`)
      ).join('')}${st.patterns.patterns.map((pt) =>
        btn(`🧵 ${esc(pt.name)}`, 'tf-path', `btn-tf-custom-${pt.id}`, `data-v="custom" data-pat="${pt.id}"`, `small-btn ${tf.selectedPath === 'custom' && tf.selectedCustomPatternId === pt.id ? 'primary' : ''}`)
      ).join('')}</div>`;
    } else if (appModal === 'workbench') {
      const learnedSet = new Set(st.learnedRecipes);
      const learned = DIY_RECIPES.filter((r) => learnedSet.has(r.id));
      body = `<div class="craft-banner shop-banner">
        <div class="banner-info">
          <div class="banner-title">🛠️ Cozy DIY Workbench</div>
          <div class="card-meta">Craft Standard & Gold tools, wall wreaths, ceiling lamps, and furniture from gathered wood, clay, pebbles & nuggets!</div>
        </div>
      </div>
      <div class="stationery-grid plush-grid">${learned.map((rec) => {
        const canCraft = canCraftRecipe(st, rec.id).ok;
        const ingRows = rec.ingredients.map((i) => {
          const have = st.inventory[i.itemId] ?? 0;
          const d = getItemDef(i.itemId);
          return `<span style="color:${have >= i.qty ? '#2c7a4b' : '#b84a39'}">${d?.icon ?? '•'} ${have}/${i.qty} ${esc(d?.name ?? i.itemId)}</span>`;
        }).join(' • ');
        return `<div class="craft-card plush-item-card ${canCraft ? 'done' : ''}" data-testid="workbench-recipe-${rec.id}">
          <div style="font-size:32px;text-align:center">${rec.icon}</div>
          <div class="plush-item-name">${esc(rec.name)}</div>
          <div class="card-meta">${ingRows}</div>
          <div class="card-footer">${btn(canCraft ? '🛠️ Craft!' : 'Need Materials', 'craft-recipe', `btn-craft-${rec.id}`, `data-v="${rec.id}" ${canCraft ? '' : 'disabled'}`, 'small-btn primary')}</div>
        </div>`;
      }).join('')}</div>`;
    } else if (appModal === 'kiosk') {
      const rating = this.engine.getIslandRating();
      const plotsUnlocked = st.housingPlotsUnlocked ?? 2;
      const canPrepPlot = plotsUnlocked < HOME_HOUSING_PLOTS.length;
      body = `<div class="craft-banner passport-banner">
        <div class="banner-info">
          <div class="banner-title">🐾 Pug Stop • ${fmt(st.taskManager.miles)} Pug Miles</div>
          <div class="star-rating-row" data-testid="island-rating-stars">${'★'.repeat(rating.stars)}${'☆'.repeat(5 - rating.stars)} (${rating.stars}★ • ${rating.totalPoints} pts)</div>
          <div class="card-meta">Decor ${rating.furniturePoints} • Flora ${rating.floraPoints} • Paths/Bridges ${rating.infrastructurePoints} • Neighbors ${rating.residentPoints}</div>
          <div class="card-meta">${esc(rating.nextMilestoneHint)}</div>
          <div class="card-meta">${rating.concertUnlocked ? '🎸 3★ Milestone Reached! K.K. Snort performs every Saturday evening at the Plaza!' : 'Reach 3★ to unlock weekly Saturday K.K. Snort concerts & Felt Vinyl Records!'}</div>
        </div>
        ${canPrepPlot ? btn('🏡 Prep Plot #3 (1,000🔔)', 'unlock-plot', 'btn-unlock-plot', st.bells >= 1000 ? '' : 'disabled', 'small-btn primary') : `<span class="status-pill here">🏘️ ${st.recruitedVillagers.length}/${plotsUnlocked} Plots</span>`}
      </div>
      <h4 class="section-heading">Redeem Pug Miles</h4>
      <div class="stationery-grid plush-grid">${PUG_STOP_REWARDS.map((rw) => {
        const afford = st.taskManager.miles >= rw.costMiles;
        return `<div class="craft-card plush-item-card" data-testid="kiosk-reward-${rw.id}">
          <div style="font-size:32px;text-align:center">${rw.icon}</div>
          <div class="plush-item-name">${esc(rw.name)}</div>
          <div class="card-meta">${esc(rw.description)}</div>
          <div class="card-footer">${btn(`🐾 ${fmt(rw.costMiles)} Miles`, 'redeem-pug-stop', `btn-redeem-${rw.id}`, `data-v="${rw.id}" ${afford ? '' : 'disabled'}`, 'small-btn primary')}</div>
        </div>`;
      }).join('')}</div>`;
    } else if (appModal === 'mailbox') {
      const evalRes = this.engine.evaluateMyInterior();
      const evalBanner = `<div class="craft-banner museum-banner" data-testid="cka-live-score">
        <div class="banner-info">
          <div class="banner-title">🏆 Cozy Kennel Academy Live Score: Rank ${evalRes.rank} (${fmt(evalRes.totalScore)} pts)</div>
          <div class="card-meta">Items: ${evalRes.itemCount} • Set Cohesion +${evalRes.setCohesionBonus} • Color Harmony +${evalRes.colorHarmonyBonus} • Wall/Ceiling Balance +${evalRes.slotBalanceBonus} • Warm Lighting +${evalRes.lightingBonus}</div>
          <div class="card-meta">${esc(evalRes.tip)}</div>
        </div>
      </div>`;
      const letters = st.mailbox.length === 0
        ? `<div class="empty-craft-note">📬 No mail yet! Weekly Cozy Kennel Academy evaluations arrive every Sunday morning at 5:00 AM!</div>`
        : `<div class="stationery-grid miles-grid">${st.mailbox.map((m) =>
            `<div class="craft-card miles-card ${m.claimed ? 'done' : 'ready'}" data-testid="mail-letter-${m.id}">
              <div class="miles-head"><span class="miles-title">${esc(m.subject)}</span>${m.rank ? `<span class="miles-reward">Rank ${m.rank}</span>` : ''}</div>
              <div class="card-meta">From: ${esc(m.sender)} • ${esc(m.weekKey)}</div>
              <p class="card-meta" style="margin:6px 0">${esc(m.body)}</p>
              <div class="miles-foot">
                <span class="miles-count">${m.rewardBells > 0 ? `+${fmt(m.rewardBells)}🔔` : ''}${m.rewardItemId ? ` • 🎁 ${esc(getItemDef(m.rewardItemId)?.name ?? m.rewardItemId)}` : ''}</span>
                ${m.claimed ? '<span class="status-pill">✓ Claimed</span>' : btn('🎁 Claim Gift', 'claim-mail', `btn-claim-mail-${m.id}`, `data-v="${m.id}"`, 'small-btn primary')}
              </div>
            </div>`
          ).join('')}</div>`;
      body = evalBanner + letters;
    } else if (appModal === 'visitor') {
      const vis = this.engine.getActiveVisitor();
      if (!vis) {
        body = `<div class="empty-craft-note">🌟 No special visitor is at the plaza right now — check back tomorrow after 5:00 AM!</div>`;
      } else if (vis.loopKind === 'art_dealer') {
        body = `<div class="craft-banner shop-banner"><div class="banner-info"><div class="banner-title">🎨 Finn’s Cove Art Stall</div><div class="card-meta">Inspect each clue closely! Genuine masterpieces hang in Prof. Rufus’s 4th Museum Wing; fakes are cheeky parodies!</div></div></div>
          <div class="stationery-grid plush-grid">${st.visitors.artOffers.map((off, idx) => {
            const art = ART_PIECES_BY_ID[off.artId];
            if (!art) return '';
            const clue = off.isGenuine ? art.genuineClue : art.fakeClue;
            return `<div class="craft-card plush-item-card ${off.bought ? 'done' : ''}" data-testid="art-offer-${idx}">
              <div style="height:48px;border-radius:14px;background:linear-gradient(135deg,${art.palette[0]},${art.palette[1]},${art.palette[2]});display:flex;align-items:center;justify-content:center;font-size:26px">${art.icon}</div>
              <div class="plush-item-name">${esc(art.name)}</div>
              <div class="card-meta">🔍 Close Look: ${esc(clue)}</div>
              <div class="card-footer">${off.bought ? '<span class="status-pill">Sold</span>' : btn(`Buy • ${fmt(art.buyPrice)}🔔`, 'buy-art', `btn-buy-art-${idx}`, `data-idx="${idx}" ${st.bells >= art.buyPrice ? '' : 'disabled'}`, 'small-btn primary')}</div>
            </div>`;
          }).join('')}</div>`;
      } else if (vis.loopKind === 'sunday_biscuits') {
        const mkt = this.engine.getBiscuitMarketInfo();
        body = `<div class="craft-banner shop-banner">
          <div class="banner-info">
            <div class="banner-title">🥐 Truffle’s Sunday Crisp Biscuits • ${mkt.sundayBuyPrice}🔔 / bunch</div>
            <div class="card-meta">Held in bag: ${mkt.heldCount} bunches • Sell to Barnaby Mon–Sat (AM & PM prices) before next Sunday 5:00 AM!</div>
          </div>
        </div>
        <div class="btn-row" style="justify-content:center;margin-top:12px">
          ${btn(`Buy ×1 (${fmt(mkt.sundayBuyPrice)}🔔)`, 'buy-biscuits', 'btn-buy-biscuits-1', `data-q="1" ${st.bells >= mkt.sundayBuyPrice ? '' : 'disabled'}`, 'small-btn primary')}
          ${btn(`Buy ×5 (${fmt(mkt.sundayBuyPrice * 5)}🔔)`, 'buy-biscuits', 'btn-buy-biscuits-5', `data-q="5" ${st.bells >= mkt.sundayBuyPrice * 5 ? '' : 'disabled'}`, 'small-btn primary')}
          ${btn(`Buy ×10 (${fmt(mkt.sundayBuyPrice * 10)}🔔)`, 'buy-biscuits', 'btn-buy-biscuits-10', `data-q="10" ${st.bells >= mkt.sundayBuyPrice * 10 ? '' : 'disabled'}`, 'small-btn primary')}
        </div>`;
      } else if (vis.loopKind === 'critter_sculptor') {
        const eligible = CRITTERS.filter((c) => c.category !== 'fossil' && (st.inventory[c.id] ?? 0) > 0);
        body = `<div class="craft-banner shop-banner"><div class="banner-info"><div class="banner-title">🧶 Pippa’s Critter Plush Commission</div><div class="card-meta">Trade 3 of any fish or bug for a handmade Pug Plushie + 1.5× Bells payout!</div></div></div>`
          + (eligible.length === 0
            ? `<div class="empty-craft-note">Catch 3 of any fish or bug and bring them to Pippa!</div>`
            : `<div class="stationery-grid plush-grid">${eligible.map((c) => {
                const qty = st.inventory[c.id] ?? 0;
                return `<div class="craft-card plush-item-card">
                  <div class="plush-item-name">${esc(c.name)} (${qty}/3)</div>
                  <div class="card-meta">1.5× Payout: +${fmt(Math.round(c.sellPrice * 4.5))}🔔 + Plushie</div>
                  <div class="card-footer">${btn('🧶 Commission (3×)', 'commission-plush', `btn-comm-${c.id}`, `data-v="${c.id}" ${qty >= 3 ? '' : 'disabled'}`, 'small-btn primary')}</div>
                </div>`;
              }).join('')}</div>`);
      } else if (vis.loopKind === 'stargazer') {
        body = `<div class="craft-banner passport-banner">
          <div class="banner-info">
            <div class="banner-title">🌠 Luna’s Starlight Wishing Circle</div>
            <div class="card-meta">Receive a shiny Starlight Nugget and rare celestial DIY inspiration!</div>
          </div>
          ${st.visitors.stargazerGiftedToday ? '<span class="status-pill here">✓ Gifted Today</span>' : btn('🌠 Claim Starlight Gift', 'claim-stargazer', 'btn-claim-stargazer', '', 'small-btn primary')}
        </div>`;
      } else if (vis.loopKind === 'washed_up_sailor') {
        const gears = st.inventory.communicator_gear ?? 0;
        body = `<div class="craft-banner boarding-banner">
          <div class="banner-info">
            <div class="banner-title">⚓ Capt. Barnacle’s Lost Communicator</div>
            <div class="card-meta">Dig 3 Brass Communicator Gears from the beach sand! Found: ${gears}/3</div>
          </div>
          ${st.visitors.sailorQuestRewarded
            ? '<span class="status-pill here">✓ Rescued Today!</span>'
            : !st.visitors.sailorQuestAccepted
              ? btn('⚓ Accept Beach Search', 'accept-sailor', 'btn-accept-sailor', '', 'small-btn primary')
              : btn(`⚓ Deliver Gears (${gears}/3)`, 'deliver-sailor', 'btn-deliver-sailor', gears >= 3 ? '' : 'disabled', 'small-btn primary')}
        </div>`;
      } else {
        body = `<div class="craft-banner passport-banner">
          <div class="banner-info">
            <div class="banner-title">🎸 K.K. Snort Live Saturday Concert!</div>
            <div class="card-meta">Groovy acoustic bossa right in Smush Plaza! Collect this week’s Felt Vinyl Record to spin on any Stereo Radio.</div>
          </div>
          ${btn('🎵 Enjoy Show & Collect Record', 'claim-concert', 'btn-claim-concert', '', 'small-btn primary')}
        </div>
        <h4 class="section-heading">Your Felt Vinyl Collection (${st.ownedRecords.length}/${MUSIC_RECORDS.length})</h4>
        <div class="stationery-grid plush-grid">${MUSIC_RECORDS.map((r) => {
          const owned = st.ownedRecords.includes(r.id);
          const spinning = st.activeRecordId === r.id;
          return `<div class="craft-card plush-item-card ${spinning ? 'done' : ''}">
            <div style="font-size:28px;text-align:center">${r.icon}</div>
            <div class="plush-item-name">${esc(r.title)}</div>
            <div class="card-meta">${esc(r.vibe)}</div>
            <div class="card-footer">${owned ? btn(spinning ? '⏹️ Stop' : '▶️ Spin', 'spin-record', `btn-rec-${r.id}`, `data-v="${spinning ? '' : r.id}"`, 'small-btn primary') : '<span class="status-pill">🔒 Attend Concerts</span>'}</div>
          </div>`;
        }).join('')}</div>`;
      }
    } else if (appModal === 'storage') {
      const stats = this.engine.getStorageStats();
      const pct = Math.min(100, Math.round((stats.used / Math.max(1, stats.capacity)) * 100));
      const roomFurn = st.placedFurniture.filter((f) => f.scene === st.player.scene);
      const storedEntries = Object.entries(st.homeStorage).filter(([, q]) => q > 0);
      body = `<div class="craft-banner passport-banner">
        <div class="banner-info">
          <div class="banner-title">📦 Home Storage Closet • ${stats.used} / ${stats.capacity} Slots</div>
          <div class="card-meta">Move, rotate, or stow furniture inside your room, or store extra materials safely!</div>
        </div>
        ${btn(this.engine.isIndoorArrangeMode() ? '✓ Arrange Mode ON' : '🛋️ Toggle Arrange Mode', 'toggle-arrange', 'btn-toggle-arrange', '', 'small-btn primary')}
      </div>${bar(pct)}
      <h4 class="section-heading">Placed in This Room (${roomFurn.length})</h4>
      ${roomFurn.length === 0
        ? '<div class="card-meta">No placed furniture in this room yet — open Pockets to place floor, wall, or ceiling decor!</div>'
        : `<div class="stationery-grid plush-grid">${roomFurn.map((f) => {
            const def = FURNITURE_BY_ID[f.furnitureId];
            return `<div class="craft-card plush-item-card" data-testid="arrange-item-${f.uid}">
              <div class="plush-item-name">${esc(def?.name ?? f.furnitureId)}</div>
              <div class="card-meta">Tile (${f.x}, ${f.z}) • ${f.rotation}° • ${def?.slot ?? 'floor'}</div>
              <div class="btn-row" style="justify-content:center">
                ${btn('←', 'arrange-move', '', `data-uid="${f.uid}" data-dx="-1" data-dz="0"`)}
                ${btn('→', 'arrange-move', '', `data-uid="${f.uid}" data-dx="1" data-dz="0"`)}
                ${btn('↑', 'arrange-move', '', `data-uid="${f.uid}" data-dx="0" data-dz="-1"`)}
                ${btn('↓', 'arrange-move', '', `data-uid="${f.uid}" data-dx="0" data-dz="1"`)}
              </div>
              <div class="card-footer">
                ${btn('↻ 90°', 'arrange-rotate', `btn-rot-${f.uid}`, `data-uid="${f.uid}"`)}
                ${btn('📦 Stow', 'arrange-stow', `btn-stow-${f.uid}`, `data-uid="${f.uid}"`, 'small-btn primary')}
              </div>
            </div>`;
          }).join('')}</div>`}
      <h4 class="section-heading">Stored Items (${storedEntries.length})</h4>
      ${storedEntries.length === 0
        ? '<div class="card-meta">Storage closet is empty.</div>'
        : `<div class="stationery-grid plush-grid">${storedEntries.map(([id, q]) => {
            const d = getItemDef(id);
            return `<div class="craft-card plush-item-card" data-testid="storage-item-${id}">
              <div class="plush-item-name">${d?.icon ?? '📦'} ${esc(d?.name ?? id)} ×${q}</div>
              <div class="card-footer">${btn('Withdraw 1', 'withdraw-storage', `btn-withdraw-${id}`, `data-v="${id}"`, 'small-btn primary')}</div>
            </div>`;
          }).join('')}</div>`}
      ${inv.length > 0 ? `<h4 class="section-heading">Deposit From Pockets</h4><div class="stationery-grid plush-grid">${inv.map(([id, q]) => {
        const d = getItemDef(id);
        return `<div class="craft-card plush-item-card">
          <div class="plush-item-name">${d?.icon ?? '🎒'} ${esc(d?.name ?? id)} ×${q}</div>
          <div class="card-footer">${btn('Store 1', 'deposit-storage', `btn-store-${id}`, `data-v="${id}"`)}</div>
        </div>`;
      }).join('')}</div>` : ''}`;
    } else if (appModal === 'dreams') {
      const dreaming = this.engine.isDreaming();
      const activeDream = this.engine.getActiveDream();
      const presetCards = `<h4 class="section-heading">❄️ North Pole Dream Codes</h4>
        <div class="stationery-grid miles-grid" style="margin-bottom:14px">${NORTH_POLE_DREAMS.map((np) =>
          `<div class="craft-card miles-card" data-testid="preset-dream-${np.id}">
            <div class="miles-head"><span class="miles-title">${esc(np.title)}</span><span class="status-pill">${esc(np.dreamCode)}</span></div>
            <div class="card-meta">${esc(np.badge)} • ${esc(np.subtitle)}</div>
            <div class="btn-row" style="margin-top:8px">
              ${btn('☁️ Visit Dream', 'visit-preset-dream', `btn-visit-dream-${np.id}`, `data-v="${np.id}"`, 'small-btn primary')}
              ${btn('📋 Copy Discord', 'copy-preset-dream', `btn-copy-dream-${np.id}`, `data-v="${np.id}"`)}
            </div>
          </div>`
        ).join('')}</div>`;
      body = dreaming && activeDream
        ? `<div class="craft-banner boarding-banner">
            <div class="banner-info">
              <div class="banner-title">☁️ Dreaming of ${esc(activeDream.islandTitle)} (${esc(activeDream.dreamCode)})</div>
              <div class="card-meta">Read-only island snapshot — explore freely without altering your save!</div>
            </div>
            ${btn('☀️ Wake Up Safely', 'exit-dream', 'btn-exit-dream', '', 'small-btn primary')}
          </div>`
        : presetCards + `<div class="craft-card" style="margin-bottom:14px">
            <div class="plush-item-name">☁️ Share Your Island as a Nap Dream</div>
            <div class="card-meta">Capture a read-only snapshot of your sculpted terrain, paths, furniture & hybrid flowers so friends can explore safely!</div>
            <div class="btn-row" style="margin-top:10px">
              ${btn('✨ Generate Dream Snapshot', 'export-dream', 'btn-export-dream', '', 'small-btn primary')}
              ${this.dreamExportCode ? btn('📋 Copy Discord', 'copy-exported-dream', 'btn-copy-exported-dream') : ''}
            </div>
            ${this.dreamExportCode ? `<div class="card-meta" style="margin-top:8px"><strong>Dream Address: ${esc(this.dreamExportCode)}</strong></div><textarea class="save-textarea" readonly data-testid="dream-export-box">${esc(this.dreamExportString)}</textarea>` : ''}
          </div>
          <div class="craft-card">
            <div class="plush-item-name">💤 Drift Into a Friend’s Nap Dream</div>
            <div class="card-meta">Paste any SMUSH-DREAM-... snapshot string below to visit safely in read-only mode.</div>
            <input id="dream-code-input" class="share-code-input" data-testid="dream-code-input" placeholder="SMUSH-DREAM-..." value="${esc(this.dreamImportDraft)}" style="margin-top:8px" />
            <div class="btn-row" style="margin-top:10px">${btn('☁️ Drift Into Dream', 'enter-dream', 'btn-enter-dream', '', 'small-btn primary')}</div>
          </div>`;
    } else if (appModal === 'islands') {
      const stamps = FRIEND_ISLANDS.filter((i) => st.completedIslands.includes(i.id)).length;
      const boardingHero = `<div class="boarding-pass-stub">
        <div class="boarding-route">
          <div class="route-code"><span class="route-lbl">FROM</span><strong>SMUSH</strong></div>
          <div class="route-plane">┄┄ ✈️ ┄┄</div>
          <div class="route-code"><span class="route-lbl">PASSPORT</span><strong>🏅 ${stamps}/${FRIEND_ISLANDS.length}</strong></div>
        </div>
        <div class="card-meta" style="text-align:center;margin-bottom:6px">Praise the flying pig-dog! Enter a Flight Code or pick a boarding pass below.</div>
        <div class="boarding-perf" aria-hidden="true"></div>
        <div class="boarding-controls">
          <input class="flight-code-input" id="flight-code-input" data-testid="flight-code-input" maxlength="5" placeholder="CODE" value="${esc(this.flightCodeDraft)}" />
          ${btn('✈️ Fly Code', 'fly-code', 'btn-fly-code', normalizeFlightCode(this.flightCodeDraft).length < 3 ? 'disabled' : '', 'small-btn primary')}
          ${normalizeFlightCode(this.flightCodeDraft).length >= 3 ? btn('📋 Copy Code', 'copy-flight-code', 'btn-copy-custom-flight', `data-v="${esc(normalizeFlightCode(this.flightCodeDraft))}" data-name="Custom Flight"`) : ''}
          ${btn(`🎲 Mystery Island${(st.inventory.mile_ticket ?? 0) > 0 ? ` (🎫×${st.inventory.mile_ticket})` : ''}`, 'fly-mystery', 'btn-fly-mystery')}
          ${st.currentIslandId !== 'home' ? btn('🏝️ Fly Home', 'fly-home', 'btn-fly-home') : ''}
        </div>
      </div>`;

      const friendCards = `<div class="stationery-grid boarding-grid">${FRIEND_ISLANDS.map((isl) => {
        const pal = BIOME_PALETTES[isl.biome];
        const done = st.completedIslands.includes(isl.id);
        const here = st.currentIslandId === isl.id;
        const ci = CHAL_ICONS[isl.challengeKind];
        const actionBtn = here
          ? `<span class="status-pill here">📍 Currently Here</span>`
          : btn('✈️ Board Flight', 'fly-island', `btn-fly-${isl.id}`, `data-v="${isl.id}"`, 'small-btn primary');
        const copyFlightBtn = btn('📋 Copy', 'copy-flight-code', `btn-copy-flight-${isl.id}`, `data-v="${esc(isl.code)}" data-name="${esc(isl.name)}"`);
        return `<div class="craft-card ticket-card ${done ? 'done' : ''}" data-testid="island-card-${isl.id}">
          <div class="ticket-banner" style="background:${pal.accentSwatch}">
            <span class="ticket-icon">${isl.icon}</span>
            <span class="ticket-code">${esc(isl.code)}</span>
          </div>
          <div class="ticket-body">
            <div class="card-title"><span>${esc(isl.name)}</span></div>
            <div class="card-meta">🐾 ${esc(isl.host.name)} • ${ci} ${isl.challengeTarget} • 🔔 ${fmt(isl.rewardBells)}</div>
            <div class="ticket-perf-line" aria-hidden="true"></div>
            <div class="card-footer">${actionBtn}${copyFlightBtn}</div>
          </div>
          ${done ? '<div class="ink-stamp emerald">STAMPED ★</div>' : ''}
        </div>`;
      }).join('')}</div>`;
      body = boardingHero + friendCards;
    } else if (appModal === 'inventory') {
      const toolStrip = `<div class="craft-banner passport-banner" style="margin-bottom:14px">
        <div class="banner-info">
          <div class="banner-title">🧰 Tool Pouch Durability</div>
          <div class="card-meta">${TOOLS.map((t) => {
            const ts = st.toolStatus?.[t.id];
            const tierLbl = ts ? TOOL_TIER_SPECS[ts.tier].badge : '⚙️';
            return `${t.icon}${tierLbl} ${ts?.durability ?? 0}/${ts?.maxDurability ?? 75}`;
          }).join(' • ')}</div>
        </div>
      </div>`;
      const seedSpeciesByItem: Record<string, FlowerSpeciesId> = {
        seed_rose: 'rose',
        seed_mum: 'mum',
        seed_tulip: 'tulip',
        seed_cosmos: 'cosmos'
      };
      body = toolStrip + (!inv.length
        ? `<div class="empty-craft-note">🎒 Your pockets are empty! Catch critters, forage trees, or visit Smush Mart.</div>`
        : `<div class="stationery-grid plush-grid">${inv.map(([id, q], idx) => {
            const d = getItemDef(id), f = FURNITURE_BY_ID[id];
            if (!d) return '';
            const thumbUrl = this.cb.onRequestItemThumb(id);
            const isGrabbed = this.grabbedInvIdx === idx;
            const seedSpecies = seedSpeciesByItem[id];
            const rec = MUSIC_RECORDS_BY_ID[id];
            return `<div class="craft-card plush-item-card ${isGrabbed ? 'grabbed' : ''}" data-inv-idx="${idx}" data-testid="inv-item-${id}">
              ${this.renderThumbHtml(`item:${id}`, thumbUrl, d.icon, isGrabbed ? '✋ Grabbed' : `×${q}`)}
              <div class="plush-item-name">${esc(d.name)}</div>
              <div class="card-meta">🔔 ${fmt(d.sellPrice)}${f ? ` • ${f.footprint.width}×${f.footprint.depth}` : ''}</div>
              <div class="card-footer">
                ${f ? btn('🛋️ Place', 'start-place', `btn-place-${id}`, `data-v="${id}"`, 'small-btn primary') : ''}
                ${seedSpecies ? btn('🌱 Plant', 'plant-seed', `btn-plant-${seedSpecies}`, `data-v="${seedSpecies}"`, 'small-btn primary') : ''}
                ${rec ? btn(st.activeRecordId === rec.id ? '⏹️ Stop' : '🎵 Spin', 'spin-record', `btn-spin-${rec.id}`, `data-v="${st.activeRecordId === rec.id ? '' : rec.id}"`, 'small-btn primary') : ''}
                ${inv.length > 1 ? btn(isGrabbed ? '✓ Drop' : '✋ Move', 'inv-grab', `btn-grab-${id}`, `data-idx="${idx}"`) : ''}
              </div>
            </div>`;
          }).join('')}</div>`);
    } else if (appModal === 'shop') {
      const hotId = getDailyHotItemId(st.lastDayKey);
      const hotDef = getItemDef(hotId);
      const mkt = this.engine.getBiscuitMarketInfo();
      const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const activeHalfIdx = mkt.dayOfWeek >= 1 && mkt.dayOfWeek <= 6 ? (mkt.dayOfWeek - 1) * 2 + (mkt.isAm ? 0 : 1) : -1;
      const biscuitCard = `<div class="craft-card" style="margin-bottom:14px" data-testid="biscuit-market-card">
        <div class="miles-head">
          <span class="miles-title">🥐 Biscuit Stalk Market • ${mkt.currentSellPrice !== null ? `Today’s Buyback: ${mkt.currentSellPrice}🔔 (${mkt.isAm ? 'AM' : 'PM'})` : 'Closed Sunday (Buy from Truffle!)'}</span>
          <span class="status-pill">Held: ${mkt.heldCount}</span>
        </div>
        <div class="market-curve-grid" style="margin:8px 0">${dayLabels.map((dl, di) => {
          const amIdx = di * 2, pmIdx = di * 2 + 1;
          const isToday = Math.floor(activeHalfIdx / 2) === di;
          return `<div class="market-slot ${isToday ? 'active-slot' : ''}">${dl}<br>${mkt.halfDayPrices[amIdx]} / ${mkt.halfDayPrices[pmIdx]}</div>`;
        }).join('')}</div>
        ${mkt.heldCount > 0 && mkt.currentSellPrice !== null
          ? `<div class="btn-row">${btn(`Sell 1 (+${mkt.currentSellPrice}🔔)`, 'sell-biscuits', 'btn-sell-biscuits-1', 'data-q="1"')}${btn(`Sell All ${mkt.heldCount} (+${fmt(mkt.currentSellPrice * mkt.heldCount)}🔔)`, 'sell-biscuits', 'btn-sell-biscuits-all', `data-q="${mkt.heldCount}"`, 'small-btn primary')}</div>`
          : `<div class="card-meta">Buy Crisp Biscuit Bunches from Truffle on Sunday mornings and sell Mon–Sat when Barnaby’s quote spikes!</div>`}
      </div>`;

      const spinsToday = Math.min(GACHA_DAILY_LIMIT, st.gachaSpinsToday ?? 0);
      const isSoldOut = spinsToday >= GACHA_DAILY_LIMIT;
      const isGoldenNext = spinsToday === GACHA_DAILY_LIMIT - 1;
      const canSpinGacha = !isSoldOut && st.bells >= GACHA_SPIN_COST;
      const gachaBanner = `<div class="craft-banner shop-banner" data-testid="shop-gacha-banner">
        <div class="banner-info">
          <div class="banner-title">🎰 Mystery Felt Gacha <span class="status-pill" data-testid="gacha-daily-count">${spinsToday}/${GACHA_DAILY_LIMIT}</span>${isGoldenNext ? ' <span class="gacha-golden-badge" data-testid="gacha-golden-next">NEXT SPIN: GOLDEN!</span>' : ''}</div>
          <div class="card-meta">${isSoldOut ? 'Capsule machine is restocking — check back at 5:00 AM!' : 'Unowned furniture is 3× weighted; spin #5 is a guaranteed Golden Capsule!'}</div>
        </div>
        <div class="btn-row">
          ${hotDef ? `<span class="hot-tag">🔥 2× Hot: ${esc(hotDef.name)}</span>` : ''}
          ${btn(isSoldOut ? `Restocking (${spinsToday}/${GACHA_DAILY_LIMIT})` : `🎰 Spin (${GACHA_SPIN_COST}🔔)`, 'spin-gacha', 'btn-spin-gacha', canSpinGacha ? '' : 'disabled', 'small-btn primary')}
        </div>
      </div>`;

      const seedCounter = `<h4 class="section-heading">🌸 Felt Flower Seeds & Tool Rescue</h4>
        <div class="btn-row" style="margin-bottom:10px">${FLOWER_SPECIES.map((sp) =>
          btn(`${sp.icon} ${esc(sp.name)} Seeds (${sp.seedBuyPrice}🔔)`, 'buy-seed', `btn-buy-seed-${sp.id}`, `data-v="${sp.id}" ${st.bells >= sp.seedBuyPrice ? '' : 'disabled'}`)
        ).join('')}</div>
        <div class="btn-row" style="margin-bottom:12px">${TOOLS.map((t) =>
          btn(`${t.icon} Flimsy ${esc(t.name.split(' ')[0])} (${FLIMSY_TOOL_BUY_PRICE}🔔)`, 'buy-flimsy', `btn-flimsy-${t.id}`, `data-v="${t.id}" ${st.bells >= FLIMSY_TOOL_BUY_PRICE ? '' : 'disabled'}`)
        ).join('')}</div>`;

      const stock = st.dailyShopStock.map((id) => {
        const d = FURNITURE_BY_ID[id];
        if (!d) return '';
        const thumbUrl = this.cb.onRequestItemThumb(id);
        const owned = st.inventory[id] ?? 0;
        return `<div class="craft-card plush-item-card" data-testid="shop-stock-${id}">
          ${this.renderThumbHtml(`item:${id}`, thumbUrl, '🛋️', owned > 0 ? `Bag ${owned}` : '')}
          <div class="plush-item-name">${esc(d.name)}</div>
          <div class="card-meta">🔔 ${fmt(d.buyPrice)} • ${d.footprint.width}×${d.footprint.depth}</div>
          <div class="card-footer">${btn(`Buy • ${fmt(d.buyPrice)}🔔`, 'buy-furniture', `btn-buy-${id}`, `data-v="${id}" ${st.bells >= d.buyPrice ? '' : 'disabled'}`, 'small-btn primary')}</div>
        </div>`;
      }).join('');

      const sell = inv.map(([id, q]) => {
        if (id === 'crisp_biscuits') return '';
        const d = getItemDef(id);
        if (!d || d.sellPrice <= 0) return '';
        const { price, isHot } = getSellUnitPrice(id, st.lastDayKey);
        const thumbUrl = this.cb.onRequestItemThumb(id);
        return `<div class="craft-card plush-item-card ${isHot ? 'done' : ''}">
          ${this.renderThumbHtml(`item:${id}`, thumbUrl, d.icon, isHot ? '🔥 2×' : `×${q}`)}
          <div class="plush-item-name">${esc(d.name)}</div>
          <div class="card-meta">🔔 ${fmt(price)} each</div>
          <div class="card-footer">${btn('Sell 1', 'sell-item', '', `data-v="${id}" data-q="1"`)}${q > 1 ? btn(`All (+${fmt(price * q)})`, 'sell-item', '', `data-v="${id}" data-q="${q}"`, 'small-btn primary') : ''}</div>
        </div>`;
      }).join('');

      body = gachaBanner + biscuitCard + seedCounter + '<h4 class="section-heading">Today\'s Boutique Catalog</h4><div class="stationery-grid plush-grid">' + stock + '</div>' + (sell ? '<h4 class="section-heading">Sell from Pocket Bag</h4><div class="stationery-grid plush-grid">' + sell + '</div>' : '');
    } else if (appModal === 'museum') {
      const pct = Math.round(((st.museumDonations.length + st.collection.artDonations.length) / (CRITTERS.length + ART_PIECES.length)) * 100);
      const nextMs = MUSEUM_MILESTONES.find((m) => st.museumDonations.length < m.count);
      const msBanner = `<div class="craft-banner museum-banner">
        <div class="banner-info">
          <div class="banner-title">🏛️ ${st.museumDonations.length}/${CRITTERS.length} Critters & Fossils • ${st.collection.artDonations.length}/${ART_PIECES.length} Fine Felt Art</div>
          <div class="card-meta">${nextMs ? `Next critter milestone at ${nextMs.count}: +${fmt(nextMs.rewardBells)} 🔔` : 'Critter Collection Complete! ★'}</div>
        </div>
      </div>`;

      const grp = (h: string, cat: 'water' | 'land_air' | 'fossil') =>
        `<h4 class="section-heading">${h}</h4><div class="stationery-grid plaque-grid">${CRITTERS.filter((c) => c.category === cat).map((c) => {
          const don = st.museumDonations.includes(c.id);
          const hrs = c.activeHours.start === 0 && c.activeHours.end === 23 ? 'All Day' : `${c.activeHours.start}:00–${c.activeHours.end}:00`;
          const hasInBag = (st.inventory[c.id] ?? 0) > 0;
          const thumbUrl = this.cb.onRequestItemThumb(c.id);
          const fallbackIcon = cat === 'water' ? '🐟' : cat === 'land_air' ? '🦋' : '🦴';
          const foot = don ? '' : hasInBag ? `<div class="card-footer">${btn('🏛️ Donate', 'donate-museum', `btn-donate-${c.id}`, `data-v="${c.id}"`, 'small-btn primary')}</div>` : '';
          return `<div class="craft-card plaque-card ${don ? 'done' : ''}" data-testid="museum-entry-${c.id}">
            <span class="brass-pin tl" aria-hidden="true"></span>
            <span class="brass-pin tr" aria-hidden="true"></span>
            ${this.renderThumbHtml(`item:${c.id}`, thumbUrl, fallbackIcon, `🔔 ${fmt(c.sellPrice)}`)}
            <div class="plush-item-name">${esc(c.name)}</div>
            <div class="card-meta">${esc(c.habitats.join(' • '))} • ${hrs}</div>
            ${foot}
            ${don ? '<div class="ink-stamp emerald">DONATED</div>' : ''}
          </div>`;
        }).join('')}</div>`;

      const artWing = `<h4 class="section-heading">🖼️ Fine Felt Art Wing (North Gallery)</h4><div class="stationery-grid plaque-grid">${ART_PIECES.map((a) => {
        const don = st.collection.artDonations.includes(a.id);
        const hasReal = (st.inventory[a.id] ?? 0) > 0;
        const hasFake = (st.inventory[`${a.id}_fake`] ?? 0) > 0;
        const foot = don ? '' : hasReal
          ? `<div class="card-footer">${btn('🖼️ Hang Genuine Art', 'donate-art', `btn-donate-art-${a.id}`, `data-v="${a.id}"`, 'small-btn primary')}</div>`
          : hasFake
            ? `<div class="card-footer">${btn('🔍 Inspect Artwork', 'donate-art', `btn-donate-art-${a.id}_fake`, `data-v="${a.id}_fake"`)}</div>`
            : '';
        return `<div class="craft-card plaque-card ${don ? 'done' : ''}" data-testid="museum-art-${a.id}">
          <div style="height:40px;border-radius:12px;background:linear-gradient(135deg,${a.palette[0]},${a.palette[1]},${a.palette[2]});display:flex;align-items:center;justify-content:center;font-size:22px">${a.icon}</div>
          <div class="plush-item-name">${esc(a.name)}</div>
          <div class="card-meta">${esc(a.curatorFact)}</div>
          ${foot}
          ${don ? '<div class="ink-stamp emerald">EXHIBITED</div>' : ''}
        </div>`;
      }).join('')}</div>`;

      body = msBanner + bar(pct) + grp('🌊 Water Critters', 'water') + grp('🦋 Land & Air Critters', 'land_air') + grp('🦴 Island Fossils', 'fossil') + artWing;
    } else if (appModal === 'tasks') {
      const milesBanner = `<div class="craft-banner passport-banner">
        <div class="banner-info">
          <div class="banner-title">🐾 ${fmt(st.taskManager.miles)} Pug Miles</div>
          <div class="card-meta">Claim rolling Pug Miles+ tasks for instant replacements (first 5 daily claims earn 2× Miles!) and redeem rewards at the Plaza Pug Stop Kiosk!</div>
        </div>
      </div>`;
      const rollingHtml = `<h4 class="section-heading">⚡ Pug Miles+ Rolling Tasks</h4><div class="stationery-grid miles-grid">${st.dailyTasks.map((t, idx) => {
        const done = t.progress >= t.target;
        const pct = Math.min(100, Math.round((t.progress / t.target) * 100));
        const tapeColors = ['tape-mint', 'tape-peach', 'tape-butter', 'tape-sky', 'tape-blossom'];
        const multTag = (t.bonusMultiplier ?? 1) > 1 ? `🔥 ${t.bonusMultiplier}× • ` : '';
        return `<div class="craft-card miles-card ${t.claimed ? 'done' : done ? 'ready' : ''}" data-testid="task-card-${t.kind}">
          <div class="washi-tape ${tapeColors[idx % tapeColors.length]}" aria-hidden="true"></div>
          <div class="miles-head">
            <span class="miles-title">${esc(t.title)}</span>
            <span class="miles-reward">${multTag}+${fmt(t.rewardMiles ?? 150)}🐾 +${fmt(t.rewardBells)}🔔</span>
          </div>
          <div class="card-meta">${esc(t.description)}</div>
          ${bar(pct)}
          <div class="miles-foot">
            <span class="miles-count">${t.progress} / ${t.target}</span>
            ${t.claimed ? '' : btn(done ? '🐾 Stamp & Claim!' : 'In Progress', 'claim-task', `btn-claim-task-${t.kind}`, `data-v="${t.id}" ${done ? '' : 'disabled'}`, 'small-btn primary')}
          </div>
        </div>`;
      }).join('')}</div>`;

      const msHtml = `<h4 class="section-heading">🏅 Lifetime Milestone Stamps</h4><div class="stationery-grid miles-grid">${LIFETIME_MILESTONES.map((ms) => {
        const prog = st.taskManager.milestones[ms.id] ?? { id: ms.id, count: 0, claimedTier: 0 };
        const nextTier = ms.tiers[prog.claimedTier];
        const doneAll = !nextTier;
        const ready = Boolean(nextTier && prog.count >= nextTier.target);
        const pct = doneAll ? 100 : Math.min(100, Math.round((prog.count / nextTier.target) * 100));
        return `<div class="craft-card miles-card ${doneAll ? 'done' : ready ? 'ready' : ''}" data-testid="milestone-card-${ms.id}">
          <div class="miles-head">
            <span class="miles-title">${ms.icon} ${esc(ms.title)} ${'★'.repeat(prog.claimedTier)}${'☆'.repeat(ms.tiers.length - prog.claimedTier)}</span>
            ${nextTier ? `<span class="miles-reward">+${nextTier.rewardMiles}🐾 +${nextTier.rewardBells}🔔</span>` : '<span class="miles-reward">MAX ★</span>'}
          </div>
          <div class="card-meta">${esc(ms.description)}</div>
          ${bar(pct)}
          <div class="miles-foot">
            <span class="miles-count">${prog.count}${nextTier ? ` / ${nextTier.target}` : ' total'}</span>
            ${doneAll ? '<span class="status-pill here">Mastered ★</span>' : btn(ready ? '🏅 Stamp Tier!' : 'In Progress', 'claim-milestone', `btn-claim-ms-${ms.id}`, `data-v="${ms.id}" ${ready ? '' : 'disabled'}`, 'small-btn primary')}
          </div>
        </div>`;
      }).join('')}</div>`;
      body = milesBanner + rollingHtml + msHtml;
    } else if (appModal === 'loan') {
      const rem = Math.max(0, st.loan.totalAmount - st.loan.paidAmount);
      const pct = st.loan.totalAmount > 0 ? Math.round((st.loan.paidAmount / st.loan.totalAmount) * 100) : 100;
      const dis = st.bells > 0 ? '' : 'disabled';
      const curTier = getHomeExpansionTier(st.homeTier);
      const nextTier = st.homeTier + 1 < HOME_EXPANSION_TIERS.length ? HOME_EXPANSION_TIERS[st.homeTier + 1] : null;
      const isPaid = rem === 0;
      body = `<div class="ledger-sheet">
        <div class="binder-clip" aria-hidden="true"><span class="clip-loop"></span><span class="clip-body"></span></div>
        <div class="card-meta" style="text-align:center">Home Tier ${curTier.tier + 1}/${HOME_EXPANSION_TIERS.length} • ${curTier.rooms} Room${curTier.rooms > 1 ? 's' : ''} • ${this.engine.getStorageStats().capacity} Storage Slots</div>
        ${isPaid
          ? `<div class="ledger-title">🎉 ${esc(curTier.name)} Paid In Full!</div>
             <div class="ledger-amount">🔔 ${fmt(st.loan.totalAmount)}</div>
             <div class="ink-stamp emerald ledger-stamp">PAID OFF ★</div>
             ${nextTier
               ? `<div class="card-meta" style="text-align:center;margin-top:12px">Next Upgrade: <strong>${esc(nextTier.name)}</strong> (${nextTier.storageCapacity} storage slots • Interest-free ${fmt(curTier.loanAmount)}🔔 loan)</div>
                  <div class="btn-row" style="justify-content:center;margin-top:10px">${btn(`🏗️ Expand to ${esc(nextTier.name)}`, 'start-expansion', 'btn-start-expansion', '', 'small-btn primary')}</div>`
               : `<div class="card-meta" style="text-align:center;margin-top:12px">You own the Grand Smush Manor — peak cozy island living!</div>`}`
          : `<div class="ledger-title">${st.homeTier === 0 ? '⛺ Camper Tent → 🏡 Cozy Cottage' : `🏗️ ${esc(curTier.name)} Loan`}</div>
             <div class="ledger-amount">🔔 ${fmt(rem)} remaining</div>
             ${bar(pct)}
             <div class="card-meta" style="text-align:center">${fmt(st.loan.paidAmount)} / ${fmt(st.loan.totalAmount)} Bells paid (0% interest, zero deadlines!)</div>
             <div class="btn-row" style="justify-content:center;margin-top:14px">
               ${btn('Pay 500 🔔', 'pay-loan', 'btn-pay-500', `data-v="500" ${dis}`)}
               ${btn('Pay 1,000 🔔', 'pay-loan', 'btn-pay-1000', `data-v="1000" ${dis}`)}
               ${btn(`Pay All (${fmt(rem)} 🔔)`, 'pay-loan', 'btn-pay-full', `data-v="${rem}" ${dis}`, 'small-btn primary')}
             </div>`}
      </div>`;
    } else {
      body = `<div class="card-meta" style="text-align:center;margin-bottom:10px">Pick your breed & coat — she has little legs and it’s not her fault!</div><div class="stationery-grid breed-grid">${BREED_IDS.map((id) => {
        const b = BREEDS[id];
        const sel = st.player.breedId === id;
        const shownCoat = sel ? st.player.coatId : b.coats[0].id;
        const thumbUrl = this.cb.onRequestBreedThumb(id, shownCoat);
        const sw = b.coats.map((c) =>
          btn(`<span class="swatch-dot" style="background:${c.primary}"></span>${esc(c.name)}`, 'pick-breed', '', `data-v="${id}" data-c="${c.id}"`, `swatch-chip ${sel && st.player.coatId === c.id ? 'selected' : ''}`)
        ).join('');
        return `<div class="craft-card breed-card ${sel ? 'done' : ''}" data-testid="breed-card-${id}">
          ${this.renderThumbHtml(`breed:${id}:${shownCoat}`, thumbUrl, '🐶', sel ? '✓ Active' : '')}
          <div class="plush-item-name">${esc(b.name)}</div>
          <div class="swatch-row" style="justify-content:center">${sw}</div>
        </div>`;
      }).join('')}</div>`;
    }

    const head = titles[appModal];
    const closeLbl = isGp ? `${this.g('cancel')}` : '✕';
    // ONLY PugPhone apps show the PugPhone return button & Phone App tab bar!
    // Physical in-world stations (Pier, Mart, Museum Desk, Loan Crate, Mirror) & Pocket Bag stay pure standalone stationery!
    const backPhoneBtn = isPhoneApp ? btn('📱 PugPhone', 'back-to-phone', 'btn-back-phone', '', 'small-btn phone-pill-btn') : '';
    const tabBar = isPhoneApp
      ? `<div class="modal-tabs" data-testid="modal-tabs">${isGp ? this.g('prev_tab') : ''}${PHONE_APP_MODALS.map((t) => btn(PHONE_TAB_LABELS[t], 'switch-tab', `tab-${t}`, `data-modal="${t}"`, `modal-tab ${appModal === t ? 'active' : ''}`)).join('')}${isGp ? this.g('next_tab') : ''}</div>`
      : '';

    this.modalEl.innerHTML = `<div class="modal-backdrop" data-action="modal-backdrop" data-testid="modal-${appModal}">
      <div class="modal-card ${STATIONERY_CLASS[appModal]}${isRefresh ? ' no-enter-anim' : ''}">
        <div class="modal-header">
          <div class="modal-title-group">
            <span class="modal-title-icon">${head.icon}</span>
            <div>
              <h2>${esc(head.name)}</h2>
              <span class="stationery-tag">${esc(head.tag)}</span>
            </div>
          </div>
          <div class="btn-row">${backPhoneBtn}${btn(closeLbl, 'close-modal', 'btn-close-modal')}</div>
        </div>
        ${tabBar}
        <div class="modal-body">${body}</div>
      </div>
    </div>`;
    if (isRefresh && prevScroll > 0) {
      const bodyEl = this.modalEl.querySelector<HTMLElement>('.modal-body');
      if (bodyEl) bodyEl.scrollTop = prevScroll;
    }
    if (preservedInputId) {
      const inp = this.modalEl.querySelector<HTMLInputElement>(`#${preservedInputId}`);
      if (inp) {
        inp.focus();
        if (selStart !== null && selEnd !== null) inp.setSelectionRange(selStart, selEnd);
      }
    }
    if (appModal === 'patterns') {
      this.paintStitchCanvas();
    }
    this.applyModalFocus(!isRefresh);
  }

  private getActiveStitchPattern(): CustomPattern | null {
    const pats = this.engine.state.patterns.patterns;
    return pats.find((p) => p.id === this.stitchPatternId) ?? pats[0] ?? null;
  }

  private paintStitchCanvas(): void {
    const canvas = this.modalEl.querySelector<HTMLCanvasElement>('#stitch-canvas');
    const pat = this.getActiveStitchPattern();
    if (!canvas || !pat) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, PATTERN_SIZE, PATTERN_SIZE);
    for (let y = 0; y < PATTERN_SIZE; y++) {
      for (let x = 0; x < PATTERN_SIZE; x++) {
        const colIdx = pat.pixels[y * PATTERN_SIZE + x] ?? 0;
        if (colIdx <= 0) continue;
        ctx.fillStyle = PATTERN_PALETTE[colIdx] ?? '#fffaf0';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    if (this.inputScheme !== 'kb_mouse') {
      ctx.strokeStyle = '#3a2b1c';
      ctx.lineWidth = 0.6;
      ctx.strokeRect(this.stitchCursorX + 0.15, this.stitchCursorY + 0.15, 0.7, 0.7);
    }
  }

  private applyStitchPointer(canvas: HTMLCanvasElement, clientX: number, clientY: number, isStart: boolean): void {
    const pat = this.getActiveStitchPattern();
    if (!pat) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(PATTERN_SIZE - 1, Math.floor(((clientX - rect.left) / rect.width) * PATTERN_SIZE)));
    const y = Math.max(0, Math.min(PATTERN_SIZE - 1, Math.floor(((clientY - rect.top) / rect.height) * PATTERN_SIZE)));
    if (isStart) {
      this.stitchUndo.push(pat.pixels.slice());
      if (this.stitchUndo.length > 30) this.stitchUndo.shift();
      this.stitchRedo = [];
    }
    const next = this.stitchTool === 'fill' && isStart
      ? floodFillPattern(pat.pixels, x, y, this.stitchColorIdx)
      : paintPatternPixel(pat.pixels, x, y, this.stitchColorIdx);
    if (next !== pat.pixels) {
      pat.pixels = next;
      pat.updatedAt = Date.now();
      this.paintStitchCanvas();
    }
  }

  private bind() {
    const p = () => this.cb.onPersistNow(), e = this.engine;
    const act: Record<string, (el: HTMLElement, ev: Event) => void> = {
      'modal-backdrop': (el, ev) => { if (ev.target === el) this.closeModal(); },
      'open-modal': (el) => { if (el.dataset.modal) this.openModal(el.dataset.modal as ActiveModal, false); },
      'phone-open-app': (el) => { if (el.dataset.modal) this.openModal(el.dataset.modal as ActiveModal, true); },
      'back-to-phone': () => { this.activeModal = 'phone'; this.openedFromPhone = false; this.focusIdx = 0; this.sigs.modal = ''; this.invalidateHud(); this.cb.onPlaySfx('ui_page'); },
      'switch-tab': (el) => { if (el.dataset.modal) { this.activeModal = el.dataset.modal as ActiveModal; this.focusIdx = 0; this.sigs.modal = ''; this.invalidateHud(); this.cb.onPlaySfx('ui_page'); } },
      'close-modal': () => this.closeModal(),
      'close-dialogue': () => { this.dialogue = null; this.sigs.bottom = ''; this.renderDialogue(); this.cb.onPlaySfx('ui_pop'); },
      'dialogue-panel': (el) => { this.dialogue = null; this.activeModal = (el.dataset.panel as ActiveModal) ?? 'none'; this.openedFromPhone = false; this.focusIdx = 0; this.sigs.modal = ''; this.invalidateHud(); this.cb.onPlaySfx('ui_page'); },
      'home-shortcut': () => {
        if (!e.isHomeIsland()) { e.flyHome(); p(); }
        else if (isIndoorScene(e.state.player.scene)) { e.exitBuilding(); p(); }
        else this.openModal('loan');
      },
      'enter-building': (el) => {
        const k = el.dataset.v as 'player_home' | 'shop' | 'museum' | undefined;
        if (k) { this.closeModal(); e.enterBuilding(k); p(); }
      },
      'spin-gacha': () => { e.spinGacha(); p(); },
      'skip-gacha-reveal': () => { this.dismissGachaReveal(); },
      'bark-btn': () => { e.triggerJoyBark(); p(); },
      'open-tool-ring': () => { this.openRadial('tool_ring'); },
      'open-emotes': () => { this.openRadial('emotes'); },
      'primary-act-btn': () => { e.primaryAction(); p(); },
      'chat-send': () => {
        const inp = this.chatEl.querySelector<HTMLInputElement>('#chat-input');
        const txt = inp?.value ?? '';
        this.closeChat();
        if (txt.trim()) e.sayChatMessage(txt);
      },
      'chat-quick': (el) => {
        const txt = el.dataset.v ?? '';
        this.closeChat();
        if (txt.trim()) e.sayChatMessage(txt);
      },
      'chat-close': () => { this.closeChat(); this.cb.onPlaySfx('ui_phone_close'); },
      'save-now-close': () => { this.cb.onFlushSaveNow(); this.pushToast('💾 Saved!', 'success'); this.closeModal(); },
      'inv-grab': (el) => {
        const idx = Number(el.dataset.idx ?? -1);
        if (idx < 0) return;
        if (this.grabbedInvIdx === null) { this.grabbedInvIdx = idx; this.cb.onPlaySfx('ui_pop'); }
        else if (this.grabbedInvIdx === idx) { this.grabbedInvIdx = null; }
        else { e.reorderInventoryItem(this.grabbedInvIdx, idx); this.grabbedInvIdx = null; }
        this.sigs.modal = '';
      },
      'dev-lb-bind': (el) => {
        const val = (el.dataset.v as LbWorldBinding | undefined) ?? 'photo_filter';
        this.cb.onSetLbBinding(val);
        this.sigs.dev = '';
        this.cb.onPlaySfx('ui_pop');
      },
      'dev-gfx': (el) => {
        const tier = (el.dataset.v as GraphicsQualityTier | undefined) ?? 'balanced';
        this.cb.onSetGraphicsQuality(tier);
        this.sigs.dev = '';
        this.cb.onPlaySfx('ui_pop');
      },
      'fly-island': (el) => { if (el.dataset.v) { this.cb.onPlaySfx('ui_stamp'); this.closeModal(); e.flyToIsland(el.dataset.v); p(); } },
      'fly-mystery': () => {
        const hasTicket = (e.state.inventory.mile_ticket ?? 0) > 0;
        this.cb.onPlaySfx('ui_stamp');
        this.closeModal();
        e.flyToMysteryIsland(Date.now(), hasTicket);
        p();
      },
      'fly-home': () => { this.cb.onPlaySfx('ui_stamp'); this.closeModal(); e.flyHome(); p(); },
      'fly-code': () => {
        const inp = this.root.querySelector<HTMLInputElement>('#flight-code-input');
        const code = normalizeFlightCode(inp?.value ?? this.flightCodeDraft);
        if (code.length < 3) { this.pushToast('Enter 3–5 letter code', 'warn'); return; }
        this.flightCodeDraft = code;
        this.cb.onPlaySfx('ui_stamp');
        this.closeModal();
        e.flyToIsland(code);
        p();
      },
      'enter-house': () => { this.closeModal(); e.enterHouse(); p(); },
      'exit-house': () => { this.closeModal(); e.exitHouse(); p(); },
      'phone-open-radio': () => { this.closeModal(); this.devOpen = true; this.focusIdx = 0; this.sigs.dev = this.sigs.topRight = ''; this.cb.onPlaySfx('ui_pop'); },
      'toggle-mute': () => { this.muted = this.cb.onToggleMute(); this.sigs.topRight = ''; },
      'toggle-dev': () => {
        if (!this.devOpen && this.activeModal !== 'none') this.closeModal();
        if (!this.devOpen && this.chatOpen) this.closeChat();
        this.devOpen = !this.devOpen;
        this.focusIdx = 0;
        this.sigs.dev = this.sigs.topRight = '';
        this.cb.onPlaySfx(this.devOpen ? 'ui_pop' : 'ui_phone_close');
      },
      'equip-tool': (el) => { e.equipTool(el.dataset.tool as ToolId); this.cb.onPlaySfx('ui_pop'); p(); },
      'use-tool-btn': () => { e.useActiveTool(); p(); },
      'interact-btn': () => { e.interact(); p(); },
      'pickup-btn': () => this.cb.onPickupFront(),
      'zoom-btn': () => this.cb.onCycleZoom(),
      'start-place': (el) => { if (el.dataset.v) { this.closeModal(); this.cb.onStartPlacement(el.dataset.v); } },
      'place-rotate': () => this.cb.onRotatePlacement(),
      'place-confirm': () => this.cb.onConfirmPlacement(),
      'place-cancel': () => this.cb.onCancelPlacement(),
      'buy-furniture': (el) => { e.buyFurniture(el.dataset.v!); p(); },
      'sell-item': (el) => { e.sellItem(el.dataset.v!, Number(el.dataset.q ?? 1)); p(); },
      'donate-museum': (el) => { this.cb.onPlaySfx('ui_stamp'); e.donateToMuseum(el.dataset.v!); p(); },
      'donate-art': (el) => { this.cb.onPlaySfx('ui_stamp'); e.donateArt(el.dataset.v!); p(); },
      'claim-task': (el) => { this.cb.onPlaySfx('ui_stamp'); e.claimTask(el.dataset.v!); p(); },
      'claim-milestone': (el) => { this.cb.onPlaySfx('ui_stamp'); e.claimMilestone(el.dataset.v!); p(); },
      'redeem-pug-stop': (el) => { this.cb.onPlaySfx('ui_stamp'); e.redeemPugStop(el.dataset.v!); p(); },
      'unlock-plot': () => { this.cb.onPlaySfx('fanfare'); e.unlockHousingPlot(); p(); },
      'pay-loan': (el) => { this.cb.onPlaySfx('ui_stamp'); e.payLoan(Number(el.dataset.v ?? 0)); p(); },
      'start-expansion': () => { this.cb.onPlaySfx('fanfare'); e.startNextHomeExpansion(); p(); },
      'claim-mail': (el) => { this.cb.onPlaySfx('ui_stamp'); e.claimMailboxLetter(el.dataset.v!); p(); },
      'claim-holiday': () => { this.cb.onPlaySfx('fanfare'); e.claimHolidayGift(); p(); },
      'buy-seed': (el) => { e.buyShopSeed(el.dataset.v as FlowerSpeciesId, 1); p(); },
      'buy-flimsy': (el) => { e.buyFlimsyTool(el.dataset.v as ToolId); p(); },
      'buy-biscuits': (el) => { e.buyCrispBiscuits(Number(el.dataset.q ?? 1)); p(); },
      'sell-biscuits': (el) => { e.sellCrispBiscuits(Number(el.dataset.q ?? 1)); p(); },
      'plant-seed': (el) => { this.closeModal(); e.plantFlowerSeed(el.dataset.v as FlowerSpeciesId); p(); },
      'spin-record': (el) => { const id = el.dataset.v || null; e.playStereoRecord(id); p(); },
      'craft-recipe': (el) => { e.craftRecipe(el.dataset.v!); p(); },
      'tf-tool': (el) => { e.setTerraformTool((el.dataset.v as TerraformToolMode) ?? 'none'); p(); },
      'tf-path': (el) => { e.setTerraformPath((el.dataset.v as Exclude<PathOverlayType, 'none'>) ?? 'stone', el.dataset.pat); p(); },
      'buy-art': (el) => { e.buyArtOffer(Number(el.dataset.idx ?? 0)); p(); },
      'commission-plush': (el) => { e.commissionCritterPlush(el.dataset.v!); p(); },
      'claim-stargazer': () => { e.claimStargazerGift(); p(); },
      'accept-sailor': () => { e.acceptSailorQuest(); p(); },
      'deliver-sailor': () => { e.deliverSailorGears(); p(); },
      'claim-concert': () => { e.claimConcertRecord(); p(); },
      'toggle-arrange': () => { e.toggleIndoorArrangeMode(); this.sigs.modal = ''; },
      'arrange-move': (el) => {
        const uid = el.dataset.uid ?? '';
        const item = e.state.placedFurniture.find((f) => f.uid === uid);
        if (item) { e.moveIndoorFurniture(uid, item.x + Number(el.dataset.dx ?? 0), item.z + Number(el.dataset.dz ?? 0)); p(); }
      },
      'arrange-rotate': (el) => {
        const uid = el.dataset.uid ?? '';
        const item = e.state.placedFurniture.find((f) => f.uid === uid);
        if (item) { e.moveIndoorFurniture(uid, item.x, item.z, ((item.rotation + 90) % 360) as 0 | 90 | 180 | 270); p(); }
      },
      'arrange-stow': (el) => { e.stowIndoorFurnitureToStorage(el.dataset.uid ?? ''); p(); },
      'deposit-storage': (el) => { e.storeItem(el.dataset.v!, 1); p(); },
      'withdraw-storage': (el) => { e.withdrawItem(el.dataset.v!, 1); p(); },
      'visit-preset-dream': (el) => {
        const preset = NORTH_POLE_DREAMS.find((d) => d.id === el.dataset.v);
        if (!preset) return;
        const res = e.enterDreamSnapshot(preset.shareString);
        if (res.ok) this.closeModal();
        else this.pushToast(res.reason ?? 'Could not visit dream.', 'warn');
      },
      'copy-preset-dream': (el) => {
        const preset = NORTH_POLE_DREAMS.find((d) => d.id === el.dataset.v);
        if (!preset) return;
        void copyTextToClipboard(formatDreamDiscordShare(preset.dreamCode, preset.shareString, preset.title));
        this.cb.onPlaySfx('ui_pop');
        this.pushToast(`📋 Copied ${preset.dreamCode} for Discord!`, 'success');
      },
      'copy-exported-dream': () => {
        if (!this.dreamExportCode || !this.dreamExportString) return;
        void copyTextToClipboard(formatDreamDiscordShare(this.dreamExportCode, this.dreamExportString, `${e.state.player.name}'s Island`));
        this.cb.onPlaySfx('ui_pop');
        this.pushToast(`📋 Copied ${this.dreamExportCode} for Discord!`, 'success');
      },
      'copy-flight-code': (el) => {
        const code = el.dataset.v ?? '';
        const name = el.dataset.name ?? 'Friend Island';
        if (!code) return;
        void copyTextToClipboard(formatFlightDiscordShare(name, code));
        this.cb.onPlaySfx('ui_pop');
        this.pushToast(`📋 Copied Flight Code ${code} for Discord!`, 'success');
      },
      'copy-stitch-code': () => {
        const pat = this.getActiveStitchPattern();
        const code = this.stitchShareDraft;
        if (!code) return;
        void copyTextToClipboard(formatStitchDiscordShare(pat?.name ?? 'Stitch Pattern', code));
        this.cb.onPlaySfx('ui_pop');
        this.pushToast('📋 Copied Stitch Code for Discord!', 'success');
      },
      'take-snapshot': () => { this.captureTabletopSnapshot(true); },
      'close-snapshot': () => { this.closeSnapshotModal(); },
      'close-snapshot-backdrop': (el, ev) => { if (ev.target === el) this.closeSnapshotModal(); },
      'set-photo-filter': (el) => {
        const id = (el.dataset.v as PhotoFilterId | undefined) ?? 'crisp_daylight';
        this.setActivePhotoFilter(id);
        this.captureTabletopSnapshot(true);
      },
      'download-snapshot': () => {
        if (!this.snapshotDataUrl) return;
        const a = document.createElement('a');
        a.href = this.snapshotDataUrl;
        a.download = `smush-island-${Date.now()}.png`;
        a.click();
        this.cb.onPlaySfx('ui_stamp');
        this.pushToast('💾 Snapshot saved!', 'success');
      },
      'copy-snapshot-discord': () => {
        const active = this.getActivePhotoFilter();
        const worldName = e.getWorldView().spec.name;
        const caption = formatSnapshotDiscordCaption(worldName, active.label, this.lastTimeText || '12:00 PM');
        void copyTextToClipboard(caption);
        this.cb.onPlaySfx('ui_pop');
        this.pushToast('📋 Copied snapshot caption for Discord!', 'success');
      },
      'export-dream': () => {
        const out = e.exportDreamCode();
        this.dreamExportCode = out.dreamCode;
        this.dreamExportString = out.shareString;
        this.sigs.modal = '';
        this.pushToast(`☁️ Generated Dream Address ${out.dreamCode}!`, 'success');
      },
      'enter-dream': () => {
        const inp = this.root.querySelector<HTMLInputElement>('#dream-code-input');
        const raw = (inp?.value ?? this.dreamImportDraft).trim();
        const res = e.enterDreamSnapshot(raw);
        if (res.ok) this.closeModal();
        else this.pushToast(res.reason ?? 'Invalid Dream Code', 'warn');
      },
      'exit-dream': () => { e.exitDreamSnapshot(); this.closeModal(); },
      'stitch-color': (el) => { this.stitchColorIdx = Number(el.dataset.idx ?? 0); this.sigs.modal = ''; },
      'stitch-tool': (el) => { this.stitchTool = (el.dataset.v as 'paint' | 'fill') ?? 'paint'; this.sigs.modal = ''; },
      'stitch-select': (el) => {
        if (el.dataset.v) { this.stitchPatternId = el.dataset.v; this.stitchUndo = []; this.stitchRedo = []; this.sigs.modal = ''; }
      },
      'stitch-new': () => {
        const id = `pat_custom_${e.state.nextUid++}`;
        const fresh: CustomPattern = { id, name: `Stitch #${e.state.patterns.patterns.length + 1}`, pixels: new Array<number>(PATTERN_PIXEL_COUNT).fill(1), updatedAt: Date.now() };
        e.saveCustomPattern(fresh);
        this.stitchPatternId = id;
        this.stitchUndo = [];
        this.stitchRedo = [];
        p();
      },
      'stitch-undo': () => {
        const pat = this.getActiveStitchPattern();
        const prev = this.stitchUndo.pop();
        if (pat && prev) { this.stitchRedo.push(pat.pixels.slice()); pat.pixels = prev; pat.updatedAt = Date.now(); e.saveCustomPattern(pat); p(); this.sigs.modal = ''; }
      },
      'stitch-redo': () => {
        const pat = this.getActiveStitchPattern();
        const nxt = this.stitchRedo.pop();
        if (pat && nxt) { this.stitchUndo.push(pat.pixels.slice()); pat.pixels = nxt; pat.updatedAt = Date.now(); e.saveCustomPattern(pat); p(); this.sigs.modal = ''; }
      },
      'stitch-mirror': () => {
        const pat = this.getActiveStitchPattern();
        if (pat) { this.stitchUndo.push(pat.pixels.slice()); pat.pixels = mirrorPatternHorizontal(pat.pixels); e.saveCustomPattern(pat, true); p(); this.sigs.modal = ''; }
      },
      'stitch-cursor': (el) => {
        const dx = Number(el.dataset.dx ?? 0);
        const dz = Number(el.dataset.dz ?? 0);
        this.stitchCursorX = (this.stitchCursorX + dx + PATTERN_SIZE) % PATTERN_SIZE;
        this.stitchCursorY = (this.stitchCursorY + dz + PATTERN_SIZE) % PATTERN_SIZE;
        this.sigs.modal = '';
      },
      'stitch-stamp': () => {
        const pat = this.getActiveStitchPattern();
        if (!pat) return;
        this.stitchUndo.push(pat.pixels.slice());
        if (this.stitchUndo.length > 30) this.stitchUndo.shift();
        this.stitchRedo = [];
        pat.pixels = this.stitchTool === 'fill'
          ? floodFillPattern(pat.pixels, this.stitchCursorX, this.stitchCursorY, this.stitchColorIdx)
          : paintPatternPixel(pat.pixels, this.stitchCursorX, this.stitchCursorY, this.stitchColorIdx);
        pat.updatedAt = Date.now();
        e.saveCustomPattern(pat, true);
        p();
        this.paintStitchCanvas();
        this.sigs.modal = '';
      },
      'stitch-apply-sweater': () => {
        const pat = this.getActiveStitchPattern();
        if (pat) { e.applyPatternToSweater(e.state.patterns.sweaterPatternId === pat.id ? null : pat.id); p(); }
      },
      'stitch-apply-easel': () => {
        const pat = this.getActiveStitchPattern();
        if (pat) { e.applyPatternToEasel(pat.id); p(); }
      },
      'stitch-apply-path': () => {
        const pat = this.getActiveStitchPattern();
        if (pat) { e.setTerraformPath('custom', pat.id); e.setTerraformTool('path_paint'); this.closeModal(); this.pushToast(`🧱 Equipped Custom Path "${pat.name}"!`, 'success'); p(); }
      },
      'stitch-export': () => {
        const code = e.exportCustomPattern(this.stitchPatternId);
        if (code) { this.stitchShareDraft = code; this.sigs.modal = ''; this.pushToast('📤 Exported Stitch Share Code!', 'success'); }
      },
      'stitch-import': () => {
        const inp = this.root.querySelector<HTMLInputElement>('#stitch-share-input');
        const imported = e.importCustomPattern(inp?.value ?? this.stitchShareDraft);
        if (imported) { this.stitchPatternId = imported.id; this.stitchShareDraft = ''; p(); }
      },
      'pick-breed': (el) => { this.cb.onPlaySfx('ui_pop'); e.setPlayerAppearance(el.dataset.v as BreedId, el.dataset.c); p(); },
      'dev-ff': (el) => { e.devFastForwardMinutes(Number(el.dataset.v ?? 60)); p(); },
      'dev-hour': (el) => { e.devSetHour(Number(el.dataset.v ?? 12)); p(); },
      'dev-day': (el) => { e.devAdvanceDays(Number(el.dataset.v ?? 1)); p(); },
      'dev-daily-reset': () => { e.devTriggerDailyReset(); p(); },
      'dev-week-reset': () => { e.devTriggerWeekReset(); p(); },
      'dev-bells': (el) => { e.devGrantBells(Number(el.dataset.v ?? 1000)); p(); },
      'dev-miles': (el) => { e.devGrantMiles(Number(el.dataset.v ?? 500)); p(); },
      'dev-inspect-flower': () => {
        const info = e.inspectFrontFlower();
        this.pushToast(info ? `🧬 ${info.colorName} ${info.speciesName} (${info.genotypeReadable}) • ${info.watered ? '💧 Watered' : 'Dry'}` : 'Face a planted flower to inspect genotype!', 'info');
      },
      'dev-spawn-rare': () => { e.devForceSpawnRareCritter(); },
      'dev-weather': (el) => {
        const ov = (el.dataset.v as WeatherOverride | undefined) ?? 'auto';
        this.weatherOverride = ov;
        this.cb.onSetWeatherOverride(ov);
        this.sigs.dev = this.sigs.topLeft = '';
        this.cb.onPlaySfx('ui_pop');
      },
      'dev-music-vol': (el) => {
        const v = Number(el.dataset.v ?? 0.72);
        if (this.muted) { this.muted = this.cb.onToggleMute(); this.sigs.topRight = ''; }
        this.cb.onSetMusicVolume(v);
        this.sigs.dev = '';
        this.cb.onPlaySfx('ui_pop');
      },
      'save-export': () => { this.exportedJson = e.exportSaveJson(); this.sigs.dev = ''; this.pushToast('Exported!', 'success'); },
      'save-import': () => { const raw = this.root.querySelector<HTMLTextAreaElement>('#dev-save-json')?.value.trim() ?? ''; this.pushToast(raw && this.cb.onImportSave(raw) ? 'Imported!' : 'Invalid JSON', raw ? 'success' : 'warn'); },
      'save-reset': () => { this.exportedJson = ''; this.cb.onResetSave(); }
    };
    const signal = this.eventAbort.signal;
    this.root.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
      if (el?.dataset.action) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          this.lastClickOrigin = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, time: Date.now() };
        }
        act[el.dataset.action]?.(el, ev);
        // Prevent clicked corner/dock HUD buttons from retaining keyboard focus and stealing Space/Enter!
        if (el.tagName === 'BUTTON' && !this.modalEl.contains(el)) {
          el.blur();
        }
      }
    }, { signal });
    this.root.addEventListener('input', (ev) => {
      const el = ev.target as HTMLInputElement | null;
      if (el?.id === 'flight-code-input') {
        this.flightCodeDraft = normalizeFlightCode(el.value);
        el.value = this.flightCodeDraft;
        const flyBtn = this.root.querySelector<HTMLButtonElement>('[data-testid="btn-fly-code"]');
        if (flyBtn) flyBtn.disabled = this.flightCodeDraft.length < 3;
      } else if (el?.id === 'stitch-share-input') {
        this.stitchShareDraft = el.value;
      } else if (el?.id === 'dream-code-input') {
        this.dreamImportDraft = el.value;
      }
    }, { signal });
    this.root.addEventListener('pointerdown', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.id === 'stitch-canvas') {
        this.stitchDrawing = true;
        this.applyStitchPointer(target as HTMLCanvasElement, ev.clientX, ev.clientY, true);
      }
    }, { signal });
    this.root.addEventListener('pointermove', (ev) => {
      if (!this.stitchDrawing) return;
      const target = ev.target as HTMLElement | null;
      if (target?.id === 'stitch-canvas') {
        this.applyStitchPointer(target as HTMLCanvasElement, ev.clientX, ev.clientY, false);
      }
    }, { signal });
    window.addEventListener('pointerup', () => {
      if (!this.stitchDrawing) return;
      this.stitchDrawing = false;
      const pat = this.getActiveStitchPattern();
      if (pat) {
        e.saveCustomPattern(pat, true);
        p();
        this.sigs.modal = '';
      }
    }, { signal });
    this.root.addEventListener('keydown', (ev) => {
      const el = ev.target as HTMLInputElement | null;
      if (el?.id === 'flight-code-input' && ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        act['fly-code'](el, ev);
      } else if (el?.id === 'stitch-share-input' && ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        act['stitch-import'](el, ev);
      } else if (el?.id === 'dream-code-input' && ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        act['enter-dream'](el, ev);
      } else if (el?.id === 'chat-input' && ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        act['chat-send'](el, ev);
      } else if (el?.id === 'chat-input' && ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        act['chat-close'](el, ev);
      }
    }, { signal });
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'F12' && !ev.repeat) {
        ev.preventDefault();
        this.captureTabletopSnapshot(true);
      } else if (ev.code === 'Escape' && this.snapshotModalOpen) {
        ev.preventDefault();
        this.closeSnapshotModal();
      }
    }, { signal });
    this.root.addEventListener('change', (ev) => {
      const el = ev.target as HTMLSelectElement | null;
      if (el?.dataset.action === 'dev-breed') { e.setPlayerAppearance(el.value as BreedId); p(); el.blur(); }
      else if (el?.dataset.action === 'dev-input') { this.cb.onSetInputOverride(el.value as InputOverride); el.blur(); }
      else if (el?.dataset.action === 'dev-visitor') { e.devForceVisitor(el.value || null); p(); el.blur(); }
      else if (el?.dataset.action === 'dev-holiday') { e.devSetHolidayOverride(el.value || null); p(); el.blur(); }
      else if (el?.dataset.action === 'dev-record') { e.playStereoRecord(el.value || null); p(); el.blur(); }
    }, { signal });
  }
}
