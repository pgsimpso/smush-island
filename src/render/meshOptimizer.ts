import * as THREE from 'three';
import { isFurCandidateMaterial } from './feltFur';

const PRESERVE_NODE_RE = /^(Propeller|ChestLid|GachaDial|Flame_Outer|Flame_Mid|Flame_Inner|ChimneyEmitter|RodTip|IdleBobber|ToolGrip|ToolMount|LanternGlow|BellGlow|PlateGlow|BeaconLight|FairyGlow|night_window|wing_left|wing_right|fin_left|fin_right|tail_fin|FruitGroup|EaselCanvas|EaselCanvasMesh)$/i;
const DYNAMIC_MAT_RE = /(LanternGlow|BellGlow|PlateGlow|window_glow|night_window|Felt_Ember|Felt_Coral|Felt_Tangerine|Felt_Butter|BeaconLight|FairyGlow|glow)/i;
const SKIP_FUR_NAME_RE = /(^|[_\s-])(eye|glass_eye|pupil|iris|cornea|nose|felt_nose|glass|window|glow|metal|gold|brass|chrome|water|bell|blade|steel|iron|mirror|screen|tooth|claw|highlight|sweater|fairisle|knit|scarf|vest|bowtie|bow|collar|button|cardigan|shirt|overalls|apron|hat|glasses|lens)($|[_\s-])/i;
const TREE_NO_FUR_NAME_RE = /(trunk|bark|wood|stem|branch|fruit|berry|pear)/i;
const IDENTITY_MATRIX = new THREE.Matrix4();

/**
 * Universal tiling craft textures embedded identically across all 65+ Blender-exported `.glb` files.
 * Unique patterned textures (`fairisle_pip`, `scarf_winston`, `stripe_rocky`, `knit_pekingese`,
 * `Beacon_Glow_Mat_Falloff`, `FairyGlow_Mat_Falloff`) are deliberately EXCLUDED so they stay 100% untouched!
 */
export const SHARED_CRAFT_TEX_NAMES = new Set<string>([
  'felt_mottle',
  'felt_normal',
  'felt_roughness',
  'knit_mottle',
  'knit_normal',
  'knit_roughness',
  'Balsa',
  'Combed wool',
  'Brushed merino'
]);

const sharedCraftTexPool = new Map<string, THREE.Texture>();
let canonicalCraftAnisotropy = 1;

export function setCanonicalCraftAnisotropy(anisotropy: number): void {
  canonicalCraftAnisotropy = Math.max(1, Math.min(8, Math.floor(anisotropy)));
  for (const tex of sharedCraftTexPool.values()) {
    tex.anisotropy = canonicalCraftAnisotropy;
    tex.needsUpdate = true;
  }
}

export function isSharedCraftTexture(
  tex: THREE.Texture | null | undefined,
  sharedFiberMottle?: THREE.Texture | null,
  sharedFiberNormal?: THREE.Texture | null
): boolean {
  if (!tex) return true;
  if (sharedFiberMottle && tex === sharedFiberMottle) return true;
  if (sharedFiberNormal && tex === sharedFiberNormal) return true;
  return Boolean(tex.name && SHARED_CRAFT_TEX_NAMES.has(tex.name));
}

function getCanonicalCraftTexture(
  tex: THREE.Texture | null,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): THREE.Texture | null {
  if (!tex) return null;
  if (tex === sharedFiberMottle || tex === sharedFiberNormal) return tex;
  if (!tex.name || !SHARED_CRAFT_TEX_NAMES.has(tex.name)) return tex;

  const key = `${tex.name}|${tex.colorSpace}|${tex.flipY ? 1 : 0}`;
  let canonical = sharedCraftTexPool.get(key);
  if (!canonical) {
    canonical = tex.clone();
    canonical.name = tex.name;
    canonical.wrapS = THREE.RepeatWrapping;
    canonical.wrapT = THREE.RepeatWrapping;
    canonical.repeat.set(1, 1);
    canonical.offset.set(0, 0);
    canonical.rotation = 0;
    canonical.center.set(0, 0);
    canonical.anisotropy = canonicalCraftAnisotropy;
    canonical.needsUpdate = true;
    sharedCraftTexPool.set(key, canonical);
  }
  return canonical;
}

