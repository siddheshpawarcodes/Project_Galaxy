/** Ring disc of one giant (stage 2.2, dev only): the mesh, the profile textures and the uniforms of `glsl-rings.ts`. */
import * as THREE from 'three';
import type { GiantParams, GiantTier } from './params';
import { RING_FRAG, RING_VERT } from './glsl-rings';
import { buildRingTable, type RingTable } from './rings-data';

export interface RingBundle {
  mesh: THREE.Mesh;
  table: RingTable;
  uniforms: Record<string, { value: unknown }>;
  dispose(): void;
}

export function buildRings(p: GiantParams, tier: GiantTier, sunAngularRadius: number): RingBundle | null {
  const spec = p.rings;
  if (!spec) return null;
  const table = buildRingTable(spec, tier.ringFine ? 8192 : 4096);
  const nW = Math.max(1, spec.waves.length);
  const WA = Array.from({ length: nW }, () => new THREE.Vector4()), WB = Array.from({ length: nW }, () => new THREE.Vector4());
  spec.waves.forEach((w, i) => { WA[i].set(w.r, w.wavelengthKm, w.amp, w.extentKm); WB[i].set(2 + (i * 5) % 4, i * 1.7, 0, 0); });
  const uniforms: Record<string, { value: unknown }> = {
    tRingA: { value: table.a }, tRingB: { value: table.b },
    uCamT: { value: new THREE.Vector3(0, 0, 10) }, uSunT: { value: new THREE.Vector3(1, 0, 0) },
    uRingKm: { value: new THREE.Vector4(spec.innerKm, spec.outerKm, p.radiusKm, 1 - p.flattening) },
    uExposure: { value: 0.8 }, uFade: { value: 1 }, uGain: { value: 2.0 }, uFine: { value: tier.ringFine ? 1 : 0.6 }, uSunAng: { value: sunAngularRadius },
    uWaveA: { value: WA }, uWaveB: { value: WB }, uMinTilt: { value: 0.006 },
  };
  const geo = new THREE.RingGeometry(spec.innerKm / p.radiusKm * 0.996, spec.outerKm / p.radiusKm * 1.004, 256, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: RING_VERT, fragmentShader: RING_FRAG, uniforms, defines: { NWAVE: nW },
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2;
  return { mesh, table, uniforms, dispose: () => { geo.dispose(); mat.dispose(); table.a.dispose(); table.b.dispose(); } };
}
