/**
 * Phase 0 GPU-bake benchmark. Runs in any WebGL2 browser (desktop, iOS Safari, Android Chrome) and measures, with real
 * numbers, whether the "bake once into a cube map, then shade cheaply" design works on that device.
 *
 * It tests the actual Phase 0 code (`app/lib/universe/*`), so it also proves the shared GLSL chunk library compiles
 * on that GPU. Results are shown on screen and POSTed to the local server (`tools/gpu-bench/serve.mjs`).
 *
 * Nothing here measures the Journey, and nothing here ships in the website.
 */
import * as THREE from 'three';
import { classifyDevice, detectCadence, probeCapabilities, TIERS, type Capabilities } from '../../app/lib/universe/platform';
import { CubeBaker, createSmokeMaterial, createSphereMaterial, setCompileSalt } from '../../app/lib/universe/spike/bake';

/** Pass/warn limits, fixed BEFORE measuring (documented in docs/phase0-results.md). */
export const GATES = {
  /** One face of a 512 px cube at 8 octaves must fit in about one frame so it can be spread one face per frame. */
  bakeFace512Ms: { pass: 16, warn: 50 },
  /** Mip chain for a 512 px cube. */
  mip512Ms: { pass: 4, warn: 10 },
  /** Cost of the baked sphere divided by the cost of evaluating the surface per pixel (6 octaves). */
  shadeRatio: { pass: 0.6, warn: 0.9 },
  /** Mean absolute colour difference (0..255) between baked and direct renders. */
  meanAbsDiff: { pass: 4, warn: 8 },
} as const;

type Status = 'pass' | 'warn' | 'fail' | 'n/a';
interface Gate { id: string; what: string; value: number | string | null; limit: string; status: Status }
interface BakeRow { size: number; octaves: number; mipsEveryFace: boolean; faceMs: number[]; medianFaceMs: number; maxFaceMs: number; mipMs: number; totalMs: number; gpuFaceMs: number | null; estimatedMB: number; skipped?: string }
interface ShadeRow { mode: 'baked' | 'direct'; octaves: number; coverage: 'sphere' | 'fill'; msPerFrame: number; gpuMs: number | null; pixels: number }
interface DiffRow { view: string; kind: 'albedo' | 'height' | 'lit' | 'lit-flat'; meanAbs: number; maxAbs: number; pixels: number }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const params = new URLSearchParams(location.search);

const logEl = () => $('log');
function log(msg: string) {
  console.log(msg);
  const el = logEl();
  if (el) { el.textContent += msg + '\n'; el.scrollTop = el.scrollHeight; }
}

