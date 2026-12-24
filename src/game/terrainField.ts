import type { CritterHabitat } from '../data/types';
import type { IslandBridgeNode, IslandRampNode, IslandWaterfallNode } from './islandGen';
import { CLIFF_ELEVATION, ISLAND_BUILDINGS, getTile, type TileGrid } from './worldMap';

export interface TerrainFieldInput {
  grid: TileGrid;
  seed: number;
  isHome: boolean;
  pierX: number;
  pierZ: number;
  seaplaneX: number;
  seaplaneZ: number;
  bridges: readonly IslandBridgeNode[];
  ramps: readonly IslandRampNode[];
  waterfalls: readonly IslandWaterfallNode[];
  /** Optional terraformed tile keys (`x,z`) that keep crisp local water/cliff edges without meander drift */
  sculptedTiles?: ReadonlySet<string>;
}

export type WaterHabitat = 'ocean' | 'river' | 'pond';

export interface SafeWaterAnchor {
  x: number;
  z: number;
  habitat: WaterHabitat;
  surfaceY: number;
  clearance: number;
}

export interface IslandTerrainField {
  width: number;
  depth: number;
  pad: number;
  res: number;
  spanW: number;
  spanD: number;
  /** 1 = dry land above sea, 0 = ocean */
  landBuf: Float32Array;
  /** 1 = grassy turf, 0 = beach sand */
  grassBuf: Float32Array;
  /** 1 = inland river or pond water channel */
  streamBuf: Float32Array;
  /** 1 = elevated cliff plateau */
  cliffBuf: Float32Array;
  /** 1 = cobblestone plaza */
  plazaBuf: Float32Array;
  /** Continuous sculpted ground elevation (meters) */
  heightBuf: Float32Array;
  /** Exact Euclidean distance (m) inside open water to nearest shoreline, bank, bridge, pier, seaplane, or waterfall */
  waterClearanceBuf: Float32Array;
  /** Exact Euclidean distance (m) on dry flat land to nearest ocean surf, river, pond, bridge, or cliff drop-off */
  landClearanceBuf: Float32Array;
  /** 0 = land/blocked, 1 = ocean, 2 = river, 3 = pond */
  waterHabitatBuf: Uint8Array;
  sampleLand: (wx: number, wz: number) => number;
  sampleGrass: (wx: number, wz: number) => number;
  sampleStream: (wx: number, wz: number) => number;
  sampleCliff: (wx: number, wz: number) => number;
  sampleHeight: (wx: number, wz: number) => number;
  sampleWaterClearance: (wx: number, wz: number) => number;
  sampleLandClearance: (wx: number, wz: number) => number;
  sampleWaterHabitat: (wx: number, wz: number) => WaterHabitat | null;
  sampleWaterSurfaceY: (wx: number, wz: number) => number;
  /** Checks center + 8-point body footprint + optional nose/tail along yaw so water critters NEVER clip onto land. */
  isSafeForWaterCritter: (
    wx: number,
    wz: number,
    bodyRadius: number,
    allowedHabitats?: readonly CritterHabitat[],
    yaw?: number,
    halfLength?: number
  ) => boolean;
  /** Checks center + 8-point body footprint so land/air critters NEVER clip into ocean, river, pond, or cliff drop-offs. */
  isSafeForLandCritter: (
    wx: number,
    wz: number,
    bodyRadius: number,
    allowedHabitats?: readonly CritterHabitat[]
  ) => boolean;
  /** Checks center + 8-point footprint so land props (dig spots, trees, rocks, stars, furniture) NEVER spawn in water or sloping banks. */
  isSafeForLandProp: (wx: number, wz: number, footprintRadius?: number) => boolean;
  /** Returns pre-vetted, deep, centered open-water spawn anchors synced to the sculpted 3D coastlines & rivers. */
  getSafeWaterAnchors: () => readonly SafeWaterAnchor[];
}