function getTexturePoolKey(
  tex: THREE.Texture | null,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): string {
  if (!tex) return 'none';
  if (tex === sharedFiberMottle) return 'macro_mottle';
  if (tex === sharedFiberNormal) return 'macro_normal';
  if (tex.name && SHARED_CRAFT_TEX_NAMES.has(tex.name)) return `craft:${tex.name}`;
  return `uniq:${tex.uuid}`;
}

function hasIdentityUvTransform(tex: THREE.Texture): boolean {
  return (
    Math.abs(tex.repeat.x - 1) < 1e-4 &&
    Math.abs(tex.repeat.y - 1) < 1e-4 &&
    Math.abs(tex.offset.x) < 1e-4 &&
    Math.abs(tex.offset.y) < 1e-4 &&
    Math.abs(tex.rotation) < 1e-4
  );
}

function isMergeableMaterial(
  mat: THREE.Material,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): mat is THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  if (mat.transparent || mat.opacity < 0.99) return false;
  if (DYNAMIC_MAT_RE.test(mat.name || '')) return false;
  if (mat.emissiveMap || (mat.emissiveIntensity > 0.1 && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.05))) return false;
  // Never merge unique patterned textures (like Pip's Fair Isle Christmas sweater, Winston's scarf, Rocky's stripes!)
  if (!isSharedCraftTexture(mat.map, sharedFiberMottle, sharedFiberNormal)) return false;
  if (!isSharedCraftTexture(mat.normalMap, sharedFiberMottle, sharedFiberNormal)) return false;
  if (!isSharedCraftTexture(mat.roughnessMap, sharedFiberMottle, sharedFiberNormal)) return false;
  if (!isSharedCraftTexture(mat.metalnessMap, sharedFiberMottle, sharedFiberNormal)) return false;
  if (mat.aoMap) return false;
  return true;
}

function shouldMeshGetFur(mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial, isTree: boolean): boolean {
  if (mesh.userData.__skipFur) return false;
  const objName = mesh.name || '';
  if (SKIP_FUR_NAME_RE.test(objName)) return false;
  if (isTree && TREE_NO_FUR_NAME_RE.test(objName)) return false;
  return isFurCandidateMaterial(mat, isTree);
}

function getMaterialBucketKey(
  mesh: THREE.Mesh,
  mat: THREE.MeshStandardMaterial,
  isTree: boolean,
  isSkinned: boolean,
  castShadow: boolean,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): { key: string; wantsFur: boolean } {
  const isPhys = mat instanceof THREE.MeshPhysicalMaterial;
  const clearcoat = isPhys && mat.clearcoat > 0.5 ? 'gloss' : 'matte';
  const wantsFur = shouldMeshGetFur(mesh, mat, isTree);
  const mapKey = getTexturePoolKey(mat.map, sharedFiberMottle, sharedFiberNormal);
  const normKey = getTexturePoolKey(mat.normalMap, sharedFiberMottle, sharedFiberNormal);
  const roughKey = getTexturePoolKey(mat.roughnessMap, sharedFiberMottle, sharedFiberNormal);
  const progKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  const metalBucket = Math.round(mat.metalness * 10);
  const roughBucket = Math.round(mat.roughness * 10);
  const sheenBucket = isPhys && mat.sheen > 0.05 ? 'sh' : 'ns';
  const normScaleBucket = mat.normalMap ? Math.round(mat.normalScale.x * 2) : 0;
  return {
    wantsFur,
    key: `${isSkinned ? 'sk' : 'st'}|${clearcoat}|${sheenBucket}|${wantsFur ? 'fur' : 'nofur'}|${mapKey}|${normKey}|${roughKey}|ns${normScaleBucket}|${progKey}|m${metalBucket}|r${roughBucket}|s${mat.side}|sh${castShadow ? 1 : 0}`
  };
}

function bindMatrixSignature(m: THREE.Matrix4): string {
  const e = m.elements;
  let out = '';
  for (let i = 0; i < 16; i++) out += `${e[i].toFixed(3)},`;
  return out;
}

interface MergeGeoEntry {
  mesh: THREE.Mesh;
  relMatrix: THREE.Matrix4 | null;
  color: THREE.Color;
  uvTransform: THREE.Matrix3 | null;
  isSkinned: boolean;
}

