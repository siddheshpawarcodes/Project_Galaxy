#!/usr/bin/env node
/**
 * Checks for the Earth land table (Phase 2, stage 2.1b): app/lib/universe/data/earth-land.ts and earth-land-decode.ts.
 * Not run by the build and not imported by the site; run it after regenerating the table or editing the decoder:
 *
 *   npm run check:earth
 *   node scripts/check-earth-land.mjs --png <existing folder>    also writes land-mask and coast-distance previews there
 *
 * It decodes the table, rasterises it, and asserts: the decoder on small hand-made shapes (a hole, an antimeridian pair, a pole
 * cap, degenerate masks), structure (seam and pole values exact, one hole that is the Caspian), the land fraction of the sphere,
 * 75 reference points (the dataset's own answers: the Caspian is a hole, big lakes and the Aral Sea are land, Antarctic ice
 * shelves are not), agreement of the mask with the exact point query, continuity across the antimeridian, and the coast
 * distance against (a) a brute-force nearest-pixel search and (b) a brute-force distance to the vector coast. It also prints
 * timings and sizes.
 * TypeScript is loaded the way scripts/check-universe.mjs does it (transpile, then import as a data: module), which works
 * because the decoder has no imports.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'app', 'lib', 'universe', 'data');

async function load(file) {
  const out = ts.transpileModule(readFileSync(join(dataDir, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(out).toString('base64'));
}
const dec = await load('earth-land-decode.ts');
const tab = await load('earth-land.ts');
const { EARTH_LAND_B64: B64, EARTH_LAND_META: META } = tab;
const { EARTH_RADIUS_KM, KM_PER_DEG } = dec;

let failed = 0, passed = 0;
const fail = (msg) => { failed++; console.error('  FAIL ' + msg); };
const check = (cond, msg) => { if (cond) passed++; else fail(msg); };
const ms = (t) => `${t.toFixed(0)} ms`;
const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;
const time = (fn, runs = 3) => {
  const t = [];
  let r;
  for (let i = 0; i < runs; i++) { const t0 = performance.now(); r = fn(); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  return { result: r, first: t.length ? t[0] : 0, median: t[t.length >> 1] };
};
/** Small deterministic PRNG so the sampled checks are the same on every run. */
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------------------------------------------------------------
console.log('decoder on hand-made shapes');
{
  /** rings: arrays of [lon, lat] degrees (closed implicitly), hole flag; quantised at 100 per degree. */
  const make = (rings) => {
    const qq = 100, x = [], y = [], start = [0], hole = [];
    for (const [pts, h] of rings) { for (const [lo, la] of pts) { x.push(Math.round(lo * qq)); y.push(Math.round(la * qq)); } start.push(x.length); hole.push(h ? 1 : 0); }
    return { qPerDeg: qq, ringCount: rings.length, pointCount: x.length, start: Uint32Array.from(start), hole: Uint8Array.from(hole), x: Int32Array.from(x), y: Int32Array.from(y) };
  };
  const count = (m) => m.reduce((a, b) => a + b, 0);
  // a 20 x 20 degree square with a 4 x 4 degree hole: on a 1-degree raster, centres inside are 400 - 16
  const square = make([[[[-10, -10], [-10, 10], [10, 10], [10, -10]], false], [[[-2, -2], [2, -2], [2, 2], [-2, 2]], true]]);
  check(count(dec.rasteriseLand(square, 360, 180)) === 384, 'a square with a square hole must rasterise to 400 - 16 pixels');
  const sq = dec.buildLandIndex(square);
  check(dec.landAt(sq, 5, 5) && !dec.landAt(sq, 0, 0) && !dec.landAt(sq, 15, 15) && dec.landAt(sq, -9, 9) && !dec.landAt(sq, 10.5, 0), 'landAt on a square with a hole');
  // two halves of an island that straddle the antimeridian (each half is its own ring, as in the source data)
  const seam = make([[[[170, 0], [170, 10], [180, 10], [180, 0]], false], [[[-180, 0], [-180, 10], [-170, 10], [-170, 0]], false]]);
  const seamMask = dec.rasteriseLand(seam, 360, 180), seamIdx = dec.buildLandIndex(seam);
  check(count(seamMask) === 200 && seamMask[85 * 360 + 359] === 1 && seamMask[85 * 360] === 1 && seamMask[85 * 360 + 180] === 0, 'an island cut at the antimeridian must be land on both sides');
  check(dec.landAt(seamIdx, 5, 179.99) && dec.landAt(seamIdx, 5, -179.99) && dec.landAt(seamIdx, 5, 180) && !dec.landAt(seamIdx, 15, 180), 'landAt on both sides of the antimeridian');
  // a polar cap: the ring runs along lat -90 like Antarctica's
  const cap = make([[[[-180, -80], [-180, -90], [180, -90], [180, -80]], false]]);
  const capMask = dec.rasteriseLand(cap, 360, 180), capIdx = dec.buildLandIndex(cap);
  check(count(capMask) === 360 * 10 && capMask[179 * 360 + 7] === 1 && capMask[100 * 360 + 7] === 0, 'a cap south of lat -80 must fill the 10 southern pixel rows');
  check(dec.landAt(capIdx, -90, 123) && dec.landAt(capIdx, -85, 0) && !dec.landAt(capIdx, -79, 0) && !dec.landAt(capIdx, 90, 0), 'landAt at the poles');
  // coast distance on degenerate masks, and across the antimeridian (land in columns 0..3 only, so column 63 is next to it)
  const allSea = dec.coastDistanceKm(new Uint8Array(64 * 32), 64, 32), allLand = dec.coastDistanceKm(new Uint8Array(64 * 32).fill(1), 64, 32);
  const far32 = Math.fround(dec.COAST_DISTANCE_FAR_KM); // the output is a Float32Array
  check(allSea.every((d) => d === -far32) && allLand.every((d) => d === far32), 'a mask without a coast must give +-COAST_DISTANCE_FAR_KM everywhere');
  const strip = new Uint8Array(64 * 32);
  for (let j = 0; j < 32; j++) strip.fill(1, j * 64, j * 64 + 4);
  const ds = dec.coastDistanceKm(strip, 64, 32), pxEq = (360 / 64) * KM_PER_DEG;
  check(ds[16 * 64 + 63] < 0 && ds[16 * 64 + 63] > -pxEq && ds[16 * 64] > 0 && ds[16 * 64 + 3] > 0 && ds[16 * 64 + 3] < pxEq && ds[16 * 64 + 4] < 0 && ds[16 * 64 + 4] > -pxEq, 'coast distance must wrap around the antimeridian and be signed');
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('table and structure');
const bytes = dec.base64ToBytes(B64);
check(bytes.length === META.tableBytes, `decoded ${bytes.length} bytes, metadata says ${META.tableBytes}`);
const tDecode = time(() => dec.decodeLand(B64), 7);
const land = tDecode.result;
const q = land.qPerDeg;
check(q === META.qPerDeg, 'qPerDeg in the stream differs from the metadata');
check(land.ringCount === META.rings && land.pointCount === META.points, `ring/point counts differ from metadata (${land.ringCount}/${land.pointCount})`);
check(land.hole.reduce((s, h) => s + h, 0) === META.holes, 'hole count differs from metadata');
check(META.licence.includes('public domain') && /^\d+\.\d+/.test(META.sourceVersion) && /^[0-9a-f]{64}$/.test(META.sourceSha256), 'metadata lacks licence, source version or source hash');

let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, seamPts = 0, polePts = 0;
for (let i = 0; i < land.pointCount; i++) {
  const x = land.x[i], y = land.y[i];
  if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  if (Math.abs(x) === 180 * q) seamPts++;
  if (y === -90 * q) polePts++;
}
check(minX >= -180 * q && maxX <= 180 * q && minY >= -90 * q && maxY < 90 * q, 'coordinates outside lon -180..180 or lat -90..90 (or a ring touches the North Pole)');
check(minX === -180 * q && maxX === 180 * q && minY === -90 * q, 'the antimeridian cut and the pole edge must sit exactly on +-180 and -90 (pinned corners)');
check(seamPts >= 20 && polePts >= 2, `too few seam or pole vertices (${seamPts}, ${polePts})`);
let badRing = 0, badWinding = 0, holeBox = null;
for (let r = 0; r < land.ringCount; r++) {
  const a = land.start[r], b = land.start[r + 1];
  if (b - a < 3) badRing++;
  let s = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = a; i < b; i++) {
    const k = i + 1 < b ? i + 1 : a;
    s += land.x[i] * land.y[k] - land.x[k] * land.y[i];
    x0 = Math.min(x0, land.x[i]); x1 = Math.max(x1, land.x[i]); y0 = Math.min(y0, land.y[i]); y1 = Math.max(y1, land.y[i]);
  }
  if ((s > 0) !== (land.hole[r] === 1)) badWinding++; // shapefile convention: outer = clockwise (negative), hole = counter-clockwise
  if (land.hole[r]) holeBox = [x0 / q, y0 / q, x1 / q, y1 / q];
}
check(badRing === 0, `${badRing} rings with fewer than 3 points`);
check(badWinding === 0, `${badWinding} rings whose winding disagrees with their hole flag`);
check(META.holes === 1 && holeBox && holeBox[0] > 44 && holeBox[2] < 56 && holeBox[1] > 35 && holeBox[3] < 49, `the one hole should be the Caspian Sea (lon 46-55, lat 36-47), got ${JSON.stringify(holeBox)}`);
console.log(`  ${land.ringCount} rings (${META.holes} hole, the Caspian: lon ${holeBox?.[0].toFixed(1)}..${holeBox?.[2].toFixed(1)}, lat ${holeBox?.[1].toFixed(1)}..${holeBox?.[3].toFixed(1)}), ${land.pointCount.toLocaleString()} points, ${seamPts} on the seam, ${polePts} on the pole edge`);

