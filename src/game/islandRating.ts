import { FURNITURE_BY_ID } from '../data/furniture';
import { resolveFlowerPhenotype, type PlantedFlower } from './flowers';
import type { TerraformingState } from './terraforming';
import type { PlacedFurniture, TreeNode, VillagerRuntime } from './worldMap';

export interface IslandRatingReport {
  stars: 1 | 2 | 3 | 4 | 5;
  totalPoints: number;
  furniturePoints: number;
  floraPoints: number;
  infrastructurePoints: number;
  residentPoints: number;
  concertUnlocked: boolean;
  nextMilestoneHint: string;
}

export interface IslandRatingInput {
  placedFurniture: readonly PlacedFurniture[];
  trees: readonly TreeNode[];
  flowers: readonly PlantedFlower[];
  terraforming: TerraformingState;
  villagers: readonly VillagerRuntime[];
  recruitedCount: number;
  bridgesCount: number;
  rampsCount: number;
}

/**
 * Pure 1–5 Star WorldRatingCalculator evaluating Smush Island across:
 *  - Placed outdoor furniture count & variety
 *  - Flora diversity (trees + planted flower species & hybrids)
 *  - Infrastructure (bridges, cliff ramps, painted paths & sculpted features)
 *  - Resident villager population (starter villagers + Mystery Island recruits)
 * Reaching 3+ Stars unlocks Saturday evening K.K. Snort Plaza Concerts & collectible Felt Records!
 */
export function calculateIslandRating(input: IslandRatingInput): IslandRatingReport {
  const outdoorFurn = input.placedFurniture.filter((f) => f.scene === 'island');
  const uniqueOutdoor = new Set(outdoorFurn.map((f) => f.furnitureId));
  const uniqueSets = new Set(outdoorFurn.map((f) => FURNITURE_BY_ID[f.furnitureId]?.setId).filter(Boolean));
  const furniturePoints = Math.min(260, outdoorFurn.length * 14) + uniqueOutdoor.size * 20 + uniqueSets.size * 22;

  const uniqueFlowerSpecies = new Set(input.flowers.map((f) => f.speciesId));
  let hybridCount = 0;
  for (const fl of input.flowers) {
    if (resolveFlowerPhenotype(fl).rarity !== 'common') hybridCount++;
  }
  const floraPoints =
    Math.min(90, input.trees.length * 4) +
    Math.min(180, input.flowers.length * 7) +
    uniqueFlowerSpecies.size * 18 +
    Math.min(120, hybridCount * 20);

  const pathCount = Object.values(input.terraforming.overrides).filter((ov) => ov.pathOverlay && ov.pathOverlay !== 'none').length;
  const sculptCount = Object.values(input.terraforming.overrides).filter((ov) => ov.elevation !== undefined || ov.terrainType !== undefined).length;
  const infrastructurePoints = input.bridgesCount * 15 + input.rampsCount * 15 + Math.min(200, pathCount * 10 + sculptCount * 12);

  // Never double-count recruited villagers (they are already inside `input.villagers`!)
  const starterVillagers = Math.max(0, input.villagers.length - input.recruitedCount);
  const residentPoints = starterVillagers * 10 + input.recruitedCount * 55;

  const totalPoints = furniturePoints + floraPoints + infrastructurePoints + residentPoints;
  // Balanced progression: Fresh Day-1 island starts at 1★ (462 pts), climbs naturally through 2★ (520), 3★ (720 -> K.K. Snort!), 4★ (920), 5★ (1150)!
  const stars: 1 | 2 | 3 | 4 | 5 =
    totalPoints >= 1150 ? 5
      : totalPoints >= 920 ? 4
        : totalPoints >= 720 ? 3
          : totalPoints >= 520 ? 2
            : 1;

  let nextMilestoneHint = 'Smush Island is a 5-Star needle-felted paradise! Enjoy K.K. Snort every Saturday night!';
  if (stars < 3) {
    if (outdoorFurn.length < 5) nextMilestoneHint = `Place ${5 - outdoorFurn.length} more outdoor furniture pieces to attract K.K. Snort (3★)!`;
    else if (input.flowers.length < 10) nextMilestoneHint = 'Plant and water more flowers across the meadow to reach 3 Stars!';
    else if (pathCount < 4) nextMilestoneHint = 'Lay a few cozy paths with Island Sculptor to boost infrastructure to 3 Stars!';
    else nextMilestoneHint = 'Recruit a new neighbor on a Mystery Island or add outdoor decor to reach 3 Stars!';
  } else if (stars === 3) {
    nextMilestoneHint = '3 Stars achieved — K.K. Snort Concerts unlocked! Add hybrid flowers, paths & recruits for 4 Stars!';
  } else if (stars === 4) {
    nextMilestoneHint = 'Almost 5 Stars! Mix diverse furniture sets, custom paths, and rare hybrid flowers!';
  }

  return {
    stars,
    totalPoints,
    furniturePoints,
    floraPoints,
    infrastructurePoints,
    residentPoints,
    concertUnlocked: stars >= 3,
    nextMilestoneHint
  };
}
