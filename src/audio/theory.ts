import type {
  ChordSlot,
  JazzChordQuality,
  MotifEvent,
  MotifVariation,
  ProgressionId,
  ScheduledMelodyNote
} from './types';

const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const NOTE_NAME_TO_PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11
};

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;

/**
 * Rich, airy 4-note jazz voicings (semitones above chord root) designed for acoustic nylon guitar
 * and warm Rhodes electric piano — prioritizing guide tones (3rd & 7th) + sweet color extensions (9th, 6th, 13th).
 */
const QUALITY_VOICING_OFFSETS: Record<JazzChordQuality, readonly number[]> = {
  maj7: [0, 4, 7, 11],
  maj9: [4, 7, 11, 14],     // Lush rootless maj9 (3-5-7-9) — effortless Jobim/ACNH shimmer!
  maj69: [4, 9, 14, 19],    // Warm 3-6-9-5 bossa voicing!
  m6: [3, 7, 9, 14],        // Bittersweet borrowed iv6 sigh!
  m7: [0, 3, 7, 10],
  m9: [3, 7, 10, 14],       // Smooth rootless minor-9 (b3-5-b7-9)!
  dom7: [0, 4, 7, 10],
  dom9: [4, 7, 10, 14],
  dom13: [4, 9, 10, 14],    // Iconic Bill Evans / ACNH dominant-13 (3-13-b7-9)!
  dom7b9: [4, 7, 10, 13],   // Warm cozy secondary-dominant turnaround tension!
  dom9sus4: [5, 7, 10, 14], // Breezy suspended lounge dominant!
  m7b5: [0, 3, 6, 10],      // Half-diminished twilight sparkle!
  dim7: [0, 3, 6, 9]
};

/** Consonant melodic pitch-class offsets above chord root (including chord tones + sweet non-avoid extensions). */
const QUALITY_CONSONANT_OFFSETS: Record<JazzChordQuality, readonly number[]> = {
  maj7: [0, 2, 4, 7, 9, 11],
  maj9: [0, 2, 4, 7, 9, 11],
  maj69: [0, 2, 4, 7, 9, 11],
  m6: [0, 2, 3, 7, 9],
  m7: [0, 2, 3, 5, 7, 10],
  m9: [0, 2, 3, 5, 7, 10],
  dom7: [0, 2, 4, 7, 9, 10],
  dom9: [0, 2, 4, 7, 9, 10],
  dom13: [0, 2, 4, 7, 9, 10],
  dom7b9: [0, 1, 4, 7, 9, 10],
  dom9sus4: [0, 2, 5, 7, 9, 10],
  m7b5: [0, 2, 3, 5, 6, 10],
  dim7: [0, 3, 6, 9]
};

const QUALITY_SUFFIX: Record<JazzChordQuality, string> = {
  maj7: 'maj7',
  maj9: 'maj9',
  maj69: '6/9',
  m6: 'm6',
  m7: 'm7',
  m9: 'm9',
  dom7: '7',
  dom9: '9',
  dom13: '13',
  dom7b9: '7b9',
  dom9sus4: '9sus4',
  m7b5: 'm7b5',
  dim7: 'dim7'
};

export function pitchClassFromName(name: string): number {
  return NOTE_NAME_TO_PC[name] ?? 0;
}

export function midiToNoteName(midi: number): string {
  const m = Math.round(midi);
  const pc = ((m % 12) + 12) % 12;
  const oct = Math.floor(m / 12) - 1;
  return `${NOTE_NAMES_FLAT[pc]}${oct}`;
}

export function scaleDegreeToMidi(keyRootPc: number, degree: number, baseOctave = 5, accidental = 0): number {
  const octShift = Math.floor(degree / 7);
  const degMod = ((degree % 7) + 7) % 7;
  const semi = MAJOR_SCALE_INTERVALS[degMod];
  return (baseOctave + 1) * 12 + keyRootPc + octShift * 12 + semi + accidental;
}

const PERMS_4: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [0, 3, 1, 2], [0, 3, 2, 1],
  [1, 0, 2, 3], [1, 0, 3, 2], [1, 2, 0, 3], [1, 2, 3, 0], [1, 3, 0, 2], [1, 3, 2, 0],
  [2, 0, 1, 3], [2, 0, 3, 1], [2, 1, 0, 3], [2, 1, 3, 0], [2, 3, 0, 1], [2, 3, 1, 0],
  [3, 0, 1, 2], [3, 0, 2, 1], [3, 1, 0, 2], [3, 1, 2, 0], [3, 2, 0, 1], [3, 2, 1, 0]
];