// ---------------------------------------------------------------------------------------------------------------------
console.log('land fraction');
const vectorKm2 = dec.landAreaKm2(land), sphereKm2 = 4 * Math.PI * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
const vectorPct = (100 * vectorKm2) / sphereKm2;
const maskFraction = (mask, w, h) => {
  let land = 0, all = 0;
  for (let j = 0; j < h; j++) {
    const c = Math.cos(((90 - ((j + 0.5) * 180) / h) * Math.PI) / 180);
    let n = 0;
    for (let i = j * w, e = i + w; i < e; i++) n += mask[i];
    land += n * c;
    all += w * c;
  }
  return (100 * land) / all;
};
const r2k = time(() => dec.rasteriseLand(land, 2048, 1024), 5);
const r4k = time(() => dec.rasteriseLand(land, 4096, 2048), 5);
const mask2k = r2k.result, mask4k = r4k.result;
const pct2k = maskFraction(mask2k, 2048, 1024), pct4k = maskFraction(mask4k, 4096, 2048);
console.log(`  vectors ${vectorPct.toFixed(3)} %, mask 2048x1024 ${pct2k.toFixed(3)} %, mask 4096x2048 ${pct4k.toFixed(3)} % (Earth: about 29.2 % including lakes, ice shelves and the Caspian shore)`);
check(pct2k > 28 && pct2k < 31 && pct4k > 28 && pct4k < 31, 'area-weighted land fraction must be between 28 and 31 percent');
check(Math.abs(pct4k - vectorPct) < 0.05 && Math.abs(pct2k - vectorPct) < 0.1, 'the mask area disagrees with the vector area: rings overlap or the rasteriser is wrong');

