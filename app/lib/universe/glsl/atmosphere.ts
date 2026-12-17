/**
 * Analytic atmosphere helpers (no ray marching): a limb glow that brightens toward the lit edge, and a sunset tint that
 * reddens light near the terminator. Cheap enough for a phone; a baked scattering table can replace it later if needed.
 */
export const ATMOSPHERE_GLSL = /* glsl */ `
/** Glow strength at the limb. ndv = dot(normal, toViewer); the glow grows as the surface turns edge-on. */
float limbGlow(float ndv, float power){ return pow(clamp(1. - ndv, 0., 1.), power); }

/**
 * Atmosphere contribution for a pixel on (or just above) the sphere.
 *  color    scattering colour (blue for Earth, orange for Titan)
 *  density  0..2, how thick the air looks
 *  ndl      dot(normal, toSun)
 */
vec3 atmosphereColor(float ndv, float ndl, vec3 color, float density){
  float limb = limbGlow(ndv, 3.2)*density;
  float lit = smoothstep(-.25, .55, ndl);
  // Near the terminator the light has crossed more air: shift it toward red.
  float dusk = smoothstep(.35, -.05, ndl)*smoothstep(-.4, .05, ndl);
  vec3 tint = mix(color, color.bgr*vec3(1.35, .75, .5), dusk);
  return tint*limb*lit;
}
`;
