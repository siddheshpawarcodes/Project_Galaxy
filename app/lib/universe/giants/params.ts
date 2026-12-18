/**
 * Gas-giant parameter types and the Jupiter and Saturn parameter sets (stage 2.2, dev only: nothing in the site imports this folder).
 *
 * `createGiant(renderer, params, tier)` (see `giant.ts`) builds any gas or ice giant from one `GiantParams` object. Uranus and Neptune
 * are meant to need nothing but a new parameter set (weak bands, strong methane absorption, no or faint rings): `URANUS_SKETCH` and
 * `NEPTUNE_SKETCH` at the end are first guesses that prove the plumbing, not tuned looks.
 *
 * Provenance of the numbers (read this before trusting any of them): everything below was authored from memory of published
 * values, with no network access in this session, so NONE of it was checked against the primary papers here. The sources the values
 * come from are named next to them (Rogers 1995 "The Giant Planet Jupiter"; Porco et al. 2003, Science 299, for the Cassini wind
 * profile; Sanchez-Lavega et al. 2008 for the Great Red Spot; NASA/JPL planetary fact sheets for radii, flattening, tilt and rotation;
 * Godfrey 1988 and Sanchez-Lavega et al. 2014 for the Saturn hexagon). Latitudes are planetographic (as published) and are converted to the
 * sphere the solver runs on by `sphereLat` in `tables.ts`.
 */

/** Species the dye carries: [cloud thickness (bright ammonia deck), brown chromophore (belts), red chromophore (Great Red Spot), blue-grey haze]. */
export type Species = [number, number, number, number];

/** One latitude interval of the zonal band structure: where it sits and what the dye is relaxed towards inside it. */
export interface BandSpec {
  /** planetographic degrees, from < to */
  from: number;
  to: number;
  name: string;
  /** dye target inside the band */
  species: Species;
  /** 0..1: how turbulent the band is (strength of the random stirring and of the small-scale dye seeding) */
  turb: number;
}

/** A vortex that is kept alive by nudging the flow and the dye towards a target (Great Red Spot, white ovals, polar cyclones). */
export interface VortexSpec {
  name: string;
  /** planetographic latitude and east longitude (degrees, in the map frame) */
  latDeg: number;
  lonDeg: number;
  /** half-extent east-west and north-south in km (the profile is elliptical) */
  radiusEastKm: number;
  radiusNorthKm: number;
  /** vorticity amplitude in units of U/R (positive = counter-clockwise seen from outside) */
  amp: number;
  /** 0: ring profile (calm centre, strong collar; Great Red Spot), 1: shielded Gaussian (ovals, cyclones) */
  kind: 0 | 1;
  /** how fast the flow is pulled towards the target, per time unit R/U */
  nudge: number;
  /** dye inside the vortex, weight 0..1 and rate */
  species: Species;
  dye: number;
  dyeRate: number;
}

/** A periodic dye source along one latitude: festoons (plumes at 7N on Jupiter) and similar wave patterns. */
export interface WaveSpec {
  name: string;
  /** planetographic latitude and half-width in degrees */
  latDeg: number;
  widthDeg: number;
  /** number of plumes around the planet */
  m: number;
  phaseDeg: number;
  /** pointedness of the plume pattern (power of the cosine) */
  sharp: number;
  rate: number;
  species: Species;
}

/** The polar hexagon: the band structure and the nudged flow are displaced to follow a regular hexagon around the pole. */
export interface HexSpec {
  hemisphere: 1 | -1;
  /** mean planetographic latitude of the edge midpoints, degrees */
  latDeg: number;
  /** apothem (distance from the pole axis to the middle of a side), km */
  apothemKm: number;
  phaseDeg: number;
  /** nudge rate of the flow towards the hexagonal pattern */
  nudge: number;
}

export interface FlowSpec {
  /** wind anchors (planetographic latitude degrees, eastward speed m/s), north to south or any order; monotone cubic interpolation */
  winds: Array<[number, number]>;
  /** random stirring: amplitude (vorticity per time), spatial wavenumber (per radian) and drift speed of the stirring pattern */
  stirAmp: number;
  stirK: number;
  stirDrift: number;
  /** rate at which eddies decay back to the jets (1 / time units) */
  decay: number;
  /** dye relaxation rate towards the band target, per channel (1 / time units) */
  dyeRate: [number, number, number, number];
  /** small-scale dye seeding amplitude and wavenumber */
  seedAmp: number;
  seedK: number;
  /** deformation radius in radians of arc (the equivalent-barotropic length that screens large scales and stabilises the jets); about 0.03 to 0.06 */
  deformation: number;
  /** total simulated time in units of R / uScale */
  totalTime: number;
  /** initial eddy vorticity amplitude (spin-up shortcut) */
  initEddy: number;
}

