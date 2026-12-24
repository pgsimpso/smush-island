import * as Tone from 'tone';
import type { StemMix } from './types';

export interface ProceduralInstrumentRack {
  /** Master music output node (connects to Tone.getDestination() via master gain & limiter) */
  masterBus: Tone.Gain;
  /** Warmth low-pass filter smoothly automated across 24h, rain/snow, and indoor/outdoor transitions */
  warmthFilter: Tone.Filter;
  /** Procedural algorithmic studio reverb (zero external impulse files) */
  reverb: Tone.Reverb;
  /** Subtle stereo dotted-eighth echo send */
  delay: Tone.FeedbackDelay;

  /** Individual stem gain buses for smooth 2.5–3s crossfading */
  stems: {
    nylon: Tone.Gain;
    rhodes: Tone.Gain;
    bass: Tone.Gain;
    lead: Tone.Gain;
    marimba: Tone.Gain;
    celesta: Tone.Gain;
    percussion: Tone.Gain;
  };

  /** Procedural acoustic & lounge instruments */
  nylonGuitar: Tone.PolySynth<Tone.Synth>;
  rhodesPiano: Tone.PolySynth<Tone.FMSynth>;
  uprightBass: Tone.MonoSynth;
  fluteLead: Tone.MonoSynth;
  whistleLead: Tone.MonoSynth;
  marimba: Tone.PolySynth<Tone.FMSynth>;
  celesta: Tone.PolySynth<Tone.FMSynth>;

  /** Feather-light acoustic bossa nova & lounge percussion */
  surdoKick: Tone.MembraneSynth;
  woodClave: Tone.MembraneSynth;
  brushShaker: Tone.NoiseSynth;
  snowChime: Tone.PolySynth<Tone.FMSynth>;

  applyStemMix: (mix: StemMix, rampSec: number) => void;
  applyAtmosphere: (filterCutoffHz: number, reverbWet: number, delayWet: number, rampSec: number) => void;
  dispose: () => void;
}

/**
 * Constructs a warm, plush, 100% procedural Tone.js acoustic bossa nova & lounge jazz
 * instrument rack with ZERO external audio assets or samples.
 */