function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function vnoise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2(x: number, z: number, seed: number, octaves = 3): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += vnoise2(x * freq, z * freq, seed + i * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return val / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Fast separable box blur (2 passes approximates Gaussian cleanly in ~1ms). */
function blurField(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  let cur = new Float32Array(src);
  const tmp = new Float32Array(w * h);

  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      let cnt = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) { sum += cur[row + x]; cnt++; }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / cnt;
        const addX = x + r + 1;
        const remX = x - r;
        if (addX < w) { sum += cur[row + addX]; cnt++; }
        if (remX >= 0) { sum -= cur[row + remX]; cnt--; }
      }
    }
    const dst = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let cnt = 0;
      for (let y = 0; y <= Math.min(r, h - 1); y++) { sum += tmp[y * w + x]; cnt++; }
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = sum / cnt;
        const addY = y + r + 1;
        const remY = y - r;
        if (addY < h) { sum += tmp[addY * w + x]; cnt++; }
        if (remY >= 0) { sum -= tmp[remY * w + x]; cnt--; }
      }
    }
    cur = dst;
  }
  return cur;
}

/** 2-pass Euclidean Chamfer Distance Transform (in meters). */
function runChamferDistance(buf: Float32Array, res: number, cellW: number, cellD: number): void {
  const dX = cellW;
  const dY = cellD;
  const dDiag = Math.hypot(cellW, cellD);
  for (let y = 0; y < res; y++) {
    const row = y * res;
    for (let x = 0; x < res; x++) {
      const i = row + x;
      let v = buf[i];
      if (x > 0) v = Math.min(v, buf[i - 1] + dX);
      if (y > 0) v = Math.min(v, buf[i - res] + dY);
      if (x > 0 && y > 0) v = Math.min(v, buf[i - res - 1] + dDiag);
      if (x < res - 1 && y > 0) v = Math.min(v, buf[i - res + 1] + dDiag);
      buf[i] = v;
    }
  }
  for (let y = res - 1; y >= 0; y--) {
    const row = y * res;
    for (let x = res - 1; x >= 0; x--) {
      const i = row + x;
      let v = buf[i];
      if (x < res - 1) v = Math.min(v, buf[i + 1] + dX);
      if (y < res - 1) v = Math.min(v, buf[i + res] + dY);
      if (x < res - 1 && y < res - 1) v = Math.min(v, buf[i + res + 1] + dDiag);
      if (x > 0 && y < res - 1) v = Math.min(v, buf[i + res - 1] + dDiag);
      buf[i] = v;
    }
  }
}

export function sampleFieldBilinear(
  buf: Float32Array,
  res: number,
  pad: number,
  spanW: number,
  spanD: number,
  wx: number,
  wz: number
): number {
  const fx = ((wx + pad) / spanW) * (res - 1);
  const fz = ((wz + pad) / spanD) * (res - 1);
  const x0 = Math.max(0, Math.min(res - 2, Math.floor(fx)));
  const z0 = Math.max(0, Math.min(res - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - x0));
  const tz = Math.max(0, Math.min(1, fz - z0));
  const i00 = z0 * res + x0;
  const a = buf[i00] * (1 - tx) + buf[i00 + 1] * tx;
  const b = buf[i00 + res] * (1 - tx) + buf[i00 + res + 1] * tx;
  return a * (1 - tz) + b * tz;
}

const RING_8: readonly [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]
];

const HABITAT_CODE_TO_NAME: readonly (WaterHabitat | null)[] = [null, 'ocean', 'river', 'pond'];

/**
 * Pure deterministic sculpted island terrain + continuous water/land clearance field.
 * Shared identically by GameEngine (simulation & zero-clip critter bounds) and WorldRenderer (3D terrain & water)!
 */
