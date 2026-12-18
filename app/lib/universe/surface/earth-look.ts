/**
 * Earth's look (stage 2.1d to 2.1e): climate-driven surface colours, a single-scattering atmosphere, a cloud layer and cloud shadows.
 * Dev and Explore only; not imported by the Journey. Units: kilometres from the planet centre; radiance in "K" units where a white
 * surface facing the sun is KSUN = 1.25 (the engine tone-maps `1 - exp(-1.2 c)` then gamma).
 *
 * One march function (`atmoMarch`: Rayleigh + Mie, exponential density, steps packed around the closest approach, planet shadow, 4-step
 * sun path) is shared by the surface shader (camera to ground), the limb shell (camera to space or ground) and the clouds, so the horizon,
 * the haze and the limb agree. Everything is analytic and generated: no textures. Not done: ozone, multiple scattering, ground
 * reflection into the sky, city lights (no population data), volumetric clouds (the layer is a shaded shell with 3D fractal density).
 */
import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';

export const EARTH_ATMO_HEIGHT_KM = 100;

/** Shared atmosphere maths. Needs `uniform float uR` (planet radius, km) in scope. `halfSteps` samples each side of the closest approach. */
export const atmoGlsl = (halfSteps: number) => /* glsl */ `
#define ATMO_HALF ${halfSteps}
const float ATMO_H = ${EARTH_ATMO_HEIGHT_KM}., HR = 8., HM = 1.2, KSUN = 1.25;
const vec3 BETA_R = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const float BETA_M = 21e-3;
vec2 raySphere(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), d = b*b - (dot(ro, ro) - r*r); if (d < 0.) return vec2(1., -1.); d = sqrt(d); return vec2(-b - d, -b + d); }
/** Optical depth (Rayleigh, Mie) from p to space along L, in km of sea-level air. */
vec2 sunDepth(vec3 p, vec3 L){
  float len = max(raySphere(p, L, uR + ATMO_H).y, 0.); vec2 od = vec2(0.);
  for (int i = 0; i < 4; i++){ float u = (float(i) + .5)*.25; vec3 q = p + L*(len*u*u); float hq = max(length(q) - uR, 0.); od += vec2(exp(-hq/HR), exp(-hq/HM))*(len*u*.5); }
  return od;
}
vec3 sunTransmittance(vec3 p, vec3 L){ vec2 so = sunDepth(p, L); return exp(-(BETA_R*so.x + BETA_M*1.11*so.y)); }
/** In-scatter radiance along ro + rd t, t in [0, tmax]; T receives the transmittance of that path. */
vec3 atmoMarch(vec3 ro, vec3 rd, float tmax, vec3 L, out vec3 T){
  T = vec3(1.);
  vec2 a = raySphere(ro, rd, uR + ATMO_H);
  if (a.y < 0.) return vec3(0.);
  float t0 = max(a.x, 0.), t1 = min(a.y, tmax);
  if (t1 <= t0) return vec3(0.);
  float tm = clamp(-dot(ro, rd), t0, t1), L1 = tm - t0, L2 = t1 - tm;
  float mu = dot(rd, L), gm = .76;
  float phR = .0596831*(1. + mu*mu), phM = .119366*(1. - gm*gm)*(1. + mu*mu)/((2. + gm*gm)*pow(1. + gm*gm - 2.*gm*mu, 1.5));
  vec2 od = vec2(0.); vec3 sum = vec3(0.);
  for (int k = 0; k < 2*ATMO_HALF; k++){
    float ta, tb;
    if (k < ATMO_HALF){ float u0 = 1. - float(k)/float(ATMO_HALF), u1 = 1. - float(k + 1)/float(ATMO_HALF); ta = tm - L1*u0*u0; tb = tm - L1*u1*u1; }
    else { float j = float(k - ATMO_HALF), u0 = j/float(ATMO_HALF), u1 = (j + 1.)/float(ATMO_HALF); ta = tm + L2*u0*u0; tb = tm + L2*u1*u1; }
    float dt = tb - ta; if (dt <= 0.) continue;
    vec3 p = ro + rd*(.5*(ta + tb));
    float hh = max(length(p) - uR, 0.);
    vec2 dens = vec2(exp(-hh/HR), exp(-hh/HM))*dt;
    od += dens;
    vec2 gs = raySphere(p, L, uR);
    if (gs.x > 0. && gs.y > 0.) continue;
    vec2 so = sunDepth(p, L);
    sum += (phR*BETA_R*dens.x + phM*BETA_M*dens.y)*exp(-(BETA_R*(od.x + so.x) + BETA_M*1.11*(od.y + so.y)));
  }
  T = exp(-(BETA_R*od.x + BETA_M*1.11*od.y));
  vec3 s = sum*(3.14159265*KSUN); float ls = dot(s, vec3(.3, .59, .11));
  return max(vec3(ls) + (s - ls)*1.8, 0.); // stand-in for ozone absorption and multiple scattering: the real sky and haze are bluer than single scattering gives
}
`;

