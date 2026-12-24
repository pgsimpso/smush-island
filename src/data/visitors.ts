import type { AccessoryId, BreedId } from './types';

export type VisitorLoopKind =
  | 'art_dealer'
  | 'critter_sculptor'
  | 'stargazer'
  | 'washed_up_sailor'
  | 'sunday_biscuits'
  | 'saturday_concert';

export interface VisitorDef {
  id: string;
  name: string;
  title: string;
  loopKind: VisitorLoopKind;
  breedId: BreedId;
  coatId: string;
  accessory: AccessoryId;
  /** Default Home Island tile location when visiting */
  spotX: number;
  spotZ: number;
  greeting: string;
  icon: string;
  /** True for Mon–Sat rotating daily pool */
  inWeeklyPool: boolean;
}

export const VISITORS: readonly VisitorDef[] = [
  {
    id: 'visitor_finn_art',
    name: 'Finn',
    title: 'Cove Art Merchant',
    loopKind: 'art_dealer',
    breedId: 'japanese_chin',
    coatId: 'black_white',
    accessory: 'beret',
    spotX: 11.5,
    spotZ: 15.5,
    greeting: "Psst, cousin Pip! Fresh needle-felted masterpieces just arrived—inspect closely to spot any cheeky fakes!",
    icon: '🎨',
    inWeeklyPool: true
  },
  {
    id: 'visitor_pippa_sculptor',
    name: 'Pippa',
    title: 'Wool Critter Sculptor',
    loopKind: 'critter_sculptor',
    breedId: 'affenpinscher',
    coatId: 'charcoal',
    accessory: 'bow',
    spotX: 14.5,
    spotZ: 16.5,
    greeting: "Ohhh, bring me 3 of the same critter and I'll felt you a prized collector's plush & pay 1.5× top Bells!",
    icon: '🧶',
    inWeeklyPool: true
  },
  {
    id: 'visitor_luna_star',
    name: 'Luna',
    title: 'Celestial Stargazer',
    loopKind: 'stargazer',
    breedId: 'pekingese',
    coatId: 'cream_gold',
    accessory: 'flower_clip',
    spotX: 14.5,
    spotZ: 7.5,
    greeting: "Look up at the cozy wool sky! Talk to me for a celestial DIY recipe & wish upon tonight's shooting stars!",
    icon: '🌠',
    inWeeklyPool: true
  },
  {
    id: 'visitor_barnacle_sailor',
    name: 'Capt. Barnacle',
    title: 'Washed-Up Sailor Pup',
    loopKind: 'washed_up_sailor',
    breedId: 'english_bulldog',
    coatId: 'brindle_white',
    accessory: 'sailor_cap',
    spotX: 10.5,
    spotZ: 27.5,
    greeting: "Blimey, me communicator parts washed into the beach sand! Help dig up 3 buried brass gears for a rare reward!",
    icon: '⚓',
    inWeeklyPool: true
  },
  {
    id: 'visitor_truffle_biscuits',
    name: 'Truffle',
    title: 'Sunday Biscuit Farmer',
    loopKind: 'sunday_biscuits',
    breedId: 'shih_tzu',
    coatId: 'gold_white',
    accessory: 'scarf',
    spotX: 13.0,
    spotZ: 15.5,
    greeting: "Fresh Crisp Biscuit Bunches, Sunday morning only! Buy low today and sell to Barnaby Mon–Sat before next Sunday!",
    icon: '🥐',
    inWeeklyPool: false
  },
  {
    id: 'visitor_kk_snort',
    name: 'K.K. Snort',
    title: 'Acoustic Lounge Troubadour',
    loopKind: 'saturday_concert',
    breedId: 'boston_terrier',
    coatId: 'classic_tuxedo',
    accessory: 'round_glasses',
    spotX: 13.5,
    spotZ: 16.0,
    greeting: "Hey there, groovy pup. Ready for tonight's live plaza bossa session? Every show comes with a fresh Felt Vinyl record!",
    icon: '🎸',
    inWeeklyPool: false
  }
] as const;

export const VISITORS_BY_ID: Record<string, VisitorDef> = Object.fromEntries(VISITORS.map((v) => [v.id, v]));
export const WEEKLY_VISITOR_POOL: readonly VisitorDef[] = VISITORS.filter((v) => v.inWeeklyPool);