export function buildIslandTerrainField(input: TerrainFieldInput): IslandTerrainField {
  const grid = input.grid;
  const W = grid.width;
  const D = grid.depth;
  const pad = 4;
  const spanW = W + pad * 2;
  const spanD = D + pad * 2;
  const res = W > 32 ? 192 : 144;
  const seed = input.seed * 0.013 + 7.1;

  const bridgeWaterSet = new Set<string>();
  for (const br of input.bridges) {
    for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= 0; dx++) bridgeWaterSet.add(`${br.x + dx},${br.z + dz}`);
  }

  const rawLand = new Float32Array(res * res);
  const rawGrass = new Float32Array(res * res);
  const rawStream = new Float32Array(res * res);
  const rawPond = new Float32Array(res * res);
  const rawCliff = new Float32Array(res * res);
  const rawCliffExtra = new Float32Array(res * res);
  const rawPlaza = new Float32Array(res * res);
  const rawRamp = new Float32Array(res * res);
  const sculpted = input.sculptedTiles;

  const isNearAnchor = (wx: number, wz: number): number => {
    let damp = 1;
    const dPier = Math.hypot(wx - input.pierX, wz - (input.pierZ - 1.2));
    damp = Math.min(damp, smoothstep(1.2, 3.6, dPier));
    for (const br of input.bridges) {
      damp = Math.min(damp, smoothstep(1.4, 3.2, Math.hypot(wx - br.x, wz - br.z)));
    }
    for (const wf of input.waterfalls) {
      damp = Math.min(damp, smoothstep(1.2, 2.8, Math.hypot(wx - wf.x, wz - wf.z)));
    }
    for (const r of input.ramps) {
      damp = Math.min(damp, smoothstep(1.4, 3.0, Math.hypot(wx - (r.x + 1), wz - (r.z + 1))));
    }
    if (input.isHome) {
      for (const b of ISLAND_BUILDINGS) {
        const bx = b.originX + b.width * 0.5;
        const bz = b.originZ + b.depth * 0.5;
        damp = Math.min(damp, smoothstep(1.8, 3.4, Math.hypot(wx - bx, wz - bz)));
      }
      damp = Math.min(damp, smoothstep(1.1, 2.6, Math.hypot(wx - 12.5, wz - 27.5)));
      damp = Math.min(damp, smoothstep(1.4, 3.0, Math.hypot(wx - 18.0, wz - 29.8)));
      // Keep Home Island's extended eastern Zen Sanctuary plateau & surrounding coastal shore crisp
      const zdx = Math.max(0, 26 - wx, wx - 40);
      const zdz = Math.max(0, 4 - wz, wz - 16);
      damp = Math.min(damp, smoothstep(0.6, 2.6, Math.hypot(zdx, zdz)));
    }
    return damp;
  };

  for (let py = 0; py < res; py++) {
    const wz = (py / (res - 1)) * spanD - pad;
    for (let px = 0; px < res; px++) {
      const wx = (px / (res - 1)) * spanW - pad;
      const idx = py * res + px;
      const anchorDamp = isNearAnchor(wx, wz);

      const nCoastX = (fbm2(wx * 0.16, wz * 0.16, seed + 1.1, 3) - 0.5) * 2.8 + (fbm2(wx * 0.42, wz * 0.42, seed + 5.7, 2) - 0.5) * 0.95;
      const nCoastZ = (fbm2(wx * 0.16 + 13.7, wz * 0.16 - 9.2, seed + 3.3, 3) - 0.5) * 2.8 + (fbm2(wx * 0.42 - 4.1, wz * 0.42 + 6.4, seed + 8.1, 2) - 0.5) * 0.95;

      const dirX = wx - W * 0.5;
      const dirZ = wz - D * 0.5;
      const dLen = Math.hypot(dirX, dirZ) || 1;
      const outwardBias = input.isHome ? -0.45 * anchorDamp : -0.15 * anchorDamp;

      const cwx = wx + nCoastX * anchorDamp + (dirX / dLen) * outwardBias;
      const cwz = wz + nCoastZ * anchorDamp + (dirZ / dLen) * outwardBias;
      const coastTile = getTile(grid, Math.floor(cwx), Math.floor(cwz));

      const gWarpX = (fbm2(wx * 0.28 + 21.3, wz * 0.28, seed + 11.4, 3) - 0.5) * 1.85 * anchorDamp;
      const gWarpZ = (fbm2(wx * 0.28, wz * 0.28 + 31.9, seed + 14.2, 3) - 0.5) * 1.85 * anchorDamp;
      const grassTile = getTile(grid, Math.floor(wx + gWarpX), Math.floor(wz + gWarpZ));

      const riverMeander = Math.sin(wz * 0.34 + seed * 1.7) * 0.42 + Math.cos(wz * 0.19 - seed * 0.9) * 0.24;
      const sWarpX = (riverMeander + (fbm2(wx * 0.26, wz * 0.26, seed + 22.1, 3) - 0.5) * 1.05 + (fbm2(wx * 0.62, wz * 0.62, seed + 33.4, 2) - 0.5) * 0.36) * anchorDamp;
      const sWarpZ = ((fbm2(wx * 0.26 + 7.3, wz * 0.26, seed + 27.9, 3) - 0.5) * 0.92 + (fbm2(wx * 0.62 - 3.1, wz * 0.62 + 5.7, seed + 38.2, 2) - 0.5) * 0.32) * anchorDamp;
      const streamTile = getTile(grid, Math.floor(wx + sWarpX), Math.floor(wz + sWarpZ));

      const exactTile = getTile(grid, Math.floor(wx), Math.floor(wz));
      const isSculpted = Boolean(sculpted && sculpted.size > 0 && exactTile && sculpted.has(`${exactTile.x},${exactTile.z}`));
      const effectiveStreamTile = isSculpted ? exactTile : streamTile;

      rawLand[idx] = coastTile && coastTile.kind !== 'ocean' ? 1 : 0;

      const isGrassy =
        grassTile &&
        (grassTile.kind === 'grass' ||
          grassTile.kind === 'cliff' ||
          grassTile.kind === 'plaza' ||
          grassTile.kind === 'ramp' ||
          (grassTile.kind === 'bridge' && !bridgeWaterSet.has(`${grassTile.x},${grassTile.z}`)));
      rawGrass[idx] = isGrassy ? 1 : 0;

      const isStream =
        effectiveStreamTile &&
        (effectiveStreamTile.kind === 'river' ||
          effectiveStreamTile.kind === 'pond' ||
          (effectiveStreamTile.kind === 'bridge' && bridgeWaterSet.has(`${effectiveStreamTile.x},${effectiveStreamTile.z}`)));
      rawStream[idx] = isStream ? 1 : 0;
      rawPond[idx] = effectiveStreamTile?.kind === 'pond' ? 1 : 0;

      const isCliff =
        exactTile &&
        (exactTile.kind === 'cliff' ||
          ((exactTile.kind === 'pond' || exactTile.kind === 'plaza') && exactTile.elevation > 0.5));
      rawCliff[idx] = isCliff ? 1 : 0;
      rawCliffExtra[idx] = exactTile && exactTile.elevation > CLIFF_ELEVATION + 0.1 ? exactTile.elevation - CLIFF_ELEVATION : 0;

      rawPlaza[idx] = exactTile && exactTile.kind === 'plaza' ? 1 : 0;
      rawRamp[idx] = exactTile && exactTile.kind === 'ramp' ? 1 : 0;
    }
  }

  const pxPerMeter = res / spanW;
  const landBuf = blurField(rawLand, res, res, pxPerMeter * 0.85);
  const grassBuf = blurField(rawGrass, res, res, pxPerMeter * 1.15);
  const streamBuf = blurField(rawStream, res, res, pxPerMeter * 0.82);
  const pondBuf = blurField(rawPond, res, res, pxPerMeter * 0.72);
  const cliffBuf = blurField(rawCliff, res, res, pxPerMeter * 0.42);
  const cliffExtraBuf = sculpted && sculpted.size > 0 ? blurField(rawCliffExtra, res, res, pxPerMeter * 0.42) : null;
  const plazaBuf = blurField(rawPlaza, res, res, pxPerMeter * 0.45);
  const rampBuf = blurField(rawRamp, res, res, pxPerMeter * 0.25);

  const heightBuf = new Float32Array(res * res);
  for (let py = 0; py < res; py++) {
    const wz = (py / (res - 1)) * spanD - pad;
    for (let px = 0; px < res; px++) {
      const wx = (px / (res - 1)) * spanW - pad;
      const idx = py * res + px;
      const land = landBuf[idx];
      const stream = streamBuf[idx];
      const cliff = cliffBuf[idx];
      const plaza = plazaBuf[idx];
      const ramp = rampBuf[idx];

      const shoreCurve = smoothstep(0.14, 0.72, land);
      let y = -0.74 + shoreCurve * 0.74;

      const cliffCurve = smoothstep(0.12, 0.82, cliff);
      y += cliffCurve * CLIFF_ELEVATION;
      if (cliffExtraBuf) {
        y += cliffExtraBuf[idx];
      }

      const bankWiggle = (fbm2(wx * 0.72, wz * 0.72, seed + 44.3, 2) - 0.5) * 0.14;
      const carve = smoothstep(0.18, 0.76, stream + bankWiggle);
      y -= carve * 0.54;

      const micro = (fbm2(wx * 0.32, wz * 0.32, seed + 55.2, 2) - 0.5) * 0.05;
      const flatMask = (1 - smoothstep(0.1, 0.6, plaza)) * shoreCurve * (1 - carve);
      y += micro * flatMask;

      y += smoothstep(0.35, 0.75, plaza) * 0.02;

      // Keep cliff top landing flush at CLIFF_ELEVATION right up to every timber ramp's top tread (ZERO recessed gap!),
      // and shape a solid earth-bed spine strictly underneath the timber stair steps (never floating hole, never poking through)!
      let handledByRamp = false;
      for (let ri = 0; ri < input.ramps.length; ri++) {
        const r = input.ramps[ri];
        if (wx >= r.x - 0.22 && wx <= r.x + 2.22 && wz >= r.z - 1.15 && wz <= r.z + 2.08) {
          const latMask =
            smoothstep(r.x - 0.22, r.x + 0.06, wx) *
            (1 - smoothstep(r.x + 1.94, r.x + 2.22, wx));
          if (latMask > 0.001) {
            if (wz <= r.z + 0.20) {
              const northBlend = smoothstep(r.z - 1.15, r.z - 0.55, wz);
              y = y + (Math.max(y, CLIFF_ELEVATION) - y) * latMask * northBlend;
            } else {
              const tUnder = Math.max(0, Math.min(1, (r.z + 2.00 - wz) / 1.80));
              const underTarget = tUnder * (CLIFF_ELEVATION - 0.08);
              y = y + (underTarget - y) * latMask;
            }
            handledByRamp = true;
          }
        }
      }
      if (!handledByRamp && ramp > 0.25) {
        y = Math.min(y, 0.02);
      }

      heightBuf[idx] = y;
    }
  }

  // Build exact Euclidean clearance maps synced directly to the 3D sculpted waterlines!
  const INF = 1e6;
  const waterClearanceBuf = new Float32Array(res * res).fill(0);
  const landClearanceBuf = new Float32Array(res * res).fill(0);
  const waterHabitatBuf = new Uint8Array(res * res);

  for (let py = 0; py < res; py++) {
    const wz = (py / (res - 1)) * spanD - pad;
    for (let px = 0; px < res; px++) {
      const wx = (px / (res - 1)) * spanW - pad;
      const idx = py * res + px;
      const land = landBuf[idx];
      const stream = streamBuf[idx];
      const pond = pondBuf[idx];
      const cliff = cliffBuf[idx];
      const h = heightBuf[idx];
      const exactTile = getTile(grid, Math.floor(wx), Math.floor(wz));

      // Check architectural water-surface obstacles (bridges, wooden pier, seaplane, waterfalls)
      let blockedWater = false;
      for (const br of input.bridges) {
        const halfX = br.orientation === 'ns' ? 1.38 : 2.25;
        const halfZ = br.orientation === 'ns' ? 2.25 : 1.38;
        if (Math.abs(wx - br.x) < halfX && Math.abs(wz - br.z) < halfZ) { blockedWater = true; break; }
      }
      if (!blockedWater && Math.abs(wx - input.pierX) < 1.45 && Math.abs(wz - input.pierZ) < 2.05) {
        blockedWater = true;
      }
      if (!blockedWater && Math.hypot(wx - input.seaplaneX, wz - input.seaplaneZ) < 2.15) {
        blockedWater = true;
      }
      if (!blockedWater) {
        for (const wf of input.waterfalls) {
          if (Math.hypot(wx - wf.x, wz - wf.z) < 1.55) { blockedWater = true; break; }
        }
      }

      // 1. Open Water classification (strictly below water surface & well inside sculpted waterlines!)
      const inPlayableWaterBounds = wx >= -1.6 && wx <= W + 1.6 && wz >= -1.6 && wz <= D + 1.6;
      const extraCliffH = cliffExtraBuf ? cliffExtraBuf[idx] : 0;
      const upperSurfY = CLIFF_ELEVATION + extraCliffH - 0.10;
      const isUpperPond = cliff > 0.72 && stream > 0.36 && (upperSurfY - h) > 0.12;
      const isLowerStream = cliff < 0.20 && land > 0.50 && stream > 0.36 && (-0.10 - h) > 0.12;
      const isOpenOcean = cliff < 0.08 && land < 0.36 && stream < 0.22 && h < -0.22;

      if (inPlayableWaterBounds && !blockedWater) {
        if (isOpenOcean) {
          waterClearanceBuf[idx] = INF;
          waterHabitatBuf[idx] = 1; // ocean
        } else if (isUpperPond || isLowerStream) {
          waterClearanceBuf[idx] = INF;
          waterHabitatBuf[idx] = pond > 0.35 || isUpperPond ? 3 : 2; // pond : river
        }
      }

      // 2. Strictly Dry Flat Land classification (zero ocean surf, zero riverbank, zero pond, zero bridge/ramp/cliff slope!)
      const nearWaterfall = input.waterfalls.some((wf) => Math.hypot(wx - wf.x, wz - wf.z) < 1.6);
      const isOnBridgeOrRamp = exactTile?.kind === 'bridge' || exactTile?.kind === 'ramp';
      const isOnCliffSlope = cliff > 0.10 && cliff < 0.86;
      const isDryAboveWater =
        wx >= 1 && wx <= W - 1 && wz >= 1 && wz <= D - 1 &&
        land >= 0.62 &&
        stream <= 0.13 &&
        h >= -0.02 &&
        !nearWaterfall &&
        !isOnBridgeOrRamp &&
        !isOnCliffSlope;

      if (isDryAboveWater) {
        landClearanceBuf[idx] = INF;
      }
    }
  }

  const cellW = spanW / (res - 1);
  const cellD = spanD / (res - 1);
  runChamferDistance(waterClearanceBuf, res, cellW, cellD);
  runChamferDistance(landClearanceBuf, res, cellW, cellD);

  const sampleLand = (wx: number, wz: number) => sampleFieldBilinear(landBuf, res, pad, spanW, spanD, wx, wz);
  const sampleGrass = (wx: number, wz: number) => sampleFieldBilinear(grassBuf, res, pad, spanW, spanD, wx, wz);
  const sampleStream = (wx: number, wz: number) => sampleFieldBilinear(streamBuf, res, pad, spanW, spanD, wx, wz);
  const sampleCliff = (wx: number, wz: number) => sampleFieldBilinear(cliffBuf, res, pad, spanW, spanD, wx, wz);
  const sampleHeight = (wx: number, wz: number) => sampleFieldBilinear(heightBuf, res, pad, spanW, spanD, wx, wz);
  const sampleWaterClearance = (wx: number, wz: number) => sampleFieldBilinear(waterClearanceBuf, res, pad, spanW, spanD, wx, wz);
  const sampleLandClearance = (wx: number, wz: number) => sampleFieldBilinear(landClearanceBuf, res, pad, spanW, spanD, wx, wz);

  const sampleWaterHabitat = (wx: number, wz: number): WaterHabitat | null => {
    const px = Math.round(((wx + pad) / spanW) * (res - 1));
    const py = Math.round(((wz + pad) / spanD) * (res - 1));
    if (px < 0 || py < 0 || px >= res || py >= res) return null;
    return HABITAT_CODE_TO_NAME[waterHabitatBuf[py * res + px]] ?? null;
  };

  const sampleWaterSurfaceY = (wx: number, wz: number): number => {
    const hab = sampleWaterHabitat(wx, wz);
    if (hab === 'ocean') return -0.14;
    const cliff = sampleCliff(wx, wz);
    if (cliff > 0.62) {
      const extra = cliffExtraBuf ? sampleFieldBilinear(cliffExtraBuf, res, pad, spanW, spanD, wx, wz) : 0;
      return CLIFF_ELEVATION + extra - 0.10;
    }
    return -0.10;
  };

  const isPointInOpenWater = (px: number, pz: number, minClear: number, allowed?: readonly CritterHabitat[]): boolean => {
    if (px < -1.5 || px > W + 1.5 || pz < -1.5 || pz > D + 1.5) return false;
    const hab = sampleWaterHabitat(px, pz);
    if (!hab) return false;
    if (allowed && !allowed.includes(hab)) return false;
    if (sampleWaterClearance(px, pz) < minClear) return false;
    const surfY = sampleWaterSurfaceY(px, pz);
    // Terrain mesh MUST sit strictly beneath the water surface at every single body point!
    return sampleHeight(px, pz) <= surfY - 0.08;
  };

  const isSafeForWaterCritter = (
    wx: number,
    wz: number,
    bodyRadius: number,
    allowedHabitats?: readonly CritterHabitat[],
    yaw?: number,
    halfLength?: number
  ): boolean => {
    const centerHab = sampleWaterHabitat(wx, wz);
    if (!centerHab) return false;
    if (allowedHabitats && !allowedHabitats.includes(centerHab)) return false;
    // Ocean has huge space so give a lush shoreline margin; rivers/ponds keep strict full-body clearance from curved banks
    const centerMin = centerHab === 'ocean' ? Math.max(0.55, bodyRadius + 0.14) : Math.max(0.32, bodyRadius * 0.82);
    if (!isPointInOpenWater(wx, wz, centerMin, allowedHabitats)) return false;

    const ringR = Math.max(0.22, bodyRadius);
    for (const [dx, dz] of RING_8) {
      if (!isPointInOpenWater(wx + dx * ringR, wz + dz * ringR, 0.05, allowedHabitats)) return false;
    }

    // For elongated swimmers like Tuxedo Boston-Otter, also verify snout & tail tips along current heading!
    if (yaw !== undefined && halfLength !== undefined && halfLength > ringR) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      if (!isPointInOpenWater(wx + fx * halfLength, wz + fz * halfLength, 0.06, allowedHabitats)) return false;
      if (!isPointInOpenWater(wx - fx * halfLength, wz - fz * halfLength, 0.06, allowedHabitats)) return false;
    }
    return true;
  };

  const isPointOnDryLand = (px: number, pz: number, minClear: number): boolean => {
    if (px < 1.2 || px > W - 1.2 || pz < 1.2 || pz > D - 1.2) return false;
    if (sampleWaterHabitat(px, pz) !== null) return false;
    if (sampleWaterClearance(px, pz) > 0.001) return false;
    if (sampleStream(px, pz) > 0.15) return false;
    if (sampleLand(px, pz) < 0.60) return false;
    if (sampleHeight(px, pz) < -0.02) return false;
    return sampleLandClearance(px, pz) >= minClear;
  };

  const isSafeForLandCritter = (
    wx: number,
    wz: number,
    bodyRadius: number,
    allowedHabitats?: readonly CritterHabitat[]
  ): boolean => {
    const centerMin = Math.max(0.45, bodyRadius + 0.18);
    if (!isPointOnDryLand(wx, wz, centerMin)) return false;

    if (allowedHabitats && allowedHabitats.length > 0) {
      const tile = getTile(grid, Math.floor(wx), Math.floor(wz));
      const hab = tile?.kind === 'cliff' ? 'cliff' : tile?.kind === 'grass' ? 'grass' : null;
      if (!hab || !allowedHabitats.includes(hab)) return false;
    }

    const baseY = sampleHeight(wx, wz);
    const ringR = Math.max(0.28, bodyRadius + 0.06);
    for (const [dx, dz] of RING_8) {
      const px = wx + dx * ringR;
      const pz = wz + dz * ringR;
      if (!isPointOnDryLand(px, pz, 0.14)) return false;
      if (Math.abs(sampleHeight(px, pz) - baseY) > 0.25) return false;
    }
    return true;
  };

  const isSafeForLandProp = (wx: number, wz: number, footprintRadius = 0.42): boolean => {
    const centerMin = Math.max(0.28, footprintRadius * 0.72);
    if (!isPointOnDryLand(wx, wz, centerMin)) return false;
    const baseY = sampleHeight(wx, wz);
    const ringR = Math.max(0.24, footprintRadius);
    for (const [dx, dz] of RING_8) {
      const px = wx + dx * ringR;
      const pz = wz + dz * ringR;
      if (!isPointOnDryLand(px, pz, 0.06)) return false;
      if (Math.abs(sampleHeight(px, pz) - baseY) > 0.24) return false;
    }
    return true;
  };

  // Precompute vetted deep, centered water spawn anchors across river, pond, and fishable coastal ocean!
  let cachedAnchors: SafeWaterAnchor[] | null = null;
  const getSafeWaterAnchors = (): readonly SafeWaterAnchor[] => {
    if (cachedAnchors) return cachedAnchors;
    const anchors: SafeWaterAnchor[] = [];
    const step = W > 32 ? 1.5 : 1.0;

    for (let wz = -0.5; wz <= D + 0.5; wz += step) {
      for (let wx = -0.5; wx <= W + 0.5; wx += step) {
        const hab = sampleWaterHabitat(wx, wz);
        if (!hab) continue;
        const cl = sampleWaterClearance(wx, wz);
        if (hab === 'ocean') {
          // Scenic fishable ocean band: safely offshore (>= 0.85m clearance) yet within fishing cast reach (<= 2.6m)!
          if (cl < 0.85 || cl > 2.65) continue;
          if (!isSafeForWaterCritter(wx, wz, 0.45, ['ocean'])) continue;
        } else {
          // Deep centered river/pond channel well clear of sculpted curved banks!
          if (cl < 0.44) continue;
          if (!isSafeForWaterCritter(wx, wz, 0.38, [hab])) continue;
        }
        // Keep well-spaced anchors (>= 1.4m apart) preferring deeper water
        const existingIdx = anchors.findIndex((a) => Math.hypot(a.x - wx, a.z - wz) < 1.45);
        const surfY = sampleWaterSurfaceY(wx, wz);
        if (existingIdx >= 0) {
          if (cl > anchors[existingIdx].clearance) {
            anchors[existingIdx] = { x: wx, z: wz, habitat: hab, surfaceY: surfY, clearance: cl };
          }
        } else {
          anchors.push({ x: wx, z: wz, habitat: hab, surfaceY: surfY, clearance: cl });
        }
      }
    }
    // Sort deepest/most centered spots first
    anchors.sort((a, b) => b.clearance - a.clearance);
    cachedAnchors = anchors;
    return anchors;
  };

  return {
    width: W,
    depth: D,
    pad,
    res,
    spanW,
    spanD,
    landBuf,
    grassBuf,
    streamBuf,
    cliffBuf,
    plazaBuf,
    heightBuf,
    waterClearanceBuf,
    landClearanceBuf,
    waterHabitatBuf,
    sampleLand,
    sampleGrass,
    sampleStream,
    sampleCliff,
    sampleHeight,
    sampleWaterClearance,
    sampleLandClearance,
    sampleWaterHabitat,
    sampleWaterSurfaceY,
    isSafeForWaterCritter,
    isSafeForLandCritter,
    isSafeForLandProp,
    getSafeWaterAnchors
  };
}
