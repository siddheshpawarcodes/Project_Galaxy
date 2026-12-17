/**
 * Procedural-fidelity prototype page (dev tool, never deployed). Earth, Jupiter, Saturn with rings at three detail levels, optional
 * bloom, orbit/zoom controls, and a measurement API (`window.__lab`) used by tools/fidelity/run.mjs and by the on-device `?auto=1` run.
 *
 *   /lab?planet=earth|jupiter|saturn&level=0|1|2&dist=<planet radii>&bloom=0|1      interactive
 *   /lab?auto=1&label=<device>                                                         runs the whole matrix and POSTs a report
 */
import * as THREE from 'three';
import { FULLSCREEN_VERT, BLOOM_BLUR, BLOOM_BRIGHT, BLOOM_COMPOSITE } from '../../app/lib/universe/proto/shaders';
import { LEVELS, Lab, type Level, type PlanetName } from '../../app/lib/universe/proto/lab';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const hud = document.getElementById('hud') as HTMLElement;
const logEl = document.getElementById('log') as HTMLElement;
const bar = document.getElementById('bar') as HTMLElement;
const coarse = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setClearColor(0x000004, 1);
const gl = renderer.getContext();
const canBloom = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));

/* ---------------------------------------------------------------- state */
let planet = (q.get('planet') as PlanetName) || 'earth';
let level: Level = LEVELS[Number(q.get('level') ?? 1)] ?? LEVELS[1];
let bloomOn = q.get('bloom') === '1' && canBloom;
let lab = new Lab(renderer, bloomOn);
let dist = Number(q.get('dist') ?? 3.2), yaw = Number(q.get('yaw') ?? 0.1), pitch = Number(q.get('pitch') ?? 0.12);
let W = 0, H = 0, dpr = 0;

/* ---------------------------------------------------------------- optional bloom (half-resolution bright pass + separable blur) */
class Bloom {
  private rt!: THREE.WebGLRenderTarget; private a!: THREE.WebGLRenderTarget; private b!: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private quad: THREE.Mesh;
  private bright = this.m(BLOOM_BRIGHT, { tMap: { value: null }, uThr: { value: 1 } });
  private blur = this.m(BLOOM_BLUR, { tMap: { value: null }, uDir: { value: new THREE.Vector2() } });
  private comp = this.m(BLOOM_COMPOSITE, { tScene: { value: null }, tBloom: { value: null }, uAmt: { value: 0.7 } });
  constructor(private r: THREE.WebGLRenderer) {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bright);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  private m(frag: string, uniforms: Record<string, { value: unknown }>) {
    return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  }
  resize(w: number, h: number) {
    [this.rt, this.a, this.b].forEach((t) => t?.dispose());
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true });
    this.a = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), o);
    this.b = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), o);
  }
  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.r;
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, camera);
    const pass = (mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { this.quad.material = mat; r.setRenderTarget(to); r.render(this.scene, this.cam); };
    this.bright.uniforms.tMap.value = this.rt.texture; pass(this.bright, this.a);
    for (let i = 0; i < 2; i++) {
      this.blur.uniforms.tMap.value = this.a.texture; this.blur.uniforms.uDir.value.set(1/this.a.width, 0); pass(this.blur, this.b);
      this.blur.uniforms.tMap.value = this.b.texture; this.blur.uniforms.uDir.value.set(0, 1/this.a.height); pass(this.blur, this.a);
    }
    this.comp.uniforms.tScene.value = this.rt.texture; this.comp.uniforms.tBloom.value = this.a.texture; pass(this.comp, null);
  }
}
let bloom: Bloom | null = null;

/* ---------------------------------------------------------------- sizing, camera */
function resize(force = false) {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  const d = Math.min(devicePixelRatio || 1, level.maxDpr);
  if (!force && w === W && h === H && d === dpr) return;
  W = w; H = h; dpr = d;
  renderer.setPixelRatio(d); renderer.setSize(w, h, false);
  lab.camera.aspect = w/h; lab.camera.updateProjectionMatrix();
  lab.setPixelRatio(d);
  bloom?.resize(Math.floor(w*d), Math.floor(h*d));
}
function placeCamera() {
  const c = lab.camera;
  c.position.set(Math.cos(pitch)*Math.sin(yaw), Math.sin(pitch), Math.cos(pitch)*Math.cos(yaw)).multiplyScalar(dist);
  c.lookAt(0, 0, 0);
}
let dragging = false, px = 0, py = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointermove', (e) => { if (!dragging) return; yaw -= (e.clientX - px)*0.005; pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - py)*0.005)); px = e.clientX; py = e.clientY; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); dist = Math.max(1.12, Math.min(14, dist*Math.exp(e.deltaY*0.001))); }, { passive: false });

