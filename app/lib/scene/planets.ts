import * as THREE from 'three';
import { bakeMain } from './bake';

/**
 * The other destinations on the journey: Earth (Capabilities), a ringed gas giant (Projects), an artificial circuit
 * world (About) and a gateway star (Contact). Mars (Services) lives in `mars.ts`.
 *
 * Surface maps are painted by `bake.ts` (run as a Web Worker) off the main thread and arrive a moment after start-up. A planet
 * reports `ready() === false` until its maps are in, and the scene keeps it hidden until then.
 */

export interface BodyHandle {
  /** Positioned and scaled by the scene; its children are in planet units (radius 1). */
  root: THREE.Group;
  /** 0–1 overall brightness (already includes the intro fade). */
  setFade(f: number): void;
  /** `spin` is the pose's spin rate, `dy` the scroll distance this frame, `mx`/`my` the pointer (-1…1). */
  tick(dt: number, el: number, spin: number, dy: number, mx: number, my: number): void;
  ready(): boolean;
  /** Textures to upload ahead of time, while the planet is hidden. */
  textures: THREE.Texture[];
}

type BakeKind = 'earth' | 'earthHi' | 'circuit' | 'gas';
interface BakeMsg { kind: BakeKind; w: number; h: number; a: ArrayBuffer; b?: ArrayBuffer }

