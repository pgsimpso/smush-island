import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GameEngine, INTERIOR_STATIONS } from '../src/game/engine';
import { HOME_PIER } from '../src/game/worldMap';
import {
  isPhoneAppModal,
  PHONE_APP_MODALS,
  WORLD_STATION_MODALS
} from '../src/ui/HudController';

describe('Authentic ACNH separation between PugPhone apps and physical in-world stations', () => {
  it('enforces zero overlap between PugPhone apps, physical world stations, and standalone Pocket Bag', () => {
    const phoneSet = new Set<string>(PHONE_APP_MODALS);
    const worldSet = new Set<string>(WORLD_STATION_MODALS);

    expect(PHONE_APP_MODALS).toEqual(['critterpedia', 'tasks', 'passport', 'patterns', 'diy_book', 'sculptor']);
    expect(WORLD_STATION_MODALS).toEqual([
      'islands',
      'shop',
      'museum',
      'loan',
      'breeds',
      'workbench',
      'kiosk',
      'mailbox',
      'visitor',
      'storage',
      'dreams'
    ]);

    for (const station of worldSet) {
      expect(phoneSet.has(station), `station "${station}" must NOT appear on PugPhone`).toBe(false);
      expect(isPhoneAppModal(station as typeof WORLD_STATION_MODALS[number])).toBe(false);
    }
    expect(phoneSet.has('inventory')).toBe(false);
    expect(worldSet.has('inventory')).toBe(false);
  });

  it('opens physical station panels ONLY from in-world locations and never remote hotkeys or phone home icons', () => {
    const fixedNow = new Date('2026-06-15T10:00:00Z').getTime();
    const engine = new GameEngine(undefined, fixedNow);

    // 1. Walking onto the Seaplane Pier emits the standalone Smush Air station panel ('islands')
    engine.state.player.x = HOME_PIER.pierX;
    engine.state.player.z = HOME_PIER.pierZ;
    engine.consumeEvents();
    engine.interact(fixedNow);
    const pierEv = engine.consumeEvents().find((e) => e.type === 'open_panel');
    expect(pierEv?.type === 'open_panel' && pierEv.panel).toBe('islands');
    expect(isPhoneAppModal('islands')).toBe(false);

    // 2. Tent Loan Desk & Wardrobe Mirror emit standalone station panels ('loan' & 'breeds')
    engine.enterBuilding('player_home');
    engine.state.player.x = INTERIOR_STATIONS.tent.loan.x;
    engine.state.player.z = INTERIOR_STATIONS.tent.loan.z + 0.65;
    engine.consumeEvents();
    engine.interact(fixedNow);
    const loanEv = engine.consumeEvents().find((e) => e.type === 'open_panel');
    expect(loanEv?.type === 'open_panel' && loanEv.panel).toBe('loan');

    engine.state.player.x = INTERIOR_STATIONS.tent.wardrobe.x;
    engine.state.player.z = INTERIOR_STATIONS.tent.wardrobe.z + 0.65;
    engine.consumeEvents();
    engine.interact(fixedNow);
    const mirrorEv = engine.consumeEvents().find((e) => e.type === 'open_panel');
    expect(mirrorEv?.type === 'open_panel' && mirrorEv.panel).toBe('breeds');

    // 3. Static contract checks on main.ts, keyboardRouter.ts, and HudController.ts: no remote Shop/Fly hotkeys or duplicated phone grid icons!
    const mainSrc = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    const routerSrc = readFileSync(resolve(process.cwd(), 'src/ui/keyboardRouter.ts'), 'utf8');
    const keySrc = `${mainSrc}\n${routerSrc}`;
    expect(keySrc).not.toMatch(/KeyB:\s*'shop'/);
    expect(keySrc).not.toMatch(/KeyG:\s*'islands'/);
    expect(keySrc).toMatch(/KeyM:\s*'critterpedia'/);

    const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/HudController.ts'), 'utf8');
    const phoneSection = hudSrc.slice(hudSrc.indexOf('private renderPugPhone'), hudSrc.indexOf('private renderModal'));
    expect(phoneSection).toContain("appBtn('critterpedia'");
    expect(phoneSection).toContain("appBtn('tasks'");
    expect(phoneSection).toContain("appBtn('passport'");
    expect(phoneSection).toContain("appBtn('patterns'");
    expect(phoneSection).toContain("appBtn('diy_book'");
    expect(phoneSection).toContain("appBtn('sculptor'");
    expect(phoneSection).toContain("appBtn('radio'");
    for (const station of WORLD_STATION_MODALS) {
      expect(phoneSection).not.toContain(`appBtn('${station}'`);
    }
    expect(phoneSection).not.toContain("appBtn('inventory'");
    // No remote fly-home button in top-right HUD!
    expect(hudSrc).not.toContain('data-testid="btn-home"');
  });
});
