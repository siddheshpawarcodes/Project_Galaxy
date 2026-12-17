/**
 * Procedural-fidelity prototype (NOT wired into the site): the GLSL for Earth, Jupiter and Saturn with its rings.
 * Everything is generated in code. The scientific numbers used as inputs are written next to where they are used
 * (band latitudes, spot size and position, polar hexagon, ring radii and gaps, oblateness, axial tilts).
 *
 * Architecture shown by the prototype: view-independent layers are baked once into cube maps (progressively, in strips, starting with a
 * tiny map so something appears at once); per-frame shading only samples those maps and adds cheap view-dependent effects
 * (atmosphere, clouds, glint, ring light transport, shadows). Compile-time defines switch effects off on weaker tiers.
 */
import { CUBE_GLSL, NOISE_GLSL } from '../glsl';

export const FULLSCREEN_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const BAKE_HEAD = /* glsl */ `
precision highp float;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }

varying vec2 vUv; uniform float uFace; uniform float uOct;
${NOISE_GLSL}
${CUBE_GLSL}
`;

/* ----------------------------------------------------------------------------------------------- Earth (bake) */
export const EARTH_SURF_BAKE = /* glsl */ `${BAKE_HEAD}
uniform float uSea;
void main(){
  vec3 p = cubeDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.)), alat = abs(lat);
  // Continents: domain-warped low-frequency noise; sea level (uSea) is calibrated so about 29% of the surface is land.
  vec3 q = warp(p*1.25 + vec3(2.7, .3, -1.1), .6, 3.);
  float cont = fbm(q, 4.); // fixed octaves: the geography is identical on every tier; uOct only adds finer relief and colour variation
  float rid = ridged(p*4.2 + 3.3, uOct);
  float land = cont - uSea;
  float elev = max(land, 0.)*2.2 + .22*rid*sst(0., .12, land);
  float depth = max(-land, 0.);
  // Climate: warm at the equator, cooler with altitude, moisture from noise with a wet tropics and dry subtropics.
  float temp = cos(lat)*1.05 - elev*.9 + (fbm(p*2.3 + 9., 3.) - .5)*.18;
  float moist = fbm(p*2.9 + 21.7, 4.) + .18*exp(-pow(lat/.35, 2.)) - .22*exp(-pow((alat - .5)/.14, 2.));
  float d = clamp(depth/.22, 0., 1.);
  vec3 ocean = mix(vec3(.04, .30, .42), vec3(.012, .055, .16), pow(d, .55));
  ocean = mix(vec3(.10, .48, .50), ocean, sst(0., .03, depth));
  vec3 desert = vec3(.72, .58, .36), grass = vec3(.36, .46, .18), forest = vec3(.09, .25, .10), tundra = vec3(.42, .44, .36), rock = vec3(.36, .32, .28), snow = vec3(.93, .95, .98);
  float dry = sst(.55, .35, moist);
  vec3 lc = mix(mix(grass, forest, sst(.5, .8, moist)), desert, dry*sst(.25, .6, temp));
  lc = mix(lc, tundra, sst(.45, .2, temp));
  lc = mix(lc, rock, sst(.35, .75, elev)*(.4 + .6*rid));
  lc = mix(lc, snow, clamp(sst(.2, .05, temp)*.9 + sst(.85, 1.1, elev), 0., 1.));
  vec3 col = mix(ocean, lc, sst(0., .012, land));
  float ice = sst(1.17, 1.32, alat + (fbm(p*6., 3.) - .5)*.12);
  col = mix(col, snow, ice);
  float h = land > 0. ? .5 + clamp(elev*.9, 0., .5) : .5 - clamp(depth*1.6, 0., .5);
  gl_FragColor = vec4(col, h);
}`;

