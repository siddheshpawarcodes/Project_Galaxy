/**
 * Earth as a surface-engine source (stage 2.1c): real continents from the Natural Earth land table, roughened below the data's resolution.
 *
 * The height function reads a signed coast-distance field (km, land positive) built once from the land table at 2048 x 1024 (about 19 km per
 * pixel at the equator, 4 MB as half floats). Bilinear sampling of a distance field puts the coast to within a fraction of a pixel, so the shape is
 * the data's down to about 20 km; below that the coast is displaced by band-limited fractal noise (about 14 km amplitude at 265 km, halving every octave
 * and ending at about 2.5 texels per wavelength), so it stays smooth at orbit and gains fractal detail on descent. Sub-2 km coast needs a vector distance
 * (docs/stage-2-1-earth-land.md) and is not built. Land relief is the placeholder noise terrain until stage 2.1d; sea depth is a shelf and a basin.
 *
 * Orientation: +y north, +x at longitude 0, east is -z (a right-handed globe). Not imported by the Journey.
 */
import * as THREE from 'three';
import { EARTH_LAND_B64 } from '../data/earth-land';
import { coastDistanceKm, decodeLand, rasteriseLand } from '../data/earth-land-decode';
import { NOISE_TERRAIN, type SurfaceSource } from './engine';
import { EARTH_BAKE_GLSL, earthShadeGlsl, type EarthLookOptions } from './earth-look';

export const EARTH_RADIUS = 6371.0088;
const W = 2048, H = 1024;

/** Unit direction of a latitude and longitude in degrees, in the engine's Earth frame. */
export function earthDir(latDeg: number, lonDeg: number, out = new THREE.Vector3()) {
  const la = (latDeg * Math.PI) / 180, lo = (lonDeg * Math.PI) / 180;
  return out.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
}

/** Signed coast distance as a half-float texture, row 0 = north, column 0 = longitude -180. Costs about 200 ms once. */
export function buildCoastTexture(): THREE.DataTexture {
  const dist = coastDistanceKm(rasteriseLand(decodeLand(EARTH_LAND_B64), W, H), W, H);
  const half = new Uint16Array(W * H);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.max(-4000, Math.min(4000, dist[i])));
  const t = new THREE.DataTexture(half, W, H, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

export function createEarthSource(o: EarthLookOptions = {}): SurfaceSource {
  const tCoast = buildCoastTexture();
  return {
    reliefKm: NOISE_TERRAIN.reliefKm,
    uniforms: { tCoast: { value: tCoast } },
    uniformsGlsl: 'uniform sampler2D tCoast;',
    auxGlsl: 'float aux(vec3 p, float h){ return clamp(coastKm(p)/3000., -1., 1.)*.5 + .5; }',
    bakeGlsl: EARTH_BAKE_GLSL,
    shadeGlsl: earthShadeGlsl(o.halfSteps ?? 6, o.cloudBias ?? 0.645),
    elevGlsl: `${NOISE_TERRAIN.elevGlsl.replace('float elev(', 'float elevNoise(')}
float coastKm(vec3 p){ return texture2D(tCoast, vec2(atan(-p.z, p.x)*.15915494 + .5, .5 - asin(clamp(p.y, -1., 1.))*.31830989)).r; }
float elev(vec3 p, float oct){
  float d = coastKm(p), a = 14., f = 24.;
  for (int i = 0; i < 9; i++){ if (float(i) + 1. >= oct) break; d += a*(2.*vnoise(p*f + float(i)*5.3) - 1.); a *= .5; f *= 2.02; }
  float coast = .012*clamp(d/3., -1., 1.);
  if (d < 0.) return .5 + coast - .07*smoothstep(0., 150., -d) - .26*smoothstep(100., 2500., -d);
  float n = elevNoise(p, oct);
  return .5 + coast + .004*smoothstep(0., 40., d) + smoothstep(0., 80., d)*(.02 + .6*max(n - .46, 0.));
}`,
  };
}
