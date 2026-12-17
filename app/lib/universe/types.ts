/**
 * Shared types for the planetary universe ("Explore" mode). Phase 0: data and tools only; nothing in the Journey imports
 * this folder yet.
 */

export type BodyKind = 'star' | 'planet' | 'dwarf' | 'moon' | 'comet';

/** The shader families from docs/universe-plan.md. Every body is drawn by exactly one of them. */
export type FamilyId = 'star' | 'rocky' | 'cloud' | 'terran' | 'desert' | 'gas' | 'ice-giant' | 'cryo' | 'volcanic' | 'irregular' | 'comet';

export interface OrbitDesc {
  /** Semi-major axis in `unit`s: AU for bodies orbiting the Sun, km for moons. */
  a: number;
  unit: 'AU' | 'km';
  e: number;
  /**
   * Degrees. Heliocentric bodies: against the ecliptic. Moons: against the parent's equator, except Earth's Moon
   * (against the ecliptic). A value above 90 means the orbit runs backwards (retrograde).
   */
  inclinationDeg: number;
  periodDays: number;
}

export interface BodyDesc {
  id: string;
  name: string;
  kind: BodyKind;
  /** `null` only for the Sun. */
  parent: string | null;
  family: FamilyId;
  /** Mean radius. For a triaxial body see `semiAxesKm`. */
  radiusKm: number;
  /** Triaxial bodies only (Haumea): the three semi-axes, longest first. */
  semiAxesKm?: [number, number, number];
  orbit?: OrbitDesc;
  /** Sidereal rotation period in hours (always positive; spin direction follows `obliquityDeg`, above 90 is retrograde). */
  rotationHours: number;
  /** Axial tilt in degrees (IAU convention). */
  obliquityDeg: number;
  /** Tidally locked to its parent: the same face always points at it. */
  locked?: boolean;
  /** `core` bodies are in the approved scope; `optional` ones are extras we may add. */
  tier: 'core' | 'optional';
  /** One line of the Visual Identity Sheet: what makes this body unmistakable. */
  signature: string;
}

/** A real exoplanet. Measured values come from the NASA Exoplanet Archive; `imagined` is our artistic interpretation. */
export interface RealExoplanet {
  id: string;
  name: string;
  host: string;
  /** Planet names in the system that this entry represents (TRAPPIST-1 stands for seven planets). */
  planets: ExoPlanetMeasured[];
  star: ExoStarMeasured;
  /** Extra stars (binary hosts) that are not in the archive's primary row. */
  companionStars?: ExoStarMeasured[];
  /** Why it is in the set. */
  why: string;
  imagined: { family: FamilyId; notes: string };
}

export interface ExoPlanetMeasured {
  name: string;
  periodDays: number;
  semiMajorAxisAU: number;
  eccentricity: number;
  /** Earth radii. */
  radiusEarth: number;
  /** Earth masses (may be a minimum mass, `massIsMinimum`). */
  massEarth: number;
  massIsMinimum?: boolean;
  equilibriumTempK: number;
  discoveredYear: number;
  method: string;
}

export interface ExoStarMeasured {
  name: string;
  spectralType: string | null;
  teffK: number;
  radiusSun: number;
  massSun: number;
  /** Source of these values when it is not the archive's primary row. */
  note?: string;
}
