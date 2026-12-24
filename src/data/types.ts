export type BreedId =
  | 'pug' | 'english_bulldog' | 'french_bulldog' | 'boston_terrier' | 'brussels_griffon'
  | 'shih_tzu' | 'pekingese' | 'boxer' | 'japanese_chin' | 'affenpinscher';

export type EarStyle =
  | 'button_folded' | 'rose' | 'bat_upright' | 'pointed_upright' | 'semi_floppy'
  | 'long_floppy' | 'feathered_floppy' | 'wide_feathered' | 'perky_small';

export type TailStyle =
  | 'curled_donut' | 'stubby' | 'tiny_stub' | 'plume_curled' | 'feathered_curled' | 'docked_upright';

export type AccessoryId =
  | 'none' | 'vest_bowtie' | 'round_glasses' | 'scarf' | 'bow' | 'flower_clip' | 'headband'
  | 'witch_hat' | 'santa_hat' | 'party_crown' | 'beret' | 'sailor_cap';
export type TimePeriod = 'morning' | 'afternoon' | 'evening' | 'night';
export type SeasonKind = 'spring' | 'summer' | 'autumn' | 'winter';
export type VillagerRole = 'player' | 'shopkeeper' | 'curator' | 'villager';
export type CritterCategory = 'water' | 'land_air' | 'fossil';
export type CritterHabitat = 'river' | 'pond' | 'ocean' | 'grass' | 'cliff' | 'dig_spot';
export type ToolId = 'fishing_rod' | 'critter_net' | 'shovel' | 'axe' | 'watering_can';
export type ToolTier = 'flimsy' | 'standard' | 'gold';
export type FurnitureSlot = 'floor' | 'wall' | 'ceiling';
export type FurnitureSetId = 'cozy_wood' | 'botanical' | 'cafe' | 'plush' | 'coastal' | 'atelier' | 'music';
export type FurnitureStyleKind =
  | 'plushie' | 'rug' | 'bench' | 'lamp_hydrant' | 'mailbox' | 'table' | 'dog_bed'
  | 'stool' | 'plant' | 'fountain' | 'picnic' | 'bookshelf' | 'campfire' | 'stand'
  | 'wall_wreath' | 'ceiling_lamp' | 'wall_frame' | 'stereo_radio' | 'workbench' | 'easel_sign';
export type DailyTaskKind =
  | 'catch_water' | 'catch_land' | 'dig_fossil' | 'gather_resource'
  | 'talk_villager' | 'sell_item' | 'place_furniture' | 'donate_museum'
  | 'craft_item' | 'water_flower' | 'terraform' | 'buy_commodity' | 'invite_villager';

export interface CoatVariant {
  id: string; name: string; primary: string; secondary: string; mask: string; belly: string; accent: string;
}

export interface BreedTraits {
  darkMask: boolean; tuxedoChest: boolean; foreheadBlaze: boolean; scruffyBeard: boolean;
  bushyBrows: boolean; fluffyTopknot: boolean; lionMane: boolean; cheekRuffs: boolean;
  foreheadWrinkles: boolean; heavyJowls: boolean;
}

export interface BreedConfig {
  id: BreedId; name: string; tagline: string; modelPath: string;
  proportions: {
    bodyWidth: number; bodyHeight: number; bodyLength: number; headRadius: number;
    legHeight: number; legRadius: number; snoutDepth: number; snoutWidth: number;
  };
  earStyle: EarStyle; tailStyle: TailStyle; traits: BreedTraits;
  coats: CoatVariant[]; defaultAccessory: AccessoryId;
}

export interface VillagerDef {
  id: string; name: string; title: string; role: VillagerRole; breedId: BreedId;
  coatId: string; accessory: AccessoryId; homeTile: { x: number; z: number };
  wanderRadius: number; modelPath: string;
}

export interface CritterDef {
  id: string; name: string; category: CritterCategory; habitats: CritterHabitat[];
  activeHours: { start: number; end: number }; airborne: boolean; sellPrice: number;
  flavorText: string; curatorFact: string; modelPath: string;
  colors: { primary: string; secondary: string; accent: string };
  /** 0 = calm, 1 = very skittish (requires creeping slowly with Net). */
  skittishness?: number;
  /** Silhouetted fishing shadow size for water critters. */
  shadowSize?: 'small' | 'medium' | 'large' | 'fin';
  /** Optional seasonal weighting (defaults to all 4 seasons). */
  seasons?: readonly SeasonKind[];
}

export interface FurnitureDef {
  id: string; name: string; description: string; footprint: { width: number; depth: number };
  height: number; buyPrice: number; sellPrice: number; placement: 'both' | 'indoor' | 'outdoor';
  walkable: boolean; emitsLight: boolean; styleKind: FurnitureStyleKind;
  colors: { primary: string; secondary: string; accent: string }; modelPath: string;
  slot?: FurnitureSlot;
  setId?: FurnitureSetId;
  isStereo?: boolean;
  isWorkbench?: boolean;
  supportsCustomPattern?: boolean;
}

export interface ToolDef { id: ToolId; name: string; hotkey: string; icon: string; description: string; modelPath: string; }
export interface ItemDef {
  id: string; name: string;
  kind: 'material' | 'treat' | 'critter' | 'fossil' | 'furniture' | 'recipe' | 'commodity' | 'ticket' | 'art' | 'record' | 'flower_seed';
  sellPrice: number; buyPrice?: number; icon: string; description: string; modelPath?: string;
}
export interface WorldAssetDef { id: string; name: string; modelPath: string; }
export interface DailyTaskTemplate { id: string; kind: DailyTaskKind; title: string; description: string; target: number; rewardBells: number; rewardMiles?: number; }
