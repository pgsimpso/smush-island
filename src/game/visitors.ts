import { ART_PIECES, ART_PIECES_BY_ID } from '../data/art';
import { WEEKLY_VISITOR_POOL, VISITORS_BY_ID, type VisitorDef } from '../data/visitors';
import { createSeededRng, hashString, type GameTimeInfo } from './clock';

export interface ArtOfferSlot {
  slotIndex: number;
  artId: string;
  isGenuine: boolean;
  bought: boolean;
}

export interface VisitorScheduleState {
  weekKey: string;
  /** Map of dayOfWeek (1..6) -> visitorId, guaranteeing NO repeats within the same week! */
  weeklyPlan: Record<number, string>;
  /** Visitor IDs visited in the previous week (lower priority next week so unvisited NPCs go first!) */
  lastWeekVisitedIds: string[];
  /** Current active islandDayKey */
  activeDayKey: string;
  activeVisitorId: string | null;
  forcedVisitorId: string | null;
  /** Finn's daily 4-slot art lineup (always includes >= 1 genuine masterpiece!) */
  artOffers: ArtOfferSlot[];
  /** Capt. Barnacle's beach quest state */
  sailorQuestAccepted: boolean;
  sailorGearsFound: number;
  sailorQuestRewarded: boolean;
  /** Luna's daily celestial DIY claimed */
  stargazerGiftedToday: boolean;
  /** Pippa's daily plush commission claimed */
  sculptorCommissionedToday: boolean;
  /** K.K. Snort Saturday concert record claimed this week */
  concertClaimedWeekKey: string | null;
}

export function buildWeeklyVisitorPlan(weekKey: string, lastWeekVisitedIds: readonly string[]): Record<number, string> {
  const rng = createSeededRng(hashString(`visitor_week_${weekKey}`));
  const unvisited = WEEKLY_VISITOR_POOL.filter((v) => !lastWeekVisitedIds.includes(v.id)).map((v) => v.id);
  const visitedPrev = WEEKLY_VISITOR_POOL.filter((v) => lastWeekVisitedIds.includes(v.id)).map((v) => v.id);

  const shuffle = (arr: string[]) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // Prioritize unvisited visitors first, then remaining pool — ZERO repeats within the same week!
  // Schedule across Mon–Fri (1..5) so Saturday evening K.K. Snort concerts never evict a daytime visitor!
  const orderedPool = [...shuffle(unvisited), ...shuffle(visitedPrev)];
  const plan: Record<number, string> = {};
  const days = shuffle(['1', '2', '3', '4', '5']).map(Number);
  for (let i = 0; i < Math.min(orderedPool.length, days.length); i++) {
    plan[days[i]] = orderedPool[i];
  }
  return plan;
}

