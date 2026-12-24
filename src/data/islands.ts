import { BREEDS, BREED_IDS } from './breeds';
import type { BreedId } from './types';

export type IslandBiomeId =
  | 'meadow'
  | 'sakura'
  | 'tropical'
  | 'alpine'
  | 'autumn'
  | 'bamboo'
  | 'coastal';

export type LandmarkKind = 'shrine_torii' | 'coastal_lighthouse' | 'mushroom_gazebo';
export type ChallengeKind =
  | 'melody_chimes'
  | 'linked_lanterns'
  | 'boulder_plates'
  | 'star_trails'
  | 'dig_relics';

export interface BiomePalette {
  grassA: string;
  grassB: string;
  sand: string;
  wetSand: string;
  cliffTop: string;
  cliffWall: string;
  plaza: string;
  streamBed: string;
  grassTufts: readonly string[];
  flowers: readonly string[];
  waterShallow: string;
  waterMid: string;
  waterDeep: string;
  accentSwatch: string;
}

export interface IslandHostSpec {
  id: string;
  name: string;
  title: string;
  breedId: BreedId;
  coatId: string;
  greeting: string;
  doneLine: string;
}

export interface IslandSpec {
  id: string;
  code: string;
  name: string;
  icon: string;
  biome: IslandBiomeId;
  size: 32 | 64;
  isHome: boolean;
  isCurated: boolean;
  seed: number;
  host: IslandHostSpec;
  landmark: LandmarkKind;
  challengeKind: ChallengeKind;
  challengeTarget: number;
  rewardBells: number;
  rewardFurnitureId: string;
}

export const BIOME_PALETTES: Record<IslandBiomeId, BiomePalette> = {
  meadow: {
    grassA: '#5bc840',
    grassB: '#46b230',
    sand: '#fad77d',
    wetSand: '#d9a852',
    cliffTop: '#54bf3a',
    cliffWall: '#c87338',
    plaza: '#f2ddb6',
    streamBed: '#d8b46a',
    grassTufts: ['#6ed64c', '#57c23b', '#83e357', '#45af30', '#97eb63'],
    flowers: ['#fff6d4', '#ffd026', '#ff6c96', '#56bfff', '#ff993d'],
    waterShallow: '#4aebff',
    waterMid: '#12b6eb',
    waterDeep: '#0d6cc4',
    accentSwatch: '#5bc840'
  },
  sakura: {
    grassA: '#7cd05a',
    grassB: '#68be49',
    sand: '#fce2b8',
    wetSand: '#dfa882',
    cliffTop: '#72c453',
    cliffWall: '#c47958',
    plaza: '#f7dfd9',
    streamBed: '#dfb89b',
    grassTufts: ['#92de68', '#7cd05a', '#ff8fb4', '#ffb6cf', '#6bbf4c'],
    flowers: ['#ff88ae', '#ffb8d0', '#fff5fa', '#ffd95e', '#ff6296'],
    waterShallow: '#68f2ff',
    waterMid: '#24c4eb',
    waterDeep: '#1674c4',
    accentSwatch: '#ff7da8'
  },
  tropical: {
    grassA: '#52cc56',
    grassB: '#3eb844',
    sand: '#ffe494',
    wetSand: '#e2b660',
    cliffTop: '#4ac24f',
    cliffWall: '#d17f3c',
    plaza: '#f7e5be',
    streamBed: '#e4c475',
    grassTufts: ['#66dc63', '#50cc54', '#80e86b', '#40b844', '#9bf078'],
    flowers: ['#ff7d54', '#ffdc36', '#fff7d6', '#ff5b96', '#38e8de'],
    waterShallow: '#42faf5',
    waterMid: '#0fcce8',
    waterDeep: '#0a7bc9',
    accentSwatch: '#1fd1ce'
  },
  alpine: {
    grassA: '#4fb85e',
    grassB: '#3ea44e',
    sand: '#ebd098',
    wetSand: '#c9a46c',
    cliffTop: '#47ad56',
    cliffWall: '#997358',
    plaza: '#e8dcc6',
    streamBed: '#c5b08e',
    grassTufts: ['#64ca6f', '#50ba5f', '#7ad87e', '#41a650', '#92e28d'],
    flowers: ['#d8efff', '#ffd84d', '#7cc4ff', '#fff7dc', '#c39dff'],
    waterShallow: '#5ce6fa',
    waterMid: '#1ca6dc',
    waterDeep: '#125ea8',
    accentSwatch: '#47ad56'
  },
  autumn: {
    grassA: '#d99834',
    grassB: '#c88326',
    sand: '#f5ce7f',
    wetSand: '#d4a156',
    cliffTop: '#c98428',
    cliffWall: '#b35b32',
    plaza: '#edd0ab',
    streamBed: '#cfa062',
    grassTufts: ['#ebae3e', '#df932c', '#f26a3d', '#c98226', '#f8c34c'],
    flowers: ['#ff7e38', '#ffcf2e', '#d382ff', '#fff1c4', '#f24b3d'],
    waterShallow: '#58e2eb',
    waterMid: '#249ad1',
    waterDeep: '#1656a1',
    accentSwatch: '#e67d35'
  },
  bamboo: {
    grassA: '#64c64f',
    grassB: '#52b540',
    sand: '#f3d88e',
    wetSand: '#d4b366',
    cliffTop: '#59ba47',
    cliffWall: '#ae7642',
    plaza: '#ebdcb8',
    streamBed: '#cfb47e',
    grassTufts: ['#78d85d', '#62c64d', '#90e46d', '#50b43e', '#a6ec7c'],
    flowers: ['#fff8d6', '#ffd242', '#7ce8a4', '#ffe08a', '#ffffff'],
    waterShallow: '#58eee6',
    waterMid: '#18b6c7',
    waterDeep: '#106fa6',
    accentSwatch: '#54be6e'
  },
  coastal: {
    grassA: '#64cb4c',
    grassB: '#50b83c',
    sand: '#ffe28a',
    wetSand: '#dfb85c',
    cliffTop: '#58be44',
    cliffWall: '#cc7d40',
    plaza: '#f3e0bc',
    streamBed: '#e2c278',
    grassTufts: ['#7adc5b', '#66cc4e', '#92e66a', '#52b83e', '#a9ee7c'],
    flowers: ['#ffde3d', '#ff8b75', '#fff7d6', '#68cbff', '#ffb654'],
    waterShallow: '#52f2ff',
    waterMid: '#14c2eb',
    waterDeep: '#0d72c7',
    accentSwatch: '#f2b838'
  }
};

