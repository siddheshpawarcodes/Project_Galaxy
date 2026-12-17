/**
 * Where the eight planets are, at any date. Self-contained (no imports) so scripts can load it directly.
 *
 * The numbers are the "Keplerian elements for approximate positions of the major planets" (E. M. Standish, JPL,
 * valid 1800-2050): six elements at J2000 plus a linear rate per Julian century. Typical error is a few arc-minutes to a
 * fraction of a degree, which is invisible here; this is for showing the sky as it really is today, not for navigation.
 * Earth is the Earth-Moon barycentre (the Moon is added in a later phase).
 *
 * Frames: the maths is in the ecliptic frame (x towards the March equinox, z towards ecliptic north); `toRender` maps it to
 * three.js (y up) so the ecliptic is the horizontal plane.
 */

export const KM_PER_AU_EPH = 149_597_870.7;
export const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

export const daysFromUnixMs = (ms: number): number => (ms - J2000_UNIX_MS) / 86_400_000;
export const unixMsFromDays = (days: number): number => J2000_UNIX_MS + days * 86_400_000;

interface Elements {
  /** semi-major axis (AU), eccentricity, inclination, mean longitude, longitude of perihelion, longitude of ascending node (degrees) */
  a: number; e: number; i: number; L: number; w: number; node: number;
  /** their rates per Julian century (AU or degrees) */
  da: number; de: number; di: number; dL: number; dw: number; dnode: number;
}

export const ELEMENTS: Record<string, Elements> = {
  mercury: { a: 0.38709927, e: 0.20563593, i: 7.00497902, L: 252.2503235, w: 77.45779628, node: 48.33076593, da: 0.00000037, de: 0.00001906, di: -0.00594749, dL: 149472.67411175, dw: 0.16047689, dnode: -0.12534081 },
  venus: { a: 0.72333566, e: 0.00677672, i: 3.39467605, L: 181.9790995, w: 131.60246718, node: 76.67984255, da: 0.0000039, de: -0.00004107, di: -0.0007889, dL: 58517.81538729, dw: 0.00268329, dnode: -0.27769418 },
  earth: { a: 1.00000261, e: 0.01671123, i: -0.00001531, L: 100.46457166, w: 102.93768193, node: 0, da: 0.00000562, de: -0.00004392, di: -0.01294668, dL: 35999.37244981, dw: 0.32327364, dnode: 0 },
  mars: { a: 1.52371034, e: 0.0933941, i: 1.84969142, L: -4.55343205, w: -23.94362959, node: 49.55953891, da: 0.00001847, de: 0.00007882, di: -0.00813131, dL: 19140.30268499, dw: 0.44441088, dnode: -0.29257343 },
  jupiter: { a: 5.202887, e: 0.04838624, i: 1.30439695, L: 34.39644051, w: 14.72847983, node: 100.47390909, da: -0.00011607, de: -0.00013253, di: -0.00183714, dL: 3034.74612775, dw: 0.21252668, dnode: 0.20469106 },
  saturn: { a: 9.53667594, e: 0.05386179, i: 2.48599187, L: 49.95424423, w: 92.59887831, node: 113.66242448, da: -0.0012506, de: -0.00050991, di: 0.00193609, dL: 1222.49362201, dw: -0.41897216, dnode: -0.28867794 },
  uranus: { a: 19.18916464, e: 0.04725744, i: 0.77263783, L: 313.23810451, w: 170.9542763, node: 74.01692503, da: -0.00196176, de: -0.00004397, di: -0.00242939, dL: 428.48202785, dw: 0.40805281, dnode: 0.04240589 },
  neptune: { a: 30.06992276, e: 0.00859048, i: 1.77004347, L: -55.12002969, w: 44.96476227, node: 131.78422574, da: 0.00026291, de: 0.00005105, di: 0.00035372, dL: 218.45945325, dw: -0.32241464, dnode: -0.00508664 },
};

export const PLANET_IDS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'] as const;

const RAD = Math.PI / 180;

/** Eccentric anomaly from mean anomaly (radians), by Newton's method. */
export function solveKepler(mean: number, e: number): number {
  const twoPi = 2 * Math.PI;
  let M = ((mean % twoPi) + twoPi) % twoPi;
  if (M > Math.PI) M -= twoPi;
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let k = 0; k < 12; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

export interface CurrentElements {
  aAU: number; e: number; iRad: number; nodeRad: number; argPeriRad: number; meanAnomalyRad: number;
}

export function elementsAt(id: string, tDays: number): CurrentElements {
  const el = ELEMENTS[id];
  if (!el) throw new Error(`ephemeris: no elements for "${id}"`);
  const T = tDays / 36525;
  const L = (el.L + el.dL * T) * RAD, w = (el.w + el.dw * T) * RAD, node = (el.node + el.dnode * T) * RAD;
  return { aAU: el.a + el.da * T, e: el.e + el.de * T, iRad: (el.i + el.di * T) * RAD, nodeRad: node, argPeriRad: w - node, meanAnomalyRad: L - w };
}

/** Rotate a point in the orbital plane into the ecliptic frame. */
function toEcliptic(xp: number, yp: number, el: CurrentElements): [number, number, number] {
  const cw = Math.cos(el.argPeriRad), sw = Math.sin(el.argPeriRad), cO = Math.cos(el.nodeRad), sO = Math.sin(el.nodeRad), cI = Math.cos(el.iRad), sI = Math.sin(el.iRad);
  return [
    (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
    (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
    sw * sI * xp + cw * sI * yp,
  ];
}

/** Sun-centred position in kilometres, ecliptic frame. */
export function heliocentricKm(id: string, tDays: number): [number, number, number] {
  const el = elementsAt(id, tDays);
  const E = solveKepler(el.meanAnomalyRad, el.e);
  const a = el.aAU * KM_PER_AU_EPH;
  const [x, y, z] = toEcliptic(a * (Math.cos(E) - el.e), a * Math.sqrt(1 - el.e * el.e) * Math.sin(E), el);
  return [x, y, z];
}

/** One orbit as a closed polyline (kilometres, ecliptic frame, Sun at the origin), `n` points, evenly spaced in eccentric anomaly. */
export function orbitPolylineKm(id: string, tDays: number, n = 256): Float32Array {
  const el = elementsAt(id, tDays);
  const a = el.aAU * KM_PER_AU_EPH, b = a * Math.sqrt(1 - el.e * el.e);
  const out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const E = (k / n) * 2 * Math.PI;
    const [x, y, z] = toEcliptic(a * (Math.cos(E) - el.e), b * Math.sin(E), el);
    out[k * 3] = x; out[k * 3 + 1] = y; out[k * 3 + 2] = z;
  }
  return out;
}

/** Ecliptic (x, y, z) to three.js (x, y up, z): the ecliptic becomes the horizontal plane. */
export const toRender = (v: readonly [number, number, number]): [number, number, number] => [v[0], v[2], -v[1]];

/** Heliocentric ecliptic longitude in degrees, 0-360 (used by the data check). */
export function eclipticLongitudeDeg(id: string, tDays: number): number {
  const [x, y] = heliocentricKm(id, tDays);
  return ((Math.atan2(y, x) / RAD) % 360 + 360) % 360;
}