export interface PaletteSpec {
  /** bright cloud deck, deep (dark) layer, haze colour (all sRGB-ish 0..1) */
  cloud: [number, number, number];
  deep: [number, number, number];
  haze: [number, number, number];
  /** absorption per unit chromophore (rgb) */
  absBrown: [number, number, number];
  absRed: [number, number, number];
  hazeAmount: number;
  /** overall brightness multiplier of the albedo */
  gain: number;
}

export interface AtmosphereSpec {
  /** visual scale height in km (the true value is quoted in the parameter set comments; Jupiter is exaggerated so the geometry stays well conditioned) */
  scaleHeightKm: number;
  /** vertical optical depth above the cloud deck at zenith, per colour channel: Rayleigh (H2), haze (grey), absorber (methane for the ice giants) */
  rayleigh: [number, number, number];
  haze: number;
  hazeAsym: number;
  hazeColor: [number, number, number];
  absorb: [number, number, number];
  /** Minnaert-like exponent of the deck (1 = Lambert) and terminator wrap */
  minnaert: number;
  wrap: number;
  /** mean deck albedo used by the multiple-scattering table */
  deckAlbedo: number;
}

/** One entry of the ring radial table: boundaries in km from the planet centre, optical depth and colour. See `rings-data.ts`. */
export interface RingSegment {
  name: string;
  r0: number;
  r1: number;
  tau0: number;
  tau1: number;
  /** optional piecewise-linear optical depth, [radius km, tau] pairs inside [r0, r1]; replaces the straight line from tau0 to tau1 */
  knots?: Array<[number, number]>;
  /** single-scattering albedo of the particles (brightness) and dustiness 0..1 (forward scattering) */
  albedo: [number, number, number];
  dust: number;
  /** relative depth of the radial ringlet structure */
  ringlets: number;
  /** soft-edge width in km */
  edge: number;
}
export interface RingGap { name: string; r: number; width: number; depth: number }
export interface RingWave { name: string; r: number; wavelengthKm: number; amp: number; extentKm: number }
export interface RingSpec {
  segments: RingSegment[];
  gaps: RingGap[];
  waves: RingWave[];
  innerKm: number;
  outerKm: number;
}

export interface GiantParams {
  name: string;
  seed: string;
  radiusKm: number;
  flattening: number;
  tiltDeg: number;
  /** rotation period in hours (sets the Coriolis parameter against the wind scale) */
  rotationHours: number;
  flow: FlowSpec;
  bands: BandSpec[];
  /** dye target outside every band (poles) */
  baseSpecies: Species;
  vortices: VortexSpec[];
  waves: WaveSpec[];
  hexagon?: HexSpec;
  palette: PaletteSpec;
  atmosphere: AtmosphereSpec;
  rings?: RingSpec;
}

/** Quality tiers. The same world at every tier: the simulated time is fixed, tiers change resolution and effects only. */
export interface GiantTier {
  name: string;
  /** flow solver resolution (texels per cube face edge) and dye / albedo resolution */
  simN: number;
  dyeN: number;
  /** Jacobi iterations per step (the Poisson solve is warm-started, so a few are enough) */
  jacobi: number;
  /** solver steps per frame at most (a governor lowers it when frames get long) */
  perFrame: number;
  /** how often (in steps) the displayed albedo is refreshed while sharpening */
  refreshEvery: number;
  atmoSamples: number;
  segs: number;
  detail: boolean;
  ringFine: boolean;
  maxDpr: number;
}

export const GIANT_TIERS: GiantTier[] = [
  { name: 'Low', simN: 64, dyeN: 256, jacobi: 4, perFrame: 3, refreshEvery: 20, atmoSamples: 6, segs: 48, detail: false, ringFine: false, maxDpr: 1.25 },
  { name: 'Medium', simN: 96, dyeN: 512, jacobi: 6, perFrame: 2, refreshEvery: 30, atmoSamples: 10, segs: 96, detail: true, ringFine: false, maxDpr: 1.5 },
  { name: 'High', simN: 144, dyeN: 1024, jacobi: 8, perFrame: 2, refreshEvery: 40, atmoSamples: 16, segs: 128, detail: true, ringFine: true, maxDpr: 2 },
];