export const HOME_ISLAND_SPEC: IslandSpec = {
  id: 'home',
  code: 'HOME1',
  name: 'Smush Island',
  icon: '🏝️',
  biome: 'meadow',
  size: 32,
  isHome: true,
  isCurated: true,
  seed: 1001,
  host: {
    id: 'villager_mochi',
    name: 'Mochi',
    title: 'Neighbor',
    breedId: 'shih_tzu',
    coatId: 'gold_white',
    greeting: 'Welcome back home!',
    doneLine: 'Home sweet Smush Island!'
  },
  landmark: 'shrine_torii',
  challengeKind: 'melody_chimes',
  challengeTarget: 0,
  rewardBells: 0,
  rewardFurnitureId: 'pug_plushie'
};

export const FRIEND_ISLANDS: readonly IslandSpec[] = [
  {
    id: 'sakura_shrine',
    code: 'SAKRA',
    name: 'Sakura Shrine',
    icon: '🌸',
    biome: 'sakura',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 20261,
    host: {
      id: 'host_yuzu',
      name: 'Yuzu',
      title: 'Shrine Host',
      breedId: 'japanese_chin',
      coatId: 'black_white',
      greeting: 'Listen to the shrine melody & echo the 4 bells!',
      doneLine: 'Harmonious! The shrine chest is unlocked!'
    },
    landmark: 'shrine_torii',
    challengeKind: 'melody_chimes',
    challengeTarget: 4,
    rewardBells: 1200,
    rewardFurnitureId: 'garden_fountain'
  },
  {
    id: 'lighthouse_cove',
    code: 'LIGHT',
    name: 'Lighthouse Cove',
    icon: '🗼',
    biome: 'tropical',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 30419,
    host: {
      id: 'host_barnacle',
      name: 'Capt. Barnacle',
      title: 'Cove Host',
      breedId: 'english_bulldog',
      coatId: 'brindle_cream',
      greeting: 'Follow the glowing star chain along the coves!',
      doneLine: 'Ahoy! The lighthouse chest is unlocked!'
    },
    landmark: 'coastal_lighthouse',
    challengeKind: 'star_trails',
    challengeTarget: 5,
    rewardBells: 1400,
    rewardFurnitureId: 'picnic_blanket'
  },
  {
    id: 'pine_peaks',
    code: 'PEAKS',
    name: 'Pine Peaks',
    icon: '🏔️',
    biome: 'alpine',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 40993,
    host: {
      id: 'host_bramble',
      name: 'Bramble',
      title: 'Peak Host',
      breedId: 'affenpinscher',
      coatId: 'charcoal',
      greeting: 'Push all 3 Paw-Boulders onto the glowing plates!',
      doneLine: 'Clever pusher! Claim the summit chest!'
    },
    landmark: 'shrine_torii',
    challengeKind: 'boulder_plates',
    challengeTarget: 3,
    rewardBells: 1300,
    rewardFurnitureId: 'bookshelf_tower'
  },
  {
    id: 'starlight_hollow',
    code: 'STARS',
    name: 'Starlight Hollow',
    icon: '🍄',
    biome: 'autumn',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 51721,
    host: {
      id: 'host_luna',
      name: 'Luna',
      title: 'Hollow Host',
      breedId: 'french_bulldog',
      coatId: 'pied',
      greeting: 'Each lantern flips its neighbors—light all 5 at once!',
      doneLine: 'Brilliant constellation! Open the chest!'
    },
    landmark: 'mushroom_gazebo',
    challengeKind: 'linked_lanterns',
    challengeTarget: 5,
    rewardBells: 1500,
    rewardFurnitureId: 'fire_hydrant_lamp'
  },
  {
    id: 'peking_gardens',
    code: 'LOTUS',
    name: 'Imperial Gardens',
    icon: '🎋',
    biome: 'bamboo',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 62837,
    host: {
      id: 'host_mei',
      name: 'Empress Mei',
      title: 'Garden Host',
      breedId: 'pekingese',
      coatId: 'golden_sable',
      greeting: 'Echo the 5-bell royal melody in the courtyard!',
      doneLine: 'Magnificent melody! My royal chest awaits!'
    },
    landmark: 'shrine_torii',
    challengeKind: 'melody_chimes',
    challengeTarget: 5,
    rewardBells: 1600,
    rewardFurnitureId: 'treat_table'
  },
  {
    id: 'bazaar_atoll',
    code: 'BAZAR',
    name: 'Biscuit Boardwalk',
    icon: '🥐',
    biome: 'coastal',
    size: 64,
    isHome: false,
    isCurated: true,
    seed: 73951,
    host: {
      id: 'host_brie',
      name: 'Chef Brie',
      title: 'Atoll Host',
      breedId: 'shih_tzu',
      coatId: 'silver_cream',
      greeting: 'Follow your sniff-radar to dig 4 hidden relics!',
      doneLine: 'Perfection! Grab the bakery chest!'
    },
    landmark: 'coastal_lighthouse',
    challengeKind: 'dig_relics',
    challengeTarget: 4,
    rewardBells: 1500,
    rewardFurnitureId: 'treat_vending_stand'
  }
];

