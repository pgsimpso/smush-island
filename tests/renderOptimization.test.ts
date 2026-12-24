import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetManager, resolveAssetPath } from '../src/render/AssetManager';
import { isFurCandidateMaterial } from '../src/render/feltFur';
import { InstancedPropGroup, type PropCullContext } from '../src/render/InstancedPropBatcher';
import {
  deduplicateClonedSkeletons,
  disposeDynamicEntity,
  mergeCompatibleGlbPrimitives
} from '../src/render/meshOptimizer';
import { WoolBurstSystem } from '../src/render/woolBursts';

describe('3D GPU Rendering Optimizations (Lossless Instancing, Primitive Merging, Frustum Compaction & VRAM Disposal)', () => {
  it('batches multi-material trees with FruitGroup into compacted InstancedMeshes with zero redundant uploads when stationary', () => {
    const template = new THREE.Group();
    template.position.set(0, 0.25, 0); // Grounding offset preserved!

    const trunkGeo = new THREE.BoxGeometry(0.4, 1.2, 0.4);
    const trunkMat = new THREE.MeshStandardMaterial({ name: 'Wood_Trunk', color: '#7a4f2d' });
    const canopyMat = new THREE.MeshStandardMaterial({ name: 'Felt_Foliage', color: '#5ca65c' });
    const multiGeo = trunkGeo.clone();
    multiGeo.clearGroups();
    multiGeo.addGroup(0, 18, 0);
    multiGeo.addGroup(18, 18, 1);
    const body = new THREE.Mesh(multiGeo, [trunkMat, canopyMat]);
    body.castShadow = true;
    template.add(body);

    const furShell = new THREE.Mesh(trunkGeo.clone(), new THREE.MeshLambertMaterial({ color: '#6cb86c', transparent: true }));
    furShell.userData.__isFurShell = true;
    furShell.castShadow = false;
    furShell.renderOrder = 1;
    template.add(furShell);

    const fruitGroup = new THREE.Group();
    fruitGroup.name = 'FruitGroup';
    const fruitGeo = new THREE.SphereGeometry(0.12, 6, 5);
    const fruitMat = new THREE.MeshStandardMaterial({ name: 'Felt_Biscuit', color: '#e07a52' });
    const f1 = new THREE.Mesh(fruitGeo, fruitMat);
    f1.position.set(-0.3, 1.2, 0.2);
    const f2 = new THREE.Mesh(fruitGeo, fruitMat);
    f2.position.set(0.3, 1.2, -0.2);
    fruitGroup.add(f1, f2);
    template.add(fruitGroup);

    const batch = new InstancedPropGroup('test_trees');
    const items = Array.from({ length: 24 }, (_, i) => ({
      x: i * 4 + 0.5,
      y: 0,
      z: 5.5,
      rotZ: 0,
      fruitVisible: i % 2 === 0
    }));
    batch.rebuildFromTemplate(template, items);

    // 24 multi-mesh trees (with fur + 48 fruits!) collapse into 4 InstancedMeshes (trunk, canopy, fur shell, merged fruit)
    const instMeshes: THREE.InstancedMesh[] = [];
    batch.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) instMeshes.push(o as THREE.InstancedMesh);
    });
    expect(instMeshes.length).toBe(4);

    // Verify grounding offset (+0.25 Y) was preserved on the first tree instance matrix
    const m0 = new THREE.Matrix4();
    instMeshes[0].getMatrixAt(0, m0);
    const pos0 = new THREE.Vector3().setFromMatrixPosition(m0);
    expect(pos0.x).toBeCloseTo(0.5, 4);
    expect(pos0.y).toBeCloseTo(0.25, 4);

    // Compacted fruit layer draws ONLY the 12 fruit-bearing trees x 2 fruits = 24 active instances (zero degenerate draws!)
    const fruitInst = instMeshes.find((im) => im.count === 24 && !im.castShadow && im.renderOrder === 0)!;
    expect(fruitInst).toBeDefined();

    // Stationary sync performs ZERO matrix uploads (version stays unchanged!)
    const prevVer = instMeshes[0].instanceMatrix.version;
    batch.syncAll(items);
    expect(instMeshes[0].instanceMatrix.version).toBe(prevVer);

    // Shaking tree 0 bumps matrix version
    items[0].rotZ = 0.12;
    batch.syncAll(items);
    expect(instMeshes[0].instanceMatrix.version).toBeGreaterThan(prevVer);

    // Frustum compaction keeps only in-view / in-shadow trees and strictly culls far off-screen trees & fur shells!
    const cam = new THREE.PerspectiveCamera(42, 1.5, 0.1, 120);
    cam.position.set(2, 9, 16);
    cam.lookAt(2, 0.5, 5.5);
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    );
    const cull: PropCullContext = {
      frustum,
      focusX: 2,
      focusZ: 5.5,
      shadowHalf: 12,
      propRadius: 3.0,
      furMaxDist: 24,
      cameraKey: 'cam_0'
    };
    batch.syncAll(items, false, cull);

    const baseLayer = instMeshes.find((im) => im.castShadow)!;
    const furLayer = instMeshes.find((im) => im.renderOrder === 1)!;
    expect(baseLayer.count).toBeGreaterThan(0);
    expect(baseLayer.count).toBeLessThan(10); // Far trees at x=20..96m culled!
    expect(furLayer.count).toBeGreaterThan(0);
    expect(furLayer.count).toBeLessThanOrEqual(baseLayer.count);

    batch.dispose();
  });

  it('merges compatible static GLB primitives into vertex-colored meshes while preserving patterned sweaters, glow mats, Propeller, and FruitGroup', () => {
    const template = new THREE.Group();
    const sharedMottle = new THREE.Texture();
    const customSweaterTex = new THREE.Texture();
    const fuzzHook = () => {};

    const mkFelt = (name: string, color: string) => {
      const m = new THREE.MeshPhysicalMaterial({ name, color, map: sharedMottle, roughness: 0.92, metalness: 0, sheen: 0.44 });
      m.onBeforeCompile = fuzzHook;
      m.customProgramCacheKey = () => 'velvet_test';
      return m;
    };

    // 4 separate felt body primitives -> should collapse into ONE single vertex-colored mesh!
    const parts = [
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mkFelt('Felt_Wall_A', '#f2e0c4')),
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mkFelt('Felt_Roof_B', '#d96b52')),
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mkFelt('Felt_Trim_C', '#5c9158')),
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mkFelt('Felt_Porch_D', '#b88557'))
    ];
    parts[1].position.set(0, 1, 0);
    parts.forEach((p, idx) => { p.name = `Part_${idx}`; template.add(p); });

    // Patterned sweater (custom texture) -> MUST stay untouched!
    const sweater = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.4, 0.4),
      new THREE.MeshPhysicalMaterial({ name: 'Knit_Sweater_FairIsle', color: '#ffffff', map: customSweaterTex, roughness: 0.9 })
    );
    sweater.name = 'SweaterMesh';
    template.add(sweater);

    // Dynamic glow node -> MUST stay untouched!
    const glowWin = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.4),
      new THREE.MeshStandardMaterial({ name: 'night_window', color: '#ffe599', emissive: '#ffcf66', emissiveIntensity: 0.5 })
    );
    glowWin.name = 'night_window';
    template.add(glowWin);

    // Preserved animated node -> MUST stay untouched!
    const propeller = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), mkFelt('Felt_Prop', '#888888'));
    propeller.name = 'Propeller';
    template.add(propeller);

    // FruitGroup with 3 biscuits -> should merge internally inside FruitGroup while keeping FruitGroup node!
    const fg = new THREE.Group();
    fg.name = 'FruitGroup';
    for (let i = 0; i < 3; i++) {
      const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), mkFelt(`Felt_Berry_${i}`, '#e56b6f'));
      fruit.position.set(i * 0.2, 1.5, 0);
      fg.add(fruit);
    }
    template.add(fg);

    mergeCompatibleGlbPrimitives(template, '/assets/models/props/oak_tree.glb', sharedMottle, null, false);

    // 4 body meshes collapsed into 1 merged vertex-colored mesh with fuzz callback preserved!
    const mergedBody = template.children.find((c) => c.name.startsWith('Felt_Fur_Merged_')) as THREE.Mesh;
    expect(mergedBody).toBeDefined();
    expect((mergedBody.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
    expect((mergedBody.material as THREE.MeshStandardMaterial).onBeforeCompile).toBe(fuzzHook);
    expect(mergedBody.geometry.attributes.color).toBeDefined();

    // Sweaters, night_window, Propeller, and FruitGroup all preserved!
    expect(template.getObjectByName('SweaterMesh')).toBe(sweater);
    expect(template.getObjectByName('night_window')).toBe(glowWin);
    expect(template.getObjectByName('Propeller')).toBe(propeller);
    const outFg = template.getObjectByName('FruitGroup')!;
    expect(outFg).toBeDefined();
    expect(outFg.children.length).toBe(1); // 3 berries merged into 1 mesh inside FruitGroup!
  });

  it('merges Blender-exported GLB Felt primitives sharing named craft textures (felt_mottle/felt_normal/felt_roughness), bakes UV repeat, and keeps fairisle_pip untouched', () => {
    const template = new THREE.Group();
    const charGroup = new THREE.Group();
    charGroup.name = 'CharacterMesh';
    template.add(charGroup);

    const makeCraftTex = (name: string, rx: number, ry: number) => {
      const t = new THREE.Texture();
      t.name = name;
      t.repeat.set(rx, ry);
      return t;
    };

    const bone = new THREE.Bone();
    template.add(bone);
    const skel = new THREE.Skeleton([bone]);
    const mkSkinnedPart = (matName: string, color: string, mapName: string, rep: number) => {
      const geo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
      const n = geo.attributes.position.count;
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(1), 4));
      const roughTex = makeCraftTex(mapName === 'fairisle_pip' ? 'knit_roughness' : 'felt_roughness', 1, 1);
      const mat = new THREE.MeshPhysicalMaterial({
        name: matName,
        color,
        map: makeCraftTex(mapName, rep, rep),
        normalMap: makeCraftTex(mapName === 'fairisle_pip' ? 'knit_normal' : 'felt_normal', mapName === 'fairisle_pip' ? 1 : rep, mapName === 'fairisle_pip' ? 1 : rep),
        roughnessMap: roughTex,
        // Simulate real GLTFLoader assigning metallicRoughnessTexture to BOTH roughnessMap AND metalnessMap!
        metalnessMap: roughTex,
        roughness: 1,
        metalness: 0
      });
      const sm = new THREE.SkinnedMesh(geo, mat);
      sm.name = matName;
      sm.bind(skel);
      return sm;
    };

    const p1 = mkSkinnedPart('Felt_Fur_Primary', '#d6a46c', 'felt_mottle', 5);
    const p2 = mkSkinnedPart('Felt_Fur_Belly', '#f2dcb8', 'felt_mottle', 5);
    const p3 = mkSkinnedPart('Felt_Fur_Mask', '#2a1d19', 'felt_mottle', 5);
    const sweater = mkSkinnedPart('Knit_Sweater_FairIsle', '#ffffff', 'fairisle_pip', 1);
    charGroup.add(p1, p2, p3, sweater);

    mergeCompatibleGlbPrimitives(template, '/assets/models/villagers/player_pug.glb', null, null, true);

    // 3 Felt_Fur_* SkinnedMeshes collapsed into ONE vertex-colored SkinnedMesh + untouched FairIsle sweater = 2 meshes!
    expect(charGroup.children.length).toBe(2);
    expect(charGroup.getObjectByName('Knit_Sweater_FairIsle')).toBe(sweater);

    const mergedFur = charGroup.children.find((c) => c.name.startsWith('Felt_Fur_Merged_')) as THREE.SkinnedMesh;
    expect(mergedFur).toBeDefined();
    const mMat = mergedFur.material as THREE.MeshPhysicalMaterial;
    expect(mMat.vertexColors).toBe(true);
    // Canonical shared felt_mottle texture has repeat=(1,1) while the 5x5 repeat was baked into vertex UVs!
    expect(mMat.map?.repeat.x).toBe(1);
    const uvAttr = mergedFur.geometry.attributes.uv as THREE.BufferAttribute;
    let maxU = 0;
    for (let i = 0; i < uvAttr.count; i++) maxU = Math.max(maxU, uvAttr.getX(i));
    expect(maxU).toBeCloseTo(5, 3);
  });

  it('deduplicates cloned SkinnedMesh skeletons into 1 shared Skeleton and disposes GPU resources cleanly', () => {
    const root = new THREE.Group();
    const bone0 = new THREE.Bone();
    const bone1 = new THREE.Bone();
    bone0.add(bone1);
    root.add(bone0);

    const makeSkinned = (name: string, isFur: boolean) => {
      const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
      const count = geo.attributes.position.count;
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(0.25), 4));
      const mat = new THREE.MeshStandardMaterial({ color: '#e6c396' });
      const sm = new THREE.SkinnedMesh(geo, mat);
      sm.name = name;
      sm.userData.__isFurShell = isFur;
      sm.bind(new THREE.Skeleton([bone0, bone1]));
      root.add(sm);
      return sm;
    };

    const body = makeSkinned('Body', false);
    const fur1 = makeSkinned('Body_WoolFurShell_1', true);
    const fur2 = makeSkinned('Body_WoolFurShell_2', true);
    const fur3 = makeSkinned('Body_WoolFurShell_3', true);

    const clonedDynMat = new THREE.MeshStandardMaterial({ color: '#ffdd66' });
    clonedDynMat.userData.__isClonedInstanceMat = true;
    const dynDisposeSpy = vi.spyOn(clonedDynMat, 'dispose');
    const sharedDisposeSpy = vi.spyOn(body.material as THREE.Material, 'dispose');
    root.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), clonedDynMat));

    deduplicateClonedSkeletons(root);

    // All 4 SkinnedMeshes now share the EXACT SAME single Skeleton!
    expect(fur1.skeleton).toBe(body.skeleton);
    expect(fur2.skeleton).toBe(body.skeleton);
    expect(fur3.skeleton).toBe(body.skeleton);

    const skelDisposeSpy = vi.spyOn(body.skeleton, 'dispose');
    disposeDynamicEntity(root);

    expect(skelDisposeSpy).toHaveBeenCalledTimes(1);
    expect(dynDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sharedDisposeSpy).not.toHaveBeenCalled();
  });

  it('strictly filters out non-fur materials (eyes, sweaters, wood trunks, fruit) from Shell Fur candidates', () => {
    const furMat = new THREE.MeshStandardMaterial({ name: 'Felt_Fur_Primary', color: '#e6c396', roughness: 0.92, metalness: 0 });
    const sweaterMat = new THREE.MeshStandardMaterial({ name: 'Knit_Sweater_FairIsle', color: '#2b593c', roughness: 0.9, metalness: 0 });
    const eyeMat = new THREE.MeshStandardMaterial({ name: 'Glass_Eye', color: '#111111', roughness: 0.05, metalness: 0.05 });
    const trunkMat = new THREE.MeshStandardMaterial({ name: 'Wood_Trunk', color: '#7a4f2d', roughness: 0.9, metalness: 0 });
    const canopyMat = new THREE.MeshStandardMaterial({ name: 'Felt_Foliage', color: '#5ca65c', roughness: 0.92, metalness: 0 });

    expect(isFurCandidateMaterial(furMat, false)).toBe(true);
    expect(isFurCandidateMaterial(sweaterMat, false)).toBe(false);
    expect(isFurCandidateMaterial(eyeMat, false)).toBe(false);
    expect(isFurCandidateMaterial(trunkMat, true)).toBe(false);
    expect(isFurCandidateMaterial(canopyMat, true)).toBe(true);
  });

  it('renders WoolBurstSystem in a single InstancedMesh with 0 active draws when idle', () => {
    const bursts = new WoolBurstSystem(56);
    const insts: THREE.InstancedMesh[] = [];
    bursts.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) insts.push(o as THREE.InstancedMesh);
    });
    expect(insts).toHaveLength(1);
    expect(insts[0].count).toBe(0);

    bursts.spawn('confetti', 10, 1, 10);
    bursts.update(0.05);
    expect(insts[0].count).toBe(18);
    expect(insts[0].visible).toBe(true);

    // After lifetime expires, drops cleanly back to 0 draw calls
    for (let i = 0; i < 40; i++) bursts.update(0.05);
    expect(insts[0].count).toBe(0);
    expect(insts[0].visible).toBe(false);
  });

  it('never flashes provisional procedural placeholder meshes when a manifest GLB exists, and hydrates synchronously after preloadModels()', async () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 512, height: 512, getContext: () => null })
    };
    try {
      const am = new AssetManager();
      const internal = am as unknown as {
        available: Set<string>;
        loader: { loadAsync: (path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> };
      };
      const path = '/assets/models/props/test_prop.glb';
      const path2 = '/assets/models/props/preloaded_prop.glb';
      internal.available.add(path);
      internal.available.add(path2);

      let resolveLoad!: (val: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => void;
      const pendingPromise = new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((res) => {
        resolveLoad = res;
      });
      const mkGlb = () => {
        const s = new THREE.Group();
        s.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: '#ffffff' })));
        return { scene: s, animations: [] };
      };
      internal.loader = {
        loadAsync: vi.fn((p: string) => (p === resolveAssetPath(path) ? pendingPromise : Promise.resolve(mkGlb())))
      };

      const buildFallback = vi.fn(() => {
        const g = new THREE.Group();
        g.name = 'PlaceholderMesh';
        return g;
      });

      // 1. While GLB is still downloading, loadOrFallback MUST NOT mount placeholder art!
      const handle = am.loadOrFallback(path, buildFallback);
      expect(buildFallback).not.toHaveBeenCalled();
      expect(handle.root.children.length).toBe(0);
      expect(handle.root.userData.assetSource).toBe('loading');

      // Resolve real GLB
      resolveLoad(mkGlb());
      await pendingPromise;
      await Promise.resolve();

      expect(buildFallback).not.toHaveBeenCalled();
      expect(handle.source).toBe('glb');
      expect(handle.root.children.length).toBe(1);
      expect(am.isCached(path)).toBe(true);

      // 2. preloadModels() warms cache so first loadOrFallback hydrates synchronously with 0 placeholder frames!
      await am.preloadModels([path2]);
      expect(am.isCached(path2)).toBe(true);
      const syncHandle = am.loadOrFallback(path2, buildFallback);
      expect(buildFallback).not.toHaveBeenCalled();
      expect(syncHandle.source).toBe('glb');
      expect(syncHandle.root.children.length).toBe(1);

      // 3. Genuine non-manifest model still falls back gracefully
      const fallbackSpy = vi.fn(() => new THREE.Group());
      const missingHandle = am.loadOrFallback('/assets/models/props/nonexistent.glb', fallbackSpy);
      expect(fallbackSpy).toHaveBeenCalledTimes(1);
      expect(missingHandle.source).toBe('procedural');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });
});
