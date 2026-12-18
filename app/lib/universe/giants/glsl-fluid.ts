/**
 * GLSL for the gas-giant flow solver and the dye (stage 2.2, dev only).
 *
 * Why a cube sphere: an equirectangular grid has no uniform resolution (a texel at 85 degrees is 11 times narrower than at the equator, so
 * every eddy there is squeezed and the Poisson solve turns stiff). The cube sphere has six regular faces and the pole is the centre of the
 * +Y face. Everything is addressed by 3D direction instead of by face and index, so there is no edge bookkeeping:
 *   - state lives in cube render targets; the hardware (seamless cube filtering, WebGL2) does the exchange across face edges;
 *   - the texel layout is EQUIANGULAR (uniform in angle along each face axis) instead of the hardware's gnomonic layout, which is done by
 *     remapping the direction before every lookup (`eaLookup`) and after every texel position (`eaDir`); texel areas then vary by only
 *     about 1.3x over the sphere instead of 5x;
 *   - velocity is a 3D tangent vector, so nothing has to be rotated when a flow crosses a face edge.
 * The equations (barotropic vorticity on the rotating unit sphere, jets analytic, eddies and vortices solved) are described in
 * docs/stage-2-2-giants.md.
 */
import { NOISE_GLSL } from '../glsl';

export const FULLSCREEN_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** Equiangular cube addressing. Face numbering and axes follow `app/lib/universe/glsl/cube.ts` (the hardware cube-map convention). */
export const EA_GLSL = /* glsl */ `
#define PI 3.14159265359
#define HALFPI 1.57079632679
/** Direction (unit) of the centre of texel position uv (0..1) on a face. */
vec3 eaDir(float face, vec2 uv){
  vec2 s = tan((uv*2. - 1.)*.78539816339);
  float sc = s.x, tc = s.y;
  vec3 d;
  if (face < .5)      d = vec3( 1., -tc, -sc);
  else if (face < 1.5) d = vec3(-1., -tc,  sc);
  else if (face < 2.5) d = vec3( sc,  1.,  tc);
  else if (face < 3.5) d = vec3( sc, -1., -tc);
  else if (face < 4.5) d = vec3( sc, -tc,  1.);
  else                 d = vec3(-sc, -tc, -1.);
  return normalize(d);
}
/** The vector to hand to textureCube so that it returns the value stored at the texel that represents direction d. Its major component is +-1. */
vec3 eaLookup(vec3 d){
  const float K = 1.27323954474;
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z){
    if (d.x > 0.){ float sc = K*atan(-d.z/a.x), tc = K*atan(-d.y/a.x); return vec3(1., -tc, -sc); }
    float sc = K*atan(d.z/a.x), tc = K*atan(-d.y/a.x); return vec3(-1., -tc, sc);
  }
  if (a.y >= a.z){
    if (d.y > 0.){ float sc = K*atan(d.x/a.y), tc = K*atan(d.z/a.y); return vec3(sc, 1., tc); }
    float sc = K*atan(d.x/a.y), tc = K*atan(-d.z/a.y); return vec3(sc, -1., -tc);
  }
  if (d.z > 0.){ float sc = K*atan(d.x/a.z), tc = K*atan(-d.y/a.z); return vec3(sc, -tc, 1.); }
  float sc = K*atan(-d.x/a.z), tc = K*atan(-d.y/a.z); return vec3(-sc, -tc, -1.);
}
/** Orthonormal tangent frame at p (t1 x t2 = p), regular everywhere (the pole is not special). */
void tFrame(vec3 p, out vec3 t1, out vec3 t2){
  vec3 a = abs(p.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.);
  t1 = normalize(cross(a, p)); t2 = cross(p, t1);
}
vec3 eastOf(vec3 p){ vec3 e = vec3(p.z, 0., -p.x); float l = length(e); return l > 1e-4 ? e/l : vec3(0.); }
float lonOf(vec3 p){ return atan(-p.z, p.x); }
`;

