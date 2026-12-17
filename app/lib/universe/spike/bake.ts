import * as THREE from 'three';
import { ALL_CHUNKS, CRATERS_GLSL, CUBE_GLSL, LIGHTING_GLSL, NOISE_GLSL, glsl } from '../glsl';

/**
 * PHASE 0 SPIKE: "bake once, shade cheaply" on the GPU.
 *
 * A body's surface (albedo + height) is a function of a direction on the sphere. It is evaluated once into a cube-map
 * render target by the SAME GLSL that could evaluate it per pixel, one face per frame. This file exists to measure, on real
 * devices, whether that is faster than evaluating per pixel, how long a face takes, how much memory it costs, and whether
 * the result matches the direct evaluation. Phase 2 replaces it with the production `bake.ts` and cache.
 */

/**
 * A representative rocky-planet surface: warped continents, ridged mountains, two crater scales, albedo grain. Its cost is
 * deliberately comparable to a real family's `base` function (about 40 noise lookups at 8 octaves).
 * Returns rgb = albedo, a = height (0..1).
 */
export const SURFACE_GLSL = /* glsl */ `
uniform float uOct;
uniform float uSeed;
vec4 baseSurface(vec3 p, float fw){
  vec3 q = p*1.6 + uSeed;
  float warpA = fbm(q*1.3 + 7.1, min(uOct, 4.));
  vec3 w = q + (warpA - .5)*.9;
  float cont = fbm(w*1.7, uOct);
  float mount = ridged(w*5. + 3., min(uOct, 6.));
  float cr = craters(p, 7., .55, fw) + craters(p, 19., .6, fw)*.7;
  float h = clamp(cont*.75 + mount*.35*smoothstep(.5, .7, cont) + cr*.25, 0., 1.);
  vec3 low = vec3(.18, .14, .11), mid = vec3(.52, .36, .24), high = vec3(.82, .76, .68);
  vec3 col = mix(low, mid, smoothstep(.35, .55, h));
  col = mix(col, high, smoothstep(.6, .85, h));
  col *= .85 + .3*fbm(p*37., min(uOct, 3.));
  return vec4(col, h);
}
`;

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;

/**
 * Benchmark-only: when non-zero, every program gets a different constant compiled into it, so the driver's on-disk shader
 * cache cannot hit and first-use compile time is measured cold (what a first-time visitor pays). 0 = off (default).
 */
let compileSalt = 0;
export function setCompileSalt(n: number): void {
  compileSalt = n;
}
const saltDefines = (): Record<string, number> => (compileSalt ? { BENCH_SALT: compileSalt } : {});
const SALT_GLSL = /* glsl */ `
#ifdef BENCH_SALT
#define SALT_F (float(BENCH_SALT)*1e-12)
#else
#define SALT_F 0.
#endif
`;

export function createBakeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: saltDefines(),
    uniforms: { uFace: { value: 0 }, uFw: { value: 0.004 }, uOct: { value: 8 }, uSeed: { value: 3.7 } },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: glsl(
      'varying vec2 vUv; uniform float uFace; uniform float uFw;',
      SALT_GLSL, NOISE_GLSL, CRATERS_GLSL, CUBE_GLSL, SURFACE_GLSL,
      'void main(){ gl_FragColor = baseSurface(cubeDir(uFace, vUv), uFw) + vec4(SALT_F); }',
    ),
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
}

export interface CubeBakerOptions {
  /** Allocate mip levels (needed so a distant body does not shimmer). */
  mipmaps: boolean;
  /** Three's default: regenerate the whole cube's mips after EVERY face render. Off = once, after the last face. */
  mipsEveryFace?: boolean;
}

export class CubeBaker {
  readonly target: THREE.WebGLCubeRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly empty = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly px = new Uint8Array(4);

  constructor(private readonly renderer: THREE.WebGLRenderer, readonly size: number, private readonly opts: CubeBakerOptions) {
    this.target = new THREE.WebGLCubeRenderTarget(size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: opts.mipmaps,
      minFilter: opts.mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.mat = createBakeMaterial();
    this.mat.uniforms.uFw.value = 2 / size;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    // Allocate the GPU texture (with its mip chain) now; then, unless asked otherwise, stop three regenerating mips per face.
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target, 0);
    renderer.setRenderTarget(prev);
    if (opts.mipmaps && !opts.mipsEveryFace) this.target.texture.generateMipmaps = false;
  }

  get texture(): THREE.CubeTexture {
    return this.target.texture;
  }

