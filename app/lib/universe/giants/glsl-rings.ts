/**
 * GLSL for Saturn's rings (stage 2.2, dev only): a flat disc whose fragment shader reads the radial profile (optical depth, particle albedo,
 * dust fraction, structure strength; two half-float textures with mip chains), adds procedural fine structure and density waves that fade
 * with the pixel footprint, and shades with the standard single-scattering thin-layer formulas plus a multiple-scattering boost:
 *   reflected (viewer and sun on the same side of the ring plane):  I/F = w P/4 * mu0/(mu0+mu) * (1 - exp(-tau (1/mu0 + 1/mu)))
 *   transmitted (opposite sides):                                    I/F = w P/4 * mu0/(mu0-mu) * (exp(-tau/mu0) - exp(-tau/mu))
 * (Chandrasekhar 1950; Cuzzi et al. 1984 for the ring case). mu0 and mu are the cosines of the sun and the viewer to the ring normal, w the
 * single-scattering albedo of the particles, P the phase function (a backscattering particle lobe with an opposition surge, and a strongly
 * forward-scattering dust lobe blended in by the dust fraction: that is what makes the C ring and the Cassini division glow when backlit).
 * The planet's shadow on the rings is a cylinder with a small penumbra. The edge-on view keeps a thin visible line by lifting the disc by a
 * tiny render-only tilt in the vertex shader while shading with the true geometry.
 */
import { NOISE_GLSL } from '../glsl';

export const RING_VERT = /* glsl */ `varying vec3 vPos; uniform vec3 uCamT; uniform float uMinTilt;
void main(){
  vPos = position; vec3 P = position;
  vec3 vc = normalize(uCamT); float m = uMinTilt, sg = vc.y < 0. ? -1. : 1.;
  if (abs(vc.y) < m){ vec3 w = normalize(vec3(-vc.x, 0., -vc.z) + vec3(1e-5, 0., 0.)); P.y += sg*(m - abs(vc.y))*dot(P, w); }
  gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(P, 1.);
}`;

