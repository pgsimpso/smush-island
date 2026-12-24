import * as Tone from 'tone';
import { computeEffectiveMix, getArrangementForHour, type EffectiveMixParameters } from './hourlySchedule';
import { createProceduralInstrumentRack, type ProceduralInstrumentRack } from './instruments';
import {
  buildProgression,
  getBossaGuitarPattern,
  getChordAtStep,
  midiToNoteName,
  realizeMotifForCycle
} from './theory';
import type {
  ChordSlot,
  HourlyArrangement,
  MusicEngineSnapshot,
  SceneAudioContext,
  ScheduledMelodyNote,
  WeatherType
} from './types';
import { createWeatherAmbience, type WeatherAmbienceHandle } from './weatherAmbience';

const STEPS_PER_BAR = 16;
const STEPS_PER_CYCLE = 128; // 8-bar cohesive jazz phrase

/**
 * Modular, zero-asset Tone.js Procedural Music Engine for Smush Island!
 *
 * Synthesizes breezy Animal Crossing: New Horizons-style acoustic bossa nova & lounge jazz:
 * - Cohesive 8-bar "Smush Island" signature leitmotif that organically adapts across all 24 hours
 * - Smoothly voice-led jazz chord progressions (`Imaj9`, `IVmaj9 → iv6 → iii7 → VI7b9 → ii9 → V13`)
 * - 100% procedural Tone.js instruments (nylon bossa guitar, Rhodes electric piano, upright bass,
 *   expressive flute/whistle, wooden marimba, starlight celesta, brushed bossa percussion)
 * - Seamless, click-free bar-aligned transitions for 24-hour time-of-day, Rain/Snow weather, and indoor rooms!
 */
export class MusicEngine {
  private outputGain: Tone.Gain | null = null;
  private rack: ProceduralInstrumentRack | null = null;
  private ambience: WeatherAmbienceHandle | null = null;
  private loopEventId: number | null = null;

  private started = false;
  private starting = false;
  private playing = false;
  private disposed = false;
  private muted = false;
  private volume = 0.72;

  private currentHour = 12;
  private realHour = 12;
  private recordOverrideHour: number | null = null;
  private currentWeather: WeatherType = 'clear';
  private currentScene: SceneAudioContext = 'island';

  private arrangement: HourlyArrangement = getArrangementForHour(12);
  private effectiveMix: EffectiveMixParameters = computeEffectiveMix(this.arrangement, 'clear', 'island');
  private progression: ChordSlot[] = buildProgression(this.arrangement.progressionId, this.arrangement.keyRoot);
  private motifNotes: ScheduledMelodyNote[] = realizeMotifForCycle(
    this.arrangement.motifVariation,
    this.arrangement.keyRoot,
    this.progression,
    0
  );
  private motifByStep = new Map<number, ScheduledMelodyNote[]>();

  /** Queued smooth bar-boundary hour transition (prevents abrupt harmonic cuts!) */
  private pendingArrangement: HourlyArrangement | null = null;
  private playChimeOnSwap = false;

  private step16 = 0;
  private cycleIndex = 0;
  private currentChordSymbol = this.progression[0]?.symbol ?? 'Fmaj9';
  private rngSeed = 20261225;
  private lastVoiceTime = new Map<string, number>();

  constructor(initialHour = 12, initialWeather: WeatherType = 'clear', initialScene: SceneAudioContext = 'island') {
    this.currentHour = ((Math.floor(initialHour) % 24) + 24) % 24;
    this.realHour = this.currentHour;
    this.currentWeather = initialWeather;
    this.currentScene = initialScene;
    this.arrangement = getArrangementForHour(this.currentHour);
    this.effectiveMix = computeEffectiveMix(this.arrangement, this.currentWeather, this.currentScene);
    this.rebuildHarmonyAndMotif(this.arrangement, 0);
  }

  private nextRand(): number {
    this.rngSeed = (Math.imul(this.rngSeed, 1664525) + 1013904223) >>> 0;
    return this.rngSeed / 4294967296;
  }

