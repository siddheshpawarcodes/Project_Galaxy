/**
 * Progressive, budgeted gas-giant flow and dye bake on a cube sphere (stage 2.2, dev only).
 *
 * State (all cube render targets): zeta' (eddy vorticity), psi' (its stream function, warm-started every step), the velocity, the dye
 * (four species), plus the albedo cube that is shown. One solver step = velocity pass, dye pass, vorticity pass, K Jacobi sweeps, each
 * pass drawn once per cube face. `step(n)` runs n steps and returns, so the caller sets the per-frame budget. The simulated time is
 * fixed (`flow.totalTime`) and the step length follows the flow-grid spacing, so every tier simulates the same world and only the
 * resolution differs (a lesson of the prototype: tiers share the low-frequency world).
 */
import * as THREE from 'three';
import type { GiantParams, GiantTier } from './params';
import { DEG, JET_TABLE_N, buildBandTable, buildJetTable, flowConstants, sphereLat, type FlowConstants } from './tables';
import * as G from './glsl-fluid';

type U = Record<string, { value: unknown }>;

export class Pass {
  readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly mat: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  constructor(fragment: string, uniforms: U, geo: THREE.PlaneGeometry, defines: Record<string, number | string> = {}) {
    this.mat = new THREE.ShaderMaterial({ vertexShader: G.FULLSCREEN_VERT, fragmentShader: fragment, defines, uniforms: { uFace: { value: 0 }, ...uniforms }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  get u() { return this.mat.uniforms; }
  /** Draw into all six faces of a cube target. */
  run(r: THREE.WebGLRenderer, rt: THREE.WebGLCubeRenderTarget) {
    for (let f = 0; f < 6; f++) { this.mat.uniforms.uFace.value = f; r.setRenderTarget(rt, f); r.render(this.scene, this.cam); }
  }
  dispose() { this.mat.dispose(); }
}

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const lin = (c: number[]) => v3(c.map((x) => Math.pow(x, 2.2)));

export interface FluidStats { steps: number; stepsTotal: number; dt: number; cfl: number; hTexel: number; jacobi: number; floatStateBits: 16 | 32; simMB: number; dyeMB: number; albedoMB: number; stepCpuMs: number[] }

export class GasFluid {
  readonly stepsTotal: number;
  readonly dt: number;
  stepsDone = 0;
  readonly floatBits: 16 | 32;
  readonly constants: FlowConstants;
  private time = 0;
  private readonly geo = new THREE.PlaneGeometry(2, 2);
  private readonly rts: THREE.WebGLCubeRenderTarget[] = [];
  private psiA: THREE.WebGLCubeRenderTarget; private psiB: THREE.WebGLCubeRenderTarget;
  private zA: THREE.WebGLCubeRenderTarget; private zB: THREE.WebGLCubeRenderTarget;
  private dA: THREE.WebGLCubeRenderTarget; private dB: THREE.WebGLCubeRenderTarget;
  private velRT: THREE.WebGLCubeRenderTarget;
  /** Albedo (RGB, gamma 2.2) and a cloud-top height proxy (A), 8 bit, mipmapped. This is what the planet shader samples. */
  readonly albedoRT: THREE.WebGLCubeRenderTarget;
  private passes: Pass[] = [];
  private pVel!: Pass; private pDye!: Pass; private pZeta!: Pass; private pJac!: Pass; private pAlb!: Pass;
  private readonly tex: THREE.Texture[] = [];
  private jacobiRot = 0;
  readonly stepCpuMs: number[] = [];
  private govFrames = 0;
  perFrame: number;
  readonly hTexel: number;
  private released = false;
  readonly jetUMax: number;

  constructor(private readonly r: THREE.WebGLRenderer, readonly p: GiantParams, readonly tier: GiantTier) {
    this.constants = flowConstants(p);
    const ext = r.extensions;
    const canRender = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    if (!canRender) throw new Error('giants: float render targets are not available on this device');
    this.floatBits = ext.has('EXT_color_buffer_float') && ext.has('OES_texture_float_linear') ? 32 : 16;
    const stateType = this.floatBits === 32 ? THREE.FloatType : THREE.HalfFloatType;
    const mk = (size: number, type: THREE.TextureDataType) => {
      const t = new THREE.WebGLCubeRenderTarget(size, { format: THREE.RGBAFormat, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false });
      this.rts.push(t);
      return t;
    };
    const N = tier.simN, D = tier.dyeN;
    this.psiA = mk(N, stateType); this.psiB = mk(N, stateType);
    this.zA = mk(N, stateType); this.zB = mk(N, stateType);
    this.velRT = mk(N, THREE.HalfFloatType);
    this.dA = mk(D, THREE.HalfFloatType); this.dB = mk(D, THREE.HalfFloatType);
    this.albedoRT = mk(D, THREE.UnsignedByteType);
    this.albedoRT.texture.minFilter = THREE.LinearMipmapLinearFilter;

    const fc = this.constants;
    const jet = buildJetTable(p), band = buildBandTable(p);
    this.jetUMax = jet.uMax;
    const dtex = (data: Float32Array) => { const t = new THREE.DataTexture(data as Float32Array<ArrayBuffer>, JET_TABLE_N, 1, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; this.tex.push(t); return t; };
    const tJet = dtex(jet.data), tBand = dtex(band);

    // numerical constants: flow-grid spacing at a face centre, step length from a CFL number on the fastest flow
    this.hTexel = Math.PI / (2*N);
    const cfl = 0.6;
    this.dt = (cfl*this.hTexel) / (jet.uMax + 0.3);
    this.stepsTotal = Math.ceil(p.flow.totalTime / this.dt);
    this.perFrame = tier.perFrame;
    const h = this.hTexel, kappa = (1 - Math.cos(h)) / 2;

    // vortices, waves, hexagon
    const NV = Math.max(1, p.vortices.length), NW = Math.max(1, p.waves.length);
    const VA = Array.from({ length: NV }, () => new THREE.Vector4()), VB = Array.from({ length: NV }, () => new THREE.Vector4());
    const VC = Array.from({ length: NV }, () => new THREE.Vector4()), VD = Array.from({ length: NV }, () => new THREE.Vector4());
    p.vortices.forEach((v, i) => {
      const lat = sphereLat(v.latDeg, p.flattening), lon = v.lonDeg*DEG;
      VA[i].set(Math.cos(lat)*Math.cos(lon), Math.sin(lat), -Math.cos(lat)*Math.sin(lon), v.amp);
      // the flow of a vortex smaller than a few flow texels is not resolved (square artefacts): widen its flow radius, keep the dye size
      const minR = 3.0*this.hTexel, rE = v.radiusEastKm / p.radiusKm, rN = v.radiusNorthKm / p.radiusKm, k = Math.max(1, minR / Math.min(rE, rN));
      VB[i].set(rE*k, rN*k, v.nudge, v.kind);
      VC[i].set(...v.species); VD[i].set(v.dye, v.dyeRate, 1 / k, 0);
    });
    const WA = Array.from({ length: NW }, () => new THREE.Vector4()), WB = Array.from({ length: NW }, () => new THREE.Vector4()), WC = Array.from({ length: NW }, () => new THREE.Vector4());
    p.waves.forEach((w, i) => { WA[i].set(sphereLat(w.latDeg, p.flattening), w.widthDeg*DEG, w.m, w.phaseDeg*DEG); WB[i].set(w.rate, w.sharp, 0, 0); WC[i].set(...w.species); });
    const hex = new THREE.Vector4(0, 0, 0, 0);
    let hexNudge = 0;
    if (p.hexagon) { const s = p.hexagon.apothemKm / p.radiusKm; hex.set(p.hexagon.hemisphere, Math.asin(Math.min(0.99, s*1.0486)), s, p.hexagon.phaseDeg*DEG); hexNudge = p.hexagon.nudge; }

    const shared: U = { tJet: { value: tJet }, tBand: { value: tBand }, uHex: { value: hex } };
    const vort: U = { uVA: { value: VA }, uVB: { value: VB }, uVC: { value: VC }, uVD: { value: VD } };
    const fix = (s: string) => s.replace(/__NV__/g, String(NV)).replace(/__NW__/g, String(NW));
    const hc = { value: new THREE.Vector2(Math.cos(h), Math.sin(h)) };
    const f = p.flow;

    this.pVel = new Pass(fix(G.FL_VEL), { ...shared, tPsi: { value: null }, uHc: hc }, this.geo);
    this.pDye = new Pass(fix(G.FL_DYE), {
      ...shared, ...vort, tDye: { value: null }, tVel: { value: null }, uDt: { value: this.dt }, uN: { value: D },
      uDyeRate: { value: new THREE.Vector4(...f.dyeRate) }, uSeedAmp: { value: f.seedAmp }, uSeedK: { value: f.seedK }, uSeedOffs: { value: new THREE.Vector3() },
      uWA: { value: WA }, uWB: { value: WB }, uWC: { value: WC },
    }, this.geo);
    this.pZeta = new Pass(fix(G.FL_ZETA), {
      ...shared, ...vort, tZeta: { value: null }, tVel: { value: null }, uDt: { value: this.dt }, uF: { value: fc.F }, uTime: { value: 0 }, uDecay: { value: f.decay },
      uStirAmp: { value: f.stirAmp }, uStirK: { value: f.stirK }, uStirDrift: { value: f.stirDrift }, uHexNudge: { value: hexNudge },
    }, this.geo);
    this.pJac = new Pass(fix(G.FL_JACOBI), { tPsi: { value: null }, tZeta: { value: null }, uHc: hc, uRot: { value: new THREE.Vector2(1, 0) }, uKappa: { value: kappa }, uScreen: { value: kappa / (f.deformation * f.deformation) } }, this.geo);
    const pal = p.palette;
    this.pAlb = new Pass(fix(G.FL_ALBEDO), {
      tDye: { value: null }, uN: { value: D }, uCloud: { value: lin(pal.cloud) }, uDeep: { value: lin(pal.deep) }, uHaze: { value: lin(pal.haze) },
      uAbsB: { value: v3(pal.absBrown) }, uAbsR: { value: v3(pal.absRed) }, uHazeAmt: { value: pal.hazeAmount }, uGain: { value: pal.gain },
    }, this.geo);
    this.passes = [this.pVel, this.pDye, this.pZeta, this.pJac, this.pAlb];

    // initial state
    this.runInit(shared, vort, fix, f.initEddy, f.stirK);
    this.refreshAlbedo(true);
  }

  private runInit(shared: U, vort: U, fix: (s: string) => string, initEddy: number, stirK: number) {
    const r = this.r;
    const prevT = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = false;
    const iz = new Pass(fix(G.FL_INIT_ZETA), { ...shared, ...vort, uInitEddy: { value: initEddy }, uStirK: { value: stirK } }, this.geo);
    iz.run(r, this.zA);
    const id = new Pass(fix(G.FL_INIT_DYE), { ...shared, ...vort }, this.geo);
    id.run(r, this.dA);
    iz.dispose(); id.dispose();
    // stream function starts at zero, then a number of sweeps spin it up to match the initial vorticity
    const clear = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    for (const t of [this.psiA, this.psiB, this.velRT, this.zB, this.dB]) for (let fce = 0; fce < 6; fce++) { r.setRenderTarget(t, fce); r.clear(); }
    r.setClearColor(clear, ca);
    for (let k = 0; k < 90; k++) this.jacobiSweep();
    r.setRenderTarget(prevT);
    r.autoClear = prevAuto;
  }

  private jacobiSweep() {
    const j = this.pJac, a = (this.jacobiRot++ & 1) ? Math.PI / 4 : 0;
    j.u.uRot.value = new THREE.Vector2(Math.cos(a), Math.sin(a));
    j.u.tPsi.value = this.psiA.texture; j.u.tZeta.value = this.zA.texture;
    j.run(this.r, this.psiB);
    [this.psiA, this.psiB] = [this.psiB, this.psiA];
  }

  get complete() { return this.stepsDone >= this.stepsTotal; }
  get progress() { return Math.min(1, this.stepsDone / this.stepsTotal); }

  /** Run up to n solver steps (fewer if the bake is finished). Returns the number run. */
  step(n: number): number {
    if (this.released) return 0;
    const r = this.r, prevT = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = false;
    let ran = 0;
    while (ran < n && this.stepsDone < this.stepsTotal) {
      const t0 = performance.now();
      this.time += this.dt;
      // 1 velocity from psi'
      this.pVel.u.tPsi.value = this.psiA.texture; this.pVel.run(r, this.velRT);
      // 2 dye
      const dy = this.pDye.u; dy.tDye.value = this.dA.texture; dy.tVel.value = this.velRT.texture;
      (dy.uSeedOffs.value as THREE.Vector3).set(this.stepsDone*0.036, this.stepsDone*0.022, -this.stepsDone*0.015);
      this.pDye.run(r, this.dB); [this.dA, this.dB] = [this.dB, this.dA];
      // 3 vorticity
      const zz = this.pZeta.u; zz.tZeta.value = this.zA.texture; zz.tVel.value = this.velRT.texture; zz.uTime.value = this.time;
      this.pZeta.run(r, this.zB); [this.zA, this.zB] = [this.zB, this.zA];
      // 4 Poisson solve, warm started
      for (let k = 0; k < this.tier.jacobi; k++) this.jacobiSweep();
      this.stepsDone++; ran++;
      this.stepCpuMs.push(performance.now() - t0);
    }
    r.setRenderTarget(prevT);
    r.autoClear = prevAuto;
    if (this.stepsDone >= this.stepsTotal && !this.finalised) { this.finalised = true; this.refreshAlbedo(true); }
    else if (ran && this.stepsDone % this.tier.refreshEvery < ran) this.refreshAlbedo(true);
    return ran;
  }
  private finalised = false;

  /** Steps to run this frame given how long the last frame took (ms): a simple governor that keeps frames near 30 ms or less. */
  budget(lastFrameMs: number): number {
    if (lastFrameMs > 45) { this.govFrames = 0; return 0; }
    if (lastFrameMs > 28) { this.perFrame = Math.max(1, this.perFrame - 1); this.govFrames = 0; }
    else if (lastFrameMs < 19 && ++this.govFrames > 20 && this.perFrame < this.tier.perFrame) { this.perFrame++; this.govFrames = 0; }
    return this.perFrame;
  }

  /** Convert the current dye into the displayed albedo cube (and rebuild its mip chain). */
  refreshAlbedo(mips: boolean) {
    const r = this.r, prevT = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = false;
    this.pAlb.u.tDye.value = this.dA.texture;
    const tex = this.albedoRT.texture;
    tex.generateMipmaps = false; // one mip build per refresh, not one per face
    this.pAlb.run(r, this.albedoRT);
    if (mips) {
      tex.generateMipmaps = true;
      r.setRenderTarget(this.albedoRT, 5); r.render(new THREE.Scene(), new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); // an empty render into a mipmapped target makes three build the chain
      tex.generateMipmaps = false;
    }
    r.setRenderTarget(prevT); r.autoClear = prevAuto;
  }

  /** Block until the GPU has finished everything queued (reads one pixel back). Measurement only. */
  sync() { const px = new Uint8Array(4); this.r.readRenderTargetPixels(this.albedoRT, 0, 0, 1, 1, px, 0); }

  /** Read one face of the albedo back as RGBA bytes (checks and screenshots only). */
  readAlbedoFace(face: number): Uint8Array {
    const n = this.tier.dyeN, b = new Uint8Array(n*n*4);
    this.r.readRenderTargetPixels(this.albedoRT, 0, 0, n, n, b, face);
    return b;
  }

  /** The solver's cube textures, for the debug views and the validation runs. */
  get debugTextures() { return { psi: this.psiA.texture, zeta: this.zA.texture, vel: this.velRT.texture, dye: this.dA.texture }; }

  /** Free the solver state (keeps the albedo). Call once the bake has finished and no live flow is wanted. */
  releaseSolver() {
    if (this.released) return;
    this.released = true;
    for (const t of [this.psiA, this.psiB, this.zA, this.zB, this.dA, this.dB, this.velRT]) t.dispose();
    this.passes.forEach((q) => q.dispose());
    this.tex.forEach((t) => t.dispose());
    this.geo.dispose();
  }

  get stats(): FluidStats {
    const N = this.tier.simN, D = this.tier.dyeN;
    const sb = this.floatBits === 32 ? 16 : 8;
    return {
      steps: this.stepsDone, stepsTotal: this.stepsTotal, dt: this.dt, cfl: 0.6, hTexel: this.hTexel, jacobi: this.tier.jacobi, floatStateBits: this.floatBits,
      simMB: (4*N*N*6*sb + N*N*6*8) / 1e6, dyeMB: (2*D*D*6*8) / 1e6, albedoMB: (D*D*6*4*(4/3)) / 1e6, stepCpuMs: this.stepCpuMs,
    };
  }

  dispose() {
    this.releaseSolver();
    this.albedoRT.dispose();
  }
}
