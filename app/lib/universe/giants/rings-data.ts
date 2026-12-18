/**
 * Saturn's rings as a compact numeric table authored in code (stage 2.2, dev only), and the code that turns it into the radial profile
 * texture the ring shader reads.
 *
 * PROVENANCE (nothing here was checked against a source in this session: no network; the NASA/JPL Cassini photograph PIA08388 was used
 * only to compare renders by eye and by radial brightness profile, it is not a data source and nothing is copied from it). From memory:
 *   Radii (km from Saturn's centre), the values I am fairly sure of: D ring 66,900-74,510; C ring 74,658-92,000; B ring 92,000-117,580;
 *   Cassini division 117,580-122,170 (Huygens gap 117,680, Herschel 118,234, Russell 118,614, Jeffreys 118,950, Kuiper 119,405, Laplace
 *   119,967, Bessel 120,241, Barnard 120,312); A ring 122,170-136,775 (Encke gap 133,589, 325 km wide; Keeler gap 136,505, 35 km wide);
 *   Roche division 136,775 to about 139,900; F ring core about 140,180. Sources as I remember them: NASA/JPL Saturn rings fact page, Murray and
 *   Dermott 1999, IAU gazetteer of planetary nomenclature (gap names and widths), Porco et al. 2005 (ISS ring structure and colours).
 *   Radii I am LESS sure of: Colombo gap / Titan ringlet 77,870, Maxwell gap 87,491 (270 km), the Bond and Dawes gaps (88,700 and 90,200 are
 *   placed by memory only), the F ring strands.
 *   Optical depths (Colwell et al. 2009 and Cuzzi et al. 2009/2010 from Cassini UVIS/RSS occultations; typical values, they vary a lot with
 *   radius): D ~0.001-0.01; C ring ~0.05-0.15 with plateaus and ringlets up to ~0.3; inner B ring ~0.5-1.5 rising outward; middle and outer B
 *   ring 2-5 or more (saturates every occultation instrument, the table's 3-4.5 is a stand-in); Cassini division ~0.03-0.15 (emptier near its
 *   inner edge, a "ramp" up to the A ring outside); A ring ~0.4-1.0, higher at its inner edge, falling outward; Roche division ~0.001; F ring
 *   core ~0.5 (narrow). The knots below are my approximations of those shapes (uncertain, marked "approx"), not measured profiles.
 *   Particle albedo and colour are tuned by eye (warm grey-brown, B and A warmer, C and the Cassini division greyer).
 *   The minor gaps and ringlets (`MINOR_GAPS`) and the density waves are ILLUSTRATIVE: positions are pseudo-random (or plausible), not real,
 *   so the fine radial structure looks like Saturn's rings without claiming any particular gap exists. The named gaps above are the real ones.
 * The G and E rings and the Janus/Epimetheus and Pandora rings are too faint to matter at the scale shown and are left out.
 */
import * as THREE from 'three';
import type { RingGap, RingSpec } from './params';

const A_C: [number, number, number] = [0.2, 0.17, 0.15];     // C ring: particles are dark and dirty (single-scattering albedo about 0.2)   // C ring particles: dark, greyer brown
const A_B: [number, number, number] = [0.92, 0.75, 0.58];   // B ring: warm tan
const A_CD: [number, number, number] = [0.52, 0.46, 0.41];  // Cassini division: like the C ring, a little paler
const A_A: [number, number, number] = [0.8, 0.65, 0.53];    // A ring: warm brown-grey
const A_A2: [number, number, number] = [0.98, 0.8, 0.65];   // outer A ring: brighter
const A_F: [number, number, number] = [0.82, 0.76, 0.68];

/** Deterministic hash in [0, 1) for the illustrative minor gaps. */
const hh = (x: number) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Illustrative narrow gaps and dim ringlets inside [r0, r1] (km): `count` of them, 5-30 km wide, 30-80 % empty. Not real positions. */
function minorGaps(prefix: string, r0: number, r1: number, count: number, seed: number): RingGap[] {
  const out: RingGap[] = [];
  for (let k = 0; k < count; k++) {
    const u = (k + 0.15 + 0.7 * hh(seed + k * 3.17)) / count; // stratified so they do not clump
    out.push({ name: `${prefix} ${k + 1} (illustrative)`, r: r0 + (r1 - r0) * u, width: 5 + 25 * hh(seed + k * 7.9 + 1), depth: 0.3 + 0.5 * hh(seed + k * 5.3 + 2) });
  }
  return out;
}
export const MINOR_GAPS: RingGap[] = [
  ...minorGaps('C ring gap', 75200, 91500, 12, 11),
  ...minorGaps('inner B gap', 92400, 99000, 5, 29),
  ...minorGaps('Cassini division gap', 120400, 122100, 3, 41),
  ...minorGaps('A ring gap', 122600, 136300, 13, 53),
];

