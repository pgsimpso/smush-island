export type WeatherType = 'clear' | 'rain' | 'snow';
export type WeatherOverride = 'auto' | WeatherType;
export type SceneAudioContext = 'island' | 'tent' | 'house' | 'shop' | 'museum';

export type JazzChordQuality =
  | 'maj7'
  | 'maj9'
  | 'maj69'
  | 'm6'
  | 'm7'
  | 'm9'
  | 'dom7'
  | 'dom9'
  | 'dom13'
  | 'dom7b9'
  | 'dom9sus4'
  | 'm7b5'
  | 'dim7';

export type ProgressionId =
  | 'sunlit_bossa'
  | 'breezy_walk'
  | 'golden_lounge'
  | 'moonlit_nocturne'
  | 'morning_dew'
  | 'rainy_cafe';

export type LeadVoiceId = 'nylon' | 'rhodes' | 'flute' | 'whistle' | 'marimba' | 'celesta';
export type GrooveStyle = 'bossa' | 'bossa_light' | 'lounge_brush' | 'waltz_lullaby' | 'ambient_pulse';
export type MotifVariation =
  | 'theme_a_bossa'
  | 'theme_b_bouncy'
  | 'theme_c_lyrical'
  | 'theme_d_lullaby'
  | 'theme_e_lounge';

export interface StemMix {
  nylon: number;
  rhodes: number;
  bass: number;
  lead: number;
  marimba: number;
  celesta: number;
  percussion: number;
}

export interface HourlyArrangement {
  hour: number;
  label: string;
  vibe: string;
  bpm: number;
  swing: number;
  keyRoot: string; // e.g. 'F', 'C', 'G', 'Bb', 'Eb', 'D', 'Ab'
  progressionId: ProgressionId;
  leadVoice: LeadVoiceId;
  grooveStyle: GrooveStyle;
  motifVariation: MotifVariation;
  stemMix: StemMix;
  filterCutoffHz: number;
  reverbWet: number;
  delayWet: number;
  melodyDensity: number; // 0..1 probability/fullness of motif phrases
}

export interface ChordSlot {
  /** Chord display symbol, e.g. 'Fmaj9', 'Gm9', 'C13' */
  symbol: string;
  /** Roman numeral function in key */
  roman: string;
  /** Chord root MIDI pitch class 0..11 */
  rootPc: number;
  /** Chord quality */
  quality: JazzChordQuality;
  /** Start step in 16th notes within the 8-bar (128-step) cycle */
  startStep16: number;
  /** Duration in 16th notes (typically 16 for 1 bar, or 8 for half-bar turnaround) */
  durationStep16: number;
  /** Voice-led comping chord notes as MIDI numbers (E3..D5 range) */
  voicingMidi: number[];
  /** Voice-led comping chord notes as Tone.js note names (e.g. ['A3','C4','E4','G4']) */
  voicingNotes: string[];
  /** Primary upright bass root MIDI (D2..E3) */
  bassRootMidi: number;
  /** Secondary upright bass fifth MIDI */
  bassFifthMidi: number;
  /** Consonant pitch classes (0..11) for melody chord-tone alignment */
  consonantPcs: number[];
}

export interface MotifEvent {
  /** Position in 16th notes within the 8-bar (128-step) loop (0..127) */
  step16: number;
  /** Scale degree relative to key tonic (0=1, 1=2, 2=3, 3=4, 4=5, 5=6, 6=7, 7=1', etc.) */
  degree: number;
  /** Optional chromatic alteration in semitones (-1, 0, +1) */
  accidental?: number;
  /** Duration in 16th notes */
  duration16: number;
  /** Relative musical velocity 0..1 */
  velocity: number;
  /** Which voice carries this note ('lead' or subtle 'counter' answer) */
  role: 'lead' | 'counter';
  /** Optional expressive ornament */
  ornament?: 'grace' | 'sparkle';
}

export interface ScheduledMelodyNote {
  step16: number;
  midi: number;
  note: string;
  duration16: number;
  velocity: number;
  role: 'lead' | 'counter';
  graceNote?: string;
}

export interface MusicEngineSnapshot {
  started: boolean;
  playing: boolean;
  muted: boolean;
  volume: number;
  hour: number;
  label: string;
  vibe: string;
  keyRoot: string;
  bpm: number;
  effectiveBpm: number;
  weather: WeatherType;
  scene: SceneAudioContext;
  currentChord: string;
  barIndex: number;
  motifVariation: MotifVariation;
  leadVoice: LeadVoiceId;
  grooveStyle: GrooveStyle;
  progressionId: ProgressionId;
}
