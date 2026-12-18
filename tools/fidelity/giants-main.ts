/**
 * Gas-giant dev page (stage 2.2). Query: ?planet=jupiter|saturn|uranus|neptune &tier=0|1|2 &mode=maps|... &w=1280&h=720
 * Results are left in window.__giantsReport / window.__giantsImages for tools/fidelity/run-giants.mjs.
 */
import * as THREE from 'three';
import { GasFluid } from '../../app/lib/universe/giants/fluid';
import { MapView } from '../../app/lib/universe/giants/debug';
import { advectionTest, hexagonMetrics, zonalProfile } from '../../app/lib/universe/giants/validate';
import { JUPITER_CHECK } from '../../app/lib/universe/giants/params';
import { GIANT_TIERS, JUPITER, NEPTUNE_SKETCH, URANUS_SKETCH, type GiantParams } from '../../app/lib/universe/giants/params';
import { SATURN_FULL, createGiant } from '../../app/lib/universe/giants';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') || 1280), H = Number(q.get('h') || 720);
const out = document.getElementById('o') as HTMLElement;
const canvas = document.getElementById('c') as HTMLCanvasElement; canvas.width = W; canvas.height = H;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const win = window as unknown as Record<string, unknown>;
const PLANETS: Record<string, GiantParams> = { jupiter: JUPITER, saturn: SATURN_FULL, uranus: URANUS_SKETCH, neptune: NEPTUNE_SKETCH };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf = () => new Promise<number>((r) => requestAnimationFrame(r));
const jpeg = () => canvas.toDataURL('image/jpeg', 0.9);
const pct = (a: number[], f: number) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0).toFixed(2); };
const gpuName = () => { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; };

/** Bake with a per-frame budget like the real thing would (rAF, governor), recording frame times. */
async function bake(giant: GasFluid, label: string) {
  const frames: number[] = []; const t0 = performance.now(); let last = t0, firstFullFrame = 0;
  while (!giant.complete) {
    const now = await raf(); const dt = now - last; last = now; frames.push(dt);
    const n = giant.budget(dt); giant.step(n);
    if (!firstFullFrame) firstFullFrame = performance.now() - t0;
    out.textContent = `${label} bake ${(giant.progress * 100).toFixed(0)}%  frame ${dt.toFixed(1)} ms`;
  }
  giant.sync();
  return { wallMs: Math.round(performance.now() - t0), frames: frames.length, frameMs: { p50: pct(frames, .5), p95: pct(frames, .95), p99: pct(frames, .99), max: pct(frames, 1), over33: frames.filter((x) => x > 33.5).length } };
}

