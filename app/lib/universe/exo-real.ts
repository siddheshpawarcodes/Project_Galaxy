import type { RealExoplanet } from './types';

/**
 * The eight approved real exoplanet systems: "real worlds, imagined surfaces".
 *
 * MEASURED values (orbit, size, mass, temperatures, host star, distance) are typed in by hand from the NASA Exoplanet
 * Archive composite table (`pscomppars`), queried on 2026-12-17. Where a value did not come from that query it is marked
 * with a `note`. Everything about how a world LOOKS is imagined (`imagined`) and must be labelled as an artist's concept
 * wherever it is shown. The archive's numbers change as papers are published; re-check them when this file is edited.
 */

/** Light years per parsec, for converting the archive's distances. */
const LY_PER_PC = 3.26156;

/** Distance from the Sun, in light years (archive values in parsecs, converted). */
export const DISTANCE_LY: Record<string, number> = {
  'trappist-1': +(12.42988881 * LY_PER_PC).toFixed(1),
  'proxima-cen': +(1.30119 * LY_PER_PC).toFixed(2),
  '51-peg': +(15.4614 * LY_PER_PC).toFixed(1),
  'hd-189733': +(19.7638 * LY_PER_PC).toFixed(1),
  '55-cnc': +(12.5855 * LY_PER_PC).toFixed(1),
  'kepler-16': +(75.0852 * LY_PER_PC).toFixed(0),
  'wasp-12': +(427.246 * LY_PER_PC).toFixed(0),
  'kepler-452': +(551.727 * LY_PER_PC).toFixed(0),
};

