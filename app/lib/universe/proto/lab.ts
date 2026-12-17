/**
 * Prototype scene: Earth, Jupiter and Saturn with its rings, at three detail levels (NOT wired into the site).
 * `Lab.build(planet, level)` makes the objects; `Lab.update(dt, cameraDistance)` advances the progressive bake (a bounded number of
 * strips per frame), spins things and feeds the shaders. Effects are switched by compile-time defines per level, so a weaker tier
 * simply compiles a smaller program instead of branching at run time.
 */
import * as THREE from 'three';
import { createRng } from '../prng';
import { ProtoMap, RING, buildRingProfile } from './maps';
import * as S from './shaders';

export type PlanetName = 'earth' | 'jupiter' | 'saturn';

export interface Level {
  id: 0 | 1 | 2;
  name: string;
  /** final cube-map face size for the surface and for the clouds; a 128 px level is always baked first */
  surfRes: number;
  cloudRes: number;
  /** horizontal strips per face for the final level, and how many strips to bake per frame */
  strips: number;
  perFrame: number;
  oct: number;
  segs: number;
  /** clouds as a separate shell with parallax (else painted onto the surface) */
  shell: boolean;
  atmoSteps: number;
  relief: number;
  ocean: boolean;
  night: boolean;
  cloudShadow: boolean;
  ringShadow: boolean;
  ringFine: boolean;
  detail: boolean;
  maxDpr: number;
}

export const LEVELS: Level[] = [
  { id: 0, name: 'Low', surfRes: 256, cloudRes: 128, strips: 2, perFrame: 2, oct: 4, segs: 48, shell: false, atmoSteps: 0, relief: 0, ocean: false, night: false, cloudShadow: false, ringShadow: false, ringFine: false, detail: false, maxDpr: 1.25 },
  { id: 1, name: 'Medium', surfRes: 512, cloudRes: 256, strips: 4, perFrame: 1, oct: 5, segs: 96, shell: true, atmoSteps: 5, relief: 1, ocean: true, night: false, cloudShadow: false, ringShadow: true, ringFine: false, detail: false, maxDpr: 1.5 },
  { id: 2, name: 'High', surfRes: 1024, cloudRes: 512, strips: 16, perFrame: 1, oct: 6, segs: 128, shell: true, atmoSteps: 8, relief: 1, ocean: true, night: true, cloudShadow: true, ringShadow: true, ringFine: true, detail: true, maxDpr: 2 },
];

/** Calibrated so the baked Earth has about 29% land and about 67% cloud cover (checked numerically by tools/fidelity/run.mjs). */
export const CALIBRATION = { sea: 0.575, cloudLo: 0.37, cloudHi: 0.70 };

/** Equatorial flattening (1 - polar/equatorial): Jupiter .0649, Saturn .0980, Earth .0034. Axial tilts in degrees. */
const FLATTENING = { earth: 0.0034, jupiter: 0.0649, saturn: 0.098 };
const TILT_DEG = { earth: 23.44, jupiter: 3.13, saturn: 26.73 };

export class Lab {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
  readonly sun = new THREE.Vector3(-0.78, 0.22, 0.58).normalize();
  planet: PlanetName = 'earth';
  level: Level = LEVELS[1];
  private maps: ProtoMap[] = [];
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private tex: THREE.Texture[] = [];
  private group = new THREE.Group();
  private body: THREE.Mesh | null = null;
  private clouds: THREE.Mesh | null = null;
  private tick: ((dt: number, camDist: number) => void) | null = null;
  readonly programsAtBuild: number[] = [];
  private sky: THREE.Points;
  private uSun = { value: this.sun };
  /** false once a view is pinned with `facing()` (deterministic screenshots) */
  spin = true;
  buildStartedAt = 0;
  firstPixelAt = 0;

  constructor(private readonly r: THREE.WebGLRenderer, private readonly hdr: boolean) {
    this.scene.add(this.group);
    this.sky = this.makeSky();
    this.scene.add(this.sky);
    this.camera.position.set(0, 0.4, 4);
  }