const BELT_BROWN: Species = [0.22, 0.88, 0.2, 0.0];
const ZONE: Species = [0.86, 0.16, 0.0, 0.0];

/* ---------------------------------------------------------------------------------------------- Jupiter */

/**
 * Belt and zone structure, planetographic latitudes (degrees) from Rogers (1995), as I remember them: EZ about 7S to 7N, NEB 7 to 17N,
 * NTrZ 17 to 24N, NTB 24 to 31N, NTZ 31 to 36N, then narrower temperate belts and zones; SEB 7 to 20S (it is wider), STrZ 20 to 27S
 * (the Great Red Spot sits at 22S), STB 27 to 32S, STZ 32 to 37S (Oval BA at 33S), then narrower belts. The check script
 * (tools/fidelity/check-giants.mjs) asserts the belt and zone CENTRES of the baked map against `JUPITER_CHECK` below, within 3 degrees.
 */
const JUPITER_BANDS: BandSpec[] = [
  { name: 'EZ', from: -7, to: 7, species: [0.80, 0.30, 0.0, 0.0], turb: 0.45 },
  { name: 'NEB', from: 7, to: 17, species: [0.16, 0.92, 0.30, 0.0], turb: 1.0 },
  { name: 'NTrZ', from: 17, to: 24, species: ZONE, turb: 0.35 },
  { name: 'NTB', from: 24, to: 31, species: [0.28, 0.80, 0.12, 0.0], turb: 0.8 },
  { name: 'NTZ', from: 31, to: 36, species: ZONE, turb: 0.35 },
  { name: 'NNTB', from: 36, to: 41, species: [0.34, 0.68, 0.08, 0.05], turb: 0.7 },
  { name: 'NNTZ', from: 41, to: 47, species: [0.78, 0.2, 0.0, 0.05], turb: 0.35 },
  { name: 'N4B', from: 47, to: 52, species: [0.38, 0.6, 0.05, 0.15], turb: 0.6 },
  { name: 'N4Z', from: 52, to: 58, species: [0.66, 0.3, 0.0, 0.25], turb: 0.4 },
  { name: 'NPR', from: 58, to: 90, species: [0.42, 0.5, 0.0, 0.7], turb: 0.7 },
  { name: 'SEB', from: -20, to: -7, species: [0.18, 0.9, 0.38, 0.0], turb: 1.0 },
  { name: 'STrZ', from: -27, to: -20, species: [0.88, 0.14, 0.0, 0.0], turb: 0.35 },
  { name: 'STB', from: -32, to: -27, species: [0.26, 0.82, 0.1, 0.0], turb: 0.8 },
  { name: 'STZ', from: -37, to: -32, species: [0.9, 0.12, 0.0, 0.0], turb: 0.35 },
  { name: 'SSTB', from: -42, to: -37, species: [0.34, 0.66, 0.06, 0.05], turb: 0.7 },
  { name: 'SSTZ', from: -48, to: -42, species: [0.78, 0.2, 0.0, 0.05], turb: 0.35 },
  { name: 'S4B', from: -53, to: -48, species: [0.38, 0.6, 0.05, 0.15], turb: 0.6 },
  { name: 'S4Z', from: -58, to: -53, species: [0.66, 0.3, 0.0, 0.25], turb: 0.4 },
  { name: 'SPR', from: -90, to: -58, species: [0.42, 0.5, 0.0, 0.7], turb: 0.7 },
];

/**
 * Zonal wind anchors (planetographic latitude, eastward m/s). Authored so the jets sit on the belt and zone edges with the right sign of
 * shear (belts cyclonic, zones anticyclonic) and the peak speeds I remember (about +100 m/s on the equator and 7N, about +150 m/s at
 * 23.5N, tens of m/s elsewhere; Porco et al. 2003). It is NOT a fit to the Cassini profile.
 */
