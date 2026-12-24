import { FLOWER_SPECIES_BY_ID, formatGenotypeReadable, type FlowerPhenotype, type FlowerSpeciesId } from '../data/flowers';
import { createSeededRng, hashString } from './clock';
import { getTile, isDoorTile, isTileInsideBuilding, type PlacedFurniture, type RockNode, type TileGrid, type TreeNode } from './worldMap';
import { isTileInZenGarden } from './zenGarden';

export interface PlantedFlower {
  uid: string;
  speciesId: FlowerSpeciesId;
  x: number;
  z: number;
  /** Diploid locus string (length 3 or 4, each char '0'=aa, '1'=Aa, '2'=AA) */
  genotype: string;
  watered: boolean;
  /** 0 = sprout, 1 = budding, 2 = full bloom (ready to breed!) */
  growthStage: 0 | 1 | 2;
}

export function resolveFlowerPhenotype(flower: Pick<PlantedFlower, 'speciesId' | 'genotype'>): FlowerPhenotype {
  return FLOWER_SPECIES_BY_ID[flower.speciesId].resolvePhenotype(flower.genotype);
}

/**
 * Mendelian Punnett allele inheritance:
 * At each diploid locus, parent allele count `0` always donates `0` (a), `2` always donates `1` (A),
 * and `1` (Aa) donates `0` or `1` with 50/50 probability. Summing both gametes yields offspring `0`, `1`, or `2`!
 */
export function crossGenotypes(genoA: string, genoB: string, rnd: () => number): string {
  const len = Math.min(genoA.length, genoB.length);
  let out = '';
  const sampleGamete = (locusVal: number): number => {
    if (locusVal <= 0) return 0;
    if (locusVal >= 2) return 1;
    return rnd() < 0.5 ? 0 : 1;
  };
  for (let i = 0; i < len; i++) {
    const a = sampleGamete(Number(genoA[i] ?? 0));
    const b = sampleGamete(Number(genoB[i] ?? 0));
    out += String(a + b);
  }
  return out;
}

export function createStarterHomeFlowers(): PlantedFlower[] {
  // Starter garden beds near Home & Plaza showcasing Rose + Mum Mendelian breeding immediately!
  return [
    { uid: 'flw_1', speciesId: 'rose', x: 11, z: 12, genotype: '2001', watered: false, growthStage: 2 },
    { uid: 'flw_2', speciesId: 'rose', x: 12, z: 12, genotype: '0200', watered: false, growthStage: 2 },
    { uid: 'flw_3', speciesId: 'mum', x: 11, z: 20, genotype: '200', watered: false, growthStage: 2 },
    { uid: 'flw_4', speciesId: 'mum', x: 12, z: 20, genotype: '020', watered: false, growthStage: 2 },
    { uid: 'flw_5', speciesId: 'tulip', x: 16, z: 13, genotype: '201', watered: false, growthStage: 2 },
    { uid: 'flw_6', speciesId: 'cosmos', x: 15, z: 19, genotype: '001', watered: false, growthStage: 2 }
  ];
}

export function canPlantFlowerAt(
  grid: TileGrid,
  x: number,
  z: number,
  flowers: readonly PlantedFlower[],
  trees: readonly TreeNode[],
  rocks: readonly RockNode[],
  placedFurniture: readonly PlacedFurniture[]
): boolean {
  const cell = getTile(grid, x, z);
  if (!cell || !cell.buildable || (cell.kind !== 'grass' && cell.kind !== 'cliff')) return false;
  if (isTileInsideBuilding(x, z) || isDoorTile('island', x, z) || isTileInZenGarden(x, z)) return false;
  if (flowers.some((f) => f.x === x && f.z === z)) return false;
  if (trees.some((t) => t.x === x && t.z === z) || rocks.some((r) => r.x === x && r.z === z)) return false;
  if (placedFurniture.some((p) => p.scene === 'island' && p.x === x && p.z === z)) return false;
  return true;
}

const NEIGHBOR_8 = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0],           [1, 0],
  [-1, 1],  [0, 1],  [1, 1]
] as const;

export interface DailyBreedingResult {
  spawned: PlantedFlower[];
  grownCount: number;
}

/**
 * Executed on `WorldClock.onDailyReset(05:00)`:
 * 1. Advances sprouts/buds by 1 growth stage.
 * 2. Watered full-bloom flowers check adjacent same-species partners and roll Mendelian offspring
 *    onto an empty adjacent dry soil tile (with a gentle solo-clone fallback if no partner exists).
 * 3. Clears daily watered flags for the new morning (unless raining!).
 */