/**
 * True conservatory-grade Bill-Evans voice-leading: evaluates all 4! voice-assignment permutations
 * in the sweet acoustic mid-register [lowMidi..highMidi] so guide tones (3rds <-> 7ths) glide
 * smoothly by half-steps and whole-steps (typically 1–2.5 semitones average movement!).
 */
export function voiceLeadChord(
  rootPc: number,
  quality: JazzChordQuality,
  prevVoicing: readonly number[] | null,
  lowMidi = 53,
  highMidi = 74
): number[] {
  const offsets = QUALITY_VOICING_OFFSETS[quality];
  const pcs = offsets.map((o) => (rootPc + o) % 12);

  // Build initial close-position voicing centered cleanly around C4 (MIDI 60) when no previous chord exists
  if (!prevVoicing || prevVoicing.length !== 4) {
    const out: number[] = [];
    let floor = 56;
    for (const pc of pcs) {
      let m = floor + ((pc - (floor % 12) + 12) % 12);
      while (m > highMidi) m -= 12;
      while (m < lowMidi || out.includes(m)) m += 12;
      out.push(m);
      floor = m + 1;
    }
    return out.sort((a, b) => a - b);
  }

  // Evaluate all 24 voice-to-pitch-class pairings to find the minimal-motion smooth voice leading!
  const midCenter = (lowMidi + highMidi) * 0.5;
  let bestVoicing: number[] | null = null;
  let bestCost = Infinity;

  for (const perm of PERMS_4) {
    const cand: number[] = [];
    let cost = 0;
    let valid = true;

    for (let i = 0; i < 4; i++) {
      const targetRef = prevVoicing[i];
      const pc = pcs[perm[i]];
      let bestM = -1;
      let bestD = Infinity;
      for (let oct = 3; oct <= 5; oct++) {
        const m = (oct + 1) * 12 + pc;
        if (m < lowMidi || m > highMidi) continue;
        if (cand.includes(m)) continue;
        const d = Math.abs(m - targetRef) + Math.abs(m - midCenter) * 0.12;
        if (d < bestD) {
          bestD = d;
          bestM = m;
        }
      }
      if (bestM < 0) { valid = false; break; }
      cand.push(bestM);
      cost += bestD;
    }

    if (!valid) continue;
    cand.sort((a, b) => a - b);
    // Gently discourage muddy minor-2nd bottom clusters or overly wide >16-semitone spreads
    const spread = cand[3] - cand[0];
    if (spread > 17) cost += (spread - 17) * 1.5;
    if (cand[1] - cand[0] <= 1) cost += 2.0;

    if (cost < bestCost) {
      bestCost = cost;
      bestVoicing = cand;
    }
  }

  return bestVoicing ?? pcs.map((pc, i) => 56 + i * 3 + ((pc - (56 + i * 3) % 12 + 12) % 12)).sort((a, b) => a - b);
}

interface RawProgressionBar {
  /** Semitone offset from key tonic */
  offsetSemi: number;
  quality: JazzChordQuality;
  roman: string;
  /** Duration in 16th notes (16 = 1 full bar, 8 = half-bar turnaround) */
  duration16: number;
}

/**
 * Six hand-crafted 8-bar (128-step) Animal Crossing / Bossa Nova / Lounge Jazz harmonic progressions!
 */
