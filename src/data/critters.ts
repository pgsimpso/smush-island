import type { CritterCategory, CritterDef, CritterHabitat, SeasonKind } from './types';

interface CritterExtra {
  skittishness?: number;
  shadowSize?: 'small' | 'medium' | 'large' | 'fin';
  seasons?: readonly SeasonKind[];
}

const mk = (
  id: string, name: string, category: CritterCategory, habitats: CritterHabitat[],
  start: number, end: number, airborne: boolean, sellPrice: number,
  flavorText: string, curatorFact: string, primary: string, secondary: string, accent: string,
  extra: CritterExtra = {}
): CritterDef => ({
  id, name, category, habitats, activeHours: { start, end }, airborne, sellPrice,
  flavorText, curatorFact, modelPath: `/assets/models/critters/${id}.glb`,
  colors: { primary, secondary, accent },
  skittishness: extra.skittishness ?? 0,
  shadowSize: extra.shadowSize,
  seasons: extra.seasons
});

export const CRITTERS: readonly CritterDef[] = [
  // 4 Water Critters
  mk('pug_fish', 'Pug-Fish', 'water', ['river', 'pond'], 0, 23, false, 350,
    'A plump fawn fish with tiny folded ear-fins and a curly tail fin.',
    'Blows tiny snorting bubbles whenever it spots a biscuit crumb downstream.', '#e2c191', '#2f2724', '#7bc6c4',
    { shadowSize: 'small' }),
  mk('bulldog_seal', 'Bulldog-Seal', 'water', ['ocean'], 6, 18, false, 550,
    'A stout coastal lounger with heavy jowls and splashy flippers.',
    'Prefers sunbathing on sandy coves during daylight and barks softly at waves.', '#c98856', '#f8f2e8', '#5d8ca8',
    { shadowSize: 'large' }),
  mk('tuxedo_boston_otter', 'Tuxedo Boston-Otter', 'water', ['river', 'pond'], 12, 21, false, 750,
    'A sleek black-and-white river otter with a dapper Boston snout and sky-blue kerchief.',
    'Glides through afternoon currents with playful webbed paws and an undulating blue-tipped tail.', '#25262b', '#faf9f5', '#64a6bd',
    { shadowSize: 'medium' }),
  mk('puffer_pekingese', 'Puffer-Pekingese', 'water', ['ocean'], 17, 6, false, 900,
    'A spherical fluffy-maned reef dweller that puffs dramatically at twilight.',
    'Its golden lion-mane spines shimmer gently under moonlight along the beach.', '#e3a857', '#2c231f', '#f7ddb0',
    { shadowSize: 'fin' }),
  // 4 Land / Air Critters (with rare-critter skittishness rewarding ACNH slow creep-walk!)
  mk('teacup_bumble_pug', 'Teacup Bumble-Pug', 'land_air', ['grass'], 6, 18, true, 400,
    'A fuzzy striped hovering pup-bee no bigger than a saucer.',
    'Buzzes politely from clover to clover with rapid translucent wings.', '#f4c94e', '#2d2624', '#e8f7ff',
    { skittishness: 0.2 }),
  mk('bat_eared_frenchie_moth', 'Bat-Eared Frenchie Moth', 'land_air', ['grass', 'cliff'], 18, 6, true, 650,
    'A velvety moonlit moth sporting unmistakable Frenchie bat-ear crests.',
    'Drawn to glowing hydrant lamps and campfires after dusk.', '#d8c7eb', '#524666', '#f5e6c8',
    { skittishness: 0.85 }),
  mk('bearded_griffon_caterpillar', 'Bearded Griffon Caterpillar', 'land_air', ['grass'], 0, 23, false, 300,
    'A segmented russet crawler blessed with a surprisingly wise chin beard.',
    'Professor Rufus insists it is his distant cousin; nibbles Biscuit Berry leaves.', '#b86238', '#7fa858', '#3d281f',
    { skittishness: 0.0 }),
  mk('roly_poly_bulldog_beetle', 'Roly-Poly Bulldog Beetle', 'land_air', ['cliff', 'grass'], 0, 23, false, 500,
    'A glossy armored beetle with stubby jaws that curls up into a loaf.',
    'Loves rolling down the upper cliff meadow and flexing its shiny shell.', '#6c493b', '#b87a52', '#e8d4b7',
    { skittishness: 0.72 }),
  // 4 Dig-Spot Fossils / Relics
  mk('ancient_smush_skull', 'Ancient Smush-Skull', 'fossil', ['dig_spot'], 0, 23, false, 800,
    'A remarkably round, flat-faced fossilized cranium from the Pugocene Era.',
    'Proves island dogs have had peak snoot-boopability for millennia.', '#e6dcc8', '#b8a88e', '#756654'),
  mk('squeaky_relic', 'Squeaky Relic', 'fossil', ['dig_spot'], 0, 23, false, 650,
    'An ancient terracotta dog toy that still emits a faint ceremonial squeak.',
    'Island ancestors used it to summon neighbors for afternoon naps.', '#c77a58', '#e8c48e', '#5f8f82'),
  mk('golden_dog_bone', 'Golden Dog Bone', 'fossil', ['dig_spot'], 0, 23, false, 1100,
    'A gleaming ceremonial bone buried by a legendary pirate Pekingese.',
    'Smells faintly of antique peanut butter despite being solid gilded sandstone.', '#e8b948', '#b88424', '#fff2b2'),
  mk('prehistoric_pug_pawprint', 'Prehistoric Pug Pawprint', 'fossil', ['dig_spot'], 0, 23, false, 750,
    'A crisp four-toed paw impression preserved forever in coastal limestone.',
    'Measured at precisely one cozy step—evidence of a leisurely beach walk.', '#b5afa2', '#827c70', '#dfd9cc')
] as const;

export const CRITTERS_BY_ID: Record<string, CritterDef> = Object.fromEntries(CRITTERS.map((c) => [c.id, c]));

export function isCritterActiveAtHour(critter: CritterDef, hour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const { start, end } = critter.activeHours;
  return (start === 0 && end === 23) || (start <= end ? h >= start && h <= end : h >= start || h <= end);
}

export const getActiveCrittersByCategory = (category: CritterCategory, hour: number) =>
  CRITTERS.filter((c) => c.category === category && isCritterActiveAtHour(c, hour));
