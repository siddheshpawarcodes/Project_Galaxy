#!/usr/bin/env node
/**
 * Generator for the Earth land table (Phase 2, stage 2.1b): Natural Earth 1:10m land polygons -> compact numeric table.
 *
 *   node tools/data/build-earth-land.mjs <path to ne_10m_land.shp> [options]
 *
 * Options
 *   --tol <deg>           Douglas-Peucker tolerance in degrees of arc (1 degree = 111.195 km). Default 0.02 (2.22 km).
 *   --min-area-km2 <n>    drop rings (islands and lakes) smaller than this, before and after simplification. Default 4.
 *   --qpd <int>           quantisation steps per degree (integer divisor of 180). Default 400 (0.0025 degree, 0.28 km).
 *   --order source|spatial  ring order in the table. Default spatial (smaller first-point deltas).
 *   --out <file>          output TypeScript file. Default app/lib/universe/data/earth-land.ts
 *   --report              do not write anything; print a size and accuracy table for several tolerances and speck sizes.
 *   --acc-width <px>      width of the rasters used for the accuracy numbers (height = width / 2). Default 16384.
 *
 * The .shp path is only ever an argument: it is not stored anywhere. The source data is read-only and never copied into the
 * repository; only the numeric table generated from it is. The output is deterministic (no timestamps) for a given input.
 *
 * Method (details and numbers in docs/stage-2-1-earth-land.md):
 *   1. read the polygon records (ESRI shapefile type 5) into rings, keeping their winding (outer = clockwise, hole = counter-clockwise);
 *   2. drop rings under the speck area (spherical km^2);
 *   3. Douglas-Peucker per ring with a latitude-corrected tolerance (the longitude axis is scaled by cos(latitude) of the segment),
 *      with the closed ring split at the point farthest from its start, and with the corners of the antimeridian cut (lon = +-180)
 *      and the pole edge (lat = -90) pinned, so the two halves of every cut stay exactly on the seam;
 *   4. quantise to 1/qpd degree (the seam and pole values land exactly on integers), remove repeats, drop degenerate rings;
 *   5. delta + zigzag + LEB128 varint encode, base64, write the .ts file with its metadata.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DECODER = join(root, 'app', 'lib', 'universe', 'data', 'earth-land-decode.ts');

// ---------------------------------------------------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
};
const shpPath = argv[0] && !argv[0].startsWith('--') ? argv[0] : null; // the .shp path is always the first argument
if (!shpPath) {
  console.error('usage: node tools/data/build-earth-land.mjs <ne_10m_land.shp> [--tol 0.02] [--min-area-km2 4] [--qpd 400] [--order spatial] [--out file] [--report]');
  process.exit(2);
}
const OPTS = {
  tol: Number(opt('--tol', '0.02')),
  minArea: Number(opt('--min-area-km2', '4')),
  qpd: Number(opt('--qpd', '400')),
  order: opt('--order', 'spatial'),
  out: resolve(opt('--out', join(root, 'app', 'lib', 'universe', 'data', 'earth-land.ts'))),
  accWidth: Number(opt('--acc-width', '16384')),
};
if (!(OPTS.tol > 0) || !Number.isInteger(OPTS.qpd) || OPTS.qpd < 1 || OPTS.qpd > 1e6 || !(OPTS.minArea >= 0) || !['source', 'spatial'].includes(OPTS.order)) {
  console.error('bad --tol, --qpd (integer 1..1000000), --min-area-km2 or --order');
  process.exit(2);
}

// ---------------------------------------------------------------------------------------------------------------------
// The decoder is TypeScript and import-free: transpile it on the fly, exactly as scripts/check-universe.mjs does.
// ---------------------------------------------------------------------------------------------------------------------
async function loadDecoder() {
  const out = ts.transpileModule(readFileSync(DECODER, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(out).toString('base64'));
}
const dec = await loadDecoder();
const { KM_PER_DEG, EARTH_RADIUS_KM } = dec;

// ---------------------------------------------------------------------------------------------------------------------
// 1. Shapefile reader (polygon type 5 only; the file is untrusted data: every offset is bounds-checked)
// ---------------------------------------------------------------------------------------------------------------------
function readPolygons(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 100 || dv.getInt32(0, false) !== 9994) throw new Error('not a shapefile');
  if (dv.getInt32(32, true) !== 5) throw new Error('expected polygon shapes (type 5), found ' + dv.getInt32(32, true));
  const rings = [];
  let off = 100, records = 0;
  while (off + 8 <= buf.length) {
    const len = dv.getInt32(off + 4, false) * 2;
    off += 8;
    if (len < 44 || off + len > buf.length) throw new Error('truncated record');
    records++;
    if (dv.getInt32(off, true) === 5) {
      const nParts = dv.getInt32(off + 36, true), nPts = dv.getInt32(off + 40, true);
      if (nParts < 1 || nPts < 1 || 44 + 4 * nParts + 16 * nPts > len) throw new Error('bad record geometry');
      const starts = [];
      for (let i = 0; i < nParts; i++) starts.push(dv.getInt32(off + 44 + 4 * i, true));
      starts.push(nPts);
      const p0 = off + 44 + 4 * nParts;
      for (let i = 0; i < nParts; i++) {
        const n = starts[i + 1] - starts[i];
        if (n < 4 || starts[i] < 0) continue; // a ring needs at least three distinct points plus the closing one
        const a = new Float64Array(n * 2);
        for (let k = 0; k < n; k++) {
          a[2 * k] = dv.getFloat64(p0 + 16 * (starts[i] + k), true);
          a[2 * k + 1] = dv.getFloat64(p0 + 16 * (starts[i] + k) + 8, true);
        }
        if (a[0] !== a[2 * n - 2] || a[1] !== a[2 * n - 1]) throw new Error('ring is not closed');
        rings.push(a);
      }
    }
    off += len;
  }
  return { rings, records };
}

/** Shoelace sum in degrees^2 (sign gives the winding: negative = clockwise = outer ring in the shapefile convention). */
function planarArea(a) {
  let s = 0;
  const n = a.length / 2;
  for (let i = 0; i < n - 1; i++) s += a[2 * i] * a[2 * i + 3] - a[2 * i + 2] * a[2 * i + 1];
  return s / 2;
}

