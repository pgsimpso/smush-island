import type { ToolId } from '../data/types';
import type { EmoteId } from '../game/worldMap';
import type { RadialKind } from './GamepadController';
import { renderGlyphHtml, type InputScheme } from './inputPrompts';

export interface RadialSlice {
  id: string;
  icon: string;
  label: string;
  toolId?: ToolId | null;
  emoteId?: EmoteId;
}

export const TOOL_RING_SLICES: readonly RadialSlice[] = [
  { id: 'fishing_rod', icon: '🎣', label: 'Rod', toolId: 'fishing_rod' },
  { id: 'critter_net', icon: '🦋', label: 'Net', toolId: 'critter_net' },
  { id: 'shovel', icon: '⛏️', label: 'Shovel', toolId: 'shovel' },
  { id: 'axe', icon: '🪓', label: 'Axe', toolId: 'axe' },
  { id: 'watering_can', icon: '🚿', label: 'Water', toolId: 'watering_can' },
  { id: 'stow', icon: '✋', label: 'Stow', toolId: null }
];

export const EMOTE_WHEEL_SLICES: readonly RadialSlice[] = [
  { id: 'joy_bark', icon: '❤️', label: 'Joy Bark', emoteId: 'joy_bark' },
  { id: 'happy_spin', icon: '✨', label: 'Twirl', emoteId: 'happy_spin' },
  { id: 'wave', icon: '👋', label: 'Wave', emoteId: 'wave' },
  { id: 'applause', icon: '👏', label: 'Clap', emoteId: 'applause' },
  { id: 'giggle', icon: '😆', label: 'Giggle', emoteId: 'giggle' },
  { id: 'sigh', icon: '💨', label: 'Sigh', emoteId: 'sigh' },
  { id: 'surprise', icon: '❗', label: 'Whoa', emoteId: 'surprise' },
  { id: 'sleepy', icon: '💤', label: 'Yawn', emoteId: 'sleepy' }
];

/**
 * Pure 360° directional slice selector: `y < 0` (stick UP) selects slice 0, progressing clockwise.
 */
export function pickRadialSlice(x: number, y: number, sliceCount: number): number {
  if (sliceCount <= 0) return 0;
  const theta = (Math.atan2(x, -y) + Math.PI * 2) % (Math.PI * 2);
  const sector = (Math.PI * 2) / sliceCount;
  return Math.floor(((theta + sector * 0.5) % (Math.PI * 2)) / sector);
}

export interface RadialCallbacks {
  onSelectTool: (tool: ToolId | null) => void;
  onSelectEmote: (emote: EmoteId) => void;
  onClose: () => void;
  onPlaySfx: (name: 'ui_pop' | 'ui_phone_open' | 'ui_phone_close' | 'ui_click') => void;
}

/**
 * Tactile ACNH-inspired Radial Overlay (Tool Ring & Emotes Wheel).
 * Softly dims the live world without a full scene transition, supports Left Stick 360°
 * directional selection + mouse clicks, and closes immediately on pick or Cancel.
 */
export class RadialOverlay {
  private readonly host = document.createElement('div');
  private readonly eventAbort = new AbortController();
  private activeKind: RadialKind | null = null;
  private selectedIndex = 0;
  private activeTool: ToolId | null = null;
  private scheme: InputScheme = 'kb_mouse';

