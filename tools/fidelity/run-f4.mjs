#!/usr/bin/env node
/** Headless run of the F4 relief experiment on this computer: node tools/fidelity/run-f4.mjs --url http://localhost:8788/f4 --out <file.json> */
import { writeFileSync } from 'node:fs';
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const browser = await launchHeadless();
const page = await (await browser.newContext({ viewport: { width: 400, height: 300 } })).newPage();
const errors = []; page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 300)); });
await page.goto(args.url || 'http://localhost:8788/f4', { waitUntil: 'commit' });
await page.waitForFunction(() => window.__f4 || document.getElementById('o').textContent.includes('missing'), null, { timeout: 180000 });
const r = await page.evaluate(() => window.__f4 || null);
if (!r) { console.log('no result', errors); process.exit(1); }
r.errors = errors; if (args.out) writeFileSync(args.out, JSON.stringify(r, null, 2));
console.log(`${r.gpu} | ${r.rows.length} rows in ${r.ms} ms | console: ${errors.length}`);
await browser.close();
