import * as THREE from 'three';
import type { WeatherKind } from '../game/clock';

/**
 * Measured geometry constants of `public/assets/models/tools/critter_net.glb`
 * (ToolGrip at origin, handle along +Y, coral hoop centered near (0, 0.622, -0.083),
 * and the soft white `Knit_Net` bag + sage/fern leaf charm extending along the back normal).
 */
export const NET_HOOP_CENTER = new THREE.Vector3(0, 0.6217, -0.0831);
export const NET_HOOP_BACK_NORMAL = new THREE.Vector3(0, -0.2639, -0.9646).normalize();

/**
 * Exact 5-joint centerline spine measured directly from `Knit_Net` slices in `critter_net.glb`,
 * plus a 6th virtual tip node (`NET_TIP_END_LOCAL`) so the final bone & felt leaf charm whip freely!
 */
export const NET_SPINE_LOCAL: readonly THREE.Vector3[] = [
  new THREE.Vector3(0, 0.0, 0.0),       // Bone 0: NetRoot (rigid handle, grip, coral hoop, rim stitches)
  new THREE.Vector3(0, 0.618, -0.091),  // Bone 1: NetBag_1 (hoop mouth hinge)
  new THREE.Vector3(0, 0.562, -0.228),  // Bone 2: NetBag_2 (upper billowy belly)
  new THREE.Vector3(0, 0.468, -0.348),  // Bone 3: NetBag_3 (mid flowing taper)
  new THREE.Vector3(0, 0.336, -0.452)   // Bone 4: NetBag_4 (bag tail tip + sage/fern felt leaf charm)
] as const;

export const NET_TIP_END_LOCAL = new THREE.Vector3(0, 0.220, -0.456);

export const NET_BONE_NAMES = ['NetRoot', 'NetBag_1', 'NetBag_2', 'NetBag_3', 'NetBag_4'] as const;

// Smoothstep knot locations along normalized bag depth u in [0, 1]
const KNOTS = [0.0, 0.24, 0.50, 0.76, 1.0] as const;

const smoothstep = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

/**
 * Computes normalized bone indices + weights for a single local-space vertex on `critter_net.glb`.
 * - Rigid handle, knit grip, and coral/rose hoop stay 100% locked to Bone 0 (`NetRoot`).
 * - Rim stitches of `Knit_Net` (d <= 0.018m behind hoop plane) stay 100% welded to Bone 0 (zero tearing!).
 * - White netting smoothly transitions across Bones 0 -> 1 -> 2 -> 3 -> 4 down to the tip.
 * - Tip felt leaf charm (`Felt_Sage`, `Felt_Fern`, and cedar tip bead at z <= -0.20) rides 100% on Bone 4!
 */
export function computeNetVertexSkinWeights(
  x: number,
  y: number,
  z: number,
  materialName: string
): { i0: number; i1: number; w0: number; w1: number } {
  const name = (materialName || '').toLowerCase();

  // Attached felt leaf charm & cedar tip bead at the tail of the white netting
  if (name.includes('sage') || name.includes('fern') || (name.includes('cedar') && z <= -0.20)) {
    return { i0: 4, i1: 3, w0: 0.92, w1: 0.08 };
  }

  // Only `Knit_Net` (or generic cloth mesh behind the hoop) bends freely; handle/grip/hoop stay 100% rigid!
  const isSoftNetting = name.includes('knit_net') || name.includes('net_bag') || name.includes('net_cloth');
  if (!isSoftNetting) {
    return { i0: 0, i1: 0, w0: 1, w1: 0 };
  }

  // Signed distance behind the coral hoop plane along the exact sock axis
  const d =
    (x - NET_HOOP_CENTER.x) * NET_HOOP_BACK_NORMAL.x +
    (y - NET_HOOP_CENTER.y) * NET_HOOP_BACK_NORMAL.y +
    (z - NET_HOOP_CENTER.z) * NET_HOOP_BACK_NORMAL.z;

  // Lock rim stitches & immediate mouth collar cleanly behind the coral hoop so the bottom wall
  // NEVER pokes forward through the hoop rim while the mid-belly and tail whip freely!
  const RIM_LOCK = 0.072;
  const MAX_DEPTH = 0.455;
  if (d <= RIM_LOCK) {
    return { i0: 0, i1: 0, w0: 1, w1: 0 };
  }

  const u = Math.max(0, Math.min(1, (d - RIM_LOCK) / (MAX_DEPTH - RIM_LOCK)));

  for (let seg = 0; seg < KNOTS.length - 1; seg++) {
    const k0 = KNOTS[seg];
    const k1 = KNOTS[seg + 1];
    if (u <= k1 || seg === KNOTS.length - 2) {
      const localT = smoothstep((u - k0) / Math.max(1e-5, k1 - k0));
      // Softly ease rim exit (seg 0) so netting curves naturally out of the coral hoop without creasing
      const eased = seg === 0 ? localT * localT * (2 - localT) : localT;
      return { i0: seg, i1: seg + 1, w0: 1 - eased, w1: eased };
    }
  }

  return { i0: 4, i1: 4, w0: 1, w1: 0 };
}