/** Cloud density 0..1 at unit direction d. Coverage follows the circulation (wet tropics, storm tracks, clear subtropics); \`oct\` limits detail to what a pixel can resolve. */
export const CLOUD_GLSL = /* glsl */ `
float cloudCover(vec3 d){
  float lat = abs(asin(clamp(d.y, -1., 1.)))*57.2958;
  return clamp(.60 + .30*exp(-pow(lat/9., 2.)) + .30*exp(-pow((lat - 55.)/13., 2.)) - .36*exp(-pow((lat - 25.)/8., 2.)), .15, .96);
}
float cloudDensity(vec3 d, float oct){
  vec3 w = vec3(vnoise(d*4.1 + 4.2), vnoise(d*4.1 + 9.7), vnoise(d*4.1 + 1.3)) - .5;
  vec3 q = (d + .26*w)*vec3(6.5, 11., 6.5);
  float n = fbm(q + 7.7, oct);
  if (oct > 4.5) n += .2*(fbm(q*4.7 + 3.1, oct - 2.) - .5); // finer wisps and ragged edges where the pixels can show them
  float thr = CLOUD_BIAS - .432*cloudCover(d);
  return smoothstep(thr, thr + .30, n);
}
`;

/** Climate and ground colour, shared by the surface shader and the map checks. */
export const EARTH_GROUND_GLSL = /* glsl */ `
float airDetail(float wavelengthKm, float px){ return 1. - sst(.35*wavelengthKm, .9*wavelengthKm, px); }
/** Annual mean temperature (deg C) and moisture index 0..1 from latitude, altitude (km), distance from the sea (km, land positive) and noise. */
vec2 earthClimate(vec3 up, float alt, float coastKm){
  float aLat = degrees(abs(asin(clamp(up.y, -1., 1.)))), s2 = up.y*up.y;
  float T = 27. - 49.*pow(s2, 1.6) - 6.5*alt;
  float eq = exp(-pow(aLat/11., 2.)), mid = exp(-pow((aLat - 52.)/14., 2.)), sub = exp(-pow((aLat - 27.)/9., 2.));
  float W = .26 + .85*eq + .5*mid - .32*sub*sst(100., 900., coastKm) + .32*(1. - sst(0., 600., coastKm));
  W *= 1. - .6*sst(150., 2600., coastKm)*(1. - eq*.85);
  return vec2(T, clamp(W + .5*(fbm(up*3.1 + 11., 4.) - .5), 0., 1.));
}
/** Land albedo (linear) with rock and snow; px is the km size of a pixel (fades the fine variation). */
vec3 earthGround(vec3 up, float alt, float slope, float coastKm, float px){
  vec2 c = earthClimate(up, alt, coastKm); float T = c.x, W = c.y, s2 = up.y*up.y;
  vec3 cDesert = vec3(.36, .25, .14), cSav = vec3(.19, .16, .065), cGrass = vec3(.11, .14, .05), cTemp = vec3(.04, .07, .028), cBor = vec3(.028, .045, .028), cTund = vec3(.14, .13, .10), cTrop = vec3(.024, .055, .02), cRock = vec3(.17, .15, .13);
  float wWarm = sst(14., 24., T), wCold = 1. - sst(-4., 8., T), wTemp = clamp(1. - wWarm - wCold, 0., 1.);
  vec3 warm = mix(mix(cDesert, cSav, sst(.15, .38, W)), cTrop, sst(.45, .7, W));
  vec3 temp = mix(mix(cDesert*.9, cGrass, sst(.1, .32, W)), cTemp, sst(.4, .65, W));
  vec3 cold = mix(cTund, cBor, sst(.25, .5, W));
  vec3 land = warm*wWarm + temp*wTemp + cold*wCold;
  land *= 1. + .30*(vnoise(up*1400.) - .5)*airDetail(28., px) + .22*(vnoise(up*9000.) - .5)*airDetail(4., px) + .4*(fbm(up*40., clamp(log2(72./max(px, .01)), 1., 5.)) - .5);
  land = mix(land, cRock, max(sst(.10, .30, slope), sst(2.2, 4.5, alt))*.85);
  float snowline = 5.2*(1. - s2) + .3;
  // Permanent ice: Antarctica (all land south of about 65 S) and a hand-fitted Greenland ellipse, because the placeholder terrain has no ice sheets; replace with real elevation data.
  float latS = degrees(asin(clamp(up.y, -1., 1.))), lonE = degrees(atan(-up.z, up.x));
  vec2 gr = vec2((latS - 72.)*111./1250., (lonE + 41.)*cos(radians(72.))*111./620.);
  float sheet = max(1. - sst(-68., -62., latS), 1. - sst(.8, 1.05, length(gr)));
  float snow = max(max(sst(snowline - .3, snowline + .5, alt)*(1. - .7*sst(.25, .5, slope)), 1. - sst(-26., -19., T)), sheet);
  return mix(land, vec3(.78, .80, .84), snow);
}
`;