export function createProceduralInstrumentRack(destination: Tone.ToneAudioNode): ProceduralInstrumentRack {
  const disposable: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(node: T): T => {
    disposable.push(node);
    return node;
  };

  // Master cozy analog mastering chain: Warmth LPF -> Reverb & Subtle Delay -> Gentle Glue Comp -> Limiter -> Output
  const limiter = track(new Tone.Limiter(-2)).connect(destination);
  const compressor = track(
    new Tone.Compressor({ threshold: -18, ratio: 2.6, attack: 0.02, release: 0.22 })
  ).connect(limiter);
  const masterBus = track(new Tone.Gain(0.82)).connect(compressor);

  const reverb = track(new Tone.Reverb({ decay: 2.55, preDelay: 0.028, wet: 0.30 })).connect(masterBus);
  const delay = track(new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.18, wet: 0.10 })).connect(reverb);
  const warmthFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 6500, Q: 0.55 })).connect(delay);

  // Per-stem buses for silky crossfading across 24-hour cycles & weather shifts
  const stems = {
    nylon: track(new Tone.Gain(0.75)).connect(warmthFilter),
    rhodes: track(new Tone.Gain(0.55)).connect(warmthFilter),
    bass: track(new Tone.Gain(0.68)).connect(masterBus), // Keep upright bass tight, warm, and dry (bypasses mud in reverb!)
    lead: track(new Tone.Gain(0.74)).connect(warmthFilter),
    marimba: track(new Tone.Gain(0.42)).connect(warmthFilter),
    celesta: track(new Tone.Gain(0.24)).connect(warmthFilter),
    percussion: track(new Tone.Gain(0.50)).connect(warmthFilter)
  };

  // 1. Acoustic Nylon Bossa Guitar: woody acoustic warmth + gentle left-of-center stereo seating
  const nylonPan = track(new Tone.Panner(-0.22)).connect(stems.nylon);
  const nylonBodyEq = track(new Tone.EQ3({ low: 2.2, mid: -1.2, high: -3.5, lowFrequency: 240, highFrequency: 2800 })).connect(nylonPan);
  const nylonFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 3100, Q: 0.7 })).connect(nylonBodyEq);
  const nylonGuitar = track(
    new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'custom', partials: [1, 0.42, 0.18, 0.07, 0.02] },
      envelope: { attack: 0.008, decay: 0.66, sustain: 0.08, release: 0.44 }
    })
  );
  nylonGuitar.maxPolyphony = 10;
  nylonGuitar.volume.value = -9;
  nylonGuitar.connect(nylonFilter);

  // 2. Warm Rhodes Electric Piano: velvety sine fundamental + sweet bell-tine FM attack + stereo autopan tremolo
  const rhodesPan = track(new Tone.Panner(0.22)).connect(stems.rhodes);
  const rhodesTrem = track(new Tone.Tremolo({ frequency: 3.1, depth: 0.22, spread: 90 }).start()).connect(rhodesPan);
  const rhodesFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 2750, Q: 0.55 })).connect(rhodesTrem);
  const rhodesPiano = track(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 2.0,
      modulationIndex: 1.55,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.014, decay: 1.35, sustain: 0.28, release: 0.85 },
      modulationEnvelope: { attack: 0.006, decay: 0.24, sustain: 0.04, release: 0.18 }
    })
  );
  rhodesPiano.maxPolyphony = 10;
  rhodesPiano.volume.value = -10;
  rhodesPiano.connect(rhodesFilter);

  // 3. Acoustic Upright / Soft Fingered Bass: warm woody thump, zero harshness
  const bassFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 440, Q: 0.7 })).connect(stems.bass);
  const uprightBass = track(
    new Tone.MonoSynth({
      oscillator: { type: 'custom', partials: [1, 0.34, 0.08] },
      filter: { type: 'lowpass', Q: 0.9, rolloff: -12 },
      envelope: { attack: 0.012, decay: 0.42, sustain: 0.36, release: 0.26 },
      filterEnvelope: { attack: 0.006, decay: 0.16, sustain: 0.14, release: 0.14, baseFrequency: 170, octaves: 1.7 }
    })
  );
  uprightBass.volume.value = -7;
  uprightBass.connect(bassFilter);

  // 4A. Expressive Soft Island Flute (lyrical golden-hour & dawn melody!)
  const leadVibrato = track(new Tone.Vibrato({ frequency: 5.0, depth: 0.06 })).connect(stems.lead);
  const fluteFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 3400, Q: 0.6 })).connect(leadVibrato);
  const fluteLead = track(
    new Tone.MonoSynth({
      oscillator: { type: 'custom', partials: [1, 0.22, 0.06, 0.02] },
      portamento: 0.042,
      filter: { type: 'lowpass', Q: 0.6 },
      envelope: { attack: 0.055, decay: 0.28, sustain: 0.68, release: 0.38 },
      filterEnvelope: { attack: 0.06, decay: 0.2, sustain: 0.6, release: 0.3, baseFrequency: 950, octaves: 1.8 }
    })
  );
  fluteLead.volume.value = -10;
  fluteLead.connect(fluteFilter);

  // 4B. Breezy Island Whistle / Melodica-Lite (sunny morning & noon ACNH charm!)
  const whistleVibrato = track(new Tone.Vibrato({ frequency: 5.4, depth: 0.048 })).connect(stems.lead);
  const whistleLead = track(
    new Tone.MonoSynth({
      oscillator: { type: 'custom', partials: [1, 0.12, 0.03] },
      portamento: 0.035,
      filter: { type: 'lowpass', Q: 0.7 },
      envelope: { attack: 0.032, decay: 0.22, sustain: 0.62, release: 0.28 },
      filterEnvelope: { attack: 0.03, decay: 0.18, sustain: 0.7, release: 0.25, baseFrequency: 1400, octaves: 1.4 }
    })
  );
  whistleLead.volume.value = -11;
  whistleLead.connect(whistleVibrato);

  // 5. Rosewood Marimba / Kalimbaphone (iconic ACNH daytime bounce & rainy-day waterdrop arpeggios!)
  const marimbaPan = track(new Tone.Panner(-0.14)).connect(stems.marimba);
  const marimbaFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 3800, Q: 0.6 })).connect(marimbaPan);
  const marimba = track(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 4.0, // Classic marimba 4th-harmonic wooden bar overtone!
      modulationIndex: 1.35,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.004, decay: 0.36, sustain: 0.01, release: 0.24 },
      modulationEnvelope: { attack: 0.002, decay: 0.055, sustain: 0.0, release: 0.04 }
    })
  );
  marimba.maxPolyphony = 8;
  marimba.volume.value = -9;
  marimba.connect(marimbaFilter);

  // 6. Starlight Celesta / Snow Music Box (blooms magically at night & during Snow!)
  const celestaPan = track(new Tone.Panner(0.18)).connect(stems.celesta);
  const celestaFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 5200, Q: 0.5 })).connect(celestaPan);
  const celesta = track(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3.0,
      modulationIndex: 2.1,
      oscillator: { type: 'sine' },
      modulation: { type: 'triangle' },
      envelope: { attack: 0.005, decay: 1.15, sustain: 0.0, release: 0.85 },
      modulationEnvelope: { attack: 0.003, decay: 0.16, sustain: 0.0, release: 0.12 }
    })
  );
  celesta.maxPolyphony = 8;
  celesta.volume.value = -12;
  celesta.connect(celestaFilter);

  // 7. Feather-Light Bossa Nova & Lounge Jazz Percussion
  const surdoFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 190, Q: 0.7 })).connect(stems.percussion);
  const surdoKick = track(
    new Tone.MembraneSynth({
      pitchDecay: 0.055,
      octaves: 2.1,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.006, decay: 0.22, sustain: 0.0, release: 0.14 }
    })
  );
  surdoKick.volume.value = -11;
  surdoKick.connect(surdoFilter);

  const clavePan = track(new Tone.Panner(0.28)).connect(stems.percussion);
  const claveFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 1120, Q: 2.4 })).connect(clavePan);
  const woodClave = track(
    new Tone.MembraneSynth({
      pitchDecay: 0.012,
      octaves: 1.3,
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.055, sustain: 0.0, release: 0.03 }
    })
  );
  woodClave.volume.value = -13;
  woodClave.connect(claveFilter);

  const shakerPan = track(new Tone.Panner(-0.26)).connect(stems.percussion);
  const shakerFilter = track(new Tone.Filter({ type: 'highpass', frequency: 4600, Q: 0.8 })).connect(shakerPan);
  const brushShaker = track(
    new Tone.NoiseSynth({
      noise: { type: 'pink' },
      envelope: { attack: 0.005, decay: 0.038, sustain: 0.0, release: 0.015 }
    })
  );
  brushShaker.volume.value = -21;
  brushShaker.connect(shakerFilter);

  // Delicate snow-only sleigh / frost chime sparkle
  const snowChimePan = track(new Tone.Panner(0.32)).connect(stems.celesta);
  const snowChime = track(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 5.4,
      modulationIndex: 1.6,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.003, decay: 0.28, sustain: 0.0, release: 0.22 },
      modulationEnvelope: { attack: 0.002, decay: 0.08, sustain: 0.0, release: 0.05 }
    })
  );
  snowChime.maxPolyphony = 4;
  snowChime.volume.value = -20;
  snowChime.connect(snowChimePan);

  return {
    masterBus,
    warmthFilter,
    reverb,
    delay,
    stems,
    nylonGuitar,
    rhodesPiano,
    uprightBass,
    fluteLead,
    whistleLead,
    marimba,
    celesta,
    surdoKick,
    woodClave,
    brushShaker,
    snowChime,
    applyStemMix: (mix, rampSec) => {
      const r = Math.max(0.05, rampSec);
      stems.nylon.gain.rampTo(mix.nylon, r);
      stems.rhodes.gain.rampTo(mix.rhodes, r);
      stems.bass.gain.rampTo(mix.bass, r);
      stems.lead.gain.rampTo(mix.lead, r);
      stems.marimba.gain.rampTo(mix.marimba, r);
      stems.celesta.gain.rampTo(mix.celesta, r);
      stems.percussion.gain.rampTo(mix.percussion, r);
    },
    applyAtmosphere: (filterCutoffHz, reverbWet, delayWet, rampSec) => {
      const r = Math.max(0.05, rampSec);
      warmthFilter.frequency.rampTo(filterCutoffHz, r);
      reverb.wet.rampTo(reverbWet, r);
      delay.wet.rampTo(delayWet, r);
    },
    dispose: () => {
      for (const n of disposable) {
        try { n.dispose(); } catch { /* ignore */ }
      }
    }
  };
}
