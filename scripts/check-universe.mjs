#!/usr/bin/env node
/**
 * Sanity checks for the universe data (app/lib/universe/catalog.ts and exo-real.ts). Not run by the build; run it after
 * editing the data:  npm run check:universe
 *
 * The numbers are hand-entered from NASA/JPL sources, so the check cross-validates them with physics: Kepler's third law
 * must hold between each body's semi-major axis, period and its parent's mass. A typo in either number shows up here.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uni = join(root, 'app', 'lib', 'universe');

async function load(file) {
  const out = ts.transpileModule(readFileSync(join(uni, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(out).toString('base64'));
}
const cat = await load('catalog.ts');
const exo = await load('exo-real.ts');
const { BODIES, COMETS, GM_KM3_S2, KM_PER_AU } = cat;

let failed = 0, passed = 0;
const fail = (msg) => { failed++; console.error('  FAIL ' + msg); };
const ok = () => { passed++; };
const check = (cond, msg) => (cond ? ok() : fail(msg));
const near = (actual, expected, tol) => Math.abs(actual - expected) <= Math.abs(expected) * tol;

const DAY = 86400, YEAR_DAYS = 365.25636, GM_SUN = GM_KM3_S2.sun;
const byId = new Map(BODIES.map((b) => [b.id, b]));

console.log('structure');
check(new Set(BODIES.map((b) => b.id)).size === BODIES.length, 'body ids are not unique');
check(BODIES.filter((b) => b.parent === null).map((b) => b.id).join() === 'sun', 'only the Sun may have no parent');
for (const b of BODIES) {
  if (b.parent !== null) check(byId.has(b.parent), `${b.id}: parent "${b.parent}" does not exist`);
  check(b.radiusKm > 0 && b.rotationHours > 0 && b.signature.length > 10, `${b.id}: missing radius, rotation or signature`);
  if (b.kind === 'planet' || b.kind === 'dwarf') check(b.parent === 'sun', `${b.id}: planets and dwarf planets orbit the Sun`);
  if (b.kind === 'moon') check(['planet', 'dwarf'].includes(byId.get(b.parent)?.kind), `${b.id}: a moon must orbit a planet or dwarf planet`);
  if (b.kind === 'moon' && byId.get(b.parent)) check(b.radiusKm < byId.get(b.parent).radiusKm, `${b.id}: moon larger than its parent`);
  if (b.orbit) check(b.orbit.e >= 0 && b.orbit.e < 1 && b.orbit.a > 0 && b.orbit.periodDays > 0 && b.orbit.inclinationDeg >= 0 && b.orbit.inclinationDeg <= 180, `${b.id}: orbit out of range`);
}
check(BODIES.filter((b) => b.kind === 'planet').length === 8, 'expected 8 planets');
check(BODIES.filter((b) => b.kind === 'dwarf').length === 5, 'expected 5 dwarf planets');
for (const id of ['moon', 'io', 'europa', 'ganymede', 'callisto', 'titan', 'enceladus', 'triton']) check(byId.get(id)?.tier === 'core', `${id} should be a core moon`);
const haumea = byId.get('haumea');
check(haumea?.semiAxesKm && haumea.semiAxesKm[0] >= haumea.semiAxesKm[1] && haumea.semiAxesKm[1] >= haumea.semiAxesKm[2] && haumea.radiusKm <= haumea.semiAxesKm[0] && haumea.radiusKm >= haumea.semiAxesKm[2], 'haumea: semi-axes must be longest first and bracket the mean radius');

console.log("Kepler's third law (period from semi-major axis and the parent's GM)");
const order = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
check(order.every((id, i) => i === 0 || byId.get(id).orbit.a > byId.get(order[i - 1]).orbit.a), 'planets are not in order of distance');
for (const b of BODIES) {
  if (!b.orbit) continue;
  const o = b.orbit;
  const aKm = o.unit === 'AU' ? o.a * KM_PER_AU : o.a;
  const gm = o.unit === 'AU' ? GM_SUN : GM_KM3_S2[b.parent];
  if (!gm) { fail(`${b.id}: no GM for parent "${b.parent}"`); continue; }
  const periodDays = (2 * Math.PI * Math.sqrt(aKm ** 3 / gm)) / DAY;
  const tol = o.unit === 'AU' ? 0.015 : 0.03; // osculating elements and J2 make exact agreement impossible
  const good = near(o.periodDays, periodDays, tol);
  check(good, `${b.id}: stated period ${o.periodDays} d but Kepler gives ${periodDays.toFixed(2)} d (${(((o.periodDays - periodDays) / periodDays) * 100).toFixed(2)}%)`);
}
for (const c of COMETS) {
  const periodDays = (2 * Math.PI * Math.sqrt((c.orbit.a * KM_PER_AU) ** 3 / GM_SUN)) / DAY;
  check(near(c.orbit.periodDays, periodDays, 0.015), `${c.id}: stated period ${c.orbit.periodDays} d but Kepler gives ${periodDays.toFixed(0)} d`);
  check(c.orbit.e > 0 && c.orbit.e < 1 && c.orbit.a * (1 - c.orbit.e) > 0.1, `${c.id}: orbit out of range`);
}

console.log('known relationships');
const r = (id) => byId.get(id).radiusKm;
check(r('ganymede') > r('mercury') && r('titan') > r('mercury'), 'Ganymede and Titan are larger than Mercury');
check(r('jupiter') > r('saturn') && r('saturn') > r('uranus') && r('uranus') > r('neptune') && r('neptune') > r('earth'), 'giant-planet size order');
check(near(r('earth'), 6371, 0.01) && near(r('moon'), 1737.4, 0.01) && near(r('sun'), 695700, 0.001), 'Earth, Moon or Sun radius is off');
check(byId.get('venus').obliquityDeg > 90 && byId.get('uranus').obliquityDeg > 90 && byId.get('earth').obliquityDeg < 90, 'axial tilt: Venus and Uranus spin backwards, Earth does not');
check(cat.isRetrograde(byId.get('triton')) && !cat.isRetrograde(byId.get('titan')), 'Triton orbits retrograde, Titan does not');
check(byId.get('moon').locked && byId.get('io').locked && !byId.get('earth').locked, 'tidal locking flags');
check(near(cat.AU_IN_EARTH_RADII, 149597870.7 / 6371, 1e-6), 'AU in Earth radii constant');

console.log('real exoplanets (NASA Exoplanet Archive values)');
const { REAL_EXOPLANETS, DISTANCE_LY } = exo;
const wantIds = ['trappist-1', 'proxima-cen', '51-peg', 'hd-189733', '55-cnc', 'kepler-16', 'wasp-12', 'kepler-452'];
check(REAL_EXOPLANETS.length === 8, `expected 8 real systems, found ${REAL_EXOPLANETS.length}`);
for (const id of wantIds) check(REAL_EXOPLANETS.some((s) => s.id === id), `missing real system ${id}`);
check(REAL_EXOPLANETS.find((s) => s.id === 'trappist-1')?.planets.length === 7, 'TRAPPIST-1 should list seven planets');
for (const s of REAL_EXOPLANETS) {
  check(DISTANCE_LY[s.id] > 0 && DISTANCE_LY[s.id] < 2500, `${s.id}: missing or implausible distance in DISTANCE_LY`);
  const mass = s.star.massSun + (s.companionStars ?? []).reduce((m, c) => m + c.massSun, 0);
  check(s.star.teffK > 2000 && s.star.teffK < 8000 && s.star.radiusSun > 0.05 && s.star.radiusSun < 5 && s.star.massSun > 0.05, `${s.id}: star values out of range`);
  check(s.why.length > 10 && s.imagined.notes.length > 10, `${s.id}: missing why / imagined notes`);
  for (const p of s.planets) {
    check(p.radiusEarth > 0.3 && p.radiusEarth < 25 && p.massEarth > 0.1 && p.eccentricity >= 0 && p.eccentricity < 1, `${s.id} ${p.name}: planet values out of range`);
    const periodDays = Math.sqrt(p.semiMajorAxisAU ** 3 / mass) * YEAR_DAYS;
    check(near(p.periodDays, periodDays, 0.06), `${s.id} ${p.name}: stated period ${p.periodDays} d but Kepler (a=${p.semiMajorAxisAU} AU, host mass ${mass} Msun) gives ${periodDays.toFixed(2)} d`);
  }
}

console.log('rules');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk(uni).filter((p) => /\.(ts|tsx)$/.test(p))) {
  const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n'); // code only, comments may mention it
  check(!/Math\.random\s*\(/.test(src), `${f.slice(root.length + 1)}: Math.random is not allowed in universe code (use prng.ts so results are reproducible)`);
}

console.log(`\n${failed ? 'FAILED' : 'ok'}: ${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
