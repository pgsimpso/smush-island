import * as THREE from 'three';

export interface PropTransform {
  x: number;
  y: number;
  z: number;
  rotY?: number;
  rotZ?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  visible?: boolean;
  fruitVisible?: boolean;
}

export interface PropCullContext {
  frustum: THREE.Frustum;
  focusX: number;
  focusZ: number;
  shadowHalf: number;
  propRadius: number;
  furMaxDist: number;
  cameraKey: string;
}

interface ExtractedPart {
  geo: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  isFruit: boolean;
  isFurLayer: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
}

interface InstancedLayer {
  mesh: THREE.InstancedMesh;
  localMatrix: THREE.Matrix4;
  isFruit: boolean;
  isFurLayer: boolean;
  furLayerIndex: number;
  /** Number of sub-copies per logical prop (e.g. multiple sub-parts sharing one material layer) */
  subLocalMatrices?: THREE.Matrix4[];
}

const tmpObjMat = new THREE.Matrix4();
const tmpFinalMat = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpScale = new THREE.Vector3();
const tmpSphere = new THREE.Sphere();

/**
 * Splits a multi-material BufferGeometry into zero-copy sub-index BufferGeometries per material index
 * so each material group can be rendered via GPU `InstancedMesh` sharing 100% of original vertex buffers!
 */
function extractTemplateParts(template: THREE.Object3D): ExtractedPart[] {
  template.updateMatrixWorld(true);
  // Note: `template` itself carries the exact grounding/centering offset (position.x/y/z) computed by AssetManager!
  // Keeping `mesh.matrixWorld` directly (relative to template's parent = identity) preserves exact y=0 grounding!
  const parentInv = template.parent ? new THREE.Matrix4().copy(template.parent.matrixWorld).invert() : null;
  const parts: ExtractedPart[] = [];

  template.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    // Check whether this mesh sits inside a `FruitGroup` subtree (so fruit hides cleanly when shaken!)
    let isFruit = false;
    let cur: THREE.Object3D | null = mesh;
    while (cur && cur !== template) {
      if (cur.name === 'FruitGroup') { isFruit = true; break; }
      cur = cur.parent;
    }

    const isFurLayer = Boolean(mesh.userData.__isFurShell) || (mesh.renderOrder > 0 && !mesh.castShadow);
    const localMatrix = parentInv
      ? new THREE.Matrix4().multiplyMatrices(parentInv, mesh.matrixWorld)
      : mesh.matrixWorld.clone();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    if (Array.isArray(mesh.material) && mesh.geometry.groups.length > 0) {
      const byMat = new Map<number, Array<{ start: number; count: number }>>();
      for (const g of mesh.geometry.groups) {
        const mi = g.materialIndex ?? 0;
        let list = byMat.get(mi);
        if (!list) { list = []; byMat.set(mi, list); }
        list.push({ start: g.start, count: g.count });
      }
      for (const [mi, ranges] of byMat) {
        const mat = mats[mi];
        if (!mat) continue;
        const subGeo = sliceGeometryRanges(mesh.geometry, ranges);
        if (!subGeo) continue;
        parts.push({
          geo: subGeo,
          material: mat,
          localMatrix,
          isFruit,
          isFurLayer,
          castShadow: mesh.castShadow,
          receiveShadow: mesh.receiveShadow,
          renderOrder: mesh.renderOrder
        });
      }
    } else if (mats[0]) {
      parts.push({
        geo: mesh.geometry,
        material: mats[0],
        localMatrix,
        isFruit,
        isFurLayer,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder
      });
    }
  });

  return parts;
}

const subGeoCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

