/**
 * F4 experiment (prototype): how good is surface relief from a baked 8-bit height, against an analytic reference?
 *
 * The terrain is a sum of six sine waves on the sphere, so its height AND its exact gradient are known in closed form. Four normals
 * are rendered into float targets and compared pixel by pixel:
 *   REF  exact: N = normalize(P - k * tangentialGradient)
 *   A    the shipping method: the baked height (alpha of an RGBA8 cube) differentiated with dFdx/dFdy (`perturb`)
 *   B    height taps: the same baked 8-bit height sampled at +-1 texel along two tangents (3 extra cube reads), central differences
 *   C    a second baked cube holding the tangent gradient in two 8-bit channels, computed at bake time by finite differences of the
 *        float height (what production would do with noise), sampled with linear filtering
 * Errors are reported as the angle between normals and as the error of N.L in 8-bit levels for a low sun, where banding shows most.
 */
import * as THREE from 'three';
import { CUBE_GLSL } from '../glsl';
import { ProtoMap } from './maps';

const WAVES = /* glsl */ `
const vec3 WD[6] = vec3[6](normalize(vec3(.8, .3, .5)), normalize(vec3(-.4, .7, .6)), normalize(vec3(.2, -.6, .8)), normalize(vec3(-.7, -.2, .4)), normalize(vec3(.5, .8, -.3)), normalize(vec3(-.3, .1, -.9)));
const float WF[6] = float[6](8., 14., 23., 33., 46., 60.);
const float WA[6] = float[6](.34, .25, .18, .12, .07, .04);
const float WP[6] = float[6](.3, 2.1, 4.0, 1.2, 5.2, 3.3);
uniform float uAmp;
float H(vec3 p){ float s = 0.; for (int i = 0; i < 6; i++) s += WA[i]*sin(WF[i]*dot(WD[i], p) + WP[i]); return uAmp*s; }
vec3 gradH(vec3 p){ vec3 g = vec3(0.); for (int i = 0; i < 6; i++) g += WA[i]*WF[i]*cos(WF[i]*dot(WD[i], p) + WP[i])*WD[i]; g *= uAmp; return g - dot(g, p)*p; }
void basis(vec3 p, out vec3 t, out vec3 b){ vec3 up = abs(p.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.); t = normalize(cross(p, up)); b = cross(p, t); }
`;

const BAKE_HEAD = /* glsl */ `precision highp float; varying vec2 vUv; uniform float uFace; uniform float uOct; ${CUBE_GLSL}\n${WAVES}`;
/** height: 0.5 + H, rounded to 8 bits exactly as the real bake would store it */
export const F4_HEIGHT_BAKE = `${BAKE_HEAD}
void main(){ vec3 p = cubeDir(uFace, vUv); gl_FragColor = vec4(0., 0., 0., clamp(.5 + H(p), 0., 1.)); }`;
/** tangent gradient by finite differences of the float height (not the analytic gradient), scaled into 8 bits */
export const F4_GRAD_BAKE = `${BAKE_HEAD}
uniform float uGmax;
void main(){
  vec3 p = cubeDir(uFace, vUv), t, b; basis(p, t, b);
  float e = .0015;
  float gx = (H(normalize(p + e*t)) - H(normalize(p - e*t)))/(2.*e), gy = (H(normalize(p + e*b)) - H(normalize(p - e*b)))/(2.*e);
  gl_FragColor = vec4(clamp(vec2(gx, gy)/uGmax*.5 + .5, 0., 1.), 0., 1.);
}`;

const VERT = /* glsl */ `varying vec3 vP; varying vec3 vW; void main(){ vP = position; vW = (modelMatrix*vec4(position, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position, 1.); }`;
const FRAG = /* glsl */ `precision highp float; precision highp samplerCube; varying vec3 vP; varying vec3 vW;
uniform samplerCube uHt; uniform samplerCube uGr; uniform float uK; uniform float uTap; uniform float uGmax;
${WAVES}
vec3 perturb(vec3 N, vec3 P, float h, float k){
  vec3 dpx = dFdx(P), dpy = dFdy(P); float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det)*(dhx*r1 + dhy*r2); return normalize(abs(det)*N - k*g);
}
float ht(vec3 p){ return textureCube(uHt, p).a - .5; }
void main(){
  vec3 P = normalize(vP), t, b; basis(P, t, b);
  vec3 N;
  #if MODE == 4
    N = P;
  #elif MODE == 0
    N = normalize(P - uK*gradH(P));
  #elif MODE == 1
    N = perturb(P, vW, ht(P), uK);
  #elif MODE == 2
    float gx = (ht(normalize(P + uTap*t)) - ht(normalize(P - uTap*t)))/(2.*uTap), gy = (ht(normalize(P + uTap*b)) - ht(normalize(P - uTap*b)))/(2.*uTap);
    N = normalize(P - uK*(gx*t + gy*b));
  #else
    vec2 g = (textureCube(uGr, P).rg*2. - 1.)*uGmax;
    N = normalize(P - uK*(g.x*t + g.y*b));
  #endif
  gl_FragColor = vec4(N, 1.);
}`;

