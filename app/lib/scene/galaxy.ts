import * as THREE from 'three';

/** Where the bright core of the galaxy photo sits, as a fraction of the image (x from the left, y from the bottom). */
export const GALAXY_CORE = { x: 0.48, y: 0.64 };
const IMAGE_ASPECT = 2048 / 1152;

/**
 * The home screen's backdrop: a spiral galaxy image that fills the screen, then zooms into its glowing core as you
 * scroll, handing over to the first planet. One textured full-screen quad, so it is cheap to draw.
 */
export function createGalaxy(scene: THREE.Scene) {
  let ok = false;
  const tex = new THREE.TextureLoader().load(
    `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/textures/galaxy.jpg`,
    (t) => {
      t.anisotropy = 4;
      t.needsUpdate = true;
      ok = true;
    },
    undefined,
    () => console.warn('Galaxy image could not be loaded; the nebula backdrop is used instead.'),
  );

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex }, uAsp: { value: 1 }, uZoom: { value: 1 }, uAlpha: { value: 0 }, uGlow: { value: 0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uMouse: { value: new THREE.Vector2() },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, .99999, 1.); }`,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uMap; uniform float uAsp, uZoom, uAlpha, uGlow; uniform vec2 uCenter, uMouse;
      void main(){
        float ia = ${IMAGE_ASPECT.toFixed(4)};
        vec2 s = uAsp > ia ? vec2(1., ia/uAsp) : vec2(uAsp/ia, 1.);          // "cover": the image fills the screen
        vec2 uv = (vUv - .5)*s/uZoom + uCenter + uMouse*.008;
        vec3 c = texture2D(uMap, uv).rgb;
        c *= .92;
        vec2 core = (vec2(${GALAXY_CORE.x}, ${GALAXY_CORE.y}) - uCenter - uMouse*.008)*uZoom/s + .5;
        float g = exp(-length((vUv - core)*vec2(uAsp, 1.))*3.2);
        c += vec3(1., .86, .74)*g*uGlow;
        gl_FragColor = vec4(c, uAlpha);
      }`,
    transparent: true, depthWrite: false, depthTest: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -9;
  scene.add(mesh);

  /** `progress` 0 → 1 across the home screen; `fade` is the start-up fade. Returns how opaque the galaxy is. */
  function update(v: { progress: number; el: number; fade: number; aspect: number; mx: number; my: number }) {
    const p = Math.min(Math.max(v.progress, 0), 1);
    const ease = p * p;
    const sway = 1 + 0.012 * Math.sin(v.el * 0.15);
    const u = mat.uniforms;
    u.uAsp.value = v.aspect;
    u.uZoom.value = (1 + 2.3 * ease) * sway;
    u.uCenter.value.set(0.5 + (GALAXY_CORE.x - 0.5) * ease, 0.5 + (GALAXY_CORE.y - 0.5) * ease);
    u.uMouse.value.set(v.mx, -v.my);
    const out = 1 - smoothRange(0.5, 1, p);
    const alpha = ok ? v.fade * out : 0;
    u.uAlpha.value = alpha;
    u.uGlow.value = smoothRange(0.2, 0.75, p) * (1 - smoothRange(0.75, 1, p)) * 0.9 * v.fade;
    mesh.visible = alpha > 0.003;
    return alpha;
  }
  function smoothRange(a: number, b: number, x: number) {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
  }

  return { update, ready: () => ok, texture: tex, mesh };
}
