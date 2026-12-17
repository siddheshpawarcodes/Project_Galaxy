#!/usr/bin/env node
/**
 * Headless run of the procedural-fidelity prototype on this computer (no window appears): screenshots of Earth, Jupiter and Saturn at
 * the three detail levels and three distances, build/bake timings, frame statistics and the numeric checks (land and cloud fraction).
 * Needs the dev server:  node tools/gpu-bench/serve.mjs --out <folder> --port 8788
 *
 *   node tools/fidelity/run.mjs --url http://localhost:8788/lab --out <folder outside the repo> [--only earth2] [--bloom] [--size 1280x800]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
if (!args.out) { console.error('usage: run.mjs --url <lab url> --out <folder> [--only earth2] [--bloom] [--size WxH]'); process.exit(2); }
const url = args.url || 'http://localhost:8788/lab';
const out = resolve(args.out); mkdirSync(out, { recursive: true });
const [w, h] = String(args.size || '1280x800').split('x').map(Number);
const VIEWS = [['far', 11], ['mid', 5], ['close', 1.6]];
const FOCUS = { earth: [4.71, 35], jupiter: [0.6, -22], saturn: [0, 0] }; // object longitude (rad), latitude (deg) turned to face the camera
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launchHeadless();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text().slice(0, 400)}`); });
await page.goto(`${url}?planet=earth&level=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__lab && window.__lab.info().ready, null, { timeout: 60000 }).catch(() => {});
const info = await page.evaluate(() => window.__lab.info());
console.log('GPU:', info.gpu, '| parallel compile:', info.parallelCompile);
const report = { when: new Date().toISOString(), gpu: info.gpu, results: [] };

for (const planet of ['earth', 'jupiter', 'saturn']) {
  for (const lv of [0, 1, 2]) {
    if (args.only && args.only !== `${planet}${lv}`) continue;
    await page.evaluate(() => { window.__lab.setView(3.2, 0.1, 0.12); window.__lab.resetFrames(); });
    const build = await page.evaluate(([p, l, b]) => window.__lab.set(p, l, b), [planet, lv, !!args.bloom]);
    await page.evaluate(([lon, lat]) => window.__lab.focus(lon, lat), FOCUS[planet]);
    const r = { build, views: {}, fractions: null };
    for (const [name, d] of VIEWS) {
      await page.evaluate((d_) => window.__lab.setView(d_), d);
      await sleep(900);
      r.views[name] = await page.evaluate(() => window.__lab.measure(60));
      await page.screenshot({ path: join(out, `${planet}-L${lv}-${name}${args.bloom ? '-bloom' : ''}.png`) });
    }
    if (planet === 'earth') r.fractions = await page.evaluate(() => window.__lab.earthFractions());
    report.results.push(r);
    console.log(`${planet} L${lv}: first pixel ${build.firstPixelMs} ms, fully baked ${build.completeMs} ms, ${build.bakedMB} MB, frames during bake p50/p95/max ${build.bakeFrameStats.p50}/${build.bakeFrameStats.p95}/${build.bakeFrameStats.max} | mid synced render ${r.views.mid.syncedRenderMs.p50} ms${r.fractions ? ` | land ${r.fractions.landFraction}, cloud ${r.fractions.cloudFraction}` : ''}`);
  }
}
report.errors = errors.slice(0, 30);
writeFileSync(join(out, 'fidelity-run.json'), JSON.stringify(report, null, 2));
if (errors.length) console.log('CONSOLE:', errors.slice(0, 8));
await browser.close();
