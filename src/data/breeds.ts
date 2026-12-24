import type { AccessoryId, BreedConfig, BreedId, BreedTraits, CoatVariant, EarStyle, TailStyle } from './types';

export const BREED_IDS: readonly BreedId[] = [
  'pug', 'english_bulldog', 'french_bulldog', 'boston_terrier', 'brussels_griffon',
  'shih_tzu', 'pekingese', 'boxer', 'japanese_chin', 'affenpinscher'
] as const;

type PropTuple = [number, number, number, number, number, number, number, number];
type CoatTuple = [string, string, string, string, string, string, string];
type TraitKey = keyof BreedTraits;

const coat = ([id, name, primary, secondary, mask, belly, accent]: CoatTuple): CoatVariant =>
  ({ id, name, primary, secondary, mask, belly, accent });

function mkBreed(
  id: BreedId,
  name: string,
  tagline: string,
  [bodyWidth, bodyHeight, bodyLength, headRadius, legHeight, legRadius, snoutDepth, snoutWidth]: PropTuple,
  earStyle: EarStyle,
  tailStyle: TailStyle,
  activeTraits: TraitKey[],
  coats: CoatTuple[],
  defaultAccessory: AccessoryId = 'none'
): [BreedId, BreedConfig] {
  const has = (k: TraitKey) => activeTraits.includes(k);
  return [id, {
    id, name, tagline, modelPath: `/assets/models/breeds/${id}.glb`,
    proportions: { bodyWidth, bodyHeight, bodyLength, headRadius, legHeight, legRadius, snoutDepth, snoutWidth },
    earStyle, tailStyle, defaultAccessory, coats: coats.map(coat),
    traits: {
      darkMask: has('darkMask'), tuxedoChest: has('tuxedoChest'), foreheadBlaze: has('foreheadBlaze'),
      scruffyBeard: has('scruffyBeard'), bushyBrows: has('bushyBrows'), fluffyTopknot: has('fluffyTopknot'),
      lionMane: has('lionMane'), cheekRuffs: has('cheekRuffs'), foreheadWrinkles: has('foreheadWrinkles'),
      heavyJowls: has('heavyJowls')
    }
  }];
}