/* ---------------------------------------------------------------- frame loop and statistics */
const dts: number[] = [];
let last = performance.now(), cpuMs = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last)/1000);
  dts.push(now - last); if (dts.length > 5000) dts.shift();
  last = now;
  resize();
  placeCamera();
  const c0 = performance.now();
  lab.update(dt, dist);
  if (bloom) bloom.render(lab.scene, lab.camera); else renderer.render(lab.scene, lab.camera);
  cpuMs = performance.now() - c0;
}
const stat = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const p = (f: number) => (s.length ? +s[Math.min(s.length - 1, Math.floor(f*s.length))].toFixed(2) : 0); return { n: s.length, p50: p(.5), p95: p(.95), max: p(1), over25: s.filter((x) => x > 25).length, over50: s.filter((x) => x > 50).length }; };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- API used by the harness */
async function set(p: PlanetName, lv: number, bl = bloomOn) {
  planet = p; level = LEVELS[lv];
  const wantBloom = bl && canBloom;
  if (wantBloom !== bloomOn || !lab) { lab.dispose(); bloomOn = wantBloom; lab = new Lab(renderer, bloomOn); }
  if (bloomOn && !bloom) bloom = new Bloom(renderer);
  if (!bloomOn) bloom = null;
  resize(true);
  const t0 = performance.now();
  lab.build(p, level);
  placeCamera();
  const tReady = await waitFor(() => lab.ready, 60000);
  const tFirst = performance.now() - t0;
  const rec0 = dts.length;
  const tDone = await waitFor(() => lab.complete, 120000);
  const bakeFrames = dts.slice(rec0);
  const out = {
    planet: p, level: level.name, firstPixelMs: Math.round(lab.firstPixelAt ? lab.firstPixelAt - lab.buildStartedAt : tFirst), readyOk: tReady, completeMs: Math.round(performance.now() - t0), completeOk: tDone,
    bakeFrameStats: stat(bakeFrames), bakedMB: +(lab.bakedBytes/1048576).toFixed(1), stripCpuMs: lab.mapsList.map((m) => stat(m.stripCpuMs)), bloom: bloomOn,
  };
  refreshHud();
  return out;
}
async function waitFor(f: () => boolean, ms: number) { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > ms) return false; await sleep(30); } return true; }
function setView(d: number, y = yaw, p = pitch) { dist = d; yaw = y; pitch = p; }
/** Pin a feature: planet longitude (radians) and latitude (degrees) towards the camera, spin stopped. Used for repeatable screenshots. */
function focus(lon: number, latDeg: number) { lab.facing(lon); yaw = -0.4; pitch = THREE.MathUtils.degToRad(latDeg); }

/** Frame statistics over n frames at the current view, plus an approximate GPU cost per frame (render + forced sync, no vsync wait). */
async function measure(n = 90) {
  const i0 = dts.length;
  await waitFor(() => dts.length - i0 >= n, 30000);
  const frames = stat(dts.slice(i0));
  const px = new Uint8Array(4);
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    lab.update(0, dist);
    if (bloom) bloom.render(lab.scene, lab.camera); else renderer.render(lab.scene, lab.camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    times.push(performance.now() - t0);
  }
  return { frames, syncedRenderMs: stat(times), cpuMsLastFrame: +cpuMs.toFixed(2), dpr, canvasPx: [Math.round(W*dpr), Math.round(H*dpr)] };
}

/** Numeric checks of the baked Earth: land fraction and cloud cover, weighted by solid angle (cube texels are not equal area). */
function earthFractions() {
  if (planet !== 'earth') return null;
  const [surf, cloud] = lab.mapsList;
  const sf = surf.readFaces(), cf = cloud.readFaces();
  const sz = surf.sizes[surf.lodsFinished - 1], cz = cloud.sizes[cloud.lodsFinished - 1];
  const wsum = (size: number, pick: (f: number, i: number) => boolean) => {
    let num = 0, den = 0;
    for (let f = 0; f < 6; f++) for (let y = 0; y < size; y += 2) for (let x = 0; x < size; x += 2) {
      const u = ((x + .5)/size)*2 - 1, v = ((y + .5)/size)*2 - 1;
      const w = 1/Math.pow(1 + u*u + v*v, 1.5);
      den += w; if (pick(f, (y*size + x)*4)) num += w;
    }
    return num/den;
  };
  return {
    landFraction: +wsum(sz, (f, i) => sf[f][i + 3] > 128).toFixed(3),
    cloudFraction: +wsum(cz, (f, i) => cf[f][i] > 64).toFixed(3), // cloud opacity above 0.25
    iceFractionOfLand: null,
  };
}

function thumb(w = 320): string {
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w*canvas.height/canvas.width);
  c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}
