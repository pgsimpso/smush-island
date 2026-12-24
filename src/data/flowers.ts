export type FlowerSpeciesId = 'rose' | 'tulip' | 'cosmos' | 'mum';

export interface FlowerPhenotype {
  colorName: string;
  hex: string;
  centerHex: string;
  rarity: 'common' | 'hybrid' | 'rare';
  sellPrice: number;
}

export interface FlowerSpeciesDef {
  id: FlowerSpeciesId;
  name: string;
  seedItemId: string;
  seedBuyPrice: number;
  icon: string;
  /** Number of diploid gene loci (3 = R/Y/W, 4 = R/Y/W/S for authentic Blue Rose genetics!) */
  lociCount: 3 | 4;
  /** Starter shop seed genotypes (e.g. '2001' = RR-yy-ww-Ss, encoded as 0=aa, 1=Aa, 2=AA per locus) */
  starterGenotypes: readonly { label: string; genotype: string }[];
  /** Lookup from genotype string (digits 0|1|2 per locus) -> phenotype */
  resolvePhenotype: (genotype: string) => FlowerPhenotype;
}

const gDigits = (geno: string): number[] => geno.split('').map((ch) => Math.max(0, Math.min(2, Number(ch) || 0)));

/**
 * Authentic Mendelian diploid flower genetics!
 * Each locus is encoded as 0 (homozygous recessive, e.g. rr), 1 (heterozygous Rr), or 2 (homozygous dominant RR).
 * - Roses use 4 loci (R, Y, W, S): `2220` (`RR-YY-WW-ss`) produces the legendary **Blue Rose**!
 * - Mums use 3 loci (R, Y, W): `020` (`rr-YY-ww`) or `120` produces the prized **Green Mum**!
 */