// ---------------------------------------------------------------------------------------------------------------------
console.log('exact point query');
const tIndex = time(() => dec.buildLandIndex(land), 3);
const index = tIndex.result;
/** name, lat, lon, expected land (1) or sea (0). Every answer was confirmed against the unsimplified Natural Earth source, not assumed. */
const REF = [
  ['mid-Pacific', 0, -140, 0], ['North Pacific', 30, -150, 0], ['South Pacific', -30, -130, 0], ['East Pacific', -10, -100, 0], ['West Pacific', 10, 160, 0],
  ['mid-Atlantic', 0, -30, 0], ['North Atlantic', 40, -40, 0], ['South Atlantic', -30, -15, 0], ['Indian Ocean', -20, 80, 0], ['Arabian Sea', 15, 65, 0],
  ['Southern Ocean 0E', -60, 0, 0], ['Southern Ocean 100E', -60, 100, 0], ['Southern Ocean 150W', -55, -150, 0], ['Southern Ocean 60W', -62, -60, 0],
  ['Arctic Ocean', 85, 0, 0], ['North Pole', 90, 0, 0], ['Norwegian Sea', 70, 0, 0], ['Gulf of Mexico', 25, -90, 0], ['Hudson Bay', 60, -85, 0],
  ['Mediterranean', 35, 18, 0], ['Black Sea', 43, 34, 0], ['North Sea', 56, 3, 0], ['Bay of Bengal', 15, 88, 0], ['Sea of Japan', 40, 135, 0], ['Red Sea', 20, 38.5, 0],
  ['Persian Gulf', 27, 51, 0], ['Caspian centre (a hole)', 42, 51, 0], ['Caspian south (a hole)', 37, 51, 0], ['Bering Sea W of seam', 60, 179.9, 0], ['Bering Sea E of seam', 60, -179.9, 0],
  ['Ross Ice Shelf (not land in this layer)', -80, 180, 0], ['Ronne Ice Shelf (not land in this layer)', -78, -60, 0],
  ['central Sahara', 23, 12, 1], ['Libyan desert', 26, 25, 1], ['Amazon', -3, -60, 1], ['Siberia', 62, 100, 1], ['Greenland ice sheet', 72, -40, 1],
  ['Antarctica interior', -80, 100, 1], ['Antarctica 75S 0E', -75, 0, 1], ['Antarctica 82S 90W', -82, -90, 1], ['South Pole', -90, 0, 1],
  ['central US', 40, -100, 1], ['Canada', 60, -105, 1], ['Gobi', 42, 105, 1], ['Congo', 0, 22, 1], ['India', 22, 78, 1], ['Arabia', 23, 45, 1], ['Tibet', 32, 88, 1],
  ['France', 46, 2, 1], ['Kazakh steppe', 48, 67, 1], ['Patagonia', -45, -70, 1], ['Australian outback', -25, 134, 1], ['Madagascar', -19, 47, 1], ['Borneo', 0, 114, 1],
  ['Honshu', 36, 138, 1], ['Great Britain', 53, -1.5, 1], ['South Island NZ', -44, 170, 1], ['Iceland', 65, -18, 1], ['Sumatra', -2, 102, 1],
  ['Aral Sea (land in this layer)', 45, 60, 1], ['Lake Victoria (land in this layer)', -1, 33, 1], ['Lake Superior (land in this layer)', 47.7, -87.5, 1],
  ['Lake Baikal (land in this layer)', 53.5, 108, 1], ['Lake Titicaca (land in this layer)', -15.9, -69.4, 1],
  ['Chukotka E of seam', 67, -179.9, 1], ['Chukotka W of seam', 67, 179.9, 1], ['Wrangel Island E of seam', 71.3, -179.95, 1], ['Wrangel Island W of seam', 71.3, 179.95, 1],
  ['Fiji Taveuni', -16.85, -179.97, 1], ['Fiji Vanua Levu', -16.6, 179.5, 1], ['Fiji Viti Levu', -17.8, 178.0, 1], ['Fiji seam island W', -16.8, 179.995, 1], ['Fiji seam island E', -16.8, -179.995, 1],
  ['Fiji open sea at the seam', -18.5, 180, 0], ['Fiji open sea E of Taveuni', -16.9, -179.9, 0],
];
let refWrong = 0;
for (const [name, lat, lon, want] of REF) {
  const got = dec.landAt(index, lat, lon) ? 1 : 0;
  if (got !== want) { refWrong++; fail(`${name} (${lat}, ${lon}): expected ${want ? 'land' : 'sea'}`); } else passed++;
}
check(REF.length >= 40, 'need at least 40 reference points');
console.log(`  ${REF.length} reference points, ${REF.length - refWrong} correct`);
check(dec.landAt(index, 10, 190) === dec.landAt(index, 10, -170) && dec.landAt(index, -80, 540) === dec.landAt(index, -80, 180) && dec.landAt(index, -91, 0) === true && dec.landAt(index, 95, 0) === false, 'longitude must wrap and latitude must clamp');
check(dec.landAt(index, NaN, NaN) === false || dec.landAt(index, NaN, NaN) === true, 'NaN must not throw');

