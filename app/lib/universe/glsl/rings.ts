/**
 * Generic ring density (needs nothing else). Saturn gets a hand-authored gap table in Phase 3; fictional planets use
 * the seeded version below. Groove patterns fade out where they would be smaller than a pixel (\`medK\`, \`fineK\` 0..1),
 * because phones render without MSAA and a pixel-sized pattern would shimmer.
 */
export const RINGS_GLSL = /* glsl */ `
float ringHash(float x){ return fract(sin(x*12.9898)*43758.5453); }
/** Random value per band with softened edges so they antialias. */
float ringBand(float x){ float i = floor(x), f = fract(x); return mix(ringHash(i), ringHash(i + 1.), smoothstep(.4, .6, f)); }

/**
 * r: distance in planet radii; inner/outer: ring edges; seed: per-planet variety; medK/fineK: how visible the groove scales are.
 * Returns opacity 0..1.
 */
float ringDensity(float r, float inner, float outer, float seed, float medK, float fineK){
  float u = (r - inner)/(outer - inner);
  if (u < 0. || u > 1.) return 0.;
  float zone = .5 + .5*sin(u*(9. + 8.*ringHash(seed)) + 1.6*sin(u*4.7 + seed) + seed);
  float med = mix(.5, ringBand(r*34. + seed*3.), medK);
  float fine = mix(.5, ringBand(r*140. + seed*11.), fineK);
  float d = (.4 + .6*zone)*(.3 + .9*med)*(.45 + .75*fine);
  // Two to four dark gaps at seeded positions.
  for (int i = 0; i < 4; i++){
    float g = .12 + .76*ringHash(seed + float(i)*7.31);
    float wd = .008 + .02*ringHash(seed + float(i)*3.17);
    d *= 1. - .95*smoothstep(wd, 0., abs(u - g))*step(float(i), 1. + 2.*ringHash(seed + 9.));
  }
  d *= smoothstep(0., .035, u)*smoothstep(1., .94, u);       // soft inner and outer edges
  return clamp(d, 0., 1.);
}
`;
