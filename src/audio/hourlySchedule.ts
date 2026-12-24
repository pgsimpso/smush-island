import type { HourlyArrangement, SceneAudioContext, StemMix, WeatherType } from './types';

/**
 * Complete 24-hour Animal Crossing: New Horizons-inspired acoustic bossa nova & lounge jazz
 * schedule! Every hour (0..23) glides smoothly around the Circle of Fifths, shifting tempo,
 * instrumentation, groove, harmonic flavor, and leitmotif character from sleepy starlit celesta
 * nocturnes -> sunlit morning bossa -> bouncy midday marimba -> golden hour jazz lounge!
 */
export const HOURLY_ARRANGEMENTS: readonly HourlyArrangement[] = [
  // 00:00 — Midnight Starlight Rhodes
  {
    hour: 0, label: '12:00 AM • Midnight Velvet', vibe: 'Cozy late-night Rhodes lounge',
    bpm: 74, swing: 0.16, keyRoot: 'Eb', progressionId: 'moonlit_nocturne',
    leadVoice: 'rhodes', grooveStyle: 'waltz_lullaby', motifVariation: 'theme_d_lullaby',
    stemMix: { nylon: 0.34, rhodes: 0.74, bass: 0.50, lead: 0.62, marimba: 0.14, celesta: 0.46, percussion: 0.16 },
    filterCutoffHz: 3200, reverbWet: 0.46, delayWet: 0.18, melodyDensity: 0.65
  },
  // 01:00 — 1 AM Quiet Pier Reflection
  {
    hour: 1, label: '1:00 AM • Moonlit Pier', vibe: 'Dreamy Rhodes & nylon hush',
    bpm: 70, swing: 0.12, keyRoot: 'Bb', progressionId: 'moonlit_nocturne',
    leadVoice: 'nylon', grooveStyle: 'ambient_pulse', motifVariation: 'theme_d_lullaby',
    stemMix: { nylon: 0.56, rhodes: 0.66, bass: 0.42, lead: 0.56, marimba: 0.10, celesta: 0.50, percussion: 0.08 },
    filterCutoffHz: 2900, reverbWet: 0.50, delayWet: 0.20, melodyDensity: 0.58
  },
  // 02:00 — 2 AM Celesta Lullaby
  {
    hour: 2, label: '2:00 AM • Starlight Celesta', vibe: 'Music-box hush under the stars',
    bpm: 66, swing: 0.08, keyRoot: 'F', progressionId: 'rainy_cafe',
    leadVoice: 'celesta', grooveStyle: 'ambient_pulse', motifVariation: 'theme_d_lullaby',
    stemMix: { nylon: 0.30, rhodes: 0.64, bass: 0.36, lead: 0.62, marimba: 0.08, celesta: 0.66, percussion: 0.04 },
    filterCutoffHz: 2700, reverbWet: 0.54, delayWet: 0.22, melodyDensity: 0.52
  },
  // 03:00 — 3 AM Sleepy Pug Snore
  {
    hour: 3, label: '3:00 AM • Sleepy Wool Nocturne', vibe: 'Ultra-gentle midnight lullaby',
    bpm: 64, swing: 0.08, keyRoot: 'Ab', progressionId: 'moonlit_nocturne',
    leadVoice: 'rhodes', grooveStyle: 'ambient_pulse', motifVariation: 'theme_d_lullaby',
    stemMix: { nylon: 0.26, rhodes: 0.68, bass: 0.34, lead: 0.54, marimba: 0.12, celesta: 0.58, percussion: 0.04 },
    filterCutoffHz: 2600, reverbWet: 0.56, delayWet: 0.22, melodyDensity: 0.48
  },
  // 04:00 — 4 AM Pre-Dawn Dew
  {
    hour: 4, label: '4:00 AM • Before Dawn', vibe: 'Soft flute mist & warm chords',
    bpm: 72, swing: 0.10, keyRoot: 'Db', progressionId: 'morning_dew',
    leadVoice: 'flute', grooveStyle: 'waltz_lullaby', motifVariation: 'theme_c_lyrical',
    stemMix: { nylon: 0.42, rhodes: 0.64, bass: 0.40, lead: 0.58, marimba: 0.18, celesta: 0.44, percussion: 0.12 },
    filterCutoffHz: 3300, reverbWet: 0.48, delayWet: 0.18, melodyDensity: 0.60
  },
  // 05:00 — 5 AM Iconic ACNH Pink Dawn!
  {
    hour: 5, label: '5:00 AM • Pastel Sunrise', vibe: 'Iconic gentle sunrise acoustic',
    bpm: 84, swing: 0.12, keyRoot: 'F', progressionId: 'morning_dew',
    leadVoice: 'flute', grooveStyle: 'bossa_light', motifVariation: 'theme_c_lyrical',
    stemMix: { nylon: 0.68, rhodes: 0.58, bass: 0.52, lead: 0.68, marimba: 0.24, celesta: 0.36, percussion: 0.24 },
    filterCutoffHz: 4600, reverbWet: 0.38, delayWet: 0.14, melodyDensity: 0.72
  },
  // 06:00 — 6 AM Morning Coffee Bossa
  {
    hour: 6, label: '6:00 AM • Morning Dew Bossa', vibe: 'Fresh fingerpicked sunrise bossa',
    bpm: 94, swing: 0.12, keyRoot: 'C', progressionId: 'morning_dew',
    leadVoice: 'nylon', grooveStyle: 'bossa_light', motifVariation: 'theme_a_bossa',
    stemMix: { nylon: 0.78, rhodes: 0.48, bass: 0.60, lead: 0.70, marimba: 0.32, celesta: 0.24, percussion: 0.38 },
    filterCutoffHz: 5600, reverbWet: 0.32, delayWet: 0.12, melodyDensity: 0.78
  },
  // 07:00 — 7 AM Dewy Meadow Walk
  {
    hour: 7, label: '7:00 AM • Biscuit Breakfast', vibe: 'Warm nylon & playful marimba',
    bpm: 102, swing: 0.14, keyRoot: 'G', progressionId: 'sunlit_bossa',
    leadVoice: 'marimba', grooveStyle: 'bossa', motifVariation: 'theme_a_bossa',
    stemMix: { nylon: 0.80, rhodes: 0.44, bass: 0.66, lead: 0.74, marimba: 0.44, celesta: 0.18, percussion: 0.48 },
    filterCutoffHz: 6400, reverbWet: 0.28, delayWet: 0.10, melodyDensity: 0.84
  },
  // 08:00 — 8 AM Sunlit Island Bossa
  {
    hour: 8, label: '8:00 AM • Sunlit Bossa Breeze', vibe: 'Crisp coastal acoustic bossa nova',
    bpm: 108, swing: 0.15, keyRoot: 'D', progressionId: 'sunlit_bossa',
    leadVoice: 'whistle', grooveStyle: 'bossa', motifVariation: 'theme_a_bossa',
    stemMix: { nylon: 0.84, rhodes: 0.46, bass: 0.70, lead: 0.76, marimba: 0.42, celesta: 0.14, percussion: 0.56 },
    filterCutoffHz: 7000, reverbWet: 0.26, delayWet: 0.10, melodyDensity: 0.88
  },
  // 09:00 — 9 AM Cheerful Plaza Stroll
  {
    hour: 9, label: '9:00 AM • Plaza Morning Walk', vibe: 'Upbeat breezy island whistle',
    bpm: 112, swing: 0.14, keyRoot: 'F', progressionId: 'breezy_walk',
    leadVoice: 'whistle', grooveStyle: 'bossa', motifVariation: 'theme_b_bouncy',
    stemMix: { nylon: 0.84, rhodes: 0.44, bass: 0.72, lead: 0.78, marimba: 0.48, celesta: 0.12, percussion: 0.60 },
    filterCutoffHz: 7400, reverbWet: 0.25, delayWet: 0.09, melodyDensity: 0.92
  },
  // 10:00 — 10 AM Market & Gardening Groove
  {
    hour: 10, label: '10:00 AM • Meadow Marimba', vibe: 'Sunny marimba & nylon guitar',
    bpm: 116, swing: 0.15, keyRoot: 'C', progressionId: 'breezy_walk',
    leadVoice: 'marimba', grooveStyle: 'bossa', motifVariation: 'theme_b_bouncy',
    stemMix: { nylon: 0.82, rhodes: 0.42, bass: 0.74, lead: 0.80, marimba: 0.54, celesta: 0.12, percussion: 0.62 },
    filterCutoffHz: 7600, reverbWet: 0.24, delayWet: 0.09, melodyDensity: 0.94
  },
  // 11:00 — 11 AM Coastal Breeze Bossa
  {
    hour: 11, label: '11:00 AM • Seafoam Clave', vibe: 'Bright coastal bossa nova',
    bpm: 114, swing: 0.16, keyRoot: 'G', progressionId: 'sunlit_bossa',
    leadVoice: 'flute', grooveStyle: 'bossa', motifVariation: 'theme_a_bossa',
    stemMix: { nylon: 0.84, rhodes: 0.48, bass: 0.72, lead: 0.78, marimba: 0.46, celesta: 0.14, percussion: 0.58 },
    filterCutoffHz: 7500, reverbWet: 0.25, delayWet: 0.10, melodyDensity: 0.90
  },
  // 12:00 — 12 PM High Noon Island Fiesta
  {
    hour: 12, label: '12:00 PM • High Noon Bossa', vibe: 'Joyful sunlit island theme',
    bpm: 118, swing: 0.16, keyRoot: 'F', progressionId: 'breezy_walk',
    leadVoice: 'whistle', grooveStyle: 'bossa', motifVariation: 'theme_b_bouncy',
    stemMix: { nylon: 0.86, rhodes: 0.46, bass: 0.74, lead: 0.80, marimba: 0.52, celesta: 0.10, percussion: 0.64 },
    filterCutoffHz: 7800, reverbWet: 0.24, delayWet: 0.09, melodyDensity: 0.95
  },
  // 13:00 — 1 PM Post-Lunch Hammock Bossa
  {
    hour: 13, label: '1:00 PM • Hammock Breeze', vibe: 'Easygoing acoustic nylon groove',
    bpm: 108, swing: 0.18, keyRoot: 'Bb', progressionId: 'sunlit_bossa',
    leadVoice: 'nylon', grooveStyle: 'bossa', motifVariation: 'theme_a_bossa',
    stemMix: { nylon: 0.86, rhodes: 0.52, bass: 0.70, lead: 0.76, marimba: 0.36, celesta: 0.12, percussion: 0.54 },
    filterCutoffHz: 6800, reverbWet: 0.27, delayWet: 0.11, melodyDensity: 0.86
  },
  // 14:00 — 2 PM Breezy Shoreline Stroll
  {
    hour: 14, label: '2:00 PM • Shoreline Samba-Lite', vibe: 'Breezy afternoon bossa lounge',
    bpm: 110, swing: 0.17, keyRoot: 'Eb', progressionId: 'breezy_walk',
    leadVoice: 'marimba', grooveStyle: 'bossa', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.82, rhodes: 0.54, bass: 0.70, lead: 0.76, marimba: 0.48, celesta: 0.12, percussion: 0.56 },
    filterCutoffHz: 6700, reverbWet: 0.27, delayWet: 0.11, melodyDensity: 0.86
  },
  // 15:00 — 3 PM Tea & Biscuit Lounge
  {
    hour: 15, label: '3:00 PM • Teatime Lounge', vibe: 'Warm Rhodes & nylon cafe jazz',
    bpm: 104, swing: 0.20, keyRoot: 'C', progressionId: 'golden_lounge',
    leadVoice: 'rhodes', grooveStyle: 'lounge_brush', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.74, rhodes: 0.66, bass: 0.68, lead: 0.74, marimba: 0.34, celesta: 0.14, percussion: 0.50 },
    filterCutoffHz: 6200, reverbWet: 0.29, delayWet: 0.12, melodyDensity: 0.84
  },
  // 16:00 — 4 PM Late Afternoon Drift
  {
    hour: 16, label: '4:00 PM • Amber Afternoon', vibe: 'Mellow acoustic bossa-jazz',
    bpm: 100, swing: 0.20, keyRoot: 'F', progressionId: 'golden_lounge',
    leadVoice: 'flute', grooveStyle: 'bossa_light', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.76, rhodes: 0.64, bass: 0.66, lead: 0.74, marimba: 0.30, celesta: 0.18, percussion: 0.46 },
    filterCutoffHz: 5800, reverbWet: 0.31, delayWet: 0.13, melodyDensity: 0.82
  },
  // 17:00 — 5 PM Iconic Golden Hour Funk-Lounge!
  {
    hour: 17, label: '5:00 PM • Golden Hour Lounge', vibe: 'Iconic warm sunset jazz pocket',
    bpm: 98, swing: 0.22, keyRoot: 'Bb', progressionId: 'golden_lounge',
    leadVoice: 'rhodes', grooveStyle: 'lounge_brush', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.70, rhodes: 0.76, bass: 0.72, lead: 0.78, marimba: 0.28, celesta: 0.20, percussion: 0.50 },
    filterCutoffHz: 5400, reverbWet: 0.33, delayWet: 0.14, melodyDensity: 0.85
  },
  // 18:00 — 6 PM Peach Sunset Serenade
  {
    hour: 18, label: '6:00 PM • Sunset Serenade', vibe: 'Nostalgic peach-sky acoustic bossa',
    bpm: 92, swing: 0.19, keyRoot: 'Eb', progressionId: 'breezy_walk',
    leadVoice: 'nylon', grooveStyle: 'bossa_light', motifVariation: 'theme_c_lyrical',
    stemMix: { nylon: 0.82, rhodes: 0.66, bass: 0.64, lead: 0.76, marimba: 0.24, celesta: 0.24, percussion: 0.42 },
    filterCutoffHz: 5000, reverbWet: 0.35, delayWet: 0.14, melodyDensity: 0.80
  },
  // 19:00 — 7 PM Twilight Lantern Jazz
  {
    hour: 19, label: '7:00 PM • Lantern Twilight', vibe: 'Intimate dusk flute & Rhodes',
    bpm: 88, swing: 0.20, keyRoot: 'Ab', progressionId: 'golden_lounge',
    leadVoice: 'flute', grooveStyle: 'lounge_brush', motifVariation: 'theme_c_lyrical',
    stemMix: { nylon: 0.64, rhodes: 0.74, bass: 0.60, lead: 0.72, marimba: 0.22, celesta: 0.30, percussion: 0.38 },
    filterCutoffHz: 4500, reverbWet: 0.38, delayWet: 0.15, melodyDensity: 0.78
  },
  // 20:00 — 8 PM Campfire Evening Jazz
  {
    hour: 20, label: '8:00 PM • Campfire Lounge', vibe: 'Cozy evening bossa ballad',
    bpm: 84, swing: 0.20, keyRoot: 'C', progressionId: 'rainy_cafe',
    leadVoice: 'nylon', grooveStyle: 'lounge_brush', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.74, rhodes: 0.72, bass: 0.58, lead: 0.70, marimba: 0.20, celesta: 0.32, percussion: 0.34 },
    filterCutoffHz: 4200, reverbWet: 0.40, delayWet: 0.16, melodyDensity: 0.76
  },
  // 21:00 — 9 PM Cozy Nightcap Lounge
  {
    hour: 21, label: '9:00 PM • Biscuit Nightcap', vibe: 'Silky Rhodes & brushed drums',
    bpm: 82, swing: 0.22, keyRoot: 'F', progressionId: 'golden_lounge',
    leadVoice: 'rhodes', grooveStyle: 'lounge_brush', motifVariation: 'theme_e_lounge',
    stemMix: { nylon: 0.56, rhodes: 0.78, bass: 0.56, lead: 0.68, marimba: 0.18, celesta: 0.38, percussion: 0.30 },
    filterCutoffHz: 3900, reverbWet: 0.42, delayWet: 0.16, melodyDensity: 0.74
  },
  // 22:00 — 10 PM Firefly Nocturne
  {
    hour: 22, label: '10:00 PM • Firefly Ballad', vibe: 'Warm nocturnal acoustic lounge',
    bpm: 78, swing: 0.18, keyRoot: 'Bb', progressionId: 'moonlit_nocturne',
    leadVoice: 'flute', grooveStyle: 'waltz_lullaby', motifVariation: 'theme_c_lyrical',
    stemMix: { nylon: 0.50, rhodes: 0.74, bass: 0.52, lead: 0.66, marimba: 0.16, celesta: 0.44, percussion: 0.22 },
    filterCutoffHz: 3600, reverbWet: 0.44, delayWet: 0.17, melodyDensity: 0.70
  },
  // 23:00 — 11 PM Almost Midnight
  {
    hour: 23, label: '11:00 PM • Starlit Lullaby', vibe: 'Gentle Rhodes & celesta shimmer',
    bpm: 75, swing: 0.16, keyRoot: 'Eb', progressionId: 'moonlit_nocturne',
    leadVoice: 'celesta', grooveStyle: 'waltz_lullaby', motifVariation: 'theme_d_lullaby',
    stemMix: { nylon: 0.40, rhodes: 0.72, bass: 0.48, lead: 0.64, marimba: 0.14, celesta: 0.54, percussion: 0.16 },
    filterCutoffHz: 3400, reverbWet: 0.46, delayWet: 0.18, melodyDensity: 0.66
  }
];

