/**
 * GLSL for how a baked gas giant looks (stage 2.2, dev only): the precomputed atmosphere (Hillaire-style transmittance table), the
 * cloud deck with Minnaert lighting and terminator wrap, a close-range detail layer, the ring shadow, and one ray march through the thin
 * atmosphere shell that produces limb darkening, the blue-grey limb haze and the bright thin halo outside the disc.
 *
 * Geometry: everything is in the planet's BODY frame (the frame that spins and tilts with it), in units of the planet's equatorial radius.
 * The planet is an oblate spheroid: "sphere space" is the unit sphere that the solver and the albedo cube live on (its latitude is the
 * parametric latitude, see `sphereLat` in tables.ts); "true space" has y scaled by (1 - f). The shell mesh is a sphere whose vertices are
 * squashed in the vertex shader; rays are marched in sphere space, normals and light directions are evaluated in true space.
 */
import { NOISE_GLSL } from '../glsl';
import { EA_GLSL } from './glsl-fluid';

/** Shared atmosphere definitions: extinction by altitude and the transmittance table addressing. Units: planet radii; h = altitude above the deck. */
export const ATM_COMMON = /* glsl */ `
uniform vec3 uKR;      // Rayleigh extinction at the deck, per colour, per planet radius (vertical optical depth / scale height)
uniform vec3 uKAbs;    // absorber (methane) extinction at the deck
uniform float uKH;     // haze extinction at the deck (grey)
uniform float uHsR, uHsH; // scale heights (planet radii) of the gas and of the haze
uniform float uHa;     // shell thickness (planet radii)
vec3 extAt(float h){ return (uKR + uKAbs)*exp(-h/uHsR) + vec3(uKH*exp(-h/uHsH)); }
/** Bruneton / Hillaire addressing of the transmittance table: r radius (1 = deck), mu cosine to the local vertical. */
vec2 lutUV(float r, float mu){
  float Ra = 1. + uHa, H = sqrt(Ra*Ra - 1.), rho = sqrt(max(r*r - 1., 0.));
  float disc = r*r*(mu*mu - 1.) + Ra*Ra;
  float d = max(0., -r*mu + sqrt(max(disc, 0.)));
  float dmin = Ra - r, dmax = rho + H;
  return vec2(clamp((d - dmin)/(dmax - dmin), 0., 1.), clamp(rho/H, 0., 1.));
}
`;

/** Builds the transmittance table (256 x 64, RGBA half float): transmittance from altitude r along direction mu to the top of the shell. */
export const ATM_TRANS_FRAG = /* glsl */ `precision highp float; varying vec2 vUv;
${ATM_COMMON}
void main(){
  float Ra = 1. + uHa, H = sqrt(Ra*Ra - 1.), rho = H*vUv.y, r = sqrt(rho*rho + 1.);
  float dmin = Ra - r, dmax = rho + H, d = dmin + vUv.x*(dmax - dmin);
  float mu = d < 1e-7 ? 1. : clamp((H*H - rho*rho - d*d)/(2.*r*d), -1., 1.);
  // march from (r, mu) to the top of the shell; the closest-approach form keeps the grazing rays well conditioned
  vec2 ro = vec2(0., r), rd = vec2(sqrt(max(1. - mu*mu, 0.)), mu);
  float len = d;
  vec3 od = vec3(0.);
  const int N = 96;
  float dt = len/float(N);
  for (int i = 0; i < N; i++){
    float t = (float(i) + .5)*dt;
    vec2 p = ro + rd*t;
    // altitude from the radius, written to avoid cancellation: |p| - 1 = (|p|^2 - 1)/(|p| + 1)
    float r2 = dot(p, p), h = (r2 - 1.)/(sqrt(r2) + 1.);
    od += extAt(max(h, 0.))*dt;
  }
  gl_FragColor = vec4(exp(-od), 1.);
}`;

/** Planet-body shell: one mesh covers the disc and the halo; the fragment ray marches the shell and shades the deck where the ray hits it. */
export const BODY_VERT = /* glsl */ `varying vec3 vP; uniform float uFlat;
void main(){ vP = position; vec3 q = position; q.y *= uFlat; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(q, 1.); }`;

