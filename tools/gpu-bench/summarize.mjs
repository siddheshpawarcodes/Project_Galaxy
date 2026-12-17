#!/usr/bin/env node
/**
 * Turns the JSON files saved by serve.mjs into a markdown summary (one row per run, plus median and range per label group).
 *   node tools/gpu-bench/summarize.mjs <results folder>
 * Runs are grouped by their label with a trailing "-runN" removed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] || '.');
const runs = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
if (!runs.length) { console.error('no result files in ' + dir); process.exit(1); }

const med = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const rng = (a) => { const s = a.filter((x) => typeof x === 'number'); return s.length ? `${Math.min(...s)}–${Math.max(...s)}` : '-'; };
const f = (n, d = 2) => (typeof n === 'number' ? Number(n.toFixed(d)) : '-');

function metrics(r) {
  const bake = (size, oct, every = false) => (r.bake || []).find((b) => b.size === size && b.octaves === oct && !!b.mipsEveryFace === every && !b.skipped);
  const shade = (mode, oct, cov) => (r.shade || []).find((s) => s.mode === mode && s.octaves === oct && s.coverage === cov);
  const worst = (k) => { const d = (r.correctness || []).filter((x) => x.kind === k).map((x) => x.meanAbs); return d.length ? Math.max(...d) : null; };
  const b512 = bake(512, 8), b1024 = bake(1024, 8), b256 = bake(256, 8);
  const bs = shade('baked', 8, 'sphere'), d6 = shade('direct', 6, 'sphere'), d8 = shade('direct', 8, 'sphere');
  const bf = shade('baked', 8, 'fill'), df6 = shade('direct', 6, 'fill');
  return {
    face256: b256?.medianFaceMs ?? null, face512: b512?.medianFaceMs ?? null, face1024: b1024?.medianFaceMs ?? null,
    mips512: b512?.mipMs ?? null, cube512Total: b512?.totalMs ?? null,
    bakedSphere: bs?.msPerFrame ?? null, direct6Sphere: d6?.msPerFrame ?? null, direct8Sphere: d8?.msPerFrame ?? null,
    ratioSphere: bs && d6 ? bs.msPerFrame / d6.msPerFrame : null, ratioFill: bf && df6 ? bf.msPerFrame / df6.msPerFrame : null,
    albedo: worst('albedo'), lit: worst('lit'), litFlat: worst('lit-flat'), height: worst('height'),
    libMs: r.compile?.libraryFirstUseMs ?? null, bakeCompile: r.compile?.bakeProgramFirstUseMs ?? null, directCompile: r.compile?.directSphereFirstUseMs ?? null, bakedCompile: r.compile?.bakedSphereFirstUseMs ?? null,
    cadence: r.cadence ? `${r.cadence.kind} ${f(r.cadence.medianMs, 1)} ms` : '-',
    gates: (r.gates || []).filter((g) => /^G\d/.test(g.id)).map((g) => `${g.id}:${g.status}`).join(' '),
    errors: (r.errors || []).length, shaderErrors: r.compile?.shaderErrors ?? '-',
  };
}

const groups = new Map();
for (const r of runs) {
  const key = String(r.label).replace(/-run\d+$/, '');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}

for (const [key, list] of groups) {
  const env = list[0].env || {};
  console.log(`\n## ${key}  (${list.length} run${list.length > 1 ? 's' : ''})`);
  console.log(`GPU: ${env.renderer || '?'} | buffer ${env.drawingBuffer?.width}x${env.drawingBuffer?.height} | dpr ${env.devicePixelRatio} | three r${env.three}`);
  const rows = list.map((r) => ({ r, m: metrics(r) }));
  const cols = [
    ['face 256 (ms)', 'face256'], ['face 512 (ms)', 'face512'], ['face 1024 (ms)', 'face1024'], ['mips 512 (ms)', 'mips512'],
    ['baked sphere (ms)', 'bakedSphere'], ['direct 6 oct (ms)', 'direct6Sphere'], ['direct 8 oct (ms)', 'direct8Sphere'],
    ['ratio sphere', 'ratioSphere'], ['ratio fill', 'ratioFill'], ['albedo diff', 'albedo'], ['lit diff', 'lit'], ['lit-flat diff', 'litFlat'], ['height diff', 'height'],
    ['compile: library', 'libMs'], ['compile: bake', 'bakeCompile'], ['compile: direct sphere', 'directCompile'], ['compile: baked sphere', 'bakedCompile'],
  ];
  console.log('\n| ' + ['run', ...cols.map((c) => c[0])].join(' | ') + ' |');
  console.log('|' + ' --- |'.repeat(cols.length + 1));
  rows.forEach(({ m }, i) => console.log('| ' + [`#${i + 1}`, ...cols.map(([, k]) => f(m[k], k.startsWith('ratio') ? 3 : 2))].join(' | ') + ' |'));
  if (rows.length > 1) {
    console.log('| **median** | ' + cols.map(([, k]) => f(med(rows.map((x) => x.m[k])), k.startsWith('ratio') ? 3 : 2)).join(' | ') + ' |');
    console.log('| range | ' + cols.map(([, k]) => rng(rows.map((x) => (typeof x.m[k] === 'number' ? f(x.m[k], k.startsWith('ratio') ? 3 : 2) : null)))).join(' | ') + ' |');
  }
  console.log('\nCadence: ' + rows.map((x) => x.m.cadence).join('; '));
  console.log('Gates per run: ' + rows.map((x, i) => `#${i + 1} ${x.m.gates}`).join(' | '));
  console.log(`Errors: ${rows.map((x) => x.m.errors).join(', ')} (shader errors: ${rows.map((x) => x.m.shaderErrors).join(', ')})`);
  const mem = list[0].memory || [];
  console.log('Memory ramp: ' + (mem.map((m) => `${m.count} x ${m.size}px ${m.ok ? 'ok' : 'FAILED'} (~${m.estimatedMB} MB)`).join('; ') || '-'));
}