// mask vs exact query, every pixel of the 2048 x 1024 mask
const dist2k = dec.coastDistanceKm(mask2k, 2048, 1024);
let agree = 0, agreeFar = 0, far = 0;
const tAgree = time(() => {
  agree = 0; agreeFar = 0; far = 0;
  for (let j = 0; j < 1024; j++) {
    const lat = 90 - ((j + 0.5) * 180) / 1024;
    for (let i = 0; i < 2048; i++) {
      const lon = -180 + ((i + 0.5) * 360) / 2048;
      const same = (dec.landAt(index, lat, lon) ? 1 : 0) === mask2k[j * 2048 + i];
      if (same) agree++;
      if (Math.abs(dist2k[j * 2048 + i]) > 12) { far++; if (same) agreeFar++; }
    }
  }
}, 1);
const agreePct = (100 * agree) / (2048 * 1024), agreeFarPct = (100 * agreeFar) / far;
console.log(`  mask vs landAt: ${agreePct.toFixed(4)} % of all pixels, ${agreeFarPct.toFixed(4)} % of the ${far.toLocaleString()} pixels more than 12 km from the coast (${ms(tAgree.median)} for ${(2048 * 1024).toLocaleString()} queries)`);
check(agreeFarPct >= 99.5, `mask and landAt agree on only ${agreeFarPct.toFixed(3)} % of the pixels away from the coast`);
check(agreePct >= 99.9, `mask and landAt agree on only ${agreePct.toFixed(3)} % of all pixels`);

