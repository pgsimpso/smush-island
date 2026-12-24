export interface ArtPieceDef {
  id: string;
  name: string;
  artistNote: string;
  buyPrice: number;
  sellPrice: number;
  palette: [string, string, string];
  genuineClue: string;
  fakeClue: string;
  curatorFact: string;
  icon: string;
}

export const ART_PIECES: readonly ArtPieceDef[] = [
  {
    id: 'art_starry_snoot',
    name: 'Starry Snoot Night',
    artistNote: 'Swirling indigo felt skies over a sleepy pug cottage.',
    buyPrice: 2400,
    sellPrice: 1200,
    palette: ['#294380', '#f7d560', '#8bbce8'],
    genuineClue: 'Eleven swirling golden yarn stars shine above a crescent moon on the right.',
    fakeClue: 'The moon is shaped like a chewed dog biscuit and there is a sneaky saucer UFO.',
    curatorFact: 'Stitched entirely from midnight-dyed merino wool in 1889.',
    icon: '🌌'
  },
  {
    id: 'art_girl_pearl_collar',
    name: 'Pug With a Pearl Collar',
    artistNote: 'Luminous velvet portrait of a wide-eyed fawn pug.',
    buyPrice: 2600,
    sellPrice: 1300,
    palette: ['#232832', '#5287b8', '#f5e1a4'],
    genuineClue: 'Wears a single round cream pearl pendant and calm gaze.',
    fakeClue: 'The pearl is replaced by a tiny squeaky star charm and she is winking!',
    curatorFact: 'Renowned for catching warm candlelight on a single felted teardrop pearl.',
    icon: '👑'
  },
  {
    id: 'art_great_wave_kibble',
    name: 'Great Wave of Biscuits',
    artistNote: 'Dynamic cresting coastal wool wave framing Mount Smush.',
    buyPrice: 2800,
    sellPrice: 1400,
    palette: ['#264f78', '#f5ebd6', '#72b8d4'],
    genuineClue: 'Foamy white wave-tips curl gently like puppy paws toward the left.',
    fakeClue: 'Two miniature surfboarding pugs are riding the crest of the wave!',
    curatorFact: 'Woodblock-inspired felt tapestry celebrating Smush Island surf.',
    icon: '🌊'
  },
  {
    id: 'art_mona_bork',
    name: 'Mona Bork',
    artistNote: 'Enigmatic smiling French Bulldog framed by misty hills.',
    buyPrice: 3000,
    sellPrice: 1500,
    palette: ['#6d543c', '#a89268', '#3c4a3e'],
    genuineClue: 'Soft serene expression with neatly folded paws and natural eyebrows.',
    fakeClue: 'Sported dramatic thick cartoon eyebrows and sticking out a pink felt tongue!',
    curatorFact: 'Visitors swear her button eyes follow you across the museum hall.',
    icon: '🖼️'
  },
  {
    id: 'art_sunflower_pup',
    name: 'Twelve Felt Sunflowers',
    artistNote: 'Radiant butter-yellow wool blooms in an ochre vase.',
    buyPrice: 2200,
    sellPrice: 1100,
    palette: ['#e8b638', '#f5df8c', '#8a5d2e'],
    genuineClue: 'Twelve sunny blooms with terracotta ceramic vase.',
    fakeClue: 'One of the sunflowers is actually a tiny pug face wearing petals!',
    curatorFact: 'Celebrates the golden warmth of late-summer island afternoons.',
    icon: '🌻'
  },
  {
    id: 'art_thinker_bulldog',
    name: 'The Napping Thinker',
    artistNote: 'Bronze-sheen felted English Bulldog pondering treats.',
    buyPrice: 2900,
    sellPrice: 1450,
    palette: ['#6e5c4a', '#9c8368', '#3d332a'],
    genuineClue: 'Right paw resting thoughtfully beneath his sturdy bulldog chin.',
    fakeClue: 'Holding a miniature peanut-butter ice cream cone in his paw!',
    curatorFact: 'Sculpted after three hours of uninterrupted porch contemplation.',
    icon: '🗿'
  },
  {
    id: 'art_milkmaid_shih',
    name: 'The Treat Pourer',
    artistNote: 'Sunlit cottage kitchen scene of a Shih Tzu pouring kibble.',
    buyPrice: 2500,
    sellPrice: 1250,
    palette: ['#d9a648', '#4d73a3', '#f2e8d5'],
    genuineClue: 'A delicate steady trickle of biscuit crumbs flows from the ceramic jug.',
    fakeClue: 'A waterfall avalanche of giant bones overflows the entire bowl!',
    curatorFact: 'Masterpiece of cozy morning window light and woven linen texture.',
    icon: '🏺'
  },
  {
    id: 'art_birth_of_fluff',
    name: 'Dawn of the Golden Cloud',
    artistNote: 'Pastel dawn tapestry of a fluffy Pekingese on a scallop shell.',
    buyPrice: 3200,
    sellPrice: 1600,
    palette: ['#f2c2b6', '#94c9d4', '#f7e6b7'],
    genuineClue: 'Soft pink rose petals drift gently across the turquoise sea breeze.',
    fakeClue: 'The scallop shell is upside down and floating above rainbow sparkles!',
    curatorFact: 'The crown jewel of Prof. Rufus’s Fine Felt Art Wing.',
    icon: '🐚'
  }
] as const;

export const ART_PIECES_BY_ID: Record<string, ArtPieceDef> = Object.fromEntries(ART_PIECES.map((a) => [a.id, a]));