async function main() {
  const planet = q.get('planet') || 'jupiter', tier = GIANT_TIERS[Number(q.get('tier') ?? 1)];
  let params = PLANETS[planet];
  // tuning overrides: ?flow={"stirAmp":20}  ?vortAmp=1.5 (multiplies every vortex amplitude)  ?pal={"gain":1.1}
  if (q.get('flow') || q.get('vortAmp') || q.get('vortNudge') || q.get('pal')) {
    params = { ...params, flow: { ...params.flow, ...JSON.parse(q.get('flow') || '{}') }, palette: { ...params.palette, ...JSON.parse(q.get('pal') || '{}') } };
    if (q.get('vortNudge')) params = { ...params, vortices: params.vortices.map((v) => ({ ...v, nudge: v.nudge * Number(q.get('vortNudge')) })) };
    if (q.get('vortAmp')) params = { ...params, vortices: params.vortices.map((v) => ({ ...v, amp: v.amp * Number(q.get('vortAmp')) })) };
  }
  const images: Record<string, string> = {}; const report: Record<string, unknown> = { schema: 1, kind: 'giants', planet, tier: tier.name, gpu: gpuName(), canvas: [W, H], label: q.get('label') || 'device' };
  if (q.get('mode') === 'check') { await checkMode(planet, params, tier, report); win.__giantsReport = report; win.__giantsImages = images; out.textContent = 'done'; return; }
  if (q.get('mode') === 'advect') { await advectMode(report); win.__giantsReport = report; win.__giantsImages = images; out.textContent = 'done'; return; }
  if ((q.get('mode') || 'maps') !== 'maps') { await sceneMode(planet, params, tier, images, report); win.__giantsReport = report; win.__giantsImages = images; out.textContent = 'done'; return; }
  const view = new MapView(renderer);
  const tb = performance.now();
  const giant = new GasFluid(renderer, params, tier);
  giant.sync(); report.firstPixelMs = Math.round(performance.now() - tb);
  const mode = q.get('mode') || 'maps';
  if (mode === 'maps') {
    renderer.setSize(W, H, false);
    view.draw(giant.albedoRT.texture, 0, 45, W / H); images[`${planet}-${tier.name}-start-map`] = jpeg();
    report.bake = await bake(giant, planet);
    view.draw(giant.albedoRT.texture, 0, 45, W / H); images[`${planet}-${tier.name}-map`] = jpeg();
    view.draw(giant.albedoRT.texture, 1, 40, W / H); images[`${planet}-${tier.name}-pole-north`] = jpeg();
    view.draw(giant.albedoRT.texture, 2, 40, W / H); images[`${planet}-${tier.name}-pole-south`] = jpeg();
    if (q.has('fields')) {
      const d = giant.debugTextures;
      view.draw(d.zeta, 0, 45, W / H, 1, 0.05); images[`${planet}-${tier.name}-zeta`] = jpeg();
      view.draw(d.psi, 0, 45, W / H, 1, 0.8); images[`${planet}-${tier.name}-psi`] = jpeg();
      view.draw(d.vel, 0, 45, W / H, 2, 1.0); images[`${planet}-${tier.name}-speed`] = jpeg();
    }
    report.stats = giant.stats;
  }
  win.__giantsReport = report; win.__giantsImages = images; out.textContent = 'done';
}
/** Numeric checks of the baked albedo: belt/zone latitudes (Jupiter) and the regularity of the polar hexagon (Saturn). */
async function checkMode(planet: string, params: GiantParams, tier: (typeof GIANT_TIERS)[number], report: Record<string, unknown>) {
  const giant = new GasFluid(renderer, params, tier);
  const b = await bake(giant, planet);
  const faces: Uint8Array[] = []; for (let f = 0; f < 6; f++) faces.push(giant.readAlbedoFace(f));
  report.bake = b;
  const checks: Array<Record<string, unknown>> = [];
  if (planet === 'jupiter') {
    const prof = zonalProfile(faces, tier.dyeN, params.flattening, 0.25);
    const smooth = (arr: number[], half: number) => arr.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - half); k <= Math.min(arr.length - 1, i + half); k++) if (Number.isFinite(arr[k])) { s += arr[k]; c++; } return c ? s / c : NaN; });
    const sm = smooth(prof.mean, 2); // +-0.5 degree
    const at = (lat: number) => sm[Math.min(sm.length - 1, Math.max(0, Math.round((lat + 90) / 0.25 - 0.5)))];
    for (const c of JUPITER_CHECK) {
      let best = c.kind === 'belt' ? Infinity : -Infinity, bestLat = NaN;
      for (let lat = c.from; lat <= c.to; lat += 0.25) { const v = at(lat); if (c.kind === 'belt' ? v < best : v > best) { best = v; bestLat = lat; } }
      const around: number[] = []; for (let lat = c.lat - 13; lat <= c.lat + 13; lat += 0.5) if (Math.abs(lat - c.lat) > 7.5) around.push(at(lat));
      const surround = around.reduce((s, x) => s + x, 0) / around.length;
      const contrast = c.kind === 'belt' ? (surround - best) / surround : (best - surround) / surround;
      // band centre = midpoint of the interval around the extremum where the brightness is past the half-way level to the surroundings (full width at half depth)
      const half = best + 0.5 * (surround - best), inBand = (v: number) => (c.kind === 'belt' ? v < half : v > half);
      let lo = bestLat, hi = bestLat;
      while (lo > c.from - 3 && inBand(at(lo - 0.25))) lo -= 0.25;
      while (hi < c.to + 3 && inBand(at(hi + 0.25))) hi += 0.25;
      const centre = 0.5 * (lo + hi), err = Math.abs(centre - c.lat), errMin = Math.abs(bestLat - c.lat);
      checks.push({ name: c.name, kind: c.kind, publishedLat: c.lat, centreLat: +centre.toFixed(2), errDeg: +err.toFixed(2), extremumLat: +bestLat.toFixed(2), extremumErrDeg: +errMin.toFixed(2), widthDeg: +(hi - lo).toFixed(2), contrast: +contrast.toFixed(3), pass: err <= 3 && contrast >= 0.1 });
    }
    report.profile1deg = prof.latDeg.filter((_, i) => i % 4 === 0).map((l, i) => [+l.toFixed(2), +(+sm[i * 4]).toFixed(4)]);
  } else if (planet === 'saturn') {
    const h = hexagonMetrics(faces, tier.dyeN);
    checks.push({ name: 'polar hexagon', meanColatDeg: +h.meanColatDeg.toFixed(2), expectedColatDeg: 12.6, relAmp: h.relAmp.map((x) => +x.toFixed(4)), ratio6: +h.ratio6.toFixed(2), pass: h.ratio6 >= 3 && h.relAmp[6] > 0.02 && h.relAmp[6] < 0.14 && Math.abs(h.meanColatDeg - 12.6) < 3 });
  }
  report.checks = checks;
  report.pass = checks.every((c) => c.pass === true);
  giant.dispose();
}