const JUPITER_WINDS: Array<[number, number]> = [
  [-90, 0], [-75, 8], [-65, -6], [-60, 6], [-56, 18], [-52, 2], [-49, 22], [-46, 8], [-43, 28], [-40, 8], [-38.5, 34], [-36, 12],
  [-33.5, 42], [-30, 6], [-28.5, -14], [-27, 30], [-25, 52], [-23.5, 30], [-21.5, -14], [-20, -24], [-17, -2], [-14, 22], [-10, 52],
  [-7, 98], [-3, 96], [0, 90], [3, 96], [7, 100], [10, 54], [13, 12], [16, -12], [17.5, -20], [20, 48], [22.5, 128], [23.5, 150],
  [25, 118], [28, 52], [31, 4], [33, 22], [35, 40], [37, 18], [39, -6], [41, 8], [44, 30], [47, 6], [50, 20], [53, -4], [56, 12],
  [60, -4], [70, -6], [90, 0],
];

export const JUPITER: GiantParams = {
  name: 'Jupiter',
  seed: 'jupiter-v1',
  radiusKm: 71492, // NASA fact sheet, equatorial
  flattening: 0.06487,
  tiltDeg: 3.13,
  rotationHours: 9.925,
  flow: {
    winds: JUPITER_WINDS,
    deformation: 0.06, stirAmp: 25, stirK: 22, stirDrift: 0.5, decay: 0.6,
    dyeRate: [0.35, 0.35, 0.3, 0.3],
    seedAmp: 1.6, seedK: 55,
    totalTime: 2.2, initEddy: 0.8,
  },
  bands: JUPITER_BANDS,
  baseSpecies: [0.42, 0.5, 0, 0.7],
  vortices: [
    // Great Red Spot: 22S, about 16,000 x 12,000 km (Sanchez-Lavega et al. 2008: lengths shrinking, about 16,000 km in 2008), anticyclone.
    { name: 'GRS', latDeg: -22.2, lonDeg: 40, radiusEastKm: 9200, radiusNorthKm: 6600, amp: 60, kind: 0, nudge: 9.6, species: [0.78, 0.46, 1.0, 0.0], dye: 0.9, dyeRate: 3.0 },
    // Oval BA ("Red Jr."), about 33S, roughly half the size of the GRS in each direction.
    { name: 'Oval BA', latDeg: -33.4, lonDeg: 112, radiusEastKm: 3600, radiusNorthKm: 2700, amp: 36, kind: 1, nudge: 7.5, species: [0.82, 0.36, 0.62, 0.0], dye: 0.7, dyeRate: 3.0 },
    // A few white ovals (the STZ/STB chain and one in the NTrZ); sizes about 4,000 to 7,000 km.
    { name: 'White oval 1', latDeg: -33.6, lonDeg: 214, radiusEastKm: 3200, radiusNorthKm: 2400, amp: 32, kind: 1, nudge: 6, species: [1.0, 0.04, 0.0, 0.0], dye: 0.8, dyeRate: 2.5 },
    { name: 'White oval 2', latDeg: -33.0, lonDeg: 290, radiusEastKm: 2800, radiusNorthKm: 2200, amp: 28, kind: 1, nudge: 6, species: [1.0, 0.05, 0.0, 0.0], dye: 0.8, dyeRate: 2.5 },
    { name: 'NTrZ oval', latDeg: 21.0, lonDeg: 150, radiusEastKm: 3000, radiusNorthKm: 2300, amp: -28, kind: 1, nudge: 6, species: [1.0, 0.06, 0.0, 0.0], dye: 0.75, dyeRate: 2.5 },
    // Juno polar cyclones (Adriani et al. 2018): one at the pole and a ring around it, about 4,000 to 5,000 km across. North: 1 + 8, south: 1 + 5.
    { name: 'N pole cyclone', latDeg: 89.6, lonDeg: 0, radiusEastKm: 2500, radiusNorthKm: 2500, amp: 40, kind: 1, nudge: 3.6, species: [0.5, 0.45, 0, 0.75], dye: 0.5, dyeRate: 1.0 },
    ...Array.from({ length: 8 }, (_, i): VortexSpec => ({ name: `N cyclone ${i + 1}`, latDeg: 83.0, lonDeg: i * 45 + 10, radiusEastKm: 2300, radiusNorthKm: 2300, amp: 36, kind: 1, nudge: 3.6, species: [0.55, 0.4, 0, 0.7], dye: 0.45, dyeRate: 1.0 })),
    { name: 'S pole cyclone', latDeg: -89.6, lonDeg: 0, radiusEastKm: 2500, radiusNorthKm: 2500, amp: -40, kind: 1, nudge: 3.6, species: [0.5, 0.45, 0, 0.75], dye: 0.5, dyeRate: 1.0 },
    ...Array.from({ length: 5 }, (_, i): VortexSpec => ({ name: `S cyclone ${i + 1}`, latDeg: -83.0, lonDeg: i * 72 + 20, radiusEastKm: 2600, radiusNorthKm: 2600, amp: -36, kind: 1, nudge: 3.6, species: [0.55, 0.4, 0, 0.7], dye: 0.45, dyeRate: 1.0 })),
  ],
  waves: [
    // Festoons: dark blue-grey plumes at the south edge of the NEB (about 7N), roughly a dozen around the planet.
    { name: 'festoons', latDeg: 7.2, widthDeg: 1.6, m: 11, phaseDeg: 20, sharp: 2.0, rate: 3.0, species: [0.1, 0.05, 0.0, 0.85] },
  ],
  palette: {
    cloud: [0.95, 0.90, 0.78], deep: [0.56, 0.31, 0.14], haze: [0.5, 0.5, 0.52],
    absBrown: [0.32, 0.8, 1.5], absRed: [0.06, 0.7, 1.5], hazeAmount: 0.55, gain: 1.0,
  },
  atmosphere: {
    scaleHeightKm: 50, // true scale height at the cloud tops is about 27 km; exaggerated about 1.8x (the haze layers are higher than the deck)
    rayleigh: [0.008, 0.02, 0.055], haze: 0.03, hazeAsym: 0.7, hazeColor: [0.7, 0.72, 0.76], absorb: [0, 0, 0],
    minnaert: 0.92, wrap: 0.12, deckAlbedo: 0.5,
  },
};

