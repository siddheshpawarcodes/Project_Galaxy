/**
 * Shared noise for every body. Written once here so the 20+ bodies do not each carry a private copy (the Journey's
 * planets still do; they are untouched).
 *
 * Octave counts are FLOAT uniforms: `fbm(p, 5.5)` runs five full octaves and a half-weight sixth. That makes level of
 * detail continuous (no popping when a body gets closer) and changes cost without swapping the material
 * (AGENTS.md rule 4). The loop has a constant bound plus an early `break`, so it also compiles on WebGL1-style compilers.
 */
export const NOISE_GLSL = /* glsl */ `
#define MAX_OCT 10

float hash13(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
vec3 hash33(vec3 p){
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p)*43758.5453123);
}

float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

/** Fractal noise, roughly 0..1. \`oct\` may be fractional. */
float fbm(vec3 p, float oct){
  float a = .5, s = 0., n = 0.;
  for (int i = 0; i < MAX_OCT; i++){
    float w = clamp(oct - float(i), 0., 1.);
    if (w <= 0.) break;
    s += a*w*vnoise(p); n += a*w;
    p = p*2.03 + vec3(1.7, 9.2, 3.1); a *= .5;
  }
  return s / max(n, 1e-4);
}

/** Ridged fractal: sharp crests, good for mountains and cracks. Roughly 0..1. */
float ridged(vec3 p, float oct){
  float a = .5, s = 0., n = 0.;
  for (int i = 0; i < MAX_OCT; i++){
    float w = clamp(oct - float(i), 0., 1.);
    if (w <= 0.) break;
    float r = 1. - abs(vnoise(p)*2. - 1.);
    s += a*w*r*r; n += a*w;
    p = p*2.1 + vec3(5.3, 1.1, 7.7); a *= .5;
  }
  return s / max(n, 1e-4);
}

/** Domain warp: bends space with a second noise, for swirling clouds and organic coastlines. */
vec3 warp(vec3 p, float amount, float oct){
  return p + amount*vec3(fbm(p + vec3(3.1, 0., 0.), oct) - .5, fbm(p + vec3(0., 7.3, 0.), oct) - .5, fbm(p + vec3(0., 0., 11.9), oct) - .5);
}

/** Cellular noise: x = distance to the nearest feature point, y = to the second nearest. Cracks are y - x near 0. 27 cells: use sparingly. */
vec2 voronoi(vec3 p){
  vec3 b = floor(p), f = fract(p);
  float d1 = 8., d2 = 8.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++){
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(b + g);
    float d = length(g + o - f);
    if (d < d1){ d2 = d1; d1 = d; } else if (d < d2){ d2 = d; }
  }
  return vec2(d1, d2);
}
`;
