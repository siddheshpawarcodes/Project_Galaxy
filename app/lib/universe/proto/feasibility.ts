/**
 * Feasibility benches for the photographic-realism assessment (dev only, not wired into the site). Three questions, each measured:
 *  T  tiles:   what does it cost to generate one terrain tile (height + gradient) at 8/12/16 octaves, 128 and 256 px?
 *  C  clouds:  what does a ray-marched volumetric cloud shell cost per frame at 1/2 resolution with 16/32/64 steps?
 *  F  fluid:   what does one step of a GPU stable-fluids solver cost at 1024x512, and does it produce Jovian-looking turbulence?
 * Timings end with a one-pixel read-back so they include the GPU work without waiting for vsync.
 */
import * as THREE from 'three';
import { CUBE_GLSL, NOISE_GLSL } from '../glsl';
import { FULLSCREEN_VERT } from './shaders';

const stat = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const p = (f: number) => +s[Math.min(s.length - 1, Math.floor(f*s.length))].toFixed(2); return { n: s.length, p50: p(.5), p95: p(.95), max: p(1) }; };

class Quad {
  scene = new THREE.Scene(); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); mesh: THREE.Mesh;
  constructor(public mat: THREE.ShaderMaterial) { this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); this.mesh.frustumCulled = false; this.scene.add(this.mesh); }
  draw(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { r.setRenderTarget(to); r.render(this.scene, this.cam); }
}
const sync = (r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget) => { const half = rt.texture.type === THREE.HalfFloatType; r.readRenderTargetPixels(rt, 0, 0, 1, 1, half ? new Uint16Array(4) : new Uint8Array(4)); };

/* ------------------------------------------------------------------------------------------------ T: tiles */
const TILE_FRAG = /* glsl */ `precision highp float; varying vec2 vUv; uniform float uFace; uniform vec3 uRect; uniform float uOct;
${NOISE_GLSL}
${CUBE_GLSL}
float terrain(vec3 p){
  vec3 q = warp(p*1.6, .5, 3.);
  float base = fbm(q, 5.)*.6;
  float mount = ridged(p*5. + q, uOct)*smoothstep(.45, .7, fbm(p*1.3 + 7., 3.));
  return base + mount*.45;
}
void main(){
  vec2 uv = uRect.xy + vUv*uRect.z;
  vec3 p = cubeDir(uFace, uv);
  float e = uRect.z/256.*.5;
  vec3 px = cubeDir(uFace, uv + vec2(e, 0.)), py = cubeDir(uFace, uv + vec2(0., e));
  float h = terrain(p), hx = terrain(px), hy = terrain(py);
  gl_FragColor = vec4(clamp(vec2(hx - h, hy - h)/e*.002 + .5, 0., 1.), clamp(h, 0., 1.), 1.);
}`;

export function benchTiles(r: THREE.WebGLRenderer) {
  const rows: Record<string, unknown>[] = [];
  const mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: TILE_FRAG, uniforms: { uFace: { value: 0 }, uRect: { value: new THREE.Vector3() }, uOct: { value: 8 } }, depthTest: false });
  const quad = new Quad(mat);
  for (const size of [128, 256]) {
    const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, depthBuffer: false });
    for (const oct of [8, 12, 16]) {
      mat.uniforms.uOct.value = oct;
      quad.draw(r, rt); sync(r, rt); // compile and warm up
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        mat.uniforms.uFace.value = i % 6; mat.uniforms.uRect.value.set((i*0.0137) % 0.8, (i*0.0291) % 0.8, 0.05 + (i % 5)*0.01);
        const t0 = performance.now(); quad.draw(r, rt); sync(r, rt); times.push(performance.now() - t0);
      }
      const s = stat(times);
      rows.push({ tilePx: size, octaves: oct, msPerTile: s, tilesPerSecondAt30PctGpu: Math.round(300/Math.max(s.p50, 0.01)) });
    }
    rt.dispose();
  }
  r.setRenderTarget(null);
  return rows;
}