export function stepDailyFlowerBreeding(
  flowers: PlantedFlower[],
  grid: TileGrid,
  trees: readonly TreeNode[],
  rocks: readonly RockNode[],
  placedFurniture: readonly PlacedFurniture[],
  dayKey: string,
  nextUidFn: () => string,
  rainWatered = false,
  breedChance = 0.65
): DailyBreedingResult {
  const rng = createSeededRng(hashString(`flowers_${dayKey}_${flowers.length}`));
  let grownCount = 0;
  const spawned: PlantedFlower[] = [];
  const pairedToday = new Set<string>();

  for (const f of flowers) {
    if (f.growthStage < 2) {
      f.growthStage = (f.growthStage + 1) as 1 | 2;
      grownCount++;
    }
  }

  const maxFlowers = 96;
  const maxSpawnsToday = rainWatered ? 6 : 16;
  const snapshot = [...flowers];
  for (const parentA of snapshot) {
    if (flowers.length >= maxFlowers || spawned.length >= maxSpawnsToday) break;
    if (parentA.growthStage < 2) continue;
    if (!parentA.watered && !rainWatered) continue;
    if (pairedToday.has(parentA.uid)) continue;

    // Find adjacent empty tiles around parentA
    const emptyNearA = NEIGHBOR_8
      .map(([dx, dz]) => ({ x: parentA.x + dx, z: parentA.z + dz }))
      .filter((pt) => canPlantFlowerAt(grid, pt.x, pt.z, flowers, trees, rocks, placedFurniture));
    if (emptyNearA.length === 0) continue;

    // Find adjacent same-species full-bloom partner
    const partners = snapshot.filter(
      (o) =>
        o.uid !== parentA.uid &&
        o.speciesId === parentA.speciesId &&
        o.growthStage === 2 &&
        !pairedToday.has(o.uid) &&
        Math.abs(o.x - parentA.x) <= 1 &&
        Math.abs(o.z - parentA.z) <= 1
    );

    if (partners.length > 0) {
      const partner = partners[Math.floor(rng() * partners.length)];
      const boost = partner.watered ? Math.min(0.92, breedChance + 0.2) : rainWatered ? Math.min(0.50, breedChance) : breedChance;
      if (rng() <= boost) {
        const spot = emptyNearA[Math.floor(rng() * emptyNearA.length)];
        const childGeno = crossGenotypes(parentA.genotype, partner.genotype, rng);
        const child: PlantedFlower = {
          uid: nextUidFn(),
          speciesId: parentA.speciesId,
          x: spot.x,
          z: spot.z,
          genotype: childGeno,
          watered: false,
          growthStage: 1
        };
        flowers.push(child);
        spawned.push(child);
        pairedToday.add(parentA.uid);
        pairedToday.add(partner.uid);
      }
    } else if (rng() <= breedChance * (rainWatered && !parentA.watered ? 0.22 : 0.45)) {
      // Watered solo flower self-clones gracefully
      const spot = emptyNearA[Math.floor(rng() * emptyNearA.length)];
      const clone: PlantedFlower = {
        uid: nextUidFn(),
        speciesId: parentA.speciesId,
        x: spot.x,
        z: spot.z,
        genotype: parentA.genotype,
        watered: false,
        growthStage: 1
      };
      flowers.push(clone);
      spawned.push(clone);
      pairedToday.add(parentA.uid);
    }
  }

  // Always clear watered flags at 05:00 AM so one rainstorm never double-breeds on two consecutive days!
  for (const f of flowers) {
    f.watered = false;
  }
  return { spawned, grownCount };
}

export function inspectFlowerAtTile(flowers: readonly PlantedFlower[], x: number, z: number) {
  const f = flowers.find((fl) => fl.x === x && fl.z === z);
  if (!f) return null;
  const sp = FLOWER_SPECIES_BY_ID[f.speciesId];
  const pheno = sp.resolvePhenotype(f.genotype);
  return {
    uid: f.uid,
    speciesId: f.speciesId,
    speciesName: sp.name,
    colorName: pheno.colorName,
    rarity: pheno.rarity,
    genotypeRaw: f.genotype,
    genotypeReadable: formatGenotypeReadable(f.speciesId, f.genotype),
    watered: f.watered,
    growthStage: f.growthStage
  };
}

export function sanitizeFlowers(raw: unknown): PlantedFlower[] {
  if (!Array.isArray(raw)) return createStarterHomeFlowers();
  const out: PlantedFlower[] = [];
  const seenCoords = new Set<string>();
  for (const item of raw) {
    if (out.length >= 96) break;
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const sp = typeof o.speciesId === 'string' && o.speciesId in FLOWER_SPECIES_BY_ID ? (o.speciesId as FlowerSpeciesId) : null;
    if (!sp || typeof o.x !== 'number' || !Number.isFinite(o.x) || typeof o.z !== 'number' || !Number.isFinite(o.z)) continue;
    const x = Math.max(0, Math.min(45, Math.floor(o.x)));
    const z = Math.max(0, Math.min(31, Math.floor(o.z)));
    const key = `${x},${z}`;
    if (seenCoords.has(key)) continue;
    seenCoords.add(key);
    const def = FLOWER_SPECIES_BY_ID[sp];
    const geno = typeof o.genotype === 'string' && o.genotype.length === def.lociCount && /^[012]+$/.test(o.genotype)
      ? o.genotype
      : def.starterGenotypes[0].genotype;
    out.push({
      uid: typeof o.uid === 'string' && o.uid.trim() ? o.uid.slice(0, 48) : `flw_${out.length + 1}`,
      speciesId: sp,
      x,
      z,
      genotype: geno,
      watered: Boolean(o.watered),
      growthStage: o.growthStage === 0 || o.growthStage === 1 || o.growthStage === 2 ? o.growthStage : 2
    });
  }
  return out;
}
