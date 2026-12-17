import * as THREE from 'three';
import { BODY_KEYS, type BodyId, type BodyKey } from '../sections';
import { clamp, smooth } from './math';
import { launchFx } from './state';
import { createMars } from './mars';
import { createNebula } from './nebula';
import { createDebris } from './debris';
import { createGalaxy } from './galaxy';
import { createJupiter, createEarth, createGas, startBaking, type BodyHandle } from './planets';
import { createUranus } from './uranus';
import { journeyControl } from './control';

/** Where a planet is: x, y, size, spin speed, light height. */
interface Pose {
  fx: number;
  fy: number;
  sf: number;
  spin: number;
  ly: number;
}
interface Anchor {
  c: number;
  pose: Pose;
  narrow?: Pose;
}
interface Body {
  id: BodyId;
  handle: BodyHandle;
  spec: BodyKey[];
  keys: Anchor[];
  cur: Pose;
  /** Smoothed 0–1 visibility from size and readiness. */
  alpha: number;
  /** Eases in once the planet's maps have arrived, so a late planet fades in instead of popping. */
  ready: number;
  shown: boolean;
  warmed: boolean;
}

export interface SceneOptions {
  /** Slows the scene right down and turns off comets for people who prefer less motion. */
  reducedMotion: boolean;
}

const parsePose = (s: string): Pose => {
  const [fx, fy, sf, spin, ly] = s.split(',').map(Number);
  return { fx, fy, sf, spin, ly };
};
/** A planet is invisible while a speck far away, fades in as it approaches, and fades out once we are inside it. */
const alphaForSize = (s: number) => smooth(clamp((s - 0.03) / 0.08, 0, 1)) * (1 - smooth(clamp((s - 2.4) / 2, 0, 1)));

/**
 * Starts the whole 3D backdrop on a canvas and returns a function that tears it down again.
 * The journey: a galaxy (home), then Earth, Mars, a ringed gas giant, and Jupiter. Each body
 * has a timeline in `BODY_KEYS` (see `lib/sections.ts`) that is turned into scroll positions from the page layout.
 */
