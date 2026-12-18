/**
 * Mars as a surface-engine source (stage 2.3, first cut): everything generated in code from a handful of numeric feature parameters.
 * Dev page only (`/surface?only=mars`); not imported by the Journey, which still uses the allow-listed Mars photograph.
 *
 * Height is km relative to the datum (0 km = height 0.25, range -10..+30 km over `reliefKm` = 40). Terrain = hemispheric dichotomy (north low) + Tharsis and
 * Elysium bulges + band-limited fractal + shield volcanoes + impact basins + Valles Marineris + a crater population (power law, denser in the south).
 * Colour is baked once per texel (`bakeGlsl`): bright dust / dark regions / slope / altitude / polar caps. `shadeGlsl` adds Lommel-Seeliger-like lighting
 * and a cheap dust haze; `createMarsLook` adds the thin limb haze. Feature positions are recalled from memory (see docs/stage-2-3-mars.md), not read from data.
 * Frame: +y north, +x at longitude 0, east is -z (same as Earth, so `earthDir` works).
 */
import * as THREE from 'three';
import type { SurfaceSource } from './engine';

export const MARS_RADIUS = 3389.5;
export const MARS_RELIEF_KM = 40;
export const MARS_DATUM = 0.25; // height value of 0 km; pass as the engine's `sea`
const rad = Math.PI / 180;
const f = (n: number) => n.toFixed(6);
const v3 = (lat: number, lon: number) => `vec3(${f(Math.cos(lat * rad) * Math.cos(lon * rad))},${f(Math.sin(lat * rad))},${f(-Math.cos(lat * rad) * Math.sin(lon * rad))})`;
const cosR = (km: number) => f(Math.cos(Math.min(km / MARS_RADIUS, 3.1)));

/** Recalled from memory (lat, lon east, km). heightKm is above the local plain; radiusKm is the base radius. */
export const MARS_VOLCANOES = [
  { name: 'Olympus Mons', lat: 18.65, lon: -133.8, radiusKm: 300, heightKm: 21, calderaKm: 40, calderaDepthKm: 3 },
  { name: 'Ascraeus Mons', lat: 11.8, lon: -104.5, radiusKm: 230, heightKm: 14, calderaKm: 25, calderaDepthKm: 3 },
  { name: 'Pavonis Mons', lat: 0.8, lon: -113.3, radiusKm: 200, heightKm: 8, calderaKm: 25, calderaDepthKm: 2 },
  { name: 'Arsia Mons', lat: -8.3, lon: -120.1, radiusKm: 220, heightKm: 11, calderaKm: 55, calderaDepthKm: 1.5 },
  { name: 'Elysium Mons', lat: 25, lon: 147.2, radiusKm: 120, heightKm: 12, calderaKm: 7, calderaDepthKm: 1 },
  { name: 'Hecates Tholus', lat: 32.2, lon: 150.2, radiusKm: 80, heightKm: 5.5, calderaKm: 6, calderaDepthKm: 1 },
  { name: 'Alba Mons', lat: 40.5, lon: -109.6, radiusKm: 550, heightKm: 5, calderaKm: 50, calderaDepthKm: 1.5 },
];
export const MARS_BASINS = [
  { name: 'Hellas', lat: -42.7, lon: 70, radiusKm: 1000, depthKm: 7 },
  { name: 'Argyre', lat: -49.7, lon: -43, radiusKm: 700, depthKm: 4 },
  { name: 'Isidis', lat: 12.9, lon: 87, radiusKm: 650, depthKm: 3.5 },
];
/** Dark albedo regions: lat, lon, angular radius (deg), strength. Recalled from memory of the classical map. */
export const MARS_DARK = [
  [8, 69, 8.5, 1], [14, 68, 6, .9], [1, 70, 6, .7], [45, -28, 24, .9], [45, 110, 18, .4], [-1, -2, 7, .7], [-9, 15, 9, .8], [-12, -25, 7, .6], [-24, -45, 10, .6],
  [-26, -85, 5, .5], [-34, -153, 14, .8], [-24, 150, 13, .8], [-15, 100, 10, .7], [10, 170, 10, .6], [-55, -100, 10, .5], [-50, 20, 9, .4],
];
/** Bright dusty regions that cancel the dark mask. */
export const MARS_BRIGHT = [[5, -105, 24, 1], [25, 147, 12, 1], [-43, 70, 9, 1], [20, 20, 22, .6], [20, -155, 14, .8], [-50, -43, 9, .8]];