/**
 * Converts a loaded `critter_net.glb` template hierarchy into a GPU-skinned 5-bone ragdoll mesh tree
 * right BEFORE primitive merging & shell-fur attachment.
 * Returns `true` if ragdoll skinning was attached.
 */
export function rigCritterNetTemplateForRagdoll(template: THREE.Group): boolean {
  template.updateMatrixWorld(true);

  const sourceMeshes: THREE.Mesh[] = [];
  template.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && !m.userData.__isFurShell && !(m as THREE.SkinnedMesh).isSkinnedMesh) {
      sourceMeshes.push(m);
    }
  });
  if (sourceMeshes.length === 0) return false;

  // Verify this template actually contains soft netting geometry before skinning
  const hasNetMat = sourceMeshes.some((m) => {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    return mats.some((mat) => {
      const nm = (mat?.name || '').toLowerCase();
      return nm.includes('knit_net') || nm.includes('net_bag') || nm.includes('net_cloth');
    });
  });
  if (!hasNetMat) return false;

  // Build hierarchical 5-bone chain in template root space
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < NET_SPINE_LOCAL.length; i++) {
    const bone = new THREE.Bone();
    bone.name = NET_BONE_NAMES[i];
    if (i === 0) {
      bone.position.copy(NET_SPINE_LOCAL[0]);
      template.add(bone);
    } else {
      bone.position.copy(NET_SPINE_LOCAL[i]).sub(NET_SPINE_LOCAL[i - 1]);
      bones[i - 1].add(bone);
    }
    bones.push(bone);
  }

  template.updateMatrixWorld(true);
  const invTemplateWorld = template.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const normMat = new THREE.Matrix3();
  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();

  // Compute clean bind skeleton once
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  for (const mesh of sourceMeshes) {
    const parent = mesh.parent;
    if (!parent) continue;

    // Bake mesh into template space so all vertices share the exact same bone coordinate space
    relMat.multiplyMatrices(invTemplateWorld, mesh.matrixWorld);
    normMat.getNormalMatrix(relMat);

    const geo = mesh.geometry.clone();
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
    if (!pos) continue;

    const skinIndices = new Uint16Array(pos.count * 4);
    const skinWeights = new Float32Array(pos.count * 4);

    // Resolve material name per vertex (supporting both single-material & multi-group BufferGeometry)
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const singleMatName = mats[0]?.name || mesh.name || '';
    const vertMatName: string[] | null =
      Array.isArray(mesh.material) && geo.groups.length > 0 ? new Array<string>(pos.count).fill(singleMatName) : null;

    if (vertMatName && geo.index) {
      const idx = geo.index.array;
      for (const grp of geo.groups) {
        const gName = mats[grp.materialIndex ?? 0]?.name || singleMatName;
        const end = Math.min(idx.length, grp.start + grp.count);
        for (let k = grp.start; k < end; k++) {
          vertMatName[idx[k]] = gName;
        }
      }
    } else if (vertMatName) {
      for (const grp of geo.groups) {
        const gName = mats[grp.materialIndex ?? 0]?.name || singleMatName;
        const end = Math.min(pos.count, grp.start + grp.count);
        for (let k = grp.start; k < end; k++) {
          vertMatName[k] = gName;
        }
      }
    }

    for (let i = 0; i < pos.count; i++) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(relMat);
      pos.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
      if (norm) {
        nTmp.fromBufferAttribute(norm, i).applyMatrix3(normMat).normalize();
        norm.setXYZ(i, nTmp.x, nTmp.y, nTmp.z);
      }

      const matName = vertMatName ? vertMatName[i] : singleMatName;
      const w = computeNetVertexSkinWeights(vTmp.x, vTmp.y, vTmp.z, matName);
      const o4 = i * 4;
      skinIndices[o4] = w.i0;
      skinIndices[o4 + 1] = w.i1;
      skinIndices[o4 + 2] = 0;
      skinIndices[o4 + 3] = 0;
      skinWeights[o4] = w.w0;
      skinWeights[o4 + 1] = w.w1;
      skinWeights[o4 + 2] = 0;
      skinWeights[o4 + 3] = 0;
    }

    pos.needsUpdate = true;
    if (norm) norm.needsUpdate = true;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    geo.computeBoundingSphere();
    if (geo.boundingSphere && geo.boundingSphere.radius < 1.35) {
      // Generous bounding sphere so dynamically flowing cloth never frustum-clips!
      geo.boundingSphere.center.set(0, 0.45, -0.2);
      geo.boundingSphere.radius = 1.35;
    }

    const skinned = new THREE.SkinnedMesh(geo, mesh.material);
    skinned.name = mesh.name;
    skinned.castShadow = mesh.castShadow;
    skinned.receiveShadow = mesh.receiveShadow;
    skinned.frustumCulled = true;
    skinned.userData = { ...mesh.userData };
    skinned.bind(skeleton, new THREE.Matrix4());

    template.add(skinned);
    parent.remove(mesh);
  }

  return true;
}

