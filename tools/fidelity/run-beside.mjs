#!/usr/bin/env node
/** Headless run of the strip-bake-beside-Journey measurement: node tools/fidelity/run-beside.mjs --url http://localhost:8788/ --out <file> [--phone] */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']] : a), []));
const browser = await launchHeadless();
const ctx = await browser.newContext(args.phone ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = []; page.on('console', (m) => { if (['error'].includes(m.type())) errors.push(m.text().slice(0, 300)); }); page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
await page.goto(args.url || 'http://localhost:8788/', { waitUntil: 'commit' });
await page.waitForFunction(() => window.__beside, null, { timeout: 600000, polling: 1000 });
const r = await page.evaluate(() => window.__beside); r.errors = errors;
writeFileSync(resolve(args.out), JSON.stringify(r, null, 2));
console.log(r.gpu, '| canvases', JSON.stringify(r.journeyCanvases), '| errors', errors.length, errors.slice(0, 2));
await browser.close();