  /** Render one face (0..5). Returns nothing; call `sync()` when timing. */
  bakeFace(face: number, octaves: number, seed = 3.7): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget(), prevAuto = r.autoClear;
    this.mat.uniforms.uFace.value = face;
    this.mat.uniforms.uOct.value = octaves;
    this.mat.uniforms.uSeed.value = seed;
    r.autoClear = false;
    r.setRenderTarget(this.target, face);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
  }

  /** Build the mip chain once, after all six faces are rendered (no-op when three already did it per face). */
  finishMips(): void {
    if (!this.opts.mipmaps || this.opts.mipsEveryFace) return;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget(), prevAuto = r.autoClear;
    this.target.texture.generateMipmaps = true;
    r.autoClear = false;
    r.setRenderTarget(this.target, 5);
    r.render(this.empty, this.cam); // draws nothing; three generates the mips when a render into a mipmapped target ends
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
    this.target.texture.generateMipmaps = false;
  }

  /** Block until the GPU has finished everything queued so far (reads one pixel back). Only for measuring. */
  sync(face = 0): void {
    this.renderer.readRenderTargetPixels(this.target, 0, 0, 1, 1, this.px, face);
  }

  /** Approximate GPU memory in bytes (RGBA8, six faces, plus a third more for mips). Arithmetic, not a driver reading. */
  get estimatedBytes(): number {
    return this.size * this.size * 4 * 6 * (this.opts.mipmaps ? 4 / 3 : 1);
  }

  dispose(): void {
    this.target.dispose();
    this.quad.geometry.dispose();
    this.mat.dispose();
  }
}

export interface SphereOptions {
  baked?: THREE.CubeTexture | null;
  octaves: number;
  bump?: number;
}

/** The planet as drawn every frame. `baked` set: sample the cube map. Otherwise evaluate `baseSurface` per pixel. */
export function createSphereMaterial({ baked, octaves, bump = 0.6 }: SphereOptions): THREE.ShaderMaterial {
  const isBaked = !!baked;
  return new THREE.ShaderMaterial({
    defines: { ...(isBaked ? { BAKED: 1 } : {}), ...saltDefines() },
    uniforms: {
      uBake: { value: baked ?? null }, uLightV: { value: new THREE.Vector3(-0.6, 0.3, 0.74) }, uBump: { value: bump }, uOct: { value: octaves }, uSeed: { value: 3.7 },
      /** Test hooks: force the per-pixel footprint used by the direct path (so it matches the bake), and output raw albedo / height. */
      uFwForce: { value: 0 }, uDebug: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos; varying vec3 vView; varying vec3 vNv;
      void main(){
        vPos = position;
        vec4 mv = modelViewMatrix*vec4(position, 1.);
        vView = mv.xyz;
        vNv = normalize(normalMatrix*normal);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: glsl(
      'varying vec3 vPos; varying vec3 vView; varying vec3 vNv; uniform vec3 uLightV; uniform float uBump; uniform float uFwForce; uniform float uDebug;',
      '#ifdef BAKED\nuniform samplerCube uBake;\n#endif',
      SALT_GLSL, NOISE_GLSL, CRATERS_GLSL, LIGHTING_GLSL, SURFACE_GLSL,
      /* glsl */ `
      void main(){
        vec3 n = normalize(vPos);
        #ifdef BAKED
          vec4 s = textureCube(uBake, n);
        #else
          vec4 s = baseSurface(n, uFwForce > 0. ? uFwForce : length(fwidth(n)));
        #endif
        if (uDebug > .5){ gl_FragColor = vec4(uDebug > 1.5 ? vec3(s.a) : s.rgb, 1.); return; }
        vec3 N = normalize(vNv);
        vec3 Nb = bumpNormal(vView, N, s.a, uBump*40.);
        vec3 L = normalize(uLightV);
        float lit = terminator(dot(N, L), .05)*wrapDiffuse(dot(Nb, L), .1);
        vec3 col = tonemap(s.rgb*(lit*1.6 + .02));
        gl_FragColor = vec4(dither(col, gl_FragCoord.xy) + SALT_F, 1.);
      }`,
    ),
  });
}

/** Compiles every chunk in the library (including the ones the spike does not otherwise use) so a bad chunk shows up on a device. */
export function createSmokeMaterial(): THREE.ShaderMaterial {
  const occ = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(1, 0, 0, 0.2), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)];
  return new THREE.ShaderMaterial({
    defines: saltDefines(),
    uniforms: { uOcc: { value: occ } },
    vertexShader: /* glsl */ `varying vec3 vPos; varying vec2 vUv; void main(){ vPos = position; vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`,
    fragmentShader: glsl(
      'varying vec3 vPos; varying vec2 vUv; uniform vec4 uOcc[4];',
      SALT_GLSL,
      ALL_CHUNKS,
      /* glsl */ `
      void main(){
        vec3 p = normalize(vPos);
        float v = fbm(p, 4.5) + ridged(p, 3.) + craters(p, 8., .5, .001) + voronoi(p*4.).y + vnoise(p);
        vec3 wp = warp(p, .3, 3.);
        vec3 d = cubeDir(2., vUv);
        vec2 ll = sphereLatLon(p);
        float t = terminator(p.x, .1) + wrapDiffuse(p.y, .3);
        vec3 nb = bumpNormal(p, p, v, .1);
        vec3 atm = atmosphereColor(p.z, p.x, vec3(.3, .5, 1.), 1.);
        float sh = occludedLight(p, normalize(vec3(1., .5, .2)), uOcc);
        float rd = ringDensity(length(p.xy)*2., 1.2, 2.4, 3., .5, .5);
        vec3 c = tonemap(vec3(v*.1 + t*.1 + sh*.1 + rd*.1)) + nb*.01 + atm*.1 + wp*.01 + d*.01 + ll.x*.01;
        gl_FragColor = vec4(dither(c, gl_FragCoord.xy) + SALT_F, 1.);
      }`,
    ),
  });
}
