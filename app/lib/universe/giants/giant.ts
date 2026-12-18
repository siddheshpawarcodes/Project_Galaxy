/**
 * `createGiant(renderer, params, tier)`: a complete gas or ice giant (stage 2.2, dev only; nothing in the site imports this folder).
 *
 *   const g = createGiant(renderer, SATURN_FULL, GIANT_TIERS[1]);
 *   scene.add(g.object3d);                          // radius 1 scene unit unless `scale` is set
 *   // every frame:
 *   g.bakeStep(lastFrameMs);                        // advances the progressive bake within a frame budget (no-op when done)
 *   g.update(camera, sunDirectionWorld, spinAngle); // uniforms for this frame
 *
 * A giant is one parameter set (`GiantParams`): Jupiter and Saturn are tuned; Uranus and Neptune only need their own numbers (weak flow,
 * strong methane absorption in `atmosphere.absorb`, optional rings), there is no code that is specific to a planet.
 * Draw order: the body shell (cloud deck, atmosphere, halo), then the ring disc. Both are alpha blended with premultiplied colour.
 */
import * as THREE from 'three';
import type { GiantParams, GiantTier } from './params';
import { GasFluid } from './fluid';
import { buildAtmosphere, type AtmosphereBundle } from './atmosphere';
import { buildRings, type RingBundle } from './rings';
import { BODY_FRAG, BODY_VERT } from './glsl-look';

export interface GiantOptions {
  /** radius in scene units (default 1) */
  scale?: number;
  /** keep the solver state after the bake (debug views); default false: it is released as soon as the bake is complete */
  keepSolver?: boolean;
  /** angular radius of the sun's disc seen from the planet, in radians (default 4.8e-4: the sun's radius 696,000 km over Saturn's 9.58 AU); sets the penumbra widths */
  sunAngularRadius?: number;
}

export class Giant {
  readonly object3d = new THREE.Group();
  readonly tiltGroup = new THREE.Group();
  readonly spinGroup = new THREE.Group();
  readonly fluid: GasFluid;
  readonly atmosphere: AtmosphereBundle;
  readonly rings: RingBundle | null;
  readonly body: THREE.Mesh;
  private readonly uniforms: Record<string, { value: unknown }>;
  private readonly geo: THREE.SphereGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly invSpin = new THREE.Matrix4();
  private readonly invTilt = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private released = false;