export interface NetRagdollStepOptions {
  /** World-space center of Pip's head sphere so wind gusts never blow netting into Pip's head! */
  headCenterWorld?: THREE.Vector3 | null;
  /** World-space collision radius of Pip's head + ears (default 0.36m). */
  headRadius?: number;
  /** World-space center of Pip's torso sphere for secondary body clearance. */
  torsoCenterWorld?: THREE.Vector3 | null;
  torsoRadius?: number;
  /** Weather increases breeze & flutter intensity outdoors. */
  weather?: WeatherKind;
  /** True when indoors (gentler indoor air currents, still full gravity & movement inertia!). */
  isIndoors?: boolean;
  /** Player's current ground movement speed in m/s (boosts slipstream bounce & flutter). */
  moveSpeed?: number;
  /** True during active `net_swing` for extra crisp air-scoop billow! */
  isSwinging?: boolean;
}

/**
 * Real-time world-space Verlet Ragdoll Cloth Simulator for Pip's Critter Net!
 * Drives the 4 active netting bones (`NetBag_1`..`NetBag_4`) with:
 * - Soft buoyant gravity drape when standing still
 * - World-space movement, sprint, turn, hop & swing inertia
 * - Traveling multi-harmonic island wind & flutter waves
 * - Exact inextensible segment constraints + hoop-mouth cone guard
 * - Live head & torso sphere push-out so the netting NEVER clips Pip's head or ears!
 */
export class NetRagdollSimulator {
  private readonly netRoot: THREE.Bone;
  private readonly bagBones: readonly THREE.Bone[]; // [NetBag_1, NetBag_2, NetBag_3, NetBag_4]

  // 5 world-space Verlet nodes: [0]=HoopMouth(NetBag_1), [1]=NetBag_2, [2]=NetBag_3, [3]=NetBag_4, [4]=TipEnd
  private readonly currPos: THREE.Vector3[] = Array.from({ length: 5 }, () => new THREE.Vector3());
  private readonly prevPos: THREE.Vector3[] = Array.from({ length: 5 }, () => new THREE.Vector3());
  private readonly restLocalNodes: readonly THREE.Vector3[] = [
    NET_SPINE_LOCAL[1],
    NET_SPINE_LOCAL[2],
    NET_SPINE_LOCAL[3],
    NET_SPINE_LOCAL[4],
    NET_TIP_END_LOCAL
  ];
  // Unit rest direction of each segment in `NetRoot` local space (used to orient bones cleanly!)
  private readonly restSegDirs: THREE.Vector3[] = [];
  private readonly restSegLens: number[] = [];