export const EARTH_CLOUD_BAKE = /* glsl */ `${BAKE_HEAD}
uniform float uLo; uniform float uHi;
void main(){
  vec3 p = cubeDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.)), alat = abs(lat);
  // Weather bands: a wet band at the equator (the ITCZ), storm tracks in mid-latitudes, clear subtropics.
  vec3 q = warp(vec3(p.x, p.y*1.5, p.z)*3.4, .85, 3.);
  float n = fbm(q, 4.)*.68 + fbm(p*11. + 5.3, 3.)*.32 + (fbm(p*29. + 8.1, uOct) - .5)*.16; // shared layout on every tier, extra fine structure on higher ones
  float cov = n + .13*exp(-pow(lat/.16, 2.)) + .10*exp(-pow((alat - .85)/.25, 2.)) - .07*exp(-pow((alat - .42)/.12, 2.));
  gl_FragColor = vec4(sst(uLo, uHi, cov), fbm(p*14., 3.), 0., 1.);
}`;

/* --------------------------------------------------------------------------------------------- Jupiter (bake) */
export const JUPITER_BAKE = /* glsl */ `${BAKE_HEAD}
float belt(float lat, float c, float w){ float x = (lat - c)/w; return exp(-x*x); }
void main(){
  vec3 p = cubeDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.)), lon = atan(p.z, p.x);
  float deg = degrees(lat);
  // Zonal flow: noise stretched along longitude, thin in latitude; jets shear the belt edges.
  float tn = fbm(vec3(p.x*1.4, p.y*11., p.z*1.4)*1.3 + 4.2, uOct) - .5;
  float lt = deg + tn*5.;
  // Belts (dark) by approximate planetographic latitude: NEB +13, SEB -13.5, NTB +29.5, STB -28.5, N and S temperate +-40.
  float b = .95*belt(lt, 13., 3.6) + 1.*belt(lt, -13.5, 4.) + .55*belt(lt, 29.5, 2.4) + .6*belt(lt, -28.5, 2.4) + .45*belt(lt, 41., 3.) + .45*belt(lt, -40., 3.);
  float polar = sst(52., 72., abs(lt));
  vec3 zone = vec3(.86, .77, .62), beltc = vec3(.56, .34, .21), polarc = vec3(.40, .40, .42);
  vec3 col = mix(zone, beltc, clamp(b, 0., 1.));
  col = mix(col, polarc, polar*.8);
  float st = fbm(vec3(p.x*3., p.y*28., p.z*3.) + 11., uOct);
  col *= .82 + .36*st;
  float fest = ridged(warp(vec3(p.x*2.2, p.y*9., p.z*2.2), .7, 3.) + 3.1, uOct);
  col = mix(col, col*vec3(1.12, 1., .88), sst(.55, .9, fest)*(.3 + .7*clamp(b, 0., 1.)));
  // Great Red Spot: 22 S, about 16000 km x 12000 km (radius 69911 km) => half-width .115 rad, half-height .085 rad.
  float lon0 = .6;
  float dlon = atan(sin(lon - lon0), cos(lon - lon0));
  vec2 g = vec2(dlon*cos(lat)/.115, (lat - radians(-22.))/.085);
  float r = length(g);
  // Concentric streamlines (no angular term, so no pinch at the centre), perturbed by noise so the flow looks turbulent.
  float sp = .5 + .5*sin(r*11. + (fbm(p*26. + 1.7, 4.) - .5)*7.);
  vec3 grs = vec3(.72, .31, .20)*(.8 + .35*sp);
  col = mix(col, zone*1.08, sst(1.5, 1.1, r)*sst(.9, 1.15, r)*.6);
  col = mix(col, grs, sst(1.05, .78, r));
  // Oval BA ("Red Jr."), about 33 S, a third the size of the Great Red Spot.
  vec2 o = vec2(atan(sin(lon - lon0 - 1.9), cos(lon - lon0 - 1.9))*cos(lat)/.05, (lat - radians(-33.))/.035);
  col = mix(col, vec3(.92, .86, .78), sst(1., .6, length(o))*.9);
  gl_FragColor = vec4(col, 1.);
}`;

