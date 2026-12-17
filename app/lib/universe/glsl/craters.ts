/**
 * Impact craters on a unit sphere (needs NOISE_GLSL). Adapted from the Journey's Mars shader so the new rocky bodies
 * start from a look that is already tuned. Returns a height offset: negative in the bowl, positive on the rim.
 *
 *  p       point on the unit sphere
 *  scale   cells per unit (bigger = smaller, more numerous craters)
 *  density share of cells that hold a crater, 0..1
 *  fw      footprint of one pixel on the sphere; craters smaller than this fade out instead of shimmering
 */
export const CRATERS_GLSL = /* glsl */ `
float craters(vec3 p, float scale, float density, float fw){
  vec3 q = p*scale; vec3 b = floor(q - .5); float h = 0.;
  float lod = smoothstep(fw*2.5, fw*9., 1./scale);
  if (lod <= 0.) return 0.;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) for (int z = 0; z < 2; z++){
    vec3 c = b + vec3(float(x), float(y), float(z));
    if (hash13(c) > density) continue;
    vec3 jit = vec3(hash13(c + 1.7), hash13(c + 5.3), hash13(c + 9.1));
    vec3 ctr = c + .5 + (jit - .5)*.4;
    float r = .2 + .22*hash13(c + 3.3);
    float d = length(q - ctr)/r;
    d *= 1. + .38*(vnoise(q*2.7 + c) - .5);            // irregular outline, not a perfect circle
    float bowl = -(1. - smoothstep(0., 1., d))*.42;
    float rim = exp(-pow((d - 1.05)*4., 2.))*.3;
    h += bowl + rim;
  }
  return h*lod;
}
`;
