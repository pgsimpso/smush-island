import * as THREE from 'three';
import { ART_PIECES } from '../data/art';
import { CRITTERS_BY_ID } from '../data/critters';
import { FURNITURE_BY_ID } from '../data/furniture';
import { WORLD_ASSETS } from '../data/items';
import { INTERIOR_STATIONS, MUSEUM_FOSSIL_IDS } from '../game/engine';
import {
  HOUSE_DEPTH, HOUSE_WIDTH, MUSEUM_DEPTH, MUSEUM_WIDTH,
  SHOP_DEPTH, SHOP_WIDTH, TENT_DEPTH, TENT_WIDTH,
  type GameState, type SceneId
} from '../game/worldMap';
import type { AssetManager, LoadedAssetHandle } from './AssetManager';
import { buildProceduralCritter, buildProceduralFurniture, buildProp } from './builders';

const aPath = (id: string) => WORLD_ASSETS.find((a) => a.id === id)?.modelPath ?? `/assets/models/props/${id}.glb`;

interface MuseumExhibitEntry {
  id: string;
  root: THREE.Group;
  handle: LoadedAssetHandle | null;
  phase: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  category: 'water' | 'land_air' | 'fossil';
}

export interface InteriorRoomsHandle {
  tentRoot: THREE.Group;
  houseRoot: THREE.Group;
  shopRoot: THREE.Group;
  museumRoot: THREE.Group;
  rayTargets: Record<Exclude<SceneId, 'island'>, THREE.Object3D[]>;
  applyFeltTextures: (mottle: THREE.Texture | null, normal: THREE.Texture | null) => void;
  loadManifestProps: () => void;
  triggerGachaSpin: () => void;
  update: (
    state: GameState,
    t: number,
    dt: number,
    pushLight: (x: number, y: number, z: number, color: string, intensity: number, distance: number, decay: number) => void
  ) => void;
}