  private initialized = false;
  private prevMouthWorld = new THREE.Vector3();
  private mouthVel = new THREE.Vector3();

  // Reusable zero-GC scratch math objects
  private readonly mRootWorld = new THREE.Matrix4();
  private readonly mInvRootWorld = new THREE.Matrix4();
  private readonly qRootWorld = new THREE.Quaternion();
  private readonly vScale = new THREE.Vector3();
  private readonly vAnchor = new THREE.Vector3();
  private readonly vRestDirW = new THREE.Vector3();
  private readonly vBackNormalW = new THREE.Vector3();
  private readonly vWind = new THREE.Vector3();
  private readonly vAccel = new THREE.Vector3();
  private readonly vDelta = new THREE.Vector3();
  private readonly vVel = new THREE.Vector3();
  private readonly localNodes: THREE.Vector3[] = Array.from({ length: 5 }, () => new THREE.Vector3());
  private readonly qCumParent = new THREE.Quaternion();
  private readonly qInvCum = new THREE.Quaternion();
  private readonly qStep = new THREE.Quaternion();
  private readonly vDesiredInParent = new THREE.Vector3();
  private readonly vRestInParent = new THREE.Vector3();

  private constructor(netRoot: THREE.Bone, bagBones: readonly THREE.Bone[]) {
    this.netRoot = netRoot;
    this.bagBones = bagBones;

    for (let i = 0; i < 4; i++) {
      const seg = this.restLocalNodes[i + 1].clone().sub(this.restLocalNodes[i]);
      const len = seg.length();
      this.restSegLens.push(len);
      this.restSegDirs.push(seg.divideScalar(Math.max(1e-5, len)));
    }
  }

  public static tryCreate(toolRoot: THREE.Object3D): NetRagdollSimulator | null {
    const netRoot = toolRoot.getObjectByName(NET_BONE_NAMES[0]) as THREE.Bone | null;
    if (!netRoot) return null;
    const bagBones: THREE.Bone[] = [];
    for (let i = 1; i < NET_BONE_NAMES.length; i++) {
      const b = toolRoot.getObjectByName(NET_BONE_NAMES[i]) as THREE.Bone | null;
      if (!b) return null;
      bagBones.push(b);
    }
    return new NetRagdollSimulator(netRoot, bagBones);
  }

  /** Expose solved world-space chain positions `[HoopMouth, Seg1, Seg2, Seg3, TipEnd]` for tests/diagnostics. */
  public getWorldNodes(): readonly THREE.Vector3[] {
    return this.currPos;
  }

  /** Resets particles cleanly to the current world rest pose (used on equip or island teleports). */
  public snapToRest(): void {
    this.netRoot.updateWorldMatrix(true, false);
    this.mRootWorld.copy(this.netRoot.matrixWorld);
    for (let i = 0; i < 5; i++) {
      this.currPos[i].copy(this.restLocalNodes[i]).applyMatrix4(this.mRootWorld);
      this.prevPos[i].copy(this.currPos[i]);
    }
    this.prevMouthWorld.copy(this.currPos[0]);
    this.mouthVel.set(0, 0, 0);
    this.initialized = true;
    for (const b of this.bagBones) {
      b.quaternion.identity();
      b.scale.set(1, 1, 1);
    }
  }

  public step(dt: number, t: number, opts: NetRagdollStepOptions = {}): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    if (clampedDt <= 1e-6 && this.initialized) return;

    this.netRoot.updateWorldMatrix(true, false);
    this.mRootWorld.copy(this.netRoot.matrixWorld);
    this.mRootWorld.decompose(this.vAnchor, this.qRootWorld, this.vScale);
    const worldScale = Math.max(0.25, (Math.abs(this.vScale.x) + Math.abs(this.vScale.y) + Math.abs(this.vScale.z)) / 3);