export const SATURN_RINGS: RingSpec = {
  innerKm: 74000, // the D ring (66,900 to 74,510) is nearly transparent; the drawn disc starts just inside the C ring
  outerKm: 141600,
  segments: [
    { name: 'D (faint dust)', r0: 74000, r1: 74658, tau0: 0.006, tau1: 0.012, albedo: A_C, dust: 0.9, ringlets: 0.3, edge: 200 },
    // C ring: approx plateaus (about 79-80 and 84-86 thousand km) and a denser outer part
    { name: 'C ring', r0: 74658, r1: 92000, tau0: 0.07, tau1: 0.13, knots: [[74658, 0.014], [77000, 0.03], [79000, 0.06], [80500, 0.05], [83000, 0.06], [84600, 0.09], [86500, 0.06], [88000, 0.07], [89500, 0.2], [91000, 0.28], [92000, 0.28]], albedo: A_C, dust: 0.3, ringlets: 0.45, edge: 60 },
    { name: 'B ring, inner', r0: 92000, r1: 99000, tau0: 0.45, tau1: 1.2, knots: [[92000, 0.6], [94500, 0.9], [97000, 1.4], [99000, 2.0]], albedo: A_B, dust: 0.1, ringlets: 0.4, edge: 120 },
    { name: 'B ring, middle', r0: 99000, r1: 110000, tau0: 1.3, tau1: 2.6, knots: [[99000, 2.0], [102000, 2.4], [104000, 3.6], [110000, 4.5]], albedo: A_B, dust: 0.05, ringlets: 0.3, edge: 100 },
    { name: 'B ring, outer', r0: 110000, r1: 117580, tau0: 2.4, tau1: 1.7, knots: [[110000, 4.5], [114000, 3.8], [117580, 3.2]], albedo: A_B, dust: 0.05, ringlets: 0.3, edge: 25 },
    // Cassini division: approx, emptier toward its inner edge (Huygens gap region), a ramp up to the A ring on the outside
    { name: 'Cassini division', r0: 117580, r1: 122170, tau0: 0.14, tau1: 0.07, knots: [[117580, 0.03], [117900, 0.012], [119000, 0.012], [120000, 0.04], [120300, 0.08], [121000, 0.13], [122170, 0.22]], albedo: A_CD, dust: 0.35, ringlets: 0.45, edge: 20 },
    // A ring: approx, denser at the inner edge and thinner outward
    { name: 'A ring', r0: 122170, r1: 133600, tau0: 0.65, tau1: 0.5, knots: [[122170, 2.0], [125000, 1.8], [128000, 1.3], [131000, 0.95], [133200, 0.62], [133600, 0.55]], albedo: A_A, dust: 0.08, ringlets: 0.25, edge: 15 },
    // outside the Encke gap the A ring is thinner and brighter (approx)
    { name: 'A ring, outer', r0: 133600, r1: 136775, tau0: 0.42, tau1: 0.4, knots: [[133600, 0.45], [134200, 0.4], [136000, 0.3], [136775, 0.25]], albedo: A_A2, dust: 0.08, ringlets: 0.25, edge: 15 },
    { name: 'Roche division', r0: 136775, r1: 139900, tau0: 0.0002, tau1: 0.0004, albedo: A_F, dust: 1.0, ringlets: 0.1, edge: 150 },
    { name: 'F ring (dust)', r0: 139900, r1: 141600, tau0: 0.0012, tau1: 0.0006, albedo: A_F, dust: 1.0, ringlets: 0.2, edge: 300 },
  ],
  // gaps: centre radius, width, how deep (1 = completely empty). A gap with depth < 1 holds a ringlet or is filled by wake material.
  gaps: [
    { name: 'Maxwell gap', r: 87491, width: 270, depth: 0.9 },
    { name: 'Huygens gap', r: 117680, width: 400, depth: 0.5 },
    { name: 'Herschel gap', r: 118234, width: 102, depth: 0.8 },
    { name: 'Russell gap', r: 118614, width: 33, depth: 0.8 },
    { name: 'Jeffreys gap', r: 118950, width: 38, depth: 0.8 },
    { name: 'Kuiper gap', r: 119405, width: 3, depth: 0.9 },
    { name: 'Laplace gap', r: 119967, width: 238, depth: 0.85 },
    { name: 'Bessel gap', r: 120241, width: 10, depth: 0.9 },
    { name: 'Barnard gap', r: 120312, width: 13, depth: 0.9 },
    { name: 'Encke gap', r: 133589, width: 325, depth: 0.9 },
    { name: 'Keeler gap', r: 136505, width: 35, depth: 0.95 },
    // the F ring core sits in the Roche division as a narrow bright ringlet; it is built into the table as a gap with negative depth below
    { name: 'F ring core', r: 140180, width: 24, depth: -130 }, // negative depth: a ringlet of optical depth |depth|/400 = 0.33
    { name: 'F ring strands', r: 140400, width: 60, depth: -30 },
    { name: 'Titan ringlet (C)', r: 77870, width: 25, depth: -40 },
    { name: 'Huygens ringlet', r: 117680, width: 20, depth: -90 },
    ...MINOR_GAPS,
  ],
  // density waves in the A ring and the inner C/B region: [illustrative radii, see header], wavelength at the start in km, amplitude (relative change of optical depth), decay length
  waves: [
    { name: 'wave train 1', r: 125000, wavelengthKm: 18, amp: 0.42, extentKm: 500 },
    { name: 'wave train 2', r: 127300, wavelengthKm: 16, amp: 0.35, extentKm: 450 },
    { name: 'wave train 3', r: 128800, wavelengthKm: 14, amp: 0.4, extentKm: 400 },
    { name: 'wave train 4', r: 130400, wavelengthKm: 12, amp: 0.38, extentKm: 450 },
    { name: 'wave train 5', r: 132100, wavelengthKm: 10, amp: 0.3, extentKm: 350 },
    { name: 'wave train 6', r: 134900, wavelengthKm: 8, amp: 0.28, extentKm: 400 },
    { name: 'wave train 7', r: 85800, wavelengthKm: 9, amp: 0.4, extentKm: 300 },
    { name: 'wave train 8', r: 96200, wavelengthKm: 12, amp: 0.2, extentKm: 400 },
  ],
};

