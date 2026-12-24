import * as THREE from 'three';
import {
  HOME_ZEN_GARDEN,
  HOME_ZEN_STONES,
  type ZenGardenState
} from '../game/zenGarden';
import { getMacroFeltTextures } from './feltFur';
import {
  BASE_SAND_DEPTH,
  MAX_DYNAMIC_GRAINS,
  SAND_INNER_D,
  SAND_INNER_MARGIN,
  SAND_INNER_W,
  SAND_SIM_NX,
  SAND_SIM_NZ,
  ZenSandSim,
  type SandSimMetrics
} from './zenSandSim';

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Evaluates normalized `[-1, +1]` sand relief directly from `ZenSandSim` for deterministic tests.
 */
export function evaluateZenSandHeightfield(
  zen: Pick<ZenGardenState, 'preset' | 'strokes' | 'ripples'>,
  out: Float32Array,
  size = 64
): void {
  const sim = new ZenSandSim();
  sim.syncWithState({
    preset: zen.preset,
    strokes: zen.strokes,
    ripples: zen.ripples,
    serenitySessions: 0,
    bonusDayKey: '',
    version: 1
  });

  for (let py = 0; py < size; py++) {
    const iz = Math.max(0, Math.min(SAND_SIM_NZ - 1, Math.floor(((py + 0.5) / size) * SAND_SIM_NZ)));
    for (let px = 0; px < size; px++) {
      const ix = Math.max(0, Math.min(SAND_SIM_NX - 1, Math.floor(((px + 0.5) / size) * SAND_SIM_NX)));
      const h = sim.height[iz * SAND_SIM_NX + ix];
      out[py * size + px] = Math.max(-1.5, Math.min(2.0, (h - BASE_SAND_DEPTH) / 0.025));
    }
  }
}

/**
 * Generates high-definition tileable 512×512 Kyoto Shirakawa crushed-quartz sand maps:
 *  - `albedoMap`: warm ivory quartz + oat sand + subtle dark granite mineral specks
 *  - `normalMap`: crisp microscopic grain surface normal relief
 *  - `roughnessMap`: matte mineral bed (`0.94`) speckled with sparkling low-roughness quartz crystal facets (`0.26`)!
 */
function buildMicroSandTextures(): {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const hField = new Float32Array(S * S);

  const albedoC = document.createElement('canvas');
  const normalC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  albedoC.width = albedoC.height = S;
  normalC.width = normalC.height = S;
  roughC.width = roughC.height = S;

  const aCtx = albedoC.getContext('2d');
  const nCtx = normalC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  if (aCtx && nCtx && rCtx) {
    const aImg = aCtx.createImageData(S, S);
    const nImg = nCtx.createImageData(S, S);
    const rImg = rCtx.createImageData(S, S);
    const ad = aImg.data;
    const nd = nImg.data;
    const rd = rImg.data;

    // Multi-scale granular quartz height field (tileable cellular grain speckle!)
    for (let y = 0; y < S; y++) {
      const y2 = y >> 1;
      const y4 = y >> 2;
      for (let x = 0; x < S; x++) {
        const idx = y * S + x;
        const n1 = hash2(x, y);
        const n2 = hash2(x >> 1, y2);
        const n3 = hash2(x >> 2, y4);
        hField[idx] = n1 * 0.56 + n2 * 0.30 + n3 * 0.14;
      }
    }

    for (let y = 0; y < S; y++) {
      const yUp = (y - 1 + S) & (S - 1);
      const yDn = (y + 1) & (S - 1);
      for (let x = 0; x < S; x++) {
        const xLt = (x - 1 + S) & (S - 1);
        const xRt = (x + 1) & (S - 1);
        const idx = y * S + x;
        const o4 = idx * 4;

        const h = hField[idx];
        const rPick = hash2(x * 1.7 + 13, y * 1.9 + 29);

        // Warm creamy Kyoto Shirakawa quartz palette with realistic tiny mineral flecks & crystal glints!
        let r = 236 + (h - 0.5) * 28;
        let g = 228 + (h - 0.5) * 26;
        let b = 208 + (h - 0.5) * 24;
        let rough = 238; // matte 0.93

        if (rPick > 0.935) {
          // Tiny charcoal/taupe Shirakawa granite mineral speck
          r *= 0.64;
          g *= 0.63;
          b *= 0.61;
          rough = 222;
        } else if (rPick < 0.065) {
          // Microscopic sunlit quartz crystal facet (catches crisp Journey-style glints!)
          r = Math.min(255, r + 22);
          g = Math.min(255, g + 20);
          b = Math.min(255, b + 16);
          rough = 62; // shiny 0.24 crystal facet!
        }

        ad[o4 + 0] = Math.max(110, Math.min(255, Math.round(r)));
        ad[o4 + 1] = Math.max(105, Math.min(255, Math.round(g)));
        ad[o4 + 2] = Math.max(96, Math.min(255, Math.round(b)));
        ad[o4 + 3] = 255;

        rd[o4 + 0] = rd[o4 + 1] = rd[o4 + 2] = rough;
        rd[o4 + 3] = 255;

        // Sharp Sobel grain normal
        const dhdx = (hField[y * S + xRt] - hField[y * S + xLt]) * 2.4;
        const dhdy = (hField[yDn * S + x] - hField[yUp * S + x]) * 2.4;
        let nx = -dhdx;
        let ny = dhdy;
        let nz = 1.0;
        const invL = 1 / Math.hypot(nx, ny, nz);
        nx *= invL;
        ny *= invL;
        nz *= invL;

        nd[o4 + 0] = Math.round((nx * 0.5 + 0.5) * 255);
        nd[o4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nd[o4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        nd[o4 + 3] = 255;
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(HOME_ZEN_GARDEN.width * 1.55, HOME_ZEN_GARDEN.depth * 1.55);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoMap: setup(albedoC, true),
    normalMap: setup(normalC, false),
    roughnessMap: setup(roughC, false)
  };
}

function makeFeltedStoneGeo(rx: number, ry: number, rz: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const lump =
      1 +
      Math.sin(v.x * 3.8 + seed) * 0.11 +
      Math.cos(v.y * 4.2 - seed * 0.7) * 0.09 +
      Math.sin(v.z * 3.5 + seed * 1.3) * 0.10;
    const flatBot = v.y < -0.25 ? 0.55 : 1.0;
    v.set(v.x * rx * lump, v.y * ry * lump * flatBot, v.z * rz * lump);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a cute handcrafted Kyoto wooden 5-tine Zen sand rake (`kumade`) with V-braces & twine lashing! */
export function buildZenRakeMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ZenBambooRake';
  const fTex = typeof document !== 'undefined' ? getMacroFeltTextures() : null;
  const woodMat = new THREE.MeshPhysicalMaterial({ color: '#c8924d', roughness: 0.88, sheen: 0.30, sheenColor: '#f5e2ba', map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.55, 0.55) });
  const darkNodeMat = new THREE.MeshPhysicalMaterial({ color: '#9c6c34', roughness: 0.90, map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.55, 0.55) });
  const twineMat = new THREE.MeshPhysicalMaterial({ color: '#f2e6cb', roughness: 0.94, sheen: 0.44, map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.85, 0.85) });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.94, 8), woodMat);
  shaft.position.set(0, 0.44, 0);
  shaft.castShadow = true;
  g.add(shaft);

  for (const ny of [0.16, 0.46, 0.72]) {
    const node = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 5, 10), darkNodeMat);
    node.position.set(0, ny, 0);
    node.rotation.x = Math.PI / 2;
    g.add(node);
  }

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.012, 6, 10), twineMat);
  collar.position.set(0, 0.89, 0);
  collar.rotation.x = Math.PI / 2;
  g.add(collar);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.042, 0.040), woodMat);
  bar.position.set(0, 0.91, 0);
  bar.castShadow = true;
  g.add(bar);

  // Diagonal Kyoto bamboo V-braces reinforcing the wide comb bar
  for (const sx of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.24, 6), woodMat);
    brace.position.set(sx * 0.095, 0.81, 0);
    brace.rotation.z = sx * 0.72;
    brace.castShadow = true;
    g.add(brace);
  }

  for (let i = -2; i <= 2; i++) {
    const tine = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.105, 5), woodMat);
    tine.position.set(i * 0.128, 0.91, 0.052);
    tine.rotation.x = Math.PI * 0.5;
    tine.castShadow = true;
    g.add(tine);
  }
  return g;
}

