/**
 * Validation helpers for the gas-giant solver (dev only; imported by the dev page, never by the site):
 *  - `advectionTest`: solid-body rotation of a cosine bell once around an axis, through the production velocity, dye-advection and cube
 *    addressing passes. A pole-free, edge-free scheme moves the bell with the same error whatever the axis is; a scheme with a polar
 *    singularity does not. Axes: through the poles (the bell circles the pole), across the poles (the bell crosses both poles), and
 *    through the cube corners (the bell crosses face edges and corners all the time).
 *  - `zonalProfile`: the area-weighted zonal-mean brightness of the baked albedo against planetographic latitude, for the belt/zone check.
 */
import * as THREE from 'three';
import * as G from './glsl-fluid';
import { Pass } from './fluid';
import { eaDirJS, eaTexelArea } from './debug';
import { planetographicLatDeg } from './tables';

export interface AdvectionResult {
  axis: string;
  bell: string;
  n: number;
  steps: number;
  l2: number;
  peak: number;
  mass: number;
}

export function advectionTest(r: THREE.WebGLRenderer, n: number, cases: Array<{ name: string; axis: [number, number, number]; bell: [number, number, number] }>, cfl = 0.6): AdvectionResult[] {
  const bits32 = r.extensions.has('EXT_color_buffer_float') && r.extensions.has('OES_texture_float_linear');
  const type = bits32 ? THREE.FloatType : THREE.HalfFloatType;
  const mk = (t: THREE.TextureDataType) => new THREE.WebGLCubeRenderTarget(n, { format: THREE.RGBAFormat, type: t, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
  const psi = mk(type), vel = mk(THREE.HalfFloatType), q0 = mk(type), qa = mk(type), qb = mk(type);
  const geo = new THREE.PlaneGeometry(2, 2);
  const dummy = new THREE.DataTexture(new Float32Array(4 * 4), 4, 1, THREE.RGBAFormat, THREE.FloatType); dummy.needsUpdate = true;
  const base = { tJet: { value: dummy }, tBand: { value: dummy }, uHex: { value: new THREE.Vector4() } };
  const pPsi = new Pass(G.FL_TEST_PSI, { uAxis: { value: new THREE.Vector3() } }, geo);
  const pBell = new Pass(G.FL_TEST_BELL, { uCenter: { value: new THREE.Vector3() }, uRadius: { value: 0.5 } }, geo);
  const h = Math.PI / (2 * n);
  const pVel = new Pass(G.FL_VEL, { ...base, tPsi: { value: null }, uHc: { value: new THREE.Vector2(Math.cos(h), Math.sin(h)) } }, geo, { NO_JET: 1 });
  const dt = cfl * h;
  const NV = 1, NW = 1;
  const vv = () => Array.from({ length: NV }, () => new THREE.Vector4());
  const pDye = new Pass(G.FL_DYE.replace(/__NV__/g, String(NV)).replace(/__NW__/g, String(NW)), {
    ...base, tDye: { value: null }, tVel: { value: null }, uDt: { value: dt }, uN: { value: n }, uDyeRate: { value: new THREE.Vector4() }, uSeedAmp: { value: 0 }, uSeedK: { value: 1 }, uSeedOffs: { value: new THREE.Vector3() },
    uVA: { value: vv() }, uVB: { value: vv() }, uVC: { value: vv() }, uVD: { value: vv() }, uWA: { value: vv() }, uWB: { value: vv() }, uWC: { value: vv() },
  }, geo, { ADVECT_ONLY: 1 });
  const prevT = r.getRenderTarget(), prevAuto = r.autoClear; r.autoClear = false;
  const read = (rt: THREE.WebGLCubeRenderTarget) => {
    const out = new Float32Array(6 * n * n);
    for (let f = 0; f < 6; f++) {
      r.setRenderTarget(rt, f);
      if (bits32) { const b = new Float32Array(n * n * 4); r.readRenderTargetPixels(rt, 0, 0, n, n, b, f); for (let i = 0; i < n * n; i++) out[f * n * n + i] = b[i * 4]; }
      else { const b = new Uint16Array(n * n * 4); r.readRenderTargetPixels(rt, 0, 0, n, n, b, f); for (let i = 0; i < n * n; i++) out[f * n * n + i] = THREE.DataUtils.fromHalfFloat(b[i * 4]); }
    }
    return out;
  };
  const area: Float32Array = new Float32Array(6 * n * n);
  for (let f = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) area[f * n * n + j * n + i] = eaTexelArea(f, i, j, n);
  const results: AdvectionResult[] = [];
  const steps = Math.round((2 * Math.PI) / dt);
  const dtExact = (2 * Math.PI) / steps; // land exactly on one revolution
  pDye.u.uDt.value = dtExact;
  for (const c of cases) {
    const ax = new THREE.Vector3(...c.axis).normalize(), bc = new THREE.Vector3(...c.bell).normalize();
    pPsi.u.uAxis.value.copy(ax); pPsi.run(r, psi);
    pVel.u.tPsi.value = psi.texture; pVel.run(r, vel);
    pBell.u.uCenter.value.copy(bc); pBell.run(r, q0); pBell.run(r, qa);
    let a = qa, b = qb;
    for (let s = 0; s < steps; s++) { pDye.u.tDye.value = a.texture; pDye.u.tVel.value = vel.texture; pDye.run(r, b); [a, b] = [b, a]; }
    const q = read(a), ref = read(q0);
    let num = 0, den = 0, peak = 0, m = 0, m0 = 0;
    for (let k = 0; k < q.length; k++) { const w = area[k]; num += w * (q[k] - ref[k]) ** 2; den += w * ref[k] ** 2; peak = Math.max(peak, q[k]); m += w * q[k]; m0 += w * ref[k]; }
    results.push({ axis: c.name, bell: c.bell.join(','), n, steps, l2: Math.sqrt(num / den), peak, mass: m / m0 });
  }
  r.setRenderTarget(prevT); r.autoClear = prevAuto;
  for (const t of [psi, vel, q0, qa, qb]) t.dispose();
  [pPsi, pBell, pVel, pDye].forEach((p) => p.dispose()); geo.dispose(); dummy.dispose();
  return results;
}

export interface ZonalProfile { latDeg: number[]; mean: number[]; count: number[] }

/** Area-weighted zonal-mean luminance (linear, from the 8-bit gamma albedo) in bins of planetographic latitude. */
export function zonalProfile(faces: Uint8Array[], n: number, flattening: number, binDeg = 0.25): ZonalProfile {
  const nb = Math.round(180 / binDeg);
  const sum = new Float64Array(nb), wsum = new Float64Array(nb);
  for (let f = 0; f < 6; f++) {
    const px = faces[f];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const d = eaDirJS(f, i, j, n);
      const latS = Math.asin(Math.max(-1, Math.min(1, d[1])));
      const g = planetographicLatDeg(latS, flattening);
      const bin = Math.min(nb - 1, Math.max(0, Math.floor((g + 90) / binDeg)));
      const o = (j * n + i) * 4;
      const lum = 0.2126 * Math.pow(px[o] / 255, 2.2) + 0.7152 * Math.pow(px[o + 1] / 255, 2.2) + 0.0722 * Math.pow(px[o + 2] / 255, 2.2);
      const w = eaTexelArea(f, i, j, n);
      sum[bin] += w * lum; wsum[bin] += w;
    }
  }
  const latDeg: number[] = [], mean: number[] = [], count: number[] = [];
  for (let b = 0; b < nb; b++) { latDeg.push(-90 + (b + 0.5) * binDeg); mean.push(wsum[b] > 0 ? sum[b] / wsum[b] : NaN); count.push(wsum[b]); }
  return { latDeg, mean, count };
}

/** Inverse of `eaDirJS`: bilinear sample of a channel combination of the baked faces at a direction. */
export function sampleFaces(faces: Uint8Array[], n: number, d: [number, number, number], pick: (r: number, g: number, b: number) => number): number {
  const [x, y, z] = d, ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let f: number, sc: number, tc: number;
  if (ax >= ay && ax >= az) { if (x > 0) { f = 0; tc = -y / ax; sc = -z / ax; } else { f = 1; tc = -y / ax; sc = z / ax; } }
  else if (ay >= az) { if (y > 0) { f = 2; sc = x / ay; tc = z / ay; } else { f = 3; sc = x / ay; tc = -z / ay; } }
  else if (z > 0) { f = 4; sc = x / az; tc = -y / az; } else { f = 5; sc = -x / az; tc = -y / az; }
  const u = (Math.atan(sc) / (Math.PI / 4)) * 0.5 + 0.5, v = (Math.atan(tc) / (Math.PI / 4)) * 0.5 + 0.5;
  const fx = Math.min(n - 1.001, Math.max(0, u * n - 0.5)), fy = Math.min(n - 1.001, Math.max(0, v * n - 0.5));
  const i0 = Math.floor(fx), j0 = Math.floor(fy), wx = fx - i0, wy = fy - j0, px = faces[f];
  const at = (i: number, j: number) => { const o = (j * n + i) * 4; return pick(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255); };
  return (at(i0, j0) * (1 - wx) + at(i0 + 1, j0) * wx) * (1 - wy) + (at(i0, j0 + 1) * (1 - wx) + at(i0 + 1, j0 + 1) * wx) * wy;
}

export interface HexMetrics { meanColatDeg: number; relAmp: number[]; ratio6: number; radiusDeg: number[] }

/** Radius of the polar region's edge against azimuth, and its Fourier amplitudes (a regular hexagon has a dominant m = 6 term). */
export function hexagonMetrics(faces: Uint8Array[], n: number): HexMetrics {
  const chroma = (r: number, _g: number, b: number) => r - b;
  const sampleAt = (colatDeg: number, azDeg: number) => { const c = colatDeg * Math.PI / 180, a = azDeg * Math.PI / 180; return sampleFaces(faces, n, [Math.sin(c) * Math.cos(a), Math.cos(c), -Math.sin(c) * Math.sin(a)], chroma); };
  const med = (v: number[]) => v.sort((p, q) => p - q)[Math.floor(v.length / 2)];
  const inside: number[] = [], outside: number[] = [];
  for (let a = 0; a < 360; a += 15) { for (let c = 1; c <= 6; c += 1) inside.push(sampleAt(c, a)); for (let c = 17; c <= 20; c += 1) outside.push(sampleAt(c, a)); }
  const lo = med(inside), hi = med(outside), thr = 0.5 * (lo + hi);
  const NA = 360, rad: number[] = [];
  for (let k = 0; k < NA; k++) {
    const az = (k * 360) / NA;
    let edge = NaN;
    for (let c = 4; c < 26; c += 0.05) { // first colatitude (from the pole outwards) where the chroma stays above the threshold for 0.5 degree
      let ok = true; for (let t = 0; t < 10; t++) if (sampleAt(c + t * 0.05, az) < thr) { ok = false; break; }
      if (ok) { edge = c; break; }
    }
    rad.push(edge);
  }
  const good = rad.filter((x) => Number.isFinite(x)), mean = good.reduce((s, x) => s + x, 0) / Math.max(1, good.length);
  const amp: number[] = [];
  for (let m = 0; m <= 10; m++) {
    let re = 0, im = 0, cnt = 0;
    for (let k = 0; k < NA; k++) { const r = rad[k]; if (!Number.isFinite(r)) continue; const ph = (2 * Math.PI * m * k) / NA; re += (r - mean) * Math.cos(ph); im += (r - mean) * Math.sin(ph); cnt++; }
    amp.push(m === 0 ? 0 : (2 * Math.hypot(re, im)) / Math.max(1, cnt) / mean);
  }
  const others = Math.max(...amp.filter((_, m) => m >= 2 && m !== 6 && m !== 12));
  return { meanColatDeg: mean, relAmp: amp, ratio6: amp[6] / Math.max(others, 1e-6), radiusDeg: rad.filter((_, k) => k % 10 === 0) };
}
