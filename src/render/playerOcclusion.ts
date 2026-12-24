import { ISLAND_BUILDINGS } from '../game/worldMap';

export interface OccluderTree {
  readonly x: number;
  readonly z: number;
  readonly kind: string;
}

export interface OcclusionCheckParams {
  px: number;
  py: number;
  pz: number;
  camX: number;
  camY: number;
  camZ: number;
  trees: readonly OccluderTree[];
  isHome: boolean;
  houseUpgraded: boolean;
  sampleGroundY: (x: number, z: number) => number;
}

/**
 * Exact 3D ray-segment vs axis-aligned bounding box (slab) test across X, Y, and Z.
 * Returns true strictly when the segment `P0 + t*(P1 - P0)` intersects the 3D box for `t ∈ [tMinLimit, tMaxLimit]`.
 */
export function raySegmentHitsAABB3D(
  x0: number, y0: number, z0: number,
  dx: number, dy: number, dz: number,
  minX: number, maxX: number,
  minY: number, maxY: number,
  minZ: number, maxZ: number,
  tMinLimit = 0.02,
  tMaxLimit = 0.96
): boolean {
  let tMin = tMinLimit;
  let tMax = tMaxLimit;

  if (Math.abs(dx) < 1e-6) {
    if (x0 < minX || x0 > maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - x0) * inv;
    let t2 = (maxX - x0) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-6) {
    if (y0 < minY || y0 > maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - y0) * inv;
    let t2 = (maxY - y0) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (z0 < minZ || z0 > maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - z0) * inv;
    let t2 = (maxZ - z0) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMin <= tMax;
}

/**
 * Exact 3D ray-segment vs finite vertical cylinder test (X, Y, Z).
 */
function raySegmentHitsCylinder3D(
  x0: number, y0: number, z0: number,
  dx: number, dy: number, dz: number,
  cx: number, cz: number,
  minY: number, maxY: number,
  radius: number,
  tMinLimit = 0.02,
  tMaxLimit = 0.94
): boolean {
  let tMin = tMinLimit;
  let tMax = tMaxLimit;
  if (Math.abs(dy) < 1e-6) {
    if (y0 < minY || y0 > maxY) return false;
  } else {
    const inv = 1 / dy;
    let ty1 = (minY - y0) * inv;
    let ty2 = (maxY - y0) * inv;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tMin = Math.max(tMin, ty1);
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) return false;
  }

  const ox = x0 - cx;
  const oz = z0 - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-7) {
    return ox * ox + oz * oz <= radius * radius;
  }
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const enter = Math.max(tMin, t1);
  const exit = Math.min(tMax, t2);
  return enter <= exit;
}

/**
 * Exact 3D ray-segment vs axis-aligned ellipsoid test (used for rounded Oak canopies).
 */
function raySegmentHitsEllipsoid3D(
  x0: number, y0: number, z0: number,
  dx: number, dy: number, dz: number,
  cx: number, cy: number, cz: number,
  rXZ: number, rY: number,
  tMinLimit = 0.02,
  tMaxLimit = 0.94
): boolean {
  const invXZ = 1 / rXZ;
  const invY = 1 / rY;
  const ox = (x0 - cx) * invXZ;
  const oy = (y0 - cy) * invY;
  const oz = (z0 - cz) * invXZ;
  const rx = dx * invXZ;
  const ry = dy * invY;
  const rz = dz * invXZ;

  const a = rx * rx + ry * ry + rz * rz;
  if (a < 1e-7) return false;
  const b = 2 * (ox * rx + oy * ry + oz * rz);
  const c = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  return Math.max(tMinLimit, t1) <= Math.min(tMaxLimit, t2);
}

/**
 * Exact 3D ray-segment vs finite vertical tapered pine canopy (checks Y-clamped interval against linear taper).
 */
function raySegmentHitsPineCone3D(
  x0: number, y0: number, z0: number,
  dx: number, dy: number, dz: number,
  cx: number, cz: number,
  baseY: number, topY: number,
  baseR: number, topR: number,
  tMinLimit = 0.02,
  tMaxLimit = 0.94
): boolean {
  let tMin = tMinLimit;
  let tMax = tMaxLimit;
  if (Math.abs(dy) < 1e-6) {
    if (y0 < baseY || y0 > topY) return false;
  } else {
    const inv = 1 / dy;
    let ty1 = (baseY - y0) * inv;
    let ty2 = (topY - y0) * inv;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tMin = Math.max(tMin, ty1);
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) return false;
  }
  const hSpan = Math.max(0.01, topY - baseY);
  // Check closest XZ approach clamped to [tMin, tMax] plus endpoints of the Y-overlap interval
  const lenXZSq = dx * dx + dz * dz;
  const tClosest = lenXZSq > 1e-6
    ? Math.max(tMin, Math.min(tMax, ((cx - x0) * dx + (cz - z0) * dz) / lenXZSq))
    : (tMin + tMax) * 0.5;
  const samples = [tMin, tClosest, (tMin + tMax) * 0.5, tMax];
  for (let i = 0; i < samples.length; i++) {
    const t = samples[i];
    const rx = x0 + t * dx - cx;
    const ry = y0 + t * dy;
    const rz = z0 + t * dz - cz;
    const frac = Math.max(0, Math.min(1, (ry - baseY) / hSpan));
    const r = baseR + (topR - baseR) * frac;
    if (rx * rx + rz * rz <= r * r) return true;
  }
  return false;
}