    // Current hoop mouth world position
    this.vAnchor.copy(this.restLocalNodes[0]).applyMatrix4(this.mRootWorld);

    // Snap cleanly on first frame or after teleport (island flight / building transition)
    if (!this.initialized || this.vAnchor.distanceToSquared(this.prevMouthWorld) > 2.25) {
      this.snapToRest();
      return;
    }

    // Estimate hoop mouth velocity in world space (drives aerodynamic drag, trailing stream & scoop flutter!)
    const invDt = 1 / Math.max(1 / 180, clampedDt);
    this.vVel.subVectors(this.vAnchor, this.prevMouthWorld).multiplyScalar(invDt);
    // Smooth velocity slightly to suppress any single-frame jitter
    this.mouthVel.lerp(this.vVel, Math.min(1, clampedDt * 24));
    this.prevMouthWorld.copy(this.vAnchor);

    const speed = Math.max(this.mouthVel.length(), opts.moveSpeed ?? 0);
    const weatherMult = opts.isIndoors ? 0.14 : opts.weather === 'rain' ? 1.55 : opts.weather === 'snow' ? 1.25 : 1.0;

    // World-space hoop back normal (direction pointing straight out the back of the coral ring)
    this.vBackNormalW.copy(NET_HOOP_BACK_NORMAL).applyQuaternion(this.qRootWorld).normalize();

    const substeps = 2;
    const subDt = clampedDt / substeps;
    const subDt2 = subDt * subDt;
    // Soft fabric air drag: super lively, flowy & bouncy without jitter
    const damping = Math.pow(opts.isSwinging ? 0.945 : 0.922, subDt * 60);

    const headC = opts.headCenterWorld ?? null;
    const headR = opts.headRadius ?? 0.36;
    const torsoC = opts.torsoCenterWorld ?? null;
    const torsoR = opts.torsoRadius ?? 0.28;