// ---------------------------------------------------------------------------------------------------------------------
console.log('antimeridian and pole');
// Each ring that crosses lon 180 is cut in two, and the halves are simplified separately (their seam corners are pinned, so
// the seam crossings agree). What can differ is an island half thinner than the tolerance: it can collapse on one side.
let seamMismatch = 0, seamRows = 0, seamLand = 0, run = 0, longestRun = 0;
for (let lat = -89.995; lat < 89.99; lat += 0.01) {
  seamRows++;
  const e = dec.landAt(index, lat, 179.9999), w = dec.landAt(index, lat, -179.9999);
  if (e) seamLand++;
  if (e !== w) { seamMismatch++; run++; if (run > longestRun) longestRun = run; } else run = 0;
}
console.log(`  land on both sides of lon 180 for ${seamLand} of ${seamRows} sampled latitudes (every 0.01 degree = 1.1 km); the two sides disagree at ${seamMismatch}, longest run ${longestRun} samples (${(longestRun * 1.11).toFixed(1)} km)`);
check(seamMismatch <= seamRows * 0.001 && longestRun <= 8, `the two sides of the antimeridian disagree at ${seamMismatch} of ${seamRows} latitudes (longest run ${longestRun}); expected only the odd collapsed sliver`);
let colMismatch = 0;
for (let j = 0; j < 1024; j++) if (mask2k[j * 2048] !== mask2k[j * 2048 + 2047]) colMismatch++;
check(colMismatch <= 10, `${colMismatch} rows where the first and last mask columns (19 km apart across the seam) disagree`);
console.log(`  mask: first and last columns differ in ${colMismatch} of 1024 rows (they are neighbours across the seam but 19.5 km apart: Fiji's islands)`);
let southLand = 0, northSea = 0;
for (let lon = -179.5; lon < 180; lon += 1) { if (dec.landAt(index, -89.9999, lon)) southLand++; if (!dec.landAt(index, 89.9999, lon)) northSea++; }
check(southLand === 360 && northSea === 360, `the South Pole cap must be land and the North Pole cap sea at every longitude (${southLand}, ${northSea} of 360)`);