/** Starts the worker. Each callback gets the finished pixels. Returns a function that stops it. */
export function startBaking(handlers: Record<BakeKind, (m: BakeMsg) => void>): () => void {
  let worker: Worker | null = null;
  try {
    // The worker's code is the text of `bakeMain`, so it needs no separate file or bundler support.
    const url = URL.createObjectURL(new Blob([`(${bakeMain.toString()})()`], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = (e: MessageEvent<BakeMsg>) => handlers[e.data.kind]?.(e.data);
    worker.onerror = () => console.warn('Planet maps could not be generated; those planets stay hidden.');
    worker.postMessage('go');
  } catch {
    console.warn('Web Workers are unavailable; planet maps are skipped.');
  }
  return () => worker?.terminate();
}

function dataTexture(w: number, h: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
}
function fill(t: THREE.DataTexture, buf: ArrayBuffer) {
  (t.image.data as unknown as Uint8Array).set(new Uint8Array(buf));
  t.needsUpdate = true;
}

const VERT = `
  varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv;
  void main(){
    vPos = position; vUv = uv;
    vec4 mv = modelViewMatrix*vec4(position,1.0);
    vV = normalize(-mv.xyz);
    vNv = normalize(normalMatrix*normal);
    gl_Position = projectionMatrix*mv;
  }`;

function atmosphere(LIGHT: THREE.Vector3, color: [number, number, number], strength = 1.7) {
  return new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uFade: { value: 0 }, uColor: { value: new THREE.Vector3(...color) } },
    vertexShader: `varying vec3 vN; void main(){vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `
      varying vec3 vN; uniform vec3 uLight; uniform float uFade; uniform vec3 uColor;
      void main(){
        float i = pow(max(.34 - dot(vN, vec3(0.,0.,1.)),0.), 2.2) * ${strength.toFixed(2)};
        vec2 n2 = normalize(vN.xy + 1e-4);
        vec2 l2 = normalize(uLight.xy + 1e-4);
        float lit = .25 + .75*smoothstep(-.7,.9,dot(n2,l2));
        gl_FragColor = vec4(uColor*clamp(i,0.,1.2)*lit*uFade, 1.0);
      }`,
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
}

/** Shared plumbing: a tilted, spinning sphere with an atmosphere shell. */
function makePlanet(material: THREE.ShaderMaterial, atmo: THREE.ShaderMaterial, tiltZ: number, tiltX = 0) {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.rotation.z = tiltZ;
  root.add(tilt);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), material);
  tilt.add(mesh);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1.1, 64, 48), atmo);
  shell.renderOrder = 1;
  root.add(shell);
  const move = (dt: number, spin: number, dy: number, mx: number, my: number, reduced = 1) => {
    mesh.rotation.y += (spin * 0.32) * dt * 2.2 + dy * 0.0011 * reduced;
    tilt.rotation.x = tiltX + my * 0.12;
    tilt.rotation.y = mx * 0.1;
  };
  return { root, tilt, mesh, move };
}

/* ---------------------------------- Earth ---------------------------------- */
export function createEarth(LIGHT: THREE.Vector3) {
  const map = dataTexture(1024, 512), aux = dataTexture(1024, 512);
  let ok = false, hiPending = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uFade: { value: 0 }, uTime: { value: 0 }, uMap: { value: map }, uAux: { value: aux } },
    vertexShader: VERT,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv;
      uniform vec3 uLight; uniform float uFade, uTime; uniform sampler2D uMap, uAux;
      void main(){
        vec3 N = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec3 col = texture2D(uMap, vUv).rgb;
        vec4 ax = texture2D(uAux, vUv);
        float cl = texture2D(uAux, vec2(vUv.x + uTime*.0035, vUv.y)).r;     // clouds drift slowly
        float d = dot(N, L);
        float diff = smoothstep(-.08, .8, d);
        vec3 day = mix(col, vec3(1.), cl*.9);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.), 140.) * ax.b * (1. - cl) * .8;
        vec3 lit = day*(.03 + diff*1.55) + vec3(1., .95, .85)*spec*diff;
        float night = smoothstep(.12, -.28, d);
        lit += vec3(1., .6, .26) * ax.g * night * 1.7 * (1. - cl*.85);         // city lights
        float rim = pow(1. - max(dot(N, V), 0.), 3.);
        lit += vec3(.3, .55, 1.) * rim * (.12 + 1.35*smoothstep(-.3, .8, d));
        lit = 1. - exp(-lit);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true,
  });
  const atmo = atmosphere(LIGHT, [0.32, 0.6, 1.0]);
  const p = makePlanet(mat, atmo, 0.41);
  return {
    root: p.root,
    textures: [map, aux],
    ready: () => ok,
    setFade(f: number) { mat.uniforms.uFade.value = f; atmo.uniforms.uFade.value = f; },
    tick(dt, el, spin, dy, mx, my) { mat.uniforms.uTime.value = el; p.move(dt, spin, dy, mx, my); },
    load(m: BakeMsg) { fill(map, m.a); if (m.b) fill(aux, m.b); ok = true; },
    /** Swap in the sharper surface once it has been painted. The texture is a new size, so it is rebuilt. */
    loadHi(m: BakeMsg) {
      map.dispose();
      map.image = { data: new Uint8Array(m.a), width: m.w, height: m.h } as unknown as THREE.Texture['image'];
      map.needsUpdate = true;
      hiPending = true;
    },
    takeHi() { const v = hiPending; hiPending = false; return v; },
  } satisfies BodyHandle & Record<string, unknown>;
}

/* ------------------------- Ringed gas giant (Projects) ------------------------- */
export function createGas(LIGHT: THREE.Vector3) {
  const map = dataTexture(512, 256);
  let ok = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uFade: { value: 0 }, uMap: { value: map } },
    vertexShader: VERT,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv;
      uniform vec3 uLight; uniform float uFade; uniform sampler2D uMap;
      void main(){
        vec3 N = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec3 col = texture2D(uMap, vUv).rgb;
        float d = dot(N, L);
        float diff = smoothstep(-.1, .85, d);
        vec3 lit = col*(.04 + diff*1.6);
        float rim = pow(1. - max(dot(N, V), 0.), 3.);
        lit += vec3(.75, .5, 1.) * rim * (.15 + 1.3*smoothstep(-.3, .8, d));
        lit = 1. - exp(-lit);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true,
  });
  const atmo = atmosphere(LIGHT, [0.7, 0.5, 1.0]);
  const p = makePlanet(mat, atmo, 0.22, 0.42);

  // Rings: drawn in a flat disc; the pattern is a function of distance from the centre.
  const IN = 1.42, OUT = 2.75;
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 0 }, uLightL: { value: new THREE.Vector3(0, 0, 1) } },
    vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; uniform float uFade; uniform vec3 uLightL;
      float h1(float x){ return fract(sin(x*12.9898)*43758.5453); }
      void main(){
        float r = length(vPos.xy);
        float u = (r - ${IN.toFixed(2)}) / ${(OUT - IN).toFixed(2)};
        float n1 = h1(floor(r*110.));
        float dens = (.4 + .6*(.5 + .5*sin(r*41.))) * (.5 + .5*n1);
        dens *= 1. - .92*smoothstep(.035, .0, abs(u - .36));
        dens *= 1. - .85*smoothstep(.02, .0, abs(u - .64));
        dens *= smoothstep(0., .05, u) * smoothstep(1., .9, u);
        vec3 col = mix(vec3(.5, .4, .72), vec3(1., .86, .82), .25 + .6*n1);
        // the planet casts a shadow on its own rings
        vec3 l = normalize(uLightL);
        float b = dot(vPos, l), c = dot(vPos, vPos) - 1., disc = b*b - c;
        float shadow = (b < 0. && disc > 0.) ? smoothstep(0., .12, sqrt(disc)) : 0.;
        float lit = (.3 + .8*abs(l.z)) * (1. - .85*shadow);
        gl_FragColor = vec4(col*lit, dens*.9*uFade);
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(IN, OUT, 160, 1), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  p.tilt.add(ring);

  const q = new THREE.Quaternion();
  return {
    root: p.root,
    textures: [map],
    ready: () => ok,
    setFade(f: number) { mat.uniforms.uFade.value = f; atmo.uniforms.uFade.value = f; ringMat.uniforms.uFade.value = f; },
    tick(dt, _el, spin, dy, mx, my) {
      p.move(dt, spin * 0.8, dy, mx, my);
      ring.getWorldQuaternion(q).invert();
      ringMat.uniforms.uLightL.value.copy(LIGHT).applyQuaternion(q);
    },
    load(m: BakeMsg) { fill(map, m.a); ok = true; },
  } satisfies BodyHandle & Record<string, unknown>;
}

/* -------------------- Artificial circuit world (About) -------------------- */
export function createCircuit(LIGHT: THREE.Vector3) {
  const map = dataTexture(1024, 512);
  let ok = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uFade: { value: 0 }, uTime: { value: 0 }, uMap: { value: map } },
    vertexShader: VERT,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv;
      uniform vec3 uLight; uniform float uFade, uTime; uniform sampler2D uMap;
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
      float ln(float dist, float w){ return 1. - smoothstep(w*.6, w*1.7, dist); }
      void main(){
        vec3 N = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec4 t = texture2D(uMap, vUv);
        float d = dot(N, L);
        float lit = smoothstep(-.12, .5, d);
        vec3 col = t.rgb*(.05 + lit*1.15);
        // circuit traces on a grid of square cells (in angle), only inside the "city" mask
        vec2 g = vec2(vUv.x*64., vUv.y*32.);
        vec2 id = floor(g), f = fract(g);
        float hh = hsh(id);
        float aa = max(fwidth(g.x), fwidth(g.y));
        float w = max(.055, aa*.9);
        float tr = 0., node = 0.;
        if(hh < .3) tr = ln(abs(f.y - .5), w);
        else if(hh < .55) tr = ln(abs(f.x - .5), w);
        else if(hh < .76){
          float a1 = f.x < .5 ? ln(abs(f.y - .5), w) : 0.;
          float a2 = f.y < .5 ? ln(abs(f.x - .5), w) : 0.;
          tr = max(a1, a2);
        } else if(hh < .88){
          float dd = length(f - .5);
          tr = max(1. - smoothstep(.03, .07, abs(dd - .2)), 1. - smoothstep(.07, .11, dd));
          node = 1.;
        }
        float city = t.a * (1. - smoothstep(.86, .96, abs(normalize(vPos).y)));
        float pulse = .8 + .2*sin(uTime*1.7 + hh*40.);
        float far = 1. - smoothstep(.3, .8, aa);                           // fade when cells get too small to resolve
        float em = tr*city*(.42 + (1. - lit)*1.15)*pulse*far;
        col += mix(vec3(1., .5, .2), vec3(1., .86, .62), node) * em;
        float rim = pow(1. - max(dot(N, V), 0.), 3.2);
        col += vec3(1., .45, .18) * rim * (.2 + .8*lit) * .95;
        col = 1. - exp(-col);
        gl_FragColor = vec4(col, uFade);
      }`,
    transparent: true,
  });
  const atmo = atmosphere(LIGHT, [1.0, 0.5, 0.22]);
  const p = makePlanet(mat, atmo, 0.3);
  return {
    root: p.root,
    textures: [map],
    ready: () => ok,
    setFade(f: number) { mat.uniforms.uFade.value = f; atmo.uniforms.uFade.value = f; },
    tick(dt, el, spin, dy, mx, my) { mat.uniforms.uTime.value = el; p.move(dt, spin, dy, mx, my); },
    load(m: BakeMsg) { fill(map, m.a); ok = true; },
  } satisfies BodyHandle & Record<string, unknown>;
}