/* ---------------------------------------------------------------------------------------------- C: clouds */
const CLOUD_FRAG = /* glsl */ `precision highp float; varying vec2 vUv; uniform float uAspect; uniform float uTime;
${NOISE_GLSL}
float dens(vec3 p){
  float h = (length(p) - 1.)/.035;
  if (h < 0. || h > 1.) return 0.;
  float prof = smoothstep(0., .15, h)*smoothstep(1., .5, h);
  float d = fbm(p*26., 3.)*.75 + fbm(p*90., 2.)*.25 - .52;
  return max(d, 0.)*prof*9.;
}
void main(){
  vec2 ndc = vUv*2. - 1.; ndc.x *= uAspect;
  vec3 ro = vec3(0., 0., 3.2), rd = normalize(vec3(ndc*tan(.26), -1.));
  vec3 L = normalize(vec3(-.6, .35, .7));
  float b = dot(ro, rd); float c0 = dot(ro, ro);
  float tOut = -b - sqrt(max(b*b - (c0 - 1.035*1.035), 0.)), tOutF = -b + sqrt(max(b*b - (c0 - 1.035*1.035), 0.));
  float disc = b*b - (c0 - 1.035*1.035);
  vec3 col = vec3(0.);
  if (disc > 0.){
    float tp = -b - sqrt(max(b*b - (c0 - 1.), 0.)); bool hitP = b*b - (c0 - 1.) > 0.;
    float t0 = max(tOut, 0.), t1 = hitP ? tp : tOutF;
    float dt = (t1 - t0)/float(STEPS);
    float T = 1.; vec3 acc = vec3(0.);
    for (int i = 0; i < STEPS; i++){
      vec3 p = ro + rd*(t0 + (float(i) + .5)*dt);
      float d = dens(p);
      if (d > .001){
        float sh = dens(p + L*.012);
        vec3 lit = vec3(1., .97, .92)*exp(-sh*1.6)*1.6 + vec3(.25, .35, .6)*.35;
        float a = 1. - exp(-d*dt*60.);
        acc += T*a*lit; T *= 1. - a;
        if (T < .02) break;
      }
    }
    col = acc + vec3(.02, .05, .12)*T*(hitP ? 1. : 0.);
  }
  gl_FragColor = vec4(col, 1.);
}`;

export function benchClouds(r: THREE.WebGLRenderer, w: number, h: number) {
  const rows: Record<string, unknown>[] = [];
  for (const steps of [16, 32, 64]) {
    for (const scale of [0.5, 1]) {
      const W = Math.round(w*scale), Hh = Math.round(h*scale);
      const mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: CLOUD_FRAG, defines: { STEPS: steps }, uniforms: { uAspect: { value: w/h }, uTime: { value: 0 } }, depthTest: false });
      const quad = new Quad(mat); const rt = new THREE.WebGLRenderTarget(W, Hh, { depthBuffer: false });
      quad.draw(r, rt); sync(r, rt);
      const times: number[] = [];
      for (let i = 0; i < 12; i++) { const t0 = performance.now(); quad.draw(r, rt); sync(r, rt); times.push(performance.now() - t0); }
      rows.push({ steps, resolutionScale: scale, pixels: [W, Hh], ms: stat(times) });
      rt.dispose(); mat.dispose();
    }
  }
  r.setRenderTarget(null);
  return rows;
}