function bakeAndMergeGeometries(entries: MergeGeoEntry[]): THREE.BufferGeometry | null {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasUv = false;
  let hasSkin = false;

  for (const e of entries) {
    const pos = e.mesh.geometry.attributes.position;
    if (!pos) continue;
    totalVerts += pos.count;
    totalIndices += e.mesh.geometry.index ? e.mesh.geometry.index.count : pos.count;
    if (e.mesh.geometry.attributes.uv) hasUv = true;
    if (e.isSkinned && e.mesh.geometry.attributes.skinIndex && e.mesh.geometry.attributes.skinWeight) hasSkin = true;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const skinIndices = hasSkin ? new Uint16Array(totalVerts * 4) : null;
  const skinWeights = hasSkin ? new Float32Array(totalVerts * 4) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();
  const vUv = new THREE.Vector2();
  const normMat = new THREE.Matrix3();

  let vOffset = 0;
  let iOffset = 0;

  for (const e of entries) {
    const geo = e.mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    if (!pos) continue;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const colAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
    const si = geo.attributes.skinIndex as THREE.BufferAttribute | undefined;
    const sw = geo.attributes.skinWeight as THREE.BufferAttribute | undefined;

    const m = e.relMatrix;
    if (m) normMat.getNormalMatrix(m);
    const uvMat = e.uvTransform;
    const cr = e.color.r, cg = e.color.g, cb = e.color.b;

    for (let i = 0; i < pos.count; i++) {
      const dst3 = (vOffset + i) * 3;
      vPos.fromBufferAttribute(pos, i);
      vNorm.fromBufferAttribute(norm, i);
      if (m) {
        vPos.applyMatrix4(m);
        vNorm.applyMatrix3(normMat).normalize();
      }
      positions[dst3 + 0] = vPos.x;
      positions[dst3 + 1] = vPos.y;
      positions[dst3 + 2] = vPos.z;
      normals[dst3 + 0] = vNorm.x;
      normals[dst3 + 1] = vNorm.y;
      normals[dst3 + 2] = vNorm.z;

      if (colAttr) {
        colors[dst3 + 0] = colAttr.getX(i) * cr;
        colors[dst3 + 1] = colAttr.getY(i) * cg;
        colors[dst3 + 2] = colAttr.getZ(i) * cb;
      } else {
        colors[dst3 + 0] = cr;
        colors[dst3 + 1] = cg;
        colors[dst3 + 2] = cb;
      }

      if (uvs) {
        const dst2 = (vOffset + i) * 2;
        if (uv) {
          vUv.set(uv.getX(i), uv.getY(i));
          if (uvMat) vUv.applyMatrix3(uvMat);
          uvs[dst2 + 0] = vUv.x;
          uvs[dst2 + 1] = vUv.y;
        }
      }

      if (skinIndices && skinWeights && si && sw) {
        const dst4 = (vOffset + i) * 4;
        skinIndices[dst4 + 0] = si.getX(i);
        skinIndices[dst4 + 1] = si.getY(i);
        skinIndices[dst4 + 2] = si.getZ(i);
        skinIndices[dst4 + 3] = si.getW(i);
        skinWeights[dst4 + 0] = sw.getX(i);
        skinWeights[dst4 + 1] = sw.getY(i);
        skinWeights[dst4 + 2] = sw.getZ(i);
        skinWeights[dst4 + 3] = sw.getW(i);
      }
    }

    if (geo.index) {
      const idxArr = geo.index.array;
      for (let i = 0; i < idxArr.length; i++) {
        indices[iOffset + i] = idxArr[i] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (skinIndices && skinWeights) {
    out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  }
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingSphere();
  return out;
}

function mergeCandidatesIntoTarget(
  targetParent: THREE.Object3D,
  candidates: THREE.Mesh[],
  isTree: boolean,
  isFruitGroup: boolean,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): void {
  if (candidates.length < 2) return;

  type Bucket = {
    meshes: THREE.Mesh[];
    sampleMat: THREE.MeshStandardMaterial;
    isSkinned: boolean;
    castShadow: boolean;
    wantsFur: boolean;
  };
  const buckets = new Map<string, Bucket>();

  for (const m of candidates) {
    if (Array.isArray(m.material)) continue;
    if (!isMergeableMaterial(m.material, sharedFiberMottle, sharedFiberNormal)) continue;
    const isSkinned = (m as THREE.SkinnedMesh).isSkinnedMesh === true;
    const skelKey = isSkinned
      ? `${(m as THREE.SkinnedMesh).skeleton.uuid}|${bindMatrixSignature((m as THREE.SkinnedMesh).bindMatrix)}|${m.position.x.toFixed(3)},${m.position.y.toFixed(3)},${m.position.z.toFixed(3)}`
      : 'static';
    const { key, wantsFur } = getMaterialBucketKey(
      m, m.material, isTree, isSkinned, m.castShadow, sharedFiberMottle, sharedFiberNormal
    );
    const bKey = `${skelKey}|${key}`;
    let b = buckets.get(bKey);
    if (!b) {
      b = { meshes: [m], sampleMat: m.material, isSkinned, castShadow: m.castShadow, wantsFur };
      buckets.set(bKey, b);
    } else {
      b.meshes.push(m);
    }
  }

  const parentInv = new THREE.Matrix4().copy(targetParent.matrixWorld).invert();
  let bucketIdx = 0;

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    // Check if the bucket's textures use shared craft textures (so we bake per-primitive UV repeats & share ONE GPU texture!)
    const sample = bucket.sampleMat;
    const bakeCraftUvs =
      (sample.map && SHARED_CRAFT_TEX_NAMES.has(sample.map.name)) ||
      (sample.normalMap && SHARED_CRAFT_TEX_NAMES.has(sample.normalMap.name));

    const entries: MergeGeoEntry[] = bucket.meshes.map((m) => {
      let relMatrix: THREE.Matrix4 | null = null;
      if (!bucket.isSkinned) {
        const mat4 = new THREE.Matrix4().multiplyMatrices(parentInv, m.matrixWorld);
        if (!mat4.equals(IDENTITY_MATRIX)) relMatrix = mat4;
      }
      const mat = m.material as THREE.MeshStandardMaterial;
      let uvTransform: THREE.Matrix3 | null = null;
      if (bakeCraftUvs) {
        const refTex = mat.map ?? mat.normalMap;
        if (refTex && !hasIdentityUvTransform(refTex)) {
          refTex.updateMatrix();
          uvTransform = refTex.matrix.clone();
        }
      }
      return { mesh: m, relMatrix, color: mat.color, uvTransform, isSkinned: bucket.isSkinned };
    });

    const mergedGeo = bakeAndMergeGeometries(entries);
    if (!mergedGeo) continue;

    const mergedMat = bucket.sampleMat.clone();
    // Preserve custom velvet merino-wool Fresnel fuzz shader hook (Material.clone() does not copy callbacks!)
    mergedMat.onBeforeCompile = bucket.sampleMat.onBeforeCompile;
    mergedMat.customProgramCacheKey = bucket.sampleMat.customProgramCacheKey;
    mergedMat.color.set('#ffffff');
    mergedMat.vertexColors = true;
    if (bakeCraftUvs) {
      if (mergedMat.map) mergedMat.map = getCanonicalCraftTexture(mergedMat.map, sharedFiberMottle, sharedFiberNormal);
      if (mergedMat.normalMap) mergedMat.normalMap = getCanonicalCraftTexture(mergedMat.normalMap, sharedFiberMottle, sharedFiberNormal);
      if (mergedMat.roughnessMap) mergedMat.roughnessMap = getCanonicalCraftTexture(mergedMat.roughnessMap, sharedFiberMottle, sharedFiberNormal);
      if (mergedMat.metalnessMap) mergedMat.metalnessMap = getCanonicalCraftTexture(mergedMat.metalnessMap, sharedFiberMottle, sharedFiberNormal);
    }
    if (mergedMat instanceof THREE.MeshPhysicalMaterial && mergedMat.sheen > 0) {
      // Keep sheen balanced on vertex-colored merged batches so dark wool/timber never washes pale
      mergedMat.sheen = Math.min(mergedMat.sheen, 0.24);
      mergedMat.sheenColor.set('#cfc2ac');
    }

    let mergedMesh: THREE.Mesh;
    if (bucket.isSkinned) {
      const firstSkinned = bucket.meshes[0] as THREE.SkinnedMesh;
      const sm = new THREE.SkinnedMesh(mergedGeo, mergedMat);
      sm.position.copy(firstSkinned.position);
      sm.quaternion.copy(firstSkinned.quaternion);
      sm.scale.copy(firstSkinned.scale);
      sm.bind(firstSkinned.skeleton, firstSkinned.bindMatrix);
      if (!mergedGeo.boundingSphere || mergedGeo.boundingSphere.radius < 1.85) {
        mergedGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.55, 0), 1.85);
      }
      mergedMesh = sm;
    } else {
      mergedMesh = new THREE.Mesh(mergedGeo, mergedMat);
    }

    mergedMesh.name = isFruitGroup
      ? `Fruit_Merged_${bucketIdx}`
      : bucket.wantsFur
        ? `Felt_Fur_Merged_${bucketIdx}`
        : `Felt_Solid_Merged_${bucketIdx}`;
    mergedMesh.userData.__skipFur = isFruitGroup || !bucket.wantsFur;
    mergedMesh.castShadow = isFruitGroup ? false : bucket.castShadow;
    mergedMesh.receiveShadow = true;
    mergedMesh.frustumCulled = true;
    bucketIdx++;

    for (const old of bucket.meshes) {
      old.parent?.remove(old);
    }
    targetParent.add(mergedMesh);
  }
}

/**
 * Deduplicates any remaining identity-transform shared craft textures (`knit_normal`, `knit_roughness`,
 * `felt_roughness`, `Balsa`, etc.) on unmerged materials so ALL 65+ GLBs share just ~7 GPU craft textures!
 */
function deduplicateRemainingCraftTextures(
  template: THREE.Object3D,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null
): void {
  template.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || m.userData.__isFurShell) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.map && SHARED_CRAFT_TEX_NAMES.has(mat.map.name) && hasIdentityUvTransform(mat.map)) {
        mat.map = getCanonicalCraftTexture(mat.map, sharedFiberMottle, sharedFiberNormal);
      }
      if (mat.normalMap && SHARED_CRAFT_TEX_NAMES.has(mat.normalMap.name) && hasIdentityUvTransform(mat.normalMap)) {
        mat.normalMap = getCanonicalCraftTexture(mat.normalMap, sharedFiberMottle, sharedFiberNormal);
      }
      if (mat.roughnessMap && SHARED_CRAFT_TEX_NAMES.has(mat.roughnessMap.name) && hasIdentityUvTransform(mat.roughnessMap)) {
        mat.roughnessMap = getCanonicalCraftTexture(mat.roughnessMap, sharedFiberMottle, sharedFiberNormal);
      }
      if (mat.metalnessMap && SHARED_CRAFT_TEX_NAMES.has(mat.metalnessMap.name) && hasIdentityUvTransform(mat.metalnessMap)) {
        mat.metalnessMap = getCanonicalCraftTexture(mat.metalnessMap, sharedFiberMottle, sharedFiberNormal);
      }
    }
  });
}

