#!/usr/bin/env node
/** Headless run of the feasibility benches on this computer: node tools/fidelity/run-feas.mjs --url http://localhost:8788/feas --out <folder> */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const out = resolve(args.out || '.'); mkdirSync(out, { recursive: true });
const browser = await launchHeadless();
const page = await (await browser.newContext({ viewport: { width: 400, height: 300 } })).newPage();
const errors = []; page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 300)); });
await page.goto(args.url || 'http://localhost:8788/feas', { waitUntil: 'commit' });
await page.waitForFunction(() => window.__feasThumbs, null, { timeout: 600000 });
const r = await page.evaluate(() => ({ r: window.__feas, t: window.__feasThumbs }));
r.r.errors = errors;
writeFileSync(join(out, 'feas-mac.json'), JSON.stringify(r.r, null, 2));
for (const [k, v] of Object.entries(r.t)) { const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(v)); if (m) writeFileSync(join(out, `${k}-mac.jpg`), Buffer.from(m[1], 'base64')); }
console.log(r.r.gpu, '| console:', errors.length, errors.slice(0, 3));
await browser.close();