function sliceGeometryRanges(
  srcGeo: THREE.BufferGeometry,
  ranges: Array<{ start: number; count: number }>
): THREE.BufferGeometry | null {
  let geoMap = subGeoCache.get(srcGeo);
  if (!geoMap) { geoMap = new Map(); subGeoCache.set(srcGeo, geoMap); }
  const key = ranges.map((r) => `${r.start}:${r.count}`).join(',');
  const existing = geoMap.get(key);
  if (existing) return existing;

  const totalCount = ranges.reduce((acc, r) => acc + r.count, 0);
  if (totalCount <= 0) return null;

  const out = new THREE.BufferGeometry();
  for (const attrName in srcGeo.attributes) {
    out.setAttribute(attrName, srcGeo.attributes[attrName]);
  }
  if (srcGeo.index) {
    const srcArr = srcGeo.index.array;
    const dst = srcArr instanceof Uint32Array ? new Uint32Array(totalCount) : new Uint16Array(totalCount);
    let offset = 0;
    for (const r of ranges) {
      dst.set(srcArr.subarray(r.start, r.start + r.count), offset);
      offset += r.count;
    }
    out.setIndex(new THREE.BufferAttribute(dst, 1));
  } else {
    out.setDrawRange(ranges[0].start, ranges[0].count);
  }
  if (srcGeo.boundingSphere) out.boundingSphere = srcGeo.boundingSphere.clone();
  else out.computeBoundingSphere();
  geoMap.set(key, out);
  return out;
}

/**
 * Frustum-Compacted GPU-Instanced World Prop Batcher!
 * Collapses dozens of identical Trees (including 3-layer merino-wool Shell Fur & FruitGroups!),
 * Rocks (with 2-layer Shell Fur), and Dig Spots into ~6 instanced draw calls AND compacts
 * ONLY in-frustum / shadow-casting instances into `[0..count)` so off-screen trees on 64x64 islands
 * consume 0 vertex shader & 0 fragment shader cost!
 */
export class InstancedPropGroup {
  public readonly group = new THREE.Group();
  private layers: InstancedLayer[] = [];
  private count = 0;
  private lastStateHash: string[] = [];
  private lastCamKey = '';
  private writeCounts: number[] = [];

  constructor(name: string) {
    this.group.name = `Instanced:${name}`;
  }

  public rebuildFromTemplate(template: THREE.Object3D, items: readonly PropTransform[]): void {
    this.dispose();
    this.count = items.length;
    this.lastStateHash = new Array(items.length).fill('');
    this.lastCamKey = '';
    if (items.length === 0) return;

    const parts = extractTemplateParts(template);
    const buckets = new Map<string, { part: ExtractedPart; localMatrices: THREE.Matrix4[] }>();
    for (const p of parts) {
      const bKey = `${p.geo.uuid}|${p.material.uuid}|${p.isFruit ? 1 : 0}|${p.isFurLayer ? 1 : 0}|${p.renderOrder}|${p.castShadow ? 1 : 0}`;
      let b = buckets.get(bKey);
      if (!b) {
        b = { part: p, localMatrices: [p.localMatrix] };
        buckets.set(bKey, b);
      } else {
        b.localMatrices.push(p.localMatrix);
      }
    }

    for (const { part, localMatrices } of buckets.values()) {
      const totalInstances = items.length * localMatrices.length;
      const im = new THREE.InstancedMesh(part.geo, part.material, totalInstances);
      im.castShadow = part.castShadow;
      im.receiveShadow = part.receiveShadow;
      im.renderOrder = part.renderOrder;
      // We compact strictly visible instances into [0..im.count) ourselves — disable whole-buffer frustum culling!
      im.frustumCulled = false;
      this.group.add(im);
      this.layers.push({
        mesh: im,
        localMatrix: localMatrices[0],
        isFruit: part.isFruit,
        isFurLayer: part.isFurLayer,
        furLayerIndex: part.isFurLayer ? Math.max(1, part.renderOrder) : 0,
        subLocalMatrices: localMatrices.length > 1 ? localMatrices : undefined
      });
    }
    this.writeCounts = new Array(this.layers.length).fill(0);

    this.syncAll(items, true);
  }

  public syncAll(items: readonly PropTransform[], force = false, cull?: PropCullContext): void {
    if (this.layers.length === 0 || items.length !== this.count) return;

    let propsDirty = force;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const vis = it.visible !== false;
      const fVis = it.fruitVisible !== false;
      const ry = it.rotY ?? 0;
      const rz = it.rotZ ?? 0;
      const sx = it.scaleX ?? 1;
      const sy = it.scaleY ?? 1;
      const sz = it.scaleZ ?? 1;

      const sig = vis
        ? `${it.x.toFixed(3)}|${it.y.toFixed(3)}|${it.z.toFixed(3)}|${ry.toFixed(3)}|${rz.toFixed(4)}|${sx.toFixed(4)}|${sy.toFixed(4)}|${sz.toFixed(4)}|${fVis ? 1 : 0}`
        : 'hidden';

      if (sig !== this.lastStateHash[i]) {
        this.lastStateHash[i] = sig;
        propsDirty = true;
      }
    }