  constructor(parent: HTMLElement, private cb: RadialCallbacks) {
    this.host.className = 'radial-overlay-root';
    parent.appendChild(this.host);

    const signal = this.eventAbort.signal;
    this.host.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      const sliceEl = target?.closest<HTMLElement>('[data-radial-idx]');
      if (sliceEl) {
        this.selectedIndex = Number(sliceEl.dataset.radialIdx ?? 0);
        this.confirm();
        return;
      }
      if (target?.classList.contains('radial-scrim')) {
        this.close();
      }
    }, { signal });

    this.host.addEventListener('pointerover', (ev) => {
      const sliceEl = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-radial-idx]');
      if (!sliceEl) return;
      const idx = Number(sliceEl.dataset.radialIdx ?? 0);
      if (idx !== this.selectedIndex) {
        this.selectedIndex = idx;
        this.updateSelectionHighlight();
      }
    }, { signal });
  }

  public dispose(): void {
    this.eventAbort.abort();
    this.activeKind = null;
    this.host.remove();
  }

  public isOpen(): boolean {
    return this.activeKind !== null;
  }

  public getKind(): RadialKind | null {
    return this.activeKind;
  }

  public getSelectedIndex(): number {
    return this.selectedIndex;
  }

  public setScheme(scheme: InputScheme): void {
    if (this.scheme === scheme) return;
    this.scheme = scheme;
    if (this.activeKind) this.render();
  }

  public open(kind: RadialKind, currentTool: ToolId | null): void {
    if (this.activeKind === kind) {
      this.close();
      return;
    }
    this.activeKind = kind;
    this.activeTool = currentTool;
    if (kind === 'tool_ring') {
      const idx = TOOL_RING_SLICES.findIndex((s) => s.toolId === currentTool);
      this.selectedIndex = idx >= 0 ? idx : 0;
    } else {
      this.selectedIndex = 0;
    }
    this.cb.onPlaySfx('ui_phone_open');
    this.render();
  }

  public close(): void {
    if (!this.activeKind) return;
    this.activeKind = null;
    this.host.innerHTML = '';
    this.cb.onPlaySfx('ui_phone_close');
    this.cb.onClose();
  }

  public aim(x: number, y: number): void {
    if (!this.activeKind) return;
    const slices = this.getSlices();
    const next = pickRadialSlice(x, y, slices.length);
    if (next !== this.selectedIndex) {
      this.selectedIndex = next;
      this.cb.onPlaySfx('ui_click');
      this.updateSelectionHighlight();
    }
  }

  public step(dir: -1 | 1): void {
    if (!this.activeKind) return;
    const slices = this.getSlices();
    if (slices.length === 0) return;
    this.selectedIndex = (this.selectedIndex + dir + slices.length) % slices.length;
    this.cb.onPlaySfx('ui_click');
    this.updateSelectionHighlight();
  }

  public confirm(): void {
    if (!this.activeKind) return;
    const slices = this.getSlices();
    const slice = slices[this.selectedIndex] ?? slices[0];
    const kind = this.activeKind;
    this.activeKind = null;
    this.host.innerHTML = '';

    if (kind === 'tool_ring') {
      this.cb.onSelectTool(slice.toolId ?? null);
    } else if (slice.emoteId) {
      this.cb.onSelectEmote(slice.emoteId);
    }
    this.cb.onClose();
  }

  private getSlices(): readonly RadialSlice[] {
    return this.activeKind === 'tool_ring' ? TOOL_RING_SLICES : EMOTE_WHEEL_SLICES;
  }

  private updateSelectionHighlight(): void {
    const slices = this.getSlices();
    const active = slices[this.selectedIndex] ?? slices[0];
    this.host.querySelectorAll<HTMLElement>('[data-radial-idx]').forEach((el) => {
      const i = Number(el.dataset.radialIdx ?? -1);
      el.classList.toggle('selected', i === this.selectedIndex);
    });
    const centerIcon = this.host.querySelector<HTMLElement>('.radial-center-icon');
    const centerLbl = this.host.querySelector<HTMLElement>('.radial-center-label');
    if (centerIcon) centerIcon.textContent = active.icon;
    if (centerLbl) centerLbl.textContent = active.label;
  }

  private render(): void {
    if (!this.activeKind) {
      this.host.innerHTML = '';
      return;
    }
    const slices = this.getSlices();
    const n = slices.length;
    const radius = n <= 5 ? 112 : 126;
    const title = this.activeKind === 'tool_ring' ? 'Tool Ring' : 'Reactions';
    const active = slices[this.selectedIndex] ?? slices[0];

    const nodes = slices
      .map((s, idx) => {
        const angle = (idx / n) * Math.PI * 2 - Math.PI / 2;
        const dx = Math.round(Math.cos(angle) * radius);
        const dy = Math.round(Math.sin(angle) * radius);
        const isSel = idx === this.selectedIndex;
        const isEq = this.activeKind === 'tool_ring' && s.toolId === this.activeTool && this.activeTool !== null;
        return `<button class="radial-slice ${isSel ? 'selected' : ''} ${isEq ? 'equipped' : ''}" data-radial-idx="${idx}" data-testid="radial-slice-${s.id}" style="--rx:${dx}px;--ry:${dy}px">
          <span class="radial-slice-icon">${s.icon}</span>
          <span class="radial-slice-lbl">${s.label}</span>
        </button>`;
      })
      .join('');

    const hint =
      this.scheme === 'kb_mouse'
        ? `<span class="keycap">←/→</span> or Click • ${renderGlyphHtml('kb_mouse', 'confirm')} Pick • ${renderGlyphHtml('kb_mouse', 'cancel')} Close`
        : `${renderGlyphHtml(this.scheme, 'move')} Aim • ${renderGlyphHtml(this.scheme, 'confirm')} Pick • ${renderGlyphHtml(this.scheme, 'cancel')} Close`;

    this.host.innerHTML = `<div class="radial-scrim" data-testid="radial-${this.activeKind}">
      <div class="radial-wheel">
        <div class="radial-center">
          <span class="radial-center-tag">${title}</span>
          <span class="radial-center-icon">${active.icon}</span>
          <span class="radial-center-label">${active.label}</span>
        </div>
        ${nodes}
      </div>
      <div class="radial-hint">${hint}</div>
    </div>`;
  }
}
