import type { BodyDesc } from './types';

/**
 * The real Solar System, written by hand as code (no downloaded files).
 *
 * Sources and reading rules:
 *  - Planets and moons: NASA planetary / satellite fact sheets. Dwarf-planet orbits: JPL Small-Body Database (osculating, rounded);
 *    radii from the discovery-era and spacecraft papers noted per body.
 *  - Orbits are checked by `scripts/check-universe.mjs` (Kepler's third law against the parent's mass), so a typo in a
 *    semi-major axis or period fails the check.
 *  - Spin direction follows `obliquityDeg`: above 90 is retrograde (Venus, Uranus, Pluto). Moon inclination above 90 is a retrograde orbit (Triton).
 */

export const KM_PER_AU = 149_597_870.7;
export const EARTH_RADIUS_KM = 6371.0;
/** One AU is this many Earth radii: why distances must be compressed on screen. */
export const AU_IN_EARTH_RADII = KM_PER_AU / EARTH_RADIUS_KM;
export const SUN_RADIUS_KM = 695_700;

/** Standard gravitational parameters GM in km^3/s^2, used only to validate the data above. */
export const GM_KM3_S2: Record<string, number> = {
  sun: 132_712_440_018,
  earth: 398_600.44,
  mars: 42_828.37,
  jupiter: 126_686_534,
  saturn: 37_931_187,
  uranus: 5_793_939,
  neptune: 6_836_529,
  /** Pluto plus Charon: they orbit their common centre, so the system value is the one Charon feels. */
  pluto: 975.5,
};