/** Dev bisect: ?mdbg=N stops the height sum after stage N (1 base, 2 fine, 3 volcanoes, 4 basins, 5 valles, 6 craters). */
const MDBG = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('mdbg') || 9) : 9;
const MBK = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('mbk') ?? 9) : 9; // dev bisect of the colour bake
const COMMON = /* glsl */ `
const float RM = ${MARS_RADIUS.toFixed(1)};
float sq(float x){ return x*x; }
float msst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
float capNorth(vec3 p){
  float colat = degrees(acos(clamp(p.y, -1., 1.)));
  float edge = 9.5 + 4.*(fbm(p*9. + 3., 4.) - .5) + 2.*(vnoise(p*40.) - .5);
  return 1. - msst(edge - .8, edge + .8, colat);
}
float spiralTrough(vec3 p){
  float colat = degrees(acos(clamp(p.y, -1., 1.))), th = atan(-p.z, p.x);
  float ph = 6.*th - 22.*log(max(colat, .5)) + 1.3*vnoise(p*25.);
  return (1. - msst(.06, .30, abs(sin(ph))))*msst(1.2, 2.5, colat);
}
/** x = depth in km, y = interior mask. Centre line, widths and depths are hand-fitted to the photo. */
vec2 vallesField(vec3 p){
  float lat = degrees(asin(clamp(p.y, -1., 1.))), lon = degrees(atan(-p.z, p.x));
  float s = (lon + 102.)/66.;
  if (s < 0. || s > 1.) return vec2(0.);
  float e = max(sin(3.14159265*s), 0.), env = pow(e, .6);
  float latC = -6. - 8.*s + 1.4*sin(s*9.);
  float dy = (lat - latC)*59.16 + 18.*(vnoise(p*55. + 3.) - .5);
  float hw = 14. + 150.*pow(e, .9), ay = abs(dy);
  float ribs = .80 + .20*cos(dy/hw*8. + 3.*vnoise(p*28.));
  float tr = 1. - msst(.8*hw, hw, ay);
  return vec2(7.*env*tr*ribs + 1.2*env*(1. - msst(0., 2.2*hw, ay)), tr*env);
}
`;

const volcano = (v: (typeof MARS_VOLCANOES)[number]) => `h += volc(p, ${v3(v.lat, v.lon)}, ${f(v.radiusKm)}, ${f(v.heightKm)}, ${f(v.calderaKm)}, ${f(v.calderaDepthKm)}, ${cosR(v.radiusKm * 1.2)});`;
const basin = (b: (typeof MARS_BASINS)[number]) => `h += basin(p, ${v3(b.lat, b.lon)}, ${f(b.radiusKm)}, ${f(b.depthKm)}, ${cosR(b.radiusKm * 2.4)});`;

