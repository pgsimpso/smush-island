import { describe, expect, it } from 'vitest';
import {
  formatDreamDiscordShare,
  formatFlightDiscordShare,
  formatStitchDiscordShare,
  NORTH_POLE_DREAMS
} from '../src/data/dreams';
import { FURNITURE_BY_ID } from '../src/data/furniture';
import { getActiveHoliday } from '../src/data/holidays';
import { createDefaultClock, getDynamicWeather, getGameTime } from '../src/game/clock';
import { decodeDreamSnapshot } from '../src/game/dreams';
import { GameEngine } from '../src/game/engine';
import {
  createFeltSantaHatGroup,
  PHOTO_FILTERS,
  shouldWearFestiveSantaHat
} from '../src/render/WorldRenderer';
import { formatSnapshotDiscordCaption } from '../src/ui/HudController';

describe('M3-SI Tier 2 — Winter Snow 50%, North Pole Dreams, Snapshot Filters, Santa Hat & Cozy Lore', () => {
  it('raises winter snow chance in clock.ts to ~50% across deterministic winter 3-hour blocks', () => {
    let snowCount = 0;
    const total = 240; // 30 winter days * 8 blocks/day
    const baseMs = new Date(2026, 11, 1, 0, 0, 0).getTime();
    for (let b = 0; b < total; b++) {
      const info = getGameTime(createDefaultClock(), baseMs + b * 3 * 3_600_000);
      expect(info.season).toBe('winter');
      if (getDynamicWeather(info, 'auto') === 'snow') snowCount++;
    }
    const rate = snowCount / total;
    expect(rate).toBeGreaterThanOrEqual(0.40);
    expect(rate).toBeLessThanOrEqual(0.60);
  });

  it('provides 2 valid pre-seeded North Pole Dream Codes and Discord share formatters', () => {
    expect(NORTH_POLE_DREAMS).toHaveLength(2);
    const engine = new GameEngine(undefined, new Date('2026-12-24T12:00:00Z').getTime());
    for (const entry of NORTH_POLE_DREAMS) {
      expect(entry.dreamCode).toMatch(/^DA-/);
      expect(entry.shareString.startsWith('SMUSH-DREAM-')).toBe(true);
      const decoded = decodeDreamSnapshot(entry.shareString);
      expect(decoded).not.toBeNull();
      expect(decoded?.dreamCode).toBe(entry.dreamCode);
      expect(decoded?.placedFurniture.length).toBeGreaterThanOrEqual(4);
      const enter = engine.enterDreamSnapshot(entry.shareString);
      expect(enter.ok).toBe(true);
      expect(engine.isDreaming()).toBe(true);
      engine.exitDreamSnapshot();
    }

    const dreamShare = formatDreamDiscordShare(
      NORTH_POLE_DREAMS[0].dreamCode,
      NORTH_POLE_DREAMS[0].shareString,
      NORTH_POLE_DREAMS[0].title
    );
    expect(dreamShare).toContain(NORTH_POLE_DREAMS[0].dreamCode);
    expect(dreamShare).toContain('The graphics are unreal!');
    expect(dreamShare).toContain('Praise the flying pig-dog!');

    expect(formatFlightDiscordShare('Sakura Shrine', 'SAKRA')).toContain('SAKRA');
    expect(formatStitchDiscordShare('Cozy Plaid', 'SMUSH-PAT-123')).toContain('poking wool');
    expect(formatSnapshotDiscordCaption('Smush Island', 'Warm Felt', '12:00 PM')).toContain('The graphics are unreal!');
  });

  it('exposes 4 selectable snapshot photo filters and festive felt Santa hat helpers', () => {
    expect(PHOTO_FILTERS).toHaveLength(4);
    expect(PHOTO_FILTERS.map((f) => f.id)).toEqual([
      'crisp_daylight',
      'warm_felt',
      'north_pole_polaroid',
      'cozy_sepia'
    ]);

    expect(shouldWearFestiveSantaHat('winter_gift_exchange', 'winter', 'clear')).toBe(true);
    expect(shouldWearFestiveSantaHat(null, 'winter', 'snow')).toBe(true);
    expect(shouldWearFestiveSantaHat(null, 'winter', 'clear')).toBe(false);
    expect(shouldWearFestiveSantaHat('spring_blossom_day', 'spring', 'clear')).toBe(false);

    const hat = createFeltSantaHatGroup();
    expect(hat.name).toBe('santa_hat');
    expect(hat.children).toHaveLength(3);
  });

  it('includes all holiday/gacha lore furniture items and keeps Travel Mist-Wand strictly unattributed', () => {
    const requiredIds = [
      'unpoisoned_holiday_cookie',
      'blended_orange_chicken',
      'contraband_tim_tams',
      'golden_coffee_crisp',
      'forbidden_teal_soda',
      'backup_boomerangs',
      'fridge_magnets',
      'travel_mist_wand'
    ] as const;

    for (const id of requiredIds) {
      expect(FURNITURE_BY_ID[id], `Missing furniture ${id}`).toBeDefined();
    }

    expect(FURNITURE_BY_ID.pug_plushie.description).toContain('poking wool');
    expect(FURNITURE_BY_ID.pug_plushie.description).toContain('little legs');
    expect(FURNITURE_BY_ID.travel_mist_wand.description).toBe(
      "You don't 'need' to hit it before boarding the airship. Yet..."
    );

    const winterHol = getActiveHoliday(12, 24);
    expect(winterHol?.questPrompt).toContain('not poisoning the cookies');
    expect(winterHol?.rewardFurnitureId).toBe('unpoisoned_holiday_cookie');
  });
});