    const camKey = cull ? cull.cameraKey : '';
    const camDirty = Boolean(cull) && camKey !== this.lastCamKey;
    if (!propsDirty && !camDirty) return;
    if (cull) this.lastCamKey = camKey;

    const layerCount = this.layers.length;
    for (let li = 0; li < layerCount; li++) this.writeCounts[li] = 0;

    const furMaxDistSq1 = cull ? cull.furMaxDist * cull.furMaxDist : Infinity;
    const furMaxDistSq2 = cull ? Math.min(cull.furMaxDist, 21) ** 2 : Infinity;
    const furMaxDistSq3 = cull ? Math.min(cull.furMaxDist, 16) ** 2 : Infinity;
    const shadowReach = cull ? cull.shadowHalf + cull.propRadius : Infinity;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.visible === false) continue;

      let includeBase = true;
      let includeFurMask = 7; // bit 0=layer1, bit 1=layer2, bit 2=layer3+

      if (cull) {
        const dx = it.x - cull.focusX;
        const dz = it.z - cull.focusZ;
        const distSq = dx * dx + dz * dz;
        const inShadowRange = Math.abs(dx) <= shadowReach && Math.abs(dz) <= shadowReach;
        tmpSphere.center.set(it.x, it.y + cull.propRadius * 0.45, it.z);
        tmpSphere.radius = cull.propRadius;
        const inView = cull.frustum.intersectsSphere(tmpSphere);

        // Keep trees/rocks in camera view OR inside the sun shadow caster frustum (zero missing shadows!)
        includeBase = inView || inShadowRange;
        // Stage outer sub-pixel shell fur tips smoothly by distance (0-16m = ALL 3 full layers; 16-21m = 2 layers; 21-28m = 1 layer!)
        includeFurMask = inView
          ? ((distSq <= furMaxDistSq1 ? 1 : 0) | (distSq <= furMaxDistSq2 ? 2 : 0) | (distSq <= furMaxDistSq3 ? 4 : 0))
          : 0;
        if (!includeBase && includeFurMask === 0) continue;
      }

      const fVis = it.fruitVisible !== false;
      tmpPos.set(it.x, it.y, it.z);
      tmpEuler.set(0, it.rotY ?? 0, it.rotZ ?? 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(it.scaleX ?? 1, it.scaleY ?? 1, it.scaleZ ?? 1);
      tmpObjMat.compose(tmpPos, tmpQuat, tmpScale);

      for (let li = 0; li < layerCount; li++) {
        const layer = this.layers[li];
        if (layer.isFruit && !fVis) continue;
        if (layer.isFurLayer) {
          const bit = layer.furLayerIndex <= 1 ? 1 : layer.furLayerIndex === 2 ? 2 : 4;
          if ((includeFurMask & bit) === 0) continue;
        } else {
          if (!includeBase) continue;
        }

        if (layer.subLocalMatrices) {
          const subs = layer.subLocalMatrices;
          for (let si = 0; si < subs.length; si++) {
            tmpFinalMat.multiplyMatrices(tmpObjMat, subs[si]);
            layer.mesh.setMatrixAt(this.writeCounts[li]++, tmpFinalMat);
          }
        } else {
          tmpFinalMat.multiplyMatrices(tmpObjMat, layer.localMatrix);
          layer.mesh.setMatrixAt(this.writeCounts[li]++, tmpFinalMat);
        }
      }
    }

    for (let li = 0; li < layerCount; li++) {
      const layer = this.layers[li];
      const w = this.writeCounts[li];
      layer.mesh.count = w;
      layer.mesh.visible = w > 0;
      if (w > 0) layer.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const l of this.layers) {
      l.mesh.parent?.remove(l.mesh);
      l.mesh.dispose();
    }
    this.layers.length = 0;
    this.writeCounts.length = 0;
    this.count = 0;
    this.lastStateHash.length = 0;
    this.lastCamKey = '';
  }
}
