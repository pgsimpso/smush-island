import * as Tone from 'tone';
import type { SceneAudioContext, WeatherType } from './types';

export interface WeatherAmbienceHandle {
  start: () => void;
  stop: () => void;
  setTarget: (weather: WeatherType, scene: SceneAudioContext, rampSec?: number) => void;
  triggerRaindrop: (time: number, intensity?: number) => void;
  dispose: () => void;
}

/**
 * 100% procedural Web Audio / Tone.js dynamic Rain, Snow, and Island Breeze ambience synthesizer.
 * Features zero audio samples: dual stereo filtered pink/brown noise curtains, slow organic gust LFOs,
 * delicate acoustic raindrop plinks, and smooth indoor roof-muffle crossfading!
 */
export function createWeatherAmbience(destination: Tone.ToneAudioNode): WeatherAmbienceHandle {
  const disposable: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(node: T): T => {
    disposable.push(node);
    return node;
  };

  // Shared indoor roof-muffle filter & master ambience bus
  const masterGain = track(new Tone.Gain(0.55)).connect(destination);
  const roofFilter = track(new Tone.Filter({ type: 'lowpass', frequency: 7200, Q: 0.5 })).connect(masterGain);

  // 1. Cozy Stereo Rainfall Curtain (warm low-mid rain body + airy rain-on-leaves shimmer)
  const rainGain = track(new Tone.Gain(0)).connect(roofFilter);
  const rainBodyFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 520, Q: 0.7 })).connect(rainGain);
  const rainAirFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 2700, Q: 0.9 })).connect(rainGain);
  const rainAirGain = track(new Tone.Gain(0.42)).connect(rainAirFilter);

  const rainNoiseA = track(new Tone.Noise('pink'));
  rainNoiseA.volume.value = -20;
  rainNoiseA.connect(rainBodyFilter);
  rainNoiseA.connect(rainAirGain);

  // Slow organic shower swell LFO (gentle passing rain clouds!)
  const rainLfo = track(new Tone.LFO({ frequency: 0.08, min: 1900, max: 3400 }));
  rainLfo.connect(rainAirFilter.frequency);

  // Tiny resonant acoustic raindrop plink synth (triggered sparsely during rain)
  const dropFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 1900, Q: 2.2 })).connect(rainGain);
  const dropSynth = track(
    new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.065, sustain: 0.0, release: 0.04 }
    })
  );
  dropSynth.maxPolyphony = 4;
  dropSynth.volume.value = -23;
  dropSynth.connect(dropFilter);

  // 2. Silky Winter Snow Breeze (ultra-soft hushed brown+pink winter air sweeping gently)
  const snowGain = track(new Tone.Gain(0)).connect(roofFilter);
  const snowFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 620, Q: 1.8 })).connect(snowGain);
  const snowNoise = track(new Tone.Noise('brown'));
  snowNoise.volume.value = -16;
  snowNoise.connect(snowFilter);

  const snowLfo = track(new Tone.LFO({ frequency: 0.065, min: 360, max: 980 }));
  snowLfo.connect(snowFilter.frequency);

  // 3. Subtle Clear Coastal Island Breeze (barely-there organic sunlit ocean air)
  const breezeGain = track(new Tone.Gain(0)).connect(roofFilter);
  const breezeFilter = track(new Tone.Filter({ type: 'bandpass', frequency: 480, Q: 1.1 })).connect(breezeGain);
  const breezeNoise = track(new Tone.Noise('brown'));
  breezeNoise.volume.value = -24;
  breezeNoise.connect(breezeFilter);

  const breezeLfo = track(new Tone.LFO({ frequency: 0.055, min: 300, max: 720 }));
  breezeLfo.connect(breezeFilter.frequency);

  let running = false;
  let lastToggleTime = -1;
  let currentWeather: WeatherType = 'clear';
  let currentScene: SceneAudioContext = 'island';

  const RAIN_DROP_NOTES = ['D6', 'F6', 'A6', 'C7', 'G6', 'E6'] as const;
  let dropCursor = 0;

  const nextMonotonicTime = (): number => {
    const t = Math.max(Tone.getContext().currentTime + 0.005, lastToggleTime + 0.005);
    lastToggleTime = t;
    return t;
  };

  const applyLevels = (rampSec: number) => {
    const r = Math.max(0.1, rampSec);
    const isIndoor = currentScene !== 'island';
    const indoorScale = isIndoor ? 0.34 : 1.0;

    roofFilter.frequency.rampTo(isIndoor ? 1350 : 7200, r);
    rainGain.gain.rampTo((currentWeather === 'rain' ? 0.68 : 0) * indoorScale, r);
    snowGain.gain.rampTo((currentWeather === 'snow' ? 0.42 : 0) * indoorScale, r);
    breezeGain.gain.rampTo((currentWeather === 'clear' ? 0.16 : 0) * indoorScale, r);
  };

  return {
    start: () => {
      if (running) return;
      running = true;
      const t = nextMonotonicTime();
      try {
        rainNoiseA.start(t);
        snowNoise.start(t);
        breezeNoise.start(t);
        rainLfo.start(t);
        snowLfo.start(t);
        breezeLfo.start(t);
      } catch { /* ignore transient Web Audio scheduling race */ }
      applyLevels(1.8);
    },
    stop: () => {
      if (!running) return;
      running = false;
      const t = nextMonotonicTime();
      try {
        rainNoiseA.stop(t);
        snowNoise.stop(t);
        breezeNoise.stop(t);
        rainLfo.stop(t);
        snowLfo.stop(t);
        breezeLfo.stop(t);
      } catch { /* ignore transient Web Audio scheduling race */ }
    },
    setTarget: (weather, scene, rampSec = 2.4) => {
      const changed = weather !== currentWeather || scene !== currentScene;
      currentWeather = weather;
      currentScene = scene;
      if (changed || running) applyLevels(rampSec);
    },
    triggerRaindrop: (time, intensity = 0.5) => {
      if (!running || currentWeather !== 'rain') return;
      const note = RAIN_DROP_NOTES[dropCursor++ % RAIN_DROP_NOTES.length];
      const safeT = Math.max(time, Tone.getContext().currentTime + 0.004);
      try {
        dropSynth.triggerAttackRelease(note, '32n', safeT, Math.min(0.65, Math.max(0.12, intensity * 0.45)));
      } catch { /* ignore transient Web Audio clock jitter */ }
    },
    dispose: () => {
      if (running) {
        running = false;
        const t = nextMonotonicTime();
        try {
          rainNoiseA.stop(t); snowNoise.stop(t); breezeNoise.stop(t);
          rainLfo.stop(t); snowLfo.stop(t); breezeLfo.stop(t);
        } catch { /* ignore */ }
      }
      for (const n of disposable) {
        try { n.dispose(); } catch { /* ignore */ }
      }
    }
  };
}
