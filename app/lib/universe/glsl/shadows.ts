/**
 * Analytic shadows from other bodies (eclipses, ring shadows, moon shadows) without shadow maps. Up to four occluder
 * spheres are passed as `uniform vec4 uOcc[4]` (xyz = centre in the same space as the shaded point, w = radius; radius 0 = unused).
 */
export const SHADOWS_GLSL = /* glsl */ `
/** 0 (fully shadowed) .. 1 (fully lit) at point p for light arriving along direction toLight, from one sphere. */
float sphereShadow(vec3 p, vec3 toLight, vec4 sphere){
  if (sphere.w <= 0.) return 1.;
  vec3 oc = sphere.xyz - p;
  float t = dot(oc, toLight);
  if (t <= 0.) return 1.;                        // the sphere is behind the point, relative to the light
  float d = length(oc - toLight*t);              // closest approach of the light ray to the sphere's centre
  float pen = sphere.w*.08 + t*.004;             // penumbra widens with distance
  return smoothstep(sphere.w - pen, sphere.w + pen, d);
}

#define OCCLUDERS 4
float occludedLight(vec3 p, vec3 toLight, vec4 occ[OCCLUDERS]){
  float s = 1.;
  for (int i = 0; i < OCCLUDERS; i++) s *= sphereShadow(p, toLight, occ[i]);
  return s;
}
`;
