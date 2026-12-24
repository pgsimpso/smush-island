import * as THREE from 'three';
import { BIOME_PALETTES } from '../data/islands';
import type { ActiveWorldView } from '../game/engine';
import {
  CLIFF_ELEVATION,
  ISLAND_BUILDINGS,
  type TileGrid
} from '../game/worldMap';
import { HOME_ZEN_GARDEN } from '../game/zenGarden';
import type { SeasonKind } from '../data/types';
import type { WeatherKind } from '../game/clock';
import type { IslandTerrainField } from './sculptedTerrain';

export interface StopMotionWaterHandle {
  group: THREE.Group;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null) => void;
  update: (time: number, night: number, sunColor: THREE.Color, skyColor: THREE.Color, focusX?: number, focusZ?: number) => void;
  dispose: () => void;
}

export interface FeltMeadowHandle {
  group: THREE.Group;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null) => void;
  update: (time: number) => void;
  dispose: () => void;
}

export interface ChimneySmokeHandle {
  group: THREE.Group;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null) => void;
  update: (time: number, night: number) => void;
  dispose: () => void;
}

export interface CampfireLightState {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  intensity: number;
  distance: number;
  decay: number;
  color: string;
}

export interface CampfireFxHandle {
  group: THREE.Group;
  lightState: CampfireLightState;
  bindGlbRoot: (root: THREE.Object3D) => void;
  update: (time: number, night: number, seed: number) => void;
  dispose: () => void;
}

export interface WaterRippleHandle {
  group: THREE.Group;
  update: (time: number, excited: boolean) => void;
}

export interface WeatherParticlesHandle {
  group: THREE.Group;
  update: (weather: WeatherKind, focusX: number, focusZ: number, time: number, visible: boolean, season?: SeasonKind, night?: number) => void;
  dispose: () => void;
}