export const REAL_EXOPLANETS: RealExoplanet[] = [
  {
    id: 'trappist-1', name: 'TRAPPIST-1', host: 'TRAPPIST-1',
    star: { name: 'TRAPPIST-1', spectralType: 'M8.0 V', teffK: 2566, radiusSun: 0.1192, massSun: 0.0898 },
    planets: [
      { name: 'b', periodDays: 1.510826, semiMajorAxisAU: 0.01154, eccentricity: 0.00622, radiusEarth: 1.116, massEarth: 1.374, equilibriumTempK: 397.6, discoveredYear: 2016, method: 'Transit' },
      { name: 'c', periodDays: 2.421937, semiMajorAxisAU: 0.0158, eccentricity: 0.00654, radiusEarth: 1.097, massEarth: 1.308, equilibriumTempK: 339.7, discoveredYear: 2016, method: 'Transit' },
      { name: 'd', periodDays: 4.049219, semiMajorAxisAU: 0.02227, eccentricity: 0.00837, radiusEarth: 0.788, massEarth: 0.388, equilibriumTempK: 286.2, discoveredYear: 2016, method: 'Transit' },
      { name: 'e', periodDays: 6.101013, semiMajorAxisAU: 0.02925, eccentricity: 0.0051, radiusEarth: 0.92, massEarth: 0.692, equilibriumTempK: 249.7, discoveredYear: 2017, method: 'Transit' },
      { name: 'f', periodDays: 9.20754, semiMajorAxisAU: 0.03849, eccentricity: 0.01007, radiusEarth: 1.045, massEarth: 1.039, equilibriumTempK: 217.7, discoveredYear: 2017, method: 'Transit' },
      { name: 'g', periodDays: 12.352446, semiMajorAxisAU: 0.04683, eccentricity: 0.00208, radiusEarth: 1.129, massEarth: 1.321, equilibriumTempK: 197.3, discoveredYear: 2017, method: 'Transit' },
      { name: 'h', periodDays: 18.772866, semiMajorAxisAU: 0.06189, eccentricity: 0.00567, radiusEarth: 0.755, massEarth: 0.326, equilibriumTempK: 171.7, discoveredYear: 2017, method: 'Transit' },
    ],
    why: 'Seven Earth-sized worlds packed closer to a tiny red star than Mercury is to the Sun; each planet\'s neighbours loom huge in its sky.',
    imagined: { family: 'rocky', notes: 'A family of seven rocky worlds, from scorched (b, c) through temperate (e, f, g) to icy (h); neighbours drawn at their true apparent size.' },
  },
  {
    id: 'proxima-cen', name: 'Proxima Centauri b', host: 'Proxima Cen',
    star: { name: 'Proxima Centauri', spectralType: 'M5.5 V', teffK: 2900, radiusSun: 0.141, massSun: 0.1221 },
    planets: [
      { name: 'b', periodDays: 11.18465, semiMajorAxisAU: 0.04848, eccentricity: 0, radiusEarth: 1.02, massEarth: 1.055, massIsMinimum: true, equilibriumTempK: 218, discoveredYear: 2016, method: 'Radial Velocity' },
    ],
    why: 'The nearest known exoplanet, around a flaring red dwarf; plausibly locked with one face always toward its star.',
    imagined: { family: 'terran', notes: 'Tidally locked "eyeball" world: a warm lit hemisphere, an ice-capped night side and a ring of twilight between; flare-lit sky.' },
  },
  {
    id: '51-peg', name: '51 Pegasi b', host: '51 Peg',
    star: { name: '51 Pegasi', spectralType: 'G5V', teffK: 5761, radiusSun: 1.19, massSun: 1.07 },
    planets: [
      { name: 'b', periodDays: 4.2307966, semiMajorAxisAU: 0.052, eccentricity: 0.0063, radiusEarth: 14.1, massEarth: 193.9, massIsMinimum: true, equilibriumTempK: 1328.93, discoveredYear: 1995, method: 'Radial Velocity' },
    ],
    why: 'The first planet found around a Sun-like star: a hot Jupiter on a four-day orbit that overturned ideas about how systems form.',
    imagined: { family: 'gas', notes: 'Glowing, banded hot Jupiter with a bright day side and a huge star filling the sky.' },
  },
  {
    id: 'hd-189733', name: 'HD 189733 b', host: 'HD 189733',
    star: { name: 'HD 189733 A', spectralType: 'K2 V', teffK: 5052, radiusSun: 0.75, massSun: 0.79 },
    planets: [
      { name: 'b', periodDays: 2.21857567, semiMajorAxisAU: 0.03126, eccentricity: 0, radiusEarth: 12.666, massEarth: 359.1, equilibriumTempK: 1209, discoveredYear: 2005, method: 'Radial Velocity' },
    ],
    why: 'A hot Jupiter whose measured colour is a deep cobalt blue (from its atmosphere, not from water).',
    imagined: { family: 'gas', notes: 'Deep blue banded giant with hazy, fast-moving cloud streaks; a warm, glass-grey terminator.' },
  },
  {
    id: '55-cnc', name: '55 Cancri e', host: '55 Cnc',
    star: { name: '55 Cancri A', spectralType: 'G8 V', teffK: 5172, radiusSun: 0.943, massSun: 0.905 },
    planets: [
      { name: 'e', periodDays: 0.7365474, semiMajorAxisAU: 0.01544, eccentricity: 0.05, radiusEarth: 1.875, massEarth: 7.99, equilibriumTempK: 1958, discoveredYear: 2004, method: 'Radial Velocity' },
    ],
    why: 'A scorching super-Earth that circles its star in under 18 hours; a molten surface is a leading candidate.',
    imagined: { family: 'volcanic', notes: 'A shattered, glowing crust of lava rivers and dark cooled plates under a huge, close star.' },
  },
  {
    id: 'kepler-16', name: 'Kepler-16b', host: 'Kepler-16',
    star: { name: 'Kepler-16 A', spectralType: null, teffK: 4450, radiusSun: 0.6489, massSun: 0.6897 },
    companionStars: [
      // Not in the primary archive row; values from the discovery paper (Doyle et al. 2011). Verify before shipping.
      { name: 'Kepler-16 B', spectralType: null, teffK: 3311, radiusSun: 0.226, massSun: 0.203, note: 'Doyle et al. 2011; not from the archive query.' },
    ],
    planets: [
      { name: 'b', periodDays: 228.776, semiMajorAxisAU: 0.7048, eccentricity: 0.0069, radiusEarth: 8.4493, massEarth: 105.833, equilibriumTempK: 205.9, discoveredYear: 2011, method: 'Transit' },
    ],
    why: 'The first confirmed circumbinary planet: it orbits two stars, so the sky has two suns.',
    imagined: { family: 'gas', notes: 'A cold, pale Saturn-sized giant lit by two suns of different colour casting double shadows.' },
  },
  {
    id: 'wasp-12', name: 'WASP-12b', host: 'WASP-12',
    star: { name: 'WASP-12 A', spectralType: null, teffK: 6265, radiusSun: 1.69, massSun: 1.325 },
    planets: [
      { name: 'b', periodDays: 1.091418901, semiMajorAxisAU: 0.0234, eccentricity: 0.0447, radiusEarth: 22.026, massEarth: 467.2, equilibriumTempK: 2601, discoveredYear: 2008, method: 'Transit' },
    ],
    why: 'A tidally stretched, very dark giant spiralling towards its star; its shape is distorted into an egg.',
    imagined: { family: 'gas', notes: 'Nearly black, egg-shaped giant with a faint red glow and a stream of gas pulled toward the star.' },
  },
  {
    id: 'kepler-452', name: 'Kepler-452b', host: 'Kepler-452',
    star: { name: 'Kepler-452', spectralType: 'G2', teffK: 5757, radiusSun: 1.11, massSun: 1.037 },
    planets: [
      { name: 'b', periodDays: 384.843, semiMajorAxisAU: 1.046, eccentricity: 0, radiusEarth: 1.63, massEarth: 3.29, equilibriumTempK: 265, discoveredYear: 2015, method: 'Transit' },
    ],
    why: 'An older cousin of Earth: a year of about 385 days around a Sun-like star.',
    imagined: { family: 'terran', notes: 'A larger, older Earth-like world: broad ocean basins, worn continents and a thicker cloud deck.' },
  },
];
