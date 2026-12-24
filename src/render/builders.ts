import * as THREE from 'three';
import { getBreedConfig, getCoatVariant } from '../data/breeds';
import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import type { AccessoryId, BreedId, FurnitureStyleKind, ToolId } from '../data/types';
import { HOUSE_DEPTH, HOUSE_WIDTH, type CharacterAnimState } from '../game/worldMap';
import { getMacroFeltTextures } from './feltFur';

export interface ProceduralDogRig {
  root: THREE.Group; bodyPivot: THREE.Group; headGroup: THREE.Group;
  tailGroup: THREE.Group; legs: THREE.Mesh[]; toolMount: THREE.Group; currentTool: ToolId | null;
}

type V3 = [number, number, number];
interface Opts { r?: V3; s?: V3; sh?: boolean; ro?: number; me?: number; e?: string; ei?: number; a?: number; tm?: boolean; n?: string; }
type Spec = [string, number[], string, V3, Opts?];

const mCache = new Map<string, THREE.MeshStandardMaterial>();
export function makeMat(color: string, ro = 0.85, e?: string, ei = 0, a = 1, me = 0.04, tm = true): THREE.MeshStandardMaterial {
  const k = `${color}|${ro}|${me}|${e ?? ''}|${ei}|${a}|${tm ? 1 : 0}`;
  let m = mCache.get(k);
  if (!m) {
    const isFeltFallback = me < 0.25 && !e && a >= 1 && ro >= 0.65 && typeof document !== 'undefined';
    const feltTex = isFeltFallback ? getMacroFeltTextures() : null;
    if (isFeltFallback && feltTex) {
      m = new THREE.MeshPhysicalMaterial({
        color,
        roughness: Math.max(0.88, ro),
        metalness: 0.0,
        sheen: 0.42,
        sheenRoughness: 0.84,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff5e4'), 0.28),
        map: feltTex.fiberMottle,
        normalMap: feltTex.fiberNormal,
        normalScale: new THREE.Vector2(0.82, 0.82),
        toneMapped: tm
      });
    } else {
      m = new THREE.MeshStandardMaterial({
        color, roughness: ro, metalness: me, emissive: e ? new THREE.Color(e) : undefined,
        emissiveIntensity: ei, transparent: a < 1, opacity: a, side: a < 1 ? THREE.DoubleSide : THREE.FrontSide,
        toneMapped: tm
      });
    }
    if (!e) mCache.set(k, m);
  }
  return m;
}

const gCache = new Map<string, THREE.BufferGeometry>();
const mkGeo = (k: string, d: number[]): THREE.BufferGeometry => {
  const key = `${k}|${d.join(',')}`;
  let g = gCache.get(key);
  if (!g) {
    g = k === 'b' ? new THREE.BoxGeometry(d[0], d[1], d[2]) : k === 's' ? new THREE.SphereGeometry(d[0], d[1] ?? 10, Math.max(6, (d[1] ?? 10) - 2))
      : k === 'c' ? new THREE.CylinderGeometry(d[0], d[1], d[2], d[3] ?? 8) : k === 'k' ? new THREE.ConeGeometry(d[0], d[1], d[2] ?? 6, 1, Boolean(d[3]))
      : k === 't' ? new THREE.TorusGeometry(d[0], d[1], 6, d[2] ?? 12) : k === 'p' ? new THREE.CapsuleGeometry(d[0], d[1], 4, 7)
      : k === 'd' ? new THREE.DodecahedronGeometry(d[0], d[1] ?? 0) : new THREE.CircleGeometry(d[0], 10);
    gCache.set(key, g);
  }
  return g;
};

function addParts(parent: THREE.Object3D, specs: Spec[], pal: Record<string, THREE.Material> = {}): THREE.Mesh[] {
  return specs.map(([k, d, mc, pos, o]) => {
    const mesh = new THREE.Mesh(mkGeo(k, d), pal[mc] ?? makeMat(mc, o?.ro ?? 0.85, o?.e, o?.ei ?? 0, o?.a ?? 1, o?.me ?? 0.04, o?.tm ?? true));
    mesh.position.set(...pos);
    if (o?.r) mesh.rotation.set(...o.r);
    if (o?.s) mesh.scale.set(...o.s);
    mesh.castShadow = mesh.receiveShadow = o?.sh ?? true;
    if (o?.n) mesh.name = o.n;
    parent.add(mesh);
    return mesh;
  });
}

