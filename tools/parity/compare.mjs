#!/usr/bin/env node
/**
 * Journey parity compare.
 *
 *   # 1. measure the noise floor between two captures of the SAME build:
 *   node tools/parity/compare.mjs --a <captureA> --b <captureB> --write-noise <noise-floor.json>
 *   # 2. check a later capture against the baseline, using that noise floor:
 *   node tools/parity/compare.mjs --a <baselineA> --b <candidate> --noise <noise-floor.json> [--diff-out <folder>]
 *
 * Per screenshot, two views of the difference (0..255): FINE (per-pixel mean, and the share of 32x32 blocks whose mean
 * difference is above 10) and SMOOTH (difference of each 16x16 block's average colour, and the share of blocks off by more
 * than 8). Smooth ignores rotating textures and twinkling stars but catches a missing planet, a colour change or a shifted
 * layout. A screenshot passes when all four numbers are within max(2 x noise floor, a small absolute minimum).
 * The DOM snapshots must match exactly (text, element counts, headings, horizontal overflow in px vs the device width);
 * section offsets within 1 px.
 * The CSS rules of every stylesheet are compared too (css.json in each capture): every baseline rule must still be present with
 * the same text AND in the same relative order (order is the cascade); rules that appear only in the candidate are reported and
 * count as a difference unless named with --allow-css (comma-separated substrings of the rule's selector or at-rule condition,
 * e.g. --allow-css .explore-entry). A different RULE ORDER is analysed, not just rejected: a flipped pair only counts when both rules
 * can set the same property at equal specificity and importance on the same pseudo-element target; such pairs fail unless a
 * waiver names both sides (--accept-order '.btn|.shoot', each backed by a reason in docs/parity.md). How many stylesheet files the CSS was split into is deliberately not compared.
 * Without --noise only the DOM/layout is judged (pixels are measured and printed, not judged).
 * Exit code 0 = parity, 1 = a difference, 2 = bad usage.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodePng, encodePng } from './png.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']] : a), []));
if (!args.a || !args.b) { console.error('usage: compare.mjs --a <captureA> --b <captureB> [--write-noise f.json | --noise f.json] [--diff-out dir] [--allow-css .selector,...] [--accept-order a|b,...]'); process.exit(2); }
const A = resolve(args.a), B = resolve(args.b);
const BLOCK = 32, BLOCK_THRESHOLD = 10, SMOOTH = 16, SMOOTH_THRESHOLD = 8;
const MIN_MEAN = 0.35, MIN_CHANGED = 0.5, MIN_SMOOTH_MEAN = 0.25, MIN_SMOOTH_CHANGED = 0.4; // absolute floors (percent / grey levels) so a near-zero noise floor does not make the check brittle
const MARGIN = 2;
// --noise takes one floor file or several separated by commas. Several are pooled by taking the WORST value per position: the
// floor from a single pair of captures is one random sample and Phase 0 showed it can be too small (a same-build pair later
// differed more than the floor allowed at one position). Use at least two same-build pairs when you can.
function loadNoise(spec) {
  if (!spec) return null;
  const files = spec.split(',').map((f) => JSON.parse(readFileSync(resolve(f), 'utf8')));
  const pooled = { ...files[0], positions: {} };
  for (const f of files) for (const [id, v] of Object.entries(f.positions)) {
    const o = pooled.positions[id] || (pooled.positions[id] = { meanAbs: 0, changedPct: 0, smoothMean: 0, smoothChangedPct: 0 });
    for (const k of Object.keys(o)) o[k] = Math.max(o[k], v[k] ?? 0);
  }
  return pooled;
}
const noise = loadNoise(args.noise);
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

function diffImages(pa, pb) {
  const a = decodePng(readFileSync(pa)), b = decodePng(readFileSync(pb));
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: `${a.width}x${a.height} vs ${b.width}x${b.height}` };
  const { width: w, height: h } = a;
  const bw = Math.ceil(w / BLOCK), bh = Math.ceil(h / BLOCK);
  const blockSum = new Float64Array(bw * bh), blockN = new Uint32Array(bw * bh);
  let total = 0;
  const heat = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const d = (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
      total += d;
      const bi = ((y / BLOCK) | 0) * bw + ((x / BLOCK) | 0);
      blockSum[bi] += d; blockN[bi]++;
      const g = (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 6; // dimmed copy of A, differences in red
      heat[i] = Math.min(255, g + d * 6); heat[i + 1] = g; heat[i + 2] = g; heat[i + 3] = 255;
    }
  }
  let changed = 0;
  for (let k = 0; k < blockSum.length; k++) if (blockSum[k] / blockN[k] > BLOCK_THRESHOLD) changed++;
  // Smoothed metric: compare the AVERAGE colour of each 16x16 block. A planet that has simply rotated, or twinkling stars,
  // barely move a block's average; a missing planet, a colour change or a shifted layout do.
  const sw = Math.ceil(w / SMOOTH), sh = Math.ceil(h / SMOOTH);
  const avg = (img) => { const m = new Float64Array(sw * sh * 3), n = new Uint32Array(sw * sh); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, b = ((y / SMOOTH) | 0) * sw + ((x / SMOOTH) | 0); m[b * 3] += img.data[i]; m[b * 3 + 1] += img.data[i + 1]; m[b * 3 + 2] += img.data[i + 2]; n[b]++; } for (let b = 0; b < n.length; b++) { m[b * 3] /= n[b]; m[b * 3 + 1] /= n[b]; m[b * 3 + 2] /= n[b]; } return m; };
  const ma = avg(a), mb = avg(b);
  let smoothTotal = 0, smoothChanged = 0;
  for (let k = 0; k < sw * sh; k++) { const d = (Math.abs(ma[k * 3] - mb[k * 3]) + Math.abs(ma[k * 3 + 1] - mb[k * 3 + 1]) + Math.abs(ma[k * 3 + 2] - mb[k * 3 + 2])) / 3; smoothTotal += d; if (d > SMOOTH_THRESHOLD) smoothChanged++; }
  return { meanAbs: total / (w * h), changedPct: (changed / blockSum.length) * 100, smoothMean: smoothTotal / (sw * sh), smoothChangedPct: (smoothChanged / (sw * sh)) * 100, heat: { width: w, height: h, data: heat } };
}

/** Specificity [ids, classes+attributes+pseudo-classes, elements+pseudo-elements] of one selector (close enough for ordering). */
function specificity(sel) {
  let t = sel.replace(/"[^"]*"|'[^']*'/g, '""');
  let a = 0, b = 0, c = 0;
  t = t.replace(/:(?:is|not|has|where)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (m, inner) => { if (!m.startsWith(':where')) { const best = inner.split(',').map(specificity).sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]))[0] || [0, 0, 0]; a += best[0]; b += best[1]; c += best[2]; } return ' '; });
  t = t.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
  t = t.replace(/::?(?:before|after|first-line|first-letter)|::[\w-]+(?:\([^)]*\))?/g, () => { c++; return ' '; });
  t = t.replace(/:[\w-]+(?:\([^)]*\))?/g, () => { b++; return ' '; });
  t = t.replace(/#[\w-]+/g, () => { a++; return ' '; });
  t = t.replace(/\.[\w-]+/g, () => { b++; return ' '; });
  t = t.replace(/(^|[\s>+~(,])([a-zA-Z][\w-]*)/g, (m, p) => { c++; return p; });
  return [a, b, c];
}
const pseudoElement = (sel) => (/::?(before|after|first-line|first-letter)|::([\w-]+)/.exec(sel) || [])[0] || '';
const propFamily = (p) => (p.startsWith('--') ? p : p.replace(/^-(webkit|moz|ms|o)-/, '').split('-')[0]);
function declarations(text) {
  const out = []; for (const d of text.split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i > 0) out.push({ prop: d.slice(0, i).trim().toLowerCase(), imp: /!important/i.test(d) }); } return out;
}
/** Pairs of baseline rules whose relative order differs in the candidate and which could conflict: same importance and same
 *  specificity for a selector each, a shared property (or shorthand/longhand family), and the same pseudo-element target. */
