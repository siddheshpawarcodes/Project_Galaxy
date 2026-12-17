/**
 * The Explore engine (Phase 1): Sun, the eight planets, their orbits and a sky, a camera that moves along a scale ladder from
 * "a whole planet fills the screen" out to "the whole solar system", and a Director that flies between bodies.
 *
 * Rules this file follows (AGENTS.md "rules that took pain to learn" and the Phase 0 findings):
 *  - It owns its own renderer and canvas. The Journey's loop is paused while Explore is open (scene/control.ts) and nothing of
 *    the Journey's renderer is shared, so the Journey cannot be affected.
 *  - Shader programs are compiled by `CompileScheduler`, never ad hoc; no program is compiled while the camera moves.
 *  - `setSize` / `setPixelRatio` only when the size or ratio actually changed; quality only ever steps DOWN (rule 2).
 *  - No `Math.random` per frame (rule 3); the sky is built once from a seeded generator.
 *  - Materials are never swapped while visible (rule 4); level of detail is the float `uOct` uniform.
 *  - Idle: the loop drops to ~24 fps after 15 s without input and stops completely in a hidden tab (rule 8).
 *  - No GPU baking in this phase.
 *
 * Floating origin: the camera always sits at the render origin. Every body's position is computed in kilometres in double
 * precision, the camera position is subtracted, and only the (small, for anything nearby) difference is converted to float
 * render units (1 unit = 1000 km). One scene therefore spans a few kilometres to 100 AU without jitter; a logarithmic depth
 * buffer handles the depth range.
 */
import * as THREE from 'three';
import { BODIES, KM_PER_AU, getBody } from '../catalog';
import { UniverseClock } from '../clock';
import { PLANET_IDS, heliocentricKm, orbitPolylineKm, toRender } from '../ephemeris';
import { classifyDevice, probeCapabilities, QualityGovernor, TIERS, type DeviceClass } from '../platform';
import { createRng } from '../prng';
import { CompileScheduler } from './compile';
import { LOOKS } from './look';
import { CORONA, ORBIT, PROXY, RING, SKY, SUN } from './shaders';

/** Kilometres per render unit. */
const S = 1000;
const FOV = 40;
const DEG = Math.PI / 180;
const C_KM_S = 299_792.458;
const IDLE_AFTER_MS = 15000;
const FRAME_MS = 1000 / 60 - 1.5;
const IDLE_FRAME_MS = 1000 / 24;

export type RungId = 'body' | 'system' | 'stars' | 'galaxy';

export interface HudLabel {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Apparent radius in CSS pixels. */
  r: number;
  visible: boolean;
  focus: boolean;
}

export interface HudState {
  focusId: string;
  focusName: string;
  distKm: number;
  rung: RungId;
  flying: boolean;
  preparing: string | null;
  tDays: number;
  date: Date;
  speed: number;
  /** Distance of the focused body from the Sun, AU (null for the Sun). */
  sunAU: number | null;
  lightSeconds: number | null;
  fps: number;
}

export interface ExploreStats {
  frames: number;
  p50: number;
  p95: number;
  max: number;
  over25: number;
  over50: number;
  tier: DeviceClass;
  dpr: number;
  parallelCompile: boolean;
  ledger: CompileScheduler['ledger'];
  worstVisibleStallMs: number;
  compileWhileMoving: number;
  programs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  stepDowns: number;
  /** CPU time of the whole frame function and of the `renderer.render` call alone (ms). Large frame gaps with small CPU time mean the GPU or the compositor is the limit. */
  cpu: { p50: number; p95: number; max: number };
  render: { p50: number; p95: number; max: number };
}

export interface FlyOptions {
  /** Arrival distance from the target's centre (km). Default: the body fills about 60% of the view. */
  distKm?: number;
  /** Arrival direction from the target to the camera. Default: a lit three-quarter view. */
  dir?: THREE.Vector3;
  /** Where on screen the target should end up (normalised: x -1..1, y -1..1 up). Default: the centre. Used to match the Journey. */
  viewOffsetNdc?: { fx: number; fy: number };
}

/** A planet's place on the Journey's screen, to start or end Explore on exactly that picture. */
export interface MatchedPose {
  /** Explore body id. */
  id: string;
  fx: number;
  fy: number;
  /** Radius as a fraction of half the screen height. */
  sf: number;
}

export interface ExploreOptions {
  canvas: HTMLCanvasElement;
  reducedMotion: boolean;
  startUnixMs?: number;
  onHud: (state: HudState, labels: HudLabel[]) => void;
}