export const JAZZ_PROGRESSIONS: Record<ProgressionId, readonly RawProgressionBar[]> = {
  // Classic sunlit João Gilberto / ACNH beach bossa nova!
  sunlit_bossa: [
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 0, quality: 'maj69', roman: 'I6/9', duration16: 16 },
    { offsetSemi: 2, quality: 'dom13', roman: 'II13', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 16 },
    { offsetSemi: 4, quality: 'm7', roman: 'iii7', duration16: 8 },
    { offsetSemi: 9, quality: 'dom7b9', roman: 'VI7b9', duration16: 8 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 16 }
  ],
  // Quintessential ACNH plaza stroll: IVmaj9 -> borrowed iv6 sigh -> iii7 -> VI7 -> ii9 -> V13 -> Imaj9!
  breezy_walk: [
    { offsetSemi: 5, quality: 'maj9', roman: 'IVmaj9', duration16: 16 },
    { offsetSemi: 5, quality: 'm6', roman: 'iv6', duration16: 16 },
    { offsetSemi: 4, quality: 'm7', roman: 'iii7', duration16: 16 },
    { offsetSemi: 9, quality: 'dom7b9', roman: 'VI7b9', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 16 },
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 0, quality: 'maj69', roman: 'I6/9', duration16: 8 },
    { offsetSemi: 0, quality: 'dom9', roman: 'V9/IV', duration16: 8 }
  ],
  // Warm 5 PM Golden Hour lounge jazz (classic rhythm-changes / autumn-leaves warmth)
  golden_lounge: [
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 9, quality: 'm9', roman: 'vi9', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 16 },
    { offsetSemi: 4, quality: 'm9', roman: 'iii9', duration16: 16 },
    { offsetSemi: 9, quality: 'dom7b9', roman: 'VI7b9', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom9sus4', roman: 'V9sus4', duration16: 8 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 8 }
  ],
  // Starlit late-night Rhodes & Celesta nocturne
  moonlit_nocturne: [
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 6, quality: 'm7b5', roman: '#ivm7b5', duration16: 16 },
    { offsetSemi: 5, quality: 'maj9', roman: 'IVmaj9', duration16: 16 },
    { offsetSemi: 4, quality: 'm7', roman: 'iii7', duration16: 16 },
    { offsetSemi: 9, quality: 'm9', roman: 'vi9', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom9sus4', roman: 'V9sus4', duration16: 16 },
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 }
  ],
  // Fresh sunrise acoustic Lydian breeze
  morning_dew: [
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 2, quality: 'dom9', roman: 'II9', duration16: 16 },
    { offsetSemi: 5, quality: 'maj9', roman: 'IVmaj9', duration16: 16 },
    { offsetSemi: 0, quality: 'maj69', roman: 'I6/9', duration16: 16 },
    { offsetSemi: 9, quality: 'm9', roman: 'vi9', duration16: 16 },
    { offsetSemi: 5, quality: 'maj7', roman: 'IVmaj7', duration16: 16 },
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 8 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 8 },
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 }
  ],
  // Tender rainy-day jazz cafe (classic ii-V-I-IV-vii-III-vi turnaround!)
  rainy_cafe: [
    { offsetSemi: 2, quality: 'm9', roman: 'ii9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom13', roman: 'V13', duration16: 16 },
    { offsetSemi: 0, quality: 'maj9', roman: 'Imaj9', duration16: 16 },
    { offsetSemi: 5, quality: 'maj9', roman: 'IVmaj9', duration16: 16 },
    { offsetSemi: 11, quality: 'm7b5', roman: 'viim7b5', duration16: 16 },
    { offsetSemi: 4, quality: 'dom7b9', roman: 'III7b9', duration16: 16 },
    { offsetSemi: 9, quality: 'm9', roman: 'vi9', duration16: 16 },
    { offsetSemi: 7, quality: 'dom9sus4', roman: 'V9sus4', duration16: 8 },
    { offsetSemi: 7, quality: 'dom7b9', roman: 'V7b9', duration16: 8 }
  ]
};

/**
 * Generates an 8-bar (128 sixteenth-note) smoothly voice-led jazz progression in any key!
 */
export function buildProgression(progressionId: ProgressionId, keyRoot: string): ChordSlot[] {
  const tonicPc = pitchClassFromName(keyRoot);
  const raw = JAZZ_PROGRESSIONS[progressionId];
  const slots: ChordSlot[] = [];
  let cursor = 0;
  let prevVoicing: number[] | null = null;

  for (const bar of raw) {
    const rootPc = (tonicPc + bar.offsetSemi) % 12;
    const voicingMidi = voiceLeadChord(rootPc, bar.quality, prevVoicing);
    prevVoicing = voicingMidi;

    // Place upright bass comfortably in D2..E3 (MIDI 38..52)
    let bassRootMidi = 36 + rootPc; // C2..B2
    if (bassRootMidi < 38) bassRootMidi += 12;
    const bassFifthMidi = bassRootMidi + 7 <= 53 ? bassRootMidi + 7 : bassRootMidi - 5;

    const consonantPcs = QUALITY_CONSONANT_OFFSETS[bar.quality].map((o) => (rootPc + o) % 12);
    slots.push({
      symbol: `${NOTE_NAMES_FLAT[rootPc]}${QUALITY_SUFFIX[bar.quality]}`,
      roman: bar.roman,
      rootPc,
      quality: bar.quality,
      startStep16: cursor,
      durationStep16: bar.duration16,
      voicingMidi,
      voicingNotes: voicingMidi.map(midiToNoteName),
      bassRootMidi,
      bassFifthMidi,
      consonantPcs
    });
    cursor += bar.duration16;
  }

  return slots;
}