function flippedConflicts(pa, pb, A, B, present) {
  // present: [indexInA, indexInB] sorted by A. A pair (i, j) is flipped when i < j in A but B-index of i > B-index of j.
  const info = (parts) => parts && { sels: parts[1].split(/,(?![^(]*\))/).map((x) => x.trim()), decls: declarations(parts[2]), ctx: parts[0] };
  const infos = present.map(([i]) => info(pa[i]));
  const conflicts = []; let pairs = 0;
  // Only rules that moved can take part in a flip: find the rules that are not on a longest increasing run of B indices.
  const seq = present.map(([, b]) => b), tails = [], tailIdx = [], prev = new Array(seq.length).fill(-1);
  seq.forEach((x, k) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; } tails[lo] = x; tailIdx[lo] = k; prev[k] = lo ? tailIdx[lo - 1] : -1; });
  const keep = new Set(); for (let k = tailIdx[tailIdx.length - 1]; k !== undefined && k !== -1; k = prev[k]) keep.add(k);
  const moved = seq.map((_, k) => k).filter((k) => !keep.has(k));
  for (const m of moved) for (let o = 0; o < seq.length; o++) {
    if (o === m) continue;
    const flipped = (o < m) !== (seq[o] < seq[m]); if (!flipped) continue;
    if (moved.includes(o) && o < m) continue; // count a pair of two moved rules once
    pairs++;
    const x = infos[m], y = infos[o]; if (!x || !y) continue;
    for (const sx of x.sels) for (const sy of y.sels) {
      if (pseudoElement(sx) !== pseudoElement(sy)) continue;
      const px = specificity(sx), py = specificity(sy); if (px.join() !== py.join()) continue;
      for (const dx of x.decls) for (const dy of y.decls) {
        if (dx.imp !== dy.imp) continue;
        if (dx.prop === dy.prop || propFamily(dx.prop) === propFamily(dy.prop) && (dx.prop === propFamily(dx.prop) || dy.prop === propFamily(dy.prop))) conflicts.push({ prop: dx.prop === dy.prop ? dx.prop : `${dx.prop}/${dy.prop}`, a: A[present[m][0]], b: A[present[o][0]] });
      }
    }
  }
  const seen = new Set(); const uniq = conflicts.filter((c) => { const k = c.a + '|' + c.b; if (seen.has(k)) return false; seen.add(k); return true; });
  return { pairs, conflicts: uniq };
}

