/**
 * Tiled-surface spike (stage 2.0). ?auto=1&label=<device> runs everything and posts the report.
 *   &w=1280&h=720  canvas size   &budget=2  tiles generated per frame   &layers=160  cache size   &tile=256  tile size in px
 *   &mode=hold|descent|both
 * hold: park the camera at fixed altitudes, let the cache fill, record tile counts, GPU cost per tile, steady frame cost, a screenshot.
 * descent: fly from orbit to low altitude in real time with the per-frame budget and record frame times and how sharp the picture is.
 */
import * as THREE from 'three';
import { FACE_KM, R_KM, TiledPlanet } from '../../app/lib/universe/proto/tiles';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') || 1280), H = Number(q.get('h') || 720);
const canvas = document.getElementById('c') as HTMLCanvasElement; canvas.width = W; canvas.height = H;
const out = document.getElementById('o') as HTMLElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000004);
const camera = new THREE.PerspectiveCamera(40, W / H, 1, 90000);
const LOOK = new THREE.Vector3(...(q.get('look') || '0.661,-0.184,0.727').split(',').map(Number) as [number, number, number]).normalize();
const planet = new TiledPlanet(renderer, { tilePx: Number(q.get('tile') || 256), layers: Number(q.get('layers') || 320), budget: Number(q.get('budget') || 2), lodBias: Number(q.get('bias') || 0) });
scene.add(planet.mesh);
{ // sun about 25 degrees above the horizon at the place we look at, so relief casts shading
  const up = LOOK.clone(), east = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e = (Number(q.get('sunElev') || 25) * Math.PI) / 180;
  planet.setSun(up.clone().multiplyScalar(Math.sin(e)).addScaledVector(east, Math.cos(e)));
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pct = (a: number[], f: number) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0).toFixed(2); };

function placeCamera(alt: number) {
  const up = LOOK.clone(), east = new THREE.Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east).normalize();
  const t = THREE.MathUtils.clamp((3.3 - Math.log10(alt)) / (3.3 - 2.6), 0, 1); // 0 above ~2,000 km (look straight at the planet), 1 below ~400 km (look ahead toward the horizon)
  const p0 = up.clone().multiplyScalar(R_KM);
  camera.position.copy(p0).addScaledVector(up, alt).addScaledVector(north, -alt * 1.1 * t);
  const target = p0.clone().addScaledVector(north, alt * 1.0 * t);
  camera.up.copy(t < 0.5 ? new THREE.Vector3(0, 1, 0) : up); camera.lookAt(target);
  camera.near = Math.max(0.5, alt * 0.04); camera.far = 90000; camera.updateProjectionMatrix();
}
const render = () => { const s = planet.update(camera, H); renderer.render(scene, camera); return s; };
const jpeg = () => canvas.toDataURL('image/jpeg', 0.8);
const px4 = new Uint8Array(4);
const sync = () => { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4); }; // reading one pixel waits for the GPU

async function hold() {
  const rows: Record<string, unknown>[] = []; const images: Record<string, string> = {};
  planet.timeGeneration = true;
  for (const alt of (q.get('alts') || '12000,4000,1600,800,400,200,100').split(',').map(Number)) {
    out.textContent = `hold ${alt} km…`; await sleep(30);
    placeCamera(alt); const g0 = planet.totalGenerated; const t0 = performance.now(); let frames = 0, gpu = 0, gen = 0;
    const saveBudget = planet.budget; planet.budget = 16;
    for (; frames < 2500; frames++) { const s = render(); gpu += s.generateGpuMs; gen += s.generated; if (s.queued === 0) break; }
    planet.budget = saveBudget;
    const fillMs = performance.now() - t0; planet.timeGeneration = false;
    const s = render(); const frameTimes: number[] = [];
    for (let i = 0; i < 30; i++) { const a = performance.now(); render(); sync(); frameTimes.push(performance.now() - a); }
    planet.timeGeneration = true;
    rows.push({ altitudeKm: alt, kmPerPixel: +(alt * (2 * Math.tan((40 * Math.PI) / 360)) / H).toFixed(3), neededTiles: s.needed, drawnPatches: s.drawn, residentTiles: s.resident, tilesGeneratedToFill: planet.totalGenerated - g0, generatedCounted: gen, fillFrames: frames, fillWallMs: Math.round(fillMs), gpuMsPerTile: gen ? +(gpu / gen).toFixed(2) : null, steadyFrameMs: { p50: pct(frameTimes, .5), p95: pct(frameTimes, .95) }, sharpnessAfterFill: +s.sharpness.toFixed(3) });
    images[`hold-${alt}`] = jpeg();
    if ([1600, 400, 100].includes(alt)) { planet.tint = true; render(); images[`lod-${alt}`] = jpeg(); planet.tint = false; planet.debug = 2; render(); images[`slope-${alt}`] = jpeg(); planet.debug = 3; render(); images[`height-${alt}`] = jpeg(); planet.debug = 0; }
  }
  planet.timeGeneration = false;
  return { rows, images };
}