export function buildInteriorRooms(assetManager: AssetManager): InteriorRoomsHandle {
  const feltMats: THREE.MeshPhysicalMaterial[] = [];
  const plasterMats: THREE.MeshPhysicalMaterial[] = [];
  const woodMats: THREE.MeshPhysicalMaterial[] = [];
  const feltMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
  const satinMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
  let liveFeltNormal: THREE.Texture | null = null;
  const artTexCache = new Map<string, THREE.CanvasTexture>();

  /** Organic lumpy displacement helper so interior felt kelp, mushrooms & pennants read hand-felted. */
  const lumpFeltGeo = (geo: THREE.BufferGeometry, amp = 0.08, seed = 1.0): THREE.BufferGeometry => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const s = 1 + (Math.sin(v.x * 16 + v.y * 14 + seed) * 0.5 + Math.cos(v.z * 17 - v.x * 12 + seed * 1.3) * 0.5) * amp;
      v.multiplyScalar(s);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  };

  /** Generates bespoke 256×256 needle-felted tapestry artwork for each of the 8 donated Museum Art Pieces. */
  const getMuseumArtTapestryTex = (artId: string, palette: [string, string, string]): THREE.CanvasTexture => {
    const cached = artTexCache.get(artId);
    if (cached) return cached;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    if (ctx) {
      const [bg, accent, hi] = palette;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, S, S);
      // Soft needle-felted wool vignette & roving texture wisps
      const vg = ctx.createRadialGradient(S * 0.5, S * 0.45, 24, S * 0.5, S * 0.5, S * 0.72);
      vg.addColorStop(0, 'rgba(255,250,238,0.14)');
      vg.addColorStop(1, 'rgba(30,20,14,0.22)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, S, S);

      // Unique charming felt-applique motif per artwork
      if (artId === 'art_starry_snoot') {
        ctx.strokeStyle = hi; ctx.lineWidth = 10; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(22, 118); ctx.bezierCurveTo(75, 55, 145, 145, 215, 76); ctx.stroke();
        ctx.fillStyle = accent;
        ctx.beginPath(); ctx.arc(198, 62, 26, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(187, 56, 21, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = accent;
        for (const [sx, sy, sr] of [[54, 54, 12], [116, 46, 10], [150, 96, 9], [78, 134, 8], [134, 148, 7]]) {
          ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#25324a';
        ctx.beginPath(); ctx.moveTo(0, 215); ctx.quadraticCurveTo(90, 175, 170, 208); ctx.quadraticCurveTo(220, 185, 256, 206); ctx.lineTo(256, 256); ctx.lineTo(0, 256); ctx.fill();
      } else if (artId === 'art_girl_pearl_collar') {
        ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(128, 128, 68, 72, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d9be92'; ctx.beginPath(); ctx.arc(128, 126, 52, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4a352a'; ctx.beginPath(); ctx.ellipse(128, 142, 24, 18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1b181b'; ctx.beginPath(); ctx.arc(109, 118, 8, 0, Math.PI * 2); ctx.arc(147, 118, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = hi; ctx.beginPath(); ctx.arc(128, 198, 18, 0, Math.PI * 2); ctx.fill();
      } else if (artId === 'art_great_wave_kibble') {
        ctx.fillStyle = accent; ctx.fillRect(0, 0, S, 132);
        ctx.fillStyle = '#5c7d9c'; ctx.beginPath(); ctx.moveTo(138, 192); ctx.lineTo(192, 118); ctx.lineTo(246, 192); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff9ee'; ctx.beginPath(); ctx.moveTo(174, 142); ctx.lineTo(192, 118); ctx.lineTo(210, 142); ctx.closePath(); ctx.fill();
        ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(0, 256); ctx.bezierCurveTo(18, 86, 130, 62, 178, 132); ctx.quadraticCurveTo(118, 128, 108, 196); ctx.lineTo(256, 192); ctx.lineTo(256, 256); ctx.closePath(); ctx.fill();
        ctx.fillStyle = accent;
        for (const [fx, fy, fr] of [[156, 102, 14], [174, 122, 12], [134, 96, 13], [110, 102, 11]]) {
          ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.fill();
        }
      } else if (artId === 'art_sunflower_pup') {
        ctx.fillStyle = hi; ctx.beginPath(); ctx.ellipse(128, 212, 46, 36, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#59944c'; ctx.fillRect(118, 128, 20, 56);
        for (const [fx, fy, r] of [[86, 104, 28], [164, 102, 26], [126, 74, 32], [108, 136, 24], [150, 138, 24]]) {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#734a24'; ctx.beginPath(); ctx.arc(fx, fy, r * 0.44, 0, Math.PI * 2); ctx.fill();
        }
      } else if (artId === 'art_birth_of_fluff') {
        ctx.fillStyle = accent; ctx.fillRect(0, 148, S, 108);
        ctx.fillStyle = hi; ctx.beginPath(); ctx.arc(128, 176, 56, 0, Math.PI); ctx.fill();
        ctx.fillStyle = '#fff5df'; ctx.beginPath(); ctx.arc(128, 122, 44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e5a988'; ctx.beginPath(); ctx.ellipse(90, 118, 18, 26, 0.2, 0, Math.PI * 2); ctx.ellipse(166, 118, 18, 26, -0.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#241d1c'; ctx.beginPath(); ctx.arc(114, 118, 6, 0, Math.PI * 2); ctx.arc(142, 118, 6, 0, Math.PI * 2); ctx.fill();
      } else {
        // Portrait / Cozy Still Life felt applique (Mona Bork, Thinker Bulldog, Treat Pourer)
        ctx.fillStyle = hi; ctx.beginPath(); ctx.arc(128, 216, 78, Math.PI, 0); ctx.fill();
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(128, 118, 54, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(84, 98, 18, 28, -0.3, 0, Math.PI * 2); ctx.ellipse(172, 98, 18, 28, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#231e1c'; ctx.beginPath(); ctx.arc(112, 112, 7, 0, Math.PI * 2); ctx.arc(144, 112, 7, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(128, 128, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
      }
      // Subtle stitched wool blanket-stitch border inside every tapestry!
      ctx.strokeStyle = 'rgba(255,248,232,0.58)';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 7]);
      ctx.strokeRect(12, 12, S - 24, S - 24);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    artTexCache.set(artId, tex);
    return tex;
  };

  const feltMat = (color: string, roughness = 0.92, emissive?: string, ei = 0, opacity = 1) => {
    const k = `${color}|${roughness}|${emissive ?? ''}|${ei}|${opacity}`;
    const existing = feltMatCache.get(k);
    if (existing) return existing;
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness: 0,
      sheen: 0.62,
      sheenRoughness: 0.82,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff9ee'), 0.36),
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color('#000000'),
      emissiveIntensity: ei,
      transparent: opacity < 1,
      opacity,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide
    });
    if (opacity >= 1 && ei <= 0.1) feltMats.push(m);
    feltMatCache.set(k, m);
    return m;
  };

  /** Warm satin-lacquered timber for interior hardwood floors, trim moldings, wainscoting & furniture frames. */
  const woodMat = (color: string, roughness = 0.52, clearcoat = 0.16) => {
    const k = `w|${color}|${roughness}|${clearcoat}`;
    const existing = satinMatCache.get(k);
    if (existing) return existing;
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: Math.max(0.66, roughness),
      metalness: 0.0,
      sheen: 0.14,
      sheenRoughness: 0.88,
      clearcoat: clearcoat * 0.5,
      clearcoatRoughness: 0.58
    });
    woodMats.push(m);
    satinMatCache.set(k, m);
    return m;
  };

  /** Matte architectural plaster & sculpted limestone/marble surfaces with subtle needle-felt craft grain. */
  const plasterMat = (color: string, roughness = 0.86, clearcoat = 0.0) => {
    const k = `p|${color}|${roughness}|${clearcoat}`;
    const existing = satinMatCache.get(k);
    if (existing) return existing;
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: Math.max(0.88, roughness),
      metalness: 0.0,
      sheen: 0.24,
      sheenRoughness: 0.88,
      clearcoat: clearcoat * 0.4,
      clearcoatRoughness: 0.42
    });
    plasterMats.push(m);
    satinMatCache.set(k, m);
    return m;
  };

  /** True metallic hardware (brass finials, gold relics, polished mirrors). */
  const metalMat = (color: string, roughness = 0.24, metalness = 0.90, emissive?: string, ei = 0) => {
    const k = `m|${color}|${roughness}|${metalness}|${emissive ?? ''}|${ei}`;
    const existing = satinMatCache.get(k);
    if (existing) return existing;
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness,
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color('#000000'),
      emissiveIntensity: ei
    });
    satinMatCache.set(k, m);
    return m;
  };

  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  /** Builds a soft beveled rounded-rectangle felt rug/mat lying flat on the floor (zero foot-clip!). */
  const addRoundedFeltRug = (
    parent: THREE.Object3D,
    w: number,
    d: number,
    r: number,
    thickness: number,
    x: number,
    y: number,
    z: number,
    outerCol: string,
    innerCol?: string
  ) => {
    const mkPill = (pw: number, pd: number, pr: number, h: number) => {
      const hw = pw * 0.5, hd = pd * 0.5;
      const cr = Math.min(pr, hw * 0.95, hd * 0.95);
      const s = new THREE.Shape();
      s.moveTo(-hw + cr, -hd);
      s.lineTo(hw - cr, -hd);
      s.quadraticCurveTo(hw, -hd, hw, -hd + cr);
      s.lineTo(hw, hd - cr);
      s.quadraticCurveTo(hw, hd, hw - cr, hd);
      s.lineTo(-hw + cr, hd);
      s.quadraticCurveTo(-hw, hd, -hw, hd - cr);
      s.lineTo(-hw, -hd + cr);
      s.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
      const geo = new THREE.ExtrudeGeometry(s, {
        depth: Math.max(0.002, h * 0.5),
        bevelEnabled: true,
        bevelThickness: Math.max(0.0015, h * 0.25),
        bevelSize: Math.min(0.04, cr * 0.18),
        bevelSegments: 2,
        curveSegments: 10
      });
      geo.rotateX(-Math.PI / 2);
      return geo;
    };
    const outer = new THREE.Mesh(mkPill(w, d, r, thickness), feltMat(outerCol));
    outer.position.set(x, y, z);
    outer.receiveShadow = true;
    parent.add(outer);
    if (innerCol && w > 0.45 && d > 0.35) {
      const inset = Math.min(0.24, Math.min(w, d) * 0.14);
      const inner = new THREE.Mesh(mkPill(w - inset * 2, d - inset * 2, Math.max(0.06, r - inset * 0.6), thickness * 0.55), feltMat(innerCol));
      inner.position.set(x, y + thickness * 0.65, z);
      inner.receiveShadow = true;
      parent.add(inner);
    }
  };

  /** Rounded cylindrical timber molding bar (baseboards, chair rails, cornice trim). */
  const addTimberRail = (
    parent: THREE.Object3D,
    len: number,
    radius: number,
    x: number,
    y: number,
    z: number,
    axis: 'x' | 'z' | 'y',
    mat: THREE.Material,
    cast = false
  ) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    else if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  /** Rounded sculpted wooden step-stool for interior shopkeepers behind counters. */
  const addRoundedStepStool = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, z: number) => {
    const topMat = woodMat('#c48c58', 0.48, 0.2);
    const trimMat = woodMat('#9e6c42', 0.54, 0.14);
    addRoundedFeltRug(parent, w, d, 0.16, h * 0.45, x, h * 0.52, z, '#c48c58');
    const base = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, h * 0.58, d - 0.14), trimMat);
    base.position.set(x, h * 0.29, z);
    base.castShadow = true;
    base.receiveShadow = true;
    parent.add(base);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), topMat);
      foot.scale.set(1, 0.72, 1);
      foot.position.set(x + sx * (w * 0.38), h * 0.38, z + sz * (d * 0.34));
      parent.add(foot);
    }
  };

  const buildCozyBedFallback = () => {
    const g = new THREE.Group();
    addBox(g, 1.35, 0.22, 1.05, 0, 0.11, 0, woodMat('#a47148'));
    addBox(g, 1.22, 0.16, 0.92, 0, 0.24, 0, feltMat('#f8efe0'));
    addBox(g, 0.84, 0.18, 0.94, 0.18, 0.26, 0, feltMat('#dd735b'));
    addBox(g, 0.34, 0.14, 0.62, -0.36, 0.36, 0, feltMat('#fff8eb'));
    return g;
  };

  const buildWardrobeMirrorFallback = () => {
    const g = new THREE.Group();
    addBox(g, 0.72, 0.12, 0.46, 0, 0.06, 0, woodMat('#9e6c45'));
    addBox(g, 0.62, 1.28, 0.12, 0, 0.72, -0.06, woodMat('#e8c382', 0.46, 0.22));
    addBox(g, 0.48, 1.04, 0.06, 0, 0.72, 0.01, metalMat('#d8f0ff', 0.08, 0.88, '#9fd8ff', 0.2), false);
    return g;
  };

  const buildCottageWindowFallback = () => {
    const g = new THREE.Group();
    addBox(g, 2.0, 1.25, 0.14, 0, 0.71, -0.04, woodMat('#b67f4d'), false);
    const paneMat = new THREE.MeshPhysicalMaterial({
      color: '#bfe8ff',
      roughness: 0.12,
      metalness: 0.02,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      emissive: new THREE.Color('#b5e3ff'),
      emissiveIntensity: 0.85
    });
    addBox(g, 1.76, 1.04, 0.16, 0, 0.71, -0.02, paneMat, false);
    return g;
  };

  const buildLoanCrateFallback = () => {
    const g = new THREE.Group();
    addBox(g, 0.85, 0.54, 0.62, 0, 0.27, 0, woodMat('#a87447', 0.62, 0.08));
    addBox(g, 0.44, 0.08, 0.34, 0, 0.58, 0, feltMat('#3c7858'));
    addBox(g, 0.14, 0.03, 0.14, 0, 0.63, 0, metalMat('#f7d060', 0.22, 0.92, '#f7cf54', 0.25), false);
    return g;
  };

  const buildShopCounterFallback = () => {
    const g = new THREE.Group();
    addBox(g, 3.4, 0.54, 0.68, 0, 0.27, 0, woodMat('#8b5b39'));
    addBox(g, 3.55, 0.08, 0.8, 0, 0.56, 0, plasterMat('#f4e8d1', 0.36, 0.28));
    return g;
  };

  const buildHotBoardFallback = () => {
    const g = new THREE.Group();
    addBox(g, 1.12, 1.40, 0.16, 0, 0.70, 0, woodMat('#8f5f3a'));
    addBox(g, 0.94, 1.08, 0.19, 0, 0.76, 0.01, plasterMat('#2b4a3e', 0.92), false);
    return g;
  };

  const buildMuseumDeskFallback = () => {
    const g = new THREE.Group();
    addBox(g, 1.95, 0.52, 0.66, 0, 0.26, 0, woodMat('#784e34'));
    addBox(g, 2.08, 0.08, 0.78, 0, 0.54, 0, plasterMat('#f2e6cf', 0.32, 0.34));
    return g;
  };

  const buildShell = (
    w: number,
    d: number,
    floorCol: string,
    wallCol: string,
    wainscotCol: string,
    matCol: string,
    matTrimCol: string,
    trimWoodCol: string,
    exitX: number,
    showGrid = false,
    canvasWalls = false
  ) => {
    const g = new THREE.Group();
    const floorMat = canvasWalls ? woodMat(floorCol, 0.68, 0.06) : woodMat(floorCol, 0.46, 0.20);
    const wallSurfaceMat = canvasWalls ? feltMat(wallCol, 0.92) : plasterMat(wallCol, 0.86);
    const wainscotSurfaceMat = canvasWalls ? feltMat(wainscotCol, 0.92) : woodMat(wainscotCol, 0.54, 0.14);
    const floor = addBox(g, w, 0.22, d, w / 2, -0.11, d / 2, floorMat, false);
    // Crisp architectural plaster/canvas walls + satin timber wainscoting on all 3 visible dollhouse walls
    addBox(g, w + 0.44, 3.3, 0.24, w / 2, 1.65, -0.12, wallSurfaceMat, false);
    addBox(g, w + 0.24, 0.9, 0.28, w / 2, 0.45, -0.08, wainscotSurfaceMat, false);
    addBox(g, 0.24, 3.3, d + 0.24, -0.12, 1.65, d / 2, wallSurfaceMat, false);
    addBox(g, 0.28, 0.9, d + 0.16, -0.08, 0.45, d / 2, wainscotSurfaceMat, false);
    addBox(g, 0.24, 3.3, d + 0.24, w + 0.12, 1.65, d / 2, wallSurfaceMat, false);
    addBox(g, 0.28, 0.9, d + 0.16, w + 0.08, 0.45, d / 2, wainscotSurfaceMat, false);

    // Rounded satin timber baseboards, chair-rail moldings, crown rails & cozy corner posts
    const railMat = woodMat(trimWoodCol, 0.48, 0.18);
    // Baseboards (y=0.05) & Wainscot chair-rails (y=0.91) along North, West & East walls
    for (const ry of [0.055, 0.91]) {
      addTimberRail(g, w + 0.12, 0.048, w / 2, ry, 0.055, 'x', railMat);
      addTimberRail(g, d + 0.12, 0.048, 0.055, ry, d / 2, 'z', railMat);
      addTimberRail(g, d + 0.12, 0.048, w - 0.055, ry, d / 2, 'z', railMat);
    }
    // Crown rail along top edge
    addTimberRail(g, w + 0.24, 0.055, w / 2, 3.24, 0.04, 'x', railMat);
    addTimberRail(g, d + 0.16, 0.055, 0.04, 3.24, d / 2, 'z', railMat);
    addTimberRail(g, d + 0.16, 0.055, w - 0.04, 3.24, d / 2, 'z', railMat);
    // Rounded corner wooden posts grounding the interior diorama box
    for (const [px, pz] of [[0.05, 0.05], [w - 0.05, 0.05], [0.05, d - 0.04], [w - 0.05, d - 0.04]] as const) {
      addTimberRail(g, 3.32, 0.085, px, 1.66, pz, 'y', railMat, true);
    }

    // Soft plush rounded welcome / exit felt mat (ultra-thin 0.008m so paws never clip!)
    addRoundedFeltRug(g, 1.92, 0.80, 0.34, 0.007, exitX, 0.002, d - 0.48, matCol, matTrimCol);

    if (showGrid) {
      const gr = new THREE.GridHelper(w, w, '#c69a6b', '#d1a87a');
      gr.position.set(w / 2, 0.003, d / 2);
      const gm = gr.material as THREE.Material;
      gm.transparent = true;
      gm.opacity = 0.26;
      g.add(gr);
    }
    return { g, floor };
  };

  // =========================================================================
  // 1. STARTER CAMPER TENT (6x6)
  // =========================================================================
  const tentRoot = new THREE.Group();
  tentRoot.visible = false;
  const tentShell = buildShell(TENT_WIDTH, TENT_DEPTH, '#e6c598', '#fff5e4', '#ee836a', '#68ab85', '#92cba6', '#b07b4d', TENT_WIDTH / 2, true, true);
  tentRoot.add(tentShell.g);
  // Plush woven oval center blanket & soft fluted canvas wall ribs along back wall
  addRoundedFeltRug(tentRoot, 3.35, 2.35, 0.85, 0.006, TENT_WIDTH / 2, 0.002, 3.35, '#e89b79', '#f7e6c9');
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.24, 1.78, 5, 10),
      feltMat(i % 2 === 0 ? '#ee836a' : '#fff9ee')
    );
    rib.scale.set(1.05, 1, 0.24);
    rib.position.set(0.5 + i * 1.0, 2.04, 0.03);
    tentRoot.add(rib);
  }
  const tentBedSlot = new THREE.Group();
  tentBedSlot.position.set(INTERIOR_STATIONS.tent.bed.x, 0, INTERIOR_STATIONS.tent.bed.z);
  tentRoot.add(tentBedSlot);

  const tentMirrorSlot = new THREE.Group();
  tentMirrorSlot.position.set(INTERIOR_STATIONS.tent.wardrobe.x, 0, INTERIOR_STATIONS.tent.wardrobe.z);
  tentRoot.add(tentMirrorSlot);

  const tentLoanSlot = new THREE.Group();
  tentLoanSlot.position.set(INTERIOR_STATIONS.tent.loan.x, 0, INTERIOR_STATIONS.tent.loan.z);
  tentRoot.add(tentLoanSlot);

  // =========================================================================
  // 2. UPGRADED COZY HOUSE (8x8)
  // =========================================================================
  const houseRoot = new THREE.Group();
  houseRoot.visible = false;
  const houseShell = buildShell(HOUSE_WIDTH, HOUSE_DEPTH, '#e6bb88', '#fff7e8', '#c99b6a', '#6eb088', '#9fd4af', '#9e6b40', HOUSE_WIDTH / 2, true);
  houseRoot.add(houseShell.g);
  // Warm oval braided hearth rug in center of cottage
  addRoundedFeltRug(houseRoot, 3.7, 2.45, 0.92, 0.006, HOUSE_WIDTH / 2, 0.002, 4.15, '#e6a57e', '#f8ebd2');

  const houseWindowSlot = new THREE.Group();
  // Bottom of windowsill at y=1.14 (cleanly above 0.91 chair rail), back flush against north wall (z=0.0)!
  houseWindowSlot.position.set(HOUSE_WIDTH / 2, 1.14, 0.16);
  houseRoot.add(houseWindowSlot);

  const houseBedSlot = new THREE.Group();
  houseBedSlot.position.set(INTERIOR_STATIONS.house.bed.x, 0, INTERIOR_STATIONS.house.bed.z);
  houseRoot.add(houseBedSlot);

  const houseMirrorSlot = new THREE.Group();
  houseMirrorSlot.position.set(INTERIOR_STATIONS.house.wardrobe.x, 0, INTERIOR_STATIONS.house.wardrobe.z);
  houseRoot.add(houseMirrorSlot);

  const houseLoanSlot = new THREE.Group();
  houseLoanSlot.position.set(INTERIOR_STATIONS.house.loan.x, 0, INTERIOR_STATIONS.house.loan.z);
  houseRoot.add(houseLoanSlot);

  const houseWorkbenchSlot = new THREE.Group();
  houseWorkbenchSlot.position.set(INTERIOR_STATIONS.house.workbench.x, 0, INTERIOR_STATIONS.house.workbench.z);
  houseWorkbenchSlot.rotation.y = Math.PI * 0.5;
  houseRoot.add(houseWorkbenchSlot);

  const houseStorageSlot = new THREE.Group();
  houseStorageSlot.position.set(INTERIOR_STATIONS.house.storage.x, 0, INTERIOR_STATIONS.house.storage.z);
  houseStorageSlot.rotation.y = -Math.PI * 0.5;
  houseRoot.add(houseStorageSlot);

  // Cozy Home Expansion Tier visual flourishes (Sunroom garlands, Hearthside library banner, Grand Manor crown star!)
  const houseTierDecorGroup = new THREE.Group();
  houseRoot.add(houseTierDecorGroup);
  let lastHouseTierBuilt = -1;
  const syncHouseTierDecor = (tier: number) => {
    if (tier === lastHouseTierBuilt) return;
    lastHouseTierBuilt = tier;
    houseTierDecorGroup.clear();
    if (tier >= 2) {
      // Botanical Sunroom stitched felt pennant bunting strung on a cozy yarn cord
      const buntingCols = ['#f2a6c2', '#f5cf60', '#7bc9b8', '#8fc46a', '#f49d6e'];
      const cordMat = feltMat('#f4e8cd', 0.94);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 6.7, 8), cordMat);
      cord.rotation.z = Math.PI / 2;
      cord.position.set(4.0, 2.94, 0.14);
      houseTierDecorGroup.add(cord);
      for (let i = 0; i < 9; i++) {
        const flagGeo = lumpFeltGeo(new THREE.ConeGeometry(0.16, 0.25, 6), 0.07, i * 1.7);
        const flag = new THREE.Mesh(flagGeo, feltMat(buntingCols[i % buntingCols.length]));
        flag.scale.set(1.0, 1.0, 0.32);
        flag.rotation.x = Math.PI;
        flag.position.set(0.8 + i * 0.8, 2.82 - Math.sin((i / 8) * Math.PI) * 0.18, 0.14);
        houseTierDecorGroup.add(flag);
      }
    }
    if (tier >= 3) {
      // Hearthside Villa plush velvet wing runner
      addRoundedFeltRug(houseTierDecorGroup, 1.45, 4.2, 0.32, 0.005, 6.2, 0.003, 4.2, '#497b8f', '#f4e6c8');
    }
    if (tier >= 4) {
      // Grand Smush Manor plush embroidered golden wool crest pillow above the sunny cottage window
      const crest = new THREE.Mesh(lumpFeltGeo(new THREE.IcosahedronGeometry(0.22, 1), 0.10, 4.2), feltMat('#f5ce58', 0.86, '#f5c742', 0.25));
      crest.scale.set(1.15, 1.15, 0.45);
      crest.position.set(HOUSE_WIDTH / 2, 2.75, 0.2);
      houseTierDecorGroup.add(crest);
    }
  };

  // =========================================================================
  // 3. SMUSH MART SHOP INTERIOR (10x8)
  // =========================================================================
  const shopRoot = new THREE.Group();
  shopRoot.visible = false;
  const shopShell = buildShell(SHOP_WIDTH, SHOP_DEPTH, '#eed4ac', '#fff8ea', '#448a6e', '#e8685f', '#f7d89c', '#9a683e', SHOP_WIDTH / 2, false);
  shopRoot.add(shopShell.g);
  // Rounded stitched cozy boutique runner
  addRoundedFeltRug(shopRoot, 7.6, 3.55, 0.65, 0.006, SHOP_WIDTH / 2, 0.002, 4.35, '#e8786a', '#faf0d8');
  // Soft scalloped needle-felt boutique valance along back wall (positioned cleanly below HUD strip!)
  addTimberRail(shopRoot, SHOP_WIDTH - 0.16, 0.055, SHOP_WIDTH / 2, 2.74, 0.14, 'x', woodMat('#9a683e'));
  for (let i = 0; i < 10; i++) {
    const lobe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.46, 0.18, 5, 10),
      feltMat(i % 2 === 0 ? '#e8685f' : '#fffbf2')
    );
    lobe.scale.set(1.04, 0.82, 0.36);
    lobe.position.set(0.5 + i, 2.52, 0.14);
    shopRoot.add(lobe);
  }
  // Barnaby's handcrafted checkout counter GLB slot + rounded step-stool behind it
  const shopCounterSlot = new THREE.Group();
  shopCounterSlot.position.set(5.0, 0, 2.02);
  shopRoot.add(shopCounterSlot);
  addRoundedStepStool(shopRoot, 0.94, 0.14, 0.72, INTERIOR_STATIONS.shop.barnaby.x, INTERIOR_STATIONS.shop.barnaby.z);

  // 2x Hot Item A-frame Chalkboard GLB slot angled warmly toward shopper
  const shopHotBoardSlot = new THREE.Group();
  shopHotBoardSlot.position.set(INTERIOR_STATIONS.shop.hotBoard.x, 0, INTERIOR_STATIONS.shop.hotBoard.z - 0.18);
  shopHotBoardSlot.rotation.y = 0.24;
  shopRoot.add(shopHotBoardSlot);

  // Dynamic containers populated AFTER AssetManager finishes loading manifest.json so real GLBs ALWAYS load!
  const shopPlinthSlots: THREE.Group[] = [];
  const shopDisplaySlots: Array<{ wrap: THREE.Group; itemId: string }> = [];
  for (const pos of INTERIOR_STATIONS.shop.displays) {
    const pSlot = new THREE.Group();
    pSlot.position.set(pos.x, 0, pos.z);
    shopRoot.add(pSlot);
    shopPlinthSlots.push(pSlot);

    const wrap = new THREE.Group();
    wrap.position.set(pos.x, 0.72, pos.z);
    shopRoot.add(wrap);
    shopDisplaySlots.push({ wrap, itemId: '' });
  }

  // Mystery Gacha Machine anchor (loads real gacha_machine.glb with pastel wool capsules + GachaDial!)
  let gachaDial: THREE.Object3D | null = null;
  let gachaSpinTimer = 0;
  const gachaSlot = new THREE.Group();
  gachaSlot.position.set(INTERIOR_STATIONS.shop.gacha.x, 0, INTERIOR_STATIONS.shop.gacha.z);
  shopRoot.add(gachaSlot);

  // =========================================================================
  // 4. LIVING SMUSH MUSEUM (14x10)
  // =========================================================================
  const museumRoot = new THREE.Group();
  museumRoot.visible = false;
  const museumShell = buildShell(MUSEUM_WIDTH, MUSEUM_DEPTH, '#e8e0cf', '#f7f1e3', '#497b8f', '#44828a', '#e8c474', '#7a5236', MUSEUM_WIDTH / 2, false);
  museumRoot.add(museumShell.g);
  // Rounded forest-teal velvet gallery carpet runner with warm stitched border
  addRoundedFeltRug(museumRoot, 4.7, 7.6, 0.55, 0.006, MUSEUM_WIDTH / 2, 0.002, 5.2, '#34686b', '#448385');
  // Sculpted classical limestone & satin marble gallery columns along north wall (with stepped bases & rounded capitals!)
  const colCream = plasterMat('#f4efe2', 0.78, 0.12);
  const colAccent = plasterMat('#e2d5bc', 0.36, 0.30);
  for (const cx of [1.6, 4.2, 7.0, 9.8, 12.4]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.86, 12), colCream);
    col.position.set(cx, 1.56, 0.35);
    col.castShadow = true;
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.22, 12), colAccent);
    baseRing.position.set(cx, 0.11, 0.35);
    const capTorus = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.075, 8, 14), colAccent);
    capTorus.rotation.x = Math.PI / 2;
    capTorus.position.set(cx, 2.98, 0.35);
    const capAbacus = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.14, 12), colCream);
    capAbacus.position.set(cx, 3.10, 0.35);
    museumRoot.add(col, baseRing, capTorus, capAbacus);
  }
  // Prof. Rufus handcrafted Museum Reception Desk GLB slot + rounded step-stool behind it
  const museumDeskSlot = new THREE.Group();
  museumDeskSlot.position.set(7.0, 0, 6.38);
  museumRoot.add(museumDeskSlot);
  addRoundedStepStool(museumRoot, 0.92, 0.12, 0.72, INTERIOR_STATIONS.museum.rufus.x, INTERIOR_STATIONS.museum.rufus.z);

  // Left Wing: Open-Top Illuminated Glass Aquarium Tank (crystal-clear view into swimming water critters!)
  const aqBase = new THREE.Group();
  const aqTrimMat = woodMat('#3a5f70', 0.42, 0.24);
  const aqBrassMat = new THREE.MeshStandardMaterial({ name: 'Wood_Brass', color: '#e2b858', roughness: 0.24, metalness: 0.90 });
  addBox(aqBase, 2.45, 0.45, 5.4, 1.85, 0.225, 4.3, plasterMat('#5d6b75', 0.84));
  addBox(aqBase, 2.25, 0.12, 5.1, 1.85, 0.48, 4.3, plasterMat('#e2c896', 0.94), false); // sandy seabed
  const glassWaterMat = new THREE.MeshPhysicalMaterial({
    color: '#63d2e8',
    roughness: 0.08,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.96,
    transparent: true,
    opacity: 0.26,
    emissive: new THREE.Color('#2ba4bf'),
    emissiveIntensity: 0.24,
    depthWrite: false
  });
  addBox(aqBase, 2.34, 1.85, 5.18, 1.85, 1.42, 4.3, glassWaterMat, false);
  // Open-top rounded molding rails + vertical corner frame posts (NO solid top lid blocking our camera!)
  addTimberRail(aqBase, 2.50, 0.065, 1.85, 2.38, 1.66, 'x', aqTrimMat);
  addTimberRail(aqBase, 2.50, 0.065, 1.85, 2.38, 6.94, 'x', aqTrimMat);
  addTimberRail(aqBase, 5.36, 0.065, 0.66, 2.38, 4.3, 'z', aqTrimMat);
  addTimberRail(aqBase, 5.36, 0.065, 3.04, 2.38, 4.3, 'z', aqTrimMat);
  for (const [cx, cz] of [[0.66, 1.66], [3.04, 1.66], [0.66, 6.94], [3.04, 6.94]] as const) {
    addTimberRail(aqBase, 2.38, 0.062, cx, 1.19, cz, 'y', aqTrimMat, true);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), aqBrassMat);
    finial.position.set(cx, 2.42, cz);
    aqBase.add(finial);
  }
  for (const [kx, kz, kh, col] of [
    [1.1, 2.5, 0.85, '#4aa374'], [1.4, 5.9, 0.95, '#46966b'], [2.4, 6.2, 0.55, '#e87f74'], [1.2, 4.1, 0.62, '#f2aa6b']
  ] as const) {
    const kelp = new THREE.Mesh(lumpFeltGeo(new THREE.CapsuleGeometry(0.11, kh, 5, 10), 0.11, kx * 3 + kz), feltMat(col));
    kelp.position.set(kx, 0.55 + kh * 0.5, kz);
    aqBase.add(kelp);
  }
  for (const [px, pz, r, col] of [[2.3, 2.2, 0.16, '#87929c'], [1.5, 4.8, 0.14, '#a69e8e'], [2.4, 3.6, 0.12, '#7d8c94']] as const) {
    const rock = new THREE.Mesh(lumpFeltGeo(new THREE.IcosahedronGeometry(r, 1), 0.12, px * 4 + pz), plasterMat(col, 0.90));
    rock.scale.set(1.25, 0.62, 1.1);
    rock.position.set(px, 0.56, pz);
    aqBase.add(rock);
  }
  museumRoot.add(aqBase);

  // Center Hall: 4 Velvet Fossil Plinth anchors (populated with real fossil_plinth.glb after manifest loads!)
  const museumPlinthSlots: THREE.Group[] = [];
  for (const fp of INTERIOR_STATIONS.museum.fossils) {
    const pSlot = new THREE.Group();
    pSlot.position.set(fp.x, 0, fp.z);
    museumRoot.add(pSlot);
    museumPlinthSlots.push(pSlot);
  }

  // Right Wing: Open-Top Sunlit Meadow Terrarium (crystal-clear view of fluttering & crawling critters!)
  const terBase = new THREE.Group();
  const terTrimMat = woodMat('#6e4a31', 0.46, 0.22);
  addBox(terBase, 2.45, 0.42, 5.4, 12.15, 0.21, 4.3, woodMat('#875b3c', 0.52, 0.16));
  addBox(terBase, 2.28, 0.18, 5.15, 12.15, 0.48, 4.3, feltMat('#7db862'), false);
  const glassTerMat = new THREE.MeshPhysicalMaterial({
    color: '#e8fff0',
    roughness: 0.08,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.96,
    transparent: true,
    opacity: 0.15,
    depthWrite: false
  });
  addBox(terBase, 2.34, 1.85, 5.18, 12.15, 1.42, 4.3, glassTerMat, false);
  // Open-top rounded wooden molding rails + corner posts (NO opaque roof slab blocking the meadow!)
  addTimberRail(terBase, 2.50, 0.065, 12.15, 2.38, 1.66, 'x', terTrimMat);
  addTimberRail(terBase, 2.50, 0.065, 12.15, 2.38, 6.94, 'x', terTrimMat);
  addTimberRail(terBase, 5.36, 0.065, 10.96, 2.38, 4.3, 'z', terTrimMat);
  addTimberRail(terBase, 5.36, 0.065, 13.34, 2.38, 4.3, 'z', terTrimMat);
  for (const [cx, cz] of [[10.96, 1.66], [13.34, 1.66], [10.96, 6.94], [13.34, 6.94]] as const) {
    addTimberRail(terBase, 2.38, 0.062, cx, 1.19, cz, 'y', terTrimMat, true);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), aqBrassMat);
    finial.position.set(cx, 2.42, cz);
    terBase.add(finial);
  }
  const creamSpotMat = feltMat('#fff8ea');
  for (const [mx, mz, col] of [[11.5, 2.4, '#e05d56'], [12.7, 5.8, '#e8b954'], [12.5, 3.2, '#e07a9c']] as const) {
    const stem = new THREE.Mesh(lumpFeltGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.34, 10), 0.08, mx + mz), feltMat('#f8efd9'));
    stem.position.set(mx, 0.72, mz);
    const cap = new THREE.Mesh(lumpFeltGeo(new THREE.SphereGeometry(0.22, 14, 10), 0.10, mx * 2), feltMat(col));
    cap.scale.set(1, 0.58, 1);
    cap.position.set(mx, 0.92, mz);
    terBase.add(stem, cap);
    for (const [ox, oy, oz] of [[-0.09, 0.98, 0.09], [0.09, 0.99, 0.06], [0.0, 1.02, -0.09]] as const) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), creamSpotMat);
      spot.position.set(mx + ox, oy, mz + oz);
      terBase.add(spot);
    }
  }
  museumRoot.add(terBase);

  // 4th Museum Wing: Walkable Fine Felt Art Gallery Wall along North Wall (bespoke wool-tapestry canvases for all 8 donated Art Pieces!)
  const artWingGroup = new THREE.Group();
  museumRoot.add(artWingGroup);
  let lastArtWingSig = '';
  const syncMuseumArtWing = (artDonations: readonly string[]) => {
    const sig = artDonations.join('|');
    if (sig === lastArtWingSig) return;
    lastArtWingSig = sig;
    artWingGroup.clear();
    const frameMat = woodMat('#9e6c3f', 0.62, 0.14);
    const brassTrimMat = metalMat('#d8ad4c', 0.28, 0.85);
    const emptyPlaqueMat = feltMat('#e6dcc8', 0.92);
    const count = Math.min(8, ART_PIECES.length);
    for (let i = 0; i < count; i++) {
      const art = ART_PIECES[i];
      const donated = artDonations.includes(art.id);
      const px = 2.4 + i * 1.32;
      const py = 1.88;
      const pz = 0.08;
      // Warm crafted oak-and-brass gallery frame
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.74, 0.08), frameMat);
      frame.position.set(px, py, pz);
      const innerRim = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.086), brassTrimMat);
      innerRim.position.set(px, py, pz + 0.004);
      artWingGroup.add(frame, innerRim);
      if (donated) {
        const tapMat = new THREE.MeshPhysicalMaterial({
          map: getMuseumArtTapestryTex(art.id, art.palette),
          normalMap: liveFeltNormal,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughness: 0.93,
          metalness: 0,
          sheen: 0.45,
          sheenRoughness: 0.84,
          sheenColor: new THREE.Color('#fff5e2')
        });
        const canvas = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.56, 0.095), tapMat);
        canvas.position.set(px, py, pz + 0.01);
        artWingGroup.add(canvas);
      } else {
        const empty = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.56, 0.09), emptyPlaqueMat);
        empty.position.set(px, py, pz + 0.01);
        artWingGroup.add(empty);
      }
      // Small brass name plaque below frame
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.04), brassTrimMat);
      plaque.position.set(px, py - 0.46, pz);
      artWingGroup.add(plaque);
    }
  };

  const loadSlotGlb = (slot: THREE.Group, propId: string, fallback: () => THREE.Group) => {
    slot.clear();
    const h = assetManager.loadOrFallback(aPath(propId), fallback);
    slot.add(h.root);
    return h;
  };

  const loadManifestProps = () => {
    // Starter Tent needle-felt props
    loadSlotGlb(tentBedSlot, 'cozy_quilt_bed', buildCozyBedFallback);
    loadSlotGlb(tentMirrorSlot, 'wardrobe_mirror', buildWardrobeMirrorFallback);
    loadSlotGlb(tentLoanSlot, 'loan_ledger_crate', buildLoanCrateFallback);

    // Upgraded Cozy House needle-felt props
    loadSlotGlb(houseWindowSlot, 'cottage_window', buildCottageWindowFallback);
    loadSlotGlb(houseBedSlot, 'cozy_quilt_bed', buildCozyBedFallback);
    loadSlotGlb(houseMirrorSlot, 'wardrobe_mirror', buildWardrobeMirrorFallback);
    loadSlotGlb(houseLoanSlot, 'loan_ledger_crate', buildLoanCrateFallback);
    houseWorkbenchSlot.clear();
    const wbHandle = assetManager.loadOrFallback('/assets/models/furniture/diy_workbench.glb', () => buildProceduralFurniture('diy_workbench'));
    wbHandle.root.scale.setScalar(0.82);
    houseWorkbenchSlot.add(wbHandle.root);
    houseStorageSlot.clear();
    const stHandle = assetManager.loadOrFallback('/assets/models/furniture/bookshelf_tower.glb', () => buildProceduralFurniture('bookshelf_tower'));
    stHandle.root.scale.setScalar(0.68);
    houseStorageSlot.add(stHandle.root);

    // Smush Mart Boutique needle-felt props
    loadSlotGlb(shopCounterSlot, 'shop_checkout_counter', buildShopCounterFallback);
    loadSlotGlb(shopHotBoardSlot, 'hot_item_chalkboard', buildHotBoardFallback);
    for (const slot of shopPlinthSlots) {
      loadSlotGlb(slot, 'fossil_plinth', () => buildProp('fossil_plinth'));
    }
    gachaSlot.clear();
    const gh = assetManager.loadOrFallback(
      aPath('gacha_machine'),
      () => buildProp('gacha_machine'),
      (loaded) => { gachaDial = loaded.root.getObjectByName('GachaDial') ?? null; }
    );
    gachaDial = gh.root.getObjectByName('GachaDial') ?? null;
    gachaSlot.add(gh.root);

    // Smush Museum needle-felt props
    loadSlotGlb(museumDeskSlot, 'museum_reception_desk', buildMuseumDeskFallback);
    for (const slot of museumPlinthSlots) {
      loadSlotGlb(slot, 'fossil_plinth', () => buildProp('fossil_plinth'));
    }
  };

  // Live donated exhibits pool inside Museum!
  const exhibits = new Map<string, MuseumExhibitEntry>();

  const buildFossilSculpture = (fossilId: string): THREE.Group => {
    const g = new THREE.Group();
    if (fossilId === 'golden_dog_bone') {
      const m = metalMat('#e8c152', 0.22, 0.92, '#d8a532', 0.16);
      const shaft = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.34, 5, 8), m);
      shaft.rotation.z = Math.PI / 2; shaft.position.y = 0.22;
      g.add(shaft);
      for (const sx of [-0.2, 0.2]) for (const sz of [-0.06, 0.06]) {
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), m);
        knob.position.set(sx, 0.22 + (sz > 0 ? 0.04 : -0.04), sz * 0.5);
        g.add(knob);
      }
    } else if (fossilId === 'prehistoric_pug_pawprint') {
      const slab = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.12, 12), feltMat('#cfb792'));
      slab.position.y = 0.08;
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), feltMat('#8b6b46'));
      pad.scale.set(1.2, 0.35, 1.0); pad.position.set(0, 0.14, 0.04);
      g.add(slab, pad);
      for (const [tx, tz] of [[-0.12, -0.09], [-0.04, -0.14], [0.05, -0.14], [0.13, -0.09]]) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.045, 7, 7), feltMat('#8b6b46'));
        toe.scale.set(1, 0.4, 1); toe.position.set(tx, 0.145, tz);
        g.add(toe);
      }
    } else if (fossilId === 'squeaky_relic') {
      const clay = feltMat('#d17d56');
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), clay); body.position.y = 0.18;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), clay); head.position.set(0, 0.38, 0.04);
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.08), feltMat('#a35b3a')); snout.position.set(0, 0.35, 0.17);
      g.add(body, head, snout);
    } else {
      // ancient_smush_skull
      const bone = feltMat('#efe5d0');
      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), bone); cranium.scale.set(1.06, 0.92, 0.95); cranium.position.y = 0.24;
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.16), bone); jaw.position.set(0, 0.14, 0.16);
      for (const sx of [-0.09, 0.09]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), feltMat('#3d322a'));
        eye.position.set(sx, 0.25, 0.19); g.add(eye);
      }
      g.add(cranium, jaw);
    }
    return g;
  };

  const syncShopDisplays = (stock: readonly string[]) => {
    for (let i = 0; i < shopDisplaySlots.length; i++) {
      const slot = shopDisplaySlots[i];
      const fid = stock[i] ?? '';
      if (slot.itemId === fid) continue;
      slot.itemId = fid;
      slot.wrap.clear();
      const def = fid ? FURNITURE_BY_ID[fid] : null;
      if (!def) continue;
      const handle = assetManager.loadOrFallback(def.modelPath, () => buildProceduralFurniture(fid));
      // Scale larger 2x2 pieces neatly to fit the boutique pedestal
      const maxSpan = Math.max(def.footprint.width, def.footprint.depth, def.height);
      const fitScale = Math.min(0.68, 0.72 / Math.max(0.7, maxSpan));
      handle.root.scale.setScalar(fitScale);
      slot.wrap.add(handle.root);
    }
  };

  const syncMuseumExhibits = (donations: readonly string[]) => {
    const active = new Set(donations);
    for (const [id, entry] of exhibits) {
      if (!active.has(id)) {
        entry.root.parent?.remove(entry.root);
        exhibits.delete(id);
      }
    }

    let waterIdx = 0;
    let landIdx = 0;
    for (const id of donations) {
      const def = CRITTERS_BY_ID[id];
      if (!def) continue;
      if (exhibits.has(id)) {
        if (def.category === 'water') waterIdx++;
        else if (def.category === 'land_air') landIdx++;
        continue;
      }

      const root = new THREE.Group();
      let handle: LoadedAssetHandle | null = null;
      let baseX = 7, baseY = 0.75, baseZ = 3.15;

      if (def.category === 'water') {
        baseX = 1.85;
        baseY = 1.12 + (waterIdx % 2) * 0.44;
        baseZ = 2.55 + waterIdx * 1.08;
        waterIdx++;
        handle = assetManager.loadOrFallback(def.modelPath, () => buildProceduralCritter(id));
        handle.root.scale.setScalar(id === 'tuxedo_boston_otter' ? 0.96 : 1.12);
        root.add(handle.root);
      } else if (def.category === 'land_air') {
        baseX = 12.15;
        baseY = def.airborne ? 1.38 + (landIdx % 2) * 0.35 : 0.62;
        baseZ = 2.55 + landIdx * 1.08;
        landIdx++;
        handle = assetManager.loadOrFallback(def.modelPath, () => buildProceduralCritter(id));
        handle.root.scale.setScalar(1.05);
        root.add(handle.root);
      } else {
        const fSlot = Math.max(0, MUSEUM_FOSSIL_IDS.indexOf(id));
        const fp = INTERIOR_STATIONS.museum.fossils[fSlot] ?? INTERIOR_STATIONS.museum.fossils[0];
        baseX = fp.x;
        baseY = 0.685;
        baseZ = fp.z;
        handle = assetManager.loadOrFallback(def.modelPath, () => buildFossilSculpture(id));
        handle.root.scale.setScalar(id === 'golden_dog_bone' ? 1.12 : 1.06);
        root.add(handle.root);
      }

      root.position.set(baseX, baseY, baseZ);
      museumRoot.add(root);
      exhibits.set(id, { id, root, handle, phase: (exhibits.size + 1) * 1.37, baseX, baseY, baseZ, category: def.category });
    }
  };

  return {
    tentRoot,
    houseRoot,
    shopRoot,
    museumRoot,
    rayTargets: {
      tent: [tentShell.floor],
      house: [houseShell.floor],
      shop: [shopShell.floor],
      museum: [museumShell.floor]
    },
    applyFeltTextures: (mottle, normal) => {
      liveFeltNormal = normal;
      for (const m of feltMats) {
        if (mottle) m.map = mottle;
        if (normal) { m.normalMap = normal; m.normalScale.set(0.92, 0.92); }
        m.needsUpdate = true;
      }
      for (const m of plasterMats) {
        if (mottle) m.map = mottle;
        if (normal) { m.normalMap = normal; m.normalScale.set(0.50, 0.50); }
        m.needsUpdate = true;
      }
      for (const m of woodMats) {
        if (mottle) m.map = mottle;
        if (normal) { m.normalMap = normal; m.normalScale.set(0.38, 0.38); }
        m.needsUpdate = true;
      }
      // Refresh already-mounted art tapestries with wool fiber normal map
      lastArtWingSig = '';
    },
    loadManifestProps,
    triggerGachaSpin: () => { gachaSpinTimer = 1.15; },
    update: (state, t, dt, pushLight) => {
      const sc = state.player.scene;
      tentRoot.visible = sc === 'tent';
      houseRoot.visible = sc === 'house';
      shopRoot.visible = sc === 'shop';
      museumRoot.visible = sc === 'museum';

      if (sc === 'tent') {
        pushLight(TENT_WIDTH / 2, 3.0, TENT_DEPTH / 2, '#ffe0a8', 1.65, 14, 1.5);
      } else if (sc === 'house') {
        syncHouseTierDecor(state.homeTier ?? 1);
        pushLight(HOUSE_WIDTH / 2, 3.8, HOUSE_DEPTH / 2, '#ffe5b4', 1.6, 18, 1.5);
      } else if (sc === 'shop') {
        syncShopDisplays(state.dailyShopStock);
        pushLight(SHOP_WIDTH / 2, 3.6, SHOP_DEPTH / 2, '#ffebc2', 1.7, 20, 1.4);
        pushLight(INTERIOR_STATIONS.shop.gacha.x, 2.1, INTERIOR_STATIONS.shop.gacha.z, '#ffcf8f', 0.9, 8, 1.5);
        for (let i = 0; i < shopDisplaySlots.length; i++) {
          const slot = shopDisplaySlots[i];
          slot.wrap.rotation.y = t * 0.75 + i * 1.2;
          slot.wrap.position.y = 0.72 + Math.sin(t * 2.2 + i) * 0.03;
        }
        if (gachaSpinTimer > 0) {
          gachaSpinTimer = Math.max(0, gachaSpinTimer - dt);
          if (gachaDial) gachaDial.rotation.z += dt * 12.5;
        }
      } else if (sc === 'museum') {
        syncMuseumExhibits(state.museumDonations);
        syncMuseumArtWing(state.collection?.artDonations ?? []);
        pushLight(MUSEUM_WIDTH / 2, 4.1, MUSEUM_DEPTH / 2, '#fff0d2', 1.55, 22, 1.35);
        pushLight(1.85, 2.1, 4.3, '#6ce5ff', 1.45, 9.5, 1.5); // Glowing Left Wing Aquarium
        pushLight(12.15, 2.2, 4.3, '#c8ffae', 1.25, 9.5, 1.5); // Sunlit Right Wing Terrarium
        for (const ex of exhibits.values()) {
          if (ex.category === 'water' && ex.handle) {
            const hasSwim = assetManager.playExtraClip(ex.handle, 'swim');
            if (hasSwim) assetManager.updateMixer(ex.handle, dt, 1.0);
            const ang = t * 0.95 + ex.phase;
            // Strictly stay inside glass aquarium bounds (x: 0.72..2.98, z: 1.75..6.85) including full body length!
            const nx = Math.max(1.26, Math.min(2.44, ex.baseX + Math.sin(ang) * 0.42));
            const nz = Math.max(2.35, Math.min(6.25, ex.baseZ + Math.cos(ang * 0.7) * 0.46));
            const dx = nx - ex.root.position.x, dz = nz - ex.root.position.z;
            ex.root.position.set(nx, ex.baseY + Math.sin(ang * 1.8) * 0.07, nz);
            if (Math.hypot(dx, dz) > 0.0005) ex.root.rotation.y = Math.atan2(dx, dz);
          } else if (ex.category === 'land_air' && ex.handle) {
            const ang = t * 1.4 + ex.phase;
            const def = CRITTERS_BY_ID[ex.id];
            // Strictly stay inside glass terrarium bounds (x: 11.02..13.28, z: 1.75..6.85) including wings/body!
            const nx = Math.max(11.45, Math.min(12.85, ex.baseX + Math.cos(ang) * 0.38));
            const nz = Math.max(2.25, Math.min(6.35, ex.baseZ + Math.sin(ang * 0.85) * 0.44));
            const dx = nx - ex.root.position.x, dz = nz - ex.root.position.z;
            ex.root.position.set(nx, ex.baseY + (def?.airborne ? Math.sin(ang * 2.5) * 0.14 : 0), nz);
            if (Math.hypot(dx, dz) > 0.0005) ex.root.rotation.y = Math.atan2(dx, dz);
            const wl = ex.handle.root.getObjectByName('wing_left'), wr = ex.handle.root.getObjectByName('wing_right');
            const fl = Math.sin(t * 22 + ex.phase) * 0.55;
            if (wl) wl.rotation.z = -0.2 + fl;
            if (wr) wr.rotation.z = 0.2 - fl;
          } else {
            ex.root.rotation.y = t * 0.65 + ex.phase;
          }
        }
      }
    }
  };
}