function hash2D(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * High-resolution chamfer distance & bathymetry DataTexture synced directly to the sculpted organic terrain!
 * Channel R = ocean distance from the exact curved/jagged beach shoreline (0 at water's edge -> 1 at 5.5m offshore).
 * Channel G = inland river/pond distance from the exact sculpted 3D waterline contour (0 at curved bank -> 1 in mid-stream).
 * Channel B = actual water depth beneath the inland river/pond surface (0 at bank -> 1 at >=0.48m depth), for silky shore feathering!
 */
function buildOrganicWaterDistanceTexture(grid: TileGrid, field: IslandTerrainField): { tex: THREE.DataTexture; pad: number; spanW: number; spanD: number } {
  const pad = 6;
  const spanW = grid.width + pad * 2;
  const spanD = grid.depth + pad * 2;
  const res = Math.max(grid.width, grid.depth) > 32 ? 256 : 192;
  const cellW = spanW / res;
  const cellD = spanD / res;

  const INF = 1e6;
  const distLand = new Float32Array(res * res).fill(INF);
  const distBank = new Float32Array(res * res).fill(INF);
  const streamDepth = new Float32Array(res * res);

  for (let py = 0; py < res; py++) {
    const wz = ((py + 0.5) / res) * spanD - pad;
    for (let px = 0; px < res; px++) {
      const wx = ((px + 0.5) / res) * spanW - pad;
      const idx = py * res + px;
      const h = field.sampleHeight(wx, wz);
      const stream = field.sampleStream(wx, wz);
      const land = field.sampleLand(wx, wz);

      // Exact organic shoreline where sculpted dry beach meets the ocean surface (y = -0.14)
      if (land > 0.44 || h > -0.145) {
        distLand[idx] = 0;
      }

      // Exact organic 3D waterline for lower rivers/ponds (y = -0.10) AND upper cliff ponds (y = CLIFF_ELEVATION - 0.10)!
      const cliff = field.sampleCliff(wx, wz);
      const isUpperPond = cliff > 0.62;
      const surfaceY = isUpperPond ? CLIFF_ELEVATION - 0.10 : -0.10;
      const depth = stream > 0.16 && (isUpperPond || cliff < 0.45) ? Math.max(0, surfaceY - h) : 0;
      streamDepth[idx] = depth;
      if (depth <= 0.008) {
        distBank[idx] = 0;
      }
    }
  }

  const runChamfer = (buf: Float32Array) => {
    const dX = cellW;
    const dY = cellD;
    const dDiag = Math.hypot(cellW, cellD);
    for (let y = 0; y < res; y++) {
      for (let x = 0; x < res; x++) {
        const i = y * res + x;
        let v = buf[i];
        if (x > 0) v = Math.min(v, buf[i - 1] + dX);
        if (y > 0) v = Math.min(v, buf[i - res] + dY);
        if (x > 0 && y > 0) v = Math.min(v, buf[i - res - 1] + dDiag);
        if (x < res - 1 && y > 0) v = Math.min(v, buf[i - res + 1] + dDiag);
        buf[i] = v;
      }
    }
    for (let y = res - 1; y >= 0; y--) {
      for (let x = res - 1; x >= 0; x--) {
        const i = y * res + x;
        let v = buf[i];
        if (x < res - 1) v = Math.min(v, buf[i + 1] + dX);
        if (y < res - 1) v = Math.min(v, buf[i + res] + dY);
        if (x < res - 1 && y < res - 1) v = Math.min(v, buf[i + res + 1] + dDiag);
        if (x > 0 && y < res - 1) v = Math.min(v, buf[i + res - 1] + dDiag);
        buf[i] = v;
      }
    }
  };

  runChamfer(distLand);
  runChamfer(distBank);

  const data = new Uint8Array(res * res * 4);
  for (let i = 0; i < res * res; i++) {
    const r = Math.max(0, Math.min(255, Math.round((distLand[i] / 5.5) * 255)));
    const g = Math.max(0, Math.min(255, Math.round((distBank[i] / 1.15) * 255)));
    const b = Math.max(0, Math.min(255, Math.round((streamDepth[i] / 0.44) * 255)));
    data[i * 4 + 0] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, pad, spanW, spanD };
}

/**
 * Builds ONE single seamless shared-vertex water mesh covering all river, pond, and over-river
 * bridge cells (with a 2-tile skirt tucked beneath the curved banks so meandering river bends never clip).
 * Zero overlapping quads = ZERO cyan tile grid lines!
 */
function buildMergedInlandWaterGeometry(
  grid: TileGrid,
  targetElevation: number,
  isBridgeOverRiver: (x: number, z: number) => boolean
): THREE.BufferGeometry | null {
  const active = new Set<string>();
  const addTile = (x: number, z: number) => {
    if (x >= 0 && z >= 0 && x < grid.width && z < grid.depth) active.add(`${x},${z}`);
  };

  for (const c of grid.tiles) {
    const isWater = c.kind === 'river' || c.kind === 'pond' || (c.kind === 'bridge' && isBridgeOverRiver(c.x, c.z));
    if (!isWater) continue;
    const elev = c.kind === 'bridge' ? 0 : c.elevation;
    if (Math.abs(elev - targetElevation) > 0.2) continue;
    // Generous 2-tile skirt along meandering bends; clipped invisibly underneath sculpted dry banks!
    const skirt = targetElevation < 0.5 ? 2 : 1;
    for (let dz = -skirt; dz <= skirt; dz++) {
      for (let dx = -skirt; dx <= skirt; dx++) {
        const nx = c.x + dx, nz = c.z + dz;
        if (targetElevation < 0.5 && (nx <= 0 || nx >= grid.width - 1 || nz <= 0 || nz >= grid.depth - 1)) continue;
        addTile(nx, nz);
      }
    }
  }

  if (active.size === 0) return null;

  const sub = 3; // 0.33m continuous smooth sub-grid with deduplicated shared vertices (zero overlap!)
  const y = targetElevation - 0.10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const vertIndex = new Map<number, number>();
  const rowStride = grid.width * sub + 1;

  const getOrCreateVert = (gx: number, gz: number): number => {
    const k = gz * rowStride + gx;
    const existing = vertIndex.get(k);
    if (existing !== undefined) return existing;
    const idx = positions.length / 3;
    const wx = gx / sub;
    const wz = gz / sub;
    positions.push(wx, y, wz);
    uvs.push(wx / grid.width, wz / grid.depth);
    vertIndex.set(k, idx);
    return idx;
  };

  for (const key of active) {
    const [tx, tz] = key.split(',').map(Number);
    const gx0 = tx * sub;
    const gz0 = tz * sub;
    for (let iz = 0; iz < sub; iz++) {
      for (let ix = 0; ix < sub; ix++) {
        const a = getOrCreateVert(gx0 + ix, gz0 + iz);
        const b = getOrCreateVert(gx0 + ix + 1, gz0 + iz);
        const d = getOrCreateVert(gx0 + ix, gz0 + iz + 1);
        const e = getOrCreateVert(gx0 + ix + 1, gz0 + iz + 1);
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a lumpy, organic, hand-rolled needle-felted wool ball geometry
 * so foam puffs and chimney smoke read as tactile stop-motion cotton wool.
 */
function createFeltedPuffGeometry(radius = 0.2, detail = 2, lumpiness = 0.13): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const bump =
      Math.sin(n.x * 5.2 + n.y * 3.7) * 0.45 +
      Math.cos(n.y * 6.1 - n.z * 4.3) * 0.35 +
      Math.sin(n.z * 4.8 + n.x * 5.9) * 0.2;
    v.multiplyScalar(1 + bump * lumpiness);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Soft hand-rolled needle-felted mossy cliff boulder geometry (plump organic wool silhouette matching rock.glb!).
 */
function createFeltedBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.24, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const lump =
      Math.sin(n.x * 3.8 + n.z * 2.9) * 0.11 +
      Math.cos(n.y * 4.4 - n.x * 3.1) * 0.08 +
      Math.sin(n.z * 5.2 + n.y * 3.6) * 0.05;
    const yScale = v.y < 0 ? 0.58 : 0.84;
    v.set(v.x * (1.14 + lump), v.y * yScale * (1 + lump * 0.7), v.z * (0.98 + lump));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Subtle angular natural river stone geometry (matte rocky silhouette — NOT smooth colorful eggs!).
 */
function createNaturalRiverRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(0.15, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const facet = 1 + (Math.sin(v.x * 19 + v.z * 13) * 0.14);
    v.set(v.x * 1.18 * facet, v.y * 0.56, v.z * 0.94 * facet);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

const instPosTmp = new THREE.Vector3();
const instQuatTmp = new THREE.Quaternion();
const instEulerTmp = new THREE.Euler();
const instScaleTmp = new THREE.Vector3();
const instMatTmp = new THREE.Matrix4();
const IDENTITY_QUAT = new THREE.Quaternion();

let sharedRippleGeo: THREE.BufferGeometry | null = null;
let sharedGrassTuftGeo: THREE.BufferGeometry | null = null;
let sharedDaisyGeos: { stemGeo: THREE.BufferGeometry; petalGeo: THREE.BufferGeometry; centerGeo: THREE.BufferGeometry } | null = null;
let sharedCampfireGlowTex: THREE.CanvasTexture | null = null;
let sharedCampfireEmberGeo: THREE.BufferGeometry | null = null;
let sharedCampfireWispGeo: THREE.BufferGeometry | null = null;
let sharedChimneyPuffGeo: THREE.BufferGeometry | null = null;

function buildTrimmedOceanGeometry(grid: TileGrid, field: IslandTerrainField): THREE.BufferGeometry {
  const innerSpan = Math.max(grid.width, grid.depth) + 24;
  const segs = Math.max(grid.width, grid.depth) > 32 ? 72 : 56;
  const half = innerSpan * 0.5;
  const cx = grid.width * 0.5;
  const cz = grid.depth * 0.5;
  const step = innerSpan / segs;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const vertMap = new Map<number, number>();
  const rowStride = segs + 1;

  const isBuriedInland = (ix: number, iz: number): boolean => {
    const wx = cx - half + ix * step;
    const wz = cz - half + iz * step;
    if (wx < 1 || wz < 1 || wx > grid.width - 1 || wz > grid.depth - 1) return false;
    return field.sampleLand(wx, wz) > 0.88 && field.sampleHeight(wx, wz) > 0.14 && field.sampleStream(wx, wz) < 0.08;
  };

  const getVert = (ix: number, iz: number): number => {
    const k = iz * rowStride + ix;
    const ex = vertMap.get(k);
    if (ex !== undefined) return ex;
    const idx = positions.length / 3;
    const wx = cx - half + ix * step;
    const wz = cz - half + iz * step;
    positions.push(wx, -0.14, wz);
    uvs.push(ix / segs, iz / segs);
    vertMap.set(k, idx);
    return idx;
  };

  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      // Skip quads completely buried underneath dry opaque island land (~50% fewer ocean vertices!)
      if (isBuriedInland(ix, iz) && isBuriedInland(ix + 1, iz) && isBuriedInland(ix, iz + 1) && isBuriedInland(ix + 1, iz + 1)) {
        continue;
      }
      const a = getVert(ix, iz);
      const b = getVert(ix + 1, iz);
      const c = getVert(ix, iz + 1);
      const d = getVert(ix + 1, iz + 1);
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const SHARED_NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float voronoiCaustic(vec2 p, float t) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float md = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        float h = hash21(n + g);
        vec2 o = 0.5 + 0.38 * sin(t * 1.15 + 6.2831 * vec2(h, fract(h * 17.3)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) { md2 = md; md = d; }
        else if (d < md2) { md2 = d; }
      }
    }
    // Fast squared-distance ridge avoids 2x sqrt() per fragment while preserving crisp caustic webs!
    return clamp(1.0 - smoothstep(0.025, 0.34, md2 - md), 0.0, 1.0);
  }

  float sparkleGrid(vec2 uv, float t, float density) {
    vec2 gv = floor(uv);
    vec2 lv = fract(uv) - 0.5;
    float rnd = hash21(gv);
    if (rnd < density) return 0.0;
    float phase = fract(t * (0.45 + rnd * 0.55) + rnd * 11.7);
    float sPulse = max(sin(phase * 3.14159265), 0.0);
    float pulse = sPulse * sPulse * sPulse;
    vec2 offset = (vec2(hash21(gv + 3.1), hash21(gv + 7.4)) - 0.5) * 0.42;
    vec2 d = lv - offset;
    float core = smoothstep(0.11, 0.0, length(d));
    float crossX = smoothstep(0.032, 0.0, abs(d.y)) * smoothstep(0.24, 0.0, abs(d.x));
    float crossY = smoothstep(0.032, 0.0, abs(d.x)) * smoothstep(0.24, 0.0, abs(d.y));
    return clamp(core + (crossX + crossY) * 0.85, 0.0, 1.0) * pulse;
  }
`;

/**
 * Builds the sparkling, crystal-clear stop-motion water system dynamically synced to the
 * organic sculpted island coastline (`IslandTerrainField`) for ANY 32x32 or 64x64 island!
 */
export function buildStopMotionWater(world: ActiveWorldView, field: IslandTerrainField): StopMotionWaterHandle {
  const group = new THREE.Group();
  group.name = 'StopMotionWaterSystem';

  const grid = world.grid;
  const pal = BIOME_PALETTES[world.spec.biome];
  const { tex: shoreTex, pad, spanW, spanD } = buildOrganicWaterDistanceTexture(grid, field);

  const sharedUniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSunColor: { value: new THREE.Color('#fff6dc') },
    uSkyColor: { value: new THREE.Color('#8cd3f7') },
    uShoreTex: { value: shoreTex },
    uGridPad: { value: pad },
    uGridSpan: { value: new THREE.Vector2(spanW, spanD) },
    uGridSize: { value: new THREE.Vector2(grid.width, grid.depth) },
    uWaterShallow: { value: new THREE.Color(pal.waterShallow) },
    uWaterMid: { value: new THREE.Color(pal.waterMid) },
    uWaterDeep: { value: new THREE.Color(pal.waterDeep) }
  };

  // 1. Ocean seafloor skirt extending far beyond the sculpted coastal shelf
  const seafloorMat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uShoreTex: sharedUniforms.uShoreTex,
      uNight: sharedUniforms.uNight,
      uGridPad: sharedUniforms.uGridPad,
      uGridSpan: sharedUniforms.uGridSpan
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShoreTex;
      uniform float uNight;
      uniform float uGridPad;
      uniform vec2 uGridSpan;
      varying vec3 vWorldPos;
      #include <fog_pars_fragment>
      ${SHARED_NOISE_GLSL}
      void main() {
        vec2 uv = (vWorldPos.xz + vec2(uGridPad)) / uGridSpan;
        float d = (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0)
          ? texture2D(uShoreTex, uv).r : 1.0;
        float grain = vnoise(vWorldPos.xz * 2.4) * 0.04;
        // Linear-space seabed colors so AgX + sRGB encoding renders rich coastal turquoise depths
        vec3 shallowSand = vec3(0.66, 0.44, 0.14) + grain;
        vec3 midTurq = vec3(0.014, 0.25, 0.44) + grain * 0.35;
        vec3 deepSea = vec3(0.004, 0.042, 0.17);
        vec3 col = mix(shallowSand, midTurq, smoothstep(0.05, 0.45, d));
        col = mix(col, deepSea, smoothstep(0.42, 0.92, d));
        col = mix(col, col * vec3(0.24, 0.36, 0.62), uNight * 0.74);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `
  });
  const seaSize = Math.max(grid.width, grid.depth) > 32 ? 230 : 170;
  const seafloor = new THREE.Mesh(new THREE.PlaneGeometry(seaSize, seaSize), seafloorMat);
  seafloor.rotation.x = -Math.PI / 2;
  seafloor.position.set(grid.width * 0.5, -0.64, grid.depth * 0.5);
  seafloor.receiveShadow = true;
  group.add(seafloor);

  // 2. Smooth continuous Ocean Surface with coastline-synced scalloped seafoam, warped caustics & sparkles
  const oceanMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...sharedUniforms
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.85 + uTime * 2.1 + wp.z * 0.45);
        float w2 = cos(wp.z * 0.95 - uTime * 1.7 + wp.x * 0.35);
        wp.y += (w1 * 0.55 + w2 * 0.45) * 0.026;
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform sampler2D uShoreTex;
      uniform float uGridPad;
      uniform vec2 uGridSpan;
      uniform vec2 uGridSize;
      uniform vec3 uWaterShallow;
      uniform vec3 uWaterMid;
      uniform vec3 uWaterDeep;
      varying vec3 vWorldPos;
      #include <fog_pars_fragment>
      ${SHARED_NOISE_GLSL}

      void main() {
        vec2 suv = (vWorldPos.xz + vec2(uGridPad)) / uGridSpan;
        vec3 sd = (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0)
          ? texture2D(uShoreTex, suv).rgb : vec3(1.0, 0.0, 0.0);
        float dNorm = sd.r;

        // Smoothly yield inside inland river channels so ocean & river mouth blend seamlessly with zero double-blend!
        float riverMask = smoothstep(0.02, 0.16, sd.b) * (1.0 - smoothstep(0.0, 0.11, dNorm));
        if (riverMask > 0.98) {
          discard;
        }

        float ripple1 = vnoise(vWorldPos.xz * 0.95 + vec2(uTime * 0.42, uTime * 0.28));
        float ripple2 = vnoise(vWorldPos.xz * 1.9 - vec2(uTime * 0.35, -uTime * 0.48));
        vec2 warp = vec2(ripple1 - 0.5, ripple2 - 0.5) * 0.65;
        float causticsA = voronoiCaustic(vWorldPos.xz * 1.12 + warp + vec2(uTime * 0.20, -uTime * 0.14), uTime);
        float causticsB = dNorm < 0.62
          ? voronoiCaustic(vWorldPos.xz * 1.85 - warp * 0.7 - vec2(uTime * 0.15, uTime * 0.18), uTime * 1.15)
          : causticsA * 0.65;
        float caustics = causticsA * 0.65 + causticsB * 0.35;

        vec3 shallowNight = vec3(0.024, 0.145, 0.32);
        vec3 midNight     = vec3(0.010, 0.062, 0.20);
        vec3 deepNight    = vec3(0.004, 0.022, 0.09);

        vec3 cShallow = mix(uWaterShallow, shallowNight, uNight);
        vec3 cMid     = mix(uWaterMid, midNight, uNight);
        vec3 cDeep    = mix(uWaterDeep, deepNight, uNight);

        vec3 waterCol = mix(cShallow, cMid, smoothstep(0.08, 0.42, dNorm));
        waterCol = mix(waterCol, cDeep, smoothstep(0.38, 0.90, dNorm));

        float waveBand = floor((ripple1 * 0.6 + ripple2 * 0.4) * 5.0) / 5.0;
        waterCol += vec3(0.012, 0.036, 0.052) * (waveBand - 0.45) * (1.0 - uNight * 0.45);

        float causticVis = caustics * mix(0.28, 0.12, smoothstep(0.12, 0.85, dNorm));
        waterCol += mix(vec3(0.09, 0.76, 0.94), vec3(0.14, 0.42, 0.82), uNight) * causticVis;

        // Organic scalloped stop-motion white seafoam hugging every natural cove & sandy headland!
        float scallop = sin((vWorldPos.x + vWorldPos.z) * 1.65 + uTime * 1.3) * 0.015
                      + (ripple1 - 0.5) * 0.065
                      + (ripple2 - 0.5) * 0.028;
        float lap = sin(uTime * 2.1 - dNorm * 16.0) * 0.015;
        float dWavy = dNorm + scallop;
        float foamEdge1 = 1.0 - smoothstep(0.008, 0.042, abs(dWavy + lap - 0.032));
        float foamEdge2 = (1.0 - smoothstep(0.006, 0.032, abs(dWavy - lap - 0.115))) * 0.70;
        float shoreHaze = (1.0 - smoothstep(0.0, 0.036, dWavy)) * 0.68;
        float foam = smoothstep(0.36, 0.60, max(max(foamEdge1, foamEdge2), shoreHaze));
        vec3 foamCol = mix(vec3(0.84, 0.83, 0.79), vec3(0.46, 0.58, 0.78), uNight * 0.68);
        waterCol = mix(waterCol, foamCol, foam * 0.88);

        // Keep diffuse water & foam strictly below HDR bloom threshold; only crisp diamond sun glints kiss >1.0!
        waterCol = min(waterCol, vec3(0.90));

        float sp1 = sparkleGrid(vWorldPos.xz * 0.82 + vec2(uTime * 0.12, -uTime * 0.08), uTime, 0.73);
        float sp2 = sparkleGrid(vWorldPos.xz * 1.42 - vec2(uTime * 0.15, uTime * 0.11), uTime + 2.3, 0.81);
        float sparkle = clamp(sp1 + sp2 * 0.85, 0.0, 1.0);
        vec3 glintCol = mix(vec3(1.0, 0.98, 0.86) * uSunColor, vec3(0.82, 0.90, 1.0), uNight);
        waterCol += glintCol * sparkle * mix(0.85, 0.58, uNight);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(max(1.0 - clamp(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 0.0001), 3.0);
        waterCol = mix(waterCol, uSkyColor * mix(0.88, 0.68, uNight), fresnel * 0.14);

        float alpha = mix(0.42, 0.90, smoothstep(0.04, 0.76, dNorm));
        alpha = max(alpha, foam * 0.92);
        alpha = max(alpha, sparkle * 0.94);
        alpha *= (1.0 - riverMask);

        gl_FragColor = vec4(waterCol, alpha);
        #include <fog_fragment>
      }
    `
  });

  const innerSpan = Math.max(grid.width, grid.depth) + 24;
  const oceanInnerGeo = buildTrimmedOceanGeometry(grid, field);
  const oceanInner = new THREE.Mesh(oceanInnerGeo, oceanMat);
  oceanInner.renderOrder = 2;
  group.add(oceanInner);

  const oceanOuterGeo = new THREE.RingGeometry(innerSpan * 0.49, 130, 56, 3);
  const oceanOuter = new THREE.Mesh(oceanOuterGeo, oceanMat);
  oceanOuter.rotation.x = -Math.PI / 2;
  oceanOuter.position.set(grid.width * 0.5, -0.145, grid.depth * 0.5);
  oceanOuter.renderOrder = 1;
  group.add(oceanOuter);

  // 3. Merged Continuous River & Pond Water Sheets tucked seamlessly beneath curved banks
  const bridgeWaterSet = new Set<string>();
  for (const br of world.bridges) {
    for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= 0; dx++) bridgeWaterSet.add(`${br.x + dx},${br.z + dz}`);
  }
  const isBridgeOverRiver = (x: number, z: number) => bridgeWaterSet.has(`${x},${z}`);

  const makeStreamMat = (isUpper: boolean) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        ...sharedUniforms,
        uIsUpper: { value: isUpper ? 1.0 : 0.0 }
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        #include <fog_pars_vertex>
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float w1 = sin(wp.z * 2.2 - uTime * 3.2 + wp.x * 1.1);
          float w2 = cos(wp.x * 1.9 + wp.z * 1.4 - uTime * 2.4);
          wp.y += (w1 * 0.6 + w2 * 0.4) * 0.014;
          vWorldPos = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNight;
        uniform vec3 uSunColor;
        uniform vec3 uSkyColor;
        uniform sampler2D uShoreTex;
        uniform float uGridPad;
        uniform vec2 uGridSpan;
        uniform vec3 uWaterShallow;
        uniform vec3 uWaterMid;
        uniform vec3 uWaterDeep;
        uniform float uIsUpper;
        varying vec3 vWorldPos;
        #include <fog_pars_fragment>
        ${SHARED_NOISE_GLSL}

        void main() {
          vec2 suv = (vWorldPos.xz + vec2(uGridPad)) / uGridSpan;
          vec3 sd = (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0)
            ? texture2D(uShoreTex, suv).rgb : vec3(1.0, 0.0, 0.0);
          float oceanDist = sd.r;
          float bankDist = sd.g;
          float depthNorm = sd.b;

          // Fade smoothly into the ocean at the river mouth so estuary transitions seamlessly!
          float estuaryFade = uIsUpper > 0.5 ? 1.0 : (1.0 - smoothstep(0.015, 0.12, oceanDist));
          if (estuaryFade < 0.01 || depthNorm < 0.005) {
            discard;
          }

          // Flowing organic domain-warped water motion (same sparkling craft as the ocean!)
          float flow = uIsUpper > 0.5 ? 0.0 : uTime * 1.18;
          float r1 = vnoise(vec2(vWorldPos.x * 1.25, vWorldPos.z * 0.95 - flow * 0.72) + vec2(sin(uTime * 0.4) * 0.18, 0.0));
          float r2 = vnoise(vec2(vWorldPos.x * 2.35 + 3.1, vWorldPos.z * 1.65 - flow * 1.05));
          vec2 warp = vec2(r1 - 0.5, r2 - 0.5) * 0.52;

          vec2 cUvA = uIsUpper > 0.5
            ? vWorldPos.xz * 1.25 + warp + vec2(sin(uTime * 0.5) * 0.16, cos(uTime * 0.45) * 0.16)
            : vec2(vWorldPos.x * 1.32, vWorldPos.z * 0.92 - flow) + warp;
          vec2 cUvB = uIsUpper > 0.5
            ? vWorldPos.xz * 2.05 - warp * 0.65
            : vec2(vWorldPos.x * 2.15, vWorldPos.z * 1.48 - flow * 1.32) - warp * 0.6;

          float caustics = voronoiCaustic(cUvA, uTime) * 0.62 + voronoiCaustic(cUvB, uTime * 1.12) * 0.38;

          // Rich flowing turquoise depth gradient from crystal-clear shallow bank to deep mid-stream (linear space)
          float midFactor = clamp(bankDist * 0.65 + depthNorm * 0.45, 0.0, 1.0);
          vec3 cShallow = mix(uWaterShallow, vec3(0.024, 0.15, 0.34), uNight);
          vec3 cMid     = mix(uWaterMid,     vec3(0.011, 0.072, 0.22), uNight);
          vec3 cDeep    = mix(uWaterDeep,    vec3(0.005, 0.028, 0.11), uNight);

          vec3 col = mix(cShallow, cMid, smoothstep(0.08, 0.58, midFactor));
          col = mix(col, cDeep, smoothstep(0.55, 1.0, midFactor) * 0.42);

          // Quantized stop-motion current ripples & silky downstream flow ribbons
          float waveBand = floor((r1 * 0.58 + r2 * 0.42) * 5.0) / 5.0;
          col += vec3(0.012, 0.036, 0.052) * (waveBand - 0.45) * (1.0 - uNight * 0.45);

          float streak = vnoise(vec2(vWorldPos.x * 3.1 + (r1 - 0.5) * 0.8, vWorldPos.z * 0.85 - flow * 1.65));
          float ribbon = smoothstep(0.62, 0.86, streak) * smoothstep(0.15, 0.55, bankDist) * (1.0 - uIsUpper * 0.55);
          col += mix(vec3(0.09, 0.76, 0.94), vec3(0.12, 0.38, 0.78), uNight) * (caustics * 0.30 + ribbon * 0.18);

          // Delicate scalloped stop-motion lacy shoreline foam hugging EVERY natural river curve & cove!
          float scallop = (r1 - 0.5) * 0.14 + (r2 - 0.5) * 0.08 + sin(vWorldPos.z * 2.4 - flow * 1.3 + vWorldPos.x * 1.8) * 0.035;
          float dWavy = bankDist + scallop;
          float foamLine1 = 1.0 - smoothstep(0.015, 0.085, abs(dWavy - 0.075));
          float foamLine2 = (1.0 - smoothstep(0.012, 0.065, abs(dWavy - 0.19))) * 0.48;
          float shoreLap = (1.0 - smoothstep(0.0, 0.07, dWavy)) * 0.58;
          float foam = smoothstep(0.38, 0.66, max(max(foamLine1, foamLine2), shoreLap)) * smoothstep(0.01, 0.10, depthNorm);
          vec3 foamCol = mix(vec3(0.84, 0.83, 0.79), vec3(0.46, 0.58, 0.78), uNight * 0.68);
          col = mix(col, foamCol, foam * 0.82);
          col = min(col, vec3(0.90));

          // Dual-scale twinkling stop-motion diamond sparkles drifting downstream
          vec2 spUv1 = uIsUpper > 0.5 ? vWorldPos.xz * 1.05 : vec2(vWorldPos.x * 1.15, vWorldPos.z * 1.05 - flow * 0.55);
          vec2 spUv2 = uIsUpper > 0.5 ? vWorldPos.xz * 1.75 : vec2(vWorldPos.x * 1.80, vWorldPos.z * 1.55 - flow * 0.82);
          float sp = clamp(sparkleGrid(spUv1, uTime, 0.74) + sparkleGrid(spUv2, uTime + 1.9, 0.82) * 0.8, 0.0, 1.0);
          vec3 glintCol = mix(vec3(1.0, 0.98, 0.86) * uSunColor, vec3(0.82, 0.90, 1.0), uNight);
          col += glintCol * sp * mix(0.82, 0.56, uNight);

          // Subtle Fresnel sky reflection matching the ocean's crystal clarity
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(max(1.0 - clamp(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 0.0001), 3.0);
          col = mix(col, uSkyColor * mix(0.88, 0.68, uNight), fresnel * 0.12);

          // Silky feathered transparency where shallow water laps onto damp curved sandbanks
          float edgeFeather = smoothstep(0.01, 0.22, depthNorm);
          float alpha = mix(0.34, 0.72, smoothstep(0.05, 0.70, midFactor)) * edgeFeather;
          alpha = max(alpha, foam * 0.84 * edgeFeather);
          alpha = max(alpha, sp * 0.92 * edgeFeather);
          alpha *= estuaryFade;

          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }
      `
    });

  const lowerGeo = buildMergedInlandWaterGeometry(grid, 0, isBridgeOverRiver);
  if (lowerGeo) {
    const lowerMesh = new THREE.Mesh(lowerGeo, makeStreamMat(false));
    lowerMesh.renderOrder = 3;
    group.add(lowerMesh);
  }
  const upperGeo = buildMergedInlandWaterGeometry(grid, CLIFF_ELEVATION, () => false);
  if (upperGeo) {
    const upperMesh = new THREE.Mesh(upperGeo, makeStreamMat(true));
    upperMesh.renderOrder = 3;
    group.add(upperMesh);
  }

  // 4. Terrain-Aware Parabolic Stop-Motion Waterfalls + Mossy Boulders + Plunge Foam & Ripples
  const sampleCliffEnvelopeY = (wx: number, wz: number): number => {
    const d = 0.22;
    return Math.max(
      field.sampleHeight(wx, wz),
      field.sampleHeight(wx - d, wz),
      field.sampleHeight(wx + d, wz),
      field.sampleHeight(wx, wz - d),
      field.sampleHeight(wx, wz + d)
    );
  };

  const buildWaterfallCurtainGeometry = (wf: { x: number; z: number }): THREE.BufferGeometry => {
    const segX = 22;
    const segT = 32;
    const lipT = 0.28;
    const zStart = wf.z - 0.78;
    const zLip = wf.z - 0.04;
    const topY = CLIFF_ELEVATION + 0.065;
    const lipY = CLIFF_ELEVATION + 0.03;
    const totalDrop = lipY + 0.25; // Plunges cleanly below the -0.10 river waterline

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let it = 0; it <= segT; it++) {
      const t = it / segT;
      for (let ix = 0; ix <= segX; ix++) {
        const uX = ix / segX;
        const s = uX * 2 - 1; // -1..+1 across width
        let halfW: number;
        let wx: number;
        let wy: number;
        let wz: number;

        if (t <= lipT) {
          const a = t / lipT;
          const easeA = a * a * (3 - 2 * a);
          halfW = 0.66 + easeA * 0.22;
          wx = wf.x + s * halfW;
          // Rounded springhead back curve so the water emerges smoothly from its mossy stone niche
          wz = zStart + a * (zLip - zStart) + (s * s) * (1 - a) * 0.16;
          wy = topY - a * a * (topY - lipY);
          const envY = sampleCliffEnvelopeY(wx, wz);
          wy = Math.max(wy, envY + 0.068);
        } else {
          const u = (t - lipT) / (1 - lipT);
          halfW = 0.88 + u * 0.16;
          wx = wf.x + s * halfW;
          // Smooth C1 gravity-accelerated parabolic arc projecting cleanly clear of the sloped cliff wall
          const zArc = u * (1.44 - 0.42 * u); // 0 -> 1.02m forward from lip
          const sinArch = Math.sin(u * Math.PI);
          const belly = (1 - s * s) * 0.095 * sinArch;
          const flute = Math.cos(s * Math.PI * 3.0) * 0.022 * sinArch;
          // Gently tuck the outermost water ribbon back toward the framing cleft boulders
          const edgeWrap = -Math.max(0, Math.abs(s) - 0.72) * 0.16 * sinArch;
          wz = zLip + zArc + belly + flute + edgeWrap;
          wy = lipY - Math.pow(u, 1.72) * totalDrop;

          // Hard zero-clipping guarantee: push clear of sculpted earthen cliff & coarse terrain triangles
          if (u < 0.88) {
            let push = 0;
            while (wy < sampleCliffEnvelopeY(wx, wz) + 0.15 && push < 0.56) {
              wz += 0.04;
              push += 0.04;
            }
          }
        }

        positions.push(wx, wy, wz);
        uvs.push(uX, t);
      }
    }

    const stride = segX + 1;
    for (let it = 0; it < segT; it++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = it * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const waterfallMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...sharedUniforms
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec3 pos = position;
        float dropMask = smoothstep(0.24, 0.40, uv.y) * smoothstep(1.0, 0.86, uv.y);
        float rush = sin(uv.y * 14.0 - uTime * 6.8 + uv.x * 7.5) * 0.015
                   + cos(uv.x * 13.0 - uTime * 3.4 + uv.y * 6.0) * 0.008;
        pos += normal * rush * dropMask;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uWaterShallow;
      uniform vec3 uWaterMid;
      uniform vec3 uWaterDeep;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      #include <fog_pars_fragment>
      ${SHARED_NOISE_GLSL}

      void main() {
        float t = vUv.y; // 0.0 = mesa springhead, 0.28 = cliff crest lip, 1.0 = river plunge
        float xNorm = vUv.x;

        // Water accelerates smoothly as it tips over the mesa crest!
        float accel = mix(1.0, 1.85, smoothstep(0.18, 0.40, t));
        float flowT = t * mix(2.2, 3.6, smoothstep(0.20, 0.45, t)) - uTime * 2.55 * accel;

        // Organic scalloped edges so the cascade never reads as a flat rectangular card
        float edgeN = (vnoise(vec2(xNorm * 5.0, t * 4.5 - uTime * 2.4)) - 0.5) * 0.055;
        float sideDist = min(xNorm, 1.0 - xNorm) + edgeN;
        float sideTrim = smoothstep(0.0, 0.11, sideDist);
        float cArc = abs(xNorm - 0.5) * 1.9;
        float centerArc = cArc * cArc * 0.09;
        float topTrim = smoothstep(0.01, 0.12, t - centerArc + edgeN * 0.6);
        float botTrim = smoothstep(1.0, 0.90, t);
        float silhouette = sideTrim * topTrim * botTrim;
        if (silhouette < 0.01) discard;

        // Flowing biome-matched turquoise gradient + stop-motion cel wave bands (linear space)
        vec3 cShallow = mix(uWaterShallow, vec3(0.026, 0.16, 0.36), uNight);
        vec3 cMid     = mix(uWaterMid,     vec3(0.011, 0.075, 0.23), uNight);
        vec3 cDeep    = mix(uWaterDeep,    vec3(0.005, 0.030, 0.12), uNight);

        float wWarp = (vnoise(vec2(xNorm * 4.5, t * 3.0 - uTime * 1.9)) - 0.5) * 0.45;
        float streamA = vnoise(vec2(xNorm * 7.8 + wWarp, flowT * 0.95));
        float streamB = vnoise(vec2(xNorm * 15.5 - wWarp * 0.7 + 3.7, t * 4.9 - uTime * 5.6));
        float streamC = vnoise(vec2(xNorm * 24.0 + 7.1, t * 6.5 - uTime * 7.2));

        // Subtle turquoise caustics on the calm mesa spillway fading into aerated curtain streams
        float caust = voronoiCaustic(vec2(xNorm * 3.8 + wWarp * 0.5, t * 4.0 - uTime * 1.35), uTime)
                    * (1.0 - smoothstep(0.24, 0.46, t));

        float bodyDepth = smoothstep(0.05, 0.55, abs(xNorm - 0.5) * 1.1 + streamA * 0.55);
        vec3 col = mix(cShallow, cMid, mix(0.22, 0.62, smoothstep(0.22, 0.65, t) * bodyDepth));
        col = mix(col, cDeep, smoothstep(0.55, 0.92, streamA) * 0.18);

        // Quantized stop-motion shimmer bands echoing the ocean & river craft aesthetic
        float band = floor((streamA * 0.62 + streamB * 0.38) * 5.0) / 5.0;
        col += vec3(0.015, 0.042, 0.058) * (band - 0.44) * (1.0 - uNight * 0.45);
        col += mix(vec3(0.16, 0.80, 0.95), vec3(0.14, 0.42, 0.80), uNight) * caust * 0.30;

        // Multi-speed tumbling whitewater filaments + bubbly crest lip + frothy river plunge
        float streaks = smoothstep(0.45, 0.78, streamA * 0.52 + streamB * 0.34 + streamC * 0.14);
        float sideSpray = (1.0 - smoothstep(0.05, 0.24, sideDist)) * smoothstep(0.24, 0.48, t) * 0.42;
        float crestWave = (vnoise(vec2(xNorm * 8.5, uTime * 1.8)) - 0.5) * 0.055;
        float crestD = (t + crestWave - 0.29) / 0.080;
        float crestFoam = exp(-(crestD * crestD)) * (0.52 + streamB * 0.48);
        float plungeFoam = smoothstep(0.76, 0.95, t) * (0.68 + streamB * 0.36);
        float cascadeMask = smoothstep(0.20, 0.36, t);

        float foamMask = clamp(streaks * 0.64 * cascadeMask + sideSpray + crestFoam * 0.82 + plungeFoam * 0.92, 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.84, 0.835, 0.80), vec3(0.48, 0.60, 0.80), uNight * 0.66);
        col = mix(col, foamCol, foamMask);

        // Crisp sky Fresnel reflection & sunlit stop-motion diamond sparkles tumbling down the fall
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 wfNorm = vWorldNormal / max(length(vWorldNormal), 0.0001);
        float fresnel = pow(max(1.0 - clamp(dot(viewDir, wfNorm), 0.0, 1.0), 0.0001), 2.8);
        col = mix(col, uSkyColor * mix(0.88, 0.70, uNight), fresnel * 0.16);
        col = min(col, vec3(0.90));

        float sp1 = sparkleGrid(vec2(xNorm * 5.2, t * 4.6 - uTime * 2.4), uTime, 0.73);
        float sp2 = sparkleGrid(vec2(xNorm * 9.0 + 1.7, t * 7.0 - uTime * 3.6), uTime + 1.6, 0.80);
        float sp = clamp(sp1 + sp2 * 0.75, 0.0, 1.0);
        col += mix(vec3(1.0, 0.98, 0.86) * uSunColor, vec3(0.82, 0.90, 1.0), uNight) * sp * mix(0.80, 0.54, uNight);

        float alpha = mix(0.66, 0.95, foamMask);
        alpha = max(alpha, sp * 0.95) * silhouette;
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `
  });

  // Lacy bubbly whitewater plunge-pool foam blanket + expanding downstream foam ripples!
  const plungeRippleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...sharedUniforms
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = viewMatrix * (modelMatrix * vec4(position, 1.0));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunColor;
      uniform vec3 uWaterShallow;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      ${SHARED_NOISE_GLSL}
      void main() {
        // Local plane rotated -PI/2 around X: vUv.y = 1 is north (-Z, cliff), vUv.y = 0 is south (+Z, downstream)
        vec2 p = vUv * 2.0 - 1.0;
        // Center splash impact slightly north of plane center so bubbly trails flow generously downstream
        vec2 q = vec2(p.x * 0.96, (p.y - 0.16) * 0.92);
        float r = length(q);
        if (r > 1.05) discard;

        float ang = atan(q.y, q.x);
        float nFlow = vnoise(vec2(p.x * 3.8, p.y * 3.2 + uTime * 1.55));
        float wobble = (vnoise(vec2(ang * 2.4 + 3.0, r * 3.2 - uTime * 1.5)) - 0.5) * 0.095;
        float rw = r + wobble;

        // Cellular Voronoi bubble-lace web drifting outward & downstream (-q.y = downstream)
        vec2 bUvA = vec2(p.x * 5.2, p.y * 4.8 + uTime * 0.95) + vec2(nFlow - 0.5) * 0.35;
        vec2 bUvB = vec2(p.x * 9.5 + 2.3, p.y * 8.6 + uTime * 1.45);
        float webA = voronoiCaustic(bUvA, uTime * 1.35);
        float webB = voronoiCaustic(bUvB, uTime * 1.85);
        float bubbleLace = smoothstep(0.28, 0.72, webA * 0.65 + webB * 0.55);

        // Soft frothy heart along the curved waterfall entry bar + lacy bubbly skirt + concentric rings
        float barDist = length(vec2(q.x * 0.72, (q.y - 0.04) * 1.65)) + wobble * 0.65;
        float splashCore = (1.0 - smoothstep(0.10, 0.50, barDist));
        float lacySkirt = (1.0 - smoothstep(0.24, 0.88, rw)) * bubbleLace * 0.88;

        // Concentric scalloped foam ripples expanding smoothly downstream
        float ring1 = 1.0 - smoothstep(0.02, 0.085, abs(fract(rw * 1.55 - uTime * 0.62) - 0.5));
        float ring2 = (1.0 - smoothstep(0.018, 0.075, abs(fract(rw * 1.55 - uTime * 0.62 + 0.5) - 0.5))) * 0.62;
        float ripples = max(ring1, ring2) * smoothstep(0.18, 0.42, rw) * (1.0 - smoothstep(0.55, 0.98, r));

        // Gentle aqua-aerated glow under the bubbling splash
        float aquaHalo = (1.0 - smoothstep(0.18, 0.78, barDist)) * 0.42;
        float fadeOut = (1.0 - smoothstep(0.62, 1.0, r));
        float foamMask = clamp(max(max(splashCore * (0.72 + webB * 0.35), lacySkirt), ripples * 0.78) * fadeOut, 0.0, 1.0);
        float alpha = clamp(max(foamMask * 0.86, aquaHalo * fadeOut), 0.0, 0.92);
        if (alpha < 0.02) discard;

        vec3 aquaTint = mix(mix(uWaterShallow, vec3(0.55, 0.82, 0.90), 0.42), vec3(0.16, 0.42, 0.68), uNight * 0.65);
        vec3 foamWhite = mix(vec3(0.84, 0.85, 0.86), vec3(0.48, 0.60, 0.80), uNight * 0.62);
        vec3 col = min(mix(aquaTint, foamWhite, smoothstep(0.12, 0.68, foamMask)), vec3(0.90));

        float sp = sparkleGrid(vec2(p.x * 5.0, p.y * 5.0 + uTime * 1.2), uTime, 0.76) * fadeOut;
        col += mix(vec3(1.0, 0.99, 0.92) * uSunColor, vec3(0.90, 0.96, 1.0), uNight) * sp * mix(0.58, 0.42, uNight);
        alpha = max(alpha, sp * 0.92);

        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `
  });

  // Airy, backlit translucent froth cloud shader (GPU-Instanced! 22+ puffs per waterfall -> 1 single draw call!)
  const foamBillowGeo = new THREE.SphereGeometry(0.12, 12, 9);
  const foamBillowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: sharedUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec3 n = normalize(position);
        float w = sin(n.x * 6.0 + uTime * 3.8) * cos(n.z * 6.0 - uTime * 3.1) * 0.008;
        vec3 displaced = position + n * w;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(displaced, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunColor;
      uniform vec3 uWaterShallow;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      ${SHARED_NOISE_GLSL}
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.38, 0.86, 0.34));
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float ndl = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);

        vec3 aquaSub = mix(mix(uWaterShallow, vec3(0.86, 0.98, 1.0), 0.68), vec3(0.46, 0.68, 0.88), uNight * 0.68);
        vec3 pureFoam = mix(vec3(0.92, 0.92, 0.90), vec3(0.76, 0.84, 0.94), uNight * 0.62);
        float bubCell = voronoiCaustic(vWorldPos.xz * 7.5 + vec2(0.0, -uTime * 1.1), uTime * 1.4);
        vec3 col = mix(aquaSub, pureFoam, smoothstep(0.18, 0.82, ndl * 0.78 + bubCell * 0.32));

        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0001), 16.0);
        col += mix(uSunColor, vec3(0.92, 0.97, 1.0), uNight) * spec * 0.16;

        float softEdge = smoothstep(0.06, 0.62, ndv);
        float alpha = softEdge * mix(0.68, 0.86, smoothstep(0.2, 0.85, ndl + bubCell * 0.25));
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  // Crisp glossy translucent water-bubble shader (GPU-Instanced! 42+ bubbles & mist per waterfall -> 1 single draw call!)
  const bubblePopGeo = new THREE.SphereGeometry(0.06, 10, 8);
  const bubblePopMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: sharedUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform vec3 uSunColor;
      uniform vec3 uWaterShallow;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.35, 0.88, 0.32));
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float rim = pow(max(1.0 - ndv, 0.0001), 1.65);

        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0001), 28.0);
        float subSpec = pow(max(dot(N, normalize(vec3(-0.4, 0.6, 0.7) + V)), 0.0001), 14.0) * 0.35;

        vec3 innerAqua = mix(mix(uWaterShallow, vec3(0.82, 0.97, 1.0), 0.58), vec3(0.42, 0.66, 0.88), uNight * 0.65);
        vec3 rimWhite = mix(vec3(0.93, 0.93, 0.92), vec3(0.80, 0.88, 0.96), uNight * 0.58);
        vec3 col = mix(innerAqua, rimWhite, clamp(rim * 0.92 + 0.18, 0.0, 1.0));
        col += mix(vec3(1.0, 0.995, 0.95) * uSunColor, vec3(0.95, 0.98, 1.0), uNight) * (spec * 0.62 + subSpec * 0.45);

        float alpha = clamp(0.24 + rim * 0.68 + spec * 0.95, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const wfBoulderGeo = createFeltedBoulderGeometry();
  const wfBoulderMat = new THREE.MeshPhysicalMaterial({
    color: '#8f8980',
    roughness: 0.96,
    metalness: 0.0,
    sheen: 0.34,
    sheenRoughness: 0.88,
    sheenColor: new THREE.Color('#cfc9be')
  });
  const wfMossGeo = createFeltedPuffGeometry(0.18, 2, 0.15);
  const wfMossMat = new THREE.MeshPhysicalMaterial({
    color: pal.grassA,
    roughness: 0.95,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.84,
    sheenColor: new THREE.Color(pal.grassB)
  });

  interface FoamAnimEntry { bx: number; by: number; bz: number; baseScale: number; phase: number; speed: number; isLip: boolean; }
  interface BubbleAnimEntry { bx: number; by: number; bz: number; baseScale: number; phase: number; speed: number; isMist: boolean; }
  const foamEntries: FoamAnimEntry[] = [];
  const bubbleEntries: BubbleAnimEntry[] = [];
  const boulderMatrices: THREE.Matrix4[] = [];
  const mossMatrices: THREE.Matrix4[] = [];

  const plungeRippleGeo = new THREE.PlaneGeometry(3.6, 3.2);
  plungeRippleGeo.rotateX(-Math.PI / 2);

  for (const wf of world.waterfalls) {
    // Sculpted terrain-aware parabolic waterfall curtain (zero cliff clipping!)
    const fallMesh = new THREE.Mesh(buildWaterfallCurtainGeometry(wf), waterfallMat);
    fallMesh.renderOrder = 5;
    group.add(fallMesh);

    // Bubbly lacy foam blanket + expanding downstream plunge-pool ripple sheet on the river surface
    const rippleMesh = new THREE.Mesh(plungeRippleGeo, plungeRippleMat);
    rippleMesh.position.set(wf.x, -0.068, wf.z + 1.24);
    rippleMesh.renderOrder = 4;
    group.add(rippleMesh);

    // Asymmetric plump needle-felted boulders cradling both sides of the spillway & cliff cleft (instanced!)
    const cleftBoulders = [
      { dx: -0.78, dz: -0.84, sx: 1.05, sy: 0.72, sz: 0.95, yOff: 0.01, moss: true, river: false },
      { dx: -1.00, dz: -0.34, sx: 1.48, sy: 1.12, sz: 1.32, yOff: 0.02, moss: true, river: false },
      { dx: -1.10, dz: 0.18, sx: 1.56, sy: 1.45, sz: 1.38, yOff: 0.05, moss: false, river: false },
      { dx: -1.20, dz: 0.78, sx: 1.46, sy: 0.96, sz: 1.28, yOff: 0.02, moss: true, river: false },
      { dx: -1.04, dz: 1.26, sx: 0.92, sy: 0.60, sz: 0.86, yOff: -0.14, moss: false, river: true },
      { dx: 0.84, dz: -0.78, sx: 1.22, sy: 0.84, sz: 1.08, yOff: 0.01, moss: true, river: false },
      { dx: 1.04, dz: -0.26, sx: 1.34, sy: 1.02, sz: 1.24, yOff: 0.02, moss: true, river: false },
      { dx: 1.08, dz: 0.24, sx: 1.64, sy: 1.52, sz: 1.42, yOff: 0.05, moss: false, river: false },
      { dx: 1.24, dz: 0.84, sx: 1.32, sy: 0.88, sz: 1.18, yOff: 0.02, moss: true, river: false },
      { dx: 0.96, dz: 1.18, sx: 1.04, sy: 0.66, sz: 0.94, yOff: -0.14, moss: false, river: true },
      { dx: -0.34, dz: -0.90, sx: 1.18, sy: 0.66, sz: 0.92, yOff: -0.01, moss: true, river: false },
      { dx: 0.16, dz: -0.94, sx: 1.04, sy: 0.60, sz: 0.88, yOff: -0.01, moss: false, river: false },
      { dx: 0.56, dz: -0.88, sx: 0.88, sy: 0.54, sz: 0.80, yOff: -0.01, moss: true, river: false }
    ];
    cleftBoulders.forEach((rs, idx) => {
      const bx = wf.x + rs.dx + (hash2D(wf.x + idx * 7, wf.z + idx * 3) - 0.5) * 0.05;
      const bz = wf.z + rs.dz + (hash2D(wf.x + idx * 5, wf.z + idx * 13) - 0.5) * 0.05;
      const groundY = rs.river ? -0.14 : Math.max(-0.10, field.sampleHeight(bx, bz) + rs.yOff);
      instPosTmp.set(bx, groundY, bz);
      instEulerTmp.set((hash2D(idx, 3) - 0.5) * 0.22, hash2D(idx * 9, wf.x) * Math.PI * 2, (hash2D(7, idx) - 0.5) * 0.22);
      instQuatTmp.setFromEuler(instEulerTmp);
      instScaleTmp.set(rs.sx, rs.sy, rs.sz);
      boulderMatrices.push(new THREE.Matrix4().compose(instPosTmp, instQuatTmp, instScaleTmp));

      if (rs.moss) {
        instPosTmp.set(bx, groundY + rs.sy * 0.125, bz);
        instEulerTmp.set(0, hash2D(idx * 3, 19) * Math.PI * 2, 0);
        instQuatTmp.setFromEuler(instEulerTmp);
        instScaleTmp.set(rs.sx * 0.86, rs.sy * 0.36, rs.sz * 0.82);
        mossMatrices.push(new THREE.Matrix4().compose(instPosTmp, instQuatTmp, instScaleTmp));
      }
    });

    // 16 airy translucent seafoam froth billows + 6 lip clusters (all batched into ONE InstancedMesh!)
    for (let i = 0; i < 16; i++) {
      const u = (i / 15) * 2 - 1;
      const isOuter = i % 3 === 0;
      const bx = wf.x + u * (isOuter ? 0.98 : 0.86) + (hash2D(i + wf.x, 7) - 0.5) * 0.14;
      const arcZ = (1 - u * u) * 0.22 + (isOuter ? 0.14 : 0.0);
      const bz = wf.z + 0.86 + arcZ + (hash2D(i + wf.z, 19) - 0.5) * 0.14;
      const by = -0.095 + (hash2D(i, 3) - 0.5) * 0.025;
      const baseScale = (isOuter ? 0.72 : 0.92) + hash2D(i, 11) * 0.42;
      foamEntries.push({ bx, by, bz, baseScale, phase: i * 0.83, speed: 3.0 + (i % 3) * 0.55, isLip: false });
    }
    const lipClusters = [
      { dx: -0.76, dz: -0.05, sc: 0.56 }, { dx: -0.58, dz: 0.02, sc: 0.42 }, { dx: -0.28, dz: 0.05, sc: 0.34 },
      { dx: 0.24, dz: 0.04, sc: 0.36 }, { dx: 0.56, dz: 0.01, sc: 0.46 }, { dx: 0.74, dz: -0.04, sc: 0.58 }
    ];
    lipClusters.forEach((lc, i) => {
      foamEntries.push({ bx: wf.x + lc.dx, by: CLIFF_ELEVATION - 0.015, bz: wf.z + lc.dz, baseScale: lc.sc, phase: i * 1.37, speed: 3.6 + (i % 2) * 0.5, isLip: true });
    });

    // 30 water bubbles + 12 spray droplets (all batched into ONE InstancedMesh!)
    for (let i = 0; i < 30; i++) {
      const r1 = hash2D(i * 13 + wf.x, wf.z * 7 + i);
      const r2 = hash2D(i * 19 + wf.z, wf.x * 11 + i);
      const u = r1 * 2 - 1;
      const bx = wf.x + u * 1.02;
      const bz = wf.z + 0.82 + (1 - u * u) * 0.28 + r2 * 0.62;
      const by = -0.075 + hash2D(i, 29) * 0.055;
      const baseScale = 0.42 + Math.pow(hash2D(i * 5, 17), 1.4) * 0.95;
      bubbleEntries.push({ bx, by, bz, baseScale, phase: hash2D(i, 41), speed: 0.65 + (i % 5) * 0.18, isMist: false });
    }
    for (let i = 0; i < 12; i++) {
      const u = (i / 11) * 2 - 1;
      const bx = wf.x + u * 0.92 + (hash2D(i * 5, wf.x) - 0.5) * 0.18;
      const bz = wf.z + 0.94 + (1 - u * u) * 0.22;
      bubbleEntries.push({ bx, by: -0.03, bz, baseScale: 0.36 + (i % 3) * 0.16, phase: i / 12, speed: 0.85 + (i % 3) * 0.18, isMist: true });
    }
  }

  if (boulderMatrices.length > 0) {
    const boulderInst = new THREE.InstancedMesh(wfBoulderGeo, wfBoulderMat, boulderMatrices.length);
    boulderMatrices.forEach((m, i) => boulderInst.setMatrixAt(i, m));
    boulderInst.instanceMatrix.needsUpdate = true;
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;
    boulderInst.computeBoundingSphere();
    group.add(boulderInst);
  }
  if (mossMatrices.length > 0) {
    const mossInst = new THREE.InstancedMesh(wfMossGeo, wfMossMat, mossMatrices.length);
    mossMatrices.forEach((m, i) => mossInst.setMatrixAt(i, m));
    mossInst.instanceMatrix.needsUpdate = true;
    mossInst.receiveShadow = true;
    mossInst.computeBoundingSphere();
    group.add(mossInst);
  }

  let foamInst: THREE.InstancedMesh | null = null;
  if (foamEntries.length > 0) {
    foamInst = new THREE.InstancedMesh(foamBillowGeo, foamBillowMat, foamEntries.length);
    foamInst.renderOrder = 6;
    foamInst.frustumCulled = false;
    group.add(foamInst);
  }
  let bubbleInst: THREE.InstancedMesh | null = null;
  if (bubbleEntries.length > 0) {
    bubbleInst = new THREE.InstancedMesh(bubblePopGeo, bubblePopMat, bubbleEntries.length);
    bubbleInst.renderOrder = 7;
    bubbleInst.frustumCulled = false;
    group.add(bubbleInst);
  }

  // 5. Understated Natural Submerged River Stones (matte quiet granite grays — zero colorful egg look!)
  const pebbleGeo = createNaturalRiverRockGeometry();
  const pebbleMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0.0 });
  const rockPalette = ['#87837c', '#7c7872', '#918d86', '#837f78'];
  const pebbleData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; color: string }> = [];

  // Scatter natural river stones strictly inside the actual sculpted organic streambed (follows curved bends!)
  for (let tz = 1; tz < grid.depth - 1; tz++) {
    for (let tx = 1; tx < grid.width - 1; tx++) {
      const count = 2;
      for (let i = 0; i < count; i++) {
        const r1 = hash2D(tx * 17 + i * 11, tz * 23 + i * 7);
        const r2 = hash2D(tx * 31 + i * 5, tz * 19 + i * 13);
        const wx = tx + 0.12 + r1 * 0.76;
        const wz = tz + 0.12 + r2 * 0.76;
        if (field.sampleStream(wx, wz) < 0.44) continue;
        const wHab = field.sampleWaterHabitat(wx, wz);
        if (wHab !== 'river' && wHab !== 'pond') continue;
        if (field.sampleHeight(wx, wz) >= field.sampleWaterSurfaceY(wx, wz) - 0.10) continue;
        if (hash2D(tx * 5 + i * 13, tz * 7 + i * 3) > 0.68) continue;
        const s = 0.52 + hash2D(tx + i, tz * 3) * 0.65;
        pebbleData.push({
          x: wx,
          y: field.sampleHeight(wx, wz) + 0.02,
          z: wz,
          sx: s * (0.9 + r1 * 0.3),
          sy: s * 0.72,
          sz: s * (0.9 + r2 * 0.3),
          ry: r1 * Math.PI * 2,
          color: rockPalette[(tx + tz + i) % rockPalette.length]
        });
      }
    }
  }

  if (pebbleData.length > 0) {
    const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleData.length);
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    pebbleData.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      pebbleMesh.setMatrixAt(idx, dummy.matrix);
      pebbleMesh.setColorAt(idx, cTmp.set(p.color));
    });
    pebbleMesh.instanceMatrix.needsUpdate = true;
    if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
    pebbleMesh.receiveShadow = true;
    group.add(pebbleMesh);
  }

  return {
    group,
    applyFeltTextures: (mottle, normal) => {
      let changed = false;
      if (mottle && pebbleMat.map !== mottle) {
        pebbleMat.map = mottle;
        wfBoulderMat.map = mottle;
        wfMossMat.map = mottle;
        changed = true;
      }
      if (normal && pebbleMat.normalMap !== normal) {
        pebbleMat.normalMap = normal; pebbleMat.normalScale.set(0.45, 0.45);
        wfBoulderMat.normalMap = normal; wfBoulderMat.normalScale.set(0.55, 0.55);
        wfMossMat.normalMap = normal; wfMossMat.normalScale.set(0.70, 0.70);
        changed = true;
      }
      if (changed) {
        pebbleMat.needsUpdate = true;
        wfBoulderMat.needsUpdate = true;
        wfMossMat.needsUpdate = true;
      }
    },
    update: (time, night, sunColor, skyColor, focusX, focusZ) => {
      const tAnim = time;
      sharedUniforms.uTime.value = tAnim;
      sharedUniforms.uNight.value = night;
      sharedUniforms.uSunColor.value.copy(sunColor);
      sharedUniforms.uSkyColor.value.copy(skyColor);

      // Skip waterfall bubble/foam CPU updates & GPU draws when all waterfalls are far off-screen!
      let wfNear = true;
      if (focusX !== undefined && focusZ !== undefined && world.waterfalls.length > 0) {
        wfNear = false;
        for (let i = 0; i < world.waterfalls.length; i++) {
          const dx = world.waterfalls[i].x - focusX;
          const dz = world.waterfalls[i].z - focusZ;
          if (dx * dx + dz * dz < 30 * 30) { wfNear = true; break; }
        }
      }
      if (foamInst) foamInst.visible = wfNear;
      if (bubbleInst) bubbleInst.visible = wfNear;
      if (!wfNear) return;

      if (foamInst) {
        for (let i = 0; i < foamEntries.length; i++) {
          const p = foamEntries[i];
          const cyc = tAnim * p.speed + p.phase;
          const bounce = Math.sin(cyc);
          const swell = 0.86 + 0.24 * Math.sin(cyc * 1.15 + 0.7);
          const s = p.baseScale * swell;
          instPosTmp.set(
            p.bx + Math.sin(cyc * 0.6) * (p.isLip ? 0.02 : 0.05),
            p.by + Math.max(0, bounce) * (p.isLip ? 0.022 : 0.065),
            p.bz + Math.cos(cyc * 0.75) * (p.isLip ? 0.015 : 0.06)
          );
          instScaleTmp.set(
            s * (1.16 - bounce * 0.08),
            s * (p.isLip ? 0.48 : 0.64 + bounce * 0.10),
            s * (1.14 - bounce * 0.06)
          );
          instMatTmp.compose(instPosTmp, IDENTITY_QUAT, instScaleTmp);
          foamInst.setMatrixAt(i, instMatTmp);
        }
        foamInst.instanceMatrix.needsUpdate = true;
      }

      if (bubbleInst) {
        for (let i = 0; i < bubbleEntries.length; i++) {
          const p = bubbleEntries[i];
          const life = (tAnim * p.speed + p.phase) % 1;
          if (p.isMist) {
            const env = Math.sin(life * Math.PI);
            const s = Math.max(0.001, p.baseScale * env * 1.18);
            instPosTmp.set(
              p.bx + Math.sin(life * Math.PI * 2 + p.phase * 6.0) * 0.11,
              p.by + life * 0.44,
              p.bz + life * 0.28
            );
            instScaleTmp.setScalar(s);
          } else {
            const grow = Math.min(1, life / 0.18);
            const pop = life > 0.86 ? Math.max(0, 1 - (life - 0.86) / 0.14) : 1;
            const wobble = 1 + Math.sin(life * Math.PI * 5 + p.phase * 9) * 0.10;
            const s = Math.max(0.001, p.baseScale * grow * pop * wobble);
            instPosTmp.set(
              p.bx + Math.sin(life * Math.PI * 2 + p.phase * 8) * 0.07,
              p.by + Math.sin(life * Math.PI) * 0.055,
              p.bz + life * 0.34
            );
            instScaleTmp.set(s * 1.05, s * 0.88, s * 1.05);
          }
          instMatTmp.compose(instPosTmp, IDENTITY_QUAT, instScaleTmp);
          bubbleInst.setMatrixAt(i, instMatTmp);
        }
        bubbleInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: () => {
      shoreTex.dispose();
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry && !disposedGeos.has(m.geometry)) { disposedGeos.add(m.geometry); m.geometry.dispose(); }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !disposedMats.has(mat)) { disposedMats.add(mat); mat.dispose(); }
        }
        if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
      });
    }
  };
}

