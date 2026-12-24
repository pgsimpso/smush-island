import * as THREE from 'three';
import { getBreedConfig, getCoatVariant } from '../data/breeds';
import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import { getActiveHoliday } from '../data/holidays';
import { TOOLS_BY_ID, WORLD_ASSETS } from '../data/items';
import type { AccessoryId, BreedId, SeasonKind, ToolId } from '../data/types';
import { getVillagerDef } from '../data/villagers';
import { VISITORS_BY_ID } from '../data/visitors';
import type { GameTimeInfo, WeatherKind } from '../game/clock';
import type { ActiveWorldView } from '../game/engine';
import { INTERIOR_STATIONS } from '../game/engine';
import { resolveFlowerPhenotype, type PlantedFlower } from '../game/flowers';
import { PATTERN_PALETTE, PATTERN_SIZE, type CustomPattern } from '../game/patterns';
import { canPlaceFurniture, getRotatedFootprint } from '../game/placement';
import type { SurfaceMaterialKind } from '../game/surfaceMaterial';
import { computeAutotiledPaths, type TerraformingState } from '../game/terraforming';
import {
  CLIFF_ELEVATION, getElevationOnGrid, HOME_STATION_COORDS, HOUSE_DEPTH, HOUSE_WIDTH, ISLAND_BUILDINGS,
  isIndoorScene, MUSEUM_DEPTH, MUSEUM_WIDTH, SHOP_DEPTH, SHOP_WIDTH, TENT_DEPTH, TENT_WIDTH,
  type CharacterAnimState, type FishingState, type GameState, type Rotation90, type SceneId, type SfxName, type ToolActionKind
} from '../game/worldMap';
import { HOME_ZEN_GARDEN, HOME_ZEN_STONES } from '../game/zenGarden';
import { AssetManager, type LoadedAssetHandle } from './AssetManager';
import {
  animateProceduralDog, buildHeldToolMesh, buildProceduralCritter, buildProceduralDog, buildProceduralFurniture,
  buildProp, buildTreeMesh, makeMat, setDogHeldTool, type ProceduralDogRig
} from './builders';
import { buildInteriorRooms, type InteriorRoomsHandle } from './interiors';
import { InstancedPropGroup, type PropCullContext, type PropTransform } from './InstancedPropBatcher';
import {
  createStudioEnvironments,
  createUnifiedPostProcessing,
  GRAPHICS_QUALITY_PRESETS,
  GRAPHICS_QUALITY_STORAGE_KEY,
  readInitialGraphicsQuality,
  snapDirectionalShadowToTexelGrid,
  type GraphicsQualityTier,
  type StudioEnvironmentSet,
  type UnifiedPostProcessing
} from '../graphics/postProcessing';
import { getMacroFeltTextures, setMacroFeltAnisotropy } from './feltFur';
import { disposeDynamicEntity } from './meshOptimizer';
import { NetRagdollSimulator } from './netPhysics';
import { isPlayerOccludedIn3D } from './playerOcclusion';
import {
  buildCampfireFx, buildChimneySmokeEmitter, buildFeltMeadowFoliage, buildStopMotionWater,
  buildWaterCritterRipples, buildWeatherParticles,
  type CampfireFxHandle, type ChimneySmokeHandle, type FeltMeadowHandle,
  type StopMotionWaterHandle, type WaterRippleHandle, type WeatherParticlesHandle
} from './stopMotionEffects';
import { buildSculptedIslandTerrain, type SculptedTerrainHandle } from './sculptedTerrain';
import { ThumbnailRenderer } from './ThumbnailRenderer';
import {
  applyProceduralDogToolPose,
  applyProceduralZenRakePose,
  applySeatedDogPose,
  applySeatedProceduralDogPose,
  applySpecializedToolAnimation,
  applyZenRakeDragAnimation,
  computeFishingBobberPosition,
  updateCurvedFishingLine,
  ZenTrailingRakeSolver
} from './toolAnimations';
import { WoolBurstSystem, type WoolBurstKind } from './woolBursts';
import {
  buildArticulatedTrailingZenRake,
  buildHomeZenGardenVisuals,
  type ArticulatedTrailingZenRake,
  type ZenGardenVisualHandle
} from './zenGardenVisuals';

export interface PlacementPreviewState { furnitureId: string; x: number; z: number; rotation: Rotation90; valid: boolean; }

const OSC: Record<string, OscillatorType> = { s: 'sine', t: 'triangle', q: 'square' };
const SFX: Record<SfxName, [number, number, number, string, number, number?][]> = {
  ui_click: [[540, 720, 0.048, 's', 0.08]],
  ui_pop: [[420, 780, 0.055, 's', 0.095], [760, 920, 0.035, 't', 0.05, 0.03]],
  ui_page: [[290, 480, 0.045, 't', 0.06], [520, 380, 0.04, 's', 0.045, 0.035]],
  ui_stamp: [[175, 110, 0.075, 't', 0.13], [587, 880, 0.11, 's', 0.11, 0.045], [1174, 1174, 0.16, 's', 0.09, 0.10]],
  ui_phone_open: [[440, 587, 0.055, 't', 0.09], [659, 880, 0.085, 's', 0.10, 0.055]],
  ui_phone_close: [[698, 523, 0.055, 't', 0.085], [440, 349, 0.075, 's', 0.08, 0.05]],
  cast: [[420, 210, 0.16, 't', 0.11], [280, 520, 0.08, 's', 0.08, 0.18]],
  nibble: [[360, 440, 0.07, 's', 0.09]], bite: [[520, 880, 0.12, 't', 0.16], [880, 1040, 0.1, 's', 0.14, 0.1]],
  catch: [[523, 523, 0.09, 't', 0.12], [659, 659, 0.09, 't', 0.12, 0.09], [784, 784, 0.11, 't', 0.13, 0.18], [1046, 1046, 0.22, 's', 0.14, 0.28]],
  net_swing: [[320, 600, 0.12, 's', 0.09]], dig: [[180, 95, 0.11, 't', 0.14]], chop: [[240, 120, 0.09, 'q', 0.07]],
  water_pour: [[680, 960, 0.09, 's', 0.06], [880, 1180, 0.09, 's', 0.055, 0.08], [760, 1080, 0.11, 's', 0.05, 0.16]],
  terraform: [[190, 110, 0.12, 't', 0.15], [320, 460, 0.09, 's', 0.09, 0.09]],
  craft_done: [[523, 523, 0.08, 't', 0.11], [659, 659, 0.08, 't', 0.11, 0.08], [784, 1046, 0.18, 's', 0.13, 0.16]],
  shake: [[300, 390, 0.06, 't', 0.08], [390, 320, 0.07, 't', 0.08, 0.06]], place: [[280, 420, 0.09, 't', 0.12]],
  pickup: [[420, 560, 0.08, 's', 0.1]], coin: [[784, 784, 0.07, 's', 0.1], [1175, 1175, 0.16, 's', 0.11, 0.07]],
  fanfare: [[523, 523, 0.1, 't', 0.12], [659, 659, 0.1, 't', 0.12, 0.1], [784, 784, 0.1, 't', 0.12, 0.2], [1046, 1046, 0.3, 's', 0.15, 0.3]],
  door: [[340, 460, 0.12, 't', 0.1], [460, 580, 0.12, 's', 0.09, 0.12]], talk: [[420, 510, 0.05, 's', 0.08], [510, 460, 0.06, 's', 0.07, 0.06]],
  note_0: [[523, 523, 0.34, 't', 0.14], [1046, 1046, 0.24, 's', 0.06, 0.01]],
  note_1: [[587, 587, 0.34, 't', 0.14], [1174, 1174, 0.24, 's', 0.06, 0.01]],
  note_2: [[659, 659, 0.34, 't', 0.14], [1318, 1318, 0.24, 's', 0.06, 0.01]],
  note_3: [[784, 784, 0.36, 't', 0.14], [1568, 1568, 0.24, 's', 0.06, 0.01]],
  note_4: [[880, 880, 0.38, 't', 0.15], [1760, 1760, 0.26, 's', 0.06, 0.01]],
  puzzle_fail: [[330, 260, 0.16, 't', 0.12], [240, 196, 0.22, 't', 0.11, 0.14]],
  boulder_push: [[145, 95, 0.15, 't', 0.14], [110, 82, 0.12, 's', 0.09, 0.07]],
  plate_lock: [[440, 440, 0.09, 't', 0.13], [659, 659, 0.14, 't', 0.14, 0.07], [880, 880, 0.22, 's', 0.13, 0.15]],
  gacha_spin: [[360, 480, 0.07, 't', 0.1], [480, 620, 0.07, 't', 0.1, 0.08], [620, 780, 0.08, 't', 0.11, 0.16], [988, 1318, 0.22, 's', 0.14, 0.26]],
  bark_joy: [[480, 720, 0.08, 't', 0.14], [620, 920, 0.1, 't', 0.14, 0.09]],
  radar_ping: [[880, 1080, 0.07, 's', 0.07]],
  slot_bell_tick: [[1318, 1318, 0.08, 's', 0.11], [2637, 2637, 0.05, 't', 0.045]],
  slot_bell_finish: [[1568, 1568, 0.11, 's', 0.13], [2093, 2093, 0.22, 's', 0.14, 0.065], [3136, 3136, 0.18, 't', 0.05, 0.07]],
  item_fly_pop: [[390, 740, 0.068, 's', 0.095]],
  bag_catch: [[587, 880, 0.075, 't', 0.105], [1174, 1174, 0.06, 's', 0.05, 0.03]],
  zen_rake: [],
  zen_sweep: [],
  zen_bamboo: [[410, 265, 0.095, 't', 0.14], [1180, 740, 0.025, 's', 0.09], [285, 210, 0.11, 's', 0.08, 0.02]],
  zen_chime: [[528, 528, 0.62, 's', 0.12], [792, 792, 0.48, 's', 0.065, 0.015], [1056, 1056, 0.36, 't', 0.035, 0.02]]
};

const SLOT_BELL_SCALE = [880, 987.77, 1108.73, 1318.51, 1479.98, 1760, 1975.53, 2217.46, 2637.02] as const;

export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private crackleCd = 0.15;
  private noiseBuf: AudioBuffer | null = null;
  public toggleMute = () => (this.muted = !this.muted);
  public unlock() {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) { this.ctx ??= new Ctx(); if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {}); }
    } catch {
      /* Ignore blocked Web Audio contexts */
    }
  }
  public play(name: SfxName) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (name === 'zen_rake' || name === 'zen_sweep') {
      this.playZenSandBrush(name === 'zen_sweep');
      return;
    }
    for (const [f0, f1, dur, tp, vol, d = 0] of SFX[name]) {
      const t = now + d, osc = this.ctx.createOscillator(), g = this.ctx.createGain();
      osc.type = OSC[tp]; osc.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.ctx.destination); osc.start(t); osc.stop(t + dur + 0.02);
    }
  }

  /**
   * Joyful ascending brass slot-machine payout chime played as each individual flying Bell
   * clinks directly into the Bell Counter!
   */
  private playZenSandBrush(isWideSweep: boolean) {
    if (!this.ctx) return;
    const dur = isWideSweep ? 0.36 : 0.16;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Soft pink-tinted dry gravel/sand grain noise
      const white = Math.random() * 2 - 1;
      last = last * 0.62 + white * 0.38;
      const env = Math.sin((i / len) * Math.PI);
      data[i] = last * env;
    }
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(isWideSweep ? 1050 : 1380 + Math.random() * 260, now);
    if (isWideSweep) filt.frequency.exponentialRampToValueAtTime(1920, now + dur);
    filt.Q.setValueAtTime(isWideSweep ? 1.1 : 1.65, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isWideSweep ? 0.085 : 0.068, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
    src.start(now); src.stop(now + dur + 0.02);
  }

  public playSlotBellTick(stepIndex: number, totalSteps: number) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const denom = Math.max(1, totalSteps - 1);
    const scaleIdx = Math.min(
      SLOT_BELL_SCALE.length - 1,
      Math.floor((Math.max(0, stepIndex) / denom) * (SLOT_BELL_SCALE.length - 1))
    );
    const baseFreq = SLOT_BELL_SCALE[scaleIdx] * (1 + (stepIndex % 2) * 0.008);

    // 1. Bright brass jingle-bell fundamental
    const o1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(baseFreq, now);
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.115, now + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    o1.connect(g1); g1.connect(this.ctx.destination);
    o1.start(now); o1.stop(now + 0.125);

    // 2. Metallic bell shimmer overtone (classic 2.756x brass partial)
    const o2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(Math.min(7200, baseFreq * 2.756), now);
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(0.036, now + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    o2.connect(g2); g2.connect(this.ctx.destination);
    o2.start(now); o2.stop(now + 0.065);

    // 3. Tactile slot-tray brass coin clink transient
    const o3 = this.ctx.createOscillator();
    const g3 = this.ctx.createGain();
    o3.type = 'triangle';
    o3.frequency.setValueAtTime(2550 + scaleIdx * 120, now);
    o3.frequency.exponentialRampToValueAtTime(1480, now + 0.02);
    g3.gain.setValueAtTime(0.0001, now);
    g3.gain.linearRampToValueAtTime(0.055, now + 0.002);
    g3.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    o3.connect(g3); g3.connect(this.ctx.destination);
    o3.start(now); o3.stop(now + 0.028);
  }

  public playSlotBellFinish() {
    this.play('slot_bell_finish');
  }

  public playItemFlyPop() {
    this.play('item_fly_pop');
  }

  public playBagCatch() {
    this.play('bag_catch');
  }

  /** Per-surface procedural Web Audio footstep foley (grass, sand, zen_sand, stone, wood, water). */
  public playStepFoley(material: SurfaceMaterialKind) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    if (material === 'wood' || material === 'stone') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = material === 'wood' ? 'triangle' : 'sine';
      const f0 = (material === 'wood' ? 195 : 540) * pitchJitter;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(60, f0 * 0.45), now + 0.048);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(material === 'wood' ? 0.062 : 0.048, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.065);
      return;
    }

    // Soft filtered noise grain burst for grass, sand, zen_sand, or splashy water!
    const dur = material === 'water' ? 0.095 : 0.058;
    const len = Math.max(64, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      lp = lp * 0.55 + w * 0.45;
      data[i] = lp * Math.sin((i / len) * Math.PI);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    const baseHz =
      material === 'water' ? 920
        : material === 'zen_sand' ? 1680
          : material === 'sand' ? 1420
            : 760;
    filt.frequency.setValueAtTime(baseHz * pitchJitter, now);
    filt.Q.setValueAtTime(material === 'water' ? 0.9 : 1.4, now);
    const g = this.ctx.createGain();
    const vol = material === 'water' ? 0.065 : material === 'grass' ? 0.036 : 0.046;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
    src.start(now); src.stop(now + dur + 0.02);
  }
  public updateAmbience(campfireProximity: number, dt: number) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || campfireProximity <= 0.02) return;
    this.crackleCd -= dt;
    if (this.crackleCd > 0) return;
    this.crackleCd = 0.09 + Math.random() * 0.28;

    if (!this.noiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.045);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1100 + Math.random() * 2600, now);
    filt.Q.setValueAtTime(2.6 + Math.random() * 3.0, now);
    const g = this.ctx.createGain();
    const peak = (0.018 + Math.random() * 0.032) * campfireProximity * campfireProximity;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    src.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
    src.start(now); src.stop(now + 0.042);
  }
}

export const PHOTO_FILTERS = [
  { id: 'crisp_daylight', label: '☀️ Crisp Daylight', css: '' },
  { id: 'warm_felt', label: '🧶 Warm Felt', css: 'saturate(1.16) contrast(1.03) brightness(1.03)' },
  { id: 'north_pole_polaroid', label: '❄️ North Pole Polaroid', css: 'contrast(1.08) brightness(1.06) saturate(0.92) hue-rotate(-6deg)' },
  { id: 'cozy_sepia', label: '🎞️ Cozy Sepia', css: 'sepia(0.28) saturate(1.12) contrast(1.04)' }
] as const;

export type PhotoFilterId = (typeof PHOTO_FILTERS)[number]['id'];

export function shouldWearFestiveSantaHat(
  holidayId: string | null,
  season: SeasonKind,
  weather: WeatherKind
): boolean {
  return holidayId === 'winter_gift_exchange' || (season === 'winter' && weather === 'snow');
}

interface CharVis {
  handle: LoadedAssetHandle;
  rig: ProceduralDogRig | null;
  key: string;
  sweaterKey?: string;
  occlusionAttached?: boolean;
  occlusionMeshes?: THREE.SkinnedMesh[];
  santaHat?: THREE.Group;
}
const aPath = (id: string) => WORLD_ASSETS.find((a) => a.id === id)?.modelPath ?? `/assets/models/props/${id}.glb`;

let sharedChallengeRingGeo: THREE.BufferGeometry | null = null;
let sharedStarBeamGeo: THREE.BufferGeometry | null = null;
let sharedSantaConeGeo: THREE.BufferGeometry | null = null;
let sharedSantaBrimGeo: THREE.BufferGeometry | null = null;
let sharedSantaPomGeo: THREE.BufferGeometry | null = null;
let sharedSantaRedMat: THREE.MeshPhysicalMaterial | null = null;
let sharedSantaTrimMat: THREE.MeshPhysicalMaterial | null = null;

export function createFeltSantaHatGroup(): THREE.Group {
  sharedSantaConeGeo ??= new THREE.ConeGeometry(0.165, 0.30, 12);
  sharedSantaBrimGeo ??= new THREE.TorusGeometry(0.155, 0.044, 8, 16);
  sharedSantaPomGeo ??= new THREE.SphereGeometry(0.052, 8, 8);
  sharedSantaRedMat ??= new THREE.MeshPhysicalMaterial({
    color: '#d94545',
    roughness: 0.92,
    metalness: 0,
    sheen: 0.72,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color('#ffd6d6')
  });
  sharedSantaTrimMat ??= new THREE.MeshPhysicalMaterial({
    color: '#fff8eb',
    roughness: 0.95,
    metalness: 0,
    sheen: 0.85,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#ffffff')
  });
  const hat = new THREE.Group();
  hat.name = 'santa_hat';
  const brim = new THREE.Mesh(sharedSantaBrimGeo, sharedSantaTrimMat);
  brim.rotation.x = Math.PI * 0.5;
  brim.position.y = 0.015;
  brim.castShadow = true;
  const cone = new THREE.Mesh(sharedSantaConeGeo, sharedSantaRedMat);
  cone.position.y = 0.165;
  cone.castShadow = true;
  const pom = new THREE.Mesh(sharedSantaPomGeo, sharedSantaTrimMat);
  pom.position.set(0.02, 0.32, -0.02);
  pom.castShadow = true;
  hat.add(brim, cone, pom);
  return hat;
}

let activeWorldRendererInstance: WorldRenderer | null = null;
export function getActiveWorldRenderer(): WorldRenderer | null {
  return activeWorldRendererInstance;
}

const syncActiveKeys = new Set<string>();
function syncPool<T, V extends { root: THREE.Object3D }>(
  map: Map<string, V>,
  items: readonly T[],
  keyOf: (t: T) => string,
  create: (t: T) => V | null,
  update?: (t: T, v: V) => void,
  onRemove?: (v: V) => void
) {
  syncActiveKeys.clear();
  for (let i = 0; i < items.length; i++) syncActiveKeys.add(keyOf(items[i]));
  for (const [k, v] of map) {
    if (!syncActiveKeys.has(k)) {
      onRemove?.(v);
      disposeDynamicEntity(v.root);
      v.root.parent?.remove(v.root);
      map.delete(k);
    }
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const k = keyOf(it); let v = map.get(k);
    if (!v) { const b = create(it); if (!b) continue; map.set(k, b); v = b; }
    update?.(it, v);
  }
}

export interface RendererPerfStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  islandId: string;
  quality: GraphicsQualityTier;
  zenSand?: {
    gridCells: number;
    activeCells: number;
    activeGrains: number;
    totalSandVolume: number;
    maxDepthMeters: number;
    minOpenDepthMeters: number;
  };
}