/** Rings (float degrees, closed) -> the decoder's LandRings structure, quantised to 1/q degree (q up to 1e6 stays inside Int32). */
function toLandRings(ringsQ, q) {
  let total = 0;
  for (const r of ringsQ) total += r.x.length;
  const x = new Int32Array(total), y = new Int32Array(total), start = new Uint32Array(ringsQ.length + 1), hole = new Uint8Array(ringsQ.length);
  let n = 0;
  ringsQ.forEach((r, i) => {
    start[i] = n;
    hole[i] = r.hole ? 1 : 0;
    x.set(r.x, n);
    y.set(r.y, n);
    n += r.x.length;
  });
  start[ringsQ.length] = n;
  return { qPerDeg: q, ringCount: ringsQ.length, pointCount: n, start, hole, x, y };
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Douglas-Peucker with latitude-corrected tolerance and pinned seam corners
// ---------------------------------------------------------------------------------------------------------------------
const SEAM = 1e-9; // degrees: source values such as -179.99999999999991 count as the seam

/** Which boundary lines each vertex lies on: bit 0 lon=+180, bit 1 lon=-180, bit 2 lat=-90, bit 3 lat=+90. */
function boundaryBits(a, i) {
  const lon = a[2 * i], lat = a[2 * i + 1];
  return (lon >= 180 - SEAM ? 1 : 0) | (lon <= -180 + SEAM ? 2 : 0) | (lat <= -90 + SEAM ? 4 : 0) | (lat >= 90 - SEAM ? 8 : 0);
}

/**
 * Which vertices must survive simplification: the ends of every run along a boundary line (the corners of the antimeridian cut
 * and of the pole edge). Interior points of a straight run along the boundary are collinear and are dropped.
 */
function pinnedVertices(a) {
  const m = a.length / 2 - 1; // distinct vertices (the last one repeats the first)
  const pinned = new Uint8Array(m);
  for (let i = 0; i < m; i++) {
    const here = boundaryBits(a, i);
    if (!here) continue;
    const prev = boundaryBits(a, (i + m - 1) % m), next = boundaryBits(a, (i + 1) % m);
    if (here & ~(prev & next)) pinned[i] = 1; // on some line where a neighbour is not
  }
  return pinned;
}

/** Squared distance from point p to segment ab after scaling longitude by cos(latitude of the segment midpoint). */
function simplifyRing(a, tolDeg) {
  const n = a.length / 2, m = n - 1;
  const keep = new Uint8Array(n);
  const pinned = pinnedVertices(a);
  for (let i = 0; i < m; i++) if (pinned[i]) keep[i] = 1;
  keep[0] = keep[n - 1] = 1;
  // split the closed ring at the vertex farthest from its start so that no span is a degenerate loop
  const c0 = Math.cos((a[1] * Math.PI) / 180);
  let far = 0, farD = -1;
  for (let i = 1; i < m; i++) {
    const d = ((a[2 * i] - a[0]) * c0) ** 2 + (a[2 * i + 1] - a[1]) ** 2;
    if (d > farD) { farD = d; far = i; }
  }
  keep[far] = 1;
  const t2 = tolDeg * tolDeg;
  const stack = [];
  let prev = 0;
  for (let i = 1; i < n; i++) if (keep[i]) { stack.push([prev, i]); prev = i; }
  while (stack.length) {
    const [s, e] = stack.pop();
    if (e <= s + 1) continue;
    const cl = Math.cos((((a[2 * s + 1] + a[2 * e + 1]) / 2) * Math.PI) / 180);
    const ax = a[2 * s] * cl, ay = a[2 * s + 1], dx = a[2 * e] * cl - ax, dy = a[2 * e + 1] - ay, d2 = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let i = s + 1; i < e; i++) {
      const px = a[2 * i] * cl, py = a[2 * i + 1];
      let dist2;
      if (d2 === 0) dist2 = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        let t = ((px - ax) * dx + (py - ay) * dy) / d2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        dist2 = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
      }
      if (dist2 > best) { best = dist2; bi = i; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([s, bi], [bi, e]); }
  }
  const idx = [];
  for (let i = 0; i < m; i++) if (keep[i]) idx.push(i);
  return idx;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2 + 4. Build the quantised ring set for one parameter combination
// ---------------------------------------------------------------------------------------------------------------------
function buildRings(source, tol, minArea, qpd) {
  const out = [];
  let droppedSpecks = 0, droppedDegenerate = 0, speckKm2 = 0, degenerateKm2 = 0, largestDegenerateKm2 = 0;
  for (const s of source) {
    if (s.areaKm2 < minArea) { droppedSpecks++; speckKm2 += s.areaKm2; continue; }
    const idx = simplifyRing(s.a, tol);
    // quantise, remove repeats
    const x = [], y = [];
    for (const i of idx) {
      const qx = Math.round(s.a[2 * i] * qpd), qy = Math.round(s.a[2 * i + 1] * qpd);
      if (x.length && x[x.length - 1] === qx && y[y.length - 1] === qy) continue;
      x.push(qx);
      y.push(qy);
    }
    while (x.length > 1 && x[0] === x[x.length - 1] && y[0] === y[y.length - 1]) { x.pop(); y.pop(); }
    const collapsed = () => { droppedDegenerate++; degenerateKm2 += s.areaKm2; largestDegenerateKm2 = Math.max(largestDegenerateKm2, s.areaKm2); };
    if (x.length < 3) { collapsed(); continue; }
    const ring = { x: Int32Array.from(x), y: Int32Array.from(y), hole: s.hole };
    // the simplified ring must keep its winding and a real area; otherwise it has collapsed
    const lr = toLandRings([ring], qpd);
    const area = dec.ringAreaKm2(lr, 0); // positive = counter-clockwise
    if ((area > 0) !== s.hole || Math.abs(area) < minArea * 0.25) { collapsed(); continue; }
    out.push(ring);
  }
  if (OPTS.order === 'spatial') {
    // 10-degree latitude bands from the north, west to east inside a band: neighbouring rings have small first-point deltas
    const key = (r) => [-Math.floor(r.y[0] / (10 * qpd)), r.x[0]];
    out.sort((p, q) => { const a = key(p), b = key(q); return a[0] - b[0] || a[1] - b[1]; });
  }
  return { rings: out, droppedSpecks, droppedDegenerate, speckKm2, degenerateKm2, largestDegenerateKm2 };
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. Encode
// ---------------------------------------------------------------------------------------------------------------------
function encode(rings, qpd) {
  const bytes = [];
  const uvar = (v) => { while (v >= 128) { bytes.push((v % 128) | 128); v = Math.floor(v / 128); } bytes.push(v); };
  const svar = (v) => uvar(v < 0 ? -2 * v - 1 : 2 * v);
  uvar(qpd);
  uvar(rings.length);
  let fx = 0, fy = 0;
  for (const r of rings) {
    uvar(r.x.length * 2 + (r.hole ? 1 : 0));
    svar(r.x[0] - fx);
    svar(r.y[0] - fy);
    for (let i = 1; i < r.x.length; i++) { svar(r.x[i] - r.x[i - 1]); svar(r.y[i] - r.y[i - 1]); }
    fx = r.x[0];
    fy = r.y[0];
  }
  return Buffer.from(bytes);
}

// ---------------------------------------------------------------------------------------------------------------------
// Load the source
// ---------------------------------------------------------------------------------------------------------------------
const buf = readFileSync(shpPath);
const sourceSha256 = createHash('sha256').update(buf).digest('hex');
const versionFile = shpPath.replace(/\.shp$/i, '.VERSION.txt');
const sourceVersion = existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : 'unknown';
const sourceName = basename(shpPath).replace(/\.shp$/i, '');
const { rings: rawRings, records } = readPolygons(buf);
const SRC_Q = 1_000_000; // source precision kept for the area and accuracy numbers (0.1 m), still inside Int32
const source = rawRings.map((a) => {
  const x = new Int32Array(a.length / 2 - 1), y = new Int32Array(a.length / 2 - 1);
  for (let i = 0; i < x.length; i++) { x[i] = Math.round(a[2 * i] * SRC_Q); y[i] = Math.round(a[2 * i + 1] * SRC_Q); }
  const hole = planarArea(a) > 0;
  const areaKm2 = Math.abs(dec.ringAreaKm2(toLandRings([{ x, y, hole }], SRC_Q), 0));
  return { a, x, y, hole, areaKm2 };
});
const srcPoints = rawRings.reduce((s, a) => s + a.length / 2 - 1, 0);
const srcLand = toLandRings(source, SRC_Q);
const srcAreaKm2 = dec.landAreaKm2(srcLand);
const SPHERE_KM2 = 4 * Math.PI * EARTH_RADIUS_KM * EARTH_RADIUS_KM;

/** Real coastline length of the source in km: great-circle length of every edge except the artificial cuts along the seam and the pole. */
function coastLengthKm(rings) {
  let km = 0;
  for (const a of rings) {
    const n = a.length / 2;
    for (let i = 0; i < n - 1; i++) {
      const b0 = boundaryBits(a, i), b1 = boundaryBits(a, i + 1);
      if (b0 & b1) continue; // both ends on the same cut line
      const la0 = (a[2 * i + 1] * Math.PI) / 180, la1 = (a[2 * i + 3] * Math.PI) / 180, dlo = ((a[2 * i + 2] - a[2 * i]) * Math.PI) / 180;
      const h = Math.sin((la1 - la0) / 2) ** 2 + Math.cos(la0) * Math.cos(la1) * Math.sin(dlo / 2) ** 2;
      km += 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
    }
  }
  return km;
}
const srcCoastKm = coastLengthKm(rawRings);

console.log(`source: ${sourceName} ${sourceVersion}, ${records} records, ${source.length.toLocaleString()} rings (${source.filter((s) => s.hole).length} hole), ${srcPoints.toLocaleString()} points`);
console.log(`        land area ${(srcAreaKm2 / 1e6).toFixed(3)} million km2 = ${((100 * srcAreaKm2) / SPHERE_KM2).toFixed(3)} % of the sphere, coastline ${(srcCoastKm / 1e3).toFixed(0)} thousand km (sha256 ${sourceSha256.slice(0, 12)}...)`);

// Accuracy: rasterise the source and a candidate at the same resolution; differing pixels estimate the symmetric difference area.
let srcMask = null;
const accW = OPTS.accWidth, accH = accW / 2;
function accuracy(land) {
  if (!srcMask) srcMask = dec.rasteriseLand(srcLand, accW, accH);
  const m = dec.rasteriseLand(land, accW, accH);
  let diffKm2 = 0, added = 0, removed = 0;
  const pxLon = (2 * Math.PI) / accW, pxLat = Math.PI / accH;
  for (let j = 0; j < accH; j++) {
    const lat = ((90 - ((j + 0.5) * 180) / accH) * Math.PI) / 180;
    const pxKm2 = EARTH_RADIUS_KM * EARTH_RADIUS_KM * Math.cos(lat) * pxLon * pxLat;
    let d = 0, up = 0;
    for (let i = j * accW, e = i + accW; i < e; i++) if (m[i] !== srcMask[i]) { d++; if (m[i]) up++; }
    diffKm2 += d * pxKm2;
    added += up * pxKm2;
    removed += (d - up) * pxKm2;
  }
  return { diffKm2, addedKm2: added, removedKm2: removed, meanDisplacementM: (diffKm2 / srcCoastKm) * 1000 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Report mode
// ---------------------------------------------------------------------------------------------------------------------
if (flag('--report')) {
  console.log(`\naccuracy rasters ${accW} x ${accH} (${((360 / accW) * KM_PER_DEG).toFixed(2)} km per pixel at the equator); order=${OPTS.order}, qpd=${OPTS.qpd}`);
  console.log('tol deg | tol km | min km2 | rings | points | table bytes | base64 KB | gzip(b64) KB | land Mkm2 | sym diff km2 | mean shift m | build s');
  const tols = [0.005, 0.01, 0.015, 0.02, 0.03], areas = [0, 4, 10];
  for (const tol of tols) {
    for (const minArea of areas) {
      const t0 = performance.now();
      const { rings } = buildRings(source, tol, minArea, OPTS.qpd);
      const bin = encode(rings, OPTS.qpd), b64 = bin.toString('base64');
      const land = toLandRings(rings, OPTS.qpd);
      const acc = accuracy(land);
      console.log(
        `${tol.toFixed(3)} | ${(tol * KM_PER_DEG).toFixed(2)} | ${String(minArea).padStart(3)} | ${String(rings.length).padStart(5)} | ${String(land.pointCount).padStart(6)} | ${String(bin.length).padStart(7)} | ${(b64.length / 1024).toFixed(0).padStart(4)} | ${(gzipSync(b64).length / 1024).toFixed(0).padStart(4)} | ${(dec.landAreaKm2(land) / 1e6).toFixed(3)} | ${acc.diffKm2.toFixed(0).padStart(7)} | ${acc.meanDisplacementM.toFixed(0).padStart(4)} | ${((performance.now() - t0) / 1000).toFixed(1)}`,
      );
    }
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------------------------------------------------
// Build and write
// ---------------------------------------------------------------------------------------------------------------------
const t0 = performance.now();
const { rings, droppedSpecks, droppedDegenerate, speckKm2, degenerateKm2, largestDegenerateKm2 } = buildRings(source, OPTS.tol, OPTS.minArea, OPTS.qpd);
const bin = encode(rings, OPTS.qpd);
const b64 = bin.toString('base64');

// Round trip: decoding the string must give back exactly the rings that were encoded.
const back = dec.decodeLand(b64);
const sent = toLandRings(rings, OPTS.qpd);
let same = back.ringCount === sent.ringCount && back.pointCount === sent.pointCount && back.qPerDeg === sent.qPerDeg;
for (let i = 0; same && i < sent.pointCount; i++) if (back.x[i] !== sent.x[i] || back.y[i] !== sent.y[i]) same = false;
for (let i = 0; same && i < sent.ringCount; i++) if (back.hole[i] !== sent.hole[i] || back.start[i] !== sent.start[i]) same = false;
if (!same) { console.error('ROUND TRIP FAILED: decodeLand(encode(rings)) differs from rings'); process.exit(1); }

const acc = accuracy(back);
const holes = rings.filter((r) => r.hole).length;
const meta = {
  source: 'Natural Earth 1:10m physical vectors, ne_10m_land',
  sourceName,
  sourceVersion,
  licence: 'Natural Earth, public domain (naturalearthdata.com/about/terms-of-use)',
  sourceSha256,
  sourceRings: source.length,
  sourcePoints: srcPoints,
  toleranceDeg: OPTS.tol,
  toleranceKm: Number((OPTS.tol * KM_PER_DEG).toFixed(2)),
  qPerDeg: OPTS.qpd,
  minAreaKm2: OPTS.minArea,
  rings: rings.length,
  holes,
  points: back.pointCount,
  tableBytes: bin.length,
};
const lines = b64.match(/.{1,120}/g).join('\n');
const text = `/**
 * Earth land table: Natural Earth 1:10m land polygons, simplified and encoded as numbers. GENERATED FILE, do not edit.
 *
 * Regenerate:  node tools/data/build-earth-land.mjs <path to ne_10m_land.shp> --tol ${OPTS.tol} --min-area-km2 ${OPTS.minArea} --qpd ${OPTS.qpd} --order ${OPTS.order}
 * (the source file is not in this repository; see docs/stage-2-1-earth-land.md). Decode with earth-land-decode.ts: decodeLand(EARTH_LAND_B64).
 *
 * Source: Natural Earth (naturalearthdata.com), public domain. Good to about 1 to 2 km; this table is simplified to
 * ${meta.toleranceKm} km (Douglas-Peucker, latitude-corrected) and quantised to ${(1 / OPTS.qpd).toFixed(4)} degree. Holes (the Caspian Sea) keep their winding.
 * Format: base64 of LEB128 varints, see decodeLand. Not imported by the site; used by scripts/check-earth-land.mjs.
 */

export const EARTH_LAND_META = ${JSON.stringify(meta, null, 2)} as const;

export const EARTH_LAND_B64 = \`
${lines}
\`;
`;
writeFileSync(OPTS.out, text);
console.log(`\nwrote ${basename(OPTS.out)}: ${rings.length} rings (${holes} hole), ${back.pointCount.toLocaleString()} points, ${bin.length.toLocaleString()} table bytes, ${(text.length / 1024).toFixed(1)} KB source file (${droppedSpecks} specks and ${droppedDegenerate} collapsed rings dropped), ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log(`dropped: ${droppedSpecks} rings under ${OPTS.minArea} km2 (${speckKm2.toFixed(0)} km2 in all) and ${droppedDegenerate} that collapsed under simplification (${degenerateKm2.toFixed(0)} km2 in all, largest ${largestDegenerateKm2.toFixed(1)} km2)`);
console.log(`vs source at ${accW} x ${accH}: land ${(dec.landAreaKm2(back) / 1e6).toFixed(3)} vs ${(srcAreaKm2 / 1e6).toFixed(3)} million km2, symmetric difference ${acc.diffKm2.toFixed(0)} km2 (added ${acc.addedKm2.toFixed(0)}, removed ${acc.removedKm2.toFixed(0)}), mean coast shift ${acc.meanDisplacementM.toFixed(0)} m`);
console.log('round trip: decodeLand(encode(rings)) matches exactly');
