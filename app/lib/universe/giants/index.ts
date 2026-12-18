/** Gas and ice giants (stage 2.2, dev only). See `giant.ts` for the entry point and docs/stage-2-2-giants.md for the method. */
import { SATURN, type GiantParams } from './params';
import { SATURN_RINGS } from './rings-data';

export { createGiant, Giant, type GiantOptions } from './giant';
export { GasFluid } from './fluid';
export { GIANT_TIERS, JUPITER, JUPITER_CHECK, SATURN, URANUS_SKETCH, NEPTUNE_SKETCH, type GiantParams, type GiantTier } from './params';
export { SATURN_RINGS, buildRingTable } from './rings-data';

/** Saturn with its rings attached (kept out of `params.ts` so that file does not import three). */
export const SATURN_FULL: GiantParams = { ...SATURN, rings: SATURN_RINGS };
