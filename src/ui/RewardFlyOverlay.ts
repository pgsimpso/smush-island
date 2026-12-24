export interface ScreenPoint {
  x: number;
  y: number;
}

export interface RewardFlyCallbacks {
  getBellsTargetEl: () => HTMLElement | null;
  getBagTargetEl: () => HTMLElement | null;
  onUpdateDisplayedBells: (displayedValue: number) => void;
  onBellTick: (stepIndex: number, totalSteps: number) => void;
  onBellFinish: () => void;
  onItemLaunch: () => void;
  onBagCatch: () => void;
}

export interface BellBurstChunk {
  value: number;
  delayMs: number;
  scatterX: number;
  scatterY: number;
  durationMs: number;
}

interface ActiveBellParticle {
  el: HTMLDivElement;
  value: number;
  stepIndex: number;
  totalSteps: number;
  isFinal: boolean;
  totalBurstAmount: number;
  elapsedMs: number;
  delayMs: number;
  durationMs: number;
  startX: number;
  startY: number;
  burstX: number;
  burstY: number;
  ctrlX: number;
  ctrlY: number;
  spinDir: number;
  launched: boolean;
}

interface ActiveItemParticle {
  el: HTMLDivElement;
  qtyLabel: number;
  elapsedMs: number;
  delayMs: number;
  durationMs: number;
  startX: number;
  startY: number;
  apexX: number;
  apexY: number;
  ctrlX: number;
  ctrlY: number;
  launched: boolean;
}

const BELL_DEFS_SVG = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <radialGradient id="smushBellGold" cx="34%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#fff8c4"/>
      <stop offset="40%" stop-color="#ffd74f"/>
      <stop offset="82%" stop-color="#f0a61f"/>
      <stop offset="100%" stop-color="#c97b10"/>
    </radialGradient>
  </defs>
</svg>`;

const BELL_SVG = `<svg viewBox="0 0 32 32" class="fly-bell-svg" aria-hidden="true">
  <circle cx="16" cy="5.2" r="2.8" fill="none" stroke="#d88b12" stroke-width="2.2"/>
  <circle cx="16" cy="17.2" r="11.5" fill="url(#smushBellGold)"/>
  <path d="M9.5 11.4 A8.5 8.5 0 0 1 18.2 8.2" fill="none" stroke="#fffbe0" stroke-width="2.4" stroke-linecap="round" opacity="0.9"/>
  <path d="M5.4 17.4 Q16 20.6 26.6 17.4" fill="none" stroke="#b96d0a" stroke-width="1.9" stroke-linecap="round" opacity="0.72"/>
  <circle cx="16" cy="21.4" r="2.3" fill="#9a5607"/>
  <rect x="15" y="17.8" width="2" height="3.8" rx="1" fill="#9a5607"/>
