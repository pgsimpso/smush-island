import { ART_PIECES, ART_PIECES_BY_ID } from '../data/art';
import { CRITTERS, CRITTERS_BY_ID } from '../data/critters';

export interface CollectionRegistryState {
  /** Discovered (caught / dug / inspected) IDs across critters, fossils & genuine art */
  discovered: string[];
  /** Donated Art piece IDs for the Museum's 4th Fine Felt Art Wing */
  artDonations: string[];
}

export interface CollectionSummary {
  water: { discovered: number; donated: number; total: number };
  landAir: { discovered: number; donated: number; total: number };
  fossils: { discovered: number; donated: number; total: number };
  art: { discovered: number; donated: number; total: number };
  totalDiscovered: number;
  totalDonated: number;
  grandTotal: number;
}

export function createInitialCollectionRegistry(): CollectionRegistryState {
  return { discovered: [], artDonations: [] };
}

export function markCollectionDiscovered(reg: CollectionRegistryState, id: string): boolean {
  if (!CRITTERS_BY_ID[id] && !ART_PIECES_BY_ID[id]) return false;
  if (reg.discovered.includes(id)) return false;
  reg.discovered.push(id);
  return true;
}

export function getCollectionSummary(
  reg: CollectionRegistryState,
  critterDonations: readonly string[]
): CollectionSummary {
  const waterList = CRITTERS.filter((c) => c.category === 'water');
  const landList = CRITTERS.filter((c) => c.category === 'land_air');
  const fossilList = CRITTERS.filter((c) => c.category === 'fossil');

  const count = (ids: readonly string[], donatedSrc: readonly string[]) => ({
    discovered: ids.filter((id) => reg.discovered.includes(id) || donatedSrc.includes(id)).length,
    donated: ids.filter((id) => donatedSrc.includes(id)).length,
    total: ids.length
  });

  const water = count(waterList.map((c) => c.id), critterDonations);
  const landAir = count(landList.map((c) => c.id), critterDonations);
  const fossils = count(fossilList.map((c) => c.id), critterDonations);
  const art = count(ART_PIECES.map((a) => a.id), reg.artDonations);

  return {
    water,
    landAir,
    fossils,
    art,
    totalDiscovered: water.discovered + landAir.discovered + fossils.discovered + art.discovered,
    totalDonated: water.donated + landAir.donated + fossils.donated + art.donated,
    grandTotal: water.total + landAir.total + fossils.total + art.total
  };
}

export function sanitizeCollectionRegistry(raw: unknown, existingCritterDonations: readonly string[]): CollectionRegistryState {
  const base = createInitialCollectionRegistry();
  const discovered = new Set<string>(existingCritterDonations);
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    if (Array.isArray(r.discovered)) {
      for (const id of r.discovered) {
        if (typeof id === 'string' && (CRITTERS_BY_ID[id] || ART_PIECES_BY_ID[id])) discovered.add(id);
      }
    }
    if (Array.isArray(r.artDonations)) {
      const arts = new Set<string>();
      for (const id of r.artDonations) {
        if (typeof id === 'string' && ART_PIECES_BY_ID[id]) {
          arts.add(id);
          discovered.add(id);
        }
      }
      base.artDonations = Array.from(arts);
    }
  }
  base.discovered = Array.from(discovered);
  return base;
}
