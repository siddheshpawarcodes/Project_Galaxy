import * as THREE from 'three';
import { atmosphere, makePlanet, type BodyHandle } from './planets';

/**
 * Uranus (Contact): a pale turquoise ice giant with soft white cloud streaks and wide, finely grooved silver rings.
 *
 * Everything is drawn by shaders: there is no picture and no baked map, so (unlike the other planets) it is ready
 * immediately and needs nothing from the texture worker. The rings and the planet shadow each other, and the
 * streaks follow the planet's equator, which is also the plane of the rings.
 */

/** Ring edges, in planet radii. */
const IN = 1.28;
const OUT = 2.35;

/** Tilt of the whole system: roll on screen (so the rings run diagonally) and tip towards the camera (how open they look). */
const ROLL = 0.38;
const TIP = 0.47;

const NOISE_GLSL = `
  float hash(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
  float vn(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

/**
 * How dense the rings are at distance r (in planet radii). Shared by the ring shader (what you see) and the planet
 * shader (the shadow the rings cast on it). `medK` / `fineK` fade the groove patterns out where they would be
 * smaller than a pixel, which would otherwise shimmer.
 */
const RING_GLSL = `
  float h1(float x){ return fract(sin(x*12.9898)*43758.5453); }
  // Random value per band, with softened band edges (about a fifth of the band) so they antialias without MSAA.
  float band(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), smoothstep(.4, .6, f)); }
  float ringDens(float r, float medK, float fineK){
    float u = (r - ${IN.toFixed(3)}) / ${(OUT - IN).toFixed(3)};
    float zone = .5 + .5*sin(u*15. + 1.6*sin(u*4.7) + .6);               // broad light and dark zones
    float med = mix(.5, band(r*34. + 3.), medK);                         // bands a few pixels wide
    float fine = mix(.5, band(r*140. + 11.), fineK);                     // the fine grooves
    float d = (.4 + .6*zone) * (.3 + .9*med) * (.45 + .75*fine);
    d *= 1. - .97*smoothstep(.013, .0, abs(u - .19));                    // dark gaps
    d *= 1. - .90*smoothstep(.022, .0, abs(u - .46));
    d *= 1. - .96*smoothstep(.014, .0, abs(u - .63));
    d *= 1. - .85*smoothstep(.028, .0, abs(u - .83));
    d *= smoothstep(0., .035, u) * smoothstep(1., .94, u);               // soft inner and outer edges
    return clamp(d, 0., 1.);
  }