export function getChordAtStep(progression: readonly ChordSlot[], step16: number): ChordSlot {
  const s = ((step16 % 128) + 128) % 128;
  for (let i = 0; i < progression.length; i++) {
    const c = progression[i];
    if (s >= c.startStep16 && s < c.startStep16 + c.durationStep16) return c;
  }
  return progression[0];
}

/**
 * Cohesive "Smush Island" Signature Leitmotif across 5 expressive stylistic variations!
 *
 * Notice the shared recognizable melodic DNA across EVERY variation:
 *   - Phrase 1 (Bars 1-2): Warm ascending 6th-to-9th arch (`5 → 6 → 1' → 2' → 3' → 2' → 1' → 6`)
 *   - Phrase 2 (Bars 3-4): Answering joyous leap (`6 → 1' → 2' → 5' → 3' → 2' → 1'`)
 *   - Phrase 3 (Bars 5-6): Breezy stepping cascade (`4' → 3' → 2' → 1' → 6 → 5 → 3`)
 *   - Phrase 4 (Bars 7-8): Cozy major-9th ACNH home sigh (`2 → 3 → 5 → 6 → 2' → 1'`)
 * Plus delicate breathing rests and counter-melody answers so the music ALWAYS feels alive and human!
 */
export const MOTIF_VARIATIONS: Record<MotifVariation, readonly MotifEvent[]> = {
  // Classic breezy sunlit bossa nova — crisp syncopated anticipation & playful tail
  theme_a_bossa: [
    // Phrase 1 (Bars 1–2: steps 0..31)
    { step16: 0, degree: 4, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 3, degree: 5, duration16: 3, velocity: 0.76, role: 'lead' },
    { step16: 6, degree: 7, duration16: 4, velocity: 0.84, role: 'lead', ornament: 'grace' },
    { step16: 10, degree: 8, duration16: 3, velocity: 0.80, role: 'lead' },
    { step16: 14, degree: 9, duration16: 6, velocity: 0.88, role: 'lead' },
    { step16: 20, degree: 8, duration16: 3, velocity: 0.74, role: 'lead' },
    { step16: 23, degree: 7, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 26, degree: 5, duration16: 5, velocity: 0.68, role: 'lead' },
    // Playful marimba/nylon counter echo in bar 2 tail
    { step16: 28, degree: 9, duration16: 2, velocity: 0.44, role: 'counter' },
    { step16: 30, degree: 7, duration16: 2, velocity: 0.48, role: 'counter' },

    // Phrase 2 (Bars 3–4: steps 32..63)
    { step16: 34, degree: 5, duration16: 3, velocity: 0.74, role: 'lead' },
    { step16: 37, degree: 7, duration16: 3, velocity: 0.78, role: 'lead' },
    { step16: 40, degree: 8, duration16: 4, velocity: 0.84, role: 'lead' },
    { step16: 44, degree: 11, duration16: 6, velocity: 0.90, role: 'lead', ornament: 'grace' },
    { step16: 50, degree: 9, duration16: 4, velocity: 0.78, role: 'lead' },
    { step16: 54, degree: 8, duration16: 4, velocity: 0.74, role: 'lead' },
    { step16: 58, degree: 7, duration16: 6, velocity: 0.76, role: 'lead' },

    // Phrase 3 (Bars 5–6: steps 64..95)
    { step16: 66, degree: 10, duration16: 4, velocity: 0.82, role: 'lead' },
    { step16: 70, degree: 9, duration16: 3, velocity: 0.78, role: 'lead' },
    { step16: 73, degree: 8, duration16: 3, velocity: 0.76, role: 'lead' },
    { step16: 76, degree: 7, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 82, degree: 5, duration16: 4, velocity: 0.74, role: 'lead' },
    { step16: 86, degree: 4, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 90, degree: 2, duration16: 5, velocity: 0.68, role: 'lead' },
    { step16: 92, degree: 7, duration16: 2, velocity: 0.42, role: 'counter' },
    { step16: 94, degree: 8, duration16: 2, velocity: 0.46, role: 'counter' },

    // Phrase 4 (Bars 7–8: steps 96..127) — Cozy ACNH major-9th cadence sigh
    { step16: 96, degree: 1, duration16: 3, velocity: 0.70, role: 'lead' },
    { step16: 99, degree: 2, duration16: 3, velocity: 0.74, role: 'lead' },
    { step16: 102, degree: 4, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 106, degree: 5, duration16: 4, velocity: 0.82, role: 'lead' },
    { step16: 112, degree: 8, duration16: 6, velocity: 0.86, role: 'lead', ornament: 'grace' },
    { step16: 118, degree: 7, duration16: 8, velocity: 0.78, role: 'lead' }
  ],

  // Bouncy sunny midday island hop (brighter staccato pickups & cheerful counter-answers!)
  theme_b_bouncy: [
    { step16: 0, degree: 4, duration16: 2, velocity: 0.78, role: 'lead' },
    { step16: 2, degree: 5, duration16: 2, velocity: 0.76, role: 'lead' },
    { step16: 4, degree: 7, duration16: 3, velocity: 0.86, role: 'lead' },
    { step16: 7, degree: 8, duration16: 2, velocity: 0.82, role: 'lead' },
    { step16: 10, degree: 9, duration16: 4, velocity: 0.90, role: 'lead', ornament: 'grace' },
    { step16: 14, degree: 11, duration16: 2, velocity: 0.80, role: 'lead' },
    { step16: 16, degree: 9, duration16: 3, velocity: 0.82, role: 'lead' },
    { step16: 20, degree: 8, duration16: 2, velocity: 0.76, role: 'lead' },
    { step16: 22, degree: 7, duration16: 3, velocity: 0.78, role: 'lead' },
    { step16: 26, degree: 5, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 28, degree: 7, duration16: 2, velocity: 0.50, role: 'counter' },
    { step16: 30, degree: 9, duration16: 2, velocity: 0.52, role: 'counter' },

    { step16: 32, degree: 5, duration16: 2, velocity: 0.76, role: 'lead' },
    { step16: 35, degree: 7, duration16: 2, velocity: 0.80, role: 'lead' },
    { step16: 38, degree: 8, duration16: 3, velocity: 0.84, role: 'lead' },
    { step16: 42, degree: 11, duration16: 5, velocity: 0.92, role: 'lead', ornament: 'grace' },
    { step16: 48, degree: 9, duration16: 3, velocity: 0.82, role: 'lead' },
    { step16: 52, degree: 8, duration16: 2, velocity: 0.76, role: 'lead' },
    { step16: 54, degree: 7, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 60, degree: 9, duration16: 2, velocity: 0.48, role: 'counter' },
    { step16: 62, degree: 11, duration16: 2, velocity: 0.50, role: 'counter' },

    { step16: 64, degree: 10, duration16: 3, velocity: 0.84, role: 'lead' },
    { step16: 68, degree: 9, duration16: 2, velocity: 0.80, role: 'lead' },
    { step16: 70, degree: 8, duration16: 2, velocity: 0.78, role: 'lead' },
    { step16: 72, degree: 7, duration16: 3, velocity: 0.82, role: 'lead' },
    { step16: 76, degree: 5, duration16: 3, velocity: 0.78, role: 'lead' },
    { step16: 80, degree: 4, duration16: 4, velocity: 0.76, role: 'lead' },
    { step16: 86, degree: 2, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 90, degree: 4, duration16: 3, velocity: 0.74, role: 'lead' },

    { step16: 96, degree: 1, duration16: 2, velocity: 0.74, role: 'lead' },
    { step16: 98, degree: 2, duration16: 2, velocity: 0.76, role: 'lead' },
    { step16: 100, degree: 4, duration16: 3, velocity: 0.82, role: 'lead' },
    { step16: 104, degree: 5, duration16: 3, velocity: 0.84, role: 'lead' },
    { step16: 108, degree: 7, duration16: 3, velocity: 0.86, role: 'lead' },
    { step16: 112, degree: 8, duration16: 5, velocity: 0.90, role: 'lead', ornament: 'grace' },
    { step16: 118, degree: 7, duration16: 7, velocity: 0.80, role: 'lead' }
  ],

  // Golden hour lyrical singing melody (sustained flute/whistle phrases with warm breathing room)
  theme_c_lyrical: [
    { step16: 0, degree: 4, duration16: 4, velocity: 0.70, role: 'lead' },
    { step16: 4, degree: 5, duration16: 4, velocity: 0.74, role: 'lead' },
    { step16: 8, degree: 7, duration16: 6, velocity: 0.82, role: 'lead' },
    { step16: 14, degree: 9, duration16: 10, velocity: 0.86, role: 'lead', ornament: 'grace' },
    { step16: 24, degree: 8, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 28, degree: 7, duration16: 4, velocity: 0.68, role: 'lead' },

    { step16: 36, degree: 5, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 40, degree: 8, duration16: 6, velocity: 0.80, role: 'lead' },
    { step16: 46, degree: 11, duration16: 8, velocity: 0.86, role: 'lead' },
    { step16: 54, degree: 9, duration16: 6, velocity: 0.76, role: 'lead' },
    { step16: 60, degree: 7, duration16: 4, velocity: 0.70, role: 'lead' },

    { step16: 68, degree: 10, duration16: 6, velocity: 0.78, role: 'lead' },
    { step16: 74, degree: 9, duration16: 4, velocity: 0.74, role: 'lead' },
    { step16: 78, degree: 7, duration16: 6, velocity: 0.76, role: 'lead' },
    { step16: 84, degree: 5, duration16: 8, velocity: 0.70, role: 'lead' },
    { step16: 90, degree: 9, duration16: 4, velocity: 0.42, role: 'counter' },

    { step16: 98, degree: 2, duration16: 4, velocity: 0.70, role: 'lead' },
    { step16: 102, degree: 4, duration16: 4, velocity: 0.74, role: 'lead' },
    { step16: 106, degree: 5, duration16: 6, velocity: 0.78, role: 'lead' },
    { step16: 112, degree: 8, duration16: 8, velocity: 0.84, role: 'lead' },
    { step16: 120, degree: 7, duration16: 8, velocity: 0.72, role: 'lead' }
  ],

  // Late-night dreamy Rhodes & Celesta lullaby (sparse, shimmering, spacious!)
  theme_d_lullaby: [
    { step16: 0, degree: 4, duration16: 6, velocity: 0.56, role: 'lead' },
    { step16: 8, degree: 7, duration16: 8, velocity: 0.64, role: 'lead' },
    { step16: 16, degree: 9, duration16: 10, velocity: 0.68, role: 'lead' },
    { step16: 26, degree: 7, duration16: 6, velocity: 0.52, role: 'counter', ornament: 'sparkle' },

    { step16: 36, degree: 5, duration16: 6, velocity: 0.58, role: 'lead' },
    { step16: 44, degree: 11, duration16: 10, velocity: 0.66, role: 'lead' },
    { step16: 56, degree: 9, duration16: 8, velocity: 0.56, role: 'lead' },

    { step16: 68, degree: 8, duration16: 6, velocity: 0.60, role: 'lead' },
    { step16: 76, degree: 7, duration16: 8, velocity: 0.62, role: 'lead' },
    { step16: 86, degree: 5, duration16: 8, velocity: 0.54, role: 'lead' },
    { step16: 92, degree: 11, duration16: 4, velocity: 0.44, role: 'counter', ornament: 'sparkle' },

    { step16: 100, degree: 4, duration16: 6, velocity: 0.58, role: 'lead' },
    { step16: 108, degree: 8, duration16: 8, velocity: 0.66, role: 'lead' },
    { step16: 116, degree: 7, duration16: 12, velocity: 0.60, role: 'lead' }
  ],

  // Laid-back afternoon & evening cafe lounge jazz (behind-the-beat swing + tasteful bluesy grace slides!)
  theme_e_lounge: [
    { step16: 2, degree: 4, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 5, degree: 5, duration16: 3, velocity: 0.74, role: 'lead' },
    { step16: 8, degree: 7, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 13, degree: 8, duration16: 3, velocity: 0.76, role: 'lead', ornament: 'grace' },
    { step16: 16, degree: 9, duration16: 6, velocity: 0.84, role: 'lead' },
    { step16: 22, degree: 7, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 26, degree: 5, duration16: 4, velocity: 0.68, role: 'lead' },

    { step16: 34, degree: 5, duration16: 2, velocity: 0.70, role: 'lead' },
    { step16: 36, degree: 7, duration16: 4, velocity: 0.76, role: 'lead' },
    { step16: 42, degree: 8, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 46, degree: 11, duration16: 6, velocity: 0.86, role: 'lead', ornament: 'grace' },
    { step16: 52, degree: 9, duration16: 4, velocity: 0.78, role: 'lead' },
    { step16: 56, degree: 8, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 60, degree: 7, duration16: 4, velocity: 0.74, role: 'lead' },

    { step16: 66, degree: 10, duration16: 4, velocity: 0.78, role: 'lead' },
    { step16: 70, degree: 9, duration16: 4, velocity: 0.76, role: 'lead' },
    { step16: 76, degree: 7, duration16: 4, velocity: 0.78, role: 'lead' },
    { step16: 82, degree: 5, duration16: 4, velocity: 0.72, role: 'lead' },
    { step16: 86, degree: 4, duration16: 4, velocity: 0.70, role: 'lead' },
    { step16: 90, degree: 2, duration16: 4, velocity: 0.66, role: 'lead' },
    { step16: 92, degree: 8, duration16: 2, velocity: 0.44, role: 'counter' },
    { step16: 94, degree: 7, duration16: 2, velocity: 0.46, role: 'counter' },

    { step16: 98, degree: 1, duration16: 3, velocity: 0.68, role: 'lead' },
    { step16: 101, degree: 2, duration16: 3, velocity: 0.72, role: 'lead' },
    { step16: 104, degree: 4, duration16: 4, velocity: 0.78, role: 'lead' },
    { step16: 108, degree: 5, duration16: 4, velocity: 0.80, role: 'lead' },
    { step16: 114, degree: 8, duration16: 6, velocity: 0.84, role: 'lead', ornament: 'grace' },
    { step16: 120, degree: 7, duration16: 8, velocity: 0.74, role: 'lead' }
  ]
};