/**
 * Builds a plush 3D volumetric needle-felted wool grass tuft geometry (5 sculpted rounded 3D yarn shoots
 * with soft curved tips, UVs for felt normal/mottle textures, and root-to-tip vertex color shading!).
 */
function createFeltedWoolGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const shoots = [
    { angle: 0.12, bend: 0.095, h: 0.24, r: 0.044, ox: 0.0, oz: 0.0 },
    { angle: 1.38, bend: 0.125, h: 0.19, r: 0.040, ox: 0.048, oz: 0.030 },
    { angle: 2.65, bend: 0.115, h: 0.22, r: 0.042, ox: -0.044, oz: 0.036 },
    { angle: 3.92, bend: 0.120, h: 0.18, r: 0.038, ox: -0.035, oz: -0.044 },
    { angle: 5.15, bend: 0.105, h: 0.21, r: 0.041, ox: 0.042, oz: -0.036 }
  ];

  // Plump rounded needle-felted yarn rings + soft pillowy wool cap tip (smooth-shaded 4-sided 3-ring = 43% fewer tris, identical look!)
  const sides = 4;
  const rings = [
    { t: 0.0, rMul: 1.0, bMul: 0.0, shade: 0.84 },
    { t: 0.46, rMul: 0.98, bMul: 0.34, shade: 0.96 },
    { t: 0.88, rMul: 0.56, bMul: 0.86, shade: 1.05 }
  ];

  let vBase = 0;
  for (const s of shoots) {
    const dirX = Math.cos(s.angle);
    const dirZ = Math.sin(s.angle);

    for (let ri = 0; ri < rings.length; ri++) {
      const rg = rings[ri];
      const cx = s.ox + dirX * s.bend * rg.bMul;
      const cy = s.h * rg.t;
      const cz = s.oz + dirZ * s.bend * rg.bMul;
      const rad = s.r * rg.rMul;
      for (let si = 0; si < sides; si++) {
        const a = (si / sides) * Math.PI * 2 + s.angle;
        positions.push(cx + Math.cos(a) * rad, cy, cz + Math.sin(a) * rad);
        uvs.push(si / sides, rg.t * 1.4);
        colors.push(rg.shade, rg.shade, rg.shade);
      }
    }
    // Soft plump tip dome vertex
    positions.push(s.ox + dirX * s.bend, s.h, s.oz + dirZ * s.bend);
    uvs.push(0.5, 1.5);
    colors.push(1.06, 1.06, 1.06);

    // Connect rings
    for (let ri = 0; ri < rings.length - 1; ri++) {
      const r0 = vBase + ri * sides;
      const r1 = r0 + sides;
      for (let si = 0; si < sides; si++) {
        const next = (si + 1) % sides;
        indices.push(r0 + si, r0 + next, r1 + next, r0 + si, r1 + next, r1 + si);
      }
    }
    // Cap rounded wool tip
    const topRing = vBase + (rings.length - 1) * sides;
    const tipIdx = vBase + rings.length * sides;
    for (let si = 0; si < sides; si++) {
      const next = (si + 1) % sides;
      indices.push(topRing + si, topRing + next, tipIdx);
    }
    vBase += rings.length * sides + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function attachWindSwayShader(mat: THREE.MeshPhysicalMaterial, windUniform: { value: number }, amplitude = 0.08) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uWindAmp = { value: amplitude };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindAmp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec2 grassOrigin = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
         #else
           vec2 grassOrigin = vec2(0.0);
         #endif
         float hFactor = clamp(position.y / 0.23, 0.0, 1.4);
         float bend = hFactor * hFactor;
         float gust = sin(uWindTime * 2.1 + grassOrigin.x * 0.52 + grassOrigin.y * 0.34);
         float flutter = cos(uWindTime * 3.7 + grassOrigin.x * 1.1 - grassOrigin.y * 0.9) * 0.32;
         transformed.x += (gust + flutter) * uWindAmp * bend;
         transformed.z += (gust * 0.55 - flutter * 0.45) * uWindAmp * bend;
         transformed.y -= abs(gust) * uWindAmp * 0.14 * bend;`
      );
  };
  mat.customProgramCacheKey = () => `felt_wool_wind_${amplitude.toFixed(3)}`;
}

/**
 * Builds an adorable miniature 5-petal needle-felted daisy blossom with a butter-yellow
 * wool pom-pom center perched on a tiny green wool stem — unmistakable storybook flora!
 */
function createFeltedDaisyGeometry(): { stemGeo: THREE.BufferGeometry; petalGeo: THREE.BufferGeometry; centerGeo: THREE.BufferGeometry } {
  // Slim gently curved wool stem (open-ended 4-sided = 8 tris!)
  const stemGeo = new THREE.CylinderGeometry(0.014, 0.019, 0.21, 4, 1, true);
  stemGeo.translate(0, 0.105, 0);

  // 5 plump little rounded wool petals arranged radially at y=0.22 (5x4 smooth spheres = 2x fewer tris!)
  const pPos: number[] = [];
  const pNorm: number[] = [];
  const pUv: number[] = [];
  const pIdx: number[] = [];
  const basePetal = new THREE.SphereGeometry(0.044, 5, 4);
  basePetal.scale(0.85, 0.36, 1.38);
  const bp = basePetal.attributes.position as THREE.BufferAttribute;
  const bn = basePetal.attributes.normal as THREE.BufferAttribute;
  const buv = basePetal.attributes.uv as THREE.BufferAttribute;
  const bi = basePetal.index!;
  let vOff = 0;
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const ox = Math.sin(a) * 0.056;
    const oz = Math.cos(a) * 0.056;
    for (let i = 0; i < bp.count; i++) {
      const lx = bp.getX(i), ly = bp.getY(i), lz = bp.getZ(i);
      const rx = lx * ca + lz * sa;
      const rz = -lx * sa + lz * ca;
      pPos.push(rx + ox, ly + 0.215, rz + oz);
      const nx = bn.getX(i), ny = bn.getY(i), nz = bn.getZ(i);
      pNorm.push(nx * ca + nz * sa, ny, -nx * sa + nz * ca);
      pUv.push(buv.getX(i), buv.getY(i));
    }
    for (let i = 0; i < bi.count; i++) pIdx.push(bi.getX(i) + vOff);
    vOff += bp.count;
  }
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  petalGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNorm, 3));
  petalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
  petalGeo.setIndex(pIdx);

  // Plump sunny butter-yellow pom-pom button center
  const centerGeo = new THREE.SphereGeometry(0.038, 6, 4);
  centerGeo.scale(1.0, 0.65, 1.0);
  centerGeo.translate(0, 0.228, 0);

  return { stemGeo, petalGeo, centerGeo };
}

/**
 * Scatters plush 3D needle-felted wool grass wisps AND adorable swaying 5-petal felt daisies
 * organically across dry grassy meadows, tapering naturally where grass feathers into beaches.
 */
export function buildFeltMeadowFoliage(world: ActiveWorldView, field: IslandTerrainField): FeltMeadowHandle {
  const group = new THREE.Group();
  group.name = 'FeltMeadowFoliage';

  const windUniform = { value: 0 };
  const pal = BIOME_PALETTES[world.spec.biome];
  const grid = world.grid;

  const blocked = new Set<string>();
  if (world.isHome) {
    for (const b of ISLAND_BUILDINGS) {
      for (let x = b.originX; x < b.originX + b.width; x++) {
        for (let z = b.originZ; z < b.originZ + b.depth; z++) blocked.add(`${x},${z}`);
      }
      blocked.add(`${b.doorTile.x},${b.doorTile.z}`);
    }
    // Keep Home Island's Zen Garden combed ivory sand 100% free of meadow grass & daisies!
    for (let x = HOME_ZEN_GARDEN.originX; x < HOME_ZEN_GARDEN.originX + HOME_ZEN_GARDEN.width; x++) {
      for (let z = HOME_ZEN_GARDEN.originZ; z < HOME_ZEN_GARDEN.originZ + HOME_ZEN_GARDEN.depth; z++) {
        blocked.add(`${x},${z}`);
      }
    }
  }
  for (const r of world.ramps) {
    for (let dz = -1; dz <= 2; dz++) for (let dx = -1; dx <= 2; dx++) blocked.add(`${r.x + dx},${r.z + dz}`);
  }
  for (const br of world.bridges) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -2; dx <= 2; dx++) blocked.add(`${br.x + dx},${br.z + dz}`);
  }

  const tufts: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; color: string }> = [];
  const daisies: Array<{ x: number; y: number; z: number; scale: number; ry: number; tiltX: number; tiltZ: number; petalCol: string }> = [];
  const basePerTile = grid.width * grid.depth > 2500 ? 2 : 3;

  // Sample continuously across the island so tufts & daisies follow the organic feathered grass-to-sand boundary!
  for (let tz = 1; tz < grid.depth - 1; tz++) {
    for (let tx = 1; tx < grid.width - 1; tx++) {
      if (blocked.has(`${tx},${tz}`)) continue;

      const count = basePerTile + (hash2D(tx * 3.1, tz * 5.7) > 0.45 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const rx = hash2D(tx * 13 + i * 7, tz * 17 + i * 3);
        const rz = hash2D(tx * 29 + i * 11, tz * 23 + i * 5);
        const rs = hash2D(tx * 41 + i * 13, tz * 31 + i * 9);
        const wx = tx + 0.08 + rx * 0.84;
        const wz = tz + 0.08 + rz * 0.84;

        const landW = field.sampleLand(wx, wz);
        const grassW = field.sampleGrass(wx, wz);
        const streamW = field.sampleStream(wx, wz);
        const plazaW =
          tx >= 0 && tz >= 0
            ? field.plazaBuf[
                Math.max(0, Math.min(field.res - 1, Math.round(((wz + field.pad) / field.spanD) * (field.res - 1)))) * field.res +
                Math.max(0, Math.min(field.res - 1, Math.round(((wx + field.pad) / field.spanW) * (field.res - 1))))
              ]
            : 0;

        // Strictly keep felt grass tufts on dry land above ALL curved shorelines, riverbanks, and ponds!
        if (
          landW < 0.60 ||
          streamW > 0.16 ||
          plazaW > 0.22 ||
          grassW < 0.30 ||
          field.sampleWaterHabitat(wx, wz) !== null ||
          field.sampleLandClearance(wx, wz) < 0.10
        ) continue;
        // Thin out naturally near the sandy beach edge
        const edgeProb = Math.min(1, (grassW - 0.28) / 0.52);
        if (rs > edgeProb) continue;

        const wy = field.sampleHeight(wx, wz);
        // Never sprout below dry ground level or on steep cliff walls
        if (wy < -0.02 || (wy > 0.22 && wy < CLIFF_ELEVATION - 0.22)) continue;

        const edgeScale = 0.62 + 0.48 * edgeProb;
        const scale = (0.80 + rs * 0.46) * edgeScale;
        tufts.push({
          x: wx,
          y: wy - 0.015,
          z: wz,
          sx: scale * (0.96 + rx * 0.22),
          sy: scale * (0.88 + rz * 0.40),
          sz: scale * (0.96 + rz * 0.22),
          ry: rs * Math.PI * 2,
          color: pal.grassTufts[Math.floor(hash2D(wx * 5, wz * 7) * pal.grassTufts.length)]
        });

        // Scatter cozy clumps of miniature 5-petal felt daisies in lush inner meadows!
        if (i === 0 && grassW > 0.62 && hash2D(tx * 19.3, tz * 23.7) > (grid.width * grid.depth > 2500 ? 0.72 : 0.64)) {
          const patchCount = 2 + (hash2D(tx * 7.1, tz * 11.9) > 0.5 ? 1 : 0);
          const patchCol = pal.flowers[Math.floor(hash2D(tx * 3.7, tz * 9.3) * pal.flowers.length)];
          for (let f = 0; f < patchCount; f++) {
            const fa = hash2D(tx * 5 + f * 17, tz * 13 + f * 7) * Math.PI * 2;
            const fr = 0.09 + hash2D(tx * 11 + f * 3, tz * 19 + f * 5) * 0.22;
            const fx = wx + Math.cos(fa) * fr;
            const fz = wz + Math.sin(fa) * fr;
            if (field.sampleGrass(fx, fz) < 0.50 || field.sampleStream(fx, fz) > 0.12) continue;
            const fy = field.sampleHeight(fx, fz);
            if (fy < 0.0 || (fy > 0.22 && fy < CLIFF_ELEVATION - 0.22)) continue;
            daisies.push({
              x: fx,
              y: fy - 0.01,
              z: fz,
              scale: 0.85 + hash2D(fx * 9, fz * 11) * 0.45,
              ry: hash2D(fx * 13, fz * 5) * Math.PI * 2,
              tiltX: (hash2D(fx * 3, fz * 17) - 0.5) * 0.22,
              tiltZ: (hash2D(fx * 19, fz * 7) - 0.5) * 0.22,
              petalCol: f === 0 ? patchCol : pal.flowers[Math.floor(hash2D(fx * 7, fz * 3) * pal.flowers.length)]
            });
          }
        }
      }
    }
  }

  const grassMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    sheen: 0.86,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#fafee8')
  });
  attachWindSwayShader(grassMat, windUniform, 0.082);

  const daisyStemMat = new THREE.MeshPhysicalMaterial({
    color: '#5eb555',
    roughness: 0.93,
    metalness: 0.0,
    sheen: 0.75,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color('#d9f5c8')
  });
  const daisyPetalMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.92,
    sheenRoughness: 0.76,
    sheenColor: new THREE.Color('#fffdf5')
  });
  const daisyCenterMat = new THREE.MeshPhysicalMaterial({
    color: '#ffcf48',
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.88,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#fff4be')
  });
  attachWindSwayShader(daisyStemMat, windUniform, 0.075);
  attachWindSwayShader(daisyPetalMat, windUniform, 0.075);
  attachWindSwayShader(daisyCenterMat, windUniform, 0.075);

  // Partition grass tufts & daisies into spatial grid chunks (3x3 on 32x32, 4x4 on 64x64)
  // so Three.js automatically frustum-culls ~75-85% of off-screen meadow foliage every frame!
  const chunkGrid = Math.max(grid.width, grid.depth) > 32 ? 4 : 3;
  const totalChunks = chunkGrid * chunkGrid;
  const chunkIdxOf = (x: number, z: number) => {
    const cx = Math.max(0, Math.min(chunkGrid - 1, Math.floor((x / grid.width) * chunkGrid)));
    const cz = Math.max(0, Math.min(chunkGrid - 1, Math.floor((z / grid.depth) * chunkGrid)));
    return cz * chunkGrid + cx;
  };

  const grassInstRefs: THREE.InstancedMesh[] = [];
  const daisyInstRefs: THREE.InstancedMesh[] = [];

  if (tufts.length > 0) {
    sharedGrassTuftGeo ??= createFeltedWoolGrassTuftGeometry();
    const buckets: Array<typeof tufts> = Array.from({ length: totalChunks }, () => []);
    for (const t of tufts) buckets[chunkIdxOf(t.x, t.z)].push(t);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      const grassInst = new THREE.InstancedMesh(sharedGrassTuftGeo, grassMat, bucket.length);
      for (let i = 0; i < bucket.length; i++) {
        const t = bucket[i];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.set(t.sx, t.sy, t.sz);
        dummy.updateMatrix();
        grassInst.setMatrixAt(i, dummy.matrix);
        grassInst.setColorAt(i, col.set(t.color));
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      grassInst.castShadow = false;
      grassInst.receiveShadow = true;
      grassInst.computeBoundingSphere();
      if (grassInst.boundingSphere) grassInst.boundingSphere.radius += 0.35;
      grassInst.frustumCulled = true;
      group.add(grassInst);
      grassInstRefs.push(grassInst);
    }
  }

  if (daisies.length > 0) {
    sharedDaisyGeos ??= createFeltedDaisyGeometry();
    const { stemGeo, petalGeo, centerGeo } = sharedDaisyGeos;
    const buckets: Array<typeof daisies> = Array.from({ length: totalChunks }, () => []);
    for (const d of daisies) buckets[chunkIdxOf(d.x, d.z)].push(d);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      const stemInst = new THREE.InstancedMesh(stemGeo, daisyStemMat, bucket.length);
      const petalInst = new THREE.InstancedMesh(petalGeo, daisyPetalMat, bucket.length);
      const centerInst = new THREE.InstancedMesh(centerGeo, daisyCenterMat, bucket.length);
      for (let i = 0; i < bucket.length; i++) {
        const d = bucket[i];
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(d.tiltX, d.ry, d.tiltZ);
        dummy.scale.setScalar(d.scale);
        dummy.updateMatrix();
        stemInst.setMatrixAt(i, dummy.matrix);
        petalInst.setMatrixAt(i, dummy.matrix);
        centerInst.setMatrixAt(i, dummy.matrix);
        petalInst.setColorAt(i, col.set(d.petalCol));
      }
      stemInst.instanceMatrix.needsUpdate = true;
      petalInst.instanceMatrix.needsUpdate = true;
      centerInst.instanceMatrix.needsUpdate = true;
      if (petalInst.instanceColor) petalInst.instanceColor.needsUpdate = true;
      petalInst.receiveShadow = true;
      centerInst.receiveShadow = true;
      for (const im of [stemInst, petalInst, centerInst]) {
        im.computeBoundingSphere();
        if (im.boundingSphere) im.boundingSphere.radius += 0.35;
        im.frustumCulled = true;
      }
      group.add(stemInst, petalInst, centerInst);
      daisyInstRefs.push(stemInst, petalInst, centerInst);
    }
  }

  return {
    group,
    applyFeltTextures: (mottle, normal) => {
      let changed = false;
      for (const m of [grassMat, daisyPetalMat, daisyCenterMat]) {
        if (mottle && m.map !== mottle) { m.map = mottle; changed = true; }
        if (normal && m.normalMap !== normal) {
          m.normalMap = normal;
          m.normalScale.set(0.92, 0.92);
          changed = true;
        }
        if (changed) m.needsUpdate = true;
      }
    },
    update: (time) => {
      windUniform.value = time;
    },
    dispose: () => {
      grassInstRefs.forEach((im) => im.dispose());
      daisyInstRefs.forEach((im) => im.dispose());
      grassMat.dispose();
      daisyStemMat.dispose();
      daisyPetalMat.dispose();
      daisyCenterMat.dispose();
    }
  };
}

/**
 * Animated stop-motion needle-felted wool chimney smoke rising from `ChimneyEmitter` on Cozy House.
 */
export function buildChimneySmokeEmitter(): ChimneySmokeHandle {
  const group = new THREE.Group();
  group.name = 'ChimneyWoolSmoke';

  sharedChimneyPuffGeo ??= createFeltedPuffGeometry(0.18, 2, 0.16);
  const puffGeo = sharedChimneyPuffGeo;
  const puffCount = 10;
  const puffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; seed: number }> = [];

  for (let i = 0; i < puffCount; i++) {
    const mat = new THREE.MeshLambertMaterial({
      color: '#fffdf7',
      emissive: new THREE.Color('#2c2822'),
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.96
    });
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    puffs.push({ mesh, mat, seed: i / puffCount });
  }

  const dayWool = new THREE.Color('#fffef8');
  const nightWool = new THREE.Color('#d8e1f2');
  const warmHearth = new THREE.Color('#ffbe88');

  return {
    group,
    applyFeltTextures: (mottle) => {
      for (const p of puffs) {
        if (mottle) p.mat.map = mottle;
        p.mat.needsUpdate = true;
      }
    },
    update: (time, night) => {
      const tAnim = time;
      const speed = 0.25;
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i];
        const age = (tAnim * speed + p.seed) % 1;
        const riseY = -0.05 + Math.pow(age, 0.90) * 1.72;
        const driftX = -age * 0.88 + Math.sin(age * 6.2 + i * 1.3) * 0.11;
        const driftZ = -age * 0.24 + Math.cos(age * 5.1 + i * 0.9) * 0.08;
        p.mesh.position.set(driftX, riseY, driftZ);

        const grow = THREE.MathUtils.smoothstep(age, 0.0, 0.08);
        const shrink = 1.0 - THREE.MathUtils.smoothstep(age, 0.74, 1.0);
        const scale = (0.54 + age * 1.04) * (0.48 + 0.52 * grow) * Math.max(0.06, shrink);
        const squash = 1.0 + Math.sin(tAnim * 3.5 + i * 2.1) * 0.07;
        p.mesh.scale.set(scale * squash, scale * (1.06 / squash), scale);
        p.mesh.rotation.set(age * 1.9 + i, age * 2.6 + i * 0.7, Math.sin(age * 4 + i) * 0.4);

        p.mat.opacity = Math.min(0.97, 0.65 + grow * 0.35) * shrink;
        p.mat.color.copy(dayWool).lerp(nightWool, night * 0.50);
        const hearthTint = (1.0 - THREE.MathUtils.smoothstep(age, 0.0, 0.35)) * night * 0.46;
        p.mat.color.lerp(warmHearth, hearthTint);
        p.mat.emissiveIntensity = 0.32 * (1 - night * 0.45) + hearthTint * 0.65;
      }
    },
    dispose: () => {
      for (const p of puffs) p.mat.dispose();
    }
  };
}

/**
 * Full crackling stop-motion campfire FX.
 */
export function buildCampfireFx(): CampfireFxHandle {
  const group = new THREE.Group();
  group.name = 'CampfireFx';

  // Light state fed into WorldRenderer's fixed PointLight pool (zero dynamic PointLights = zero shader recompiles!)
  const lightState: CampfireLightState = {
    offsetX: 0,
    offsetY: 0.56,
    offsetZ: 0,
    intensity: 1.8,
    distance: 9.0,
    decay: 1.55,
    color: '#ff9638'
  };

  if (!sharedCampfireGlowTex) {
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d');
    if (gctx) {
      const grad = gctx.createRadialGradient(32, 32, 2, 32, 32, 31);
      grad.addColorStop(0.0, 'rgba(255, 168, 72, 0.58)');
      grad.addColorStop(0.45, 'rgba(255, 112, 38, 0.28)');
      grad.addColorStop(1.0, 'rgba(255, 90, 24, 0.0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 64, 64);
    }
    sharedCampfireGlowTex = new THREE.CanvasTexture(glowCanvas);
    sharedCampfireGlowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const glowHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 2.35),
    new THREE.MeshBasicMaterial({ map: sharedCampfireGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  glowHalo.rotation.x = -Math.PI / 2;
  glowHalo.position.y = 0.025;
  glowHalo.renderOrder = 2;
  group.add(glowHalo);

  // All 16 embers batched into ONE single GPU InstancedMesh draw call (HDR emissive sparks for selective bloom!)
  sharedCampfireEmberGeo ??= new THREE.OctahedronGeometry(0.036, 0);
  const emberColors = ['#fff096', '#ffaa42', '#ff6e2e', '#ffd966'];
  const emberInst = new THREE.InstancedMesh(
    sharedCampfireEmberGeo,
    new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    16
  );
  const emberColorTmp = new THREE.Color();
  const embers: Array<{ phase: number; speed: number; radius: number; dir: number }> = [];
  for (let i = 0; i < 16; i++) {
    emberColorTmp.set(emberColors[i % emberColors.length]).multiplyScalar(1.85);
    emberInst.setColorAt(i, emberColorTmp);
    embers.push({ phase: i / 16, speed: 0.38 + (i % 4) * 0.11, radius: 0.11 + (i % 5) * 0.052, dir: i % 2 === 0 ? 1 : -1 });
  }
  if (emberInst.instanceColor) emberInst.instanceColor.needsUpdate = true;
  emberInst.frustumCulled = false;
  group.add(emberInst);

  sharedCampfireWispGeo ??= createFeltedPuffGeometry(0.1, 1, 0.14);
  const wisps: Array<{ mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; phase: number }> = [];
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshLambertMaterial({ color: '#e8dfd5', transparent: true, opacity: 0.22, depthWrite: false });
    const mesh = new THREE.Mesh(sharedCampfireWispGeo, mat);
    group.add(mesh);
    wisps.push({ mesh, mat, phase: i / 4 });
  }

  let flameOuter: THREE.Object3D | null = null;
  let flameMid: THREE.Object3D | null = null;
  let flameInner: THREE.Object3D | null = null;
  const emberMats: THREE.MeshStandardMaterial[] = [];
  const flameMats: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }> = [];

  const bindGlbRoot = (root: THREE.Object3D) => {
    flameOuter = root.getObjectByName('Flame_Outer') ?? null;
    flameMid = root.getObjectByName('Flame_Mid') ?? null;
    flameInner = root.getObjectByName('Flame_Inner') ?? null;
    emberMats.length = 0;
    flameMats.length = 0;
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.name === 'Felt_Ember') {
          mat.toneMapped = false;
          emberMats.push(mat);
        } else if (mat.name === 'Felt_Coral' || mat.name === 'Felt_Tangerine' || mat.name === 'Felt_Butter') {
          mat.toneMapped = false;
          flameMats.push({ mat, baseEmissive: Math.max(0.95, mat.emissiveIntensity || 1.05) });
        }
      }
    });
  };

  return {
    group,
    lightState,
    bindGlbRoot,
    update: (time, night, seed) => {
      const tAnim = time + seed;
      const f1 = Math.sin(tAnim * 9.4);
      const f2 = Math.sin(tAnim * 15.7 + 1.3);
      const f3 = Math.cos(tAnim * 23.1 + 0.5);
      const crackle = f1 * 0.5 + f2 * 0.32 + f3 * 0.18;

      if (flameOuter) {
        const sy = 1.0 + f1 * 0.14 + f2 * 0.08;
        const sxz = 1.0 / Math.sqrt(Math.max(0.72, sy));
        flameOuter.scale.set(sxz, sy, sxz);
        flameOuter.rotation.set(f2 * 0.11, Math.sin(tAnim * 3.1) * 0.14, f1 * 0.12);
      }
      if (flameMid) {
        const sy = 1.02 + Math.sin(tAnim * 12.8 + 1.7) * 0.18 + f3 * 0.07;
        const sxz = 1.0 / Math.sqrt(Math.max(0.72, sy));
        flameMid.scale.set(sxz, sy, sxz);
        flameMid.rotation.set(-f1 * 0.14, Math.cos(tAnim * 4.4) * 0.22, f2 * 0.16);
      }
      if (flameInner) {
        const sy = 1.04 + Math.cos(tAnim * 17.5 + 2.4) * 0.22;
        const sxz = 1.0 / Math.sqrt(Math.max(0.7, sy));
        flameInner.scale.set(sxz, sy, sxz);
        flameInner.rotation.set(f3 * 0.16, Math.sin(tAnim * 6.2) * 0.28, -f1 * 0.15);
      }

      for (const fm of flameMats) fm.mat.emissiveIntensity = fm.baseEmissive * (1.42 + crackle * 0.34 + night * 0.55);
      for (const em of emberMats) em.emissiveIntensity = 1.25 + Math.sin(tAnim * 4.2) * 0.32 + night * 0.65;

      const baseIntensity = 0.85 + night * 2.15;
      lightState.intensity = Math.max(0.4, baseIntensity + crackle * (0.28 + night * 0.42));
      lightState.offsetX = f2 * 0.05;
      lightState.offsetY = 0.54 + f1 * 0.05;
      lightState.offsetZ = f3 * 0.05;

      glowHalo.scale.setScalar(0.92 + crackle * 0.09 + night * 0.22);
      (glowHalo.material as THREE.MeshBasicMaterial).opacity = 0.42 + night * 0.48 + crackle * 0.08;

      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        const age = (tAnim * e.speed + e.phase) % 1;
        const angle = age * 6.5 * e.dir + i * 1.7;
        const r = e.radius * (0.65 + age * 1.55);
        instPosTmp.set(Math.cos(angle) * r, 0.26 + age * 1.25, Math.sin(angle) * r);
        const s = Math.max(0.02, (1.0 - age) * (0.75 + Math.sin(tAnim * 18 + i * 3) * 0.35));
        instScaleTmp.setScalar(s);
        instEulerTmp.set(age * 5, age * 7, i);
        instQuatTmp.setFromEuler(instEulerTmp);
        instMatTmp.compose(instPosTmp, instQuatTmp, instScaleTmp);
        emberInst.setMatrixAt(i, instMatTmp);
      }
      emberInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < wisps.length; i++) {
        const w = wisps[i];
        const age = (tAnim * 0.26 + w.phase) % 1;
        w.mesh.position.set(Math.sin(age * 4.5 + i * 2.1) * 0.14 - age * 0.22, 0.62 + age * 1.15, Math.cos(age * 3.8 + i) * 0.11);
        w.mesh.scale.setScalar(0.45 + age * 1.15);
        w.mat.opacity = Math.sin(age * Math.PI) * (0.24 - night * 0.07);
      }
    },
    dispose: () => {
      glowHalo.geometry.dispose();
      (glowHalo.material as THREE.Material).dispose();
      (emberInst.material as THREE.Material).dispose();
      emberInst.dispose();
      for (const w of wisps) w.mat.dispose();
    }
  };
}

/**
 * Animated concentric stop-motion water ripple rings placed around swimming 3D water critters.
 */
export function buildWaterCritterRipples(): WaterRippleHandle {
  const group = new THREE.Group();
  group.name = 'WaterCritterRipples';

  const rings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
  if (!sharedRippleGeo) {
    sharedRippleGeo = new THREE.RingGeometry(0.24, 0.31, 20);
    sharedRippleGeo.rotateX(-Math.PI / 2);
  }
  const ringGeo = sharedRippleGeo;

  for (let i = 0; i < 2; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: '#fbf9f1', transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false
    });
    mat.userData.__isClonedInstanceMat = true;
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.renderOrder = 5;
    group.add(mesh);
    rings.push({ mesh, mat, phase: i * 0.5 });
  }

  return {
    group,
    update: (time, excited) => {
      const tAnim = time;
      const speed = excited ? 1.45 : 0.62;
      for (const r of rings) {
        const age = (tAnim * speed + r.phase) % 1;
        const sc = 0.68 + age * (excited ? 1.55 : 0.95);
        r.mesh.scale.setScalar(sc);
        r.mat.opacity = Math.sin(age * Math.PI) * (excited ? 0.85 : 0.56);
      }
    }
  };
}

/**
 * Single-draw-call GPU-instanced falling Raindrops & drifting soft needle-felt Snowflakes!
 * Uses 0 draw calls (`visible = false`) when weather is `'clear'` or when indoors.
 */
export function buildWeatherParticles(): WeatherParticlesHandle {
  const group = new THREE.Group();
  group.name = 'WeatherParticles';

  const RAIN_COUNT = 160;
  const SNOW_COUNT = 150;

  const rainGeo = new THREE.CylinderGeometry(0.014, 0.008, 0.36, 4, 1, true);
  const rainMat = new THREE.MeshBasicMaterial({
    color: '#d4f0ff',
    transparent: true,
    opacity: 0.56,
    depthWrite: false
  });
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.frustumCulled = false;
  rainInst.visible = false;
  rainInst.renderOrder = 8;

  const snowGeo = new THREE.IcosahedronGeometry(0.055, 0);
  const snowMat = new THREE.MeshBasicMaterial({
    color: '#fffef8',
    transparent: true,
    opacity: 0.88,
    depthWrite: false
  });
  const snowInst = new THREE.InstancedMesh(snowGeo, snowMat, SNOW_COUNT);
  snowInst.frustumCulled = false;
  snowInst.visible = false;
  snowInst.renderOrder = 8;

  // Single-draw-call Seasonal Ambient Particles (Spring sakura petals, Summer night fireflies, Autumn leaves, Winter sparkles!)
  const SEASON_COUNT = 64;
  const seasonGeo = new THREE.PlaneGeometry(0.12, 0.08);
  const seasonMat = new THREE.MeshBasicMaterial({
    color: '#ffb7d5',
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const seasonInst = new THREE.InstancedMesh(seasonGeo, seasonMat, SEASON_COUNT);
  seasonInst.frustumCulled = false;
  seasonInst.visible = false;
  seasonInst.renderOrder = 8;

  group.add(rainInst, snowInst, seasonInst);

  const seasonSeeds = Array.from({ length: SEASON_COUNT }, (_, i) => ({
    ox: (hash2D(i * 4.7, 8.3) - 0.5) * 24,
    oz: (hash2D(2.9, i * 6.7) - 0.5) * 22,
    phase: hash2D(i * 3.1, i * 9.7),
    speed: 0.12 + hash2D(i * 11.3, 5.1) * 0.09,
    sway: 0.55 + hash2D(i * 6.3, 1.9) * 0.75,
    scale: 0.75 + hash2D(i * 8.1, 3.3) * 0.55
  }));

  const rainSeeds = Array.from({ length: RAIN_COUNT }, (_, i) => ({
    ox: (hash2D(i * 7.3, 1.9) - 0.5) * 26,
    oz: (hash2D(3.1, i * 11.7) - 0.5) * 24,
    phase: hash2D(i * 5.1, i * 2.3),
    speed: 0.85 + hash2D(i * 13.7, 9.1) * 0.35,
    scale: 0.8 + hash2D(i * 2.9, 4.7) * 0.45
  }));

  const snowSeeds = Array.from({ length: SNOW_COUNT }, (_, i) => ({
    ox: (hash2D(i * 9.1, 4.3) - 0.5) * 26,
    oz: (hash2D(6.7, i * 8.9) - 0.5) * 24,
    phase: hash2D(i * 4.3, i * 6.1),
    speed: 0.16 + hash2D(i * 17.3, 2.7) * 0.10,
    sway: 0.45 + hash2D(i * 3.7, 11.3) * 0.65,
    scale: 0.65 + hash2D(i * 5.9, 8.3) * 0.72
  }));

  const rainTiltQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0, -0.10));

  return {
    group,
    update: (weather, focusX, focusZ, time, visible, season = 'spring', night = 0) => {
      const showRain = visible && weather === 'rain';
      const showSnow = visible && weather === 'snow';
      rainInst.visible = showRain;
      snowInst.visible = showSnow;

      const showSeason = visible && weather === 'clear' && (season !== 'summer' || night > 0.35);
      seasonInst.visible = showSeason;
      if (showSeason) {
        if (season === 'spring') {
          seasonMat.color.set('#ffb8d6');
          seasonMat.opacity = 0.84;
        } else if (season === 'summer') {
          seasonMat.color.set('#e8ff78');
          seasonMat.opacity = 0.92;
        } else if (season === 'autumn') {
          seasonMat.color.set('#e8823c');
          seasonMat.opacity = 0.86;
        } else {
          seasonMat.color.set('#eaf6ff');
          seasonMat.opacity = 0.72;
        }
        for (let i = 0; i < SEASON_COUNT; i++) {
          const s = seasonSeeds[i];
          if (season === 'summer') {
            // Drifting evening fireflies bobbing lazily above the meadow!
            const wx = focusX + s.ox + Math.sin(time * 0.9 + s.phase * 14) * s.sway;
            const wz = focusZ + s.oz + Math.cos(time * 0.7 + s.phase * 11) * s.sway;
            const wy = 0.8 + s.phase * 2.4 + Math.sin(time * 2.2 + i) * 0.28;
            const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 4.5 + s.phase * 19));
            instPosTmp.set(wx, wy, wz);
            instEulerTmp.set(0, time + i, 0);
            instQuatTmp.setFromEuler(instEulerTmp);
            instScaleTmp.setScalar(s.scale * 0.65 * pulse);
          } else {
            const u = (time * s.speed + s.phase) % 1;
            const wy = 9.5 * (1 - u);
            const wx = focusX + s.ox + Math.sin(time * 1.2 + s.phase * 10) * s.sway;
            const wz = focusZ + s.oz + Math.cos(time * 0.9 + s.phase * 8) * s.sway * 0.6;
            instPosTmp.set(wx, wy, wz);
            instEulerTmp.set(time * 1.4 + i, time * 1.8 + i * 0.7, Math.sin(time + i) * 0.8);
            instQuatTmp.setFromEuler(instEulerTmp);
            instScaleTmp.setScalar(s.scale);
          }
          instMatTmp.compose(instPosTmp, instQuatTmp, instScaleTmp);
          seasonInst.setMatrixAt(i, instMatTmp);
        }
        seasonInst.instanceMatrix.needsUpdate = true;
      }

      if (showRain) {
        for (let i = 0; i < RAIN_COUNT; i++) {
          const s = rainSeeds[i];
          const u = (time * s.speed + s.phase) % 1;
          const y = 11.5 * (1 - u);
          instPosTmp.set(focusX + s.ox - u * 1.15, y, focusZ + s.oz + u * 0.45);
          instScaleTmp.set(s.scale, s.scale, s.scale);
          instMatTmp.compose(instPosTmp, rainTiltQuat, instScaleTmp);
          rainInst.setMatrixAt(i, instMatTmp);
        }
        rainInst.instanceMatrix.needsUpdate = true;
      }

      if (showSnow) {
        for (let i = 0; i < SNOW_COUNT; i++) {
          const s = snowSeeds[i];
          const u = (time * s.speed + s.phase) % 1;
          const y = 10.5 * (1 - u);
          const wx = focusX + s.ox + Math.sin(time * 1.4 + s.phase * 12) * s.sway;
          const wz = focusZ + s.oz + Math.cos(time * 1.1 + s.phase * 9) * s.sway * 0.7;
          instPosTmp.set(wx, y, wz);
          instEulerTmp.set(time * 0.8 + i, time * 1.1 + i * 0.5, 0);
          instQuatTmp.setFromEuler(instEulerTmp);
          instScaleTmp.setScalar(s.scale);
          instMatTmp.compose(instPosTmp, instQuatTmp, instScaleTmp);
          snowInst.setMatrixAt(i, instMatTmp);
        }
        snowInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
      rainInst.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      snowInst.dispose();
      seasonGeo.dispose();
      seasonMat.dispose();
      seasonInst.dispose();
    }
  };
}