export interface F4Case { res: number; contrast: 'high' | 'low'; k: number; regime: 'magnified' | 'minified' }
export interface F4Row extends F4Case {
  method: 'A derivative' | 'B taps' | 'C baked gradient';
  pixels: number; refTiltDegMean: number;
  angleDeg: { p50: number; p95: number; max: number };
  lumLevels: { p50: number; p95: number; max: number; over2: number };
}

const pct = (a: number[], f: number) => { if (!a.length) return 0; const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(f*s.length))]; };

export function runF4(renderer: THREE.WebGLRenderer, cases: F4Case[]): F4Row[] {
  const out: F4Row[] = [];
  const waveSum = [.34, .25, .18, .12, .07, .04].reduce((a, v, i) => a + v*[8, 14, 23, 33, 46, 60][i], 0);
  for (const c of cases) {
    const amp = c.contrast === 'high' ? 0.25 : 0.03;
    const gmax = amp*waveSum*1.05;
    const ht = new ProtoMap(renderer, F4_HEIGHT_BAKE, { uAmp: { value: amp } }, [c.res], 1);
    const gr = new ProtoMap(renderer, F4_GRAD_BAKE, { uAmp: { value: amp }, uGmax: { value: gmax } }, [c.res], 1);
    while (!ht.complete) ht.step(6);
    while (!gr.complete) gr.step(6);
    const size = c.regime === 'magnified' ? 768 : 384, dist = c.regime === 'magnified' ? 1.6 : 6;
    const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 50); cam.position.set(0, 0, dist); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const geo = new THREE.SphereGeometry(1, 192, 128);
    const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    const texel = (Math.PI/2)/c.res;
    const nrm: Float32Array[] = [];
    for (const mode of [0, 1, 2, 3, 4]) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, defines: { MODE: mode },
        uniforms: { uHt: { value: ht.texture }, uGr: { value: gr.texture }, uK: { value: c.k }, uTap: { value: texel }, uGmax: { value: gmax }, uAmp: { value: amp } },
      });
      const scene = new THREE.Scene(); scene.add(new THREE.Mesh(geo, mat));
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null);
      const buf = new Float32Array(size*size*4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf); nrm.push(buf);
      mat.dispose();
    }
    const L = new THREE.Vector3(.94, .1, .33).normalize();
    const names = ['A derivative', 'B taps', 'C baked gradient'] as const;
    const Pn = nrm[4];
    for (let m = 1; m < 4; m++) {
      const ang: number[] = [], lum: number[] = [], tilt: number[] = [];
      for (let i = 0; i < size*size; i++) {
        const o = i*4;
        if (nrm[0][o + 3] < .5) continue;
        const pxv = Pn[o], pyv = Pn[o + 1], pzv = Pn[o + 2];
        if (Math.abs(pyv) > .85 || pzv < .35) continue; // the tangent basis switches near the poles; the rim is grazing
        const rx = nrm[0][o], ry = nrm[0][o + 1], rz = nrm[0][o + 2];
        const ax = nrm[m][o], ay = nrm[m][o + 1], az = nrm[m][o + 2];
        const lr = Math.hypot(rx, ry, rz), la = Math.hypot(ax, ay, az);
        if (!isFinite(la) || la < .5) continue;
        ang.push(Math.acos(Math.min(1, (rx*ax + ry*ay + rz*az)/(lr*la)))*180/Math.PI);
        tilt.push(Math.acos(Math.min(1, (rx*pxv + ry*pyv + rz*pzv)/lr))*180/Math.PI);
        lum.push(Math.abs(Math.max(0, (ax*L.x + ay*L.y + az*L.z)/la) - Math.max(0, (rx*L.x + ry*L.y + rz*L.z)/lr))*255);
      }
      out.push({
        ...c, method: names[m - 1], pixels: ang.length, refTiltDegMean: +(tilt.reduce((a, v) => a + v, 0)/Math.max(1, tilt.length)).toFixed(2),
        angleDeg: { p50: +pct(ang, .5).toFixed(3), p95: +pct(ang, .95).toFixed(3), max: +pct(ang, 1).toFixed(3) },
        lumLevels: { p50: +pct(lum, .5).toFixed(2), p95: +pct(lum, .95).toFixed(2), max: +pct(lum, 1).toFixed(2), over2: +(lum.filter((v) => v >= 2).length/Math.max(1, lum.length)).toFixed(4) },
      });
    }
    rt.dispose(); geo.dispose(); ht.dispose(); gr.dispose();
  }
  return out;
}