</svg>`;

/**
 * Splits a Bell payout into staggered golden coins whose values sum EXACTLY to `amount`,
 * creating a rhythmic slot-machine shower (5 coins for small harvests up to 14 coins for jackpots).
 */
export function computeBellBurstPlan(amount: number): BellBurstChunk[] {
  const total = Math.max(0, Math.floor(amount));
  if (total <= 0) return [];
  const count = Math.min(
    total,
    total <= 25 ? 5
      : total <= 60 ? 7
        : total <= 250 ? 9
          : total <= 600 ? 12
            : 14
  );
  const base = Math.floor(total / count);
  let rem = total - base * count;
  const chunks: BellBurstChunk[] = [];
  for (let i = 0; i < count; i++) {
    const val = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem--;
    const spreadFrac = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
    const angle = -Math.PI * 0.5 + spreadFrac * 0.95 + Math.sin(i * 2.3) * 0.14;
    const radius = 38 + (i % 3) * 18;
    chunks.push({
      value: val,
      delayMs: i * 48,
      scatterX: Math.cos(angle) * radius,
      scatterY: Math.sin(angle) * radius - 14,
      durationMs: 560 + (i % 3) * 42
    });
  }
  return chunks;
}

export function sampleQuadraticBezier(
  x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, t: number
): ScreenPoint {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  return {
    x: inv * inv * x0 + 2 * inv * u * cx + u * u * x1,
    y: inv * inv * y0 + 2 * inv * u * cy + u * u * y1
  };
}

/**
 * Renders tactile flying golden Bells (with slot-machine chime + rolling Bell counter ticks)
 * and 3D miniature item figurines flying directly from their world/UI source into the Bag pill.
 */
export class RewardFlyOverlay {
  public readonly layer: HTMLDivElement;
  private bells: ActiveBellParticle[] = [];
  private items: ActiveItemParticle[] = [];
  private pendingBellDelta = 0;
  private lastKnownActualBells: number | null = null;
  private bellPulseTimer = 0;
  private bagPulseTimer = 0;

  constructor(parent: HTMLElement, private cb: RewardFlyCallbacks) {
    this.layer = document.createElement('div');
    this.layer.className = 'reward-fly-layer';
    this.layer.setAttribute('data-testid', 'reward-fly-layer');
    this.layer.innerHTML = BELL_DEFS_SVG;
    parent.appendChild(this.layer);
  }

  public getPendingBellDelta(): number {
    return this.pendingBellDelta;
  }

  public getDisplayedBells(actualBells: number): number {
    return Math.max(0, actualBells - this.pendingBellDelta);
  }

  public getActiveCounts() {
    return {
      bells: this.bells.length,
      items: this.items.length,
      pendingBellDelta: this.pendingBellDelta
    };
  }

  /** Seamlessly upgrades mid-air item miniatures if their 3D WebGL thumbnail finishes rendering in-flight! */
  public applyThumbnailReady(key: string, dataUrl: string): void {
    const imgs = this.layer.querySelectorAll<HTMLImageElement>(`img[data-thumb-key="${CSS.escape(key)}"]`);
    imgs.forEach((img) => {
      img.src = dataUrl;
      img.classList.add('loaded');
      img.closest('.flying-item-token')?.classList.add('has-3d');
    });
  }

  private getTargetCenter(el: HTMLElement | null, fallbackX: number, fallbackY: number): ScreenPoint {
    if (!el) return { x: fallbackX, y: fallbackY };
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { x: fallbackX, y: fallbackY };
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
  }

  public spawnBellGain(amount: number, origin: ScreenPoint): void {
    const chunks = computeBellBurstPlan(amount);
    if (chunks.length === 0) return;

    this.pendingBellDelta += Math.floor(amount);
    const target = this.getTargetCenter(this.cb.getBellsTargetEl(), window.innerWidth - 360, 32);

    chunks.forEach((chunk, idx) => {
      const el = document.createElement('div');
      el.className = 'flying-bell-coin';
      el.setAttribute('data-testid', 'flying-bell-coin');
      el.innerHTML = BELL_SVG;
      el.style.opacity = '0';
      this.layer.appendChild(el);

      const burstX = origin.x + chunk.scatterX;
      const burstY = origin.y + chunk.scatterY;
      // Graceful swooping arc curving gently upward/outward into the Bell counter
      const ctrlX = (burstX + target.x) * 0.5 + chunk.scatterX * 0.75;
      const ctrlY = Math.min(burstY, target.y) - 55 - (idx % 3) * 18;

      this.bells.push({
        el,
        value: chunk.value,
        stepIndex: idx,
        totalSteps: chunks.length,
        isFinal: idx === chunks.length - 1,
        totalBurstAmount: Math.floor(amount),
        elapsedMs: 0,
        delayMs: chunk.delayMs,
        durationMs: chunk.durationMs,
        startX: origin.x,
        startY: origin.y,
        burstX,
        burstY,
        ctrlX,
        ctrlY,
        spinDir: idx % 2 === 0 ? 1 : -1,
        launched: false
      });
    });
  }

  public spawnItemGain(
    itemId: string,
    qty: number,
    origin: ScreenPoint,
    thumbUrl: string | null,
    fallbackIcon: string
  ): void {
    const safeQty = Math.max(1, Math.floor(qty));
    const visualCount = Math.min(3, safeQty);
    const target = this.getTargetCenter(this.cb.getBagTargetEl(), window.innerWidth - 150, 32);

    for (let i = 0; i < visualCount; i++) {
      const el = document.createElement('div');
      el.className = `flying-item-token${thumbUrl ? ' has-3d' : ''}`;
      el.setAttribute('data-testid', 'flying-item-token');
      el.setAttribute('data-item-id', itemId);

      const badge = i === visualCount - 1 && safeQty > visualCount ? `<span class="fly-item-qty">×${safeQty}</span>` : '';
      const srcAttr = thumbUrl ? ` src="${thumbUrl}"` : '';
      const imgCls = thumbUrl ? ' loaded' : '';
      el.innerHTML = `<span class="fly-item-fallback" aria-hidden="true">${fallbackIcon}</span><img class="fly-item-img${imgCls}" data-thumb-key="item:${itemId}"${srcAttr} alt="" />${badge}`;
      el.style.opacity = '0';
      this.layer.appendChild(el);

      const spread = visualCount > 1 ? (i - (visualCount - 1) * 0.5) * 40 : 0;
      const apexX = origin.x + spread;
      const apexY = origin.y - 54 - i * 10;
      const ctrlX = (apexX + target.x) * 0.48 + spread * 0.4;
      const ctrlY = Math.min(apexY, target.y) - 68;

      this.items.push({
        el,
        qtyLabel: i === visualCount - 1 ? safeQty : 0,
        elapsedMs: 0,
        delayMs: i * 95,
        durationMs: 760,
        startX: origin.x,
        startY: origin.y,
        apexX,
        apexY,
        ctrlX,
        ctrlY,
        launched: false
      });
    }
  }

  private spawnSparkleBurst(x: number, y: number, color: string, count = 4): void {
    for (let i = 0; i < count; i++) {
      const pip = document.createElement('span');
      pip.className = 'reward-sparkle-pip';
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const dist = 16 + Math.random() * 14;
      pip.style.left = `${x}px`;
      pip.style.top = `${y}px`;
      pip.style.background = color;
      pip.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
      pip.style.setProperty('--dy', `${Math.sin(ang) * dist}px`);
      this.layer.appendChild(pip);
      window.setTimeout(() => pip.remove(), 340);
    }
  }

  private spawnFloatingGainTag(x: number, y: number, text: string, kind: 'bells' | 'bag'): void {
    const tag = document.createElement('div');
    tag.className = `reward-float-tag ${kind}`;
    tag.textContent = text;
    tag.style.left = `${x}px`;
    tag.style.top = `${y + 22}px`;
    this.layer.appendChild(tag);
    window.setTimeout(() => tag.remove(), 760);
  }

  private pulseTarget(el: HTMLElement | null, cls: string): void {
    if (!el) return;
    el.classList.remove(cls);
    // Force crisp reflow so rapid slot-machine ticks visibly re-trigger bounce!
    void el.offsetWidth;
    el.classList.add(cls);
  }

  public update(dtMs: number, actualBells: number): void {
    // If player spent Bells (or save reset), never let pendingBellDelta lag above actualBells!
    if (this.lastKnownActualBells !== null && actualBells < this.lastKnownActualBells) {
      this.pendingBellDelta = Math.min(this.pendingBellDelta, Math.max(0, actualBells));
    }
    this.lastKnownActualBells = actualBells;

    const clampedDt = Math.min(60, Math.max(0, dtMs));
    if (this.bellPulseTimer > 0) this.bellPulseTimer = Math.max(0, this.bellPulseTimer - clampedDt);
    if (this.bagPulseTimer > 0) this.bagPulseTimer = Math.max(0, this.bagPulseTimer - clampedDt);

    if (this.bells.length === 0 && this.items.length === 0) {
      if (this.pendingBellDelta !== 0) {
        this.pendingBellDelta = 0;
        this.cb.onUpdateDisplayedBells(actualBells);
      }
      return;
    }

    const bellEl = this.cb.getBellsTargetEl();
    const bellTarget = this.getTargetCenter(bellEl, window.innerWidth - 360, 32);

    for (let i = this.bells.length - 1; i >= 0; i--) {
      const b = this.bells[i];
      b.elapsedMs += clampedDt;
      if (b.elapsedMs < b.delayMs) continue;

      if (!b.launched) {
        b.launched = true;
        b.el.style.opacity = '1';
      }

      const activeMs = b.elapsedMs - b.delayMs;
      const p = Math.min(1, activeMs / b.durationMs);

      let x: number;
      let y: number;
      let scale: number;
      let rotDeg: number;

      if (p < 0.26) {
        // Phase 1: Juicy fountain burst popping out of the tree / rock / reward source!
        const u = p / 0.26;
        const ease = 1 - Math.pow(1 - u, 2.4);
        x = b.startX + (b.burstX - b.startX) * ease;
        y = b.startY + (b.burstY - b.startY) * ease - Math.sin(u * Math.PI) * 16;
        scale = 0.42 + ease * 0.72;
        rotDeg = u * 110 * b.spinDir;
      } else {
        // Phase 2: Accelerating sweeping Bezier flight right into the Bell Counter!
        const u = (p - 0.26) / 0.74;
        const ease = u * u * (2.2 - 1.2 * u);
        const pt = sampleQuadraticBezier(b.burstX, b.burstY, b.ctrlX, b.ctrlY, bellTarget.x, bellTarget.y, ease);
        x = pt.x;
        y = pt.y;
        scale = 1.14 - ease * 0.44;
        rotDeg = (110 + ease * 270) * b.spinDir;
      }

      b.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rotDeg.toFixed(1)}deg)`;

      if (p >= 1) {
        b.el.remove();
        this.bells.splice(i, 1);

        // Directly tick the live Bell Counter up + fire synced slot-machine coin chime!
        this.pendingBellDelta = Math.max(0, this.pendingBellDelta - b.value);
        this.cb.onUpdateDisplayedBells(this.getDisplayedBells(actualBells));
        this.cb.onBellTick(b.stepIndex, b.totalSteps);

        if (this.bellPulseTimer <= 0 || b.isFinal) {
          this.bellPulseTimer = 70;
          this.pulseTarget(bellEl, 'bells-coin-hit');
          this.spawnSparkleBurst(bellTarget.x, bellTarget.y, '#ffd84d', b.isFinal ? 6 : 3);
        }
        if (b.isFinal) {
          this.cb.onBellFinish();
          this.spawnFloatingGainTag(bellTarget.x, bellTarget.y, `+${b.totalBurstAmount.toLocaleString()} 🔔`, 'bells');
        }
      }
    }

    const bagEl = this.cb.getBagTargetEl();
    const bagTarget = this.getTargetCenter(bagEl, window.innerWidth - 150, 32);

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.elapsedMs += clampedDt;
      if (it.elapsedMs < it.delayMs) continue;

      if (!it.launched) {
        it.launched = true;
        it.el.style.opacity = '1';
        this.cb.onItemLaunch();
      }

      const activeMs = it.elapsedMs - it.delayMs;
      const p = Math.min(1, activeMs / it.durationMs);

      let x: number;
      let y: number;
      let scale: number;
      let rotDeg: number;

      if (p < 0.30) {
        // Phase 1: Proud spring pop-up so player clearly sees the 3D miniature item!
        const u = p / 0.30;
        const c1 = 1.70158;
        const pop = 1 + (c1 + 1) * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
        x = it.startX + (it.apexX - it.startX) * Math.min(1, u * 1.15);
        y = it.startY + (it.apexY - it.startY) * Math.min(1.06, pop);
        scale = 0.38 + pop * 0.74;
        rotDeg = Math.sin(u * Math.PI) * -9;
      } else if (p < 0.42) {
        // Phase 2: Brief expressive hang-time beat at apex for instant visual comprehension!
        const u = (p - 0.30) / 0.12;
        x = it.apexX;
        y = it.apexY - Math.sin(u * Math.PI) * 4;
        scale = 1.12 + Math.sin(u * Math.PI) * 0.05;
        rotDeg = Math.sin(u * Math.PI) * 5;
      } else {
        // Phase 3: Smooth curving swoosh right into the Bag pill!
        const u = (p - 0.42) / 0.58;
        const ease = u * u * (3 - 2 * u);
        const pt = sampleQuadraticBezier(it.apexX, it.apexY, it.ctrlX, it.ctrlY, bagTarget.x, bagTarget.y, ease);
        x = pt.x;
        y = pt.y;
        scale = 1.12 - ease * 0.58;
        rotDeg = ease * 14;
      }

      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rotDeg.toFixed(1)}deg)`;

      if (p >= 1) {
        it.el.remove();
        this.items.splice(i, 1);
        this.cb.onBagCatch();

        if (this.bagPulseTimer <= 0 || it.qtyLabel > 0) {
          this.bagPulseTimer = 85;
          this.pulseTarget(bagEl, 'bag-catch-pop');
          this.spawnSparkleBurst(bagTarget.x, bagTarget.y, '#84e3ad', 5);
        }
        if (it.qtyLabel > 0) {
          this.spawnFloatingGainTag(bagTarget.x, bagTarget.y, `+${it.qtyLabel}`, 'bag');
        }
      }
    }
  }
}