  private makeSky(): THREE.Points {
    const rng = createRng('lab-sky-v1');
    const N = 3500;
    const pos = new Float32Array(N*3), size = new Float32Array(N), col = new Float32Array(N*3);
    for (let i = 0; i < N; i++) {
      const z = rng.next()*2 - 1, th = rng.next()*Math.PI*2, rr = Math.sqrt(1 - z*z);
      pos[i*3] = rr*Math.cos(th)*90; pos[i*3 + 1] = z*90; pos[i*3 + 2] = rr*Math.sin(th)*90;
      const m = Math.pow(rng.next(), 3.2);
      size[i] = 1.1 + m*3;
      const t = rng.next(), br = .3 + .7*m;
      col[i*3] = br*(t < .2 ? 1 : .9); col[i*3 + 1] = br*.92; col[i*3 + 2] = br*(t > .7 ? 1 : .86);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    const m = new THREE.ShaderMaterial({ vertexShader: S.SKY_VERT, fragmentShader: S.SKY_FRAG, uniforms: { uPx: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false; p.renderOrder = -10;
    return p;
  }

  setPixelRatio(v: number) { (this.sky.material as THREE.ShaderMaterial).uniforms.uPx.value = v; }

  clear() {
    this.maps.forEach((m) => m.dispose()); this.maps = [];
    this.mats.forEach((m) => m.dispose()); this.mats = [];
    this.geos.forEach((g) => g.dispose()); this.geos = [];
    this.tex.forEach((t) => t.dispose()); this.tex = [];
    this.group.clear();
    this.group.rotation.set(0, 0, 0);
    this.body = this.clouds = null;
    this.tick = null;
  }

  private sphere(level: Level) {
    const g = new THREE.SphereGeometry(1, level.segs, Math.round(level.segs*.67));
    this.geos.push(g);
    return g;
  }
  private mat<T extends THREE.Material>(m: T): T { this.mats.push(m); return m; }
  private defs(extra: Record<string, number | string> = {}) { return { HDR_OUT: this.hdr ? 1 : 0, ...extra }; }

  build(planet: PlanetName, level: Level) {
    this.clear();
    this.planet = planet; this.level = level;
    this.buildStartedAt = performance.now(); this.firstPixelAt = 0; this.spin = true;
    if (planet === 'earth') this.buildEarth(level);
    else this.buildGas(planet, level);
  }

  private buildEarth(L: Level) {
    const r = this.r;
    const surf = new ProtoMap(r, S.EARTH_SURF_BAKE, { uSea: { value: CALIBRATION.sea }, uOct: { value: L.oct } }, [128, L.surfRes], L.strips);
    const cloud = new ProtoMap(r, S.EARTH_CLOUD_BAKE, { uLo: { value: CALIBRATION.cloudLo }, uHi: { value: CALIBRATION.cloudHi }, uOct: { value: L.oct - 1 } }, [64, L.cloudRes], Math.max(1, L.strips >> 1));
    this.maps.push(surf, cloud);
    const sun = this.uSun;
    const surfU = { uSurf: { value: surf.texture }, uCloud: { value: cloud.texture }, uSun: sun, uSunObj: { value: new THREE.Vector3() }, uDetail: { value: 0 }, uCloudRot: { value: 0 } };
    const body = new THREE.Mesh(this.sphere(L), this.mat(new THREE.ShaderMaterial({
      vertexShader: S.SPHERE_VERT, fragmentShader: S.EARTH_SURFACE, uniforms: surfU,
      defines: this.defs({ RELIEF: L.relief ? 1 : 0, OCEAN: L.ocean ? 1 : 0, NIGHT: L.night ? 1 : 0, CSHADOW: L.cloudShadow ? 1 : 0, SHELL: L.shell ? 1 : 0, DETAIL: L.detail ? 1 : 0, VEIL: L.atmoSteps === 0 ? 1 : 0, VEIL_T: '0.35', VEIL_A: '0.80' }),
    })));
    body.scale.y = 1 - FLATTENING.earth;
    body.visible = false;
    this.group.add(body);
    this.body = body;
    let cloudMat: THREE.ShaderMaterial | null = null;
    if (L.shell) {
      cloudMat = this.mat(new THREE.ShaderMaterial({
        vertexShader: S.SPHERE_VERT, fragmentShader: S.EARTH_CLOUDS, transparent: true, depthWrite: false,
        uniforms: { uCloud: { value: cloud.texture }, uSun: sun, uDetail: surfU.uDetail }, defines: this.defs({ FINE: L.detail ? 1 : 0 }),
      }));
      const c = new THREE.Mesh(this.sphere(L), cloudMat);
      c.scale.setScalar(1.012); c.renderOrder = 1; c.visible = false;
      this.group.add(c);
      this.clouds = c;
    }
    let atmo: THREE.Mesh | null = null;
    if (L.atmoSteps > 0) {
      atmo = new THREE.Mesh(this.sphere(L), this.mat(new THREE.ShaderMaterial({
        vertexShader: S.SPHERE_VERT, fragmentShader: S.ATMOSPHERE,
        uniforms: { uSun: sun, uRa: { value: 1.045 }, uDensity: { value: .8 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        defines: this.defs({ STEPS: L.atmoSteps }),
      })));
      atmo.scale.setScalar(1.045); atmo.renderOrder = 2; atmo.visible = false;
      this.group.add(atmo);
    }
    this.group.rotation.z = -THREE.MathUtils.degToRad(TILT_DEG.earth);
    const tmpQ = new THREE.Quaternion();
    this.tick = (dt, camDist) => {
      if (!surf.ready) surf.step(6);
      else if (!cloud.ready) cloud.step(6);
      else if (!surf.complete) surf.step(L.perFrame);
      else cloud.step(L.perFrame);
      if (surf.ready && cloud.ready) {
        body.visible = true; if (this.clouds) this.clouds.visible = true; if (atmo) atmo.visible = true;
        if (!this.firstPixelAt) this.firstPixelAt = performance.now();
      }
      surfU.uSurf.value = surf.texture; surfU.uCloud.value = cloud.texture;
      if (cloudMat) cloudMat.uniforms.uCloud.value = cloud.texture;
      if (this.spin) { body.rotation.y += dt*0.12; if (this.clouds) this.clouds.rotation.y += dt*0.15; }
      surfU.uCloudRot.value = this.clouds ? this.clouds.rotation.y - body.rotation.y : 0; // painted clouds (no shell) turn with the surface
      body.getWorldQuaternion(tmpQ).invert();
      surfU.uSunObj.value.copy(this.sun).applyQuaternion(tmpQ);
      surfU.uDetail.value = 1 - Math.min(1, Math.max(0, (camDist - 1.5)/2.5));
    };
  }

  private buildGas(planet: 'jupiter' | 'saturn', L: Level) {
    const r = this.r;
    const surf = new ProtoMap(r, planet === 'jupiter' ? S.JUPITER_BAKE : S.SATURN_BAKE, { uOct: { value: L.oct } }, [128, L.surfRes], L.strips);
    this.maps.push(surf);
    const ringTex = planet === 'saturn' ? buildRingProfile() : null;
    if (ringTex) this.tex.push(ringTex);
    const ringN = new THREE.Vector3(0, 1, 0);
    const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    dummy.needsUpdate = true; this.tex.push(dummy);
    const uni = {
      uSurf: { value: surf.texture }, uSun: this.uSun, uDetail: { value: 0 }, uRingN: { value: ringN }, uRing: { value: ringTex ?? dummy }, uRingR: { value: new THREE.Vector2(RING.inner, RING.outer) },
    };
    const body = new THREE.Mesh(this.sphere(L), this.mat(new THREE.ShaderMaterial({
      vertexShader: S.SPHERE_VERT, fragmentShader: S.GAS_SURFACE, uniforms: uni,
      defines: this.defs({ FINE: L.detail ? 1 : 0, RINGSHADOW: planet === 'saturn' && L.ringShadow ? 1 : 0 }),
    })));
    body.scale.y = 1 - FLATTENING[planet];
    body.visible = false;
    this.group.add(body);
    this.body = body;
    let ring: THREE.Mesh | null = null;
    if (planet === 'saturn') {
      const rg = new THREE.RingGeometry(RING.inner, RING.outer, L.segs*2, 1);
      rg.rotateX(-Math.PI/2);
      this.geos.push(rg);
      ring = new THREE.Mesh(rg, this.mat(new THREE.ShaderMaterial({
        vertexShader: S.RING_VERT, fragmentShader: S.RING_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uRing: { value: ringTex }, uSun: this.uSun, uRingN: { value: ringN }, uRingR: uni.uRingR }, defines: this.defs({ FINE: L.ringFine ? 1 : 0 }),
      })));
      ring.renderOrder = 1; ring.visible = false;
      this.group.add(ring);
    }
    this.group.rotation.z = -THREE.MathUtils.degToRad(TILT_DEG[planet]);
    this.tick = (dt, camDist) => {
      surf.step(surf.ready ? L.perFrame : 6);
      if (surf.ready) { body.visible = true; if (ring) ring.visible = true; if (!this.firstPixelAt) this.firstPixelAt = performance.now(); }
      uni.uSurf.value = surf.texture;
      if (this.spin) body.rotation.y += dt*(planet === 'jupiter' ? 0.18 : 0.15);
      ringN.set(0, 1, 0).applyQuaternion(this.group.quaternion);
      uni.uDetail.value = 1 - Math.min(1, Math.max(0, (camDist - 1.5)/2.5));
    };
  }

  update(dt: number, camDist: number) { this.tick?.(dt, camDist); }

  /** Stop the spin and turn the body so object longitude `lon` (radians) faces the lit side (world yaw -0.4); the caller sets the camera yaw to -0.4. */
  facing(lon: number) {
    this.spin = false;
    const a = lon - 1.97;
    if (this.body) this.body.rotation.y = a;
    if (this.clouds) this.clouds.rotation.y = a;
  }

  get ready() { return this.maps.length > 0 && this.maps.every((m) => m.ready); }
  get complete() { return this.maps.length > 0 && this.maps.every((m) => m.complete); }
  get progress() { return this.maps.length ? this.maps.reduce((a, m) => a + m.progress, 0)/this.maps.length : 0; }
  get bakedBytes() { return this.maps.reduce((a, m) => a + m.estimatedBytes, 0); }
  get mapsList() { return this.maps; }
  get bodyMesh() { return this.body; }

  dispose() { this.clear(); (this.sky.material as THREE.Material).dispose(); this.sky.geometry.dispose(); }
}
