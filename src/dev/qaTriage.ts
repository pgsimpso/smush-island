import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import { getVillagerDef } from '../data/villagers';
import type { MusicEngineSnapshot } from '../audio/types';
import type { WeatherKind } from '../game/clock';
import type { GameEngine } from '../game/engine';
import { HOME_STATION_COORDS, type GameEvent } from '../game/worldMap';
import type { InputContextState, InputScheme } from '../ui/inputPrompts';
import type { ActiveModal } from '../ui/HudController';

export interface QaTriageDeps {
  root: HTMLElement;
  engine: GameEngine;
  requestScreenshot: (cb: (dataUrl: string) => void) => void;
  getWeather: () => WeatherKind;
  getMusicState: () => MusicEngineSnapshot;
  getPerfStats: () => Record<string, unknown>;
  getInputSnapshot: () => {
    contextState: InputContextState;
    inputScheme: InputScheme;
    activeModal: ActiveModal;
    radialKind: string | null;
    dialogueOpen: boolean;
    placementActive: boolean;
  };
  pushToast: (msg: string, tone?: 'info' | 'success' | 'warn') => void;
}

interface NearestEntity {
  id: string;
  kind: 'villager' | 'visitor' | 'critter' | 'station' | 'furniture';
  name: string;
  dist: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Dev-only Backquote (`) / F9 Cozy-Feel Triage Loop:
 * pauses live gameplay, prompts for a 1-line feel note, captures a synchronous post-render PNG
 * + complete Smush Island telemetry snapshot, and persists to `qa-dumps/session.jsonl`.
 */
export class QaTriageController {
  private open = false;
  private saving = false;
  private overlayEl: HTMLDivElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private statusEl: HTMLDivElement | null = null;
  private ringLog: string[] = [];
  private origWarn: typeof console.warn | null = null;
  private origError: typeof console.error | null = null;
  private abort = new AbortController();

  constructor(private deps: QaTriageDeps) {
    this.installConsoleTap();
    window.addEventListener('keydown', this.onKeyDown, { capture: true, signal: this.abort.signal });
  }

  public isPaused(): boolean {
    return this.open;
  }

  public recordEvent(ev: GameEvent): void {
    const t = new Date().toISOString().slice(11, 19);
    const summary =
      ev.type === 'toast' ? `toast(${ev.tone}): ${ev.message}`
        : ev.type === 'dialogue' ? `dialogue(${ev.villagerName}): ${ev.text.slice(0, 60)}`
          : ev.type === 'open_panel' ? `open_panel(${ev.panel})`
            : ev.type === 'bells_gained' ? `bells_gained(+${ev.amount})`
              : ev.type === 'item_gained' ? `item_gained(${ev.itemId} x${ev.qty})`
                : ev.type === 'sfx' ? `sfx(${ev.name})`
                  : ev.type === 'step_foley' ? `step_foley(${ev.material})`
                    : ev.type === 'chat_bubble' ? `chat(${ev.text})`
                      : `${ev.type}`;
    this.pushLog(`[${t}] ${summary}`);
  }

  public getRecentLogs(): string[] {
    return [...this.ringLog];
  }

  public openPrompt(): void {
    if (this.open) return;
    this.open = true;
    const wrap = document.createElement('div');
    wrap.id = 'qa-triage-overlay';
    wrap.setAttribute('data-testid', 'qa-triage-overlay');
    wrap.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:99999',
      'background:rgba(43,34,26,0.34)', 'backdrop-filter:blur(4px)',
      'display:flex', 'align-items:flex-start', 'justify-content:center',
      'padding-top:16vh', 'font-family:var(--font-round, system-ui, sans-serif)'
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(620px, 92vw)', 'background:#fffaf0', 'color:#463529',
      'border-radius:26px', 'padding:20px 24px',
      'display:flex', 'flex-direction:column', 'gap:10px'
    ].join(';');

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:15px;';
    head.innerHTML = `<span>🐾 Cozy-Feel Triage Dump <span style="opacity:0.65;font-weight:700;font-size:12px">(PAUSED)</span></span><span style="opacity:0.65;font-size:12px">Enter Save • Esc Cancel</span>`;

    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'qa-triage-input';
    input.setAttribute('data-testid', 'qa-triage-input');
    input.placeholder = '1-line feel note (e.g. "fishing bobber feels too fast" or "night clock contrast low")...';
    input.autocomplete = 'off';
    input.style.cssText = [
      'width:100%', 'box-sizing:border-box', 'padding:11px 14px',
      'border-radius:14px', 'border:2px solid #7c5e44', 'background:#ffffff',
      'color:#2e2118', 'font:700 14px/1.3 var(--font-round, system-ui, sans-serif)'
    ].join(';');

    const status = document.createElement('div');
    status.style.cssText = 'font-size:12px;font-weight:700;color:#7a6552;';
    const p = this.deps.engine.state.player;
    status.textContent = `Scene: ${p.scene} @ (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) • Tool: ${p.equippedTool ?? 'none'} • Appends to qa-dumps/session.jsonl`;

    card.append(head, input, status);
    wrap.appendChild(card);
    wrap.addEventListener('click', (ev) => {
      if (ev.target === wrap && !this.saving) this.closePrompt();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        if (!this.saving) this.closePrompt();
      } else if (ev.code === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        void this.submitNote(input.value.trim());
      }
    });

    this.deps.root.appendChild(wrap);
    this.overlayEl = wrap;
    this.inputEl = input;
    this.statusEl = status;
    window.setTimeout(() => input.focus(), 10);
  }

  public closePrompt(): void {
    if (!this.open) return;
    this.open = false;
    this.saving = false;
    this.overlayEl?.remove();
    this.overlayEl = null;
    this.inputEl = null;
    this.statusEl = null;
  }

  public dispose(): void {
    this.closePrompt();
    this.abort.abort();
    if (this.origWarn) console.warn = this.origWarn;
    if (this.origError) console.error = this.origError;
  }

  private pushLog(line: string): void {
    this.ringLog.push(line);
    if (this.ringLog.length > 25) this.ringLog.shift();
  }

  private installConsoleTap(): void {
    this.origWarn = console.warn.bind(console);
    this.origError = console.error.bind(console);
    console.warn = (...args: unknown[]) => {
      this.pushLog(`[WARN] ${args.map((a) => String(a)).join(' ').slice(0, 140)}`);
      this.origWarn?.(...args);
    };
    console.error = (...args: unknown[]) => {
      this.pushLog(`[ERR] ${args.map((a) => String(a)).join(' ').slice(0, 140)}`);
      this.origError?.(...args);
    };
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat) return;
    const isHotkey = ev.code === 'Backquote' || ev.code === 'F9';
    if (!isHotkey) return;
    const active = document.activeElement as HTMLElement | null;
    const typingElsewhere =
      !this.open &&
      active &&
      /INPUT|TEXTAREA|SELECT/.test(active.tagName);
    if (typingElsewhere && ev.code === 'Backquote') return;

    ev.preventDefault();
    ev.stopPropagation();
    if (this.open) {
      if (!this.saving) this.closePrompt();
    } else {
      this.openPrompt();
    }
  };

  private collectNearestEntities(): NearestEntity[] {
    const e = this.deps.engine;
    const st = e.state;
    const p = st.player;
    const world = e.getWorldView();
    const list: NearestEntity[] = [];
    const pushIf = (item: Omit<NearestEntity, 'dist'>) => {
      const dist = Math.hypot(item.x - p.x, item.z - p.z);
      list.push({ ...item, dist: Number(dist.toFixed(2)) });
    };

    if (p.scene === 'island') {
      for (const v of world.villagers) {
        const def = getVillagerDef(v.id);
        const rec = st.recruitedVillagers.find((r) => r.id === v.id);
        const exp = world.npcDefs.get(v.id);
        pushIf({
          id: v.id,
          kind: 'villager',
          name: def?.name ?? rec?.name ?? exp?.name ?? v.id,
          x: Number(v.x.toFixed(2)),
          y: Number(v.y.toFixed(2)),
          z: Number(v.z.toFixed(2))
        });
      }
      const vis = e.getActiveVisitor();
      if (vis && world.isHome) {
        pushIf({
          id: vis.id,
          kind: 'visitor',
          name: `${vis.name} (${vis.title})`,
          x: vis.spotX,
          y: 0,
          z: vis.spotZ
        });
      }
      for (const c of world.critters) {
        pushIf({
          id: c.uid,
          kind: 'critter',
          name: CRITTERS_BY_ID[c.critterId]?.name ?? c.critterId,
          x: Number(c.x.toFixed(2)),
          y: Number(c.y.toFixed(2)),
          z: Number(c.z.toFixed(2))
        });
      }
      if (world.isHome) {
        pushIf({ id: 'station_mailbox', kind: 'station', name: 'Doghouse Mailbox', x: HOME_STATION_COORDS.mailbox.x, y: 0, z: HOME_STATION_COORDS.mailbox.z });
        pushIf({ id: 'station_workbench', kind: 'station', name: 'Outdoor DIY Workbench', x: HOME_STATION_COORDS.workbench.x, y: 0, z: HOME_STATION_COORDS.workbench.z });
        pushIf({ id: 'station_kiosk', kind: 'station', name: 'Pug Stop Kiosk', x: HOME_STATION_COORDS.kiosk.x, y: 0, z: HOME_STATION_COORDS.kiosk.z });
      }
    }
    for (const f of e.getActivePlacedFurniture()) {
      if (f.scene !== p.scene) continue;
      pushIf({
        id: f.uid,
        kind: 'furniture',
        name: FURNITURE_BY_ID[f.furnitureId]?.name ?? f.furnitureId,
        x: f.x + 0.5,
        y: 0,
        z: f.z + 0.5
      });
    }

    list.sort((a, b) => a.dist - b.dist);
    return list.slice(0, 3);
  }

  private async submitNote(note: string): Promise<void> {
    if (this.saving) return;
    if (!note) {
      if (this.statusEl) this.statusEl.textContent = 'Type a short 1-line note before pressing Enter (or Esc to cancel).';
      return;
    }
    this.saving = true;
    if (this.inputEl) this.inputEl.disabled = true;
    if (this.statusEl) this.statusEl.textContent = 'Capturing WebGL frame & writing qa-dumps/session.jsonl...';

    // Temporarily hide overlay during synchronous post-render screenshot so the note dialog never obscures the frame!
    if (this.overlayEl) this.overlayEl.style.visibility = 'hidden';

    const pngDataUrl = await new Promise<string>((resolve) => {
      const fallbackTimer = window.setTimeout(() => resolve(''), 1500);
      this.deps.requestScreenshot((url) => {
        window.clearTimeout(fallbackTimer);
        resolve(url);
      });
    });

    const e = this.deps.engine;
    const st = e.state;
    const p = st.player;
    const time = e.getTimeInfo();
    const storage = e.getStorageStats();
    const timestamp = new Date().toISOString();

    const entry = {
      note,
      player: {
        scene: p.scene,
        currentIslandId: st.currentIslandId,
        x: Number(p.x.toFixed(3)),
        y: Number(p.y.toFixed(3)),
        z: Number(p.z.toFixed(3)),
        yaw: Number(p.yaw.toFixed(3)),
        breedId: p.breedId,
        coatId: p.coatId,
        equippedTool: p.equippedTool,
        toolStatus: st.toolStatus,
        animState: p.animState,
        swimming: e.isPlayerSwimming(),
        zenRaking: e.isZenRaking(),
        activeTerraformTool: st.terraforming.activeTool
      },
      input: this.deps.getInputSnapshot(),
      economy: {
        bells: st.bells,
        miles: st.taskManager.miles,
        homeTier: st.homeTier,
        inventory: { ...st.inventory },
        storageUsed: storage.used,
        storageCapacity: storage.capacity
      },
      world: {
        clockTime: time.formattedTime,
        formattedDate: time.formattedDate,
        season: time.season,
        weather: this.deps.getWeather(),
        activeRecordId: st.activeRecordId,
        musicState: this.deps.getMusicState(),
        perf: this.deps.getPerfStats()
      },
      nearestEntities: this.collectNearestEntities(),
      recentLog: this.getRecentLogs()
    };

    try {
      const resp = await fetch('/__qa_dump', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timestamp, pngDataUrl, entry })
      });
      const json = (await resp.json()) as { ok?: boolean; count?: number; screenshot?: string };
      this.closePrompt();
      if (json.ok) {
        this.deps.pushToast(`📝 Saved triage dump #${json.count ?? '?'} (${json.screenshot ?? 'qa-dumps'})`, 'success');
      } else {
        this.deps.pushToast('⚠️ Failed to write qa-dumps/session.jsonl', 'warn');
      }
    } catch {
      this.closePrompt();
      this.deps.pushToast('⚠️ Triage dump endpoint unavailable (dev server only)', 'warn');
    }
  }
}