export interface ArticulatedTrailingZenRake {
  root: THREE.Group;
  headPivot: THREE.Group;
  shaftPivot: THREE.Group;
  shaftBar: THREE.Mesh;
  updatePose: (gripWorld: THREE.Vector3, headWorld: THREE.Vector3, dragYaw: number, isDragging: boolean, t: number) => void;
  dispose: () => void;
}

/**
 * Builds the real-scale articulated full-size Kyoto wooden Zen garden rake (`kumade`) that drags
 * behind Pip's heels as Pip walks! The wide 5-tine comb head stays strictly level with the sand
 * surface (all 5 wooden teeth nestled cleanly in the grooves!) while the long bamboo pole connects
 * straight into Pip's live trailing right paw!
 */
export function buildArticulatedTrailingZenRake(): ArticulatedTrailingZenRake {
  const root = new THREE.Group();
  root.name = 'ArticulatedTrailingZenRake';

  const fTex = typeof document !== 'undefined' ? getMacroFeltTextures() : null;
  const woodMat = new THREE.MeshPhysicalMaterial({ color: '#c8924d', roughness: 0.88, sheen: 0.28, sheenColor: '#f5e2ba', map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.55, 0.55) });
  const tineMat = new THREE.MeshPhysicalMaterial({ color: '#b57e3c', roughness: 0.90, sheen: 0.24, sheenColor: '#f0dab0', map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.55, 0.55) });
  const nodeMat = new THREE.MeshPhysicalMaterial({ color: '#96652d', roughness: 0.92, map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.55, 0.55) });
  const twineMat = new THREE.MeshPhysicalMaterial({ color: '#f4e8cd', roughness: 0.94, sheen: 0.44, map: fTex?.fiberMottle ?? null, normalMap: fTex?.fiberNormal ?? null, normalScale: new THREE.Vector2(0.85, 0.85) });

  // 1. Ground-locked 5-tine comb head (local origin = center of sand contact right beneath bar!)
  const headPivot = new THREE.Group();
  headPivot.name = 'ZenRakeCombHead';

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.048, 0.046), woodMat);
  bar.position.set(0, 0.095, 0);
  bar.castShadow = true;
  headPivot.add(bar);

  const lashing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.013, 6, 10), twineMat);
  lashing.position.set(0, 0.105, 0.012);
  lashing.rotation.x = Math.PI * 0.25;
  headPivot.add(lashing);

  // 5 chunky beveled wooden teeth pointing STRAIGHT DOWN into the sand surface!
  for (let i = -2; i <= 2; i++) {
    const tx = i * 0.13;
    const tine = new THREE.Mesh(new THREE.ConeGeometry(0.020, 0.118, 5), tineMat);
    tine.position.set(tx, 0.038, 0);
    tine.rotation.x = Math.PI; // apex pointing downward into the sand grooves!
    tine.castShadow = true;
    headPivot.add(tine);
  }
  root.add(headPivot);

  // 2. Long handcrafted bamboo handle aiming from comb junction -> Pip's trailing right paw (+Z local axis)
  const shaftPivot = new THREE.Group();
  shaftPivot.name = 'ZenRakeShaftPivot';

  // Unit-length cylinder along +Z (scaled cleanly to exact grip-to-head distance so paw grip never detaches!)
  const shaftGeo = new THREE.CylinderGeometry(0.019, 0.023, 1.0, 8);
  shaftGeo.rotateX(Math.PI * 0.5);
  shaftGeo.translate(0, 0, 0.5);
  const shaftBar = new THREE.Mesh(shaftGeo, woodMat);
  shaftBar.castShadow = true;
  shaftPivot.add(shaftBar);

  // Natural bamboo culm nodes & woven hemp grip wrap near Pip's paw
  for (const frac of [0.24, 0.52, 0.78]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 5, 10), nodeMat);
    ring.position.set(0, 0, frac);
    shaftPivot.add(ring);
  }
  const gripWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.11, 8).rotateX(Math.PI * 0.5), twineMat);
  gripWrap.position.set(0, 0, 0.96);
  shaftPivot.add(gripWrap);

  // Classic Kyoto bamboo V-braces reinforcing the comb junction
  for (const sx of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.24, 6), woodMat);
    brace.position.set(sx * 0.095, 0.0, 0.115);
    brace.rotation.x = Math.PI * 0.5;
    brace.rotation.z = sx * 0.74;
    brace.castShadow = true;
    shaftPivot.add(brace);
  }
  root.add(shaftPivot);

  const junctionTmp = new THREE.Vector3();
  const gripOverTmp = new THREE.Vector3();

  return {
    root,
    headPivot,
    shaftPivot,
    shaftBar,
    updatePose: (gripWorld, headWorld, dragYaw, isDragging, t) => {
      // Subtle granular sand resistance chatter on the comb head only while actively dragging
      const chatter = isDragging ? Math.sin(t * 22) * 0.024 : 0;
      const pitchTilt = isDragging ? -0.14 + Math.sin(t * 14) * 0.02 : -0.06;

      headPivot.position.copy(headWorld);
      headPivot.rotation.set(pitchTilt, dragYaw, chatter, 'YXZ');

      junctionTmp.set(headWorld.x, headWorld.y + 0.095, headWorld.z);
      const dist = Math.max(0.35, junctionTmp.distanceTo(gripWorld));
      // Extend the pommel slightly (~10cm) past Pip's paw like a real full-size wooden garden rake!
      gripOverTmp.copy(gripWorld).sub(junctionTmp).normalize().multiplyScalar(dist + 0.10).add(junctionTmp);

      shaftPivot.position.copy(junctionTmp);
      shaftPivot.lookAt(gripOverTmp);
      shaftPivot.scale.set(1, 1, dist + 0.10);
    },
    dispose: () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      woodMat.dispose();
      tineMat.dispose();
      nodeMat.dispose();
      twineMat.dispose();
    }
  };
}