/** CSS rule sets: baseline rules must all survive unchanged and in order; additions must be explicitly allowed. */
function compareCss(ca, cb, allow, acceptOrder = []) {
  const diffs = [], notes = [];
  if (!ca || !cb) return { diffs: ['css.json missing from one capture (taken with an older harness): capture again'], notes };
  if (ca.unreadable?.length || cb.unreadable?.length) diffs.push(`unreadable stylesheets: ${[...new Set([...(ca.unreadable || []), ...(cb.unreadable || [])])].join(', ')}`);
  const A = ca.rules, B = cb.rules;
  // 1. every baseline rule must exist in the candidate (multiset), otherwise it was removed or changed
  const have = new Map(); for (const r of B) have.set(r, (have.get(r) || 0) + 1);
  const missing = [];
  for (const r of A) { const n = have.get(r) || 0; if (n > 0) have.set(r, n - 1); else missing.push(r); }
  for (const r of missing.slice(0, 8)) diffs.push(`CSS rule removed or changed: ${r.slice(0, 140)}`);
  if (missing.length > 8) diffs.push(`... and ${missing.length - 8} more CSS rules removed or changed`);
  // 2. order. The cascade depends on it ONLY when two rules of equal specificity (and importance) can set the same property on the
  //    same element. A bundler may legitimately place whole stylesheets in another order, so a different order is judged, not
  //    rejected outright: every pair of rules whose relative order flipped is analysed (see flippedConflicts).
  const idx = new Map(); B.forEach((r, i) => { (idx.get(r) || idx.set(r, []).get(r)).push(i); });
  const used = new Map(), mapped = []; // mapped[i] = index in B of baseline rule i (or -1)
  A.forEach((r) => { const list = idx.get(r); if (!list) { mapped.push(-1); return; } const k = used.get(r) || 0; used.set(r, k + 1); mapped.push(list[Math.min(k, list.length - 1)]); });
  const present = mapped.map((b, i) => [i, b]).filter(([, b]) => b >= 0);
  let reordered = 0; { let last = -1; for (const [, b] of present) { if (b < last) reordered++; else last = b; } }
  if (reordered) {
    if (!ca.parts || !cb.parts) diffs.push(`CSS rule order changed for ${reordered}+ rules and the capture has no rule details to judge it: capture again`);
    else {
      const flips = flippedConflicts(ca.parts, cb.parts, A, B, present);
      // A waiver names BOTH sides ("a|b": a substring of one rule's selector and one of the other's) and must be backed by a stated reason
      // in docs/parity.md (for example: the two classes can never be on the same element). Nothing else is waived.
      const headOf = (r) => r.slice(0, r.indexOf('{') < 0 ? r.length : r.indexOf('{'));
      const waived = (c) => acceptOrder.some((w) => { const [x, y] = w.split('|'); const a = headOf(c.a), b = headOf(c.b); return (a.includes(x) && b.includes(y)) || (a.includes(y) && b.includes(x)); });
      const risks = flips.conflicts.filter((c) => !waived(c));
      notes.push(`CSS order: ${flips.pairs} rule pair(s) changed relative order; ${flips.conflicts.length} could change the cascade, ${flips.conflicts.length - risks.length} waived by --accept-order, ${risks.length} not waived`);
      for (const c of risks.slice(0, 8)) diffs.push(`CSS cascade risk (order flipped, equal specificity, shared property ${c.prop}): ${c.a.slice(0, 70)}  vs  ${c.b.slice(0, 70)}`);
      if (risks.length > 8) diffs.push(`... and ${risks.length - 8} more cascade risks`);
    }
  }
  // 3. additions: rules in the candidate that the baseline does not have
  const baseCount = new Map(); for (const r of A) baseCount.set(r, (baseCount.get(r) || 0) + 1);
  const added = [];
  for (const r of B) { const n = baseCount.get(r) || 0; if (n > 0) baseCount.set(r, n - 1); else added.push(r); }
  const head = (r) => r.slice(0, r.indexOf('{') < 0 ? r.length : r.indexOf('{'));
  const unexpected = added.filter((r) => !allow.some((a) => head(r).includes(a)));
  const expected = added.length - unexpected.length;
  if (expected) notes.push(`CSS rules added (allowed by --allow-css): ${expected}`);
  for (const r of unexpected.slice(0, 8)) diffs.push(`CSS rule added: ${r.slice(0, 140)}`);
  if (unexpected.length > 8) diffs.push(`... and ${unexpected.length - 8} more CSS rules added`);
  notes.push(`CSS rules: baseline ${A.length}, candidate ${B.length}, removed/changed ${missing.length}, reordered ${reordered}, added ${added.length}`);
  return { diffs, notes };
}

