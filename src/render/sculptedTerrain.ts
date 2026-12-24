import * as THREE from 'three';
import { BIOME_PALETTES } from '../data/islands';
import type { ActiveWorldView } from '../game/engine';
import {
  buildIslandTerrainField as buildPureTerrainField,
  sampleFieldBilinear,
  type IslandTerrainField
} from '../game/terrainField';

export type { IslandTerrainField };

export interface SculptedTerrainHandle {
  mesh: THREE.Mesh;
  field: IslandTerrainField;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null, anisotropy?: number) => void;
  dispose: () => void;
}

function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function buildIslandTerrainField(world: ActiveWorldView): IslandTerrainField {
  return world.terrainField ?? buildPureTerrainField({
    grid: world.grid,
    seed: world.spec.seed,
    isHome: world.isHome,
    pierX: world.pierX,
    pierZ: world.pierZ,
    seaplaneX: world.seaplaneX,
    seaplaneZ: world.seaplaneZ,
    bridges: world.bridges,
    ramps: world.ramps,
    waterfalls: world.waterfalls
  });
}

/**
 * Generates a rich, seamless 512x512 procedural beach sand texture (fine warm quartz/shell grain + soft coastal ripples).
 */
let cachedSandTex: THREE.CanvasTexture | null = null;
function getSandGrainTexture(): THREE.CanvasTexture {
  if (cachedSandTex) return cachedSandTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        // Tileable coastal wind ripples + crisp multi-scale warm quartz/shell beach sand grains
        const ripple =
          Math.sin((v * 5 + Math.sin(u * Math.PI * 2) * 0.35) * Math.PI * 2) * 0.5 + 0.5;
        const grain1 = hash2(x, y, 17);
        const grain2 = hash2(Math.floor(x / 2), Math.floor(y / 2), 41);
        const grain3 = hash2(Math.floor(x / 3), Math.floor(y / 3), 73);
        const speck = grain1 > 0.89 ? 34 : grain1 < 0.11 ? -32 : 0;
        const base = 224 + (ripple - 0.5) * 26 + (grain1 - 0.5) * 38 + (grain2 - 0.5) * 22 + (grain3 - 0.5) * 14 + speck;
        const idx = (y * size + x) * 4;
        d[idx + 0] = Math.max(145, Math.min(255, Math.round(base + 7)));
        d[idx + 1] = Math.max(138, Math.min(255, Math.round(base)));
        d[idx + 2] = Math.max(118, Math.min(255, Math.round(base - 15)));
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedSandTex = tex;
  return tex;
}

/**
 * Creates the single sculpted continuous organic island terrain mesh with:
 *  - Granular warm coastal sand + wind ripples + damp wet-sand shoreline darkening
 *  - Smooth organic domain-warped sand-to-grass feathering (zero square edges!)
 *  - Plush needle-felted wool meadow mottling & subtle grazing wool sheen
 *  - Sculpted terracotta earthen cliff walls & rounded warm cobblestone plazas
 */