const BIOME_LIST: readonly IslandBiomeId[] = ['sakura', 'tropical', 'alpine', 'autumn', 'bamboo', 'coastal', 'meadow'];
const LANDMARK_LIST: readonly LandmarkKind[] = ['shrine_torii', 'coastal_lighthouse', 'mushroom_gazebo'];
const CHALLENGE_LIST: readonly ChallengeKind[] = ['melody_chimes', 'linked_lanterns', 'boulder_plates', 'star_trails', 'dig_relics'];
const REWARD_POOL = [
  'garden_fountain', 'picnic_blanket', 'bookshelf_tower', 'treat_table',
  'cozy_dog_bed', 'potted_monstera', 'treat_vending_stand', 'doghouse_mailbox'
] as const;

const ADJ = ['Honey', 'Clover', 'Velvet', 'Coral', 'Mochi', 'Sunny', 'Amber', 'Pebble', 'Breeze', 'Starry', 'Maple', 'Willow', 'Biscuit', 'Cloud', 'Cedar', 'Pearl'] as const;
const NOUN = ['Cove', 'Atoll', 'Bluffs', 'Hollow', 'Cay', 'Meadow', 'Shoals', 'Terrace', 'Grove', 'Cape', 'Islet', 'Springs'] as const;
const HOST_NAMES = ['Pippin', 'Nutmeg', 'Biscotti', 'Waffles', 'Pebble', 'Matcha', 'Cinnamon', 'Pretzel', 'Dumpling', 'Truffle', 'Olive', 'Turnip'] as const;
const BIOME_ICONS: Record<IslandBiomeId, string> = {
  meadow: '🌿', sakura: '🌸', tropical: '🌴', alpine: '🏔️', autumn: '🍁', bamboo: '🎋', coastal: '🐚'
};