export interface ZenGardenUpdateContext {
  dt: number;
  t: number;
  night: number;
  sunColor: THREE.Color;
  isRaking: boolean;
  fountainPulse: number;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  playerSpeed: number;
  /** Exact world coordinates of Pip's trailing 5-tine Zen rake comb head (when actively walk-raking!). */
  trailingRakeHead?: { prevX: number; prevZ: number; x: number; z: number } | null;
  viewportHeightPx: number;
  pushLight: (x: number, y: number, z: number, color: string, intensity: number, distance: number, decay: number) => void;
}

export interface ZenGardenVisualHandle {
  group: THREE.Group;
  sandMesh: THREE.Mesh;
  sim: ZenSandSim;
  sampleSandSurfaceWorldY: (wx: number, wz: number) => number;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null, anisotropy?: number) => void;
  applyLiveRakeSweepWorld: (x0: number, z0: number, x1: number, z1: number, scoopMode?: boolean) => void;
  applyLivePourWorld: (wx: number, wz: number, count?: number) => void;
  endLiveRakeCursor: () => void;
  getMetrics: () => {
    gridCells: number;
    activeCells: number;
    activeGrains: number;
    totalSandVolume: number;
    maxDepthMeters: number;
    minOpenDepthMeters: number;
  };
  update: (zen: ZenGardenState, ctx: ZenGardenUpdateContext) => void;
  dispose: () => void;
}

/**
 * Constructs Home Island's Ultra-Reactive Real-Physics Kyoto Virtual Zen Garden:
 * - Layer 1: Live `160×120` (`37,842`-triangle) 3D vertex-displaced sand mesh driven by `ZenSandSim`
 *   (strict mass conservation, continuous 33° angle-of-repose avalanching, persistent paw craters,
 *    deep bare-cedar trench carving, and 512×512 micro-quartz normal + crystal sparkle roughness maps!)
 * - Layer 2: `4,200` dynamic ballistic & rolling 3D quartz grains (rake spray, paw heel kicks,
 *   hourglass pour stream, and steep dune cascade trickles — two-way volume coupled!)
 * - Layer 3: Live 3D cursor bamboo 5-tine rake that physically dips & steers along your mouse drag,
 *   plus a sweeping wooden leveling comb bar for Kyoto preset transitions!
 */
