import type { AccessoryId, BreedId, VillagerDef, VillagerRole } from './types';

const v = (
  id: string, name: string, title: string, role: VillagerRole, breedId: BreedId,
  coatId: string, accessory: AccessoryId, x: number, z: number, wanderRadius: number
): VillagerDef => ({
  id, name, title, role, breedId, coatId, accessory, homeTile: { x, z },
  wanderRadius, modelPath: `/assets/models/breeds/${breedId}.glb`
});

export const VILLAGERS: readonly VillagerDef[] = [
  v('player', 'Pip', 'Island Resident', 'player', 'pug', 'fawn', 'none', 9, 16, 0),
  v('shopkeeper_barnaby', 'Barnaby', 'Dapper Goods Shopkeeper', 'shopkeeper', 'boston_terrier', 'classic_tuxedo', 'vest_bowtie', 23, 15, 0),
  v('curator_rufus', 'Prof. Rufus', 'Museum Curator', 'curator', 'brussels_griffon', 'red_rough', 'round_glasses', 23, 22, 0),
  v('villager_winston', 'Winston', 'Professional Napper', 'villager', 'english_bulldog', 'fawn_white', 'scarf', 11, 21, 4),
  v('villager_fifi', 'Fifi', 'Boutique Trendsetter', 'villager', 'french_bulldog', 'cream', 'bow', 13, 17, 4),
  v('villager_mochi', 'Mochi', 'Zen Gardener', 'villager', 'shih_tzu', 'gold_white', 'flower_clip', 27, 6, 4),
  v('villager_rocky', 'Rocky', 'Island Jogger', 'villager', 'boxer', 'fawn_flashy', 'headband', 25, 16, 4)
] as const;

export const NPC_VILLAGERS = VILLAGERS.filter((item) => item.role !== 'player');
export const getVillagerDef = (id: string) => VILLAGERS.find((item) => item.id === id);