/** Baked once per tile texel (engine `bakeGlsl`): land albedo with snow and ice sheets in rgb, sea-ice cover in a. Needs uSea. */
export const EARTH_BAKE_GLSL = /* glsl */ `
${EARTH_GROUND_GLSL}
vec4 bakeAlbedo(vec3 up, float h, float slope, float aux, float pxKm){
  float aLat = degrees(abs(asin(clamp(up.y, -1., 1.))));
  float iceLat = sst(66., 76., aLat + 7.*(fbm(up*9., 4.) - .5));
  return vec4(earthGround(up, max(h - uSea, 0.)*14., slope, (aux*2. - 1.)*3000., pxKm), iceLat);
}`;

/** Earth surface shading: baked ground (EARTH_BAKE_GLSL), ocean, sea ice, glint, cloud shadows, aerial perspective. */
export const earthShadeGlsl = (halfSteps: number, cloudBias: number) => /* glsl */ `
#define CLOUD_BIAS ${cloudBias.toFixed(3)}
${atmoGlsl(halfSteps)}
${CLOUD_GLSL}
vec3 shadeSurface(vec3 up, vec3 N, float h, float slope, float aux, vec3 L, vec3 V, vec3 P){
  float water = 1. - sst(uSea - .004, uSea + .004, h);
  vec3 land = gBaked.rgb;
  float depth = clamp((uSea - h)/.33, 0., 1.), shelf = 1. - sst(0., .09, depth);
  vec3 sea = mix(vec3(.002, .024, .165), vec3(.01, .09, .12), shelf*shelf);
  sea = mix(sea, vec3(.02, .16, .15), shelf*shelf*shelf*.6);
  float iceLat = gBaked.a;
  vec3 base = mix(sea, vec3(.68, .72, .78), iceLat);
  float isIce = iceLat*water;
  vec3 alb = mix(land, base, water);
  float ndl = dot(N, L), ndlg = dot(up, L), ndv = max(dot(up, V), 0.);
  float sunLit = sst(-.03, .06, ndlg);
  vec3 Tsun = sunTransmittance(P, L);
  vec3 sky = vec3(.20, .34, .75)*.11*sst(-.30, .45, ndlg)*(.45 + .55*max(dot(N, up), 0.));
  vec3 cp = normalize(P + L*(10./max(ndlg, .12)));
  float csh = 1. - .62*cloudDensity(cp, 4.4)*sunLit;
  float dif = mix(max(ndl, 0.), max(ndlg, 0.), water*(1. - isIce))*sunLit;
  vec3 col = alb*(Tsun*dif*KSUN*csh + sky);
  vec3 R = reflect(-L, up); float rv = max(dot(R, V), 0.), F = .02 + .98*pow(1. - ndv, 5.);
  col += water*(1. - isIce)*F*(Tsun*sunLit*csh*(pow(rv, 900.)*40. + pow(rv, 70.)*1.4) + vec3(.10, .17, .38)*sst(-.2, .4, ndlg)*.9);
  vec3 ro = cameraPosition, rd = normalize(P - ro), Tv;
  vec3 Lin = atmoMarch(ro, rd, length(P - ro), L, Tv);
  return col*Tv + Lin;
}`;

export interface EarthLookOptions { halfSteps?: number; cloudBias?: number }
export interface EarthLook { atmosphere: THREE.Mesh; clouds: THREE.Mesh; dispose(): void }

const SHELL_VERT = /* glsl */ `varying vec3 vWorld; void main(){ vWorld = position; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.); }`;
const finish = /* glsl */ `vec3 display(vec3 c){ return pow(1. - exp(-c*1.2), vec3(1./2.2)); }`;

