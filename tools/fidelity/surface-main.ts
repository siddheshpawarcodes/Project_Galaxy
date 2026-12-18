/**
 * Surface engine v1 verification page (headless). ?auto=1 is not needed: the runner reads window.__tilesReport / __tilesImages (same contract as tiles-main.ts).
 * Per quality tier and mip setting: cache size, batched tile cost, tiles needed and steady frame at several altitudes, a shimmer metric
 * (mean absolute difference between two frames when the camera moves a fraction of a pixel; lower is calmer), screenshots, and the adaptive budget.
 *   &look=x,y,z  &alts=800,200  &w=1280&h=720  &tiers=low,medium,high  &only=flicker|tiers|adapt
 */
import * as THREE from 'three';
import { NOISE_TERRAIN, SURFACE_TIERS, SurfaceEngine, type SurfaceSource, type SurfaceTier } from '../../app/lib/universe/surface/engine';
import { createEarthSource, earthDir } from '../../app/lib/universe/surface/earth';
import { createEarthLook, earthMapMaterial } from '../../app/lib/universe/surface/earth-look';
import { MARS_DATUM, MARS_RADIUS, createMarsLook, createMarsSource } from '../../app/lib/universe/surface/mars';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') || 1280), H = Number(q.get('h') || 720), R = 6371;
const canvas = document.getElementById('c') as HTMLCanvasElement; canvas.width = W; canvas.height = H;
const out = document.getElementById('o') as HTMLElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000004);
const camera = new THREE.PerspectiveCamera(40, W / H, 1, 90000);
const LOOK = new THREE.Vector3(...(q.get('look') || '-0.78,0.162,-0.604').split(',').map(Number) as [number, number, number]).normalize();
let sunElevDeg = Number(q.get('sunElev') || 18);
const gl = renderer.getContext(); const px = new Uint8Array(4);
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
const pct = (a: number[], f: number) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0).toFixed(2); };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function placeCamera(alt: number, shiftKm = 0) {
  const up = LOOK.clone(), east = new THREE.Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east).normalize();
  const t = THREE.MathUtils.clamp((3.3 - Math.log10(alt)) / (3.3 - 2.6), 0, 1);
  const p0 = up.clone().multiplyScalar(R);
  camera.position.copy(p0).addScaledVector(up, alt).addScaledVector(north, -alt * 1.1 * t).addScaledVector(east, shiftKm);
  const target = p0.clone().addScaledVector(north, alt * 1.0 * t);
  camera.up.copy(t < 0.5 ? new THREE.Vector3(0, 1, 0) : up); camera.lookAt(target);
  camera.near = Math.max(0.5, alt * 0.04); camera.far = 90000; camera.updateProjectionMatrix();
}
function make(tier: SurfaceTier, over: Record<string, number> = {}, source: SurfaceSource = NOISE_TERRAIN) {
  const e = new SurfaceEngine(renderer, { source, radiusKm: R, tier, layers: 420, ...over });
  const el = sunElevDeg * Math.PI / 180, up = LOOK.clone(), east = new THREE.Vector3(0, 1, 0).cross(up).normalize();
  e.setSun(up.clone().multiplyScalar(Math.sin(el)).addScaledVector(east, Math.cos(el)));
  return e;
}
function fill(e: SurfaceEngine, alt: number) {
  scene.add(e.mesh); placeCamera(alt); e.budget = 16;
  for (let i = 0; i < 400; i++) { const s = e.update(camera, H); renderer.render(scene, camera); if (s.queued === 0) break; }
}
const grab = () => { const a = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
/** Mean absolute difference over the lower 60% of the image between frames with the camera moved by `stepKm` sideways, averaged over several steps. */
function shimmer(e: SurfaceEngine, alt: number, stepKm: number) {
  fill(e, alt); e.debug = 2; let sum = 0, n = 0; // slope view: the gradient channel is the aliasing-prone data
  for (let k = 0; k < 6; k++) {
    placeCamera(alt, k * stepKm); e.update(camera, H); renderer.render(scene, camera); const a = grab();
    placeCamera(alt, k * stepKm + stepKm); e.update(camera, H); renderer.render(scene, camera); const b = grab();
    for (let i = Math.floor(W * H * 0.4) * 4; i < a.length; i += 4 * 3) { sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; }
  }
  e.debug = 0; return +(sum / n).toFixed(3);
}
const jpeg = () => canvas.toDataURL('image/jpeg', 0.8);

async function main() {
  const report: Record<string, unknown> = { kind: 'surface', canvas: [W, H] }; const images: Record<string, string> = {};
  const e0 = gl.getExtension('WEBGL_debug_renderer_info'); report.gpu = e0 ? String(gl.getParameter(e0.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  const only = q.get('only') || '';
  const alts = (q.get('alts') || '1600,400,100').split(',').map(Number);

  if (!only || only === 'flicker') {
    out.textContent = 'shimmer…'; await sleep(50); const rows: unknown[] = [];
    for (const alt of [400, 150]) for (const mips of [1, 4]) {
      const e = make('high', { mips }); const stepKm = alt * 0.0006; // about 0.4 to 1 pixel of near-field motion
      const v = shimmer(e, alt, stepKm); rows.push({ altKm: alt, mipLevels: e.mipLevels, shimmerMeanAbsDiff: v, cacheMB: +(e.cacheBytes / 1048576).toFixed(0) });
      if (alt === 150) { e.debug = 2; e.update(camera, H); renderer.render(scene, camera); images[`mips${mips}-slope-150km`] = jpeg(); e.debug = 0; e.update(camera, H); renderer.render(scene, camera); images[`mips${mips}-150km`] = jpeg(); }
      if (alt === 150 && mips > 1) { for (const d of [4, 5]) { e.debug = d; e.update(camera, H); renderer.render(scene, camera); images[`debug${d}-150km`] = jpeg(); } e.debug = 0; }
      scene.remove(e.mesh); e.dispose();
    }
    report.shimmer = rows;
  }
  if (!only || only === 'tiers') {
    const rows: unknown[] = [];
    for (const spec of (q.get('tiers') || 'low,medium,high').split(',')) { // e.g. medium:bias=1:tile=256:layers=300
      const [tier, ...kv] = spec.split(':') as [SurfaceTier, ...string[]]; const ov: Record<string, number> = {};
      for (const p of kv) { const [k, v] = p.split('='); ov[({ bias: 'lodBias', tile: 'tilePx' } as Record<string, string>)[k] ?? k] = Number(v); }
      out.textContent = `tier ${tier}…`; await sleep(50);
      const e = make(tier, ov); const bench = [e.benchGenerate(4, 6), e.benchGenerate(48, 6), e.benchGenerate(48, 9)];
      const per: unknown[] = [];
      for (const alt of alts) {
        e.clear(); fill(e, alt); const s = e.stats; const ft: number[] = [];
        for (let i = 0; i < 24; i++) { e.update(camera, H); renderer.render(scene, camera); sync(); ft.push(0); }
        const t: number[] = []; for (let i = 0; i < 30; i++) { const a = performance.now(); e.update(camera, H); renderer.render(scene, camera); sync(); t.push(performance.now() - a); }
        per.push({ altKm: alt, needed: s.needed, resident: e.residentCount, frameMs: { p50: pct(t, .5), p95: pct(t, .95) }, sharpness: +e.stats.sharpness.toFixed(3) });
        if (alt === alts[alts.length - 1] || alt === 400) { images[`${tier}-${alt}km`] = jpeg(); }
      }
      rows.push({ tier: spec, tilePx: e.tilePx, layers: e.layers, mipLevels: e.mipLevels, lodBias: e.lodBias, cacheMB: +(e.cacheBytes / 1048576).toFixed(0), batchedMsPerTile: { level6: bench[1].msPerTile, level9: bench[2].msPerTile }, views: per, preset: SURFACE_TIERS[tier] });
      scene.remove(e.mesh); e.dispose();
    }
    report.tiers = rows;
  }
  if (only === 'earthmaps') { // equirectangular cloud / biome / temperature / moisture maps, cloud cover and land albedo numbers
    const bias = q.get('bias') ? Number(q.get('bias')) : 0.645; const src = createEarthSource({ cloudBias: bias });
    const mat = earthMapMaterial(src.uniforms!.tCoast.value as THREE.Texture, bias); const MW = 1024, MH = 512;
    const rt = new THREE.WebGLRenderTarget(MW, MH, { type: THREE.UnsignedByteType }); const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); const ms = new THREE.Scene(); ms.add(quad);
    const stats: Record<string, unknown> = {}; const buf = new Uint8Array(MW * MH * 4);
    for (const [mode, name] of [[0, 'cloud'], [1, 'ground'], [2, 'temperature'], [3, 'moisture']] as const) {
      mat.uniforms.uMode.value = mode; renderer.setRenderTarget(rt); renderer.render(ms, new THREE.Camera()); renderer.readRenderTargetPixels(rt, 0, 0, MW, MH, buf); renderer.setRenderTarget(null);
      const c2 = document.createElement('canvas'); c2.width = MW; c2.height = MH; const cx = c2.getContext('2d')!; const id = cx.createImageData(MW, MH);
      let wsum = 0, cov = 0, mean = 0, cov10 = 0;
      for (let y = 0; y < MH; y++) { const w = Math.cos(((0.5 - (y + 0.5) / MH)) * Math.PI); for (let x = 0; x < MW; x++) { const i = ((MH - 1 - y) * MW + x) * 4, o = (y * MW + x) * 4; id.data[o] = buf[i]; id.data[o + 1] = buf[i + 1]; id.data[o + 2] = buf[i + 2]; id.data[o + 3] = 255; if (mode === 0) { wsum += w; mean += w * buf[i] / 255; if (buf[i] > 128) cov += w; if (buf[i] > 26) cov10 += w; } } }
      cx.putImageData(id, 0, 0); images[`map-${name}`] = c2.toDataURL('image/jpeg', 0.85);
      if (mode === 0) { stats.cloudCoverGT50pct = +(cov / wsum).toFixed(3); stats.cloudCoverGT10pct = +(cov10 / wsum).toFixed(3); stats.cloudMeanDensity = +(mean / wsum).toFixed(3); }
    }
    report.maps = stats; report.cloudBias = bias;
  }
  if (only === 'earth') { // Earth views: ?only=earth&views=lat:lon:altKm[:sunElev],...
    const half = Number(q.get('half') || 6), bias = q.get('bias') ? Number(q.get('bias')) : undefined; const t0 = performance.now(); const src = createEarthSource({ halfSteps: half, cloudBias: bias }); report.earthBuildMs = +(performance.now() - t0).toFixed(0);
    const rows: unknown[] = [];
    if (q.get('tilebench')) { const eb = make('high', {}, src); const on = eb.benchGenerate(48, 9); eb.bakeOn = false; const off = eb.benchGenerate(48, 9); eb.bakeOn = true; report.earthTileMs = { withBake: on.msPerTile, withoutBake: off.msPerTile }; eb.dispose(); }
    for (const v of (q.get('views') || '20:20:25000:55,40:15:3000,28:87:1200,27:-81:300,-5:110:300').split(',')) {
      const [lat, lon, alt, se] = v.split(':').map(Number); out.textContent = `earth ${v}…`; await sleep(50);
      earthDir(lat, lon, LOOK); sunElevDeg = se || 25; const e = make((q.get('tier') as SurfaceTier) || 'high', {}, src);
      const look = q.get('nolook') ? null : createEarthLook(R, e.sunUniform, { halfSteps: half, cloudBias: bias }); if (look) scene.add(look.clouds, look.atmosphere);
      e.debug = Number(q.get('dbg') || 0); e.bakeOn = !q.get('nobake');
      const g0 = performance.now(); fill(e, alt); const fillMs = performance.now() - g0;
      const t: number[] = []; for (let i = 0; i < 12; i++) { const a = performance.now(); e.update(camera, H); renderer.render(scene, camera); sync(); t.push(performance.now() - a); }
      rows.push({ view: v, needed: e.stats.needed, resident: e.residentCount, fillMs: +fillMs.toFixed(0), frameMs: pct(t, .5), sharp: +e.stats.sharpness.toFixed(3) });
      images[`earth-${lat}_${lon}_${alt}km`] = jpeg(); scene.remove(e.mesh); e.dispose(); if (look) { scene.remove(look.clouds, look.atmosphere); look.dispose(); }
    }
    report.earth = rows;
  }
  if (only === 'mars') { // Mars views (stage 2.3): ?only=mars&views=lat:lon:altKm[:sunElev[:depressionDeg[:sunAzimuthDeg, 0 east, 90 north]]],...&tilebench=1
    const src = createMarsSource(); const rows: unknown[] = [];
    const shaderErrors: string[] = []; renderer.debug.onShaderError = (g, prog, _vs, fs) => { shaderErrors.push(`${g.getProgramInfoLog(prog) ?? ''} | ${g.getShaderInfoLog(fs) ?? ''}`.slice(0, 1500)); }; report.shaderErrors = shaderErrors;
    if (q.get('tilebench')) { const eb = new SurfaceEngine(renderer, { source: src, radiusKm: MARS_RADIUS, tier: 'high', layers: 420, sea: MARS_DATUM }); const on = eb.benchGenerate(48, 9); eb.bakeOn = false; const off = eb.benchGenerate(48, 9); eb.bakeOn = true; const lo = eb.benchGenerate(48, 6); report.marsTileMs = { level9WithBake: on.msPerTile, level9WithoutBake: off.msPerTile, level6WithBake: lo.msPerTile }; eb.dispose(); }
    for (const v of (q.get('views') || '5:-80:20000:45,18:-125:3500:25,-12:-70:300:30,-12:-75:350:20:22,84:20:2500:25,-45:-100:150:25').split(',')) {
      const [lat, lon, alt, se, dep, az] = v.split(':').map(Number); out.textContent = `mars ${v}…`; await sleep(50);
      if (q.get('viaearthflow')) { // diagnostic: the Earth block's flow (shared make/fill, Earth radius) with a noise source and a trivial bake
        earthDir(lat, lon, LOOK); sunElevDeg = se || 25; const MINB = 'vec4 bakeAlbedo(vec3 p, float h, float slope, float aux, float pxKm){ return vec4(.5, .3, .2, 0.); }', ES = q.get('viaearthflow') === '1' ? null : createEarthSource();
        const e = make('high', {}, q.get('viaearthflow') === '2' ? { ...ES!, bakeGlsl: MINB } : q.get('viaearthflow') === '3' ? { ...NOISE_TERRAIN, bakeGlsl: ES!.bakeGlsl } : q.get('viaearthflow') === '4' ? { ...NOISE_TERRAIN, bakeGlsl: ES!.bakeGlsl, auxGlsl: 'float aux(vec3 p, float h){ return .5; }' } : { ...NOISE_TERRAIN, bakeGlsl: MINB });
        e.debug = Number(q.get('dbg') || 0); fill(e, alt); images[`flow-${lat}_${lon}`] = jpeg(); scene.remove(e.mesh); e.dispose(); continue;
      }
      const up = earthDir(lat, lon, new THREE.Vector3()), east = new THREE.Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east).normalize(), el = (se || 30) * Math.PI / 180;
      const e = new SurfaceEngine(renderer, { source: q.get('noise') ? { ...NOISE_TERRAIN, bakeGlsl: undefined } : q.get('elevonly') ? { ...src, bakeGlsl: undefined, shadeGlsl: undefined } : q.get('noisemars') ? { ...NOISE_TERRAIN, bakeGlsl: src.bakeGlsl, shadeGlsl: src.shadeGlsl } : q.get('noisebake') ? { ...NOISE_TERRAIN, bakeGlsl: src.bakeGlsl } : q.get('noiseshade') ? { ...NOISE_TERRAIN, shadeGlsl: src.shadeGlsl } : src, radiusKm: MARS_RADIUS, tier: (q.get('tier') as SurfaceTier) || 'high', layers: Number(q.get('layers') || 420), sea: q.get('noise') || q.get('noisemars') || q.get('noisebake') || q.get('noiseshade') ? 0.5 : MARS_DATUM });
      const ar = (az || 0) * Math.PI / 180; e.setSun(up.clone().multiplyScalar(Math.sin(el)).addScaledVector(east, Math.cos(el) * Math.cos(ar)).addScaledVector(north, Math.cos(el) * Math.sin(ar)));
      const look = createMarsLook(MARS_RADIUS, e.sunUniform); scene.add(e.mesh, look.atmosphere);
      const p0 = up.clone().multiplyScalar(MARS_RADIUS), back = dep && dep < 89 ? alt / Math.tan(dep * Math.PI / 180) : 0;
      camera.position.copy(p0).addScaledVector(up, alt).addScaledVector(north, -back); camera.up.copy(north); camera.lookAt(p0);
      camera.fov = alt > 5000 ? 2 * Math.asin(MARS_RADIUS / (MARS_RADIUS + alt)) * 180 / Math.PI * 1.12 : 40; camera.near = Math.max(0.2, alt * 0.03); camera.far = 90000; camera.updateProjectionMatrix();
      e.debug = Number(q.get('dbg') || 0); e.budget = 16; const g0 = performance.now();
      for (let i = 0; i < 500; i++) { const s = e.update(camera, H); renderer.render(scene, camera); if (s.queued === 0) break; }
      const fillMs = performance.now() - g0; const t: number[] = []; for (let i = 0; i < 12; i++) { const a = performance.now(); e.update(camera, H); renderer.render(scene, camera); sync(); t.push(performance.now() - a); }
      rows.push({ view: v, needed: e.stats.needed, resident: e.residentCount, fillMs: +fillMs.toFixed(0), frameMs: pct(t, .5), sharp: +e.stats.sharpness.toFixed(3) });
      images[`mars-${lat}_${lon}_${alt}km${dep ? `_d${dep}` : ''}`] = jpeg(); scene.remove(e.mesh, look.atmosphere); e.dispose(); look.dispose();
    }
    camera.fov = 40; camera.updateProjectionMatrix(); report.mars = rows;
  }
  if (!only || only === 'adapt') {
    out.textContent = 'adaptive budget…'; await sleep(50);
    const e = make('medium'); scene.add(e.mesh); e.clear(); e.budget = 1; const log: unknown[] = []; let last = performance.now(), generated = 0;
    await new Promise<void>((done) => {
      const t0 = last; const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / 5000), alt = 12000 * Math.pow(400 / 12000, k); placeCamera(alt);
        const s = e.update(camera, H, now - last); renderer.render(scene, camera); generated += s.generated;
        if (log.length < 300 && Math.floor((now - t0) / 250) > log.length) log.push({ t: +((now - t0) / 1000).toFixed(2), alt: Math.round(alt), budget: s.budget, sharp: +s.sharpness.toFixed(2), frameMs: +(now - last).toFixed(1) });
        last = now; if (now - t0 > 5200) done(); else requestAnimationFrame(tick);
      }; requestAnimationFrame(tick);
    });
    report.adaptive = { tilesGenerated: generated, finalSharpness: +e.stats.sharpness.toFixed(3), finalBudget: Math.floor(e.budget), timeline: log };
    images['adaptive-end'] = jpeg(); scene.remove(e.mesh); e.dispose();
  }
  (window as unknown as Record<string, unknown>).__tilesReport = report; (window as unknown as Record<string, unknown>).__tilesImages = images; out.textContent = 'done';
}
setTimeout(() => { void main(); }, 400);
