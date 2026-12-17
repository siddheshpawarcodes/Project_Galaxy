#!/usr/bin/env node
/**
 * Journey <-> Explore transition check (headless). For several Journey sections it opens Explore, compares where the Journey's
 * planet was on screen with where Explore put the same planet when its canvas started to dissolve in (the match-cut), records
 * frames through the dissolve, the glide and the way back, and checks that the exit lands on the Journey's picture again.
 *
 *   node tools/explore/transition-check.mjs --url http://localhost:3100/ --out <folder outside the repo> [--profile desktop|phone]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
if (!args.out) { console.error('usage: transition-check.mjs --url <site> --out <folder> [--profile desktop|phone]'); process.exit(2); }
const base = (args.url || 'http://localhost:3100/').replace(/\?.*$/, '');
const out = resolve(args.out); mkdirSync(out, { recursive: true });
const prof = args.profile === 'phone' ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
const name = args.profile === 'phone' ? 'phone' : 'desktop';
const sections = String(args.sections || 'capabilities,ignition,orbit,work,about,contact').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await launchHeadless();
const results = [];
for (const sec of sections) {
  const ctx = await browser.newContext(prof);
  const page = await ctx.newPage();
  await page.goto(`${base}?explore&debug`, { waitUntil: 'load' });
  await page.waitForSelector('.explore-entry button', { timeout: 30000 });
  await page.evaluate((id) => window.scrollTo({ top: document.getElementById(id).offsetTop, behavior: 'instant' }), sec);
  await sleep(Number(args.settle || 9000)); // the Journey's planet maps are painted in a worker; a planet fades in once ready
  await page.screenshot({ path: join(out, `${name}-${sec}-a-journey.png`) });
  await page.click('.explore-entry button');
  await page.waitForFunction(() => window.__exploreMatchScreen !== undefined && document.querySelector('.xp-canvas.xp-on'), null, { timeout: 60000 });
  const m = await page.evaluate(() => ({ match: window.__exploreMatch, screen: window.__exploreMatchScreen, W: innerWidth, H: innerHeight }));
  await sleep(260); await page.screenshot({ path: join(out, `${name}-${sec}-b-dissolve.png`) });
  await sleep(900); await page.screenshot({ path: join(out, `${name}-${sec}-c-gliding.png`) });
  await page.waitForFunction(() => !window.__explore.handle.isFlying(), null, { timeout: 30000 });
  await sleep(500); await page.screenshot({ path: join(out, `${name}-${sec}-d-explore.png`) });
  // Fly somewhere else first so the exit has to come all the way back.
  await page.keyboard.press('9'); await page.waitForFunction(() => window.__explore.handle.isFocus('neptune') && !window.__explore.handle.isFlying(), null, { timeout: 40000 });
  await page.keyboard.press('Escape');
  await sleep(1500); await page.screenshot({ path: join(out, `${name}-${sec}-e-returning.png`) });
  await page.waitForFunction(() => !document.querySelector('.xp'), null, { timeout: 40000 });
  const ex = await page.evaluate(() => window.__exploreExitScreen);
  await sleep(600); await page.screenshot({ path: join(out, `${name}-${sec}-f-journey-after.png`) });
  const r = { section: sec, matched: !!m.match };
  if (m.match && m.screen) {
    const ex0 = (m.match.fx * 0.5 + 0.5) * m.W, ey0 = (-m.match.fy * 0.5 + 0.5) * m.H, er0 = m.match.sf * m.H / 2;
    r.entry = { journeyPx: [Math.round(ex0), Math.round(ey0), Math.round(er0)], explorePx: [Math.round(m.screen.x), Math.round(m.screen.y), Math.round(m.screen.r)], errPx: +Math.max(Math.abs(ex0 - m.screen.x), Math.abs(ey0 - m.screen.y), Math.abs(er0 - m.screen.r)).toFixed(1) };
  }
  if (ex && ex.target && ex.screen) {
    const t = ex.target, ex1 = (t.fx * 0.5 + 0.5) * m.W, ey1 = (-t.fy * 0.5 + 0.5) * m.H, er1 = t.sf * m.H / 2;
    r.exit = { journeyPx: [Math.round(ex1), Math.round(ey1), Math.round(er1)], explorePx: [Math.round(ex.screen.x), Math.round(ex.screen.y), Math.round(ex.screen.r)], errPx: +Math.max(Math.abs(ex1 - ex.screen.x), Math.abs(ey1 - ex.screen.y), Math.abs(er1 - ex.screen.r)).toFixed(1) };
  }
  results.push(r);
  console.log(JSON.stringify(r));
  await ctx.close();
}
await browser.close();
writeFileSync(join(out, `${name}-transition.json`), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.matched && ((r.entry?.errPx ?? 99) > 3 || (r.exit?.errPx ?? 99) > 3));
console.log(bad.length ? `MISMATCH in ${bad.map((b) => b.section).join(', ')}` : 'MATCH-CUT OK (entry and exit within 3 px)');
process.exit(bad.length ? 1 : 0);