export interface ExploreHandle {
  readonly scheduler: CompileScheduler;
  readonly clock: UniverseClock;
  /** Compile the core programs. Call this behind the transition curtain, before `start`. */
  warmCore(onProgress?: (done: number, total: number) => void): Promise<void>;
  start(): void;
  /** Place the camera on a far, high view of the system without animating. */
  placeOverview(): void;
  flyTo(id: string, opts?: FlyOptions): Promise<void>;
  /** Put the camera so that this body shows at this screen position and size, without animating (call before `start`). */
  beginMatched(m: MatchedPose): void;
  /** Fly the camera back to that exact picture. */
  flyToMatched(m: MatchedPose): Promise<void>;
  /** Where the focused body is on screen right now (CSS px), for match checks. */
  focusScreen(): { id: string; x: number; y: number; r: number } | null;
  /** Fly out to a high view of the whole system. */
  overview(): Promise<void>;
  /** Names a flight to this body would need compiled first (so the UI can show what is being prepared). */
  isFocus(id: string): boolean;
  skipFlight(): void;
  orbit(dYaw: number, dPitch: number): void;
  zoom(factor: number): void;
  setSpeed(v: number): void;
  resetToNow(): void;
  resize(): void;
  poke(): void;
  isFlying(): boolean;
  stats(): ExploreStats;
  dispose(): void;
}

interface BodyRT {
  id: string;
  name: string;
  radiusKm: number;
  posKm: THREE.Vector3;
  mesh: THREE.Mesh;
  ring?: THREE.Mesh;
  orbit?: THREE.LineLoop;
  tilt: THREE.Quaternion;
  spin: number;
  rotHours: number;
  light: THREE.Vector3;
  fitRadiusKm: number;
}

