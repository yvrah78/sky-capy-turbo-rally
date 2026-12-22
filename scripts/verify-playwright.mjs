import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE_URL = process.env.VERIFY_URL || 'http://127.0.0.1:3000';
const ARTIFACTS_DIR = path.resolve(process.cwd(), 'artifacts');
const CHROME_PATH = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/healthz`);
      if (res.ok) return res;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

async function main() {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

  // 1. Verify /healthz & HTTP security headers
  const healthRes = await waitForServer(BASE_URL);
  assert(healthRes.status === 200, `Expected 200 from /healthz, got ${healthRes.status}`);
  const healthJson = await healthRes.json();
  assert(healthJson.ok === true, `Expected {"ok":true}, got ${JSON.stringify(healthJson)}`);

  const requiredHeaders = [
    'x-content-type-options',
    'referrer-policy',
    'permissions-policy',
    'x-frame-options',
    'content-security-policy',
  ];
  const headerSnapshot = {};
  for (const h of requiredHeaders) {
    const val = healthRes.headers.get(h);
    assert(Boolean(val), `Missing security header: ${h}`);
    headerSnapshot[h] = val;
  }
  assert(
    !headerSnapshot['content-security-policy'].includes('unsafe-eval'),
    'CSP must not contain unsafe-eval',
  );

  // Also confirm raw encoded path traversal is rejected with 400 on live server
  const base = new URL(BASE_URL);
  const travStatus = await new Promise((resolve, reject) => {
    const req = http.request(
      { host: base.hostname, port: Number(base.port) || 80, path: '/%2e%2e/package.json', method: 'GET' },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on('error', reject);
    req.end();
  });
  assert(travStatus === 400, `Expected 400 on encoded traversal, got ${travStatus}`);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  const attachLoggers = (page, label) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[${label}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[${label}] ${err.message}`);
    });
  };

  try {
    // 2. Context 1 (Host - Desktop 1280x800)
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page1 = await ctx1.newPage();
    attachLoggers(page1, 'host');

    await page1.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page1.waitForSelector('canvas');
    await page1.waitForSelector('[data-testid="quick-play-btn"]');
    // Wait until WS connects (conn-banner hidden)
    await page1.waitForFunction(() => {
      const b = document.querySelector('.conn-banner');
      return !b || b.classList.contains('hidden');
    });
    // Let 3D showroom render several smooth frames
    await page1.waitForTimeout(900);

    // Cycle pilot selection to confirm 3D showroom reacts
    await page1.click('[data-testid="pilot-axol"]');
    await page1.waitForTimeout(300);
    await page1.click('[data-testid="pilot-capy"]');
    await page1.fill('[data-testid="callsign-input"]', 'CapitanCapy');
    await page1.waitForTimeout(600);

    const lobbyDesktopPath = path.join(ARTIFACTS_DIR, '01-lobby-desktop.png');
    await page1.screenshot({ path: lobbyDesktopPath });

    // Create Online Room
    await page1.click('[data-testid="create-room-btn"]');
    await page1.waitForSelector('[data-testid="active-room-code"]');
    const roomCode = (await page1.textContent('[data-testid="active-room-code"]'))?.trim() || '';
    assert(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(roomCode), `Invalid room code: ${roomCode}`);

    // 3. Context 2 (Guest joins via /?room=CODE invite URL!)
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page2 = await ctx2.newPage();
    attachLoggers(page2, 'guest');

    await page2.goto(`${BASE_URL}/?room=${roomCode}`, { waitUntil: 'networkidle' });
    await page2.waitForSelector('[data-testid="room-code-input"]');
    await page2.waitForFunction(() => {
      const b = document.querySelector('.conn-banner');
      return !b || b.classList.contains('hidden');
    });

    const prefilledCode = await page2.inputValue('[data-testid="room-code-input"]');
    assert(prefilledCode === roomCode, `Expected invite code ${roomCode} prefilled, got ${prefilledCode}`);

    await page2.fill('[data-testid="callsign-input"]', 'NeonAxol');
    await page2.click('[data-testid="pilot-axol"]');
    await page2.click('[data-testid="join-room-btn"]');

    // Both contexts must see 2 players in roster
    await page1.waitForFunction(
      () => document.querySelectorAll('[data-testid="roster-row"]').length === 2,
    );
    await page2.waitForFunction(
      () => document.querySelectorAll('[data-testid="roster-row"]').length === 2,
    );

    // Guest toggles Ready
    await page2.click('[data-testid="ready-toggle-btn"]');
    await page1.waitForFunction(
      () => document.querySelectorAll('.badge-ready').length === 2,
    );
    await page1.waitForTimeout(500);

    const dualLobbyPath = path.join(ARTIFACTS_DIR, '02-dual-player-invite-lobby.png');
    await page1.screenshot({ path: dualLobbyPath });

    // 4. Host starts the race! Verify both receive live race updates & controls work
    await page1.click('[data-testid="start-race-btn"]');
    await page1.waitForSelector('.hud-layer:not(.hidden)');
    await page2.waitForSelector('.hud-layer:not(.hidden)');

    // Wait through 3-2-1-GO countdown (~3.5s) into active high-speed racing
    await page1.waitForTimeout(3700);

    // Exercise active controls on both players: steer, climb/dive, drift sparks, blaster fire, barrel roll!
    await page1.keyboard.down('KeyD');
    await page1.keyboard.down('ShiftLeft');
    await page1.keyboard.down('Space');
    await page2.keyboard.down('KeyA');
    await page2.keyboard.down('KeyW');
    await page2.keyboard.down('Space');
    await page1.waitForTimeout(1100);

    // Release drift for mini-turbo + trigger Barrel Roll!
    await page1.keyboard.up('ShiftLeft');
    await page1.keyboard.up('KeyD');
    await page1.keyboard.press('KeyQ');
    await page1.waitForTimeout(350);

    const activeRacePath = path.join(ARTIFACTS_DIR, '03-active-race-desktop.png');
    await page1.screenshot({ path: activeRacePath });

    // Also capture Player 2's live synchronized perspective
    await page2.keyboard.press('KeyE');
    await page2.waitForTimeout(250);
    const player2RacePath = path.join(ARTIFACTS_DIR, '04-player2-race-desktop.png');
    await page2.screenshot({ path: player2RacePath });

    // Release held keys & press F (item)
    await page1.keyboard.up('Space');
    await page1.keyboard.press('KeyF');
    await page2.keyboard.up('KeyA');
    await page2.keyboard.up('KeyW');
    await page2.keyboard.up('Space');

    const p1Pos = await page1.textContent('[data-testid="hud-position"]');
    const p2Pos = await page2.textContent('[data-testid="hud-position"]');
    const p1Lap = await page1.textContent('[data-testid="hud-lap"]');
    assert(Boolean(p1Pos && p2Pos && p1Lap), 'HUD position and lap must render');

    await ctx1.close();
    await ctx2.close();

    // 5. Context 3 (Mobile Portrait 390x844 with Touch Controls)
    const ctxMobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const pageMobile = await ctxMobile.newPage();
    attachLoggers(pageMobile, 'mobile');

    await pageMobile.goto(BASE_URL, { waitUntil: 'networkidle' });
    await pageMobile.waitForSelector('[data-testid="quick-play-btn"]');
    await pageMobile.waitForFunction(() => {
      const b = document.querySelector('.conn-banner');
      return !b || b.classList.contains('hidden');
    });
    await pageMobile.click('[data-testid="pilot-shiba"]');
    await pageMobile.waitForTimeout(700);

    const mobileLobbyPath = path.join(ARTIFACTS_DIR, '05-lobby-mobile.png');
    await pageMobile.screenshot({ path: mobileLobbyPath });

    // Launch Solo Quick Play on Mobile & verify Touch Controls + Mobile HUD
    await pageMobile.click('[data-testid="quick-play-btn"]');
    await pageMobile.waitForSelector('.hud-layer:not(.hidden)');
    await pageMobile.waitForTimeout(4200);

    const touchVisible = await pageMobile.isVisible('.touch-controls');
    assert(touchVisible, 'Touch controls should be visible on mobile viewport');

    const mobileRacePath = path.join(ARTIFACTS_DIR, '06-active-race-mobile.png');
    await pageMobile.screenshot({ path: mobileRacePath });

    await ctxMobile.close();

    assert(consoleErrors.length === 0, `Console errors encountered:\n${consoleErrors.join('\n')}`);
    assert(pageErrors.length === 0, `Page errors encountered:\n${pageErrors.join('\n')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          healthz: healthJson,
          securityHeaders: headerSnapshot,
          roomCode,
          player1Hud: { position: p1Pos, lap: p1Lap },
          player2Hud: { position: p2Pos },
          mobileTouchControlsVisible: touchVisible,
          consoleErrors: consoleErrors.length,
          pageErrors: pageErrors.length,
          screenshots: [
            'artifacts/01-lobby-desktop.png',
            'artifacts/02-dual-player-invite-lobby.png',
            'artifacts/03-active-race-desktop.png',
            'artifacts/04-player2-race-desktop.png',
            'artifacts/05-lobby-mobile.png',
            'artifacts/06-active-race-mobile.png',
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
