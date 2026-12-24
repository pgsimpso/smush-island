import { encodeDreamSnapshot, type DreamSnapshot } from '../game/dreams';

export interface PresetDreamEntry {
  id: string;
  dreamCode: string;
  title: string;
  subtitle: string;
  badge: string;
  snapshot: DreamSnapshot;
  shareString: string;
}

const mkNorthPoleDream = (
  id: string,
  badge: string,
  subtitle: string,
  snapshot: DreamSnapshot
): PresetDreamEntry => ({
  id,
  dreamCode: snapshot.dreamCode,
  title: snapshot.islandTitle,
  subtitle,
  badge,
  snapshot,
  shareString: encodeDreamSnapshot(snapshot)
});

export const NORTH_POLE_DREAMS: readonly PresetDreamEntry[] = [
  mkNorthPoleDream(
    'north_pole_workshop',
    '❄️ North Pole #1',
    'Hand-poked wool pines, warm plaza lanterns, and an Un-Poisoned Holiday Cookie café. Praise the flying pig-dog!',
    {
      version: 1,
      dreamCode: 'DA-2026-YULE',
      hostName: 'Tinker-Pup',
      hostBreedId: 'pug',
      hostCoatId: 'fawn',
      islandTitle: 'North Pole Felt Workshop',
      starRating: 5,
      houseUpgraded: true,
      overrides: {
        '11,14': { pathOverlay: 'stone' },
        '12,14': { pathOverlay: 'stone' },
        '13,14': { pathOverlay: 'stone' },
        '14,14': { pathOverlay: 'stone' },
        '15,14': { pathOverlay: 'stone' },
        '13,15': { pathOverlay: 'wood' },
        '13,16': { pathOverlay: 'wood' }
      },
      placedFurniture: [
        { uid: 'np1_campfire', furnitureId: 'campfire_pit', scene: 'island', x: 13, z: 16, rotation: 0 },
        { uid: 'np1_lamp1', furnitureId: 'fire_hydrant_lamp', scene: 'island', x: 11, z: 15, rotation: 0 },
        { uid: 'np1_lamp2', furnitureId: 'fire_hydrant_lamp', scene: 'island', x: 15, z: 15, rotation: 0 },
        { uid: 'np1_cookie', furnitureId: 'unpoisoned_holiday_cookie', scene: 'island', x: 12, z: 17, rotation: 0 },
        { uid: 'np1_stereo', furnitureId: 'cozy_stereo_radio', scene: 'island', x: 14, z: 17, rotation: 0 },
        { uid: 'np1_plush', furnitureId: 'pug_plushie', scene: 'island', x: 11, z: 18, rotation: 0 }
      ],
      flowers: [
        { uid: 'np1_f1', speciesId: 'rose', x: 10, z: 15, genotype: '2220', watered: true, growthStage: 2 },
        { uid: 'np1_f2', speciesId: 'rose', x: 10, z: 16, genotype: '2200', watered: true, growthStage: 2 },
        { uid: 'np1_f3', speciesId: 'mum', x: 16, z: 15, genotype: '220', watered: true, growthStage: 2 }
      ],
      patterns: []
    }
  ),
  mkNorthPoleDream(
    'starlight_cocoa_plaza',
    '🎄 North Pole #2',
    'Cozy cocoa tables, glowing lanterns, and Backup Boomerangs stowed safely by the pier. Quick dog walk — BRB!',
    {
      version: 1,
      dreamCode: 'DA-1225-NOEL',
      hostName: 'Snow-Squire',
      hostBreedId: 'french_bulldog',
      hostCoatId: 'cream',
      islandTitle: 'Starlight Cocoa Plaza',
      starRating: 4,
      houseUpgraded: true,
      overrides: {
        '12,15': { pathOverlay: 'brick' },
        '13,15': { pathOverlay: 'brick' },
        '14,15': { pathOverlay: 'brick' },
        '12,16': { pathOverlay: 'brick' },
        '14,16': { pathOverlay: 'brick' }
      },
      placedFurniture: [
        { uid: 'np2_fountain', furnitureId: 'garden_fountain', scene: 'island', x: 12, z: 15, rotation: 0 },
        { uid: 'np2_bench', furnitureId: 'bone_bench', scene: 'island', x: 11, z: 17, rotation: 0 },
        { uid: 'np2_crisp', furnitureId: 'golden_coffee_crisp', scene: 'island', x: 15, z: 16, rotation: 0 },
        { uid: 'np2_blanket', furnitureId: 'contraband_tim_tams', scene: 'island', x: 13, z: 19, rotation: 0 },
        { uid: 'np2_campfire', furnitureId: 'campfire_pit', scene: 'island', x: 11, z: 19, rotation: 0 }
      ],
      flowers: [
        { uid: 'np2_f1', speciesId: 'tulip', x: 10, z: 17, genotype: '202', watered: true, growthStage: 2 },
        { uid: 'np2_f2', speciesId: 'cosmos', x: 10, z: 18, genotype: '220', watered: true, growthStage: 2 },
        { uid: 'np2_f3', speciesId: 'rose', x: 15, z: 18, genotype: '2220', watered: true, growthStage: 2 }
      ],
      patterns: []
    }
  )
] as const;

export function formatDreamDiscordShare(dreamCode: string, shareString: string, title = 'Smush Island Nap Dream'): string {
  return [
    `☁️ **${title}** — Dream Address: \`${dreamCode}\``,
    `> *"The graphics are unreal!"* • Praise the flying pig-dog!`,
    `\`\`\`\n${shareString}\n\`\`\``
  ].join('\n');
}

export function formatFlightDiscordShare(islandName: string, code: string): string {
  return `✈️ **Smush Air Boarding Pass** — **${islandName}** • Flight Code: \`${code}\` • *"Praise the flying pig-dog!"*`;
}

export function formatStitchDiscordShare(patternName: string, shareCode: string): string {
  return `🧵 **Stitch Studio Pattern** — **${patternName}** (hand-crafted by poking wool!)\n\`\`\`\n${shareCode}\n\`\`\``;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  } catch {
    /* ignore */
  }
  return false;
}
