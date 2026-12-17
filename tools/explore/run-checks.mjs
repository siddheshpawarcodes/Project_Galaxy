#!/usr/bin/env node
/**
 * Explore (Phase 1) checks in a HEADLESS browser (no window appears): opens the site with ?explore&debug, enters Explore from a
 * Journey section, flies around, then leaves, and records
 *   - screenshots (desktop and phone),
 *   - frame-time statistics during every flight and during drag/zoom,
 *   - the shader-compile ledger (the F3/F12 requirement: nothing compiles while the camera moves),
 *   - that the Journey stops drawing while Explore is open and starts again after,
 *   - that the page scroll position, hash and `inert` state are restored exactly,
 *   - console errors.
 *
 *   node tools/explore/run-checks.mjs --url http://localhost:3100/ --out <folder outside the repo> [--profiles desktop,phone] [--section services]
 *
 * Needs a running production server (npm run build && npx next start -p 3100). See docs/explore-phase1.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
if (!args.out) { console.error('usage: run-checks.mjs --url <site> --out <folder> [--profiles desktop,phone] [--section services]'); process.exit(2); }
const base = (args.url || 'http://localhost:3100/').replace(/\?.*$/, '');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const section = args.section || 'services';
const PROFILES = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  phone: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { when: new Date().toISOString(), url: base, profiles: {} };

function installDrawCounter() {
  const counts = {};
  for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const o = P[fn];
      if (!o) continue;
      P[fn] = function (...a) { const c = this.canvas; const k = (c && (c.id || c.className)) || '?'; counts[k] = (counts[k] || 0) + 1; return o.apply(this, a); };
    }
  }
  window.__draws = counts;
}

const browser = await launchHeadless();
for (const name of String(args.profiles || 'desktop,phone').split(',')) {
  const prof = PROFILES[name];
  const ctx = await browser.newContext(prof);
  const page = await ctx.newPage();
  await page.addInitScript(installDrawCounter);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const R = { checks: {}, flights: [], errors };
  report.profiles[name] = R;
  const shot = (n) => page.screenshot({ path: join(out, `${name}-${n}.png`) });

  await page.goto(`${base}?explore&debug`, { waitUntil: 'load' });
  await page.waitForSelector('.explore-entry button', { timeout: 30000 });
  await page.evaluate((id) => { const y = document.getElementById(id).offsetTop; window.scrollTo({ top: y, behavior: 'instant' }); }, section);
  await sleep(2500);
  const before = await page.evaluate(() => ({ y: window.scrollY, hash: location.hash, draws: window.__draws.scene || 0, sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  await shot('0-journey');

  const t0 = Date.now();
  await page.click('.explore-entry button');
  await page.waitForFunction(() => window.__explore && document.querySelector('.xp-canvas.xp-on'), null, { timeout: 60000 });
  R.openMs = Date.now() - t0;
  await page.waitForFunction(() => !window.__explore.handle.isFlying(), null, { timeout: 60000 });
  await sleep(500);
  await shot('1-open');
  R.startBody = await page.evaluate(() => document.querySelector('.xp-title h2').textContent);
  R.warmMs = await page.evaluate(() => window.__exploreWarmMs);

  // The Journey must not draw while Explore is open.
  const d0 = await page.evaluate(() => window.__draws.scene || 0);
  await sleep(1200);
  const d1 = await page.evaluate(() => window.__draws.scene || 0);
  R.checks.journeyPausedWhileOpen = d1 === d0;
  R.checks.exploreDrawsWhileOpen = await page.evaluate(() => Object.entries(window.__draws).filter(([k]) => k.startsWith('xp-canvas')).reduce((a, [, v]) => a + v, 0) > 10);
  R.inertOffenders = await page.evaluate(() => [...document.body.children].filter((c) => !c.classList.contains('xp') && !c.hasAttribute('inert')).map((c) => c.tagName + '.' + c.className));
  R.checks.pageInertWhileOpen = R.inertOffenders.length === 0;
  R.checks.hashWhileOpen = await page.evaluate(() => location.hash);

  const measure = (id) => page.evaluate(async (id) => {
    const h = window.__explore.handle;
    const dts = []; let last = performance.now(), run = true;
    const loop = (t) => { dts.push(t - last); last = t; if (run) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    const n0 = h.stats().ledger.length, t0 = performance.now();
    await (id === 'overview' ? h.overview() : h.flyTo(id));
    run = false;
    const ms = performance.now() - t0;
    const s = dts.slice(2).sort((a, b) => a - b);
    const q = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0);
    return { id, flightMs: Math.round(ms), frames: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1), over25: s.filter((x) => x > 25).length, newCompiles: h.stats().ledger.slice(n0) };
  }, id);

  for (const id of ['mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'sun', 'earth', 'overview', 'mercury', 'venus']) {
    const m = await measure(id);
    R.flights.push(m);
    await sleep(350);
    await shot(`2-${id}`);
  }

  // Drag-orbit and wheel-zoom on the focused body (never compiles anything).
  const box = await page.evaluate(() => { const r = document.querySelector('.xp-canvas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.evaluate(() => { window.__dts = []; let last = performance.now(); window.__run = true; const f = (t) => { window.__dts.push(t - last); last = t; if (window.__run) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.mouse.move(box.x, box.y); await page.mouse.down();
  for (let i = 1; i <= 30; i++) { await page.mouse.move(box.x + i * 6, box.y + i * 2); await sleep(16); }
  await page.mouse.up();
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, i < 6 ? -240 : 240); await sleep(60); }
  await sleep(600);
  R.interaction = await page.evaluate(() => { window.__run = false; const s = window.__dts.slice(2).sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { frames: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1), over25: s.filter((x) => x > 25).length }; });

  // Time controls.
  const dateA = await page.evaluate(() => window.__explore.handle.clock.tDays);
  await page.click('.xp-chip[data-speed="86400"]'); await sleep(1500);
  const dateB = await page.evaluate(() => window.__explore.handle.clock.tDays);
  R.checks.timeAdvancesOneDayPerSecond = dateB - dateA > 0.9 && dateB - dateA < 2.5;
  await page.click('.xp-chip[data-speed="1"]');

  // Keyboard: 4 = Earth (the dock order starts with the Sun), 0 = overview.
  await page.keyboard.press('4');
  await page.waitForFunction(() => window.__explore.handle.isFocus('earth') && !window.__explore.handle.isFlying(), null, { timeout: 30000 });
  R.checks.keyboardFlyToEarth = true;
  await shot('3-keyboard-earth');

  R.stats = await page.evaluate(() => window.__explore.handle.stats());
  R.checks.zeroCompilesWhileMoving = R.stats.compileWhileMoving === 0;
  R.checks.worstVisibleStallMs = R.stats.worstVisibleStallMs;
  R.checks.noScrollOverflowWhileOpen = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  // Leave with Escape and verify that the page is exactly as it was.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.xp'), null, { timeout: 15000 });
  await sleep(1200);
  const after = await page.evaluate(() => ({ y: window.scrollY, hash: location.hash, draws: window.__draws.scene || 0, inert: document.querySelectorAll('[inert]').length, sw: document.documentElement.scrollWidth, active: document.activeElement && document.activeElement.className }));
  R.checks.scrollRestoredExactly = after.y === before.y;
  R.checks.hashRestored = after.hash === before.hash;
  R.checks.inertRemoved = after.inert === 0;
  R.checks.journeyResumed = after.draws > d1;
  R.checks.scrollWidthUnchanged = after.sw === before.sw;
  R.before = before; R.after = after;
  await shot('4-journey-after');
  await ctx.close();
  console.log(`\n== ${name} ==`);
  console.log('start body', R.startBody, '| open', R.openMs, 'ms | warm', R.warmMs, 'ms | parallel compile', R.stats.parallelCompile);
  for (const f of R.flights) console.log(`  fly ${f.id.padEnd(8)} ${String(f.flightMs).padStart(5)} ms  p50 ${f.p50}  p95 ${f.p95}  max ${f.max}  >25ms ${f.over25}  compiles ${f.newCompiles.length}`);
  console.log('  interaction', JSON.stringify(R.interaction));
  console.log('  cpu per frame', JSON.stringify(R.stats.cpu), '| render() call', JSON.stringify(R.stats.render));
  console.log('  ledger', R.stats.ledger.map((e) => `${e.id}:${e.compileMs}+${e.drawMs}${e.whileMoving ? '!' : ''}${e.whileVisible ? 'v' : ''}`).join(' '));
  console.log('  checks', JSON.stringify(R.checks));
  if (errors.length) console.log('  ERRORS', errors.slice(0, 5));
}
await browser.close();
writeFileSync(join(out, 'explore-checks.json'), JSON.stringify(report, null, 2));
const failed = Object.entries(report.profiles).flatMap(([p, r]) => Object.entries(r.checks).filter(([k, v]) => v === false).map(([k]) => `${p}:${k}`));
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : '\nALL CHECKS PASSED');
process.exit(failed.length ? 1 : 0);