/** Solid-body rotation of a cosine bell once around: the pole and face-edge test of the cube-sphere formulation. */
async function advectMode(report: Record<string, unknown>) {
  const n = Number(q.get('n') || 96);
  const s3 = 1 / Math.sqrt(3);
  const cases: Array<{ name: string; axis: [number, number, number]; bell: [number, number, number] }> = [
    { name: 'through the poles (rotation about the polar axis), bell at 75N', axis: [0, 1, 0], bell: [Math.cos(75 * Math.PI / 180), Math.sin(75 * Math.PI / 180), 0] },
    { name: 'through the poles, bell at 45N', axis: [0, 1, 0], bell: [Math.cos(45 * Math.PI / 180), Math.sin(45 * Math.PI / 180), 0] },
    { name: 'across the poles (rotation about x), bell on the equator', axis: [1, 0, 0], bell: [0, 0, 1] },
    { name: 'across the poles, bell near the pole', axis: [1, 0, 0], bell: [0.1, 0.99, 0] },
    { name: 'through the cube corners (axis 1,1,1)', axis: [s3, s3, s3], bell: [1, -0.4, -0.6] },
    { name: 'tilted axis, bell on a face edge', axis: [0.3, 0.8, 0.5], bell: [1, 0, 1] },
  ];
  report.advection = advectionTest(renderer, n, cases);
}

