/**
 * Strip baking BESIDE the live Journey (Phase 0 condition 4). Dev only: the bench server injects this module into the real site
 * (`node tools/gpu-bench/serve.mjs --journey http://127.0.0.1:3100 ...`), so the Journey's renderer runs exactly as a visitor
 * sees it while a SECOND WebGL context (offscreen canvas) bakes Earth maps in strips. The page's own requestAnimationFrame
 * cadence is the measurement: if the bake delays the Journey's frames, the gaps between frames grow.
 *
 *   ?auto=1&label=<device>   run everything and POST the report;   &scroll=0  do not scroll while measuring
 *
 * Phases: idle Journey, scrolling Journey, then for each (level, strips per frame) a bake while the page keeps scrolling,
 * then idle and scrolling baselines again (drift check).
 */
import * as THREE from 'three';
import * as S from '../../app/lib/universe/proto/shaders';
import { ProtoMap } from '../../app/lib/universe/proto/maps';
import { CALIBRATION, LEVELS } from '../../app/lib/universe/proto/lab';

const q = new URLSearchParams(location.search);
const label = q.get('label') || 'device';
const doScroll = q.get('scroll') !== '0';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pct = (a: number[], f: number) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0).toFixed(2); };
const frameStats = (d: number[]) => ({ frames: d.length, p50: pct(d, .5), p95: pct(d, .95), p99: pct(d, .99), max: pct(d, 1), over25ms: d.filter((x) => x > 25).length, over40ms: d.filter((x) => x > 40).length });

/** A visitor-like scroll: smooth ease from the top to about 60% of the page and back, repeating, at a steady pace. */
function scroller() {
  const t0 = performance.now();
  return () => {
    if (!doScroll) return;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight) * 0.6;
    const ph = ((performance.now() - t0) / 9000) % 2; // 9 s each way
    const k = ph < 1 ? ph : 2 - ph;
    scrollTo(0, max * (k * k * (3 - 2 * k)));
  };
}