/** Sample a cube map holding a field laid out equiangularly with a 5-tap Catmull-Rom (a sharp interpolation: bilinear alone blurs the dye away in a few hundred steps). */
export const CUBIC_GLSL = /* glsl */ `
vec3 mkHw(int ax, float sg, vec2 uv){ return ax == 0 ? vec3(sg, uv.x, uv.y) : (ax == 1 ? vec3(uv.x, sg, uv.y) : vec3(uv.x, uv.y, sg)); }
/** hw: a vector from eaLookup (major component +-1); N: texels per face edge. */
vec4 cubic5(samplerCube t, vec3 hw, float N){
  vec3 a = abs(hw);
  int ax = 0; vec2 uv = hw.yz; float sg = sign(hw.x);
  if (a.y > a.x && a.y >= a.z){ ax = 1; uv = hw.xz; sg = sign(hw.y); }
  else if (a.z > a.x && a.z > a.y){ ax = 2; uv = hw.xy; sg = sign(hw.z); }
  uv /= max(max(a.x, a.y), a.z);
  vec2 st = (uv*.5 + .5)*N;
  vec2 ic = floor(st - .5) + .5, f = st - ic;
  vec2 w0 = f*(-.5 + f*(1. - .5*f)), w1 = 1. + f*f*(-2.5 + 1.5*f), w2 = f*(.5 + f*(2. - 1.5*f)), w3 = f*f*(-.5 + .5*f);
  vec2 w12 = w1 + w2, o12 = w2/w12;
  vec2 p0 = (ic - 1.)/N*2. - 1., p3 = (ic + 2.)/N*2. - 1., p12 = (ic + o12)/N*2. - 1.;
  vec4 r = textureCube(t, mkHw(ax, sg, p12))*(w12.x*w12.y);
  r += textureCube(t, mkHw(ax, sg, vec2(p0.x, p12.y)))*(w0.x*w12.y);
  r += textureCube(t, mkHw(ax, sg, vec2(p3.x, p12.y)))*(w3.x*w12.y);
  r += textureCube(t, mkHw(ax, sg, vec2(p12.x, p0.y)))*(w12.x*w0.y);
  r += textureCube(t, mkHw(ax, sg, vec2(p12.x, p3.y)))*(w12.x*w3.y);
  float wsum = w12.x*w12.y + w0.x*w12.y + w3.x*w12.y + w12.x*w0.y + w12.x*w3.y;
  return r/wsum;
}
`;

const HEAD = /* glsl */ `precision highp float; precision highp samplerCube; precision highp sampler2D;
varying vec2 vUv; uniform float uFace;
${NOISE_GLSL}
${EA_GLSL}
`;

/** The two latitude tables (jets and dye targets), sampled with a manual linear blend (float textures need no filtering extension this way). */
const TABLES = /* glsl */ `
uniform sampler2D tJet; uniform sampler2D tBand;
#define JN 1024.
vec4 tabAt(sampler2D t, float lat){
  float f = (lat/PI + .5)*JN - .5, i0 = floor(f), w = f - i0;
  float a = clamp(i0, 0., JN - 1.), b = clamp(i0 + 1., 0., JN - 1.);
  return mix(texture2D(t, vec2((a + .5)/JN, .5)), texture2D(t, vec2((b + .5)/JN, .5)), w);
}
vec4 jetAt(float lat){ return tabAt(tJet, lat); }
vec4 bandAt(float lat){ return tabAt(tBand, lat); }
uniform vec4 uHex; // x hemisphere (0 = none, +-1), y mean colatitude of the hexagon (rad), z apothem as sin(colatitude), w phase (rad)
/** Latitude displacement (radians) that bends the zonal pattern into a regular hexagon around the pole (0 elsewhere). */
float hexDelta(vec3 p){
  if (uHex.x == 0.) return 0.;
  float lat = asin(clamp(p.y, -1., 1.))*uHex.x;
  float win = smoothstep(.96, 1.22, lat);   // 55 to 70 degrees
  if (win <= 0.) return 0.;
  float a = mod(lonOf(p) - uHex.w + 3.14159265, 1.0471975512) - .5235987756;
  float colat = asin(clamp(uHex.z/cos(a), 0., .9999));
  return uHex.x*(colat - uHex.y)*win;
}
float hexWin(vec3 p){ return uHex.x == 0. ? 0. : smoothstep(.96, 1.22, asin(clamp(p.y, -1., 1.))*uHex.x); }
`;

