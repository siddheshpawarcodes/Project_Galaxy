/**
 * Lighting helpers shared by every family. They are deliberately cheap: the expensive part of a body (its surface) is
 * baked once; this runs per pixel every frame.
 */
export const LIGHTING_GLSL = /* glsl */ `
/** Diffuse with a soft terminator: \`soft\` widens the day-night transition (thick atmospheres are softer). */
float terminator(float ndl, float soft){ return smoothstep(-soft, soft*3., ndl); }
float wrapDiffuse(float ndl, float wrap){ return clamp((ndl + wrap)/(1. + wrap), 0., 1.); }

/** The same soft "1 - exp(-x)" tone map the Journey's planets end with, so colours match across modes. */
vec3 tonemap(vec3 c){ return 1. - exp(-c); }

/** Interleaved gradient noise (Jimenez): cheap per-pixel dither that removes banding in dark gradients on 8-bit screens. */
float ign(vec2 fragCoord){ return fract(52.9829189*fract(dot(fragCoord, vec2(.06711056, .00583715)))); }
vec3 dither(vec3 c, vec2 fragCoord){ return c + (ign(fragCoord) - .5)/255.; }

/**
 * Bump mapping from a height value using screen-space derivatives (no tangents needed).
 * viewPos: position in view space; N: view-space normal; h: height at this pixel; strength: relief scale.
 */
vec3 bumpNormal(vec3 viewPos, vec3 N, float h, float strength){
  vec3 dpdx = dFdx(viewPos), dpdy = dFdy(viewPos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det)*(dhx*r1 + dhy*r2);
  return normalize(abs(det)*N - strength*grad);
}
`;
