import * as THREE from 'three';
import { getBreedConfig } from '../data/breeds';
import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import type { BreedId } from '../data/types';
import type { AssetManager, LoadedAssetHandle } from './AssetManager';
import { buildProceduralCritter, buildProceduralDog, buildProceduralFurniture } from './builders';
import { disposeDynamicEntity } from './meshOptimizer';

// Precomputed 256-entry linear -> sRGB LUT with gentle warm pastel studio lift so offscreen thumbnails
// match the bright, cozy, sunlit ACESFilmic feel of the main canvas (never muddy linear output!).
const LINEAR_TO_SRGB_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const lin = i / 255;
  // Gentle soft highlight roll-off + sRGB transfer
  const lifted = Math.min(1, (lin * 1.18) / (1 + lin * 0.24));
  const srgb = lifted <= 0.0031308 ? lifted * 12.92 : 1.055 * Math.pow(lifted, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB_LUT[i] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

interface ThumbRequest {
  key: string;
  target: THREE.Object3D;
  yaw: number;
  pitch: number;
  isGlb: boolean;
  isTempProcedural?: boolean;
}

/**
 * Renders crisp, warm studio-lit 160x160 3D figurine PNG portraits on the EXISTING WebGLRenderer
 * using ONE shared offscreen WebGLRenderTarget (zero extra WebGL contexts, zero dynamic PointLights).
 * Supports instant procedural 3D thumbnails that seamlessly upgrade to real fuzzy `.glb` models once loaded!
 */
export class ThumbnailRenderer {
  private readonly size = 160;
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly studioScene = new THREE.Scene();
  private readonly holder = new THREE.Group();
  private readonly camera = new THREE.PerspectiveCamera(31, 1, 0.05, 45);
  private readonly pixelBuf: Uint8Array;
  private readonly canvas2d: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly imgData: ImageData | null;

  private readonly cache = new Map<string, string>();
  private readonly glbUpgraded = new Set<string>();
  private readonly inflight = new Set<string>();
  private readonly queue: ThumbRequest[] = [];
  private listeners: Array<(key: string, dataUrl: string) => void> = [];
  private readonly prevClearColor = new THREE.Color();
  private readonly tmpBox = new THREE.Box3();
  private readonly tmpSize = new THREE.Vector3();
  private readonly tmpCenter = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly assetManager: AssetManager) {
    this.rt = new THREE.WebGLRenderTarget(this.size, this.size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false
    });
    this.pixelBuf = new Uint8Array(this.size * this.size * 4);
    this.canvas2d = document.createElement('canvas');
    this.canvas2d.width = this.canvas2d.height = this.size;
    this.ctx2d = this.canvas2d.getContext('2d');
    this.imgData = this.ctx2d ? this.ctx2d.createImageData(this.size, this.size) : null;

    // Warm tabletop craft-studio lighting (Directional + Hemisphere only — ZERO PointLights!)
    const hemi = new THREE.HemisphereLight('#fffdf6', '#edd4b6', 1.48);
    const keyLight = new THREE.DirectionalLight('#fff6e0', 1.65);
    keyLight.position.set(3.4, 5.4, 4.8);
    const rimLight = new THREE.DirectionalLight('#ffd7ad', 1.05);
    rimLight.position.set(-3.6, 3.2, -3.4);
    const fillLight = new THREE.DirectionalLight('#e8f6ff', 0.42);
    fillLight.position.set(-2.5, 1.5, 3.0);

    this.studioScene.add(hemi, keyLight, rimLight, fillLight, this.holder);
  }

  public onReady(cb: (key: string, dataUrl: string) => void): void {
    this.listeners.push(cb);
  }

  public getCached(key: string): string | null {
    return this.cache.get(key) ?? null;
  }

  public requestItemThumbnail(itemId: string): string | null {
    const key = `item:${itemId}`;
    const existing = this.cache.get(key);
    if (existing && this.glbUpgraded.has(key)) return existing;
    if (!this.inflight.has(key)) {
      this.inflight.add(key);
      this.enqueueItem(key, itemId);
    }
    return existing ?? null;
  }

  public requestBreedThumbnail(breedId: BreedId, coatId: string): string | null {
    const key = `breed:${breedId}:${coatId}`;
    const existing = this.cache.get(key);
    if (existing && this.glbUpgraded.has(key)) return existing;
    if (!this.inflight.has(key)) {
      this.inflight.add(key);
      const cfg = getBreedConfig(breedId);
      const coat = cfg.coats.find((c) => c.id === coatId) ?? cfg.coats[0];
      const modelPath = cfg.modelPath;
      let glbQueued = false;
      const handle = this.assetManager.loadOrFallback(
        modelPath,
        () => buildProceduralDog(breedId, coat.id).root,
        (loaded) => {
          glbQueued = true;
          this.pushHandleToQueue(key, loaded, 0.36, 0.24, true);
        },
        coat
      );
      if (!glbQueued && (handle.source === 'glb' || !this.assetManager.isAvailable(modelPath))) {
        this.pushHandleToQueue(key, handle, 0.36, 0.24, handle.source === 'glb');
      }
    }
    return existing ?? null;
  }

  private enqueueItem(key: string, itemId: string): void {
    const furn = FURNITURE_BY_ID[itemId];
    if (furn) {
      let glbQueued = false;
      const handle = this.assetManager.loadOrFallback(
        furn.modelPath,
        () => buildProceduralFurniture(itemId),
        (loaded) => { glbQueued = true; this.pushHandleToQueue(key, loaded, 0.56, 0.36, true); }
      );
      if (!glbQueued && (handle.source === 'glb' || !this.assetManager.isAvailable(furn.modelPath))) {
        this.pushHandleToQueue(key, handle, 0.56, 0.36, handle.source === 'glb');
      }
      return;
    }

    const crit = CRITTERS_BY_ID[itemId];
    if (crit) {
      const yaw = crit.category === 'fossil' ? 0.42 : 0.62;
      const pitch = crit.category === 'fossil' ? 0.34 : 0.28;
      const fallback = () =>
        crit.category === 'fossil' ? this.buildFeltFossilOrGatherMesh(itemId) : buildProceduralCritter(itemId);
      let glbQueued = false;
      const handle = this.assetManager.loadOrFallback(
        crit.modelPath,
        fallback,
        (loaded) => { glbQueued = true; this.pushHandleToQueue(key, loaded, yaw, pitch, true); }
      );
      if (!glbQueued && (handle.source === 'glb' || !this.assetManager.isAvailable(crit.modelPath))) {
        this.pushHandleToQueue(key, handle, yaw, pitch, handle.source === 'glb');
      }
      return;
    }

    // Gathering items (berries, pears, wood, pebble, clay, iron nugget) -> adorable 3D felt crafts!
    const sc = this.buildFeltFossilOrGatherMesh(itemId);
    this.queue.push({ key, target: sc, yaw: 0.48, pitch: 0.34, isGlb: true, isTempProcedural: true });
  }

  private pushHandleToQueue(
    key: string,
    handle: LoadedAssetHandle,
    yaw: number,
    pitch: number,
    isGlb: boolean
  ): void {
    // Advance mixer slightly into idle pose so skinned dogs/critters stand naturally in portraits!
    if (handle.mixer) {
      const clip = handle.actions.idle ?? handle.extraActions.swim ?? Object.values(handle.extraActions)[0];
      if (clip) {
        clip.reset().play();
        handle.mixer.setTime(0.25);
        handle.root.updateMatrixWorld(true);
      }
    }
    this.queue.push({ key, target: handle.root, yaw, pitch, isGlb });
  }

  /**
   * Process up to `maxPerFrame` queued thumbnails cleanly after the main frame finishes so
   * opening a big menu (Smush Mart / Critterpedia / Pocket Bag) never causes frame hitches!
   */
  public flushQueue(maxPerFrame = 4): void {
    if (this.queue.length === 0 || !this.ctx2d || !this.imgData) return;

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.getClearColor(this.prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevShadow = this.renderer.shadowMap.enabled;
    const prevAutoClear = this.renderer.autoClear;
    const prevAutoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;

    this.renderer.shadowMap.enabled = false;
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(0x000000, 0);

    const done = Math.min(maxPerFrame, this.queue.length);
    const completed: Array<{ key: string; url: string }> = [];

    for (let i = 0; i < done; i++) {
      const req = this.queue.shift()!;
      const url = this.renderTargetObject(req.target, req.yaw, req.pitch);
      // Free temporary thumbnail SkinnedMesh boneTextures & one-off procedural meshes immediately after baking PNG!
      disposeDynamicEntity(req.target);
      if (req.isTempProcedural) {
        const geos = new Set<THREE.BufferGeometry>();
        const mats = new Set<THREE.Material>();
        req.target.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          if (m.geometry) geos.add(m.geometry);
          const list = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of list) if (mat) mats.add(mat);
        });
        for (const g of geos) g.dispose();
        for (const m of mats) m.dispose();
      }
      if (url) {
        this.cache.set(req.key, url);
        if (req.isGlb) this.glbUpgraded.add(req.key);
        completed.push({ key: req.key, url });
      }
    }

    this.holder.clear();
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(this.prevClearColor, prevClearAlpha);
    this.renderer.shadowMap.enabled = prevShadow;
    this.renderer.autoClear = prevAutoClear;
    this.renderer.info.autoReset = prevAutoReset;

    for (const item of completed) {
      for (const cb of this.listeners) cb(item.key, item.url);
    }
  }

  private renderTargetObject(obj: THREE.Object3D, yaw: number, pitch: number): string | null {
    if (!this.ctx2d || !this.imgData) return null;

    this.holder.clear();
    const wrapper = new THREE.Group();
    wrapper.add(obj);
    wrapper.rotation.y = yaw;
    this.holder.add(wrapper);
    this.holder.updateMatrixWorld(true);

    // Measure bounding box (works for both static and SkinnedMesh figurines, zero GC!)
    this.tmpBox.setFromObject(wrapper);
    if (this.tmpBox.isEmpty()) {
      this.tmpBox.min.set(-0.4, 0, -0.4);
      this.tmpBox.max.set(0.4, 0.8, 0.4);
    }
    this.tmpBox.getSize(this.tmpSize);
    this.tmpBox.getCenter(this.tmpCenter);
    const size = this.tmpSize;
    const center = this.tmpCenter;

    const maxDim = Math.max(size.x, size.y, size.z, 0.28);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = (maxDim * 0.68) / Math.tan(fovRad * 0.5);

    const cy = center.y + size.y * 0.04;
    this.camera.position.set(
      center.x,
      cy + Math.sin(pitch) * dist,
      center.z + Math.cos(pitch) * dist
    );
    this.camera.lookAt(center.x, cy, center.z);
    this.camera.near = Math.max(0.02, dist * 0.08);
    this.camera.far = Math.max(25, dist * 8);
    this.camera.updateProjectionMatrix();

    this.renderer.clear(true, true, false);
    this.renderer.render(this.studioScene, this.camera);
    this.renderer.readRenderTargetPixels(this.rt, 0, 0, this.size, this.size, this.pixelBuf);

    // Flip vertically + convert linear -> creamy pastel sRGB using LUT
    const dst = this.imgData.data;
    const w = this.size;
    const h = this.size;
    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * w * 4;
      const dstRow = y * w * 4;
      for (let x = 0; x < w * 4; x += 4) {
        const a = this.pixelBuf[srcRow + x + 3];
        if (a === 0) {
          dst[dstRow + x] = 0;
          dst[dstRow + x + 1] = 0;
          dst[dstRow + x + 2] = 0;
          dst[dstRow + x + 3] = 0;
        } else {
          dst[dstRow + x] = LINEAR_TO_SRGB_LUT[this.pixelBuf[srcRow + x]];
          dst[dstRow + x + 1] = LINEAR_TO_SRGB_LUT[this.pixelBuf[srcRow + x + 1]];
          dst[dstRow + x + 2] = LINEAR_TO_SRGB_LUT[this.pixelBuf[srcRow + x + 2]];
          dst[dstRow + x + 3] = a;
        }
      }
    }

    this.ctx2d.putImageData(this.imgData, 0, 0);
    return this.canvas2d.toDataURL('image/png');
  }

  private feltMat(color: string, roughness = 0.9, emissive?: string, ei = 0): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness: 0,
      sheen: 0.95,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff9ee'), 0.5),
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color('#000000'),
      emissiveIntensity: ei
    });
  }

  private buildFeltFossilOrGatherMesh(itemId: string): THREE.Group {
    const g = new THREE.Group();
    if (itemId === 'golden_dog_bone') {
      const m = this.feltMat('#f3ca55', 0.42, '#dca630', 0.18);
      const shaft = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.36, 6, 10), m);
      shaft.rotation.z = Math.PI / 2; shaft.position.y = 0.25;
      g.add(shaft);
      for (const sx of [-0.21, 0.21]) for (const sy of [-0.07, 0.07]) {
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), m);
        knob.position.set(sx, 0.25 + sy, 0);
        g.add(knob);
      }
    } else if (itemId === 'prehistoric_pug_pawprint') {
      const slab = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.14, 16), this.feltMat('#dfca9e'));
      slab.rotation.x = 0.35; slab.position.y = 0.26;
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), this.feltMat('#916d49'));
      pad.scale.set(1.2, 0.36, 1.0); pad.position.set(0, 0.07, 0.04);
      slab.add(pad);
      for (const [tx, tz] of [[-0.13, -0.1], [-0.045, -0.15], [0.045, -0.15], [0.13, -0.1]]) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), this.feltMat('#916d49'));
        toe.scale.set(1, 0.42, 1); toe.position.set(tx, 0.075, tz);
        slab.add(toe);
      }
      g.add(slab);
    } else if (itemId === 'squeaky_relic') {
      const clay = this.feltMat('#e08a5e');
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), clay); body.position.y = 0.2;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), clay); head.position.set(0, 0.42, 0.04);
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), this.feltMat('#b86843')); snout.scale.set(1.2, 0.85, 0.9); snout.position.set(0, 0.39, 0.17);
      for (const sx of [-0.07, 0.07]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), this.feltMat('#b86843'));
        ear.scale.set(0.65, 1.15, 0.65); ear.position.set(sx * 2.1, 0.52, 0.02); g.add(ear);
      }
      g.add(body, head, snout);
    } else if (itemId === 'ancient_smush_skull') {
      const bone = this.feltMat('#f8f0dc');
      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), bone); cranium.scale.set(1.08, 0.92, 0.96); cranium.position.y = 0.26;
      const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), bone); jaw.scale.set(1.3, 0.72, 1.0); jaw.position.set(0, 0.16, 0.15);
      for (const sx of [-0.095, 0.095]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), this.feltMat('#3a2e25'));
        eye.position.set(sx, 0.27, 0.20); g.add(eye);
      }
      g.add(cranium, jaw);
    } else if (itemId === 'biscuit_berry') {
      const cookie = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.12, 16), this.feltMat('#e6aa65'));
      cookie.rotation.x = 0.55; cookie.position.y = 0.24;
      const jam = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), this.feltMat('#eb6b7b'));
      jam.scale.set(1, 0.5, 1); jam.position.set(0, 0.06, 0);
      cookie.add(jam);
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), this.feltMat('#6ec264'));
      leaf.scale.set(1.4, 0.35, 0.8); leaf.position.set(0.16, 0.08, -0.1);
      cookie.add(leaf);
      g.add(cookie);
    } else if (itemId === 'peanut_pear') {
      const bot = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), this.feltMat('#f0ce63')); bot.position.y = 0.2;
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.feltMat('#f3d572')); top.position.y = 0.39;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.11, 6), this.feltMat('#8b5e3c')); stem.position.y = 0.55;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), this.feltMat('#69bf5c')); leaf.scale.set(1.4, 0.32, 0.75); leaf.position.set(0.1, 0.54, 0); leaf.rotation.z = 0.3;
      g.add(bot, top, stem, leaf);
    } else if (itemId === 'island_wood') {
      const logMat = this.feltMat('#b98252');
      const endMat = this.feltMat('#edd3a8');
      for (const [x, y, r] of [[-0.08, 0.12, 0.08], [0.09, 0.12, -0.05], [0, 0.25, 0.02]] as const) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.44, 10), [logMat, endMat, endMat]);
        log.rotation.z = Math.PI / 2; log.rotation.y = r; log.position.set(0, y, x);
        g.add(log);
      }
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 6, 12), this.feltMat('#e66b5b'));
      tie.rotation.y = Math.PI / 2; tie.position.set(0, 0.18, 0);
      g.add(tie);
    } else if (itemId === 'smooth_pebble') {
      const s1 = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), this.feltMat('#a6a096')); s1.scale.set(1.22, 0.65, 1.0); s1.position.y = 0.15;
      const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.feltMat('#c2bbb0')); s2.scale.set(1.1, 0.68, 0.95); s2.position.set(0.06, 0.31, -0.03);
      g.add(s1, s2);
    } else if (itemId === 'cozy_clay') {
      const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), this.feltMat('#d87c52')); c1.scale.set(1.15, 0.85, 1.05); c1.position.set(-0.04, 0.18, 0);
      const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), this.feltMat('#e38e63')); c2.scale.set(1.1, 0.8, 1.0); c2.position.set(0.14, 0.14, 0.1);
      g.add(c1, c2);
    } else {
      // shiny_nugget or unknown
      const nug = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), this.feltMat('#8b96a8', 0.35, '#9bb0cc', 0.25));
      nug.position.y = 0.24;
      const glint = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), this.feltMat('#ffe97d', 0.2, '#ffde59', 0.6));
      glint.position.set(0.16, 0.42, 0.12);
      g.add(nug, glint);
    }
    return g;
  }
}
