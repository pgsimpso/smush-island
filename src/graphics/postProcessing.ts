import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect
} from 'postprocessing';
import { N8AOPostPass, type N8AODisplayMode } from 'n8ao';

export type GraphicsQualityTier = 'high' | 'balanced' | 'eco';

export interface GraphicsQualityPreset {
  tier: GraphicsQualityTier;
  label: string;
  maxDpr: number;
  shadowMapSize: number;
  msaaSamples: number;
  aoEnabled: boolean;
  bloomEnabled: boolean;
}

export const GRAPHICS_QUALITY_STORAGE_KEY = 'smush_island_gfx_quality';

export const GRAPHICS_QUALITY_PRESETS: Record<GraphicsQualityTier, GraphicsQualityPreset> = {
  high: {
    tier: 'high',
    label: 'High',
    maxDpr: 2.0,
    shadowMapSize: 2048,
    msaaSamples: 4,
    aoEnabled: true,
    bloomEnabled: true
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced',
    maxDpr: 1.5,
    shadowMapSize: 1024,
    msaaSamples: 4,
    aoEnabled: true,
    bloomEnabled: true
  },
  eco: {
    tier: 'eco',
    label: 'Eco',
    maxDpr: 1.0,
    shadowMapSize: 1024,
    msaaSamples: 0,
    aoEnabled: false,
    bloomEnabled: true
  }
};

export function isGraphicsQualityTier(value: unknown): value is GraphicsQualityTier {
  return value === 'high' || value === 'balanced' || value === 'eco';
}

export function resolveGraphicsQuality(search?: string, stored?: string | null): GraphicsQualityTier {
  if (search) {
    try {
      const q = new URLSearchParams(search).get('gfx')?.toLowerCase();
      if (isGraphicsQualityTier(q)) return q;
    } catch {
      /* ignore malformed query string */
    }
  }
  const normalizedStored = stored?.toLowerCase();
  if (isGraphicsQualityTier(normalizedStored)) return normalizedStored;
  return 'balanced';
}

export function readInitialGraphicsQuality(): GraphicsQualityTier {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  let stored: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') stored = localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
  } catch {
    /* ignore restricted storage */
  }
  return resolveGraphicsQuality(search, stored);
}

export interface GraphicsStatusSnapshot {
  quality: GraphicsQualityTier;
  enabled: boolean;
  ao: boolean;
  bloom: boolean;
  vignette: boolean;
  fog: boolean;
  bloomIntensity: number;
  aoIntensity: number;
  aoRadius: number;
  exposure: number;
  aoDisplayMode: N8AODisplayMode;
  aaMode: 'MSAA 4x' | 'SMAA' | 'None';
  isWebGL2: boolean;
  pixelRatio: number;
  maxAnisotropy: number;
  interiorMode: boolean;
  fogDensity: number;
}

export interface GraphicsDebugAPI {
  enabled: boolean;
  ao: boolean;
  bloom: boolean;
  vignette: boolean;
  fog: boolean;
  bloomIntensity: number;
  aoIntensity: number;
  aoRadius: number;
  exposure: number;
  aoDisplayMode: N8AODisplayMode;
  toggle: () => boolean;
  reset: () => void;
  status: () => GraphicsStatusSnapshot;
}

export interface StudioEnvironmentSet {
  outdoorEnv: THREE.Texture;
  indoorEnv: THREE.Texture;
  dispose: () => void;
}

export interface UnifiedPostProcessingOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  width: number;
  height: number;
  fog?: THREE.FogExp2 | null;
  exposure?: number;
  preferSMAA?: boolean;
  quality?: GraphicsQualityTier;
}

export interface UnifiedPostProcessing {
  readonly composer: EffectComposer;
  readonly debug: GraphicsDebugAPI;
  readonly aaMode: 'MSAA 4x' | 'SMAA' | 'None';
  readonly maxAnisotropy: number;
  getQuality: () => GraphicsQualityTier;
  setQuality: (tier: GraphicsQualityTier) => void;
  setSize: (width: number, height: number) => void;
  setInteriorMode: (isIndoor: boolean) => void;
  setFogReference: (fog: THREE.FogExp2 | null) => void;
  setAOTint: (color: THREE.Color | string) => void;
  isFogEnabled: () => boolean;
  render: (dt?: number) => void;
  dispose: () => void;
}