// ---------------------------------------------------------------------------------------------------------------------
console.log('coast distance');
const tDist2k = time(() => dec.coastDistanceKm(mask2k, 2048, 1024), 3);
const tDist4k = time(() => dec.coastDistanceKm(mask4k, 4096, 2048), 3);
const dist4k = tDist4k.result;
// signs follow the mask
let signBad = 0;
for (let i = 0; i < mask4k.length; i += 7) if ((dist4k[i] > 0) !== (mask4k[i] === 1) && dist4k[i] !== 0) signBad++;
check(signBad === 0, `${signBad} pixels whose distance sign disagrees with the mask`);
// continuity across the antimeridian: columns 0 and W-1 are neighbours
let seamJump = 0, seamN = 0;
for (let j = 0; j < 2048; j++) {
  const a = dist4k[j * 4096], b = dist4k[j * 4096 + 4095];
  if (Math.abs(a) < 200) { seamN++; if (Math.abs(a - b) > 12) seamJump++; }
}
check(seamJump <= 2, `${seamJump} rows with a distance jump across the antimeridian`);
console.log(`  distance field continuous across the antimeridian (${seamJump} jumps over 12 km in ${seamN} rows within 200 km of a coast)`);
const pxKm = (360 / 4096) * KM_PER_DEG;
const pctile = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
// (a) the transform against a brute-force search of the true nearest pixel of the other class (great-circle distance)
{
  const rand = rng(77);
  const errs = [];
  const rad = Math.PI / 180;
  const stepV = (EARTH_RADIUS_KM * Math.PI) / 2048;
  let tries = 0;
  const tA = time(() => {
    errs.length = 0;
    while (errs.length < 300 && tries++ < 20000) {
      const j = Math.floor(rand() * 2048), i = Math.floor(rand() * 4096), v = dist4k[j * 4096 + i];
      if (Math.abs(v) > 300 || Math.abs(v) < 0.5) continue;
      const lat = 90 - ((j + 0.5) * 180) / 2048, lon = -180 + ((i + 0.5) * 360) / 4096, isLand = mask4k[j * 4096 + i] === 1;
      const rows = Math.ceil(450 / stepV) + 2, cols = Math.min(2048, Math.ceil(450 / (EARTH_RADIUS_KM * Math.cos(lat * rad) * ((2 * Math.PI) / 4096))) + 2);
      let best = Infinity;
      for (let jj = Math.max(0, j - rows); jj <= Math.min(2047, j + rows); jj++) {
        const la = 90 - ((jj + 0.5) * 180) / 2048;
        for (let k = -cols; k <= cols; k++) {
          const ii = (((i + k) % 4096) + 4096) % 4096;
          if ((mask4k[jj * 4096 + ii] === 1) === isLand) continue;
          const dl = k * (360 / 4096);
          const h = Math.sin(((la - lat) * rad) / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((dl * rad) / 2) ** 2;
          const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
          if (km < best) best = km;
        }
      }
      const half = 0.5 * Math.sqrt(EARTH_RADIUS_KM * Math.cos(lat * rad) * ((2 * Math.PI) / 4096) * stepV);
      errs.push(Math.abs(Math.abs(v) - Math.max(0, best - half)));
    }
  }, 1);
  console.log(`  (a) transform vs brute-force nearest pixel of the other class, ${errs.length} pixels within 300 km: median ${pctile(errs, 0.5).toFixed(3)} km, 99th percentile ${pctile(errs, 0.99).toFixed(2)} km, max ${Math.max(...errs).toFixed(1)} km (${ms(tA.median)})`);
  check(errs.length >= 250, 'not enough samples for the transform check');
  check(pctile(errs, 0.5) < 0.1 && pctile(errs, 0.99) < 1, 'the distance transform disagrees with a brute-force nearest-pixel search');
}
// (b) end to end against the vector coast: distance from pixel centres to every edge except the artificial cuts along the seam and the pole
{
  const toVec = (lat, lon) => { const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la), lat]; };
  const edges = [];
  for (let r = 0; r < land.ringCount; r++) {
    const a = land.start[r], b = land.start[r + 1];
    for (let i = a; i < b; i++) {
      const k = i + 1 < b ? i + 1 : a;
      const x0 = land.x[i], y0 = land.y[i], x1 = land.x[k], y1 = land.y[k];
      if ((Math.abs(x0) === 180 * q && x0 === x1) || (y0 === -90 * q && y1 === -90 * q)) continue; // cut edges are not coast
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / (0.25 * q)));
      let prev = toVec(y0 / q, x0 / q);
      for (let s = 1; s <= steps; s++) {
        const cur = toVec((y0 + ((y1 - y0) * s) / steps) / q, (x0 + ((x1 - x0) * s) / steps) / q);
        edges.push([prev, cur]);
        prev = cur;
      }
    }
  }
  const ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
  const arcKm = (p, e) => {
    const [a, b] = e;
    const nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0];
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-12) {
      // closest point on the great circle, then test that it lies between a and b
      const d = (p[0] * nx + p[1] * ny + p[2] * nz) / nl;
      const c = [p[0] - (d * nx) / nl, p[1] - (d * ny) / nl, p[2] - (d * nz) / nl], cl = Math.hypot(...c);
      if (cl > 1e-12) {
        const cu = [c[0] / cl, c[1] / cl, c[2] / cl], ab = ang(a, b);
        if (ang(a, cu) <= ab && ang(b, cu) <= ab) return Math.abs(Math.asin(Math.max(-1, Math.min(1, d)))) * EARTH_RADIUS_KM;
      }
    }
    return Math.min(ang(p, a), ang(p, b)) * EARTH_RADIUS_KM;
  };
  const rand = rng(20261218);
  const res = [];
  const tB = time(() => {
    res.length = 0;
    let tries = 0;
    while (res.length < 500 && tries++ < 20000) {
      const j = Math.floor(rand() * 2048), i = Math.floor(rand() * 4096), d = dist4k[j * 4096 + i];
      if (Math.abs(d) > 300 || Math.abs(d) < 0.5) continue;
      const lat = 90 - ((j + 0.5) * 180) / 2048, lon = -180 + ((i + 0.5) * 360) / 4096, p = toVec(lat, lon);
      let best = Infinity;
      for (const e of edges) {
        if (Math.abs(e[0][3] - lat) > 6 && Math.abs(e[1][3] - lat) > 6) continue; // cheap latitude prefilter (300 km is under 3 degrees)
        const k = arcKm(p, e);
        if (k < best) best = k;
      }
      res.push({ lat, lon, d, err: Math.abs(Math.abs(d) - best) });
    }
  }, 1);
  const errs = res.map((r) => r.err);
  const worst = res.sort((x, y) => y.err - x.err).slice(0, 3).map((r) => `(${r.lat.toFixed(1)}, ${r.lon.toFixed(1)}) mask ${Math.abs(r.d).toFixed(0)} km`).join(', ');
  console.log(`  (b) vs the vector coast at 4096x2048 (${pxKm.toFixed(1)} km per pixel), ${errs.length} pixels within 300 km: median ${pctile(errs, 0.5).toFixed(2)} km, 90th ${pctile(errs, 0.9).toFixed(2)}, 99th ${pctile(errs, 0.99).toFixed(1)}, max ${Math.max(...errs).toFixed(0)} km (${ms(tB.median)})`);
  console.log(`      the tail is islands smaller than a pixel that the mask cannot hold; worst: ${worst}`);
  check(errs.length >= 300, 'not enough samples for the coast-distance check');
  check(pctile(errs, 0.5) < 0.5 * pxKm && pctile(errs, 0.9) < 1.2 * pxKm, 'coast distance is off by more than half a pixel (median) or 1.2 pixels (90th percentile) against the vector coast');
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('timings and sizes (this machine, Node ' + process.versions.node + ')');
const fileBytes = statSync(join(dataDir, 'earth-land.ts')).size;
const decodedBytes = land.x.byteLength + land.y.byteLength + land.start.byteLength + land.hole.byteLength;
const indexBytes = index.cellStart.byteLength + index.cellEdges.byteLength + index.next.byteLength + index.centreLand.byteLength;
check(fileBytes <= 250 * 1024, `earth-land.ts is ${(fileBytes / 1024).toFixed(1)} KB, over the 250 KB budget`);
console.log(`  table: ${META.tableBytes.toLocaleString()} bytes of numbers, ${B64.length.toLocaleString()} base64 characters, source file ${(fileBytes / 1024).toFixed(1)} KB`);
console.log(`  decodeLand: ${ms(tDecode.median)} median of 7 (first ${ms(tDecode.first)}) -> ${land.ringCount} rings, ${land.pointCount.toLocaleString()} points, ${(decodedBytes / 1024).toFixed(0)} KB of typed arrays`);
console.log(`  rasteriseLand 2048x1024: ${ms(r2k.median)} (${mb(mask2k.byteLength)});  4096x2048: ${ms(r4k.median)} (${mb(mask4k.byteLength)}), median of 5`);
console.log(`  buildLandIndex (0.5 degree cells, ${index.cols}x${index.rows}): ${ms(tIndex.median)}, ${(indexBytes / 1048576).toFixed(2)} MB, ${(index.cellEdges.length / (index.cols * index.rows)).toFixed(1)} edge entries per cell on average`);
console.log(`  coastDistanceKm 2048x1024: ${ms(tDist2k.median)} (${mb(dist2k.byteLength)});  4096x2048: ${ms(tDist4k.median)} (${mb(dist4k.byteLength)} output plus ${mb(2 * 2 * 4096 * 2048)} scratch)`);
const tQ = time(() => { let n = 0; for (let k = 0; k < 200000; k++) n += dec.landAt(index, 90 - (k % 1000) * 0.17, -180 + (k % 997) * 0.36) ? 1 : 0; return n; }, 3);
console.log(`  landAt: ${((tQ.median * 1000) / 200000).toFixed(2)} microseconds per query on average`);

