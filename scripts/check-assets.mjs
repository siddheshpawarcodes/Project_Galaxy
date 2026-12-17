#!/usr/bin/env node
/**
 * Asset-policy guard (AGENTS.md rule 11). Everything you see in the site is generated in code, so:
 *   1. no raster / video / texture / model files under public/ or app/ (SVG is allowed: UI art and the favicon);
 *   2. no image-loading APIs and no external URLs in the 3D code (app/lib/scene, app/lib/universe).
 *
 * Dependency-free and fast. Runs before every `npm run build` (via "prebuild") so it protects the Pages deploy without
 * touching the workflow file. Exit code 1 on any violation.
 *
 * TEMPORARY ALLOW-LIST (expires when Phase 2a replaces the Mars photograph with a generated surface; delete the entries
 * below in the same change):
 *   - public/textures/mars-color.jpg
 *   - the single `TextureLoader` use in app/lib/scene/mars.ts
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.tif', '.tiff', '.ico', '.heic',
  '.mp4', '.webm', '.mov', '.m4v', '.ogv', '.hdr', '.exr', '.dds', '.ktx', '.ktx2', '.basis', '.glb', '.gltf', '.obj', '.fbx', '.usdz']);
const FILE_SCAN_DIRS = ['public', 'app'];
const CODE_SCAN_DIRS = ['app/lib/scene', 'app/lib/universe'];
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.glsl', '.css']);

/** [relative path with forward slashes, reason] */
const FILE_ALLOW = new Map([['public/textures/mars-color.jpg', 'Phase 0 allow-list: NASA/JPL/USGS Mars mosaic, replaced in Phase 2a']]);
/** [relative path, regex source, how many lines may match]: a NEW use in the same file is still a violation. */
const LINE_ALLOW = [['app/lib/scene/mars.ts', 'TextureLoader', 1]];
const lineAllowUsed = new Map();

const CODE_RULES = [
  [/\bTextureLoader\b/, 'TextureLoader (loads an image file)'],
  [/\bImageLoader\b/, 'ImageLoader'],
  [/\bImageBitmapLoader\b/, 'ImageBitmapLoader'],
  [/\bCubeTextureLoader\b/, 'CubeTextureLoader'],
  [/\b(?:RGBE|EXR|KTX2?|DDS|TGA)Loader\b/, 'texture file loader'],
  [/\b(?:GLTF|OBJ|FBX|Collada)Loader\b/, '3D model loader'],
  [/new\s+Image\s*\(/, 'new Image()'],
  [/\bfetch\s*\(\s*['"`]https?:/, 'fetch of an external URL'],
  [/['"`]https?:\/\/(?!www\.w3\.org\/|github\.com\/|siddheshpawarcodes\.github\.io\/)[^'"`\s]+/, 'external URL in 3D code'],
];

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else yield p;
  }
}
const rel = (p) => relative(root, p).split(sep).join('/');
const ext = (p) => { const i = p.lastIndexOf('.'); return i < 0 ? '' : p.slice(i).toLowerCase(); };

const problems = [];
const allowedUsed = [];

for (const d of FILE_SCAN_DIRS) {
  for (const p of walk(join(root, d))) {
    if (!FORBIDDEN_EXT.has(ext(p))) continue;
    const r = rel(p);
    if (FILE_ALLOW.has(r)) { allowedUsed.push(`${r}  (${FILE_ALLOW.get(r)})`); continue; }
    problems.push(`${r}: image/video/texture/model file. Everything must be generated in code (AGENTS.md rule 11). SVG is the only allowed image format.`);
  }
}

for (const d of CODE_SCAN_DIRS) {
  for (const p of walk(join(root, d))) {
    if (!CODE_EXT.has(ext(p))) continue;
    const r = rel(p);
    const lines = readFileSync(p, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/(?<!:)\/\/.*$/, '').replace(/\/\*.*?\*\//g, ''); // ignore comments on the same line (but not the // in https://)
      if (!code.trim()) return;
      for (const [re, what] of CODE_RULES) {
        if (!re.test(code)) continue;
        const allow = LINE_ALLOW.find(([f, rx, max]) => f === r && new RegExp(rx).test(code) && (lineAllowUsed.get(f + rx) ?? 0) < max);
        if (allow) { lineAllowUsed.set(allow[0] + allow[1], (lineAllowUsed.get(allow[0] + allow[1]) ?? 0) + 1); allowedUsed.push(`${r}:${i + 1}  (Phase 0 allow-list: ${allow[1]})`); continue; }
        problems.push(`${r}:${i + 1}: ${what}: ${line.trim().slice(0, 120)}`);
      }
    });
  }
}

if (problems.length) {
  console.error('\nAsset policy check FAILED (AGENTS.md rule 11):\n');
  for (const x of problems) console.error('  - ' + x);
  console.error('\nPlanets, stars, rings and skies are generated in code. Do not add image files or image loaders to the 3D code.\n');
  process.exit(1);
}
console.log(`asset policy ok${allowedUsed.length ? ` (${allowedUsed.length} temporary allow-list hit${allowedUsed.length > 1 ? 's' : ''}: ${allowedUsed.join('; ')})` : ''}`);