    for (let s = 0; s < substeps; s++) {
      // Pin node 0 strictly to the live hoop mouth
      this.currPos[0].copy(this.vAnchor);
      this.prevPos[0].copy(this.vAnchor);

      const subT = t + (s / substeps) * clampedDt;

      // Swirling island breeze + lively gust pulses
      const windAngle = 0.65 + Math.sin(subT * 0.48) * 0.65;
      const windGust = (1.65 + 0.95 * Math.sin(subT * 1.45) + 0.55 * Math.sin(subT * 3.3)) * weatherMult;
      const baseWindX = Math.cos(windAngle) * windGust;
      const baseWindZ = Math.sin(windAngle) * windGust;

      // Verlet integration for free cloth nodes 1..4
      for (let i = 1; i < 5; i++) {
        const cur = this.currPos[i];
        const prev = this.prevPos[i];
        const tipFactor = i / 4; // 0.25 -> 1.0 (tip flutters & whips much more freely than hoop collar!)

        // 1. Airy buoyant cloth gravity (drapes softly downward when idle, lifts smoothly when running!)
        this.vAccel.set(0, -8.6 * (0.86 + 0.18 * tipFactor), 0);

        // 2. Swirling island breeze + traveling S-wave cloth flutter down the white netting sock!
        const wavePhase = subT * (6.4 + speed * 2.4) - i * 1.35;
        const rippleAmp = (1.55 * weatherMult + Math.min(5.2, speed * 1.35)) * (0.35 + 0.65 * tipFactor);
        const crossX = -Math.sin(windAngle) * Math.sin(wavePhase) * rippleAmp;
        const crossZ = Math.cos(windAngle) * Math.sin(wavePhase) * rippleAmp;
        // Rhythmic stride-coupled vertical bounce wave as Pip trots & runs!
        const strideBounce = speed > 0.2 ? Math.sin(subT * 13.5 - i * 1.1) * Math.min(4.8, speed * 1.35) * tipFactor : 0;
        const flutterY =
          Math.cos(wavePhase * 1.37 + i * 0.7) * (0.95 * weatherMult + Math.min(3.4, speed * 0.85)) * tipFactor +
          strideBounce;

        this.vWind.set(baseWindX * (0.42 + 0.58 * tipFactor) + crossX, flutterY, baseWindZ * (0.42 + 0.58 * tipFactor) + crossZ);
        this.vAccel.add(this.vWind);

        // 3. Aerodynamic slipstream drag (-mouthVel) + air-scoop lift so netting streams dramatically behind Pip when running!
        const aeroDrag = (opts.isSwinging ? 3.2 : 2.35) * (0.50 + 0.50 * tipFactor);
        this.vAccel.x -= this.mouthVel.x * aeroDrag;
        this.vAccel.y -= this.mouthVel.y * aeroDrag * 0.80;
        this.vAccel.z -= this.mouthVel.z * aeroDrag;
        this.vAccel.y += Math.min(5.8, speed * 1.45) * (0.35 + 0.65 * tipFactor);

        // 4. Hoop-collar shape retention on node 1, fading almost to pure free ragdoll on belly/tail!
        const restStiffness = i === 1 ? 6.8 : i === 2 ? 1.45 : i === 3 ? 0.35 : 0.12;
        this.vRestDirW.copy(this.restSegDirs[i - 1]).applyQuaternion(this.qRootWorld).normalize();
        const segLen = this.restSegLens[i - 1] * worldScale;
        this.vDelta.copy(this.currPos[i - 1]).addScaledVector(this.vRestDirW, segLen).sub(cur);
        this.vAccel.addScaledVector(this.vDelta, restStiffness);

        // Verlet step
        this.vVel.subVectors(cur, prev).multiplyScalar(damping);
        // Clamp per-substep displacement to guarantee unconditional stability even under wild swings
        const maxDisp = 0.26 * worldScale;
        const vLenSq = this.vVel.lengthSq();
        if (vLenSq > maxDisp * maxDisp) {
          this.vVel.multiplyScalar(maxDisp / Math.sqrt(vLenSq));
        }

        prev.copy(cur);
        cur.add(this.vVel).addScaledVector(this.vAccel, subDt2);
      }

      // 4 constraint solver iterations: exact segment lengths + hoop collar cone + character head/torso deflection!
      const cosCollarCone = Math.cos(0.45); // ~26° max collar tilt -> ZERO bottom-rim poke-through!
      for (let iter = 0; iter < 4; iter++) {
        this.currPos[0].copy(this.vAnchor);

        for (let i = 1; i < 5; i++) {
          const a = this.currPos[i - 1];
          const b = this.currPos[i];
          const targetLen = this.restSegLens[i - 1] * worldScale;
          this.vDelta.subVectors(b, a);
          const dist = this.vDelta.length();
          if (dist > 1e-5) {
            const diff = (dist - targetLen) / dist;
            if (i === 1) {
              // Node 0 is rigidly pinned to hoop mouth
              b.addScaledVector(this.vDelta, -diff);
            } else {
              // Two-way soft chain relaxation (weighted toward child for snappy whip!)
              a.addScaledVector(this.vDelta, diff * 0.32);
              b.addScaledVector(this.vDelta, -diff * 0.68);
            }
          } else {
            this.vRestDirW.copy(this.restSegDirs[i - 1]).applyQuaternion(this.qRootWorld).normalize();
            b.copy(a).addScaledVector(this.vRestDirW, targetLen);
          }

          // Strict 26° hoop-collar cone constraint on Node 1 so the white fabric leaves the coral hoop smoothly
          // with ZERO poke-through at the rim while Nodes 2, 3 & 4 whip & billow freely!
          if (i === 1) {
            this.vDelta.subVectors(b, a);
            const curLen = this.vDelta.length();
            if (curLen > 1e-5) {
              const proj = this.vDelta.dot(this.vBackNormalW) / curLen;
              if (proj < cosCollarCone) {
                // Project lateral component onto the cone boundary cleanly
                const along = this.vDelta.dot(this.vBackNormalW);
                this.vVel.copy(this.vDelta).addScaledVector(this.vBackNormalW, -along);
                const latLen = this.vVel.length();
                const sinCone = Math.sin(0.45);
                if (latLen > 1e-5) {
                  this.vVel.multiplyScalar((sinCone * targetLen) / latLen);
                } else {
                  this.vVel.set(0, 0, 0);
                }
                b.copy(a).addScaledVector(this.vBackNormalW, cosCollarCone * targetLen).add(this.vVel);
              }
            }
          }

          // Live Head + Ear Sphere Deflection: guarantees ZERO head clipping under any wind or turn!
          if (headC) {
            // Account for local bag radius (~0.11m near belly tapering to ~0.04m at tip)
            const bagRadius = i === 1 ? 0.14 : i === 2 ? 0.11 : i === 3 ? 0.07 : 0.04;
            const minClear = headR + bagRadius * worldScale;
            this.vDelta.subVectors(b, headC);
            const dSq = this.vDelta.lengthSq();
            if (dSq < minClear * minClear && dSq > 1e-6) {
              const d = Math.sqrt(dSq);
              b.addScaledVector(this.vDelta, (minClear - d) / d);
            }
          }

          // Torso clearance so trailing cloth drapes outside Pip's shoulder/back
          if (torsoC && i >= 2) {
            const minTorso = torsoR + 0.05 * worldScale;
            this.vDelta.subVectors(b, torsoC);
            const dSq = this.vDelta.lengthSq();
            if (dSq < minTorso * minTorso && dSq > 1e-6) {
              const d = Math.sqrt(dSq);
              b.addScaledVector(this.vDelta, (minTorso - d) / d);
            }
          }
        }
      }
    }

