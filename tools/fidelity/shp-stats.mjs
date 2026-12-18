// Reads a polyline/polygon shapefile (.shp only), reports counts and estimates a compact encoded size
// after Douglas-Peucker simplification at several tolerances. Usage: node shp-stats.mjs <file.shp>
import { readFileSync } from 'node:fs';

const buf = readFileSync(process.argv[2]);
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
const shapeType = dv.getInt32(32, true);
const bbox = [dv.getFloat64(36, true), dv.getFloat64(44, true), dv.getFloat64(52, true), dv.getFloat64(60, true)];
const parts = []; // arrays of [lon, lat] as Float64Array pairs
let off = 100, records = 0;
while (off + 8 <= buf.length) {
  const len = dv.getInt32(off + 4, false) * 2; off += 8; records++;
  const type = dv.getInt32(off, true);
  if (type === 3 || type === 5) {
    const nParts = dv.getInt32(off + 36, true), nPts = dv.getInt32(off + 40, true);
    const starts = []; for (let i = 0; i < nParts; i++) starts.push(dv.getInt32(off + 44 + 4 * i, true)); starts.push(nPts);
    const p0 = off + 44 + 4 * nParts;
    for (let i = 0; i < nParts; i++) {
      const n = starts[i + 1] - starts[i], a = new Float64Array(n * 2);
      for (let k = 0; k < n; k++) { a[2 * k] = dv.getFloat64(p0 + 16 * (starts[i] + k), true); a[2 * k + 1] = dv.getFloat64(p0 + 16 * (starts[i] + k) + 8, true); }
      parts.push(a);
    }
  }
  off += len;
}
const totalPts = parts.reduce((s, a) => s + a.length / 2, 0);
console.log(`shape type ${shapeType} (${shapeType === 3 ? 'polyline' : shapeType === 5 ? 'polygon' : '?'}), records ${records}, parts (rings/lines) ${parts.length}, points ${totalPts.toLocaleString()}, bbox lon ${bbox[0]}..${bbox[2]} lat ${bbox[1]}..${bbox[3]}`);
const lens = parts.map((a) => a.length / 2).sort((x, y) => x - y);
console.log(`points per part: median ${lens[lens.length >> 1]}, p90 ${lens[Math.floor(lens.length * 0.9)]}, max ${lens[lens.length - 1].toLocaleString()}; parts under 10 points: ${lens.filter((n) => n < 10).length}`);

// Douglas-Peucker with an explicit stack; tolerance in degrees (planar, lat-corrected x), returns kept indices
function simplify(a, tolDeg) {
  const n = a.length / 2; if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]]; const t2 = tolDeg * tolDeg;
  while (stack.length) {
    const [s, e] = stack.pop(); if (e <= s + 1) continue;
    const cl = Math.cos(((a[2 * s + 1] + a[2 * e + 1]) / 2) * Math.PI / 180);
    const ax = a[2 * s] * cl, ay = a[2 * s + 1], bx = a[2 * e] * cl, by = a[2 * e + 1];
    const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy; let best = -1, bi = -1;
    for (let i = s + 1; i < e; i++) {
      const px = a[2 * i] * cl, py = a[2 * i + 1]; let dist2;
      if (d2 === 0) dist2 = (px - ax) ** 2 + (py - ay) ** 2;
      else { let t = ((px - ax) * dx + (py - ay) * dy) / d2; t = t < 0 ? 0 : t > 1 ? 1 : t; dist2 = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2; }
      if (dist2 > best) { best = dist2; bi = i; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([s, bi], [bi, e]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(i); return out;
}
const varintLen = (v) => { let z = v < 0 ? -2 * v - 1 : 2 * v, n = 1; while (z >= 128) { z = Math.floor(z / 128); n++; } return n; };

console.log('\ntolerance | km (equator) | points kept | % of points | encoded bytes (quantum = tol/2, zigzag varint deltas) | per-part overhead included');
for (const tol of [0.002, 0.005, 0.01, 0.02, 0.05]) {
  const q = tol / 2; let kept = 0, bytes = 0, dropped = 0;
  for (const a of parts) {
    const idx = simplify(a, tol); if (idx.length < 3 && a.length / 2 < 8) { dropped++; continue; }
    kept += idx.length; bytes += 3; // part header: point count (varint) + start lon/lat approx
    let px = 0, py = 0;
    for (const i of idx) { const x = Math.round(a[2 * i] / q), y = Math.round(a[2 * i + 1] / q); bytes += varintLen(x - px) + varintLen(y - py); px = x; py = y; }
  }
  console.log(`${tol.toFixed(3)}° | ${(tol * 111.2).toFixed(2)} | ${kept.toLocaleString()} | ${(100 * kept / totalPts).toFixed(1)}% | ${(bytes / 1024).toFixed(0)} KB | (${dropped} tiny parts dropped)`);
}
