/**
 * Explore controller (Phase 1): builds the full-screen overlay, runs the Journey -> Explore -> Journey transition and owns
 * the HUD. Plain DOM on purpose (no React): the HUD updates every frame and must not allocate or re-render.
 *
 * Contract with the Journey (it is never changed, only paused):
 *  - On open the Journey's loop is paused (`journeyControl.pause()`); on close it is resumed. Its canvas, its scroll position
 *    and the page itself are untouched, so closing returns to exactly where the visitor was.
 *  - While open, everything else in <body> is `inert` (no focus, no clicks, no screen reader) and the overlay swallows wheel,
 *    touch and navigation keys, so the page cannot scroll behind it.
 *  - The transition is a camera match-cut, not a fade through black. The Journey freezes on its last frame (so nothing visibly
 *    animates and shader compiles are free to run behind it: that is the "safe window" the compile scheduler relies on). Explore's
 *    camera is then placed so the Journey's planet appears at the same screen position and size, the new canvas dissolves in over
 *    the frozen frame, and the camera glides on from that picture. Leaving reverses it: the camera flies back to the Journey's
 *    picture, the Journey resumes under it, and the Explore canvas dissolves away. A deep link (no Journey picture to match) just
 *    dissolves in.
 */
import './explore.css';
import { journeyControl } from '@/lib/scene/control';
import { getBody } from '@/lib/universe/catalog';
import { SPEED_STEPS } from '@/lib/universe/clock';
import { createExplore, formatDistance, type ExploreHandle, type HudLabel, type HudState } from '@/lib/universe/engine/explore';

const DOCK = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'] as const;

/** Which world the visitor was looking at in the Journey decides where Explore starts. */
const SECTION_TO_BODY: Record<string, string> = {
  hero: 'earth', capabilities: 'earth', services: 'mars', ignition: 'mars', liftoff: 'mars', orbit: 'mars', landing: 'mars', mission: 'mars',
  work: 'saturn', about: 'jupiter', contact: 'uranus',
};

/** The Journey's body ids mapped to Explore's (the violet ringed giant is Saturn until it gets its own identity). */
const JOURNEY_TO_BODY: Record<string, string> = { earth: 'earth', mars: 'mars', gas: 'saturn', jupiter: 'jupiter', uranus: 'uranus' };

export function bodyForCurrentSection(): string {
  const mid = window.innerHeight * 0.5;
  for (const s of document.querySelectorAll<HTMLElement>('main section[id]')) {
    const r = s.getBoundingClientRect();
    if (r.top <= mid && r.bottom > mid) return SECTION_TO_BODY[s.id] ?? 'earth';
  }
  return 'earth';
}

export interface ExploreSession {
  handle: ExploreHandle;
  close(): Promise<void>;
}

let active: ExploreSession | null = null;
let opening = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;

export interface OpenOptions {
  /** Body to start on; defaults to the one that matches the Journey section in view. */
  body?: string;
  debug?: boolean;
}

