#!/usr/bin/env node
/**
 * Tiny dev server for the Phase 0 GPU bake benchmark. Dependency-free (uses the repo's own `typescript` to strip types on
 * the fly). It is NOT part of the website and is never deployed.
 *
 *   node tools/gpu-bench/serve.mjs --out <folder for results> [--port 8787] [--host 127.0.0.1]
 *
 * Reach it from a phone either over USB (Android: `adb reverse tcp:8787 tcp:8787`, then open http://localhost:8787/) or over
 * Wi-Fi with `--host 0.0.0.0` (then it is visible to everyone on that network until you stop it).
 * It only serves: the bench page, `app/lib/universe/**`, `tools/gpu-bench/**` and three's build file. POST /report saves a
 * result file (size-capped, sanitised file name) into --out.
 */
import { createServer, request as httpRequest } from 'node:http';
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']] : a), []));
const port = Number(args.port || 8787);
const host = args.host || '127.0.0.1';
const outDir = resolve(args.out || join(root, 'tools', 'gpu-bench', 'results'));
mkdirSync(outDir, { recursive: true });

const ALLOWED = [join(root, 'app', 'lib', 'universe'), join(root, 'tools', 'gpu-bench'), join(root, 'tools', 'fidelity'), join(root, 'node_modules', 'three', 'build')];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json' };
const cache = new Map(); // file path -> { mtime, code }

function resolveFile(urlPath) {
  let rel;
  if (urlPath === '/' || urlPath === '/index.html') return join(root, 'tools', 'gpu-bench', 'index.html');
  if (urlPath === '/lab') return join(root, 'tools', 'fidelity', 'index.html'); // procedural-fidelity prototype
  if (urlPath === '/tiles') return join(root, 'tools', 'fidelity', 'tiles.html'); // tiled surface spike
  if (urlPath === '/surface') return join(root, 'tools', 'fidelity', 'surface.html'); // surface engine v1
  if (urlPath === '/giants') return join(root, 'tools', 'fidelity', 'giants.html'); // gas giants (stage 2.2)
  if (urlPath === '/feas') return join(root, 'tools', 'fidelity', 'feas.html'); // feasibility benches
  if (urlPath === '/f4') return join(root, 'tools', 'fidelity', 'f4.html'); // relief experiment (F4)
  if (urlPath.startsWith('/vendor/three/build/')) rel = join('node_modules', 'three', 'build', urlPath.slice('/vendor/three/build/'.length));
  else if (urlPath.startsWith('/repo/')) rel = urlPath.slice('/repo/'.length);
  else return null;
  const abs = normalize(join(root, rel));
  if (!ALLOWED.some((a) => abs === a || abs.startsWith(a + sep))) return null;
  for (const cand of [abs, abs + '.ts', join(abs, 'index.ts')]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

function transpile(file) {
  const mtime = statSync(file).mtimeMs;
  const hit = cache.get(file);
  if (hit && hit.mtime === mtime) return hit.code;
  const out = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, isolatedModules: true, sourceMap: false }, fileName: file });
  // Browsers resolve './x' against the URL as if it were a file, so a folder import ('../glsl') must name its index explicitly.
  const code = out.outputText.replace(/(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"]*)\2/g, (m, pre, q, spec) => {
    const target = resolve(dirname(file), spec);
    return existsSync(target) && statSync(target).isDirectory() ? `${pre}${q}${spec.replace(/\/$/, '')}/index${q}` : m;
  });
  cache.set(file, { mtime, code });
  return code;
}

const journeyOrigin = args.journey && args.journey !== 'true' ? new URL(args.journey) : null;
const INJECT = `<script type="importmap">{ "imports": { "three": "/vendor/three/build/three.module.js" } }</script>`;
function proxyJourney(req, res, url) {
  const up = httpRequest({ host: journeyOrigin.hostname, port: journeyOrigin.port, path: url.pathname + url.search, method: 'GET', headers: { ...req.headers, host: journeyOrigin.host, 'accept-encoding': 'identity' } }, (r) => {
    const type = String(r.headers['content-type'] || '');
    if (!type.includes('text/html')) { res.writeHead(r.statusCode || 502, { ...r.headers, 'cache-control': 'no-store' }); r.pipe(res); return; }
    const chunks = []; r.on('data', (c) => chunks.push(c));
    r.on('end', () => {
      let html = Buffer.concat(chunks).toString('utf8');
      const script = `<script type="module" src="/repo/tools/fidelity/beside-journey.ts"></script>`;
      html = html.replace(/<head[^>]*>/i, (m) => m + INJECT).replace(/<\/body>/i, script + '</body>');
      const headers = { ...r.headers, 'cache-control': 'no-store', 'content-length': Buffer.byteLength(html) }; delete headers['content-encoding'];
      res.writeHead(r.statusCode || 200, headers); res.end(html);
    });
  });
  up.on('error', (e) => send(res, 502, 'journey upstream not reachable: ' + e.message));
  up.end();
}
const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/report') {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 30_000_000) { req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const label = String(url.searchParams.get('label') || 'unlabelled').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').slice(0, 40) || 'unlabelled';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const base = join(outDir, `${stamp}-${label}`);
        const thumbs = data.thumbnails || {};
        delete data.thumbnails;
        writeFileSync(base + '.json', JSON.stringify(data, null, 2));
        for (const [k, v] of Object.entries(thumbs)) {
          const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(String(v));
          if (m) writeFileSync(`${base}-${String(k).replace(/[^a-z0-9+]+/gi, '-')}.${m[1] === 'jpeg' ? 'jpg' : 'png'}`, Buffer.from(m[2], 'base64'));
        }
        console.log(`[report] saved ${base}.json (${label})`);
        send(res, 200, 'saved');
      } catch (e) { send(res, 400, 'bad report'); }
    });
    return;
  }
  if (req.method !== 'GET') return send(res, 405, 'method not allowed');
  if (url.pathname === '/ping') return send(res, 200, 'pong');
  // --journey <origin>: serve the real site (a local production server) through this server so a test module can be injected into
  // the page, i.e. run next to the live Journey renderer in the SAME page. Only the bench routes below are answered here.
  if (journeyOrigin && !/^\/(repo|vendor|lab|feas|f4|tiles|surface)(\/|$)/.test(url.pathname)) return proxyJourney(req, res, url);
  const file = resolveFile(decodeURIComponent(url.pathname));
  if (!file) return send(res, 404, 'not found');
  try {
    if (file.endsWith('.ts')) return send(res, 200, transpile(file), MIME['.js']);
    send(res, 200, readFileSync(file), MIME[extname(file)] || 'application/octet-stream');
  } catch (e) { send(res, 500, String(e)); }
});

server.listen(port, host, () => {
  console.log(`GPU bench on http://${host}:${port}/  (results -> ${outDir})`);
  if (host !== '127.0.0.1' && host !== 'localhost') {
    console.log('WARNING: listening on the network. Stop it (Ctrl+C) when the tests are done.');
    if (host === '0.0.0.0') {
      // Print the address a phone on the same Wi-Fi should open (the interface list is read locally, nothing is sent anywhere).
      for (const list of Object.values(networkInterfaces())) {
        for (const i of list ?? []) {
          if (i.family === 'IPv4' && !i.internal) console.log(`Open on the phone:  http://${i.address}:${port}/?auto=1&cold=1&label=<device>-run1`);
        }
      }
    }
  }
});