/* ----------------------------------------------------------------------------------------------- F: fluid */
const FL_COMMON = /* glsl */ `precision highp float; varying vec2 vUv; uniform vec2 uTx;`;
const FL_INIT = `${FL_COMMON}
${NOISE_GLSL}
float psi(vec2 g){ // stream function: random eddies plus one large anticyclone ("red spot")
  vec3 p = vec3(g.x*6.2831853, g.y*3., 1.7);
  float s = (fbm(vec3(cos(g.x*6.2831853)*1.7, sin(g.x*6.2831853)*1.7, g.y*5.), 4.) - .5)*.9;
  vec2 d = vec2((g.x - .62)*2., (g.y - .30)*1.0); s += .9*exp(-dot(d, d)*90.);
  return s*.05;
}
float zonal(float y){ float lat = (y - .5)*3.1415; return 1.7*sin(lat*9.)*cos(lat*.9); }
void main(){
  float e = uTx.y;
  float vx = (psi(vUv + vec2(0., e)) - psi(vUv - vec2(0., e)))/(2.*e)*uTx.x*1600.;
  float vy = -(psi(vUv + vec2(e*uTx.y/uTx.x, 0.)) - psi(vUv - vec2(e*uTx.y/uTx.x, 0.)))/(2.*e*uTx.y/uTx.x)*uTx.x*1600.;
  gl_FragColor = vec4(zonal(vUv.y) + vx, vy, 0., 1.);
}`;
const FL_DYE_INIT = `${FL_COMMON}
void main(){ float lat = (vUv.y - .5)*3.1415; float b = .5 + .5*sin(lat*9. + .6); gl_FragColor = vec4(smoothstep(.35, .65, b), 0., 0., 1.); }`;
const FL_ADVECT = `${FL_COMMON} uniform sampler2D tVel; uniform sampler2D tSrc; uniform float uDt; uniform float uForce;
float zonal(float y){ float lat = (y - .5)*3.1415; return 1.7*sin(lat*9.)*cos(lat*.9); }
void main(){
  vec2 v = texture2D(tVel, vUv).xy;
  vec4 r = texture2D(tSrc, vUv - uDt*v*uTx);
  #ifdef IS_VEL
    r.x += uForce*(zonal(vUv.y) - r.x); // relax the mean flow towards the jet profile (the "forcing" of the banded atmosphere)
  #endif
  gl_FragColor = r;
}`;
const FL_DIV = `${FL_COMMON} uniform sampler2D tVel;
void main(){ float l = texture2D(tVel, vUv - vec2(uTx.x, 0.)).x, r = texture2D(tVel, vUv + vec2(uTx.x, 0.)).x, b = texture2D(tVel, vUv - vec2(0., uTx.y)).y, t = texture2D(tVel, vUv + vec2(0., uTx.y)).y; gl_FragColor = vec4(.5*(r - l + t - b), 0., 0., 1.); }`;
const FL_JAC = `${FL_COMMON} uniform sampler2D tP; uniform sampler2D tDiv;
void main(){ float l = texture2D(tP, vUv - vec2(uTx.x, 0.)).x, r = texture2D(tP, vUv + vec2(uTx.x, 0.)).x, b = texture2D(tP, vUv - vec2(0., uTx.y)).x, t = texture2D(tP, vUv + vec2(0., uTx.y)).x; gl_FragColor = vec4((l + r + b + t - texture2D(tDiv, vUv).x)*.25, 0., 0., 1.); }`;
const FL_GRAD = `${FL_COMMON} uniform sampler2D tVel; uniform sampler2D tP;
void main(){ float l = texture2D(tP, vUv - vec2(uTx.x, 0.)).x, r = texture2D(tP, vUv + vec2(uTx.x, 0.)).x, b = texture2D(tP, vUv - vec2(0., uTx.y)).x, t = texture2D(tP, vUv + vec2(0., uTx.y)).x; gl_FragColor = vec4(texture2D(tVel, vUv).xy - .5*vec2(r - l, t - b), 0., 1.); }`;
const FL_SHOW = `${FL_COMMON} uniform sampler2D tDye;
void main(){ float d = texture2D(tDye, vUv).x; vec3 belt = vec3(.42, .22, .12), zone = vec3(.92, .84, .70); gl_FragColor = vec4(pow(mix(belt, zone, smoothstep(.05, .95, d)), vec3(1.))*(.85 + .3*sin(vUv.y*40.)*0.), 1.); }`;