/** Published latitudes the check script asserts (planetographic degrees; centre of each belt = brightness minimum, zone = maximum). Tolerance 3 degrees. */
export const JUPITER_CHECK: Array<{ name: string; kind: 'belt' | 'zone'; lat: number; from: number; to: number }> = [
  { name: 'NEB', kind: 'belt', lat: 12, from: 7, to: 17 },
  { name: 'SEB', kind: 'belt', lat: -13.5, from: -20, to: -7 },
  { name: 'NTB', kind: 'belt', lat: 27.5, from: 24, to: 31 },
  { name: 'STB', kind: 'belt', lat: -29.5, from: -32, to: -27 },
  { name: 'NTrZ', kind: 'zone', lat: 20.5, from: 17, to: 24 },
  { name: 'STrZ', kind: 'zone', lat: -23.5, from: -27, to: -20 },
  { name: 'EZ', kind: 'zone', lat: 0, from: -7, to: 7 },
];

/* ---------------------------------------------------------------------------------------------- Saturn */

/**
 * Saturn is muted: weaker contrast, broader bands, a bright equatorial zone, a bluish polar region and the north polar hexagon.
 * Band latitudes are rougher than Jupiter's (Cassini ISS descriptions as I remember them) and are not asserted by the check script.
 */
const SATURN_BANDS: BandSpec[] = [
  { name: 'EZ', from: -8, to: 9, species: [0.84, 0.28, 0.0, 0.0], turb: 0.45 },
  { name: 'NEB', from: 9, to: 18, species: [0.48, 0.56, 0.05, 0.0], turb: 0.7 },
  { name: 'NTrZ', from: 18, to: 27, species: [0.78, 0.34, 0.0, 0.0], turb: 0.35 },
  { name: 'NTB', from: 27, to: 35, species: [0.55, 0.5, 0.03, 0.05], turb: 0.55 },
  { name: 'NTZ', from: 35, to: 45, species: [0.7, 0.38, 0.0, 0.1], turb: 0.35 },
  { name: 'NNTB', from: 45, to: 56, species: [0.55, 0.46, 0.0, 0.2], turb: 0.5 },
  { name: 'N3Z', from: 56, to: 69, species: [0.6, 0.38, 0.0, 0.3], turb: 0.4 },
  { name: 'hexagon jet', from: 69, to: 78.6, species: [0.46, 0.5, 0.0, 0.25], turb: 0.5 },
  // the polar region starts at the hexagon: its edge (78.6 degrees planetographic is 77.4 on the solver's sphere) is displaced into a hexagon by `hexagon` below
  { name: 'NPR', from: 78.6, to: 90, species: [0.36, 0.3, 0.0, 0.8], turb: 0.5 },
  { name: 'SEB', from: -19, to: -8, species: [0.5, 0.54, 0.05, 0.0], turb: 0.7 },
  { name: 'STrZ', from: -28, to: -19, species: [0.78, 0.34, 0.0, 0.0], turb: 0.35 },
  { name: 'STB', from: -37, to: -28, species: [0.56, 0.5, 0.03, 0.05], turb: 0.55 },
  { name: 'STZ', from: -47, to: -37, species: [0.7, 0.38, 0.0, 0.1], turb: 0.35 },
  { name: 'SSTB', from: -58, to: -47, species: [0.55, 0.46, 0.0, 0.2], turb: 0.5 },
  { name: 'S3Z', from: -68, to: -58, species: [0.6, 0.38, 0.0, 0.35], turb: 0.4 },
  { name: 'SPR', from: -90, to: -68, species: [0.45, 0.3, 0.0, 0.7], turb: 0.6 },
];