function compareDom(da, db, deviceWidth) {
  const diffs = [];
  for (const k of ['title', 'lang', 'elementCount', 'linkCount', 'buttonCount', 'canvasCount']) if (da[k] !== db[k]) diffs.push(`${k}: ${da[k]} -> ${db[k]}`);
  if (JSON.stringify(da.headings) !== JSON.stringify(db.headings)) diffs.push('headings differ');
  if (JSON.stringify(da.navLabels) !== JSON.stringify(db.navLabels)) diffs.push('nav labels differ');
  // Overflow is measured against the DEVICE width, not innerWidth: mobile emulation widens the layout viewport to swallow overflow.
  const overA = da.scrollWidth - deviceWidth, overB = db.scrollWidth - deviceWidth;
  if (overA !== overB) diffs.push(`horizontal overflow changed: ${Math.max(0, overA)} px -> ${Math.max(0, overB)} px at ${deviceWidth} px wide`);
  for (const sa of da.sections) {
    const sb = db.sections.find((s) => s.id === sa.id);
    if (!sb || sb.missing) { diffs.push(`section ${sa.id} missing`); continue; }
    if (sa.textHash !== sb.textHash) diffs.push(`section ${sa.id}: text changed`);
    if (sa.elementCount !== sb.elementCount) diffs.push(`section ${sa.id}: element count ${sa.elementCount} -> ${sb.elementCount}`);
    if (Math.abs(sa.top - sb.top) > 1 || Math.abs(sa.height - sb.height) > 1) diffs.push(`section ${sa.id}: layout ${sa.top}/${sa.height} -> ${sb.top}/${sb.height}`);
  }
  return diffs;
}

const metaA = read(join(A, 'meta.json'));
const metaB = read(join(B, 'meta.json'));
if (!!metaA.deterministic !== !!metaB.deterministic) { console.error('Refusing to compare a deterministic capture with a real-time one: their noise floors are not comparable.'); process.exit(2); }
if ((metaA.harnessVersion || 1) !== (metaB.harnessVersion || 1)) { console.error(`Refusing to compare captures made by different harness versions (${metaA.harnessVersion || 1} vs ${metaB.harnessVersion || 1}): the element count and CSS checks changed meaning. Capture both again.`); process.exit(2); }
const allowCss = String(args['allow-css'] || '').split(',').map((x) => x.trim()).filter(Boolean);
const acceptOrder = String(args['accept-order'] || '').split(',').map((x) => x.trim()).filter((x) => x.includes('|'));
const outNoise = { measuredAt: new Date().toISOString(), margin: MARGIN, block: BLOCK, blockThreshold: BLOCK_THRESHOLD, positions: {} };
let failures = 0, checked = 0;
const lines = [];
if (args['diff-out']) mkdirSync(resolve(args['diff-out']), { recursive: true });