const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const h1 = (x: number) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Piecewise-linear optical depth through [radius, tau] knots (clamped outside the first and last knot). */
function knotTau(k: Array<[number, number]>, r: number): number {
  if (r <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (r <= k[i][0]) { const t = (r - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t; }
  return k[k.length - 1][1];
}
/** Plateau noise: constant over a cell, short ramps between cells, so radial bands have sharp-ish edges like real ringlets (smooth noise reads as blur). */
const pn = (x: number, seed: number) => { const i = Math.floor(x), f = x - i, t = sstep(0.4, 0.6, f); return h1(i + seed) * (1 - t) + h1(i + 1 + seed) * t; };
const nz = (x: number) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return h1(i) * (1 - s) + h1(i + 1) * s; };

export interface RingTable {
  /** RGBA half floats: particle albedo (rgb) and optical depth (a), with a full mip chain */
  a: THREE.DataTexture;
  /** RGBA half floats: dust fraction, structure amplitude (strength of the procedural ringlets), 0, 0 */
  b: THREE.DataTexture;
  n: number;
  bytes: number;
  /** total optical depth at radius r (km), CPU side, for the checks */
  tauAt(rKm: number): number;
}

/** Radial profile of the optical depth, particle albedo, dust fraction and structure strength. `n` texels over [innerKm, outerKm]. */
export function buildRingTable(spec: RingSpec, n: number): RingTable {
  const A = new Float32Array(n * 4), B = new Float32Array(n * 4);
  const span = spec.outerKm - spec.innerKm;
  for (let i = 0; i < n; i++) {
    const r = spec.innerKm + ((i + 0.5) / n) * span;
    let tau = 0, wsum = 0, dust = 0, str = 0.2; const alb: [number, number, number] = [0, 0, 0];
    for (const s of spec.segments) {
      const e = Math.max(s.edge, span / n * 0.5);
      const w = sstep(s.r0 - e, s.r0 + e, r) * (1 - sstep(s.r1 - e, s.r1 + e, r));
      if (w <= 0) continue;
      const f = Math.min(1, Math.max(0, (r - s.r0) / (s.r1 - s.r0)));
      tau += w * (s.knots ? knotTau(s.knots, r) : s.tau0 + (s.tau1 - s.tau0) * f);
      for (let k = 0; k < 3; k++) alb[k] += w * s.albedo[k];
      dust += w * s.dust; str += w * s.ringlets; wsum += w;
    }
    if (wsum > 0) { for (let k = 0; k < 3; k++) alb[k] /= wsum; dust /= wsum; str /= wsum; } else { alb[0] = alb[1] = alb[2] = 0.5; dust = 1; }
    // broad ringlet structure (scales from about 900 km down to 90 km); the shader adds everything narrower, fading with the pixel footprint
    const broad = (pn(r / 1100, 3) - 0.5) * 1.0 + (pn(r / 330, 11) - 0.5) * 0.95 + (pn(r / 100, 23) - 0.5) * 0.85 + (nz(r / 32 + 5) - 0.5) * 0.5;
    tau *= Math.exp(str * broad * 1.7);
    // thick rings saturate in optical depth, so their visible banding comes from the particle brightness: modulate it with an independent pattern
    const bright = 1 + str * 0.6 * ((pn(r / 700, 31) - 0.5) * 1.0 + (pn(r / 210, 5) - 0.5) * 0.9 + (pn(r / 70, 77) - 0.5) * 0.6);
    for (let k = 0; k < 3; k++) alb[k] = Math.min(0.98, alb[k] * bright);
    // gaps remove material, ringlets (negative depth) add it
    let keep = 1, add = 0;
    for (const g of spec.gaps) {
      const half = Math.max(g.width * 0.5, span / n * 0.5), edge = Math.max(g.width * 0.18, span / n * 0.5);
      const m = 1 - sstep(half - edge, half + edge, Math.abs(r - g.r));
      if (g.depth >= 0) keep *= 1 - g.depth * m; else add += (-g.depth / 400) * m;
    }
    tau = tau * keep + add;
    // rings thin out at the disc edges
    tau *= sstep(spec.innerKm, spec.innerKm + 250, r) * (1 - sstep(spec.outerKm - 300, spec.outerKm, r));
    A[i * 4] = alb[0]; A[i * 4 + 1] = alb[1]; A[i * 4 + 2] = alb[2]; A[i * 4 + 3] = tau;
    B[i * 4] = dust; B[i * 4 + 1] = str; B[i * 4 + 2] = h1(i * 0.37); B[i * 4 + 3] = 0;
  }
  const toTex = (src: Float32Array, avgAlpha: boolean) => {
    const mips: Array<{ data: Uint16Array; width: number; height: number }> = [];
    let cur = src, w = n;
    for (;;) {
      const half = new Uint16Array(w * 4);
      for (let i = 0; i < w * 4; i++) half[i] = THREE.DataUtils.toHalfFloat(cur[i]);
      mips.push({ data: half, width: w, height: 1 });
      if (w === 1) break;
      const nw = w >> 1, nx = new Float32Array(nw * 4);
      for (let i = 0; i < nw; i++) for (let k = 0; k < 4; k++) nx[i * 4 + k] = 0.5 * (cur[(2 * i) * 4 + k] + cur[(2 * i + 1) * 4 + k]);
      cur = nx; w = nw;
    }
    void avgAlpha;
    const t = new THREE.DataTexture(mips[0].data as Uint16Array<ArrayBuffer>, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mipmaps = mips as unknown as THREE.Texture['mipmaps'];
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    return t;
  };
  const tauAt = (rKm: number) => { const i = Math.min(n - 1, Math.max(0, Math.floor(((rKm - spec.innerKm) / span) * n))); return A[i * 4 + 3]; };
  return { a: toTex(A, true), b: toTex(B, false), n, bytes: 2 * n * 8 * 2 * (4 / 3) * 1, tauAt };
}