  constructor(renderer: THREE.WebGLRenderer, readonly params: GiantParams, readonly tier: GiantTier, private readonly opts: GiantOptions = {}) {
    const s = opts.scale ?? 1;
    const sunAng = opts.sunAngularRadius ?? 4.8e-4;
    this.atmosphere = buildAtmosphere(renderer, params);
    this.fluid = new GasFluid(renderer, params, tier);
    const flat = 1 - params.flattening;
    this.uniforms = {
      ...this.atmosphere.uniforms,
      tAlb: { value: this.fluid.albedoRT.texture }, tTrans: { value: this.atmosphere.trans.texture },
      uCamS: { value: new THREE.Vector3(0, 0, 10) }, uCamT: { value: new THREE.Vector3(0, 0, 10) }, uSunT: { value: new THREE.Vector3(1, 0, 0) },
      uHazeW: { value: new THREE.Vector3(...params.atmosphere.hazeColor).multiplyScalar(0.95) },
      uFlat: { value: flat }, uExposure: { value: 0.8 }, uFade: { value: 1 }, uDetail: { value: tier.detail ? 1 : 0 },
      uTexel: { value: Math.PI / (2 * tier.dyeN) }, uMinnaert: { value: params.atmosphere.minnaert }, uWrap: { value: params.atmosphere.wrap },
      uHazeG: { value: params.atmosphere.hazeAsym }, uSunE: { value: Math.PI }, uDebug: { value: 0 },
      uRing: { value: new THREE.Vector4(0, 0, 0, sunAng) }, uRingN: { value: 1 }, tRingA: { value: null },
    };
    this.rings = buildRings(params, tier, sunAng);
    if (this.rings) {
      this.uniforms.uRing.value = new THREE.Vector4(params.rings!.innerKm / params.radiusKm, params.rings!.outerKm / params.radiusKm, 1, sunAng);
      this.uniforms.uRingN.value = this.rings.table.n;
      this.uniforms.tRingA.value = this.rings.table.a;
      this.rings.uniforms.uSunE = { value: 1 };
    } else {
      // a 1 x 1 placeholder keeps the sampler valid
      this.uniforms.tRingA.value = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
      (this.uniforms.tRingA.value as THREE.DataTexture).needsUpdate = true;
    }
    this.geo = new THREE.SphereGeometry((1 + this.atmosphere.ha) * 1.003, tier.segs * 2, tier.segs);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, uniforms: this.uniforms, defines: { STEPS: tier.atmoSamples },
      transparent: true, premultipliedAlpha: true, depthWrite: true,
    });
    this.body = new THREE.Mesh(this.geo, this.mat);
    this.body.frustumCulled = false; this.body.renderOrder = 1;

    this.object3d.add(this.tiltGroup);
    this.tiltGroup.add(this.spinGroup);
    this.spinGroup.add(this.body);
    if (this.rings) this.tiltGroup.add(this.rings.mesh);
    this.tiltGroup.rotation.z = (params.tiltDeg * Math.PI) / 180;
    this.object3d.scale.setScalar(s);
  }

  get complete() { return this.fluid.complete; }

  /** Advance the progressive bake. `lastFrameMs` is the duration of the previous frame; the governor picks the number of steps. Returns steps run. */
  bakeStep(lastFrameMs: number): number {
    if (this.fluid.complete) { this.maybeRelease(); return 0; }
    return this.fluid.step(this.fluid.budget(lastFrameMs));
  }

  private maybeRelease() {
    if (!this.released && !this.opts.keepSolver && this.fluid.complete) { this.fluid.releaseSolver(); this.released = true; }
  }

  /** Per-frame uniforms. `sunWorld`: unit vector from the planet to the sun in world space. `spinAngle`: rotation about the planet's axis (radians). */
  update(camera: THREE.Camera, sunWorld: THREE.Vector3, spinAngle: number) {
    this.spinGroup.rotation.y = spinAngle;
    this.object3d.updateMatrixWorld(true);
    const flat = this.uniforms.uFlat.value as number;
    const toBody = (inv: THREE.Matrix4, camT: THREE.Vector3, sunT: THREE.Vector3) => {
      camT.copy(camera.getWorldPosition(this.v)).applyMatrix4(inv);
      sunT.copy(sunWorld).transformDirection(inv).normalize();
    };
    this.invSpin.copy(this.spinGroup.matrixWorld).invert();
    const camT = this.uniforms.uCamT.value as THREE.Vector3, sunT = this.uniforms.uSunT.value as THREE.Vector3, camS = this.uniforms.uCamS.value as THREE.Vector3;
    toBody(this.invSpin, camT, sunT);
    camS.set(camT.x, camT.y / flat, camT.z);
    if (this.rings) {
      this.invTilt.copy(this.tiltGroup.matrixWorld).invert();
      toBody(this.invTilt, this.rings.uniforms.uCamT.value as THREE.Vector3, this.rings.uniforms.uSunT.value as THREE.Vector3);
    }
  }

  setDebug(n: number) { this.uniforms.uDebug.value = n; }
  setExposure(e: number) { this.uniforms.uExposure.value = e; if (this.rings) this.rings.uniforms.uExposure.value = e; }

  /** Rough GPU memory held now, in MB (state while baking, albedo cube, tables). */
  memoryMB() {
    const st = this.fluid.stats;
    return { solver: this.released ? 0 : st.simMB + st.dyeMB, albedo: st.albedoMB, tables: (256 * 64 * 8 + (this.rings?.table.bytes ?? 0)) / 1e6 };
  }

  dispose() {
    this.fluid.dispose(); this.atmosphere.dispose(); this.rings?.dispose();
    this.geo.dispose(); this.mat.dispose();
  }
}

export function createGiant(renderer: THREE.WebGLRenderer, params: GiantParams, tier: GiantTier, opts?: GiantOptions): Giant {
  return new Giant(renderer, params, tier, opts);
}