export const FLOWER_SPECIES: readonly FlowerSpeciesDef[] = [
  {
    id: 'rose',
    name: 'Felt Rose',
    seedItemId: 'seed_rose',
    seedBuyPrice: 160,
    icon: '🌹',
    lociCount: 4,
    starterGenotypes: [
      { label: 'Red Rose', genotype: '2001' },    // RR-yy-ww-Ss
      { label: 'Yellow Rose', genotype: '0200' }, // rr-YY-ww-ss
      { label: 'White Rose', genotype: '0010' }   // rr-yy-Ww-ss
    ],
    resolvePhenotype: (g) => {
      const [r, y, w, s] = gDigits(g);
      // Legendary Blue Rose: RR-YY-WW-ss (or RR-YY-Ww-ss for accessible cozy breeding!)
      if (r === 2 && y === 2 && w >= 1 && s === 0) {
        return { colorName: 'Blue', hex: '#4b86e8', centerHex: '#c9e2ff', rarity: 'rare', sellPrice: 480 };
      }
      if (r === 2 && y === 0 && w === 0 && s === 0) {
        return { colorName: 'Black', hex: '#38303b', centerHex: '#7d5b78', rarity: 'hybrid', sellPrice: 240 };
      }
      if (r === 0 && y === 0 && w === 2) {
        return { colorName: 'Purple', hex: '#9c6ade', centerHex: '#e6d4ff', rarity: 'hybrid', sellPrice: 220 };
      }
      if (r >= 1 && y >= 1 && s === 0) {
        return { colorName: 'Orange', hex: '#f28b3c', centerHex: '#ffe399', rarity: 'hybrid', sellPrice: 180 };
      }
      if (r === 1 && y === 0 && w <= 1 && s >= 1) {
        return { colorName: 'Pink', hex: '#f48fb1', centerHex: '#fff0f5', rarity: 'hybrid', sellPrice: 180 };
      }
      if (r >= 1 && y === 0) {
        return { colorName: 'Red', hex: '#d94848', centerHex: '#ffd166', rarity: 'common', sellPrice: 90 };
      }
      if (y >= 1 && r === 0) {
        return { colorName: 'Yellow', hex: '#f5cc47', centerHex: '#fff5cc', rarity: 'common', sellPrice: 90 };
      }
      return { colorName: 'White', hex: '#fff8ee', centerHex: '#f5cf60', rarity: 'common', sellPrice: 90 };
    }
  },
  {
    id: 'mum',
    name: 'Puff Mum',
    seedItemId: 'seed_mum',
    seedBuyPrice: 140,
    icon: '🌼',
    lociCount: 3,
    starterGenotypes: [
      { label: 'Red Mum', genotype: '200' },    // RR-yy-ww
      { label: 'Yellow Mum', genotype: '020' }, // rr-YY-ww
      { label: 'White Mum', genotype: '001' }   // rr-yy-Ww
    ],
    resolvePhenotype: (g) => {
      const [r, y, w] = gDigits(g);
      // Prized Green Mum: RR-YY-ww or Rr-YY-ww!
      if (r >= 1 && y === 2 && w === 0) {
        return { colorName: 'Green', hex: '#6bc46d', centerHex: '#e3f7b2', rarity: 'rare', sellPrice: 440 };
      }
      if (r === 0 && y === 0 && w === 2) {
        return { colorName: 'Purple', hex: '#a572db', centerHex: '#f3e3ff', rarity: 'hybrid', sellPrice: 220 };
      }
      if (r === 1 && y === 0 && w === 0) {
        return { colorName: 'Pink', hex: '#f295b8', centerHex: '#fff2a6', rarity: 'hybrid', sellPrice: 170 };
      }
      if (r >= 1 && y === 1) {
        return { colorName: 'Coral', hex: '#ee7b5c', centerHex: '#ffe699', rarity: 'hybrid', sellPrice: 180 };
      }
      if (r >= 1) return { colorName: 'Red', hex: '#d64e52', centerHex: '#ffe07d', rarity: 'common', sellPrice: 80 };
      if (y >= 1) return { colorName: 'Yellow', hex: '#f7d24d', centerHex: '#fff6cc', rarity: 'common', sellPrice: 80 };
      return { colorName: 'White', hex: '#fffaf2', centerHex: '#f2cc5a', rarity: 'common', sellPrice: 80 };
    }
  },
  {
    id: 'tulip',
    name: 'Felt Tulip',
    seedItemId: 'seed_tulip',
    seedBuyPrice: 140,
    icon: '🌷',
    lociCount: 3,
    starterGenotypes: [
      { label: 'Red Tulip', genotype: '201' },
      { label: 'Yellow Tulip', genotype: '020' },
      { label: 'White Tulip', genotype: '001' }
    ],
    resolvePhenotype: (g) => {
      const [r, y, w] = gDigits(g);
      if (r === 2 && y === 2 && w === 0) {
        return { colorName: 'Purple', hex: '#8856c9', centerHex: '#e2ccff', rarity: 'rare', sellPrice: 420 };
      }
      if (r === 2 && y === 0 && w === 0) {
        return { colorName: 'Black', hex: '#3d3340', centerHex: '#94749c', rarity: 'hybrid', sellPrice: 220 };
      }
      if (r >= 1 && y >= 1) {
        return { colorName: 'Orange', hex: '#f2873d', centerHex: '#ffe385', rarity: 'hybrid', sellPrice: 170 };
      }
      if (r === 1 && y === 0 && w >= 1) {
        return { colorName: 'Pink', hex: '#f497b6', centerHex: '#fff0f4', rarity: 'hybrid', sellPrice: 165 };
      }
      if (r >= 1) return { colorName: 'Red', hex: '#df524d', centerHex: '#ffd766', rarity: 'common', sellPrice: 80 };
      if (y >= 1) return { colorName: 'Yellow', hex: '#f5cc4c', centerHex: '#fff4c2', rarity: 'common', sellPrice: 80 };
      return { colorName: 'White', hex: '#fff8ec', centerHex: '#f5d469', rarity: 'common', sellPrice: 80 };
    }
  },
  {
    id: 'cosmos',
    name: 'Cloud Cosmos',
    seedItemId: 'seed_cosmos',
    seedBuyPrice: 130,
    icon: '🌸',
    lociCount: 3,
    starterGenotypes: [
      { label: 'Red Cosmos', genotype: '200' },
      { label: 'Yellow Cosmos', genotype: '021' },
      { label: 'White Cosmos', genotype: '001' }
    ],
    resolvePhenotype: (g) => {
      const [r, y, w] = gDigits(g);
      if (r === 2 && y === 2 && w === 0) {
        return { colorName: 'Velvet Black', hex: '#4a2b36', centerHex: '#f2c14e', rarity: 'rare', sellPrice: 400 };
      }
      if (r >= 1 && y >= 1) {
        return { colorName: 'Tangerine', hex: '#f5924c', centerHex: '#ffeb8f', rarity: 'hybrid', sellPrice: 170 };
      }
      if (r === 1 && y === 0) {
        return { colorName: 'Blush Pink', hex: '#f5a3c4', centerHex: '#ffe87c', rarity: 'hybrid', sellPrice: 160 };
      }
      if (r >= 1) return { colorName: 'Crimson', hex: '#d9535b', centerHex: '#ffe16b', rarity: 'common', sellPrice: 75 };
      if (y >= 1) return { colorName: 'Butter', hex: '#f7d85e', centerHex: '#e69d35', rarity: 'common', sellPrice: 75 };
      return { colorName: 'Cream', hex: '#fffbf2', centerHex: '#f2cc52', rarity: 'common', sellPrice: 75 };
    }
  }
] as const;

export const FLOWER_SPECIES_BY_ID: Record<FlowerSpeciesId, FlowerSpeciesDef> = Object.fromEntries(
  FLOWER_SPECIES.map((s) => [s.id, s])
) as Record<FlowerSpeciesId, FlowerSpeciesDef>;

export function formatGenotypeReadable(speciesId: FlowerSpeciesId, genotype: string): string {
  const letters = speciesId === 'rose' ? ['R', 'Y', 'W', 'S'] : ['R', 'Y', 'W'];
  return letters
    .map((L, i) => {
      const v = Number(genotype[i] ?? 0);
      const l = L.toLowerCase();
      return v === 2 ? `${L}${L}` : v === 1 ? `${L}${l}` : `${l}${l}`;
    })
    .join('-');
}
