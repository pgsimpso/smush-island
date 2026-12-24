import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildProgression,
  computeEffectiveMix,
  getArrangementForHour,
  getBossaGuitarPattern,
  getChordAtStep,
  HOURLY_ARRANGEMENTS,
  JAZZ_PROGRESSIONS,
  MOTIF_VARIATIONS,
  MusicEngine,
  realizeMotifForCycle,
  snapMidiToChordConsonance,
  type MotifVariation,
  type ProgressionId
} from '../src/audio';
import { createDefaultClock, getDynamicWeather, getGameTime, setTimeOfDayHour } from '../src/game/clock';

describe('Procedural Tone.js ACNH Bossa Nova & Lounge Jazz Music Engine', () => {
  it('contains ZERO external audio assets, sample players, or audio file fetches in src/audio/', () => {
    const audioDir = resolve(process.cwd(), 'src/audio');
    const files = readdirSync(audioDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(5);

    const forbidden = [/\.(mp3|wav|ogg|flac|m4a|aac)\b/i, /\bTone\.Sampler\b/, /\bTone\.Player\b/, /\bfetch\s*\(/];
    for (const file of files) {
      const code = readFileSync(join(audioDir, file), 'utf8');
      for (const re of forbidden) {
        expect(code, `Forbidden external audio reference in ${file}`).not.toMatch(re);
      }
    }
  });

  it('builds smooth voice-led 8-bar (128-step) jazz chord progressions across every progression and key', () => {
    const ids = Object.keys(JAZZ_PROGRESSIONS) as ProgressionId[];
    const keys = ['F', 'C', 'G', 'Bb', 'Eb', 'D', 'Ab'];

    for (const id of ids) {
      for (const key of keys) {
        const prog = buildProgression(id, key);
        const totalSteps = prog.reduce((acc, c) => acc + c.durationStep16, 0);
        expect(totalSteps, `${id} in ${key} must span exactly 8 bars (128 sixteenth steps)`).toBe(128);

        for (let i = 0; i < prog.length; i++) {
          const c = prog[i];
          expect(c.voicingMidi.length).toBe(4);
          expect(c.voicingNotes.length).toBe(4);
          // Every voicing stays comfortably in the lush acoustic mid-register (E3..D5)
          expect(c.voicingMidi[0]).toBeGreaterThanOrEqual(53);
          expect(c.voicingMidi[3]).toBeLessThanOrEqual(74);
          // Smooth voice leading: average inner voice shift between adjacent chords stays tight (< 4.5 semitones)
          if (i > 0) {
            const prev = prog[i - 1].voicingMidi;
            const avgShift = c.voicingMidi.reduce((sum, m, idx) => sum + Math.abs(m - prev[idx]), 0) / 4;
            expect(avgShift).toBeLessThan(4.5);
          }
        }
      }
    }
  });

  it('realizes the cohesive Smush Island leitmotif consonantly across all 5 stylistic variations and evolves organically', () => {
    const variations = Object.keys(MOTIF_VARIATIONS) as MotifVariation[];
    const prog = buildProgression('breezy_walk', 'F');

    for (const v of variations) {
      const cycle0 = realizeMotifForCycle(v, 'F', prog, 0);
      const cycle1 = realizeMotifForCycle(v, 'F', prog, 1);
      const cycle2 = realizeMotifForCycle(v, 'F', prog, 2);

      expect(cycle0.length).toBeGreaterThanOrEqual(12);
      // Opening signature arch rises gently on every variation (cohesive island identity!)
      const firstLeadNotes = cycle0.filter((n) => n.role === 'lead').slice(0, 4);
      expect(firstLeadNotes[firstLeadNotes.length - 1].midi).toBeGreaterThan(firstLeadNotes[0].midi);

      // Every sustained/downbeat note snaps strictly to consonant chord tones!
      for (const n of cycle0) {
        if (n.duration16 >= 3 || n.step16 % 4 === 0) {
          const chord = getChordAtStep(prog, n.step16);
          const snapped = snapMidiToChordConsonance(n.midi, chord);
          expect(snapped).toBe(n.midi);
        }
      }

      // Alternate cycles gently vary phrasing/breathing space so looping never feels robotic
      expect(cycle2.length).toBeLessThanOrEqual(cycle0.length);
      expect(cycle1.map((n) => n.midi)).not.toEqual(cycle0.map((n) => n.midi));
    }

    // Authentic 2-bar bossa guitar comping varies between bar 0 and bar 1
    expect(getBossaGuitarPattern(0, 'bossa')).not.toEqual(getBossaGuitarPattern(1, 'bossa'));
  });

  it('covers all 24 hours with a natural circadian tempo/atmosphere curve and distinct Rain/Snow/Indoor audio transformations', () => {
    expect(HOURLY_ARRANGEMENTS).toHaveLength(24);
    for (let h = 0; h < 24; h++) {
      const arr = getArrangementForHour(h);
      expect(arr.hour).toBe(h);
      expect(arr.bpm).toBeGreaterThanOrEqual(60);
      expect(arr.bpm).toBeLessThanOrEqual(125);
    }

    // Circadian feel: midday bossa is livelier than 2 AM lullaby
    const noon = getArrangementForHour(12);
    const lateNight = getArrangementForHour(2);
    expect(noon.bpm).toBeGreaterThan(lateNight.bpm + 35);
    expect(noon.filterCutoffHz).toBeGreaterThan(lateNight.filterCutoffHz + 2000);

    // Rain warms filter, boosts marimba raindrop counter-voice & Rhodes, and eases tempo
    const clearNoon = computeEffectiveMix(noon, 'clear', 'island');
    const rainNoon = computeEffectiveMix(noon, 'rain', 'island');
    expect(rainNoon.filterCutoffHz).toBeLessThan(clearNoon.filterCutoffHz);
    expect(rainNoon.stemMix.marimba).toBeGreaterThan(clearNoon.stemMix.marimba);
    expect(rainNoon.stemMix.rhodes).toBeGreaterThan(clearNoon.stemMix.rhodes);
    expect(rainNoon.raindropMarimbaChance).toBeGreaterThan(0.3);

    // Snow boosts crystalline celesta/music-box & delicate sleigh shimmer + deeper reverb
    const snowNoon = computeEffectiveMix(noon, 'snow', 'island');
    expect(snowNoon.stemMix.celesta).toBeGreaterThan(clearNoon.stemMix.celesta + 0.3);
    expect(snowNoon.snowCelestaSparkleChance).toBeGreaterThan(0.3);
    expect(snowNoon.sleighShimmerLevel).toBeGreaterThan(0.2);
    expect(snowNoon.reverbWet).toBeGreaterThan(clearNoon.reverbWet);

    // Stepping indoors warmly muffles filter while preserving full motif
    const indoorHouse = computeEffectiveMix(noon, 'rain', 'house');
    expect(indoorHouse.filterCutoffHz).toBeLessThan(rainNoon.filterCutoffHz);
    expect(indoorHouse.indoorMuffle).toBe(1);
  });

  it('tracks smooth time-of-day, weather, scene, volume, and mute state cleanly in MusicEngine & deterministic clock weather', () => {
    const engine = new MusicEngine(9, 'clear', 'island');
    expect(engine.getState().hour).toBe(9);
    expect(engine.getState().weather).toBe('clear');
    expect(engine.getState().currentChord).toBeTruthy();

    engine.setTimeOfDay(17.4);
    expect(engine.getState().hour).toBe(17);
    expect(engine.getState().label).toContain('5:00 PM');

    engine.setWeather('rain');
    expect(engine.getState().weather).toBe('rain');
    const rainBpm = engine.getState().effectiveBpm;

    engine.setWeather('snow');
    expect(engine.getState().weather).toBe('snow');
    expect(engine.getState().effectiveBpm).toBeLessThanOrEqual(rainBpm);

    engine.setScene('museum');
    expect(engine.getState().scene).toBe('museum');

    expect(engine.toggleMute()).toBe(true);
    expect(engine.isMuted()).toBe(true);
    engine.setVolume(0.5);
    expect(engine.getVolume()).toBeCloseTo(0.5, 4);

    // Dynamic weather determinism + manual override
    const t = getGameTime(setTimeOfDayHour(createDefaultClock(), 14));
    expect(getDynamicWeather(t, 'rain')).toBe('rain');
    expect(getDynamicWeather(t, 'snow')).toBe('snow');
    expect(getDynamicWeather(t, 'clear')).toBe('clear');
    expect(getDynamicWeather(t, 'auto')).toBe(getDynamicWeather(t, 'auto'));
  });
});