const SATURN_WINDS: Array<[number, number]> = [
  [-90, 0], [-80, 20], [-72, 70], [-65, 10], [-58, 55], [-50, 20], [-44, 60], [-37, 15], [-30, 50], [-24, 10], [-19, 60], [-12, 220],
  [-6, 400], [0, 430], [6, 400], [12, 210], [18, 60], [24, 15], [30, 55], [37, 20], [44, 60], [50, 15], [58, 60], [64, 12], [70, 40],
  [74, 80], [76.5, 125], [79, 40], [84, 10], [90, 0],
];

export const SATURN: GiantParams = {
  name: 'Saturn',
  seed: 'saturn-v1',
  radiusKm: 60268, // NASA fact sheet, equatorial (1 bar)
  flattening: 0.09796,
  tiltDeg: 26.73,
  rotationHours: 10.56,
  flow: {
    winds: SATURN_WINDS,
    deformation: 0.06, stirAmp: 22, stirK: 18, stirDrift: 0.4, decay: 0.6,
    dyeRate: [0.3, 0.3, 0.3, 0.3],
    seedAmp: 0.9, seedK: 46,
    totalTime: 1.8, initEddy: 0.8,
  },
  bands: SATURN_BANDS,
  baseSpecies: [0.4, 0.35, 0, 0.8],
  vortices: [
    // A pale spot or two (storms are not fixed on Saturn; these are a hint) and the polar vortices.
    { name: 'N pole vortex', latDeg: 89.5, lonDeg: 0, radiusEastKm: 2800, radiusNorthKm: 2800, amp: -14, kind: 1, nudge: 1.5, species: [0.36, 0.5, 0, 0.55], dye: 0.7, dyeRate: 1.2 },
    { name: 'S pole vortex', latDeg: -89.5, lonDeg: 0, radiusEastKm: 2800, radiusNorthKm: 2800, amp: 14, kind: 1, nudge: 1.5, species: [0.36, 0.5, 0, 0.55], dye: 0.7, dyeRate: 1.2 },
    { name: 'White spot', latDeg: 36, lonDeg: 120, radiusEastKm: 5200, radiusNorthKm: 3400, amp: -4, kind: 1, nudge: 1.0, species: [1.0, 0.1, 0, 0], dye: 0.55, dyeRate: 1.5 },
  ],
  waves: [],
  // The north polar hexagon: about 29,000 km vertex to vertex, apothem about 12,600 km, mean latitude about 78N (Godfrey 1988; Baines et al. 2009).
  hexagon: { hemisphere: 1, latDeg: 78, apothemKm: 12560, phaseDeg: 10, nudge: 2.5 },
  palette: {
    cloud: [0.95, 0.88, 0.70], deep: [0.58, 0.44, 0.26], haze: [0.46, 0.5, 0.52],
    absBrown: [0.35, 0.7, 1.35], absRed: [0.2, 0.8, 1.2], hazeAmount: 0.9, gain: 1.0,
  },
  atmosphere: {
    scaleHeightKm: 60, // about 59.5 km (NASA fact sheet)
    rayleigh: [0.012, 0.03, 0.075], haze: 0.05, hazeAsym: 0.7, hazeColor: [0.82, 0.78, 0.66], absorb: [0, 0, 0],
    minnaert: 0.94, wrap: 0.14, deckAlbedo: 0.5,
  },
  rings: undefined, // filled in by `rings-data.ts` (SATURN_RINGS) so this file stays small
};

/* ------------------------------------------------------------------------------------ Uranus, Neptune (sketches) */

