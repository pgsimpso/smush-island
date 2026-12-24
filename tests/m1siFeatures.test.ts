import { describe, expect, it } from 'vitest';
import { FURNITURE } from '../src/data/furniture';
import { getActiveHoliday } from '../src/data/holidays';
import { GACHA_DAILY_LIMIT, spinGachaMachine } from '../src/game/economy';
import { GameEngine } from '../src/game/engine';
import type { GameEvent } from '../src/game/worldMap';
import {
  GRAPHICS_QUALITY_PRESETS,
  resolveGraphicsQuality
} from '../src/graphics/postProcessing';
import { resolveAssetPath } from '../src/render/AssetManager';

describe('M1-SI — Subpath Asset Resolution, Extended Holidays, Gacha Reveal & Graphics Quality Presets', () => {
  it('resolves asset paths cleanly against BASE_URL while keeping logical keys stable', () => {
    expect(resolveAssetPath('/assets/models/manifest.json', './')).toBe('./assets/models/manifest.json');
    expect(resolveAssetPath('assets/models/breeds/pug.glb', './')).toBe('./assets/models/breeds/pug.glb');
    expect(resolveAssetPath('/assets/models/breeds/pug.glb', '/smush-island/')).toBe('/smush-island/assets/models/breeds/pug.glb');
    expect(resolveAssetPath('/assets/models/breeds/pug.glb', '/smush-island')).toBe('/smush-island/assets/models/breeds/pug.glb');
    expect(resolveAssetPath('/assets/models/breeds/pug.glb', '/')).toBe('/assets/models/breeds/pug.glb');
    expect(resolveAssetPath('https://example.com/a.glb', './')).toBe('https://example.com/a.glb');
  });

  it('covers Dec 18–29 and Jan 1–5 for winter_gift_exchange without shadowing Dec 30–31 new_years_countdown', () => {
    for (let day = 18; day <= 29; day++) {
      expect(getActiveHoliday(12, day)?.id, `Dec ${day}`).toBe('winter_gift_exchange');
    }
    expect(getActiveHoliday(12, 30)?.id).toBe('new_years_countdown');
    expect(getActiveHoliday(12, 31)?.id).toBe('new_years_countdown');
    for (let day = 1; day <= 5; day++) {
      expect(getActiveHoliday(1, day)?.id, `Jan ${day}`).toBe('winter_gift_exchange');
    }
    expect(getActiveHoliday(1, 6)).toBeNull();
    expect(getActiveHoliday(12, 17)).toBeNull();
  });

  it('enforces 5/day Gacha cap, guarantees Golden Capsule on spin #5, emits gacha_reveal, and weights unowned furniture 3x', () => {
    const fixedNow = new Date('2026-12-24T12:00:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow, 777);
    engine.devGrantBells(10000);
    engine.consumeEvents();

    const reveals: Array<Extract<GameEvent, { type: 'gacha_reveal' }>> = [];
    for (let i = 1; i <= GACHA_DAILY_LIMIT; i++) {
      const res = engine.spinGacha();
      expect(res.ok).toBe(true);
      expect(res.prizeLabel.length).toBeGreaterThan(0);
      const evs = engine.consumeEvents();
      const rev = evs.find((e): e is Extract<GameEvent, { type: 'gacha_reveal' }> => e.type === 'gacha_reveal');
      expect(rev).toBeDefined();
      expect(rev?.spinNumber).toBe(i);
      reveals.push(rev!);
    }

    // Spin #5 MUST be a guaranteed Golden Capsule
    expect(reveals[4].isGolden).toBe(true);
    expect(engine.state.gachaSpinsToday).toBe(GACHA_DAILY_LIMIT);

    // 6th spin on the same day is blocked
    const blocked = engine.spinGacha();
    expect(blocked.ok).toBe(false);

    // 3x unowned weighting: when only 1 furniture item is unowned and all others are owned,
    // that single unowned item appears significantly more often than 1/N!
    const unownedTarget = FURNITURE[0].id;
    let unownedHits = 0;
    const trials = 120;
    for (let t = 0; t < trials; t++) {
      const trialEngine = new GameEngine(undefined, fixedNow, 1000 + t);
      trialEngine.devGrantBells(5000);
      for (const f of FURNITURE) {
        if (f.id !== unownedTarget) {
          trialEngine.state.inventory[f.id] = 1;
        } else {
          delete trialEngine.state.inventory[f.id];
        }
      }
      trialEngine.state.gachaSpinsToday = 0;
      trialEngine.state.nextUid = 500 + t * 17;
      const events: GameEvent[] = [];
      const res = spinGachaMachine(trialEngine.state, events);
      if (res.itemId === unownedTarget) unownedHits++;
    }
    // Expected rate with 3x weight among 20 items: 0.58 * (3 / (19 + 3)) ~= 7.9% (~9.5 hits in 120),
    // vs 1x weight: 0.58 * (1/20) = 2.9% (~3.5 hits). Also verify Spin #5 pity picks the sole unowned item!
    expect(unownedHits).toBeGreaterThanOrEqual(4);

    // Spin #5 pity specifically guarantees the sole unowned furniture item!
    const pityEngine = new GameEngine(undefined, fixedNow, 999);
    pityEngine.devGrantBells(5000);
    for (const f of FURNITURE) {
      if (f.id !== unownedTarget) pityEngine.state.inventory[f.id] = 1;
      else delete pityEngine.state.inventory[f.id];
    }
    pityEngine.state.gachaSpinsToday = GACHA_DAILY_LIMIT - 1;
    const pityEvents: GameEvent[] = [];
    const pityRes = spinGachaMachine(pityEngine.state, pityEvents);
    expect(pityRes.ok).toBe(true);
    expect(pityRes.itemId).toBe(unownedTarget);
    const pityReveal = pityEvents.find((e): e is Extract<GameEvent, { type: 'gacha_reveal' }> => e.type === 'gacha_reveal');
    expect(pityReveal?.isGolden).toBe(true);
    expect(pityReveal?.spinNumber).toBe(GACHA_DAILY_LIMIT);
  });

  it('defines eco, balanced (default), and high graphics quality presets with DPR, shadow, MSAA, and N8AO caps', () => {
    expect(resolveGraphicsQuality('', null)).toBe('balanced');
    expect(resolveGraphicsQuality('?gfx=eco', 'high')).toBe('eco');
    expect(resolveGraphicsQuality('?gfx=high', 'eco')).toBe('high');
    expect(resolveGraphicsQuality('?gfx=invalid', 'eco')).toBe('eco');
    expect(resolveGraphicsQuality('', 'high')).toBe('high');

    expect(GRAPHICS_QUALITY_PRESETS.eco.maxDpr).toBe(1.0);
    expect(GRAPHICS_QUALITY_PRESETS.eco.shadowMapSize).toBe(1024);
    expect(GRAPHICS_QUALITY_PRESETS.eco.msaaSamples).toBe(0);
    expect(GRAPHICS_QUALITY_PRESETS.eco.aoEnabled).toBe(false);

    expect(GRAPHICS_QUALITY_PRESETS.balanced.maxDpr).toBe(1.5);
    expect(GRAPHICS_QUALITY_PRESETS.balanced.shadowMapSize).toBe(1024);
    expect(GRAPHICS_QUALITY_PRESETS.balanced.msaaSamples).toBe(4);
    expect(GRAPHICS_QUALITY_PRESETS.balanced.aoEnabled).toBe(true);

    expect(GRAPHICS_QUALITY_PRESETS.high.maxDpr).toBe(2.0);
    expect(GRAPHICS_QUALITY_PRESETS.high.shadowMapSize).toBe(2048);
    expect(GRAPHICS_QUALITY_PRESETS.high.msaaSamples).toBe(4);
    expect(GRAPHICS_QUALITY_PRESETS.high.aoEnabled).toBe(true);
  });
});
