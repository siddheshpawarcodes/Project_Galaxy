/**
 * Latitude tables for the gas-giant solver, built from a `GiantParams` (dev only). Two 1D tables, both indexed by the latitude of
 * the SPHERE the solver runs on (the displayed globe is that sphere squashed along the pole axis, so the published planetographic
 * latitude and the sphere latitude differ: tan(sphere) = (1 - f) tan(planetographic)).
 *
 *   jet table  (N x 1, RGBA float):  r = eastward wind (in units of uScale), g = vorticity of that wind, b = potential vorticity of it
 *                                    (vorticity minus stream function over Ld^2; the model is equivalent-barotropic), a = stirring envelope
 *   band table (N x 1, RGBA float):  the dye (species) target at this latitude
 *
 * Nondimensionalisation: length unit = planet radius R, velocity unit = uScale (the largest wind speed), time unit T = R / uScale.
 * The Coriolis parameter is then f = F sin(latitude) with F = 2 Omega R / uScale, which for Jupiter is about 170 and for Saturn about 45.
 */
import type { GiantParams, Species } from './params';

export const DEG = Math.PI / 180;

/** Sphere latitude (radians) that corresponds to a planetographic latitude (degrees) on a planet with flattening f. */
export const sphereLat = (latGDeg: number, f: number): number => Math.atan((1 - f) * Math.tan(latGDeg * DEG));
/** Inverse: planetographic latitude (degrees) of a sphere latitude (radians). */
export const planetographicLatDeg = (latS: number, f: number): number => Math.atan(Math.tan(latS) / (1 - f)) / DEG;

export interface FlowConstants {
  /** Wind speed used as the velocity unit, m/s. */
  uScale: number;
  /** 2 * Omega * R / uScale. */
  F: number;
  /** Time unit R / uScale in hours (to talk about simulated days). */
  timeUnitHours: number;
}

export function flowConstants(p: GiantParams): FlowConstants {
  const uScale = p.flow.winds.reduce((m, [, u]) => Math.max(m, Math.abs(u)), 1);
  const omega = (2 * Math.PI) / (p.rotationHours * 3600);
  const R = p.radiusKm * 1000;
  return { uScale, F: (2 * omega * R) / uScale, timeUnitHours: R / uScale / 3600 };
}

/** Monotone cubic (Fritsch-Carlson) interpolation through anchors: no overshoot between them, so the jets sit exactly where they are placed. */
export function pchip(anchors: Array<[number, number]>): (x: number) => number {
  const a = [...anchors].sort((m, n) => m[0] - n[0]);
  const n = a.length;
  const h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(a[i + 1][0] - a[i][0]); d.push((a[i + 1][1] - a[i][1]) / h[i]); }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const al = m[i] / d[i], be = m[i + 1] / d[i], s = al * al + be * be;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * al * d[i]; m[i + 1] = t * be * d[i]; }
  }
  return (x: number) => {
    if (x <= a[0][0]) return a[0][1];
    if (x >= a[n - 1][0]) return a[n - 1][1];
    let i = 0; while (x > a[i + 1][0]) i++;
    const t = (x - a[i][0]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a[i][1] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * a[i + 1][1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Soft-edged interval; an edge at a pole (+-90) is left open so the band reaches the pole at full weight. */
const box = (x: number, from: number, to: number, e: number) => (from <= -90 ? 1 : smooth(from - e, from + e, x)) * (to >= 90 ? 1 : 1 - smooth(to - e, to + e, x));

export const JET_TABLE_N = 1024;

/** Latitude (sphere, radians) of table entry i. */
export const tableLat = (i: number, n = JET_TABLE_N): number => ((i + 0.5) / n - 0.5) * Math.PI;

export interface JetTable { data: Float32Array; n: number; uMax: number; zetaMax: number; uAtLat(latSphere: number): number }

export function buildJetTable(p: GiantParams, n = JET_TABLE_N): JetTable {
  const { uScale } = flowConstants(p);
  const wind = pchip(p.flow.winds);
  const f = p.flattening;
  const uS = (latS: number) => wind(planetographicLatDeg(latS, f)) / uScale; // wind as a function of the sphere latitude, nondimensional
  const data = new Float32Array(n * 4);
  const lat: number[] = [], u: number[] = [];
  for (let i = 0; i < n; i++) { lat.push(tableLat(i, n)); u.push(uS(lat[i])); }
  // taper to zero within 1.5 degrees of the pole so the east-west flow is regular on the axis
  for (let i = 0; i < n; i++) u[i] *= smooth(0, 3 * DEG, Math.PI / 2 - Math.abs(lat[i]));
  let uMax = 0, zMax = 0, psi = 0;
  const Ld = p.flow.deformation;
  const stirOf = (latS: number) => {
    const g = planetographicLatDeg(latS, f);
    let w = 0, t = 0.12;
    for (const b of p.bands) { const m = box(g, b.from, b.to, 0.8); t = t * (1 - m) + (0.1 + 0.9 * b.turb) * m; w += m; }
    return t;
  };
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    const c = (k: number) => u[k] * Math.max(Math.cos(lat[k]), 1e-3);
    const dudphi = (c(i1) - c(i0)) / (lat[i1] - lat[i0]);
    const zeta = -dudphi / Math.max(Math.cos(lat[i]), 1e-3);
    if (i > 0) psi -= 0.5 * (u[i] + u[i - 1]) * (lat[i] - lat[i - 1]); // v_east = -dpsi/dlat
    data[i * 4] = u[i]; data[i * 4 + 1] = Math.abs(lat[i]) > Math.PI / 2 - 4 * DEG ? zeta * smooth(0, 1, (Math.PI / 2 - Math.abs(lat[i])) / (4 * DEG)) : zeta;
    data[i * 4 + 2] = data[i * 4 + 1] - psi / (Ld * Ld); data[i * 4 + 3] = stirOf(lat[i]);
    uMax = Math.max(uMax, Math.abs(u[i])); zMax = Math.max(zMax, Math.abs(data[i * 4 + 1]));
  }
  return { data, n, uMax, zetaMax: zMax, uAtLat: (latS) => uS(latS) };
}

export function buildBandTable(p: GiantParams, n = JET_TABLE_N): Float32Array {
  const out = new Float32Array(n * 4);
  const f = p.flattening;
  for (let i = 0; i < n; i++) {
    const g = planetographicLatDeg(tableLat(i, n), f);
    const t: Species = [...p.baseSpecies];
    for (const b of p.bands) {
      const m = box(g, b.from, b.to, 1.0);
      for (let k = 0; k < 4; k++) t[k] = t[k] * (1 - m) + b.species[k] * m;
    }
    out.set(t, i * 4);
  }
  return out;
}
