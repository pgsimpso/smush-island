import { ART_PIECES } from './art';
import { CRITTERS } from './critters';
import { FLOWER_SPECIES } from './flowers';
import { FURNITURE } from './furniture';
import { MUSIC_RECORDS } from './records';
import type { DailyTaskKind, DailyTaskTemplate, ItemDef, ToolDef, ToolId, WorldAssetDef } from './types';

export const TOOLS: readonly ToolDef[] = [
  { id: 'fishing_rod', name: 'Rod', hotkey: '1', icon: '🎣', description: 'Fish', modelPath: '/assets/models/tools/fishing_rod.glb' },
  { id: 'critter_net', name: 'Net', hotkey: '2', icon: '🦋', description: 'Catch', modelPath: '/assets/models/tools/critter_net.glb' },
  { id: 'shovel', name: 'Shovel', hotkey: '3', icon: '⛏️', description: 'Dig', modelPath: '/assets/models/tools/shovel.glb' },
  { id: 'axe', name: 'Axe', hotkey: '4', icon: '🪓', description: 'Chop', modelPath: '/assets/models/tools/axe.glb' },
  { id: 'watering_can', name: 'Can', hotkey: '5', icon: '🚿', description: 'Water', modelPath: '/assets/models/tools/watering_can.glb' }
] as const;

export const TOOLS_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t])) as Record<ToolId, ToolDef>;

export const GATHERING_ITEMS: readonly ItemDef[] = [
  { id: 'biscuit_berry', name: 'Biscuit Berry', kind: 'treat', sellPrice: 120, icon: '🍪', description: 'Crunchy orchard berry shaken from island trees.' },
  { id: 'peanut_pear', name: 'Peanut Pear', kind: 'treat', sellPrice: 180, icon: '🍐', description: 'Creamy golden fruit grown atop cliffside trees.' },
  { id: 'island_wood', name: 'Soft Island Wood', kind: 'material', sellPrice: 90, icon: '🪵', description: 'Warm driftwood-scented timber tapped from trunks.' },
  { id: 'smooth_pebble', name: 'Smooth Pebble', kind: 'material', sellPrice: 100, icon: '🪨', description: 'Rounded river stone gathered from boulders.' },
  { id: 'cozy_clay', name: 'Cozy Clay', kind: 'material', sellPrice: 150, icon: '🏺', description: 'Earthy sculpting clay chipped from mossy rocks.' },
  { id: 'shiny_nugget', name: 'Shiny Iron Nugget', kind: 'material', sellPrice: 320, icon: '✨', description: 'Rare gleaming mineral prized by Barnaby.' }
] as const;

export const SPECIAL_ITEMS: readonly ItemDef[] = [
  { id: 'crisp_biscuits', name: 'Crisp Biscuit Bunch', kind: 'commodity', sellPrice: 100, buyPrice: 100, icon: '🥐', description: 'Sunday market biscuits! Sell to Barnaby Mon–Sat before next Sunday 5 AM.' },
  { id: 'soggy_crumbs', name: 'Soggy Biscuit Crumbs', kind: 'treat', sellPrice: 20, icon: '🍞', description: 'Past-due Sunday biscuits—harmless & tasty to rare island beetles!' },
  { id: 'mile_ticket', name: 'Smush Air Mile Ticket', kind: 'ticket', sellPrice: 500, icon: '🎫', description: 'Board a resource-rich Mystery Expedition flight from Smush Air Pier!' },
  { id: 'communicator_gear', name: 'Brass Communicator Gear', kind: 'material', sellPrice: 0, icon: '⚙️', description: 'Washed-up radio gear belonging to Capt. Barnacle.' },
  ...FLOWER_SPECIES.map((sp): ItemDef => ({
    id: sp.seedItemId,
    name: `${sp.name} Seeds`,
    kind: 'flower_seed',
    sellPrice: Math.floor(sp.seedBuyPrice / 2),
    buyPrice: sp.seedBuyPrice,
    icon: sp.icon,
    description: `Plant on dry grass or cliff soil and water daily to breed hybrid ${sp.name}s!`
  })),
  ...ART_PIECES.map((a): ItemDef => ({
    id: a.id,
    name: a.name,
    kind: 'art',
    sellPrice: a.sellPrice,
    buyPrice: a.buyPrice,
    icon: a.icon,
    description: a.artistNote
  })),
  ...ART_PIECES.map((a): ItemDef => ({
    id: `${a.id}_fake`,
    name: `${a.name} (Quirky Copy)`,
    kind: 'art',
    sellPrice: 120,
    icon: '🃏',
    description: 'A playful tongue-in-cheek imitation! Makes cozy home decor, though Prof. Rufus only accepts originals.'
  })),
  ...MUSIC_RECORDS.map((r): ItemDef => ({
    id: r.id,
    name: r.title,
    kind: 'record',
    sellPrice: 400,
    icon: r.icon,
    description: `Collectible K.K. Snort Felt Vinyl — ${r.vibe}. Play on any Felt Hi-Fi Stereo!`
  }))
] as const;

export const ALL_ITEMS: readonly ItemDef[] = [
  ...GATHERING_ITEMS,
  ...SPECIAL_ITEMS,
  ...CRITTERS.map((c): ItemDef => ({
    id: c.id, name: c.name, kind: c.category === 'fossil' ? 'fossil' : 'critter',
    sellPrice: c.sellPrice, icon: c.category === 'water' ? '🐟' : c.category === 'land_air' ? '🐾' : '🦴',
    description: c.flavorText, modelPath: c.modelPath
  })),
  ...FURNITURE.map((f): ItemDef => ({
    id: f.id, name: f.name, kind: 'furniture', sellPrice: f.sellPrice, buyPrice: f.buyPrice,
    icon: '🛋️', description: f.description, modelPath: f.modelPath
  }))
];

