import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function resolveChromeExecutable() {
  const candidates = [
    process.env.SMUSH_CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* wait */ }
    await sleep(160);
  }
  throw new Error(`Vite server at ${url} did not respond within ${timeoutMs}ms`);
}

export async function launchGameBrowser({ port = 4193, viewport = { width: 1280, height: 720 } } = {}) {
  const cwd = process.cwd();
  const url = `http://127.0.0.1:${port}/`;
  const vite = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npx',
    process.platform === 'win32'
      ? ['/c', `npx vite --host 127.0.0.1 --port ${port} --strictPort`]
      : ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd, stdio: 'ignore' }
  );

  let browser = null;
  try {
    await waitForHttp(url);
    const executablePath = resolveChromeExecutable();
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--no-first-run',
        '--no-default-browser-check'
      ]
    });
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();

    const close = async () => {
      try { await context.close(); } catch { /* ignore */ }
      try { await browser?.close(); } catch { /* ignore */ }
      try { vite.kill(); } catch { /* ignore */ }
    };

    return { url, browser, context, page, close };
  } catch (err) {
    try { await browser?.close(); } catch { /* ignore */ }
    try { vite.kill(); } catch { /* ignore */ }
    throw err;
  }
}