export const BREEDS: Record<BreedId, BreedConfig> = Object.fromEntries([
  mkBreed('pug', 'Pug', 'Compact cinnamon-roll companion with a curly donut tail and velvety flat mask.',
    [0.42, 0.34, 0.48, 0.23, 0.24, 0.06, 0.07, 0.16], 'button_folded', 'curled_donut',
    ['darkMask', 'foreheadWrinkles'], [
      ['fawn', 'Classic Fawn', '#e2c191', '#cfa672', '#2e2724', '#f3dec0', '#d96b52'],
      ['black', 'Velvet Black', '#353133', '#262224', '#1a1718', '#4a4547', '#e8b954'],
      ['apricot', 'Apricot Cream', '#efb882', '#dc9f66', '#3a2c26', '#fae0c3', '#5ea37c']
    ]),
  mkBreed('english_bulldog', 'English Bulldog', 'Broad-shouldered loaf with floppy jowls and a gentle, sleepy swagger.',
    [0.56, 0.36, 0.54, 0.26, 0.22, 0.075, 0.075, 0.21], 'rose', 'stubby',
    ['tuxedoChest', 'foreheadBlaze', 'foreheadWrinkles', 'heavyJowls'], [
      ['fawn_white', 'Fawn & White', '#c98856', '#b17142', '#3e2d26', '#f8f2e8', '#4f7f9e'],
      ['red_brindle', 'Red Brindle', '#9e5a3c', '#753f29', '#2e221e', '#f5ece1', '#d9984a'],
      ['piebald', 'Cream Piebald', '#f2eadc', '#c88755', '#403029', '#ffffff', '#d65d5d']
    ], 'scarf'),
  mkBreed('french_bulldog', 'French Bulldog', 'Chic compact gremlin crowned with unmistakable oversized bat ears.',
    [0.41, 0.32, 0.44, 0.22, 0.24, 0.058, 0.065, 0.16], 'bat_upright', 'tiny_stub',
    ['darkMask', 'foreheadWrinkles'], [
      ['cream', 'Chantilly Cream', '#f2e1c5', '#dfc8a3', '#453b35', '#fbf3e4', '#e06c88'],
      ['blue_fawn', 'Blue Fawn', '#8e95a3', '#727987', '#383d47', '#c9ced6', '#f0b86e'],
      ['pied', 'Tuxedo Pied', '#f7f4ee', '#2f2d32', '#2a282c', '#ffffff', '#e05d6f']
    ], 'bow'),
  mkBreed('boston_terrier', 'Boston Terrier', 'The American Gentleman in a naturally tailored black-and-white tuxedo.',
    [0.38, 0.34, 0.44, 0.21, 0.28, 0.052, 0.07, 0.15], 'pointed_upright', 'tiny_stub',
    ['tuxedoChest', 'foreheadBlaze'], [
      ['classic_tuxedo', 'Classic Tuxedo', '#25262b', '#1b1c20', '#1d1e22', '#faf9f5', '#c94c4c'],
      ['seal_tuxedo', 'Mahogany Seal', '#47332b', '#33231d', '#261a15', '#fbf8f2', '#4a8c73']
    ], 'vest_bowtie'),
  mkBreed('brussels_griffon', 'Brussels Griffon', 'Distinguished little scholar sporting a marvelous scruffy beard and mustache.',
    [0.36, 0.31, 0.41, 0.22, 0.25, 0.05, 0.055, 0.15], 'semi_floppy', 'docked_upright',
    ['darkMask', 'scruffyBeard', 'bushyBrows', 'cheekRuffs'], [
      ['red_rough', 'Russet Rough', '#b86238', '#944a27', '#38251e', '#d18056', '#3e6e59'],
      ['black_tan', 'Black & Tan', '#2d2b2e', '#a8643a', '#222023', '#9e5d36', '#d6a447']
    ], 'round_glasses'),
  mkBreed('shih_tzu', 'Shih Tzu', 'Zen little chrysanthemum pup topped with a bouncy fluffy topknot.',
    [0.4, 0.32, 0.48, 0.22, 0.21, 0.058, 0.06, 0.15], 'long_floppy', 'plume_curled',
    ['tuxedoChest', 'foreheadBlaze', 'scruffyBeard', 'fluffyTopknot', 'cheekRuffs'], [
      ['gold_white', 'Golden Chrysanthemum', '#d8a96c', '#c28f52', '#4a3525', '#faf6ee', '#e87ca3'],
      ['silver_white', 'Silver Cloud', '#b6bac2', '#8f96a3', '#3d414a', '#f7f8fa', '#6fb3a6'],
      ['choco_white', 'Cocoa Swirl', '#6e4938', '#543527', '#362118', '#f7efe6', '#f0c05a']
    ], 'flower_clip'),
  mkBreed('pekingese', 'Pekingese', 'Regal pocket-sized lion dog wrapped in a cloud-like golden mane.',
    [0.46, 0.32, 0.48, 0.22, 0.18, 0.06, 0.055, 0.16], 'feathered_floppy', 'feathered_curled',
    ['darkMask', 'lionMane', 'cheekRuffs'], [
      ['lion_gold', 'Imperial Gold', '#dfa254', '#c48335', '#2a221f', '#f7ddb0', '#b83b46'],
      ['cream_sable', 'Cream Sable', '#eddcb9', '#c8ae82', '#362b26', '#faf3e3', '#5e7fb8']
    ]),
  mkBreed('boxer', 'Boxer', 'Bouncy athletic island jogger with a square snout and endless pep.',
    [0.44, 0.4, 0.54, 0.23, 0.36, 0.06, 0.1, 0.17], 'long_floppy', 'docked_upright',
    ['darkMask', 'tuxedoChest', 'foreheadBlaze', 'foreheadWrinkles', 'heavyJowls'], [
      ['fawn_flashy', 'Flashy Fawn', '#c97e42', '#a8622d', '#29211e', '#f8f4ed', '#e05344'],
      ['brindle_flashy', 'Mahogany Brindle', '#7a4b32', '#52301f', '#211916', '#f5f0e8', '#4e9c7a']
    ], 'headband'),
  mkBreed('japanese_chin', 'Japanese Chin', 'Silky dainty sprite with wide-feathered ears and a breezy high-plume tail.',
    [0.34, 0.29, 0.4, 0.2, 0.25, 0.045, 0.055, 0.14], 'wide_feathered', 'plume_curled',
    ['tuxedoChest', 'foreheadBlaze', 'lionMane'], [
      ['black_white', 'Ink & Porcelain', '#f9f8f4', '#262529', '#242327', '#ffffff', '#d6536d'],
      ['red_white', 'Maple & Cream', '#fbf7ef', '#c86a3a', '#b55c2e', '#ffffff', '#599b88']
    ]),
  mkBreed('affenpinscher', 'Affenpinscher', 'Mischievous charcoal fuzzball with shaggy brows and a whiskery grin.',
    [0.35, 0.3, 0.4, 0.21, 0.25, 0.048, 0.06, 0.15], 'perky_small', 'docked_upright',
    ['darkMask', 'scruffyBeard', 'bushyBrows', 'lionMane', 'cheekRuffs'], [
      ['charcoal', 'Charcoal Scruff', '#2c2c30', '#42424a', '#1a1a1d', '#3d3d44', '#e08b44'],
      ['silver_pepper', 'Pepper Silver', '#636670', '#454852', '#25272d', '#888c96', '#c95c7c']
    ])
]) as Record<BreedId, BreedConfig>;

export const getBreedConfig = (id: BreedId): BreedConfig => BREEDS[id];
export const getCoatVariant = (breedId: BreedId, coatId?: string): CoatVariant =>
  BREEDS[breedId].coats.find((c) => c.id === coatId) ?? BREEDS[breedId].coats[0];