`;

export function createUranus(LIGHT: THREE.Vector3) {
  const lightT = new THREE.Vector3(0, 1, 0); // sunlight as seen from the planet's tilted frame (for the ring shadow)
  const lightL = new THREE.Vector3(0, 0, 1); // sunlight as seen from the ring's own frame (for the planet's shadow)

  const mat = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uLightT: { value: lightT }, uFade: { value: 0 }, uTime: { value: 0 }, uSpin: { value: 0 } },
    vertexShader: `
      varying vec3 vPos; varying vec3 vV; varying vec3 vNv;
      void main(){
        vPos = position;
        vec4 mv = modelViewMatrix*vec4(position,1.0);
        vV = normalize(-mv.xyz);
        vNv = normalize(normalMatrix*normal);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec3 vNv;
      uniform vec3 uLight, uLightT; uniform float uFade, uTime, uSpin;
      ${NOISE_GLSL}
      ${RING_GLSL}
      void main(){
        vec3 N = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec3 q = normalize(vPos);
        float lat = q.y;                                                   // the spin axis is the model's Y axis
        float foot = length(fwidth(vPos));                                 // how big one pixel is on the sphere

        // Cloud field. The bands drift a little against each other (bounded, so it never smears out), and the
        // streaks are noise stretched along the equator and warped so they curl.
        float ang = .22*sin(uTime*.025 + lat*5.);
        float cs = cos(ang), sn = sin(ang);
        vec3 p = vec3(q.x*cs + q.z*sn, q.y, -q.x*sn + q.z*cs);
        float w1 = vn(p*2.3 + 4.1), w2 = vn(p*4.7 + 9.3);
        float by = lat + .055*(w1 - .5) + .025*(w2 - .5);
        float belt  = .5 + .5*sin(by*7.0 + 1.1);
        float belt2 = .5 + .5*sin(by*17. + 2.3 + 2.*w1);
        float s1 = vn(vec3(p.x*1.7 + w1*1.4, by*22., p.z*1.7 + w2*1.4));
        float s2 = vn(vec3(p.x*3.4 + w2*2.0, by*52., p.z*3.4 - w1*1.2));
        s1 = mix(.5, s1, 1. - smoothstep(.006, .016, foot));               // fine streaks only once the planet is big
        s2 = mix(.5, s2, 1. - smoothstep(.0025, .007, foot));
        float streak = s1*.65 + s2*.35;

        // Saturated on purpose: the soft tone-mapping at the end pulls colours towards grey.
        vec3 deep  = vec3(.07, .42, .62);
        vec3 mid   = vec3(.20, .78, .92);
        vec3 light = vec3(.58, .93, 1.0);
        vec3 white = vec3(.58, .97, 1.0);                                   // cyan-white, so streaks never turn warm next to the turquoise
        vec3 col = mix(deep, mid, smoothstep(.1, .8, belt*.7 + belt2*.3 + (streak - .5)*.3));
        col = mix(col, light, smoothstep(.42, .88, streak) * .6 * (.4 + .6*belt));
        float cirrus = smoothstep(.56, .82, streak) * smoothstep(.15, .65, .4*belt + .6*belt2);
        col = mix(col, white, cirrus*.9);
        col = mix(col, light, smoothstep(.62, .97, abs(lat)) * .45);       // brighter polar haze

        // The rings shadow the planet: follow the ray towards the sun, see whether it crosses the ring plane.
        vec3 P = vec3(cos(uSpin)*vPos.x + sin(uSpin)*vPos.z, vPos.y, -sin(uSpin)*vPos.x + cos(uSpin)*vPos.z);
        vec3 LT = normalize(uLightT);
        float rs = 0.;
        if (abs(LT.y) > .02) {
          float t = -P.y / LT.y;
          if (t > 0.) rs = ringDens(length((P + t*LT).xz), 0., 0.);
        }

        float d = dot(N, L);
        float diff = smoothstep(-.5, .8, d);                               // a wide, soft terminator: no hard dark side
        float limb = .62 + .38*pow(max(dot(N, V), 0.), .55);               // gas planets darken towards the edge
        vec3 lit = col * limb * (.14 + diff*1.5) * (1. - .8*rs);
        float rim = pow(1. - max(dot(N, V), 0.), 3.);
        lit += vec3(.45, .85, 1.) * rim * (.1 + .9*smoothstep(-.3, .8, d));
        lit = 1. - exp(-lit);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true,
  });
  const atmo = atmosphere(LIGHT, [0.4, 0.82, 1.0], 0.85);
  const p = makePlanet(mat, atmo, ROLL, TIP);

  // Rings: a flat disc whose pattern depends only on the distance from the centre.
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 0 }, uLightL: { value: lightL } },
    vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; uniform float uFade; uniform vec3 uLightL;
      ${RING_GLSL}
      void main(){
        float r = length(vPos.xy);
        float fw = fwidth(r);
        float d = ringDens(r, 1. - smoothstep(.3, .8, fw*34.), 1. - smoothstep(.3, .8, fw*140.));
        float u = (r - ${IN.toFixed(3)}) / ${(OUT - IN).toFixed(3)};
        // silvery with a cool blue cast: greyer near the planet, brighter towards the outer edge
        vec3 col = mix(vec3(.46, .60, .70), vec3(.88, .96, 1.), clamp(.2 + .7*d + .2*u, 0., 1.));
        // the planet casts a shadow on its own rings
        vec3 l = normalize(uLightL);
        float b = dot(vPos, l), c = dot(vPos, vPos) - 1., disc = b*b - c;
        float shadow = (b < 0. && disc > 0.) ? smoothstep(0., .1, sqrt(disc)) : 0.;
        float lit = (.3 + .85*abs(l.z)) * (1. - .88*shadow);
        gl_FragColor = vec4(col*lit, d*.92*uFade);
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(IN, OUT, 192, 1), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  p.tilt.add(ring);

  const q = new THREE.Quaternion();
  const TAU = Math.PI * 2;
  return {
    root: p.root,
    textures: [] as THREE.Texture[], // nothing to upload: no maps
    ready: () => true,
    setFade(f: number) {
      mat.uniforms.uFade.value = f;
      atmo.uniforms.uFade.value = f;
      ringMat.uniforms.uFade.value = f;
    },
    tick(dt, el, spin, dy, mx, my) {
      // Uranus spins backwards compared with the other planets.
      p.move(dt, -spin * 0.7, -dy, mx, my);
      mat.uniforms.uTime.value = el;
      mat.uniforms.uSpin.value = p.mesh.rotation.y % TAU;
      p.tilt.getWorldQuaternion(q).invert();
      lightT.copy(LIGHT).applyQuaternion(q);
      ring.getWorldQuaternion(q).invert();
      lightL.copy(LIGHT).applyQuaternion(q);
    },
  } satisfies BodyHandle;
}