export function benchFluid(r: THREE.WebGLRenderer, steps: number, W = 1024, H = 512) {
  const opt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false };
  const mk = () => new THREE.WebGLRenderTarget(W, H, opt);
  let vel = mk(), vel2 = mk(), dye = mk(), dye2 = mk(), p = mk(), p2 = mk(), div = mk();
  const tx = { value: new THREE.Vector2(1/W, 1/H) };
  const m = (frag: string, uniforms: Record<string, { value: unknown }>, defines: Record<string, number> = {}) => new Quad(new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, defines, uniforms: { uTx: tx, ...uniforms }, depthTest: false }));
  const init = m(FL_INIT, {}), dyeInit = m(FL_DYE_INIT, {});
  const advV = m(FL_ADVECT, { tVel: { value: null }, tSrc: { value: null }, uDt: { value: 1 }, uForce: { value: 0.004 } }, { IS_VEL: 1 });
  const advD = m(FL_ADVECT, { tVel: { value: null }, tSrc: { value: null }, uDt: { value: 1 }, uForce: { value: 0 } });
  const dv = m(FL_DIV, { tVel: { value: null } }), jac = m(FL_JAC, { tP: { value: null }, tDiv: { value: null } }), grad = m(FL_GRAD, { tVel: { value: null }, tP: { value: null } });
  const show = m(FL_SHOW, { tDye: { value: null } });
  init.draw(r, vel); dyeInit.draw(r, dye);
  const times: number[] = [];
  const JAC = 20;
  for (let s = 0; s < steps; s++) {
    const t0 = performance.now();
    advV.mat.uniforms.tVel.value = vel.texture; advV.mat.uniforms.tSrc.value = vel.texture; advV.draw(r, vel2);
    advD.mat.uniforms.tVel.value = vel.texture; advD.mat.uniforms.tSrc.value = dye.texture; advD.draw(r, dye2);
    dv.mat.uniforms.tVel.value = vel2.texture; dv.draw(r, div);
    r.setRenderTarget(p); r.clear(); // pressure starts at zero each step
    for (let j = 0; j < JAC; j++) { jac.mat.uniforms.tP.value = p.texture; jac.mat.uniforms.tDiv.value = div.texture; jac.draw(r, p2); [p, p2] = [p2, p]; }
    grad.mat.uniforms.tVel.value = vel2.texture; grad.mat.uniforms.tP.value = p.texture; grad.draw(r, vel);
    [dye, dye2] = [dye2, dye];
    if (s % 10 === 9) { sync(r, vel); times.push(performance.now() - t0); }
  }
  sync(r, dye);
  const out = new THREE.WebGLRenderTarget(512, 256, { depthBuffer: false });
  show.mat.uniforms.tDye.value = dye.texture; show.draw(r, out);
  const px = new Uint8Array(512*256*4); r.readRenderTargetPixels(out, 0, 0, 512, 256, px);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const ctx = c.getContext('2d')!; const img = ctx.createImageData(512, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) { const a = ((255 - y)*512 + x)*4, b2 = (y*512 + x)*4; img.data[b2] = px[a]; img.data[b2 + 1] = px[a + 1]; img.data[b2 + 2] = px[a + 2]; img.data[b2 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  const thumb = c.toDataURL('image/jpeg', 0.85);
  [vel, vel2, dye, dye2, p, p2, div, out].forEach((t) => t.dispose());
  r.setRenderTarget(null);
  return { size: [W, H], steps, jacobiIterations: JAC, msPer10Steps: stat(times), msPerStep: +(stat(times).p50/10).toFixed(2), thumb };
}

/* ---------------------------------------------------------------------------- C2: clouds from a baked 3D noise volume */
/** Periodic value-noise volume (RGBA8, `n`^3): R = base cloud shape (3 octaves), G = erosion detail (higher frequency), B = a second shape sample. Built once on the CPU. */
export function buildCloudVolume(n = 64) {
  const hash = (x: number, y: number, z: number, s: number) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 362437) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
  const vnoise = (px: number, py: number, pz: number, per: number, s: number) => { // periodic value noise, period `per` lattice cells across the volume
    const x = px * per, y = py * per, z = pz * per, xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
    const sm = (t: number) => t*t*(3 - 2*t), ux = sm(fx), uy = sm(fy), uz = sm(fz); const m = (a: number) => ((a % per) + per) % per;
    const h = (dx: number, dy: number, dz: number) => hash(m(xi + dx), m(yi + dy), m(zi + dz), s);
    const l = (a: number, b: number, t: number) => a + (b - a)*t;
    return l(l(l(h(0,0,0), h(1,0,0), ux), l(h(0,1,0), h(1,1,0), ux), uy), l(l(h(0,0,1), h(1,0,1), ux), l(h(0,1,1), h(1,1,1), ux), uy), uz);
  };
  const data = new Uint8Array(n*n*n*4); const t0 = performance.now();
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x/n, v = y/n, w = z/n; let shape = 0, a = .5, f = 4; for (let o = 0; o < 3; o++) { shape += a*vnoise(u, v, w, f, o); a *= .5; f *= 2; }
    let det = 0; a = .5; f = 16; for (let o = 0; o < 2; o++) { det += a*vnoise(u, v, w, f, 7 + o); a *= .5; f *= 2; }
    const i = ((z*n + y)*n + x)*4; data[i] = Math.min(255, shape/.875*255); data[i+1] = Math.min(255, det/.75*255); data[i+2] = Math.min(255, vnoise(u, v, w, 6, 21)*255); data[i+3] = 255;
  }
  const tex = new THREE.Data3DTexture(data, n, n, n); tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping; tex.unpackAlignment = 1; tex.needsUpdate = true;
  return { tex, cpuMs: +(performance.now() - t0).toFixed(1), bytes: data.byteLength };
}