const grp = (specs: Spec[], pal?: Record<string, THREE.Material>) => { const g = new THREE.Group(); addParts(g, specs, pal); return g; };
const NS: Opts = { sh: false }, NW: Opts = { sh: false, ro: 0.26, e: '#ffbe55', ei: 0.45, tm: false, n: 'night_window' };
const TOOLS_S: Record<ToolId, Spec[]> = {
  fishing_rod: [['c', [0.015, 0.025, 1.15, 7], '#9c6639', [0, 0.42, 0.36], { r: [1, 0, 0], ro: 0.56 }], ['c', [0.045, 0.045, 0.04], '#e06b58', [0.03, 0.14, 0.16], { r: [0, 0, 1.57], sh: false, ro: 0.32, me: 0.85 }]],
  critter_net: [['c', [0.018, 0.022, 0.85, 7], '#9c6639', [0, 0.25, 0.28], { r: [1.07, 0, 0], ro: 0.56 }], ['t', [0.19, 0.018, 14], '#e06b58', [0, 0.56, 0.65], { r: [0.56, 0, 0], sh: false, ro: 0.36 }], ['k', [0.18, 0.32, 10, 1], '#f5f5f0', [0, 0.46, 0.76], { r: [-1, 0, 0], sh: false, a: 0.72 }]],
  shovel: [['c', [0.02, 0.022, 0.88, 7], '#9c6639', [0, 0.26, 0.26], { r: [1.07, 0, 0], ro: 0.56 }], ['b', [0.18, 0.24, 0.03], '#c6d0da', [0, 0.54, 0.58], { r: [1.07, 0, 0], ro: 0.26, me: 0.9 }]],
  axe: [['c', [0.022, 0.025, 0.78, 7], '#9c6639', [0, 0.24, 0.24], { r: [0.94, 0, 0], ro: 0.56 }], ['b', [0.06, 0.2, 0.24], '#c6d0da', [0, 0.5, 0.52], { r: [0.94, 0, 0], ro: 0.26, me: 0.9 }]],
  watering_can: [['c', [0.13, 0.15, 0.26, 12], '#7bc9b8', [0, 0.08, 0.18], { ro: 0.78 }], ['c', [0.024, 0.036, 0.28, 8], '#7bc9b8', [0, 0.16, 0.36], { r: [0.95, 0, 0], ro: 0.78 }], ['c', [0.06, 0.03, 0.06, 10], '#f5cf60', [0, 0.24, 0.48], { r: [0.95, 0, 0], ro: 0.32, me: 0.75 }], ['t', [0.11, 0.022, 12], '#e89d6b', [0, 0.12, 0.04], { r: [0, 1.57, 0], sh: false }]]
};

