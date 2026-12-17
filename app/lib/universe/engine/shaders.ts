/**
 * GLSL for the Explore shell (Phase 1). Every program here is deliberately small: after Phase 0 (finding F3) compile time is a
 * design budget, not an afterthought. Five programs in total:
 *
 *   SUN      star surface (granulation, spots, limb darkening)
 *   CORONA   camera-facing glow quad, additive
 *   PROXY    one shared program for all planets: a lit sphere whose look comes from uniforms (PLACEHOLDER look; the real
 *            procedural surfaces arrive in Phase 2 and replace it)
 *   RING     Saturn's rings (placeholder)
 *   ORBIT    one-pixel orbit line
 *   SKY      star points
 *
 * All of them write a logarithmic depth value, because one scene spans from a few kilometres to 100 AU.
 */

const LOG_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>`;
const LOG_V_MAIN = /* glsl */ `#include <logdepthbuf_vertex>`;
const LOG_F = /* glsl */ `#include <logdepthbuf_pars_fragment>`;
const LOG_F_MAIN = /* glsl */ `#include <logdepthbuf_fragment>`;

/** Cheap value noise with a float octave count (the level-of-detail knob: fractional octaves fade in, nothing is swapped). */
const NOISE = /* glsl */ `
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p, float oct){
  float a = .5, s = 0., n = 0.;
  for (int i = 0; i < 4; i++) { float w = clamp(oct - float(i), 0., 1.); s += a * w * vnoise(p); n += a * w; p = p * 2.03 + 7.1; a *= .5; }
  return s / max(n, 1e-3);
}`;

const SPHERE_VERT = /* glsl */ `
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
${LOG_V}
void main(){
  vObj = position;
  vNW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  ${LOG_V_MAIN}
}`;

export const SUN = {
  vertex: SPHERE_VERT,
  fragment: /* glsl */ `
precision highp float;
uniform float uTime; uniform float uOct;
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
${NOISE}
${LOG_F}
void main(){
  ${LOG_F_MAIN}
  vec3 N = normalize(vNW), V = normalize(cameraPosition - vPosW);
  float mu = clamp(dot(N, V), 0., 1.);
  vec3 p = normalize(vObj);
  float g  = fbm(p * 16. + vec3(uTime * .03), uOct);
  float g2 = fbm(p * 4.5 - vec3(uTime * .012), uOct);
  float spots = smoothstep(.63, .74, fbm(p * 3. + 4., uOct)) * .6;
  float limb = pow(mu, .42);
  vec3 col = mix(vec3(1., .42, .07), vec3(1., .95, .78), limb) * (.8 + .46 * g + .2 * (g2 - .5)) * (1. - spots);
  gl_FragColor = vec4(col * 1.12, 1.);
}`,
};

export const CORONA = {
  vertex: /* glsl */ `
uniform float uHalf; varying vec2 vUv;
${LOG_V}
void main(){
  vUv = position.xy;
  vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.);
  mv.xy += position.xy * uHalf;
  gl_Position = projectionMatrix * mv;
  ${LOG_V_MAIN}
}`,
  fragment: /* glsl */ `
precision highp float;
uniform float uK; uniform float uTime; uniform float uHalo; uniform float uFade;
varying vec2 vUv;
${NOISE}
${LOG_F}
void main(){
  ${LOG_F_MAIN}
  float a = length(vUv);
  if (a >= 1.) discard;
  float rr = a * uK;
  float ang = atan(vUv.y, vUv.x);
  float rays = .8 + .4 * vnoise(vec3(cos(ang) * 3., sin(ang) * 3., uTime * .06 + rr * .15));
  float near = rr > 1. ? exp(-(rr - 1.) * 2.4) * .7 : 0.;
  float halo = pow(1. - a, 3.) * uHalo;
  float g = (near * rays + halo) * uFade;
  gl_FragColor = vec4(vec3(1., .72, .36) * g, g);
}`,
};

