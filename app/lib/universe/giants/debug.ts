/**
 * Debug projections of a baked gas giant (dev only): the albedo cube as an equirectangular map and as azimuthal pole views, drawn
 * straight to the canvas without lighting. The pole views are the proof that the solver has no polar distortion: a regular hexagon or a
 * ring of round cyclones around the pole must look regular and round in them.
 */
import * as THREE from 'three';
import { EA_GLSL, FULLSCREEN_VERT } from './glsl-fluid';

const FRAG = /* glsl */ `precision highp float; precision highp samplerCube; varying vec2 vUv;
uniform samplerCube tAlb; uniform float uMode; uniform float uSpan; uniform float uAspect; uniform float uShow; uniform float uScale;
${EA_GLSL}
void main(){
  vec3 p;
  if (uMode < .5){ // equirectangular, east to the right, north up
    float lon = (vUv.x*2. - 1.)*PI, lat = (vUv.y - .5)*PI;
    p = vec3(cos(lat)*cos(lon), sin(lat), -cos(lat)*sin(lon));
  } else { // azimuthal equidistant from the pole, uSpan = colatitude at the edge of the picture (radians); north from +y, south from -y
    vec2 q = (vUv*2. - 1.); q.x *= uAspect;
    float r = length(q);
    if (r > 1.){ gl_FragColor = vec4(0., 0., 0., 1.); return; }
    float th = r*uSpan, s = sin(th);
    vec2 d = r > 1e-5 ? q/r : vec2(0.);
    if (uMode < 1.5) p = vec3(d.x*s, cos(th), -d.y*s);       // north: x to the right, -z up  (east runs counter-clockwise)
    else p = vec3(d.x*s, -cos(th), d.y*s);                    // south
  }
  vec4 t = textureCube(tAlb, eaLookup(p));
  if (uShow < .5){ gl_FragColor = vec4(t.rgb, 1.); return; }
  if (uShow < 1.5){ float v = t.r*uScale; gl_FragColor = vec4(max(v, 0.), max(v, 0.)*.2 + max(-v, 0.)*.2, max(-v, 0.), 1.); return; } // signed scalar: red +, blue -
  float m = length(t.xyz)*uScale; gl_FragColor = vec4(m, m*m, m*m*m, 1.); // speed
}`;

export class MapView {
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  constructor(private readonly r: THREE.WebGLRenderer) {
    this.mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: FRAG, uniforms: { tAlb: { value: null }, uMode: { value: 0 }, uSpan: { value: 0.8 }, uAspect: { value: 1 }, uShow: { value: 0 }, uScale: { value: 1 } }, depthTest: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    m.frustumCulled = false;
    this.scene.add(m);
  }
  /** mode 0 = equirectangular, 1 = north pole, 2 = south pole. Draws to the current canvas at its current size. */
  draw(albedo: THREE.Texture, mode: 0 | 1 | 2, spanDeg = 45, aspect = 1, show: 0 | 1 | 2 = 0, scale = 1) {
    this.mat.uniforms.uShow.value = show; this.mat.uniforms.uScale.value = scale;
    this.mat.uniforms.tAlb.value = albedo; this.mat.uniforms.uMode.value = mode; this.mat.uniforms.uSpan.value = (spanDeg * Math.PI) / 180; this.mat.uniforms.uAspect.value = aspect;
    this.r.setRenderTarget(null); this.r.render(this.scene, this.cam);
  }
  dispose() { this.mat.dispose(); }
}

/** JS twin of `eaDir` in GLSL: direction of the centre of texel (i, j) on a face of an n x n equiangular cube map (j counted from the bottom row of the render target). */
export function eaDirJS(face: number, i: number, j: number, n: number): [number, number, number] {
  const sc = Math.tan(((2 * (i + 0.5)) / n - 1) * Math.PI / 4), tc = Math.tan(((2 * (j + 0.5)) / n - 1) * Math.PI / 4);
  let d: [number, number, number];
  switch (face) {
    case 0: d = [1, -tc, -sc]; break;
    case 1: d = [-1, -tc, sc]; break;
    case 2: d = [sc, 1, tc]; break;
    case 3: d = [sc, -1, -tc]; break;
    case 4: d = [sc, -tc, 1]; break;
    default: d = [-sc, -tc, -1];
  }
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/** Solid-angle weight of a texel of the equiangular layout (relative; sums to 4 pi / (6 n^2) times the mean). */
export function eaTexelArea(face: number, i: number, j: number, n: number): number {
  const x = Math.tan(((2 * (i + 0.5)) / n - 1) * Math.PI / 4), y = Math.tan(((2 * (j + 0.5)) / n - 1) * Math.PI / 4);
  return ((1 + x * x) * (1 + y * y)) / Math.pow(1 + x * x + y * y, 1.5) * (Math.PI / 2 / n) ** 2;
}
