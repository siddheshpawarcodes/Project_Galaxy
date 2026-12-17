/**
 * Progressive, strip-scheduled cube-map baking and the generated ring profile (prototype).
 *
 * `ProtoMap` bakes a procedural fragment shader into cube maps at several resolutions. The smallest is baked first, all at once,
 * so the body can be drawn within a frame or two; the larger ones are baked in horizontal strips, a few per frame, and replace the
 * smaller one only when finished (a texture swap, not a material change). `step(n)` runs n strips and returns; the caller decides
 * how many per frame, so the GPU work added to any one frame is bounded and measurable.
 */
import * as THREE from 'three';
import { createRng } from '../prng';
import { FULLSCREEN_VERT } from './shaders';

interface Job { lod: number; face: number; strip: number; strips: number }

export class ProtoMap {
  readonly targets: THREE.WebGLCubeRenderTarget[] = [];
  private readonly scene = new THREE.Scene();
  private readonly empty = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private jobs: Job[] = [];
  private next = 0;
  private lodsDone = 0;
  readonly total: number;
  startedAt = 0;
  finishedAt = 0;
  /** ms of wall time per strip as seen by the CPU (submit time only; GPU time needs a sync). */
  readonly stripCpuMs: number[] = [];

  constructor(private readonly r: THREE.WebGLRenderer, fragment: string, uniforms: Record<string, { value: unknown }>, readonly sizes: number[], strips: number, defines: Record<string, string | number> = {}) {
    this.mat = new THREE.ShaderMaterial({
      defines, uniforms: { uFace: { value: 0 }, uOct: { value: 6 }, ...uniforms }, vertexShader: FULLSCREEN_VERT, fragmentShader: fragment,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    sizes.forEach((size, lod) => {
      const t = new THREE.WebGLCubeRenderTarget(size, {
        format: THREE.RGBAFormat, type: THREE.UnsignedByteType, generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      });
      this.targets.push(t);
      const prev = r.getRenderTarget();
      r.setRenderTarget(t, 0); // allocates the texture with its mip chain now
      r.setRenderTarget(prev);
      t.texture.generateMipmaps = false; // mips are built once per finished level, not after every strip
      const s = lod === 0 ? 1 : strips;
      for (let face = 0; face < 6; face++) for (let strip = 0; strip < s; strip++) this.jobs.push({ lod, face, strip, strips: s });
    });
    this.total = this.jobs.length;
  }

  /** Start the whole bake again into the same targets (benchmarks only: lets a bake run for as long as a measurement window lasts). */
  reset() { this.next = 0; this.lodsDone = 0; this.startedAt = 0; this.finishedAt = 0; this.stripCpuMs.length = 0; }

  get complete() { return this.next >= this.jobs.length; }
  get progress() { return this.next / this.jobs.length; }
  /** The finest level that is fully baked (the coarsest until then, even if empty; callers wait for `ready`). */
  get texture(): THREE.CubeTexture { return this.targets[Math.max(0, this.lodsDone - 1)].texture; }
  get ready() { return this.lodsDone > 0; }
  get lodsFinished() { return this.lodsDone; }

  step(n: number): number {
    if (!this.startedAt) this.startedAt = performance.now();
    let ran = 0;
    while (ran < n && this.next < this.jobs.length) {
      const j = this.jobs[this.next++];
      const t0 = performance.now();
      const size = this.sizes[j.lod], t = this.targets[j.lod];
      const h = size / j.strips;
      this.mat.uniforms.uFace.value = j.face;
      const prevT = this.r.getRenderTarget(), prevAuto = this.r.autoClear;
      this.r.autoClear = false;
      t.scissorTest = j.strips > 1;
      t.scissor.set(0, Math.round(j.strip*h), size, Math.round(h));
      this.r.setRenderTarget(t, j.face);
      this.r.render(this.scene, this.cam);
      this.r.setRenderTarget(prevT);
      this.r.autoClear = prevAuto;
      t.scissorTest = false;
      this.stripCpuMs.push(performance.now() - t0);
      ran++;
      const last = this.next >= this.jobs.length || this.jobs[this.next].lod !== j.lod;
      if (last) this.finishLevel(j.lod);
    }
    if (this.complete && !this.finishedAt) this.finishedAt = performance.now();
    return ran;
  }

  private finishLevel(lod: number) {
    const t = this.targets[lod];
    const prevT = this.r.getRenderTarget(), prevAuto = this.r.autoClear;
    t.texture.generateMipmaps = true;
    this.r.autoClear = false;
    this.r.setRenderTarget(t, 5);
    this.r.render(this.empty, this.cam); // draws nothing; three builds the mip chain when a render into a mipmapped target ends
    this.r.setRenderTarget(prevT);
    this.r.autoClear = prevAuto;
    t.texture.generateMipmaps = false;
    this.lodsDone = lod + 1;
  }

  /** Read the finished finest level back as RGBA bytes per face (for the numeric checks). Slow; measurement only. */
  readFaces(): Uint8Array[] {
    const lod = this.lodsDone - 1, size = this.sizes[lod];
    const out: Uint8Array[] = [];
    for (let f = 0; f < 6; f++) {
      const b = new Uint8Array(size*size*4);
      this.r.readRenderTargetPixels(this.targets[lod], 0, 0, size, size, b, f);
      out.push(b);
    }
    return out;
  }

  /** Block until the GPU has finished everything queued (reads one pixel back). Only for measuring. */
  sync() { const px = new Uint8Array(4); this.r.readRenderTargetPixels(this.targets[0], 0, 0, 1, 1, px, 0); }

  get estimatedBytes() { return this.sizes.reduce((a, s) => a + s*s*4*6*(4/3), 0); }

  dispose() {
    this.targets.forEach((t) => t.dispose());
    this.quad.geometry.dispose();
    this.mat.dispose();
  }
}

/* ------------------------------------------------------------------------------------------ Saturn's ring profile */

/** Ring radii in Saturn radii (60268 km): D 66900-74510 km, C 74658-92000, B 92000-117580, Cassini division 117580-122170, A 122170-136775, F ring 140180. */
export const RING = { inner: 1.1, outer: 2.35 } as const;

/**
 * A 1D lookup (colour and normalised optical depth against radius) generated from the published ring boundaries and gaps plus seeded
 * multi-scale noise for the ringlets. It is a table made in code at start-up (4096 texels, 16 kB), not an image. alpha = tau / 3.
 */
export function buildRingProfile(width = 4096): THREE.DataTexture {
  const rng = createRng('saturn-rings-v1');
  const base = Array.from({ length: 8192 }, () => rng.next());
  const n1 = (x: number) => { const i = Math.floor(x), f = x - i, a = base[((i % 8192) + 8192) % 8192], b = base[(((i + 1) % 8192) + 8192) % 8192]; return a + (b - a)*(f*f*(3 - 2*f)); };
  const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a)/(b - a))); return t*t*(3 - 2*t); };
  const band = (x: number, a: number, b: number, e = .004) => sm(a - e, a + e, x)*(1 - sm(b - e, b + e, x));
  const data = new Uint8Array(width*4);
  for (let i = 0; i < width; i++) {
    const r = RING.inner + (i/(width - 1))*(RING.outer - RING.inner);
    const ring = n1(r*210)*.5 + n1(r*55 + 300)*.3 + n1(r*900 + 70)*.2; // ringlets at three scales
    let tau = 0, cr = .5, cg = .46, cb = .42;
    const D = band(r, 1.11, 1.2364), C = band(r, 1.2388, 1.5265), B = band(r, 1.5265, 1.951), Cs = band(r, 1.951, 2.0271), A = band(r, 2.0271, 2.2694), F = band(r, 2.3245, 2.3275, .0008);
    tau += D*.02*(.5 + ring);
    tau += C*(.1 + .14*sm(1.25, 1.52, r))*(.6 + .8*ring);
    tau += B*(.55 + 1.9*Math.sin(Math.PI*sm(1.5265, 1.951, r)*.9 + .15)**.8)*(.7 + .6*ring);
    tau += Cs*(.05 + .12*ring);
    tau += A*(.35 + .35*Math.sin(Math.PI*sm(2.0271, 2.2694, r))**.6)*(.75 + .5*ring);
    tau += F*.5;
    // Gaps: Maxwell (in C), Huygens (inner edge of the Cassini division), Encke (133589 km), Keeler (136500 km).
    tau *= 1 - .9*band(r, 1.4505, 1.4545, .001);
    tau *= 1 - .8*band(r, 1.9505, 1.9565, .0008);
    tau *= 1 - .95*band(r, 2.2139, 2.2193, .0007);
    tau *= 1 - .9*band(r, 2.2644, 2.2656, .0004);
    const w = (a: number, b: number, c: number, wt: number) => { cr += (a - cr)*wt; cg += (b - cg)*wt; cb += (c - cb)*wt; };
    w(.3, .28, .26, D); w(.46, .42, .38, C); w(.82, .70, .52, B); w(.5, .46, .42, Cs); w(.74, .66, .52, A); w(.8, .75, .65, F);
    const m = .92 + .16*n1(r*320 + 9);
    data[i*4] = Math.min(255, cr*m*255); data[i*4 + 1] = Math.min(255, cg*m*255); data[i*4 + 2] = Math.min(255, cb*m*255);
    data[i*4 + 3] = Math.min(255, Math.max(0, (tau/3)*255));
  }
  const t = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