export function buildProceduralDog(breedId: BreedId, coatId?: string, accOvr?: AccessoryId): ProceduralDogRig {
  const cfg = getBreedConfig(breedId), coat = getCoatVariant(breedId, coatId), acc = accOvr ?? cfg.defaultAccessory;
  const p = cfg.proportions, tr = cfg.traits, hr = p.headRadius;
  const pal = { p: makeMat(coat.primary, 0.88), s: makeMat(coat.secondary, 0.88), m: makeMat(coat.mask, 0.82), b: makeMat(coat.belly, 0.9), a: makeMat(coat.accent, 0.72), e: makeMat('#18161a', 0.2), w: makeMat('#ffffff', 0.1), n: makeMat('#19171a', 0.35), t: makeMat('#ec8295', 0.65) };
  const root = new THREE.Group(); root.name = `dog_${breedId}`;
  const bodyPivot = new THREE.Group(); root.add(bodyPivot);

  const lx = p.bodyWidth * 0.34, lz = p.bodyLength * 0.3, by = p.legHeight + p.bodyHeight * 0.48;
  const legs = addParts(bodyPivot, [[-lx, lz], [lx, lz], [-lx, -lz], [lx, -lz]].map(([x, z]): Spec => ['c', [p.legRadius * 0.92, p.legRadius, p.legHeight], tr.tuxedoChest && z > 0 ? 'b' : 'p', [x, p.legHeight * 0.5, z]]), pal);

  const bSp: Spec[] = [
    ['b', [p.bodyWidth, p.bodyHeight, p.bodyLength], 'p', [0, by, 0]],
    ['s', [p.bodyWidth * 0.48, 12], tr.tuxedoChest ? 'b' : 'p', [0, by - 0.01, p.bodyLength * 0.36], { s: [1, p.bodyHeight / p.bodyWidth, 0.72] }]
  ];
  if (tr.lionMane) bSp.push(['t', [p.bodyWidth * 0.44, hr * 0.42], breedId === 'japanese_chin' ? 'b' : 's', [0, by + p.bodyHeight * 0.25, p.bodyLength * 0.24], { r: [1.13, 0, 0] }]);
  if (acc === 'vest_bowtie') {
    bSp.push(['b', [p.bodyWidth + 0.04, p.bodyHeight * 0.88, p.bodyLength * 0.78], '#2d6b57', [0, by, 0.02]], ...[-1, 1].map((s): Spec => ['k', [0.055, 0.1, 4], 'a', [s * 0.045, by + p.bodyHeight * 0.35, p.bodyLength * 0.48], { r: [0, 0, s * 1.57], sh: false }]));
  } else if (acc === 'scarf') bSp.push(['t', [p.bodyWidth * 0.36, 0.06], 'a', [0, by + p.bodyHeight * 0.4, p.bodyLength * 0.22], { r: [1.41, 0, 0], sh: false }]);
  addParts(bodyPivot, bSp, pal);

  const hSp: Spec[] = [
    ['s', [hr, 14], 'p', [0, 0, 0], { s: [1.06, 0.96, 0.95] }],
    ['b', [p.snoutWidth, hr * 0.56, p.snoutDepth], tr.darkMask ? 'm' : 's', [0, -hr * 0.16, hr * 0.88 + p.snoutDepth * 0.35]],
    ['s', [hr * 0.17, 8], 'n', [0, -hr * 0.04, hr * 0.94 + p.snoutDepth * 0.65], { s: [1.25, 0.85, 0.65], sh: false }]
  ];
  if (tr.foreheadBlaze) hSp.push(['b', [hr * 0.34, hr * 1.15, hr * 0.25], 'b', [0, hr * 0.12, hr * 0.85], NS]);
  if (tr.heavyJowls) hSp.push(...[-1, 1].map((s): Spec => ['s', [hr * 0.28, 8], tr.tuxedoChest ? 'b' : 'p', [s * p.snoutWidth * 0.52, -hr * 0.32, hr * 0.82], NS]), ['b', [p.snoutWidth * 0.34, 0.025, 0.03], 't', [0, -hr * 0.42, hr * 0.96], NS]);
  if (tr.foreheadWrinkles) hSp.push(...[0, 1].map((i): Spec => ['b', [p.snoutWidth * (0.88 - i * 0.2), 0.018, 0.022], 's', [0, hr * (0.28 + i * 0.14), hr * 0.92], NS]));
  if (tr.scruffyBeard) hSp.push(['k', [hr * 0.52, hr * 0.72, 7], breedId === 'shih_tzu' ? 'b' : 's', [0, -hr * 0.56, hr * 0.76], { r: [3.14, 0, 0] }]);
  if (tr.fluffyTopknot) hSp.push(['s', [hr * 0.46], 'p', [0, hr * 1.15, hr * 0.12], { s: [1.05, 1.15, 1.05] }]);

  const ek = tr.darkMask || breedId === 'japanese_chin' || breedId === 'boston_terrier' ? 'm' : 's';
  for (const s of [-1, 1]) {
    hSp.push(['s', [hr * 0.16, 8], 'e', [s * hr * 0.45, hr * 0.13, hr * 0.84], NS], ['s', [hr * 0.055, 6], 'w', [s * hr * 0.45 + 0.015, hr * 0.19, hr * 0.97], NS]);
    if (tr.cheekRuffs) hSp.push(['s', [hr * 0.28, 8], breedId === 'shih_tzu' ? 'b' : 'p', [s * hr * 0.85, -hr * 0.18, hr * 0.45], { s: [1.15, 0.85, 0.9], sh: false }]);
    if (tr.bushyBrows) hSp.push(['b', [hr * 0.42, 0.045, 0.055], 's', [s * hr * 0.42, hr * 0.34, hr * 0.9], { r: [0, 0, s * -0.15], sh: false }]);
    if (cfg.earStyle === 'bat_upright') hSp.push(['p', [hr * 0.25, hr * 0.56], 'p', [s * hr * 0.68, hr * 1.05, 0], { r: [0, 0, s * -0.18], s: [0.95, 1, 0.42] }], ['p', [hr * 0.14, hr * 0.36], 't', [s * hr * 0.68, hr * 1.02, hr * 0.09], { r: [0, 0, s * -0.18], s: [0.9, 1, 0.3], sh: false }]);
    else if (cfg.earStyle === 'pointed_upright' || cfg.earStyle === 'perky_small') { const h = cfg.earStyle === 'pointed_upright' ? 0.9 : 0.52; hSp.push(['k', [hr * 0.26, hr * h], ek, [s * hr * 0.63, hr * (0.62 + h * 0.42), 0.02], { r: [0, 0, s * -0.2], s: [0.9, 1, 0.45] }]); }
    else if (cfg.earStyle === 'button_folded' || cfg.earStyle === 'rose' || cfg.earStyle === 'semi_floppy') hSp.push(['b', [hr * 0.44, hr * 0.52, hr * 0.18], ek, [s * hr * 0.9, hr * 0.42, hr * 0.14], { r: [0, s * -0.3, s * 0.45] }]);
    else hSp.push(['b', [hr * 0.34 * (cfg.earStyle === 'wide_feathered' ? 1.25 : 1), hr * 1.15, hr * 0.26], ek, [s * hr * 1.02, hr * 0.05, 0.02], { r: [0, 0, s * 0.22] }]);
  }
  if (acc === 'round_glasses') hSp.push(...[-1, 1].flatMap((s): Spec[] => [['t', [hr * 0.25, 0.015], '#d9a845', [s * hr * 0.45, hr * 0.13, hr * 0.895], { sh: false, ro: 0.24, me: 0.9 }], ['o', [hr * 0.23], '#dceeff', [s * hr * 0.45, hr * 0.13, hr * 0.893], { sh: false, ro: 0.12, a: 0.45 }]]), ['b', [hr * 0.32, 0.016, 0.016], '#d9a845', [0, hr * 0.13, hr * 0.895], { sh: false, ro: 0.24, me: 0.9 }]);
  else if (acc === 'bow') hSp.push(['b', [0.16, 0.06, 0.05], 'a', [hr * 0.4, hr * 0.92, hr * 0.25], { r: [0, 0, -0.35], sh: false }]);
  else if (acc === 'flower_clip') hSp.push(['d', [0.065], 'a', [0.06, hr * 1.48, hr * 0.2], NS]);
  else if (acc === 'headband') hSp.push(['t', [hr * 0.95, 0.032, 14], 'a', [0, hr * 0.46, 0], { r: [1.57, 0, 0], sh: false }]);

  const headGroup = grp(hSp, pal);
  headGroup.position.set(0, by + p.bodyHeight * 0.56 + hr * 0.58, p.bodyLength * 0.38);
  const tailGroup = grp([
    cfg.tailStyle === 'curled_donut' ? ['t', [0.085, 0.036], 'p', [0, 0.06, -0.02], { r: [0, 1.57, 0] }]
      : cfg.tailStyle === 'plume_curled' || cfg.tailStyle === 'feathered_curled' ? ['p', [0.058, 0.16], breedId === 'japanese_chin' ? 'b' : 's', [0, 0.11, 0.04], { r: [0.72, 0, 0] }]
      : cfg.tailStyle === 'docked_upright' ? ['c', [0.032, 0.04, 0.14, 7], 'p', [0, 0.07, -0.03], { r: [-0.35, 0, 0], sh: false }]
      : ['s', [cfg.tailStyle === 'tiny_stub' ? 0.045 : 0.06, 8], 'p', [0, 0.02, -0.03], NS]
  ], pal);
  tailGroup.position.set(0, by + p.bodyHeight * 0.28, -p.bodyLength * 0.48);
  const toolMount = new THREE.Group();
  toolMount.position.set(p.bodyWidth * 0.56, p.legHeight + 0.06, p.bodyLength * 0.28);
  bodyPivot.add(headGroup, tailGroup, toolMount);
  return { root, bodyPivot, headGroup, tailGroup, legs, toolMount, currentTool: null };
}

