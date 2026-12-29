// Browser QA for v22 music/catch-up/worlds.
// Start the built game with: PORT=3123 NODE_ENV=production node dist-server/server/index.js
// Run: node qa/qa-v22.mjs
// Options: QA_ONLY=solo|mp, QA_OUT=<dir>, VERIFY_URL=<url>, CHROME_PATH=<chrome>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const BASE = process.env.VERIFY_URL || 'http://127.0.0.1:3123';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'sky-capy-v22-shots');
const ONLY = process.env.QA_ONLY || 'all';
fs.mkdirSync(OUT, { recursive: true });
const VIEWPORTS = {
  iphone: { viewport: { width: 956, height: 440 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 1480, height: 924 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});

// Headless swiftshader renders this 3D scene at well under 1 fps when the box is busy, and
// Playwright's waitForFunction polls on requestAnimationFrame by default, so it can time out
// even though the HUD is already shown. Poll the DOM directly with evaluate instead.
async function waitHud(page, label, timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const shown = await page.evaluate(() => { const h = document.querySelector('.hud-layer'); return !!h && !h.classList.contains('hidden'); });
    if (shown) { console.log(`[qa] ${label} HUD shown after ${Date.now() - t0} ms`); return; }
    await page.waitForTimeout(250);
  }
  const state = await page.evaluate(() => document.querySelector('.hud-layer')?.className + ' / ' + document.querySelector('.lobby-layer')?.className + ' / ' + (document.querySelector('.error-toast')?.textContent || ''));
  await page.screenshot({ path: `${OUT}/fail-${label}.png`, timeout: 120000 }).catch(() => {});
  throw new Error(`${label}: HUD not shown within ${timeoutMs} ms (${state})`);
}
const errors = [];
const results = [];
function watch(page, label) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${label}] console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
}
async function lobby(ctx, label) {
  const page = await ctx.newPage();
  watch(page, label);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="quick-play-btn"]');
  await page.waitForFunction(() => { const b = document.querySelector('.conn-banner'); return !b || b.classList.contains('hidden'); });
  return page;
}
async function drive(page, ms) {
  const end = Date.now() + ms;
  await page.keyboard.down('ArrowUp');
  while (Date.now() < end) {
    await page.waitForTimeout(700);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(300);
  }
  await page.keyboard.up('ArrowUp');
}
const worlds = ['sunset', 'volcano', 'neon', 'aurora', 'ruins'];
for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
  if (ONLY === 'mp') break;
  for (const w of worlds) {
    if (vpName === 'tablet' && w === 'sunset') continue;
    const ctx = await browser.newContext(vp);
    const page = await lobby(ctx, `${vpName}-${w}`);
    await page.click(`[data-testid="world-${w}"]`);
    await page.waitForTimeout(1200);
    if (vpName === 'iphone') await page.screenshot({ path: `${OUT}/lobby-${w}-iphone.png` });
    await page.locator('[data-testid="quick-play-btn"]').scrollIntoViewIfNeeded();
    await page.click('[data-testid="quick-play-btn"]');
    await waitHud(page, 'solo');
    await page.waitForTimeout(4500);
    await drive(page, 9000);
    const fps = await page.evaluate(() => new Promise((res) => { let n = 0; let id = 0; const t0 = performance.now(); const done = () => { cancelAnimationFrame(id); clearTimeout(timer); res(Math.round(n / Math.max(0.001, (performance.now() - t0) / 1000))); }; const timer = setTimeout(done, 4000); const f = () => { n++; if (performance.now() - t0 < 2000) id = requestAnimationFrame(f); else done(); }; id = requestAnimationFrame(f); }));
    const { markers, gap } = await page.evaluate(() => ({
      markers: document.querySelectorAll('[data-testid="rival-marker"]').length,
      gap: document.querySelector('[data-testid="gap-card"]')?.textContent || '',
    }));
    assert.ok(markers > 0, vpName + '-' + w + ': no rival markers');
    assert.ok(gap.length > 0, vpName + '-' + w + ': no gap indicator');
    await page.screenshot({ path: `${OUT}/race-${w}-${vpName}.png`, timeout: 120000, animations: 'disabled' });
    results.push({ vp: vpName, world: w, fpsHeadless: fps, rivalMarkers: markers, gap: (gap || '').replace(/\n/g, ' | ') });
    console.log('[qa] done', JSON.stringify(results[results.length - 1]));
    await ctx.close();
  }
}
if (ONLY !== 'solo') {
  const hostCtx = await browser.newContext(VIEWPORTS.iphone);
  const host = await lobby(hostCtx, 'mp-host');
  await host.click('[data-testid="create-room-btn"]');
  await host.waitForSelector('[data-testid="active-room-code"]');
  const code = (await host.textContent('[data-testid="active-room-code"]')).trim();
  await host.click('[data-testid="world-aurora"]');
  await host.waitForTimeout(800);
  const guestCtx = await browser.newContext(VIEWPORTS.tablet);
  const guest = await guestCtx.newPage();
  watch(guest, 'mp-guest');
  await guest.goto(`${BASE}/?room=${code}`, { waitUntil: 'networkidle' });
  await guest.waitForSelector('[data-testid="callsign-input"]', { timeout: 90000 });
  await guest.fill('[data-testid="callsign-input"]', 'GuestTab');
  await guest.click('[data-testid="join-room-btn"]');
  await guest.waitForSelector('[data-testid="roster-list"]');
  await guest.waitForTimeout(1200);
  const guestSelected = await guest.locator('.world-card.selected').getAttribute('data-world');
  const guestDisabled = await guest.locator('[data-testid="world-neon"]').isDisabled();
  await host.screenshot({ timeout: 120000, path: `${OUT}/mp-host-lobby-aurora-iphone.png` });
  await guest.screenshot({ timeout: 120000, path: `${OUT}/mp-guest-lobby-aurora-tablet.png` });
  await guest.click('[data-testid="ready-toggle-btn"]');
  await host.waitForTimeout(500);
  await host.locator('[data-testid="start-race-btn"]').scrollIntoViewIfNeeded();
  await host.screenshot({ timeout: 120000, path: `${OUT}/mp-host-lobby-start-button-iphone.png` });
  await host.click('[data-testid="start-race-btn"]', { timeout: 60000 });
  await host.waitForTimeout(2000);
  console.log('mp state', await host.evaluate(() => document.querySelector('.hud-layer').className + ' / ' + document.querySelector('.lobby-layer').className + ' / ' + document.querySelector('.error-toast')?.textContent));
  await waitHud(host, 'mp-host');
  console.log('guest state', await guest.evaluate(() => document.querySelector('.hud-layer').className + ' / ' + document.querySelector('.lobby-layer').className + ' / ' + document.querySelector('.error-toast')?.textContent + ' / ' + document.body.innerText.slice(0, 300).replace(/\n/g, ' | ')));
  await waitHud(guest, 'mp-guest');
  // Read HUD state straight from the DOM (locator actions wait on actionability and can stall
  // while swiftshader is saturated), and capture both racers while the pack is still together.
  const hudInfo = (page) => page.evaluate(() => ({
    hud: document.querySelector('.hud-layer')?.className,
    gap: (document.querySelector('[data-testid="gap-card"]')?.textContent || '').replace(/\n/g, ' | '),
    markers: document.querySelectorAll('[data-testid="rival-marker"]').length,
    visibleMarkers: [...document.querySelectorAll('[data-testid="rival-marker"]')].filter((m) => m.style.display !== 'none').length,
  }));
  await host.waitForTimeout(3000);
  const hostEarly = await hudInfo(host);
  const guestEarly = await hudInfo(guest);
  console.log('[qa] mp early', JSON.stringify({ hostEarly, guestEarly }));
  await host.screenshot({ timeout: 180000, path: `${OUT}/mp-host-race-aurora-rival-markers-iphone.png` });
  await guest.screenshot({ timeout: 180000, path: `${OUT}/mp-guest-race-aurora-tablet.png` });
  await drive(host, 8000);
  await drive(guest, 4000);
  const hostLate = await hudInfo(host);
  const guestLate = await hudInfo(guest);
  await host.screenshot({ timeout: 180000, path: `${OUT}/mp-host-race-aurora-later-iphone.png` });
  await guest.screenshot({ timeout: 180000, path: `${OUT}/mp-guest-race-aurora-later-tablet.png` });
  const hostGap = hostLate.gap;
  const guestGap = guestLate.gap;
  const hostMarkers = hostLate.markers;
  const guestMarkers = guestLate.markers;
  assert.equal(guestSelected, 'aurora', 'guest sees the host world');
  assert.equal(guestDisabled, true, 'guest cannot change the world');
  for (const info of [hostEarly, guestEarly]) {
    assert.equal(info.hud, 'hud-layer');
    assert.ok(info.markers > 0, 'multiplayer rival markers missing');
    assert.ok(info.gap.length > 0, 'multiplayer gap indicator missing');
  }
  results.push({ mp: true, code, guestSelected, guestPickerDisabled: guestDisabled, hostGap: (hostGap||'').replace(/\n/g,' | '), guestGap: (guestGap||'').replace(/\n/g,' | '), hostMarkers, guestMarkers, hostEarly, guestEarly, hostVisibleMarkers: hostLate.visibleMarkers, guestVisibleMarkers: guestLate.visibleMarkers });
  await hostCtx.close();
  await guestCtx.close();
}
await browser.close();
console.log(JSON.stringify({ results, errors }, null, 2));
if (errors.length > 0) process.exitCode = 1;
