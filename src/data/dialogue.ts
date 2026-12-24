import type { TimePeriod } from './types';

export interface DialogueContext {
  period: TimePeriod; houseUpgraded: boolean; museumCount: number; museumTotal: number; playerBreedName: string;
}

const PIDX: Record<TimePeriod, number> = { morning: 0, afternoon: 1, evening: 2, night: 3 };
const LINES: Record<string, [string, string, string, string]> = {
  shopkeeper_barnaby: [
    'Fresh morning stock just arrived!',
    'New decor in Smush Mart today!',
    'Golden hour deals await!',
    'Open late for night owls!'
  ],
  curator_rufus: [
    'Bring fresh discoveries anytime!',
    'Spotted any river otters today?',
    'Frenchie Moths come out at dusk!',
    'Puffer-Pekingese love moonlit shores!'
  ],
  villager_winston: [
    '*yawn* Got any Biscuit Berries?',
    'Prime grass for a nap.',
    'Pre-dinner nap complete.',
    '*snort* Just resting my eyes.'
  ],
  villager_fifi: [
    'Bonjour! 10/10 morning vibes!',
    'Did you see a Bumble-Pug?!',
    'Sunset is my best angle!',
    'Ooh la la, starry skies!'
  ],
  villager_mochi: [
    'Peaceful morning breeze.',
    'Check the pier—fly to friend islands!',
    'Twilight feels like warm tea.',
    'Sweet dreams under the moon.'
  ],
  villager_rocky: [
    'Four cliff laps done—paws pumped!',
    'Catching bugs is pure cardio!',
    'Sunset stretch time!',
    'Shadow boxing under the stars!'
  ]
};

export function pickVillagerDialogue(id: string, ctx: DialogueContext, roll: number): string {
  const row = LINES[id];
  if (!row) return `Lovely ${ctx.period}!`;
  const opts = [row[PIDX[ctx.period]]];
  if (ctx.houseUpgraded && id !== 'curator_rufus') opts.push(`Love your new ${ctx.playerBreedName} house!`);
  if (ctx.museumCount >= ctx.museumTotal && ctx.museumTotal > 0) opts.push(`${ctx.museumTotal}/${ctx.museumTotal} exhibits—legend!`);
  else if (ctx.museumCount >= 6 && id === 'curator_rufus') opts.push(`${ctx.museumCount}/${ctx.museumTotal} exhibits archived!`);
  return opts[Math.abs(roll) % opts.length];
}