export function buildHeldToolMesh(toolId: ToolId): THREE.Group {
  return grp(TOOLS_S[toolId]);
}

export function setDogHeldTool(rig: ProceduralDogRig, toolId: ToolId | null) {
  if (rig.currentTool === toolId) return;
  rig.currentTool = toolId; rig.toolMount.clear();
  if (toolId) addParts(rig.toolMount, TOOLS_S[toolId]);
}

export function animateProceduralDog(rig: ProceduralDogRig, anim: CharacterAnimState, t: number, swing: number) {
  const w = anim === 'walk', hw = anim === 'happy_wiggle', s = Math.sin(t * 12);
  rig.tailGroup.rotation.y = Math.sin(t * (hw ? 18 : w ? 11 : 4.5)) * (hw ? 0.48 : w ? 0.26 : 0.14);
  rig.bodyPivot.position.y = w ? Math.abs(s) * 0.055 : hw ? Math.abs(Math.sin(t * 14)) * 0.12 : Math.sin(t * 2.6) * 0.014;
  rig.bodyPivot.rotation.z = w ? s * 0.06 : hw ? Math.sin(t * 16) * 0.14 : 0;
  rig.headGroup.rotation.z = w ? -s * 0.05 : hw ? Math.sin(t * 16) * 0.16 : Math.sin(t * 1.4) * 0.03;
  rig.legs.forEach((leg, i) => { leg.rotation.x = w ? s * 0.42 * (i === 0 || i === 3 ? 1 : -1) : 0; });
  rig.toolMount.rotation.x = swing > 0 ? Math.sin((swing / 0.32) * Math.PI) * 0.95 : 0;
}

export function buildProceduralCritter(id: string, asShadow = false): THREE.Group {
  if (asShadow) return grp([['s', [0.22], '#193545', [0, 0.04, 0], { s: [0.85, 0.25, 1.55], sh: false, a: 0.62 }], ['k', [0.14, 0.24, 5], '#193545', [0, 0.04, -0.34], { r: [1.57, 0, 0], sh: false, a: 0.62 }]]);
  const def = CRITTERS_BY_ID[id], pal = { p: makeMat(def?.colors.primary ?? '#e2c191'), s: makeMat(def?.colors.secondary ?? '#332b29'), a: makeMat(def?.colors.accent ?? '#e8f7ff') };
  if (id === 'teacup_bumble_pug' || id === 'bat_eared_frenchie_moth') {
    const m = id === 'bat_eared_frenchie_moth', sp: Spec[] = [['s', [0.16], 'p', [0, 0.16, 0], { s: [1, 0.85, 1.2] }], ['b', [0.11, 0.08, 0.05], 's', [0, 0.14, 0.18], NS]];
    if (!m) sp.push(['c', [0.162, 0.162, 0.07, 10], 's', [0, 0.16, 0], { r: [1.57, 0, 0], sh: false }]);
    for (const s of [-1, 1]) {
      sp.push(['s', [0.025, 6], '#151316', [s * 0.06, 0.2, 0.16], { sh: false, ro: 0.2 }], ['b', [m ? 0.24 : 0.16, 0.018, m ? 0.18 : 0.11], m ? def.colors.primary : '#e8f8ff', [s * (m ? 0.2 : 0.15), 0.25, -0.02], { r: [0, 0, s * 0.28], sh: false, ro: 0.4, a: m ? 0.88 : 0.72, n: s < 0 ? 'wing_left' : 'wing_right' }]);
      if (m) sp.push(['p', [0.032, 0.07], 'a', [s * 0.07, 0.31, 0.08], NS]);
    }
    return grp(sp, pal);
  }
  if (id === 'bearded_griffon_caterpillar') return grp([...[0, 1, 2, 3].map((i): Spec => ['s', [i ? 0.095 : 0.12, 8], i % 2 === 0 && i > 0 ? 's' : 'p', [0, 0.1, 0.18 - i * 0.13]]), ['k', [0.08, 0.11], 'a', [0, 0.05, 0.26], { r: [3.14, 0, 0], sh: false }]], pal);
  return grp([['s', [0.17], 'p', [0, 0.13, 0], { s: [1.05, 0.78, 1.22] }], ['b', [0.16, 0.12, 0.1], 's', [0, 0.11, 0.19], NS]], pal);
}