  private rebuildHarmonyAndMotif(arr: HourlyArrangement, cycle: number): void {
    this.progression = buildProgression(arr.progressionId, arr.keyRoot);
    this.motifNotes = realizeMotifForCycle(arr.motifVariation, arr.keyRoot, this.progression, cycle);
    this.motifByStep.clear();
    for (const n of this.motifNotes) {
      let list = this.motifByStep.get(n.step16);
      if (!list) {
        list = [];
        this.motifByStep.set(n.step16, list);
      }
      list.push(n);
    }
    this.currentChordSymbol = getChordAtStep(this.progression, this.step16).symbol;
  }

  /**
   * Lazily initializes Tone.js Web Audio nodes and begins playback safely on first user gesture.
   * Safe to call multiple times; never throws if Web Audio is blocked before gesture.
   */
  public async ensureStarted(): Promise<boolean> {
    if (this.started) {
      const ctx = Tone.getContext();
      if (ctx.state !== 'running') {
        try { await Tone.start(); } catch { return false; }
      }
      if (!this.playing) this.resumePlayback();
      return true;
    }
    if (this.starting) return false;
    // Outside a real DOM user gesture (e.g. gamepad polling in rAF), Tone.start() can stay pending forever in Chrome;
    // bail cleanly before setting `starting = true` if the page hasn't received user activation yet!
    const ua = typeof navigator !== 'undefined' ? (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean; isActive?: boolean } }).userActivation : undefined;
    if (ua && !ua.hasBeenActive && !ua.isActive && Tone.getContext().state !== 'running') {
      return false;
    }
    this.starting = true;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    try {
      await Promise.race([
        Tone.start(),
        new Promise<void>((_, rej) => {
          timeoutId = setTimeout(() => rej(new Error('audio_start_timeout')), 1500);
        })
      ]);
      if (this.disposed || Tone.getContext().state !== 'running') return false;
      this.buildAudioGraph();
      this.started = true;
      this.resumePlayback();
      return true;
    } catch {
      return false;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      this.starting = false;
    }
  }

  private buildAudioGraph(): void {
    if (this.rack) return;
    const dest = Tone.getDestination();
    this.outputGain = new Tone.Gain(this.muted ? 0 : this.volume).connect(dest);
    this.rack = createProceduralInstrumentRack(this.outputGain);
    this.ambience = createWeatherAmbience(this.outputGain);

    // Apply initial mix immediately
    this.applyEffectiveMixToAudio(0.4);
    this.ambience.setTarget(this.currentWeather, this.currentScene, 1.2);

    const transport = Tone.getTransport();
    transport.bpm.value = this.effectiveMix.bpm;
    transport.swing = this.arrangement.swing;
    transport.swingSubdivision = '16n';

    this.loopEventId = transport.scheduleRepeat((time) => {
      this.onSixteenthStep(time);
    }, '16n');
  }

  private resumePlayback(): void {
    if (!this.started || this.playing) return;
    this.playing = true;
    this.ambience?.start();
    const transport = Tone.getTransport();
    if (transport.state !== 'started') {
      transport.start('+0.05');
    }
    this.outputGain?.gain.rampTo(this.muted ? 0 : this.volume, 1.1);
  }

  public pause(): void {
    if (!this.started || !this.playing) return;
    this.playing = false;
    this.outputGain?.gain.rampTo(0, 0.35);
    this.ambience?.stop();
    Tone.getTransport().pause();
  }

  public setMuted(muted: boolean): boolean {
    this.muted = muted;
    if (this.outputGain) {
      this.outputGain.gain.rampTo(this.muted ? 0 : this.volume, 0.25);
    }
    return this.muted;
  }

  public toggleMute(): boolean {
    return this.setMuted(!this.muted);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.outputGain && !this.muted) {
      this.outputGain.gain.rampTo(this.volume, 0.2);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  /**
   * Smoothly transitions across the 24-hour Animal Crossing hourly cycle!
   * Ramps tempo, stems, filter, and reverb smoothly over ~2.8s and switches key/chords
   * cleanly at the next musical bar boundary (with an optional gentle hourly town-chime!).
   */
  public setTimeOfDay(hourFloat: number, chimeOnChange = true): void {
    const nextReal = ((Math.floor(hourFloat) % 24) + 24) % 24;
    this.realHour = nextReal;
    if (this.recordOverrideHour !== null) return;
    this.applyArrangementHour(nextReal, chimeOnChange);
  }

  /** Smoothly spins a collectible K.K. Snort Felt Vinyl Record arrangement (or restores live 24-hour clock when `null`). */
  public setRecordOverride(arrangementHour: number | null): void {
    const norm = arrangementHour === null ? null : ((Math.floor(arrangementHour) % 24) + 24) % 24;
    if (norm === this.recordOverrideHour) return;
    this.recordOverrideHour = norm;
    this.applyArrangementHour(norm ?? this.realHour, false);
  }

  public getRecordOverrideHour(): number | null {
    return this.recordOverrideHour;
  }

  private applyArrangementHour(nextHour: number, chimeOnChange: boolean): void {
    if (nextHour === this.currentHour) return;

    this.currentHour = nextHour;
    const nextArr = getArrangementForHour(nextHour);

    if (!this.started || !this.playing) {
      this.arrangement = nextArr;
      this.pendingArrangement = null;
      this.effectiveMix = computeEffectiveMix(nextArr, this.currentWeather, this.currentScene);
      this.rebuildHarmonyAndMotif(nextArr, this.cycleIndex);
      if (this.started) this.applyEffectiveMixToAudio(0.8);
      return;
    }

    // Queue seamless bar-boundary harmonic pivot + begin smooth crossfade immediately!
    this.pendingArrangement = nextArr;
    this.playChimeOnSwap = chimeOnChange;
    this.effectiveMix = computeEffectiveMix(nextArr, this.currentWeather, this.currentScene);
    this.applyEffectiveMixToAudio(2.8);
  }

  /**
   * Smoothly morphs the soundtrack & procedural weather bed between Clear, Rain, and Snow
   * with zero clicks or restarts!
   */
  public setWeather(weather: WeatherType): void {
    if (weather === this.currentWeather) return;
    this.currentWeather = weather;
    const activeArr = this.pendingArrangement ?? this.arrangement;
    this.effectiveMix = computeEffectiveMix(activeArr, this.currentWeather, this.currentScene);
    if (this.started) {
      this.applyEffectiveMixToAudio(2.4);
      this.ambience?.setTarget(this.currentWeather, this.currentScene, 2.4);
    }
  }

  /**
   * Smoothly adapts indoor/outdoor acoustics (cozy muffled roof during rain/snow, boutique bounce
   * in Smush Mart, resonant serenity in Smush Museum).
   */
  public setScene(scene: SceneAudioContext): void {
    if (scene === this.currentScene) return;
    this.currentScene = scene;
    const activeArr = this.pendingArrangement ?? this.arrangement;
    this.effectiveMix = computeEffectiveMix(activeArr, this.currentWeather, this.currentScene);
    if (this.started) {
      this.applyEffectiveMixToAudio(1.4);
      this.ambience?.setTarget(this.currentWeather, this.currentScene, 1.4);
    }
  }

  private applyEffectiveMixToAudio(rampSec: number): void {
    if (!this.rack) return;
    const mix = this.effectiveMix;
    const arr = this.pendingArrangement ?? this.arrangement;
    this.rack.applyStemMix(mix.stemMix, rampSec);
    this.rack.applyAtmosphere(mix.filterCutoffHz, mix.reverbWet, mix.delayWet, rampSec);
    const transport = Tone.getTransport();
    transport.bpm.rampTo(mix.bpm, Math.max(0.5, rampSec));
    transport.swing = arr.swing;
  }

  private safeVoiceTime(key: string, reqTime: number): number {
    const nowFloor = Tone.getContext().currentTime + 0.004;
    const prev = this.lastVoiceTime.get(key) ?? -1;
    const next = Math.max(reqTime, nowFloor, prev + 0.002);
    this.lastVoiceTime.set(key, next);
    return next;
  }

  /**
   * Plays a gentle 4-note Animal Crossing-style hourly town-clock bell chime on hour changes!
   */
  private triggerHourlyChime(time: number, arr: HourlyArrangement): void {
    if (!this.rack) return;
    const prog = buildProgression(arr.progressionId, arr.keyRoot);
    const homeChord = prog[0];
    if (!homeChord) return;
    const baseT = Math.max(time, Tone.getContext().currentTime + 0.004);
    const chimeNotes = [
      midiToNoteName(homeChord.voicingMidi[0] + 12),
      midiToNoteName(homeChord.voicingMidi[2] + 12),
      midiToNoteName(homeChord.voicingMidi[3] + 12),
      midiToNoteName(homeChord.voicingMidi[1] + 24)
    ];
    chimeNotes.forEach((note, idx) => {
      try {
        this.rack?.celesta.triggerAttackRelease(note, '4n', baseT + idx * 0.24, 0.42 - idx * 0.04);
      } catch { /* ignore transient Web Audio clock jitter */ }
    });
  }

  /**
   * Core 16th-note musical step scheduler (tightly sample-accurate via Web Audio `time`!).
   */
  private onSixteenthStep(time: number): void {
    if (this.disposed || !this.rack) return;
    try {
      const ctxNow = Tone.getContext().currentTime;
      const isOverdueCatchup = !Number.isFinite(time) || time < ctxNow - 0.12;

      // Execute queued hour transition cleanly on bar downbeat (stepInBar === 0)!
      if (this.step16 % STEPS_PER_BAR === 0 && this.pendingArrangement) {
        const nextArr = this.pendingArrangement;
        this.pendingArrangement = null;
        this.arrangement = nextArr;
        this.step16 = 0;
        this.cycleIndex = 0;
        this.rebuildHarmonyAndMotif(nextArr, 0);
        if (this.playChimeOnSwap && !isOverdueCatchup) {
          this.playChimeOnSwap = false;
          this.triggerHourlyChime(time, nextArr);
        } else {
          this.playChimeOnSwap = false;
        }
      }

      // Drop stale catch-up audio bursts when the main thread stalled >120ms (prevents Tone.js identical-time errors!)
      if (isOverdueCatchup) {
        this.step16++;
        if (this.step16 >= STEPS_PER_CYCLE) {
          this.step16 = 0;
          this.cycleIndex++;
        }
        return;
      }

      // Regenerate subtle phrase evolution at the start of every new 8-bar cycle
      if (this.step16 === 0 && this.cycleIndex > 0) {
        this.rebuildHarmonyAndMotif(this.arrangement, this.cycleIndex);
      }

      const stepInBar = this.step16 % STEPS_PER_BAR;
      const barIndex = Math.floor(this.step16 / STEPS_PER_BAR);
      const baseTime = Math.max(time, ctxNow + 0.004);

      const chord = getChordAtStep(this.progression, this.step16);
      this.currentChordSymbol = chord.symbol;
      const nextChord = getChordAtStep(this.progression, (this.step16 + 4) % STEPS_PER_CYCLE);
      const stepSec = 60 / Math.max(50, this.effectiveMix.bpm) / 4;
      const groove = this.arrangement.grooveStyle;

      // 1. Acoustic Nylon Bossa Guitar Comping (finger-rolled chord strums!)
      if (this.effectiveMix.stemMix.nylon > 0.04) {
        const pattern = getBossaGuitarPattern(barIndex, groove);
        for (const hit of pattern) {
          if (hit.stepInBar !== stepInBar) continue;
          const durSec = Math.max(0.12, hit.duration16 * stepSec * 0.92);
          const humanVel = hit.velocity * (0.92 + this.nextRand() * 0.14);

          if (hit.kind === 'arp_top') {
            const topNote = chord.voicingNotes[chord.voicingNotes.length - 1];
            const midNote = chord.voicingNotes[Math.max(0, chord.voicingNotes.length - 2)];
            this.rack.nylonGuitar.triggerAttackRelease(midNote, durSec, baseTime, humanVel * 0.85);
            this.rack.nylonGuitar.triggerAttackRelease(topNote, durSec, baseTime + 0.018, humanVel);
          } else {
            // Schedule thumb bass BEFORE staggered chord notes so timestamps stay strictly monotonic!
            if (hit.kind === 'thumb_and_chord') {
              this.rack.nylonGuitar.triggerAttackRelease(
                midiToNoteName(chord.bassRootMidi + 12),
                durSec * 1.15,
                baseTime,
                humanVel * 0.78
              );
            }
            const notes = hit.kind === 'soft_chord' ? chord.voicingNotes.slice(0, 3) : chord.voicingNotes;
            for (let i = 0; i < notes.length; i++) {
              this.rack.nylonGuitar.triggerAttackRelease(
                notes[i],
                durSec,
                baseTime + (i + (hit.kind === 'thumb_and_chord' ? 1 : 0)) * 0.008,
                humanVel * (0.86 + i * 0.04)
              );
            }
          }
        }
      }

      // 2. Lush Rhodes Electric Piano Pad/Comping (enters cleanly on chord changes + gentle bar-3 swell)
      if (this.effectiveMix.stemMix.rhodes > 0.04) {
        const isChordStart = this.step16 === chord.startStep16;
        const isWarmBreath = groove === 'lounge_brush' && stepInBar === 10 && chord.durationStep16 >= 16;
        if (isChordStart || isWarmBreath) {
          const durSec = isChordStart
            ? Math.max(0.45, chord.durationStep16 * stepSec * 0.94)
            : Math.max(0.35, 6 * stepSec);
          const vel = (isChordStart ? 0.46 : 0.30) * (0.94 + this.nextRand() * 0.12);
          chord.voicingNotes.forEach((n, i) => {
            this.rack?.rhodesPiano.triggerAttackRelease(n, durSec, baseTime + i * 0.014, vel);
          });
        }
      }

      // 3. Upright Acoustic Bass (strictly monotonic voice scheduling)
      if (this.effectiveMix.stemMix.bass > 0.04) {
        const isChordStart = this.step16 === chord.startStep16;
        if (isChordStart) {
          this.rack.uprightBass.triggerAttackRelease(
            midiToNoteName(chord.bassRootMidi),
            Math.max(0.22, 5.5 * stepSec),
            this.safeVoiceTime('bass', baseTime),
            0.74
          );
        } else if (groove !== 'ambient_pulse' && stepInBar === 6 && chord.durationStep16 >= 16) {
          this.rack.uprightBass.triggerAttackRelease(
            midiToNoteName(chord.bassFifthMidi),
            Math.max(0.14, 1.8 * stepSec),
            this.safeVoiceTime('bass', baseTime),
            0.46
          );
        } else if (groove !== 'ambient_pulse' && stepInBar === 8 && chord.durationStep16 >= 16) {
          this.rack.uprightBass.triggerAttackRelease(
            midiToNoteName(chord.bassFifthMidi),
            Math.max(0.20, 4.5 * stepSec),
            this.safeVoiceTime('bass', baseTime),
            0.64
          );
        } else if ((groove === 'bossa' || groove === 'lounge_brush') && stepInBar === 14 && chord.durationStep16 >= 16) {
          const approachMidi = nextChord.bassRootMidi > chord.bassRootMidi
            ? nextChord.bassRootMidi - 1
            : nextChord.bassRootMidi + 1;
          this.rack.uprightBass.triggerAttackRelease(
            midiToNoteName(approachMidi),
            Math.max(0.12, 1.8 * stepSec),
            this.safeVoiceTime('bass', baseTime),
            0.50
          );
        }
      }

      // 4. Cohesive "Smush Island" Signature Motif & Counter-Answers!
      const eventsAtStep = this.motifByStep.get(this.step16);
      if (eventsAtStep && this.effectiveMix.stemMix.lead > 0.04) {
        for (const ev of eventsAtStep) {
          const durSec = Math.max(0.14, ev.duration16 * stepSec * 0.90);
          const vel = ev.velocity * (0.93 + this.nextRand() * 0.12);

          if (ev.role === 'counter') {
            const counterVoice = this.currentWeather === 'snow' || this.currentHour >= 22 || this.currentHour <= 4
              ? this.rack.celesta
              : this.rack.marimba;
            counterVoice.triggerAttackRelease(ev.note, durSec, baseTime, vel * 0.85);
            continue;
          }

          const leadVoice = this.arrangement.leadVoice;
          const triggerLead = (noteName: string, dur: number, t: number, v: number) => {
            if (!this.rack) return;
            if (leadVoice === 'flute') {
              this.rack.fluteLead.triggerAttackRelease(noteName, dur, this.safeVoiceTime('flute', t), v);
            } else if (leadVoice === 'whistle') {
              this.rack.whistleLead.triggerAttackRelease(noteName, dur, this.safeVoiceTime('whistle', t), v);
            } else if (leadVoice === 'marimba') {
              this.rack.marimba.triggerAttackRelease(noteName, dur, Math.max(t, baseTime), v);
            } else if (leadVoice === 'celesta') {
              this.rack.celesta.triggerAttackRelease(noteName, dur * 1.3, Math.max(t, baseTime), v);
            } else if (leadVoice === 'rhodes') {
              this.rack.rhodesPiano.triggerAttackRelease(noteName, dur * 1.15, Math.max(t, baseTime + 0.055), v * 0.9);
            } else {
              this.rack.nylonGuitar.triggerAttackRelease(noteName, dur * 1.1, Math.max(t, baseTime + 0.04), v * 0.95);
            }
          };

          if (ev.graceNote && (leadVoice === 'nylon' || leadVoice === 'rhodes' || leadVoice === 'marimba')) {
            triggerLead(ev.graceNote, 0.055, baseTime, vel * 0.55);
            triggerLead(ev.note, durSec, baseTime + 0.045, vel);
          } else {
            triggerLead(ev.note, durSec, baseTime, vel);
          }
        }
      }

      // 5. Dynamic Weather Counter-Voices
      if (this.currentWeather === 'rain') {
        if (stepInBar % 4 === 2 && this.nextRand() < this.effectiveMix.raindropMarimbaChance) {
          const pick = chord.voicingMidi[Math.floor(this.nextRand() * chord.voicingMidi.length)] + 12;
          this.rack.marimba.triggerAttackRelease(midiToNoteName(pick), '16n', baseTime, 0.24 + this.nextRand() * 0.14);
        }
        if (stepInBar % 2 === 1 && this.nextRand() < 0.22) {
          this.ambience?.triggerRaindrop(baseTime + this.nextRand() * stepSec * 0.5, 0.4 + this.nextRand() * 0.5);
        }
      } else if (this.currentWeather === 'snow') {
        if ((stepInBar === 4 || stepInBar === 12) && this.nextRand() < this.effectiveMix.snowCelestaSparkleChance) {
          const highMidi = chord.voicingMidi[chord.voicingMidi.length - 1] + 12;
          this.rack.celesta.triggerAttackRelease(midiToNoteName(highMidi), '8n', baseTime, 0.22 + this.nextRand() * 0.14);
        }
        if ((stepInBar === 2 || stepInBar === 10) && this.effectiveMix.sleighShimmerLevel > 0.05) {
          const bellMidi = chord.voicingMidi[0] + 24;
          this.rack.snowChime.triggerAttackRelease(midiToNoteName(bellMidi), '32n', baseTime, this.effectiveMix.sleighShimmerLevel * 0.55);
        }
      }

      // 6. Feather-Light Acoustic Bossa Nova & Lounge Jazz Percussion
      if (this.effectiveMix.stemMix.percussion > 0.04) {
        this.schedulePercussionStep(baseTime, stepInBar, barIndex, groove);
      }

      // Advance 16th-note clock cleanly across the 8-bar cycle
      this.step16++;
      if (this.step16 >= STEPS_PER_CYCLE) {
        this.step16 = 0;
        this.cycleIndex++;
      }
    } catch {
      // Never allow transient Web Audio scheduling assertions to bubble as fatal pageerrors
      this.step16 = (this.step16 + 1) % STEPS_PER_CYCLE;
    }
  }

  private schedulePercussionStep(
    time: number,
    stepInBar: number,
    barIndex: number,
    groove: HourlyArrangement['grooveStyle']
  ): void {
    if (!this.rack) return;
    const isOddBar = barIndex % 2 === 1;

    // Warm soft Surdo bossa heartbeat (1, &2, 3, &4)
    if (groove === 'bossa' || groove === 'bossa_light') {
      if (stepInBar === 0 || stepInBar === 8) {
        this.rack.surdoKick.triggerAttackRelease('F1', '8n', this.safeVoiceTime('surdo', time), groove === 'bossa' ? 0.55 : 0.42);
      } else if (groove === 'bossa' && (stepInBar === 6 || stepInBar === 14)) {
        this.rack.surdoKick.triggerAttackRelease('F1', '16n', this.safeVoiceTime('surdo', time), 0.30);
      }
    } else if (groove === 'lounge_brush' && (stepInBar === 0 || stepInBar === 10)) {
      this.rack.surdoKick.triggerAttackRelease('E1', '8n', this.safeVoiceTime('surdo', time), stepInBar === 0 ? 0.44 : 0.24);
    }

    // Iconic Bossa Nova 3-2 Rosewood Rim-Click Clave (X . . X . . X . | . . X . X . . .)
    if (groove === 'bossa' || groove === 'bossa_light') {
      const claveHit = isOddBar
        ? (stepInBar === 4 || stepInBar === 10)
        : (stepInBar === 0 || stepInBar === 6 || stepInBar === 12);
      if (claveHit) {
        this.rack.woodClave.triggerAttackRelease('A5', '32n', this.safeVoiceTime('clave', time), groove === 'bossa' ? 0.44 : 0.30);
      }
    } else if (groove === 'lounge_brush' && (stepInBar === 4 || stepInBar === 12)) {
      this.rack.woodClave.triggerAttackRelease('G5', '32n', this.safeVoiceTime('clave', time), 0.28);
    }

    // Velvety 16th-note Brushed Cabasa / Shaker pocket
    if (groove === 'bossa') {
      const vel = stepInBar % 4 === 2 ? 0.36 : stepInBar % 2 === 0 ? 0.22 : 0.14;
      this.rack.brushShaker.triggerAttackRelease('32n', this.safeVoiceTime('shaker', time), vel);
    } else if (groove === 'bossa_light' || groove === 'lounge_brush') {
      if (stepInBar % 2 === 0) {
        const vel = stepInBar % 4 === 2 ? 0.28 : 0.16;
        this.rack.brushShaker.triggerAttackRelease('32n', this.safeVoiceTime('shaker', time), vel);
      }
    } else if (groove === 'waltz_lullaby' && (stepInBar === 4 || stepInBar === 12)) {
      this.rack.brushShaker.triggerAttackRelease('32n', this.safeVoiceTime('shaker', time), 0.14);
    }
  }

  public getState(): MusicEngineSnapshot {
    const active = this.pendingArrangement ?? this.arrangement;
    return {
      started: this.started,
      playing: this.playing,
      muted: this.muted,
      volume: this.volume,
      hour: this.currentHour,
      label: active.label,
      vibe: active.vibe,
      keyRoot: active.keyRoot,
      bpm: active.bpm,
      effectiveBpm: this.effectiveMix.bpm,
      weather: this.currentWeather,
      scene: this.currentScene,
      currentChord: this.currentChordSymbol,
      barIndex: Math.floor(this.step16 / STEPS_PER_BAR),
      motifVariation: active.motifVariation,
      leadVoice: active.leadVoice,
      grooveStyle: active.grooveStyle,
      progressionId: active.progressionId
    };
  }

  public dispose(): void {
    this.disposed = true;
    const transport = Tone.getTransport();
    if (this.loopEventId !== null) {
      transport.clear(this.loopEventId);
      this.loopEventId = null;
    }
    if (this.playing) {
      transport.stop();
      this.playing = false;
    }
    this.ambience?.dispose();
    this.rack?.dispose();
    this.outputGain?.dispose();
    this.ambience = null;
    this.rack = null;
    this.outputGain = null;
    this.started = false;
    this.pendingArrangement = null;
    this.step16 = 0;
    this.lastVoiceTime.clear();
  }
}
