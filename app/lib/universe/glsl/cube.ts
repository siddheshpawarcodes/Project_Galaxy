/**
 * Cube-map face maths for the GPU bake. WebGL's cube faces are +X, -X, +Y, -Y, +Z, -Z (indices 0..5) with the standard
 * (sc, tc) conventions; this converts a face index and a position on that face into the direction it represents, so the
 * bake shader and a later `textureCube(map, direction)` agree exactly (no seams, no flipped faces, no polar pinching).
 */
export const CUBE_GLSL = /* glsl */ `
/** face: 0..5; uv: 0..1 across the face, origin at the bottom-left of the face's framebuffer. */
vec3 cubeDir(float face, vec2 uv){
  float sc = uv.x*2. - 1., tc = uv.y*2. - 1.;
  vec3 d;
  if (face < .5)      d = vec3( 1., -tc, -sc);
  else if (face < 1.5) d = vec3(-1., -tc,  sc);
  else if (face < 2.5) d = vec3( sc,  1.,  tc);
  else if (face < 3.5) d = vec3( sc, -1., -tc);
  else if (face < 4.5) d = vec3( sc, -tc,  1.);
  else                 d = vec3(-sc, -tc, -1.);
  return normalize(d);
}

vec2 sphereLatLon(vec3 n){ return vec2(asin(clamp(n.y, -1., 1.)), atan(n.z, n.x)); }
`;