const FURN: Record<FurnitureStyleKind, Spec[]> = {
  plushie: [['s', [0.22], 'p', [0, 0.22, 0]], ['s', [0.18], 'p', [0, 0.48, 0.04]], ['b', [0.14, 0.1, 0.07], 's', [0, 0.45, 0.19], NS], ['t', [0.14, 0.03], 'a', [0, 0.35, 0.02], { r: [1.57, 0, 0], sh: false }]],
  rug: [['b', [1.86, 0.035, 0.88], 'p', [0, 0.018, 0]], ['b', [1.66, 0.04, 0.68], 's', [0, 0.02, 0], NS], ...[-0.42, 0.42].map((x): Spec => ['c', [0.12, 0.12, 0.045, 10], 'a', [x, 0.023, 0], NS])],
  bench: [['b', [1.76, 0.1, 0.56], 'p', [0, 0.42, 0.05]], ['b', [1.76, 0.36, 0.09], 'p', [0, 0.68, -0.2]], ...[-0.78, 0.78].flatMap((x): Spec[] => [['b', [0.12, 0.44, 0.56], 'a', [x, 0.22, 0.04]], ['s', [0.08, 8], 's', [x, 0.54, 0.28], NS]])],
  lamp_hydrant: [['c', [0.17, 0.22, 0.68, 10], 'p', [0, 0.34, 0]], ['c', [0.06, 0.06, 0.48], 'p', [0, 0.46, 0], { r: [0, 0, 1.57], sh: false }], ['c', [0.05, 0.06, 0.28], 'a', [0, 0.8, 0], NS], ['s', [0.18], '#ffd97d', [0, 1.04, 0], { sh: false, ro: 0.22, e: '#ffca64', ei: 1.65, tm: false }], ['k', [0.22, 0.14, 8], 'a', [0, 1.24, 0], NS]],
  mailbox: [['b', [0.12, 0.78, 0.12], 'a', [0, 0.39, 0]], ['b', [0.42, 0.32, 0.52], 'p', [0, 0.88, 0]], ['k', [0.38, 0.24, 4], 's', [0, 1.14, 0], { r: [0, 0.79, 0] }]],
  table: [['b', [1.76, 0.1, 0.84], 'p', [0, 0.72, 0]], ['b', [0.54, 0.11, 0.86], 's', [0, 0.725, 0], NS], ['c', [0.18, 0.16, 0.04, 10], 'a', [0, 0.79, 0], NS], ...[-0.74, 0.74].flatMap((x) => [-0.32, 0.32].map((z): Spec => ['c', [0.05, 0.05, 0.7, 7], 'p', [x, 0.35, z]]))],
  dog_bed: [['b', [1.74, 0.28, 0.86], 'p', [0, 0.14, 0]], ['b', [1.42, 0.24, 0.62], 's', [0, 0.18, 0.04], NS], ['b', [0.42, 0.12, 0.24], 'a', [-0.48, 0.31, -0.05], NS]],
  stool: [['c', [0.32, 0.3, 0.1, 12], 'p', [0, 0.46, 0]], ['c', [0.14, 0.14, 0.11, 10], 'a', [0, 0.465, 0], NS], ...[0, 1, 2, 3].map((i): Spec => ['c', [0.045, 0.04, 0.46, 7], 's', [Math.cos(i * 1.57 + 0.79) * 0.2, 0.23, Math.sin(i * 1.57 + 0.79) * 0.2]])],
  plant: [['c', [0.24, 0.18, 0.36, 10], 's', [0, 0.18, 0]], ...[0, 1, 2, 3, 4].map((i): Spec => ['s', [0.24, 8], i % 2 ? 'a' : 'p', [Math.cos(i * 1.26) * 0.16, 0.62 + (i % 2) * 0.14, Math.sin(i * 1.26) * 0.16], { r: [0, -i * 1.26, -0.35], s: [0.65, 1.45, 0.35] }])],
  fountain: [['c', [0.86, 0.92, 0.42, 14], 'p', [0, 0.21, 0]], ['c', [0.74, 0.74, 0.38, 14], 's', [0, 0.24, 0], NS], ['c', [0.22, 0.28, 0.84, 10], 'a', [0, 0.68, 0]], ['s', [0.22], 'p', [0, 1.24, 0]]],
  picnic: [['b', [1.88, 0.03, 1.88], 'p', [0, 0.015, 0]], ...[-0.45, 0.45].map((x): Spec => ['b', [0.86, 0.035, 0.86], 's', [x, 0.018, x], NS]), ['b', [0.42, 0.28, 0.32], 'a', [0.46, 0.16, -0.45]]],
  bookshelf: [['b', [1.76, 1.5, 0.6], 'p', [0, 0.75, 0]], ...[0, 1, 2].flatMap((r) => [0, 1, 2, 3, 4].map((c): Spec => ['b', [0.24, 0.28, 0.42], (r + c) % 2 ? 'a' : 's', [-0.62 + c * 0.31, 0.32 + r * 0.42, 0.12], NS]))],
  campfire: [...[0, 1, 2, 3, 4, 5, 6, 7].map((i): Spec => ['d', [0.11], 'p', [Math.cos(i * 0.785) * 0.34, 0.09, Math.sin(i * 0.785) * 0.34]]), ['k', [0.2, 0.48], '#ff8a3d', [0, 0.28, 0], { sh: false, ro: 0.3, e: '#ff7b29', ei: 1.55, tm: false }], ['k', [0.11, 0.3, 5], '#ffe169', [0, 0.22, 0], { sh: false, ro: 0.2, e: '#ffe169', ei: 1.85, tm: false }]],
  stand: [['b', [0.86, 0.78, 0.72], 'p', [0, 0.39, 0]], ...[-0.36, 0.36].map((x): Spec => ['c', [0.04, 0.04, 1.48, 6], 's', [x, 0.74, -0.26], NS]), ['b', [0.96, 0.14, 0.86], 'a', [0, 1.48, 0.02], { r: [0.15, 0, 0] }]],
  wall_wreath: [['t', [0.26, 0.09, 14], 'p', [0, 0, 0.06]], ['s', [0.09, 8], 's', [-0.18, 0.18, 0.14], NS], ['s', [0.09, 8], 'a', [0.18, 0.16, 0.14], NS], ['s', [0.09, 8], 's', [0, -0.22, 0.14], NS]],
  ceiling_lamp: [['c', [0.02, 0.02, 0.55, 6], 'a', [0, 0.28, 0], NS], ['k', [0.34, 0.32, 12], 'p', [0, -0.04, 0]], ['s', [0.13, 10], '#ffe394', [0, -0.18, 0], { sh: false, ro: 0.2, e: '#ffd068', ei: 1.65, tm: false }]],
  wall_frame: [['b', [0.68, 0.62, 0.08], 'p', [0, 0, 0.04]], ['b', [0.54, 0.48, 0.09], 's', [0, 0, 0.05], NS], ['s', [0.11, 8], 'a', [0, 0, 0.1], NS]],
  stereo_radio: [['b', [0.74, 0.46, 0.42], 'p', [0, 0.23, 0]], ['c', [0.14, 0.14, 0.04, 12], 's', [-0.2, 0.24, 0.22], { r: [1.57, 0, 0], sh: false }], ['c', [0.14, 0.14, 0.04, 12], 's', [0.2, 0.24, 0.22], { r: [1.57, 0, 0], sh: false }], ['b', [0.22, 0.12, 0.04], 'a', [0, 0.3, 0.22], NS]],
  workbench: [['b', [1.56, 0.12, 0.78], 'p', [0, 0.78, 0]], ['b', [1.38, 0.08, 0.62], 's', [0, 0.28, 0]], ...[-0.64, 0.64].flatMap((x) => [-0.28, 0.28].map((z): Spec => ['c', [0.06, 0.06, 0.78, 7], 'p', [x, 0.39, z]])), ['b', [0.28, 0.12, 0.18], 'a', [-0.36, 0.9, 0.04], NS]],
  easel_sign: [['c', [0.04, 0.04, 1.35, 7], 'p', [-0.24, 0.64, 0], { r: [0, 0, -0.14] }], ['c', [0.04, 0.04, 1.35, 7], 'p', [0.24, 0.64, 0], { r: [0, 0, 0.14] }], ['c', [0.04, 0.04, 1.25, 7], 'p', [0, 0.6, -0.34], { r: [0.42, 0, 0] }], ['b', [0.72, 0.72, 0.06], 's', [0, 0.84, 0.04], { r: [-0.14, 0, 0], n: 'EaselCanvas' }]]
};