const SAMPLE_HEIGHTS = [0.22, 0.55, 0.88] as const;

/**
 * Exact 3D sightline occlusion check between the camera and Pip against actual GLB-measured
 * 3D tree trunks/canopies and Home Island building volumes.
 * Returns true ONLY when the camera's 3D view of Pip actually intersects an opaque obstacle!
 */
export function isPlayerOccludedIn3D(params: OcclusionCheckParams): boolean {
  const { px, py, pz, camX, camY, camZ, trees, isHome, houseUpgraded, sampleGroundY } = params;
  const dx = camX - px;
  const dz = camZ - pz;
  if (dx * dx + dz * dz < 0.25) return false;

  // 1. Trees: measured GLB dimensions (oak_tree: X±1.37 Y[0..3.25], pine_tree: X±1.29 Y[0..3.55])
  for (let i = 0; i < trees.length; i++) {
    const tr = trees[i];
    const tx = tr.x + 0.5;
    const tz = tr.z + 0.5;
    const vx = tx - px;
    const vz = tz - pz;
    // Fast XZ cull: tree must be within 12m of Pip and generally toward the camera
    if (vx * vx + vz * vz > 144) continue;
    if (vx * dx + vz * dz <= 0) continue;

    const baseY = sampleGroundY(tx, tz);
    for (let s = 0; s < SAMPLE_HEIGHTS.length; s++) {
      const sy = py + SAMPLE_HEIGHTS[s];
      const dy = camY - sy;
      if (tr.kind === 'pine') {
        if (
          raySegmentHitsCylinder3D(px, sy, pz, dx, dy, dz, tx, tz, baseY, baseY + 0.92, 0.34) ||
          raySegmentHitsPineCone3D(px, sy, pz, dx, dy, dz, tx, tz, baseY + 0.82, baseY + 3.55, 1.24, 0.18)
        ) {
          return true;
        }
      } else {
        if (
          raySegmentHitsCylinder3D(px, sy, pz, dx, dy, dz, tx, tz, baseY, baseY + 1.42, 0.42) ||
          raySegmentHitsEllipsoid3D(px, sy, pz, dx, dy, dz, tx, baseY + 2.26, tz, 1.32, 1.02)
        ) {
          return true;
        }
      }
    }
  }

  // 2. Home Island Buildings: exact 2-tier measured GLB profiles (lower walls/eaves + narrower pitched/domed roof peak)
  if (isHome) {
    for (let i = 0; i < ISLAND_BUILDINGS.length; i++) {
      const b = ISLAND_BUILDINGS[i];
      const cx = b.originX + b.width * 0.5;
      const cz = b.originZ + b.depth * 0.5;
      let wallHx: number, wallHz: number, wallH: number;
      let roofHx: number, roofHz: number, roofH: number;
      if (b.kind === 'player_home') {
        if (houseUpgraded) {
          wallHx = 1.38; wallHz = 1.24; wallH = 2.15;
          roofHx = 0.96; roofHz = 1.20; roofH = 2.88;
        } else {
          wallHx = 1.28; wallHz = 1.24; wallH = 1.50;
          roofHx = 0.68; roofHz = 1.22; roofH = 2.35;
        }
      } else if (b.kind === 'shop') {
        wallHx = 1.88; wallHz = 1.38; wallH = 2.20;
        roofHx = 1.88; roofHz = 0.90; roofH = 3.20;
      } else {
        wallHx = 1.86; wallHz = 1.38; wallH = 2.68;
        roofHx = 1.04; roofHz = 0.82; roofH = 3.30;
      }
      const baseY = sampleGroundY(cx, cz);

      for (let s = 0; s < SAMPLE_HEIGHTS.length; s++) {
        const sy = py + SAMPLE_HEIGHTS[s];
        const dy = camY - sy;
        if (
          raySegmentHitsAABB3D(px, sy, pz, dx, dy, dz, cx - wallHx, cx + wallHx, baseY, baseY + wallH, cz - wallHz, cz + wallHz) ||
          raySegmentHitsAABB3D(px, sy, pz, dx, dy, dz, cx - roofHx, cx + roofHx, baseY + wallH, baseY + roofH, cz - roofHz, cz + roofHz)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}