declare global {
  interface Window {
    __GFX__?: GraphicsDebugAPI;
  }
}

// Module-level pre-allocated scratch math objects (ZERO per-frame allocations!)
const _snapDir = new THREE.Vector3();
const _snapUpRef = new THREE.Vector3();
const _snapRight = new THREE.Vector3();
const _snapUp = new THREE.Vector3();
const _snapFocus = new THREE.Vector3();
const _snapTarget = new THREE.Vector3();

/**
 * Returns a balanced texture anisotropy cap (up to 8x) supported by the active WebGL context.
 */
export function getSafeAnisotropy(renderer: THREE.WebGLRenderer): number {
  return Math.min(8, Math.max(1, renderer.capabilities.getMaxAnisotropy()));
}

/**
 * Applies anisotropic filtering to every repeating/sampled texture on a mesh hierarchy.
 */
export function applyAnisotropyToObject(root: THREE.Object3D, anisotropy: number): void {
  if (anisotropy <= 1) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i] as THREE.MeshPhysicalMaterial;
      if (mat.map && mat.map.anisotropy < anisotropy) mat.map.anisotropy = anisotropy;
      if (mat.normalMap && mat.normalMap.anisotropy < anisotropy) mat.normalMap.anisotropy = anisotropy;
      if (mat.roughnessMap && mat.roughnessMap.anisotropy < anisotropy) mat.roughnessMap.anisotropy = anisotropy;
      if (mat.metalnessMap && mat.metalnessMap.anisotropy < anisotropy) mat.metalnessMap.anisotropy = anisotropy;
      if (mat.emissiveMap && mat.emissiveMap.anisotropy < anisotropy) mat.emissiveMap.anisotropy = anisotropy;
      if (mat.aoMap && mat.aoMap.anisotropy < anisotropy) mat.aoMap.anisotropy = anisotropy;
    }
  });
}

/**
 * Generates lightweight PMREM Image-Based Lighting (IBL) environment maps ONCE at startup:
 *  - `outdoorEnv`: procedural sunlit sky-dome + soft sun key disc + meadow ground bounce
 *  - `indoorEnv`: warm studio `RoomEnvironment` for cozy dollhouse interiors
 */
export function createStudioEnvironments(renderer: THREE.WebGLRenderer): StudioEnvironmentSet {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  // 1. Procedural sunlit outdoor gradient sky-dome + key sun bounce + soft grassy earth fill
  const outdoorScene = new THREE.Scene();

  const skyDomeGeo = new THREE.SphereGeometry(20, 32, 20);
  const skyDomeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        // Sky hemisphere: vibrant pastel zenith -> luminous warm cream-blue horizon
        vec3 zenith  = vec3(0.24, 0.56, 0.96);
        vec3 horizon = vec3(0.88, 0.94, 0.98);
        vec3 ground  = vec3(0.32, 0.48, 0.28);
        vec3 nadir   = vec3(0.18, 0.26, 0.16);

        vec3 col = y >= 0.0
          ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.58))
          : mix(horizon * 0.62, mix(ground, nadir, pow(clamp(-y, 0.0, 1.0), 0.65)), smoothstep(0.0, 0.25, -y));

        // Soft warm sun lobe in upper front-right quadrant for crisp specular catchlights (eyes, brass, wet sand)
        vec3 sunDir = normalize(vec3(0.45, 0.72, 0.52));
        float sunDot = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.95, 0.80) * pow(sunDot, 22.0) * 1.85;
        col += vec3(1.0, 0.92, 0.78) * pow(sunDot, 4.0) * 0.26;

        // Subtle cool opposite sky-fill catchlight so dark surfaces keep soft form modeling
        vec3 rimDir = normalize(vec3(-0.55, 0.42, -0.68));
        col += vec3(0.58, 0.78, 1.0) * pow(max(dot(d, rimDir), 0.0), 6.0) * 0.28;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  outdoorScene.add(skyDome);

  // Soft studio overhead diffuser card for clean plush catchlights
  const diffuserGeo = new THREE.PlaneGeometry(14, 14);
  const diffuserMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.40, 1.28), side: THREE.DoubleSide });
  const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat);
  diffuser.position.set(4, 12, 5);
  diffuser.lookAt(0, 0, 0);
  outdoorScene.add(diffuser);

  const outdoorRT = pmrem.fromScene(outdoorScene, 0.035);

  skyDomeGeo.dispose();
  skyDomeMat.dispose();
  diffuserGeo.dispose();
  diffuserMat.dispose();

  // 2. Cozy indoor RoomEnvironment IBL
  const roomEnv = new RoomEnvironment();
  const indoorRT = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  pmrem.dispose();

  return {
    outdoorEnv: outdoorRT.texture,
    indoorEnv: indoorRT.texture,
    dispose: () => {
      outdoorRT.dispose();
      indoorRT.dispose();
    }
  };
}