for (const profile of Object.keys(metaA.profiles)) {
  if (!existsSync(join(B, profile))) { lines.push(`! profile ${profile}: missing in ${B}`); failures++; continue; }
  const domDiffs = compareDom(read(join(A, profile, 'dom.json')), read(join(B, profile, 'dom.json')), metaA.profiles[profile].viewport.width);
  const cssA = existsSync(join(A, profile, 'css.json')) ? read(join(A, profile, 'css.json')) : null, cssB = existsSync(join(B, profile, 'css.json')) ? read(join(B, profile, 'css.json')) : null;
  const css = compareCss(cssA, cssB, allowCss, acceptOrder);
  lines.push(`\n[${profile}] DOM: ${domDiffs.length ? 'DIFFERENT' : 'identical'}   CSS: ${css.diffs.length ? 'DIFFERENT' : 'identical (rules and order)'}`);
  for (const d of [...domDiffs, ...css.diffs]) lines.push('   - ' + d);
  for (const n of css.notes) lines.push('   . ' + n);
  if (domDiffs.length || css.diffs.length) failures++;
  lines.push('  position                 fine mean  fine blocks   smooth mean  smooth blocks   smooth limit      result');
  for (const shot of metaA.profiles[profile].shots) {
    const pb = join(B, profile, shot.file);
    if (!existsSync(pb)) { lines.push(`  ${shot.key.padEnd(22)} missing in B`); failures++; continue; }
    const r = diffImages(join(A, profile, shot.file), pb);
    checked++;
    const id = `${profile}/${shot.key}`;
    if (r.sizeMismatch) { lines.push(`  ${shot.key.padEnd(22)} SIZE MISMATCH ${r.sizeMismatch}`); failures++; continue; }
    outNoise.positions[id] = { meanAbs: +r.meanAbs.toFixed(3), changedPct: +r.changedPct.toFixed(2), smoothMean: +r.smoothMean.toFixed(3), smoothChangedPct: +r.smoothChangedPct.toFixed(2) };
    let verdict = 'measured';
    let lim = '';
    if (noise) {
      const n = noise.positions[id] || { meanAbs: 0, changedPct: 0, smoothMean: 0, smoothChangedPct: 0 };
      const mg = noise.margin ?? MARGIN;
      const limMean = Math.max(n.meanAbs * mg, MIN_MEAN), limBlocks = Math.max(n.changedPct * mg, MIN_CHANGED);
      const limSMean = Math.max(n.smoothMean * mg, MIN_SMOOTH_MEAN), limSBlocks = Math.max(n.smoothChangedPct * mg, MIN_SMOOTH_CHANGED);
      const okFine = r.meanAbs <= limMean && r.changedPct <= limBlocks, okSmooth = r.smoothMean <= limSMean && r.smoothChangedPct <= limSBlocks;
      const ok = okFine && okSmooth;
      verdict = ok ? 'ok' : `DIFFERENT (${[okFine ? '' : 'fine detail', okSmooth ? '' : 'layout/colour'].filter(Boolean).join(' + ')})`;
      lim = `${limSMean.toFixed(2)} / ${limSBlocks.toFixed(1)}%`;
      if (!ok) { failures++; if (args['diff-out']) writeFileSync(join(resolve(args['diff-out']), `${profile}-${shot.key}.png`), encodePng(r.heat)); }
    }
    lines.push(`  ${shot.key.padEnd(22)} ${r.meanAbs.toFixed(3).padStart(8)}  ${(r.changedPct.toFixed(1) + '%').padStart(10)}   ${r.smoothMean.toFixed(3).padStart(10)}  ${(r.smoothChangedPct.toFixed(1) + '%').padStart(12)}   ${lim.padEnd(16)}  ${verdict}`);
  }
}
console.log(lines.join('\n'));
if (args['write-noise']) { writeFileSync(resolve(args['write-noise']), JSON.stringify(outNoise, null, 2)); console.log(`\nnoise floor written to ${args['write-noise']} (${checked} positions)`); process.exit(0); }
if (!failures && !noise) console.log(`\nDOM and layout match for ${checked} screenshots. Pixels were NOT judged: pass --noise <floor.json> to judge them.`);
else console.log(`\n${failures ? `PARITY BROKEN: ${failures} difference(s)` : `PARITY OK (${checked} screenshots, pixels judged against the noise floor)`}`);
process.exit(failures ? 1 : 0);