/**
 * Aligns a candidate melody MIDI pitch to the nearest consonant tone of the active jazz chord
 * (eliminating avoid-note clashes while preserving the exact melodic arch and motif identity!).
 */
export function snapMidiToChordConsonance(midi: number, chord: ChordSlot): number {
  const pc = ((midi % 12) + 12) % 12;
  if (chord.consonantPcs.includes(pc)) return midi;

  let best = midi;
  let bestDelta = 99;
  for (const delta of [-1, 1, -2, 2]) {
    const testPc = ((midi + delta) % 12 + 12) % 12;
    if (chord.consonantPcs.includes(testPc) && Math.abs(delta) < bestDelta) {
      bestDelta = Math.abs(delta);
      best = midi + delta;
    }
  }
  return best;
}

/**
 * Realizes the cohesive 8-bar Smush Island leitmotif over a specific key & jazz chord progression,
 * adding gentle phrase-to-phrase variation (`cycleIndex`) so looping feels fresh and organic!
 */
export function realizeMotifForCycle(
  variation: MotifVariation,
  keyRoot: string,
  progression: readonly ChordSlot[],
  cycleIndex: number,
  octave = 4
): ScheduledMelodyNote[] {
  const tonicPc = pitchClassFromName(keyRoot);
  // Shift high tonic keys (Ab..B) down an octave so every key sings in the exact same warm G4..D6 sweet spot!
  const effectiveOct = tonicPc >= 8 ? octave - 1 : octave;
  const template = MOTIF_VARIATIONS[variation];
  const realized: ScheduledMelodyNote[] = [];

  // Subtle organic evolution on alternate 8-bar cycles:
  // cycle % 4 === 1 -> lift Phrase 3 an interval higher or add warm harmony answer
  // cycle % 4 === 2 -> let Phrase 2 breathe softly so the chords & bossa guitar shine (true ACNH breathing space!)
  const breathePhrase2 = cycleIndex % 4 === 2;
  const sparkleBridge = cycleIndex % 4 === 1;

  for (const ev of template) {
    if (breathePhrase2 && ev.role === 'lead' && ev.step16 >= 32 && ev.step16 < 64 && ev.step16 % 8 !== 0) {
      continue;
    }

    const chord = getChordAtStep(progression, ev.step16);
    const degShift = sparkleBridge && ev.step16 >= 64 && ev.step16 < 96 && ev.role === 'lead' ? 1 : 0;
    const rawMidi = scaleDegreeToMidi(tonicPc, ev.degree + degShift, effectiveOct, ev.accidental ?? 0);

    const midi = ev.duration16 >= 3 || ev.step16 % 4 === 0
      ? snapMidiToChordConsonance(rawMidi, chord)
      : rawMidi;

    const graceNote = ev.ornament === 'grace' ? midiToNoteName(midi - 2) : undefined;
    realized.push({
      step16: ev.step16,
      midi,
      note: midiToNoteName(midi),
      duration16: ev.duration16,
      velocity: ev.velocity,
      role: ev.role,
      graceNote
    });
  }

  return realized;
}