/**
 * Snaps a directional shadow camera's target onto the light's view-space texel grid
 * with ZERO heap allocations per frame, completely eliminating shadow edge swimming!
 */
export function snapDirectionalShadowToTexelGrid(
  light: THREE.DirectionalLight,
  focusX: number,
  focusY: number,
  focusZ: number,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  shadowHalfExtent: number,
  shadowMapSize: number
): void {
  _snapDir.set(offsetX, offsetY, offsetZ);
  const dist = _snapDir.length();
  if (dist < 0.001) return;
  _snapDir.divideScalar(dist);

  // Build stable orthonormal basis aligned to the directional shadow frustum
  if (Math.abs(_snapDir.y) > 0.98) {
    _snapUpRef.set(0, 0, 1);
  } else {
    _snapUpRef.set(0, 1, 0);
  }
  _snapRight.crossVectors(_snapUpRef, _snapDir).normalize();
  _snapUp.crossVectors(_snapDir, _snapRight).normalize();

  const texelWorldSize = (shadowHalfExtent * 2) / Math.max(1, shadowMapSize);
  _snapFocus.set(focusX, focusY, focusZ);

  const projR = _snapFocus.dot(_snapRight);
  const projU = _snapFocus.dot(_snapUp);
  const projD = _snapFocus.dot(_snapDir);

  const snappedR = Math.round(projR / texelWorldSize) * texelWorldSize;
  const snappedU = Math.round(projU / texelWorldSize) * texelWorldSize;

  _snapTarget
    .set(0, 0, 0)
    .addScaledVector(_snapRight, snappedR)
    .addScaledVector(_snapUp, snappedU)
    .addScaledVector(_snapDir, projD);

  light.target.position.copy(_snapTarget);
  light.position.copy(_snapTarget).addScaledVector(_snapDir, dist);
  light.target.updateMatrixWorld();
}

const DEFAULTS = {
  exposure: 1.24,
  outdoorBloomIntensity: 0.48,
  indoorBloomIntensity: 0.42,
  outdoorAoIntensity: 2.75,
  indoorAoIntensity: 2.95,
  outdoorAoRadius: 1.40,
  indoorAoRadius: 0.95,
  outdoorAoFalloff: 0.72,
  indoorAoFalloff: 0.66,
  vignetteOffset: 0.36,
  vignetteDarkness: 0.30
} as const;

/**
 * HDR-safe linear "AgX Punchy" pre-grade merged into the final `EffectPass` immediately BEFORE
 * `ToneMappingEffect(AGX)`: deepens shadow toe and preserves storybook chroma without ever
 * clamping HDR values > 1.0!
 */
