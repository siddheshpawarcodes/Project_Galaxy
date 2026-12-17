#!/usr/bin/env node
/**
 * Journey parity capture: screenshots of the page at fixed scroll positions (desktop and phone) plus a deterministic DOM
 * snapshot, taken in a HEADLESS browser (no window appears). Compare two captures with compare.mjs.
 *
 *   node tools/parity/capture.mjs --url http://localhost:3100/ --out <folder outside the repo> [--profiles desktop,phone]
 *                                 [--realtime] [--load-ticks 600] [--settle-ticks 200] [--structure-only]
 *
 * DETERMINISTIC MODE (default). The scene is driven by wall-clock time (planet spin, clouds, galaxy rotation, launch shake)
 * and by Math.random (asteroids, comets, Mars stars), so two captures of the same build look different. In this mode the
 * TEST BROWSER (not the site) gets: a seeded Math.random, a virtual clock (performance.now / Date.now / requestAnimationFrame
 * advance exactly 1/60 s per frame), and a pause between frames. The clock is anchored to the frame on which the scene
 * creates its WebGL context, and every screenshot is taken after an exact number of frames with the clock paused, so the
 * same build gives (nearly) the same pixels. `--realtime` turns this off (wall-clock waits, as a visitor would see it).
 *
 * Keep captures out of the repo (they are large binaries). See docs/parity.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']] : a), []));
if (!args.out) { console.error('usage: capture.mjs --url <site url> --out <folder> [--profiles desktop,phone] [--realtime] [--load-ticks n] [--settle-ticks n]'); process.exit(2); }
const url = args.url || 'http://localhost:3100/';
const out = resolve(args.out);
const deterministic = !args.realtime;
const LOAD_TICKS = Number(args['load-ticks'] || 600);     // 10 s of virtual time after the scene starts, before the first screenshot
const SETTLE_TICKS = Number(args['settle-ticks'] || 200); // 3.3 s of virtual time after each scroll jump
const settleMs = Number(args.settle || 3000), loadWaitMs = Number(args['load-wait'] || 8000); // real-time mode only
const wanted = String(args.profiles || 'desktop,phone').split(',');

const PROFILES = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  phone: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const SECTION_IDS = ['hero', 'capabilities', 'services', 'ignition', 'liftoff', 'orbit', 'landing', 'mission', 'work', 'about', 'contact'];
const START_POSITIONS = ['capabilities', 'services', 'work', 'about', 'contact'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs inside the page BEFORE any site script (Playwright addInitScript). Serialised, so it must be self-contained. */
function installVirtualClock() {
  const w = window;
  let s = 0x9e3779b9;
  Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  const realRaf = w.requestAnimationFrame.bind(w);
  const STEP = 1000 / 60;
  let t = 1000, nextId = 1, scheduled = false, paused = false, target = -1, waiter = null;
  const q = [];
  w.__ticks = 0;
  w.__sceneStart = -1;
  w.__realNow = performance.now.bind(performance);
  performance.now = () => t;
  Date.now = () => 1.78e12 + t;
  const tick = () => {
    scheduled = false;
    if (paused) return;
    t += STEP; w.__ticks++;
    const run = q.splice(0);
    for (const e of run) { try { e.cb(t); } catch (err) { setTimeout(() => { throw err; }); } }
    if (target >= 0 && w.__ticks >= target) { paused = true; target = -1; const done = waiter; waiter = null; if (done) done(w.__ticks); return; }
    if (q.length && !scheduled) { scheduled = true; realRaf(tick); }
  };
  w.requestAnimationFrame = (cb) => { const id = nextId++; q.push({ id, cb }); if (!scheduled && !paused) { scheduled = true; realRaf(tick); } return id; };
  w.cancelAnimationFrame = (id) => { const i = q.findIndex((e) => e.id === id); if (i >= 0) q.splice(i, 1); };
  /** Run frames until the tick counter reaches n, then pause. */
  w.__runTo = (n) => new Promise((res) => { if (w.__ticks >= n) { paused = true; res(w.__ticks); return; } target = n; waiter = res; paused = false; if (!scheduled) { scheduled = true; realRaf(tick); } });
  // The scene starts on the frame where it creates its WebGL context: that is the anchor for every later screenshot.
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const ctx = gc.call(this, type, ...rest);
    if (ctx && /webgl/.test(String(type)) && w.__sceneStart < 0) w.__sceneStart = w.__ticks;
    return ctx;
  };
}

const browser = await launchHeadless();
const meta = { harnessVersion: 2, capturedAt: new Date().toISOString(), url, browser: browser.version(), deterministic, loadTicks: LOAD_TICKS, settleTicks: SETTLE_TICKS, tickMs: +(1000 / 60).toFixed(3), settleMs, loadWaitMs, profiles: {} };

