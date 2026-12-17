/**
 * PLACEHOLDER looks for the Phase 1 shell. These are a handful of colours and two noise settings per planet, enough to tell
 * the worlds apart while navigating. They are not the planets' real surfaces: Phase 2 and 3 replace this table with the
 * procedural shader families (docs/universe-plan.md). Nothing here is a texture; it is all uniforms.
 */
export interface BodyLook {
  colA: number;
  colB: number;
  atmo: number;
  /** 0 = banded gas, 1 = blotchy terrain */
  terrain: 0 | 1;
  bandFreq: number;
  bandStrength: number;
  noiseFreq: number;
  noiseWarp: number;
  seed: number;
  atmoStrength: number;
  landThreshold: number;
  capStrength: number;
  capLat: number;
  cloud: number;
  rings?: { inner: number; outer: number; color: number };
}

const gas = (colA: number, colB: number, atmo: number, bandFreq: number, bandStrength: number, noiseWarp: number, atmoStrength: number, seed: number): BodyLook => ({
  colA, colB, atmo, terrain: 0, bandFreq, bandStrength, noiseFreq: 2, noiseWarp, seed, atmoStrength, landThreshold: 0.5, capStrength: 0, capLat: 1, cloud: 0,
});

export const LOOKS: Record<string, BodyLook> = {
  mercury: { colA: 0x6a655f, colB: 0xa7a095, atmo: 0, terrain: 1, bandFreq: 0, bandStrength: 0, noiseFreq: 5.5, noiseWarp: 0, seed: 1.3, atmoStrength: 0, landThreshold: 0.5, capStrength: 0, capLat: 1, cloud: 0 },
  venus: gas(0xd6bb82, 0xf1dba8, 0xf6dfa8, 3, 0.32, 0.4, 0.9, 2.1),
  earth: { colA: 0x174b8f, colB: 0x517f3c, atmo: 0x6fa8ff, terrain: 1, bandFreq: 0, bandStrength: 0, noiseFreq: 2.3, noiseWarp: 0, seed: 3.7, atmoStrength: 1, landThreshold: 0.52, capStrength: 0.95, capLat: 0.84, cloud: 0.55 },
  mars: { colA: 0x8c3d22, colB: 0xc66a3a, atmo: 0xe0a07a, terrain: 1, bandFreq: 0, bandStrength: 0, noiseFreq: 3.2, noiseWarp: 0, seed: 4.9, atmoStrength: 0.28, landThreshold: 0.5, capStrength: 0.85, capLat: 0.9, cloud: 0.05 },
  jupiter: gas(0xcaa079, 0x8d5c3a, 0xe8c9a0, 11, 0.85, 0.55, 0.25, 5.2),
  saturn: { ...gas(0xe3cf9b, 0xb59a62, 0xf0dcae, 8, 0.75, 0.3, 0.25, 6.6), rings: { inner: 1.25, outer: 2.35, color: 0xcdb98e } },
  uranus: gas(0x9fdde8, 0x7dc2d4, 0xa9ecf5, 5, 0.2, 0.12, 0.9, 7.4),
  neptune: gas(0x4467e0, 0x2a4cb8, 0x6a8dff, 7, 0.35, 0.2, 0.9, 8.8),
};
