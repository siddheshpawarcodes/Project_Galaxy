/**
 * Saturn's rings as a compact numeric table authored in code (stage 2.2, dev only), and the code that turns it into the radial profile
 * texture the ring shader reads.
 *
 * PROVENANCE: nothing here was checked against a source in this session (no network). The structure is as I remember it from: Cuzzi et al.
 * 2009/2010 and Colwell et al. 2009 (Cassini UVIS/VIMS/RSS occultation profiles; the optical depths), Porco et al. 2005 (ISS ring
 * structure and colours), Murray and Dermott 1999 (ring and gap radii, Roche division, F ring), the NASA/JPL Saturn rings fact page (ring
 * boundaries) and the IAU gazetteer of planetary nomenclature (gap names and widths). Radii are km from the planet's centre. The optical
 * depths are TYPICAL values (they vary a lot with radius inside every ring and I replaced that with plateaus plus noise); the particle
 * albedos and colours are tuned by eye against Cassini colour images, not measured. The density-wave positions are illustrative: real wave
 * trains sit at specific resonances which I did not look up, so a few of them are placed at plausible radii and are NOT claimed to be exact.
 *
 * What the table contains (inner to outer): D ring (faint dust), C ring (thin, dark, grey-brown), Maxwell gap, B ring (thick, bright, tan),
 * Cassini division (thin) with the Huygens, Herschel, Russell, Jeffreys, Kuiper, Laplace, Bessel and Barnard gaps, A ring (medium) with the
 * Encke and Keeler gaps, Roche division (almost empty), F ring (narrow and dusty). The G and E rings and the Janus/Epimetheus and Pandora
 * rings are too faint to matter at the scale shown and are left out.
 */
import * as THREE from 'three';
import type { RingSpec } from './params';

const A_C: [number, number, number] = [0.46, 0.42, 0.37];   // C ring particles: grey-brown, dark
const A_B: [number, number, number] = [0.93, 0.8, 0.62];   // B ring: warm tan, brightest
const A_CD: [number, number, number] = [0.5, 0.45, 0.4];    // Cassini division: like the C ring
const A_A: [number, number, number] = [0.74, 0.68, 0.6];    // A ring: paler than B
const A_F: [number, number, number] = [0.82, 0.78, 0.7];

export const SATURN_RINGS: RingSpec = {
  innerKm: 74000, // the D ring (66,900 to 74,510) is nearly transparent; the drawn disc starts just inside the C ring
  outerKm: 141600,
  segments: [
    { name: 'D (faint dust)', r0: 74000, r1: 74658, tau0: 0.006, tau1: 0.012, albedo: A_C, dust: 0.9, ringlets: 0.3, edge: 200 },
    { name: 'C ring', r0: 74658, r1: 92000, tau0: 0.07, tau1: 0.13, albedo: A_C, dust: 0.3, ringlets: 0.55, edge: 60 },
    { name: 'B ring, inner', r0: 92000, r1: 99000, tau0: 0.45, tau1: 1.2, albedo: A_B, dust: 0.1, ringlets: 0.45, edge: 120 },
    { name: 'B ring, middle', r0: 99000, r1: 110000, tau0: 1.3, tau1: 2.6, albedo: A_B, dust: 0.05, ringlets: 0.4, edge: 100 },
    { name: 'B ring, outer', r0: 110000, r1: 117580, tau0: 2.4, tau1: 1.7, albedo: A_B, dust: 0.05, ringlets: 0.35, edge: 25 },
    { name: 'Cassini division', r0: 117580, r1: 122170, tau0: 0.14, tau1: 0.07, albedo: A_CD, dust: 0.35, ringlets: 0.5, edge: 20 },
    { name: 'A ring', r0: 122170, r1: 136775, tau0: 0.65, tau1: 0.5, albedo: A_A, dust: 0.08, ringlets: 0.3, edge: 15 },
    { name: 'Roche division', r0: 136775, r1: 139900, tau0: 0.0008, tau1: 0.002, albedo: A_F, dust: 1.0, ringlets: 0.1, edge: 150 },
    { name: 'F ring (dust)', r0: 139900, r1: 141600, tau0: 0.003, tau1: 0.0015, albedo: A_F, dust: 1.0, ringlets: 0.2, edge: 300 },
  ],
  // gaps: centre radius, width, how deep (1 = completely empty). A gap with depth < 1 holds a ringlet or is filled by wake material.
  gaps: [
    { name: 'Maxwell gap', r: 87491, width: 270, depth: 0.8 },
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
    { name: 'F ring core', r: 140180, width: 24, depth: -220 }, // negative depth: a ringlet of optical depth |depth|/400 = 0.55
    { name: 'F ring strands', r: 140400, width: 60, depth: -60 },
    { name: 'Titan ringlet (C)', r: 77870, width: 25, depth: -40 },
    { name: 'Huygens ringlet', r: 117680, width: 20, depth: -90 },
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
      tau += w * (s.tau0 + (s.tau1 - s.tau0) * f);
      for (let k = 0; k < 3; k++) alb[k] += w * s.albedo[k];
      dust += w * s.dust; str += w * s.ringlets; wsum += w;
    }
    if (wsum > 0) { for (let k = 0; k < 3; k++) alb[k] /= wsum; dust /= wsum; str /= wsum; } else { alb[0] = alb[1] = alb[2] = 0.5; dust = 1; }
    // broad ringlet structure (scales from about 900 km down to 90 km); the shader adds everything narrower, fading with the pixel footprint
    const broad = (nz(r / 900) - 0.5) * 1.0 + (nz(r / 260 + 7) - 0.5) * 0.9 + (nz(r / 90 + 19) - 0.5) * 0.8;
    tau *= Math.exp(str * broad * 1.6);
    // thick rings saturate in optical depth, so their visible banding comes from the particle brightness: modulate it with an independent pattern
    const bright = 1 + str * 0.55 * ((nz(r / 700 + 31) - 0.5) * 1.0 + (nz(r / 210 + 5) - 0.5) * 0.9 + (nz(r / 70 + 77) - 0.5) * 0.6);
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