export function createSpaceScene(canvas: HTMLCanvasElement, { reducedMotion }: SceneOptions): () => void {
  const coarse = matchMedia('(pointer: coarse)').matches; // phones and tablets
  const maxDpr = Math.min(window.devicePixelRatio, coarse ? 1.5 : 2);
  // Smoothing the edges (MSAA) is costly and not needed on dense screens, where pixels are already tiny.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 1.5, alpha: false, powerPreference: 'high-performance' });
  let dpr = maxDpr;
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  // Long lens, far camera: keeps a huge planet round instead of stretched at the edges.
  const camera = new THREE.PerspectiveCamera(18, 1, 0.1, 600);
  camera.position.z = 16;
  const LIGHT = new THREE.Vector3(-0.85, 0.3, 0.42).normalize();

  const marsObjects = createMars(scene, LIGHT);
  const { group: marsGroup, tilt: marsTilt, mars, moon, stars, sun, marsMat, marsFast, atmoMat, mapState, loadMap, disposeMap } = marsObjects;
  const nebula = createNebula(scene);
  const galaxy = createGalaxy(scene);
  const debris = createDebris(scene, camera);

  const earth = createEarth(LIGHT), gas = createGas(LIGHT), jupiter = createJupiter(LIGHT), uranus = createUranus(LIGHT);
  const marsHandle: BodyHandle = {
    root: marsGroup,
    textures: [],
    ready: () => true,
    setFade(f) { marsMat.uniforms.uFade.value = f; atmoMat.uniforms.uFade.value = f; },
    tick(dt, el, spin, dy, mx, my) {
      // Slow idle spin, plus the planet turns with your scrolling (and the launch button spins it up).
      mars.rotation.y += (spin * 0.32 + launchFx.boost * 0.1) * dt * 2.2 + dy * 0.0011 * (reducedMotion ? 0.3 : 1);
      marsTilt.rotation.x = my * 0.12;
      marsTilt.rotation.y = mx * 0.1;
      const a = el * 0.18;
      moon.position.set(Math.cos(a) * 1.95, Math.sin(a) * 0.32, Math.sin(a) * 1.95);
      moon.rotation.y = a;
      moon.visible = bodies[1].cur.sf < 1.2;
    },
  };
  const handles: Record<BodyId, BodyHandle> = { earth, mars: marsHandle, gas, jupiter, uranus };
  for (const id of ['earth', 'gas', 'jupiter', 'uranus'] as const) scene.add(handles[id].root);
  // Keep Mars at index 1: the Mars-map swap below reads `bodies[1]`. New bodies go at the end.
  const bodies: Body[] = (['earth', 'mars', 'gas', 'jupiter', 'uranus'] as const).map((id) => {
    const first = parsePose(BODY_KEYS[id][0].pose);
    return { id, handle: handles[id], spec: BODY_KEYS[id], keys: [], cur: { ...first }, alpha: 0, ready: 0, shown: false, warmed: false };
  });

  // Development only: lets you inspect the planets from the browser console (window.__space).
  if (process.env.NODE_ENV !== 'production') (window as unknown as { __space?: unknown }).__space = { bodies };

  // Painting the planet maps happens in a worker; each planet is told when its map is ready.
  const stopBaking = startBaking({
    earth: (m) => earth.load(m),
    earthHi: (m) => { earth.loadHi(m); uploadQueue.push(...earth.textures); },
    gas: (m) => gas.load(m),
    jupiter: (m) => jupiter.load(m),
  });
  const uploadQueue: THREE.Texture[] = [];
  const queued = new Set<BodyId>();

  // Compile every shader now, including things that are hidden until later (comets, asteroids, far planets). Otherwise
  // each one compiles the first time it appears, which shows up as a stutter.
  const warmAll = () => {
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    renderer.compile(scene, camera);
    hidden.forEach((o) => { o.visible = false; });
  };
  warmAll();

  const parEls = [...document.querySelectorAll<HTMLElement>('[data-par]')];
  const heroEl = document.getElementById('hero');

  let W = 1, H = 1, halfH = 1, halfW = 1, narrow = false;
  let sizedW = 0, sizedH = 0, sizedDpr = 0, redrawNow = false;
  function resolveAt(at: string): number {
    const [id, part] = at.split(':');
    const el = document.getElementById(id);
    if (!el) return NaN;
    const top = el.offsetTop, h = el.offsetHeight;
    return part === 'start' ? top + H / 2 : part === 'end' ? top + h - H / 2 : top + h / 2;
  }
  function measure() {
    W = window.innerWidth;
    H = window.innerHeight;
    narrow = W / H < 0.95;
    // Resizing a canvas wipes it, which shows as a flash. So only do it when the size or sharpness really changed.
    if (W !== sizedW || H !== sizedH || dpr !== sizedDpr) {
      sizedW = W; sizedH = H; sizedDpr = dpr;
      renderer.setSize(W, H, false);
      redrawNow = true;
    }
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    halfW = halfH * camera.aspect;
    nebula.setAspect(W / H);
    nebula.measure(H);
    for (const b of bodies) {
      b.keys = b.spec
        .map((k) => {
          const pose = parsePose(k.pose);
          // On a phone, a mid-sized planet sits small at the top so the text below stays readable.
          const small = pose.sf < 0.1 || pose.sf > 1.5;
          const np = k.narrow ? parsePose(k.narrow) : small ? pose : { fx: 0, fy: 0.72, sf: 0.24, spin: pose.spin, ly: pose.ly };
          return { c: resolveAt(k.at), pose, narrow: np };
        })
        .filter((k) => Number.isFinite(k.c))
        .sort((p, q) => p.c - q.c);
    }
    // Resizing a canvas empties it. Draw straight away so the empty canvas is never shown (that was the flicker).
    if (redrawNow && firstFrameT >= 0) renderer.render(scene, camera);
    redrawNow = false;
  }

  /** Where this body should be for the current scroll position. */
  function target(b: Body): Pose | null {
    const ks = b.keys;
    if (!ks.length) return null;
    const y = window.scrollY + H / 2;
    let i = 0;
    while (i < ks.length - 1 && y >= ks[i + 1].c) i++;
    const a = ks[i], c = ks[Math.min(i + 1, ks.length - 1)];
    const raw = a === c ? 0 : clamp((y - a.c) / (c.c - a.c), 0, 1);
    // Mostly hold at each key and travel in the middle; zoom "punches" a little while travelling.
    const t = smooth(clamp((raw - 0.12) / 0.76, 0, 1));
    const A = narrow ? a.narrow! : a.pose, B = narrow ? c.narrow! : c.pose, L = (p: number, q: number) => p + (q - p) * t;
    const punch = 1 + 0.16 * Math.sin(Math.PI * t);
    // Size changes by a lot between keys (a speck to a planet), so glide in multiples rather than in equal steps.
    const sf = A.sf * Math.pow(B.sf / A.sf, t) * punch;
    return { fx: L(A.fx, B.fx), fy: L(A.fy, B.fy), sf, spin: L(A.spin, B.spin), ly: L(A.ly, B.ly) };
  }

  let mx = 0, my = 0, tmx = 0, tmy = 0;
  let last = performance.now(), el = 0;
  let prevY = window.scrollY, lean = 0, accT = 0, accN = 0, settleUntil = performance.now() + 4000; // ignore start-up
  // The intro fade only starts once the first frame has really been drawn (shader compiling can take a while)
  // and the galaxy is ready, so it appears once, already looking right, instead of changing under you.
  const IMAGE_WAIT_MS = 5000;
  let firstFrameT = -1, fadeStartT = -1, mapRequested = false;
  const motion = reducedMotion ? 0.25 : 1;

  const onPointer = (e: PointerEvent) => {
    tmx = (e.clientX / W) * 2 - 1;
    tmy = (e.clientY / H) * 2 - 1;
  };

  // Setting a CSS variable makes the browser restyle everything inside, so only do it when the value changed.
  const lastVar = new WeakMap<HTMLElement, Record<string, string>>();
  function setVar(el: HTMLElement, name: string, value: string) {
    const seen = lastVar.get(el) ?? {};
    if (seen[name] === value) return;
    seen[name] = value;
    lastVar.set(el, seen);
    el.style.setProperty(name, value);
  }

  /** Upload a finished map to the GPU while its planet is still hidden, one per frame so it never causes a hitch. */
  function scheduleUploads(b: Body) {
    if (queued.has(b.id) || !b.handle.ready()) return;
    queued.add(b.id);
    uploadQueue.push(...b.handle.textures);
  }

  let raf = 0;
  let paused = false; // set only by Explore (see control.ts) while its full-screen view is open
  const FRAME_MS = 1000 / 60 - 1.5;
  const IDLE_FRAME_MS = 1000 / 24; // when nobody is interacting, ease off to save battery and heat
  const IDLE_AFTER_MS = 15000;
  let lastInput = performance.now();
  const poke = () => { lastInput = performance.now(); };
  function frame(now: number) {
    // Hold a steady 60 frames a second. On 120 Hz screens an uncapped loop swings between fast and slow, which feels worse.
    const idle = now - lastInput > IDLE_AFTER_MS;
    if (now - last < (idle ? IDLE_FRAME_MS : FRAME_MS)) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dtReal = Math.min((now - last) / 1000, 0.05);
    last = now;
    const dt = dtReal * motion;
    el += dt;
    const k = 1 - Math.exp(-dtReal * 5.2);
    mx += (tmx - mx) * 0.05;
    my += (tmy - my) * 0.05;
    launchFx.boost *= Math.exp(-dtReal * 1.1);

    const scrollY = window.scrollY;
    const dy = scrollY - prevY;
    prevY = scrollY;
    const vel = dy / Math.max(dtReal, 0.001);
    lean += (clamp(vel * 0.00005, -0.22, 0.22) - lean) * 0.08;

    const clock = performance.now();
    if (fadeStartT === -1 && firstFrameT >= 0 && (galaxy.ready() || clock - firstFrameT > IMAGE_WAIT_MS)) fadeStartT = -2; // draw one hidden frame first, then start the fade
    const fade = fadeStartT < 0 ? 0 : smooth(clamp((clock - fadeStartT) / 2800, 0, 1)); // real time, so slow GPUs don't stay dim
    // Once the first screen is showing, start fetching the Mars map and the rest.
    if (fadeStartT >= 0 && !mapRequested) { mapRequested = true; loadMap(); }
    const introScale = 0.95 + 0.05 * fade;

    const tt = now / 1000;
    const sx = Math.sin(tt * 53) * 0.6 + Math.sin(tt * 31 + 1.3) * 0.4, sy = Math.sin(tt * 47 + 2.1) * 0.6 + Math.sin(tt * 29) * 0.4;
    const shakeX = sx * launchFx.shake, shakeY = sy * launchFx.shake; // smooth wobble, not per-frame random noise

    // Each body: ease towards its target pose, work out how visible it is, move it, then let it animate itself.
    let lyW = 0, lyS = 0;
    for (const b of bodies) {
      const tg = target(b);
      if (tg) {
        const cur = b.cur;
        cur.fx += (tg.fx - cur.fx) * k;
        cur.fy += (tg.fy - cur.fy) * k;
        cur.sf = Math.exp(Math.log(cur.sf) + (Math.log(tg.sf) - Math.log(cur.sf)) * k);
        cur.spin += (tg.spin - cur.spin) * k;
        cur.ly += (tg.ly - cur.ly) * k;
      }
      const ready = b.handle.ready();
      b.ready += ((ready ? 1 : 0) - b.ready) * (1 - Math.exp(-dtReal * 2.5));
      b.alpha = alphaForSize(b.cur.sf) * b.ready;
      const show = b.alpha > 0.003;
      b.handle.root.visible = show;
      if (ready) scheduleUploads(b);
      if (!show) { b.shown = false; continue; }
      b.shown = true;
      const { cur } = b;
      // A bigger body is nearer the camera, so overlapping planets are drawn in the right order while we fly through one.
      b.handle.root.position.set(cur.fx * halfW + mx * 0.14 + shakeX, cur.fy * halfH - my * 0.1 + shakeY, Math.min(cur.sf, 5) * 0.05);
      b.handle.root.scale.setScalar(cur.sf * halfH * introScale);
      b.handle.root.rotation.z = lean;
      b.handle.setFade(fade * b.alpha);
      b.handle.tick(dt, el, cur.spin, dy, mx, my);
      lyS += b.alpha * cur.ly;
      lyW += b.alpha;
    }
    // Mars map: swap to the light shader while Mars is out of sight; if it arrives while visible, blend it in.
    const mb = bodies[1];
    if (mapState.ready && mars.material !== marsFast) {
      if (!mb.shown) {
        uploadQueue.push(marsMat.uniforms.uMap.value as THREE.Texture);
        marsMat.uniforms.uMix.value = 1;
        mars.material = marsFast;
        const was = marsGroup.visible;
        marsGroup.visible = true;
        renderer.compile(scene, camera);
        marsGroup.visible = was;
      } else {
        marsMat.uniforms.uMix.value += (1 - marsMat.uniforms.uMix.value) * (1 - Math.exp(-dtReal * 1.2));
        if (marsMat.uniforms.uMix.value > 0.995) mars.material = marsFast;
      }
    }
    const tex = uploadQueue.shift();
    if (tex) renderer.initTexture(tex);

    LIGHT.set(-0.85, lyW > 0 ? lyS / lyW : 0.3, 0.42).normalize();
    sun.position.copy(LIGHT).multiplyScalar(10);

    const sp = scrollY / Math.max(1, document.body.scrollHeight - H);
    stars.rotation.y = el * 0.003 + sp * 1.3;
    stars.rotation.x = sp * 0.7;
    stars.position.y = sp * 18;

    // Home: the galaxy zooms towards its core over the first screen of scrolling.
    const heroH = Math.max(1, heroEl?.offsetHeight ?? H);
    const galaxyAlpha = galaxy.update({ progress: scrollY / (heroH * 0.9), el, fade, aspect: W / H, mx, my, px: renderer.getPixelRatio() * clamp(H / 900, 0.6, 1.5) });
    nebula.mesh.visible = galaxyAlpha < 0.995; // nothing to see behind a fully opaque galaxy
    nebula.update({ y: scrollY + H / 2, el, fade, H, mx, my, narrow });
    debris.update(dt, el, { H, narrow, comets: !reducedMotion });
    renderer.render(scene, camera);
    if (firstFrameT < 0) firstFrameT = performance.now();
    if (fadeStartT === -2) fadeStartT = performance.now();

    // Parallax + tilt on visuals and big numerals.
    for (const p of parEls) {
      const r = p.getBoundingClientRect();
      if (r.bottom < -200 || r.top > H + 200) continue;
      const off = (r.top + r.height / 2 - H / 2) / H;
      setVar(p, '--py', (off * parseFloat(p.dataset.par ?? '0')).toFixed(1) + 'px');
      if (p.classList.contains('vframe')) {
        setVar(p, '--ry', (mx * 5).toFixed(1) + 'deg');
        setVar(p, '--rx', (-my * 4).toFixed(1) + 'deg');
      }
    }

    // Adaptive resolution. Only ever steps DOWN, and waits after each change: moving both ways made it flip back and
    // forth, and every change reallocates the canvas (a hitch plus a visible change of sharpness).
    if (idle) { accT = 0; accN = 0; } // slow idle frames are on purpose, not a sign of a weak device
    if (now > settleUntil && !idle) {
      accT += dtReal;
      accN++;
      if (accN === 45) {
        const avg = accT / accN;
        if (avg > 0.025 && dpr > 1) {
          dpr = Math.max(1, dpr - (avg > 0.045 ? 0.5 : 0.25));
          renderer.setPixelRatio(dpr);
          measure();
          settleUntil = now + 2500;
        }
        accT = 0;
        accN = 0;
      }
    }
    raf = requestAnimationFrame(frame);
  }

  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  window.addEventListener('pointermove', onPointer);
  for (const ev of ['scroll', 'wheel', 'keydown', 'pointerdown', 'touchstart'] as const) window.addEventListener(ev, poke, { passive: true });
  window.addEventListener('pointermove', poke, { passive: true });
  // A tab in the background draws nothing at all: stop the loop outright and pick up cleanly when it is shown again.
  const onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else if (!raf && !paused) {
      last = performance.now();
      lastInput = last;
      settleUntil = last + 1500;
      accT = 0;
      accN = 0;
      raf = requestAnimationFrame(frame);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  // The page can change height after mount (e.g. the sideways-scroll section sizes itself), so re-measure.
  const resizeObserver = new ResizeObserver(measure);
  resizeObserver.observe(document.body);
  const timers = [window.setTimeout(measure, 700), window.setTimeout(measure, 2500)];
  raf = requestAnimationFrame(frame);
  // Explore (a full-screen overlay) can stop this loop while it is open and restart it on exit, exactly like a hidden tab.
  const detachControl = journeyControl.attach({
    pose() {
      let best: Body | null = null;
      for (const b of bodies) {
        if (!b.shown || b.alpha < 0.35 || b.cur.sf < 0.08 || b.cur.sf > 2.2) continue;
        if (!best || b.alpha * b.cur.sf > best.alpha * best.cur.sf) best = b;
      }
      return best ? { id: best.id, fx: best.cur.fx, fy: best.cur.fy, sf: best.cur.sf, alpha: best.alpha } : null;
    },
    pause() {
      paused = true;
      cancelAnimationFrame(raf);
      raf = 0;
    },
    resume() {
      paused = false;
      if (raf || document.hidden) return;
      last = performance.now();
      lastInput = last;
      settleUntil = last + 1500;
      accT = 0;
      accN = 0;
      raf = requestAnimationFrame(frame);
    },
  });

  return () => {
    detachControl();
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVisibility);
    for (const ev of ['scroll', 'wheel', 'keydown', 'pointerdown', 'touchstart', 'pointermove'] as const) window.removeEventListener(ev, poke);
    timers.forEach(clearTimeout);
    resizeObserver.disconnect();
    stopBaking();
    window.removeEventListener('resize', measure);
    window.removeEventListener('load', measure);
    window.removeEventListener('pointermove', onPointer);
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    [earth, gas, jupiter].forEach((p) => p.textures.forEach((t) => t.dispose()));
    galaxy.dispose();
    disposeMap();
    renderer.dispose();
  };
}
