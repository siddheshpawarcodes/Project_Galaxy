/**
 * The precomputed atmosphere of one giant (stage 2.2, dev only): the uniforms that describe its layers and the transmittance table that
 * the body shader reads. The table is 256 x 64 half-float texels and is rendered once, when the giant is created (about a tenth of a
 * millisecond of GPU time); it only depends on the parameter set.
 */
import * as THREE from 'three';
import type { GiantParams } from './params';
import { FULLSCREEN_VERT } from './glsl-fluid';
import { ATM_TRANS_FRAG } from './glsl-look';

export interface AtmosphereBundle {
  /** uniforms shared by the table builder and the body shader (same objects, so they stay consistent) */
  uniforms: Record<string, { value: unknown }>;
  trans: THREE.WebGLRenderTarget;
  /** shell thickness in planet radii */
  ha: number;
  dispose(): void;
}

export function buildAtmosphere(r: THREE.WebGLRenderer, p: GiantParams): AtmosphereBundle {
  const a = p.atmosphere, Hs = a.scaleHeightKm / p.radiusKm;
  const uniforms = {
    uKR: { value: new THREE.Vector3(...a.rayleigh).divideScalar(Hs) },
    uKAbs: { value: new THREE.Vector3(...a.absorb).divideScalar(Hs) },
    uKH: { value: a.haze / Hs },
    uHsR: { value: Hs },
    uHsH: { value: Hs },
    uHa: { value: 6 * Hs },
  };
  const trans = new THREE.WebGLRenderTarget(256, 64, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false, generateMipmaps: false });
  const mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: ATM_TRANS_FRAG, uniforms, depthTest: false, depthWrite: false });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; scene.add(m);
  const prev = r.getRenderTarget(), auto = r.autoClear;
  r.autoClear = false; r.setRenderTarget(trans); r.render(scene, cam); r.setRenderTarget(prev); r.autoClear = auto;
  mat.dispose(); geo.dispose();
  return { uniforms, trans, ha: 6 * Hs, dispose: () => trans.dispose() };
}