/** Vortices kept alive by nudging. Arrays: A = centre xyz + amplitude, B = radii east/north (rad), nudge rate, kind; C = dye target; D = dye weight, dye rate, true radius / flow radius (1 unless the flow radius was widened to stay resolved). */
const VORTICES = /* glsl */ `
#define NV __NV__
uniform vec4 uVA[NV]; uniform vec4 uVB[NV]; uniform vec4 uVC[NV]; uniform vec4 uVD[NV];
/** shape: vorticity profile (peak 1), mask: where the flow is nudged, core: where the dye is. */
void vortexAt(int i, vec3 p, out float shape, out float mask, out float core){
  shape = 0.; mask = 0.; core = 0.;
  vec4 A = uVA[i], B = uVB[i];
  if (B.x <= 0.) return;
  vec3 c = A.xyz;
  if (dot(p, c) < 0.) return;
  vec3 e = vec3(c.z, 0., -c.x); float el = length(e); e = el > 1e-3 ? e/el : vec3(1., 0., 0.);
  vec3 n = cross(c, e);
  float x = dot(p, e)/B.x, y = dot(p, n)/B.y;
  float r2 = x*x + y*y;
  if (r2 > 14.) return;
  shape = B.w < .5 ? r2*(2. - r2)*exp(-r2)/.461 : (1. - r2)*exp(-r2);
  float q = r2/2.4; mask = exp(-q*q);
  core = 1. - smoothstep(.55, 1.2, sqrt(r2)/max(uVD[i].z, .05));  // uVD.z < 1: the flow radius was widened to stay resolved, the dye keeps the true size
}
`;

/* ------------------------------------------------------------------------------------------------ init passes */

export const FL_INIT_ZETA = /* glsl */ `${HEAD}${TABLES}${VORTICES}
uniform float uInitEddy, uStirK;
void main(){
  vec3 p = eaDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.));
  float z = 0.;
  for (int i = 0; i < NV; i++){ float s, m, c; vortexAt(i, p, s, m, c); z += uVA[i].w*s*m; }
  float env = jetAt(lat).w;
  vec3 q = p*uStirK*1.4;
  float n = (fbm(q + 11.3, 3.) - .5) + .5*(fbm(q*2.2 + 5.1, 2.) - .5);
  z += uInitEddy*env*n*2.;
  gl_FragColor = vec4(z, 0., 0., 1.);
}`;

export const FL_INIT_DYE = /* glsl */ `${HEAD}${TABLES}${VORTICES}
void main(){
  vec3 p = eaDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.)) + hexDelta(p);
  vec4 c = bandAt(lat);
  for (int i = 0; i < NV; i++){ float s, m, core; vortexAt(i, p, s, m, core); c = mix(c, uVC[i], core*uVD[i].x); }
  gl_FragColor = clamp(c, 0., 1.);
}`;

/* ------------------------------------------------------------------------------------------------ step passes */

/** Velocity from the stream function of the eddies, plus the analytic zonal jet: v = p x grad(psi) + u(lat) east. */
export const FL_VEL = /* glsl */ `${HEAD}${TABLES}
uniform samplerCube tPsi; uniform vec2 uHc;
float psi(vec3 q){ return textureCube(tPsi, eaLookup(q)).r; }
void main(){
  vec3 p = eaDir(uFace, vUv), t1, t2; tFrame(p, t1, t2);
  float cs = uHc.x, sn = uHc.y;
  vec3 grad = (t1*(psi(p*cs + t1*sn) - psi(p*cs - t1*sn)) + t2*(psi(p*cs + t2*sn) - psi(p*cs - t2*sn)))/(2.*sn);
  vec3 v = cross(p, grad);
  float lat = asin(clamp(p.y, -1., 1.));
#ifndef NO_JET
  v += jetAt(lat).x*eastOf(p);
#endif
  gl_FragColor = vec4(v, 1.);
}`;