const CLOUD_VOL_FRAG = CLOUD_FRAG.replace('precision highp float;', 'precision highp float; precision highp sampler3D; uniform sampler3D tVol;').replace(/float dens\(vec3 p\)\{[\s\S]*?\n\}/, `float dens(vec3 p){
  float h = (length(p) - 1.)/.035;
  if (h < 0. || h > 1.) return 0.;
  float prof = smoothstep(0., .15, h)*smoothstep(1., .5, h);
  vec4 v = texture(tVol, p*1.7 + vec3(.13, .31, .07));
  float d = v.r*.75 + texture(tVol, p*7.3).g*.25 - .52;
  return max(d, 0.)*prof*9.;
}`);

export function benchCloudsBaked(r: THREE.WebGLRenderer, w: number, h: number) {
  const vol = buildCloudVolume(64); const rows: Record<string, unknown>[] = [];
  for (const steps of [16, 32, 64]) for (const scale of [0.25, 0.5, 1]) {
    const W = Math.round(w*scale), Hh = Math.round(h*scale);
    const mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: CLOUD_VOL_FRAG, defines: { STEPS: steps }, uniforms: { uAspect: { value: w/h }, uTime: { value: 0 }, tVol: { value: vol.tex } }, depthTest: false });
    const quad = new Quad(mat); const rt = new THREE.WebGLRenderTarget(W, Hh, { depthBuffer: false });
    quad.draw(r, rt); sync(r, rt);
    const times: number[] = [];
    for (let i = 0; i < 12; i++) { const t0 = performance.now(); quad.draw(r, rt); sync(r, rt); times.push(performance.now() - t0); }
    rows.push({ steps, resolutionScale: scale, pixels: [W, Hh], ms: stat(times) });
    if (steps === 32 && scale === 1) { // keep one image to judge the look
      const px = new Uint8Array(W*Hh*4); r.readRenderTargetPixels(rt, 0, 0, W, Hh, px);
      const c = document.createElement('canvas'); c.width = W; c.height = Hh; const ctx = c.getContext('2d')!; const img = ctx.createImageData(W, Hh);
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const a = ((Hh - 1 - y)*W + x)*4, b = (y*W + x)*4; img.data[b] = px[a]; img.data[b+1] = px[a+1]; img.data[b+2] = px[a+2]; img.data[b+3] = 255; }
      ctx.putImageData(img, 0, 0); (window as unknown as Record<string, unknown>).__cloudThumb = c.toDataURL('image/jpeg', .85);
    }
    rt.dispose(); mat.dispose();
  }
  r.setRenderTarget(null);
  return { volume: { size: 64, bytes: vol.bytes, cpuBuildMs: vol.cpuMs }, rows };
}