const ELEV = /* glsl */ `
${COMMON}
float octFor(float f0, float texRad){ return clamp(log2(1./(4.*texRad*f0)) + 1., 1., 9.); }
float volc(vec3 p, vec3 c, float R, float H, float cr, float cd, float cmin){
  float cs = dot(p, c); if (cs < cmin) return 0.;
  float d = acos(min(cs, 1.))*RM, x = d/R;
  float cone = H*pow(max(1. - x, 0.), 1.25)*(1. + .06*(vnoise(p*140. + c*9.) - .5));
  cone -= cd*(1. - msst(cr*.7, cr, d))*step(d, cr*1.2);
  return cone;
}
float basin(vec3 p, vec3 c, float R, float D, float cmin){
  float cs = dot(p, c); if (cs < cmin) return 0.;
  float x = acos(min(cs, 1.))*RM/R; x *= 1. + .10*(vnoise(p*6. + c*5.) - .5);
  float bowl = -D*(1. - msst(.35, 1., x))*step(x, 1.);
  float rim = .18*D*exp(-sq((x - 1.1)/.17));
  float apron = .06*D*exp(-(x - 1.)*2.)*step(1., x)*(1. - msst(1.5, 2.2, x));
  return bowl + rim + apron;
}
float craterField(vec3 p, float texRad){
  float h = 0., south = msst(.25, -.45, p.y), dens = .06 + .46*south;
  for (int i = 0; i < 14; i++){
    float s = 4.*exp2(float(i)), cellRad = 1./s;
    if (cellRad < 7.*texRad) break;
    float lod = msst(6.*texRad, 13.*texRad, cellRad), cellKm = RM/s;
    vec3 q = p*s + vec3(float(i)*11.31, float(i)*5.77, float(i)*3.13);
    vec3 b = floor(q - .5);
    for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) for (int z = 0; z < 2; z++){
      vec3 c = b + vec3(float(x), float(y), float(z));
      if (hash13(c + float(i)*.37) > dens) continue;
      vec3 jit = vec3(hash13(c + 1.7), hash13(c + 5.3), hash13(c + 9.1));
      vec3 ctr = c + .5 + (jit - .5)*.5;
      float r = .2 + .22*hash13(c + 3.3);
      float d = length(q - ctr)/r; if (d > 1.8) continue;
      d *= 1. + .25*(vnoise(q*2.7 + c) - .5); if (d > 1.5) continue; // cut after the outline warp, or the apron ends in a thin arc
      float Dkm = 2.*r*cellKm, depth = .2*Dkm/(1. + Dkm/12.), fl = msst(8., 25., Dkm);
      float z0 = d < 1. ? -depth*mix(1. - d*d, 1. - msst(.5, 1., d), fl) : 0.;
      z0 += .22*depth*exp(-sq((d - 1.03)/.14)) + .06*depth*exp(-(d - 1.)*4.)*step(1., d)*(1. - msst(1.2, 1.5, d));
      z0 += depth*.35*exp(-sq(d/.12))*fl;
      h += z0*lod;
    }
  }
  return h;
}
float marsKm(vec3 p, float oct){
  float texRad = 1.5707963/exp2(oct - 6.)/256.;
  if (${MDBG} < 1) return 0.;
  float warp = fbm(p*2.3 + 5.1, 3.) - .5, dch = dot(p, vec3(.1, .96, -.25));
  float lowland = msst(.12, .38, dch + .32*warp), hl = 1. - lowland;
  float h = 2.2 - 5.2*lowland;
  h += 5.5*exp(-pow(acos(clamp(dot(p, ${v3(3, -105)}), -1., 1.))/.40, 2.)) + 3.*exp(-pow(acos(clamp(dot(p, ${v3(25, 147)}), -1., 1.))/.22, 2.));
  h += (fbm(p*3.7 + 1.3, octFor(3.7, texRad)) - .5)*3.2*(.5 + .7*hl);
  h += (ridged(p*13. + 4.1, octFor(13., texRad)) - .35)*2.2*hl;
  if (${MDBG} < 2) return h;
  float amp = .35*(.55 + .7*hl), fr = 40.;
  for (int i = 0; i < 14; i++){ float w = msst(3., 6., (1./fr)/texRad); if (w <= 0.) break; h += amp*w*(vnoise(p*fr + float(i)*7.3) - .5)*2.; amp *= .46; fr *= 2.03; }
  if (${MDBG} < 3) return h;
  ${MARS_VOLCANOES.map(volcano).join('\n  ')}
  if (${MDBG} < 4) return h;
  ${MARS_BASINS.map(basin).join('\n  ')}
  if (${MDBG} < 5) return h;
  h -= vallesField(p).x;
  if (${MDBG} < 6) return h;
  h += craterField(p, texRad);
  h -= .35*capNorth(p)*spiralTrough(p);
  return h;
}
float elev(vec3 p, float oct){ return ${f(MARS_DATUM)} + marsKm(p, oct)/${MARS_RELIEF_KM.toFixed(1)}; }
`;

const gauss = (list: number[][], name: string) => `float ${name}(vec3 p){ float m = 0.;\n${list.map(([la, lo, r, s]) => `  m = max(m, ${f(s)}*exp(-pow(acos(clamp(dot(p, ${v3(la, lo)}), -1., 1.))/${f(r * rad)}, 2.)));`).join('\n')}\n  return m; }`;

const BAKE = /* glsl */ `
${COMMON}
${gauss(MARS_DARK as unknown as number[][], 'darkRegions')}
${gauss(MARS_BRIGHT as unknown as number[][], 'brightRegions')}
float air(float wavelengthKm, float px){ return 1. - msst(.35*wavelengthKm, .9*wavelengthKm, px); }
vec4 bakeAlbedo(vec3 up, float h, float slope, float aux, float pxKm){
  if (${MBK} < 1) return vec4(.5, .3, .2, 0.);
  float km = (h - uSea)*${MARS_RELIEF_KM.toFixed(1)}, lat = degrees(asin(clamp(up.y, -1., 1.)));
  float mot = fbm(up*7. + 2., 5.), mot2 = fbm(up*31. + 8., clamp(log2(180./max(pxKm, .01)), 1., 5.));
  float dark = darkRegions(up);
  dark = max(dark, .8*msst(62., 72., lat)*(1. - msst(80., 86., lat))*(.55 + .6*mot));
  dark = clamp(dark*(1. - .85*brightRegions(up))*(.7 + .6*mot2) + .25*(mot - .5), 0., 1.);
  if (${MBK} < 2) return vec4(mix(vec3(.5,.2,.05), vec3(.1), dark), 0.);
  vec2 vf = vallesField(up);
  vec3 dust = vec3(.56, .20, .052), ochre = vec3(.40, .15, .045), rock = vec3(.085, .055, .042);
  vec3 bright = mix(dust, ochre, msst(.35, .75, mot));
  bright *= .86 + .28*mot2 + .08*msst(4., 12., km);
  vec3 col = mix(bright, rock*(.8 + .5*mot2), dark*.9);
  col = mix(col, rock*1.5, msst(.12, .45, slope)*.55);
  col = mix(col, rock*1.3, vf.y*.5);
  col *= 1. + .28*(vnoise(up*2300.) - .5)*air(1.5, pxKm) + .22*(vnoise(up*17000.) - .5)*air(.2, pxKm);
  if (${MBK} < 3) return vec4(col, 0.);
  float cap = capNorth(up), tr = spiralTrough(up), colat = degrees(acos(clamp(up.y, -1., 1.)));
  float frost = cap*(1. - .55*tr), fringe = msst(.2, .8, fbm(up*60., 4.))*(1. - msst(11., 17., colat))*.5;
  float south = 1. - msst(2.5, 4.5, 180. - colat + 1.5*(vnoise(up*50.) - .5));
  float ice = clamp(max(max(frost, fringe), south*.9), 0., 1.);
  col = mix(col, vec3(.80, .74, .72), ice);
  return vec4(col, ice);
}`;