/* ---------------------------------------------------------------------------------------------- Saturn (bake) */
export const SATURN_BAKE = /* glsl */ `${BAKE_HEAD}
void main(){
  vec3 p = cubeDir(uFace, vUv);
  float lat = asin(clamp(p.y, -1., 1.)), lon = atan(p.z, p.x);
  float deg = degrees(lat);
  float tn = fbm(vec3(p.x*1.2, p.y*9., p.z*1.2) + 2.7, uOct) - .5;
  float lt = deg + tn*3.;
  float b = .5 + .5*sin(radians(lt)*9.);
  vec3 eq = vec3(.93, .83, .62), mid = vec3(.80, .68, .46), pol = vec3(.56, .58, .58);
  vec3 col = mix(mid, eq, b*(1. - sst(35., 65., abs(lt))*.7));
  col = mix(col, vec3(.70, .64, .52), sst(30., 55., abs(lt))*.5);
  col = mix(col, pol*vec3(.92, 1., 1.08), sst(62., 82., abs(lt))*.8);
  col *= .88 + .24*fbm(vec3(p.x*2.5, p.y*22., p.z*2.5) + 5.3, uOct);
  // North polar hexagon: vertex radius about 12 degrees of colatitude (a regular hexagon in polar projection), dark vortex at the pole.
  float a = mod(degrees(lon), 60.) - 30.;
  float hexLat = 90. - 11.8*.8660254/cos(radians(a));
  col = mix(col, vec3(.45, .52, .60)*(.85 + .3*fbm(p*18. + 2., 3.)), sst(hexLat - .7, hexLat + .7, deg)*.8);
  col = mix(col, vec3(.22, .27, .36), sst(87., 89.6, deg));
  gl_FragColor = vec4(col, 1.);
}`;

/* ------------------------------------------------------------------------------------------------- draw side */
const OUT = /* glsl */ `
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
float wrapD(float x, float w){ return clamp((x + w)/(1. + w), 0., 1.); }
vec4 finalColor(vec3 c, float a){
#if HDR_OUT
  return vec4(c, a);
#else
  return vec4(pow(1. - exp(-c*1.15), vec3(1./2.2)), a);
#endif
}
vec3 perturb(vec3 N, vec3 P, float h, float k){
  vec3 dpx = dFdx(P), dpy = dFdy(P);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det)*(dhx*r1 + dhy*r2);
  return normalize(abs(det)*N - k*g);
}
vec3 rotY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c*v.x + s*v.z, v.y, -s*v.x + c*v.z); }
`;