export const PROXY = {
  vertex: SPHERE_VERT,
  fragment: /* glsl */ `
precision highp float;
uniform vec3 uLightW; uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uAtmo;
uniform vec4 uP;  // band frequency, band strength, noise frequency, noise warp
uniform vec4 uQ;  // 0 gas .. 1 terrain, seed, atmosphere strength, land threshold
uniform vec4 uR;  // cap strength, cap latitude, cloud amount, unused
uniform float uOct;
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
${NOISE}
${LOG_F}
void main(){
  ${LOG_F_MAIN}
  vec3 n = normalize(vObj);
  float lat = n.y;
  float f = fbm(n * uP.z + uQ.y, uOct);
  float bands = .5 + .5 * sin((lat * uP.x + (f - .5) * uP.w * 4.) * 3.14159);
  float gas = mix(f, bands, uP.y);
  float land = smoothstep(uQ.w - .03, uQ.w + .03, f);
  vec3 col = mix(mix(uColB, uColA, gas), mix(uColA, uColB, land), uQ.x);
  float cap = smoothstep(uR.y, uR.y + .05, abs(lat) + (f - .5) * .08) * uR.x;
  col = mix(col, vec3(.9, .93, .96), cap);
  float cl = smoothstep(.52, .78, fbm(n * 3.1 + uQ.y * 7. + 3., uOct)) * uR.z;
  col = mix(col, vec3(.95), cl);
  vec3 N = normalize(vNW), L = normalize(uLightW), V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, L);
  float day = smoothstep(-.06, .3, ndl);
  float fr = pow(1. - max(dot(N, V), 0.), 3.2);
  float sunSide = smoothstep(-.35, .5, ndl);
  vec3 outc = col * (.012 + 1.05 * day) + uAtmo * fr * uQ.z * (.1 + .9 * sunSide);
  gl_FragColor = vec4(outc, 1.);
  #include <colorspace_fragment>
}`,
};

export const RING = {
  vertex: SPHERE_VERT,
  fragment: /* glsl */ `
precision highp float;
uniform vec3 uLightW; uniform vec3 uColor; uniform float uInner; uniform float uOuter;
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
${LOG_F}
void main(){
  ${LOG_F_MAIN}
  float t = (length(vObj.xz) - uInner) / (uOuter - uInner);
  float bands = .62 + .2 * sin(t * 64.) + .14 * sin(t * 21. + 1.7) + .1 * sin(t * 150.);
  float gap = smoothstep(.56, .58, t) * (1. - smoothstep(.63, .65, t));
  float a = smoothstep(0., .05, t) * (1. - smoothstep(.95, 1., t)) * (.9 - .82 * gap) * clamp(bands, 0., 1.);
  float lit = .22 + .78 * abs(dot(normalize(vNW), normalize(uLightW)));
  gl_FragColor = vec4(uColor * lit * bands, a);
  #include <colorspace_fragment>
}`,
};

export const ORBIT = {
  vertex: /* glsl */ `
${LOG_V}
void main(){
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOG_V_MAIN}
}`,
  fragment: /* glsl */ `
precision highp float;
uniform vec3 uColor; uniform float uAlpha;
${LOG_F}
void main(){
  ${LOG_F_MAIN}
  gl_FragColor = vec4(uColor, uAlpha);
}`,
};

export const SKY = {
  vertex: /* glsl */ `
attribute float aSize; attribute vec3 aColor; uniform float uPx; varying vec3 vC;
void main(){
  vC = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPx;
}`,
  fragment: /* glsl */ `
precision highp float;
varying vec3 vC; uniform float uOpacity;
void main(){
  float d = length(gl_PointCoord - .5) * 2.;
  float a = smoothstep(1., 0., d);
  a *= a;
  gl_FragColor = vec4(vC * a * uOpacity, a * uOpacity);
}`,
};