const SHADE = /* glsl */ `
const float KSUN = 1.25, HM = 11.;
float msst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
vec3 shadeSurface(vec3 up, vec3 N, float h, float slope, float aux, vec3 L, vec3 V, vec3 P){
  vec3 alb = gBaked.rgb; float ice = gBaked.a;
  float ndl = max(dot(N, L), 0.), ndlg = dot(up, L), mu = max(dot(N, V), .03), sunLit = msst(-.03, .06, ndlg);
  float dif = mix(ndl, 2.*ndl/(ndl + mu), .3)*sunLit;
  vec3 Tsun = exp(-vec3(.20, .30, .43)/max(ndlg, .08));
  vec3 sky = vec3(.55, .40, .27)*.10*msst(-.3, .4, ndlg)*(.5 + .5*dot(N, up));
  vec3 col = alb*(Tsun*dif*KSUN + sky);
  vec3 R = reflect(-L, up); col += ice*vec3(.9, .85, .8)*pow(max(dot(R, V), 0.), 40.)*.08*sunLit;
  vec3 ro = cameraPosition; float dist = length(P - ro);
  float hg = max(length(P) - uR, 0.), hc = max(length(ro) - uR, 0.);
  float am = abs(hc - hg) > .2*HM ? dist*(exp(-hg/HM) - exp(-hc/HM))/(hc - hg) : dist/HM*exp(-hg/HM);
  float tau = .16*min(am, 30.);
  col = col*exp(-tau*vec3(.55, .80, 1.15)) + vec3(.58, .40, .24)*KSUN*.22*msst(-.25, .55, ndlg)*(1. - exp(-tau));
  return col;
}`;

export function createMarsSource(): SurfaceSource {
  const MIN = 'vec4 bakeAlbedo(vec3 p, float h, float slope, float aux, float pxKm){ return vec4(.5, .3, .2, 0.); }';
  const bake = MBK === -1 ? MIN : MBK === -2 ? `${COMMON}\n${MIN}` : MBK === -3 ? `${COMMON}\n${gauss(MARS_DARK, 'darkRegions')}\n${gauss(MARS_BRIGHT, 'brightRegions')}\n${MIN}` : BAKE;
  return { reliefKm: MARS_RELIEF_KM, octaves: (l) => l + 6, elevGlsl: ELEV, bakeGlsl: bake, shadeGlsl: SHADE };
}

export interface MarsLook { atmosphere: THREE.Mesh; dispose(): void }
const SHELL_VERT = /* glsl */ `varying vec3 vWorld; void main(){ vWorld = position; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.); }`;

/** Thin pale-butterscotch limb haze: additive back-face shell, only for rays that miss the planet (the surface shader carries its own haze). */
export function createMarsLook(radiusKm: number, sun: THREE.IUniform): MarsLook {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERT, uniforms: { uSun: sun, uR: { value: radiusKm } }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    fragmentShader: `precision highp float; uniform vec3 uSun; uniform float uR; varying vec3 vWorld;
void main(){
  vec3 ro = cameraPosition, rd = normalize(vWorld - ro), L = normalize(uSun);
  float b = dot(ro, rd), dd = b*b - (dot(ro, ro) - uR*uR);
  if (dd > 0. && -b - sqrt(dd) > 0.) discard;
  float tm = max(-b, 0.); vec3 q = ro + rd*tm; float hc = max(length(q) - uR, 0.);
  float tau = .3*.25*sqrt(6.2831853*(uR + hc)/11.)*exp(-hc/11.);
  float lit = smoothstep(-.2, .5, dot(normalize(q), L));
  vec3 c = vec3(.58, .40, .24)*1.25*.45*lit*(1. - exp(-tau));
  gl_FragColor = vec4(pow(1. - exp(-c*1.2), vec3(1./2.2)), 1.);
}`,
  });
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(radiusKm + 80, 128, 96), mat); atmosphere.renderOrder = 2; atmosphere.frustumCulled = false;
  return { atmosphere, dispose() { mat.dispose(); atmosphere.geometry.dispose(); } };
}
