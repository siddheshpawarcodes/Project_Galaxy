import * as THREE from 'three';
import { bakeMain } from './bake';

/**
 * The other destinations on the journey: Earth (Capabilities), a ringed gas giant (Projects) and Jupiter
 * (About). Mars (Services) lives in `mars.ts`.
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

type BakeKind = 'earth' | 'earthHi' | 'jupiter' | 'gas';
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
    const phone = window.innerWidth < 820 || matchMedia('(pointer: coarse)').matches;
    worker.postMessage({ hiW: phone ? 2048 : 2560 });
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
/** Replace a texture's picture with one of a different size (the GPU copy is rebuilt from scratch). */
function replaceImage(t: THREE.DataTexture, m: { w: number; h: number }, buf: ArrayBuffer) {
  t.dispose();
  t.image = { data: new Uint8Array(buf), width: m.w, height: m.h } as unknown as THREE.Texture['image'];
  t.needsUpdate = true;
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

export function atmosphere(LIGHT: THREE.Vector3, color: [number, number, number], strength = 1.7) {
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
export function makePlanet(material: THREE.ShaderMaterial, atmo: THREE.ShaderMaterial, tiltZ: number, tiltX = 0) {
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
  let ok = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: LIGHT }, uFade: { value: 0 }, uTime: { value: 0 }, uMap: { value: map }, uAux: { value: aux },
      uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 512) },
    },
    // Like the shared vertex shader, plus the directions "east" and "north" on the surface (for relief shading).
    vertexShader: `
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv; varying vec3 vT; varying vec3 vB;
      void main(){
        vPos = position; vUv = uv;
        vec4 mv = modelViewMatrix*vec4(position,1.0);
        vV = normalize(-mv.xyz);
        vNv = normalize(normalMatrix*normal);
        vec3 east = normalize(vec3(position.z, 0., -position.x));
        vec3 north = normalize(vec3(0., 1., 0.) - normalize(position)*normalize(position).y);
        vT = normalize(normalMatrix*east);
        vB = normalize(normalMatrix*north);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv; varying vec3 vT; varying vec3 vB;
      uniform vec3 uLight; uniform float uFade, uTime; uniform sampler2D uMap, uAux; uniform vec2 uTexel;
      float hash(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
      float vn(vec3 x){
        vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main(){
        vec3 N0 = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec3 col = texture2D(uMap, vUv).rgb;
        vec4 ax = texture2D(uAux, vUv);

        // Relief: slope of the height map, turned into a tilt of the surface normal (land only, since the sea is flat).
        float hE = texture2D(uAux, vUv + vec2(uTexel.x, 0.)).a, hW = texture2D(uAux, vUv - vec2(uTexel.x, 0.)).a;
        float hN = texture2D(uAux, vUv + vec2(0., uTexel.y)).a, hS = texture2D(uAux, vUv - vec2(0., uTexel.y)).a;
        float clat = max(sqrt(max(1. - vPos.y*vPos.y, 0.)), .08);
        float gE = (hE - hW) / (2.*6.2832*clat*uTexel.x), gN = (hN - hS) / (2.*3.1416*uTexel.y);
        vec3 N = normalize(N0 - 0.026*(gE*normalize(vT) + gN*normalize(vB)));

        // Fine ground detail that only appears once the planet is big on screen (it would shimmer when small).
        float foot = length(fwidth(vPos));
        float fine = vn(vPos*75.)*.6 + vn(vPos*210.)*.4;
        float detail = (fine - .5) * (1. - smoothstep(.0009, .0030, foot));
        col *= 1. + detail*.65*(1. - ax.b);
        col *= 1. + (vn(vPos*38.) - .5)*.3*(1. - smoothstep(.003, .009, foot))*(1. - ax.b);

        float cl = texture2D(uAux, vec2(vUv.x + uTime*.0035, vUv.y)).r;     // clouds drift slowly
        float clShadow = texture2D(uAux, vec2(vUv.x + uTime*.0035 - .0035, vUv.y + .003)).r;
        float d = dot(N, L), d0 = dot(N0, L);
        float diff = smoothstep(-.08, .8, d);
        float shade = 1. - .4*clShadow*(1. - cl);                            // clouds cast faint shadows on the ground
        vec3 cloudCol = vec3(.97, .98, 1.) * (.78 + .3*smoothstep(.2, 1., cl) + .1*detail);
        vec3 day = mix(col*shade, cloudCol, cl*.92);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N0, H), 0.), 140.) * ax.b * (1. - cl) * .8;
        float fres = pow(1. - max(dot(N0, V), 0.), 4.);
        vec3 lit = day*(.03 + diff*1.55) + vec3(1., .95, .85)*spec*diff;
        lit += vec3(.25, .45, .75) * fres * ax.b * (1. - cl) * smoothstep(-.1, .6, d0) * .55;   // sky reflected in the sea
        float night = smoothstep(.12, -.28, d0);
        lit += vec3(1., .6, .26) * ax.g * night * 1.7 * (1. - cl*.85);       // city lights
        float rim = pow(1. - max(dot(N0, V), 0.), 3.);
        lit += vec3(.3, .55, 1.) * rim * (.12 + 1.35*smoothstep(-.3, .8, d0));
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
    /** Swap in the sharper surface once it has been painted. */
    loadHi(m: BakeMsg) {
      replaceImage(map, m, m.a);
      if (m.b) replaceImage(aux, m, m.b);
      mat.uniforms.uTexel.value.set(1 / m.w, 1 / m.h);
    },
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

/* ------------------------------- Jupiter (About) ------------------------------- */
export function createJupiter(LIGHT: THREE.Vector3) {
  const map = dataTexture(1024, 512);
  let ok = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: LIGHT }, uFade: { value: 0 }, uMap: { value: map } },
    vertexShader: VERT,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv; varying vec3 vNv;
      uniform vec3 uLight; uniform float uFade; uniform sampler2D uMap;
      float hash(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
      float vn(vec3 x){
        vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main(){
        vec3 N = normalize(vNv), L = normalize(uLight), V = normalize(vV);
        vec3 col = texture2D(uMap, vUv).rgb;
        // cloud filaments stretched along the flow, only resolved once the planet is big on screen
        float foot = length(fwidth(vPos));
        float st = vn(vec3(vPos.x*6., vPos.y*130., vPos.z*6.))*.6 + vn(vec3(vPos.x*11., vPos.y*300., vPos.z*11.))*.4;
        col *= 1. + (st - .5)*.5*(1. - smoothstep(.0012, .0045, foot));
        float d = dot(N, L);
        float diff = smoothstep(-.1, .85, d);
        float limb = .55 + .45*pow(max(dot(N, V), 0.), .6);                 // gas planets darken towards the edge
        vec3 lit = col*limb*(.04 + diff*1.2);
        float rim = pow(1. - max(dot(N, V), 0.), 3.);
        lit += vec3(1., .72, .45) * rim * (.12 + 1.1*smoothstep(-.3, .8, d));
        lit = 1. - exp(-lit);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true,
  });
  const atmo = atmosphere(LIGHT, [1.0, 0.72, 0.45], 1.4);
  const p = makePlanet(mat, atmo, 0.05);

  // The four big moons, circling in a slightly tilted plane. Sizes are exaggerated so they read at a glance.
  // [radius, orbit distance, base colour, period factor, start angle]
  const MOONS: [number, number, number, number, number][] = [
    [0.085, 2.1, 0xe3c35a, 1.0, 0.4],   // Io: sulphur yellow
    [0.075, 2.75, 0xd9d2c3, 0.62, 2.3], // Europa: pale ice
    [0.125, 3.5, 0x8d8378, 0.36, 4.1],  // Ganymede: grey-brown
    [0.115, 4.5, 0x4f4a45, 0.2, 5.4],   // Callisto: dark and cratered
  ];
  const moonRoot = new THREE.Group();
  moonRoot.rotation.set(0.12, 0, 0.06);
  p.root.add(moonRoot);
  const moons = MOONS.map(([rad, dist, hex, speed, a0]) => {
    const g = new THREE.IcosahedronGeometry(1, 3);
    const posA = g.getAttribute('position');
    const cols = new Float32Array(posA.count * 3);
    const base = new THREE.Color(hex), tmp = new THREE.Color();
    for (let i = 0; i < posA.count; i++) {
      const x = posA.getX(i), y = posA.getY(i), z = posA.getZ(i);
      const n = 0.72 + 0.28 * (Math.sin(x * 9.1 + y * 5.3) * Math.sin(z * 7.7 - x * 3.9) * 0.5 + 0.5) + 0.12 * Math.sin(y * 21 + z * 13);
      tmp.copy(base).multiplyScalar(n);
      cols.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, transparent: true, opacity: 0 });
    const mesh = new THREE.Mesh(g, m);
    mesh.scale.setScalar(rad);
    moonRoot.add(mesh);
    return { mesh, m, dist, speed, a0 };
  });

  return {
    root: p.root,
    textures: [map],
    ready: () => ok,
    setFade(f: number) {
      mat.uniforms.uFade.value = f; atmo.uniforms.uFade.value = f;
      for (const mo of moons) { mo.m.opacity = f; mo.mesh.visible = f > 0.01; }
    },
    tick(dt, el, spin, dy, mx, my) {
      p.move(dt, spin * 1.5, dy, mx, my); // Jupiter turns fast
      for (const mo of moons) {
        const a = mo.a0 + el * 0.09 * mo.speed;
        mo.mesh.position.set(Math.cos(a) * mo.dist, 0, Math.sin(a) * mo.dist);
      }
    },
    load(m: BakeMsg) { replaceImage(map, m, m.a); ok = true; },
  } satisfies BodyHandle & Record<string, unknown>;
}
