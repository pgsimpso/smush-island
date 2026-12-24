import type { AccessoryId, SeasonKind } from './types';

export interface HolidayDateRange {
  month: number;
  dayStart: number;
  dayEnd: number;
}

export interface HolidayEventDef {
  id: string;
  name: string;
  icon: string;
  month: number;
  dayStart: number;
  dayEnd: number;
  extraRanges?: readonly HolidayDateRange[];
  season: SeasonKind;
  bannerColor: string;
  npcAccessory: AccessoryId;
  plazaAccentHex: string;
  questPrompt: string;
  rewardBells: number;
  rewardMiles: number;
  rewardRecipeId?: string;
  rewardFurnitureId?: string;
}

export const HOLIDAY_EVENTS: readonly HolidayEventDef[] = [
  {
    id: 'spring_blossom_day',
    name: 'Sakura Blossom Picnic',
    icon: '🌸',
    month: 4,
    dayStart: 1,
    dayEnd: 10,
    season: 'spring',
    bannerColor: '#f2a6c2',
    npcAccessory: 'flower_clip',
    plazaAccentHex: '#ffbfd9',
    questPrompt: 'Celebrate Sakura Week! Catch 1 spring critter or greet a friend for a blossom gift.',
    rewardBells: 600,
    rewardMiles: 350,
    rewardRecipeId: 'diy_felt_wall_wreath'
  },
  {
    id: 'bark_o_ween',
    name: 'Spooky Bark-o-ween',
    icon: '🎃',
    month: 10,
    dayStart: 25,
    dayEnd: 31,
    season: 'autumn',
    bannerColor: '#e87e3c',
    npcAccessory: 'witch_hat',
    plazaAccentHex: '#ff9642',
    questPrompt: 'Happy Bark-o-ween! Greet dressed-up neighbors for pumpkin treats & spooky Bells!',
    rewardBells: 800,
    rewardMiles: 400,
    rewardFurnitureId: 'campfire_pit'
  },
  {
    id: 'harvest_biscuit_feast',
    name: 'Harvest Biscuit Feast',
    icon: '🍂',
    month: 11,
    dayStart: 20,
    dayEnd: 28,
    season: 'autumn',
    bannerColor: '#d98841',
    npcAccessory: 'scarf',
    plazaAccentHex: '#f0b865',
    questPrompt: 'Gather island fruits & share warm Biscuit Feast cheer with your neighbors!',
    rewardBells: 750,
    rewardMiles: 400,
    rewardFurnitureId: 'treat_table'
  },
  {
    id: 'winter_gift_exchange',
    name: 'Winter Gift Exchange',
    icon: '🎄',
    month: 12,
    dayStart: 18,
    dayEnd: 29,
    extraRanges: [{ month: 1, dayStart: 1, dayEnd: 5 }],
    season: 'winter',
    bannerColor: '#d94f4f',
    npcAccessory: 'santa_hat',
    plazaAccentHex: '#ffe378',
    questPrompt: 'Merry Gift Exchange! Thank you for not poisoning the cookies this year — claim your Un-Poisoned Holiday Cookie, warm winter DIY, and cozy cheer!',
    rewardBells: 1000,
    rewardMiles: 500,
    rewardRecipeId: 'diy_winter_lantern',
    rewardFurnitureId: 'unpoisoned_holiday_cookie'
  },
  {
    id: 'new_years_countdown',
    name: "New Year's Countdown",
    icon: '🎆',
    month: 12,
    dayStart: 30,
    dayEnd: 31,
    season: 'winter',
    bannerColor: '#6d7de0',
    npcAccessory: 'party_crown',
    plazaAccentHex: '#ffd95e',
    questPrompt: 'Ring in the New Year at the plaza with fireworks & a celebration bonus!',
    rewardBells: 1200,
    rewardMiles: 600,
    rewardFurnitureId: 'fire_hydrant_lamp'
  }
] as const;

export const HOLIDAYS_BY_ID: Record<string, HolidayEventDef> = Object.fromEntries(HOLIDAY_EVENTS.map((h) => [h.id, h]));

export function getActiveHoliday(month: number, day: number, overrideId: string | null = null): HolidayEventDef | null {
  if (overrideId && HOLIDAYS_BY_ID[overrideId]) return HOLIDAYS_BY_ID[overrideId];
  return (
    HOLIDAY_EVENTS.find(
      (h) =>
        (h.month === month && day >= h.dayStart && day <= h.dayEnd) ||
        Boolean(h.extraRanges?.some((r) => r.month === month && day >= r.dayStart && day <= r.dayEnd))
    ) ?? null
  );
}