export function buildHomeZenGardenVisuals(): ZenGardenVisualHandle {
  const group = new THREE.Group();
  group.name = 'HomeZenGarden';
  const yBase = HOME_ZEN_GARDEN.elevation;
  const cx = HOME_ZEN_GARDEN.centerX;
  const cz = HOME_ZEN_GARDEN.centerZ;
  const W = HOME_ZEN_GARDEN.width;
  const D = HOME_ZEN_GARDEN.depth;
  const sandOriginX = HOME_ZEN_GARDEN.minX + SAND_INNER_MARGIN;
  const sandOriginZ = HOME_ZEN_GARDEN.minZ + SAND_INNER_MARGIN;
  const sandFloorY = yBase + 0.018;

  const sim = new ZenSandSim();

  const feltMats: THREE.MeshPhysicalMaterial[] = [];
  const accentMats: THREE.MeshPhysicalMaterial[] = [];
  const mkFelt = (color: string, roughness = 0.92, emissive?: string, ei = 0) => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness: 0,
      sheen: 0.48,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff6e5'), 0.42),
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color('#000000'),
      emissiveIntensity: ei
    });
    feltMats.push(m);
    return m;
  };
  const mkAccent = (color: string, roughness: number, clearcoat = 0, clearcoatRoughness = 0.42) => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness: 0,
      clearcoat,
      clearcoatRoughness
    });
    accentMats.push(m);
    return m;
  };

  // 1. Recessed Warm Cedar Sandbox Floor (cleanly revealed whenever you dig sand down to h = 0!)
  const trayFloorMat = mkAccent('#6d492d', 0.68, 0.08, 0.52);
  const trayMesh = new THREE.Mesh(new THREE.BoxGeometry(W + 0.08, 0.09, D + 0.08), trayFloorMat);
  trayMesh.name = 'ZenCedarTrayFloor';
  trayMesh.position.set(cx, sandFloorY - 0.045, cz);
  trayMesh.receiveShadow = true;
  group.add(trayMesh);

  // Invisible O(1) raycast interaction plane for responsive drag-to-rake & right-drag sand pouring
  const hitPlaneGeo = new THREE.PlaneGeometry(SAND_INNER_W, SAND_INNER_D, 1, 1);
  hitPlaneGeo.rotateX(-Math.PI / 2);
  const hitPlaneMat = new THREE.MeshBasicMaterial({ visible: false });
  const sandMesh = new THREE.Mesh(hitPlaneGeo, hitPlaneMat);
  sandMesh.name = 'ZenGardenSandHitPlane';
  sandMesh.position.set(cx, sandFloorY + BASE_SAND_DEPTH, cz);
  group.add(sandMesh);

  // 2. Layer 1: Live 160×120 3D Vertex-Displaced Granular Sand Mesh + 512×512 Micro-Quartz Sparkle Maps!
  const microMaps = buildMicroSandTextures();
  const sandSurfGeo = new THREE.PlaneGeometry(SAND_INNER_W, SAND_INNER_D, SAND_SIM_NX - 1, SAND_SIM_NZ - 1);
  sandSurfGeo.rotateX(-Math.PI / 2);
  const vertCount = SAND_SIM_NX * SAND_SIM_NZ;
  const posAttr = sandSurfGeo.attributes.position as THREE.BufferAttribute;
  const normAttr = sandSurfGeo.attributes.normal as THREE.BufferAttribute;
  posAttr.setUsage(THREE.DynamicDrawUsage);
  normAttr.setUsage(THREE.DynamicDrawUsage);

  const vertColors = new Float32Array(vertCount * 3);
  const colAttr = new THREE.BufferAttribute(vertColors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sandSurfGeo.setAttribute('color', colAttr);

  const sandSurfMat = new THREE.MeshStandardMaterial({
    name: 'ZenRealSandSurfaceMat',
    color: '#ffffff',
    vertexColors: true,
    map: microMaps.albedoMap,
    normalMap: microMaps.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: microMaps.roughnessMap,
    roughness: 0.96,
    metalness: 0.03
  });

  const sandSurfMesh = new THREE.Mesh(sandSurfGeo, sandSurfMat);
  sandSurfMesh.name = 'ZenRealDisplacedSandMesh';
  sandSurfMesh.position.set(cx, sandFloorY, cz);
  sandSurfMesh.castShadow = true;
  sandSurfMesh.receiveShadow = true;
  group.add(sandSurfMesh);

  const syncSandMesh = () => {
    sim.writeMeshBuffers(
      posAttr.array as Float32Array,
      normAttr.array as Float32Array,
      colAttr.array as Float32Array
    );
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };
  syncSandMesh();

  // 3. Layer 2: 4,200 Dynamic Free-Moving 3D Lit Quartz Sand Grains (Rake Spray, Paw Kicks, Pour Stream, Avalanches!)
  const grainRenderPos = new Float32Array(MAX_DYNAMIC_GRAINS * 3);
  const grainRenderShade = new Float32Array(MAX_DYNAMIC_GRAINS);
  const grainRenderSize = new Float32Array(MAX_DYNAMIC_GRAINS);
  const grainGeo = new THREE.BufferGeometry();
  const gPosAttr = new THREE.BufferAttribute(grainRenderPos, 3);
  const gShadeAttr = new THREE.BufferAttribute(grainRenderShade, 1);
  const gSizeAttr = new THREE.BufferAttribute(grainRenderSize, 1);
  gPosAttr.setUsage(THREE.DynamicDrawUsage);
  gShadeAttr.setUsage(THREE.DynamicDrawUsage);
  gSizeAttr.setUsage(THREE.DynamicDrawUsage);
  grainGeo.setAttribute('position', gPosAttr);
  grainGeo.setAttribute('aShade', gShadeAttr);
  grainGeo.setAttribute('aSize', gSizeAttr);
  grainGeo.setDrawRange(0, 0);

  const grainUniforms = {
    uViewportScale: { value: 640.0 },
    uSunColor: { value: new THREE.Color('#fff6dc') },
    uNight: { value: 0.0 }
  };

  const grainMat = new THREE.ShaderMaterial({
    name: 'ZenDynamicQuartzGrains',
    uniforms: grainUniforms,
    vertexShader: /* glsl */ `
      attribute float aShade;
      attribute float aSize;
      uniform float uViewportScale;
      varying float vShade;
      varying float vHeight;
      void main() {
        vShade = aShade;
        vHeight = clamp(position.y / 0.35, 0.0, 1.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(1.0, -mvPos.z);
        gl_PointSize = clamp((aSize * uViewportScale) / dist, 2.5, 16.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uSunColor;
      uniform float uNight;
      varying float vShade;
      varying float vHeight;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        vec3 n = vec3(p.x, -p.y, sqrt(max(0.001, 1.0 - r2)));
        vec3 sunDir = normalize(vec3(0.45, 0.78, 0.44));
        float ndl = max(dot(n, sunDir), 0.0);
        vec3 halfV = normalize(sunDir + vec3(0.0, 0.0, 1.0));
        float spec = pow(max(dot(n, halfV), 0.0), 16.0) * (0.35 + vHeight * 0.45) * (1.0 - uNight * 0.55);

        vec3 baseCol = vec3(0.96, 0.91, 0.81) * vShade;
        vec3 amb = mix(vec3(0.66, 0.62, 0.55), vec3(0.30, 0.34, 0.48), uNight);
        vec3 lit = baseCol * (amb + uSunColor * ndl * (0.64 - uNight * 0.20)) + vec3(1.0, 0.97, 0.88) * spec;
        gl_FragColor = vec4(clamp(lit, vec3(0.0), vec3(1.08)), 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    depthTest: true
  });

  const grainPoints = new THREE.Points(grainGeo, grainMat);
  grainPoints.name = 'ZenDynamicQuartzGrains';
  grainPoints.position.set(sandOriginX, sandFloorY, sandOriginZ);
  grainPoints.frustumCulled = false;
  group.add(grainPoints);

  const syncGrainsToGpu = () => {
    let n = 0;
    for (let i = 0; i < MAX_DYNAMIC_GRAINS; i++) {
      if (sim.grainActive[i] === 0) continue;
      const src3 = i * 3;
      const dst3 = n * 3;
      grainRenderPos[dst3 + 0] = sim.grainPos[src3 + 0];
      grainRenderPos[dst3 + 1] = sim.grainPos[src3 + 1];
      grainRenderPos[dst3 + 2] = sim.grainPos[src3 + 2];
      grainRenderShade[n] = sim.grainShade[i];
      grainRenderSize[n] = sim.grainSize[i];
      n++;
    }
    grainGeo.setDrawRange(0, n);
    if (n > 0) {
      gPosAttr.needsUpdate = true;
      gShadeAttr.needsUpdate = true;
      gSizeAttr.needsUpdate = true;
    }
  };

  // 4. Layer 3: Live Interactive 3D Cursor Bamboo Rake + Sweeping Cedar Leveling Comb Bar!
  const cursorRakePivot = new THREE.Group();
  cursorRakePivot.name = 'ZenCursorBambooRake';
  cursorRakePivot.visible = false;
  const cursorRakeHead = new THREE.Group();
  const cWoodMat = mkFelt('#c4985a', 0.86);
  const cTwineMat = mkFelt('#f3e8d2', 0.92);
  const cBar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.036, 0.038), cWoodMat);
  cBar.position.set(0, 0.095, 0);
  cBar.castShadow = true;
  cursorRakeHead.add(cBar);
  for (let i = -2; i <= 2; i++) {
    const tine = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.11, 6), cWoodMat);
    tine.position.set(i * 0.135, 0.045, 0);
    tine.rotation.x = Math.PI; // points straight down into the sand troughs!
    tine.castShadow = true;
    cursorRakeHead.add(tine);
  }
  const cShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.72, 8), cWoodMat);
  cShaft.position.set(0, 0.36, -0.26);
  cShaft.rotation.x = -0.66;
  cShaft.castShadow = true;
  const cTie = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.012, 6, 10), cTwineMat);
  cTie.position.set(0, 0.10, -0.02);
  cursorRakeHead.add(cShaft, cTie);
  cursorRakePivot.add(cursorRakeHead);
  group.add(cursorRakePivot);

  // Sweeping cedar leveling comb bar (slides gracefully west-to-east across the tray on Kyoto preset cycles!)
  const sweepCombGroup = new THREE.Group();
  sweepCombGroup.name = 'ZenSweepingCombBar';
  sweepCombGroup.visible = false;
  const sweepBarMat = mkFelt('#b6864f', 0.88);
  const sweepBeam = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, SAND_INNER_D - 0.04), sweepBarMat);
  sweepBeam.position.set(0, 0.105, 0);
  sweepBeam.castShadow = true;
  sweepCombGroup.add(sweepBeam);
  const combHalf = Math.floor((SAND_INNER_D * 0.46) / 0.145);
  for (let i = -combHalf; i <= combHalf; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.095, 5), sweepBarMat);
    tooth.position.set(0, 0.045, i * 0.145);
    tooth.rotation.x = Math.PI;
    sweepCombGroup.add(tooth);
  }
  sweepCombGroup.position.set(sandOriginX, sandFloorY, cz);
  group.add(sweepCombGroup);

  // 5. Weathered Warm Satin Cedar Border Timbers + Twine-Lashed Corner Posts
  const cedarMat = mkAccent('#8f643e', 0.58, 0.14, 0.46);
  const twineMat = mkFelt('#efe5cf', 0.94);
  const mossMat = mkFelt('#5e9b52', 0.95);
  const beamH = 0.16;
  const beamT = 0.14;
  const beamSpecs: Array<[number, number, number, number]> = [
    [cx, HOME_ZEN_GARDEN.minZ - 0.01, W + 0.16, beamT],
    [cx, HOME_ZEN_GARDEN.maxZ + 0.01, W + 0.16, beamT],
    [HOME_ZEN_GARDEN.minX - 0.01, cz, beamT, D + 0.04],
    [HOME_ZEN_GARDEN.maxX + 0.01, cz, beamT, D + 0.04]
  ];
  for (const [bx, bz, bw, bd] of beamSpecs) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(bw, beamH, bd), cedarMat);
    beam.position.set(bx, yBase + beamH * 0.5, bz);
    beam.castShadow = true;
    beam.receiveShadow = true;
    group.add(beam);
  }

  const corners: Array<[number, number]> = [
    [HOME_ZEN_GARDEN.minX - 0.01, HOME_ZEN_GARDEN.minZ - 0.01],
    [HOME_ZEN_GARDEN.maxX + 0.01, HOME_ZEN_GARDEN.minZ - 0.01],
    [HOME_ZEN_GARDEN.minX - 0.01, HOME_ZEN_GARDEN.maxZ + 0.01],
    [HOME_ZEN_GARDEN.maxX + 0.01, HOME_ZEN_GARDEN.maxZ + 0.01]
  ];
  for (let i = 0; i < corners.length; i++) {
    const [kx, kz] = corners[i];
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.24, 10), cedarMat);
    post.position.set(kx, yBase + 0.12, kz);
    post.castShadow = true;
    post.receiveShadow = true;
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.022, 6, 12), twineMat);
    wrap.position.set(kx, yBase + 0.16, kz);
    wrap.rotation.x = Math.PI / 2;
    group.add(post, wrap);
    if (i === 0 || i === 3) {
      const tuft = new THREE.Mesh(makeFeltedStoneGeo(0.14, 0.08, 0.12, i * 3.1 + 1), mossMat);
      tuft.position.set(kx + (i === 0 ? -0.14 : 0.14), yBase + 0.05, kz + (i === 0 ? 0.12 : -0.12));
      group.add(tuft);
    }
  }

  // 6. Sculptural Matte Granite Sanzon-Seki Zen Boulders + Plush Felt Moss Caps
  const stoneMatA = mkAccent('#7f858d', 0.88);
  const stoneMatB = mkAccent('#6d737a', 0.90);
  const mossCapMat = mkFelt('#58974e', 0.95);
  HOME_ZEN_STONES.forEach((st, idx) => {
    const sg = new THREE.Group();
    sg.name = st.id;
    sg.position.set(st.x, yBase + 0.044, st.z);

    const rx = st.radius * (st.style === 'low' ? 1.15 : 0.94);
    const ry = st.height * 0.78;
    const rz = st.radius * (st.style === 'tall' ? 0.82 : 0.98);
    const mainRock = new THREE.Mesh(makeFeltedStoneGeo(rx, ry, rz, idx * 4.7 + 1.2), idx % 2 === 0 ? stoneMatA : stoneMatB);
    mainRock.position.y = ry * 0.62;
    mainRock.rotation.y = idx * 1.15;
    mainRock.castShadow = true;
    mainRock.receiveShadow = true;
    sg.add(mainRock);

    const mossCap = new THREE.Mesh(makeFeltedStoneGeo(rx * 0.84, ry * 0.34, rz * 0.78, idx * 2.3 + 5), mossCapMat);
    mossCap.position.set(rx * 0.08, ry * 1.16, -rz * 0.06);
    mossCap.castShadow = true;
    sg.add(mossCap);

    const peb = new THREE.Mesh(makeFeltedStoneGeo(st.radius * 0.42, st.height * 0.30, st.radius * 0.36, idx * 6.1 + 2), stoneMatB);
    peb.position.set(st.radius * 0.72 * (idx === 1 ? -1 : 1), st.height * 0.15, st.radius * 0.48);
    peb.castShadow = true;
    peb.receiveShadow = true;
    sg.add(peb);

    group.add(sg);
  });

  // 7. Animated Waxy Satin Bamboo Shishi-Odoshi Water Fountain at NW corner
  const bambooMat = mkAccent('#719a4f', 0.34, 0.28, 0.30);
  const bambooLightMat = mkAccent('#92b568', 0.36, 0.24, 0.32);
  const waterDiscMat = new THREE.MeshPhysicalMaterial({
    color: '#6ecde6', roughness: 0.12, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.05, transparent: true, opacity: 0.92
  });
  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(HOME_ZEN_GARDEN.fountainPos.x, yBase + 0.06, HOME_ZEN_GARDEN.fountainPos.z);

  const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.16, 12), stoneMatB);
  basinRim.position.set(0.14, 0.08, 0.14);
  basinRim.castShadow = true;
  basinRim.receiveShadow = true;
  const basinWater = new THREE.Mesh(new THREE.CircleGeometry(0.19, 12).rotateX(-Math.PI / 2), waterDiscMat);
  basinWater.position.set(0.14, 0.165, 0.14);
  fountainGroup.add(basinRim, basinWater);

  for (const sgn of [-1, 1]) {
    const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.36, 7), bambooMat);
    stake.position.set(0.02 + sgn * 0.06, 0.18, 0.02 - sgn * 0.06);
    stake.castShadow = true;
    fountainGroup.add(stake);
  }
  const spoutPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.56, 8), bambooMat);
  spoutPost.position.set(-0.08, 0.28, -0.08);
  spoutPost.castShadow = true;
  const spoutArm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.26, 7), bambooLightMat);
  spoutArm.position.set(0.02, 0.50, 0.02);
  spoutArm.rotation.set(Math.PI * 0.38, Math.PI * 0.25, 0);
  spoutArm.castShadow = true;
  fountainGroup.add(spoutPost, spoutArm);

  const rockerPivot = new THREE.Group();
  rockerPivot.position.set(0.02, 0.28, 0.02);
  rockerPivot.rotation.y = Math.PI * 0.25;
  const rockerTube = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.44, 8), bambooLightMat);
  rockerTube.rotation.x = Math.PI * 0.5;
  rockerTube.castShadow = true;
  rockerPivot.add(rockerTube);
  fountainGroup.add(rockerPivot);

  const dropMesh = new THREE.Mesh(new THREE.SphereGeometry(0.026, 7, 6), waterDiscMat);
  dropMesh.position.set(0.12, 0.36, 0.12);
  fountainGroup.add(dropMesh);
  group.add(fountainGroup);

  // 8. Miniature Carved Granite Toro Lantern at SE corner (HDR emissive firebox for warm twilight bloom!)
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(HOME_ZEN_GARDEN.lanternPos.x, yBase + 0.04, HOME_ZEN_GARDEN.lanternPos.z);
  const lanternStoneMat = mkAccent('#9d9b94', 0.88);
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    name: 'ZenLanternGlow',
    color: '#fff2cc',
    emissive: new THREE.Color('#ffbd54'),
    emissiveIntensity: 0.55,
    roughness: 0.55,
    toneMapped: false
  });
  const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.12, 6), lanternStoneMat);
  lBase.position.y = 0.06;
  const lPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.26, 6), lanternStoneMat);
  lPedestal.position.y = 0.25;
  const lPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.07, 6), lanternStoneMat);
  lPlate.position.y = 0.41;
  const lFirebox = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 6), lanternGlowMat);
  lFirebox.position.y = 0.52;
  const lRoof = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 6), lanternStoneMat);
  lRoof.position.y = 0.67;
  const lFinial = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), mossCapMat);
  lFinial.position.y = 0.77;
  for (const part of [lBase, lPedestal, lPlate, lFirebox, lRoof, lFinial]) {
    part.castShadow = true;
    part.receiveShadow = true;
    lanternGroup.add(part);
  }
  group.add(lanternGroup);

  // 9. Standing Bamboo Zen Rake resting neatly at SW corner post (hides while raking!)
  const rakeStand = buildZenRakeMesh();
  rakeStand.position.set(HOME_ZEN_GARDEN.rakeStandPos.x - 0.14, yBase + 0.06, HOME_ZEN_GARDEN.rakeStandPos.z + 0.16);
  rakeStand.rotation.set(0.26, 0.52, -0.18);
  group.add(rakeStand);

  // 10. 24 Drifting Pink Felt Sakura Petals (1 single InstancedMesh draw call!)
  const PETAL_COUNT = 24;
  const petalGeo = new THREE.CircleGeometry(0.052, 6);
  petalGeo.scale(1.0, 0.65, 1.0);
  const petalMat = new THREE.MeshPhysicalMaterial({
    color: '#f8b9cb',
    roughness: 0.86,
    sheen: 0.45,
    side: THREE.DoubleSide
  });
  const petalsInst = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petalsInst.castShadow = false;
  petalsInst.receiveShadow = false;
  const petalSeeds = Array.from({ length: PETAL_COUNT }, (_, i) => ({
    px: (hash2(i, 11) - 0.5) * (W + 0.5),
    pz: (hash2(i, 29) - 0.5) * (D + 0.5),
    phase: hash2(i, 47) * Math.PI * 2,
    speed: 0.32 + hash2(i, 71) * 0.28,
    driftR: 0.35 + hash2(i, 89) * 0.45
  }));
  const dummy = new THREE.Object3D();
  group.add(petalsInst);

  let prevPlayerLx = SAND_INNER_W * 0.5;
  let prevPlayerLz = SAND_INNER_D * 0.5;
  let prevPlayerInside = false;
  let pawStrideAccum = 0.24;
  let pawSide: -1 | 1 = 1;
  let liveSweptSinceUpdate = false;
  let cursorRakeTimer = 0;
  let cursorRakeYaw = 0;
  let lastMetrics: SandSimMetrics = sim.getMetrics();

  return {
    group,
    sandMesh,
    sim,
    sampleSandSurfaceWorldY: (wx, wz) => {
      const lx = wx - sandOriginX;
      const lz = wz - sandOriginZ;
      if (lx >= 0 && lx <= SAND_INNER_W && lz >= 0 && lz <= SAND_INNER_D) {
        return sandFloorY + Math.max(0.012, sim.sampleHeightLocal(lx, lz));
      }
      return yBase + 0.04;
    },
    applyFeltTextures: (mottle, normal, anisotropy) => {
      if (anisotropy !== undefined) {
        const capped = Math.max(1, Math.min(8, Math.floor(anisotropy)));
        microMaps.albedoMap.anisotropy = capped;
        microMaps.normalMap.anisotropy = capped;
        microMaps.roughnessMap.anisotropy = capped;
        microMaps.albedoMap.needsUpdate = true;
        microMaps.normalMap.needsUpdate = true;
        microMaps.roughnessMap.needsUpdate = true;
      }
      for (const m of feltMats) {
        if (mottle) m.map = mottle;
        if (normal) {
          m.normalMap = normal;
          m.normalScale.set(0.92, 0.92);
        }
        m.needsUpdate = true;
      }
      for (const m of accentMats) {
        if (mottle) m.map = mottle;
        if (normal) {
          m.normalMap = normal;
          m.normalScale.set(0.56, 0.56);
        }
        m.sheen = Math.max(m.sheen, 0.22);
        m.sheenRoughness = 0.86;
        m.needsUpdate = true;
      }
    },
    applyLiveRakeSweepWorld: (x0, z0, x1, z1, scoopMode = false) => {
      liveSweptSinceUpdate = true;
      const lx0 = x0 - sandOriginX;
      const lz0 = z0 - sandOriginZ;
      const lx1 = x1 - sandOriginX;
      const lz1 = z1 - sandOriginZ;

      if (scoopMode) {
        sim.plowScoop(lx0, lz0, lx1, lz1, 0.16);
      } else {
        sim.plowFiveTineRake(lx0, lz0, lx1, lz1, 0.56, false);
      }

      // Position & smoothly steer the live 3D cursor bamboo rake right along your stroke!
      const dx = lx1 - lx0;
      const dz = lz1 - lz0;
      if (Math.hypot(dx, dz) > 0.008) {
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - cursorRakeYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        cursorRakeYaw += diff * 0.45;
      }
      const sandH = sim.sampleHeightLocal(lx1, lz1);
      cursorRakePivot.position.set(x1, sandFloorY + Math.max(0.01, sandH), z1);
      cursorRakePivot.rotation.y = cursorRakeYaw;
      cursorRakePivot.visible = true;
      cursorRakeTimer = 0.22;
    },
    applyLivePourWorld: (wx, wz, count = 24) => {
      sim.pourSandStream(wx - sandOriginX, wz - sandOriginZ, count);
    },
    endLiveRakeCursor: () => {
      cursorRakeTimer = 0;
      cursorRakePivot.visible = false;
    },
    getMetrics: () => ({
      gridCells: lastMetrics.gridCells,
      activeCells: lastMetrics.activeCells,
      activeGrains: lastMetrics.activeGrains,
      totalSandVolume: lastMetrics.totalSandVolume,
      maxDepthMeters: lastMetrics.maxDepthMeters,
      minOpenDepthMeters: lastMetrics.minOpenDepthMeters
    }),
    update: (zen, ctx) => {
      const { dt, t, night, sunColor, isRaking, fountainPulse, playerX, playerZ, playerYaw, playerSpeed, viewportHeightPx, pushLight } = ctx;

      // 1. Sync state transitions (save/load replay, sweeping preset comb bar, radial stone ripples)
      sim.syncWithState(zen, isRaking || liveSweptSinceUpdate);
      liveSweptSinceUpdate = false;

      // 2. Real-time physical walking interaction: alternating deep paw prints + exact trailing 5-tine rake carving!
      const lx = playerX - sandOriginX;
      const lz = playerZ - sandOriginZ;
      const inside = lx > 0.05 && lx < SAND_INNER_W - 0.05 && lz > 0.05 && lz < SAND_INNER_D - 0.05;
      if (inside) {
        if (prevPlayerInside) {
          const stepD = Math.hypot(lx - prevPlayerLx, lz - prevPlayerLz);
          if (stepD >= 0.015 && playerSpeed > 0.12) {
            pawStrideAccum += stepD;
            if (pawStrideAccum >= 0.24) {
              pawStrideAccum = 0;
              const vx = (lx - prevPlayerLx) / Math.max(0.01, dt);
              const vz = (lz - prevPlayerLz) / Math.max(0.01, dt);
              // When dragging the rake behind Pip, Pip's own light footsteps get immediately combed away by the trailing tines!
              sim.stampPawPrint(lx, lz, playerYaw, pawSide, vx * (isRaking ? 0.45 : 1.0), vz * (isRaking ? 0.45 : 1.0));
              pawSide = pawSide === 1 ? -1 : 1;
            }
          }
        } else {
          if (!isRaking) sim.stampPawPrint(lx, lz, playerYaw, pawSide, 0, 0);
          pawStrideAccum = 0;
        }
        prevPlayerLx = lx;
        prevPlayerLz = lz;
      }
      prevPlayerInside = inside;

      // Exact ground-locked 5-tine sand carving right under the trailing wooden kumade rake head!
      if (isRaking && ctx.trailingRakeHead) {
        const rh = ctx.trailingRakeHead;
        const rlx0 = rh.prevX - sandOriginX;
        const rlz0 = rh.prevZ - sandOriginZ;
        const rlx1 = rh.x - sandOriginX;
        const rlz1 = rh.z - sandOriginZ;
        const rDist = Math.hypot(rlx1 - rlx0, rlz1 - rlz0);
        const rIn =
          (rlx0 > 0.02 && rlx0 < SAND_INNER_W - 0.02 && rlz0 > 0.02 && rlz0 < SAND_INNER_D - 0.02) ||
          (rlx1 > 0.02 && rlx1 < SAND_INNER_W - 0.02 && rlz1 > 0.02 && rlz1 < SAND_INNER_D - 0.02);
        if (rIn && rDist >= 0.008) {
          sim.plowFiveTineRake(rlx0, rlz0, rlx1, rlz1, 0.56, false);
        }
      } else if (isRaking && inside && prevPlayerInside) {
        // Fallback if solver coords unavailable
        const trail = 0.72;
        const fx = Math.sin(playerYaw);
        const fz = Math.cos(playerYaw);
        sim.plowFiveTineRake(
          prevPlayerLx - fx * trail,
          prevPlayerLz - fz * trail,
          lx - fx * trail,
          lz - fz * trail,
          0.56,
          false
        );
      }

      // 3. Step granular sand continuum + dynamic 3D quartz grains!
      lastMetrics = sim.step(dt);

      // 4. Upload 3D displaced mesh vertices/normals/colors ONLY when sand moved (0 idle uploads!)
      if (sim.consumeMeshDirty()) {
        syncSandMesh();
      }
      if (sim.consumeGrainsDirty()) {
        syncGrainsToGpu();
      }

      // Sync dynamic grain shader lighting
      grainUniforms.uViewportScale.value = Math.max(320, viewportHeightPx * 0.92);
      grainUniforms.uSunColor.value.copy(sunColor);
      grainUniforms.uNight.value = night;

      // 5. Animate live cursor bamboo rake & sweeping wooden preset comb bar!
      if (cursorRakeTimer > 0) {
        cursorRakeTimer = Math.max(0, cursorRakeTimer - dt);
        if (cursorRakeTimer <= 0) cursorRakePivot.visible = false;
      }
      sweepCombGroup.visible = sim.sweepWave.active;
      if (sim.sweepWave.active) {
        sweepCombGroup.position.x = sandOriginX + sim.sweepWave.progress * SAND_INNER_W;
      }

      // 6. Animate standing bamboo rake, Shishi-Odoshi fountain, Toro lantern & sakura petals!
      rakeStand.visible = !isRaking && !cursorRakePivot.visible;

      const cycle = (t % 6.5) / 6.5;
      const autoTip = cycle > 0.78 ? Math.sin(((cycle - 0.78) / 0.22) * Math.PI) : 0;
      const tipAmount = Math.max(autoTip, Math.sin(Math.min(1, fountainPulse) * Math.PI));
      rockerPivot.rotation.x = -0.34 + tipAmount * 0.78;
      const dropPhase = (t * 1.65) % 1;
      dropMesh.position.y = 0.46 - dropPhase * dropPhase * 0.31;
      dropMesh.scale.setScalar(0.85 + tipAmount * 0.45);

      const glowStrength = 0.52 + night * 1.95 + Math.sin(t * 5.2) * 0.16;
      lanternGlowMat.emissiveIntensity = glowStrength;
      if (night > 0.12) {
        pushLight(
          HOME_ZEN_GARDEN.lanternPos.x,
          yBase + 0.62,
          HOME_ZEN_GARDEN.lanternPos.z,
          '#ffbe60',
          0.35 + night * 1.65,
          6.8,
          1.6
        );
      }

      for (let i = 0; i < PETAL_COUNT; i++) {
        const s = petalSeeds[i];
        const fall = ((t * s.speed + s.phase) % 2.4) / 2.4;
        const px = cx + s.px + Math.sin(t * 1.1 + s.phase) * s.driftR;
        const pz = cz + s.pz + Math.cos(t * 0.85 + s.phase) * s.driftR * 0.7;
        const py = yBase + 0.12 + (1 - fall) * 1.65;
        dummy.position.set(px, py, pz);
        dummy.rotation.set(t * 1.4 + s.phase, t * 0.9, Math.sin(t * 2.1 + s.phase) * 0.7);
        const fade = fall < 0.1 ? fall / 0.1 : fall > 0.88 ? (1 - fall) / 0.12 : 1;
        dummy.scale.setScalar(Math.max(0.01, fade));
        dummy.updateMatrix();
        petalsInst.setMatrixAt(i, dummy.matrix);
      }
      petalsInst.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      hitPlaneGeo.dispose();
      hitPlaneMat.dispose();
      sandSurfGeo.dispose();
      sandSurfMat.dispose();
      microMaps.albedoMap.dispose();
      microMaps.normalMap.dispose();
      microMaps.roughnessMap.dispose();
      grainGeo.dispose();
      grainMat.dispose();
      petalGeo.dispose();
      petalMat.dispose();
      waterDiscMat.dispose();
      lanternGlowMat.dispose();
      for (const m of feltMats) m.dispose();
      for (const m of accentMats) m.dispose();
    }
  };
}