export const buildProceduralFurniture = (id: string) => {
  const d = FURNITURE_BY_ID[id];
  return d ? grp(FURN[d.styleKind], { p: makeMat(d.colors.primary, 0.82), s: makeMat(d.colors.secondary, 0.82), a: makeMat(d.colors.accent, 0.75) }) : new THREE.Group();
};

const PROPS: Record<string, Spec[]> = {
  player_tent: [['c', [1.45, 1.55, 2.5, 3], '#f7eedc', [0, 0.95, 0], { r: [1.57, 0, 0], s: [1.05, 1, 0.88] }], ['b', [2.55, 0.26, 2.55], '#df6e55', [0, 0.15, 0], NS], ['b', [0.82, 1.05, 0.12], '#3c2f2a', [0, 0.54, 1.24], NS], ['c', [0.03, 0.03, 0.7, 6], '#8a5e3b', [0, 2.15, 0.85], NS], ['b', [0.45, 0.24, 0.04], '#df6e55', [0.22, 2.34, 0.85], NS]],
  player_house: [['b', [2.68, 1.78, 2.48], '#f8efe0', [0, 0.89, 0]], ['k', [2.25, 1.28, 4], '#c85a46', [0, 2.42, 0], { r: [0, 0.79, 0] }], ['b', [0.42, 0.85, 0.42], '#9e6858', [0.75, 2.45, -0.35]], ['b', [0.76, 1.18, 0.12], '#7c5236', [0, 0.59, 1.25], NS], ...[-0.82, 0.82].map((x): Spec => ['b', [0.5, 0.5, 0.12], '#ffe399', [x, 1.05, 1.25], NW])],
  shop_building: [['b', [3.6, 2.05, 2.55], '#f4ebd8', [0, 1.025, 0]], ['b', [3.9, 0.48, 2.85], '#2f6e59', [0, 2.26, 0]], ['b', [2.1, 0.56, 0.18], '#28282d', [0, 2.75, 1.25]], ...[0, 1, 2, 3, 4, 5].map((i): Spec => ['b', [0.56, 0.12, 0.82], i % 2 ? '#faf6ec' : '#d9574f', [-1.4 + i * 0.56, 1.56, 1.55], { r: [0.25, 0, 0] }]), ['b', [0.86, 1.25, 0.1], '#6c4b36', [-0.55, 0.625, 1.28], NS], ['b', [1.25, 0.82, 0.1], '#ffe7a8', [0.82, 0.92, 1.28], NW]],
  museum_dropoff: [['b', [3.8, 0.22, 2.8], '#b9b3a3', [0, 0.11, 0]], ['b', [3.45, 2.1, 2.4], '#dcd7c9', [0, 1.26, 0]], ...[-1.45, -0.58, 0.58, 1.45].map((x): Spec => ['c', [0.14, 0.16, 1.95, 10], '#ede8dc', [x, 1.18, 1.28]]), ['k', [2.55, 0.95, 4], '#3d6678', [0, 2.75, 0], { r: [0, 0.79, 0], s: [1.1, 1, 0.85] }], ['b', [0.75, 0.22, 0.14], '#e3b852', [0, 2.45, 1.38], { sh: false, ro: 0.26, me: 0.9 }], ['b', [0.86, 1.35, 0.12], '#4b3a30', [0, 0.85, 1.2], NS], ...[-1.05, 1.05].map((x): Spec => ['s', [0.14, 8], '#ffe3a1', [x, 1.45, 1.35], NW])],
  island_rock: [['d', [0.46], '#8e9194', [0, 0.34, 0], { s: [1.12, 0.82, 1] }], ['s', [0.18, 7], '#6aa365', [-0.14, 0.64, 0.08], { s: [1.2, 0.4, 1.1], sh: false }]],
  dig_spot_marker: [['c', [0.32, 0.38, 0.05, 10], '#7c5a3d', [0, 0.025, 0], NS], ...[0, 1, 2].map((i): Spec => ['b', [0.52, 0.04, 0.08], '#4e3826', [0, 0.045, 0], { r: [0, i * 1.047, 0], sh: false }])],
  wooden_bridge: [['b', [4, 0.13, 1.94], '#b9824f', [0, 0.06, 0]], ...[-0.9, 0.9].flatMap((z): Spec[] => [['b', [3.9, 0.09, 0.1], '#7d512e', [0, 0.66, z]], ...[-1.75, 0, 1.75].map((x): Spec => ['c', [0.08, 0.09, 0.72, 7], '#7d512e', [x, 0.36, z]])])],
  seaplane: [['b', [0.9, 0.7, 2.0], '#f2be44', [0, 0.65, 0]], ['b', [2.5, 0.14, 0.65], '#f2be44', [0, 0.92, 0.1]], ...[-0.55, 0.55].map((x): Spec => ['b', [0.24, 0.22, 1.65], '#4396a6', [x, 0.14, 0.1]]), ['b', [0.5, 0.08, 0.06], '#c99b44', [0, 0.65, 1.06], { n: 'Propeller' }]],
  wooden_pier: [['b', [2.1, 0.18, 3.1], '#a67448', [0, 0.39, 0]], ...[-0.85, 0.85].flatMap((x) => [-1.2, 1.2].map((z): Spec => ['c', [0.11, 0.12, 0.9, 7], '#7a5130', [x, 0.45, z]]))],
  treasure_chest: [['b', [0.84, 0.42, 0.6], '#8c5630', [0, 0.21, 0]], ['b', [0.86, 0.22, 0.62], '#a6683a', [0, 0.52, 0], { n: 'ChestLid' }]],
  challenge_lantern: [['b', [0.46, 0.22, 0.46], '#8f8b85', [0, 0.11, 0]], ['c', [0.14, 0.18, 0.42, 6], '#9c9890', [0, 0.42, 0]], ['s', [0.14, 8], '#ffda72', [0, 0.66, 0], { n: 'LanternGlow', e: '#ffbd4a', ei: 1.6, tm: false, sh: false }], ['k', [0.34, 0.22, 4], '#7c7872', [0, 0.86, 0], { r: [0, 0.78, 0] }]],
  star_shard: [['d', [0.22, 0], '#ffe375', [0, 0.24, 0], { e: '#ffd04d', ei: 1.55, tm: false, sh: false }]],
  shrine_torii: [...[-1.1, 1.1].map((x): Spec => ['c', [0.15, 0.18, 2.7, 8], '#d44937', [x, 1.35, 0]]), ['b', [3.1, 0.22, 0.34], '#d44937', [0, 2.75, 0]], ['b', [2.7, 0.16, 0.24], '#d44937', [0, 2.25, 0]], ['b', [3.2, 0.12, 0.38], '#3b3532', [0, 2.9, 0]]],
  melody_bell: [...[-0.36, 0.36].map((x): Spec => ['c', [0.06, 0.07, 1.08, 8], '#b57d47', [x, 0.54, 0]]), ['b', [0.88, 0.1, 0.12], '#b57d47', [0, 1.08, 0]], ['k', [0.18, 0.28, 10], '#e5b952', [0, 0.72, 0], { ro: 0.26, me: 0.9 }], ['s', [0.09, 8], '#ffe382', [0, 0.52, 0], { n: 'BellGlow', e: '#ffd04d', ei: 1.45, tm: false, sh: false }]],
  melody_conductor: [['b', [0.68, 0.56, 0.68], '#7d5436', [0, 0.28, 0]], ['d', [0.2, 0], '#ffe066', [0, 0.84, 0], { n: 'BellGlow', e: '#ffd04d', ei: 1.6, tm: false, sh: false }]],
  paw_boulder: [['b', [0.78, 0.74, 0.78], '#8e8a82', [0, 0.37, 0]], ['c', [0.22, 0.22, 0.05, 10], '#f0cf7b', [0, 0.76, 0], NS]],
  paw_plate: [['c', [0.46, 0.48, 0.08, 8], '#9c978e', [0, 0.04, 0], NS], ['c', [0.24, 0.24, 0.03, 10], '#ffe382', [0, 0.09, 0], { n: 'PlateGlow', e: '#ffcf4a', ei: 1.35, tm: false, sh: false }]],
  puzzle_reset: [['c', [0.26, 0.32, 0.46, 8], '#8d8882', [0, 0.23, 0]], ['s', [0.16, 10], '#7dd3fc', [0, 0.58, 0], { e: '#5bc8fa', ei: 1.45, tm: false, sh: false }]],
  fossil_plinth: [['b', [0.84, 0.66, 0.84], '#7d5436', [0, 0.33, 0]], ['b', [0.5, 0.06, 0.88], '#356e6a', [0, 0.67, 0], NS]],
  gacha_machine: [['b', [0.68, 0.76, 0.68], '#e06354', [0, 0.38, 0]], ['s', [0.36, 12], '#e8f6ff', [0, 1.08, 0], { ro: 0.14, a: 0.52, sh: false }], ['c', [0.09, 0.09, 0.06, 10], '#d8ab4c', [0, 0.48, 0.36], { r: [1.57, 0, 0], ro: 0.26, me: 0.9, n: 'GachaDial', sh: false }]],
  coastal_lighthouse: [['c', [0.58, 0.85, 2.5, 12], '#f7f1e3', [0, 1.25, 0]], ['c', [0.74, 0.74, 0.16, 12], '#2f6d78', [0, 2.52, 0]], ['c', [0.42, 0.42, 0.52, 10], '#ffe699', [0, 2.86, 0], { n: 'BeaconLight', e: '#ffd86b', ei: 1.95, tm: false, sh: false }], ['k', [0.56, 0.65, 10], '#c9433d', [0, 3.42, 0]]],
  mushroom_gazebo: [['c', [1.45, 1.5, 0.14, 14], '#6aa35b', [0, 0.07, 0]], ...[-0.85, 0.85].flatMap((x) => [-0.85, 0.85].map((z): Spec => ['c', [0.14, 0.18, 1.7, 8], '#ede0c8', [x, 0.9, z]])), ['s', [1.55, 14], '#bf4456', [0, 2.05, 0], { s: [1, 0.55, 1] }], ['s', [0.12, 8], '#ffe38a', [0, 1.55, 0], { n: 'FairyGlow', e: '#ffd262', ei: 1.75, tm: false, sh: false }]],
  house_room: [['b', [HOUSE_WIDTH, 0.2, HOUSE_DEPTH], '#d6a874', [HOUSE_WIDTH / 2, -0.1, HOUSE_DEPTH / 2]], ['b', [HOUSE_WIDTH + 0.4, 3.2, 0.24], '#f7efdf', [HOUSE_WIDTH / 2, 1.6, -0.12]], ['b', [HOUSE_WIDTH + 0.2, 0.85, 0.28], '#b98b5b', [HOUSE_WIDTH / 2, 0.425, -0.1], NS], ['b', [0.24, 3.2, HOUSE_DEPTH + 0.2], '#f7efdf', [-0.12, 1.6, HOUSE_DEPTH / 2]], ['b', [0.24, 3.2, HOUSE_DEPTH + 0.2], '#f7efdf', [HOUSE_WIDTH + 0.12, 1.6, HOUSE_DEPTH / 2]], ['b', [1.8, 1.15, 0.12], '#bfe8ff', [HOUSE_WIDTH / 2, 1.8, 0.03], { sh: false, ro: 0.2, e: '#b5e3ff', ei: 0.5 }], ['b', [1.85, 0.04, 0.78], '#5c9674', [4, 0.02, 7.5]]]
};

