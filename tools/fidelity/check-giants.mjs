#!/usr/bin/env node
/**
 * Numeric checks of the baked gas giants (stage 2.2). Needs the dev server (node tools/gpu-bench/serve.mjs --out <folder> --port 8791).
 *   node tools/fidelity/check-giants.mjs [--base http://localhost:8791] [--tier 1]
 * Jupiter: the zonal-mean brightness of the baked map against planetographic latitude; every main belt and zone must sit within 3 degrees of
 * its published latitude (JUPITER_CHECK in app/lib/universe/giants/params.ts, authored from memory: this is a self-consistency check of the
 * bake against that table, not a check of the table against the sky). Saturn: the north polar region's edge must be a regular hexagon, and the
 * planet's shadow on the rings must match the analytic shadow ellipse (the ring-shadow geometry; see docs/stage-2-2-giants.md).
 * Exits 1 when a check fails.
 */
import { launchHeadless } from '../lib/playwright.mjs';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const base = args.base || 'http://localhost:8791', tier = args.tier ?? '1';
const browser = await launchHeadless();
let failed = false;
for (const planet of ['jupiter', 'saturn']) {
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 740 } })).newPage();
  await page.goto(`${base}/giants?mode=check&planet=${planet}&tier=${tier}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__giantsReport, null, { timeout: 600000, polling: 1000 });
  const r = await page.evaluate(() => window.__giantsReport);
  if (r.error) { console.log(planet, 'ERROR', r.error.split('\n')[0]); failed = true; continue; }
  console.log(`\n${planet} (tier ${r.tier}) ${r.pass ? 'PASS' : 'FAIL'}`);
  for (const c of r.checks) console.log(' ', c.pass ? 'ok  ' : 'FAIL', JSON.stringify(c));
  if (!r.pass) failed = true;
  await page.close();
}
// Saturn's rings: the planet's shadow on the rings (straight-down view; the half-width of the shadow strip against the analytic ellipse of the oblate
// planet's shadow cylinder, at three sun elevations) - measured on rendered pixels
{
  const page = await (await browser.newContext({ viewport: { width: 1620, height: 1020 } })).newPage();
  await page.goto(`${base}/giants?mode=scene&planet=saturn&tier=0&w=1600&h=1000&notime=1&only=none&ringcheck=1`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__giantsReport, null, { timeout: 600000, polling: 1000 });
  const r = await page.evaluate(() => window.__giantsReport);
  if (r.error || !r.ringChecks) { console.log('\nsaturn rings ERROR', (r.error || 'no ringChecks').split('\n')[0]); failed = true; }
  else {
    console.log(`\nsaturn rings, planet shadow on the rings ${r.ringChecksPass ? 'PASS' : 'FAIL'}`);
    for (const c of r.ringChecks) console.log(' ', c.pass ? 'ok  ' : 'FAIL', JSON.stringify(c));
    if (!r.ringChecksPass) failed = true;
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