/* ------------------------------------------------------------------- B: precomputed atmosphere (Hillaire 2020 style) */
const ATM_COMMON = /* glsl */ `precision highp float;
const float Rg = 6360., Ra = 6460.;
const vec3 bR = vec3(5.802e-3, 13.558e-3, 33.1e-3); const float bMs = 3.996e-3, bMe = 4.44e-3; const vec3 bO = vec3(.650e-3, 1.881e-3, .085e-3);
vec3 extinctionAt(float h){ float dO = max(0., h < 25. ? h/15. - 2./3. : -h/15. + 8./3.); return bR*exp(-h/8.) + bMe*exp(-h/1.2) + bO*dO; }
vec2 raySphere(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), c = dot(ro, ro) - r*r, d = b*b - c; if (d < 0.) return vec2(1e9, -1e9); d = sqrt(d); return vec2(-b - d, -b + d); }
vec2 lutParams(float r, float mu){ float H = sqrt(Ra*Ra - Rg*Rg), rho = sqrt(max(r*r - Rg*Rg, 0.)); float disc = r*r*(mu*mu - 1.) + Ra*Ra; float d = max(0., -r*mu + sqrt(max(disc, 0.))); float dmin = Ra - r, dmax = rho + H; return vec2((d - dmin)/(dmax - dmin), rho/H); }
uniform sampler2D tTrans;
vec3 transmittanceTo(float r, float mu){ return texture2D(tTrans, lutParams(r, mu)).rgb; }
float hitsGround(vec3 p, vec3 dir){ vec2 t = raySphere(p, dir, Rg); return (t.y > 0. && t.x > 0.) ? 1. : 0.; }
`;
const ATM_TRANS = `${ATM_COMMON.replace('uniform sampler2D tTrans;', '').replace(/vec3 transmittanceTo[^\n]*\n/, '')} varying vec2 vUv;
void main(){
  float H = sqrt(Ra*Ra - Rg*Rg), rho = H*vUv.y, r = sqrt(rho*rho + Rg*Rg);
  float dmin = Ra - r, dmax = rho + H, d = dmin + vUv.x*(dmax - dmin);
  float mu = d == 0. ? 1. : clamp((H*H - rho*rho - d*d)/(2.*r*d), -1., 1.);
  vec3 ro = vec3(0., r, 0.), rd = vec3(sqrt(max(1. - mu*mu, 0.)), mu, 0.);
  float len = raySphere(ro, rd, Ra).y; vec3 od = vec3(0.); const int N = 40; float dt = len/float(N);
  for (int i = 0; i < N; i++){ vec3 p = ro + rd*((float(i) + .3)*dt); od += extinctionAt(length(p) - Rg)*dt; }
  gl_FragColor = vec4(exp(-od), 1.);
}`;
const ATM_MS = `${ATM_COMMON} varying vec2 vUv;
// Multiple-scattering table: radiance gathered after the first bounce, summed over the sphere, with the geometric series 1/(1-f_ms).
void main(){
  float cosSun = vUv.x*2. - 1., h = Rg + clamp(vUv.y, .0001, .9999)*(Ra - Rg);
  vec3 sun = vec3(0., cosSun, sqrt(max(1. - cosSun*cosSun, 0.))), ro = vec3(0., h, 0.);
  vec3 L2 = vec3(0.), fms = vec3(0.); const int NS = 8; const int ST = 20; const float PI = 3.14159265;
  for (int a = 0; a < NS; a++) for (int b = 0; b < NS; b++){
    float ct = 1. - 2.*(float(a) + .5)/float(NS), ph = 2.*PI*(float(b) + .5)/float(NS), st = sqrt(1. - ct*ct);
    vec3 rd = vec3(cos(ph)*st, ct, sin(ph)*st);
    vec2 tg = raySphere(ro, rd, Rg), ta = raySphere(ro, rd, Ra); float len = (tg.x > 0. && tg.y > 0.) ? tg.x : ta.y; float dt = len/float(ST);
    vec3 thr = vec3(1.), l = vec3(0.), f = vec3(0.);
    for (int i = 0; i < ST; i++){
      vec3 p = ro + rd*((float(i) + .3)*dt); float r = length(p), hh = r - Rg;
      vec3 ext = extinctionAt(hh), sc = bR*exp(-hh/8.) + bMs*exp(-hh/1.2), stp = exp(-ext*dt);
      vec3 up = p/r; float mu = dot(up, sun);
      vec3 sunT = transmittanceTo(r, mu)*(1. - hitsGround(p, sun));
      vec3 S = sunT*sc/(4.*PI), Sint = (S - S*stp)/max(ext, vec3(1e-7));
      l += thr*Sint; f += thr*(sc - sc*stp)/max(ext, vec3(1e-7)); thr *= stp;
    }
    if (tg.x > 0. && tg.y > 0.){ vec3 p = ro + rd*tg.x; l += thr*.3/PI*max(dot(normalize(p), sun), 0.)*transmittanceTo(Rg, dot(normalize(p), sun)); }
    L2 += l*(4.*PI/float(NS*NS))*(1./(4.*PI)); fms += f*(4.*PI/float(NS*NS))*(1./(4.*PI));
  }
  gl_FragColor = vec4(L2/(1. - fms), 1.);
}`;
const ATM_VIEW = `${ATM_COMMON} varying vec2 vUv; uniform sampler2D tMs; uniform vec3 uRo, uFwd, uRight, uUp, uSun; uniform float uAspect, uTan;
void main(){
  const float PI = 3.14159265;
  vec2 ndc = vUv*2. - 1.; vec3 rd = normalize(uFwd + uRight*ndc.x*uAspect*uTan + uUp*ndc.y*uTan), ro = uRo;
  vec2 ta = raySphere(ro, rd, Ra), tg = raySphere(ro, rd, Rg);
  vec3 col = vec3(0.);
  if (ta.y > 0.){
    float t0 = max(ta.x, 0.), t1 = (tg.x > 0. && tg.y > 0.) ? tg.x : ta.y, dt = (t1 - t0)/float(STEPS);
    float mu = dot(rd, uSun), g = .8; float pr = 3./(16.*PI)*(1. + mu*mu), pm = 3./(8.*PI)*((1. - g*g)*(1. + mu*mu))/((2. + g*g)*pow(1. + g*g - 2.*g*mu, 1.5));
    vec3 thr = vec3(1.), L = vec3(0.);
    for (int i = 0; i < STEPS; i++){
      vec3 p = ro + rd*(t0 + (float(i) + .3)*dt); float r = length(p), hh = r - Rg; vec3 up = p/r;
      vec3 ext = extinctionAt(hh), sR = bR*exp(-hh/8.), sM = vec3(bMs*exp(-hh/1.2)), stp = exp(-ext*dt);
      vec3 sunT = transmittanceTo(r, dot(up, uSun))*(1. - hitsGround(p, uSun));
      vec2 muv = vec2(dot(up, uSun)*.5 + .5, clamp((r - Rg)/(Ra - Rg), 0., 1.));
      vec3 S = sunT*(sR*pr + sM*pm) + texture2D(tMs, muv).rgb*(sR + sM);
      L += thr*(S - S*stp)/max(ext, vec3(1e-7)); thr *= stp;
    }
    if (tg.x > 0. && tg.y > 0.){ vec3 p = ro + rd*tg.x; vec3 n = normalize(p); L += thr*vec3(.12, .2, .09)/PI*max(dot(n, uSun), 0.)*transmittanceTo(Rg, dot(n, uSun)); }
    else if (mu > .99995) L += thr*transmittanceTo(length(ro), dot(normalize(ro), uSun))*8.; // sun disc
    col = L*uExposure;
  }
  gl_FragColor = vec4(pow(1. - exp(-col*1.0), vec3(1./2.2)), 1.);
}`.replace('uniform float uAspect, uTan;', 'uniform float uAspect, uTan, uExposure;');