export function buildSculptedIslandTerrain(world: ActiveWorldView): SculptedTerrainHandle {
  const field = buildIslandTerrainField(world);
  const pal = BIOME_PALETTES[world.spec.biome];

  const segs = field.width > 32 ? 216 : 144;
  const geo = new THREE.PlaneGeometry(field.spanW, field.spanD, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const weights = new Float32Array(pos.count * 4);

  const centerX = field.width * 0.5;
  const centerZ = field.depth * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = lx + centerX;
    const wz = lz + centerZ;

    const y = field.sampleHeight(wx, wz);
    pos.setXYZ(i, wx, y, wz);
    // World-space meter UVs so felt normal map tiles crisply at consistent real-world craft scale!
    uv.setXY(i, wx * 0.45, wz * 0.45);

    const grass = field.sampleGrass(wx, wz);
    const stream = field.sampleStream(wx, wz);
    const land = field.sampleLand(wx, wz);
    const cliff = sampleFieldBilinear(field.cliffBuf, field.res, field.pad, field.spanW, field.spanD, wx, wz);
    const plaza = sampleFieldBilinear(field.plazaBuf, field.res, field.pad, field.spanW, field.spanD, wx, wz);

    // Grass fades smoothly away on beaches, submerged ocean edges, and sloping sandy riverbanks
    const dryMask = smoothstep(0.42, 0.72, land) * (1 - smoothstep(0.16, 0.56, stream));
    const grassW = grass * dryMask;

    // Cliff earthen wall weight peaks along the sloped cliff sides
    const cliffSlopeW = smoothstep(0.06, 0.35, cliff) * (1 - smoothstep(0.58, 0.88, cliff));

    // Wet sand weight along ocean shoreline & gently sloping organic riverbanks
    const wetShoreW = Math.max(
      1 - smoothstep(-0.08, 0.10, y),
      smoothstep(0.16, 0.58, stream)
    );

    weights[i * 4 + 0] = grassW;
    weights[i * 4 + 1] = plaza;
    weights[i * 4 + 2] = cliffSlopeW;
    weights[i * 4 + 3] = wetShoreW;
  }

  geo.setAttribute('aWeights', new THREE.BufferAttribute(weights, 4));
  geo.computeVertexNormals();

  const sandTex = getSandGrainTexture();

  const uniforms = {
    uGrassA: { value: new THREE.Color(pal.grassA) },
    uGrassB: { value: new THREE.Color(pal.grassB) },
    uSandDry: { value: new THREE.Color(pal.sand) },
    uSandWet: { value: new THREE.Color(pal.wetSand) },
    uCliffWall: { value: new THREE.Color(pal.cliffWall) },
    uPlaza: { value: new THREE.Color(pal.plaza) },
    uStreamBed: { value: new THREE.Color(pal.streamBed) },
    uSandTex: { value: sandTex as THREE.Texture },
    uFeltMottle: { value: sandTex as THREE.Texture },
    uHasFeltMottle: { value: 0.0 }
  };

  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.94,
    metalness: 0.01
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aWeights;
         varying vec4 vWeights;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vWeights = aWeights;
         vec4 twp = modelMatrix * vec4(transformed, 1.0);
         vTerrainWorldPos = twp.xyz;
         vTerrainNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uGrassA;
         uniform vec3 uGrassB;
         uniform vec3 uSandDry;
         uniform vec3 uSandWet;
         uniform vec3 uCliffWall;
         uniform vec3 uPlaza;
         uniform vec3 uStreamBed;
         uniform sampler2D uSandTex;
         uniform sampler2D uFeltMottle;
         uniform float uHasFeltMottle;
         varying vec4 vWeights;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainNormal;

         float tHash(vec2 p) {
           p = fract(p * vec2(123.34, 456.21));
           p += dot(p, p + 45.32);
           return fract(p.x * p.y);
         }
         float tNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
             mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }
         float tFbm(vec2 p) {
           return tNoise(p) * 0.55 + tNoise(p * 2.13 + 4.7) * 0.30 + tNoise(p * 4.41 - 2.3) * 0.15;
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 wp = vTerrainWorldPos.xz;
         float wy = vTerrainWorldPos.y;

         // Evaluate biome blend masks FIRST so coherent GPU warps skip ~65-75% of unused biome noise & textures!
         float edgeNoise = (tFbm(wp * 1.35) - 0.5) * 0.42 + (tNoise(wp * 4.6) - 0.5) * 0.18;
         float grassBlend = smoothstep(0.24, 0.76, vWeights.x + edgeNoise);
         float plazaBlend = vWeights.y > 0.005 ? smoothstep(0.28, 0.72, vWeights.y + (tNoise(wp * 2.6) - 0.5) * 0.12) : 0.0;
         float slopeRaw = clamp(vWeights.z * 1.15 + smoothstep(0.86, 0.58, vTerrainNormal.y) * smoothstep(0.10, 0.38, wy), 0.0, 1.0);
         float slopeMask = smoothstep(0.18, 0.65, slopeRaw);

         float needsThreads = max(grassBlend, max(plazaBlend, slopeMask));
         float woolThreads = 0.5;
         float woolFiber = 0.5;
         float tFresnel = 0.0;
         if (needsThreads > 0.005) {
           float threadA = tNoise(vec2(wp.x * 16.0 + wp.y * 4.0, wp.y * 3.8));
           float threadB = tNoise(vec2(wp.x * 3.6, wp.y * 16.5 - wp.x * 4.5));
           float threadC = tNoise(vec2((wp.x + wp.y) * 11.5, (wp.x - wp.y) * 3.2));
           woolThreads = (threadA + threadB + threadC) * 0.3333333;
           if (grassBlend > 0.005 || slopeMask > 0.005) {
             woolFiber = tNoise(wp * 7.8) * 0.5 + tNoise(wp * 15.2 + 3.1) * 0.5;
             vec3 tViewRaw = cameraPosition - vTerrainWorldPos;
             vec3 tViewDir = tViewRaw / max(length(tViewRaw), 0.0001);
             vec3 tNormSafe = vTerrainNormal / max(length(vTerrainNormal), 0.0001);
             tFresnel = pow(max(1.0 - clamp(dot(tNormSafe, tViewDir), 0.0, 1.0), 0.0001), 2.35);
           }
         }

         // 1. Rich Tactile Sandy Beach (skipped completely on solid inner meadows, plazas, and cliffs!)
         vec3 beachCol = uSandDry;
         if (grassBlend < 0.995 && plazaBlend < 0.995 && slopeMask < 0.995) {
           vec3 sandGrain = texture2D(uSandTex, wp * 0.52).rgb;
           vec3 sandFine  = texture2D(uSandTex, wp * 1.85 + vec2(0.31, 0.67)).rgb;
           float sandMacro = tFbm(wp * 0.42);
           float sandMicro = tNoise(wp * 13.5) * 0.55 + tNoise(wp * 26.0 + 4.2) * 0.45;
           float sandRipple = sin(wp.x * 2.1 + wp.y * 2.5 + tFbm(wp * 0.45) * 5.2) * 0.5 + 0.5;
           float quartzSpark = smoothstep(0.84, 0.98, tNoise(wp * 16.5)) * 0.22;
           float darkSpeck = smoothstep(0.84, 0.97, tNoise(wp * 19.3 + 11.7)) * 0.14;
           vec3 drySand = uSandDry * mix(vec3(0.82, 0.79, 0.74), vec3(1.14, 1.11, 1.06), sandGrain.r * 0.55 + sandFine.r * 0.45);
           drySand *= (0.91 + sandMacro * 0.14 + (sandRipple - 0.5) * 0.11 + (sandMicro - 0.5) * 0.14);
           drySand += vec3(1.0, 0.96, 0.85) * quartzSpark;
           drySand -= vec3(0.28, 0.21, 0.12) * darkSpeck;

           float wetFactor = clamp(vWeights.w + (tNoise(wp * 1.8) - 0.5) * 0.18, 0.0, 1.0);
           vec3 wetSandCol = uSandWet * 0.72 * (0.90 + sandFine.r * 0.20 + (sandMicro - 0.5) * 0.12);
           beachCol = mix(drySand, wetSandCol, smoothstep(0.16, 0.80, wetFactor));
         }

         // 2. Plush Tactile Needle-Felted Merino Wool Meadow (skipped on pure beach!)
         vec3 grassCol = uGrassA;
         if (grassBlend > 0.005 && plazaBlend < 0.995 && slopeMask < 0.995) {
           float woolMacro = tFbm(wp * 0.24);
           float pokeDimple = smoothstep(0.84, 0.96, tNoise(wp * 6.4 + 2.7)) * 0.095;
           vec3 mottleSamp = uHasFeltMottle > 0.5 ? texture2D(uFeltMottle, wp * 0.58).rgb : vec3(1.0);
           grassCol = mix(uGrassB, uGrassA, smoothstep(0.24, 0.76, woolMacro));
           grassCol *= mix(vec3(0.86), vec3(1.14), mottleSamp);
           grassCol *= (0.91 + (woolFiber - 0.5) * 0.13 + (woolThreads - 0.5) * 0.17 - pokeDimple);
           // Warm sunlit golden-lime grazing wool sheen (preserves deep emerald saturation without white-washing!)
           grassCol = mix(grassCol, grassCol * vec3(1.18, 1.14, 0.78), tFresnel * 0.26);
         }

         float verge = smoothstep(0.12, 0.45, grassBlend) * (1.0 - smoothstep(0.45, 0.85, grassBlend));
         vec3 col = mix(beachCol, grassCol, grassBlend);
         if (verge > 0.005) {
           col = mix(col, mix(uSandDry, uGrassA, 0.52) * 0.97, verge * 0.34);
         }

         // 3. Softly Rounded Cozy Felt-Quilted Cobblestone Plaza (only evaluated on plaza pixels!)
         if (plazaBlend > 0.005) {
           vec2 stoneUv = wp * 1.6;
           vec2 stoneCell = fract(stoneUv) - 0.5;
           float mortar = smoothstep(0.39, 0.49, max(abs(stoneCell.x), abs(stoneCell.y)));
           float stoneVar = tHash(floor(stoneUv));
           vec3 plazaCol = uPlaza * (0.91 + stoneVar * 0.16) * mix(1.0, 0.82, mortar * 0.56);
           plazaCol *= (0.94 + (woolThreads - 0.5) * 0.12);
           float plazaEdgeStitch = smoothstep(0.18, 0.44, plazaBlend) * (1.0 - smoothstep(0.56, 0.82, plazaBlend));
           float stitchDash = step(0.48, fract((wp.x + wp.y) * 2.4));
           plazaCol = mix(plazaCol, vec3(1.0, 0.95, 0.82), plazaEdgeStitch * stitchDash * 0.45);
           col = mix(col, plazaCol, plazaBlend);
         }

         // 4. Sculpted Earthen Layered Wool-Felt Cliff Walls (only evaluated on cliff slopes!)
         if (slopeMask > 0.005) {
           float strata = sin(wy * 11.0 + tNoise(wp * 1.2) * 3.0) * 0.5 + 0.5;
           vec3 cliffCol = uCliffWall * (0.86 + strata * 0.22) * (0.91 + woolFiber * 0.14 + (woolThreads - 0.5) * 0.15);
           cliffCol = mix(cliffCol, cliffCol * vec3(1.16, 1.05, 0.86), tFresnel * 0.22);
           float rimMoss = smoothstep(1.18, 1.36, wy) * slopeRaw;
           cliffCol = mix(cliffCol, uGrassA * 0.96, rimMoss * 0.82);
           col = mix(col, cliffCol, slopeMask);
         }

         diffuseColor.rgb *= col;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Wet shoreline sand catches crisp semi-gloss IBL sky glints; dry sand & needle-felt grass stay velvety matte!
         float wetSpec = smoothstep(0.25, 0.85, vWeights.w) * (1.0 - smoothstep(0.25, 0.65, vWeights.x));
         roughnessFactor = mix(0.95, 0.26, wetSpec);`
      );
  };
  mat.customProgramCacheKey = () => 'sculpted_felt_terrain_v5_branched';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'SculptedIslandTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  return {
    mesh,
    field,
    applyFeltTextures: (mottle, normal, anisotropy) => {
      if (anisotropy !== undefined && cachedSandTex) {
        cachedSandTex.anisotropy = Math.max(1, Math.min(8, Math.floor(anisotropy)));
        cachedSandTex.needsUpdate = true;
      }
      if (mottle) {
        uniforms.uFeltMottle.value = mottle;
        uniforms.uHasFeltMottle.value = 1.0;
      }
      if (normal && mat.normalMap !== normal) {
        mat.normalMap = normal;
        mat.normalScale.set(0.95, 0.95);
        mat.needsUpdate = true;
      }
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    }
  };
}