/**
 * Collapses GLTFLoader's 10–24 sibling multi-primitive Mesh/SkinnedMesh children into just 2–4
 * vertex-colored draw calls sharing canonical craft textures (preserving patterned sweaters,
 * glossy eyes, dynamic glow nodes, and animated sub-nodes like wings/fins/propellers 100% untouched!).
 * Runs ONCE per cached GLB template!
 */
export function mergeCompatibleGlbPrimitives(
  template: THREE.Group,
  modelPath: string,
  sharedFiberMottle: THREE.Texture | null,
  sharedFiberNormal: THREE.Texture | null,
  hasAnimations = false
): void {
  // Keep star_shard untouched so WorldRenderer's star emissive pulse mutates cleanly
  if (modelPath.includes('star_shard')) {
    deduplicateRemainingCraftTextures(template, sharedFiberMottle, sharedFiberNormal);
    return;
  }

  const isTree = modelPath.includes('oak_tree') || modelPath.includes('pine_tree');
  template.updateMatrixWorld(true);

  let hasSkinned = false;
  template.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
  });

  // 1. Merge internally inside preserved multi-primitive groups (`FruitGroup`, `wing_left`, `wing_right`, `fin_left`, `fin_right`, `tail_fin`)
  //    so their named pivot node stays 100% intact for animations while collapsing 3-6 primitives -> 1 draw call!
  const preservedContainers: THREE.Object3D[] = [];
  template.traverse((obj) => {
    if (obj !== template && /^(FruitGroup|wing_left|wing_right|fin_left|fin_right|tail_fin|Propeller|ChestLid)$/i.test(obj.name || '')) {
      preservedContainers.push(obj);
    }
  });
  for (const container of preservedContainers) {
    const isFruit = container.name === 'FruitGroup';
    const subMeshes: THREE.Mesh[] = [];
    container.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh && !m.userData.__isFurShell && !(m as THREE.SkinnedMesh).isSkinnedMesh) {
        subMeshes.push(m);
      }
    });
    mergeCandidatesIntoTarget(container, subMeshes, isTree, isFruit, sharedFiberMottle, sharedFiberNormal);
    if (isFruit) {
      for (let i = container.children.length - 1; i >= 0; i--) {
        const c = container.children[i];
        if (!(c as THREE.Mesh).isMesh && c.children.length === 0) container.remove(c);
      }
    }
  }

  // 2. For purely static (non-skinned, non-animated) models (buildings, trees, critters, bridges, rocks, furniture):
  //    collapse the ENTIRE static mesh hierarchy (skipping preserved animated/interactive subtrees) into 1-3 draw calls!
  if (!hasSkinned && !hasAnimations) {
    const staticMeshes: THREE.Mesh[] = [];
    const visitStatic = (obj: THREE.Object3D) => {
      if (obj !== template && PRESERVE_NODE_RE.test(obj.name || '')) return;
      const m = obj as THREE.Mesh;
      if (m.isMesh && !m.userData.__isFurShell) {
        if (m.children.length === 0) {
          staticMeshes.push(m);
        }
      }
      for (const child of obj.children) visitStatic(child);
    };
    visitStatic(template);
    mergeCandidatesIntoTarget(template, staticMeshes, isTree, false, sharedFiberMottle, sharedFiberNormal);
    deduplicateRemainingCraftTextures(template, sharedFiberMottle, sharedFiberNormal);
    return;
  }

  // 3. For rigged/animated models (dogs, swimming otters):
  //    merge direct sibling primitives under each parent that share identical skeleton & transform!
  const parents: THREE.Object3D[] = [];
  template.traverse((obj) => {
    if (obj.name !== 'FruitGroup' && obj.children.length >= 2) {
      parents.push(obj);
    }
  });
  for (const parent of parents) {
    const candidates: THREE.Mesh[] = [];
    for (const child of parent.children) {
      const m = child as THREE.Mesh;
      if (!m.isMesh || m.userData.__isFurShell) continue;
      if (PRESERVE_NODE_RE.test(m.name || '')) continue;
      if (m.children.length > 0) continue;
      candidates.push(m);
    }
    mergeCandidatesIntoTarget(parent, candidates, isTree, false, sharedFiberMottle, sharedFiberNormal);
  }
  deduplicateRemainingCraftTextures(template, sharedFiberMottle, sharedFiberNormal);
}

