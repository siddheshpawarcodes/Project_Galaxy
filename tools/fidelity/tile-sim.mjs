#!/usr/bin/env node
/**
 * Stage 2.0 spike: how many 256 px terrain tiles does a quadtree surface need during a descent, and what does it cost?
 * Pure arithmetic, no GPU: a cube-sphere quadtree (6 faces), screen-space-error refinement (one texel per screen pixel), culling by
 * horizon and view cone, an LRU tile cache. Per-tile costs are NOT assumed here: pass the measured ones (--ms-per-tile).
 *
 *   node tools/fidelity/tile-sim.mjs [--ms-per-tile 7.6] [--bytes-per-px 8] [--fov 40] [--height 720] [--radius 6371]
 */
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const R = Number(args.radius || 6371), TILE = 256, FOV = (Number(args.fov || 40) * Math.PI) / 180, H = Number(args.height || 720);
const MS = Number(args['ms-per-tile'] || 7.6), BPP = Number(args['bytes-per-px'] || 8), MIPS = 4 / 3;
const tileBytes = TILE * TILE * BPP * MIPS;
const pixelAngle = (2 * Math.tan(FOV / 2)) / H; // radians per screen pixel (vertical)
const FACE_KM = (Math.PI / 2) * R;               // a cube face spans about a quarter of the circumference at its centre
const texelKm = (level) => FACE_KM / (2 ** level * TILE);

// cube face basis: (u, v) in [-1,1] -> unit direction
const FACES = [[[0, 0, 1], [0, 1, 0], [1, 0, 0]], [[0, 0, -1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]];
const dir = (f, u, v) => { const [a, b, n] = FACES[f]; const x = n[0] + a[0] * u + b[0] * v, y = n[1] + a[1] * u + b[1] * v, z = n[2] + a[2] * u + b[2] * v; const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

/** Tiles (face, level, ix, iy) needed with the camera at `alt` km above the surface point `look` (unit vector), looking at the planet centre. */
function needed(alt, look, maxLevel) {
  const camR = R + alt, cam = look.map((x) => x * camR);
  const horizonCos = R / camR;                       // surface points with dot(dir, look) < horizonCos are beyond the horizon
  const halfCone = Math.min(FOV / 2 * 1.35, Math.PI);  // 1.35: margin for a wider aspect ratio
  const out = [];
  const visit = (f, level, ix, iy) => {
    const n = 2 ** level, u = ((ix + 0.5) / n) * 2 - 1, v = ((iy + 0.5) / n) * 2 - 1, c = dir(f, u, v);
    const angR = (Math.PI / 2 / n) * 0.75;           // angular radius of the tile (generous: covers the corners)
    const ang = Math.acos(Math.min(1, dot(c, look)));
    const hAng = Math.acos(horizonCos);
    if (ang - angR > hAng) return;                   // beyond the horizon
    // direction from camera to tile centre vs the view axis (the axis points at the planet centre)
    const to = [c[0] * R - cam[0], c[1] * R - cam[1], c[2] * R - cam[2]]; const dist = Math.hypot(...to);
    const axis = look.map((x) => -x); const cosA = dot(to.map((x) => x / dist), axis);
    const viewAng = Math.acos(Math.min(1, cosA)); const tileViewR = Math.atan2(angR * R, dist);
    if (viewAng - tileViewR > halfCone) return;      // outside the view cone
    const pixelKm = dist * pixelAngle;               // km covered by one screen pixel at that distance
    const want = Math.min(maxLevel, Math.ceil(Math.log2(FACE_KM / (TILE * pixelKm))));
    if (level >= want) { out.push(`${f}/${level}/${ix}/${iy}`); return; }
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) visit(f, level + 1, ix * 2 + dx, iy * 2 + dy);
  };
  for (let f = 0; f < 6; f++) visit(f, 0, 0, 0);
  return out;
}

const look = [0.3, 0.55, 0.78].map((x, _, a) => x / Math.hypot(...a));
const fmt = (x, d = 0) => x.toFixed(d);
console.log(`Cube-sphere quadtree, ${TILE} px tiles, ${BPP} B/px (+mips) = ${fmt(tileBytes / 1024)} KB per tile, planet radius ${R} km, ${H} px high view, ${args.fov || 40} deg fov\n`);
console.log('STATIC: tiles needed at a given altitude (finest level only; coverage also needs the parents, about +33%)');
console.log('altitude km | km/pixel | level | km/texel | visible tiles | + parents | cache MB | generate once (Mac 4.2 ms / phone 7.6 ms per tile)');
for (const alt of [20000, 10000, 4000, 1600, 800, 400, 200, 100, 50, 20]) {
  const t = needed(alt, look, 20), set = new Set(t); const lv = Math.max(...t.map((s) => Number(s.split('/')[1])));
  const fine = t.length, withParents = Math.round(fine * 4 / 3);
  const pixelKm = alt * pixelAngle;
  console.log(`${String(alt).padStart(10)} | ${pixelKm.toFixed(3).padStart(8)} | ${String(lv).padStart(5)} | ${texelKm(lv).toFixed(3).padStart(8)} | ${String(fine).padStart(13)} | ${String(withParents).padStart(9)} | ${fmt(withParents * tileBytes / 1048576, 1).padStart(8)} | ${fmt(withParents * 4.2 / 1000, 2)} s / ${fmt(withParents * MS / 1000, 2)} s`);
}

// DYNAMIC: a descent whose altitude shrinks geometrically (a camera flying toward the surface); count NEW tiles per second.
function descent(from, to, seconds, label) {
  const dt = 1 / 30, steps = Math.round(seconds / dt); const resident = new Set(); const perSec = []; let acc = 0, total = 0, peak = 0;
  for (let s = 0; s <= steps; s++) {
    const alt = from * Math.pow(to / from, s / steps);
    const need = needed(alt, look, 20);
    const full = new Set(); for (const k of need) { full.add(k); let [f, l, x, y] = k.split('/').map(Number); while (l > 0) { l--; x >>= 1; y >>= 1; full.add(`${f}/${l}/${x}/${y}`); } }
    let fresh = 0; for (const k of full) if (!resident.has(k)) { resident.add(k); fresh++; }
    acc += fresh; total += fresh; peak = Math.max(peak, full.size);
    if ((s + 1) % Math.round(1 / dt) === 0) { perSec.push(acc); acc = 0; }
  }
  const worst = Math.max(...perSec);
  console.log(`${label.padEnd(34)} | ${String(seconds).padStart(3)} s | tiles generated in total ${String(total).padStart(6)} | worst second ${String(worst).padStart(5)} tiles | peak resident ${String(peak).padStart(5)} (${fmt(peak * tileBytes / 1048576)} MB) | GPU time if all generated: Mac ${fmt(total * 4.2 / 1000, 1)} s, phone ${fmt(total * MS / 1000, 1)} s; worst second needs ${fmt(worst * MS)} ms (phone)`);
}
console.log('\nDYNAMIC: camera descends (altitude shrinks geometrically); tiles are generated the moment they are needed (an upper bound on work; a budget would spread it over time)');
descent(12000, 1600, 12, 'orbit to 1,600 km (12 s)');
descent(12000, 400, 20, 'orbit to 400 km, low orbit (20 s)');
descent(12000, 100, 30, 'orbit to 100 km (30 s)');
descent(400, 50, 10, '400 km to 50 km (10 s)');