async function descent(from: number, to: number, seconds: number, budget: number, label: string) {
  planet.clear(); planet.budget = budget; const frames: Array<{ t: number; alt: number; dt: number; gen: number; sharp: number; res: number; cpu: number }> = [];
  const images: Record<string, string> = {};
  const shots = [0.0, 0.35, 0.65, 0.9, 1.0].map((f) => f * seconds); let si = 0;
  await new Promise<void>((done) => {
    let last = performance.now(); const t0 = last;
    const tick = (now: number) => {
      const t = (now - t0) / 1000, k = Math.min(1, t / seconds), alt = from * Math.pow(to / from, k);
      placeCamera(alt); const s = render();
      frames.push({ t, alt, dt: now - last, gen: s.generated, sharp: s.sharpness, res: s.resident, cpu: s.generateCpuMs }); last = now;
      if (si < shots.length && t >= shots[si]) { images[`${label}-${Math.round(alt)}km`] = jpeg(); si++; }
      if (t > seconds) done(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // the camera has stopped: how long until every needed tile is at its wanted level?
  const t1 = performance.now(); let settleFrames = 0; await new Promise<void>((done) => { const tick = () => { const s = render(); settleFrames++; if (s.queued === 0 || settleFrames > 1500) done(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const settleMs = performance.now() - t1;
  const dts = frames.slice(1).map((f) => f.dt); const sharp = frames.map((f) => f.sharp);
  const timeline = frames.filter((_, i) => i % Math.max(1, Math.floor(frames.length / 24)) === 0).map((f) => ({ t: +f.t.toFixed(1), altKm: Math.round(f.alt), sharpness: +f.sharp.toFixed(2), resident: f.res, tilesThisFrame: f.gen }));
  images[`${label}-settled`] = jpeg();
  return { summary: { label, budgetPerFrame: budget, from, to, seconds, frames: frames.length, frameMs: { p50: pct(dts, .5), p95: pct(dts, .95), p99: pct(dts, .99), max: pct(dts, 1), over25: dts.filter((x) => x > 25).length, over40: dts.filter((x) => x > 40).length }, tilesGenerated: frames.reduce((a, f) => a + f.gen, 0), generateCpuMsPerFrame: { p50: pct(frames.map((f) => f.cpu), .5), max: pct(frames.map((f) => f.cpu), 1) }, sharpness: { mean: +(sharp.reduce((a, b) => a + b, 0) / sharp.length).toFixed(3), min: +Math.min(...sharp).toFixed(3) }, settleMsAfterStop: Math.round(settleMs), settleFrames, peakResident: Math.max(...frames.map((f) => f.res)) }, timeline, images };
}

/** Find good places to look at: render the height debug view from 2,500 km in 80 directions and score the central patch (all land, lots of relief). */
async function scanLand() {
  const res: Array<{ look: number[]; land: number; relief: number }> = []; const gl = renderer.getContext(); const S = 160, px = new Uint8Array(S * S * 4);
  for (let i = 0; i < 80; i++) {
    const y = 1 - (2 * (i + 0.5)) / 80, r = Math.sqrt(1 - y * y), a = i * 2.399963; const look = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    LOOK.copy(look); placeCamera(1500); planet.budget = 24; planet.debug = 3; for (let f = 0; f < 120; f++) { const s = render(); if (s.queued === 0) break; }
    render(); gl.readPixels((W - S) / 2, (H - S) / 2, S, S, gl.RGBA, gl.UNSIGNED_BYTE, px); let land = 0, n = 0, m = 0, m2 = 0;
    for (let k = 0; k < px.length; k += 4) { const v = px[k]; n++; if (v > 128) land++; m += v; m2 += v * v; }
    const mean = m / n; res.push({ look: [+look.x.toFixed(3), +look.y.toFixed(3), +look.z.toFixed(3)], land: +(land / n).toFixed(2), relief: +Math.sqrt(Math.max(0, m2 / n - mean * mean)).toFixed(1) });
  }
  planet.debug = 0;
  return res;
}

/** Live view (?mode=view): descend from orbit to low altitude, linger, climb back, repeat, with a small readout. */
async function view() {
  planet.budget = Number(q.get('budget') || 4); const DOWN = Number(q.get('down') || 28), STAY = 5, UP = Number(q.get('up') || 12);
  const frameMs: number[] = []; let last = -1, cycleT0 = -1, shown = 0;
  planet.clear();
  const tick = (now: number) => {
    if (last < 0) { last = now; cycleT0 = now; }
    const t = (now - cycleT0) / 1000, total = DOWN + STAY + UP;
    if (t > total) { cycleT0 = now; planet.clear(); }
    const tt = Math.min(t, total), k = tt < DOWN ? tt / DOWN : tt < DOWN + STAY ? 1 : 1 - (tt - DOWN - STAY) / UP;
    const ease = k * k * (3 - 2 * k), alt = 12000 * Math.pow(Number(q.get('low') || 150) / 12000, ease);
    placeCamera(alt); const s = render();
    frameMs.push(now - last); last = now; if (frameMs.length > 60) frameMs.shift();
    if (now - shown > 250) {
      shown = now; const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
      out.textContent = `altitude ${Math.round(alt).toLocaleString()} km · ${(alt * 2 * Math.tan((40 * Math.PI) / 360) / H).toFixed(2)} km/px · tiles needed ${s.needed}, resident ${s.resident}, sharp ${(s.sharpness * 100).toFixed(0)}% · ${avg.toFixed(1)} ms/frame (${(1000 / avg).toFixed(0)} fps)`;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function main() {
  if (q.get('mode') === 'view') { await view(); return; }
  if (q.has('scan')) { const r = await scanLand(); (window as unknown as Record<string, unknown>).__tilesReport = { scan: r, gpu: 'scan' }; (window as unknown as Record<string, unknown>).__tilesImages = {}; return; }
  const gl = renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info');
  const report: Record<string, unknown> = { schema: 1, kind: 'tiles', label: q.get('label') || 'device', gpu: e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown', canvas: [W, H], lodBias: planet.lodBias, tilePx: planet.tilePx, layers: planet.layers, cacheMB: +planet.memoryMB.toFixed(1), bytesPerTile: planet.tileBytes, budgetDefault: planet.budget };
  const mode = q.get('mode') || 'both'; let images: Record<string, string> = {};
  if (mode !== 'descent' && mode !== 'gen') { const h = await hold(); report.hold = h.rows; images = { ...images, ...h.images }; }
  if (q.has('gen')) {
    const rows: unknown[] = [];
    for (const level of [3, 6, 9]) { planet.benchGenerate(4, level); const r = planet.benchGenerate(48, level); rows.push({ level, octaves: Math.max(8, level + 8), tiles: 48, ...r, texelKm: +(FACE_KM / (2 ** level * planet.tilePx)).toFixed(3) }); }
    report.generation = rows;
  }
  if (mode !== 'hold' && mode !== 'gen') {
    for (const spec of (q.get('runs') || '20:1,20:2,20:4').split(',')) {
      const [secs, bs] = spec.split(':').map(Number), b = bs;
      out.textContent = `descent ${secs}s, budget ${b}/frame…`; await sleep(300);
      const d = await descent(12000, 400, secs, b, `s${secs}b${b}`);
      (report.descents ||= []) as unknown[]; (report.descents as unknown[]).push({ ...d.summary, timeline: d.timeline }); images = { ...images, ...d.images };
      // start the next run cold: forget everything but the pinned tiles by flying to the start and waiting
    }
  }
  (window as unknown as Record<string, unknown>).__tilesReport = report; (window as unknown as Record<string, unknown>).__tilesImages = images;
  out.textContent = 'done';
  if (q.has('auto')) {
    const post = (s: string, b: unknown) => fetch(`/report?label=${encodeURIComponent('tiles-' + report.label + s)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    try { await post('-numbers', report); await post('-images', { thumbnails: images }); out.textContent = 'done · report saved'; } catch { out.textContent = 'done · could not save'; }
  }
}
void FACE_KM;
setTimeout(() => { void main(); }, 400);
