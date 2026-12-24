import { BREED_IDS, getCoatVariant } from '../data/breeds';
import { FURNITURE_BY_ID } from '../data/furniture';
import type { BreedId } from '../data/types';
import { sanitizeFlowers, type PlantedFlower } from './flowers';
import { sanitizePatternLibrary, type CustomPattern } from './patterns';
import { normalizeRotation } from './placement';
import { sanitizeTerraformingState, type TerrainTileOverride } from './terraforming';
import type { GameState, PlacedFurniture } from './worldMap';

export interface DreamSnapshot {
  version: 1;
  dreamCode: string;
  hostName: string;
  hostBreedId: BreedId;
  hostCoatId: string;
  islandTitle: string;
  starRating: number;
  houseUpgraded: boolean;
  overrides: Record<string, TerrainTileOverride>;
  placedFurniture: PlacedFurniture[];
  flowers: PlantedFlower[];
  patterns: CustomPattern[];
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function utf8ToB64Url(str: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const tri = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(tri >> 18) & 63] + B64_CHARS[(tri >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_CHARS[(tri >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_CHARS[tri & 63];
  }
  return out;
}

function b64UrlToUtf8(b64: string): string | null {
  const bytes: number[] = [];
  for (let i = 0; i < b64.length; i += 4) {
    const c0 = B64_CHARS.indexOf(b64[i]);
    const c1 = i + 1 < b64.length ? B64_CHARS.indexOf(b64[i + 1]) : -1;
    const c2 = i + 2 < b64.length ? B64_CHARS.indexOf(b64[i + 2]) : -1;
    const c3 = i + 3 < b64.length ? B64_CHARS.indexOf(b64[i + 3]) : -1;
    if (c0 < 0 || c1 < 0) return null;
    bytes.push(((c0 << 2) | (c1 >> 4)) & 255);
    if (c2 >= 0) bytes.push((((c1 & 15) << 4) | (c2 >> 2)) & 255);
    if (c3 >= 0) bytes.push((((c2 & 3) << 6) | c3) & 255);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) out += String.fromCharCode(b0);
    else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else {
      return null;
    }
  }
  return out;
}

export function createDreamSnapshotFromState(state: GameState, starRating: number): DreamSnapshot {
  const codeHash = Math.abs(
    (state.player.name.charCodeAt(0) || 80) * 997 +
      state.placedFurniture.length * 131 +
      state.flowers.length * 37 +
      Object.keys(state.terraforming.overrides).length * 19
  )
    .toString(36)
    .toUpperCase()
    .padStart(4, '0')
    .slice(0, 4);

  return {
    version: 1,
    dreamCode: `DA-${codeHash}-SMUSH`,
    hostName: state.player.name,
    hostBreedId: state.player.breedId,
    hostCoatId: state.player.coatId,
    islandTitle: `${state.player.name}'s Cozy Dream`,
    starRating,
    houseUpgraded: state.loan.houseUpgraded,
    overrides: JSON.parse(JSON.stringify(state.terraforming.overrides)),
    placedFurniture: state.placedFurniture.filter((f) => f.scene === 'island').map((f) => ({ ...f })),
    flowers: state.flowers.map((f) => ({ ...f })),
    patterns: state.patterns.patterns.slice(0, 6).map((p) => ({ ...p, pixels: [...p.pixels] }))
  };
}

export function encodeDreamSnapshot(snapshot: DreamSnapshot): string {
  return `SMUSH-DREAM-${utf8ToB64Url(JSON.stringify(snapshot))}`;
}

export function decodeDreamSnapshot(rawCode: string): DreamSnapshot | null {
  const trimmed = rawCode.trim();
  if (!trimmed.startsWith('SMUSH-DREAM-')) return null;
  try {
    const json = b64UrlToUtf8(trimmed.slice('SMUSH-DREAM-'.length));
    if (!json) return null;
    const parsed = JSON.parse(json) as Partial<DreamSnapshot>;
    if (!parsed || parsed.version !== 1 || typeof parsed.hostName !== 'string') return null;
    if (!Array.isArray(parsed.placedFurniture) || !Array.isArray(parsed.flowers)) return null;

    const hostBreedId: BreedId = (BREED_IDS as readonly string[]).includes(String(parsed.hostBreedId))
      ? (parsed.hostBreedId as BreedId)
      : 'pug';
    const hostCoatId = getCoatVariant(hostBreedId, typeof parsed.hostCoatId === 'string' ? parsed.hostCoatId : undefined).id;
    const hostName = parsed.hostName.trim().slice(0, 20) || 'Pip';
    const overrides = sanitizeTerraformingState({ permitUnlocked: true, activeTool: 'none', selectedPath: 'stone', overrides: parsed.overrides }).overrides;
    const placedFurniture: PlacedFurniture[] = parsed.placedFurniture
      .filter((f): f is PlacedFurniture => Boolean(f && typeof f === 'object' && typeof f.uid === 'string' && typeof f.furnitureId === 'string' && f.furnitureId in FURNITURE_BY_ID))
      .slice(0, 120)
      .map((f, idx) => ({
        uid: f.uid.slice(0, 48) || `dream_f_${idx}`,
        furnitureId: f.furnitureId,
        scene: 'island',
        x: Math.max(0, Math.min(45, Math.floor(Number.isFinite(f.x) ? f.x : 12))),
        z: Math.max(0, Math.min(31, Math.floor(Number.isFinite(f.z) ? f.z : 16))),
        rotation: normalizeRotation(Number.isFinite(f.rotation) ? f.rotation : 0)
      }));
    const flowers = sanitizeFlowers(parsed.flowers);
    const patterns = sanitizePatternLibrary({ patterns: parsed.patterns }).patterns.slice(0, 6);

    return {
      version: 1,
      dreamCode: typeof parsed.dreamCode === 'string' && parsed.dreamCode.trim() ? parsed.dreamCode.slice(0, 24) : 'DA-SMUSH',
      hostName,
      hostBreedId,
      hostCoatId,
      islandTitle: typeof parsed.islandTitle === 'string' && parsed.islandTitle.trim() ? parsed.islandTitle.slice(0, 40) : `${hostName}'s Cozy Dream`,
      starRating: typeof parsed.starRating === 'number' && Number.isFinite(parsed.starRating) ? Math.max(1, Math.min(5, Math.floor(parsed.starRating))) : 3,
      houseUpgraded: Boolean(parsed.houseUpgraded),
      overrides,
      placedFurniture,
      flowers,
      patterns
    };
  } catch {
    return null;
  }
}
