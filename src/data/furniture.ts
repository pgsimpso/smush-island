import type { FurnitureDef, FurnitureSetId, FurnitureSlot, FurnitureStyleKind } from './types';

interface FurnitureExtra {
  placement?: 'both' | 'indoor' | 'outdoor';
  slot?: FurnitureSlot;
  setId?: FurnitureSetId;
  isStereo?: boolean;
  isWorkbench?: boolean;
  supportsCustomPattern?: boolean;
  modelPath?: string;
}

const f = (
  id: string, name: string, description: string, width: number, depth: number, height: number,
  buyPrice: number, styleKind: FurnitureStyleKind, primary: string, secondary: string, accent: string,
  walkable = false, emitsLight = false, extra: FurnitureExtra = {}
): FurnitureDef => ({
  id, name, description, footprint: { width, depth }, height, buyPrice,
  sellPrice: Math.floor(buyPrice / 2), placement: extra.placement ?? 'both', walkable, emitsLight, styleKind,
  colors: { primary, secondary, accent }, modelPath: extra.modelPath ?? `/assets/models/furniture/${id}.glb`,
  slot: extra.slot ?? 'floor',
  setId: extra.setId ?? 'cozy_wood',
  isStereo: extra.isStereo,
  isWorkbench: extra.isWorkbench,
  supportsCustomPattern: extra.supportsCustomPattern
});