class AgXPunchyLookEffect extends Effect {
  constructor(saturation = 1.18, shadowPower = 1.09) {
    super(
      'AgXPunchyLookEffect',
      /* glsl */ `
        uniform float uSaturation;
        uniform float uShadowPower;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 c = max(inputColor.rgb, vec3(0.0));
          float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
          // Preserve vivid storybook chroma before AgX's inset matrix rolls off highlights
          c = max(mix(vec3(luma), c, uSaturation), vec3(0.0));
          // Gentle midtone/shadow contrast toe (fades smoothly to identity above 1.0 so HDR never distorts)
          vec3 contrasted = pow(max(c, vec3(0.00001)), vec3(uShadowPower));
          c = mix(c, contrasted, smoothstep(1.25, 0.0, luma));
          outputColor = vec4(c, inputColor.a);
        }
      `,
      {
        blendFunction: BlendFunction.SRC,
        uniforms: new Map<string, THREE.Uniform<number>>([
          ['uSaturation', new THREE.Uniform(saturation)],
          ['uShadowPower', new THREE.Uniform(shadowPower)]
        ])
      }
    );
  }
}

/**
 * Replaces implicit-derivative `texture2D` calls inside N8AO's post-early-return loops with
 * explicit `textureLod(..., 0.0)` on WebGL2 so D3D11/ANGLE compiles with ZERO X3595 warnings.
 */
function eliminateN8AOGradientWarnings(pass: N8AOPostPass): void {
  const internal = pass as unknown as {
    standardDenoiseMaterial?: THREE.ShaderMaterial;
    standardCompositerMaterial?: THREE.ShaderMaterial;
  };
  const denoise = internal.standardDenoiseMaterial;
  if (denoise && denoise.fragmentShader.includes('texture2D(tDiffuse, uv + offset)')) {
    denoise.fragmentShader = denoise.fragmentShader
      .replaceAll('texture2D(tDiffuse, uv + offset)', 'textureLod(tDiffuse, uv + offset, 0.0)')
      .replaceAll('texture2D(sceneDepth, uv + offset)', 'textureLod(sceneDepth, uv + offset, 0.0)')
      .replaceAll('texture2D(blueNoise, gl_FragCoord.xy / 128.0)', 'textureLod(blueNoise, gl_FragCoord.xy / 128.0, 0.0)');
    denoise.needsUpdate = true;
  }
  const comp = internal.standardCompositerMaterial;
  if (comp && comp.fragmentShader.includes('texel = texture2D(tDiffuse, vUv);')) {
    comp.fragmentShader = comp.fragmentShader.replace(
      'texel = texture2D(tDiffuse, vUv);',
      'texel = textureLod(tDiffuse, vUv, 0.0);'
    );
    comp.needsUpdate = true;
  }
}

function readInitialFxDisabledFromQuery(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const fx = params.get('fx')?.toLowerCase();
    return fx === 'off' || fx === '0' || fx === 'false';
  } catch {
    return false;
  }
}

/**
 * Builds the unified `pmndrs/postprocessing` + `n8ao` rendering pipeline:
 *  - Renderer uses `NoToneMapping` while composer is active (ZERO double tone mapping!)
 *  - `EffectComposer` with `HalfFloatType` + WebGL2 MSAA 4x (or automatic `SMAAEffect` fallback)
 *  - `RenderPass` -> `N8AOPostPass` (half-res depth-aware contact AO) -> single merged `EffectPass`:
 *      `BloomEffect` (selective HDR mipmap blur, threshold 1.0)
 *    + `VignetteEffect` (subtle edge framing)
 *    + `ToneMappingEffect` (`ToneMappingMode.AGX`, ALWAYS final)
 *    + `dithering = true` (eliminates 8-bit sky/fog banding)
 *  - Exposes `?fx=off` and `window.__GFX__` live A/B verification controls!
 */