function frames(ms: number, each?: (dt: number) => boolean | void): Promise<number[]> {
  return new Promise((res) => {
    const out: number[] = []; let last = performance.now(); const t0 = last;
    const tick = (now: number) => {
      out.push(now - last); last = now;
      const stop = each ? each(now - t0) === true : false;
      if (stop || now - t0 > ms) res(out.slice(1)); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function main() {
  const out = document.createElement('div');
  out.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;font:11px ui-monospace,monospace;color:#9fe;background:#000a;padding:4px 6px;pointer-events:none';
  document.body.appendChild(out); const say = (t: string) => { out.textContent = t; };
  const canvases = [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, cls: c.className }));
  say('settling the Journey…'); await sleep(Number(q.get('settle') || 7000));

  const gl = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas: gl, antialias: false, powerPreference: 'default' });
  r.setPixelRatio(1); r.setSize(8, 8, false);
  const dbg = r.getContext().getExtension('WEBGL_debug_renderer_info');
  const report: Record<string, unknown> = { schema: 1, kind: 'beside-journey', label, ua: navigator.userAgent, viewport: [innerWidth, innerHeight, devicePixelRatio], journeyCanvases: canvases, gpu: dbg ? String(r.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown', scrolling: doScroll, docHeight: document.documentElement.scrollHeight, phases: [] as unknown[] };
  const phases = report.phases as Record<string, unknown>[];

  const scrollNow = scroller();
  const WIN = Number(q.get('win') || 2500), CYCLES = Number(q.get('cycles') || 6);
  const mkMaps = (L: (typeof LEVELS)[number]) => [
    new ProtoMap(r, S.EARTH_SURF_BAKE, { uSea: { value: CALIBRATION.sea }, uOct: { value: L.oct } }, [128, L.surfRes], L.strips),
    new ProtoMap(r, S.EARTH_CLOUD_BAKE, { uLo: { value: CALIBRATION.cloudLo }, uHi: { value: CALIBRATION.cloudHi }, uOct: { value: L.oct - 1 } }, [64, L.cloudRes], Math.max(1, L.strips >> 1)),
  ];
  /** One frame of baking: the same scheduling order as the lab (coarse levels first, then the surface, then the clouds). */
  const bakeFrame = (surf: ProtoMap, cloud: ProtoMap, per: number) => {
    if (!surf.ready) surf.step(6); else if (!cloud.ready) cloud.step(6); else if (!surf.complete) surf.step(per); else cloud.step(per);
  };
  const first = await frames(4000, () => { scrollNow(); }); phases.push({ name: 'journey scrolling (warm-up)', kind: 'baseline', ...frameStats(first) });

  const runs: Array<{ level: number; per: number }> = [{ level: 1, per: 1 }, { level: 2, per: 1 }, { level: 2, per: 2 }, { level: 2, per: 4 }];
  for (const { level, per } of runs) {
    const L = LEVELS[level];
    const [surf, cloud] = mkMaps(L);
    // (1) one complete bake, for the time it takes
    say(`bake once: Earth ${L.name} @${per}/frame`);
    const t0 = performance.now(); let firstPixel = 0;
    const d1 = await frames(60000, () => { scrollNow(); bakeFrame(surf, cloud, per); if (!firstPixel && surf.ready && cloud.ready) firstPixel = performance.now() - t0; return surf.complete && cloud.complete; });
    const total = performance.now() - t0; r.getContext().finish();
    const cpu = [...surf.stripCpuMs, ...cloud.stripCpuMs];
    // (2) paired windows: no bake / bake, alternating, so slow drift of the machine's load cancels in the difference
    const base: number[][] = [], bake: number[][] = []; let jobsDone = 0, bakeMs = 0;
    for (let c = 0; c < CYCLES; c++) {
      say(`${L.name} @${per}/frame: pair ${c + 1}/${CYCLES}`);
      base.push(await frames(WIN, () => { scrollNow(); }));
      surf.reset(); cloud.reset();
      const w0 = performance.now(); let before = 0;
      bake.push(await frames(WIN, () => { scrollNow(); if (surf.complete && cloud.complete) { jobsDone += surf.total + cloud.total; surf.reset(); cloud.reset(); } bakeFrame(surf, cloud, per); before = 0; }));
      bakeMs += performance.now() - w0; jobsDone += Math.round(surf.progress * surf.total + cloud.progress * cloud.total);
    }
    const med = (xs: number[][], f: number) => pct(xs.map((a) => pct(a, f)), .5);
    phases.push({
      name: `Earth ${L.name} @${per}/frame`, kind: 'bake', level: L.name, surfPx: L.surfRes, stripsPerFrame: per,
      firstPixelMs: Math.round(firstPixel), completeMs: Math.round(total), singleBakeFrames: frameStats(d1), stripCpuMs: { p50: pct(cpu, .5), p95: pct(cpu, .95), max: pct(cpu, 1) },
      pairs: CYCLES, windowMs: WIN, jobsPerSecondWhileBaking: Math.round(jobsDone / (bakeMs / 1000)),
      noBake: { p50: med(base, .5), p95: med(base, .95), max: pct(base.flat(), 1), over25ms: base.flat().filter((x) => x > 25).length, frames: base.flat().length },
      bake: { p50: med(bake, .5), p95: med(bake, .95), max: pct(bake.flat(), 1), over25ms: bake.flat().filter((x) => x > 25).length, frames: bake.flat().length },
      pairedP50Delta: pct(bake.map((a, i) => pct(a, .5) - pct(base[i], .5)).map((x) => x + 1000), .5) - 1000,
      pairedP95Delta: pct(bake.map((a, i) => pct(a, .95) - pct(base[i], .95)).map((x) => x + 1000), .5) - 1000,
    });
    surf.dispose(); cloud.dispose(); await sleep(800);
  }
  say('done'); (window as unknown as Record<string, unknown>).__beside = report;
  if (q.has('auto')) {
    try { await fetch(`/report?label=${encodeURIComponent('beside-' + label)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report) }); say('done · report saved'); } catch { say('done · could not save'); }
  }
}
setTimeout(() => { void main(); }, 500);