/** Limb and sky shell (additive, drawn after the planet) and the cloud layer (alpha blended). \`sun\` is the engine's sun uniform. */
export function createEarthLook(radiusKm: number, sun: THREE.IUniform, o: EarthLookOptions = {}): EarthLook {
  const half = o.halfSteps ?? 6, bias = o.cloudBias ?? 0.645;
  const shared = { uSun: sun, uR: { value: radiusKm } };
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERT, uniforms: shared, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    fragmentShader: `precision highp float; uniform vec3 uSun; uniform float uR; varying vec3 vWorld;
${atmoGlsl(half)}
${finish}
void main(){
  vec3 ro = cameraPosition, rd = normalize(vWorld - ro), T;
  vec2 g = raySphere(ro, rd, uR); float tmax = (g.x > 0. && g.y > 0.) ? g.x : 1e9;
  vec3 c = atmoMarch(ro, rd, tmax, normalize(uSun), T);
  gl_FragColor = vec4(display(c), 1.);
}`,
  });
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(radiusKm + EARTH_ATMO_HEIGHT_KM, 128, 96), atmoMat); atmosphere.renderOrder = 2; atmosphere.frustumCulled = false;
  const cloudKm = 10;
  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERT, uniforms: shared, side: THREE.FrontSide, transparent: true, depthWrite: false,
    fragmentShader: `precision highp float; uniform vec3 uSun; uniform float uR; varying vec3 vWorld;
${NOISE_GLSL}
#define CLOUD_BIAS ${bias.toFixed(3)}
${atmoGlsl(half)}
${CLOUD_GLSL}
${finish}
void main(){
  vec3 P = vWorld, d = normalize(P), L = normalize(uSun), ro = cameraPosition, rd = normalize(P - ro);
  float px = length(fwidth(P)), oct = clamp(log2(700./max(px, .05)) + 2.2, 3., 8.);
  float dens = cloudDensity(d, oct); if (dens < .01) discard;
  vec3 Lt = normalize(L - d*dot(L, d));
  float toward = cloudDensity(normalize(d + Lt*.010), min(oct, 4.4)); // below 4.5 skips the wisp octave: shading and shadows do not need it
  float ndl = dot(d, L);
  float shade = clamp(.62 + (dens - toward)*1.6, .22, 1.);
  vec3 Tsun = sunTransmittance(P, L);
  float lit = smoothstep(-.06, .20, ndl);
  vec3 sky = vec3(.24, .36, .75)*.12*smoothstep(-.3, .4, ndl);
  vec3 col = vec3(.93)*(Tsun*max(ndl, 0.)*KSUN*shade*lit + sky);
  vec3 Tv; vec3 Lin = atmoMarch(ro, rd, length(P - ro), L, Tv);
  col = col*Tv + Lin;
  gl_FragColor = vec4(display(col), clamp(pow(dens, 1.5)*1.05, 0., .96)); // thin edges and wisps stay transparent, only the dense cores are opaque
}`,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(radiusKm + cloudKm, 192, 128), cloudMat); clouds.renderOrder = 1; clouds.frustumCulled = false;
  return { atmosphere, clouds, dispose() { atmoMat.dispose(); cloudMat.dispose(); atmosphere.geometry.dispose(); clouds.geometry.dispose(); } };
}

/** Equirectangular check maps (cloud density, ground albedo, temperature, moisture) from the same GLSL as the render; for numeric acceptance and for looking at the climate without lighting. */
export function earthMapMaterial(coast: THREE.Texture, cloudBias: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    uniforms: { uMode: { value: 0 }, tCoast: { value: coast }, uSea: { value: .5 }, uR: { value: 6371 } },
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uMode, uSea, uR; uniform sampler2D tCoast;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
${NOISE_GLSL}
#define CLOUD_BIAS ${cloudBias.toFixed(3)}
${CLOUD_GLSL}
${EARTH_GROUND_GLSL}
void main(){
  float lon = (vUv.x - .5)*6.2831853, lat = (vUv.y - .5)*3.1415927;
  vec3 up = vec3(cos(lat)*cos(lon), sin(lat), -cos(lat)*sin(lon));
  float coast = texture2D(tCoast, vec2(vUv.x, 1. - vUv.y)).r, alt = clamp(coast/500., 0., 2.2);
  vec2 c = earthClimate(up, alt, coast);
  vec3 o;
  if (uMode < .5) o = vec3(cloudDensity(up, 5.));
  else if (uMode < 1.5) o = coast > 0. ? pow(earthGround(up, alt, .05, coast, 30.)*1.6, vec3(.5)) : vec3(.02, .08, .25);
  else if (uMode < 2.5) o = vec3((c.x + 30.)/60.);
  else o = vec3(c.y);
  gl_FragColor = vec4(o, 1.);
}`,
  });
}
