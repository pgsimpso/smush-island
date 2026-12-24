export { MusicEngine } from './MusicEngine';
export { HOURLY_ARRANGEMENTS, getArrangementForHour, computeEffectiveMix } from './hourlySchedule';
export { createProceduralInstrumentRack } from './instruments';
export { createWeatherAmbience } from './weatherAmbience';
export {
  JAZZ_PROGRESSIONS,
  MOTIF_VARIATIONS,
  buildProgression,
  getBossaGuitarPattern,
  getChordAtStep,
  midiToNoteName,
  pitchClassFromName,
  realizeMotifForCycle,
  scaleDegreeToMidi,
  snapMidiToChordConsonance,
  voiceLeadChord
} from './theory';
export type {
  ChordSlot,
  GrooveStyle,
  HourlyArrangement,
  JazzChordQuality,
  LeadVoiceId,
  MotifEvent,
  MotifVariation,
  MusicEngineSnapshot,
  ProgressionId,
  SceneAudioContext,
  ScheduledMelodyNote,
  StemMix,
  WeatherOverride,
  WeatherType
} from './types';
