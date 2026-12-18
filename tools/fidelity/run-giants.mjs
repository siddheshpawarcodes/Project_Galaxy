#!/usr/bin/env node
/**
 * Headless run of the gas-giant dev page on this computer:
 *   node tools/fidelity/run-giants.mjs --url "http://localhost:8791/giants?planet=jupiter&tier=1" --out <folder outside the repo> [--name <file prefix>]
 * Timing runs must go through the shared GPU lock wrapper when other agents share the GPU.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const out = resolve(args.out || '.'); mkdirSync(out, { recursive: true });
const w = Number(new URL(args.url || 'http://x/?').searchParams.get('w') || 1280), h = Number(new URL(args.url || 'http://x/?').searchParams.get('h') || 720);
const browser = await launchHeadless();
const page = await (await browser.newContext({ viewport: { width: w + 20, height: h + 20 } })).newPage();
const errors = []; page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 500)); }); page.on('pageerror', (e) => errors.push(String(e).slice(0, 500)));
await page.goto(args.url || 'http://localhost:8791/giants', { waitUntil: 'commit' });
await page.waitForFunction(() => window.__giantsReport, null, { timeout: Number(args.timeout || 1200000), polling: 1000 }).catch((e) => errors.push('timeout ' + e.message.slice(0, 100)));
const r = await page.evaluate(() => ({ r: window.__giantsReport, i: window.__giantsImages })).catch(() => ({ r: null, i: {} }));
const name = args.name || 'giants';
if (r.r) { r.r.errors = errors; writeFileSync(join(out, `${name}.json`), JSON.stringify(r.r, null, 2)); }
for (const [k, v] of Object.entries(r.i || {})) { const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(String(v)); if (m) writeFileSync(join(out, `${k}.${m[1] === 'png' ? 'png' : 'jpg'}`), Buffer.from(m[2], 'base64')); }
console.log(r.r ? (r.r.error ? 'ERROR ' + r.r.error : `${r.r.gpu} | ${r.r.planet || ''} ${r.r.tier || ''}`) : 'no report', '| console:', errors.length, errors.slice(0, 6));
await browser.close();
