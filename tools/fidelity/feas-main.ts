/** Runs the feasibility benches (app/lib/universe/proto/feasibility.ts). ?auto=1&label=<device> posts the report. ?w=&h= sets the cloud-bench frame size. */
import * as THREE from 'three';
import { benchAtmosphere, benchClouds, benchCloudsBaked, benchFluid, benchTiles } from '../../app/lib/universe/proto/feasibility';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: false });
const out = document.getElementById('o') as HTMLElement;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function main() {
  const gl = renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info');
  const ok = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  const report: Record<string, unknown> = { schema: 1, kind: 'feasibility', label: q.get('label') || 'device', gpu: e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown', halfFloatRenderable: ok };
  const w = Number(q.get('w') || 1088), h = Number(q.get('h') || 600);
  out.textContent = 'tiles…'; await sleep(50); report.tiles = benchTiles(renderer);
  out.textContent = 'clouds…'; await sleep(50); report.clouds = benchClouds(renderer, w, h); report.cloudFrame = [w, h];
  out.textContent = 'clouds from a baked volume…'; await sleep(50); report.cloudsBaked = benchCloudsBaked(renderer, w, h);
  let thumbs: Record<string, string> = {};
  if (ok) { out.textContent = 'atmosphere…'; await sleep(50); const a = benchAtmosphere(renderer, Math.min(w, 960), Math.round(Math.min(w, 960)*h/w)); report.atmosphere = { luts: a.luts, rows: a.rows }; thumbs = { ...a.images }; }
  const ct = (window as unknown as Record<string, string>).__cloudThumb; // eslint-disable-line if (ct) thumbs.cloudsBaked = ct;
  if (ok) {
    out.textContent = 'fluid…'; await sleep(50);
    const f = benchFluid(renderer, Number(q.get('steps') || 400));
    thumbs = { ...thumbs, fluid: f.thumb }; report.fluid = { ...f, thumb: undefined };
  }
  (window as unknown as Record<string, unknown>).__feas = report;
  out.textContent = 'done'; 
  if (q.has('auto')) {
    const post = (s: string, b: unknown) => fetch(`/report?label=${encodeURIComponent('feas-' + report.label + s)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    try { await post('-numbers', report); await post('-image', { thumbnails: thumbs }); out.textContent = 'done · report saved'; } catch { out.textContent = 'done · could not save'; }
  }
  (window as unknown as Record<string, unknown>).__feasThumbs = thumbs;
}
setTimeout(() => { void main(); }, 300);