/** Uranus: nearly featureless, strong methane absorption (red light removed twice), pale cyan. Untuned: proves the parameter path only. */
export const URANUS_SKETCH: GiantParams = {
  name: 'Uranus',
  seed: 'uranus-v1',
  radiusKm: 25559,
  flattening: 0.0229,
  tiltDeg: 97.77,
  rotationHours: 17.24,
  flow: {
    winds: [[-90, 0], [-60, 70], [-40, 40], [-20, -20], [0, -30], [20, -20], [40, 40], [60, 90], [90, 0]],
    deformation: 0.06, stirAmp: 10, stirK: 6, stirDrift: 0.3, decay: 0.6, dyeRate: [0.8, 0.8, 0.5, 0.6], seedAmp: 0.25, seedK: 30, totalTime: 1.5, initEddy: 0.8,
  },
  bands: [
    { name: 'equator', from: -25, to: 25, species: [0.8, 0.15, 0, 0.2], turb: 0.2 },
    { name: 'mid', from: 25, to: 60, species: [0.7, 0.2, 0, 0.3], turb: 0.2 },
    { name: 'mid S', from: -60, to: -25, species: [0.7, 0.2, 0, 0.3], turb: 0.2 },
    { name: 'polar cap', from: 60, to: 90, species: [0.95, 0.1, 0, 0.5], turb: 0.3 },
  ],
  baseSpecies: [0.6, 0.2, 0, 0.3],
  vortices: [],
  waves: [],
  palette: { cloud: [0.78, 0.9, 0.92], deep: [0.55, 0.72, 0.78], haze: [0.8, 0.92, 0.95], absBrown: [0.1, 0.2, 0.3], absRed: [0.1, 0.2, 0.3], hazeAmount: 0.5, gain: 1.0 },
  atmosphere: { scaleHeightKm: 27.7, rayleigh: [0.05, 0.12, 0.3], haze: 0.05, hazeAsym: 0.6, hazeColor: [0.8, 0.9, 0.95], absorb: [1.3, 0.2, 0.03], minnaert: 0.95, wrap: 0.1, deckAlbedo: 0.6 },
};

/** Neptune: a few dark spots and bright cirrus streaks on a deeper blue. Untuned sketch. */
export const NEPTUNE_SKETCH: GiantParams = {
  name: 'Neptune',
  seed: 'neptune-v1',
  radiusKm: 24764,
  flattening: 0.0171,
  tiltDeg: 28.32,
  rotationHours: 16.11,
  flow: {
    winds: [[-90, 0], [-70, 100], [-50, 200], [-30, 0], [0, -330], [20, -200], [40, 0], [60, 150], [90, 0]],
    deformation: 0.06, stirAmp: 20, stirK: 7, stirDrift: 0.4, decay: 0.5, dyeRate: [0.8, 0.8, 0.5, 0.6], seedAmp: 0.5, seedK: 40, totalTime: 1.8, initEddy: 1.5,
  },
  bands: [
    { name: 'equator', from: -20, to: 20, species: [0.6, 0.25, 0, 0.2], turb: 0.4 },
    { name: 'mid N', from: 20, to: 60, species: [0.7, 0.2, 0, 0.3], turb: 0.4 },
    { name: 'mid S', from: -60, to: -20, species: [0.7, 0.2, 0, 0.3], turb: 0.4 },
  ],
  baseSpecies: [0.6, 0.2, 0, 0.3],
  vortices: [{ name: 'Great Dark Spot (sketch)', latDeg: -22, lonDeg: 60, radiusEastKm: 5500, radiusNorthKm: 3500, amp: 10, kind: 1, nudge: 2.0, species: [0.0, 0.8, 0.0, 0.0], dye: 0.8, dyeRate: 2.0 }],
  waves: [],
  palette: { cloud: [0.72, 0.82, 0.96], deep: [0.18, 0.3, 0.62], haze: [0.7, 0.8, 0.95], absBrown: [0.5, 0.5, 0.2], absRed: [0.5, 0.5, 0.2], hazeAmount: 0.4, gain: 1.0 },
  atmosphere: { scaleHeightKm: 20, rayleigh: [0.05, 0.12, 0.3], haze: 0.04, hazeAsym: 0.6, hazeColor: [0.8, 0.88, 0.97], absorb: [1.0, 0.15, 0.02], minnaert: 0.95, wrap: 0.1, deckAlbedo: 0.5 },
};