export function generateDailyArtOffers(dayKey: string): ArtOfferSlot[] {
  const rng = createSeededRng(hashString(`art_offers_${dayKey}`));
  const pool = [...ART_PIECES];
  const chosen: typeof pool = [];
  while (chosen.length < 4 && pool.length > 0) {
    chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  const guaranteedRealIdx = Math.floor(rng() * chosen.length);
  return chosen.map((art, i) => ({
    slotIndex: i,
    artId: art.id,
    isGenuine: i === guaranteedRealIdx || rng() < 0.25,
    bought: false
  }));
}

export function resolveActiveVisitorForTime(
  sched: VisitorScheduleState,
  time: Pick<GameTimeInfo, 'dayOfWeek' | 'hour' | 'isAm'> & { islandDayOfWeek?: number },
  islandStarRating: number
): VisitorDef | null {
  if (sched.forcedVisitorId && VISITORS_BY_ID[sched.forcedVisitorId]) {
    return VISITORS_BY_ID[sched.forcedVisitorId];
  }
  const dow = time.islandDayOfWeek ?? time.dayOfWeek;
  // Sunday morning (05:00–12:00): Truffle's Biscuit Market!
  if (dow === 0 && time.isAm) {
    return VISITORS_BY_ID.visitor_truffle_biscuits ?? null;
  }
  // Saturday evening (18:00–04:59 on Saturday's island day) once 3-Star Island Rating is reached: K.K. Snort Live Concert!
  if (dow === 6 && (time.hour >= 18 || time.hour < 5) && islandStarRating >= 3) {
    return VISITORS_BY_ID.visitor_kk_snort ?? null;
  }
  const plannedId = sched.weeklyPlan[dow];
  return plannedId ? (VISITORS_BY_ID[plannedId] ?? null) : null;
}

export function createInitialVisitorSchedule(
  time: Pick<GameTimeInfo, 'islandDayKey' | 'weekKey' | 'dayOfWeek' | 'hour' | 'isAm'> & { islandDayOfWeek?: number }
): VisitorScheduleState {
  const weeklyPlan = buildWeeklyVisitorPlan(time.weekKey, []);
  const dow = time.islandDayOfWeek ?? time.dayOfWeek;
  // Guarantee a lively visitor on the player's very first Mon–Fri day by swapping an existing day (never duplicating Finn!)
  if (dow >= 1 && dow <= 5 && !weeklyPlan[dow]) {
    const donorDay = Object.keys(weeklyPlan).map(Number).find((d) => d !== dow);
    if (donorDay !== undefined) {
      weeklyPlan[dow] = weeklyPlan[donorDay];
      delete weeklyPlan[donorDay];
    }
  }
  const sched: VisitorScheduleState = {
    weekKey: time.weekKey,
    weeklyPlan,
    lastWeekVisitedIds: [],
    activeDayKey: time.islandDayKey,
    activeVisitorId: null,
    forcedVisitorId: null,
    artOffers: generateDailyArtOffers(time.islandDayKey),
    sailorQuestAccepted: false,
    sailorGearsFound: 0,
    sailorQuestRewarded: false,
    stargazerGiftedToday: false,
    sculptorCommissionedToday: false,
    concertClaimedWeekKey: null
  };
  sched.activeVisitorId = resolveActiveVisitorForTime(sched, time, 1)?.id ?? null;
  return sched;
}

export function refreshVisitorScheduleForDay(
  sched: VisitorScheduleState,
  time: Pick<GameTimeInfo, 'islandDayKey' | 'weekKey' | 'dayOfWeek' | 'hour' | 'isAm'> & { islandDayOfWeek?: number },
  islandStarRating: number
): void {
  if (sched.weekKey !== time.weekKey) {
    sched.lastWeekVisitedIds = Object.values(sched.weeklyPlan);
    sched.weekKey = time.weekKey;
    sched.weeklyPlan = buildWeeklyVisitorPlan(time.weekKey, sched.lastWeekVisitedIds);
  }
  sched.activeDayKey = time.islandDayKey;
  sched.forcedVisitorId = null;
  sched.artOffers = generateDailyArtOffers(time.islandDayKey);
  sched.sailorQuestAccepted = false;
  sched.sailorGearsFound = 0;
  sched.sailorQuestRewarded = false;
  sched.stargazerGiftedToday = false;
  sched.sculptorCommissionedToday = false;
  sched.activeVisitorId = resolveActiveVisitorForTime(sched, time, islandStarRating)?.id ?? null;
}

export function inspectArtOffer(offer: ArtOfferSlot): { name: string; clue: string; buyPrice: number } | null {
  const def = ART_PIECES_BY_ID[offer.artId];
  if (!def) return null;
  return {
    name: def.name,
    clue: offer.isGenuine ? def.genuineClue : def.fakeClue,
    buyPrice: def.buyPrice
  };
}

export function sanitizeVisitorScheduleState(
  raw: unknown,
  time: Pick<GameTimeInfo, 'islandDayKey' | 'weekKey' | 'dayOfWeek' | 'hour' | 'isAm'> & { islandDayOfWeek?: number },
  islandStarRating = 1
): VisitorScheduleState {
  const base = createInitialVisitorSchedule(time);
  if (!raw || typeof raw !== 'object') {
    base.activeVisitorId = resolveActiveVisitorForTime(base, time, islandStarRating)?.id ?? null;
    return base;
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.weekKey === 'string') base.weekKey = r.weekKey;
  if (r.weeklyPlan && typeof r.weeklyPlan === 'object') {
    const cleanPlan: Record<number, string> = {};
    for (const [k, v] of Object.entries(r.weeklyPlan as Record<string, unknown>)) {
      const dayNum = Number(k);
      if (dayNum >= 1 && dayNum <= 6 && typeof v === 'string' && VISITORS_BY_ID[v]) {
        cleanPlan[dayNum] = v;
      }
    }
    if (Object.keys(cleanPlan).length > 0) base.weeklyPlan = cleanPlan;
  }
  if (Array.isArray(r.lastWeekVisitedIds)) {
    base.lastWeekVisitedIds = r.lastWeekVisitedIds.filter((x): x is string => typeof x === 'string' && Boolean(VISITORS_BY_ID[x]));
  }
  if (typeof r.activeDayKey === 'string') base.activeDayKey = r.activeDayKey;
  if (typeof r.forcedVisitorId === 'string' && VISITORS_BY_ID[r.forcedVisitorId]) base.forcedVisitorId = r.forcedVisitorId;
  if (Array.isArray(r.artOffers) && r.artOffers.length > 0) {
    base.artOffers = (r.artOffers as ArtOfferSlot[])
      .filter((a) => a && typeof a.artId === 'string' && Boolean(ART_PIECES_BY_ID[a.artId]))
      .map((a, idx) => ({ slotIndex: idx, artId: a.artId, isGenuine: Boolean(a.isGenuine), bought: Boolean(a.bought) }));
  }
  base.sailorQuestAccepted = Boolean(r.sailorQuestAccepted);
  base.sailorGearsFound = typeof r.sailorGearsFound === 'number' && Number.isFinite(r.sailorGearsFound)
    ? Math.max(0, Math.min(3, Math.floor(r.sailorGearsFound)))
    : 0;
  base.sailorQuestRewarded = Boolean(r.sailorQuestRewarded);
  base.stargazerGiftedToday = Boolean(r.stargazerGiftedToday);
  base.sculptorCommissionedToday = Boolean(r.sculptorCommissionedToday);
  if (typeof r.concertClaimedWeekKey === 'string') base.concertClaimedWeekKey = r.concertClaimedWeekKey;
  base.activeVisitorId = resolveActiveVisitorForTime(base, time, islandStarRating)?.id ?? null;
  return base;
}
