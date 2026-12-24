/**
 * Pure character-to-character collision & obstacle-aware A* NPC route planning.
 * Zero Three.js or DOM imports so it stays 100% deterministic and unit-testable.
 */

export const CHARACTER_RADIUS = 0.38;
export const MIN_CHARACTER_SEPARATION = CHARACTER_RADIUS * 2; // 0.76m solid physical separation
export const NPC_ROUTE_AVOID_RADIUS = 1.32; // Hard clearance around other characters when plotting routes
export const NPC_ROUTE_SOFT_RADIUS = 2.15;  // Soft personal-space penalty radius for wide polite detours
export const NPC_LOOKAHEAD_DIST = 1.80;     // Dynamic forward scan distance along an active route
export const CHARACTER_ELEV_BAND = 0.75;    // Vertical band within which two characters can collide

export interface Waypoint {
  x: number;
  z: number;
}

export interface CharacterObstacle {
  id: string;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vz?: number;
  targetX?: number;
  targetZ?: number;
  isPlayer?: boolean;
}

/** Exact Euclidean distance from point (px, pz) to line segment (ax, az)-(bx, bz). */
export function segmentMinDistToPoint(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Returns the closest character violating `minSep` at `(nx, nz, y)`, or `null` if clear. */
export function findBlockingCharacter(
  nx: number,
  nz: number,
  y: number,
  obstacles: readonly CharacterObstacle[],
  minSep = MIN_CHARACTER_SEPARATION,
  excludeId?: string
): CharacterObstacle | null {
  let closest: CharacterObstacle | null = null;
  let closestDist = minSep;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (excludeId && o.id === excludeId) continue;
    if (Math.abs(o.y - y) > CHARACTER_ELEV_BAND) continue;
    const dist = Math.hypot(nx - o.x, nz - o.z);
    if (dist < closestDist) {
      closestDist = dist;
      closest = o;
    }
  }
  return closest;
}

/** True iff `(nx, nz, y)` maintains at least `minSep` center-to-center distance from all other characters. */
export function isClearOfCharacters(
  nx: number,
  nz: number,
  y: number,
  obstacles: readonly CharacterObstacle[],
  minSep = MIN_CHARACTER_SEPARATION,
  excludeId?: string
): boolean {
  return findBlockingCharacter(nx, nz, y, obstacles, minSep, excludeId) === null;
}

/**
 * Scans forward up to `maxLookahead` meters along an NPC's plotted waypoints to see if the player
 * or another NPC has entered (or is about to cross) its path.
 */
export function isRouteBlockedAhead(
  x: number,
  z: number,
  y: number,
  waypoints: readonly Waypoint[],
  obstacles: readonly CharacterObstacle[],
  excludeId: string,
  avoidRadius = 1.08,
  maxLookahead = NPC_LOOKAHEAD_DIST
): CharacterObstacle | null {
  if (waypoints.length === 0) return null;

  let curX = x;
  let curZ = z;
  let remaining = maxLookahead;

  for (let wi = 0; wi < waypoints.length && remaining > 0.05; wi++) {
    const wp = waypoints[wi];
    const segDx = wp.x - curX;
    const segDz = wp.z - curZ;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen < 1e-4) continue;

    const useLen = Math.min(segLen, remaining);
    const endX = curX + (segDx / segLen) * useLen;
    const endZ = curZ + (segDz / segLen) * useLen;
    const dirX = segDx / segLen;
    const dirZ = segDz / segLen;

    for (let oi = 0; oi < obstacles.length; oi++) {
      const o = obstacles[oi];
      if (o.id === excludeId) continue;
      if (Math.abs(o.y - y) > CHARACTER_ELEV_BAND) continue;

      // Ignore obstacles strictly behind us that we're actively moving away from
      const relX = o.x - x;
      const relZ = o.z - z;
      const distNow = Math.hypot(relX, relZ);
      const aheadDot = relX * dirX + relZ * dirZ;
      if (wi === 0 && aheadDot < -0.18 && distNow > MIN_CHARACTER_SEPARATION + 0.1) continue;

      const dSeg = segmentMinDistToPoint(curX, curZ, endX, endZ, o.x, o.z);
      if (dSeg < avoidRadius) return o;

      // Short predictive lookahead for moving characters so two oncoming NPCs curve early!
      if ((o.vx && Math.abs(o.vx) > 0.05) || (o.vz && Math.abs(o.vz) > 0.05)) {
        const predX = o.x + (o.vx ?? 0) * 0.55;
        const predZ = o.z + (o.vz ?? 0) * 0.55;
        const dPred = segmentMinDistToPoint(curX, curZ, endX, endZ, predX, predZ);
        if (dPred < avoidRadius * 0.96) return o;
      }
    }

    curX = endX;
    curZ = endZ;
    remaining -= useLen;
  }

  return null;
}