export function buildProp(id: keyof typeof PROPS): THREE.Group {
  const g = grp(PROPS[id]);
  if (id === 'house_room') { const gr = new THREE.GridHelper(HOUSE_WIDTH, HOUSE_WIDTH, '#be905f', '#c79867'); gr.position.set(HOUSE_WIDTH / 2, 0.008, HOUSE_DEPTH / 2); g.add(gr); }
  return g;
}

export function buildTreeMesh(kind: 'oak' | 'pine', fruitItemId: string) {
  const group = grp([['c', [0.16, 0.24, 1.35], '#8a5d3b', [0, 0.675, 0]], ...(kind === 'oak' ? [[0, 2.05, 0, 0.92], [-0.46, 1.72, 0.26, 0.62], [0.48, 1.76, -0.18, 0.64], [0.05, 1.75, -0.45, 0.58]].map(([x, y, z, r]): Spec => ['d', [r, 1], '#5ca65c', [x, y, z]]) : [[1.45, 0.95, 1.15], [2.15, 0.78, 1], [2.78, 0.56, 0.85]].map(([y, r, h]): Spec => ['k', [r, h, 8], '#3f7f56', [0, y, 0]]))]);
  const fruitGroup = grp(([[-0.45, 1.52, 0.42], [0.42, 1.62, 0.35], [0.04, 1.44, -0.46]] as V3[]).map((pos): Spec => ['s', [0.14, 8], fruitItemId === 'peanut_pear' ? '#e8c156' : '#e07a52', pos, { ro: 0.65 }]));
  fruitGroup.name = 'FruitGroup';
  group.add(fruitGroup);
  return { group, fruitGroup };
}