export function benchAtmosphere(r: THREE.WebGLRenderer, w: number, h: number) {
  const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false };
  const mk = (frag: string, uniforms: Record<string, { value: unknown }>, defines: Record<string, number> = {}) => new Quad(new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, defines, depthTest: false }));
  const trans = new THREE.WebGLRenderTarget(256, 64, half), ms = new THREE.WebGLRenderTarget(32, 32, half);
  const tQuad = mk(ATM_TRANS, { tTrans: { value: null } });
  const t0 = performance.now(); tQuad.draw(r, trans); sync(r, trans); const transMs = performance.now() - t0;
  const mQuad = mk(ATM_MS, { tTrans: { value: trans.texture } });
  const t1 = performance.now(); mQuad.draw(r, ms); sync(r, ms); const msMs = performance.now() - t1;
  const view = (steps: number) => mk(ATM_VIEW, { tTrans: { value: trans.texture }, tMs: { value: ms.texture }, uRo: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3() }, uAspect: { value: w/h }, uTan: { value: Math.tan(0.35) }, uExposure: { value: 8 } }, { STEPS: steps });
  const scenes: Record<string, { ro: number[]; fwd: number[]; up: number[]; sun: number[]; exposure: number }> = {
    orbit: { ro: [0, 0, 6360 + 6000], fwd: [0, 0, -1], up: [0, 1, 0], sun: [0.75, 0.25, 0.6], exposure: 6 },
    ground: { ro: [0, 6360.12, 0], fwd: [0, 0.03, -1], up: [0, 1, 0], sun: [0.1, 0.035, -1], exposure: 10 },
    limb: { ro: [0, 0, 6360 + 900], fwd: [0, -0.62, -1], up: [0, 1, 0], sun: [-0.9, 0.2, -0.4], exposure: 8 },
  };
  const rows: Record<string, unknown>[] = []; const images: Record<string, string> = {};
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
  for (const steps of [8, 16, 32]) {
    const q = view(steps); const times: number[] = [];
    for (const [name, sc] of Object.entries(scenes)) {
      const fwd = new THREE.Vector3(...sc.fwd).normalize(), up0 = new THREE.Vector3(...sc.up), right = new THREE.Vector3().crossVectors(fwd, up0).normalize(), up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const u = q.mat.uniforms; u.uRo.value.set(...(sc.ro as [number, number, number])); u.uFwd.value.copy(fwd); u.uRight.value.copy(right); u.uUp.value.copy(up); u.uSun.value.set(...(sc.sun as [number, number, number])).normalize(); u.uExposure.value = sc.exposure;
      q.draw(r, rt); sync(r, rt);
      const ts: number[] = []; for (let i = 0; i < 10; i++) { const a = performance.now(); q.draw(r, rt); sync(r, rt); ts.push(performance.now() - a); }
      times.push(...ts); rows.push({ steps, scene: name, pixels: [w, h], ms: stat(ts) });
      if (steps === 16) {
        const px = new Uint8Array(w*h*4); r.readRenderTargetPixels(rt, 0, 0, w, h, px);
        const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d')!; const img = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = ((h - 1 - y)*w + x)*4, b = (y*w + x)*4; img.data[b] = px[a]; img.data[b+1] = px[a+1]; img.data[b+2] = px[a+2]; img.data[b+3] = 255; }
        ctx.putImageData(img, 0, 0); images[`atmosphere-${name}`] = c.toDataURL('image/jpeg', .85);
      }
    }
    q.mat.dispose();
  }
  [trans, ms, rt].forEach((t) => t.dispose()); r.setRenderTarget(null);
  return { luts: { transmittance: '256x64 RGBA16F', multiScatter: '32x32 RGBA16F', bytes: 256*64*8 + 32*32*8, transmittanceBakeMs: +transMs.toFixed(1), multiScatterBakeMs: +msMs.toFixed(1) }, rows, images };
}