export const FURNITURE: readonly FurnitureDef[] = [
  f('pug_plushie', 'Cozy Pug Plushie', 'Huggable stitched fawn pug doll made by poking wool for hours. She has little legs and it’s not her fault.', 1, 1, 0.65, 400, 'plushie', '#e3c393', '#2f2724', '#e06b6b', false, false, { setId: 'plush' }),
  f('paw_print_rug', 'Paw-Print Woven Mat', 'Soft cream-and-sage runner stamped with puppy pawprints.', 2, 1, 0.04, 450, 'rug', '#f5ebd6', '#6da384', '#c9855a', true, false, { setId: 'plush' }),
  f('bone_bench', 'Bone-Shaped Park Bench', 'Honey-oak garden bench carved with bone-shaped armrests.', 2, 1, 0.85, 750, 'bench', '#c88c52', '#f2e6cf', '#6d4a2d', false, false, { setId: 'cozy_wood' }),
  f('fire_hydrant_lamp', 'Vintage Hydrant Lantern', 'Cheerful red hydrant topped with a glowing glass lantern.', 1, 1, 1.25, 600, 'lamp_hydrant', '#d44b4b', '#ffd97d', '#3d3a3a', false, true, { setId: 'coastal' }),
  f('doghouse_mailbox', 'Mini Doghouse Postbox', 'Pastel roofed miniature doghouse mounted on a post.', 1, 1, 1.15, 500, 'mailbox', '#f5ebd6', '#5587a8', '#d96b52', false, false, { setId: 'cozy_wood' }),
  f('treat_table', 'Biscuit Café Table', 'Birch café table set with bone biscuits and mugs.', 2, 1, 0.78, 800, 'table', '#d8a46c', '#f7f1e3', '#75a67c', false, false, { setId: 'cafe' }),
  f('cozy_dog_bed', 'Snuggle Cushion Bed', 'Plush bolstered pillow nest roomy enough for two bulldogs.', 2, 1, 0.36, 700, 'dog_bed', '#5e88a6', '#f6ebd4', '#e08963', false, false, { setId: 'plush' }),
  f('wooden_stool', 'Paw-Carved Stool', 'Chunky round cedar seat with a carved paw relief.', 1, 1, 0.52, 350, 'stool', '#b97e4a', '#8c5a30', '#f2dfb8', false, false, { setId: 'cozy_wood' }),
  f('potted_monstera', 'Potted Pup-Palm', 'Lush tropical leaves tucked into a terracotta planter.', 1, 1, 1.1, 480, 'plant', '#4f9662', '#c76e46', '#7bc47f', false, false, { setId: 'botanical' }),
  f('garden_fountain', 'Pug-Spout Fountain', 'Tiered stone plaza fountain crowned with a carved pug.', 2, 2, 1.5, 1400, 'fountain', '#d2cfc6', '#6ec5db', '#a8a296', false, false, { setId: 'coastal' }),
  f('picnic_blanket', 'Checkered Treat Blanket', 'Sunny gingham picnic spread with a wicker berry basket.', 2, 2, 0.35, 650, 'picnic', '#e87664', '#faf3e3', '#b88346', true, false, { setId: 'cafe' }),
  f('bookshelf_tower', "Curator's Mini Bookshelf", 'Walnut bookcase lined with volumes on canine archaeology.', 2, 1, 1.55, 950, 'bookshelf', '#7d5234', '#d96b52', '#5a9482', false, false, { setId: 'atelier' }),
  f('campfire_pit', 'Cozy Beach Campfire', 'Ring of smooth pebbles crackling with flickering embers.', 1, 1, 0.58, 550, 'campfire', '#8e8d8a', '#ff8a3d', '#ffe169', false, true, { setId: 'coastal' }),
  f('treat_vending_stand', 'Peanut-Butter Stand', 'Striped awning kiosk serving chilled peanut-butter smoothies.', 1, 1, 1.6, 1100, 'stand', '#f2c15a', '#f8f2e4', '#d96b52', false, false, { setId: 'cafe' }),
  // Phase 1–3 Engagement Additions: Wall, Ceiling, Stereo, DIY Workbench & Custom Pattern Easel!
  f('felt_wall_wreath', 'Blossom Felt Wreath', 'Hand-stitched meadow wreath hung warmly on interior walls.', 1, 1, 0.78, 520, 'wall_wreath', '#649e62', '#f4a4be', '#e05d52', true, false, { placement: 'indoor', slot: 'wall', setId: 'botanical' }),
  f('pendant_yarn_lamp', 'Cozy Yarn Pendant Lamp', 'Soft hanging cream-and-peach wool shade casting golden overhead light.', 1, 1, 0.9, 680, 'ceiling_lamp', '#f9ebd0', '#eb936c', '#ffe17d', true, true, { placement: 'indoor', slot: 'ceiling', setId: 'cozy_wood' }),
  f('paw_frame_art', 'Stitched Paw Wall Frame', 'Warm oak wall frame showcasing a hand-felted coral paw print.', 1, 1, 0.65, 560, 'wall_frame', '#b87f4b', '#fcf5e6', '#de7460', true, false, { placement: 'indoor', slot: 'wall', setId: 'atelier' }),
  f('cozy_stereo_radio', 'Felt Hi-Fi Stereo', 'Vintage walnut stereo that plays collectible K.K. Snort felt records.', 1, 1, 0.72, 920, 'stereo_radio', '#9a633b', '#f8eed9', '#5da39d', false, false, { setId: 'music', isStereo: true }),
  f('diy_workbench', 'Cozy DIY Workbench', 'Pine craft bench stocked with blueprints and felt mallet for DIY recipes.', 2, 1, 0.88, 600, 'workbench', '#c99259', '#8c5c34', '#6aa8d6', false, false, { setId: 'atelier', isWorkbench: true }),
  f('pattern_easel', 'Stitch Studio Easel', 'Cedar display easel showcasing your custom 32×32 Stitch Studio pattern.', 1, 1, 1.15, 420, 'easel_sign', '#b87c47', '#fffaf0', '#e06253', false, false, { setId: 'atelier', supportsCustomPattern: true }),
  // Tier 2 Holiday & Capsule Collectibles
  f('unpoisoned_holiday_cookie', 'Un-Poisoned Holiday Cookie', 'Thank you for not poisoning the cookies this year! Frosted birch café platter for peaceful winter exchanges.', 2, 1, 0.78, 760, 'table', '#e3b37a', '#fff6e3', '#d94f4f', false, false, { setId: 'cafe', modelPath: '/assets/models/furniture/treat_table.glb' }),
  f('blended_orange_chicken', 'Blended Orange Chicken', 'Like protein-infused honey—chewing is strictly overrated. Served chilled in a cozy café bowl.', 2, 1, 0.78, 680, 'table', '#e88b3d', '#f7edd4', '#6aa36f', false, false, { setId: 'cafe', modelPath: '/assets/models/furniture/treat_table.glb' }),
  f('contraband_tim_tams', 'Contraband Tim Tams', 'Better hide the Tim Tams before anyone gets Tim Tammed out on picnic night.', 2, 2, 0.35, 720, 'picnic', '#6e4532', '#f7ecd8', '#d45d5d', true, false, { setId: 'cafe', modelPath: '/assets/models/furniture/picnic_blanket.glb' }),
  f('golden_coffee_crisp', 'Golden Coffee Crisp', 'Crispy wafer stand reserved for keeping receipts and late-night co-op comebacks.', 1, 1, 1.6, 880, 'stand', '#f0bf4d', '#6e4326', '#fff6dc', false, false, { setId: 'cafe', modelPath: '/assets/models/furniture/treat_vending_stand.glb' }),
  f('forbidden_teal_soda', 'Forbidden Teal Soda', 'It always sounds like a good idea until you try it—actually, wrong: legendary.', 1, 1, 1.6, 840, 'stand', '#27b8ad', '#e8fffb', '#1b6d70', false, false, { setId: 'coastal', modelPath: '/assets/models/furniture/treat_vending_stand.glb' }),
  f('backup_boomerangs', 'Backup Boomerangs', 'A neatly mounted emergency reserve pile. Safety last, baby—not even top five!', 1, 1, 0.65, 580, 'wall_frame', '#c2834a', '#fdf6e6', '#e0674f', true, false, { placement: 'indoor', slot: 'wall', setId: 'atelier', modelPath: '/assets/models/furniture/paw_frame_art.glb' }),
  f('fridge_magnets', 'Fridge Magnets', 'Tiny felt orca, windmill, and lobster keepsakes gathered from far-flung harbors.', 1, 1, 0.65, 540, 'wall_frame', '#528fa8', '#fffaf0', '#e36452', true, false, { placement: 'indoor', slot: 'wall', setId: 'coastal', modelPath: '/assets/models/furniture/paw_frame_art.glb' }),
  f('travel_mist_wand', 'Travel Mist-Wand', "You don't 'need' to hit it before boarding the airship. Yet...", 1, 1, 1.25, 790, 'lamp_hydrant', '#78a8b8', '#d9f6ff', '#4b6c7a', false, true, { setId: 'coastal', modelPath: '/assets/models/furniture/fire_hydrant_lamp.glb' })
] as const;

export const FURNITURE_BY_ID: Record<string, FurnitureDef> = Object.fromEntries(FURNITURE.map((x) => [x.id, x]));