export function createUnifiedPostProcessing(options: UnifiedPostProcessingOptions): UnifiedPostProcessing {
  const { renderer, scene, camera, width, height } = options;

  let activeQuality: GraphicsQualityTier = options.quality ?? readInitialGraphicsQuality();
  let activePreset = GRAPHICS_QUALITY_PRESETS[activeQuality];
  let lastWidth = Math.max(1, Math.floor(width));
  let lastHeight = Math.max(1, Math.floor(height));

  // Phase 1 Color & DPR Baseline
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.maxDpr));
  const maxAnisotropy = getSafeAnisotropy(renderer);

  const isWebGL2 = renderer.capabilities.isWebGL2 === true;
  // N8AOPostPass requires a readable depth texture; WebGL2 MSAA 4x resolves cleanly in r172+postprocessing 6.39,
  // with automatic SMAAEffect fallback when WebGL2 is unavailable or preferSMAA is requested.
  const canUseSmaaFallback = !isWebGL2 || Boolean(options.preferSMAA);
  const resolveAaMode = (): 'MSAA 4x' | 'SMAA' | 'None' => {
    if (canUseSmaaFallback) return 'SMAA';
    return activePreset.msaaSamples > 0 ? 'MSAA 4x' : 'None';
  };
  let aaMode: 'MSAA 4x' | 'SMAA' | 'None' = resolveAaMode();

  let activeFog: THREE.FogExp2 | null = options.fog ?? (scene.fog instanceof THREE.FogExp2 ? scene.fog : null);
  let interiorMode = false;

  // Live toggleable state
  let masterEnabled = !readInitialFxDisabledFromQuery();
  let aoEnabled = isWebGL2 && activePreset.aoEnabled; // N8AO requires WebGL2 & is disabled on 'eco'
  let bloomEnabled = activePreset.bloomEnabled;
  let vignetteEnabled = true;
  let fogEnabled = true;

  let customBloomIntensity: number | null = null;
  let customAoIntensity: number | null = null;
  let customAoRadius: number | null = null;
  let exposureValue = options.exposure ?? DEFAULTS.exposure;
  let aoDisplayMode: N8AODisplayMode = 'Combined';

  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: canUseSmaaFallback ? 0 : activePreset.msaaSamples
  });

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  let n8aoPass: N8AOPostPass | null = null;
  if (isWebGL2) {
    n8aoPass = new N8AOPostPass(scene, camera, Math.max(1, width), Math.max(1, height));
    // Stay strictly in linear HDR — ToneMappingEffect + output sRGB runs at the very end!
    n8aoPass.configuration.gammaCorrection = false;
    // Disable N8AO's expensive per-frame 4x scene traversal & double transparent render pass!
    n8aoPass.autoDetectTransparency = false;
    n8aoPass.configuration.transparencyAware = false;
    // Fast half-res AO with built-in depth-aware bilateral upsampling + temporally stable Medium preset
    n8aoPass.configuration.halfRes = true;
    n8aoPass.setQualityMode('Medium');
    n8aoPass.configuration.aoRadius = DEFAULTS.outdoorAoRadius;
    n8aoPass.configuration.distanceFalloff = DEFAULTS.outdoorAoFalloff;
    n8aoPass.configuration.intensity = DEFAULTS.outdoorAoIntensity;
    n8aoPass.configuration.color.set('#141424');
    eliminateN8AOGradientWarnings(n8aoPass);
    n8aoPass.enabled = aoEnabled;
    composer.addPass(n8aoPass);
  }

  // Selective HDR Mipmap Bloom (only HDR emissives > 1.0 bloom!)
  const bloomEffect = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 1.0,
    luminanceSmoothing: 0.2,
    intensity: DEFAULTS.outdoorBloomIntensity,
    radius: 0.64
  });

  // Subtle edge vignette framing (never tunnel vision!)
  const vignetteEffect = new VignetteEffect({
    offset: DEFAULTS.vignetteOffset,
    darkness: DEFAULTS.vignetteDarkness
  });

  // HDR-safe AgX Punchy pre-grade (keeps ToneMappingEffect(AGX) strictly as the final effect!)
  const punchyLookEffect = new AgXPunchyLookEffect(1.18, 1.09);

  // AgX Tone Mapping MUST be the final effect in the composer!
  const toneMappingEffect = new ToneMappingEffect({
    mode: ToneMappingMode.AGX
  });

  const mergedEffects = canUseSmaaFallback
    ? [new SMAAEffect({ preset: SMAAPreset.HIGH }), bloomEffect, vignetteEffect, punchyLookEffect, toneMappingEffect]
    : [bloomEffect, vignetteEffect, punchyLookEffect, toneMappingEffect];

  const finalEffectPass = new EffectPass(camera, ...mergedEffects);
  // Enable dithering on final output pass to eliminate 8-bit banding in dark sky & fog gradients
  finalEffectPass.dithering = true;
  composer.addPass(finalEffectPass);

  composer.setSize(Math.max(1, width), Math.max(1, height), false);

  const syncRendererState = () => {
    // CRITICAL RULE: Zero double tone mapping!
    // When EffectComposer is active, ToneMappingEffect (AgX) owns tone mapping -> renderer uses NoToneMapping.
    // When bypassed (?fx=off or __GFX__.enabled = false), restore baseline ACESFilmic (scaled 0.82x to match ACES's /0.6 gain).
    renderer.toneMapping = masterEnabled ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = masterEnabled ? exposureValue : exposureValue * 0.82;
    renderer.autoClear = !masterEnabled;
  };

  const syncPassParams = () => {
    if (n8aoPass) {
      n8aoPass.enabled = aoEnabled;
      n8aoPass.configuration.intensity =
        customAoIntensity ?? (interiorMode ? DEFAULTS.indoorAoIntensity : DEFAULTS.outdoorAoIntensity);
      n8aoPass.configuration.aoRadius =
        customAoRadius ?? (interiorMode ? DEFAULTS.indoorAoRadius : DEFAULTS.outdoorAoRadius);
      n8aoPass.configuration.distanceFalloff = interiorMode ? DEFAULTS.indoorAoFalloff : DEFAULTS.outdoorAoFalloff;
    }

    const activeBloom = customBloomIntensity ?? (interiorMode ? DEFAULTS.indoorBloomIntensity : DEFAULTS.outdoorBloomIntensity);
    bloomEffect.intensity = bloomEnabled ? activeBloom : 0;
    bloomEffect.blendMode.opacity.value = bloomEnabled ? 1 : 0;

    vignetteEffect.darkness = vignetteEnabled ? DEFAULTS.vignetteDarkness : 0;
    vignetteEffect.blendMode.opacity.value = vignetteEnabled ? 1 : 0;

    scene.fog = fogEnabled ? activeFog : null;
    syncRendererState();
  };

  syncPassParams();

  const debug: GraphicsDebugAPI = {
    get enabled() {
      return masterEnabled;
    },
    set enabled(v: boolean) {
      masterEnabled = Boolean(v);
      syncRendererState();
    },
    get ao() {
      return aoEnabled;
    },
    set ao(v: boolean) {
      aoEnabled = Boolean(v) && Boolean(n8aoPass);
      syncPassParams();
    },
    get bloom() {
      return bloomEnabled;
    },
    set bloom(v: boolean) {
      bloomEnabled = Boolean(v);
      syncPassParams();
    },
    get vignette() {
      return vignetteEnabled;
    },
    set vignette(v: boolean) {
      vignetteEnabled = Boolean(v);
      syncPassParams();
    },
    get fog() {
      return fogEnabled;
    },
    set fog(v: boolean) {
      fogEnabled = Boolean(v);
      syncPassParams();
    },
    get bloomIntensity() {
      return customBloomIntensity ?? (interiorMode ? DEFAULTS.indoorBloomIntensity : DEFAULTS.outdoorBloomIntensity);
    },
    set bloomIntensity(v: number) {
      const clamped = Number.isFinite(v) ? Math.max(0, Math.min(3, v)) : DEFAULTS.outdoorBloomIntensity;
      customBloomIntensity = clamped;
      syncPassParams();
    },
    get aoIntensity() {
      return customAoIntensity ?? (interiorMode ? DEFAULTS.indoorAoIntensity : DEFAULTS.outdoorAoIntensity);
    },
    set aoIntensity(v: number) {
      const clamped = Number.isFinite(v) ? Math.max(0, Math.min(8, v)) : DEFAULTS.outdoorAoIntensity;
      customAoIntensity = clamped;
      syncPassParams();
    },
    get aoRadius() {
      return customAoRadius ?? (interiorMode ? DEFAULTS.indoorAoRadius : DEFAULTS.outdoorAoRadius);
    },
    set aoRadius(v: number) {
      const clamped = Number.isFinite(v) ? Math.max(0.1, Math.min(8, v)) : DEFAULTS.outdoorAoRadius;
      customAoRadius = clamped;
      syncPassParams();
    },
    get exposure() {
      return exposureValue;
    },
    set exposure(v: number) {
      exposureValue = Number.isFinite(v) ? Math.max(0.2, Math.min(3, v)) : DEFAULTS.exposure;
      syncRendererState();
    },
    get aoDisplayMode() {
      return aoDisplayMode;
    },
    set aoDisplayMode(mode: N8AODisplayMode) {
      aoDisplayMode = mode;
      n8aoPass?.setDisplayMode(mode);
    },
    toggle: () => {
      masterEnabled = !masterEnabled;
      syncRendererState();
      return masterEnabled;
    },
    reset: () => {
      masterEnabled = true;
      aoEnabled = Boolean(n8aoPass) && activePreset.aoEnabled;
      bloomEnabled = activePreset.bloomEnabled;
      vignetteEnabled = true;
      fogEnabled = true;
      customBloomIntensity = null;
      customAoIntensity = null;
      customAoRadius = null;
      exposureValue = DEFAULTS.exposure;
      aoDisplayMode = 'Combined';
      n8aoPass?.setDisplayMode('Combined');
      syncPassParams();
    },
    status: (): GraphicsStatusSnapshot => ({
      quality: activeQuality,
      enabled: masterEnabled,
      ao: aoEnabled,
      bloom: bloomEnabled,
      vignette: vignetteEnabled,
      fog: fogEnabled,
      bloomIntensity: debug.bloomIntensity,
      aoIntensity: debug.aoIntensity,
      aoRadius: debug.aoRadius,
      exposure: exposureValue,
      aoDisplayMode,
      aaMode,
      isWebGL2,
      pixelRatio: renderer.getPixelRatio(),
      maxAnisotropy,
      interiorMode,
      fogDensity: activeFog ? activeFog.density : 0
    })
  };

  if (typeof window !== 'undefined') {
    window.__GFX__ = debug;
  }

  return {
    composer,
    debug,
    get aaMode() {
      return aaMode;
    },
    maxAnisotropy,
    getQuality: () => activeQuality,
    setQuality: (tier) => {
      activeQuality = tier;
      activePreset = GRAPHICS_QUALITY_PRESETS[tier];
      aoEnabled = Boolean(n8aoPass) && activePreset.aoEnabled;
      bloomEnabled = activePreset.bloomEnabled;
      aaMode = resolveAaMode();
      composer.multisampling = canUseSmaaFallback ? 0 : activePreset.msaaSamples;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.maxDpr));
      composer.setSize(lastWidth, lastHeight, false);
      syncPassParams();
    },
    setSize: (w, h) => {
      lastWidth = Math.max(1, Math.floor(w));
      lastHeight = Math.max(1, Math.floor(h));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.maxDpr));
      composer.setSize(lastWidth, lastHeight, false);
    },
    setInteriorMode: (isIndoor) => {
      if (interiorMode === isIndoor) return;
      interiorMode = isIndoor;
      if (n8aoPass) {
        n8aoPass.configuration.color.set(isIndoor ? '#1e120a' : '#141424');
      }
      syncPassParams();
    },
    setFogReference: (fog) => {
      activeFog = fog;
      scene.fog = fogEnabled ? activeFog : null;
    },
    setAOTint: (color) => {
      if (!n8aoPass) return;
      if (typeof color === 'string') n8aoPass.configuration.color.set(color);
      else n8aoPass.configuration.color.copy(color);
    },
    isFogEnabled: () => fogEnabled,
    render: (dt = 0.016) => {
      if (masterEnabled) {
        // Ensure autoClear & toneMapping stay synchronized even if an auxiliary pass (e.g. ThumbnailRenderer) ran
        renderer.autoClear = false;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.toneMappingExposure = exposureValue;
        composer.render(dt);
      } else {
        renderer.autoClear = true;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = exposureValue * 0.82;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      }
    },
    dispose: () => {
      composer.dispose();
      if (typeof window !== 'undefined' && window.__GFX__ === debug) {
        delete window.__GFX__;
      }
    }
  };
}