export async function openExplore(options: OpenOptions = {}): Promise<ExploreSession | null> {
  if (active) return active;
  if (opening) return null;
  opening = true;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opener = document.activeElement as HTMLElement | null;
  // The Journey's own picture, if a planet is clearly on screen: Explore starts from exactly that framing.
  const jp = options.body ? null : journeyControl.pose();
  const mappedId = jp ? JOURNEY_TO_BODY[jp.id] : undefined;
  const matched = jp && mappedId ? { id: mappedId, fx: jp.fx, fy: jp.fy, sf: jp.sf } : null;
  const startBody = matched ? matched.id : options.body && DOCK.includes(options.body as (typeof DOCK)[number]) ? options.body : bodyForCurrentSection();
  const scrollY0 = window.scrollY;

  /* ----- DOM ----- */
  const root = el('div', 'xp');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Explore the solar system');
  const canvas = el('canvas', 'xp-canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Interactive solar system. Arrow keys orbit, plus and minus zoom, number keys fly to a body.');
  const labelsBox = el('div', 'xp-labels');
  labelsBox.setAttribute('aria-hidden', 'true');
  const labelEls = new Map<string, HTMLElement>();

  const top = el('div', 'xp-top');
  const title = el('div', 'xp-title');
  title.append(el('div', 'k', 'Explore'));
  const h2 = el('h2');
  h2.setAttribute('aria-live', 'polite');
  const blurb = el('p');
  const stats = el('div', 'xp-stats');
  const stDist = el('span'), stSun = el('span'), stLight = el('span'), stScale = el('span');
  stats.append(stDist, stSun, stLight, stScale);
  title.append(h2, blurb, stats);
  const exit = el('button', 'btn sm xp-x', 'Back to site');
  exit.type = 'button';
  top.append(title, exit);

  const bottom = el('div', 'xp-bottom');
  const dock = el('div', 'xp-dock');
  dock.setAttribute('role', 'group');
  dock.setAttribute('aria-label', 'Fly to');
  const chips = new Map<string, HTMLButtonElement>();
  for (const id of DOCK) {
    const b = el('button', 'xp-chip', getBody(id).name);
    b.type = 'button';
    b.dataset.id = id;
    dock.append(b);
    chips.set(id, b);
  }
  const overviewChip = el('button', 'xp-chip', 'Overview');
  overviewChip.type = 'button';
  overviewChip.dataset.id = 'overview';
  dock.prepend(overviewChip);

  const row = el('div', 'xp-row');
  const time = el('div', 'xp-time');
  time.setAttribute('role', 'group');
  time.setAttribute('aria-label', 'Time');
  const dateEl = el('span', 'xp-date');
  time.append(dateEl);
  const speedBtns: HTMLButtonElement[] = [];
  for (const s of SPEED_STEPS) {
    const b = el('button', 'xp-chip', s.label);
    b.type = 'button';
    b.dataset.speed = String(s.value);
    b.setAttribute('aria-pressed', 'false');
    time.append(b);
    speedBtns.push(b);
  }
  const nowBtn = el('button', 'xp-chip', 'Now');
  nowBtn.type = 'button';
  time.append(nowBtn);
  const hint = el('div', 'xp-hint', 'Drag to orbit · scroll or pinch to zoom · click a body to fly there · Esc to leave');
  row.append(time, hint);
  bottom.append(dock, row);

  const prep = el('div', 'xp-prep');
  prep.setAttribute('role', 'status');
  const debugEl = options.debug ? el('div', 'xp-debug') : null;

  root.append(canvas, labelsBox, top, bottom, prep);
  if (debugEl) root.append(debugEl);
  document.body.append(root);

  /* ----- page lock ----- */
  const inerted: Element[] = [];
  for (const c of Array.from(document.body.children)) {
    if (c === root || c.hasAttribute('inert')) continue;
    c.setAttribute('inert', '');
    inerted.push(c);
  }
  // Elements added to <body> later (route announcer, portals) must be inert too while the overlay is open.
  const inertObserver = new MutationObserver((muts) => {
    for (const m of muts) {
      m.addedNodes.forEach((n) => {
        if (n instanceof Element && n !== root && !n.classList.contains('xp-veil') && !n.hasAttribute('inert')) { n.setAttribute('inert', ''); inerted.push(n); }
      });
    }
  });
  inertObserver.observe(document.body, { childList: true });
  const prevRestoration = history.scrollRestoration;
  history.scrollRestoration = 'manual';
  const prevOverscroll = document.documentElement.style.overscrollBehavior;
  document.documentElement.style.overscrollBehavior = 'none';

  /* ----- labels ----- */
  const labelFor = (l: HudLabel) => {
    let e = labelEls.get(l.id);
    if (!e) {
      e = el('div', 'xp-label', l.name);
      labelsBox.append(e);
      labelEls.set(l.id, e);
    }
    return e;
  };

  /* ----- state shown in the HUD ----- */
  let lastDebug = 0;
  let shownFocus = '';
  let shownDist = '', shownSun = '', shownLight = '', shownScale = '', shownDate = '', shownSpeed = -1, shownPrep: string | null = '__';
  let handle!: ExploreHandle;
  let closing = false;
  let pushed = false;

  const onHud = (s: HudState, labels: HudLabel[]) => {
    if (s.focusId !== shownFocus) {
      shownFocus = s.focusId;
      const d = getBody(s.focusId);
      h2.textContent = d.name;
      blurb.textContent = d.signature;
      chips.forEach((c, id) => (id === s.focusId ? c.setAttribute('aria-current', 'true') : c.removeAttribute('aria-current')));
      if (pushed && !closing) history.replaceState(history.state, '', `#explore/${s.focusId}`);
    }
    const dist = `Distance ${formatDistance(s.distKm)}`;
    if (dist !== shownDist) stDist.textContent = shownDist = dist;
    const sun = s.sunAU === null ? 'The star at the centre' : `${s.sunAU.toFixed(2)} AU from the Sun`;
    if (sun !== shownSun) stSun.textContent = shownSun = sun;
    const light = s.lightSeconds === null ? '' : s.lightSeconds < 3600 ? `Light takes ${(s.lightSeconds / 60).toFixed(1)} min` : `Light takes ${(s.lightSeconds / 3600).toFixed(1)} h`;
    if (light !== shownLight) stLight.textContent = shownLight = light;
    const scale = s.rung === 'body' ? 'Scale: world' : 'Scale: solar system';
    if (scale !== shownScale) stScale.textContent = shownScale = scale;
    const date = fmtDate(s.date);
    if (date !== shownDate) dateEl.textContent = shownDate = date;
    if (s.speed !== shownSpeed) {
      shownSpeed = s.speed;
      speedBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s.speed)));
    }
    if (s.preparing !== shownPrep) {
      shownPrep = s.preparing;
      prep.textContent = s.preparing ? `Preparing ${s.preparing}` : '';
      prep.classList.toggle('on', !!s.preparing);
    }
    for (const l of labels) {
      const e = labelFor(l);
      const show = l.visible && !(l.focus && l.r > 70) && l.r < 900;
      e.classList.toggle('on', show);
      e.classList.toggle('focus', l.focus);
      if (show) e.style.transform = `translate3d(${(l.x + 16).toFixed(1)}px,${(l.y - 7).toFixed(1)}px,0)`;
    }
    if (debugEl && handle && performance.now() - lastDebug > 250) {
      lastDebug = performance.now();
      const st = handle.stats();
      debugEl.textContent = [
        `fps ${s.fps}  tier ${st.tier}  dpr ${st.dpr}`,
        `frame p50 ${st.p50}  p95 ${st.p95}  max ${st.max} ms`,
        `>25 ms ${st.over25}  >50 ms ${st.over50}  steps down ${st.stepDowns}`,
        `compile ${st.parallelCompile ? 'parallel' : 'sync'}: ${st.ledger.length} programs, worst visible ${st.worstVisibleStallMs.toFixed(1)} ms, while moving ${st.compileWhileMoving}`,
        `calls ${st.drawCalls}  tris ${st.triangles}  programs ${st.programs}`,
      ].join('\n');
    }
  };

  /* ----- engine ----- */
  journeyControl.pause();
  // Let the freeze paint before the heavy synchronous work starts.
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  try {
    handle = createExplore({ canvas, reducedMotion: reduced, onHud });
  } catch (err) {
    // No WebGL: put everything back and leave the Journey as it was.
    teardownDom();
    journeyControl.resume();
    opening = false;
    console.warn('Explore could not start', err);
    return null;
  }

  function teardownDom() {
    inertObserver.disconnect();
    root.remove();
    inerted.forEach((c) => c.removeAttribute('inert'));
    history.scrollRestoration = prevRestoration;
    document.documentElement.style.overscrollBehavior = prevOverscroll;
  }

  /* ----- input ----- */
  const fly = (id: string) => {
    if (id === 'overview') void handle.overview();
    else void handle.flyTo(id);
  };
  dock.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.id) fly(b.dataset.id);
    handle.poke();
  });
  time.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b === nowBtn) { handle.resetToNow(); handle.setSpeed(1); } else if (b.dataset.speed) handle.setSpeed(Number(b.dataset.speed));
  });
  exit.addEventListener('click', () => void session.close());
  canvas.addEventListener('dblclick', () => handle.poke());

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let used = true;
    if (k === 'Escape') void session.close();
    else if (k === 'ArrowLeft') handle.orbit(-0.12, 0);
    else if (k === 'ArrowRight') handle.orbit(0.12, 0);
    else if (k === 'ArrowUp') handle.orbit(0, 0.1);
    else if (k === 'ArrowDown') handle.orbit(0, -0.1);
    else if (k === '+' || k === '=') handle.zoom(0.8);
    else if (k === '-' || k === '_') handle.zoom(1.25);
    else if (k === '0') fly('overview');
    else if (k >= '1' && k <= '9') fly(DOCK[Number(k) - 1]);
    else if (k === ' ' && (document.activeElement === canvas || document.activeElement === document.body)) handle.setSpeed(handle.clock.speed === 0 ? 1 : 0);
    else used = false;
    if (used) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => handle.resize();
  window.addEventListener('resize', onResize);
  const onPop = () => { if (!closing) { pushed = false; void session.close(); } };
  window.addEventListener('popstate', onPop);
  const stopScroll = (e: Event) => { if (e.target === root || root.contains(e.target as Node)) e.preventDefault(); };
  root.addEventListener('wheel', stopScroll, { passive: false });
  root.addEventListener('touchmove', stopScroll, { passive: false });

  /* ----- session ----- */
  const session: ExploreSession = {
    handle,
    async close() {
      if (closing) return;
      closing = true;
      root.classList.remove('live');
      prep.classList.remove('on');
      // Camera back to the Journey's picture (same screen position and size), then the Journey resumes under it and we dissolve.
      const back = journeyControl.pose();
      const backId = back ? JOURNEY_TO_BODY[back.id] : undefined;
      const target = back && backId ? { id: backId, fx: back.fx, fy: back.fy, sf: back.sf } : matched;
      if (handle.isFlying()) {
        handle.skipFlight();
        while (handle.isFlying()) await new Promise<void>((r) => setTimeout(r, 40));
      }
      if (target) await handle.flyToMatched(target);
      (window as unknown as { __exploreExitScreen?: unknown }).__exploreExitScreen = { target, screen: handle.focusScreen() };
      journeyControl.resume();
      await new Promise<void>((r) => setTimeout(r, 120)); // let the Journey draw a frame under the canvas before it dissolves
      canvas.classList.remove('xp-on');
      await new Promise<void>((r) => setTimeout(r, reduced ? 30 : 560));
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('popstate', onPop);
      handle.dispose();
      teardownDom();
      if (Math.abs(window.scrollY - scrollY0) > 0.5) window.scrollTo({ top: scrollY0, behavior: 'instant' as ScrollBehavior });
      if (pushed && /^#explore/.test(location.hash)) {
        pushed = false;
        history.back();
      }
      active = null;
      opener?.focus?.({ preventScroll: true });
      delete (window as unknown as { __explore?: unknown }).__explore;
    },
  };
  active = session;
  opening = false;

  if (options.debug) (window as unknown as { __explore?: unknown }).__explore = { handle, session };

  // Behind the frozen Journey frame (nothing is animating): compile the core programs one per frame, then place the camera.
  const tWarm = performance.now();
  await handle.warmCore(() => {
    // Only say something if it takes noticeably long; normally the dissolve starts within a few hundred milliseconds.
    if (performance.now() - tWarm > 700) { prep.textContent = 'Entering the solar system'; prep.classList.add('on'); }
  });
  if (startBody === 'saturn') await handle.scheduler.ensure(['ring'], { moving: false, visible: false });
  prep.classList.remove('on');
  if (matched) handle.beginMatched(matched);
  else handle.placeOverview();
  handle.start();
  history.pushState({ xp: 1 }, '', `#explore/${startBody}`);
  pushed = true;
  (window as unknown as { __exploreWarmMs?: number }).__exploreWarmMs = Math.round(performance.now() - tWarm);
  (window as unknown as { __exploreMatch?: unknown }).__exploreMatch = matched;

  // Dissolve in over the frozen frame, then glide on from the matched picture to the world's own view; the HUD arrives last.
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  (window as unknown as { __exploreMatchScreen?: unknown }).__exploreMatchScreen = handle.focusScreen();
  canvas.classList.add('xp-on');
  canvas.focus({ preventScroll: true });
  setTimeout(() => void handle.flyTo(startBody), matched && !reduced ? 160 : 0);
  setTimeout(() => root.classList.add('live'), reduced ? 30 : 420);
  return session;
}

export function isExploreOpen() {
  return !!active || opening;
}