/* ----------------------- Gateway star (Contact) ----------------------- */
export function createStar() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv; uniform float uFade, uTime;
      void main(){
        vec2 p = (vUv - .5)*2.;
        float r = length(p), ang = atan(p.y, p.x);
        float core = exp(-r*r*140.)*1.7;
        float glow = exp(-r*6.)*.6;
        float rays = pow(abs(sin(ang*6. + uTime*.05)), 26.)*exp(-r*3.4)*.5 + pow(abs(sin(ang*3. - uTime*.03)), 44.)*exp(-r*2.3)*.4;
        float ring = exp(-pow((r - .6)*40., 2.))*.7 + exp(-pow((r - .76)*58., 2.))*.35;
        vec3 c = vec3(1., .92, .78)*core + vec3(1., .55, .3)*glow + vec3(.72, .52, 1.)*ring*(.6 + .4*sin(ang*2. + uTime*.4)) + vec3(1., .76, .56)*rays;
        c *= smoothstep(1., .84, r);
        gl_FragColor = vec4(c*uFade, 1.);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
  });
  const root = new THREE.Group();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.renderOrder = 3;
  root.add(quad);
  return {
    root,
    textures: [] as THREE.Texture[],
    ready: () => true,
    setFade(f: number) { mat.uniforms.uFade.value = f; },
    tick(_dt: number, el: number) { mat.uniforms.uTime.value = el; },
  } satisfies BodyHandle;
}
