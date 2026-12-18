/**
 * Stage 2.0 spike: a tiled planet surface (dev only, not imported by the site).
 *
 * A cube-sphere quadtree. Each frame the CPU picks the tiles the camera needs (one texel per screen pixel, horizon and frustum culled),
 * the GPU generates missing tiles into a layer of one texture array (a few per frame, nearest first, one level finer than the best
 * tile already resident), and every needed tile is drawn as an instanced patch. A tile that is not ready yet is drawn from its nearest
 * resident ancestor (blurry, then sharpening). Relief is a baked gradient (F4): the tile holds slope along u and v plus height, and the
 * normal is rebuilt from the slope. Albedo is computed per pixel from height, slope and latitude, so a tile is 4 bytes per texel.
 * Tile texels sit exactly on the tile edge, so neighbouring tiles of the same level agree on their shared border; patches of different
 * levels are joined with skirts instead of stitching.
 *
 * Known simplifications: no displacement of the geometry (flat patches on the sphere), no mip chain on tiles, no atmosphere, float32
 * positions in km from the planet centre (fine down to roughly 100 km altitude, not below).
 */
import * as THREE from 'three';
import { CUBE_GLSL, NOISE_GLSL } from '../glsl';
import { FULLSCREEN_VERT } from './shaders';

export const R_KM = 6371;
export const FACE_KM = (Math.PI / 2) * R_KM;
const HK = 14; // km of relief represented by a height of 1

export interface TileOptions { tilePx?: number; layers?: number; grid?: number; maxLevel?: number; budget?: number; pxScale?: number; sea?: number; lodBias?: number }
export interface FrameStats {
  needed: number; neededAtFullLevel: number; sharpness: number; resident: number; generated: number; generateCpuMs: number; generateGpuMs: number;
  drawn: number; queued: number; evicted: number;
}
interface Slot { key: string; layer: number; used: number; level: number; pinned: boolean }
interface Leaf { face: number; level: number; ix: number; iy: number; dist: number }

const GEN_FRAG = /* glsl */ `precision highp float; varying vec2 vUv; uniform float uFace, uOct, uP, uHK, uR; uniform vec3 uRect;
${NOISE_GLSL}
${CUBE_GLSL}
float tf(vec3 p, float oct){ float s = 0., a = .34, f = 1.; for (int i = 0; i < 5; i++){ if (float(i) >= oct) break; s += a*vnoise(p*f + float(i)*7.31); a *= .62; f *= 2.01; } return s; }
// detail: amplitude falls slowly (gain .76) from ~300 km down to ~10 km, then at .5 per octave so slope stops growing toward the texel scale
float td(vec3 p, float oct){ float s = 0., a = .030, f = 32.; for (int i = 0; i < 24; i++){ if (float(i) + 5. >= oct) break; float n = 1. - abs(2.*vnoise(p*f + float(i)*3.17) - 1.); s += a*(n - .4); a *= (i < 5 ? .76 : .5); f *= 2.01; } return s; }
float elev(vec3 p, float oct){
  vec3 q = p + .22*(vec3(vnoise(p*1.9 + 3.1), vnoise(p*1.9 + 8.2), vnoise(p*1.9 + 5.7)) - .5);
  float base = tf(q*1.25, 5.);
  float mtn = smoothstep(.40, .70, tf(q*.9 + 7., 4.) / .85);
  float ridge = 1. - abs(2.*vnoise(q*3.1 + 1.7) - 1.);
  float coarse = base*.9 + ridge*ridge*.22*mtn + .06;
  return coarse + td(q*1.25, oct + 5.) * (.25 + 1.5*mtn) * smoothstep(.48, .56, coarse);
}
void main(){
  vec2 ij = vUv*uP - .5;
  vec2 uv = uRect.xy + uRect.z*ij/(uP - 1.);
  float e = uRect.z/(uP - 1.)*.5;
  vec3 p = cubeDir(uFace, uv);
  vec3 pu1 = cubeDir(uFace, uv + vec2(e, 0.)), pu0 = cubeDir(uFace, uv - vec2(e, 0.)), pv1 = cubeDir(uFace, uv + vec2(0., e)), pv0 = cubeDir(uFace, uv - vec2(0., e));
  float h = elev(p, uOct);
  float gu = (elev(pu1, uOct) - elev(pu0, uOct))*uHK/(length(pu1 - pu0)*uR);
  float gv = (elev(pv1, uOct) - elev(pv0, uOct))*uHK/(length(pv1 - pv0)*uR);
  gl_FragColor = vec4(clamp(vec2(gu, gv) + .5, 0., 1.), clamp(h, 0., 1.), 1.);
}`;