export const RING_FRAG = /* glsl */ `precision highp float; precision highp sampler2D;
varying vec3 vPos;
${NOISE_GLSL}
#define PIc 3.14159265
uniform sampler2D tRingA; uniform sampler2D tRingB;
uniform vec3 uCamT, uSunT;
uniform vec4 uRingKm;     // x inner, y outer (km), z planet equatorial radius (km), w flattening factor (1 - f)
uniform float uExposure, uFade, uGain, uFine, uSunAng;   // uSunAng: angular radius of the sun's disc (rad)
uniform vec4 uWaveA[NWAVE];  // r (km), wavelength at the start (km), amplitude, extent (km)
uniform vec4 uWaveB[NWAVE];  // arm number, phase, 0, 0
float hgN(float c, float g){ float g2 = g*g; return (1. - g2)/pow(max(1. + g2 - 2.*g*c, 1e-4), 1.5); }
vec3 display(vec3 c){ return pow(1. - exp(-c), vec3(1./2.2)); }
float n1(float x){ float i = floor(x), f = x - i; f = f*f*(3. - 2.*f); return mix(hash13(vec3(i, 1.7, 3.1)), hash13(vec3(i + 1., 1.7, 3.1)), f); }

/** Fraction of the sun that reaches the ring point P (ring frame, planet radii): the shadow of the oblate planet is a cylinder along the sun direction.
 *  In "sphere space" (y divided by 1 - flattening) the planet is the unit sphere and the sun direction is mapped the same way, so the shadow is the set of
 *  points whose line towards the sun passes within 1 of the centre. The penumbra half-width is the sun's angular radius times the distance to the
 *  planet along that line (that is how a finite disc softens a shadow edge), plus half a pixel so the edge does not alias. */
float planetShadow(vec3 P){
  float fl = uRingKm.w;
  vec3 Ps = vec3(P.x, P.y/fl, P.z), Ss = vec3(uSunT.x, uSunT.y/fl, uSunT.z);
  Ss /= length(Ss);
  float s = -dot(Ps, Ss);                      // distance along the sun line to the point of closest approach to the planet's centre
  float d = length(Ps + Ss*s);                 // closest-approach distance
  float w = max(s*uSunAng, 0.) + .5*fwidth(d) + 1e-5;
  return s <= 0. ? 1. : smoothstep(1. - w, 1. + w, d);
}

void main(){
  vec3 P = vPos;
  float rho = length(P.xz), rKm = rho*uRingKm.z;
  float u = (rKm - uRingKm.x)/(uRingKm.y - uRingKm.x);
  if (u < 0. || u > 1.) discard;
  vec4 A = texture2D(tRingA, vec2(u, .5)), B = texture2D(tRingB, vec2(u, .5));
  float fpKm = length(vec2(dFdx(rKm), dFdy(rKm)));
  float tau = A.a, str = B.g;
  float th = atan(P.z, P.x);

  // fine radial structure (the table already holds everything wider than about 60 km); each octave fades in only where a pixel is narrower than it
  float f1 = 1. - smoothstep(.15*30., .9*30., fpKm), f2 = 1. - smoothstep(.15*9., .9*9., fpKm), f3 = 1. - smoothstep(.15*2.6, .9*2.6, fpKm);
  float rn = (n1(rKm/30.) - .5)*f1*.9 + (n1(rKm/9. + 17.) - .5)*f2*.8 + (n1(rKm/2.6 + 41.) - .5)*f3*.7;
  tau *= exp(str*rn*1.6*uFine);
  // density waves
  float wmod = 0.;
  for (int i = 0; i < NWAVE; i++){
    vec4 W = uWaveA[i], M = uWaveB[i];
    float d = rKm - W.x;
    if (d > 0. && d < 4.*W.w){
      float lam = W.y/(1. + d/W.w);
      float vis = 1. - smoothstep(.25*lam, .9*lam, fpKm);
      float ph = 2.*PIc/W.y*(d + d*d/(2.*W.w)) - M.x*th + M.y;
      wmod += W.z*cos(ph)*exp(-d/W.w)*smoothstep(0., W.y, d)*vis*uFine;
    }
  }
  tau *= max(1. + wmod, .05);

  vec3 Ls = uSunT, vv = normalize(uCamT - P);
  float mu0 = max(abs(Ls.y), .01), mu = max(abs(vv.y), .02);
  bool same = Ls.y*vv.y > 0.;
  float cosT = -dot(Ls, vv);
  float dust = B.r;
  float Pp = .62*hgN(cosT, -.34) + .38*hgN(cosT, .42) + .55*exp(-(1. + cosT)/.012);
  float Pd = .75*hgN(cosT, .78) + .25;
  float Ph = mix(Pp, Pd, dust);
  vec3 w = A.rgb;
  vec3 I;
  float tauE = tau;
  if (same){
    float refl = mu0/(mu0 + mu)*(1. - exp(-tauE*(1./mu0 + 1./mu)));
    I = w*Ph*.25*refl*(1. + 1.1*(1. - exp(-tauE))*dot(w, vec3(.3333)));
  } else {
    float tr = abs(mu0 - mu) < 1e-3 ? (tauE/mu0)*exp(-tauE/mu0) : mu0/(mu0 - mu)*(exp(-tauE/mu0) - exp(-tauE/mu));
    // direct transmission plus the diffuse light that leaks through (the second part only matters for thick rings: it decays slowly with tau, which is what
    // keeps the middle of the B ring a dark brown instead of black on its unlit face)
    I = w*Ph*.25*tr + w*(.05*exp(-tauE/(2.*mu)) + .035*smoothstep(1., 3., tauE)*exp(-.4*tauE))*(1. - exp(-tauE/mu0));
  }
  // grain: speckle visible only at very close range
  float fg = 1. - smoothstep(.12, .6, fpKm);
  if (fg > 0.){ float g = vnoise(vec3(P.xz*uRingKm.z/.7, 3.3)) - .5; I *= 1. + fg*.5*g; }
  float sh = planetShadow(P);
  float alpha = 1. - exp(-tauE/mu);
  gl_FragColor = vec4(display(I*sh*uGain*uExposure)*uFade, alpha*uFade);
}`;
