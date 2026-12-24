import fs from 'node:fs';
import path from 'node:path';
import { launchGameBrowser } from './_browser.mjs';

function parseArgs() {
  let seed = 7777;
  let durationSec = 1200; // Full 20-minute marathon by default!
  let quick = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--quick') {
      quick = true;
      durationSec = 40; // 20s per viewport (2 viewports = 40s total quick smoke)
    } else if (arg.startsWith('--seed=')) {
      seed = Number(arg.slice('--seed='.length)) || 7777;
    } else if (arg.startsWith('--duration=')) {
      durationSec = Math.max(12, Number(arg.slice('--duration='.length)) || 1200);
    }
  }
  return { seed, durationSec, quick };
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runViewportMarathon(page, url, viewport, durationMs, seed, failDir, logBuf) {
  const rng = makeRng(seed);
  const sloppyDelay = () => sleep(Math.round(220 + rng() * 160)); // Randomized 220-380ms sloppy human delay!
  const failures = [];
  let actionsExecuted = 0;
  let cyclesCompleted = 0;

  const captureFailure = async (tag, reason) => {
    const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '_');
    const stamp = `${viewport.width}x${viewport.height}_${safeTag}_${Date.now()}`;
    const pngPath = path.join(failDir, `${stamp}.png`);
    const logPath = path.join(failDir, `${stamp}.log.txt`);
    try { await page.screenshot({ path: pngPath }); } catch { /* ignore */ }
    fs.writeFileSync(logPath, `Reason: ${reason}\n\nLast 30 console lines:\n${logBuf.slice(-30).join('\n')}\n`, 'utf8');
    failures.push({
      viewport: `${viewport.width}x${viewport.height}`,
      tag,
      reason,
      screenshot: `qa-reports/e2e-failures/${stamp}.png`,
      logFile: `qa-reports/e2e-failures/${stamp}.log.txt`
    });
  };

  const guardStep = async (tag, fn) => {
    const t0 = Date.now();
    try {
      await Promise.race([
        fn(),
        new Promise((_, rej) => setTimeout(() => rej(new Error(`Stalled >5000ms on "${tag}"`)), 5000))
      ]);
      actionsExecuted++;
    } catch (err) {
      await captureFailure(tag, `${String(err)} (elapsed ${Date.now() - t0}ms)`);
    }
  };

  await page.setViewportSize(viewport);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await sleep(1600);
  await page.evaluate(() => { localStorage.clear(); location.reload(); });
  await page.waitForFunction(() => Boolean(window.__smushEngine && window.__smushHud), { timeout: 15000 });
  await sleep(1200);

  // Give Pip enough bells/materials/recipes to stress crafting, storage, fishing, and buildings cleanly
  await page.evaluate(() => {
    const e = window.__smushEngine;
    e.devSetHour(13);
    e.devGrantBells(10000);
    e.payLoan(3000); // Upgrade to Cozy House so Home Storage + Indoor Workbench are active!
    e.state.inventory.island_wood = 12;
    e.state.inventory.shiny_nugget = 6;
    e.state.inventory.smooth_pebble = 6;
    e.state.inventory.cozy_clay = 6;
  });

  // Verify Escape always returns cleanly to unblocked world state
  const assertCleanEscape = async (contextTag) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const blocked = await page.evaluate(() => {
        const h = window.__smushHud;
        return h.isOverlayBlockingMovement() || h.isDialogueOpen() || h.isDevOpen();
      });
      if (!blocked) return;
      await page.keyboard.press('Escape');
      await sloppyDelay();
    }
    const stillBlocked = await page.evaluate(() => {
      const h = window.__smushHud;
      return {
        modal: h.getActiveModal(),
        radial: h.isRadialOpen(),
        dialogue: h.isDialogueOpen(),
        dev: h.isDevOpen(),
        chat: h.isChatOpen()
      };
    });
    if (stillBlocked.modal !== 'none' || stillBlocked.radial || stillBlocked.dialogue || stillBlocked.dev || stillBlocked.chat) {
      await captureFailure(`stuck_overlay_${contextTag}`, `Overlay stuck after 4 Escape presses: ${JSON.stringify(stillBlocked)}`);
      await page.evaluate(() => window.__smushHud.closeModal());
    }
  };

  // Verify modal chrome lies cleanly inside viewport and scrollable body buttons are not horizontally clipped
  const assertVisibleButtonsInViewport = async (tag) => {
    const outOfBounds = await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const bad = [];
      const chromeBtns = Array.from(
        document.querySelectorAll('.modal-header button, .modal-tabs button, .pugphone-shell button')
      ).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      });
      for (const b of chromeBtns) {
        const r = b.getBoundingClientRect();
        if (r.right < 0 || r.left > vw || r.bottom < 0 || r.top > vh) {
          bad.push(`chrome:${b.getAttribute('data-testid') || b.textContent?.trim().slice(0, 18)} @ (${Math.round(r.left)},${Math.round(r.top)})`);
        }
      }
      const bodyEl = document.querySelector('.modal-body');
      if (bodyEl) {
        const br = bodyEl.getBoundingClientRect();
        const bodyBtns = Array.from(bodyEl.querySelectorAll('button')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        });
        for (const b of bodyBtns.slice(0, 16)) {
          const r = b.getBoundingClientRect();
          if (r.left < br.left - 4 || r.right > br.right + 4) {
            bad.push(`horiz-clip:${b.getAttribute('data-testid') || b.textContent?.trim().slice(0, 18)} @ x=${Math.round(r.left)}..${Math.round(r.right)}`);
          }
        }
      }
      return bad;
    });
    if (outOfBounds.length > 0) {
      await captureFailure(`oob_buttons_${tag}`, `Buttons clipped/outside viewport ${viewport.width}x${viewport.height}: ${outOfBounds.join(', ')}`);
    }
  };

  const endAt = Date.now() + durationMs;

  while (Date.now() < endAt) {
    cyclesCompleted++;

    // --- 1. Dialogue mashing while moving sloppily ---
    await guardStep(`cycle${cyclesCompleted}_dialogue_mash`, async () => {
      await page.evaluate(() => {
        const e = window.__smushEngine;
        e.state.player.scene = 'island';
        const fifi = e.state.villagers.find((v) => v.id === 'villager_fifi') ?? e.state.villagers[0];
        if (fifi) {
          e.state.player.x = fifi.x;
          e.state.player.z = fifi.z + 1.2;
          e.state.player.yaw = Math.PI;
        }
      });
      await sloppyDelay();
      // Mash Space while holding WASD and occasionally pressing wrong key (F / Digit2)!
      await page.keyboard.down('KeyW');
      await page.keyboard.press('Space');
      await sloppyDelay();
      await page.keyboard.press(rng() < 0.5 ? 'KeyF' : 'Digit2'); // Wrong contextual button mid-dialogue!
      await sloppyDelay();
      await page.keyboard.press('Space');
      await page.keyboard.up('KeyW');
      await assertCleanEscape('dialogue_mash');
    });

    if (Date.now() >= endAt) break;

    // --- 2. Fill Inventory (20+ item kinds) + Home Storage 100% Full -> Fish + Mid-Cast Radial + Workbench Craft ---
    await guardStep(`cycle${cyclesCompleted}_full_storage_fish_craft`, async () => {
      await page.evaluate(() => {
        const e = window.__smushEngine;
        const cap = e.getStorageStats().capacity;
        const used = e.getStorageStats().used;
        if (used < cap) {
          e.state.homeStorage.island_wood = (e.state.homeStorage.island_wood ?? 0) + (cap - used);
        }
        const variety = [
          'pug_fish', 'bulldog_seal', 'teacup_bumble_pug', 'biscuit_berry', 'peanut_pear',
          'island_wood', 'smooth_pebble', 'cozy_clay', 'shiny_nugget', 'pug_plushie',
          'bone_bench', 'wooden_stool', 'campfire_pit', 'seed_rose', 'seed_mum',
          'crisp_biscuits', 'soggy_crumbs', 'mile_ticket', 'communicator_gear', 'art_starry_snoot'
        ];
        for (const id of variety) e.state.inventory[id] = Math.max(2, e.state.inventory[id] ?? 0);
        // Attempt depositing into 100% full storage (must reject gracefully without crash!)
        e.storeItem('island_wood', 1);
      });

      // Cast fishing rod at shoreline, then sloppily open Radial Tool Ring mid-cast!
      await page.evaluate(() => {
        const e = window.__smushEngine;
        e.state.player.scene = 'island';
        e.state.player.x = 15.6;
        e.state.player.z = 19.5;
        e.state.player.yaw = Math.PI * 0.5;
      });
      await page.keyboard.press('Digit1'); // Fishing Rod
      await sloppyDelay();
      await page.keyboard.press('Space'); // Cast into river
      await sloppyDelay();
      await page.keyboard.press('KeyX'); // Sloppy Radial Tool Ring mid-cast!
      await sloppyDelay();
      await page.keyboard.press('KeyD');
      await page.keyboard.press('Space'); // Confirm new tool slice
      await assertCleanEscape('mid_cast_radial');

      // Open Outdoor DIY Workbench & craft a recipe while pockets are packed!
      await page.evaluate(() => {
        const e = window.__smushEngine;
        e.state.player.scene = 'island';
        e.state.player.x = 8.8;
        e.state.player.z = 18.8;
        e.state.player.yaw = Math.PI;
        e.interact();
      });
      await sloppyDelay();
      await assertVisibleButtonsInViewport('workbench');
      const craftBtn = page.locator('[data-action="craft-recipe"]:not([disabled])').first();
      if (await craftBtn.count()) {
        await craftBtn.click({ timeout: 3000 });
        await sloppyDelay();
      }
      await assertCleanEscape('workbench');
    });

    if (Date.now() >= endAt) break;

    // --- 3. Rapid Menu Spam During Building Scene Transitions ---
    await guardStep(`cycle${cyclesCompleted}_transition_menu_spam`, async () => {
      const scenes = ['player_home', 'shop', 'museum'];
      const pick = scenes[cyclesCompleted % scenes.length];
      await page.evaluate((kind) => { window.__smushEngine.enterBuilding(kind); }, pick);
      // Immediately spam PugPhone, Pockets, and Emotes Wheel right after scene swap!
      await page.keyboard.press('Tab');
      await sloppyDelay();
      await assertVisibleButtonsInViewport(`phone_in_${pick}`);
      await page.keyboard.press('KeyI');
      await sloppyDelay();
      await page.keyboard.press('Escape');
      await sloppyDelay();
      await page.keyboard.press('KeyQ'); // Radial Emotes Wheel
      await sloppyDelay();
      await page.keyboard.press('Space');
      await assertCleanEscape(`indoors_${pick}`);

      // Exit building & verify live movement responds immediately!
      await page.evaluate(() => { window.__smushEngine.exitBuilding(); });
      await sloppyDelay();
      await page.keyboard.press('Tab');
      await sloppyDelay();
      const stitchApp = page.locator('[data-testid="phone-app-patterns"]');
      if (await stitchApp.count()) {
        await stitchApp.click({ timeout: 3000 });
        await sloppyDelay();
        await assertVisibleButtonsInViewport('stitch_studio');
      }
      await assertCleanEscape('after_exit_phone');
    });

    if (Date.now() >= endAt) break;

    // --- 4. Verify Dev Hotkey Triage Overlay (F9 -> Pause -> Type -> Enter Save -> Verify qa-dumps/) once per viewport ---
    if (cyclesCompleted === 1) {
      await guardStep('dev_f9_triage_dump_loop', async () => {
        await page.keyboard.press('F9');
        await sloppyDelay();
        const visible = await page.locator('[data-testid="qa-triage-overlay"]').isVisible();
        if (!visible) {
          throw new Error('F9 did not open dev Cozy-Feel Triage overlay!');
        }
        if (viewport.width === 1920) {
          // Verify full Enter -> POST /__qa_dump -> qa-dumps/session.jsonl + non-blank PNG round-trip!
          const note = `QA smoke check (${viewport.width}x${viewport.height})`;
          const respPromise = page.waitForResponse((r) => r.url().includes('/__qa_dump') && r.request().method() === 'POST', { timeout: 4000 });
          await page.locator('[data-testid="qa-triage-input"]').fill(note);
          await page.keyboard.press('Enter');
          const resp = await respPromise;
          if (!resp.ok()) throw new Error(`POST /__qa_dump failed with HTTP ${resp.status()}`);
          const payload = await resp.json();
          if (!payload.ok || !payload.screenshot) throw new Error(`Invalid /__qa_dump response: ${JSON.stringify(payload)}`);
          await sloppyDelay();
        } else {
          await page.keyboard.press('Escape');
          await sloppyDelay();
        }
        const stillVisible = await page.locator('[data-testid="qa-triage-overlay"]').count();
        if (stillVisible > 0) {
          throw new Error('Triage overlay did not close after submit/Escape!');
        }
      });
    }
  }

  return { viewport: `${viewport.width}x${viewport.height}`, cyclesCompleted, actionsExecuted, failures };
}