const PATCH_VERT = /* glsl */ `precision highp float; precision highp sampler2DArray;
${CUBE_GLSL}
attribute vec3 aGrid; attribute vec4 iTile; attribute vec4 iSub; attribute float iLevel;
uniform float uR, uFaceKm;
varying vec3 vDir; varying vec3 vTu; varying vec3 vTv; varying vec3 vTex; varying float vLevel; varying vec3 vPosW;
void main(){
  vec2 uv = iTile.yz + aGrid.xy*iTile.w;
  vec3 d = normalize(cubeDir(iTile.x, uv));
  float e = iTile.w/48.;
  vTu = normalize(cubeDir(iTile.x, uv + vec2(e, 0.)) - cubeDir(iTile.x, uv - vec2(e, 0.)));
  vTv = normalize(cubeDir(iTile.x, uv + vec2(0., e)) - cubeDir(iTile.x, uv - vec2(0., e)));
  float skirt = aGrid.z*iTile.w*uFaceKm*.035;
  vec3 pos = d*(uR - skirt);
  vTex = vec3(iSub.xy + aGrid.xy*iSub.z, iSub.w);
  vDir = d; vLevel = iLevel; vPosW = pos;
  gl_Position = projectionMatrix*viewMatrix*vec4(pos, 1.);
}`;

const PATCH_FRAG = /* glsl */ `precision highp float; precision highp sampler2DArray;
uniform sampler2DArray tTiles; uniform vec3 uSun; uniform float uSea, uP, uTint;
varying vec3 vDir; varying vec3 vTu; varying vec3 vTv; varying vec3 vTex; varying float vLevel; varying vec3 vPosW;
float sst(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
void main(){
  vec2 tuv = (vTex.xy*(uP - 1.) + .5)/uP;
  vec4 s = texture(tTiles, vec3(tuv, vTex.z));
  float h = s.b; vec2 g = s.rg - .5;
  vec3 up = normalize(vDir);
  vec3 N = normalize(up - g.x*vTu - g.y*vTv);
  float water = 1. - sst(uSea - .004, uSea + .004, h);
  float slope = length(g);
  float lat = abs(up.y);
  vec3 low = mix(vec3(.13, .24, .08), vec3(.33, .29, .17), sst(.0, .18, h - uSea));
  vec3 rock = vec3(.34, .31, .28);
  vec3 alb = mix(low, rock, max(sst(.10, .32, slope), sst(.22, .42, h - uSea)));
  alb = mix(alb, vec3(.85, .87, .9), max(sst(.42, .55, h - uSea), sst(.78, .9, lat))*(1. - sst(.5, .7, slope)));
  vec3 deep = mix(vec3(.008, .035, .10), vec3(.03, .17, .27), sst(uSea - .16, uSea, h));
  alb = mix(alb, deep, water);
  vec3 L = normalize(uSun), V = normalize(cameraPosition - vPosW);
  vec3 Nw = mix(N, up, water);
  float ndl = dot(Nw, L), ndlg = dot(up, L);
  float diff = max(ndl, 0.)*sst(-.05, .12, ndlg);
  vec3 col = alb*(.012 + 1.25*diff);
  vec3 R = reflect(-L, up); float spec = (.5*pow(max(dot(R, V), 0.), 180.) + .06*pow(max(dot(R, V), 0.), 20.))*water*sst(0., .15, ndlg);
  col += vec3(1., .95, .85)*spec;
  float ndv = max(dot(up, V), 0.);
  col += vec3(.22, .45, .95)*pow(1. - ndv, 3.5)*.45*sst(-.1, .35, ndlg);
  if (uTint > 2.5){ gl_FragColor = vec4(vec3((h - uSea)*3. + .5), 1.); return; }
  if (uTint > 1.5){ gl_FragColor = vec4(vec3(length(g)*10.), 1.); return; }
  if (uTint > .5){ vec3 tc = .5 + .5*cos(6.2831*(vLevel*.115 + vec3(0., .33, .67))); col = mix(col, tc*(.25 + diff), .55); }
  gl_FragColor = vec4(pow(1. - exp(-col*1.2), vec3(1./2.2)), 1.);
}`;