/** Advance the eddy vorticity by one step: semi-Lagrangian advection of absolute vorticity (so the beta effect is exact), nudging, stirring. */
export const FL_ZETA = /* glsl */ `${HEAD}${TABLES}${VORTICES}
uniform samplerCube tZeta; uniform samplerCube tVel;
uniform float uDt, uF, uTime, uDecay, uStirAmp, uStirK, uStirDrift, uHexNudge;
void main(){
  vec3 p = eaDir(uFace, vUv);
  vec3 v0 = textureCube(tVel, eaLookup(p)).xyz;
  vec3 pm = normalize(p - v0*uDt*.5);
  vec3 pb = normalize(p - textureCube(tVel, eaLookup(pm)).xyz*uDt);
  float zb = textureCube(tZeta, eaLookup(pb)).r;
  float lat = asin(clamp(p.y, -1., 1.)), latb = asin(clamp(pb.y, -1., 1.));
  // potential vorticity Q = Q_jet + Q' + f is carried along the trajectory; Q_jet is analytic (jet table .z), f = F sin(lat)
  float z = zb + (jetAt(latb).z - jetAt(lat).z) + uF*(pb.y - p.y);
  // nudging: relax towards the vortex targets where a vortex lives, towards zero (the jets) elsewhere
  float sumW = 0., sumWT = 0.;
  for (int i = 0; i < NV; i++){ float s, m, core; vortexAt(i, p, s, m, core); float w = m*uVB[i].z; sumW += w; sumWT += w*uVA[i].w*s; }
  if (uHex.x != 0.){
    float hw = hexWin(p)*uHexNudge, latE = lat + hexDelta(p);
    sumW += hw; sumWT += hw*(jetAt(latE).z - jetAt(lat).z);
  }
  float N = uDecay + sumW;
  float target = sumWT/max(N, 1e-4);
  z += (target - z)*(1. - exp(-uDt*N));
  // stirring: smooth random vorticity injections, stronger in the turbulent belts
  float env = jetAt(lat).w;
  vec3 q = p*uStirK, dr = vec3(.9, -.5, .7)*uStirDrift*uTime;
  float n = (vnoise(q + dr + vec3(3.1, 7.7, 1.3)) - .5) + .6*(vnoise(q*2.1 - dr*1.3 + vec3(-5.3, 2.2, 9.9)) - .5) + .35*(vnoise(q*4.3 + dr.yzx*.7 + vec3(1.9, -3.3, 4.1)) - .5);
  z += uDt*uStirAmp*env*n;
  gl_FragColor = vec4(z, 0., 0., 1.);
}`;

/** One Jacobi sweep of  laplacian(psi) - psi/L^2 = zeta'  with a 4-point geodesic stencil, the stencil axes alternately rotated by 45 degrees to average out the anisotropy. */
export const FL_JACOBI = /* glsl */ `${HEAD}
uniform samplerCube tPsi; uniform samplerCube tZeta; uniform vec2 uHc; uniform vec2 uRot; uniform float uKappa, uScreen;
float psi(vec3 q){ return textureCube(tPsi, eaLookup(q)).r; }
void main(){
  vec3 p = eaDir(uFace, vUv), a, b; tFrame(p, a, b);
  vec3 t1 = a*uRot.x + b*uRot.y, t2 = -a*uRot.y + b*uRot.x;
  float cs = uHc.x, sn = uHc.y;
  float avg = .25*(psi(p*cs + t1*sn) + psi(p*cs - t1*sn) + psi(p*cs + t2*sn) + psi(p*cs - t2*sn));
  float z = textureCube(tZeta, eaLookup(p)).r;
  gl_FragColor = vec4((avg - uKappa*z)/(1. + uScreen), 0., 0., 1.);
}`;

