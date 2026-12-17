#!/usr/bin/env node
/**
 * Runs the GPU bake bench in a headless Chrome (no window on your screen) against a running `serve.mjs`.
 *   node tools/gpu-bench/run-headless.mjs --label mac-chrome [--url http://127.0.0.1:8787/] [--quick] [--width 1280 --height 800 --dpr 1]
 */
import { launchHeadless } from '../lib/playwright.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']] : a), []));
const base = args.url || 'http://127.0.0.1:8787/';
const label = args.label || 'headless';
const url = `${base}?auto=1&label=${encodeURIComponent(label)}${args.quick ? '&quick=1' : ''}${args.cold ? '&cold=1' : ''}`;

const browser = await launchHeadless(args.software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []);
const context = await browser.newContext({ viewport: { width: Number(args.width || 1280), height: Number(args.height || 800) }, deviceScaleFactor: Number(args.dpr || 1) });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${String(e).slice(0, 300)}`));
await page.goto(url, { waitUntil: 'load' });
try { await page.waitForFunction(() => document.body.dataset.done, null, { timeout: Number(args.timeout || 600) * 1000, polling: 1000 }); }
catch { console.log('TIMEOUT waiting for the bench'); }
const done = await page.evaluate(() => document.body.dataset.done);
const text = await page.evaluate(() => document.getElementById('log').textContent);
console.log(text);
if (logs.length) console.log('--- browser console ---\n' + logs.slice(0, 12).join('\n'));
console.log(`finished: ${done}`);
await browser.close();
process.exit(done === '1' ? 0 : 1);
