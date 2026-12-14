import * as THREE from 'three';

/**
 * The home screen's backdrop: a spiral galaxy that is generated, not a picture. Tens of thousands of stars are laid
 * out along two logarithmic spiral arms around a glowing bulge, over a soft procedural haze with dust lanes. It is
 * tilted like a disc seen at an angle, turns slowly, and as you scroll the camera dives towards the core, handing over
 * to the first planet.
 *
 * Nothing is downloaded, so it is ready on the first frame. It draws with its own small perspective (the maths is
 * written out in the shaders below) at the very back of the scene, so planets always sit in front of it.
 */

const PITCH = 3.08;  // how tightly the arms wind: angle = PITCH * ln(radius)
const PHASE = 0.6;   // rotates the arms; shared by the stars and the haze so they line up

/** Small seeded random generator, so the galaxy is the same every visit (and nothing calls Math.random). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStars(count: number) {
  const rand = rng(20240611);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(6.2831853 * rand());
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const data = new Float32Array(count * 3); // size, seed, brightness
  const warm = [1.0, 0.8, 0.58], cool = [0.58, 0.72, 1.0], pink = [1.0, 0.45, 0.7], white = [1, 0.96, 0.92];
  for (let i = 0; i < count; i++) {
    const kind = rand();
    let x: number, y: number, z: number, r: number;
    let c = cool;
    let size = 0.9 + rand() * 0.9;
    let bright = 0.25 + rand() * 0.45;
    if (kind < 0.17) {
      // bulge: a fuzzy warm ball
      r = Math.abs(gauss()) * 0.13;
      const th = rand() * 6.2831853;
      x = Math.cos(th) * r;
      y = Math.sin(th) * r;
      z = gauss() * 0.07;
      c = warm;
      bright *= 0.9;
    } else if (kind < 0.9) {
      // the two arms
      r = 0.07 + Math.pow(rand(), 0.62) * 0.98;
      const arm = rand() < 0.5 ? 0 : Math.PI;
      const spread = 0.16 + r * 0.42;                     // arms get fuzzier further out
      const th = arm + PITCH * Math.log(r) + PHASE + gauss() * spread;
      x = Math.cos(th) * r;
      y = Math.sin(th) * r;
      z = gauss() * (0.012 + 0.03 * Math.exp(-r * 2.4));
      const t = Math.min(r / 0.9, 1);
      c = t < 0.3 ? warm : cool;
      if (rand() < 0.045 * t) { c = pink; size *= 1.5; bright *= 1.5; } // star-forming knots
      if (rand() < 0.03) { c = white; size *= 1.4; bright *= 1.7; }
    } else {
      // a sparse halo that also gives the dive some depth
      r = 0.2 + rand() * 2.3;
      const th = rand() * 6.2831853, ph = Math.acos(2 * rand() - 1);
      x = Math.cos(th) * Math.sin(ph) * r;
      y = Math.sin(th) * Math.sin(ph) * r;
      z = Math.cos(ph) * r * 0.5;
      c = rand() < 0.5 ? white : cool;
      bright *= 0.8;
    }
    pos.set([x, y, z], i * 3);
    col.set(c, i * 3);
    data.set([size, rand(), bright], i * 3);
  }
  return { pos, col, data };
}

const VIEW_UNIFORMS = `uniform float uTau, uPhi, uD, uF, uAsp, uAlpha, uTime; uniform vec2 uC;`;

export function createGalaxy(scene: THREE.Scene) {
  const small = typeof window !== 'undefined' && (window.innerWidth < 820 || matchMedia('(pointer: coarse)').matches);
  const { pos, col, data } = buildStars(small ? 26000 : 64000);

  const view = {
    uTau: { value: 0.95 },   // tilt of the disc away from facing us
    uPhi: { value: 0 },     // turn of the disc around its axis
    uD: { value: 3 },       // camera distance from the centre
    uF: { value: 4.2 },     // focal length
    uAsp: { value: 1 },
    uAlpha: { value: 0 },
    uTime: { value: 0 },
    uC: { value: new THREE.Vector2(0.3, 0.05) }, // where the centre sits on screen (-1…1)
  };

  /* ---------- the haze: one full-screen quad that works out where each pixel meets the disc ---------- */
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { ...view, uGlow: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, .99999, 1.); }`,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      ${VIEW_UNIFORMS}
      uniform float uGlow;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
        return mix(mix(hh(i), hh(i + vec2(1., 0.)), f.x), mix(hh(i + vec2(0., 1.)), hh(i + vec2(1., 1.)), f.x), f.y);
      }
      float fb(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a*vn(p); p = p*2.03 + vec2(1.7, 9.2); a *= .5; } return s; }
      void main(){
        // pixel position relative to the galaxy centre, in screen units
        vec2 q = vec2((vUv.x*2. - 1. - uC.x)*uAsp, vUv.y*2. - 1. - uC.y);
        float ct = cos(uTau), st = sin(uTau);
        float den = uF*ct + q.y*st;
        vec3 col = vec3(.003, .005, .012);
        if (den > .03) {
          // where the ray through this pixel meets the disc, then back into the disc's own coordinates
          float b = q.y*uD/den;
          float s = uF/(uD - b*st);
          float a = q.x/s;
          float cp = cos(uPhi), sp = sin(uPhi);
          vec2 g = vec2(a*cp + b*sp, -a*sp + b*cp);
          float r = length(g);
          float ang = atan(g.y, g.x) - ${PITCH.toFixed(2)}*log(r + 1e-3) - ${PHASE.toFixed(2)};
          float arm = pow(.5 + .5*cos(2.*ang), 2.2);
          float dust = pow(.5 + .5*cos(2.*(ang - .5)), 7.);
          float n = fb(g*6.5), n2 = fb(g*18. + 3.);
          float disc = exp(-r*2.6);
          float dens = disc * mix(.3, 1., arm) * (.55 + .9*n) * (.8 + .4*n2);
          dens *= 1. - .6*dust*smoothstep(.06, .3, r)*(.5 + n);
          float bulge = exp(-r*r*55.)*1.5 + exp(-r*9.)*.35;
          vec3 armCol = mix(vec3(.5, .64, 1.), vec3(1., .8, .6), exp(-r*3.5));
          vec3 knots = vec3(1., .34, .6) * smoothstep(.66, .86, n2) * arm * smoothstep(.15, .5, r) * disc * 2.;
          vec3 g3 = armCol*dens*2.3 + vec3(1., .78, .52)*bulge*1.25 + knots*1.1;
          col += g3 * (1. - smoothstep(1.2, 2.4, r));
        }
        col += vec3(1., .84, .68) * exp(-length(q)*2.4) * uGlow;      // the core flaring as we dive in
        col = 1. - exp(-col*1.5);
        gl_FragColor = vec4(col, uAlpha);
      }`,
    transparent: true, depthWrite: false, depthTest: true,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hazeMat);
  haze.frustumCulled = false;
  haze.renderOrder = -9;
  scene.add(haze);

  /* ---------- the stars ---------- */
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aData', new THREE.BufferAttribute(data, 3));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { ...view, uPx: { value: 1 } },
    vertexShader: `
      attribute vec3 aCol; attribute vec3 aData;
      ${VIEW_UNIFORMS}
      uniform float uPx;
      varying vec3 vCol;
      void main(){
        float cp = cos(uPhi), sp = sin(uPhi), ct = cos(uTau), st = sin(uTau);
        vec2 a = vec2(position.x*cp - position.y*sp, position.x*sp + position.y*cp);
        float yy = a.y*ct - position.z*st;
        float zz = a.y*st + position.z*ct;
        float dep = uD - zz;
        if (dep < .14) { gl_Position = vec4(3., 3., 3., 1.); gl_PointSize = 0.; vCol = vec3(0.); return; } // behind the camera
        float s = uF/dep;
        gl_Position = vec4(a.x*s/uAsp + uC.x, yy*s + uC.y, .99998, 1.);
        float tw = .86 + .14*sin(uTime*(.7 + aData.y*2.2) + aData.y*60.);
        gl_PointSize = clamp(aData.x*uPx*(.8 + .45*s), 1., 34.);
        vCol = aCol * aData.z * tw * uAlpha / (1. + .07*s*s);
      }`,
    fragmentShader: `
      precision mediump float;
      varying vec3 vCol;
      void main(){
        vec2 d = gl_PointCoord - .5;
        float a = exp(-dot(d, d)*14.);
        gl_FragColor = vec4(vCol*a*2.2, 1.);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
  });
  const points = new THREE.Points(geo, starMat);
  points.frustumCulled = false;
  points.renderOrder = -8;
  scene.add(points);

  const smoothRange = (a: number, b: number, x: number) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
  };

  /** `progress` 0 → 1 across the home screen; `fade` is the start-up fade. Returns how opaque the galaxy is. */
  function update(v: { progress: number; el: number; fade: number; aspect: number; mx: number; my: number; px: number }) {
    const p = Math.min(Math.max(v.progress, 0), 1);
    const ease = Math.pow(p, 1.35);
    const narrow = Math.min(1, v.aspect / 1.25);          // keep the galaxy inside a portrait phone screen
    view.uAsp.value = v.aspect;
    view.uTime.value = v.el;
    view.uF.value = 5.4 * (0.55 + 0.45 * narrow);
    view.uTau.value = 0.95 - 0.25 * ease + v.my * 0.02;
    view.uPhi.value = 0.5 + v.el * 0.018 + p * 0.5 + v.mx * 0.03;
    view.uD.value = 3.0 * Math.pow(0.55 / 3.0, ease);     // steady dive: the same zoom rate all the way in
    view.uC.value.set((0.3 * (1 - ease) + -0.04 * ease) * narrow, 0.05 * (1 - ease) + 0.28 * ease);
    starMat.uniforms.uPx.value = v.px;
    const out = 1 - smoothRange(0.5, 1, p);
    const alpha = v.fade * out;
    view.uAlpha.value = alpha;
    hazeMat.uniforms.uGlow.value = smoothRange(0.25, 0.8, p) * (1 - smoothRange(0.8, 1, p)) * 0.9 * v.fade;
    haze.visible = points.visible = alpha > 0.003;
    return alpha;
  }

  function dispose() {
    geo.dispose();
    hazeMat.dispose();
    starMat.dispose();
    haze.geometry.dispose();
  }

  return { update, ready: () => true, dispose };
}