export function normalizeFlightCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return clean;
}

export function generateRandomFlightCode(seedNum: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = (seedNum ^ 0x9e3779b9) >>> 0;
  let out = '';
  for (let i = 0; i < 5; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out += chars[s % chars.length];
  }
  return out;
}

function hashCodeStr(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

export function resolveIslandSpec(idOrCode: string): IslandSpec {
  const trimmed = idOrCode.trim();
  if (!trimmed || trimmed === 'home' || trimmed.toUpperCase() === 'HOME1') {
    return HOME_ISLAND_SPEC;
  }
  const byId = FRIEND_ISLANDS.find((i) => i.id === trimmed);
  if (byId) return byId;

  const code = normalizeFlightCode(trimmed.startsWith('code:') ? trimmed.slice(5) : trimmed);
  const byCode = FRIEND_ISLANDS.find((i) => i.code === code);
  if (byCode) return byCode;

  const finalCode = code.length >= 3 ? code : generateRandomFlightCode(hashCodeStr(trimmed || 'SMUSH'));
  const seed = hashCodeStr(`smush_island_${finalCode}`);
  const pick = <T>(arr: readonly T[], salt: number): T => arr[(((seed >>> salt) ^ Math.imul(seed, salt + 3)) >>> 0) % arr.length];

  const biome = pick(BIOME_LIST, 1);
  const landmark = pick(LANDMARK_LIST, 4);
  const challengeKind = pick(CHALLENGE_LIST, 7);
  const challengeTarget =
    challengeKind === 'boulder_plates' ? 3
      : challengeKind === 'dig_relics' || challengeKind === 'melody_chimes' ? 4
        : 5;
  const breedId = pick(BREED_IDS, 11);
  const breed = BREEDS[breedId];
  const coat = pick(breed.coats, 15);
  const hostName = pick(HOST_NAMES, 19);
  const name = `${pick(ADJ, 2)} ${pick(NOUN, 9)}`;
  const rewardFurnitureId = pick(REWARD_POOL, 13);

  const greeting =
    challengeKind === 'melody_chimes'
      ? `Echo the ${challengeTarget}-bell melody to unlock the chest!`
      : challengeKind === 'linked_lanterns'
        ? `Each lantern flips its neighbors—light all ${challengeTarget}!`
        : challengeKind === 'boulder_plates'
          ? `Push ${challengeTarget} Paw-Boulders onto the glowing plates!`
          : challengeKind === 'star_trails'
            ? `Chase the ${challengeTarget}-star musical chain!`
            : `Follow your sniff-radar to dig ${challengeTarget} hidden relics!`;

  return {
    id: `code:${finalCode}`,
    code: finalCode,
    name,
    icon: BIOME_ICONS[biome],
    biome,
    size: 64,
    isHome: false,
    isCurated: false,
    seed,
    host: {
      id: `host_${finalCode}`,
      name: hostName,
      title: `${finalCode} Host`,
      breedId,
      coatId: coat.id,
      greeting,
      doneLine: 'Challenge complete! Open the treasure chest!'
    },
    landmark,
    challengeKind,
    challengeTarget,
    rewardBells: 1200 + ((seed % 5) * 100),
    rewardFurnitureId
  };
}