/**
 * Generates cozy acoustic bossa nova guitar comping pattern (16 steps per bar)
 * modeling João Gilberto's timeless syncopated island groove!
 */
export interface GuitarStepHit {
  stepInBar: number;
  kind: 'thumb_and_chord' | 'chord' | 'soft_chord' | 'arp_top';
  velocity: number;
  duration16: number;
}

export function getBossaGuitarPattern(barIndex: number, style: 'bossa' | 'bossa_light' | 'lounge_brush' | 'waltz_lullaby' | 'ambient_pulse'): readonly GuitarStepHit[] {
  const isOddBar = barIndex % 2 === 1;
  if (style === 'bossa') {
    // Classic 2-bar João Gilberto Partido Alto / Bossa Nova clave!
    return isOddBar
      ? [
          { stepInBar: 2, kind: 'chord', velocity: 0.56, duration16: 3 },
          { stepInBar: 6, kind: 'soft_chord', velocity: 0.44, duration16: 2 },
          { stepInBar: 8, kind: 'thumb_and_chord', velocity: 0.62, duration16: 4 },
          { stepInBar: 12, kind: 'chord', velocity: 0.54, duration16: 3 }
        ]
      : [
          { stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.66, duration16: 3 },
          { stepInBar: 3, kind: 'chord', velocity: 0.56, duration16: 3 },
          { stepInBar: 6, kind: 'soft_chord', velocity: 0.48, duration16: 3 },
          { stepInBar: 10, kind: 'chord', velocity: 0.58, duration16: 3 },
          { stepInBar: 14, kind: 'arp_top', velocity: 0.46, duration16: 2 }
        ];
  }
  if (style === 'bossa_light') {
    return isOddBar
      ? [
          { stepInBar: 2, kind: 'soft_chord', velocity: 0.48, duration16: 4 },
          { stepInBar: 8, kind: 'thumb_and_chord', velocity: 0.54, duration16: 4 },
          { stepInBar: 14, kind: 'arp_top', velocity: 0.40, duration16: 2 }
        ]
      : [
          { stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.58, duration16: 4 },
          { stepInBar: 6, kind: 'soft_chord', velocity: 0.46, duration16: 4 },
          { stepInBar: 10, kind: 'chord', velocity: 0.50, duration16: 4 }
        ];
  }
  if (style === 'lounge_brush') {
    // Laid-back jazz lounge Charleston comping!
    return isOddBar
      ? [
          { stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.54, duration16: 6 },
          { stepInBar: 10, kind: 'soft_chord', velocity: 0.46, duration16: 5 }
        ]
      : [
          { stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.58, duration16: 5 },
          { stepInBar: 6, kind: 'chord', velocity: 0.50, duration16: 4 },
          { stepInBar: 12, kind: 'arp_top', velocity: 0.42, duration16: 4 }
        ];
  }
  if (style === 'waltz_lullaby') {
    return [
      { stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.44, duration16: 6 },
      { stepInBar: 8, kind: 'arp_top', velocity: 0.36, duration16: 6 }
    ];
  }
  // ambient_pulse (late night 1 AM - 4 AM)
  return isOddBar
    ? [{ stepInBar: 4, kind: 'arp_top', velocity: 0.34, duration16: 8 }]
    : [{ stepInBar: 0, kind: 'thumb_and_chord', velocity: 0.38, duration16: 10 }];
}
