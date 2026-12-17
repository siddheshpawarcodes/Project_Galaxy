/** Runs the F4 relief experiment (app/lib/universe/proto/f4.ts) and exposes/posts the result. ?auto=1&label=<device> posts it. */
import * as THREE from 'three';
import { runF4, type F4Case } from '../../app/lib/universe/proto/f4';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: false });
const out = document.getElementById('o') as HTMLElement;
const cases: F4Case[] = [];
for (const res of [256, 512, 1024]) for (const contrast of ['high', 'low'] as const) for (const k of [0.03, 0.12]) for (const regime of ['magnified', 'minified'] as const) cases.push({ res, contrast, k, regime });
const ext = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
async function main() {
  if (!ext) { out.textContent = 'EXT_color_buffer_float missing'; return; }
  const t0 = performance.now();
  const rows = runF4(renderer, cases);
  const gl = renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info');
  const report = { schema: 1, kind: 'f4-relief', label: q.get('label') || 'device', gpu: e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown', ms: Math.round(performance.now() - t0), rows };
  (window as unknown as Record<string, unknown>).__f4 = report;
  out.textContent = `done in ${report.ms} ms, ${rows.length} rows`;
  if (q.has('auto')) { try { await fetch(`/report?label=${encodeURIComponent('f4-' + report.label)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report) }); out.textContent += ' · report saved'; } catch { out.textContent += ' · could not save'; } }
}
setTimeout(() => { void main(); }, 300); // let the page finish loading first (the experiment is a long synchronous GPU run)