/** Advect the dye (four species) with an RK2 trace and a sharp interpolation, relax it towards the band targets, feed the vortices, festoons and small-scale seeds. */
export const FL_DYE = /* glsl */ `${HEAD}${TABLES}${VORTICES}${CUBIC_GLSL}
#define NW __NW__
uniform samplerCube tDye; uniform samplerCube tVel;
uniform float uDt, uN, uSeedAmp, uSeedK; uniform vec4 uDyeRate; uniform vec3 uSeedOffs;
uniform vec4 uWA[NW]; uniform vec4 uWB[NW]; uniform vec4 uWC[NW];
void main(){
  vec3 p = eaDir(uFace, vUv);
  vec3 v0 = textureCube(tVel, eaLookup(p)).xyz;
  vec3 pm = normalize(p - v0*uDt*.5);
  vec3 pb = normalize(p - textureCube(tVel, eaLookup(pm)).xyz*uDt);
  vec4 c = cubic5(tDye, eaLookup(pb), uN);
#ifdef ADVECT_ONLY
  gl_FragColor = clamp(c, 0., 1.); return;
#endif
  float lat = asin(clamp(p.y, -1., 1.));
  vec4 T = bandAt(lat + hexDelta(p));
  // the hexagon edge is a jet that confines the polar region: pin the dye to the (displaced) band edge there
  float eh = 0.;
  if (uHex.x != 0.){ float dl = (lat*uHex.x + hexDelta(p)*uHex.x - (1.5707963 - uHex.y))/.025; eh = hexWin(p)*exp(-dl*dl); }
  c += (T - c)*(1. - exp(-uDt*uDyeRate*(1. + 10.*eh)));
  for (int i = 0; i < NV; i++){
    float s, m, core; vortexAt(i, p, s, m, core);
    if (core > 0.) c = mix(c, uVC[i], core*uVD[i].x*(1. - exp(-uDt*uVD[i].y)));
  }
  float lon = lonOf(p);
  for (int i = 0; i < NW; i++){
    vec4 A = uWA[i], B = uWB[i];
    if (B.x <= 0.) continue;
    float dl = (lat - A.x)/A.y, g = exp(-dl*dl);
    float ph = pow(.5 + .5*cos(A.z*lon + A.w), B.y);
    c = mix(c, uWC[i], g*ph*(1. - exp(-uDt*B.x)));
  }
  float env = jetAt(lat).w;
  vec3 q = p*uSeedK;
  float n = (vnoise(q + uSeedOffs) - .5) + .6*(vnoise(q*2.3 - uSeedOffs*1.3 + 7.7) - .5);
  float n2 = vnoise(q*.45 + uSeedOffs*.6 + 3.3) - .5;
  c.x += uDt*uSeedAmp*env*(n + .5*n2);
  c.y -= uDt*uSeedAmp*env*(n + .5*n2)*.75;
  c.z += uDt*uSeedAmp*env*(vnoise(q*1.7 + 19.1 - uSeedOffs) - .5)*.25*step(.3, T.z + c.z);
  gl_FragColor = clamp(c, 0., 1.);
}`;

/** Colour of a species mixture: a bright cloud deck over a dark deep layer, tinted by absorbing chromophores, veiled by blue-grey haze. */
export const PALETTE_GLSL = /* glsl */ `
uniform vec3 uCloud, uDeep, uHaze, uAbsB, uAbsR; uniform float uHazeAmt, uGain;
vec3 paletteLinear(vec4 c){
  vec3 base = mix(uDeep, uCloud, smoothstep(0., 1., c.x));
  vec3 col = base*exp(-(uAbsB*c.y + uAbsR*c.z));
  col = mix(col, uHaze, clamp(c.w*uHazeAmt, 0., 1.));
  return col*uGain;
}
`;

/** Species to albedo (8-bit, gamma encoded) and a cloud-top height proxy in alpha. */
export const FL_ALBEDO = /* glsl */ `${HEAD}${PALETTE_GLSL}${CUBIC_GLSL}
uniform samplerCube tDye; uniform float uN;
void main(){
  vec3 p = eaDir(uFace, vUv);
  vec4 c = textureCube(tDye, eaLookup(p));
  vec3 col = paletteLinear(c);
  float h = clamp(.55*c.x + .5*c.z - .3*c.y + .15, 0., 1.);
  gl_FragColor = vec4(pow(clamp(col, 0., 1.), vec3(1./2.2)), h);
}`;

/** Test patterns for the pole and edge validation: solid-body rotation stream function and a cosine bell. */
export const FL_TEST_PSI = /* glsl */ `${HEAD}
uniform vec3 uAxis;
void main(){ vec3 p = eaDir(uFace, vUv); gl_FragColor = vec4(-dot(p, uAxis), 0., 0., 1.); }`;
export const FL_TEST_BELL = /* glsl */ `${HEAD}
uniform vec3 uCenter; uniform float uRadius;
void main(){
  vec3 p = eaDir(uFace, vUv);
  float r = acos(clamp(dot(p, uCenter), -1., 1.));
  float b = r < uRadius ? .5*(1. + cos(PI*r/uRadius)) : 0.;
  gl_FragColor = vec4(b, b, b, 1.);
}`;
