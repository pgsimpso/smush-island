import { CLIFF_ELEVATION } from './worldMap';

export type ZenPatternPreset = 'waves' | 'ripples' | 'lines' | 'spiral' | 'smooth';

export const ZEN_PATTERN_ORDER: readonly ZenPatternPreset[] = [
  'waves',
  'ripples',
  'lines',
  'spiral',
  'smooth'
] as const;

export const ZEN_PATTERN_LABELS: Record<ZenPatternPreset, string> = {
  waves: 'Flowing Waves',
  ripples: 'Stone Ripples',
  lines: 'Serene Lines',
  spiral: 'Spiral Garden',
  smooth: 'Fresh Smooth Sand'
};

export interface ZenStoneDef {
  id: string;
  /** Normalized coordinates inside the Zen sand bed (0..1 across width & depth). */
  u: number;
  v: number;
  /** World-space position on Home Island. */
  x: number;
  z: number;
  radius: number;
  height: number;
  style: 'tall' | 'mid' | 'low';
}

export interface ZenRakeStroke {
  /** Normalized 0..1 start & end coordinates within the Zen sand bed. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Normalized rake head width (default ~0.115). */
  width: number;
}

export interface ZenRippleStamp {
  u: number;
  v: number;
  radius: number;
}

export interface ZenGardenState {
  preset: ZenPatternPreset;
  strokes: ZenRakeStroke[];
  ripples: ZenRippleStamp[];
  serenitySessions: number;
  bonusDayKey: string;
  version: number;
}

/**
 * Spacious doubled 8m x 6m Kyoto karesansui Zen Garden perched on Home Island's dedicated eastern
 * Zen Sanctuary cliff terrace (x: 26..40, z: 4..16), giving 3.0m of completely tree- & rock-free
 * breathing room on ALL 4 sides plus its own scenic southern wooden staircase ramp!
 */
export const HOME_ZEN_GARDEN = {
  originX: 29,
  originZ: 7,
  width: 8,
  depth: 6,
  minX: 29,
  maxX: 37,
  minZ: 7,
  maxZ: 13,
  centerX: 33.0,
  centerZ: 10.0,
  elevation: CLIFF_ELEVATION,
  fountainPos: { x: 29.30, z: 7.30 },
  lanternPos: { x: 37.36, z: 12.78 },
  rakeStandPos: { x: 29.26, z: 12.76 }
} as const;

export const HOME_ZEN_STONES: readonly ZenStoneDef[] = [
  {
    id: 'zen_stone_guardian',
    u: 0.24,
    v: 0.34,
    x: HOME_ZEN_GARDEN.minX + 0.24 * HOME_ZEN_GARDEN.width,
    z: HOME_ZEN_GARDEN.minZ + 0.34 * HOME_ZEN_GARDEN.depth,
    radius: 0.40,
    height: 0.56,
    style: 'tall'
  },
  {
    id: 'zen_stone_companion',
    u: 0.76,
    v: 0.40,
    x: HOME_ZEN_GARDEN.minX + 0.76 * HOME_ZEN_GARDEN.width,
    z: HOME_ZEN_GARDEN.minZ + 0.40 * HOME_ZEN_GARDEN.depth,
    radius: 0.35,
    height: 0.42,
    style: 'mid'
  },
  {
    id: 'zen_stone_recline',
    u: 0.50,
    v: 0.72,
    x: HOME_ZEN_GARDEN.minX + 0.50 * HOME_ZEN_GARDEN.width,
    z: HOME_ZEN_GARDEN.minZ + 0.72 * HOME_ZEN_GARDEN.depth,
    radius: 0.29,
    height: 0.28,
    style: 'low'
  }
] as const;

export const MAX_ZEN_STROKES = 280;
export const MAX_ZEN_RIPPLES = 12;

export function createInitialZenGardenState(): ZenGardenState {
  return {
    preset: 'waves',
    strokes: [],
    ripples: [],
    serenitySessions: 0,
    bonusDayKey: '',
    version: 1
  };
}

export function isTileInZenGarden(x: number, z: number): boolean {
  return (
    x >= HOME_ZEN_GARDEN.originX &&
    x < HOME_ZEN_GARDEN.originX + HOME_ZEN_GARDEN.width &&
    z >= HOME_ZEN_GARDEN.originZ &&
    z < HOME_ZEN_GARDEN.originZ + HOME_ZEN_GARDEN.depth
  );
}

export function isPointInZenGarden(wx: number, wz: number, margin = 0): boolean {
  return (
    wx >= HOME_ZEN_GARDEN.minX - margin &&
    wx <= HOME_ZEN_GARDEN.maxX + margin &&
    wz >= HOME_ZEN_GARDEN.minZ - margin &&
    wz <= HOME_ZEN_GARDEN.maxZ + margin
  );
}