export const ITEMS_BY_ID: Record<string, ItemDef> = Object.fromEntries(ALL_ITEMS.map((i) => [i.id, i]));
export const getItemDef = (id: string) => ITEMS_BY_ID[id];

export const WORLD_ASSETS: readonly WorldAssetDef[] = [
  ['player_tent', 'Starter Camper Tent', 'buildings/player_tent'],
  ['player_house', 'Cozy Doghouse Cottage', 'buildings/player_house'],
  ['shop_building', 'Smush Mart General Store', 'buildings/shop_building'],
  ['museum_dropoff', 'Smush Museum Drop-Off Pavilion', 'buildings/museum_dropoff'],
  ['oak_tree', 'Treat Orchard Tree', 'nature/oak_tree'],
  ['pine_tree', 'Cliffside Cedar Tree', 'nature/pine_tree'],
  ['island_rock', 'Mossy Island Boulder', 'nature/island_rock'],
  ['bell_tree_sapling', 'Bell-Blossom Sapling', 'nature/bell_tree_sapling'],
  ['bell_tree_young', 'Growing Bell-Blossom Tree', 'nature/bell_tree_young'],
  ['bell_tree_mature', 'Mature Bell-Blossom Tree', 'nature/bell_tree_mature'],
  ['pug_stop_kiosk', 'Pug Stop Kiosk', 'props/pug_stop_kiosk'],
  ['recipe_bottle', 'Shoreline Recipe Bottle', 'props/recipe_bottle'],
  ['glowing_bell_spot', 'Glowing Bell-Spot', 'props/glowing_bell_spot'],
  ['wooden_bridge', 'Log River Bridge', 'props/wooden_bridge'],
  ['cliff_ramp', 'Timber Cliff Ramp', 'props/cliff_ramp'],
  ['dig_spot_marker', 'Star-Cracked Fossil Spot', 'props/dig_spot_marker'],
  ['seaplane', 'Smush Air Seaplane', 'props/seaplane'],
  ['wooden_pier', 'Seaplane Dock Pier', 'props/wooden_pier'],
  ['treasure_chest', 'Island Treasure Chest', 'props/treasure_chest'],
  ['challenge_lantern', 'Island Challenge Lantern', 'props/challenge_lantern'],
  ['star_shard', 'Glowing Star Shard', 'props/star_shard'],
  ['melody_bell', 'Shrine Melody Bell', 'props/melody_bell'],
  ['paw_boulder', 'Pushable Paw-Boulder', 'props/paw_boulder'],
  ['paw_plate', 'Glowing Paw Plate', 'props/paw_plate'],
  ['fossil_plinth', 'Museum Display Pedestal', 'props/fossil_plinth'],
  ['gacha_machine', 'Mystery Capsule Machine', 'props/gacha_machine'],
  ['cozy_quilt_bed', 'Cozy Quilt Felt Bed', 'props/cozy_quilt_bed'],
  ['wardrobe_mirror', 'Pug Wardrobe Mirror', 'props/wardrobe_mirror'],
  ['cottage_window', 'Sunlit Cottage Window', 'props/cottage_window'],
  ['loan_ledger_crate', 'Loan Ledger Crate', 'props/loan_ledger_crate'],
  ['shop_checkout_counter', 'Smush Mart Checkout Counter', 'props/shop_checkout_counter'],
  ['hot_item_chalkboard', 'Hot Item 2x Chalkboard', 'props/hot_item_chalkboard'],
  ['museum_reception_desk', 'Museum Curator Desk', 'props/museum_reception_desk'],
  ['puzzle_reset', 'Spiral Reset Runestone', 'props/puzzle_reset'],
  ['shrine_torii', 'Sakura Shrine Torii', 'props/shrine_torii'],
  ['coastal_lighthouse', 'Coastal Striped Lighthouse', 'props/coastal_lighthouse'],
  ['mushroom_gazebo', 'Giant Mushroom Gazebo', 'props/mushroom_gazebo']
].map(([id, name, sub]) => ({ id, name, modelPath: `/assets/models/${sub}.glb` }));

const task = (kind: DailyTaskKind, title: string, description: string, target: number, rewardBells: number, rewardMiles = 150): DailyTaskTemplate =>
  ({ id: `task_${kind}`, kind, title, description, target, rewardBells, rewardMiles });

export const DAILY_TASK_COUNT = 5;
export const DAILY_TASK_POOL: readonly DailyTaskTemplate[] = [
  task('catch_water', 'Catch Fish', '🐟 Rod', 1, 400, 150),
  task('catch_land', 'Catch Bug', '🦋 Net', 1, 350, 150),
  task('dig_fossil', 'Dig Fossil', '⛏️ Shovel', 1, 450, 180),
  task('gather_resource', 'Forage ×3', '🌳 Trees / Rocks', 3, 300, 120),
  task('talk_villager', 'Say Hi ×2', '🐾 Villagers', 2, 300, 120),
  task('sell_item', 'Sell Item', '🏪 Smush Mart', 1, 350, 130),
  task('place_furniture', 'Decorate', '🛋️ Place item', 1, 400, 150),
  task('donate_museum', 'Donate', '🏛️ Museum', 1, 500, 220),
  task('craft_item', 'Craft DIY', '🛠️ Workbench', 1, 350, 160),
  task('water_flower', 'Water Blooms ×3', '🚿 Watering Can', 3, 300, 140),
  task('terraform', 'Sculpt Island', '🧱 Sculptor', 1, 350, 160)
];
