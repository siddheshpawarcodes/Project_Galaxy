#!/usr/bin/env node
/** Headless run of the tiled-surface spike on this computer: node tools/fidelity/run-tiles.mjs --url "http://localhost:8788/tiles?mode=hold" --out <folder> */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const out = resolve(args.out || '.'); mkdirSync(out, { recursive: true });
const browser = await launchHeadless();
const page = await (await browser.newContext({ viewport: { width: 1300, height: 740 } })).newPage();
const errors = []; page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 400)); }); page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
await page.goto(args.url || 'http://localhost:8788/tiles', { waitUntil: 'commit' });
await page.waitForFunction(() => window.__tilesReport, null, { timeout: 900000, polling: 1000 }).catch((e) => errors.push('timeout ' + e.message.slice(0, 100)));
const r = await page.evaluate(() => ({ r: window.__tilesReport, i: window.__tilesImages })).catch(() => ({ r: null, i: {} }));
if (r.r) { r.r.errors = errors; writeFileSync(join(out, 'tiles-mac.json'), JSON.stringify(r.r, null, 2)); }
for (const [k, v] of Object.entries(r.i || {})) { const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(v)); if (m) writeFileSync(join(out, `${k}.jpg`), Buffer.from(m[1], 'base64')); }
console.log(r.r ? `${r.r.gpu} | cache ${r.r.cacheMB} MB` : 'no report', '| console:', errors.length, errors.slice(0, 4));
await browser.close();