export function getArrangementForHour(hourFloat: number): HourlyArrangement {
  const h = ((Math.floor(hourFloat) % 24) + 24) % 24;
  return HOURLY_ARRANGEMENTS[h];
}

export interface EffectiveMixParameters {
  bpm: number;
  filterCutoffHz: number;
  reverbWet: number;
  delayWet: number;
  stemMix: StemMix;
  raindropMarimbaChance: number;
  snowCelestaSparkleChance: number;
  sleighShimmerLevel: number;
  indoorMuffle: number; // 0 = outdoors, 1 = indoors
}

/**
 * Computes smoothly modulated instrumentation, warmth filter, reverb, tempo, and weather counter-voices
 * for any combination of 24-hour arrangement, live weather (`clear` / `rain` / `snow`), and indoor/outdoor scene!
 */
export function computeEffectiveMix(
  arr: HourlyArrangement,
  weather: WeatherType,
  scene: SceneAudioContext
): EffectiveMixParameters {
  const isIndoor = scene !== 'island';
  let bpm = arr.bpm;
  let filterCutoffHz = arr.filterCutoffHz;
  let reverbWet = arr.reverbWet;
  let delayWet = arr.delayWet;
  const stemMix: StemMix = { ...arr.stemMix };

  let raindropMarimbaChance = 0;
  let snowCelestaSparkleChance = 0;
  let sleighShimmerLevel = 0;

  if (weather === 'rain') {
    // Classic ACNH rainy-hour transformation: warmer mellow filter, lush Rhodes, wooden raindrop marimba, softer drums!
    bpm = Math.max(60, arr.bpm * 0.96);
    filterCutoffHz *= 0.64;
    reverbWet = Math.min(0.64, reverbWet + 0.14);
    delayWet = Math.min(0.28, delayWet + 0.06);
    stemMix.rhodes = Math.min(1, stemMix.rhodes + 0.18);
    stemMix.marimba = Math.min(1, Math.max(0.56, stemMix.marimba + 0.34));
    stemMix.nylon *= 0.84;
    stemMix.percussion *= 0.68;
    raindropMarimbaChance = 0.48;
  } else if (weather === 'snow') {
    // Classic ACNH snowy-hour magic: glistening celesta music-box shimmer, delicate sleigh chimes, cozy reverb!
    bpm = Math.max(60, arr.bpm * 0.93);
    filterCutoffHz *= 0.78;
    reverbWet = Math.min(0.68, reverbWet + 0.18);
    delayWet = Math.min(0.30, delayWet + 0.08);
    stemMix.celesta = Math.min(1, Math.max(0.68, stemMix.celesta + 0.42));
    stemMix.rhodes = Math.min(1, stemMix.rhodes + 0.10);
    stemMix.percussion *= 0.62;
    snowCelestaSparkleChance = 0.52;
    sleighShimmerLevel = 0.36;
  }

  // Indoor room acoustic flavoring (warm cozy shelter while preserving full motif & chords!)
  if (scene === 'tent' || scene === 'house') {
    filterCutoffHz *= 0.68;
    reverbWet = Math.min(0.45, reverbWet * 0.82);
    stemMix.percussion *= 0.72;
  } else if (scene === 'shop') {
    // Cheerful Smush Mart boutique bounce!
    filterCutoffHz *= 0.82;
    stemMix.marimba = Math.min(1, stemMix.marimba + 0.20);
    reverbWet *= 0.75;
  } else if (scene === 'museum') {
    // Serene resonant Smush Museum gallery!
    filterCutoffHz *= 0.72;
    reverbWet = Math.min(0.72, reverbWet + 0.18);
    stemMix.celesta = Math.min(1, stemMix.celesta + 0.22);
    stemMix.percussion *= 0.35;
  }

  return {
    bpm: Math.round(bpm),
    filterCutoffHz: Math.max(1200, Math.min(8200, Math.round(filterCutoffHz))),
    reverbWet,
    delayWet,
    stemMix,
    raindropMarimbaChance,
    snowCelestaSparkleChance,
    sleighShimmerLevel,
    indoorMuffle: isIndoor ? 1 : 0
  };
}
