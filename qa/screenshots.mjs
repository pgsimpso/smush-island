import fs from 'node:fs';
import path from 'node:path';
import { launchGameBrowser } from './_browser.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const outDir = path.resolve(process.cwd(), 'qa-reports', 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });

  const session = await launchGameBrowser({ port: 4194, viewport: { width: 1280, height: 720 } });
  const page = session.page;
  const consoleErrors = [];
  const offlineCdnWarnings = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (m) => {
    if (m.type() === 'error') {
      if (m.text().includes('ERR_NAME_NOT_RESOLVED')) offlineCdnWarnings.push(m.text());
      else consoleErrors.push(m.text());
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (resp) => { if (resp.status() >= 400) failedRequests.push(`${resp.status()} ${resp.url()}`); });

  const manifest = [];

  try {
    await page.goto(session.url, { waitUntil: 'domcontentloaded' });
    await sleep(1600);
    await page.evaluate(() => { localStorage.clear(); location.reload(); });
    await page.waitForFunction(() => Boolean(window.__smushEngine && window.__smushDebugCam && window.__smushHud), { timeout: 15000 });
    await sleep(2200);

    // Prepare rich Home Island diorama: upgraded Cozy Cottage, sculpted cliff, placed easel & stereo!
    await page.evaluate(() => {
      const e = window.__smushEngine;
      e.devSetHour(12);
      e.devGrantBells(20000);
      e.payLoan(3000); // Upgrade Starter Tent -> Cozy House!
      e.state.inventory.pattern_easel = 2;
      e.state.inventory.cozy_stereo_radio = 2;
      e.state.inventory.fire_hydrant_lamp = 2;
      e.placeFurniture('pattern_easel', 12, 18, 0);
      e.placeFurniture('cozy_stereo_radio', 14, 18, 0);
      e.placeFurniture('fire_hydrant_lamp', 11, 16, 0);
      // Sculpt a Tier-1 cliff edge on open flower-free meadow at (10, 20) for cliff-edge verification
      e.setTerraformTool('cliff_up');
      e.state.player.x = 9.1; e.state.player.z = 20.5; e.state.player.yaw = Math.PI * 0.5;
      e.applyTerraformFront();
      e.setTerraformTool('none');
    });
    await sleep(900);

    const capturePair = async ({ id, title, setup, closeupCam, afterCleanup }) => {
      // 1. Normal gameplay camera
      await page.evaluate(() => {
        window.__smushHud.closeModal();
        window.__smushHud.closeRadial();
        window.__smushDebugCam(null);
      });
      await setup();
      await sleep(420);
      const normalFile = `${id}_normal.png`;
      await page.screenshot({ path: path.join(outDir, normalFile) });

      // 2. Low-angle close-up camera (ground/paw level so floating, z-fighting & gaps are unmistakable!)
      const camSpec = typeof closeupCam === 'function' ? await closeupCam() : closeupCam;
      await page.evaluate((cam) => { window.__smushDebugCam(cam); }, camSpec);
      await sleep(360);
      const closeupFile = `${id}_closeup.png`;
      await page.screenshot({ path: path.join(outDir, closeupFile) });

      await page.evaluate(() => { window.__smushDebugCam(null); });
      if (afterCleanup) await afterCleanup();

      const snap = await page.evaluate(() => {
        const p = window.__smushEngine.state.player;
        const t = window.__smushEngine.getTimeInfo();
        return { x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), z: Number(p.z.toFixed(2)), time: t.formattedTime };
      });
      manifest.push({ id, title, normalFile, closeupFile, ...snap });
      console.log(`[qa:screenshots] Captured ${id} (normal + closeup) @ (${snap.x}, ${snap.y}, ${snap.z}) ${snap.time}`);
    };

    // 1. Standing directly behind a tall Oak Tree
    await capturePair({
      id: '01_behind_tall_tree',
      title: 'Standing directly behind a tall Oak Tree (occlusion/silhouette check)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(12);
          const tr = e.state.trees.find((t) => t.kind === 'oak' && t.x === 5 && t.z === 17) ?? e.state.trees[0];
          e.state.player.scene = 'island';
          e.state.player.x = tr.x + 0.5;
          e.state.player.z = tr.z - 0.65; // Directly north (behind) the tall tree relative to south-facing camera!
          e.state.player.y = 0;
          e.state.player.yaw = 0;
          e.equipTool('critter_net');
        });
      },
      closeupCam: async () => page.evaluate(() => {
        const p = window.__smushEngine.state.player;
        return { pos: [p.x + 0.35, p.y + 0.65, p.z + 3.2], target: [p.x, p.y + 0.55, p.z] };
      })
    });

    // 2. Standing directly behind upgraded Cozy House
    await capturePair({
      id: '02_behind_house',
      title: 'Standing directly behind upgraded Cozy House (building occlusion & grounding)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(12);
          e.state.player.scene = 'island';
          e.state.player.x = 9.5;
          e.state.player.z = 11.45; // Directly behind Cozy House (originX:8..10, originZ:12..14)
          e.state.player.y = 0;
          e.state.player.yaw = 0;
          e.unequipTool();
        });
      },
      closeupCam: () => ({ pos: [11.6, 0.72, 12.1], target: [9.5, 0.55, 11.45] })
    });

    // 3. Mid-swing with Critter Net near open meadow grass & flowers (clear of Plaza bench!)
    await capturePair({
      id: '03_mid_net_swing',
      title: 'Mid-swing Critter Net (ragdoll netting clearance around head & grip alignment)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(13);
          e.state.player.scene = 'island';
          e.state.player.x = 10.6;
          e.state.player.z = 18.6;
          e.state.player.y = 0;
          e.state.player.yaw = Math.PI * 0.3;
          e.equipTool('critter_net');
          e.useActiveTool();
          // Freeze mid-swing pose visually for crisp inspection
          e.state.player.toolAction = 'net_swing';
          e.state.player.toolActionDuration = 0.54;
          e.state.player.toolSwingTimer = 0.28;
        });
      },
      closeupCam: () => ({ pos: [12.3, 0.72, 20.6], target: [10.6, 0.58, 18.6] })
    });

    // 4. Mid-cast with Fishing Rod near the river shoreline
    await capturePair({
      id: '04_mid_fishing_cast',
      title: 'Mid-cast Fishing Rod at river shoreline (curved line, bobber height, water seam)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(14);
          e.state.player.scene = 'island';
          e.state.player.x = 15.7;
          e.state.player.z = 20.5;
          e.state.player.y = 0;
          e.state.player.yaw = Math.PI * 0.5;
          e.equipTool('fishing_rod');
          e.useActiveTool();
        });
      },
      closeupCam: () => ({ pos: [16.9, 0.52, 23.1], target: [16.9, 0.25, 20.5] }),
      afterCleanup: async () => {
        await page.evaluate(() => { window.__smushEngine.cancelFishing(); });
      }
    });

    // 5. Holding Watering Can next to cliff edge, waterfall & placed furniture
    await capturePair({
      id: '05_cliff_edge_furniture',
      title: 'Holding Watering Can beside cliff edge, sculpted mound & placed easel/stereo',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(15);
          e.state.player.scene = 'island';
          e.state.player.x = 13.4;
          e.state.player.z = 18.6;
          e.state.player.y = 0;
          e.state.player.yaw = Math.PI * 0.4;
          e.equipTool('watering_can');
          e.state.player.toolAction = 'water_pour';
          e.state.player.toolActionDuration = 0.72;
          e.state.player.toolSwingTimer = 0.42;
        });
      },
      closeupCam: () => ({ pos: [13.5, 0.58, 21.3], target: [13.5, 0.52, 18.6] })
    });

    // 6. 5:00 AM Dawn — PugPhone + Radial Tool Ring
    await capturePair({
      id: '06_dawn_0500_ui',
      title: '5:00 AM Dawn lighting — PugPhone (normal) & Radial Tool Ring (closeup)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(5);
          e.state.player.scene = 'island';
          e.state.player.x = 12.6;
          e.state.player.z = 16.5;
          e.state.player.yaw = 0;
          window.__smushHud.openModal('phone');
        });
      },
      closeupCam: async () => {
        await page.evaluate(() => {
          window.__smushHud.closeModal();
          window.__smushHud.openRadial('tool_ring');
        });
        return { pos: [12.6, 0.78, 19.6], target: [12.6, 0.65, 16.5] };
      },
      afterCleanup: async () => {
        await page.evaluate(() => { window.__smushHud.closeRadial(); window.__smushHud.closeModal(); });
      }
    });

    // 7. 12:00 PM Noon — Stitch Studio & Pug Stop Kiosk
    await capturePair({
      id: '07_noon_1200_ui',
      title: '12:00 PM Midday lighting — PugPhone Stitch Studio (normal) & Pug Stop Kiosk (closeup)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(12);
          e.state.player.x = 14.4;
          e.state.player.z = 15.5;
          e.state.player.yaw = Math.PI;
          window.__smushHud.openModal('patterns', true);
        });
      },
      closeupCam: async () => {
        await page.evaluate(() => {
          window.__smushHud.openModal('kiosk', false);
        });
        return { pos: [15.0, 0.72, 18.2], target: [15.35, 0.75, 14.35] };
      },
      afterCleanup: async () => {
        await page.evaluate(() => { window.__smushHud.closeModal(); });
      }
    });

    // 8. 10:00 PM Night — Emotes Wheel + Dialogue Box & Night Lighting Contrast
    await capturePair({
      id: '08_night_2200_ui',
      title: '10:00 PM Night lighting — Radial Emotes Wheel (normal) & Night Villager Dialogue (closeup)',
      setup: async () => {
        await page.evaluate(() => {
          const e = window.__smushEngine;
          e.devSetHour(22);
          e.state.player.scene = 'island';
          e.state.player.x = 11.6;
          e.state.player.z = 16.8;
          e.state.player.yaw = 0;
          window.__smushHud.openRadial('emotes');
        });
      },
      closeupCam: async () => {
        await page.evaluate(() => {
          window.__smushHud.closeRadial();
          window.__smushHud.handleEvent({
            type: 'dialogue',
            villagerId: 'villager_fifi',
            villagerName: 'Fifi',
            title: 'Boutique Trendsetter',
            text: 'Ooh la la, Pip! The warm fire-hydrant lanterns make Smush Plaza glow so cozy at 10 PM!'
          });
        });
        return { pos: [11.6, 0.75, 19.8], target: [11.4, 0.68, 16.4] };
      },
      afterCleanup: async () => {
        await page.evaluate(() => { window.__smushHud.closeModal(); });
      }
    });
  } finally {
    await session.close();
  }

  const indexLines = [
    '# Smush Island — Adversarial Diorama Visual Audit Index',
    '',
    `- **Captured Pairs:** ${manifest.length} (${manifest.length * 2} PNGs)`,
    `- **App Console Errors:** ${consoleErrors.length} | **Page Errors:** ${pageErrors.length} | **HTTP >=400:** ${failedRequests.length} | **Offline Font CDN Notes:** ${offlineCdnWarnings.length}`,
    ...(consoleErrors.length ? ['', '### App Console Errors', ...consoleErrors.map((e) => `- \`${e}\``)] : []),
    '',
    '| # | State | Normal Camera | Low-Angle Close-Up | Coords & Clock |',
    '|---|---|---|---|---|',
    ...manifest.map((m, idx) =>
      `| ${idx + 1} | ${m.title} | \`${m.normalFile}\` | \`${m.closeupFile}\` | (${m.x}, ${m.y}, ${m.z}) @ ${m.time} |`
    )
  ];
  fs.writeFileSync(path.join(outDir, 'index.md'), `${indexLines.join('\n')}\n`, 'utf8');
  console.log(`[qa:screenshots] Saved ${manifest.length * 2} screenshots + index.md -> ${outDir}`);
  console.log(`[qa:screenshots] Errors: console=${consoleErrors.length}, page=${pageErrors.length}, http=${failedRequests.length}`);
  if (consoleErrors.length || pageErrors.length || failedRequests.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[qa:screenshots] Fatal error:', err);
  process.exitCode = 1;
});