for (const name of wanted) {
  const prof = PROFILES[name];
  if (!prof) { console.error('unknown profile ' + name); continue; }
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext(prof);
  if (deterministic) await context.addInitScript(installVirtualClock);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 200)); });
  await page.goto(url, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' });

  let anchor = 0;
  if (deterministic) {
    await page.waitForFunction(() => window.__sceneStart >= 0, null, { timeout: 60000, polling: 100 });
    anchor = await page.evaluate(() => window.__sceneStart);
    await page.evaluate((n) => window.__runTo(n), anchor + LOAD_TICKS); // the 3D scene is lazy-loaded; planet maps bake in a worker
    await sleep(Math.max(0, loadWaitMs - 4000)); // real-time floor so worker bakes have finished even on a slow machine
  } else {
    await sleep(loadWaitMs);
  }

  const info = await page.evaluate(({ ids }) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no webgl2',
      innerWidth: innerWidth, innerHeight: innerHeight, devicePixelRatio: devicePixelRatio,
      sections: ids.map((id) => { const el = document.getElementById(id); return el ? { id, top: Math.round(el.offsetTop), height: Math.round(el.offsetHeight) } : { id, missing: true }; }),
      docHeight: document.documentElement.scrollHeight,
    };
  }, { ids: SECTION_IDS });

  const sec = Object.fromEntries(info.sections.filter((s) => !s.missing).map((s) => [s.id, s]));
  const vh = info.innerHeight, maxY = Math.max(0, info.docHeight - vh);
  const clamp = (y) => Math.max(0, Math.min(maxY, Math.round(y)));
  const positions = [{ key: 'hero-top', y: 0 }, { key: 'hero-dive', y: clamp(sec.hero ? sec.hero.height * 0.6 : vh) }];
  for (const id of SECTION_IDS.slice(1)) if (sec[id]) positions.push({ key: `${id}-mid`, y: clamp(sec[id].top + sec[id].height / 2 - vh / 2) });
  for (const id of START_POSITIONS) if (sec[id]) positions.push({ key: `${id}-start`, y: clamp(sec[id].top) });
  positions.push({ key: 'page-end', y: maxY });
  positions.sort((a, b) => a.y - b.y);

  // Start at the top and walk down, as a visitor would; the scene eases toward the scroll position.
  if (deterministic) { await page.evaluate(() => scrollTo(0, 0)); await page.evaluate((n) => window.__runTo(n), anchor + LOAD_TICKS + SETTLE_TICKS); }
  else { await page.evaluate(() => scrollTo(0, 0)); await sleep(1500); }
  const shots = [];
  for (const p of args['structure-only'] ? [] : positions) { // --structure-only: DOM and CSS snapshot without screenshots (seconds, not minutes)
    await page.evaluate((y) => scrollTo(0, y), p.y);
    if (deterministic) {
      await page.evaluate((n) => window.__runTo(n), anchor + LOAD_TICKS + SETTLE_TICKS * (shots.length + 2)); // exact frame count, then paused
      await sleep(1200); // lets real-time timers (e.g. the mission clock text) repaint with the paused virtual time
      // CSS and Web animations (terminal typing, ticker, caret, mock-up highlights) run on the browser's real clock, which the
      // virtual clock cannot control, so their frame depended on machine speed. Seek each one to a fixed state: finite ones to
      // their end, endless ones to their start. Same source gives the same picture regardless of load.
      await page.evaluate(() => {
        for (const a of document.getAnimations()) {
          try {
            const t = a.effect && a.effect.getComputedTiming();
            a.pause();
            a.currentTime = t && Number.isFinite(t.endTime) ? t.endTime : 0;
          } catch { /* animation without timing: leave it */ }
        }
      });
      await sleep(250);
    } else {
      await sleep(settleMs);
    }
    const file = `${String(shots.length).padStart(2, '0')}-${p.key}.png`;
    // Shooting stars are launched on a real-time timer from a random place and cross the screen for about a second, so one can
    // land in a screenshot by chance. Hide them for the screenshot only (the `style` option is removed again straight away).
    // Do not inject a <style> into the page instead: React's hydration can remove it, which changes the element count.
    await page.screenshot({ path: join(dir, file), type: 'png', ...(deterministic ? { style: '.shoot{visibility:hidden !important}' } : {}) });
    const actualY = await page.evaluate(() => Math.round(scrollY));
    shots.push({ key: p.key, file, y: p.y, actualY });
    process.stdout.write(`  ${name} ${p.key} @${actualY}\n`);
  }

  // Deterministic page structure: must be byte-identical between captures of the same source.
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(500);
  const dom = await page.evaluate(({ ids }) => {
    const sha = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); };
    const text = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
    return {
      title: document.title,
      lang: document.documentElement.lang,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: innerWidth,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      // `.shoot` (a shooting star) is appended to <body> on a real-time timer and removed after its animation, so a snapshot
      // can catch one or none. It is decoration, not page structure: leave it out of every count.
      // Stylesheet <link>s are bundler output: how many there are depends on how the CSS was split into chunks, not on the page's
      // structure, so they are left out of the count (they were the false positive in the first Phase 1 parity run). What the
      // stylesheets CONTAIN is checked separately and strictly: see `css` below and compareCss() in compare.mjs.
      elementCount: document.querySelectorAll('*:not(.shoot):not(link[rel~="stylesheet"]):not(link[rel="preload"][as="style"])').length,
      stylesheetLinkCount: document.querySelectorAll('link[rel~="stylesheet"]').length,
      linkCount: document.querySelectorAll('a[href]').length,
      buttonCount: document.querySelectorAll('button').length,
      headings: [...document.querySelectorAll('h1,h2,h3')].map((h) => text(h)).slice(0, 80),
      navLabels: [...document.querySelectorAll('[data-nav]')].map((e) => e.getAttribute('data-nav')),
      canvasCount: document.querySelectorAll('canvas').length,
      // Diagnostics only (compare.mjs does not gate on these): helps identify WHICH element differs if the count changes.
      tagCounts: Object.fromEntries([...document.querySelectorAll('*:not(.shoot)')].reduce((m, e) => m.set(e.tagName.toLowerCase(), (m.get(e.tagName.toLowerCase()) || 0) + 1), new Map())),
      bodyChildren: [...document.body.children].filter((e) => !e.classList.contains('shoot')).map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')),
      headChildCount: document.head.children.length,
      css: (() => {
        // Every rule of every stylesheet, in cascade order, as normalised text. Nested at-rules carry their condition.
        const norm = (t) => t.replace(/\s+/g, ' ').trim();
        const out = [], parts = [], unreadable = [];
        const walk = (rules, ctx) => {
          for (const r of rules) {
            if (r.cssRules && r.conditionText !== undefined) walk(r.cssRules, ctx + '@' + (r.constructor.name.replace('CSS', '').replace('Rule', '').toLowerCase()) + ' (' + norm(r.conditionText) + ') ');
            else if (r.cssRules && r.selectorText === undefined && r.name === undefined) walk(r.cssRules, ctx + norm(r.cssText.split('{')[0]) + ' ');
            else { out.push(ctx + norm(r.cssText)); parts.push(r.selectorText !== undefined ? [ctx, norm(r.selectorText), norm(r.style.cssText)] : null); } // parts: [context, selector list, declarations] for the reorder analysis
          }
        };
        for (const sheet of document.styleSheets) {
          try { walk(sheet.cssRules, ''); } catch { unreadable.push(sheet.href || 'inline'); }
        }
        return { rules: out, parts, unreadable };
      })(),
      fontsStatus: document.fonts.status,
      sections: ids.map((id) => {
        const el = document.getElementById(id);
        if (!el) return { id, missing: true };
        return { id, top: Math.round(el.offsetTop), height: Math.round(el.offsetHeight), elementCount: el.querySelectorAll('*').length, textHash: sha(text(el)), textLength: text(el).length };
      }),
    };
  }, { ids: SECTION_IDS });
  const { css, ...domOnly } = dom;
  writeFileSync(join(dir, 'dom.json'), JSON.stringify(domOnly, null, 2));
  writeFileSync(join(dir, 'css.json'), JSON.stringify(css, null, 1));

  // Frame rate of the live scene (informational; real-time mode only, since the virtual clock is always 60 Hz).
  const fps = {};
  if (!deterministic) {
    for (const [label, y] of [['hero-top', 0], ['services-mid', sec.services ? clamp(sec.services.top + sec.services.height / 2 - vh / 2) : 0]]) {
      await page.evaluate((yy) => scrollTo(0, yy), y);
      await sleep(2500);
      fps[label] = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 3000 ? requestAnimationFrame(f) : res(Math.round((n / ((performance.now() - t0) / 1000)) * 10) / 10); }; requestAnimationFrame(f); }));
    }
  }
  meta.profiles[name] = { ...prof, renderer: info.renderer, innerWidth: info.innerWidth, innerHeight: info.innerHeight, docHeight: info.docHeight, sections: info.sections, sceneStartTick: anchor, shots, fps, pageProblems: problems.slice(0, 10) };
  await context.close();
}
writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
await browser.close();
console.log(`captured to ${out} (${deterministic ? 'deterministic' : 'real-time'} mode)`);