export interface PlanRouteOptions {
  startX: number;
  startZ: number;
  goalX: number;
  goalZ: number;
  elevation: number;
  gridW: number;
  gridD: number;
  canStandStatic: (wx: number, wz: number) => boolean;
  obstacles: readonly CharacterObstacle[];
  excludeId: string;
  reservedWaypoints?: readonly Waypoint[];
  avoidRadius?: number;
  maxSearchPad?: number;
}

const DIRS_8: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

function isStaticSegmentClear(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  canStandStatic: (wx: number, wz: number) => boolean,
  stepSize = 0.22
): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(2, Math.ceil(dist / stepSize));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    if (!canStandStatic(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

function runBoundedAStar(opts: PlanRouteOptions, hardAvoidRadius: number): Waypoint[] | null {
  const sx = Math.floor(opts.startX);
  const sz = Math.floor(opts.startZ);
  const gx = Math.floor(opts.goalX);
  const gz = Math.floor(opts.goalZ);

  if (sx === gx && sz === gz) {
    if (!opts.canStandStatic(opts.goalX, opts.goalZ)) return null;
    if (!isStaticSegmentClear(opts.startX, opts.startZ, opts.goalX, opts.goalZ, opts.canStandStatic, 0.18)) {
      return null;
    }
    return [{ x: opts.goalX, z: opts.goalZ }];
  }

  const pad = opts.maxSearchPad ?? 12;
  const minX = Math.max(1, Math.min(sx, gx) - pad);
  const maxX = Math.min(opts.gridW - 2, Math.max(sx, gx) + pad);
  const minZ = Math.max(1, Math.min(sz, gz) - pad);
  const maxZ = Math.min(opts.gridD - 2, Math.max(sz, gz) + pad);
  const spanX = maxX - minX + 1;
  const spanZ = maxZ - minZ + 1;
  const total = spanX * spanZ;
  if (total <= 0 || total > 2500) return null;

  const idxOf = (tx: number, tz: number) => (tz - minZ) * spanX + (tx - minX);
  const startIdx = idxOf(sx, sz);
  const goalIdx = idxOf(gx, gz);

  // Cache static walkability inside search window
  const staticOk = new Int8Array(total); // 0 = unknown, 1 = ok, -1 = blocked
  const checkStatic = (tx: number, tz: number): boolean => {
    if (tx < minX || tx > maxX || tz < minZ || tz > maxZ) return false;
    const id = idxOf(tx, tz);
    if (staticOk[id] !== 0) return staticOk[id] === 1;
    const ok = opts.canStandStatic(tx + 0.5, tz + 0.5);
    staticOk[id] = ok ? 1 : -1;
    return ok;
  };

  if (!opts.canStandStatic(opts.goalX, opts.goalZ) && !checkStatic(gx, gz)) return null;

  // Gentle wall/object clearance penalty so A* naturally glides through open paths/corridors
  // rather than hugging building walls, tree trunks, furniture corners, or waterlines!
  const wallClearancePenalty = (tx: number, tz: number): number => {
    let pen = 0;
    if (!checkStatic(tx + 1, tz)) pen += 0.65;
    if (!checkStatic(tx - 1, tz)) pen += 0.65;
    if (!checkStatic(tx, tz + 1)) pen += 0.65;
    if (!checkStatic(tx, tz - 1)) pen += 0.65;
    if (pen === 0) {
      if (!checkStatic(tx + 1, tz + 1)) pen += 0.22;
      if (!checkStatic(tx + 1, tz - 1)) pen += 0.22;
      if (!checkStatic(tx - 1, tz + 1)) pen += 0.22;
      if (!checkStatic(tx - 1, tz - 1)) pen += 0.22;
    }
    return pen;
  };

  // Compute dynamic character avoidance cost for a tile center (Infinity = hard-blocked!)
  const dynamicCost = (tx: number, tz: number): number => {
    const wx = tx + 0.5;
    const wz = tz + 0.5;
    let penalty = 0;
    for (let i = 0; i < opts.obstacles.length; i++) {
      const o = opts.obstacles[i];
      if (o.id === opts.excludeId) continue;
      if (Math.abs(o.y - opts.elevation) > CHARACTER_ELEV_BAND) continue;

      const d = Math.hypot(wx - o.x, wz - o.z);
      if (d < hardAvoidRadius) return Infinity;
      if (d < NPC_ROUTE_SOFT_RADIUS) {
        const u = 1 - (d - hardAvoidRadius) / (NPC_ROUTE_SOFT_RADIUS - hardAvoidRadius);
        penalty += u * u * (o.isPlayer ? 4.2 : 3.2);
      }

      // Also gently discourage routing straight into another NPC's predicted movement
      if ((o.vx && Math.abs(o.vx) > 0.05) || (o.vz && Math.abs(o.vz) > 0.05)) {
        const dp = Math.hypot(wx - (o.x + (o.vx ?? 0) * 0.7), wz - (o.z + (o.vz ?? 0) * 0.7));
        if (dp < hardAvoidRadius * 0.92) return Infinity;
        if (dp < NPC_ROUTE_SOFT_RADIUS) {
          const u = 1 - dp / NPC_ROUTE_SOFT_RADIUS;
          penalty += u * 2.2;
        }
      }
    }

    // Mild lane-sharing penalty against other NPCs' active plotted route waypoints
    if (opts.reservedWaypoints) {
      for (let i = 0; i < opts.reservedWaypoints.length; i++) {
        const rw = opts.reservedWaypoints[i];
        const dr = Math.hypot(wx - rw.x, wz - rw.z);
        if (dr < 1.15) penalty += 1.45;
      }
    }
    return penalty;
  };

  if (!Number.isFinite(dynamicCost(gx, gz))) return null;

  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const heur = (tx: number, tz: number) => Math.hypot(gx - tx, gz - tz);

  gScore[startIdx] = 0;
  fScore[startIdx] = heur(sx, sz);
  const open: number[] = [startIdx];
  inOpen[startIdx] = 1;

  let expanded = 0;
  const maxExpansions = 900;

  while (open.length > 0 && expanded < maxExpansions) {
    // Find lowest fScore node in open list (tiny local window, linear scan is super fast & GC-free)
    let bestPos = 0;
    let bestF = fScore[open[0]];
    for (let i = 1; i < open.length; i++) {
      const f = fScore[open[i]];
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }
    const cur = open[bestPos];
    open[bestPos] = open[open.length - 1];
    open.pop();
    inOpen[cur] = 0;

    if (cur === goalIdx) {
      const raw: Waypoint[] = [];
      let node = cur;
      while (node !== -1 && node !== startIdx) {
        const tx = (node % spanX) + minX;
        const tz = Math.floor(node / spanX) + minZ;
        raw.push({ x: tx + 0.5, z: tz + 0.5 });
        node = cameFrom[node];
      }
      raw.reverse();
      if (raw.length > 0) {
        const prevX = raw.length >= 2 ? raw[raw.length - 2].x : opts.startX;
        const prevZ = raw.length >= 2 ? raw[raw.length - 2].z : opts.startZ;
        // Only snap final tile center to exact sub-tile goal when that final segment is unobstructed
        if (
          opts.canStandStatic(opts.goalX, opts.goalZ) &&
          isStaticSegmentClear(prevX, prevZ, opts.goalX, opts.goalZ, opts.canStandStatic, 0.18)
        ) {
          raw[raw.length - 1] = { x: opts.goalX, z: opts.goalZ };
        }
      }
      return smoothRoute(opts.startX, opts.startZ, raw, opts, hardAvoidRadius);
    }

    closed[cur] = 1;
    expanded++;

    const cx = (cur % spanX) + minX;
    const cz = Math.floor(cur / spanX) + minZ;
    const curG = gScore[cur];

    for (let di = 0; di < DIRS_8.length; di++) {
      const [dx, dz, stepCost] = DIRS_8[di];
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
      const nIdx = idxOf(nx, nz);
      if (closed[nIdx]) continue;
      if (!checkStatic(nx, nz)) continue;

      // Prevent diagonal corner-cutting across static walls/trees/water
      if (dx !== 0 && dz !== 0) {
        if (!checkStatic(cx + dx, cz) || !checkStatic(cx, cz + dz)) continue;
      }

      // Validate sub-tile midpoint(s) so routes NEVER slice through circular props (mailbox, kiosk, workbench, Zen boulders)!
      const midX = cx + 0.5 + dx * 0.5;
      const midZ = cz + 0.5 + dz * 0.5;
      if (!opts.canStandStatic(midX, midZ)) continue;
      if (dx !== 0 && dz !== 0) {
        if (!opts.canStandStatic(cx + 0.5 + dx * 0.25, cz + 0.5 + dz * 0.25)) continue;
        if (!opts.canStandStatic(cx + 0.5 + dx * 0.75, cz + 0.5 + dz * 0.75)) continue;
      }

      const dCost = dynamicCost(nx, nz);
      if (!Number.isFinite(dCost)) continue;

      const cPen = nIdx === goalIdx ? 0 : wallClearancePenalty(nx, nz);
      const tentativeG = curG + stepCost + dCost + cPen;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + heur(nx, nz);
        if (!inOpen[nIdx]) {
          open.push(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  return null;
}

/**
 * String-pulling path smoother: removes unnecessary zigzag grid corners ONLY when the direct
 * line segment stays fully clear of static obstacles AND respects `hardAvoidRadius` around all characters.
 */
function smoothRoute(
  startX: number,
  startZ: number,
  raw: readonly Waypoint[],
  opts: PlanRouteOptions,
  hardAvoidRadius: number
): Waypoint[] {
  if (raw.length <= 1) return [...raw];

  const isChordClear = (ax: number, az: number, bx: number, bz: number): boolean => {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(3, Math.ceil(dist / 0.18));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      if (!opts.canStandStatic(px, pz)) return false;
      if (!isClearOfCharacters(px, pz, opts.elevation, opts.obstacles, hardAvoidRadius, opts.excludeId)) {
        return false;
      }
    }
    return true;
  };

  const out: Waypoint[] = [];
  let anchorX = startX;
  let anchorZ = startZ;
  let i = 0;

  while (i < raw.length) {
    let farthest = i;
    for (let j = raw.length - 1; j > i; j--) {
      if (isChordClear(anchorX, anchorZ, raw[j].x, raw[j].z)) {
        farthest = j;
        break;
      }
    }
    out.push(raw[farthest]);
    anchorX = raw[farthest].x;
    anchorZ = raw[farthest].z;
    i = farthest + 1;
  }

  return out;
}

/**
 * Plans a smooth multi-waypoint route around static obstacles, the player, and other NPCs.
 * Tries wide polite clearance (`NPC_ROUTE_AVOID_RADIUS`) first, gracefully falling back to
 * tight safe clearance (`MIN_CHARACTER_SEPARATION + 0.20m`) in narrow corridors.
 */
export function planNpcRoute(opts: PlanRouteOptions): Waypoint[] | null {
  const primaryAvoid = opts.avoidRadius ?? NPC_ROUTE_AVOID_RADIUS;
  const wide = runBoundedAStar(opts, primaryAvoid);
  if (wide) return wide;
  const tightAvoid = Math.min(primaryAvoid, MIN_CHARACTER_SEPARATION + 0.20);
  if (tightAvoid < primaryAvoid - 0.05) {
    return runBoundedAStar(opts, tightAvoid);
  }
  return null;
}

export interface PickWanderGoalOptions {
  homeX: number;
  homeZ: number;
  curX: number;
  curZ: number;
  elevation: number;
  wanderRadius: number;
  gridW: number;
  gridD: number;
  rnd: () => number;
  canStandStatic: (wx: number, wz: number) => boolean;
  isForbiddenRestTile?: (tx: number, tz: number) => boolean;
  obstacles: readonly CharacterObstacle[];
  excludeId: string;
  reservedWaypoints?: readonly Waypoint[];
}

/**
 * Picks a dry, clear wander destination away from the player, other NPCs, other NPCs' targets,
 * and doorway tiles — and returns a verified obstacle-avoiding route to reach it!
 */
export function pickClearWanderRoute(opts: PickWanderGoalOptions): { targetX: number; targetZ: number; route: Waypoint[] } | null {
  const candidates: Array<{ x: number; z: number; score: number }> = [];

  for (let i = 0; i < 24; i++) {
    const tx = opts.homeX + Math.floor((opts.rnd() * 2 - 1) * (opts.wanderRadius + 0.99));
    const tz = opts.homeZ + Math.floor((opts.rnd() * 2 - 1) * (opts.wanderRadius + 0.99));
    if (tx < 1 || tz < 1 || tx >= opts.gridW - 1 || tz >= opts.gridD - 1) continue;
    if (opts.isForbiddenRestTile?.(tx, tz)) continue;

    const wx = tx + 0.5;
    const wz = tz + 0.5;
    const distFromSelf = Math.hypot(wx - opts.curX, wz - opts.curZ);
    if (distFromSelf < 1.1) continue;
    if (!opts.canStandStatic(wx, wz)) continue;

    // Ensure destination stays well clear of player, other NPCs, AND other NPCs' reserved destinations!
    let minOther = Infinity;
    let blocked = false;
    for (let oi = 0; oi < opts.obstacles.length; oi++) {
      const o = opts.obstacles[oi];
      if (o.id === opts.excludeId) continue;
      if (Math.abs(o.y - opts.elevation) > CHARACTER_ELEV_BAND) continue;

      const dCur = Math.hypot(wx - o.x, wz - o.z);
      const reqCur = o.isPlayer ? 1.65 : 1.48;
      if (dCur < reqCur) { blocked = true; break; }
      minOther = Math.min(minOther, dCur);

      if (o.targetX !== undefined && o.targetZ !== undefined) {
        const dTgt = Math.hypot(wx - o.targetX, wz - o.targetZ);
        if (dTgt < 1.35) { blocked = true; break; }
      }
    }
    if (blocked) continue;

    // Prefer destinations with pleasant strolling distance and wide personal space
    const score = Math.min(4.0, minOther) * 1.4 + Math.min(4.0, distFromSelf) * 0.55 + opts.rnd() * 0.6;
    candidates.push({ x: wx, z: wz, score });
  }

  candidates.sort((a, b) => b.score - a.score);

  for (let i = 0; i < Math.min(6, candidates.length); i++) {
    const c = candidates[i];
    const route = planNpcRoute({
      startX: opts.curX,
      startZ: opts.curZ,
      goalX: c.x,
      goalZ: c.z,
      elevation: opts.elevation,
      gridW: opts.gridW,
      gridD: opts.gridD,
      canStandStatic: opts.canStandStatic,
      obstacles: opts.obstacles,
      excludeId: opts.excludeId,
      reservedWaypoints: opts.reservedWaypoints
    });
    if (route && route.length > 0) {
      return { targetX: c.x, targetZ: c.z, route };
    }
  }

  return null;
}

/**
 * Computes a polite local steering direction toward a waypoint, gently curving around any
 * character within `1.25m` ahead using a consistent right-hand passing rule to prevent shuffling deadlocks.
 */
export function computeSteeredDirection(
  x: number,
  z: number,
  y: number,
  targetX: number,
  targetZ: number,
  obstacles: readonly CharacterObstacle[],
  excludeId: string
): { dx: number; dz: number } {
  const rawDx = targetX - x;
  const rawDz = targetZ - z;
  const dist = Math.hypot(rawDx, rawDz);
  if (dist < 1e-5) return { dx: 0, dz: 0 };

  let dirX = rawDx / dist;
  let dirZ = rawDz / dist;

  let steerX = 0;
  let steerZ = 0;
  const steerRadius = 1.28;

  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o.id === excludeId) continue;
    if (Math.abs(o.y - y) > CHARACTER_ELEV_BAND) continue;

    const toX = o.x - x;
    const toZ = o.z - z;
    const d = Math.hypot(toX, toZ);
    if (d < 1e-4 || d >= steerRadius) continue;

    const fwd = (toX * dirX + toZ * dirZ) / d;
    if (fwd < -0.25 && d > MIN_CHARACTER_SEPARATION + 0.12) continue;

    const strength = Math.pow(1 - d / steerRadius, 1.35) * 1.45;
    // Right-hand tangent relative to our travel direction (-dirZ, dirX)
    const cross = dirX * toZ - dirZ * toX; // >0 means obstacle is on left, <0 means obstacle is on right
    const sideSign = Math.abs(cross) < 0.08 ? 1 : cross > 0 ? -1 : 1;
    // Wait: if obstacle is on LEFT (cross > 0), steer RIGHT! Verify: dir=(0,1), to=(1,0) [east/+x]: cross = 0*0 - 1*1 = -1.
    // Right tangent of (0,1) is (-dirZ, dirX) = (-1, 0) [west] and left tangent is (dirZ, -dirX) = (+1, 0) [east].
    // So when cross < 0 (obstacle at +x), we want (-1, 0) = +1 * (-dirZ, dirX) -> steers AWAY from obstacle!
    // When cross > 0 (obstacle at -x), we want (+1, 0) = -1 * (-dirZ, dirX) -> steers AWAY from obstacle!
    const tanX = -dirZ * sideSign;
    const tanZ = dirX * sideSign;

    // Also add slight radial push away when very close
    const awayX = -toX / d;
    const awayZ = -toZ / d;
    steerX += (tanX * 0.85 + awayX * 0.45) * strength;
    steerZ += (tanZ * 0.85 + awayZ * 0.45) * strength;
  }

  dirX += steerX;
  dirZ += steerZ;
  const outLen = Math.hypot(dirX, dirZ);
  if (outLen < 1e-5) return { dx: rawDx / dist, dz: rawDz / dist };
  return { dx: dirX / outLen, dz: dirZ / outLen };
}