const FACES: number[][][] = [
  [[0, 0, 1], [0, 1, 0], [1, 0, 0]], [[0, 0, -1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
];
/** Direction for a cube face and uv in [0,1], identical to cubeDir() in GLSL (same face table as app/lib/universe/glsl/cube.ts). */
function cubeDirJs(face: number, u: number, v: number, out: THREE.Vector3) {
  const sc = u * 2 - 1, tc = v * 2 - 1;
  switch (face) {
    case 0: out.set(1, -tc, -sc); break; case 1: out.set(-1, -tc, sc); break; case 2: out.set(sc, 1, tc); break;
    case 3: out.set(sc, -1, -tc); break; case 4: out.set(sc, -tc, 1); break; default: out.set(-sc, -tc, -1);
  }
  return out.normalize();
}
void FACES;

export class TiledPlanet {
  readonly mesh: THREE.Mesh;
  readonly tileBytes: number;
  readonly layers: number;
  readonly tilePx: number;
  stats: FrameStats = { needed: 0, neededAtFullLevel: 0, sharpness: 1, resident: 0, generated: 0, generateCpuMs: 0, generateGpuMs: 0, drawn: 0, queued: 0, evicted: 0 };
  /** When true, every generated tile is followed by a GPU sync so `generateGpuMs` is real (slower; for measurements). */
  timeGeneration = false;
  budget: number;
  tint = false;
  debug = 0;
  totalGenerated = 0;

  private readonly r: THREE.WebGLRenderer;
  private readonly rt: THREE.WebGLArrayRenderTarget;
  private readonly genScene = new THREE.Scene();
  private readonly genCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly genMat: THREE.ShaderMaterial;
  private readonly drawMat: THREE.ShaderMaterial;
  private readonly resident = new Map<string, Slot>();
  private readonly free: number[] = [];
  private readonly maxLevel: number;
  private readonly pxScale: number;
  /** Levels of detail to give up: 0 = at most one texel per screen pixel (strict), 0.5 = up to 1.4 texels per pixel (about half the tiles). */
  lodBias: number;
  private readonly px = new Uint8Array(4);
  private readonly iTile: THREE.InstancedBufferAttribute;
  private readonly iSub: THREE.InstancedBufferAttribute;
  private readonly iLevel: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private frame = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m4 = new THREE.Matrix4();
  private readonly tmp = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private static readonly MAX_INSTANCES = 1536;

  constructor(renderer: THREE.WebGLRenderer, o: TileOptions = {}) {
    this.r = renderer;
    this.tilePx = o.tilePx ?? 256; this.layers = o.layers ?? 160; this.maxLevel = o.maxLevel ?? 10; this.budget = o.budget ?? 2; this.pxScale = o.pxScale ?? 1; this.lodBias = o.lodBias ?? 0;
    const sea = o.sea ?? 0.5;
    this.tileBytes = this.tilePx * this.tilePx * 4;
    this.rt = new THREE.WebGLArrayRenderTarget(this.tilePx, this.tilePx, this.layers, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.rt.texture.generateMipmaps = false; this.rt.texture.wrapS = this.rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    for (let i = this.layers - 1; i >= 0; i--) this.free.push(i);

    this.genMat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: GEN_FRAG, uniforms: { uFace: { value: 0 }, uOct: { value: 8 }, uP: { value: this.tilePx }, uHK: { value: HK }, uR: { value: R_KM }, uRect: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.genMat); q.frustumCulled = false; this.genScene.add(q);

    // patch grid with skirts
    const N = o.grid ?? 24; const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(i / N, j / N, 0);
    const vid = (i: number, j: number) => j * (N + 1) + i;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = vid(i, j), b = vid(i + 1, j), c = vid(i, j + 1), d = vid(i + 1, j + 1); idx.push(a, b, c, b, d, c); }
    const edges: Array<Array<[number, number]>> = [[], [], [], []];
    for (let k = 0; k <= N; k++) { edges[0].push([k, 0]); edges[1].push([k, N]); edges[2].push([0, k]); edges[3].push([N, k]); }
    for (const e of edges) {
      const base = pos.length / 3;
      for (const [i, j] of e) pos.push(i / N, j / N, 1);
      for (let k = 0; k < N; k++) { const a = vid(...e[k]), b = vid(...e[k + 1]), c = base + k, d = base + k + 1; idx.push(a, b, c, b, d, c); }
    }
    const grid = new THREE.Float32BufferAttribute(pos, 3);
    this.geometry.setAttribute('position', grid); this.geometry.setAttribute('aGrid', grid); this.geometry.setIndex(idx);
    const M = TiledPlanet.MAX_INSTANCES;
    this.iTile = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iSub = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iLevel = new THREE.InstancedBufferAttribute(new Float32Array(M), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('iTile', this.iTile); this.geometry.setAttribute('iSub', this.iSub); this.geometry.setAttribute('iLevel', this.iLevel);
    this.geometry.instanceCount = 0;
    this.drawMat = new THREE.ShaderMaterial({ vertexShader: PATCH_VERT, fragmentShader: PATCH_FRAG, side: THREE.DoubleSide, uniforms: { tTiles: { value: this.rt.texture }, uSun: { value: new THREE.Vector3(0.7, 0.3, 0.6).normalize() }, uSea: { value: sea }, uP: { value: this.tilePx }, uTint: { value: 0 }, uR: { value: R_KM }, uFaceKm: { value: FACE_KM } } });
    this.mesh = new THREE.Mesh(this.geometry, this.drawMat); this.mesh.frustumCulled = false;

    // pin levels 0 and 1 (30 tiles): every fallback chain ends in a resident tile
    for (let f = 0; f < 6; f++) { this.make(f, 0, 0, 0, true); for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) this.make(f, 1, x, y, true); }
    this.r.setRenderTarget(null);
  }

  get residentCount() { return this.resident.size; }
  get memoryMB() { return (this.layers * this.tileBytes) / 1048576; }
  setSun(v: THREE.Vector3) { (this.drawMat.uniforms.uSun.value as THREE.Vector3).copy(v).normalize(); }

  private key(f: number, l: number, x: number, y: number) { return `${f}/${l}/${x}/${y}`; }

  private take(): number | null {
    if (this.free.length) return this.free.pop()!;
    let worst: Slot | null = null;
    for (const s of this.resident.values()) if (!s.pinned && s.used < this.frame && (!worst || s.used < worst.used)) worst = s;
    if (!worst) return null;
    this.resident.delete(worst.key); this.stats.evicted++;
    return worst.layer;
  }

  private make(f: number, l: number, x: number, y: number, pinned = false): boolean {
    const layer = this.take(); if (layer === null) return false;
    const n = 2 ** l, u = this.genMat.uniforms;
    u.uFace.value = f; (u.uRect.value as THREE.Vector3).set(x / n, y / n, 1 / n); u.uOct.value = Math.max(8, l + 8);
    this.r.setRenderTarget(this.rt, layer); this.r.render(this.genScene, this.genCam);
    if (this.timeGeneration) { const gl = this.r.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px); } // reading one pixel waits for the GPU
    const k = this.key(f, l, x, y);
    this.resident.set(k, { key: k, layer, used: this.frame, level: l, pinned });
    this.totalGenerated++;
    return true;
  }

  /** Tiles the camera needs (finest level wanted per screen pixel), nearest first. */
  private select(camera: THREE.PerspectiveCamera, heightPx: number): Leaf[] {
    this.camPos.copy(camera.position);
    const camDist = this.camPos.length(), horizonCos = Math.min(1, R_KM / camDist), horizon = Math.acos(horizonCos);
    const camDir = this.camPos.clone().normalize();
    const pixelAngle = (2 * Math.tan((camera.fov * Math.PI) / 360)) / heightPx;
    const out: Leaf[] = [];
    const c = new THREE.Vector3(), sphere = new THREE.Sphere();
    const visit = (face: number, level: number, ix: number, iy: number) => {
      const n = 2 ** level; cubeDirJs(face, (ix + 0.5) / n, (iy + 0.5) / n, c);
      const angR = (Math.PI / 2 / n) * 0.8;
      const ang = Math.acos(Math.min(1, c.dot(camDir)));
      if (ang - angR > horizon) return;
      sphere.center.copy(c).multiplyScalar(R_KM); sphere.radius = angR * R_KM * 1.15 + 15;
      if (!this.frustum.intersectsSphere(sphere)) return;
      const dist = Math.max(this.tmp.copy(sphere.center).sub(this.camPos).length() - sphere.radius * 0.6, 0.5);
      const want = Math.min(this.maxLevel, Math.max(1, Math.ceil(Math.log2(FACE_KM / (this.tilePx * dist * pixelAngle * this.pxScale)) - this.lodBias)));
      if (level >= want) { out.push({ face, level, ix, iy, dist }); return; }
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) visit(face, level + 1, ix * 2 + dx, iy * 2 + dy);
    };
    for (let f = 0; f < 6; f++) visit(f, 0, 0, 0);
    return out.sort((a, b) => a.dist - b.dist);
  }

  /** Nearest resident tile at or above a leaf: returns slot and the sub-rectangle of that tile the leaf covers. */
  private fallback(L: Leaf): { slot: Slot; sx: number; sy: number; ss: number } | null {
    for (let d = 0; d <= L.level; d++) {
      const l = L.level - d, ax = L.ix >> d, ay = L.iy >> d, s = this.resident.get(this.key(L.face, l, ax, ay));
      if (s) { const m = 2 ** d; return { slot: s, sx: (L.ix - ax * m) / m, sy: (L.iy - ay * m) / m, ss: 1 / m }; }
    }
    return null;
  }

  update(camera: THREE.PerspectiveCamera, heightPx: number): FrameStats {
    this.frame++;
    camera.updateMatrixWorld();
    this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.m4);
    const st: FrameStats = { needed: 0, neededAtFullLevel: 0, sharpness: 1, resident: 0, generated: 0, generateCpuMs: 0, generateGpuMs: 0, drawn: 0, queued: 0, evicted: 0 };
    this.stats = st;
    const leaves = this.select(camera, heightPx);
    st.needed = leaves.length;

    // what to generate: for every leaf that is not resident, the child of its nearest resident ancestor on the way to it
    const want = new Map<string, { f: number; l: number; x: number; y: number; dist: number }>();
    for (const L of leaves) {
      if (this.resident.has(this.key(L.face, L.level, L.ix, L.iy))) { const s = this.resident.get(this.key(L.face, L.level, L.ix, L.iy))!; s.used = this.frame; continue; }
      for (let d = 1; d <= L.level; d++) {
        const l = L.level - d;
        if (this.resident.has(this.key(L.face, l, L.ix >> d, L.iy >> d))) {
          const cl = l + 1, cx = L.ix >> (d - 1), cy = L.iy >> (d - 1), k = this.key(L.face, cl, cx, cy);
          if (!want.has(k)) want.set(k, { f: L.face, l: cl, x: cx, y: cy, dist: L.dist });
          break;
        }
      }
    }
    const queue = [...want.values()].sort((a, b) => a.dist - b.dist);
    st.queued = queue.length;
    const t0 = performance.now();
    for (let i = 0; i < Math.min(this.budget, queue.length); i++) {
      const q = queue[i]; const g0 = performance.now();
      if (!this.make(q.f, q.l, q.x, q.y)) break;
      st.generated++;
      if (this.timeGeneration) st.generateGpuMs += performance.now() - g0;
    }
    st.generateCpuMs = performance.now() - t0;
    this.r.setRenderTarget(null);

    // draw list
    let n = 0, full = 0;
    const T = this.iTile.array as Float32Array, S = this.iSub.array as Float32Array, V = this.iLevel.array as Float32Array;
    for (const L of leaves) {
      if (n >= TiledPlanet.MAX_INSTANCES) break;
      const fb = this.fallback(L); if (!fb) continue;
      fb.slot.used = this.frame;
      if (fb.ss === 1) full++;
      const size = 1 / 2 ** L.level;
      T[n * 4] = L.face; T[n * 4 + 1] = L.ix * size; T[n * 4 + 2] = L.iy * size; T[n * 4 + 3] = size;
      S[n * 4] = fb.sx; S[n * 4 + 1] = fb.sy; S[n * 4 + 2] = fb.ss; S[n * 4 + 3] = fb.slot.layer;
      V[n] = L.level; n++;
    }
    this.iTile.needsUpdate = true; this.iSub.needsUpdate = true; this.iLevel.needsUpdate = true;
    this.geometry.instanceCount = n;
    this.drawMat.uniforms.uTint.value = this.debug ? this.debug : this.tint ? 1 : 0;
    st.drawn = n; st.neededAtFullLevel = full; st.sharpness = leaves.length ? full / leaves.length : 1; st.resident = this.resident.size;
    return st;
  }

  /** Forget every tile except the pinned roots (a cold start, for measuring a descent from nothing). */
  clear() {
    for (const [k, s] of this.resident) if (!s.pinned) { this.resident.delete(k); this.free.push(s.layer); }
    this.totalGenerated = 0;
  }

  /** Generate `count` tiles at one level in a row (cold cache), one GPU sync at the end: the real cost per tile when work is batched. */
  benchGenerate(count: number, level: number): { msPerTile: number; wallMs: number } {
    this.clear(); this.frame++;
    const n = 2 ** level, t0 = performance.now(); let made = 0;
    for (let i = 0; made < count && i < count * 4; i++) { if (this.make(i % 6, level, (i * 7) % n, (i * 13) % n)) made++; }
    const gl = this.r.getContext(); this.r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    const wall = performance.now() - t0; this.clear();
    return { msPerTile: +(wall / Math.max(1, made)).toFixed(2), wallMs: +wall.toFixed(1) };
  }

  /** Tiles still missing at their wanted level (0 when the picture is as sharp as it will get from this camera). */
  get pending() { return this.stats.queued; }

  dispose() { this.rt.dispose(); this.geometry.dispose(); this.genMat.dispose(); this.drawMat.dispose(); }
}