export async function runBench(): Promise<Record<string, unknown>> {
  const label = (params.get('label') || ($('label') as HTMLInputElement | null)?.value || 'unlabelled').trim();
  const quick = params.has('quick');
  const cold = params.has('cold');
  if (cold) setCompileSalt(Date.now() % 1_000_000_000);
  const startedAt = new Date().toISOString();
  const errors: { test: string; message: string }[] = [];
  const shaderErrors: string[] = [];
  const contextEvents = { lost: 0, restored: 0 };
  const results: Record<string, unknown> = { schema: 1, label, startedAt, quick, cold };
  const fail = (test: string, e: unknown) => { const message = String((e as Error)?.stack || e).slice(0, 600); errors.push({ test, message }); log(`  ! ${test} failed: ${message.split('\n')[0]}`); };

  /* ------------------------------ renderer ------------------------------ */
  const canvas = $('gl') as HTMLCanvasElement;
  const dpr = Math.min(window.devicePixelRatio, 2);
  const W = Math.min(Math.round(window.innerWidth * dpr), 2048), H = Math.min(Math.round(window.innerHeight * dpr), 2048);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.setClearColor(0x000000, 1);
  renderer.debug.onShaderError = (_gl, _program, _vs, fs) => { shaderErrors.push(String(_gl.getShaderInfoLog(fs) || 'unknown shader error').slice(0, 800)); };
  canvas.addEventListener('webglcontextlost', () => { contextEvents.lost++; }, false);
  canvas.addEventListener('webglcontextrestored', () => { contextEvents.restored++; }, false);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const px = new Uint8Array(4);
  const syncCanvas = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2') as unknown as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;

  async function gpuTime(fn: () => void): Promise<number | null> {
    if (!timerExt) return null;
    try {
      const q = gl.createQuery();
      if (!q) return null;
      gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q);
      fn();
      gl.endQuery(timerExt.TIME_ELAPSED_EXT);
      for (let i = 0; i < 300; i++) {
        await sleep(4);
        if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
          const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
          const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
          gl.deleteQuery(q);
          return disjoint ? null : round(ns / 1e6, 3);
        }
      }
    } catch { /* timer queries are optional */ }
    return null;
  }

  /* ------------------------------ 1. environment ------------------------------ */
  log('1/7 environment');
  const caps: Capabilities = probeCapabilities(gl);
  results.env = { ...caps, drawingBuffer: { width: W, height: H, dpr }, three: THREE.REVISION };
  log(`  ${caps.renderer} | WebGL2 ${caps.webgl2} | highp ${caps.highpFragment} | maxCube ${caps.maxCubeMapSize} | dpr ${caps.devicePixelRatio} | ${W}x${H} buffer`);

  /* ------------------------------ 2. cadence ------------------------------ */
  log('2/7 frame cadence (2 s idle)');
  try {
    const t: number[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 2000 && t.length < 240) t.push(await frame());
    const dt = t.slice(1).map((x, i) => x - t[i]);
    const cad = detectCadence(dt);
    results.cadence = { ...cad, frames: dt.length, meanMs: round(dt.reduce((a, b) => a + b, 0) / Math.max(1, dt.length)) };
    log(`  ${cad.kind}, median ${round(cad.medianMs)} ms, jitter ${round(cad.jitterMs)} ms`);
  } catch (e) { fail('cadence', e); }

  /* ------------------------------ 3. compile ------------------------------ */
  log('3/7 shader compile and first use (the stall a visitor would see)');
  const compile: Record<string, number | boolean | null> = {};
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(18, W / H, 0.1, 100);
  cam.position.set(0, 0, 16);
  try {
    const geo = new THREE.SphereGeometry(1, 128, 96);
    const smoke = new THREE.Mesh(geo, createSmokeMaterial());
    smoke.scale.setScalar(2);
    scene.add(smoke);
    let t0 = performance.now();
    renderer.render(scene, cam); syncCanvas();
    compile.libraryFirstUseMs = round(performance.now() - t0);
    scene.remove(smoke);

    // Bake program: first use on a tiny cube.
    t0 = performance.now();
    const tiny = new CubeBaker(renderer, 64, { mipmaps: true });
    tiny.bakeFace(0, 4); tiny.sync(0);
    compile.bakeProgramFirstUseMs = round(performance.now() - t0);
    tiny.dispose();

    // Direct sphere shader: sync first use.
    const direct = new THREE.Mesh(geo, createSphereMaterial({ octaves: 8 }));
    direct.scale.setScalar(2);
    scene.add(direct);
    t0 = performance.now();
    renderer.render(scene, cam); syncCanvas();
    compile.directSphereFirstUseMs = round(performance.now() - t0);
    scene.remove(direct);

    // The shader Explore would draw every frame: samples a baked cube map instead of evaluating noise.
    const tinyBaked = new CubeBaker(renderer, 64, { mipmaps: true });
    for (let f = 0; f < 6; f++) tinyBaked.bakeFace(f, 4);
    tinyBaked.finishMips(); tinyBaked.sync(5);
    const bakedMesh = new THREE.Mesh(geo, createSphereMaterial({ baked: tinyBaked.texture, octaves: 8 }));
    bakedMesh.scale.setScalar(2);
    scene.add(bakedMesh);
    t0 = performance.now();
    renderer.render(scene, cam); syncCanvas();
    compile.bakedSphereFirstUseMs = round(performance.now() - t0);
    scene.remove(bakedMesh);
    tinyBaked.dispose();

    // Same shader, a variant never seen before, compiled with compileAsync first.
    const variant = createSphereMaterial({ octaves: 8 });
    variant.defines = { ...variant.defines, VARIANT: 1 };
    const vm = new THREE.Mesh(geo, variant);
    vm.scale.setScalar(2);
    scene.add(vm);
    t0 = performance.now();
    await renderer.compileAsync(scene, cam);
    compile.compileAsyncMs = round(performance.now() - t0);
    t0 = performance.now();
    renderer.render(scene, cam); syncCanvas();
    compile.firstUseAfterAsyncMs = round(performance.now() - t0);
    scene.remove(vm);
    compile.parallelCompileExt = caps.extensions.parallelShaderCompile;
    compile.shaderErrors = shaderErrors.length;
    results.compile = compile;
    log(`  library ${compile.libraryFirstUseMs} ms | bake ${compile.bakeProgramFirstUseMs} ms | direct sphere ${compile.directSphereFirstUseMs} ms | baked sphere ${compile.bakedSphereFirstUseMs} ms | async ${compile.compileAsyncMs} ms then first use ${compile.firstUseAfterAsyncMs} ms | shader errors ${shaderErrors.length}`);
  } catch (e) { fail('compile', e); results.compile = compile; }

  /* ------------------------------ 4. bake timing ------------------------------ */
  log('4/7 GPU bake: time per cube face');
  const bakeRows: BakeRow[] = [];
  try {
    const plan: { size: number; oct: number; everyFace: boolean }[] = quick
      ? [{ size: 256, oct: 8, everyFace: false }, { size: 512, oct: 8, everyFace: false }]
      : [
          { size: 256, oct: 4, everyFace: false }, { size: 256, oct: 8, everyFace: false },
          { size: 512, oct: 4, everyFace: false }, { size: 512, oct: 8, everyFace: false }, { size: 512, oct: 8, everyFace: true },
          { size: 1024, oct: 4, everyFace: false }, { size: 1024, oct: 8, everyFace: false },
        ];
    let abortAbove: number | null = null;
    for (const c of plan) {
      if (abortAbove !== null && c.size > abortAbove) {
        bakeRows.push({ size: c.size, octaves: c.oct, mipsEveryFace: c.everyFace, faceMs: [], medianFaceMs: 0, maxFaceMs: 0, mipMs: 0, totalMs: 0, gpuFaceMs: null, estimatedMB: 0, skipped: `skipped: ${abortAbove}px faces were already too slow` });
        continue;
      }
      await frame();
      const b = new CubeBaker(renderer, c.size, { mipmaps: true, mipsEveryFace: c.everyFace });
      b.bakeFace(0, c.oct); b.sync(0); // warm-up (driver allocation)
      const faceMs: number[] = [];
      for (let f = 0; f < 6; f++) { const t0 = performance.now(); b.bakeFace(f, c.oct); b.sync(f); faceMs.push(round(performance.now() - t0)); }
      const tm = performance.now(); b.finishMips(); b.sync(5); const mipMs = round(performance.now() - tm);
      const gpuFace = await gpuTime(() => b.bakeFace(1, c.oct));
      const row: BakeRow = { size: c.size, octaves: c.oct, mipsEveryFace: c.everyFace, faceMs, medianFaceMs: round(median(faceMs)), maxFaceMs: Math.max(...faceMs), mipMs, totalMs: round(faceMs.reduce((a, x) => a + x, 0) + mipMs), gpuFaceMs: gpuFace, estimatedMB: round(b.estimatedBytes / 1048576, 1) };
      bakeRows.push(row);
      log(`  ${c.size}px oct ${c.oct}${c.everyFace ? ' mips/face' : ''}: median face ${row.medianFaceMs} ms, max ${row.maxFaceMs}, mips ${row.mipMs} ms${gpuFace !== null ? `, GPU ${gpuFace} ms` : ''}`);
      b.dispose();
      if (row.medianFaceMs > 120 && abortAbove === null) abortAbove = c.size;
    }
  } catch (e) { fail('bake', e); }
  results.bake = bakeRows;

  /* ------------------------------ 5. shading cost ------------------------------ */
  log('5/7 per-frame cost: baked cube map vs evaluating the surface per pixel');
  const shadeRows: ShadeRow[] = [];
  try {
    const geo = new THREE.SphereGeometry(1, 128, 96);
    const baker = new CubeBaker(renderer, 512, { mipmaps: true });
    for (let f = 0; f < 6; f++) { baker.bakeFace(f, 8); baker.sync(f); }
    baker.finishMips(); baker.sync(5);
    const lightV = new THREE.Vector3(-0.6, 0.3, 0.74);
    const setup = (coverage: 'sphere' | 'fill') => {
      if (coverage === 'sphere') { cam.position.set(0, 0, 16); return 2; }   // planet about 80% of the screen height
      cam.position.set(0, 0, 8.6); return 8;                                   // close to the ground: surface fills the screen
    };
    const cases: { mode: 'baked' | 'direct'; oct: number; coverage: 'sphere' | 'fill' }[] = [];
    for (const coverage of ['sphere', 'fill'] as const) {
      cases.push({ mode: 'baked', oct: 8, coverage });
      for (const oct of quick ? [6] : [4, 6, 8]) cases.push({ mode: 'direct', oct, coverage });
    }
    for (const c of cases) {
      const radius = setup(c.coverage);
      const mat = createSphereMaterial({ baked: c.mode === 'baked' ? baker.texture : null, octaves: c.oct });
      mat.uniforms.uLightV.value.copy(lightV);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.setScalar(radius);
      scene.add(mesh);
      renderer.render(scene, cam); syncCanvas(); renderer.render(scene, cam); syncCanvas(); // compile + warm up
      let t0 = performance.now(); renderer.render(scene, cam); syncCanvas();
      const one = Math.max(0.05, performance.now() - t0);
      const reps = Math.max(1, Math.min(60, Math.ceil(150 / one)));
      t0 = performance.now();
      for (let i = 0; i < reps; i++) renderer.render(scene, cam);
      syncCanvas();
      const ms = (performance.now() - t0) / reps;
      const gpuMs = await gpuTime(() => renderer.render(scene, cam));
      shadeRows.push({ mode: c.mode, octaves: c.oct, coverage: c.coverage, msPerFrame: round(ms, 3), gpuMs, pixels: W * H });
      log(`  ${c.coverage.padEnd(6)} ${c.mode.padEnd(6)} oct ${c.oct}: ${round(ms, 2)} ms/frame${gpuMs !== null ? ` (GPU ${gpuMs} ms)` : ''}`);
      scene.remove(mesh); mat.dispose();
      await frame();
    }
    baker.dispose();
  } catch (e) { fail('shade', e); }
  results.shade = shadeRows;

  /* ------------------------------ 6. correctness ------------------------------ */
  log('6/7 correctness: baked vs direct (3 views, including cube edge and corner)');
  const diffs: DiffRow[] = [];
  const thumbs: Record<string, string> = {};
  try {
    const S = 256;
    const rt = new THREE.WebGLRenderTarget(S, S, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
    const baker = new CubeBaker(renderer, 512, { mipmaps: true });
    for (let f = 0; f < 6; f++) { baker.bakeFace(f, 8); baker.sync(f); }
    baker.finishMips(); baker.sync(5);
    const geo = new THREE.SphereGeometry(1, 128, 96);
    const mats = { baked: createSphereMaterial({ baked: baker.texture, octaves: 8 }), direct: createSphereMaterial({ octaves: 8 }) };
    const cam2 = new THREE.PerspectiveCamera(18, 1, 0.1, 100);
    const views: [string, THREE.Vector3][] = [['face +Z', new THREE.Vector3(0, 0, 1)], ['edge', new THREE.Vector3(1, 1, 0)], ['corner', new THREE.Vector3(1, 1, 1)]];
    const png = (buf: Uint8Array) => {
      const c = document.createElement('canvas'); c.width = c.height = S;
      const ctx = c.getContext('2d')!; const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
      ctx.putImageData(img, 0, 0);
      return c.toDataURL('image/png');
    };
    const prevTarget = renderer.getRenderTarget();
    renderer.setClearColor(0x000000, 0);
    // The direct path must use the same per-pixel footprint the bake used (2 / size), or its crater level-of-detail fades differently.
    const bakeFw = 2 / baker.size;
    const kinds: { kind: DiffRow['kind']; debug: number; bump: number }[] = [{ kind: 'albedo', debug: 1, bump: 0.6 }, { kind: 'height', debug: 2, bump: 0.6 }, { kind: 'lit', debug: 0, bump: 0.6 }, { kind: 'lit-flat', debug: 0, bump: 0 }];
    for (const [name, dir] of views) {
      for (const { kind, debug, bump } of kinds) {
        const out: Record<string, Uint8Array> = {};
        for (const mode of ['baked', 'direct'] as const) {
          const sc = new THREE.Scene();
          const mesh = new THREE.Mesh(geo, mats[mode]);
          mesh.scale.setScalar(2);
          sc.add(mesh);
          cam2.position.copy(dir).normalize().multiplyScalar(16);
          cam2.up.set(0, 1, 0);
          if (name === 'edge') cam2.up.set(0, 0, 1);
          cam2.lookAt(0, 0, 0);
          mats[mode].uniforms.uLightV.value.set(-0.6, 0.3, 0.74);
          mats[mode].uniforms.uFwForce.value = bakeFw;
          mats[mode].uniforms.uDebug.value = debug;
          mats[mode].uniforms.uBump.value = bump;
          renderer.setRenderTarget(rt);
          renderer.clear();
          renderer.render(sc, cam2);
          const buf = new Uint8Array(S * S * 4);
          renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
          out[mode] = buf;
        }
        let sum = 0, max = 0, n = 0;
        for (let i = 0; i < S * S * 4; i += 4) {
          if (out.baked[i + 3] < 250 || out.direct[i + 3] < 250) continue;
          for (let k = 0; k < 3; k++) { const d = Math.abs(out.baked[i + k] - out.direct[i + k]); sum += d; if (d > max) max = d; }
          n += 3;
        }
        diffs.push({ view: name, kind, meanAbs: round(n ? sum / n : 999, 3), maxAbs: max, pixels: n / 3 });
        if ((kind === 'albedo' || kind === 'lit') && (name === 'face +Z' || name === 'corner')) { thumbs[`${name} ${kind} baked`] = png(out.baked); thumbs[`${name} ${kind} direct`] = png(out.direct); }
        log(`  ${name.padEnd(8)} ${kind.padEnd(8)}: mean abs diff ${diffs[diffs.length - 1].meanAbs}/255, max ${max}, ${n / 3} px compared`);
      }
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(0x000000, 1);
    rt.dispose(); baker.dispose();
  } catch (e) { fail('correctness', e); }
  results.correctness = diffs;
  results.thumbnails = thumbs;

  /* ------------------------------ 7. memory ------------------------------ */
  log('7/7 memory: how many baked cube maps fit');
  const memory: { size: number; count: number; ok: boolean; glError: number; estimatedMB: number }[] = [];
  try {
    const rampPlan = quick ? [[512, 2]] : [[512, 4], [1024, 2]];
    for (const [size, count] of rampPlan) {
      const bakers: CubeBaker[] = [];
      let glError = 0;
      for (let i = 0; i < count; i++) {
        const b = new CubeBaker(renderer, size, { mipmaps: true });
        b.bakeFace(0, 4); b.sync(0);
        bakers.push(b);
        glError = gl.getError();
        if (glError !== gl.NO_ERROR || gl.isContextLost()) break;
      }
      const est = bakers.reduce((s, b) => s + b.estimatedBytes, 0) / 1048576;
      memory.push({ size, count: bakers.length, ok: glError === gl.NO_ERROR && !gl.isContextLost(), glError, estimatedMB: round(est, 1) });
      log(`  ${bakers.length} x ${size}px cube maps (~${round(est, 0)} MB): ${glError === gl.NO_ERROR && !gl.isContextLost() ? 'ok' : `GL error ${glError} / context lost ${gl.isContextLost()}`}`);
      bakers.forEach((b) => b.dispose());
      await frame();
    }
  } catch (e) { fail('memory', e); }
  results.memory = memory;
  results.renderInfo = { programs: renderer.info.programs?.length ?? null, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };

  /* ------------------------------ viewport ------------------------------ */
  results.viewport = { innerWidth: window.innerWidth, innerHeight: window.innerHeight, visualViewport: window.visualViewport ? { width: window.visualViewport.width, height: window.visualViewport.height, scale: window.visualViewport.scale } : null };
  results.contextEvents = contextEvents;

  /* ------------------------------ gates ------------------------------ */
  const gates: Gate[] = [];
  const grade = (v: number, lim: { pass: number; warn: number }): Status => (v <= lim.pass ? 'pass' : v <= lim.warn ? 'warn' : 'fail');
  gates.push({ id: 'G1', what: 'Shader library and spike programs compile', value: shaderErrors.length, limit: '0 shader errors', status: shaderErrors.length === 0 && !errors.some((e) => e.test === 'compile') ? 'pass' : 'fail' });
  const b512 = bakeRows.find((r) => r.size === 512 && r.octaves === 8 && !r.mipsEveryFace && !r.skipped);
  gates.push(b512
    ? { id: 'G2', what: 'Median bake time for one 512px face, 8 octaves', value: b512.medianFaceMs, limit: `pass <= ${GATES.bakeFace512Ms.pass} ms, warn <= ${GATES.bakeFace512Ms.warn} ms`, status: grade(b512.medianFaceMs, GATES.bakeFace512Ms) }
    : { id: 'G2', what: 'Median bake time for one 512px face, 8 octaves', value: null, limit: '-', status: 'fail' });
  gates.push(b512
    ? { id: 'G3', what: 'Mip-chain build for a 512px cube', value: b512.mipMs, limit: `pass <= ${GATES.mip512Ms.pass} ms, warn <= ${GATES.mip512Ms.warn} ms`, status: grade(b512.mipMs, GATES.mip512Ms) }
    : { id: 'G3', what: 'Mip-chain build for a 512px cube', value: null, limit: '-', status: 'fail' });
  const bakedS = shadeRows.find((r) => r.mode === 'baked' && r.coverage === 'sphere');
  const directS = shadeRows.find((r) => r.mode === 'direct' && r.octaves === 6 && r.coverage === 'sphere');
  if (bakedS && directS) {
    const ratio = round(bakedS.msPerFrame / directS.msPerFrame, 3);
    gates.push({ id: 'G4', what: 'Baked cost / direct cost (6 octaves, planet ~80% of screen height)', value: directS.msPerFrame < 0.4 ? `${ratio} (both near the noise floor)` : ratio, limit: `pass <= ${GATES.shadeRatio.pass}, warn <= ${GATES.shadeRatio.warn}`, status: directS.msPerFrame < 0.4 ? 'n/a' : grade(ratio, GATES.shadeRatio) });
  } else gates.push({ id: 'G4', what: 'Baked cost / direct cost', value: null, limit: '-', status: 'fail' });
  const worstOf = (k: DiffRow['kind']) => { const d = diffs.filter((x) => x.kind === k); return d.length ? Math.max(...d.map((x) => x.meanAbs)) : null; };
  const litWorst = worstOf('lit');
  gates.push(litWorst !== null
    ? { id: 'G5', what: 'Worst mean difference of the final lit image, baked vs direct at equal footprint (0..255, 3 views)', value: litWorst, limit: `pass <= ${GATES.meanAbsDiff.pass}, warn <= ${GATES.meanAbsDiff.warn}`, status: grade(litWorst, GATES.meanAbsDiff) }
    : { id: 'G5', what: 'Baked vs direct correctness', value: null, limit: '-', status: 'fail' });
  for (const [id, k, what] of [['D1', 'albedo', 'Diagnostic: albedo only'], ['D2', 'height', 'Diagnostic: height only (8-bit storage)'], ['D3', 'lit-flat', 'Diagnostic: lit with relief switched off']] as const) {
    const v = worstOf(k);
    if (v !== null) gates.push({ id, what: `${what} (not a gate)`, value: v, limit: 'info', status: 'n/a' });
  }
  gates.push({ id: 'G6', what: 'Memory ramp allocates without GL error', value: memory.map((m) => `${m.count}x${m.size}${m.ok ? '' : ' FAILED'}`).join(', ') || null, limit: 'all ok', status: memory.length && memory.every((m) => m.ok) ? 'pass' : 'fail' });
  gates.push({ id: 'G7', what: 'No WebGL context loss during the run', value: contextEvents.lost, limit: '0', status: contextEvents.lost === 0 ? 'pass' : 'fail' });
  results.gates = gates;
  results.deviceClassGuess = classifyDevice(caps, (results.cadence as { medianMs?: number } | undefined)?.medianMs);
  results.tiersTable = TIERS;
  results.errors = errors;
  results.finishedAt = new Date().toISOString();

  renderer.dispose();
  return results;
}

/* ------------------------------ page glue ------------------------------ */
function renderSummary(r: Record<string, unknown>) {
  const gates = (r.gates as Gate[]) ?? [];
  const el = $('summary');
  el.innerHTML = '<table>' + gates.map((g) => `<tr class="${g.status}"><td>${g.id}</td><td>${g.what}</td><td>${g.value ?? '-'}</td><td>${g.status.toUpperCase()}</td></tr>`).join('') + '</table>';
}

async function postResults(r: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`/report?label=${encodeURIComponent(String(r.label))}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
    return res.ok;
  } catch { return false; }
}

async function main() {
  const run = $('run') as HTMLButtonElement;
  const go = async () => {
    run.disabled = true;
    logEl().textContent = '';
    try {
      const r = await runBench();
      renderSummary(r);
      const ok = await postResults(r);
      log(ok ? '\nResults sent to the server. Done.' : '\nCould not reach the server; use "Copy results".');
      (window as unknown as { __benchResults: unknown }).__benchResults = r;
      document.body.dataset.done = '1';
      $('copy').onclick = () => navigator.clipboard?.writeText(JSON.stringify(r, null, 2));
    } catch (e) {
      log('Bench crashed: ' + String((e as Error)?.stack || e));
      document.body.dataset.done = 'error';
    }
    run.disabled = false;
  };
  run.onclick = go;
  if (params.has('auto')) await go();
}
void main();
