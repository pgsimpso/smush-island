import type { SeasonKind, ToolId, ToolTier } from './types';

export interface RecipeIngredient {
  itemId: string;
  qty: number;
}

export interface DiyRecipeDef {
  id: string;
  name: string;
  icon: string;
  category: 'tools' | 'furniture' | 'seasonal' | 'decor';
  outputItemId?: string;
  outputQty: number;
  toolUpgrade?: { toolId: ToolId; tier: ToolTier };
  ingredients: readonly RecipeIngredient[];
  starter?: boolean;
  season?: SeasonKind;
  sourceHint: string;
}

export const DIY_RECIPES: readonly DiyRecipeDef[] = [
  // Tiered Tools (Standard & Gold upgrades!)
  {
    id: 'diy_std_rod',
    name: 'Standard Fishing Rod',
    icon: '🎣',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'fishing_rod', tier: 'standard' },
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_std_net',
    name: 'Standard Critter Net',
    icon: '🦋',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'critter_net', tier: 'standard' },
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_std_shovel',
    name: 'Standard Shovel',
    icon: '⛏️',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'shovel', tier: 'standard' },
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_std_axe',
    name: 'Standard Axe',
    icon: '🪓',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'axe', tier: 'standard' },
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'smooth_pebble', qty: 2 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_std_can',
    name: 'Standard Watering Can',
    icon: '🚿',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'watering_can', tier: 'standard' },
    ingredients: [{ itemId: 'island_wood', qty: 2 }, { itemId: 'cozy_clay', qty: 2 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_gold_rod',
    name: 'Golden Fishing Rod',
    icon: '✨',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'fishing_rod', tier: 'gold' },
    ingredients: [{ itemId: 'island_wood', qty: 4 }, { itemId: 'shiny_nugget', qty: 3 }],
    sourceHint: 'Shoreline Bottle / Milestone'
  },
  {
    id: 'diy_gold_net',
    name: 'Golden Critter Net',
    icon: '✨',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'critter_net', tier: 'gold' },
    ingredients: [{ itemId: 'island_wood', qty: 4 }, { itemId: 'shiny_nugget', qty: 3 }],
    sourceHint: 'Shoreline Bottle / Milestone'
  },
  {
    id: 'diy_gold_shovel',
    name: 'Golden Shovel',
    icon: '✨',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'shovel', tier: 'gold' },
    ingredients: [{ itemId: 'island_wood', qty: 4 }, { itemId: 'shiny_nugget', qty: 3 }],
    sourceHint: 'Shoreline Bottle / Sailor Quest'
  },
  {
    id: 'diy_gold_can',
    name: 'Golden Watering Can',
    icon: '✨',
    category: 'tools',
    outputQty: 1,
    toolUpgrade: { toolId: 'watering_can', tier: 'gold' },
    ingredients: [{ itemId: 'cozy_clay', qty: 4 }, { itemId: 'shiny_nugget', qty: 3 }],
    sourceHint: '3-Star Island / Bottle'
  },
  // Cozy Craftable Furniture & Wall/Ceiling Decor
  {
    id: 'diy_wooden_stool',
    name: 'Paw-Carved Stool',
    icon: '🪑',
    category: 'furniture',
    outputItemId: 'wooden_stool',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 4 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_campfire_pit',
    name: 'Cozy Beach Campfire',
    icon: '🔥',
    category: 'furniture',
    outputItemId: 'campfire_pit',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'smooth_pebble', qty: 4 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_workbench_bench',
    name: 'Cozy DIY Workbench',
    icon: '🛠️',
    category: 'furniture',
    outputItemId: 'diy_workbench',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 5 }, { itemId: 'shiny_nugget', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_pattern_easel',
    name: 'Stitch Studio Easel',
    icon: '🎨',
    category: 'decor',
    outputItemId: 'pattern_easel',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'cozy_clay', qty: 1 }],
    starter: true,
    sourceHint: 'Starter DIY'
  },
  {
    id: 'diy_felt_wall_wreath',
    name: 'Blossom Felt Wreath',
    icon: '💐',
    category: 'decor',
    outputItemId: 'felt_wall_wreath',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 2 }, { itemId: 'biscuit_berry', qty: 2 }],
    sourceHint: 'Shoreline Recipe Bottle'
  },
  {
    id: 'diy_pendant_yarn_lamp',
    name: 'Cozy Yarn Pendant Lamp',
    icon: '💡',
    category: 'decor',
    outputItemId: 'pendant_yarn_lamp',
    outputQty: 1,
    ingredients: [{ itemId: 'cozy_clay', qty: 2 }, { itemId: 'shiny_nugget', qty: 1 }],
    sourceHint: 'Shoreline Recipe Bottle'
  },
  {
    id: 'diy_paw_frame_art',
    name: 'Stitched Paw Wall Frame',
    icon: '🖼️',
    category: 'decor',
    outputItemId: 'paw_frame_art',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 3 }, { itemId: 'cozy_clay', qty: 2 }],
    sourceHint: 'Shoreline Recipe Bottle'
  },
  {
    id: 'diy_bone_bench',
    name: 'Bone-Shaped Park Bench',
    icon: '🛋️',
    category: 'furniture',
    outputItemId: 'bone_bench',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 6 }, { itemId: 'smooth_pebble', qty: 2 }],
    sourceHint: 'Shoreline Recipe Bottle'
  },
  {
    id: 'diy_garden_fountain',
    name: 'Pug-Spout Fountain',
    icon: '⛲',
    category: 'furniture',
    outputItemId: 'garden_fountain',
    outputQty: 1,
    ingredients: [{ itemId: 'smooth_pebble', qty: 6 }, { itemId: 'cozy_clay', qty: 4 }, { itemId: 'shiny_nugget', qty: 2 }],
    sourceHint: 'Shoreline Bottle / Stargazer'
  },
  {
    id: 'diy_cozy_stereo',
    name: 'Felt Hi-Fi Stereo',
    icon: '📻',
    category: 'furniture',
    outputItemId: 'cozy_stereo_radio',
    outputQty: 1,
    ingredients: [{ itemId: 'island_wood', qty: 4 }, { itemId: 'shiny_nugget', qty: 2 }],
    sourceHint: 'Shoreline Bottle / Stargazer'
  },
  {
    id: 'diy_winter_lantern',
    name: 'Frost Hydrant Lantern',
    icon: '❄️',
    category: 'seasonal',
    outputItemId: 'fire_hydrant_lamp',
    outputQty: 1,
    ingredients: [{ itemId: 'shiny_nugget', qty: 2 }, { itemId: 'peanut_pear', qty: 2 }],
    season: 'winter',
    sourceHint: 'Winter Seasonal / Stargazer'
  }
] as const;

export const DIY_RECIPES_BY_ID: Record<string, DiyRecipeDef> = Object.fromEntries(DIY_RECIPES.map((r) => [r.id, r]));
export const STARTER_RECIPE_IDS: readonly string[] = DIY_RECIPES.filter((r) => r.starter).map((r) => r.id);