/** Scene views: the whole Giant (body, atmosphere, rings) in the situations the stage asks for. */
interface View { name: string; d?: number; el?: number; lon?: number; sunAz?: number; sunEl?: number; fov?: number; cam?: [number, number, number]; target?: [number, number, number]; w?: number; h?: number }
async function sceneMode(planet: string, params: GiantParams, tier: (typeof GIANT_TIERS)[number], images: Record<string, string>, report: Record<string, unknown>) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.0005, 100);
  const t0 = performance.now();
  const giant = createGiant(renderer, params, tier, { keepSolver: q.has('keep') });
  renderer.compile(scene, camera);
  scene.add(giant.object3d);
  const tilt = (params.tiltDeg * Math.PI) / 180, zAxis = new THREE.Vector3(0, 0, 1);
  const fromTiltFrame = (v: THREE.Vector3) => v.applyAxisAngle(zAxis, tilt);
  const dir = (el: number, az: number) => new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), -Math.cos(el) * Math.sin(az));
  const D = Math.PI / 180;
  const frame = (v: View) => {
    const fov = v.fov ?? 30, aspect = (v.w ?? W) / (v.h ?? H);
    camera.fov = fov; camera.aspect = aspect; camera.updateProjectionMatrix();
    const lon = (v.lon ?? 0) * D;
    // spin angle that brings body longitude `lon` to the sub-camera meridian (camera sits at azimuth 0 in the tilted frame)
    const spin = -lon;
    let cam: THREE.Vector3, tgt: THREE.Vector3;
    if (v.cam) { cam = fromTiltFrame(new THREE.Vector3(...v.cam)); tgt = fromTiltFrame(new THREE.Vector3(...(v.target ?? [0, 0, 0]))); }
    else { cam = fromTiltFrame(dir((v.el ?? 10) * D, 0).multiplyScalar(v.d ?? 5)); tgt = new THREE.Vector3(); }
    camera.position.copy(cam); camera.up.copy(fromTiltFrame(new THREE.Vector3(0, 1, 0))); camera.lookAt(tgt); camera.updateMatrixWorld(true);
    const sun = fromTiltFrame(dir((v.sunEl ?? 8) * D, (v.sunAz ?? -55) * D));
    giant.update(camera, sun.normalize(), spin);
  };
  const dbg = Number(q.get('dbg') || 0); giant.setDebug(dbg);
  const draw = (v: View) => { frame(v); renderer.setRenderTarget(null); renderer.setViewport(0, 0, W, H); renderer.render(scene, camera); };
  const shot = (v: View) => { draw(v); images[`${planet}-${tier.name}-${v.name}`] = jpeg(); };
  const grs = planet === 'jupiter' ? 40 : 60;
  const orbit: View = { name: 'orbit', d: planet === 'saturn' ? 7.2 : 4.6, el: planet === 'saturn' ? 17 : 8, lon: grs, sunAz: -50, sunEl: planet === 'saturn' ? 10 : 6 };

  // progressive bake: one live frame per step batch, like the real thing; keep a picture of the sharpening on the way
  const frames: number[] = []; let last = performance.now(); let nextShot = 0.12;
  report.createMs = Math.round(performance.now() - t0);
  const tb = performance.now();
  while (!giant.complete) {
    const now = await raf(); const dt = now - last; last = now; frames.push(dt);
    giant.bakeStep(dt); draw(orbit);
    if (giant.fluid.progress >= nextShot && nextShot < 0.6) { images[`${planet}-${tier.name}-bake-${Math.round(nextShot * 100)}`] = jpeg(); nextShot += 0.3; }
    out.textContent = `${planet} ${tier.name} bake ${(giant.fluid.progress * 100).toFixed(0)}%`;
  }
  renderer.getContext().finish();
  report.bake = { wallMs: Math.round(performance.now() - tb), frames: frames.length, frameMs: { p50: pct(frames, .5), p95: pct(frames, .95), p99: pct(frames, .99), max: pct(frames, 1), over33: frames.filter((x) => x > 33.5).length }, steps: giant.fluid.stepsTotal, stats: { ...giant.fluid.stats, stepCpuMs: undefined } };
  giant.bakeStep(0); // releases the solver
  report.memoryMB = giant.memoryMB();

  const views: View[] = planet === 'saturn' ? [
    orbit,
    { name: 'near', d: 1.9, el: 25, lon: 60, sunAz: -45, sunEl: 12, fov: 30 },
    { name: 'pole', d: 3.4, el: 89.5, lon: 0, sunAz: -60, sunEl: 25, fov: 30 },
    { name: 'rings-edge-on', d: 7.2, el: 0.0, lon: 0, sunAz: -50, sunEl: 10 },
    { name: 'rings-near-edge-on', d: 7.2, el: 0.35, lon: 0, sunAz: -50, sunEl: 10 },
    { name: 'rings-backlit', d: 7.2, el: 14, lon: 0, sunAz: 165, sunEl: -9 },
    { name: 'rings-radial', cam: [1.25, 0.05, 0.02], target: [2.2, 0, 0.02], fov: 40, sunAz: -70, sunEl: 25, lon: 0 },
    { name: 'rings-grain', cam: [2.15, 0.0022, -0.045], target: [2.15, 0, 0.0], fov: 28, sunAz: -70, sunEl: 35, lon: 0 },
    { name: 'rings-shadow', d: 5.2, el: 12, lon: 0, sunAz: -80, sunEl: 20, fov: 30 },
    { name: 'sunward', d: 7.2, el: 17, lon: 60, sunAz: 150, sunEl: 8 },
    // Like the NASA/JPL Cassini photograph used for comparison (stage 2.2 ring fix). That photograph shows the UNLIT face of the rings:
    // the camera is 40 degrees north of the ring plane (14 radii away) and the sun about 16 degrees SOUTH of it, 90 degrees to the left. The
    // shadow of the rings therefore falls on the northern hemisphere (a dark band at about +12..+38 degrees latitude near the terminator) and the
    // rings are seen by transmitted light (the thick B ring is dark, the A ring and inner B ring bright). `ref-lit` is the same camera with the
    // sun on the camera's side (the lit face), for the other regime.
    { name: 'ref', d: 14, el: 40, lon: 60, sunAz: -90, sunEl: -16, fov: 13.7 },
    { name: 'ref-lit', d: 14, el: 40, lon: 60, sunAz: -90, sunEl: 16, fov: 13.7 },
    { name: 'ref-close', cam: [4.3 * Math.cos(0.7) , 0.25 + 4.3 * Math.sin(0.7), 0.9], target: [0, 0.25, 0.9], lon: 60, sunAz: -90, sunEl: -16, fov: 22 },
    // straight down on the ring plane: the planet's shadow must be a half ellipse 2 radii wide with straight edges (checked by measurement)
    { name: 'ref-topdown', d: 12, el: 89.9, lon: 60, sunAz: -90, sunEl: -16, fov: 25 },
  ] : [
    orbit,
    { name: 'near', d: 1.8, el: -22, lon: grs, sunAz: -40, sunEl: 5, fov: 30 },
    { name: 'pole', d: 3.2, el: 89.5, lon: 0, sunAz: -60, sunEl: 40, fov: 30 },
    { name: 'limb', d: 3.0, el: 5, lon: 100, sunAz: -75, sunEl: 3, fov: 14 },
    { name: 'crescent', d: 4.6, el: 8, lon: 140, sunAz: 120, sunEl: 3 },
  ];
  const only = q.get('only') ? new Set(q.get('only')!.split(',')) : null; // ?only=ref,ref-close renders just those views (tuning runs)
  for (const v of views) if (!only || only.has(v.name)) shot(v);
  if (q.has('views')) { /* extra views requested from the URL: ?views=[{...}] */ for (const v of JSON.parse(q.get('views') || '[]') as View[]) shot(v); }

  // ?ringcheck=1: the planet's shadow on the rings, measured on the pixels of a straight-down view (see docs/stage-2-2-giants.md)
  if (q.has('ringcheck') && giant.rings) {
    const gl = renderer.getContext(), buf = new Uint8Array(W * H * 4), D = 12, FOV = 25, Rpx = (H / 2) / Math.tan((FOV / 2) * Math.PI / 180) / D, cx = W / 2, cy = H / 2;
    const lumAt = (x: number, y: number) => { const i = ((H - 1 - y) * W + x) * 4; return 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]; };
    const checks: Array<Record<string, unknown>> = [];
    const fl = 1 - giant.params.flattening;
    for (const e of [8, 16, 25]) {
      draw({ name: 'chk', d: D, el: 89.9, lon: 60, sunAz: -90, sunEl: e, fov: FOV }); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const se = Math.sin(e * Math.PI / 180), ce = Math.cos(e * Math.PI / 180);
      // the oblate planet is the unit sphere once y is divided by (1 - flattening); its shadow cylinder, cut by the ring plane, is an ellipse whose
      // half-width at distance X along the axis is sqrt(1 - X^2 sin^2 e'), with sin^2 e' = 1 - cos^2 e / (cos^2 e + sin^2 e / fl^2)
      const sin2 = 1 - (ce * ce) / (ce * ce + (se * se) / (fl * fl));
      for (const X of [1.6, 1.7, 1.8, 1.9, 2.1, 2.15]) { // radii (planet radii) along the shadow axis: inside the B ring and the A ring
        const x = Math.round(cx + X * Rpx), expected = Math.sqrt(Math.max(0, 1 - X * X * sin2));
        let top = cy, bot = cy; const ok0 = lumAt(x, cy) < 3; while (ok0 && top > 0 && lumAt(x, top - 1) < 3) top--; while (ok0 && bot < H - 1 && lumAt(x, bot + 1) < 3) bot++;
        // half-brightness crossing of each edge (sub-pixel), measured against the lit ring 10 pixels outside the shadow, and the 10-90 % width in pixels
        const cross = (y0: number, dir: number) => { const ref = lumAt(x, y0 + dir * 12); let y = y0, y10 = y0, y90 = y0; while (Math.abs(y - y0) < 12 && lumAt(x, y) < 0.5 * ref) y += dir; const a = lumAt(x, y - dir), b = lumAt(x, y), t = (0.5 * ref - a) / Math.max(b - a, 1e-6);
          y10 = y0; while (Math.abs(y10 - y0) < 12 && lumAt(x, y10) < 0.1 * ref) y10 += dir; y90 = y10; while (Math.abs(y90 - y0) < 12 && lumAt(x, y90) < 0.9 * ref) y90 += dir; return { y: y - dir + dir * Math.min(1, Math.max(0, t)), w: Math.abs(y90 - y10) }; };
        const t0 = cross(top, -1), b0 = cross(bot, 1), halfW = ok0 ? (b0.y - t0.y) / 2 / Rpx : 0, edgePx = ok0 ? Math.max(t0.w, b0.w) : -1;
        // a sample is "clean" when both edges are a single clear step (not confused by a ringlet or gap right beside the shadow edge); only clean samples are judged
        const clean = ok0 && Number.isFinite(halfW) && edgePx >= 0 && edgePx <= 3 && expected > 0.1, err = Math.abs(halfW - expected);
        checks.push({ sunElDeg: e, radiusR: X, halfWidthR: +halfW.toFixed(4), expectedR: +expected.toFixed(4), errR: +err.toFixed(4), edgePx, clean, pass: !clean || err < 0.006 });
      }
    }
    report.ringChecks = checks; report.ringChecksPass = checks.every((c) => c.pass === true) && checks.filter((c) => c.clean).length >= 8; report.pxPerR = Rpx;
  }

  // steady frame cost: render n frames back to back and read one pixel to wait for the GPU
  const sync = () => { const px = new Uint8Array(4); renderer.getContext().readPixels(0, 0, 1, 1, renderer.getContext().RGBA, renderer.getContext().UNSIGNED_BYTE, px); };
  const cost: Record<string, number> = {};
  for (const v of views.filter((x) => !q.has('notime') && ['orbit', 'near', 'rings-radial', 'rings-edge-on', 'limb', 'ref'].includes(x.name))) {
    draw(v); sync();
    const samples: number[] = [];
    for (let k = 0; k < 7; k++) { const a = performance.now(); for (let i = 0; i < 12; i++) draw(v); sync(); samples.push((performance.now() - a) / 12); }
    cost[v.name] = pct(samples, .5);
  }
  report.steadyFrameMs = cost;
  report.pixels = [W, H];
  report.rings = giant.rings ? { bytesMB: giant.rings.table.bytes / 1e6, samples: giant.rings.table.n } : null;
  giant.dispose();
}

setTimeout(() => { main().catch((e) => { win.__giantsReport = { error: String(e && (e.stack || e)) }; win.__giantsImages = {}; out.textContent = 'error: ' + e; }); }, 300);
