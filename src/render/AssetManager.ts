import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CoatVariant } from '../data/types';
import type { CharacterAnimState } from '../game/worldMap';
import { applyAnisotropyToObject } from '../graphics/postProcessing';
import { attachRealWoolShellFur, getMacroFeltTextures, upgradeToRealFeltMaterial } from './feltFur';
import { deduplicateClonedSkeletons, mergeCompatibleGlbPrimitives, setCanonicalCraftAnisotropy } from './meshOptimizer';
import { rigCritterNetTemplateForRagdoll, type NetRagdollSimulator } from './netPhysics';

/**
 * Resolves a logical `/assets/...` path against `import.meta.env.BASE_URL` so subpath builds
 * (`base: './'` or `/smush-island/`) fetch relative to the deployed bundle root while keeping
 * logical `modelPath` keys unchanged inside `AssetManager` caches.
 */
export function resolveAssetPath(path: string, baseUrl: string = import.meta.env?.BASE_URL ?? '/'): string {
  if (!path || /^(?:https?:|data:|blob:)/i.test(path)) return path;
  const cleanPath = path.replace(/^(?:\.\/|\/)+/, '');
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}${cleanPath}`;
}

export const EXPECTED_ANIMATION_CLIPS: readonly CharacterAnimState[] = ['idle', 'walk', 'happy_wiggle', 'interact'] as const;

export interface RigBoneRest {
  bone: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
}

export interface LoadedAssetHandle {
  root: THREE.Group;
  modelPath: string;
  source: 'glb' | 'procedural';
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>>;
  extraActions: Record<string, THREE.AnimationAction>;
  activeClip: CharacterAnimState | null;
  activeExtraClip: string | null;
  animTime: number;
  toolMount: THREE.Object3D | null;
  currentTool: string | null;
  toolWrapper: THREE.Group | null;
  toolRodTip: THREE.Object3D | null;
  toolIdleBobber: THREE.Object3D | null;
  toolNetRagdoll: NetRagdollSimulator | null;
  rigBones: Record<string, RigBoneRest> | null;
}

function normalizeClipStartToZero(clip: THREE.AnimationClip): THREE.AnimationClip {
  let minT = Infinity;
  for (const track of clip.tracks) {
    if (track.times.length > 0 && track.times[0] < minT) minT = track.times[0];
  }
  if (!Number.isFinite(minT) || minT <= 1e-4) return clip;
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    for (let i = 0; i < track.times.length; i++) {
      track.times[i] = Math.max(0, track.times[i] - minT);
    }
  }
  cloned.resetDuration();
  return cloned;
}

/**
 * Loads `.glb` models via Three.js GLTFLoader when listed in `public/assets/models/manifest.json`
 * and seamlessly falls back to procedural builders when absent.
 * Enforces 1u=1m, Y-up, +Z forward, bottom-center pivot (y=0), SkeletonUtils cloning for
 * rigged SkinnedMesh characters, wool-sheen physical materials, and `idle`/`walk`/`happy_wiggle`/`interact` clips.
 */
const NO_SHADOW_MODEL_RE = /(dig_spot_marker|paw_plate|star_shard|pug_fish|tuxedo_boston_otter|bulldog_seal|puffer_pekingese)/i;
const DYNAMIC_MAT_RE = /(LanternGlow|BellGlow|PlateGlow|window_glow|night_window|Felt_Ember|Felt_Coral|Felt_Tangerine|Felt_Butter|BeaconLight|FairyGlow|glow)/i;
/** Phase 1-3 furniture GLBs exported facing -Z are normalized to +Z forward once in template cache (fixes world, thumbnails & ghosts). */
const FLIP_Y_180_MODEL_RE = /(cozy_stereo_radio|pattern_easel|felt_wall_wreath|paw_frame_art)\.glb$/i;

interface UpgradedTemplateEntry {
  scene: THREE.Group;
  hasSkinned: boolean;
  animations: THREE.AnimationClip[];
}

export class AssetManager {
  private loader = new GLTFLoader();
  private manifestLoaded = false;
  private maxAnisotropy = 1;
  private available = new Set<string>();
  private cache = new Map<string, Promise<GLTF | null>>();
  private resolvedCache = new Map<string, GLTF>();
  private upgradedCache = new Map<string, UpgradedTemplateEntry>();

  public setMaxAnisotropy(anisotropy: number): void {
    this.maxAnisotropy = Math.max(1, Math.min(8, Math.floor(anisotropy)));
    setCanonicalCraftAnisotropy(this.maxAnisotropy);
    for (const entry of this.upgradedCache.values()) {
      applyAnisotropyToObject(entry.scene, this.maxAnisotropy);
    }
  }

  public async initManifest(): Promise<void> {
    if (this.manifestLoaded) return;
    this.manifestLoaded = true;
    try {
      const res = await fetch(resolveAssetPath('/assets/models/manifest.json'), { cache: 'no-cache' });
      if (!res.ok) return;
      const data = (await res.json()) as { models?: string[] };
      data.models?.forEach((p) => { if (typeof p === 'string' && p.endsWith('.glb')) this.available.add(p); });
    } catch { /* Stay in procedural fallback mode */ }
  }

  public isAvailable(modelPath: string): boolean {
    return this.available.has(modelPath);
  }

  public isCached(modelPath: string): boolean {
    return this.resolvedCache.has(modelPath);
  }

  /**
   * Concurrently preloads and upgrades a batch of manifest-listed `.glb` models so the very first
   * rendered frame clones real needle-felted geometry synchronously with zero placeholder pop-in!
   */
  public async preloadModels(modelPaths: Iterable<string>): Promise<void> {
    const unique = new Set<string>();
    for (const p of modelPaths) {
      if (p && this.available.has(p) && !this.resolvedCache.has(p)) unique.add(p);
    }
    if (unique.size === 0) return;

    await Promise.all(
      Array.from(unique, async (modelPath) => {
        const pending = this.cache.get(modelPath) ?? this.loader.loadAsync(resolveAssetPath(modelPath)).catch(() => null);
        this.cache.set(modelPath, pending);
        const gltf = await pending;
        if (gltf) {
          this.resolvedCache.set(modelPath, gltf);
          this.getOrBuildUpgradedTemplate(modelPath, gltf);
        }
      })
    );
  }

  /**
   * Builds and caches ONE upgraded felt + fur-only-shell template per `(modelPath, coatId)` so
   * every clone shares identical GPU materials & shader programs (eliminating 10x+ duplicate material allocations!).
   */
  private getOrBuildUpgradedTemplate(modelPath: string, gltf: GLTF, coatOverride?: CoatVariant): UpgradedTemplateEntry {
    const key = `${modelPath}|${coatOverride?.id ?? ''}`;
    const existing = this.upgradedCache.get(key);
    if (existing) return existing;

    const template = cloneSkinned(gltf.scene) as THREE.Group;
    template.updateMatrixWorld(true);

    const disableShadow = NO_SHADOW_MODEL_RE.test(modelPath) || modelPath.includes('/critters/');
    let hasSkinned = false;

    template.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const isSkinned = (o as THREE.SkinnedMesh).isSkinnedMesh === true;
      if (isSkinned) hasSkinned = true;
      if (mesh.isMesh) {
        mesh.castShadow = !disableShadow;
        mesh.receiveShadow = true;
        if (isSkinned) {
          // Generous conservative local bounding sphere so SkinnedMeshes cull cleanly when off-screen
          // WITHOUT ever prematurely clipping raised arms, ears, tails, or handheld tools!
          if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
          const bs = mesh.geometry.boundingSphere;
          if (bs && bs.radius < 1.85) {
            bs.center.set(0, Math.max(0.45, bs.center.y), 0);
            bs.radius = 1.85;
          }
          mesh.frustumCulled = true;
        } else {
          mesh.frustumCulled = true;
        }
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => upgradeToRealFeltMaterial(m, coatOverride, modelPath));
        } else if (mesh.material) {
          mesh.material = upgradeToRealFeltMaterial(mesh.material, coatOverride, modelPath);
        }
      }
    });

    // Upgrade Critter Net into a 5-bone GPU-skinned ragdoll cloth rig BEFORE primitive merging & shell-fur attachment!
    if (modelPath.includes('critter_net')) {
      if (rigCritterNetTemplateForRagdoll(template)) hasSkinned = true;
    }

    // Collapse multi-primitive GLB meshes into 2-3 vertex-colored draw calls BEFORE attaching Shell Fur!
    const feltTex = getMacroFeltTextures(this.maxAnisotropy);
    mergeCompatibleGlbPrimitives(template, modelPath, feltTex.fiberMottle, feltTex.fiberNormal, gltf.animations.length > 0);
    applyAnisotropyToObject(template, this.maxAnisotropy);

    // Attach optimized fur-only GPU-skinned/static merino-wool Shell Fur ONCE onto the template!
    attachRealWoolShellFur(template, modelPath);

    // Normalize -Z exported Phase 1-3 furniture models to +Z forward BEFORE grounding/centering!
    if (FLIP_Y_180_MODEL_RE.test(modelPath)) {
      template.rotation.y += Math.PI;
      template.updateMatrixWorld(true);
    }

    // Preserve exact ToolGrip pivot for handheld tools; otherwise ground & center static meshes cleanly.
    const toolGrip = template.getObjectByName('ToolGrip');
    if (toolGrip) {
      template.updateMatrixWorld(true);
      const gripWorld = new THREE.Vector3();
      toolGrip.getWorldPosition(gripWorld);
      template.position.sub(gripWorld);
    } else {
      const box = new THREE.Box3().setFromObject(template);
      if (!box.isEmpty()) {
        if (!hasSkinned) {
          template.position.x -= (box.min.x + box.max.x) * 0.5;
          template.position.z -= (box.min.z + box.max.z) * 0.5;
          template.position.y -= box.min.y;
        } else if (Math.abs(box.min.y) > 0.06) {
          template.position.y -= box.min.y;
        }
      }
    }

    const entry: UpgradedTemplateEntry = {
      scene: template,
      hasSkinned,
      animations: gltf.animations.map((c) => normalizeClipStartToZero(c))
    };
    this.upgradedCache.set(key, entry);
    return entry;
  }

  /**
   * Loads (or returns cached) upgraded template scene for GPU instancing batchers (trees, rocks, dig spots).
   */
  public loadUpgradedTemplate(modelPath: string, onReady: (template: THREE.Group) => void): void {
    if (!this.available.has(modelPath)) return;
    const cached = this.resolvedCache.get(modelPath);
    if (cached) {
      onReady(this.getOrBuildUpgradedTemplate(modelPath, cached).scene);
      return;
    }
    const pending = this.cache.get(modelPath) ?? this.loader.loadAsync(resolveAssetPath(modelPath)).catch(() => null);
    this.cache.set(modelPath, pending);
    void pending.then((gltf) => {
      if (!gltf) return;
      this.resolvedCache.set(modelPath, gltf);
      onReady(this.getOrBuildUpgradedTemplate(modelPath, gltf).scene);
    });
  }

  public loadOrFallback(
    modelPath: string,
    buildFallback: () => THREE.Group,
    onGlbReady?: (handle: LoadedAssetHandle) => void,
    coatOverride?: CoatVariant
  ): LoadedAssetHandle {
    const hasManifestGlb = this.available.has(modelPath);
    const cached = hasManifestGlb ? this.resolvedCache.get(modelPath) : undefined;
    const root = new THREE.Group();
    root.name = `asset:${modelPath}`;
    root.userData = { modelPath, assetSource: hasManifestGlb ? 'loading' : 'procedural' };

    const handle: LoadedAssetHandle = {
      root, modelPath, source: 'procedural', mixer: null, actions: {}, extraActions: {},
      activeClip: null, activeExtraClip: null, animTime: 0, toolMount: null, currentTool: null,
      toolWrapper: null, toolRodTip: null, toolIdleBobber: null, toolNetRagdoll: null, rigBones: null
    };

    // Never flash simplified placeholder art when a real `.glb` exists in manifest.json!
    // Leave the container cleanly empty while downloading, and fall back ONLY if absent or load fails.
    if (!hasManifestGlb) root.add(buildFallback());
    const needsPerInstanceGlow = /(challenge_lantern|melody_bell|paw_plate|star_shard|campfire_pit|player_house|shop_building|museum_dropoff|coastal_lighthouse|mushroom_gazebo|lamp_hydrant)/i.test(modelPath);

    const applyGltf = (gltf: GLTF) => {
      const tpl = this.getOrBuildUpgradedTemplate(modelPath, gltf, coatOverride);
      const clone = tpl.hasSkinned ? cloneSkinned(tpl.scene) : tpl.scene.clone(true);
      if (tpl.hasSkinned) deduplicateClonedSkeletons(clone);

      // Keep all static felt & shell-fur materials SHARED across clones; only clone materials that mutate emissive per-instance!
      if (needsPerInstanceGlow) {
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || m.userData.__isFurShell) return;
          const cloneIfDyn = (mat: THREE.Material) => {
            if (DYNAMIC_MAT_RE.test(mat.name || '') || DYNAMIC_MAT_RE.test(o.name || '') || modelPath.includes('star_shard')) {
              const cloned = mat.clone();
              cloned.onBeforeCompile = mat.onBeforeCompile;
              cloned.customProgramCacheKey = mat.customProgramCacheKey;
              cloned.userData.__isClonedInstanceMat = true;
              return cloned;
            }
            return mat;
          };
          if (Array.isArray(m.material)) m.material = m.material.map(cloneIfDyn);
          else if (m.material) m.material = cloneIfDyn(m.material);
        });
      }

      root.clear();
      root.add(clone);
      root.userData.assetSource = 'glb';
      handle.source = 'glb';
      handle.toolMount = clone.getObjectByName('ToolMount') ?? clone.getObjectByName('Arm_R') ?? null;

      // Snapshot exact bind-pose transforms of all dog rig bones once so additive tool choreography
      // never accumulates drift on bones un-keyed by `idle` (such as Leg_L / Leg_R).
      const trackedBoneNames = [
        'Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Ear_L', 'Ear_R',
        'Arm_L', 'Arm_R', 'ToolMount', 'Leg_L', 'Leg_R', 'Tail_0', 'Tail_1'
      ] as const;
      let rigBones: Record<string, RigBoneRest> | null = null;
      for (const bn of trackedBoneNames) {
        const obj = clone.getObjectByName(bn);
        if (obj) {
          rigBones ??= {};
          rigBones[bn] = {
            bone: obj,
            restPos: obj.position.clone(),
            restQuat: obj.quaternion.clone().normalize()
          };
        }
      }
      handle.rigBones = rigBones;

      if (tpl.animations.length > 0) {
        handle.mixer = new THREE.AnimationMixer(clone);
        for (const clip of tpl.animations) {
          const rawKey = clip.name.toLowerCase();
          const action = handle.mixer.clipAction(clip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          handle.extraActions[rawKey] = action;
          if ((EXPECTED_ANIMATION_CLIPS as readonly string[]).includes(rawKey)) {
            handle.actions[rawKey as CharacterAnimState] = action;
          }
        }
      }
      onGlbReady?.(handle);
    };

    if (hasManifestGlb) {
      if (cached) {
        // Instant zero-flicker synchronous clone when returning to Home or hopping islands!
        applyGltf(cached);
      } else {
        const pending = this.cache.get(modelPath) ?? this.loader.loadAsync(resolveAssetPath(modelPath)).catch(() => null);
        this.cache.set(modelPath, pending);
        void pending.then((gltf) => {
          if (!gltf) {
            // Only fall back to procedural geometry if the real GLB genuinely failed to load
            if (handle.source !== 'glb' && root.children.length === 0) {
              root.userData.assetSource = 'procedural';
              root.add(buildFallback());
            }
            return;
          }
          this.resolvedCache.set(modelPath, gltf);
          applyGltf(gltf);
        });
      }
    }
    return handle;
  }

  public playClip(handle: LoadedAssetHandle, state: CharacterAnimState): void {
    if (!handle.mixer || handle.activeClip === state) return;
    const next = handle.actions[state] ?? handle.actions.idle;
    if (!next) return;
    const prev = handle.activeClip ? handle.actions[handle.activeClip] : undefined;
    if (prev && prev !== next) prev.fadeOut(0.12);
    next.reset().fadeIn(0.12).play();
    handle.activeClip = state;
  }

  public playExtraClip(handle: LoadedAssetHandle, clipName: string): boolean {
    const key = clipName.toLowerCase();
    const next = handle.extraActions[key];
    if (!handle.mixer || !next) return false;
    if (handle.activeExtraClip === key) return true;
    const prev = handle.activeExtraClip ? handle.extraActions[handle.activeExtraClip] : undefined;
    if (prev && prev !== next) prev.fadeOut(0.12);
    next.reset().play();
    handle.activeExtraClip = key;
    return true;
  }

  public updateMixer(handle: LoadedAssetHandle, dt: number, speed = 1): void {
    if (!handle.mixer || dt <= 0) return;
    handle.animTime += dt * speed;
    const activeAction =
      (handle.activeClip ? handle.actions[handle.activeClip] : undefined) ??
      (handle.activeExtraClip ? handle.extraActions[handle.activeExtraClip] : undefined);
    if (activeAction) activeAction.setEffectiveTimeScale(speed);
    handle.mixer.update(dt);
  }
}