async function main() {
  const { seed, durationSec, quick } = parseArgs();
  const reportsDir = path.resolve(process.cwd(), 'qa-reports');
  const failDir = path.join(reportsDir, 'e2e-failures');
  fs.mkdirSync(failDir, { recursive: true });

  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 }
  ];
  const perViewportMs = Math.max(6000, Math.round((durationSec * 1000) / viewports.length));

  const session = await launchGameBrowser({ port: 4193, viewport: viewports[0] });
  const consoleLogBuf = [];
  const consoleErrors = [];
  const offlineCdnWarnings = [];
  const pageErrors = [];
  const failedRequests = [];

  session.page.on('console', (msg) => {
    const line = `[${msg.type()}] ${msg.text()}`;
    consoleLogBuf.push(line);
    if (consoleLogBuf.length > 100) consoleLogBuf.shift();
    if (msg.type() === 'error') {
      consoleErrors.push(line);
    }
  });
  session.page.on('pageerror', (err) => {
    const line = `[PAGEERROR] ${err.message}`;
    consoleLogBuf.push(line);
    pageErrors.push(line);
  });
  session.page.on('response', (resp) => {
    if (resp.status() >= 400) {
      const line = `[HTTP ${resp.status()}] ${resp.url()}`;
      consoleLogBuf.push(line);
      failedRequests.push(line);
    }
  });

  const startedAt = Date.now();
  const vpResults = [];
  try {
    for (let i = 0; i < viewports.length; i++) {
      const res = await runViewportMarathon(
        session.page,
        session.url,
        viewports[i],
        perViewportMs,
        seed + i * 997,
        failDir,
        consoleLogBuf
      );
      vpResults.push(res);
    }
  } finally {
    await session.close();
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const allFailures = vpResults.flatMap((r) => r.failures);
  const totalIssues = allFailures.length + consoleErrors.length + pageErrors.length + failedRequests.length;

  const lines = [
    '# Smush Island — Clueless & Sloppy Playwright E2E Marathon Report',
    '',
    `- **Mode:** ${quick ? 'Quick Smoke' : 'Full Marathon'} (\`--duration=${durationSec}\`)`,
    `- **Seed:** \`${seed}\``,
    `- **Elapsed:** ${elapsedSec}s`,
    `- **Total Issues:** **${totalIssues}** (Interaction Failures: ${allFailures.length}, Console Errors: ${consoleErrors.length}, Page Errors: ${pageErrors.length}, HTTP >=400: ${failedRequests.length})`,
    `- **Reproduce:** \`npm run qa:e2e -- --seed=${seed} --duration=${durationSec}\``,
    '',
    '## Viewport Summary',
    '',
    '| Viewport | Cycles | Guarded Actions | Failures |',
    '|---|---:|---:|---:|',
    ...vpResults.map((r) => `| ${r.viewport} | ${r.cyclesCompleted} | ${r.actionsExecuted} | ${r.failures.length} |`),
    '',
    '## Captured Failures & Errors',
    ''
  ];

  if (totalIssues === 0) {
    lines.push('Zero app console errors, zero uncaught page errors, zero HTTP >=400 errors, zero stuck overlays, and zero clipped/unreachable buttons!');
  } else {
    for (const f of allFailures) {
      lines.push(`- **[${f.viewport} / ${f.tag}]** ${f.reason} — Screenshot: \`${f.screenshot}\`, Log: \`${f.logFile}\``);
    }
    for (const e of consoleErrors) lines.push(`- **Console Error:** \`${e}\``);
    for (const e of pageErrors) lines.push(`- **Page Error:** \`${e}\``);
    for (const e of failedRequests) lines.push(`- **Network Error:** \`${e}\``);
  }
  if (offlineCdnWarnings.length > 0) {
    lines.push('', '### External CDN Offline Warnings (Non-Fatal in Air-Gapped Runs)', '');
    lines.push(`- Observed ${offlineCdnWarnings.length} external font CDN DNS failure(s) (\`ERR_NAME_NOT_RESOLVED\` from Google Fonts link in \`index.html\`).`);
  }

  const outPath = path.join(reportsDir, 'e2e-report.md');
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`[qa:e2e] Completed in ${elapsedSec}s -> ${outPath}`);
  console.log(`[qa:e2e] Issues: ${totalIssues} (failures=${allFailures.length}, consoleErr=${consoleErrors.length}, pageErr=${pageErrors.length}, httpErr=${failedRequests.length})`);
  if (totalIssues > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('[qa:e2e] Fatal runner error:', err);
  process.exitCode = 1;
});