export const BODIES: BodyDesc[] = [
  {
    id: 'sun', name: 'Sun', kind: 'star', parent: null, family: 'star', radiusKm: SUN_RADIUS_KM,
    rotationHours: 601.2, obliquityDeg: 7.25, tier: 'core',
    signature: 'Granulation, sunspots, prominences, corona and limb darkening; slow differential rotation.',
  },

  /* ---------------------------------- planets ---------------------------------- */
  {
    id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', family: 'rocky', radiusKm: 2439.7,
    orbit: { a: 0.387098, unit: 'AU', e: 0.2056, inclinationDeg: 7.005, periodDays: 87.969 },
    rotationHours: 1407.6, obliquityDeg: 0.034, tier: 'core',
    signature: 'Grey-brown and cratered, Caloris Basin, lobate scarps, bright rayed craters; razor-sharp terminator, faint sodium tail.',
  },
  {
    id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', family: 'cloud', radiusKm: 6051.8,
    orbit: { a: 0.723332, unit: 'AU', e: 0.0068, inclinationDeg: 3.395, periodDays: 224.701 },
    rotationHours: 5832.5, obliquityDeg: 177.36, tier: 'core',
    signature: 'Unbroken pale-yellow cloud deck with a chevron swirl, super-rotating clouds, retrograde spin; volcanic glow and a radar-style surface reveal.',
  },
  {
    id: 'earth', name: 'Earth', kind: 'planet', parent: 'sun', family: 'terran', radiusKm: EARTH_RADIUS_KM,
    orbit: { a: 1.0, unit: 'AU', e: 0.0167, inclinationDeg: 0, periodDays: 365.256 },
    rotationHours: 23.9345, obliquityDeg: 23.44, tier: 'core',
    signature: 'Oceans, continents, clouds and polar caps; night lights and aurora (the existing Journey look).',
  },
  {
    id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', family: 'desert', radiusKm: 3389.5,
    orbit: { a: 1.523679, unit: 'AU', e: 0.0934, inclinationDeg: 1.85, periodDays: 686.98 },
    rotationHours: 24.6229, obliquityDeg: 25.19, tier: 'core',
    signature: 'Rusty red, Tharsis volcanoes, Valles Marineris, Hellas, dark Syrtis Major, polar caps; global dust storm and blue sunsets.',
  },
  {
    id: 'jupiter', name: 'Jupiter', kind: 'planet', parent: 'sun', family: 'gas', radiusKm: 69_911,
    orbit: { a: 5.2044, unit: 'AU', e: 0.0489, inclinationDeg: 1.303, periodDays: 4332.589 },
    rotationHours: 9.925, obliquityDeg: 3.13, tier: 'core',
    signature: 'Bands, festoons, the Great Red Spot, polar aurora; moon shadows cross the disc.',
  },
  {
    id: 'saturn', name: 'Saturn', kind: 'planet', parent: 'sun', family: 'gas', radiusKm: 58_232,
    orbit: { a: 9.5826, unit: 'AU', e: 0.0565, inclinationDeg: 2.486, periodDays: 10_759.22 },
    rotationHours: 10.656, obliquityDeg: 26.73, tier: 'core',
    signature: 'Pale-gold bands, Cassini Division and Encke gap, ring shadow on the globe and planet shadow on the rings, north polar hexagon.',
  },
  {
    id: 'uranus', name: 'Uranus', kind: 'planet', parent: 'sun', family: 'ice-giant', radiusKm: 25_362,
    orbit: { a: 19.2, unit: 'AU', e: 0.0457, inclinationDeg: 0.772, periodDays: 30_685.4 },
    rotationHours: 17.24, obliquityDeg: 97.77, tier: 'core',
    signature: 'Pale cyan with a 98 degree tilt: rings stand nearly upright, a pole faces the Sun at solstice (the existing Journey look).',
  },
  {
    id: 'neptune', name: 'Neptune', kind: 'planet', parent: 'sun', family: 'ice-giant', radiusKm: 24_622,
    orbit: { a: 30.047, unit: 'AU', e: 0.0113, inclinationDeg: 1.769, periodDays: 60_189 },
    rotationHours: 16.11, obliquityDeg: 28.32, tier: 'core',
    signature: 'Vivid azure, Great Dark Spot, white cirrus streaks, faint ring arcs; the fastest winds, with Triton orbiting backwards.',
  },

  /* ------------------------------- dwarf planets ------------------------------- */
  {
    id: 'ceres', name: 'Ceres', kind: 'dwarf', parent: 'sun', family: 'rocky', radiusKm: 469.7,
    orbit: { a: 2.77, unit: 'AU', e: 0.0797, inclinationDeg: 10.6, periodDays: 1680 },
    rotationHours: 9.074, obliquityDeg: 4, tier: 'core',
    signature: 'Dark grey and cratered, Occator crater with bright salt spots, the pyramid of Ahuna Mons; sits inside the asteroid belt.',
  },
  {
    id: 'pluto', name: 'Pluto', kind: 'dwarf', parent: 'sun', family: 'cryo', radiusKm: 1188.3,
    orbit: { a: 39.482, unit: 'AU', e: 0.2488, inclinationDeg: 17.16, periodDays: 90_560 },
    rotationHours: 153.29, obliquityDeg: 122.53, tier: 'core',
    signature: 'Heart-shaped nitrogen plain with polygonal convection cells, dark red-brown Cthulhu region, blue haze layers; binary with Charon.',
  },
  {
    id: 'haumea', name: 'Haumea', kind: 'dwarf', parent: 'sun', family: 'irregular', radiusKm: 780, semiAxesKm: [1161, 852, 513],
    orbit: { a: 43.1, unit: 'AU', e: 0.194, inclinationDeg: 28.2, periodDays: 103_000 },
    rotationHours: 3.915, obliquityDeg: 0, tier: 'core',
    signature: 'Elongated triaxial ellipsoid of bright ice with a dark red spot, 3.9-hour spin, a faint ring and two moons. Obliquity is not well known (0 is a placeholder).',
  },
  {
    id: 'makemake', name: 'Makemake', kind: 'dwarf', parent: 'sun', family: 'cryo', radiusKm: 715,
    orbit: { a: 45.6, unit: 'AU', e: 0.159, inclinationDeg: 29.0, periodDays: 112_000 },
    rotationHours: 22.827, obliquityDeg: 0, tier: 'core',
    signature: 'Reddish-brown with brighter patches under very dim light; one small moon. Obliquity is not well known (0 is a placeholder).',
  },
  {
    id: 'eris', name: 'Eris', kind: 'dwarf', parent: 'sun', family: 'cryo', radiusKm: 1163,
    orbit: { a: 67.9, unit: 'AU', e: 0.438, inclinationDeg: 43.9, periodDays: 205_000 },
    rotationHours: 25.9, obliquityDeg: 0, tier: 'core',
    signature: 'Brilliant near-white smooth ice on a steeply inclined, highly eccentric orbit; moon Dysnomia. Obliquity is not well known (0 is a placeholder).',
  },

  /* ----------------------------------- moons ----------------------------------- */
  {
    id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', family: 'rocky', radiusKm: 1737.4,
    orbit: { a: 384_399, unit: 'km', e: 0.0549, inclinationDeg: 5.145, periodDays: 27.3217 },
    rotationHours: 655.7, obliquityDeg: 6.68, locked: true, tier: 'core',
    signature: 'Dark maria against bright highlands, Tycho rays; tidally locked, earthshine and eclipses with Earth.',
  },
  {
    id: 'io', name: 'Io', kind: 'moon', parent: 'jupiter', family: 'volcanic', radiusKm: 1821.6,
    orbit: { a: 421_700, unit: 'km', e: 0.0041, inclinationDeg: 0.05, periodDays: 1.769138 },
    rotationHours: 42.46, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'Sulphur yellow, orange and red with black calderas, the Loki lava lake, erupting plumes; no craters.',
  },
  {
    id: 'europa', name: 'Europa', kind: 'moon', parent: 'jupiter', family: 'cryo', radiusKm: 1560.8,
    orbit: { a: 671_034, unit: 'km', e: 0.0094, inclinationDeg: 0.471, periodDays: 3.551181 },
    rotationHours: 85.23, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'Bright ice cracked by red-brown lineae and chaos terrain; a possible plume and a Jupiter-lit night side.',
  },
  {
    id: 'ganymede', name: 'Ganymede', kind: 'moon', parent: 'jupiter', family: 'rocky', radiusKm: 2634.1,
    orbit: { a: 1_070_412, unit: 'km', e: 0.0013, inclinationDeg: 0.204, periodDays: 7.154553 },
    rotationHours: 171.7, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'The largest moon (bigger than Mercury): dark ancient terrain against bright grooved terrain, rayed craters.',
  },
  {
    id: 'callisto', name: 'Callisto', kind: 'moon', parent: 'jupiter', family: 'rocky', radiusKm: 2410.3,
    orbit: { a: 1_882_709, unit: 'km', e: 0.0074, inclinationDeg: 0.205, periodDays: 16.689017 },
    rotationHours: 400.5, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'The darkest and most cratered, with the Valhalla multi-ring impact basin.',
  },
  {
    id: 'titan', name: 'Titan', kind: 'moon', parent: 'saturn', family: 'cloud', radiusKm: 2574.7,
    orbit: { a: 1_221_870, unit: 'km', e: 0.0288, inclinationDeg: 0.348, periodDays: 15.945421 },
    rotationHours: 382.7, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'Opaque orange haze with a detached haze layer; below it methane lakes (Kraken Mare) and dunes.',
  },
  {
    id: 'enceladus', name: 'Enceladus', kind: 'moon', parent: 'saturn', family: 'cryo', radiusKm: 252.1,
    orbit: { a: 237_948, unit: 'km', e: 0.0047, inclinationDeg: 0.009, periodDays: 1.370218 },
    rotationHours: 32.9, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'Brilliant white, blue "tiger stripe" fractures at the south pole and plumes that feed Saturn\'s E ring.',
  },
  {
    id: 'triton', name: 'Triton', kind: 'moon', parent: 'neptune', family: 'cryo', radiusKm: 1353.4,
    orbit: { a: 354_759, unit: 'km', e: 0.000016, inclinationDeg: 156.885, periodDays: 5.876854 },
    rotationHours: 141.04, obliquityDeg: 0, locked: true, tier: 'core',
    signature: 'Retrograde orbit, pink nitrogen south cap, cantaloupe terrain, dark geyser streaks.',
  },

  /* ------------------------------- optional moons ------------------------------ */
  {
    id: 'phobos', name: 'Phobos', kind: 'moon', parent: 'mars', family: 'irregular', radiusKm: 11.27, semiAxesKm: [13.0, 11.4, 9.1],
    orbit: { a: 9376, unit: 'km', e: 0.0151, inclinationDeg: 1.08, periodDays: 0.31891 },
    rotationHours: 7.65, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'Potato-shaped, grooved, dominated by the Stickney crater.',
  },
  {
    id: 'deimos', name: 'Deimos', kind: 'moon', parent: 'mars', family: 'irregular', radiusKm: 6.2, semiAxesKm: [7.5, 6.1, 5.2],
    orbit: { a: 23_463, unit: 'km', e: 0.0003, inclinationDeg: 1.79, periodDays: 1.263 },
    rotationHours: 30.3, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'Smooth, dust-blanketed small moon.',
  },
  {
    id: 'charon', name: 'Charon', kind: 'moon', parent: 'pluto', family: 'cryo', radiusKm: 606,
    orbit: { a: 19_591, unit: 'km', e: 0.0002, inclinationDeg: 0, periodDays: 6.3872 },
    rotationHours: 153.29, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'Grey with a red north pole and a huge canyon belt; Pluto and Charon orbit a point outside Pluto.',
  },
  {
    id: 'iapetus', name: 'Iapetus', kind: 'moon', parent: 'saturn', family: 'cryo', radiusKm: 734.5,
    orbit: { a: 3_560_820, unit: 'km', e: 0.0276, inclinationDeg: 15.47, periodDays: 79.3215 },
    rotationHours: 1903.7, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'Black leading hemisphere, white trailing hemisphere, and an equatorial ridge like a walnut seam.',
  },
  {
    id: 'mimas', name: 'Mimas', kind: 'moon', parent: 'saturn', family: 'rocky', radiusKm: 198.2,
    orbit: { a: 185_539, unit: 'km', e: 0.0196, inclinationDeg: 1.574, periodDays: 0.942 },
    rotationHours: 22.6, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'Dominated by the giant Herschel crater (the "Death Star" look).',
  },
  {
    id: 'miranda', name: 'Miranda', kind: 'moon', parent: 'uranus', family: 'cryo', radiusKm: 235.8,
    orbit: { a: 129_390, unit: 'km', e: 0.0013, inclinationDeg: 4.338, periodDays: 1.413 },
    rotationHours: 33.9, obliquityDeg: 0, locked: true, tier: 'optional',
    signature: 'A patchwork of terrains with the Verona Rupes cliff.',
  },
];