/**
 * Ensures ALL SkinnedMeshes inside a cloned character (body, sweater, eyes, and all 4 wool fur shells)
 * that bind to the exact same bone list share ONE single `THREE.Skeleton` — slashing GPU `boneTexture`
 * allocations and per-frame bone matrix uploads by 5x–7x per character!
 */
export function deduplicateClonedSkeletons(root: THREE.Object3D): void {
  const byBoneSig = new Map<string, THREE.Skeleton>();
  const redundant = new Set<THREE.Skeleton>();

  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.skeleton) return;
    const bones = sm.skeleton.bones;
    let sig = `${bones.length}|`;
    for (let i = 0; i < bones.length; i++) sig += `${bones[i].uuid},`;

    const primary = byBoneSig.get(sig);
    if (!primary) {
      byBoneSig.set(sig, sm.skeleton);
    } else if (sm.skeleton !== primary && sm.skeleton.boneInverses.length === primary.boneInverses.length) {
      redundant.add(sm.skeleton);
      sm.bind(primary, sm.bindMatrix);
    }
  });

  for (const sk of redundant) sk.dispose();
}

/**
 * Disposes per-instance GPU resources (especially SkinnedMesh `boneTexture`s and per-instance cloned
 * glow materials!) when removing villagers, critters, thumbnails, or island props — preventing 100% of VRAM leaks!
 */
export function disposeDynamicEntity(root: THREE.Object3D): void {
  const skeletons = new Set<THREE.Skeleton>();
  const mats = new Set<THREE.Material>();
  const geos = new Set<THREE.BufferGeometry>();

  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      skeletons.add(sm.skeleton);
    }
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      if (m.geometry && m.geometry.userData?.__isClonedInstanceGeo) {
        geos.add(m.geometry);
      }
      const list = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of list) {
        if (mat && (mat.userData?.__isClonedInstanceMat || m.userData?.__disposeMat)) {
          mats.add(mat);
        }
      }
    }
  });

  for (const sk of skeletons) sk.dispose();
  for (const mat of mats) mat.dispose();
  for (const geo of geos) geo.dispose();
}