export function worldToZenUv(wx: number, wz: number): { u: number; v: number } {
  return {
    u: Math.max(0.03, Math.min(0.97, (wx - HOME_ZEN_GARDEN.minX) / HOME_ZEN_GARDEN.width)),
    v: Math.max(0.03, Math.min(0.97, (wz - HOME_ZEN_GARDEN.minZ) / HOME_ZEN_GARDEN.depth))
  };
}

export function findNearbyZenStone(wx: number, wz: number, maxDist = 1.05): ZenStoneDef | null {
  let best: ZenStoneDef | null = null;
  let bestDist = maxDist;
  for (const st of HOME_ZEN_STONES) {
    const d = Math.hypot(st.x - wx, st.z - wz);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return best;
}

export function nextZenPatternPreset(current: ZenPatternPreset): ZenPatternPreset {
  const idx = ZEN_PATTERN_ORDER.indexOf(current);
  return ZEN_PATTERN_ORDER[(idx + 1) % ZEN_PATTERN_ORDER.length];
}

export function appendZenStroke(
  zen: ZenGardenState,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  width = 0.115
): boolean {
  const du = u1 - u0;
  const dv = v1 - v0;
  if (Math.hypot(du, dv) < 0.015) return false;
  zen.strokes.push({
    u0: Math.max(0.02, Math.min(0.98, u0)),
    v0: Math.max(0.02, Math.min(0.98, v0)),
    u1: Math.max(0.02, Math.min(0.98, u1)),
    v1: Math.max(0.02, Math.min(0.98, v1)),
    width: Math.max(0.06, Math.min(0.22, width))
  });
  if (zen.strokes.length > MAX_ZEN_STROKES) {
    zen.strokes.splice(0, zen.strokes.length - MAX_ZEN_STROKES);
  }
  zen.version++;
  return true;
}

export function stampZenRipple(zen: ZenGardenState, u: number, v: number, radius = 0.24): void {
  zen.ripples.push({
    u: Math.max(0.05, Math.min(0.95, u)),
    v: Math.max(0.05, Math.min(0.95, v)),
    radius: Math.max(0.12, Math.min(0.42, radius))
  });
  if (zen.ripples.length > MAX_ZEN_RIPPLES) {
    zen.ripples.splice(0, zen.ripples.length - MAX_ZEN_RIPPLES);
  }
  zen.version++;
}

export function setZenPattern(zen: ZenGardenState, preset: ZenPatternPreset): void {
  zen.preset = preset;
  zen.strokes = [];
  zen.ripples = [];
  zen.version++;
}

export function sanitizeZenGardenState(raw: unknown): ZenGardenState {
  const fallback = createInitialZenGardenState();
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;
  const preset = (ZEN_PATTERN_ORDER as readonly string[]).includes(String(r.preset))
    ? (r.preset as ZenPatternPreset)
    : fallback.preset;
  const strokes: ZenRakeStroke[] = Array.isArray(r.strokes)
    ? (r.strokes as Record<string, unknown>[])
        .filter((s) => s && typeof s === 'object')
        .slice(-MAX_ZEN_STROKES)
        .map((s) => ({
          u0: Math.max(0.02, Math.min(0.98, Number(s.u0) || 0.5)),
          v0: Math.max(0.02, Math.min(0.98, Number(s.v0) || 0.5)),
          u1: Math.max(0.02, Math.min(0.98, Number(s.u1) || 0.5)),
          v1: Math.max(0.02, Math.min(0.98, Number(s.v1) || 0.5)),
          width: Math.max(0.06, Math.min(0.22, Number(s.width) || 0.115))
        }))
    : [];
  const ripples: ZenRippleStamp[] = Array.isArray(r.ripples)
    ? (r.ripples as Record<string, unknown>[])
        .filter((s) => s && typeof s === 'object')
        .slice(-MAX_ZEN_RIPPLES)
        .map((s) => ({
          u: Math.max(0.05, Math.min(0.95, Number(s.u) || 0.5)),
          v: Math.max(0.05, Math.min(0.95, Number(s.v) || 0.5)),
          radius: Math.max(0.12, Math.min(0.42, Number(s.radius) || 0.24))
        }))
    : [];
  const serenitySessions =
    typeof r.serenitySessions === 'number' && Number.isFinite(r.serenitySessions)
      ? Math.max(0, Math.floor(r.serenitySessions))
      : 0;
  const bonusDayKey = typeof r.bonusDayKey === 'string' ? r.bonusDayKey : '';
  return { preset, strokes, ripples, serenitySessions, bonusDayKey, version: 1 };
}