// ---------------------------------------------------------------------------------------------------------------------
const pngDir = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : null;
if (pngDir) {
  const { encodePng } = await import(pathToFileURL(join(root, 'tools', 'parity', 'png.mjs')).href);
  const W = 2048, H = 1024;
  const maskRgba = new Uint8Array(W * H * 4), distRgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const l = mask2k[i] ? 235 : 12;
    maskRgba.set([l, l, l, 255], i * 4);
    const d = dist2k[i], t = Math.min(1, Math.abs(d) / 400);
    if (d >= 0) distRgba.set([Math.round(70 + 120 * t), Math.round(110 + 100 * t), Math.round(60 + 40 * t), 255], i * 4);
    else distRgba.set([Math.round(10 + 10 * (1 - t)), Math.round(70 * (1 - t) + 30 * t), Math.round(150 * (1 - t) + 50 * t), 255], i * 4);
  }
  writeFileSync(join(pngDir, 'earth-land-mask-2048x1024.png'), encodePng({ width: W, height: H, data: maskRgba }));
  writeFileSync(join(pngDir, 'earth-coast-distance-2048x1024.png'), encodePng({ width: W, height: H, data: distRgba }));
  console.log(`wrote previews to ${pngDir}`);
}

console.log(failed ? `\n${failed} check(s) FAILED, ${passed} passed` : `\nall ${passed} checks passed`);
process.exit(failed ? 1 : 0);