/** Comets: small bodies whose orbit and tails are drawn by the comet family. Orbits checked like the planets'. */
export interface CometDesc {
  id: string;
  name: string;
  orbit: { a: number; e: number; inclinationDeg: number; periodDays: number };
  signature: string;
}
export const COMETS: CometDesc[] = [
  {
    id: 'halley', name: '1P/Halley',
    orbit: { a: 17.834, e: 0.96714, inclinationDeg: 162.26, periodDays: 27_500 },
    signature: 'Retrograde 75-year orbit; dark nucleus with jets, blue ion tail and curved yellow dust tail.',
  },
  {
    id: 'encke', name: '2P/Encke',
    orbit: { a: 2.215, e: 0.848, inclinationDeg: 11.8, periodDays: 1204 },
    signature: 'Short 3.3-year period, the most frequent returner.',
  },
  {
    id: '67p', name: '67P/Churyumov-Gerasimenko',
    orbit: { a: 3.46, e: 0.641, inclinationDeg: 7.04, periodDays: 2355 },
    signature: 'Rubber-duck shaped double-lobed nucleus.',
  },
];

/** Regions drawn with instancing / points rather than as individual bodies. Distances in AU. */
export const BELTS = {
  main: { id: 'main-belt', innerAU: 2.1, outerAU: 3.3, signature: 'Thousands of tumbling rocks in angular sectors; Ceres sits inside.' },
  kuiper: { id: 'kuiper-belt', innerAU: 30, outerAU: 50, signature: 'A dim, wide ring of icy bodies beyond Neptune, drawn as points.' },
  /** Jupiter Trojans lead and trail Jupiter by about 60 degrees. */
  trojans: { id: 'jupiter-trojans', leadDeg: 60, trailDeg: -60, signature: 'Two loose clusters sharing Jupiter\'s orbit.' },
} as const;

const byId = new Map(BODIES.map((b) => [b.id, b]));
export const getBody = (id: string): BodyDesc => {
  const b = byId.get(id);
  if (!b) throw new Error(`Unknown body: ${id}`);
  return b;
};
export const childrenOf = (id: string): BodyDesc[] => BODIES.filter((b) => b.parent === id);
export const radiusEarth = (b: BodyDesc): number => b.radiusKm / EARTH_RADIUS_KM;
export const isRetrograde = (b: BodyDesc): boolean => (b.orbit ? b.orbit.inclinationDeg > 90 : false) || b.obliquityDeg > 90;