async function shot(): Promise<string> { // draw and capture within the same task so no preserveDrawingBuffer is needed
  if (bloom) bloom.render(lab.scene, lab.camera); else renderer.render(lab.scene, lab.camera);
  return thumb();
}

(window as unknown as Record<string, unknown>).__lab = {
  set, setView, focus, measure, earthFractions, shot, canBloom,
  info: () => ({ planet, level: level.name, dist, yaw, pitch, progress: lab.progress, ready: lab.ready, complete: lab.complete, dpr, parallelCompile: renderer.extensions.has('KHR_parallel_shader_compile'), programs: renderer.info.programs?.length ?? 0, gpu: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; })() }),
  frames: () => stat(dts),
  resetFrames: () => { dts.length = 0; },
};

/* ---------------------------------------------------------------- UI */
function refreshHud() {
  hud.innerHTML = `<b>${planet.toUpperCase()}</b> &middot; level ${level.id} ${level.name} &middot; bloom ${bloomOn ? 'on' : canBloom ? 'off' : 'n/a'} &middot; surface ${level.surfRes}px/face`;
  bar.querySelectorAll('button').forEach((b) => {
    const k = (b as HTMLElement).dataset;
    b.classList.toggle('on', (k.p === planet) || (k.l !== undefined && Number(k.l) === level.id) || (k.b !== undefined && (k.b === '1') === bloomOn));
  });
}
function button(label: string, data: Record<string, string>, fn: () => void) {
  const b = document.createElement('button'); b.textContent = label; Object.assign(b.dataset, data); b.onclick = fn; bar.append(b);
}
(['earth', 'jupiter', 'saturn'] as PlanetName[]).forEach((p) => button(p, { p }, () => void set(p, level.id)));
LEVELS.forEach((l) => button(`L${l.id} ${l.name}`, { l: String(l.id) }, () => void set(planet, l.id)));
if (canBloom) { button('bloom off', { b: '0' }, () => void set(planet, level.id, false)); button('bloom on', { b: '1' }, () => void set(planet, level.id, true)); }
setInterval(() => { logEl.textContent = `bake ${(lab.progress*100).toFixed(0)}%  frame ${stat(dts.slice(-60)).p50} ms (p95 ${stat(dts.slice(-60)).p95})  cpu ${cpuMs.toFixed(1)} ms  ${dpr.toFixed(2)}x`; }, 500);

/* ---------------------------------------------------------------- start */
requestAnimationFrame((t) => { last = t; frame(t); });
if (q.has('auto')) void autoRun(); else void set(planet, level.id);

const FOCUS: Record<PlanetName, [number, number]> = { earth: [4.71, 35], jupiter: [0.6, -22], saturn: [0, 0] };

/** On-device run: every planet x level, timings during and after the bake at three distances, thumbnails; POSTs one report. */
async function autoRun() {
  const label = q.get('label') || 'device';
  const results: Record<string, unknown>[] = [];
  const thumbnails: Record<string, string> = {};
  const views: [string, number][] = [['far', 11], ['mid', 5], ['close', 1.6]];
  const only = q.get('only');
  for (const p of ['earth', 'jupiter', 'saturn'] as PlanetName[]) {
    for (const lv of [0, 1, 2]) {
      if (only && only !== `${p}${lv}`) continue;
      setView(5, 0.1, 0.12);
      const build = await set(p, lv, bloomOn);
      const f = FOCUS[p]; focus(f[0], f[1]);
      const views_: Record<string, unknown> = {};
      for (const [name, d] of views) {
        setView(d); await sleep(700);
        views_[name] = await measure(90);
        thumbnails[`${p}-L${lv}-${name}`] = await shot();
      }
      results.push({ build, views: views_, fractions: lv === 2 ? earthFractions() : null });
      logEl.textContent = `done ${p} L${lv}`;
    }
  }
  const api = (window as unknown as { __lab: { info: () => unknown } }).__lab;
  const post = async (suffix: string, body: unknown) => { const r = await fetch(`/report?label=${encodeURIComponent(label + suffix)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return r.ok; };
  let ok = false;
  try {
    // numbers first and on their own, so a large image upload can never lose them
    ok = await post('-numbers', { schema: 1, kind: 'fidelity-prototype', label, ua: navigator.userAgent, info: api.info(), canBloom, results });
    const keys = Object.keys(thumbnails);
    for (let i = 0; i < keys.length; i += 6) { const part: Record<string, string> = {}; keys.slice(i, i + 6).forEach((k) => { part[k] = thumbnails[k]; }); await post(`-images${i/6}`, { schema: 1, kind: 'fidelity-images', label, thumbnails: part }); }
    logEl.textContent = ok ? 'report saved' : 'could not save the report';
  } catch { logEl.textContent = 'could not save the report'; }
  (window as unknown as Record<string, unknown>).__autoDone = true;
}
