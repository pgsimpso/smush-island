import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BREEDS, BREED_IDS } from '../src/data/breeds';
import { CRITTERS } from '../src/data/critters';
import { FURNITURE } from '../src/data/furniture';
import { TOOLS, WORLD_ASSETS } from '../src/data/items';
import { VILLAGERS } from '../src/data/villagers';
import * as THREE from 'three';
import { EXPECTED_ANIMATION_CLIPS } from '../src/render/AssetManager';
import { mergeCompatibleGlbPrimitives } from '../src/render/meshOptimizer';

describe('Data registries and ASSETS.md handoff parity', () => {
  const assetsMdPath = resolve(process.cwd(), 'ASSETS.md');
  const assetsMd = readFileSync(assetsMdPath, 'utf8');

  it('defines all 10 required smush-faced breeds in BreedConfig', () => {
    const requiredBreeds = [
      'pug',
      'english_bulldog',
      'french_bulldog',
      'boston_terrier',
      'brussels_griffon',
      'shih_tzu',
      'pekingese',
      'boxer',
      'japanese_chin',
      'affenpinscher'
    ];
    expect(BREED_IDS).toHaveLength(10);
    for (const id of requiredBreeds) {
      const cfg = BREEDS[id as keyof typeof BREEDS];
      expect(cfg, `Missing breed ${id}`).toBeDefined();
      expect(cfg.coats.length).toBeGreaterThanOrEqual(2);
      expect(cfg.modelPath).toMatch(/^\/assets\/models\/breeds\/.+\.glb$/);
    }
  });

  it('defines all 7 island characters, 12 critters/fossils, and >=12 furniture items', () => {
    expect(VILLAGERS).toHaveLength(7);
    expect(VILLAGERS.filter((v) => v.role === 'player')).toHaveLength(1);
    expect(VILLAGERS.filter((v) => v.role === 'shopkeeper')).toHaveLength(1);
    expect(VILLAGERS.filter((v) => v.role === 'curator')).toHaveLength(1);
    expect(VILLAGERS.filter((v) => v.role === 'villager')).toHaveLength(4);

    expect(CRITTERS).toHaveLength(12);
    expect(CRITTERS.filter((c) => c.category === 'water')).toHaveLength(4);
    expect(CRITTERS.filter((c) => c.category === 'land_air')).toHaveLength(4);
    expect(CRITTERS.filter((c) => c.category === 'fossil')).toHaveLength(4);

    expect(FURNITURE.length).toBeGreaterThanOrEqual(12);
  });

  it('documents every entity modelPath in ASSETS.md along with conventions and animation clips', () => {
    const allModelPaths = [
      ...Object.values(BREEDS).map((b) => ({ id: b.id, path: b.modelPath })),
      ...VILLAGERS.map((v) => ({ id: v.id, path: v.modelPath })),
      ...CRITTERS.map((c) => ({ id: c.id, path: c.modelPath })),
      ...FURNITURE.map((f) => ({ id: f.id, path: f.modelPath })),
      ...TOOLS.map((t) => ({ id: t.id, path: t.modelPath })),
      ...WORLD_ASSETS.map((w) => ({ id: w.id, path: w.modelPath }))
    ];

    for (const entry of allModelPaths) {
      const expectedPublicPath = `public${entry.path}`;
      expect(
        assetsMd,
        `ASSETS.md missing modelPath ${expectedPublicPath} for ${entry.id}`
      ).toContain(expectedPublicPath);
    }

    // Verify 3D conventions and expected animation clip names
    expect(assetsMd).toContain('1 unit = 1 meter');
    expect(assetsMd).toContain('Y-up');
    expect(assetsMd).toContain('+Z');
    expect(assetsMd).toContain('y = 0');
    for (const clip of EXPECTED_ANIMATION_CLIPS) {
      expect(assetsMd).toContain(`\`${clip}\``);
    }
  });

  it('verifies every manifest.json .glb exists, is valid glTF 2.0, and rigs/animated props include required nodes', () => {
    const manifestPath = resolve(process.cwd(), 'public/assets/models/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { models: string[] };
    expect(manifest.models.length).toBeGreaterThanOrEqual(78);

    // All 12 critters & fossils, all 4 tools, all 14 furniture items, and all interior/puzzle props must have dedicated GLB assets
    for (const critter of CRITTERS) {
      expect(manifest.models, `Missing critter/fossil GLB ${critter.modelPath}`).toContain(critter.modelPath);
    }
    for (const tool of TOOLS) {
      expect(manifest.models, `Missing tool GLB ${tool.modelPath}`).toContain(tool.modelPath);
    }
    for (const furn of FURNITURE) {
      expect(manifest.models, `Missing furniture GLB ${furn.modelPath}`).toContain(furn.modelPath);
    }
    expect(manifest.models, 'Missing cliff_ramp.glb').toContain('/assets/models/props/cliff_ramp.glb');
    for (const p of [
      'melody_bell', 'paw_boulder', 'paw_plate', 'puzzle_reset',
      'fossil_plinth', 'gacha_machine',
      'cozy_quilt_bed', 'wardrobe_mirror', 'cottage_window', 'loan_ledger_crate',
      'shop_checkout_counter', 'hot_item_chalkboard', 'museum_reception_desk',
      'pug_stop_kiosk', 'recipe_bottle', 'glowing_bell_spot'
    ]) {
      expect(manifest.models, `Missing ${p}.glb`).toContain(`/assets/models/props/${p}.glb`);
    }
    for (const nt of ['bell_tree_sapling', 'bell_tree_young', 'bell_tree_mature']) {
      expect(manifest.models, `Missing ${nt}.glb`).toContain(`/assets/models/nature/${nt}.glb`);
    }

    for (const rel of manifest.models) {
      const diskPath = resolve(process.cwd(), 'public', rel.replace(/^\/+/, ''));
      expect(existsSync(diskPath), `Missing manifest GLB on disk: ${diskPath}`).toBe(true);
      const buf = readFileSync(diskPath);
      expect(buf.subarray(0, 4).toString('ascii'), `Bad GLB magic in ${rel}`).toBe('glTF');
      expect(buf.readUInt32LE(4), `Bad GLB version in ${rel}`).toBe(2);
      const jsonLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
        skins?: unknown[];
        nodes?: Array<{ name?: string }>;
        animations?: Array<{ name?: string; samplers?: Array<{ input: number; output: number }> }>;
        accessors?: Array<{ min?: number[]; max?: number[] }>;
      };

      const nodeNames = new Set((gltf.nodes ?? []).map((n) => n.name));
      if (rel.includes('/villagers/') || rel.includes('/breeds/')) {
        expect(gltf.skins?.length ?? 0, `Character ${rel} missing skeleton skin`).toBeGreaterThanOrEqual(1);
        expect(nodeNames.has('ToolMount'), `Character ${rel} missing ToolMount bone`).toBe(true);
        const animNames = new Set((gltf.animations ?? []).map((a) => (a.name ?? '').toLowerCase()));
        for (const clip of EXPECTED_ANIMATION_CLIPS) {
          expect(animNames.has(clip), `Character ${rel} missing clip ${clip}`).toBe(true);
        }
        // Every character clip MUST start at t=0.0 so loops never hang for 41.7ms on wrap!
        for (const anim of gltf.animations ?? []) {
          const inpIdx = anim.samplers?.[0]?.input;
          if (inpIdx !== undefined) {
            const minT = gltf.accessors?.[inpIdx]?.min?.[0] ?? 0;
            expect(minT, `${rel} clip ${anim.name} starts at ${minT}s instead of 0.0s`).toBeLessThan(1e-4);
          }
        }
      }
      if (rel.endsWith('/tuxedo_boston_otter.glb')) {
        expect(gltf.skins?.length ?? 0, 'tuxedo_boston_otter.glb missing skeleton skin').toBeGreaterThanOrEqual(1);
        const animNames = new Set((gltf.animations ?? []).map((a) => (a.name ?? '').toLowerCase()));
        expect(animNames.has('swim'), 'tuxedo_boston_otter.glb missing swim animation clip').toBe(true);
      }
      if (rel.includes('/tools/')) {
        expect(nodeNames.has('ToolGrip'), `Tool ${rel} missing ToolGrip marker`).toBe(true);
      }
      if (rel.endsWith('/fishing_rod.glb')) {
        expect(nodeNames.has('RodTip'), 'fishing_rod.glb missing RodTip marker').toBe(true);
        expect(nodeNames.has('IdleBobber'), 'fishing_rod.glb missing IdleBobber node').toBe(true);
      }
      if (rel.endsWith('/player_house.glb')) {
        expect(nodeNames.has('ChimneyEmitter'), 'player_house.glb missing ChimneyEmitter node').toBe(true);
      }
      if (rel.endsWith('/campfire_pit.glb')) {
        for (const fl of ['Flame_Outer', 'Flame_Mid', 'Flame_Inner']) {
          expect(nodeNames.has(fl), `campfire_pit.glb missing ${fl} node`).toBe(true);
        }
      }
      if (rel.endsWith('/seaplane.glb')) {
        expect(nodeNames.has('Propeller'), 'seaplane.glb missing Propeller node').toBe(true);
      }
      if (rel.endsWith('/treasure_chest.glb')) {
        expect(nodeNames.has('ChestLid'), 'treasure_chest.glb missing ChestLid node').toBe(true);
      }
      if (rel.endsWith('/challenge_lantern.glb')) {
        expect(nodeNames.has('LanternGlow'), 'challenge_lantern.glb missing LanternGlow node').toBe(true);
      }
      if (rel.endsWith('/coastal_lighthouse.glb')) {
        expect(nodeNames.has('BeaconLight'), 'coastal_lighthouse.glb missing BeaconLight node').toBe(true);
      }
      if (rel.endsWith('/mushroom_gazebo.glb')) {
        expect(nodeNames.has('FairyGlow'), 'mushroom_gazebo.glb missing FairyGlow node').toBe(true);
      }
      if (rel.endsWith('/melody_bell.glb')) {
        expect(nodeNames.has('BellGlow'), 'melody_bell.glb missing BellGlow node').toBe(true);
      }
      if (rel.endsWith('/paw_plate.glb')) {
        expect(nodeNames.has('PlateGlow'), 'paw_plate.glb missing PlateGlow node').toBe(true);
      }
      if (rel.endsWith('/gacha_machine.glb')) {
        expect(nodeNames.has('GachaDial'), 'gacha_machine.glb missing GachaDial node').toBe(true);
      }
    }
  });

  it('verifies every GLB path referenced in WorldRenderer.ts and interiors.ts exists in manifest.json and EaselCanvasMesh survives meshOptimizer', () => {
    const manifestPath = resolve(process.cwd(), 'public/assets/models/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { models: string[] };
    const manifestSet = new Set(manifest.models);

    for (const relSrc of ['src/render/WorldRenderer.ts', 'src/render/interiors.ts']) {
      const src = readFileSync(resolve(process.cwd(), relSrc), 'utf8');
      const matches = src.matchAll(/['"`](\/assets\/models\/[^'"`$]+\.glb)['"`]/g);
      for (const m of matches) {
        const glbPath = m[1];
        expect(manifestSet.has(glbPath), `Missing GLB ${glbPath} referenced in ${relSrc}`).toBe(true);
      }
    }

    // Verify EaselCanvasMesh is preserved by meshOptimizer so Stitch Studio artwork binds cleanly
    const root = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshStandardMaterial({ color: '#8a5a3c' }));
    leg.name = 'LegL';
    const canvas = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshStandardMaterial({ color: '#fffef9', name: 'EaselCanvas' }));
    canvas.name = 'EaselCanvasMesh';
    root.add(leg, canvas);
    mergeCompatibleGlbPrimitives(root, '/assets/models/furniture/pattern_easel.glb', null, null, false);
    expect(root.getObjectByName('EaselCanvasMesh')).toBeDefined();
  });
});