    this.applySolvedNodesToBones(speed, Boolean(opts.isSwinging));
  }

  private applySolvedNodesToBones(speed: number, isSwinging: boolean): void {
    this.mInvRootWorld.copy(this.mRootWorld).invert();
    for (let i = 0; i < 5; i++) {
      this.localNodes[i].copy(this.currPos[i]).applyMatrix4(this.mInvRootWorld);
    }

    // Subtle airy billow squash-and-stretch when air rushes into the open netting during sprints or swoops!
    const billow = Math.min(0.085, (isSwinging ? 0.075 : 0) + speed * 0.015);

    this.qCumParent.identity();
    for (let i = 0; i < 4; i++) {
      const bone = this.bagBones[i];

      // Actual solved segment direction in NetRoot local space -> transformed into this bone's parent frame
      this.vDesiredInParent.subVectors(this.localNodes[i + 1], this.localNodes[i]);
      const dLen = this.vDesiredInParent.length();
      if (dLen < 1e-5) {
        bone.quaternion.identity();
        continue;
      }
      this.vDesiredInParent.divideScalar(dLen);

      this.qInvCum.copy(this.qCumParent).invert();
      this.vDesiredInParent.applyQuaternion(this.qInvCum).normalize();

      // Rest direction of this segment in this bone's unrotated parent frame is simply `restSegDirs[i]`
      // (Wait: because the bind-pose child bones all have identity rotation in NetRoot space,
      //  `restSegDirs[i]` in parent space when parent has rotated by `qCumParent` is still `restSegDirs[i]`!)
      this.vRestInParent.copy(this.restSegDirs[i]);

      // Guard against exact 180° antiparallel singularity in `setFromUnitVectors`
      const dot = this.vRestInParent.dot(this.vDesiredInParent);
      if (dot < -0.999) {
        this.qStep.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      } else {
        this.qStep.setFromUnitVectors(this.vRestInParent, this.vDesiredInParent);
      }

      bone.quaternion.copy(this.qStep);
      this.qCumParent.multiply(this.qStep);

      // Gentle airy puff on mid-belly (NetBag_2) when wind/speed fills the net,
      // compensated on NetBag_3 so the attached felt leaf charm stays 100% crisp and undistorted!
      if (i === 1) {
        const puff = 1 + billow * 0.7;
        bone.scale.set(puff, puff, 1);
      } else if (i === 2) {
        const invPuff = 1 / (1 + billow * 0.7);
        bone.scale.set(invPuff, invPuff, 1);
      } else {
        bone.scale.set(1, 1, 1);
      }
    }
  }
}
