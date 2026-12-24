import type { SeasonKind, TimePeriod } from '../data/types';

export type WeatherKind = 'clear' | 'rain' | 'snow';
export type WeatherOverride = 'auto' | WeatherKind;

export interface ClockState { offsetMinutes: number; dayOffset: number; }

export interface GameTimeInfo {
  year: number;
  month: number;
  day: number;
  /** 0 = Sunday .. 6 = Saturday (calendar date) */
  dayOfWeek: number;
  /** 0 = Sunday .. 6 = Saturday anchored to the 05:00 AM island day boundary */
  islandDayOfWeek: number;
  hour: number;
  minute: number;
  timeOfDayHours: number;
  /** Calendar date YYYY-MM-DD */
  dayKey: string;
  /** 05:00 AM island day key (00:00–04:59 belongs to the previous island day!) */
  islandDayKey: string;
  /** Sunday 05:00 AM anchor date YYYY-MM-DD identifying the active island week */
  weekKey: string;
  season: SeasonKind;
  /** True between 05:00 and 11:59 (market AM window & Sunday Biscuit vendor hours) */
  isAm: boolean;
  formattedTime: string;
  formattedDate: string;
  period: TimePeriod;
}

export type WorldClockEventType = 'onHourChange' | 'onDailyReset' | 'onWeekStart' | 'onSeasonChange';

export interface WorldClockEvent {
  type: WorldClockEventType;
  time: GameTimeInfo;
  prevTime: GameTimeInfo | null;
}

export type WorldClockListener = (ev: WorldClockEvent) => void;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');
const fmtDateKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const DAILY_RESET_HOUR = 5;

export const createDefaultClock = (): ClockState => ({ offsetMinutes: 0, dayOffset: 0 });

export function getSeasonForMonth(month: number): SeasonKind {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export function getTimePeriod(hour: number): TimePeriod {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night';
}

export function getGameTime(clock: ClockState, nowMs = Date.now()): GameTimeInfo {
  const effectiveMs = nowMs + clock.offsetMinutes * 60_000 + clock.dayOffset * 86_400_000;
  const d = new Date(effectiveMs);
  const year = d.getFullYear(), month = d.getMonth() + 1, day = d.getDate();
  const dayOfWeek = d.getDay();
  const hour = d.getHours(), minute = d.getMinutes();
  const h12 = hour % 12 || 12;

  // 05:00 AM island day boundary: subtract 5 hours so 00:00–04:59 stays on the preceding island day
  const islandDate = new Date(effectiveMs - DAILY_RESET_HOUR * 3_600_000);
  const islandDayKey = fmtDateKey(islandDate);
  const islandDayOfWeek = islandDate.getDay();
  const sundayAnchor = new Date(islandDate.getTime() - islandDayOfWeek * 86_400_000);
  const weekKey = fmtDateKey(sundayAnchor);

  return {
    year,
    month,
    day,
    dayOfWeek,
    islandDayOfWeek,
    hour,
    minute,
    timeOfDayHours: hour + minute / 60 + d.getSeconds() / 3600,
    dayKey: fmtDateKey(d),
    islandDayKey,
    weekKey,
    season: getSeasonForMonth(month),
    isAm: hour >= DAILY_RESET_HOUR && hour < 12,
    formattedTime: `${h12}:${pad2(minute)} ${hour < 12 ? 'AM' : 'PM'}`,
    formattedDate: `${MONTHS[month - 1]} ${day}, ${year}`,
    period: getTimePeriod(hour)
  };
}

export const fastForwardMinutes = (c: ClockState, mins: number): ClockState => ({ ...c, offsetMinutes: c.offsetMinutes + mins });
export const advanceHours = (c: ClockState, hours: number): ClockState => fastForwardMinutes(c, Math.round(hours * 60));
export const advanceDays = (c: ClockState, days: number): ClockState => ({ ...c, dayOffset: c.dayOffset + days });

export function setTimeOfDayHour(clock: ClockState, targetHour: number, nowMs = Date.now()): ClockState {
  const cur = getGameTime(clock, nowMs);
  let diff = ((((targetHour % 24) + 24) % 24) * 60) - (cur.hour * 60 + cur.minute);
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return { ...clock, offsetMinutes: clock.offsetMinutes + diff };
}

/**
 * Pure decoupled WorldClock service that observes `ClockState` transitions and emits:
 * - `onHourChange`
 * - `onDailyReset` (05:00 AM boundary)
 * - `onWeekStart` (Sunday 05:00 AM boundary)
 * - `onSeasonChange`
 */
export class WorldClock {
  private lastInfo: GameTimeInfo | null = null;
  private listeners = new Map<WorldClockEventType, Set<WorldClockListener>>();

  constructor(initialClock?: ClockState, nowMs = Date.now()) {
    if (initialClock) {
      this.lastInfo = getGameTime(initialClock, nowMs);
    }
  }

  public on(type: WorldClockEventType, fn: WorldClockListener): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
    return () => { set?.delete(fn); };
  }

  public syncBaseline(clock: ClockState, nowMs = Date.now()): GameTimeInfo {
    this.lastInfo = getGameTime(clock, nowMs);
    return this.lastInfo;
  }

  public tick(clock: ClockState, nowMs = Date.now()): WorldClockEvent[] {
    const next = getGameTime(clock, nowMs);
    const prev = this.lastInfo;
    this.lastInfo = next;
    if (!prev) return [];

    const emitted: WorldClockEvent[] = [];
    const emit = (type: WorldClockEventType) => {
      const ev: WorldClockEvent = { type, time: next, prevTime: prev };
      emitted.push(ev);
      const set = this.listeners.get(type);
      if (set) {
        for (const fn of set) fn(ev);
      }
    };

    if (next.hour !== prev.hour || next.dayKey !== prev.dayKey) {
      emit('onHourChange');
    }
    if (next.islandDayKey !== prev.islandDayKey) {
      emit('onDailyReset');
    }
    if (next.weekKey !== prev.weekKey) {
      emit('onWeekStart');
    }
    if (next.season !== prev.season) {
      emit('onSeasonChange');
    }
    return emitted;
  }

  public getLastTime(): GameTimeInfo | null {
    return this.lastInfo;
  }
}

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickSeeded<T>(items: readonly T[], count: number, seedKey: string): T[] {
  const rng = createSeededRng(hashString(seedKey));
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length > 0) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

/**
 * Deterministic 3-hour dynamic island weather generator (Clear / Rain / Snow) with optional manual override.
 * Winter months (Dec–Feb) gently favor cozy snow flurries; warmer months favor breezy showers & sunshine!
 */
export function getDynamicWeather(time: GameTimeInfo, override: WeatherOverride = 'auto'): WeatherKind {
  if (override !== 'auto') return override;
  const block = Math.floor(time.hour / 3);
  const r = (hashString(`${time.dayKey}|w|${block}`) % 1000) / 1000;
  if (time.season === 'winter') {
    return r < 0.42 ? 'clear' : r < 0.92 ? 'snow' : 'rain';
  }
  if (time.season === 'spring') {
    return r < 0.66 ? 'clear' : 'rain';
  }
  if (time.season === 'autumn') {
    return r < 0.70 ? 'clear' : r < 0.94 ? 'rain' : 'snow';
  }
  return r < 0.74 ? 'clear' : 'rain';
}