interface Flight {
  toId: string;
  t0: number;
  dur: number;
  fromId: string;
  dirA: THREE.Vector3;
  dirB: THREE.Vector3;
  r0: number;
  r1: number;
  off0: { x: number; y: number };
  off1: { x: number; y: number };
  resolve: () => void;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function formatDistance(km: number): string {
  if (km < 1e6) return `${Math.round(km).toLocaleString('en-GB')} km`;
  if (km < 0.2 * KM_PER_AU) return `${(km / 1e6).toFixed(1)} million km`;
  return `${(km / KM_PER_AU).toFixed(2)} AU`;
}

export function createExplore(opts: ExploreOptions): ExploreHandle {
  const { canvas } = opts;
  let reducedMotion = opts.reducedMotion;

  const caps0 = probeCapabilities();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !caps0.coarsePointer,
    alpha: false,
    powerPreference: 'high-performance',
    logarithmicDepthBuffer: true,
  });
  renderer.setClearColor(0x01020a, 1);
  const caps = probeCapabilities(renderer.getContext() as WebGL2RenderingContext);
  let cls: Exclude<DeviceClass, 'fallback'> = (() => { const c = classifyDevice(caps); return c === 'fallback' ? 'low' : c; })();
  const OCT: Record<string, number> = { high: 4, mid: 3, low: 2 };
  const uOct = { value: OCT[cls] };
  let stepDowns = 0;
  const governor = new QualityGovernor(cls, (next) => {
    cls = next;
    uOct.value = OCT[next];
    stepDowns++;
    applySize(true);
  });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.002, 1e10);
  const scheduler = new CompileScheduler(renderer, camera);
  const clock = new UniverseClock(opts.startUnixMs);
  const uTime = { value: 0 };

  /* ----------------------------------------------------------------- objects ---- */
  const sphere = new THREE.SphereGeometry(1, 96, 64);
  const sunSphere = new THREE.SphereGeometry(1, 128, 96);
  const geometries: THREE.BufferGeometry[] = [sphere, sunSphere];
  const materials: THREE.Material[] = [];

  const sunMat = new THREE.ShaderMaterial({ vertexShader: SUN.vertex, fragmentShader: SUN.fragment, uniforms: { uTime, uOct } });
  materials.push(sunMat);
  const sunDesc = getBody('sun');
  const sunMesh = new THREE.Mesh(sunSphere, sunMat);
  sunMesh.frustumCulled = false;
  scene.add(sunMesh);

  const coronaUniforms = { uHalf: { value: 1 }, uK: { value: 6 }, uTime, uHalo: { value: 0 }, uFade: { value: 1 } };
  const coronaMat = new THREE.ShaderMaterial({
    vertexShader: CORONA.vertex, fragmentShader: CORONA.fragment, uniforms: coronaUniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  materials.push(coronaMat);
  const planeGeo = new THREE.PlaneGeometry(2, 2);
  geometries.push(planeGeo);
  const corona = new THREE.Mesh(planeGeo, coronaMat);
  corona.frustumCulled = false;
  scene.add(corona);

  const bodies: BodyRT[] = [];
  const byId = new Map<string, BodyRT>();
  const tiltQuat = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), deg * DEG);

  const sunRT: BodyRT = {
    id: 'sun', name: sunDesc.name, radiusKm: sunDesc.radiusKm, posKm: new THREE.Vector3(), mesh: sunMesh,
    tilt: tiltQuat(sunDesc.obliquityDeg), spin: 0, rotHours: sunDesc.rotationHours, light: new THREE.Vector3(0, 0, 1), fitRadiusKm: sunDesc.radiusKm,
  };
  bodies.push(sunRT);
  byId.set('sun', sunRT);

  const proxyMats = new Map<string, THREE.ShaderMaterial>();
  let ringMat: THREE.ShaderMaterial | null = null;
  const orbitMats: THREE.ShaderMaterial[] = [];

  for (const id of PLANET_IDS) {
    const d = getBody(id);
    const look = LOOKS[id];
    const light = new THREE.Vector3(0, 0, 1);
    const mat = new THREE.ShaderMaterial({
      vertexShader: PROXY.vertex, fragmentShader: PROXY.fragment,
      uniforms: {
        uLightW: { value: light }, uOct,
        uColA: { value: new THREE.Color(look.colA) }, uColB: { value: new THREE.Color(look.colB) }, uAtmo: { value: new THREE.Color(look.atmo) },
        uP: { value: new THREE.Vector4(look.bandFreq, look.bandStrength, look.noiseFreq, look.noiseWarp) },
        uQ: { value: new THREE.Vector4(look.terrain, look.seed, look.atmoStrength, look.landThreshold) },
        uR: { value: new THREE.Vector4(look.capStrength, look.capLat, look.cloud, 0) },
      },
    });
    materials.push(mat);
    proxyMats.set(id, mat);
    const mesh = new THREE.Mesh(sphere, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);

    const rt: BodyRT = {
      id, name: d.name, radiusKm: d.radiusKm, posKm: new THREE.Vector3(), mesh, tilt: tiltQuat(d.obliquityDeg),
      spin: ((clock.tDays * 24) / d.rotationHours) % 1 * Math.PI * 2, rotHours: d.rotationHours, light,
      fitRadiusKm: d.radiusKm * (look.rings ? look.rings.outer : 1),
    };

    if (look.rings) {
      const rg = new THREE.RingGeometry(look.rings.inner, look.rings.outer, 160, 1);
      rg.rotateX(-Math.PI / 2);
      geometries.push(rg);
      ringMat = new THREE.ShaderMaterial({
        vertexShader: RING.vertex, fragmentShader: RING.fragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uLightW: { value: light }, uColor: { value: new THREE.Color(look.rings.color) }, uInner: { value: look.rings.inner }, uOuter: { value: look.rings.outer } },
      });
      materials.push(ringMat);
      rt.ring = new THREE.Mesh(rg, ringMat);
      rt.ring.frustumCulled = false;
      scene.add(rt.ring);
    }

    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.BufferAttribute(orbitPolylineKm(id, clock.tDays, 256), 3));
    geometries.push(og);
    const om = new THREE.ShaderMaterial({
      vertexShader: ORBIT.vertex, fragmentShader: ORBIT.fragment, transparent: true, depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0x8fa6c8) }, uAlpha: { value: 0.3 } },
    });
    materials.push(om);
    orbitMats.push(om);
    rt.orbit = new THREE.LineLoop(og, om);
    rt.orbit.frustumCulled = false;
    scene.add(rt.orbit);

    bodies.push(rt);
    byId.set(id, rt);
  }

  // Sky: a seeded star field with a denser galactic band. Built once; never re-randomised.
  const sky = (() => {
    const rng = createRng('explore-sky-v1');
    const N = 5200;
    const pos = new Float32Array(N * 3), size = new Float32Array(N), col = new Float32Array(N * 3);
    const gal = new THREE.Vector3(0.2, 0.93, 0.3).normalize();
    const a1 = new THREE.Vector3().crossVectors(gal, new THREE.Vector3(0, 0, 1)).normalize();
    const a2 = new THREE.Vector3().crossVectors(gal, a1);
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const inBand = i < N * 0.55;
      if (inBand) {
        const ang = rng.next() * Math.PI * 2, lat = (rng.next() + rng.next() + rng.next() - 1.5) * 0.28;
        v.copy(a1).multiplyScalar(Math.cos(ang)).addScaledVector(a2, Math.sin(ang)).multiplyScalar(Math.cos(lat)).addScaledVector(gal, Math.sin(lat));
      } else {
        const z = rng.next() * 2 - 1, th = rng.next() * Math.PI * 2, r = Math.sqrt(1 - z * z);
        v.set(r * Math.cos(th), z, r * Math.sin(th));
      }
      pos[i * 3] = v.x * 4000; pos[i * 3 + 1] = v.y * 4000; pos[i * 3 + 2] = v.z * 4000;
      const m = Math.pow(rng.next(), 3.2);
      size[i] = 1.1 + m * 3.2;
      const tint = rng.next();
      const br = 0.35 + 0.65 * m + (inBand ? 0.05 : 0);
      col[i * 3] = br * (tint < 0.2 ? 1 : 0.9 + tint * 0.1); col[i * 3 + 1] = br * (0.9 + tint * 0.05); col[i * 3 + 2] = br * (tint > 0.7 ? 1 : 0.85 + tint * 0.1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geometries.push(g);
    const uPx = { value: 1 };
    const m = new THREE.ShaderMaterial({
      vertexShader: SKY.vertex, fragmentShader: SKY.fragment, uniforms: { uPx, uOpacity: { value: 0.9 } },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    materials.push(m);
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.renderOrder = -100;
    scene.add(pts);
    return { pts, mat: m, uPx };
  })();

  // Warm jobs: one program each. Ring is lazy (needed only for Saturn).
  scheduler.add({ id: 'sky', build: () => { const o = new THREE.Points(sky.pts.geometry, sky.mat); return o; } });
  scheduler.add({ id: 'orbit', build: () => new THREE.LineLoop(byId.get('earth')!.orbit!.geometry, orbitMats[0]) });
  scheduler.add({ id: 'sun', build: () => { const m = new THREE.Mesh(sunSphere, sunMat); m.position.set(0, 0, -5); return m; } });
  scheduler.add({ id: 'corona', build: () => { const m = new THREE.Mesh(planeGeo, coronaMat); m.position.set(0, 0, -5); return m; } });
  scheduler.add({ id: 'proxy', build: () => { const m = new THREE.Mesh(sphere, proxyMats.get('earth')!); m.position.set(0, 0, -5); return m; } });
  scheduler.add({ id: 'ring', lazy: true, build: () => { const m = new THREE.Mesh(byId.get('saturn')!.ring!.geometry, ringMat!); m.position.set(0, 0, -5); return m; } });
  const CORE_JOBS = ['sky', 'sun', 'corona', 'proxy', 'orbit'] as const;
  const programsFor = (id: string): string[] => (id === 'sun' ? ['sun', 'corona'] : id === 'saturn' ? ['proxy', 'ring'] : ['proxy']);

  /* ------------------------------------------------------------------ camera state ---- */
  let focusId = 'sun';
  let dist = 80 * KM_PER_AU;
  let yaw = 0.5;
  let pitch = 0.95;
  let vYaw = 0, vPitch = 0, vZoom = 0;
  let dragging = false;
  let flight: Flight | null = null;
  let preparing: string | null = null;
  const camKm = new THREE.Vector3();
  const lookKm = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
  const fitFov = () => Math.min(FOV * DEG, 2 * Math.atan(Math.tan((FOV * DEG) / 2) * camera.aspect));
  const arrivalDist = (id: string) => {
    const b = byId.get(id)!;
    return b.fitRadiusKm / Math.tan(0.3 * fitFov());
  };
  const minDist = (id: string) => byId.get(id)!.radiusKm * (id === 'sun' ? 1.25 : 1.12);
  const maxDist = (id: string) => (id === 'sun' ? 220 * KM_PER_AU : byId.get(id)!.radiusKm * 600);
  const overviewDist = () => (30.5 * KM_PER_AU) / Math.tan(0.5 * fitFov()) * 0.78;

  // View offset: shifts where the focus body appears on screen without moving the camera (used to match the Journey's picture).
  const viewOff = { x: 0, y: 0 };
  let offApplied = false;
  function applyViewOffset() {
    const on = Math.abs(viewOff.x) > 1e-4 || Math.abs(viewOff.y) > 1e-4;
    if (on) { camera.setViewOffset(curW, curH, (-viewOff.x * curW) / 2, (viewOff.y * curH) / 2, curW, curH); offApplied = true; }
    else if (offApplied) { camera.clearViewOffset(); offApplied = false; }
  }
  /** Camera distance and direction that put `id` at a given apparent size, lit from the left like the Journey's planets. */
  function matchedCamera(m: MatchedPose) {
    const b = byId.get(m.id)!;
    const d = b.radiusKm / Math.sin(Math.atan(Math.max(m.sf, 0.02) * Math.tan((FOV * DEG) / 2)));
    const sun = new THREE.Vector3().copy(b.posKm).multiplyScalar(-1);
    if (sun.lengthSq() === 0) sun.set(0, 0, 1);
    sun.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, sun).normalize();
    let dir = sun.clone().multiplyScalar(0.3).addScaledVector(side, 0.95).addScaledVector(up, 0.12).normalize();
    const right = new THREE.Vector3().crossVectors(dir.clone().negate(), up).normalize();
    if (sun.dot(right) > 0) dir = sun.clone().multiplyScalar(0.3).addScaledVector(side, -0.95).addScaledVector(up, 0.12).normalize();
    return { d, dir };
  }

  const dirFromAngles = (out: THREE.Vector3) => out.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
  const anglesFromDir = (d: THREE.Vector3) => { pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); yaw = Math.atan2(d.x, d.z); };

  function arrivalDir(id: string, out: THREE.Vector3) {
    const b = byId.get(id)!;
    if (id === 'sun') return out.set(0.25, 0.3, 1).normalize();
    const s = tmp2.copy(b.posKm).multiplyScalar(-1).normalize(); // towards the Sun
    const side = tmp3.crossVectors(s, new THREE.Vector3(0, 1, 0)).normalize();
    return out.copy(s).multiplyScalar(0.82).addScaledVector(side, 0.38).addScaledVector(new THREE.Vector3(0, 1, 0), 0.28).normalize();
  }

  /* ------------------------------------------------------------------ sizing ---- */
  let curW = 0, curH = 0, curDpr = 0;
  let adaptiveScale = 1;
  function applySize(force = false) {
    const W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, TIERS[cls].maxPixelRatio) * adaptiveScale;
    const d = Math.round(dpr * 100) / 100;
    if (!force && W === curW && H === curH && d === curDpr) return; // rule 2: never touch the canvas size unless something changed
    if (d < curDpr || curDpr === 0 || W !== curW || H !== curH || force) {
      curW = W; curH = H;
      curDpr = curDpr === 0 ? d : Math.min(curDpr, d); // quality only ever steps down
      renderer.setPixelRatio(curDpr);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      sky.uPx.value = curDpr;
    }
  }

  /* ------------------------------------------------------------------- input ---- */
  let lastInput = performance.now();
  const poke = () => { lastInput = performance.now(); };
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchD = 0, downX = 0, downY = 0, moved = 0, downT = 0;
  const labelsOut: HudLabel[] = bodies.map((b) => ({ id: b.id, name: b.name, x: 0, y: 0, r: 0, visible: false, focus: false }));

  function clampZoom() {
    const lo = minDist(focusId), hi = maxDist(focusId);
    if (dist > hi && focusId !== 'sun') {
      // Zoomed out of a planet's neighbourhood: keep the camera where it is and make the Sun the centre of the view.
      const b = byId.get(focusId)!;
      dirFromAngles(tmp);
      tmp.multiplyScalar(dist).add(b.posKm);
      focusId = 'sun';
      dist = tmp.length();
      tmp.normalize();
      anglesFromDir(tmp);
    }
    dist = Math.min(Math.max(dist, minDist(focusId)), maxDist(focusId));
    void lo;
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
  }

  const onDown = (e: PointerEvent) => {
    if (flight) { skipFlight(); }
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true; moved = 0; downX = e.clientX; downY = e.clientY; downT = performance.now();
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); }
    poke();
  };
  const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (flight) return;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchD > 0 && d > 0) { dist *= pinchD / d; clampZoom(); }
      pinchD = d;
    } else {
      yaw -= dx * 0.0052; pitch += dy * 0.0052;
      vYaw = -dx * 0.0052 * 40; vPitch = dy * 0.0052 * 40;
      clampZoom();
    }
    poke();
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragging = false;
      if (moved < 7 && performance.now() - downT < 500) { vYaw = vPitch = 0; const id = pickAt(e.clientX, e.clientY); if (id) void flyTo(id); }
    }
    pinchD = 0;
    poke();
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (flight) return;
    const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    vZoom += e.deltaY * k * 0.0011;
    poke();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  function pickAt(clientX: number, clientY: number): string | null {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    let best: string | null = null, bestD = 1e9;
    for (const l of labelsOut) {
      if (!l.visible) continue;
      const d = Math.hypot(l.x - x, l.y - y);
      const reach = Math.max(l.r, 26);
      if (d < reach && d < bestD) { best = l.id; bestD = d; }
    }
    return best && best !== focusId ? best : best === focusId ? null : null;
  }

  /* --------------------------------------------------------------- director ---- */
  function currentCamera(out: THREE.Vector3) {
    const f = byId.get(focusId)!;
    return dirFromAngles(out).multiplyScalar(dist).add(f.posKm);
  }

  async function flyTo(id: string, fo?: FlyOptions): Promise<void> {
    if (!byId.has(id)) return;
    // Flights never start until the target's programs exist. If one is missing, compile it now, while the camera is at rest.
    const need = programsFor(id);
    if (!scheduler.areReady(need)) {
      preparing = byId.get(id)!.name;
      await scheduler.ensure(need, { moving: false, visible: true });
      preparing = null;
    }
    const cam0 = currentCamera(new THREE.Vector3());
    const target = byId.get(id)!;
    const from = tmp.copy(cam0).sub(target.posKm);
    const r0 = Math.max(from.length(), 1);
    const dirA = from.clone().normalize();
    const dirB = fo?.dir ? fo.dir.clone().normalize() : arrivalDir(id, new THREE.Vector3());
    const r1 = fo?.distKm ?? arrivalDist(id);
    const dur = reducedMotion ? 0.01 : Math.min(6.5, Math.max(2.2, 1.7 + 0.3 * Math.abs(Math.log(r0 / r1))));
    return new Promise<void>((resolve) => {
      flight?.resolve();
      flight = {
        toId: id, fromId: focusId, t0: performance.now(), dur, dirA, dirB, r0, r1,
        off0: { x: viewOff.x, y: viewOff.y }, off1: { x: fo?.viewOffsetNdc?.fx ?? 0, y: fo?.viewOffsetNdc?.fy ?? 0 }, resolve,
      };
      poke();
    });
  }

  function skipFlight() {
    if (!flight) return;
    const elapsed = (performance.now() - flight.t0) / 1000;
    flight.dur = Math.min(flight.dur, elapsed + 0.3);
  }

  const qTmp = new THREE.Quaternion(), qId = new THREE.Quaternion(), qS = new THREE.Quaternion();
  function flightPose(now: number): boolean {
    const f = flight!;
    const s = Math.min(1, (now - f.t0) / 1000 / f.dur);
    const target = byId.get(f.toId)!, from = byId.get(f.fromId)!;
    qTmp.setFromUnitVectors(f.dirA, f.dirB);
    qS.copy(qId.identity()).slerp(qTmp, ease(s));
    const dir = tmp.copy(f.dirA).applyQuaternion(qS);
    const r = Math.exp(Math.log(f.r0) + (Math.log(f.r1) - Math.log(f.r0)) * ease(s));
    camKm.copy(dir).multiplyScalar(r).add(target.posKm);
    lookKm.copy(from.posKm).lerp(target.posKm, smoothstep(0.1, 0.85, s));
    viewOff.x = f.off0.x + (f.off1.x - f.off0.x) * ease(s);
    viewOff.y = f.off0.y + (f.off1.y - f.off0.y) * ease(s);
    if (s >= 1) {
      focusId = f.toId;
      viewOff.x = f.off1.x; viewOff.y = f.off1.y;
      dist = f.r1;
      anglesFromDir(f.dirB);
      vYaw = vPitch = vZoom = 0;
      const done = f.resolve;
      flight = null;
      done();
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------- frame ---- */
  const frameTimes = new Float32Array(1500);
  const cpuTimes = new Float32Array(1500), renderTimes = new Float32Array(1500);
  let frameCount = 0;
  let raf = 0;
  let last = performance.now();
  let lastRendered = last;
  let lastTDays = clock.tDays;
  let started = false;
  let fpsAcc = 0, fpsN = 0, fps = 60;
  const hud: HudState = {
    focusId, focusName: '', distKm: 0, rung: 'system', flying: false, preparing: null, tDays: 0, date: new Date(), speed: 1, sunAU: null, lightSeconds: null, fps: 60,
  };
  const ndc = new THREE.Vector3();

  function updateBodies(dtSimDays: number) {
    const spinFactor = clock.speed <= 86_400 ? 1 : 86_400 / clock.speed;
    for (const b of bodies) {
      if (b.id !== 'sun') {
        const p = toRender(heliocentricKm(b.id, clock.tDays));
        b.posKm.set(p[0], p[1], p[2]);
      }
      b.spin += ((dtSimDays * 24) / b.rotHours) * Math.PI * 2 * spinFactor;
    }
    for (const b of bodies) {
      if (b.id === 'sun') { b.light.set(0, 0, 1); continue; }
      b.light.copy(b.posKm).multiplyScalar(-1).normalize();
    }
  }

  function place() {
    camera.position.set(0, 0, 0);
    const R = byId.get(focusId)!;
    void R;
    tmp.copy(lookKm).sub(camKm).multiplyScalar(1 / S);
    camera.up.set(0, 1, 0);
    camera.lookAt(tmp);
    camera.updateMatrixWorld();
    const sunRel = tmp.copy(sunRT.posKm).sub(camKm);
    const sunDist = sunRel.length();
    sunMesh.position.copy(sunRel).multiplyScalar(1 / S);
    sunMesh.scale.setScalar(sunRT.radiusKm / S);
    sunMesh.quaternion.copy(sunRT.tilt).multiply(qS.setFromAxisAngle(Y_AXIS, sunRT.spin));
    corona.position.copy(sunMesh.position);
    // The glow quad is at least ~1.2 degrees wide, so the Sun is still a glare when it is a speck.
    const minHalf = sunDist * Math.tan(0.9 * DEG);
    const halfKm = Math.max(sunRT.radiusKm * 6, minHalf);
    coronaUniforms.uHalf.value = halfKm / S;
    coronaUniforms.uK.value = halfKm / sunRT.radiusKm;
    coronaUniforms.uHalo.value = Math.min(1, Math.max(0, (halfKm / sunRT.radiusKm - 6) / 80)) * 1.0 + 0.0;
    const mat = (p: number) => p;
    void mat;

    for (const b of bodies) {
      if (b.id === 'sun') continue;
      const rel = tmp.copy(b.posKm).sub(camKm).multiplyScalar(1 / S);
      b.mesh.position.copy(rel);
      b.mesh.scale.setScalar(b.radiusKm / S);
      b.mesh.quaternion.copy(b.tilt).multiply(qS.setFromAxisAngle(Y_AXIS, b.spin));
      if (b.ring) {
        b.ring.position.copy(rel);
        b.ring.scale.setScalar(b.radiusKm / S);
        b.ring.quaternion.copy(b.tilt);
      }
      if (b.orbit) {
        b.orbit.position.copy(tmp.copy(sunRT.posKm).sub(camKm).multiplyScalar(1 / S));
        b.orbit.scale.setScalar(1 / S);
        // Fade the line out when the camera is close to the body, so the line does not draw through the planet.
        const near = camKm.distanceTo(b.posKm) / b.radiusKm;
        const fadeNear = smoothstep(30, 400, near);
        const a = (focusId === b.id ? 0.5 : 0.26) * fadeNear;
        (b.orbit.material as THREE.ShaderMaterial).uniforms.uAlpha.value = a;
        b.orbit.visible = a > 0.004;
      }
    }
  }

  function project(): void {
    const H = canvas.clientHeight, W = canvas.clientWidth;
    const tanHalf = Math.tan((FOV * DEG) / 2);
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], l = labelsOut[i];
      const rel = tmp.copy(b.posKm).sub(camKm);
      const d = rel.length();
      rel.multiplyScalar(1 / S);
      const v = tmp2.copy(rel).applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z >= 0;
      ndc.copy(rel).project(camera);
      l.x = (ndc.x * 0.5 + 0.5) * W;
      l.y = (-ndc.y * 0.5 + 0.5) * H;
      l.r = d > b.radiusKm ? (Math.tan(Math.asin(Math.min(1, b.radiusKm / d))) / tanHalf) * (H / 2) : H;
      l.visible = !behind && l.x > -40 && l.x < W + 40 && l.y > -40 && l.y < H + 40;
      l.focus = b.id === (flight ? flight.toId : focusId);
    }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const idle = now - lastInput > IDLE_AFTER_MS && !flight;
    if (now - last < (idle ? IDLE_FRAME_MS : FRAME_MS)) return;
    const c0 = performance.now();
    const dtRealRaw = (now - last) / 1000;
    const dtReal = Math.min(dtRealRaw, 0.05);
    last = now;
    if (frameCount > 0) frameTimes[frameCount % frameTimes.length] = (now - lastRendered);
    frameCount++;
    const lastFrameMs = now - lastRendered;
    lastRendered = now;
    governor.frame(lastFrameMs, now, idle);
    fpsAcc += lastFrameMs; fpsN++;
    if (fpsAcc > 500) { fps = Math.round((1000 * fpsN) / fpsAcc); fpsAcc = 0; fpsN = 0; }

    applySize();

    // Time. During a flight the clock never runs faster than 1 hour per second, so the bodies do not slide away from the camera.
    const effSpeed = flight ? Math.min(clock.speed, 3600) : clock.speed;
    const prev = clock.speed;
    clock.speed = effSpeed;
    clock.advance(dtReal);
    clock.speed = prev;
    uTime.value += dtReal;
    const dtSim = clock.tDays - lastTDays;
    lastTDays = clock.tDays;
    updateBodies(dtSim);

    // Camera: either on a flight path, or orbiting the focus with a little inertia.
    let moving = !!flight || dragging;
    if (flight) {
      flightPose(now);
    } else {
      const k = Math.exp(-dtReal * 4.2);
      if (!dragging) {
        yaw += vYaw * dtReal; pitch += vPitch * dtReal;
        vYaw *= k; vPitch *= k;
        if (idle === false && now - lastInput > 4000 && !reducedMotion) yaw += 0.025 * dtReal; // slow cinematic drift when left alone
      }
      if (Math.abs(vZoom) > 1e-4) { dist *= Math.exp(vZoom * Math.min(1, dtReal * 9)); vZoom *= Math.exp(-dtReal * 7); moving = true; }
      if (Math.abs(vYaw) > 0.01 || Math.abs(vPitch) > 0.01) moving = true;
      clampZoom();
      const f = byId.get(focusId)!;
      currentCamera(camKm);
      lookKm.copy(f.posKm);
    }
    applyViewOffset();
    place();

    scheduler.tick({ moving, visible: true, idleMs: now - lastInput, lastFrameMs, now });
    const r0 = performance.now();
    renderer.render(scene, camera);
    renderTimes[frameCount % renderTimes.length] = performance.now() - r0;

    project();
    const fb = byId.get(flight ? flight.toId : focusId)!;
    const camToFocus = camKm.distanceTo(fb.posKm);
    hud.focusId = fb.id; hud.focusName = fb.name; hud.distKm = camToFocus; hud.flying = !!flight; hud.preparing = preparing;
    hud.rung = camToFocus < fb.radiusKm * 40 ? 'body' : 'system';
    hud.tDays = clock.tDays; hud.date = clock.date; hud.speed = clock.speed; hud.fps = fps;
    hud.sunAU = fb.id === 'sun' ? null : fb.posKm.length() / KM_PER_AU;
    hud.lightSeconds = fb.id === 'sun' ? null : fb.posKm.length() / C_KM_S;
    opts.onHud(hud, labelsOut);
    cpuTimes[frameCount % cpuTimes.length] = performance.now() - c0;
  }

  const onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf && started) { last = lastRendered = performance.now(); lastInput = last; raf = requestAnimationFrame(frame); }
  };
  document.addEventListener('visibilitychange', onVisibility);

  /* --------------------------------------------------------------- handle ---- */
  const handle: ExploreHandle = {
    scheduler,
    clock,
    async warmCore(onProgress) {
      applySize(true);
      await scheduler.warmAll(CORE_JOBS, { moving: false, visible: false }, onProgress);
      renderer.clear();
    },
    start() {
      if (started) return;
      started = true;
      last = lastRendered = performance.now();
      lastInput = last;
      raf = requestAnimationFrame(frame);
    },
    placeOverview() {
      focusId = 'sun';
      dist = overviewDist() * 1.5;
      yaw = 0.55; pitch = 0.9;
      vYaw = vPitch = vZoom = 0;
      updateBodies(0);
      currentCamera(camKm);
      lookKm.copy(sunRT.posKm);
    },
    flyTo,
    overview() {
      return flyTo('sun', { distKm: overviewDist(), dir: new THREE.Vector3(0.3, 0.85, 0.45) });
    },
    isFocus: (id) => (flight ? flight.toId : focusId) === id,
    skipFlight,
    beginMatched(m) {
      updateBodies(0);
      const { d, dir } = matchedCamera(m);
      focusId = m.id;
      dist = d;
      anglesFromDir(dir);
      viewOff.x = m.fx; viewOff.y = m.fy;
      vYaw = vPitch = vZoom = 0;
      currentCamera(camKm);
      lookKm.copy(byId.get(m.id)!.posKm);
      // Project once now, so the picture can be read back before the first frame has run.
      applySize(true);
      applyViewOffset();
      place();
      project();
    },
    flyToMatched(m) {
      const { d, dir } = matchedCamera(m);
      return flyTo(m.id, { distKm: d, dir, viewOffsetNdc: { fx: m.fx, fy: m.fy } });
    },
    focusScreen() {
      const l = labelsOut.find((x) => x.focus);
      return l ? { id: l.id, x: l.x, y: l.y, r: l.r } : null;
    },
    orbit(dYaw, dPitch) { yaw += dYaw; pitch += dPitch; clampZoom(); poke(); },
    zoom(factor) { dist *= factor; clampZoom(); poke(); },
    setSpeed(v) { clock.speed = v; poke(); },
    resetToNow() { clock.setUnixMs(Date.now()); lastTDays = clock.tDays; poke(); },
    resize() { applySize(); },
    poke,
    isFlying: () => !!flight,
    stats() {
      const n = Math.min(frameCount - 1, frameTimes.length);
      const arr = Array.from(frameTimes.slice(0, n)).filter((x) => x > 0).sort((a, b) => a - b);
      const q = (p: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : 0);
      const pct = (buf: Float32Array) => {
        const a = Array.from(buf.slice(0, Math.min(frameCount, buf.length))).filter((x) => x > 0).sort((x, y) => x - y);
        const qq = (p: number) => (a.length ? +a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(2) : 0);
        return { p50: qq(0.5), p95: qq(0.95), max: qq(1) };
      };
      return {
        cpu: pct(cpuTimes), render: pct(renderTimes),
        frames: frameCount, p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +(arr[arr.length - 1] ?? 0).toFixed(2),
        over25: arr.filter((x) => x > 25).length, over50: arr.filter((x) => x > 50).length, tier: cls, dpr: curDpr,
        parallelCompile: scheduler.parallel, ledger: scheduler.ledger.slice(), worstVisibleStallMs: scheduler.worstVisibleStallMs,
        compileWhileMoving: scheduler.compileWhileMovingCount, programs: renderer.info.programs?.length ?? 0,
        drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures, stepDowns,
      };
    },
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      started = false;
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      flight?.resolve();
      flight = null;
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss(); // hand the GPU memory back to the Journey straight away (matters on iOS)
    },
  };
  void BODIES;
  return handle;
}