export const BODY_FRAG = /* glsl */ `precision highp float; precision highp samplerCube; precision highp sampler2D;
varying vec3 vP;
${NOISE_GLSL}
${EA_GLSL}
${ATM_COMMON}
uniform samplerCube tAlb; uniform sampler2D tTrans; uniform sampler2D tRingA;
uniform vec3 uCamS, uCamT, uSunT, uHazeW;
uniform float uFlat, uExposure, uFade, uDetail, uTexel, uMinnaert, uWrap, uHazeG, uSunE, uDebug;
uniform vec4 uRing;   // x inner radius, y outer radius (planet radii), z 1 when the planet has rings, w angular radius of the sun's disc (rad)
uniform float uRingN;  // texels of the ring table
const float PIc = 3.14159265;
float phR(float c){ return .0596831*(1. + c*c); }
float phHG(float c, float g){ float g2 = g*g; return .0795775*(1. - g2)/pow(max(1. + g2 - 2.*g*c, 1e-4), 1.5); }
vec3 display(vec3 c){ return pow(1. - exp(-c), vec3(1./2.2)); }

/** Fraction of sunlight that reaches the deck point P (true space) through the rings.
 *  The sun ray from P crosses the ring plane at radius rho, where the ring's optical depth tau sets the transmitted fraction exp(-tau/mu0). The sun is a
 *  disc, not a point: rays from its two edges cross the ring plane a distance t*a/mu0 apart (t the path length to the plane, a the sun's angular radius,
 *  mu0 the sun's elevation sine), so the shadow is the ring profile of transmittance smoothed over that width (about 100-500 km at Saturn) and, never
 *  narrower than one pixel, over the pixel's footprint. The average is taken over the transmittance (not over tau: thin rings and gaps are non-linear), with
 *  weights of a disc's projection (a semicircle). That is what makes the shadow of the rings a smooth band with crisp edges instead of aliased streaks. */
float ringShadow(vec3 P){
  if (uRing.z < .5) return 1.;
  float sy = uSunT.y, mu0 = max(abs(sy), .02);
  float t = abs(P.y)/mu0;
  vec3 Q = P + uSunT*(-P.y/(abs(sy) < 1e-3 ? 1e-3 : sy));
  float rho = length(Q.xz), fpR = fwidth(rho);
  if (sy*P.y >= 0. || abs(sy) < 1e-3) return 1.;       // the sun ray leaves the planet without crossing the ring plane
  float span = uRing.y - uRing.x;
  float uc = (rho - uRing.x)/span;
  float half_ = max(t*uRing.w/mu0, .5*fpR)/span;         // half-width of the smear in table coordinates
  if (uc < -half_ || uc > 1. + half_) return 1.;
  float lod = max(log2(max(2.*half_*uRingN/6., 1.)), 0.);
  float trs = 0., ws = 0.;
  for (int i = 0; i < 7; i++){
    float x = float(i - 3)/3., w = sqrt(max(1. - x*x, 0.)) + .15, u = uc + x*half_;
    float tau = (u < 0. || u > 1.) ? 0. : textureLod(tRingA, vec2(u, .5), lod).a;
    trs += w*exp(-tau/mu0); ws += w;
  }
  float tr = trs/ws;
  return tr + (1. - tr)*.012;                             // a little forward-scattered light gets through even the thickest ring
}

/** Fine cloud texture for magnified views: only where a screen pixel covers less than a dye texel; warped, ridged filaments. */
float detailAt(vec3 p, float fp){
  float fade = uDetail*(1. - smoothstep(.35*uTexel, 1.1*uTexel, fp));
  if (fade <= 0.) return 0.;
  vec3 e = eastOf(p), q = p*(1./(uTexel*.9));
  float wx = vnoise(q*.35 + 3.1) - .5, wy = vnoise(q*.35 + 9.7) - .5;
  q += vec3(wx, wy, wx - wy)*5.;
  float n = fbm(q + e*vnoise(q*.2)*6., 3.) - .5;
  float r = 1. - abs(2.*vnoise(q*1.7 + 1.1) - 1.);
  return fade*(n*.55 + (r - .5)*.3);
}

void main(){
  vec3 ro = uCamS, rd = normalize(vP - uCamS);
  float Ra = 1. + uHa;
  float tc = -dot(ro, rd); vec3 cp = ro + rd*tc; float d2 = dot(cp, cp);
  float hs = Ra*Ra - d2; if (hs <= 0.) discard;
  float hc = sqrt(hs), t0 = tc - hc, t1 = tc + hc;
  float hg = 1. - d2; bool hit = hg > 0.;
  float tDeck = hit ? tc - sqrt(hg) : 0.;
  if (hit) t1 = tDeck;
  vec3 Ls = uSunT;

  vec3 L = vec3(0.), thr = vec3(1.);
  float cs = dot(rd, Ls);
  float pR = phR(cs), pH = phHG(cs, uHazeG);
  for (int i = 0; i < STEPS; i++){
    float s0 = float(i)/float(STEPS), s1 = float(i + 1)/float(STEPS);
    float a = s0, b = s1;
    if (!hit){ float u0 = 2.*s0 - 1., u1 = 2.*s1 - 1.; a = .5 + .5*u0*abs(u0); b = .5 + .5*u1*abs(u1); }
    float ta = mix(t0, t1, a), tb = mix(t0, t1, b), tm = .5*(ta + tb), dt = tb - ta;
    vec3 p = ro + rd*tm; float r = length(p), h = max((r*r - 1.)/(r + 1.), 0.); vec3 up = p/r;
    float mus = dot(up, Ls);
    float hor = sqrt(max(1. - 1./(r*r), 0.));
    float vis = smoothstep(-hor - .004, -hor + .004, mus);
    vec3 sunT = texture2D(tTrans, lutUV(r, max(mus, -hor))).rgb*vis;
    vec3 ext = extAt(h);
    vec3 sR = uKR*exp(-h/uHsR), sH = uKH*exp(-h/uHsH)*uHazeW;
    vec3 S = PIc*uSunE*sunT*(sR*pR + sH*pH);
    vec3 stp = exp(-ext*dt);
    L += thr*(S - S*stp)/max(ext, vec3(1e-5));
    thr *= stp;
  }

  float alpha = 1. - dot(thr, vec3(.3333));
  if (hit){
    vec3 pd = ro + rd*tDeck;
    vec3 nT = normalize(vec3(pd.x, pd.y/uFlat, pd.z));
    vec3 Pt = vec3(pd.x, pd.y*uFlat, pd.z);
    vec3 vT = normalize(uCamT - Pt);
    float mu0 = dot(nT, Ls), mv = max(dot(nT, vT), 1e-3);
    float m0 = clamp((mu0 + uWrap)/(1. + uWrap), 0., 1.);
    vec3 alb = pow(textureCube(tAlb, eaLookup(pd)).rgb, vec3(2.2));
    float fp = length(fwidth(pd));
    alb *= exp(detailAt(pd, fp)*.38);
    float lam = pow(max(m0, 1e-4), uMinnaert)*pow(mv, uMinnaert - 1.);
    // direct sunlight through the shell; the light removed from the beam is scattered, and about half of it reaches the deck as sky light,
    // which stands in for the multiple-scattering table: it keeps the terminator from turning red
    vec3 Td = texture2D(tTrans, lutUV(1., max(mu0, .03))).rgb*smoothstep(-.12, .03, mu0);
    vec3 Ts = Td + .3*(vec3(1.) - Td);
    float sh = ringShadow(Pt);
    L *= sh;                                              // the haze above the deck is in the ring's shadow too (the shell is thin, so one value does)
    if (uDebug > 4.5){ gl_FragColor = vec4(vec3(sh), 1.); return; }
    if (uDebug > .5 && uDebug < 1.5){ gl_FragColor = vec4(vec3(lam), 1.); return; }
    if (uDebug > 1.5 && uDebug < 2.5){ gl_FragColor = vec4(Ts, 1.); return; }
    if (uDebug > 2.5 && uDebug < 3.5){ gl_FragColor = vec4(display(L*uExposure), 1.); return; }
    if (uDebug > 3.5 && uDebug < 4.5){ gl_FragColor = vec4(vec3(mu0*.5 + .5), 1.); return; }
    L += thr*alb*lam*Ts*sh*uSunE;
    alpha = 1.;
  }
  gl_FragColor = vec4(display(L*uExposure)*uFade, alpha*uFade);
}`;

/** Sphere space to true space is only the y scale; kept as a helper for the CPU side (camera and sun in the body frame). */
export const BODY_DEFAULT_STEPS = 10;