export const SPHERE_VERT = /* glsl */ `
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
void main(){
  vObj = position;
  vNW = normalize(transpose(inverse(mat3(modelMatrix)))*normal);
  vec4 wp = modelMatrix*vec4(position, 1.);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;

const FRAG_HEAD = /* glsl */ `precision highp float; precision highp samplerCube;
varying vec3 vObj; varying vec3 vNW; varying vec3 vPosW;
uniform vec3 uSun;
${NOISE_GLSL}
${OUT}`;

export const EARTH_SURFACE = /* glsl */ `${FRAG_HEAD}
uniform samplerCube uSurf; uniform samplerCube uCloud; uniform vec3 uSunObj; uniform float uDetail; uniform float uCloudRot;
void main(){
  vec3 P = normalize(vObj);
  vec4 s = textureCube(uSurf, P);
  vec3 alb = pow(s.rgb, vec3(2.2)); float h = s.a;
  vec3 Ng = normalize(vNW), L = normalize(uSun), V = normalize(cameraPosition - vPosW);
  vec3 N = Ng;
  float water = 1. - sst(.495, .505, h);
  #if DETAIL
    // Close-range analytic detail: the baked map runs out of resolution (about 20 km per texel at 512 px) so finer terrain is added in the shader.
    // Each octave fades out by its screen-space footprint so it never turns into pixel noise.
    float fw = length(fwidth(P));
    if (uDetail > .01){
      float w1 = 1. - sst(.12, .45, fw*420.), w2 = 1. - sst(.12, .45, fw*1900.);
      float dn = (fbm(P*420., 3.) - .5)*.6*w1 + (fbm(P*1900., 2.) - .5)*.4*w2;
      alb *= 1. + dn*.9*uDetail*(1. - water*.85);
      h += dn*.07*uDetail*(1. - water);
    }
  #endif
  #if RELIEF
    N = perturb(Ng, vPosW, h, .03*(1. - water));
  #endif
  float ndl = dot(N, L), ndlg = dot(Ng, L);
  float diff = wrapD(ndl, .08)*sst(-.04, .16, ndlg);
  float sh = 1.;
  #if CSHADOW
    vec3 Pc = rotY(normalize(P + uSunObj*(.012/max(dot(P, uSunObj), .15))), -uCloudRot);
    sh = 1. - .55*sst(.2, .7, textureCube(uCloud, Pc).r);
  #endif
  vec3 col = alb*(.012 + 1.2*diff*sh);
  float ndv = max(dot(Ng, V), 0.);
  #if OCEAN
    vec3 R = reflect(-L, N);
    float rv = max(dot(R, V), 0.);
    float spec = (.55*pow(rv, 260.) + .07*pow(rv, 22.))*water*sst(0., .2, ndlg);
    col += vec3(1., .96, .88)*spec*sh;
    col = mix(col, vec3(.35, .55, .9)*.8*diff, pow(1. - ndv, 5.)*.55*water);
  #endif
  #if NIGHT
    float night = 1. - sst(-.12, .08, ndlg);
    float lights = sst(.62, .8, fbm(P*38., 3.))*sst(.55, .75, fbm(P*9. + 4., 3.))*(1. - water)*(1. - sst(1.0, 1.25, abs(asin(P.y))));
    float cd = textureCube(uCloud, rotY(P, -uCloudRot)).r;
    col += vec3(1., .72, .38)*.9*lights*night*(1. - .8*sst(.2, .7, cd));
  #endif
  #if !SHELL
    float cl = sst(.12, .9, textureCube(uCloud, rotY(P, -uCloudRot)).r);
    // Same colour model as the cloud shell (wrapped light, warm near the terminator) so that switching tiers does not shift the planet's tones.
    vec3 sunsetC = mix(vec3(1., .55, .3), vec3(1.), sst(0., .25, ndl));
    col = mix(col, vec3(.95, .96, 1.)*sunsetC*wrapD(ndl, .25)*1.3 + vec3(.01, .015, .025), cl*.9);
  #endif
  #if VEIL
    // Lowest tier: no scattering shell, so its two visible effects are added in closed form. Airlight (sunlit sky colour seen
    // through the air column, which lengthens towards the limb) and sky reflection on water. Constants are fitted to the High tier
    // (see docs/procedural-prototype.md, tier consistency) so the three tiers show the same overall tone.
    float colm = 1./(ndv + .16);
    float sunSide = .1 + .9*sst(-.2, .45, ndlg);
    col *= exp(-colm*vec3(.10, .16, .30)*VEIL_T);
    col += vec3(.32, .60, .95)*(1. - exp(-colm*VEIL_A))*sunSide;
    col = mix(col, vec3(.35, .55, .9)*.8*diff, pow(1. - ndv, 5.)*.55*water);
  #endif
  // Thin haze towards the limb (all tiers; the scattering shell adds the glow outside the disk on the higher ones).
  col += vec3(.25, .5, 1.)*pow(1. - ndv, 4.)*.4*sst(-.1, .4, ndlg);
  gl_FragColor = finalColor(col, 1.);
}`;

export const EARTH_CLOUDS = /* glsl */ `${FRAG_HEAD}
uniform samplerCube uCloud; uniform float uDetail;
void main(){
  vec3 N = normalize(vNW), L = normalize(uSun);
  float d = textureCube(uCloud, normalize(vObj)).r;
  #if FINE
    d = clamp(d + (fbm(vObj*55., 3.) - .5)*.35*uDetail*sst(.15, .5, d), 0., 1.);
  #endif
  float a = sst(.12, .9, d);
  float ndl = dot(N, L);
  float lit = wrapD(ndl, .25);
  vec3 sunset = mix(vec3(1., .55, .3), vec3(1.), sst(0., .25, ndl));
  vec3 col = vec3(.95, .96, 1.)*sunset*lit*1.3 + vec3(.01, .015, .025);
  gl_FragColor = finalColor(col, a*.9);
}`;

/** Single-scattering atmosphere (Rayleigh + a little Mie), ray-marched in STEPS samples through a shell. */
export const ATMOSPHERE = /* glsl */ `precision highp float;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
varying vec3 vPosW; uniform vec3 uSun; uniform float uRa; uniform float uDensity;
vec2 raySphere(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), c = dot(ro, ro) - r*r, d = b*b - c; if (d < 0.) return vec2(1e9, -1e9); d = sqrt(d); return vec2(-b - d, -b + d); }
vec4 finalColor(vec3 c, float a){
#if HDR_OUT
  return vec4(c, a);
#else
  return vec4(pow(1. - exp(-c*1.15), vec3(1./2.2)), a);
#endif
}
void main(){
  vec3 ro = cameraPosition, rd = normalize(vPosW - cameraPosition);
  vec2 ta = raySphere(ro, rd, uRa);
  if (ta.y < 0.) discard;
  vec2 tp = raySphere(ro, rd, 1.);
  float t0 = max(ta.x, 0.), t1 = ta.y;
  if (tp.x > 0.) t1 = min(t1, tp.x);
  const float H = .014;
  vec3 k = vec3(.55, 1.3, 3.1)*uDensity;
  float dt = (t1 - t0)/float(STEPS);
  vec3 L = normalize(uSun);
  float mu = dot(rd, L);
  float phR = .75*(1. + mu*mu);
  float g = .76;
  float phM = 1.5*(1. - g*g)/(2. + g*g)*(1. + mu*mu)/pow(1. + g*g - 2.*g*mu, 1.5);
  vec3 sum = vec3(0.), od = vec3(0.);
  for (int i = 0; i < STEPS; i++){
    vec3 x = ro + rd*(t0 + (float(i) + .5)*dt);
    float rho = exp(-(length(x) - 1.)/H);
    od += k*rho*dt;
    float sb = dot(x, L);
    float shadow = 1.;
    if (sb < 0.) shadow = sst(.985, 1.02, sqrt(max(dot(x, x) - sb*sb, 0.)));
    float cosS = dot(normalize(x), L);
    vec3 lightOD = k*rho*H*min(1./(max(cosS, 0.) + .08), 12.);
    sum += (k*phR + vec3(.02)*phM)*rho*dt*exp(-od)*exp(-lightOD)*shadow;
  }
  gl_FragColor = finalColor(sum*2.0, 1.);
}`;

export const GAS_SURFACE = /* glsl */ `${FRAG_HEAD}
uniform samplerCube uSurf; uniform float uDetail; uniform vec3 uRingN; uniform sampler2D uRing; uniform vec2 uRingR;
void main(){
  vec3 P = normalize(vObj);
  vec3 alb = pow(textureCube(uSurf, P).rgb, vec3(2.2));
  vec3 N = normalize(vNW), L = normalize(uSun), V = normalize(cameraPosition - vPosW);
  #if FINE
    // Fine turbulence for close views; each octave fades out by its screen-space footprint (no pixel noise).
    float fw = length(fwidth(P));
    float w1 = 1. - sst(.12, .45, fw*70.), w2 = 1. - sst(.12, .45, fw*320.);
    float t1 = fbm(warp(vec3(P.x*14., P.y*70., P.z*14.), .35, 2.), 3.) - .5;
    float t2 = fbm(vec3(P.x*60., P.y*320., P.z*60.), 2.) - .5;
    alb *= 1. + (t1*w1*.55 + t2*w2*.45)*uDetail;
  #endif
  float ndl = dot(N, L), ndv = max(dot(N, V), 0.);
  float diff = wrapD(ndl, .12)*sst(-.06, .12, ndl);
  float lit = 1.;
  #if RINGSHADOW
    float mu0 = dot(L, uRingN);
    float t = -dot(vPosW, uRingN)/(abs(mu0) < .001 ? .001 : mu0);
    if (t > 0.){
      float r = length(vPosW + L*t);
      float u = (r - uRingR.x)/(uRingR.y - uRingR.x);
      if (u > 0. && u < 1.){ float tau = texture2D(uRing, vec2(u, .5)).a*3.; lit = exp(-tau/max(abs(mu0), .08)); }
    }
  #endif
  vec3 col = alb*(.012 + 1.2*diff*lit)*mix(.62, 1.05, pow(ndv, .35));
  col += vec3(.7, .75, .85)*pow(1. - ndv, 3.)*.12*sst(-.2, .4, ndl);
  gl_FragColor = finalColor(col, 1.);
}`;

export const RING_VERT = /* glsl */ `
varying vec3 vObj; varying vec3 vPosW;
void main(){ vObj = position; vec4 wp = modelMatrix*vec4(position, 1.); vPosW = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`;

/** Ring light transport: reflection on the lit side, transmission through the ring when viewed from the dark side, the planet's shadow. */
export const RING_FRAG = /* glsl */ `precision highp float;
varying vec3 vObj; varying vec3 vPosW;
uniform sampler2D uRing; uniform vec3 uSun; uniform vec3 uRingN; uniform vec2 uRingR;
${NOISE_GLSL}
${OUT}
void main(){
  float r = length(vObj.xz);
  float u = (r - uRingR.x)/(uRingR.y - uRingR.x);
  vec4 pr = texture2D(uRing, vec2(u, .5));
  float tau = pr.a*3.;
  vec3 alb = pow(pr.rgb, vec3(2.2));
  #if FINE
    float f = vnoise(vec3(r*1800., 0., 0.)) - .5;
    tau *= 1. + f*.5;
    alb *= 1. + f*.12;
  #endif
  vec3 L = normalize(uSun), V = normalize(cameraPosition - vPosW);
  float mu0 = dot(uRingN, L), muv = dot(uRingN, V);
  float a0 = max(abs(mu0), .08), av = max(abs(muv), .05);
  float alpha = 1. - exp(-tau/av);
  vec3 col;
  if (mu0*muv > 0.){
    col = alb*(1. - exp(-tau*.8/a0))*(.35 + .65*abs(mu0))*1.5;
  } else {
    col = alb*exp(-tau/a0)*.7 + alb*.05*(1. - exp(-tau));
    col += alb*pow(max(dot(V, -L), 0.), 8.)*.9*exp(-tau*.5)*(1. - exp(-tau*.35 - .1));
  }
  float b = dot(vPosW, L);
  float shadow = 1.;
  if (b < 0.) shadow = sst(.97, 1.03, sqrt(max(dot(vPosW, vPosW) - b*b, 0.)));
  col *= .02 + .98*shadow;
  if (alpha < .002) discard;
  gl_FragColor = finalColor(col, alpha);
}`;

export const SKY_VERT = /* glsl */ `attribute float aSize; attribute vec3 aColor; uniform float uPx; varying vec3 vC;
void main(){ vC = aColor; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); gl_PointSize = aSize*uPx; }`;
export const SKY_FRAG = /* glsl */ `precision highp float; varying vec3 vC;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
void main(){ float d = length(gl_PointCoord - .5)*2.; float a = sst(1., 0., d); a *= a; gl_FragColor = vec4(vC*a, a); }`;

/* -------------------------------------------------------------------------------------------- optional bloom */
export const BLOOM_BRIGHT = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform float uThr;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
void main(){ vec3 c = texture2D(tMap, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c*sst(uThr, uThr + .6, l), 1.); }`;
export const BLOOM_BLUR = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uDir;
void main(){
  vec3 s = texture2D(tMap, vUv).rgb*.227027;
  s += texture2D(tMap, vUv + uDir*1.3846).rgb*.3162 + texture2D(tMap, vUv - uDir*1.3846).rgb*.3162;
  s += texture2D(tMap, vUv + uDir*3.2308).rgb*.0703 + texture2D(tMap, vUv - uDir*3.2308).rgb*.0703;
  gl_FragColor = vec4(s, 1.);
}`;
export const BLOOM_COMPOSITE = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uAmt;
void main(){ vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb*uAmt; gl_FragColor = vec4(pow(1. - exp(-c*1.15), vec3(1./2.2)), 1.); }`;