export class WorldRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly assetManager = new AssetManager();

  private islandRoot = new THREE.Group();
  private islandTerrainGroup = new THREE.Group();
  private islandStaticGroup = new THREE.Group();
  private puzzleOverlayGroup = new THREE.Group();
  private pathOverlayGroup = new THREE.Group();
  private flowerGroup = new THREE.Group();
  private dailyWorldGroup = new THREE.Group();
  private interiors!: InteriorRoomsHandle;
  private bursts = new WoolBurstSystem(56);
  private stepDustTimer = 0;
  private rayIsland: THREE.Object3D[] = [];

  private sun = new THREE.DirectionalLight('#fff0c8', 1.92);
  private rim = new THREE.DirectionalLight('#ffe0a6', 0.44);
  private hemi = new THREE.HemisphereLight('#8ed8ff', '#5ca842', 0.62);
  private postFx: UnifiedPostProcessing | null = null;
  private studioEnvs: StudioEnvironmentSet | null = null;
  private maxAnisotropy = 1;
  private graphicsQuality: GraphicsQualityTier = readInitialGraphicsQuality();
  private shadowMapSize = GRAPHICS_QUALITY_PRESETS[this.graphicsQuality].shadowMapSize;
  private thumbs: ThumbnailRenderer;
  private woolMotes: THREE.Points;
  private stars: THREE.Points;
  private nightWins: THREE.MeshStandardMaterial[] = [];
  private feltMottleTex: THREE.Texture | null = null;
  private feltNormalTex: THREE.Texture | null = null;

  private waterFx: StopMotionWaterHandle | null = null;
  private meadowFx: FeltMeadowHandle | null = null;
  private terrainFx: SculptedTerrainHandle | null = null;
  private zenGardenFx: ZenGardenVisualHandle | null = null;
  private zenTrailingRake: ArticulatedTrailingZenRake | null = null;
  private zenTrailingSolver = new ZenTrailingRakeSolver(1.06);
  private rakeGripWorldTmp = new THREE.Vector3();
  private chimneySmoke: ChimneySmokeHandle | null = null;
  private weatherFx: WeatherParticlesHandle;

  // Permanent fixed-size PointLight pool directly on `this.scene`:
  // NUM_POINT_LIGHTS is ALWAYS 8 so picking up star shards, lighting lanterns, placing lamps,
  // entering the house, or hopping islands NEVER triggers synchronous WebGL shader recompiles!
  private static readonly POINT_LIGHT_POOL_SIZE = 8;
  // Ground distance covered per 1 complete 2-step `walk` cycle so footsteps track terrain with zero ice-skating!
  private static readonly STRIDE_METERS_PER_CYCLE = 1.22;
  private pointLightPool: THREE.PointLight[] = [];
  private lightEmitters: Array<{ x: number; y: number; z: number; color: string; intensity: number; distance: number; decay: number; distSq: number }> = [];

  // Reusable scratch math/sky objects to avoid per-frame GC allocations
  private skyBgColor = new THREE.Color('#5cc4ff');
  private skyFog = new THREE.FogExp2('#5cc4ff', 0.0050);
  private sunColTmp = new THREE.Color('#fff1cc');
  private readonly cNightSky = new THREE.Color('#182854');
  private readonly cNightSun = new THREE.Color('#8cb2ff');
  private readonly cDawn = new THREE.Color('#ff9d66');
  private readonly cDay = new THREE.Color('#5cc4ff');
  private readonly cSet = new THREE.Color('#f27246');
  private readonly cRainSky = new THREE.Color('#6f96b8');
  private readonly cSnowSky = new THREE.Color('#d8e6f5');
  private readonly cHemiSkyDay = new THREE.Color('#8ed8ff');
  private readonly cHemiSkyDawn = new THREE.Color('#ffbe88');
  private readonly cHemiSkyDusk = new THREE.Color('#ff9a68');
  private readonly cHemiSkyNight = new THREE.Color('#28447e');
  private readonly cHemiGroundDay = new THREE.Color('#5ca842');
  private readonly cHemiGroundNight = new THREE.Color('#192838');
  private readonly cHemiSkyIndoor = new THREE.Color('#ffe8c4');
  private readonly cHemiGroundIndoor = new THREE.Color('#7a5b40');
  private readonly cRimDay = new THREE.Color('#ffe0a6');
  private readonly cRimDusk = new THREE.Color('#ffad6e');
  private readonly cRimNight = new THREE.Color('#6f96e8');
  private readonly cRimIndoor = new THREE.Color('#ffd699');
  private readonly cAoDay = new THREE.Color('#141424');
  private readonly cAoNight = new THREE.Color('#0a0e1e');
  private readonly aoTintTmp = new THREE.Color('#141424');
  private camTgtTmp = new THREE.Vector3();
  private camOffTmp = new THREE.Vector3();
  private camDesiredPos = new THREE.Vector3();
  private rodTipWorld = new THREE.Vector3();
  private bobberWorldPos = new THREE.Vector3();
  private bobberTopWorld = new THREE.Vector3();
  private headWorldTmp = new THREE.Vector3();
  private torsoWorldTmp = new THREE.Vector3();
  private projTmp = new THREE.Vector3();
  private castSplashDone = false;
  private feltedFallbackMats: THREE.MeshPhysicalMaterial[] = [];

  // Dynamic seaplane, landmark, chest, and challenge prop handles
  private renderedIslandId = '';
  private renderedSculptSig = '';
  private renderedPathSig = '';
  private renderedFlowerSig = '';
  private renderedDailySig = '';
  private patternTexCache = new Map<string, THREE.CanvasTexture>();
  private mailboxFlagObj: THREE.Object3D | null = null;
  private seaplaneGroup: THREE.Group | null = null;
  private seaplaneBaseY = -0.04;
  private seaplanePropeller: THREE.Object3D | null = null;
  private landmarkLightSpec: { x: number; y: number; z: number; color: string; distance: number } | null = null;
  private chestGroup: THREE.Group | null = null;
  private chestLid: THREE.Object3D | null = null;
  private chestHalo: THREE.Mesh | null = null;
  private challengeVis = new Map<string, {
    root: THREE.Group;
    modelWrap: THREE.Group;
    ring: THREE.Mesh | null;
    glowMats: THREE.MeshStandardMaterial[];
    collectProgress: number;
    curX: number;
    curZ: number;
  }>();

  private dogs = new Map<string, CharVis>();
  private moodTexCache = new Map<string, THREE.CanvasTexture>();
  private npcMoodSprites = new Map<string, { sprite: THREE.Sprite; emoji: string; scale: number }>();
  private npcFishVis = new Map<string, { bobber: THREE.Group; line: THREE.Line; rodTipTmp: THREE.Vector3; bobPosTmp: THREE.Vector3; bobTopTmp: THREE.Vector3 }>();
  private oakTreesInst = new InstancedPropGroup('oak_trees');
  private pineTreesInst = new InstancedPropGroup('pine_trees');
  private rocksInst = new InstancedPropGroup('island_rocks');
  private digSpotsInst = new InstancedPropGroup('dig_spots');
  private oakTreeIndices: number[] = [];
  private pineTreeIndices: number[] = [];
  private oakTransforms: PropTransform[] = [];
  private pineTransforms: PropTransform[] = [];
  private rockTransforms: PropTransform[] = [];
  private digTransforms: PropTransform[] = [];
  private instPropSig = '';
  private islandGenId = 0;
  private activeFurnScratch: GameState['placedFurniture'] = [];
  private lastShadowExtent = 0;
  private lastFrameCalls = 0;
  private lastFrameTris = 0;
  private camFrustum = new THREE.Frustum();
  private projScreenMat = new THREE.Matrix4();
  private propCullCtx: PropCullContext = {
    frustum: this.camFrustum,
    focusX: 16,
    focusZ: 16,
    shadowHalf: 13,
    propRadius: 3.2,
    furMaxDist: 28,
    cameraKey: ''
  };
  private critterVis = new Map<string, { root: THREE.Group; modelWrap: THREE.Group; handle: LoadedAssetHandle; ripples?: WaterRippleHandle }>();
  private furnVis = new Map<string, { root: THREE.Group; emitsLight: boolean; lightY: number; campfireFx: CampfireFxHandle | null; easelTexKey: string }>();
  private pathCraftTexCache = new Map<string, THREE.CanvasTexture>();

  private homeSlot = new THREE.Group();
  private upgraded: boolean | null = null;
  private cursor: THREE.Mesh;
  private ghost = new THREE.Group();
  private ghostKey = '';
  private bobber = new THREE.Group();
  private bang = new THREE.Group();
  private line: THREE.Line;
  private ray = new THREE.Raycaster();
  private zoom = 1;
  private overworldTiltPreset: 0 | 1 | 2 = 1; // 0=Overhead, 1=Standard, 2=Low/Sky View (NO horizontal rotation!)
  private indoorCamYaw = 0;
  private indoorCamPitch = 0.72;
  private lastCameraScene: SceneId = 'island';
  private indoorLightMode: 0 | 1 | 2 = 0; // 0=Bright Daylit, 1=Warm Cozy Lamp, 2=Dim Candlelight
  private photoFilterIdx = 0;
  private camPos = new THREE.Vector3(9.5, 11, 27);
  private camTgt = new THREE.Vector3(9.5, 0.5, 16.5);
  private debugCamOverride: { pos: [number, number, number]; target: [number, number, number] } | null = null;
  private pendingFrameCapture: ((dataUrl: string) => void) | null = null;
  private t = 0;
  private isFestiveWinterFrame = false;
  private contextLost = false;
  private disposed = false;

  constructor(private container: HTMLElement) {
    activeWorldRendererInstance = this;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 180);
    this.camera.position.copy(this.camPos);

    const gfxPreset = GRAPHICS_QUALITY_PRESETS[this.graphicsQuality];
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, gfxPreset.maxDpr));
    this.renderer.setSize(w, h);
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Unified post-processing owns AgX tone mapping -> renderer uses NoToneMapping to prevent double tone mapping!
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.resize();
    });

    // Phase 1: PMREM Image-Based Lighting (procedural sky-dome outdoors + RoomEnvironment indoors)
    this.studioEnvs = createStudioEnvironments(this.renderer);
    this.scene.environment = this.studioEnvs.outdoorEnv;
    this.scene.environmentIntensity = 0.58;

    // Phase 2: Unified pmndrs/postprocessing + N8AO + Selective Mipmap Bloom + AgX + Dithering + window.__GFX__
    this.postFx = createUnifiedPostProcessing({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      width: w,
      height: h,
      fog: this.skyFog,
      exposure: 1.24,
      quality: this.graphicsQuality
    });
    this.maxAnisotropy = this.postFx.maxAnisotropy;
    this.assetManager.setMaxAnisotropy(this.maxAnisotropy);
    setMacroFeltAnisotropy(this.maxAnisotropy);
    this.thumbs = new ThumbnailRenderer(this.renderer, this.assetManager);

    // Quality-scaled PCFSoftShadowMap (1024 balanced/eco, 2048 high) with light-space texel-snapped frustum
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.032;
    Object.assign(this.sun.shadow.camera, { near: 1.5, far: 68, left: -13, right: 13, top: 13, bottom: -13 });
    this.rim.position.set(8, 12, -8); this.rim.target.position.set(16, 0, 16);
    // 3-point outdoor lighting discipline: key sun + dynamic sky/ground HemisphereLight + subtle rim (no flat AmbientLight!)
    this.scene.add(this.hemi, this.sun, this.sun.target, this.rim, this.rim.target);
    this.scene.background = this.skyBgColor;
    this.postFx.setFogReference(this.skyFog);

    // Allocate permanent fixed-count PointLight pool (visible=true forever -> zero mid-game shader recompiles!)
    for (let i = 0; i < WorldRenderer.POINT_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight('#ffe5b4', 0, 10, 1.5);
      pl.position.set(0, -100, 0);
      this.scene.add(pl);
      this.pointLightPool.push(pl);
    }

    const pos = Float32Array.from({ length: 720 }, (_, i) => (i % 3 === 1 ? 18 + Math.random() * 26 : (Math.random() - 0.5) * 140 + 32));
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: '#fff8d4', size: 0.3, transparent: true, opacity: 0 }));

    // Cozy floating sunlit wool-dust motes (soft round bokeh sprites, never square dots!)
    const moteCanvas = document.createElement('canvas');
    moteCanvas.width = moteCanvas.height = 32;
    const mCtx = moteCanvas.getContext('2d');
    if (mCtx) {
      const g = mCtx.createRadialGradient(16, 16, 1, 16, 16, 15);
      g.addColorStop(0, 'rgba(255, 252, 232, 1)');
      g.addColorStop(0.45, 'rgba(255, 246, 210, 0.65)');
      g.addColorStop(1, 'rgba(255, 246, 210, 0)');
      mCtx.fillStyle = g;
      mCtx.fillRect(0, 0, 32, 32);
    }
    const moteTex = new THREE.CanvasTexture(moteCanvas);
    moteTex.colorSpace = THREE.SRGBColorSpace;
    moteTex.needsUpdate = true;

    const moteCount = 96;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3 + 0] = (Math.random() - 0.5) * 28;
      motePos[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 28;
    }
    this.woolMotes = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(motePos, 3)),
      new THREE.PointsMaterial({ color: '#fff9df', map: moteTex, size: 0.22, transparent: true, opacity: 0.56, depthWrite: false, alphaTest: 0.02 })
    );
    this.interiors = buildInteriorRooms(this.assetManager);
    this.weatherFx = buildWeatherParticles();
    this.islandRoot.add(
      this.islandTerrainGroup,
      this.islandStaticGroup,
      this.puzzleOverlayGroup,
      this.pathOverlayGroup,
      this.flowerGroup,
      this.dailyWorldGroup,
      this.homeSlot,
      this.oakTreesInst.group,
      this.pineTreesInst.group,
      this.rocksInst.group,
      this.digSpotsInst.group
    );
    this.scene.add(
      this.stars,
      this.woolMotes,
      this.weatherFx.group,
      this.islandRoot,
      this.interiors.tentRoot,
      this.interiors.houseRoot,
      this.interiors.shopRoot,
      this.interiors.museumRoot,
      this.bursts.group
    );

    this.cursor = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.45, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#fff5b8', transparent: true, opacity: 0.62, side: THREE.DoubleSide })
    );
    this.cursor.visible = false;
    this.ghost.visible = false;
    this.scene.add(this.cursor, this.ghost);

    // Tactile needle-felted yarn fishing bobber & plush golden bite exclamation!
    const makeFeltGeo = (radius: number, detail: number, lump: number) => {
      const g = new THREE.IcosahedronGeometry(radius, detail);
      const p = g.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const s = 1 + (Math.sin(v.x * 24 + v.y * 19) * 0.5 + Math.cos(v.z * 21 - v.x * 15) * 0.5) * lump;
        v.multiplyScalar(s);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals();
      return g;
    };
    const makeFeltPhys = (hex: string, emissiveHex?: string, ei = 0) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: hex, roughness: 0.92, metalness: 0.0, sheen: 0.52, sheenRoughness: 0.82,
        sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#fff5e6'), 0.45),
        emissive: emissiveHex ? new THREE.Color(emissiveHex) : new THREE.Color('#000000'),
        emissiveIntensity: ei
      });
      this.feltedFallbackMats.push(m);
      return m;
    };
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => { const o = new THREE.Mesh(g, m); o.position.y = y; o.castShadow = true; return o; };
    const bangMat = makeFeltPhys('#ffe052', '#ffcf38', 1.55);
    bangMat.toneMapped = false;
    this.bang.add(
      mk(new THREE.CapsuleGeometry(0.062, 0.24, 5, 8), bangMat, 0.86),
      mk(makeFeltGeo(0.068, 1, 0.08), bangMat, 0.54)
    );
    const bobTop = mk(makeFeltGeo(0.115, 2, 0.09), makeFeltPhys('#df5d52'), 0.08);
    bobTop.scale.set(1.04, 0.92, 1.04);
    const bobBot = mk(makeFeltGeo(0.105, 2, 0.09), makeFeltPhys('#fbf3e2'), 0.015);
    bobBot.scale.set(1.02, 0.88, 1.02);
    const bobPin = mk(makeFeltGeo(0.038, 1, 0.08), makeFeltPhys('#f2e6cf'), 0.19);
    this.bobber.add(bobTop, bobBot, bobPin, this.bang);
    const linePts = Array.from({ length: 12 }, () => new THREE.Vector3());
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), new THREE.LineBasicMaterial({ color: '#f7f1e1', transparent: true, opacity: 0.92 }));
    this.bang.visible = this.bobber.visible = this.line.visible = false;
    this.islandRoot.add(this.bobber, this.line);
  }

  /**
   * Collects every `.glb` path currently visible on the active island or interior so `init()` can
   * preload them concurrently before lifting the boot veil (zero placeholder flash!).
   */
  public collectSceneModelPaths(state: GameState, world: ActiveWorldView): string[] {
    const paths = new Set<string>();
    const p = state.player;
    paths.add(getBreedConfig(p.breedId).modelPath);
    if (p.equippedTool) {
      paths.add(TOOLS_BY_ID[p.equippedTool]?.modelPath ?? `/assets/models/tools/${p.equippedTool}.glb`);
    }

    // Core island props
    for (const k of ['oak_tree', 'pine_tree', 'island_rock', 'dig_spot_marker', 'wooden_bridge', 'cliff_ramp', 'wooden_pier', 'seaplane'] as const) {
      paths.add(aPath(k));
    }

    if (world.isHome) {
      paths.add(aPath(state.loan.houseUpgraded ? 'player_house' : 'player_tent'));
      paths.add(aPath('shop_building'));
      paths.add(aPath('museum_dropoff'));
      paths.add(aPath('pug_stop_kiosk'));
      paths.add(aPath('bell_tree_sapling'));
      paths.add(aPath('bell_tree_young'));
      paths.add(aPath('bell_tree_mature'));
      paths.add(aPath('recipe_bottle'));
      paths.add(aPath('glowing_bell_spot'));
      paths.add('/assets/models/furniture/doghouse_mailbox.glb');
      paths.add('/assets/models/furniture/diy_workbench.glb');
    } else {
      if (world.landmark) paths.add(aPath(world.landmark.kind));
      if (world.chest) paths.add(aPath('treasure_chest'));
      for (const n of world.challengeNodes) {
        if (n.kind === 'melody_conductor') {
          paths.add(aPath('fossil_plinth'));
          paths.add(aPath('star_shard'));
        } else {
          paths.add(aPath(n.kind));
        }
      }
    }

    for (const v of world.villagers) {
      if (world.isHome) {
        const d = getVillagerDef(v.id);
        if (d) paths.add(d.modelPath);
      } else {
        const d = world.npcDefs.get(v.id);
        if (d) paths.add(getBreedConfig(d.breedId).modelPath);
      }
    }

    for (const c of world.critters) {
      paths.add(CRITTERS_BY_ID[c.critterId]?.modelPath ?? `/assets/models/critters/${c.critterId}.glb`);
    }

    for (const f of state.placedFurniture) {
      if (f.scene === p.scene || (p.scene === 'island' && world.isHome && f.scene === 'island')) {
        const def = FURNITURE_BY_ID[f.furnitureId];
        if (def) paths.add(def.modelPath);
      }
    }

    if (p.scene === 'tent') {
      paths.add(aPath('cozy_quilt_bed'));
      paths.add(aPath('wardrobe_mirror'));
      paths.add(aPath('loan_ledger_crate'));
    } else if (p.scene === 'house') {
      paths.add(aPath('cozy_quilt_bed'));
      paths.add(aPath('wardrobe_mirror'));
      paths.add(aPath('cottage_window'));
      paths.add('/assets/models/furniture/diy_workbench.glb');
      paths.add('/assets/models/furniture/bookshelf_tower.glb');
    } else if (p.scene === 'shop' || p.scene === 'museum') {
      paths.add(aPath('fossil_plinth'));
      const npcDef = getVillagerDef(p.scene === 'shop' ? 'shopkeeper_barnaby' : 'curator_rufus');
      if (npcDef) paths.add(npcDef.modelPath);
      if (p.scene === 'shop') {
        paths.add(aPath('gacha_machine'));
        paths.add(aPath('shop_checkout_counter'));
        paths.add(aPath('hot_item_chalkboard'));
        for (const id of state.dailyShopStock) {
          const def = FURNITURE_BY_ID[id];
          if (def) paths.add(def.modelPath);
        }
      } else {
        paths.add(aPath('museum_reception_desk'));
        for (const id of state.museumDonations) {
          const def = CRITTERS_BY_ID[id];
          if (def) paths.add(def.modelPath);
        }
      }
    }

    return Array.from(paths);
  }

  public async init(initialState?: GameState, initialWorld?: ActiveWorldView): Promise<void> {
    // Use crisp procedural high-definition tangled wool-fiber textures alongside manifest preload!
    await this.assetManager.initManifest();
    const macroFelt = getMacroFeltTextures(this.maxAnisotropy);
    this.feltMottleTex = macroFelt.fiberMottle;
    this.feltNormalTex = macroFelt.fiberNormal;
    if (initialState && initialWorld) {
      await this.assetManager.preloadModels(this.collectSceneModelPaths(initialState, initialWorld));
    }
    this.applyFeltTexturesToStaticMeshes();
    this.interiors.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    this.interiors.loadManifestProps();
    this.terrainFx?.applyFeltTextures(this.feltMottleTex, this.feltNormalTex, this.maxAnisotropy);
    this.waterFx?.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    this.meadowFx?.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    this.zenGardenFx?.applyFeltTextures(this.feltMottleTex, this.feltNormalTex, this.maxAnisotropy);
    this.chimneySmoke?.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    // Pre-warm crisp 3D miniatures for common gathering resources so the very first chop/shake/mine
    // launches an instant 3D figurine straight into the Bag with zero placeholder frame!
    for (const id of ['biscuit_berry', 'peanut_pear', 'island_wood', 'smooth_pebble', 'cozy_clay', 'shiny_nugget']) {
      this.thumbs.requestItemThumbnail(id);
    }
    this.upgradeInstancedPropTemplates();
  }

  public getPerfStats(): RendererPerfStats {
    return {
      calls: this.lastFrameCalls,
      triangles: this.lastFrameTris,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? 0,
      islandId: this.renderedIslandId,
      quality: this.graphicsQuality,
      zenSand: this.zenGardenFx?.getMetrics()
    };
  }

  public getGraphicsQuality(): GraphicsQualityTier {
    return this.graphicsQuality;
  }

  public setGraphicsQuality(tier: GraphicsQualityTier): void {
    this.graphicsQuality = tier;
    const preset = GRAPHICS_QUALITY_PRESETS[tier];
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, tier);
    } catch {
      /* ignore restricted storage */
    }
    if (this.shadowMapSize !== preset.shadowMapSize) {
      this.shadowMapSize = preset.shadowMapSize;
      this.sun.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.needsUpdate = true;
    }
    this.postFx?.setQuality(tier);
    this.resize();
  }

  private upgradeInstancedPropTemplates() {
    const gen = this.islandGenId;
    if (this.oakTransforms.length > 0) {
      this.assetManager.loadUpgradedTemplate(aPath('oak_tree'), (tpl) => {
        if (this.islandGenId === gen) this.oakTreesInst.rebuildFromTemplate(tpl, this.oakTransforms);
      });
    }
    if (this.pineTransforms.length > 0) {
      this.assetManager.loadUpgradedTemplate(aPath('pine_tree'), (tpl) => {
        if (this.islandGenId === gen) this.pineTreesInst.rebuildFromTemplate(tpl, this.pineTransforms);
      });
    }
    if (this.rockTransforms.length > 0) {
      this.assetManager.loadUpgradedTemplate(aPath('island_rock'), (tpl) => {
        if (this.islandGenId === gen) this.rocksInst.rebuildFromTemplate(tpl, this.rockTransforms);
      });
    }
    if (this.digTransforms.length > 0) {
      this.assetManager.loadUpgradedTemplate(aPath('dig_spot_marker'), (tpl) => {
        if (this.islandGenId === gen) this.digSpotsInst.rebuildFromTemplate(tpl, this.digTransforms);
      });
    }
  }

  private rebuildInstancedProps(world: ActiveWorldView) {
    this.oakTreeIndices.length = 0;
    this.pineTreeIndices.length = 0;
    this.oakTransforms.length = 0;
    this.pineTransforms.length = 0;
    this.rockTransforms.length = 0;
    this.digTransforms.length = 0;

    for (let i = 0; i < world.trees.length; i++) {
      const tr = world.trees[i];
      const wx = tr.x + 0.5, wz = tr.z + 0.5;
      const wy = world.terrainField.sampleHeight(wx, wz);
      const tf: PropTransform = { x: wx, y: wy, z: wz, rotZ: 0, fruitVisible: tr.hasFruit };
      if (tr.kind === 'pine') {
        this.pineTreeIndices.push(i);
        this.pineTransforms.push(tf);
      } else {
        this.oakTreeIndices.push(i);
        this.oakTransforms.push(tf);
      }
    }
    for (let i = 0; i < world.rocks.length; i++) {
      const rk = world.rocks[i];
      const wx = rk.x + 0.5, wz = rk.z + 0.5;
      const wy = world.terrainField.sampleHeight(wx, wz);
      this.rockTransforms.push({ x: wx, y: wy, z: wz, scaleX: 1, scaleY: 1, scaleZ: 1 });
    }
    for (let i = 0; i < world.digSpots.length; i++) {
      const sp = world.digSpots[i];
      const wx = sp.x + 0.5, wz = sp.z + 0.5;
      const wy = world.terrainField.sampleHeight(wx, wz);
      this.digTransforms.push({ x: wx, y: wy, z: wz, visible: !sp.dug });
    }

    // Never flash simplified placeholder trees/rocks/dig-spots when real manifest GLBs exist!
    // Clear stale instances if the GLB isn't cached yet; only build procedural fallback when absent from manifest.json.
    const prepInst = (inst: InstancedPropGroup, transforms: PropTransform[], key: 'oak_tree' | 'pine_tree' | 'island_rock' | 'dig_spot_marker', buildFallback: () => THREE.Object3D) => {
      const mp = aPath(key);
      if (transforms.length === 0) {
        inst.dispose();
      } else if (this.assetManager.isAvailable(mp)) {
        if (!this.assetManager.isCached(mp)) inst.dispose();
      } else {
        inst.rebuildFromTemplate(buildFallback(), transforms);
      }
    };
    prepInst(this.oakTreesInst, this.oakTransforms, 'oak_tree', () => buildTreeMesh('oak', 'biscuit_berry').group);
    prepInst(this.pineTreesInst, this.pineTransforms, 'pine_tree', () => buildTreeMesh('pine', 'peanut_pear').group);
    prepInst(this.rocksInst, this.rockTransforms, 'island_rock', () => buildProp('island_rock'));
    prepInst(this.digSpotsInst, this.digTransforms, 'dig_spot_marker', () => buildProp('dig_spot_marker'));

    this.instPropSig = `${world.trees.length}|${world.rocks.length}|${world.digSpots.length}|${world.digSpots[0]?.id ?? ''}`;
    this.upgradeInstancedPropTemplates();
  }

  private syncInstancedProps(world: ActiveWorldView, focusX: number, focusZ: number) {
    const sig = `${world.trees.length}|${world.rocks.length}|${world.digSpots.length}|${world.digSpots[0]?.id ?? ''}`;
    if (sig !== this.instPropSig) {
      this.rebuildInstancedProps(world);
    }

    const cKey = `${Math.round(this.camPos.x * 3)}|${Math.round(this.camPos.y * 3)}|${Math.round(this.camPos.z * 3)}|${Math.round(this.zoom * 20)}`;
    this.propCullCtx.focusX = focusX;
    this.propCullCtx.focusZ = focusZ;
    this.propCullCtx.shadowHalf = this.lastShadowExtent || 13;
    this.propCullCtx.cameraKey = cKey;
    this.propCullCtx.propRadius = 3.2;
    this.propCullCtx.furMaxDist = 28;

    for (let i = 0; i < this.oakTreeIndices.length; i++) {
      const tr = world.trees[this.oakTreeIndices[i]];
      const tf = this.oakTransforms[i];
      tf.fruitVisible = tr.hasFruit;
      tf.rotZ = tr.shakeTimer > 0 ? Math.sin(tr.shakeTimer * 44) * 0.14 : 0;
    }
    this.oakTreesInst.syncAll(this.oakTransforms, false, this.propCullCtx);

    for (let i = 0; i < this.pineTreeIndices.length; i++) {
      const tr = world.trees[this.pineTreeIndices[i]];
      const tf = this.pineTransforms[i];
      tf.fruitVisible = tr.hasFruit;
      tf.rotZ = tr.shakeTimer > 0 ? Math.sin(tr.shakeTimer * 44) * 0.14 : 0;
    }
    this.pineTreesInst.syncAll(this.pineTransforms, false, this.propCullCtx);

    this.propCullCtx.propRadius = 1.6;
    for (let i = 0; i < world.rocks.length; i++) {
      const rk = world.rocks[i];
      const tf = this.rockTransforms[i];
      const b = rk.hitTimer > 0 ? Math.sin(rk.hitTimer * 35) * 0.08 : 0;
      tf.scaleX = 1 + b;
      tf.scaleY = 1 - b * 0.5;
      tf.scaleZ = 1 + b;
    }
    this.rocksInst.syncAll(this.rockTransforms, false, this.propCullCtx);

    this.propCullCtx.propRadius = 1.1;
    for (let i = 0; i < world.digSpots.length; i++) {
      this.digTransforms[i].visible = !world.digSpots[i].dug;
    }
    this.digSpotsInst.syncAll(this.digTransforms, false, this.propCullCtx);
  }

  private applyFeltTexturesToStaticMeshes() {
    for (const m of this.feltedFallbackMats) {
      if (this.feltMottleTex) m.map = this.feltMottleTex;
      if (this.feltNormalTex) { m.normalMap = this.feltNormalTex; m.normalScale.set(0.75, 0.75); }
      m.needsUpdate = true;
    }
  }

  public spawnBurst(kind: WoolBurstKind, x: number, y: number, z: number, color?: string) {
    this.bursts.spawn(kind, x, y, z, color);
  }

  public triggerGachaSpin() {
    this.interiors.triggerGachaSpin();
  }

  public requestItemThumbnail(itemId: string): string | null {
    return this.thumbs.requestItemThumbnail(itemId);
  }

  public requestBreedThumbnail(breedId: BreedId, coatId: string): string | null {
    return this.thumbs.requestBreedThumbnail(breedId, coatId);
  }

  public onThumbnailReady(cb: (key: string, dataUrl: string) => void): void {
    this.thumbs.onReady(cb);
  }

  /** Projects a 3D world-space coordinate into viewport pixel space for flying Bell & item pickups. */
  public projectWorldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    this.projTmp.set(x, y, z).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width || this.container.clientWidth || window.innerWidth;
    const h = rect.height || this.container.clientHeight || window.innerHeight;
    return {
      x: rect.left + (this.projTmp.x * 0.5 + 0.5) * w,
      y: rect.top + (-this.projTmp.y * 0.5 + 0.5) * h,
      visible: this.projTmp.z >= -1 && this.projTmp.z <= 1
    };
  }

  public cycleZoom = () => (this.zoom = this.zoom < 0.65 ? 1 : this.zoom < 0.9 ? 0.56 : this.zoom < 1.15 ? 1.28 : 0.78);
  public adjustZoom = (d: number) => { this.zoom = Math.max(0.48, Math.min(1.5, this.zoom + d)); };
  /** ACNH Overworld discrete 3-step vertical camera tilt (0=Overhead, 1=Standard, 2=Low/Sky; no horizontal spin!). */
  public snapCameraTilt(dir: -1 | 1): { preset: 0 | 1 | 2; label: string } {
    const next = Math.max(0, Math.min(2, this.overworldTiltPreset + dir)) as 0 | 1 | 2;
    this.overworldTiltPreset = next;
    const labels = ['Overhead View', 'Standard View', 'Sky Horizon View'] as const;
    return { preset: next, label: labels[next] };
  }
  public getCameraTiltPreset(): 0 | 1 | 2 { return this.overworldTiltPreset; }
  /** Dev/QA camera override (for adversarial close-up & angle screenshot audits; null restores gameplay camera). */
  public setDebugCameraOverride(
    override: { pos: [number, number, number]; target: [number, number, number] } | null
  ): void {
    this.debugCamOverride = override;
  }
  /** Queues a synchronous post-render PNG capture of the WebGL drawing buffer before frame swap! */
  public requestFramePngCapture(cb: (dataUrl: string) => void): void {
    this.pendingFrameCapture = cb;
  }
  /** Free 360° room orbit camera while indoors (Right Stick in INDOORS state). */
  public orbitIndoorCamera(dx: number, dy: number, dt: number): void {
    this.indoorCamYaw += dx * 2.2 * dt;
    this.indoorCamPitch = Math.max(0.40, Math.min(1.12, this.indoorCamPitch + dy * 1.3 * dt));
  }
  public getIndoorCameraOrbit(): { yaw: number; pitch: number } {
    return { yaw: this.indoorCamYaw, pitch: this.indoorCamPitch };
  }
  /** Cycles cozy indoor room lighting moods (D-Pad Up in INDOORS). */
  public cycleIndoorLighting(): { mode: 0 | 1 | 2; label: string } {
    this.indoorLightMode = ((this.indoorLightMode + 1) % 3) as 0 | 1 | 2;
    const labels = ['☀️ Bright Room Light', '🕯️ Warm Lamp Glow', '🌙 Cozy Dim Evening'] as const;
    return { mode: this.indoorLightMode, label: labels[this.indoorLightMode] };
  }
  /** Cycles tactile tabletop photo filters (L / LB in world states). */
  public cyclePhotoFilter(): { id: PhotoFilterId; label: string; css: string } {
    this.photoFilterIdx = (this.photoFilterIdx + 1) % PHOTO_FILTERS.length;
    const f = PHOTO_FILTERS[this.photoFilterIdx];
    this.renderer.domElement.style.filter = f.css;
    return { id: f.id, label: f.label, css: f.css };
  }
  public getPhotoFilter(): { id: PhotoFilterId; label: string; css: string } {
    const f = PHOTO_FILTERS[this.photoFilterIdx] ?? PHOTO_FILTERS[0];
    return { id: f.id, label: f.label, css: f.css };
  }
  public setPhotoFilter(id: PhotoFilterId): { id: PhotoFilterId; label: string; css: string } {
    const idx = PHOTO_FILTERS.findIndex((f) => f.id === id);
    if (idx >= 0) this.photoFilterIdx = idx;
    const f = PHOTO_FILTERS[this.photoFilterIdx] ?? PHOTO_FILTERS[0];
    this.renderer.domElement.style.filter = f.css;
    return { id: f.id, label: f.label, css: f.css };
  }

  public resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    const maxDpr = GRAPHICS_QUALITY_PRESETS[this.graphicsQuality].maxDpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h);
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (activeWorldRendererInstance === this) activeWorldRendererInstance = null;
    this.postFx?.dispose();
    this.postFx = null;
    this.studioEnvs?.dispose();
    this.studioEnvs = null;
    try {
      this.renderer.dispose();
    } catch {
      /* Ignore WebGL teardown quirks */
    }
    this.renderer.domElement.remove();
  }

  public pickTileFromClientPoint(cx: number, cy: number, scene: SceneId) {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    const targets = scene === 'island' ? this.rayIsland : this.interiors.rayTargets[scene];
    const hits = this.ray.intersectObjects(targets, true);
    return hits.length ? { x: Math.floor(hits[0].point.x), z: Math.floor(hits[0].point.z) } : null;
  }

  /** Raycasts directly against Home Island's interactive Zen Garden sand bed for smooth drag-raking! */
  public pickZenSandWorldPoint(cx: number, cy: number): { x: number; z: number } | null {
    if (!this.zenGardenFx || !this.islandRoot.visible) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    const hits = this.ray.intersectObject(this.zenGardenFx.sandMesh, false);
    return hits.length ? { x: hits[0].point.x, z: hits[0].point.z } : null;
  }

  /** Directly sweeps the physical 5-tine rake (or wide scoop) collider between two world coordinates during live drags! */
  public rakeZenParticlesWorld(x0: number, z0: number, x1: number, z1: number, scoopMode = false): void {
    this.zenGardenFx?.applyLiveRakeSweepWorld(x0, z0, x1, z1, scoopMode);
  }

  /** Lifts and hides the live 3D cursor rake cleanly when pointer drag ends. */
  public endZenRakeCursor(): void {
    this.zenGardenFx?.endLiveRakeCursor();
  }

  /** Pours a dense vertical stream of real falling 3D sand grains above a world coordinate inside Home Island's Zen Garden! */
  public pourZenSandWorld(wx: number, wz: number, count = 24): void {
    this.zenGardenFx?.applyLivePourWorld(wx, wz, count);
  }

  private trackWins = (o: THREE.Object3D) => o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial && (c.name === 'night_window' || mat.name.toLowerCase().includes('window_glow') || mat.name === 'night_window')) {
        if (!this.nightWins.includes(mat)) this.nightWins.push(mat);
      }
    }
  });

  /**
   * Rebuilds the active island terrain, water, wind foliage, bridges, ramps, seaplane pier,
   * landmarks, and treasure chest using InstancedMesh so 64x64 islands run at silky 60 FPS!
   */
  private rebuildIslandWorld(world: ActiveWorldView, playerPos: { x: number; y: number; z: number }) {
    this.renderedIslandId = world.spec.id;
    this.islandGenId++;

    // Dispose all per-island GPU buffers, DataTextures, boneTextures & shaders cleanly so island hops leak ZERO VRAM!
    this.terrainFx?.dispose();
    this.waterFx?.dispose();
    this.meadowFx?.dispose();
    this.zenGardenFx?.dispose();
    this.zenTrailingRake?.dispose();
    this.zenTrailingRake?.root.parent?.remove(this.zenTrailingRake.root);
    this.zenTrailingRake = null;
    this.zenTrailingSolver.initialized = false;
    this.chimneySmoke?.dispose();
    this.oakTreesInst.dispose();
    this.pineTreesInst.dispose();
    this.rocksInst.dispose();
    this.digSpotsInst.dispose();
    this.terrainFx = null;
    this.waterFx = null;
    this.meadowFx = null;
    this.zenGardenFx = null;
    this.instPropSig = '';

    disposeDynamicEntity(this.islandTerrainGroup);
    disposeDynamicEntity(this.islandStaticGroup);
    disposeDynamicEntity(this.puzzleOverlayGroup);
    disposeDynamicEntity(this.homeSlot);

    this.islandTerrainGroup.clear();
    this.islandStaticGroup.clear();
    this.puzzleOverlayGroup.clear();
    this.homeSlot.clear();
    this.upgraded = null;
    this.chimneySmoke = null;
    this.nightWins = [];
    this.rayIsland = [];
    this.seaplaneGroup = null;
    this.seaplanePropeller = null;
    this.landmarkLightSpec = null;
    this.chestGroup = null;
    this.chestLid = null;
    this.chestHalo = null;

    // Clear pooled entity meshes for old island & free all SkinnedMesh boneTextures (preserve player dog!)
    for (const map of [this.critterVis, this.challengeVis]) {
      for (const v of map.values()) {
        disposeDynamicEntity(v.root);
        v.root.parent?.remove(v.root);
      }
      map.clear();
    }
    for (const [id, v] of this.dogs) {
      if (id !== 'player') {
        disposeDynamicEntity(v.handle.root);
        v.handle.root.parent?.remove(v.handle.root);
        this.dogs.delete(id);
      }
    }
    for (const m of this.npcMoodSprites.values()) {
      m.sprite.parent?.remove(m.sprite);
      (m.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.npcMoodSprites.clear();
    for (const fv of this.npcFishVis.values()) {
      disposeDynamicEntity(fv.bobber);
      fv.bobber.parent?.remove(fv.bobber);
      fv.line.geometry.dispose();
      (fv.line.material as THREE.Material).dispose();
      fv.line.parent?.remove(fv.line);
    }
    this.npcFishVis.clear();

    const grid = world.grid;
    // Build continuous organic sculpted island terrain (jagged natural coastline, granular sand, feathered grass-to-sand blend!)
    const sculpted = buildSculptedIslandTerrain(world);
    sculpted.applyFeltTextures(this.feltMottleTex, this.feltNormalTex, this.maxAnisotropy);
    this.terrainFx = sculpted;
    this.islandTerrainGroup.add(sculpted.mesh);

    // Handcrafted needle-felted timber cliff incline ramps (loads cliff_ramp.glb matching wooden_bridge.glb!)
    const buildFallbackRamp = () => {
      const g = new THREE.Group();
      const rLen = Math.hypot(2.05, CLIFF_ELEVATION), rAng = Math.atan2(CLIFF_ELEVATION, 2);
      const rampMat = makeMat('#c4986a', 0.9), slatMat = makeMat('#a8784d', 0.9), railMat = makeMat('#8f5f3b', 0.9);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(2, 0.18, rLen), rampMat);
      ramp.position.set(0, CLIFF_ELEVATION * 0.5 - 0.05, 0); ramp.rotation.x = rAng;
      ramp.castShadow = ramp.receiveShadow = true;
      g.add(ramp);
      for (let i = 0; i < 7; i++) {
        const f = (i + 0.5) / 7;
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.045, 0.17), slatMat);
        slat.position.set(0, f * CLIFF_ELEVATION + 0.035, 1 - f * 2);
        slat.rotation.x = rAng; slat.castShadow = slat.receiveShadow = true;
        g.add(slat);
      }
      for (const sx of [-0.94, 0.94]) {
        const k = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, rLen), railMat);
        k.position.set(sx, CLIFF_ELEVATION * 0.5 + 0.06, 0); k.rotation.x = rAng; k.castShadow = true;
        g.add(k);
      }
      return g;
    };
    for (const r of world.ramps) {
      const h = this.assetManager.loadOrFallback(aPath('cliff_ramp'), buildFallbackRamp);
      h.root.position.set(r.x + 1, 0, r.z + 1);
      this.islandTerrainGroup.add(h.root);
    }

    this.rayIsland.push(this.islandTerrainGroup);

    // Sparkling stop-motion water synced to the organic jagged coastline + plush 3D needle-felted wool grass wisps
    this.waterFx = buildStopMotionWater(world, sculpted.field);
    this.waterFx.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    this.meadowFx = buildFeltMeadowFoliage(world, sculpted.field);
    this.meadowFx.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
    this.islandStaticGroup.add(this.waterFx.group, this.meadowFx.group);

    // Wooden bridges (properly rotated for both EW and NS orientations!)
    for (const br of world.bridges) {
      const b = this.assetManager.loadOrFallback(aPath('wooden_bridge'), () => buildProp('wooden_bridge')).root;
      b.position.set(br.x, 0, br.z);
      b.rotation.y = br.orientation === 'ns' ? Math.PI * 0.5 : 0;
      this.islandStaticGroup.add(b);
      this.rayIsland.push(b);
    }

    // Seaplane Wooden Pier & Bobbing Needle-Felted Seaplane (present on Home + ALL exploration islands!)
    const pier = this.assetManager.loadOrFallback(aPath('wooden_pier'), () => buildProp('wooden_pier')).root;
    pier.position.set(world.pierX, -0.34, world.pierZ);
    this.islandStaticGroup.add(pier);
    this.rayIsland.push(pier);

    const planeWrap = new THREE.Group();
    planeWrap.position.set(world.seaplaneX, this.seaplaneBaseY, world.seaplaneZ);
    planeWrap.rotation.y = -0.38;
    const planeHandle = this.assetManager.loadOrFallback(
      aPath('seaplane'),
      () => buildProp('seaplane'),
      (loaded) => { this.seaplanePropeller = loaded.root.getObjectByName('Propeller') ?? null; }
    );
    this.seaplanePropeller = planeHandle.root.getObjectByName('Propeller') ?? null;
    planeWrap.add(planeHandle.root);
    this.seaplaneGroup = planeWrap;
    this.islandStaticGroup.add(planeWrap);

    // Home Island buildings OR Exploration Island signature Landmark & Treasure Chest
    if (world.isHome) {
      for (const b of ISLAND_BUILDINGS) {
        const cx = b.originX + b.width * 0.5, cz = b.originZ + b.depth * 0.5;
        const y = getElevationOnGrid(grid, cx, cz, world.ramps);
        if (b.kind === 'player_home') {
          this.homeSlot.position.set(cx, y, cz);
        } else {
          const k = b.kind === 'shop' ? 'shop_building' : 'museum_dropoff';
          const h = this.assetManager.loadOrFallback(aPath(k), () => buildProp(k), (loaded) => this.trackWins(loaded.root));
          h.root.position.set(cx, y, cz); this.trackWins(h.root);
          this.islandStaticGroup.add(h.root);
        }
      }
      // Home Island Upper Mesa Virtual Kyoto Zen Garden (combed sand, mossy stones, bamboo fountain, stone lantern & petals!)
      this.zenGardenFx = buildHomeZenGardenVisuals();
      this.zenGardenFx.applyFeltTextures(this.feltMottleTex, this.feltNormalTex, this.maxAnisotropy);
      this.islandStaticGroup.add(this.zenGardenFx.group);

      // Physical Home Island Engagement Stations (Doghouse Mailbox, Outdoor DIY Workbench, Pug Stop Kiosk!)
      const mbPos = HOME_STATION_COORDS.mailbox;
      const mbH = this.assetManager.loadOrFallback('/assets/models/furniture/doghouse_mailbox.glb', () => buildProceduralFurniture('doghouse_mailbox'));
      mbH.root.position.set(mbPos.x, world.terrainField.sampleHeight(mbPos.x, mbPos.z), mbPos.z);
      mbH.root.scale.setScalar(0.92);
      // Plump needle-felted crimson mail indicator flag hovering subtly when unread CKA mail waits!
      const flagMat = new THREE.MeshPhysicalMaterial({
        color: '#e25c50',
        roughness: 0.90,
        metalness: 0.0,
        sheen: 0.55,
        sheenRoughness: 0.82,
        sheenColor: new THREE.Color('#ffd4cc'),
        emissive: new THREE.Color('#ff6a5e'),
        emissiveIntensity: 0.22,
        map: this.feltMottleTex ?? null,
        normalMap: this.feltNormalTex ?? null,
        normalScale: new THREE.Vector2(0.85, 0.85)
      });
      this.feltedFallbackMats.push(flagMat);
      const flag = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.11, 5, 10), flagMat);
      flag.rotation.z = Math.PI * 0.5;
      flag.scale.set(1.0, 1.0, 0.42);
      flag.position.set(0.28, 1.05, 0);
      flag.visible = false;
      mbH.root.add(flag);
      this.mailboxFlagObj = flag;
      this.islandStaticGroup.add(mbH.root);

      const wbPos = HOME_STATION_COORDS.workbench;
      const wbH = this.assetManager.loadOrFallback('/assets/models/furniture/diy_workbench.glb', () => buildProceduralFurniture('diy_workbench'));
      wbH.root.position.set(wbPos.x, world.terrainField.sampleHeight(wbPos.x, wbPos.z), wbPos.z);
      wbH.root.scale.setScalar(0.76);
      this.islandStaticGroup.add(wbH.root);

      // Handcrafted needle-felted Pug Stop ATM Kiosk GLB (sculpted wool cabinet, Pug-eared roof, awning & paw crest!)
      const ksPos = HOME_STATION_COORDS.kiosk;
      const ksH = this.assetManager.loadOrFallback(aPath('pug_stop_kiosk'), () => {
        const fallback = new THREE.Group();
        const kMat = (hex: string) => {
          const m = new THREE.MeshPhysicalMaterial({
            color: hex, roughness: 0.92, sheen: 0.6, sheenRoughness: 0.84,
            sheenColor: new THREE.Color('#fff6e8'),
            map: this.feltMottleTex ?? null, normalMap: this.feltNormalTex ?? null,
            normalScale: new THREE.Vector2(0.85, 0.85)
          });
          this.feltedFallbackMats.push(m);
          return m;
        };
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.74, 1.2, 0.50), kMat('#569e82'));
        body.position.y = 0.68; body.castShadow = body.receiveShadow = true;
        const roof = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 10), kMat('#e8b252'));
        roof.scale.set(1.0, 0.5, 0.8); roof.position.y = 1.38;
        fallback.add(body, roof);
        return fallback;
      });
      ksH.root.position.set(ksPos.x, world.terrainField.sampleHeight(ksPos.x, ksPos.z), ksPos.z);
      this.islandStaticGroup.add(ksH.root);
    } else {
      if (world.landmark) {
        const lm = world.landmark;
        const lmWrap = new THREE.Group();
        lmWrap.position.set(lm.x + 0.5, lm.elevation, lm.z + 0.5);
        const h = this.assetManager.loadOrFallback(aPath(lm.kind), () => buildProp(lm.kind), (loaded) => this.trackWins(loaded.root));
        lmWrap.add(h.root);
        if (lm.kind === 'coastal_lighthouse' || lm.kind === 'mushroom_gazebo') {
          this.landmarkLightSpec = {
            x: lm.x + 0.5,
            y: lm.elevation + (lm.kind === 'coastal_lighthouse' ? 3.1 : 1.7),
            z: lm.z + 0.5,
            color: '#ffd778',
            distance: 12
          };
        }
        this.islandStaticGroup.add(lmWrap);
      }

      if (world.chest) {
        const ch = world.chest;
        const cWrap = new THREE.Group();
        cWrap.position.set(ch.x + 0.5, ch.elevation, ch.z + 0.5);
        const h = this.assetManager.loadOrFallback(
          aPath('treasure_chest'),
          () => buildProp('treasure_chest'),
          (loaded) => { this.chestLid = loaded.root.getObjectByName('ChestLid') ?? null; }
        );
        this.chestLid = h.root.getObjectByName('ChestLid') ?? null;
        cWrap.add(h.root);

        const cHalo = new THREE.Mesh(
          new THREE.RingGeometry(0.48, 0.64, 24).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: '#ffdf64', transparent: true, opacity: 0.75, side: THREE.DoubleSide })
        );
        cHalo.position.y = 0.04;
        cWrap.add(cHalo);

        this.chestGroup = cWrap;
        this.chestHalo = cHalo;
        this.islandStaticGroup.add(cWrap);
      }

      // Visual puzzle ground cues (zero-text world affordances!)
      if (world.spec.challengeKind === 'linked_lanterns') {
        // Crisp stitched luminous wool constellation pentagon linking neighboring lanterns!
        const lanterns = world.challengeNodes.filter((n) => n.kind === 'challenge_lantern');
        const linkMat = new THREE.MeshBasicMaterial({ color: '#ffdc6b', transparent: true, opacity: 0.85 });
        for (let i = 0; i < lanterns.length; i++) {
          const a = lanterns[i], b = lanterns[(i + 1) % lanterns.length];
          if (!a || !b) continue;
          const ax = a.x + 0.5, az = a.z + 0.5, bx = b.x + 0.5, bz = b.z + 0.5;
          const len = Math.hypot(bx - ax, bz - az);
          const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.025, len), linkMat);
          ribbon.rotation.y = Math.atan2(bx - ax, bz - az);
          ribbon.position.set((ax + bx) * 0.5, a.elevation + 0.03, (az + bz) * 0.5);
          this.puzzleOverlayGroup.add(ribbon);
        }
      } else if (world.spec.challengeKind === 'star_trails') {
        // Golden breadcrumb sparkle stepping-dots connecting consecutive Star Shards!
        const shards = world.challengeNodes.filter((n) => n.kind === 'star_shard').sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        const dotGeo = new THREE.CircleGeometry(0.11, 10).rotateX(-Math.PI / 2);
        const dotMat = new THREE.MeshBasicMaterial({ color: '#ffe57f', transparent: true, opacity: 0.65, side: THREE.DoubleSide });
        for (let i = 0; i < shards.length - 1; i++) {
          const a = shards[i], b = shards[i + 1];
          const steps = 6;
          for (let s = 1; s < steps; s++) {
            const u = s / steps;
            const px = a.x + 0.5 + (b.x - a.x) * u;
            const pz = a.z + 0.5 + (b.z - a.z) * u;
            const py = getElevationOnGrid(world.grid, px, pz, world.ramps) + 0.05;
            const dot = new THREE.Mesh(dotGeo, dotMat);
            dot.position.set(px, py, pz);
            this.puzzleOverlayGroup.add(dot);
          }
        }
      }
    }

    // Build GPU-instanced Trees (Oak & Pine with Shell Fur + Fruit!), Rocks & Dig Spots!
    this.rebuildInstancedProps(world);
    this.renderedPathSig = '';
    this.renderedFlowerSig = '';
    this.renderedDailySig = '';

    // Snap camera immediately on island arrival so there's no jarring cross-map fly-through
    const tgt = new THREE.Vector3(playerPos.x, playerPos.y + 0.52, playerPos.z);
    this.camTgt.copy(tgt);
    this.camPos.copy(tgt).add(new THREE.Vector3(0, 8.8 * this.zoom, 10.2 * this.zoom));
  }

  private syncGlbHeldTool(handle: LoadedAssetHandle, tool: ToolId | null, isFishingActive = false, isPlayer = false) {
    if (!handle.toolMount) return;
    if (handle.currentTool !== (tool ?? null)) {
      handle.currentTool = tool ?? null;
      handle.toolRodTip = null;
      handle.toolIdleBobber = null;
      handle.toolNetRagdoll = null;
      if (handle.toolWrapper) {
        disposeDynamicEntity(handle.toolWrapper);
        handle.toolWrapper.parent?.remove(handle.toolWrapper);
        handle.toolWrapper = null;
      }
      if (tool) {
        const wrap = new THREE.Group(); wrap.name = 'HeldToolWrapper';
        const mp = TOOLS_BY_ID[tool]?.modelPath ?? `/assets/models/tools/${tool}.glb`;
        const bindToolNodes = (loaded: LoadedAssetHandle) => {
          if (handle.currentTool !== tool) return;
          handle.toolRodTip = loaded.root.getObjectByName('RodTip') ?? null;
          handle.toolIdleBobber = loaded.root.getObjectByName('IdleBobber') ?? null;
          // GLB tools align shaft along +Y from ToolGrip (0,0,0) with working front toward +Z;
          // exact world-space orientation is driven per-frame by `applySpecializedToolAnimation`.
          if (loaded.source === 'glb') {
            loaded.root.rotation.set(0, 0, 0);
            loaded.root.position.set(0, tool === 'critter_net' ? 0.06 : 0.01, 0);
            loaded.root.scale.setScalar(0.96);
          } else {
            loaded.root.rotation.set(-Math.PI * 0.44, 0, 0);
            loaded.root.position.set(0, 0.02, -0.02);
            loaded.root.scale.setScalar(0.84);
          }
          if (isPlayer) {
            // Draw Pip's held tool in renderOrder=2 alongside Pip's real body (after renderOrder=1 silhouette)
            loaded.root.traverse((o) => {
              const m = o as THREE.Mesh;
              if (m.isMesh && !m.userData.__isFurShell) {
                const mat = Array.isArray(m.material) ? m.material[0] : m.material;
                if (mat && !mat.transparent) m.renderOrder = 2;
              }
            });
          }
          handle.toolNetRagdoll = tool === 'critter_net' ? NetRagdollSimulator.tryCreate(loaded.root) : null;
        };
        const toolHandle = this.assetManager.loadOrFallback(mp, () => buildHeldToolMesh(tool), bindToolNodes);
        bindToolNodes(toolHandle);
        wrap.add(toolHandle.root);
        handle.toolMount.add(wrap);
        handle.toolWrapper = wrap;
      }
    }
    if (handle.toolIdleBobber) {
      handle.toolIdleBobber.visible = !isFishingActive;
    }
  }

  private getMoodBadgeTexture(emoji: string): THREE.CanvasTexture {
    const cached = this.moodTexCache.get(emoji);
    if (cached) return cached;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    // Soft warm cream-wool thought bubble badge (cozy ACNH stationery feel!)
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.shadowColor = 'rgba(72, 52, 34, 0.22)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(64, 58, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Little bubbly tail dots underneath
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(54, 108, 7.5, 0, Math.PI * 2);
    ctx.arc(46, 120, 4.5, 0, Math.PI * 2);
    ctx.fill();
    // Subtle stitched warm rim
    ctx.strokeStyle = 'rgba(205, 176, 134, 0.72)';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(64, 58, 39, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Crisp centered emoji (warm espresso fillStyle ensures monochrome emoji strokes stay vibrant against cream!)
    ctx.fillStyle = '#4c3422';
    ctx.font = '54px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 64, 61);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.moodTexCache.set(emoji, tex);
    return tex;
  }

  private syncMoodSprite(id: string, x: number, y: number, z: number, emoji: string | null, dt: number): void {
    let entry = this.npcMoodSprites.get(id);
    if (!emoji) {
      if (entry) {
        entry.scale = Math.max(0, entry.scale - dt * 5.2);
        entry.sprite.visible = entry.scale > 0.01;
        entry.sprite.scale.setScalar(0.46 * entry.scale);
      }
      return;
    }
    if (!entry) {
      const mat = new THREE.SpriteMaterial({
        map: this.getMoodBadgeTexture(emoji),
        transparent: true,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 14;
      this.islandRoot.add(sprite);
      entry = { sprite, emoji, scale: 0 };
      this.npcMoodSprites.set(id, entry);
    } else if (entry.emoji !== emoji) {
      entry.emoji = emoji;
      (entry.sprite.material as THREE.SpriteMaterial).map = this.getMoodBadgeTexture(emoji);
      (entry.sprite.material as THREE.SpriteMaterial).needsUpdate = true;
      entry.scale = Math.min(entry.scale, 0.45);
    }
    entry.scale = Math.min(1, entry.scale + dt * 5.8);
    const bob = Math.sin(this.t * 3.4 + x * 1.3) * 0.045;
    const pop = entry.scale < 0.8 ? entry.scale * 1.12 : 1 + Math.sin(this.t * 3.4 + z) * 0.03;
    entry.sprite.visible = true;
    entry.sprite.position.set(x, y + 1.46 + bob, z);
    entry.sprite.scale.setScalar(0.46 * Math.min(1.08, pop));
  }

  private syncNpcFishingVisual(
    id: string,
    active: boolean,
    phase: FishingState['phase'],
    toolSwingTimer: number,
    toolActionDuration: number,
    toolAction: ToolActionKind,
    vX: number,
    vY: number,
    vZ: number,
    vYaw: number,
    bobX: number,
    bobY: number,
    bobZ: number
  ): void {
    let fv = this.npcFishVis.get(id);
    if (!active) {
      if (fv) {
        fv.bobber.visible = false;
        fv.line.visible = false;
      }
      return;
    }
    if (!fv) {
      const bobber = new THREE.Group();
      const mkBobLump = (r: number) => {
        const g = new THREE.IcosahedronGeometry(r, 1);
        const pa = g.attributes.position as THREE.BufferAttribute;
        const vv = new THREE.Vector3();
        for (let i = 0; i < pa.count; i++) {
          vv.fromBufferAttribute(pa, i);
          vv.multiplyScalar(1 + Math.sin(vv.x * 26 + vv.y * 21) * 0.08);
          pa.setXYZ(i, vv.x, vv.y, vv.z);
        }
        g.computeVertexNormals();
        return g;
      };
      const mkBobMat = (hex: string) => {
        const m = new THREE.MeshPhysicalMaterial({
          color: hex, roughness: 0.92, metalness: 0, sheen: 0.52, sheenRoughness: 0.82,
          sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#fff5e6'), 0.42),
          map: this.feltMottleTex ?? null, normalMap: this.feltNormalTex ?? null,
          normalScale: new THREE.Vector2(0.85, 0.85)
        });
        this.feltedFallbackMats.push(m);
        return m;
      };
      const top = new THREE.Mesh(mkBobLump(0.085), mkBobMat('#df5d52'));
      top.position.y = 0.06;
      const bot = new THREE.Mesh(mkBobLump(0.078), mkBobMat('#fbf3e2'));
      bot.position.y = 0.01;
      bobber.add(top, bot);
      const pts = Array.from({ length: 10 }, () => new THREE.Vector3());
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#f7f1e1', transparent: true, opacity: 0.86 })
      );
      this.islandRoot.add(bobber, line);
      fv = {
        bobber,
        line,
        rodTipTmp: new THREE.Vector3(),
        bobPosTmp: new THREE.Vector3(),
        bobTopTmp: new THREE.Vector3()
      };
      this.npcFishVis.set(id, fv);
    }
    const vis = this.dogs.get(id);
    if (vis?.handle.toolRodTip) {
      vis.handle.root.updateMatrixWorld(true);
      vis.handle.toolRodTip.getWorldPosition(fv.rodTipTmp);
    } else {
      fv.rodTipTmp.set(vX + Math.sin(vYaw) * 0.82, vY + 1.0, vZ + Math.cos(vYaw) * 0.82);
    }
    const castProgress =
      phase === 'casting' && toolAction === 'fishing_cast' && toolActionDuration > 0
        ? Math.max(0, Math.min(1, 1 - toolSwingTimer / toolActionDuration))
        : 1;
    computeFishingBobberPosition(phase, castProgress, fv.rodTipTmp, bobX, bobY, bobZ, this.t + vX, fv.bobPosTmp);
    fv.bobber.visible = true;
    fv.line.visible = true;
    fv.bobber.position.copy(fv.bobPosTmp);
    fv.bobTopTmp.set(fv.bobPosTmp.x, fv.bobPosTmp.y + 0.12, fv.bobPosTmp.z);
    updateCurvedFishingLine(fv.line.geometry.getAttribute('position') as THREE.BufferAttribute, fv.rodTipTmp, fv.bobTopTmp, phase, castProgress, this.t + vZ);
  }

  private syncDog(
    id: string,
    parent: THREE.Object3D,
    mp: string,
    breed: BreedId,
    coat: string,
    acc: AccessoryId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    anim: CharacterAnimState,
    dt: number,
    tool: ToolId | null = null,
    swing = 0,
    toolAction: ToolActionKind = 'none',
    toolActionDuration = 0.32,
    fishingPhase: FishingState['phase'] = 'idle',
    groundSpeedMps = 1.45,
    isCreeping = false,
    isSprinting = false,
    weather: WeatherKind = 'clear',
    isIndoors = false,
    isSeated = false,
    isZenRaking = false,
    zenCatchStrain = 0
  ) {
    const key = `${breed}|${coat}`;
    let vis = this.dogs.get(id);
    if (!vis || vis.key !== key) {
      if (vis) {
        disposeDynamicEntity(vis.handle.root);
        vis.handle.root.parent?.remove(vis.handle.root);
      }
      let rig: ProceduralDogRig | null = null;
      const cfg = getBreedConfig(breed);
      const isDefaultCoat = !coat || coat === cfg.coats[0]?.id;
      const coatOverride = isDefaultCoat ? undefined : getCoatVariant(breed, coat);
      const handle = this.assetManager.loadOrFallback(
        mp,
        () => (rig = buildProceduralDog(breed, coat, acc)).root,
        () => {
          const c = this.dogs.get(id);
          if (c) {
            c.rig = null;
            c.sweaterKey = '';
            c.occlusionAttached = false;
            c.occlusionMeshes = [];
          }
        },
        coatOverride
      );
      vis = { handle, rig: handle.source === 'glb' ? null : rig, key, sweaterKey: '', occlusionAttached: false, occlusionMeshes: [] };
      this.dogs.set(id, vis);
      parent.add(handle.root);
    }
    vis.handle.root.position.set(x, y, z); vis.handle.root.rotation.y = yaw;

    const progress =
      toolAction !== 'none' && swing > 0
        ? Math.max(0, Math.min(1, 1 - swing / Math.max(0.05, toolActionDuration)))
        : 0;
    const tAnim = this.t;

    if (vis.rig) {
      setDogHeldTool(vis.rig, isSeated || isZenRaking ? null : tool);
      animateProceduralDog(vis.rig, isSeated ? 'idle' : anim, tAnim + (id === 'player' ? 0 : x), 0);
      if (isSeated) {
        applySeatedProceduralDogPose(vis.rig, tAnim, id.length * 1.7 + x);
      } else if (isZenRaking && !tool) {
        applyProceduralZenRakePose(vis.rig, anim === 'walk', groundSpeedMps, tAnim, zenCatchStrain);
      } else if (id === 'player' || tool !== null) {
        applyProceduralDogToolPose(vis.rig, tool, toolAction, progress, fishingPhase, anim, tAnim, isCreeping, isSprinting);
      }
    } else {
      const hasSpecializedAction = !isSeated && !isZenRaking && Boolean(tool) && (toolAction !== 'none' || fishingPhase !== 'idle');
      // Never pump walking legs while seated OR actively fishing with a bobber cast in the water!
      const effectiveAnim: CharacterAnimState = isSeated || fishingPhase !== 'idle'
        ? 'idle'
        : hasSpecializedAction
          ? (anim === 'walk' ? 'walk' : 'idle')
          : anim;
      this.assetManager.playClip(vis.handle, effectiveAnim);
      const animSpeed =
        effectiveAnim === 'walk'
          ? Math.max(0.35, groundSpeedMps / WorldRenderer.STRIDE_METERS_PER_CYCLE)
          : 1;
      this.assetManager.updateMixer(vis.handle, dt, animSpeed);
      this.syncGlbHeldTool(vis.handle, isSeated || isZenRaking ? null : tool, !isSeated && !isZenRaking && fishingPhase !== 'idle', id === 'player');
      if (isSeated) {
        applySeatedDogPose(vis.handle, tAnim, id.length * 1.7 + x);
      } else if (isZenRaking && !tool) {
        applyZenRakeDragAnimation(vis.handle, effectiveAnim === 'walk', groundSpeedMps, tAnim, zenCatchStrain);
      } else if (id === 'player' || tool !== null) {
        applySpecializedToolAnimation(vis.handle, tool, toolAction, progress, fishingPhase, effectiveAnim, tAnim, isCreeping, isSprinting);
      } else if (effectiveAnim !== 'walk' && vis.handle.rigBones) {
        // Restore un-keyed leg/hip bones cleanly when standing back up from a bench without holding a tool!
        const b = vis.handle.rigBones;
        if (b.Leg_L) b.Leg_L.bone.quaternion.copy(b.Leg_L.restQuat);
        if (b.Leg_R) b.Leg_R.bone.quaternion.copy(b.Leg_R.restQuat);
        if (b.Hips && effectiveAnim !== 'happy_wiggle') {
          b.Hips.bone.position.y = b.Hips.restPos.y;
          b.Hips.bone.position.z = b.Hips.restPos.z;
        }
      }
      if (vis.handle.toolNetRagdoll) {
        vis.handle.root.updateMatrixWorld(true);
        const headBone = vis.handle.rigBones?.Head?.bone;
        if (headBone) {
          headBone.getWorldPosition(this.headWorldTmp);
          this.headWorldTmp.y += 0.21;
        } else {
          this.headWorldTmp.set(x, y + 0.76, z);
        }
        this.torsoWorldTmp.set(x, y + 0.36, z);
        vis.handle.toolNetRagdoll.step(dt, this.t, {
          headCenterWorld: this.headWorldTmp,
          headRadius: 0.36,
          torsoCenterWorld: this.torsoWorldTmp,
          torsoRadius: 0.28,
          weather,
          isIndoors,
          moveSpeed: groundSpeedMps,
          isSwinging: toolAction === 'net_swing'
        });
      }
    }

    const showSantaHat = this.isFestiveWinterFrame || acc === 'santa_hat';
    const headAnchor = vis.handle.rigBones?.Head?.bone ?? vis.rig?.headGroup ?? null;
    if (headAnchor && !vis.santaHat && showSantaHat) {
      const hat = createFeltSantaHatGroup();
      const headY = vis.handle.rigBones?.Head?.bone ? 0.24 : getBreedConfig(breed).proportions.headRadius * 0.88;
      hat.position.set(0, headY, -0.015);
      hat.rotation.set(-0.08, 0, -0.12);
      headAnchor.add(hat);
      vis.santaHat = hat;
    }
    if (vis.santaHat) {
      vis.santaHat.visible = showSantaHat;
    }
  }

  private syncPlayerSweaterAndSilhouette(
    patterns: GameState['patterns'],
    world: ActiveWorldView,
    isIsland: boolean,
    houseUpgraded: boolean,
    px: number,
    py: number,
    pz: number
  ): void {
    const vis = this.dogs.get('player');
    if (!vis) return;

    // 1. Live Stitch Studio Custom Sweater Texture Binding (keeps classic Holiday Fair Isle sweater intact when null!)
    const activePat = patterns.sweaterPatternId
      ? patterns.patterns.find((pt) => pt.id === patterns.sweaterPatternId) ?? null
      : null;
    const nextSweaterKey = activePat ? `${activePat.id}_${activePat.updatedAt}` : 'classic';
    if (vis.handle.source === 'glb' && vis.sweaterKey !== nextSweaterKey) {
      let applied = false;
      vis.handle.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.__isFurShell || m.userData.__isOcclusionSil) return;
        const swapMat = (mat: THREE.Material): THREE.Material => {
          if (!(mat instanceof THREE.MeshStandardMaterial) || mat.name !== 'Knit_Sweater_FairIsle') return mat;
          const targetMat = mat.userData.__isClonedSweaterMat ? mat : mat.clone();
          if (!mat.userData.__isClonedSweaterMat) {
            targetMat.onBeforeCompile = mat.onBeforeCompile;
            targetMat.customProgramCacheKey = mat.customProgramCacheKey;
            targetMat.userData.__isClonedInstanceMat = true;
            targetMat.userData.__isClonedSweaterMat = true;
            targetMat.userData.__origSweaterMap = mat.map ?? null;
          }
          if (activePat) {
            const tex = this.getPatternCanvasTexture(activePat);
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            targetMat.map = tex;
          } else {
            targetMat.map = (targetMat.userData.__origSweaterMap as THREE.Texture | null) ?? null;
          }
          targetMat.needsUpdate = true;
          applied = true;
          return targetMat;
        };
        if (Array.isArray(m.material)) m.material = m.material.map(swapMat);
        else if (m.material) m.material = swapMat(m.material);
      });
      if (applied || nextSweaterKey === 'classic') {
        vis.sweaterKey = nextSweaterKey;
      }
    }

    // 2. ACNH-style Occluded Player Silhouette:
    //    - World obstacles render in opaque pass at renderOrder=0 (writing obstacle depth)
    //    - Silhouette renders in opaque pass at renderOrder=1 with CustomBlending (ConstantAlpha=0.42) + GreaterDepth + depthWrite=false
    //    - Pip's real body & held tools render in opaque pass at renderOrder=2
    //    This guarantees ZERO self-occlusion x-ray bleed on unobstructed pixels of Pip even when half-peeking from a tree/house!
    if (vis.handle.source === 'glb' && !vis.occlusionAttached) {
      const allSkinned: THREE.SkinnedMesh[] = [];
      vis.handle.root.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (!sm.isSkinnedMesh || sm.userData.__isFurShell || sm.userData.__isOcclusionSil || !sm.parent) return;
        sm.renderOrder = 2;
        allSkinned.push(sm);
      });
      const outerSkinned = allSkinned.filter((sm) => {
        const mat = Array.isArray(sm.material) ? sm.material[0] : sm.material;
        const mName = mat?.name ?? '';
        return !/(belly|eye|highlight|blush|nose|hem|trim)/i.test(mName);
      });
      const targets = outerSkinned.length > 0 ? outerSkinned : allSkinned;
      const silMat = new THREE.MeshBasicMaterial({
        color: '#ffe6a3',
        transparent: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ConstantAlphaFactor,
        blendDst: THREE.OneMinusConstantAlphaFactor,
        blendEquationAlpha: THREE.AddEquation,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        blendAlpha: 0.42,
        depthTest: true,
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
        fog: false,
        toneMapped: false
      });
      silMat.userData.__isClonedInstanceMat = true;
      const created: THREE.SkinnedMesh[] = [];
      for (const sm of targets) {
        if (!sm.parent) continue;
        const sil = new THREE.SkinnedMesh(sm.geometry, silMat);
        sil.name = 'PlayerOcclusionSilhouette';
        sil.userData.__isOcclusionSil = true;
        sil.bind(sm.skeleton, sm.bindMatrix);
        sil.castShadow = false;
        sil.receiveShadow = false;
        sil.frustumCulled = false;
        sil.renderOrder = 1;
        sil.visible = false;
        sm.parent.add(sil);
        created.push(sil);
      }
      vis.occlusionMeshes = created;
      vis.occlusionAttached = true;
    }

    const silMeshes = vis.occlusionMeshes;
    if (silMeshes && silMeshes.length > 0) {
      const occluded = isIsland && isPlayerOccludedIn3D({
        px,
        py,
        pz,
        camX: this.camera.position.x,
        camY: this.camera.position.y,
        camZ: this.camera.position.z,
        trees: world.trees,
        isHome: world.isHome,
        houseUpgraded,
        sampleGroundY: (tx, tz) => world.terrainField.sampleHeight(tx, tz)
      });
      for (let i = 0; i < silMeshes.length; i++) silMeshes[i].visible = occluded;
    }
  }

  private updateSky(time: GameTimeInfo, sc: SceneId, focusX: number, focusZ: number, weather: WeatherKind = 'clear'): number {
    if (isIndoorScene(sc)) {
      const modeBg = this.indoorLightMode === 2 ? '#1a1512' : this.indoorLightMode === 1 ? '#281f18' : '#2d2520';
      this.skyBgColor.set(modeBg);
      this.skyFog.color.set(modeBg);
      this.skyFog.density = 0.0060;
      if (this.studioEnvs && this.scene.environment !== this.studioEnvs.indoorEnv) {
        this.scene.environment = this.studioEnvs.indoorEnv;
      }
      this.scene.environmentIntensity = this.indoorLightMode === 2 ? 0.30 : this.indoorLightMode === 1 ? 0.48 : 0.62;
      const sunScale = this.indoorLightMode === 2 ? 0.48 : this.indoorLightMode === 1 ? 0.96 : 1.38;
      const hemiScale = this.indoorLightMode === 2 ? 0.24 : this.indoorLightMode === 1 ? 0.42 : 0.56;
      this.sun.color.set(this.indoorLightMode === 1 ? '#ffd085' : this.indoorLightMode === 2 ? '#ffa654' : '#fff0c8');
      this.sun.intensity = sunScale;
      this.rim.color.copy(this.cRimIndoor);
      this.rim.intensity = 0.36 * sunScale;
      this.hemi.color.copy(this.cHemiSkyIndoor);
      this.hemi.groundColor.copy(this.cHemiGroundIndoor);
      this.hemi.intensity = hemiScale;
      (this.stars.material as THREE.PointsMaterial).opacity = 0;

      const roomHalf = sc === 'tent' ? 5.5 : sc === 'house' ? 6.5 : sc === 'shop' ? 7.5 : 9.0;
      if (this.lastShadowExtent !== roomHalf) {
        this.lastShadowExtent = roomHalf;
        Object.assign(this.sun.shadow.camera, {
          near: 1.0,
          far: 32,
          left: -roomHalf,
          right: roomHalf,
          top: roomHalf,
          bottom: -roomHalf
        });
        this.sun.shadow.camera.updateProjectionMatrix();
      }
      snapDirectionalShadowToTexelGrid(this.sun, focusX, 0, focusZ, 5, 12, 6, roomHalf, this.shadowMapSize);
      this.rim.position.set(focusX - 5, 8, focusZ - 7);
      this.rim.target.position.set(focusX, 0, focusZ);
      this.rim.target.updateMatrixWorld();
      return 0.35;
    }

    if (this.studioEnvs && this.scene.environment !== this.studioEnvs.outdoorEnv) {
      this.scene.environment = this.studioEnvs.outdoorEnv;
    }
    const h = time.timeOfDayHours;
    this.skyBgColor.copy(this.cNightSky);
    this.sunColTmp.copy(this.cNightSun);
    this.hemi.color.copy(this.cHemiSkyNight);
    this.hemi.groundColor.copy(this.cHemiGroundNight);
    this.rim.color.copy(this.cRimNight);
    let sunI = 0.86, hemiI = 0.34, night = 1, envI = 0.30, fogDensity = 0.0072;

    if (h >= 5 && h < 8) {
      const u = (h - 5) / 3;
      this.skyBgColor.lerp(this.cDawn, Math.min(1, u * 1.4));
      if (u > 0.6) this.skyBgColor.lerp(this.cDay, (u - 0.6) / 0.4);
      this.sunColTmp.set('#ffbd7c');
      this.hemi.color.copy(this.cHemiSkyNight).lerp(this.cHemiSkyDawn, Math.min(1, u * 1.35));
      if (u > 0.55) this.hemi.color.lerp(this.cHemiSkyDay, (u - 0.55) / 0.45);
      this.hemi.groundColor.copy(this.cHemiGroundNight).lerp(this.cHemiGroundDay, u);
      this.rim.color.copy(this.cRimNight).lerp(this.cRimDay, u);
      sunI = 1.08 + u * 1.07;
      hemiI = 0.36 + u * 0.16;
      night = 1 - u;
      envI = 0.34 + u * 0.24;
      fogDensity = 0.0064 - u * 0.0014;
    } else if (h >= 8 && h < 17) {
      this.skyBgColor.copy(this.cDay);
      this.sunColTmp.set('#fff1cc');
      this.hemi.color.copy(this.cHemiSkyDay);
      this.hemi.groundColor.copy(this.cHemiGroundDay);
      this.rim.color.copy(this.cRimDay);
      sunI = 2.15;
      hemiI = 0.52;
      night = 0;
      envI = 0.58;
      fogDensity = 0.0050;
    } else if (h >= 17 && h < 20.5) {
      const u = (h - 17) / 3.5;
      if (u < 0.55) {
        const k = u / 0.55;
        this.skyBgColor.copy(this.cDay).lerp(this.cSet, k);
        this.hemi.color.copy(this.cHemiSkyDay).lerp(this.cHemiSkyDusk, k);
        this.rim.color.copy(this.cRimDay).lerp(this.cRimDusk, k);
      } else {
        const k = (u - 0.55) / 0.45;
        this.skyBgColor.copy(this.cSet).lerp(this.cNightSky, k);
        this.hemi.color.copy(this.cHemiSkyDusk).lerp(this.cHemiSkyNight, k);
        this.rim.color.copy(this.cRimDusk).lerp(this.cRimNight, k);
      }
      this.hemi.groundColor.copy(this.cHemiGroundDay).lerp(this.cHemiGroundNight, u);
      this.sunColTmp.set('#ff8b47').lerp(this.cNightSun, Math.max(0, (u - 0.5) * 2));
      sunI = 1.98 - u * 1.12;
      hemiI = 0.50 - u * 0.16;
      night = u;
      envI = 0.54 - u * 0.24;
      fogDensity = 0.0056 + u * 0.0016;
    }
    if (weather === 'rain') {
      this.skyBgColor.lerp(this.cRainSky, 0.42 * (1 - night * 0.4));
      sunI *= 0.80;
      hemiI *= 0.90;
      envI *= 0.86;
      fogDensity += 0.0018;
    } else if (weather === 'snow') {
      this.skyBgColor.lerp(this.cSnowSky, 0.36 * (1 - night * 0.55));
      sunI *= 0.92;
      hemiI *= 0.96;
      envI *= 0.92;
      fogDensity += 0.0020;
    }

    this.scene.environmentIntensity = envI;
    this.skyFog.color.copy(this.skyBgColor);
    this.skyFog.density = fogDensity;
    this.aoTintTmp.copy(this.cAoDay).lerp(this.cAoNight, night);
    this.postFx?.setAOTint(this.aoTintTmp);

    this.sun.color.copy(this.sunColTmp);
    this.sun.intensity = sunI;
    this.hemi.intensity = hemiI;
    this.rim.intensity = 0.44 * (1 - night * 0.38);

    // Dynamically tighten ortho shadow frustum to visible play area & snap in light-view space to texel grid!
    const shadowHalf = Math.round(Math.max(9, Math.min(16, 12.2 * this.zoom)));
    if (shadowHalf !== this.lastShadowExtent) {
      this.lastShadowExtent = shadowHalf;
      Object.assign(this.sun.shadow.camera, {
        near: 1.5,
        far: 68,
        left: -shadowHalf,
        right: shadowHalf,
        top: shadowHalf,
        bottom: -shadowHalf
      });
      this.sun.shadow.camera.updateProjectionMatrix();
    }
    const ang = ((h - 6) / 12) * Math.PI;
    snapDirectionalShadowToTexelGrid(
      this.sun,
      focusX,
      0,
      focusZ,
      Math.cos(ang) * 22,
      Math.max(10, Math.sin(ang) * 26 + 10),
      18,
      shadowHalf,
      this.shadowMapSize
    );
    this.rim.position.set(focusX - 8, 12, focusZ - 20);
    this.rim.target.position.set(focusX, 0, focusZ);
    this.rim.target.updateMatrixWorld();
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, (night - 0.35) * 1.4);
    for (let i = 0; i < this.nightWins.length; i++) {
      const m = this.nightWins[i];
      m.emissiveIntensity = 0.24 + night * 1.78;
      m.toneMapped = night < 0.25;
    }
    return night;
  }

  private pushLightEmitter(x: number, y: number, z: number, color: string, intensity: number, distance: number, decay: number, focusX: number, focusZ: number) {
    if (intensity <= 0.01) return;
    const dx = x - focusX, dz = z - focusZ;
    this.lightEmitters.push({ x, y, z, color, intensity, distance, decay, distSq: dx * dx + dz * dz });
  }

  private flushPointLightPool() {
    const emitters = this.lightEmitters;
    if (emitters.length > WorldRenderer.POINT_LIGHT_POOL_SIZE) {
      emitters.sort((a, b) => a.distSq - b.distSq);
    }
    for (let i = 0; i < WorldRenderer.POINT_LIGHT_POOL_SIZE; i++) {
      const pl = this.pointLightPool[i];
      const em = emitters[i];
      if (em) {
        pl.color.set(em.color);
        pl.intensity = em.intensity;
        pl.distance = em.distance;
        pl.decay = em.decay;
        pl.position.set(em.x, em.y, em.z);
      } else {
        pl.intensity = 0;
      }
    }
  }

  private getPatternCanvasTexture(pattern: CustomPattern): THREE.CanvasTexture {
    const key = `${pattern.id}|${pattern.updatedAt}`;
    const cached = this.patternTexCache.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = PATTERN_SIZE;
    canvas.height = PATTERN_SIZE;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, PATTERN_SIZE, PATTERN_SIZE);
    for (let y = 0; y < PATTERN_SIZE; y++) {
      for (let x = 0; x < PATTERN_SIZE; x++) {
        const colIdx = pattern.pixels[y * PATTERN_SIZE + x] ?? 0;
        if (colIdx <= 0) continue;
        ctx.fillStyle = PATTERN_PALETTE[colIdx] ?? '#fffaf0';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.patternTexCache.set(key, tex);
    return tex;
  }

  /** Generates cached 256×256 stitched needle-felted craft textures for Island Sculptor paths! */
  private getCraftPathTexture(pathType: string): THREE.CanvasTexture {
    const cached = this.pathCraftTexCache.get(pathType);
    if (cached) return cached;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    if (ctx) {
      if (pathType === 'brick') {
        ctx.fillStyle = '#e8dcc8'; ctx.fillRect(0, 0, S, S);
        const bricks = [
          [8, 8, 114, 52, '#c87259'], [134, 8, 114, 52, '#ba6852'],
          [8, 72, 54, 52, '#c26c55'], [74, 72, 110, 52, '#cf7a60'], [196, 72, 52, 52, '#b9644f'],
          [8, 136, 114, 52, '#bc6750'], [134, 136, 114, 52, '#ca755c'],
          [8, 200, 54, 48, '#cd785f'], [74, 200, 110, 48, '#ba6650'], [196, 200, 52, 48, '#c56e57']
        ] as const;
        for (const [bx, by, bw, bh, col] of bricks) {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 12); ctx.fill();
          ctx.strokeStyle = 'rgba(255,245,228,0.34)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
          ctx.beginPath(); ctx.roundRect(bx + 5, by + 5, bw - 10, bh - 10, 8); ctx.stroke();
        }
      } else if (pathType === 'wood') {
        ctx.fillStyle = '#8b603b'; ctx.fillRect(0, 0, S, S);
        const cols = ['#be8958', '#b27d4e', '#c69362', '#b88253'];
        for (let i = 0; i < 4; i++) {
          const py = i * 64 + 5;
          ctx.fillStyle = cols[i];
          ctx.beginPath(); ctx.roundRect(6, py, S - 12, 54, 10); ctx.fill();
          ctx.fillStyle = '#7e5432';
          for (const px of [20, S - 20]) {
            ctx.beginPath(); ctx.arc(px, py + 27, 5, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else if (pathType === 'dirt') {
        ctx.fillStyle = '#bf9a6e'; ctx.fillRect(0, 0, S, S);
        for (let i = 0; i < 48; i++) {
          const x = ((i * 53 + 17) % 236) + 10;
          const y = ((i * 79 + 29) % 236) + 10;
          const r = 4 + (i % 5) * 2.2;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(150,112,72,0.34)' : 'rgba(235,214,176,0.32)';
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // Stitched felt cobblestone stepping stones
        ctx.fillStyle = '#a9b88e'; ctx.fillRect(0, 0, S, S);
        const stones = [
          [66, 66, 52, 46, '#d9d2c5'], [184, 62, 54, 48, '#ccc4b6'],
          [62, 184, 50, 52, '#cfc8ba'], [186, 186, 54, 46, '#ddd6c9'],
          [128, 128, 38, 34, '#c6beb0']
        ] as const;
        for (const [sx, sy, rx, ry, col] of stones) {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.ellipse(sx, sy, rx, ry, 0.12, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(255,252,244,0.45)'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 6]);
          ctx.beginPath(); ctx.ellipse(sx, sy, rx - 7, ry - 7, 0.12, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.pathCraftTexCache.set(pathType, tex);
    return tex;
  }

  private syncHomePaths(world: ActiveWorldView, tf: TerraformingState, patterns: readonly CustomPattern[]) {
    const sig = `${world.spec.id}|${tf.revision}|${patterns.map((p) => `${p.id}:${p.updatedAt}`).join(',')}`;
    if (sig === this.renderedPathSig) return;
    this.renderedPathSig = sig;
    disposeDynamicEntity(this.pathOverlayGroup);
    this.pathOverlayGroup.clear();
    if (!world.isHome) return;

    const tiles = computeAutotiledPaths(tf, world.grid);
    const patById = new Map(patterns.map((p) => [p.id, p]));
    const sharedPathMats = new Map<string, THREE.MeshPhysicalMaterial>();
    for (const pt of tiles) {
      const y = world.terrainField.sampleHeight(pt.x + 0.5, pt.z + 0.5) + 0.022;
      const customPat = pt.pathType === 'custom' && pt.customPatternId ? patById.get(pt.customPatternId) : undefined;
      let mat: THREE.Material;
      if (customPat) {
        const m = new THREE.MeshPhysicalMaterial({
          map: this.getPatternCanvasTexture(customPat),
          normalMap: this.feltNormalTex ?? null,
          normalScale: new THREE.Vector2(0.72, 0.72),
          roughness: 0.92,
          sheen: 0.36,
          sheenRoughness: 0.85,
          transparent: true,
          alphaTest: 0.1
        });
        m.userData.__isClonedInstanceMat = true;
        mat = m;
      } else {
        let pm = sharedPathMats.get(pt.pathType);
        if (!pm) {
          pm = new THREE.MeshPhysicalMaterial({
            map: this.getCraftPathTexture(pt.pathType),
            normalMap: this.feltNormalTex ?? null,
            normalScale: new THREE.Vector2(0.88, 0.88),
            roughness: 0.93,
            metalness: 0.0,
            sheen: 0.34,
            sheenRoughness: 0.86,
            sheenColor: new THREE.Color('#fff4de')
          });
          pm.userData.__isClonedInstanceMat = true;
          sharedPathMats.set(pt.pathType, pm);
        }
        mat = pm;
      }
      const spanX = (pt.roundNW && pt.roundSW ? 0.92 : 1.0) - (pt.roundNE && pt.roundSE ? 0.04 : 0);
      const spanZ = (pt.roundNW && pt.roundNE ? 0.92 : 1.0) - (pt.roundSW && pt.roundSE ? 0.04 : 0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.028, spanZ), mat);
      mesh.position.set(pt.x + 0.5, y, pt.z + 0.5);
      mesh.receiveShadow = true;
      this.pathOverlayGroup.add(mesh);
    }
  }

  private syncHomeFlowers(world: ActiveWorldView, flowers: readonly PlantedFlower[]) {
    const sig = `${world.spec.id}|${flowers.map((f) => `${f.uid}:${f.genotype}:${f.watered ? 1 : 0}:${f.growthStage}`).join(';')}`;
    if (sig === this.renderedFlowerSig) return;
    this.renderedFlowerSig = sig;
    disposeDynamicEntity(this.flowerGroup);
    this.flowerGroup.clear();
    if (!world.isHome) return;

    const mkFlowerFelt = (hex: string, rough = 0.93) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness: rough,
        metalness: 0.0,
        sheen: 0.54,
        sheenRoughness: 0.82,
        sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#fff6e4'), 0.36),
        map: this.feltMottleTex ?? null,
        normalMap: this.feltNormalTex ?? null,
        normalScale: new THREE.Vector2(0.95, 0.95)
      });
      m.userData.__isClonedInstanceMat = true;
      return m;
    };
    const mkLumpyPetal = (r: number, sx: number, sy: number, sz: number, seed: number) => {
      const g = new THREE.IcosahedronGeometry(r, 1);
      const pa = g.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        const bump = 1 + Math.sin(v.x * 24 + v.y * 19 + seed) * 0.09;
        pa.setXYZ(i, v.x * sx * bump, v.y * sy * bump, v.z * sz * bump);
      }
      g.computeVertexNormals();
      return g;
    };

    const stemMat = mkFlowerFelt('#559c4d', 0.94);
    const leafMat = mkFlowerFelt('#67b458', 0.94);
    const dropletMat = new THREE.MeshPhysicalMaterial({
      color: '#9ceeff',
      roughness: 0.14,
      metalness: 0.0,
      clearcoat: 1.0,
      emissive: new THREE.Color('#7ce0ff'),
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.88
    });
    dropletMat.userData.__isClonedInstanceMat = true;

    const petalMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
    const getFlMat = (hex: string) => {
      let m = petalMatCache.get(hex);
      if (!m) { m = mkFlowerFelt(hex); petalMatCache.set(hex, m); }
      return m;
    };

    for (const fl of flowers) {
      const pheno = resolveFlowerPhenotype(fl);
      const g = new THREE.Group();
      const wx = fl.x + 0.5, wz = fl.z + 0.5;
      const wy = world.terrainField.sampleHeight(wx, wz);
      g.position.set(wx, wy, wz);
      const sc = fl.growthStage === 0 ? 0.48 : fl.growthStage === 1 ? 0.78 : 1.06;
      const petalMat = getFlMat(pheno.hex);
      const centerMat = getFlMat(pheno.centerHex);

      // Basal ring of plump curled needle-felted leaves grounding the flower tuft
      const leafCount = fl.growthStage === 0 ? 2 : 4;
      for (let li = 0; li < leafCount; li++) {
        const ang = (li / leafCount) * Math.PI * 2 + (fl.x * 0.7 + fl.z);
        const leaf = new THREE.Mesh(mkLumpyPetal(0.085 * sc, 1.45, 0.34, 0.78, li * 2.1), leafMat);
        leaf.position.set(Math.cos(ang) * 0.12 * sc, 0.055 * sc, Math.sin(ang) * 0.12 * sc);
        leaf.rotation.set(Math.sin(ang) * 0.25, -ang, -Math.cos(ang) * 0.25);
        leaf.receiveShadow = true;
        g.add(leaf);
      }

      // Cluster of 1-3 sculpted multi-petal needle-felted wool stems & blooms!
      const offsets: readonly [number, number, number][] = [[-0.13, 0.02, -0.09], [0.14, 0.0, 0.08], [-0.01, 0.05, 0.13]];
      const count = fl.growthStage === 0 ? 1 : 3;
      for (let i = 0; i < count; i++) {
        const [ox, oh, oz] = offsets[i];
        const stemH = 0.23 * sc + oh;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.028, stemH, 8), stemMat);
        stem.position.set(ox, stemH * 0.5, oz);
        stem.rotation.z = (i - 1) * 0.10;
        g.add(stem);

        if (fl.growthStage >= 1) {
          const headY = stemH + 0.02 * sc;
          const bloomGrp = new THREE.Group();
          bloomGrp.position.set(ox, headY, oz);
          bloomGrp.rotation.y = i * 1.15 + fl.x * 0.5;
          // Distinct hand-felted petal arrangements per flower species (Rose, Tulip, Cosmos, Mum)!
          const sp = fl.speciesId;
          const petalCount = sp === 'tulip' ? 4 : sp === 'mum' ? 7 : 5;
          const petalTilt = sp === 'tulip' ? 0.72 : sp === 'rose' ? 0.42 : 0.22;
          const ringR = (sp === 'tulip' ? 0.048 : 0.068) * sc;
          for (let pi = 0; pi < petalCount; pi++) {
            const pa = (pi / petalCount) * Math.PI * 2;
            const pGeo = mkLumpyPetal(
              (sp === 'mum' ? 0.048 : 0.062) * sc,
              sp === 'cosmos' ? 1.45 : 1.08,
              sp === 'tulip' ? 1.25 : 0.55,
              sp === 'cosmos' ? 0.65 : 0.92,
              pi * 1.7 + i
            );
            const pet = new THREE.Mesh(pGeo, petalMat);
            pet.position.set(Math.cos(pa) * ringR, sp === 'tulip' ? 0.03 * sc : 0, Math.sin(pa) * ringR);
            pet.rotation.set(Math.sin(pa) * petalTilt, -pa, -Math.cos(pa) * petalTilt);
            pet.castShadow = true;
            bloomGrp.add(pet);
          }
          const center = new THREE.Mesh(mkLumpyPetal(0.046 * sc, 1.05, 0.78, 1.05, i + 9), centerMat);
          center.position.y = 0.022 * sc;
          bloomGrp.add(center);
          g.add(bloomGrp);
        }
      }
      if (fl.watered) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), dropletMat);
        drop.scale.set(0.85, 1.28, 0.85);
        drop.position.set(0, 0.45 * sc, 0);
        drop.name = 'WaterSparkle';
        g.add(drop);
      }
      this.flowerGroup.add(g);
    }
  }

  private syncDailyWorldSpawns(world: ActiveWorldView, state: GameState, isDreaming: boolean) {
    const b = state.dailyBottle;
    const gl = state.glowingSpot;
    const sig = isDreaming
      ? 'dream'
      : `${b?.id ?? ''}:${b?.picked ? 1 : 0}|${gl?.id ?? ''}:${gl?.dug ? 1 : 0}:${gl?.plantedBells ?? 0}|${state.bellTrees.map((t) => `${t.id}:${t.daysRemaining}:${t.harvested ? 1 : 0}`).join(',')}`;
    if (sig === this.renderedDailySig) return;
    this.renderedDailySig = sig;
    disposeDynamicEntity(this.dailyWorldGroup);
    this.dailyWorldGroup.clear();
    if (!world.isHome || isDreaming) return;

    // 1. Sculpted Shoreline DIY Recipe Bottle GLB
    if (b && !b.picked) {
      const h = this.assetManager.loadOrFallback(aPath('recipe_bottle'), () => {
        const grp = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.34, 12), makeMat('#a4e3df', 0.18, '#7ad8d2', 0.25, 0.72));
        glass.rotation.z = 1.2; glass.position.y = 0.14;
        const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 8), makeMat('#f8ebd2', 0.92));
        scroll.rotation.z = 1.2; scroll.position.y = 0.14;
        const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.08, 8), makeMat('#b87c4b', 0.9));
        cork.rotation.z = 1.2; cork.position.set(-0.18, 0.2, 0);
        grp.add(glass, scroll, cork);
        return grp;
      });
      const bx = b.x + 0.5, bz = b.z + 0.5;
      h.root.position.set(bx, world.terrainField.sampleHeight(bx, bz) + 0.01, bz);
      this.dailyWorldGroup.add(h.root);
    }

    // 2. Sculpted Needle-Felted Daily Glowing Bell-Spot GLB
    if (gl && (!gl.dug || gl.plantedBells === 0)) {
      const gx = gl.x + 0.5, gz = gl.z + 0.5;
      const gy = world.terrainField.sampleHeight(gx, gz);
      const h = this.assetManager.loadOrFallback(aPath('glowing_bell_spot'), () => {
        const grp = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.40, 18).rotateX(-Math.PI / 2), makeMat('#ffe066', 0.2, '#ffd038', 1.4, 0.85));
        ring.position.y = 0.05;
        grp.add(ring);
        return grp;
      });
      h.root.position.set(gx, gy, gz);
      this.dailyWorldGroup.add(h.root);
    }

    // 3. Sculpted Needle-Felted Growing & Mature Bell-Blossom Tree GLBs (with full wool Shell Fur!)
    for (const bt of state.bellTrees) {
      if (bt.harvested) continue;
      const bx = bt.x + 0.5, bz = bt.z + 0.5;
      const by = world.terrainField.sampleHeight(bx, bz);
      const stageId = bt.daysRemaining <= 0 ? 'bell_tree_mature' : bt.daysRemaining === 1 ? 'bell_tree_young' : 'bell_tree_sapling';
      const h = this.assetManager.loadOrFallback(aPath(stageId), () => {
        const sc = bt.daysRemaining <= 0 ? 1.0 : bt.daysRemaining === 1 ? 0.72 : 0.45;
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * sc, 0.18 * sc, 1.05 * sc, 10), makeMat('#8d5f3b', 0.92));
        trunk.position.y = 0.52 * sc;
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68 * sc, 2), makeMat('#6db85c', 0.93));
        crown.position.y = 1.25 * sc; crown.castShadow = true;
        tree.add(trunk, crown);
        return tree;
      });
      h.root.position.set(bx, by, bz);
      this.dailyWorldGroup.add(h.root);
    }
  }

  public render(
    state: GameState,
    world: ActiveWorldView,
    time: GameTimeInfo,
    dt: number,
    front: { x: number; z: number },
    preview: PlacementPreviewState | null,
    playerGroundSpeed = 0,
    weather: WeatherKind = 'clear',
    moveMods: { sprint: boolean; creep: boolean } = { sprint: false, creep: false },
    zenRuntime: { raking: boolean; fountainPulse: number; catchRatio?: number } = { raking: false, fountainPulse: 0, catchRatio: 0 },
    extras?: {
      activeVisitorId?: string | null;
      activeTerraform?: TerraformingState;
      activePlacedFurniture?: readonly GameState['placedFurniture'][number][];
      activeFlowers?: readonly PlantedFlower[];
      dreamCode?: string | null;
      unreadMailCount?: number;
    }
  ) {
    if (this.contextLost || this.disposed) return;
    this.t += dt;
    const isIsland = state.player.scene === 'island', p = state.player;
    const activeTf = extras?.activeTerraform ?? state.terraforming;
    const sculptSig = world.isHome
      ? `${extras?.dreamCode ?? 'home'}|${Object.entries(activeTf.overrides)
          .filter(([, ov]) => ov.elevation !== undefined || ov.terrainType !== undefined)
          .map(([k, ov]) => `${k}:${ov.elevation ?? ''}:${ov.terrainType ?? ''}`)
          .sort()
          .join(';')}`
      : world.spec.id;
    if (this.renderedIslandId !== world.spec.id || (world.isHome && this.renderedSculptSig !== sculptSig)) {
      this.renderedSculptSig = sculptSig;
      this.rebuildIslandWorld(world, p);
    }

    this.islandRoot.visible = isIsland;
    const activeHol = getActiveHoliday(time.month, time.day, state.holidayOverride);
    this.isFestiveWinterFrame = shouldWearFestiveSantaHat(activeHol?.id ?? null, time.season, weather);
    const night = this.updateSky(time, p.scene, p.x, p.z, weather);
    this.weatherFx.update(weather, p.x, p.z, this.t, isIsland, time.season, night);
    const tStep = this.t;
    this.lightEmitters.length = 0;
    if (isIsland && world.isHome && this.isFestiveWinterFrame) {
      const plazaGlow = 1.45 + night * 1.15 + Math.sin(this.t * 3.2) * 0.14;
      this.pushLightEmitter(13.5, 2.2, 16.5, '#ffe378', plazaGlow, 10.5, 1.4, p.x, p.z);
    }
    this.bursts.update(dt);

    // Reset indoor free-orbit angle gracefully when transitioning between rooms
    if (this.lastCameraScene !== p.scene) {
      this.lastCameraScene = p.scene;
      this.indoorCamYaw = 0;
      this.indoorCamPitch = 0.72;
    }

    // Update camera & view frustum BEFORE prop/entity sync so frustum compaction is exact for the current frame!
    if (isIsland) {
      // ACNH 3 discrete vertical camera presets (0=Overhead, 1=Standard, 2=Low/Sky View; NO horizontal spin!)
      const tiltY = this.overworldTiltPreset === 0 ? 12.6 : this.overworldTiltPreset === 2 ? 4.5 : 8.8;
      const tiltZ = this.overworldTiltPreset === 0 ? 6.2 : this.overworldTiltPreset === 2 ? 12.4 : 10.2;
      const lookY = this.overworldTiltPreset === 2 ? 1.45 : this.overworldTiltPreset === 0 ? 0.25 : 0.52;
      this.camTgtTmp.set(p.x, p.y + lookY, p.z);
      this.camOffTmp.set(0, tiltY * this.zoom, tiltZ * this.zoom);
    } else {
      // INDOORS: Free 360° room orbit controlled smoothly by Right Stick!
      let roomDist = 9.5;
      if (p.scene === 'tent') {
        this.camTgtTmp.set(TENT_WIDTH / 2, 0.55, TENT_DEPTH / 2 + 0.15);
        roomDist = 9.2;
      } else if (p.scene === 'house') {
        this.camTgtTmp.set(HOUSE_WIDTH / 2, 0.55, HOUSE_DEPTH / 2 + 0.15);
        roomDist = 10.6;
      } else if (p.scene === 'shop') {
        this.camTgtTmp.set(SHOP_WIDTH * 0.5 + (p.x - SHOP_WIDTH * 0.5) * 0.35, 0.6, SHOP_DEPTH * 0.5 + 0.15);
        roomDist = 11.4;
      } else {
        this.camTgtTmp.set(MUSEUM_WIDTH * 0.5 + (p.x - MUSEUM_WIDTH * 0.5) * 0.55, 0.7, MUSEUM_DEPTH * 0.5 + 0.15);
        roomDist = 12.4;
      }
      const r = roomDist * this.zoom;
      const horiz = Math.cos(this.indoorCamPitch) * r;
      this.camOffTmp.set(
        Math.sin(this.indoorCamYaw) * horiz,
        Math.sin(this.indoorCamPitch) * r,
        Math.cos(this.indoorCamYaw) * horiz
      );
    }
    if (this.debugCamOverride) {
      this.camera.position.set(
        this.debugCamOverride.pos[0],
        this.debugCamOverride.pos[1],
        this.debugCamOverride.pos[2]
      );
      this.camera.lookAt(
        this.debugCamOverride.target[0],
        this.debugCamOverride.target[1],
        this.debugCamOverride.target[2]
      );
    } else {
      const camAlpha = 1 - Math.exp(-7 * Math.min(0.1, dt));
      this.camTgt.lerp(this.camTgtTmp, camAlpha);
      this.camDesiredPos.copy(this.camTgtTmp).add(this.camOffTmp);
      this.camPos.lerp(this.camDesiredPos, camAlpha);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTgt);
    }
    this.camera.updateMatrixWorld();
    this.projScreenMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.camFrustum.setFromProjectionMatrix(this.projScreenMat);

    // Subtle soft wool footstep dust puffs while Pip trots!
    if (playerGroundSpeed > 1.35) {
      this.stepDustTimer += dt;
      if (this.stepDustTimer >= 0.34) {
        this.stepDustTimer = 0;
        this.bursts.spawn('dust', p.x - Math.sin(p.yaw) * 0.2, p.y + 0.08, p.z - Math.cos(p.yaw) * 0.2);
      }
    } else {
      this.stepDustTimer = 0.2;
    }

    // Update all 4 living 3D interior rooms (Tent, House, Smush Mart, Smush Museum)
    this.interiors.update(state, this.t, dt, (x, y, z, color, intensity, distance, decay) => {
      this.pushLightEmitter(x, y, z, color, intensity, distance, decay, p.x, p.z);
    });

    // Live Indoor Shopkeeper Barnaby & Curator Prof. Rufus standing proudly on their step-rugs!
    if (p.scene === 'shop') {
      const bDef = getVillagerDef('shopkeeper_barnaby');
      const vRun = state.villagers.find((v) => v.id === 'shopkeeper_barnaby');
      if (bDef) {
        const bx = INTERIOR_STATIONS.shop.barnaby.x, bz = INTERIOR_STATIONS.shop.barnaby.z;
        const yaw = Math.atan2(p.x - bx, p.z - bz);
        this.syncDog('indoor_barnaby', this.interiors.shopRoot, bDef.modelPath, bDef.breedId, bDef.coatId, bDef.accessory, bx, 0.14, bz, yaw, vRun?.animState ?? 'idle', dt);
      }
    } else if (p.scene === 'museum') {
      const rDef = getVillagerDef('curator_rufus');
      const vRun = state.villagers.find((v) => v.id === 'curator_rufus');
      if (rDef) {
        const rx = INTERIOR_STATIONS.museum.rufus.x, rz = INTERIOR_STATIONS.museum.rufus.z;
        const yaw = Math.atan2(p.x - rx, p.z - rz);
        this.syncDog('indoor_rufus', this.interiors.museumRoot, rDef.modelPath, rDef.breedId, rDef.coatId, rDef.accessory, rx, 0.12, rz, yaw, vRun?.animState ?? 'idle', dt);
      }
    }

    if (isIsland) {
      this.waterFx?.update(this.t, night, this.sun.color, this.skyBgColor, p.x, p.z);
      this.meadowFx?.update(this.t);
      if (world.isHome) {
        this.syncHomePaths(world, activeTf, state.patterns.patterns);
        this.syncHomeFlowers(world, extras?.activeFlowers ?? state.flowers);
        this.syncDailyWorldSpawns(world, state, Boolean(extras?.dreamCode));
        if (this.mailboxFlagObj) {
          this.mailboxFlagObj.visible = (extras?.unreadMailCount ?? 0) > 0;
          this.mailboxFlagObj.rotation.z = Math.sin(this.t * 4.5) * 0.14;
        }
      }

      // Animate bobbing seaplane + spinning propeller!
      if (this.seaplaneGroup) {
        this.seaplaneGroup.position.y = this.seaplaneBaseY + Math.sin(tStep * 2.4) * 0.045;
        this.seaplaneGroup.rotation.z = Math.sin(tStep * 1.8) * 0.04;
        this.seaplaneGroup.rotation.x = Math.cos(tStep * 1.5) * 0.03;
      }
      if (this.seaplanePropeller) {
        this.seaplanePropeller.rotation.z = tStep * 14.0;
      }
      if (this.landmarkLightSpec) {
        const lmI = 0.9 + night * 2.2 + Math.sin(tStep * 4.5) * 0.25;
        this.pushLightEmitter(this.landmarkLightSpec.x, this.landmarkLightSpec.y, this.landmarkLightSpec.z, this.landmarkLightSpec.color, lmI, this.landmarkLightSpec.distance, 1.5, p.x, p.z);
      }
      if (world.chest && this.chestGroup) {
        const unlocked = world.chest.unlocked;
        const opened = world.chest.opened;
        if (this.chestLid) {
          this.chestLid.rotation.x = opened ? -1.16 : 0;
        }
        const chI = unlocked && !opened ? 1.8 + Math.sin(tStep * 7) * 0.45 : opened ? 0.5 : 0;
        if (chI > 0) {
          this.pushLightEmitter(world.chest.x + 0.5, world.chest.elevation + 0.85, world.chest.z + 0.5, '#ffe075', chI, 6.5, 1.5, p.x, p.z);
        }
        if (this.chestHalo) {
          this.chestHalo.visible = unlocked && !opened;
          const sc = 1 + Math.sin(tStep * 6) * 0.14;
          this.chestHalo.scale.setScalar(sc);
        }
        this.chestGroup.position.y = world.chest.elevation + (unlocked && !opened ? Math.abs(Math.sin(tStep * 6.5)) * 0.09 : 0);
      }
    }

    // Home Island Tent <-> Cozy House + Animated Chimney Wool Smoke
    if (world.isHome && this.upgraded !== state.loan.houseUpgraded) {
      this.upgraded = state.loan.houseUpgraded;
      this.chimneySmoke?.dispose();
      disposeDynamicEntity(this.homeSlot);
      this.homeSlot.clear();
      this.chimneySmoke = null;
      const k = this.upgraded ? 'player_house' : 'player_tent';
      if (this.upgraded) {
        const smoke = buildChimneySmokeEmitter();
        smoke.group.position.set(-0.8, 2.575, -0.338);
        smoke.applyFeltTextures(this.feltMottleTex, this.feltNormalTex);
        this.homeSlot.add(smoke.group);
        this.chimneySmoke = smoke;
      }
      const h = this.assetManager.loadOrFallback(aPath(k), () => buildProp(k), (loaded) => {
        this.trackWins(loaded.root);
        if (this.upgraded && this.chimneySmoke) {
          const marker = loaded.root.getObjectByName('ChimneyEmitter');
          if (marker) {
            loaded.root.updateMatrixWorld(true);
            const worldPos = new THREE.Vector3();
            marker.getWorldPosition(worldPos);
            this.chimneySmoke.group.position.copy(loaded.root.worldToLocal(worldPos));
          }
        }
      });
      this.trackWins(h.root); this.homeSlot.add(h.root);
    }
    if (isIsland && world.isHome && this.chimneySmoke) {
      this.chimneySmoke.update(this.t, night);
    }

    const isPlayerZenRaking = isIsland && world.isHome && zenRuntime.raking && !p.equippedTool;
    // Dynamically lift Pip's paws over live displaced Zen sand dunes (1.6cm soft sand cushion, ZERO dune clipping!)
    let playerRenderY = p.y;
    if (
      isIsland &&
      world.isHome &&
      this.zenGardenFx &&
      p.x >= HOME_ZEN_GARDEN.minX &&
      p.x <= HOME_ZEN_GARDEN.maxX &&
      p.z >= HOME_ZEN_GARDEN.minZ &&
      p.z <= HOME_ZEN_GARDEN.maxZ
    ) {
      const liveSandY = this.zenGardenFx.sampleSandSurfaceWorldY(p.x, p.z) - 0.016;
      if (liveSandY > playerRenderY) playerRenderY = liveSandY;
    }
    const pMp = getBreedConfig(p.breedId).modelPath;
    this.syncDog(
      'player', this.scene, pMp, p.breedId, p.coatId, 'none',
      p.x, playerRenderY, p.z, p.yaw, p.animState, dt,
      isIsland ? p.equippedTool : null,
      p.toolSwingTimer,
      isIsland ? p.toolAction : 'none',
      p.toolActionDuration,
      isIsland ? state.fishing.phase : 'idle',
      playerGroundSpeed,
      moveMods.creep,
      moveMods.sprint,
      weather,
      !isIsland,
      false,
      isPlayerZenRaking,
      zenRuntime.catchRatio ?? 0
    );
    this.syncPlayerSweaterAndSilhouette(state.patterns, world, isIsland, state.loan.houseUpgraded, p.x, playerRenderY, p.z);

    // Solve ground-locked 2-point trailing Kyoto wooden kumade rake behind Pip & sync sand carving on the exact same frame!
    let trailingRakeHead: { prevX: number; prevZ: number; x: number; z: number } | null = null;
    if (isPlayerZenRaking && this.zenGardenFx) {
      const playerVis = this.dogs.get('player');
      const rakeMount = playerVis?.handle.toolMount ?? playerVis?.rig?.toolMount ?? null;
      if (rakeMount && playerVis) {
        playerVis.handle.root.updateMatrixWorld(true);
        rakeMount.getWorldPosition(this.rakeGripWorldTmp);
      } else {
        const cosY = Math.cos(p.yaw);
        const sinY = Math.sin(p.yaw);
        this.rakeGripWorldTmp.set(p.x - cosY * 0.20 - sinY * 0.24, p.y + 0.34, p.z + sinY * 0.20 - cosY * 0.24);
      }

      this.zenTrailingSolver.step(
        this.rakeGripWorldTmp,
        p.yaw,
        (wx, wz) => this.zenGardenFx!.sampleSandSurfaceWorldY(wx, wz),
        dt,
        HOME_ZEN_STONES,
        {
          minX: HOME_ZEN_GARDEN.minX + 0.18,
          maxX: HOME_ZEN_GARDEN.maxX - 0.18,
          minZ: HOME_ZEN_GARDEN.minZ + 0.18,
          maxZ: HOME_ZEN_GARDEN.maxZ - 0.18
        }
      );

      if (!this.zenTrailingRake) {
        this.zenTrailingRake = buildArticulatedTrailingZenRake();
        this.islandRoot.add(this.zenTrailingRake.root);
      } else if (this.zenTrailingRake.root.parent !== this.islandRoot) {
        this.islandRoot.add(this.zenTrailingRake.root);
      }
      this.zenTrailingRake.updatePose(
        this.rakeGripWorldTmp,
        this.zenTrailingSolver.headPos,
        this.zenTrailingSolver.dragYaw,
        playerGroundSpeed > 0.12,
        this.t
      );
      this.zenTrailingRake.root.visible = true;

      trailingRakeHead = {
        prevX: this.zenTrailingSolver.prevHeadPos.x,
        prevZ: this.zenTrailingSolver.prevHeadPos.z,
        x: this.zenTrailingSolver.headPos.x,
        z: this.zenTrailingSolver.headPos.z
      };
    } else {
      this.zenTrailingSolver.initialized = false;
      if (this.zenTrailingRake) this.zenTrailingRake.root.visible = false;
    }

    if (isIsland && world.isHome && this.zenGardenFx) {
      this.zenGardenFx.update(state.zenGarden, {
        dt,
        t: this.t,
        night,
        sunColor: this.sun.color,
        isRaking: isPlayerZenRaking,
        fountainPulse: zenRuntime.fountainPulse,
        playerX: p.x,
        playerZ: p.z,
        playerYaw: p.yaw,
        playerSpeed: playerGroundSpeed,
        trailingRakeHead,
        viewportHeightPx: this.renderer.domElement.clientHeight || window.innerHeight,
        pushLight: (x, y, z, color, intensity, distance, decay) =>
          this.pushLightEmitter(x, y, z, color, intensity, distance, decay, p.x, p.z)
      });
    }

    if (isIsland) {
      for (const v of world.villagers) {
        const vdx = v.x - p.x, vdz = v.z - p.z;
        const vDt = vdx * vdx + vdz * vdz > 28 * 28 ? 0 : dt;
        const vTool = v.heldTool ?? null;
        const vAction = v.toolAction ?? 'none';
        const vSwing = v.toolSwingTimer ?? 0;
        const vDur = v.toolActionDuration ?? 0.32;
        const vFishPhase = v.fishingPhase ?? 'idle';
        const vSeated = Boolean(v.sitting);
        const vStandingStill = vSeated || vFishPhase !== 'idle' || v.activityPhase === 'perform' || v.animState !== 'walk';
        const vSpeed = vStandingStill ? 0 : (v.isCreeping ? 0.88 : 1.45);
        const vAnim: CharacterAnimState = vFishPhase !== 'idle' || vSeated ? 'idle' : v.animState;
        if (world.isHome) {
          const d = getVillagerDef(v.id);
          if (d) {
            this.syncDog(
              v.id, this.islandRoot, d.modelPath, d.breedId, d.coatId, d.accessory,
              v.x, v.y, v.z, v.yaw, vAnim, vDt,
              vTool, vSwing, vAction, vDur, vFishPhase, vSpeed,
              Boolean(v.isCreeping), false, weather, false, vSeated
            );
          } else {
            const rv = state.recruitedVillagers.find((r) => r.id === v.id);
            if (rv) {
              this.syncDog(
                v.id, this.islandRoot, getBreedConfig(rv.breedId).modelPath, rv.breedId, rv.coatId, 'none',
                v.x, v.y, v.z, v.yaw, vAnim, vDt,
                vTool, vSwing, vAction, vDur, vFishPhase, vSpeed,
                Boolean(v.isCreeping), false, weather, false, vSeated
              );
            }
          }
        } else {
          const d = world.npcDefs.get(v.id);
          if (d) {
            const mp = getBreedConfig(d.breedId).modelPath;
            this.syncDog(
              v.id, this.islandRoot, mp, d.breedId, d.coatId, 'none',
              v.x, v.y, v.z, v.yaw, vAnim, vDt,
              vTool, vSwing, vAction, vDur, vFishPhase, vSpeed,
              Boolean(v.isCreeping), false, weather, false, vSeated
            );
          }
        }
        this.syncMoodSprite(v.id, v.x, v.y, v.z, v.thoughtEmoji ?? null, dt);
        const npcFishingOn = vTool === 'fishing_rod' && vFishPhase !== 'idle' && v.bobberX !== undefined && v.bobberZ !== undefined;
        this.syncNpcFishingVisual(
          v.id,
          npcFishingOn,
          vFishPhase,
          vSwing,
          vDur,
          vAction,
          v.x, v.y, v.z, v.yaw,
          v.bobberX ?? v.x,
          v.bobberY ?? v.y,
          v.bobberZ ?? v.z
        );
      }

      // Render Active Daily Visiting NPC on Home Island (Finn, Pippa, Luna, Capt. Barnacle, Truffle, or K.K. Snort!)
      const activeVisitorId = world.isHome && !extras?.dreamCode ? (extras?.activeVisitorId ?? state.visitors?.activeVisitorId ?? null) : null;
      const activeVisitorDef = activeVisitorId ? VISITORS_BY_ID[activeVisitorId] : null;
      if (activeVisitorDef) {
        const vx = activeVisitorDef.spotX, vz = activeVisitorDef.spotZ;
        const vy = world.terrainField.sampleHeight(vx, vz);
        const vyaw = Math.atan2(p.x - vx, p.z - vz);
        this.syncDog(
          'active_visitor_npc',
          this.islandRoot,
          getBreedConfig(activeVisitorDef.breedId).modelPath,
          activeVisitorDef.breedId,
          activeVisitorDef.coatId,
          activeVisitorDef.accessory,
          vx, vy, vz, vyaw,
          'idle',
          dt
        );
        this.syncMoodSprite('active_visitor_npc', vx, vy, vz, activeVisitorDef.icon, dt);
      } else {
        const existingVisitor = this.dogs.get('active_visitor_npc');
        if (existingVisitor) {
          disposeDynamicEntity(existingVisitor.handle.root);
          existingVisitor.handle.root.parent?.remove(existingVisitor.handle.root);
          this.dogs.delete('active_visitor_npc');
        }
        this.syncMoodSprite('active_visitor_npc', 0, -50, 0, null, dt);
      }

      // Tactile Exploration Puzzle Nodes (Melody Bells, Linked Lanterns, Paw-Boulders & Plates, Star Trails, Reset)
      syncPool(this.challengeVis, world.challengeNodes, (n) => n.id, (n) => {
        const root = new THREE.Group();
        const modelWrap = new THREE.Group();
        const glowMats: THREE.MeshStandardMaterial[] = [];
        const collectGlow = (obj: THREE.Object3D) => {
          glowMats.length = 0;
          obj.traverse((c) => {
            const m = c as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                const nm = mat.name.toLowerCase();
                if (c.name === 'LanternGlow' || c.name === 'BellGlow' || c.name === 'PlateGlow' || nm.includes('glow')) {
                  mat.toneMapped = false;
                  glowMats.push(mat);
                } else if (n.kind === 'star_shard') {
                  mat.emissive.set('#f5b832');
                  mat.emissiveIntensity = 1.45;
                  mat.toneMapped = false;
                }
              }
            }
          });
        };

        if (n.kind === 'melody_conductor') {
          const base = this.assetManager.loadOrFallback(aPath('fossil_plinth'), () => buildProp('fossil_plinth'));
          const star = this.assetManager.loadOrFallback(aPath('star_shard'), () => buildProp('star_shard'));
          star.root.position.y = 0.78;
          star.root.scale.setScalar(1.05);
          modelWrap.add(base.root, star.root);
        } else {
          const h = this.assetManager.loadOrFallback(aPath(n.kind), () => buildProp(n.kind), (loaded) => collectGlow(loaded.root));
          collectGlow(h.root);
          if (n.kind === 'star_shard') {
            modelWrap.scale.setScalar(1.32);
            // Soft golden vertical starlight beam so Star Shards are unmistakable even near trees/terrain!
            sharedStarBeamGeo ??= new THREE.CylinderGeometry(0.05, 0.24, 1.75, 12, 1, true);
            const beamMat = new THREE.MeshBasicMaterial({ color: '#ffe57f', transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
            beamMat.userData.__isClonedInstanceMat = true;
            const beam = new THREE.Mesh(sharedStarBeamGeo, beamMat);
            beam.position.y = 0.88;
            modelWrap.add(beam);
          }
          modelWrap.add(h.root);
        }
        root.add(modelWrap);

        const ringColor =
          n.kind === 'melody_bell' ? (n.colorHex ?? 0xffd166)
            : n.kind === 'melody_conductor' ? 0xffdf64
              : n.kind === 'puzzle_reset' ? 0x7dd3fc
                : n.kind === 'paw_plate' ? 0x86efac
                  : n.kind === 'challenge_lantern' ? 0x9be7ff
                    : 0xffdf64;
        let ring: THREE.Mesh | null = null;
        sharedChallengeRingGeo ??= new THREE.RingGeometry(0.34, 0.48, 22).rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: n.kind === 'paw_boulder' ? 0 : 0.78, side: THREE.DoubleSide });
        ringMat.userData.__isClonedInstanceMat = true;
        ring = new THREE.Mesh(sharedChallengeRingGeo, ringMat);
        if (n.kind === 'paw_boulder') {
          ring.visible = false;
          ring.scale.setScalar(1.28);
        }
        if (ring) { ring.position.y = 0.045; root.add(ring); }

        const sx = n.x + 0.5, sz = n.z + 0.5;
        root.position.set(sx, n.elevation, sz);
        this.islandRoot.add(root);
        return { root, modelWrap, ring, glowMats, collectProgress: n.activated ? 1 : 0, curX: sx, curZ: sz };
      }, (n, v) => {
        const pulse = n.pulseTimer ?? 0;
        if (n.kind === 'star_shard') {
          if (!n.activated) {
            v.collectProgress = 0;
            v.root.visible = true;
            v.modelWrap.visible = true;
            v.modelWrap.scale.setScalar(1.32);
            v.modelWrap.position.y = 0.50 + Math.sin(tStep * 3.8 + n.x) * 0.13;
            v.modelWrap.rotation.y = tStep * 2.2 + n.z;
            this.pushLightEmitter(n.x + 0.5, n.elevation + 0.72, n.z + 0.5, '#ffe678', 0.9 + night * 1.1, 7.2, 1.5, p.x, p.z);
            if (v.ring) {
              v.ring.visible = true;
              v.ring.scale.setScalar(0.92 + Math.sin(tStep * 5 + n.x) * 0.16);
              (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.75;
            }
          } else if (v.collectProgress < 1) {
            v.collectProgress = Math.min(1, v.collectProgress + dt * 3.8);
            const u = v.collectProgress;
            v.root.visible = true;
            v.modelWrap.visible = true;
            v.modelWrap.position.y = 0.42 + u * 0.85;
            v.modelWrap.rotation.y += dt * 16;
            v.modelWrap.scale.setScalar(Math.max(0.01, 1.26 * (1 - u * u)));
            if (v.ring) {
              v.ring.visible = true;
              v.ring.scale.setScalar(1.0 + u * 1.35);
              (v.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - u));
            }
          } else {
            v.root.visible = false;
          }
        } else if (n.kind === 'melody_bell') {
          const isTargeted = n.id === world.targetedChallengeNodeId;
          v.root.visible = true;
          v.modelWrap.rotation.z = pulse > 0 ? Math.sin(pulse * 28) * 0.16 * (pulse / 0.55) : Math.sin(tStep * 1.8 + (n.index ?? 0)) * 0.018;
          const targetLift = isTargeted ? 1.08 + Math.sin(tStep * 6) * 0.03 : 1.0;
          v.modelWrap.scale.setScalar(targetLift + (pulse > 0 ? Math.sin((pulse / 0.55) * Math.PI) * 0.12 : 0));
          const hex = `#${(n.colorHex ?? 0xffd166).toString(16).padStart(6, '0')}`;
          if (pulse > 0 || n.activated || isTargeted) {
            this.pushLightEmitter(n.x + 0.5, n.elevation + 0.95, n.z + 0.5, hex, pulse > 0 ? 2.1 : isTargeted ? 1.35 : 0.85, 6.5, 1.5, p.x, p.z);
          }
          for (const gm of v.glowMats) {
            gm.emissive.set(hex);
            gm.emissiveIntensity = pulse > 0 ? 2.4 : isTargeted ? 1.55 : n.activated ? 1.25 : 0.28;
          }
          if (v.ring) {
            v.ring.visible = true;
            const mat = v.ring.material as THREE.MeshBasicMaterial;
            mat.color.setHex(isTargeted ? 0xffffff : (n.colorHex ?? 0xffd166));
            v.ring.scale.setScalar(pulse > 0 ? 1.28 : isTargeted ? 1.22 + Math.sin(tStep * 7) * 0.08 : n.activated ? 1.04 : 0.94 + Math.sin(tStep * 4 + (n.index ?? 0)) * 0.08);
            mat.opacity = pulse > 0 || isTargeted ? 0.98 : n.activated ? 0.88 : 0.58;
          }
        } else if (n.kind === 'melody_conductor') {
          const isTargeted = n.id === world.targetedChallengeNodeId;
          v.root.visible = true;
          const starChild = v.modelWrap.children[1];
          if (starChild) {
            starChild.rotation.y = tStep * 2.0;
            starChild.position.y = 0.82 + Math.sin(tStep * 3.8) * 0.09 + (pulse > 0 ? 0.12 : isTargeted ? 0.07 : 0);
          }
          this.pushLightEmitter(n.x + 0.5, n.elevation + 1.0, n.z + 0.5, '#ffe072', 1.0 + (pulse > 0 ? 1.2 : isTargeted ? 0.6 : 0), 6.5, 1.5, p.x, p.z);
          if (v.ring) {
            const mat = v.ring.material as THREE.MeshBasicMaterial;
            mat.color.setHex(isTargeted ? 0xffffff : 0xffdf64);
            mat.opacity = isTargeted ? 0.98 : 0.78;
            v.ring.scale.setScalar((isTargeted ? 1.18 : 0.95) + Math.sin(tStep * 4.2) * 0.14 + (pulse > 0 ? 0.25 : 0));
          }
        } else if (n.kind === 'paw_boulder') {
          const isTargeted = n.id === world.targetedChallengeNodeId;
          v.root.visible = true;
          const tx = n.x + 0.5, tz = n.z + 0.5;
          if (Math.hypot(tx - v.curX, tz - v.curZ) > 2.4) {
            v.curX = tx;
            v.curZ = tz;
          } else {
            const k = 1 - Math.exp(-14 * dt);
            v.curX += (tx - v.curX) * k;
            v.curZ += (tz - v.curZ) * k;
          }
          const hop = pulse > 0 ? Math.sin((pulse / 0.32) * Math.PI) * 0.08 : 0;
          v.root.position.set(v.curX, n.elevation + hop, v.curZ);
          v.modelWrap.rotation.z = pulse > 0 ? Math.sin(pulse * 26) * 0.075 : 0;
          v.modelWrap.scale.setScalar(isTargeted ? 1.04 + Math.sin(tStep * 6) * 0.015 : 1.0);
          if (isTargeted) {
            this.pushLightEmitter(v.curX, n.elevation + 0.72, v.curZ, '#ffe38a', 0.95, 5.2, 1.5, p.x, p.z);
          }
          if (v.ring) {
            v.ring.visible = isTargeted && !n.activated;
            if (v.ring.visible) {
              const mat = v.ring.material as THREE.MeshBasicMaterial;
              mat.color.setHex(0xfff3b0);
              mat.opacity = 0.92;
              v.ring.scale.setScalar(1.32 + Math.sin(tStep * 6.5) * 0.08);
            }
          }
        } else if (n.kind === 'paw_plate') {
          v.root.visible = true;
          for (const gm of v.glowMats) {
            gm.emissive.set(n.activated ? '#4ef29b' : '#ffc857');
            gm.emissiveIntensity = n.activated ? 1.95 : 0.45 + Math.sin(tStep * 4 + (n.index ?? 0)) * 0.14;
          }
          if (n.activated) {
            this.pushLightEmitter(n.x + 0.5, n.elevation + 0.55, n.z + 0.5, '#68f2a8', 1.4, 5.5, 1.5, p.x, p.z);
          }
          if (v.ring) {
            v.ring.visible = !n.activated;
            v.ring.scale.setScalar(0.96 + Math.sin(tStep * 4.5 + (n.index ?? 0)) * 0.1);
          }
        } else if (n.kind === 'puzzle_reset') {
          const isTargeted = n.id === world.targetedChallengeNodeId;
          v.root.visible = true;
          v.modelWrap.rotation.y = pulse > 0 ? Math.sin(pulse * 20) * 0.22 : 0;
          v.modelWrap.scale.setScalar((isTargeted ? 1.07 : 1.0) + (pulse > 0 ? Math.sin((pulse / 0.45) * Math.PI) * 0.14 : 0));
          for (const gm of v.glowMats) {
            gm.emissive.set('#66ccff');
            gm.emissiveIntensity = pulse > 0 ? 2.2 : isTargeted ? 1.5 : 0.78 + Math.sin(tStep * 3.5) * 0.16;
          }
          if (v.ring) {
            const mat = v.ring.material as THREE.MeshBasicMaterial;
            mat.color.setHex(isTargeted ? 0xffffff : 0x7dd3fc);
            mat.opacity = isTargeted ? 0.98 : 0.78;
            v.ring.scale.setScalar((isTargeted ? 1.18 : 0.92) + Math.sin(tStep * 4.5) * 0.1);
          }
        } else {
          // Constellation Linked Lantern: unmistakable blazing golden LIT vs cool dark-slate UNLIT + linked-neighbor preview!
          const isTargeted = n.id === world.targetedChallengeNodeId;
          const targetedLantern = world.targetedChallengeNodeId
            ? world.challengeNodes.find((o) => o.id === world.targetedChallengeNodeId && o.kind === 'challenge_lantern')
            : null;
          const isLinkedPreview = Boolean(
            !isTargeted &&
            targetedLantern &&
            n.index !== undefined &&
            targetedLantern.linkedIndices?.includes(n.index)
          );
          v.root.visible = true;
          const lInt = n.activated ? 1.85 + night * 1.5 + Math.sin(tStep * 11 + n.x) * 0.28 : isTargeted ? 0.95 : isLinkedPreview ? 0.6 : 0.08;
          this.pushLightEmitter(n.x + 0.5, n.elevation + 0.72, n.z + 0.5, '#ffb84d', lInt, 7.5, 1.5, p.x, p.z);
          const scBase = isTargeted ? 1.10 : isLinkedPreview ? 1.05 + Math.sin(tStep * 7) * 0.03 : n.activated ? 1.03 : 0.96;
          v.modelWrap.scale.setScalar(scBase + (pulse > 0 ? Math.sin((pulse / 0.45) * Math.PI) * 0.14 : 0));
          if (v.ring) {
            v.ring.visible = true;
            const mat = v.ring.material as THREE.MeshBasicMaterial;
            mat.color.setHex(
              isTargeted ? 0xffffff
                : isLinkedPreview ? 0xfff0a6
                  : n.activated ? 0xffcf40
                    : 0x4b6375
            );
            mat.opacity = isTargeted ? 0.98 : isLinkedPreview ? 0.92 : n.activated ? 0.94 : 0.48;
            v.ring.scale.setScalar(
              (isTargeted ? 1.24 : isLinkedPreview ? 1.14 : n.activated ? 1.08 : 0.88) + Math.sin(tStep * 5 + n.z) * 0.09
            );
          }
          for (const gm of v.glowMats) {
            gm.emissive.set(n.activated ? '#ffbe3b' : '#263642');
            gm.emissiveIntensity = n.activated ? 2.35 + Math.sin(tStep * 9 + n.x) * 0.25 : 0.06;
          }
        }
      });

      // Frustum-compacted GPU-instanced Trees (Oak & Pine with Shell Fur + Fruit!), Rocks & Dig Spots!
      this.syncInstancedProps(world, p.x, p.z);

      syncPool(this.critterVis, world.critters, (x) => x.uid, (c) => {
        const root = new THREE.Group();
        const modelWrap = new THREE.Group();
        const handle = this.assetManager.loadOrFallback(
          CRITTERS_BY_ID[c.critterId]?.modelPath ?? `/assets/models/critters/${c.critterId}.glb`,
          () => buildProceduralCritter(c.critterId)
        );
        modelWrap.add(handle.root); root.add(modelWrap);
        let ripples: WaterRippleHandle | undefined;
        if (c.category === 'water') {
          const shadowBoost =
            CRITTERS_BY_ID[c.critterId]?.shadowSize === 'fin' ? 1.15
              : CRITTERS_BY_ID[c.critterId]?.shadowSize === 'large' ? 1.08
                : CRITTERS_BY_ID[c.critterId]?.shadowSize === 'small' ? 0.88
                  : 1.0;
          const waterScale = (c.critterId === 'pug_fish' || c.critterId === 'puffer_pekingese'
            ? 1.24
            : c.critterId === 'tuxedo_boston_otter'
              ? 1.18
              : 1.16) * shadowBoost;
          modelWrap.scale.setScalar(waterScale);
          ripples = buildWaterCritterRipples(); root.add(ripples.group);
        } else {
          modelWrap.scale.setScalar(1.12);
        }
        this.islandRoot.add(root); return { root, modelWrap, handle, ripples };
      }, (c, v) => {
        const cdx = c.x - p.x, cdz = c.z - p.z;
        const cDistSq = cdx * cdx + cdz * cdz;
        if (cDistSq > 36 * 36) {
          v.root.visible = false;
          return;
        }
        v.root.visible = true;
        const tAnim = this.t + c.phase;
        const mw = v.modelWrap;
        if (c.category === 'water') {
          const surfaceY = world.terrainField.sampleWaterSurfaceY(c.x, c.z);
          const isHooked = state.fishing.targetSpawnUid === c.uid && (state.fishing.phase === 'nibbling' || state.fishing.phase === 'biting');
          const hasRiggedSwim = this.assetManager.playExtraClip(v.handle, 'swim');

          if (hasRiggedSwim) {
            // Sleek rigged river-otter swimming: let the skeletal spine undulation, alternating webbed paws, and S-wave tail shine!
            if (cDistSq < 28 * 28) {
              this.assetManager.updateMixer(v.handle, dt, isHooked ? 1.85 : 1.05);
            }
            const otterBob = Math.sin(tAnim * (isHooked ? 11 : 3.8)) * (isHooked ? 0.036 : 0.014);
            v.root.position.set(c.x, surfaceY, c.z);
            mw.position.set(0, -0.09 + otterBob, 0);
            mw.rotation.set(
              Math.sin(tAnim * 3.8) * 0.035,
              c.yaw,
              Math.sin(tAnim * 3.1) * (isHooked ? 0.1 : 0.045)
            );
            if (v.ripples) {
              v.ripples.group.position.set(-Math.sin(c.yaw) * 0.1, 0.015, -Math.cos(c.yaw) * 0.1);
              v.ripples.update(this.t + c.phase, isHooked);
            }
            return;
          }

          const isSurfaceFloater = c.critterId === 'tuxedo_boston_otter' || c.critterId === 'bulldog_seal';
          const depthOffset = isSurfaceFloater ? -0.16 : -0.22;
          const swimBob = Math.sin(tAnim * (isHooked ? 12 : 3.4)) * (isHooked ? 0.055 : 0.025);
          const yawWiggle = Math.sin(tAnim * (isHooked ? 14 : 5.2)) * (isHooked ? 0.24 : 0.13);

          v.root.position.set(c.x, surfaceY, c.z);
          mw.position.set(0, depthOffset + swimBob, 0);
          mw.rotation.set(Math.sin(tAnim * 2.8) * 0.08, c.yaw + yawWiggle, Math.cos(tAnim * 3.6) * (isSurfaceFloater ? 0.11 : 0.07));
          const fl = Math.sin(tAnim * (isHooked ? 18 : 7.5));
          const finL = v.handle.root.getObjectByName('fin_left');
          const finR = v.handle.root.getObjectByName('fin_right');
          const tail = v.handle.root.getObjectByName('tail_fin');
          if (finL) finL.rotation.z = fl * 0.28;
          if (finR) finR.rotation.z = -fl * 0.28;
          if (tail) tail.rotation.y = Math.sin(tAnim * (isHooked ? 20 : 8.5)) * 0.34;
          if (v.ripples) { v.ripples.group.position.set(0, 0.015, 0); v.ripples.update(this.t + c.phase, isHooked); }
          return;
        }
        if (c.airborne) {
          v.root.position.set(c.x, c.y + Math.sin(tAnim * 6) * 0.055, c.z);
          mw.position.set(0, 0, 0);
          mw.rotation.set(Math.sin(tAnim * 4.5) * 0.12, c.yaw, Math.cos(tAnim * 5.2) * 0.14);
          mw.scale.setScalar(1.12);
          const fl = Math.sin(tAnim * 22) * 0.55;
          const wl = v.handle.root.getObjectByName('wing_left'), wr = v.handle.root.getObjectByName('wing_right');
          if (wl) wl.rotation.z = -0.2 + fl; if (wr) wr.rotation.z = 0.2 - fl;
        } else if (c.critterId === 'bearded_griffon_caterpillar') {
          const inch = Math.sin(tAnim * 6.4);
          v.root.position.set(c.x, c.y, c.z);
          mw.position.set(0, Math.max(0, -inch) * 0.025, 0);
          mw.rotation.set(inch * 0.08, c.yaw + Math.sin(tAnim * 3.2) * 0.12, 0);
          mw.scale.set(1.12 * (1 - inch * 0.06), 1.12 * (1 - inch * 0.11), 1.12 * (1 + inch * 0.16));
        } else {
          const waddle = Math.sin(tAnim * 8.2);
          v.root.position.set(c.x, c.y, c.z);
          mw.position.set(0, Math.abs(waddle) * 0.028, 0);
          mw.rotation.set(Math.abs(waddle) * 0.06, c.yaw, waddle * 0.14);
          mw.scale.setScalar(1.12);
        }
      });

      const f = state.fishing, on = f.phase !== 'idle';
      this.bobber.visible = this.line.visible = on;
      if (!on) {
        this.castSplashDone = false;
      } else {
        const playerVis = this.dogs.get('player');
        if (playerVis?.handle.toolRodTip) {
          playerVis.handle.root.updateMatrixWorld(true);
          playerVis.handle.toolRodTip.getWorldPosition(this.rodTipWorld);
        } else {
          this.rodTipWorld.set(p.x + Math.sin(p.yaw) * 0.85, p.y + 1.05, p.z + Math.cos(p.yaw) * 0.85);
        }

        const castProgress =
          f.phase === 'casting'
            ? (p.toolAction === 'fishing_cast' && p.toolActionDuration > 0
              ? 1 - p.toolSwingTimer / p.toolActionDuration
              : 1 - f.timer / 0.52)
            : 1;
        if (f.phase === 'casting' && castProgress < 0.35) this.castSplashDone = false;

        const bobInfo = computeFishingBobberPosition(
          f.phase,
          castProgress,
          this.rodTipWorld,
          f.bobberX,
          f.bobberY,
          f.bobberZ,
          this.t,
          this.bobberWorldPos
        );
        if (bobInfo.splashNow && !this.castSplashDone) {
          this.castSplashDone = true;
          this.bursts.spawn('dust', f.bobberX, f.bobberY + 0.08, f.bobberZ, '#e0f7ff');
        }

        this.bobber.position.copy(this.bobberWorldPos);
        const tiltAmp = f.phase === 'biting' ? 0.34 : f.phase === 'nibbling' ? 0.24 : bobInfo.inAir ? 0.28 : 0.12;
        this.bobber.rotation.set(
          Math.sin(tStep * (f.phase === 'biting' ? 18 : 4.5)) * tiltAmp,
          tStep * 0.9,
          Math.cos(tStep * (f.phase === 'biting' ? 16 : 3.8)) * tiltAmp
        );
        this.bang.visible = f.phase === 'biting';

        this.bobberTopWorld.set(this.bobberWorldPos.x, this.bobberWorldPos.y + 0.18, this.bobberWorldPos.z);
        const attr = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        updateCurvedFishingLine(attr, this.rodTipWorld, this.bobberTopWorld, f.phase, castProgress, this.t);
      }
    }

    // Placed Furniture (shown on Home Island, Nap Dream, Starter Tent, and Cozy House — zero per-frame array allocation!)
    const sourceFurn = extras?.activePlacedFurniture ?? state.placedFurniture;
    let activeFurn: readonly GameState['placedFurniture'][number][];
    if (world.isHome) {
      activeFurn = sourceFurn;
    } else {
      this.activeFurnScratch.length = 0;
      for (let i = 0; i < sourceFurn.length; i++) {
        const f = sourceFurn[i];
        if (f.scene !== 'island') this.activeFurnScratch.push(f);
      }
      activeFurn = this.activeFurnScratch;
    }
    const fPosAndRot = (fid: string, rot: Rotation90, sc: SceneId, x: number, z: number): { pos: [number, number, number]; yaw: number } => {
      const def = FURNITURE_BY_ID[fid];
      const fp = getRotatedFootprint(fid, rot);
      let cx = x + fp.width * 0.5;
      let cz = z + fp.depth * 0.5;
      const baseY = isIndoorScene(sc) ? 0 : world.terrainField.sampleHeight(cx, cz);
      let effectiveRot: Rotation90 = rot;
      if (isIndoorScene(sc) && def?.slot === 'wall') {
        const rw = sc === 'tent' ? 6 : 8;
        if (z === 0) {
          cz = 0.14;
          effectiveRot = 0;
        } else if (x === 0) {
          cx = 0.14;
          effectiveRot = 270;
        } else if (x >= rw - 1) {
          cx = rw - 0.14;
          effectiveRot = 90;
        }
      }
      const slotOffsetY = isIndoorScene(sc)
        ? (def?.slot === 'wall' ? 1.48 : def?.slot === 'ceiling' ? 2.66 : 0)
        : 0;
      return { pos: [cx, baseY + slotOffsetY, cz], yaw: -(effectiveRot * Math.PI) / 180 };
    };
    const sceneParent = (sc: SceneId) =>
      sc === 'island' ? this.islandRoot
        : sc === 'tent' ? this.interiors.tentRoot
          : sc === 'shop' ? this.interiors.shopRoot
            : sc === 'museum' ? this.interiors.museumRoot
              : this.interiors.houseRoot;
    syncPool(this.furnVis, activeFurn, (x) => `${x.uid}_${x.scene}`, (it) => {
      const def = FURNITURE_BY_ID[it.furnitureId]; if (!def) return null;
      const root = new THREE.Group();
      const placedTf = fPosAndRot(it.furnitureId, it.rotation, it.scene, it.x, it.z);
      root.position.set(...placedTf.pos);
      root.rotation.y = placedTf.yaw;
      const isCampfire = it.furnitureId === 'campfire_pit';
      const campfireFx = isCampfire ? buildCampfireFx() : null;
      if (campfireFx) root.add(campfireFx.group);
      const entry = { root, emitsLight: !isCampfire && def.emitsLight, lightY: def.height * 0.78, campfireFx, easelTexKey: '' };
      const handle = this.assetManager.loadOrFallback(def.modelPath, () => buildProceduralFurniture(it.furnitureId), (loaded) => {
        campfireFx?.bindGlbRoot(loaded.root);
        entry.easelTexKey = '';
      });
      root.add(handle.root);
      sceneParent(it.scene).add(root);
      return entry;
    }, (it, v) => {
      const placedTf = fPosAndRot(it.furnitureId, it.rotation, it.scene, it.x, it.z);
      v.root.position.set(...placedTf.pos);
      v.root.rotation.y = placedTf.yaw;
      if (it.furnitureId === 'pattern_easel') {
        const pat = state.patterns.patterns.find((pt) => pt.id === state.patterns.easelPatternId) ?? state.patterns.patterns[0];
        const nextKey = pat ? `${pat.id}_${pat.updatedAt}` : '';
        if (pat && nextKey !== v.easelTexKey) {
          const canvasMesh = (v.root.getObjectByName('EaselCanvasMesh') ?? v.root.getObjectByName('EaselCanvas')) as THREE.Mesh | null;
          if (canvasMesh && canvasMesh.isMesh) {
            // Normalize cube-atlas UVs to full [0..1] planar canvas UVs so all 32x32 Stitch Studio pixels fit 1:1
            if (canvasMesh.name === 'EaselCanvasMesh' && !canvasMesh.geometry.userData.__easelUvNormalized) {
              const geo = canvasMesh.geometry.clone();
              const posAttr = geo.getAttribute('position');
              const uvAttr = geo.getAttribute('uv');
              if (posAttr && uvAttr) {
                let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
                for (let i = 0; i < posAttr.count; i++) {
                  const vx = posAttr.getX(i), vy = posAttr.getY(i);
                  if (vx < minX) minX = vx;
                  if (vx > maxX) maxX = vx;
                  if (vy < minY) minY = vy;
                  if (vy > maxY) maxY = vy;
                }
                const spanX = Math.max(0.001, maxX - minX);
                const spanY = Math.max(0.001, maxY - minY);
                for (let i = 0; i < posAttr.count; i++) {
                  const u = 1 - (posAttr.getX(i) - minX) / spanX;
                  const v = (posAttr.getY(i) - minY) / spanY;
                  uvAttr.setXY(i, u, v);
                }
                uvAttr.needsUpdate = true;
              }
              geo.userData.__easelUvNormalized = true;
              canvasMesh.geometry = geo;
            }
            const tex = this.getPatternCanvasTexture(pat);
            const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86 });
            mat.userData.__isClonedInstanceMat = true;
            canvasMesh.material = mat;
            v.easelTexKey = nextKey;
          }
        }
      }
      const sameScene = it.scene === p.scene;
      if (v.campfireFx) {
        v.campfireFx.update(this.t, night, it.x * 1.37 + it.z * 0.73);
        if (sameScene) {
          const ls = v.campfireFx.lightState;
          this.pushLightEmitter(
            v.root.position.x + ls.offsetX,
            v.root.position.y + ls.offsetY,
            v.root.position.z + ls.offsetZ,
            ls.color, ls.intensity, ls.distance, ls.decay, p.x, p.z
          );
        }
      } else if (v.emitsLight && sameScene) {
        const lInt = 0.35 + night * 1.75 + Math.sin(this.t * 9 + it.x) * 0.14;
        this.pushLightEmitter(v.root.position.x, v.root.position.y + v.lightY, v.root.position.z, '#ffbd59', lInt, 7.2, 1.5, p.x, p.z);
      }
    }, (v) => {
      v.campfireFx?.dispose();
    });

    this.flushPointLightPool();

    this.ghost.visible = Boolean(preview);
    if (preview) {
      this.cursor.visible = false;
      preview.valid =
        world.isHome &&
        !extras?.dreamCode &&
        canPlaceFurniture(
          state,
          p.scene,
          preview.furnitureId,
          preview.x,
          preview.z,
          preview.rotation,
          p.scene === 'island' ? world.terrainField : undefined,
          { x: p.x, z: p.z },
          p.scene === 'island' ? world.grid : undefined
        ).ok;
      const key = `${preview.furnitureId}_${preview.valid}`;
      if (this.ghostKey !== key) {
        this.ghostKey = key;
        disposeDynamicEntity(this.ghost);
        this.ghost.clear();
        const def = FURNITURE_BY_ID[preview.furnitureId];
        const gm = makeMat(preview.valid ? '#59e08a' : '#ff5e5e', 0.5, undefined, 0, 0.56);
        const tintGhost = (obj: THREE.Object3D) => {
          const furToDrop: THREE.Object3D[] = [];
          obj.traverse((c) => {
            if (c.userData?.__isFurShell) { furToDrop.push(c); return; }
            if ((c as THREE.Mesh).isMesh) {
              (c as THREE.Mesh).material = gm;
              (c as THREE.Mesh).castShadow = false;
            }
          });
          for (const f of furToDrop) f.parent?.remove(f);
        };
        if (def) {
          const ghostHandle = this.assetManager.loadOrFallback(
            def.modelPath,
            () => buildProceduralFurniture(preview.furnitureId),
            (loaded) => { if (this.ghostKey === key) tintGhost(loaded.root); }
          );
          tintGhost(ghostHandle.root);
          this.ghost.add(ghostHandle.root);
        }
      }
      const ghostTf = fPosAndRot(preview.furnitureId, preview.rotation, p.scene, preview.x, preview.z);
      this.ghost.position.set(ghostTf.pos[0], ghostTf.pos[1] + 0.02, ghostTf.pos[2]);
      this.ghost.rotation.y = ghostTf.yaw;
    } else {
      // ACNH-faithful: hide ground ring during normal exploration; show subtle glow under a targeted puzzle node OR active Island Sculptor front tile!
      const targetedNode = isIsland && world.targetedChallengeNodeId
        ? world.challengeNodes.find((n) => n.id === world.targetedChallengeNodeId)
        : null;
      const showTerraformCursor = isIsland && world.isHome && !extras?.dreamCode && activeTf.activeTool !== 'none';
      this.cursor.visible = Boolean(targetedNode) || showTerraformCursor;
      if (targetedNode) {
        this.cursor.position.set(targetedNode.x + 0.5, targetedNode.elevation + 0.055, targetedNode.z + 0.5);
        this.cursor.scale.setScalar(1.16 + Math.sin(this.t * 6.5) * 0.06);
      } else if (showTerraformCursor) {
        const cy = world.terrainField.sampleHeight(front.x + 0.5, front.z + 0.5);
        this.cursor.position.set(front.x + 0.5, cy + 0.06, front.z + 0.5);
        this.cursor.scale.setScalar(1.04 + Math.sin(this.t * 6) * 0.05);
      }
    }

    // Drift cozy golden studio wool dust motes lazily around the active scene
    this.woolMotes.visible = isIsland;
    if (isIsland) {
      this.woolMotes.position.set(p.x + Math.sin(this.t * 0.22) * 0.6, Math.sin(this.t * 0.45) * 0.18, p.z + Math.cos(this.t * 0.18) * 0.6);
      (this.woolMotes.material as THREE.PointsMaterial).opacity = 0.48 * (1 - night * 0.45);
    }
    this.renderer.info.reset();
    if (this.postFx) {
      this.postFx.setInteriorMode(!isIsland);
      this.postFx.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.pendingFrameCapture) {
      const captureCb = this.pendingFrameCapture;
      this.pendingFrameCapture = null;
      try {
        const activeFilter = this.getPhotoFilter();
        const srcCanvas = this.renderer.domElement;
        if (activeFilter.css) {
          const outCanvas = document.createElement('canvas');
          outCanvas.width = srcCanvas.width;
          outCanvas.height = srcCanvas.height;
          const ctx = outCanvas.getContext('2d');
          if (ctx) {
            ctx.filter = activeFilter.css;
            ctx.drawImage(srcCanvas, 0, 0);
            captureCb(outCanvas.toDataURL('image/png'));
          } else {
            captureCb(srcCanvas.toDataURL('image/png'));
          }
        } else {
          captureCb(srcCanvas.toDataURL('image/png'));
        }
      } catch {
        captureCb('');
      }
    }
    this.lastFrameCalls = this.renderer.info.render.calls;
    this.lastFrameTris = this.renderer.info.render.triangles;
    this.thumbs.flushQueue(4);
  }
}
