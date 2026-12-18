# Architecture

How the page and the 3D scene fit together, and why the performance rules in `AGENTS.md` exist.

## Page structure

`app/page.tsx` renders the sections in order; `app/lib/sections.ts` lists the same sections (`SECTIONS`, with the side-dot label) and the
**timeline of every celestial body** (`BODY_KEYS`, see "The journey" below). Header, mission ticker, side dot-nav and the
space canvas sit above/behind the content. Text comes from `app/lib/data.ts`.

Sections, in order: `hero` (Home) · `capabilities` (sideways cards) · `services` (sand panel) · `ignition`, `liftoff`,
`orbit`, `landing`, `mission` (the delivery steps, still part of Services in the dot nav) · `work` (Projects, stacking
cards) · `about` · `contact`.

Chapter sections (Ignition, Liftoff, Orbit, Mission) share `ui/sections/chapter-section.tsx` and
`ui/components/chapter.css`: text on one side, an SVG/code "visual" on the other. Under 980 px wide they stack
(text above visual, one column). Capabilities scroll sideways; Work cards stack on scroll (`lib/hooks/*`).

## The 3D scene (`app/lib/scene/`)

Loaded lazily from `ui/space/space-canvas.tsx` (`import('@/lib/scene')`), so the page paints before Three.js arrives.
If WebGL is missing, a CSS planet is shown. `prefers-reduced-motion` slows the spin and removes comets/shooting stars.

| File | Role |
|---|---|
| `index.ts` | Renderer, camera, render loop, per-body scroll timelines, adaptive resolution, intro fade, launch shake |
| `galaxy.ts` | Home backdrop: a generated spiral galaxy (≈64k stars as points + a procedural haze quad) the camera dives into |
| `planets.ts` | Earth, gas giant (+ rings), Jupiter (+ 4 moons); starts the texture worker. Also exports `atmosphere` and `makePlanet`, which `uranus.ts` reuses |
| `uranus.ts` | Uranus (Contact): shader-only planet plus rings, no map and no worker (see "Uranus" below) |
| `bake.ts` | Self-contained function whose source becomes a Web Worker that paints the Earth/gas/Jupiter maps |
| `mars.ts` | Mars `ShaderMaterial`s: `marsMat` (fully generated surface) and `marsFast` (light, uses the real texture) |
| `nebula.ts` | Full-screen background shader (colour palettes per section); hidden while the galaxy is opaque |
| `debris.ts` | Asteroids (triplanar-textured rock material) and comets |
| `palettes.ts` | Nebula colours per section |
| `state.ts` | `launchFx` — values the launch button writes and the scene reads each frame |
| `math.ts` | Tiny helpers |

### The journey (bodies and timelines)

`BODY_KEYS` in `lib/sections.ts` gives each body (`earth`, `mars`, `gas`, `jupiter`) a list of keys: an anchor
(`section`, `section:start`, `section:end`) and a pose `"x,y,size,spin,light"`. `index.ts` turns anchors into scroll
positions (`measure()`), glides each body between its keys (size in multiples, so a speck grows smoothly into a
planet), and derives visibility from size alone (`alphaForSize`: invisible when tiny, fading out when huge). A tiny
first key = the planet approaches from far away; a huge last key = we fly into it. Home: `galaxy.update()` flies the
camera into the galaxy's core over the first screen (its own tiny perspective, written in the shaders) while Earth grows
out of that spot. On a narrow phone a mid-sized
planet is shown small at the top unless a key supplies a `narrow` pose.

Planet maps (equirectangular, from 3D noise so there is no seam): Earth 1024×512 first, then a sharper 2560×1280 (phones
2048×1024) map set replaces it (colour + clouds + lights + height; the shader turns height into relief shading); gas
giant 512×256; Jupiter 2048×1024 (phones 1024×512) with belts, festoons, vortices and the Great Red Spot.. In development `window.__space.bodies` exposes body state for debugging.

### Uranus (`uranus.ts`)

The fifth body, shown on Contact: it appears from behind Jupiter as Jupiter sweeps past (keys `about:end` → `contact:start`),
then sits at the upper right (phones: small, top centre, via the `narrow` pose) clear of the headline and form.
Unlike the other planets it has **no baked map**: `textures` is empty and `ready()` is always true, so it needs nothing from the worker.

- **Planet:** one fragment shader. Turquoise body, soft belts, cyan-white cloud streaks (noise stretched along the equator and
  warped; a bounded latitude drift so it never smears), brighter polar haze, wide soft terminator. Fine streaks fade in only once the
  planet is big on screen (`fwidth`), like Earth and Jupiter. Colours are deliberately over-saturated because the final
  `1 - exp(-x)` tone-mapping pulls them towards grey; keep the "white" cyan-tinted or the streaks look peach next to the turquoise.
- **Rings:** a flat disc (`RING_GLSL`, shared with the planet shader) with broad zones, banded grooves and a few gaps. Groove patterns fade
  out where they would be smaller than a pixel, and band edges are softened, because phones render without MSAA. The planet shadows the
  rings (as on the gas giant) and the rings shadow the planet (ray towards the sun against the ring plane, in the tilted frame).
- **Tilt:** `ROLL` (turns the rings diagonal) and `TIP` (how open they look). The streaks follow the ring plane because both share the
  planet's equator. It spins backwards (negative spin), as Uranus does.
- **Order in `index.ts`:** new bodies go at the end of the list; the Mars-map swap reads `bodies[1]`.

### Mars surface

NASA/JPL/USGS Viking colour mosaic (`public/textures/mars-color.jpg`, public domain, 3840×1920). It starts loading once the home
screen has faded in. While it loads, `marsMat` draws a generated surface; once ready, and while Mars is out of sight,
the scene swaps to `marsFast` (and pre-compiles it). If Mars is already on screen when the map arrives, the real map is
blended in first.
`marsFast` shares the `uLight`, `uFade`, `uMap` uniform objects with `marsMat`, so the swap is seamless.

### Asteroids

`MeshStandardMaterial` with vertex colours and `onBeforeCompile` **triplanar** texturing (three texture samples
blended by the normal). Ordinary UV mapping pinched into a starburst at the poles of the sphere-based rocks.

### Render loop and resolution

- Hidden tab: the loop is cancelled outright (`visibilitychange`) and restarted cleanly. Visible but idle for 15 s: capped
  at ~24 fps, and those frames are excluded from the adaptive-resolution measurement.

- Frame limiter: skips a rAF if less than ~15 ms since the last render (≈60 fps cap, stops 120 Hz phones doing 2× work).
- `measure()` calls `renderer.setSize` only when width/height/pixel-ratio changed (a resize wipes the canvas) and
  re-renders immediately after a real change.
- Pixel ratio cap: 2 on desktop, 1.5 on coarse-pointer (touch) devices. Antialiasing only when `devicePixelRatio < 1.5`.
- **Adaptive resolution steps down only.** After a 4 s settle, a 45-frame average above 25 ms steps the ratio down by
  0.25 (0.5 if above 45 ms) to a floor of 1, then waits 2.5 s. Stepping up as well used to ping-pong and blank the
  canvas every 2–3 s on phones.
- Shaders of hidden objects are pre-warmed (`renderer.compile`) before the first frame.
- Per-frame CSS variable writes (`--py/--ry/--rx`) go through `setVar()`, which skips unchanged values.

## Performance model (measured)

Measured with a temporary debug handle + `gl.readPixels` timing at 2048×1536 on a software renderer (relative numbers):
full frame 119 ms → 27 ms after the changes. The Mars sphere was ~75 % of the cost (90 ms → ~9 ms with `marsFast`);
the nebula is now the largest piece (~10 ms of ~19 ms). If weak phones still struggle, render the nebula at lower
resolution next. Also removed: every `backdrop-filter` over the canvas (chapter panels, capability cards) and large
`filter: drop-shadow`s; those panels use more opaque backgrounds instead.

## Visual system

- Tokens at the top of `app/globals.css` (`--btn`, `--accent-rgb`, `--mute`, fonts). Fonts via `next/font/google`:
  Orbitron (display), Manrope (body), JetBrains Mono (labels).
- **Buttons** (`components/components.css`): orange glassmorphism — translucent orange gradient over `backdrop-filter:
  blur(18px) saturate(1.9)`, light rim, inset top highlight, `::before` sheen, hover lift, press scale. `.btn.primary`
  is a deeper tint. `@supports not (backdrop-filter)` falls back to a solid orange gradient.
- **Hero text** is wrapped in `.hero-copy` whose `::before` is a dark radial glow so white text stays readable over the
  bright planet; title is white weight 600 with a strong text-shadow.

## Contact form

`ui/sections/contact-form.tsx` calls `sendContactMessage` from `@/lib/actions` (swapped for the static version in
Pages builds, see `AGENTS.md`). Both validate with the zod schema in `lib/definitions.ts` and use a honeypot field
named `company`.

## Universe / Explore (Phase 1 shell built behind `?explore`; Phase 2 stage 2.0 spikes in progress)

An optional "Explore" mode (all planets, dwarf planets, moons, belts, comets and exoplanets, all generated in code) is planned
in [universe-plan.md](universe-plan.md). **Nothing in the Journey imports any of it yet**, and the Journey is unchanged.
What exists after Phase 0:

- `app/lib/universe/` new, self-contained code: `types.ts`, `prng.ts` (seeded, reproducible, no `Math.random`),
  `catalog.ts` (real solar-system data: NASA/JPL values, cross-checked with Kepler's third law by `npm run check:universe`),
  `exo-real.ts` (eight real exoplanet systems from the NASA Exoplanet Archive), `glsl/*` (shared GLSL chunks: noise with a
  float octave count, craters, cube-face directions, lighting, atmosphere, shadows, rings), `platform.ts` (capability probe,
  device classes, step-down-only quality governor, cadence detector) and `spike/bake.ts` (the GPU cube-map bake used to
  measure the design; replaced by the production baker in Phase 2).
- `tools/gpu-bench/`: a browser benchmark of the "bake once, shade cheaply" design (compile times, bake time per cube face,
  per-frame cost baked vs direct, baked-vs-direct correctness, cube-map memory). Dev tool, never deployed. Results and the
  conclusions are in [phase0-results.md](phase0-results.md).
- `tools/parity/`: the Journey parity harness (screenshots at 18 scroll positions x 2 profiles plus a DOM snapshot, with a
  measured noise floor). See [parity.md](parity.md).
- `scripts/check-assets.mjs`: asset-policy guard (AGENTS.md rule 11), run by `prebuild`, so it needs no workflow change.
- Stage 2.0 spikes (dev pages only, never deployed, nothing in the site imports them): `app/lib/universe/proto/*` (fidelity prototype, F4 relief test,
  feasibility benches for volumetric clouds, precomputed atmosphere and GPU fluid, and `proto/tiles.ts`, a tiled-surface renderer), `tools/fidelity/*`, and `tools/gpu-bench/serve.mjs --journey`
  (the real site served with a test module injected). Findings that shape Phase 2: relief is baked as gradients; a quadtree tile layer is needed for close
  inspection; the number of tiles a view needs is set by screen pixels (measured 110 to 250 on the Mac at a strict LOD, so the cache must be about 1.3x that or tiles thrash). See [photographic-realism-assessment.md](photographic-realism-assessment.md).
- Stage 2.1 (dev pages only so far; nothing in the site imports them): `app/lib/universe/surface/engine.ts` (surface engine v1: cube-sphere quadtree tiles with real band-limited mips, a pluggable GLSL
  height source, quality tiers and a frame-time-driven generation budget; test page `/surface`, `tools/fidelity/surface-main.ts`) and `app/lib/universe/data/*` (Natural Earth land as a compact numeric table, `earth-land.ts`
  generated by `tools/data/build-earth-land.mjs`, plus the import-free decoder `earth-land-decode.ts`; checked by `npm run check:earth`). `app/lib/universe/surface/earth.ts` and `earth-look.ts` are the Earth source and its look (climate, atmosphere, clouds); the engine can bake per-texel colour into a second tile array (`bakeGlsl`). See [stage-2-1-earth-land.md](stage-2-1-earth-land.md).
- Stage 2.3 (dev page only, first cut): `app/lib/universe/surface/mars.ts` (`createMarsSource`, `createMarsLook`), view `/surface?only=mars`. See [stage-2-3-mars.md](stage-2-3-mars.md).
- Stage 2.2 (dev page only): `app/lib/universe/giants/*` (cube-sphere fluid bake, atmosphere look, Saturn rings; `createGiant(renderer, params, tier)`), page `/giants`. See [stage-2-2-giants.md](stage-2-2-giants.md).

Phase 1 (2026-12-17, behind `?explore` or the deep link `#explore/<body>`, lazy-loaded; see [explore-phase1.md](explore-phase1.md)):

- `app/lib/universe/engine/` (`explore.ts` own renderer and canvas, floating origin in km, logarithmic depth, Director fly-to;
  `compile.ts` CompileScheduler; `shaders.ts`; `look.ts` placeholder looks), `ephemeris.ts`, `clock.ts`; `app/ui/explore/*` (HUD, overlay, entry button,
  `controller.ts` for the open/close sequence).
- **The Journey is not modified except through `app/lib/scene/control.ts`**: `journeyControl` (`attach`, `pause`, `resume`, `pose`), attached by
  `scene/index.ts`. `pose()` reports the dominant visible planet (id, screen position in NDC, apparent radius); it is read-only.
- **Transition = camera match-cut, not a fade through black**: freeze the Journey's last frame, warm Explore's programs behind it, place the Explore
  camera so the same planet is at the same screen position and size (`setViewOffset`), dissolve the Explore canvas in, glide to the arrival
  view; exit reverses. Explore's canvas is never shown before its programs are compiled.
- Tools: `tools/explore/run-checks.mjs`, `tools/explore/transition-check.mjs` (headless, need a production server on :3100).

Procedural-fidelity prototype (not wired into the site; [procedural-prototype.md](procedural-prototype.md)): `app/lib/universe/proto/` (`shaders.ts`, `maps.ts`
progressive strip baker and ring-profile table, `lab.ts` levels and scene) and `tools/fidelity/` (page, runner). It argues for: bake view-independent layers
once into cube maps (tiny map first, final resolution in strips, texture swap), cheap per-pixel shading, analytic detail octaves faded by
screen-space footprint, effects switched by compile-time defines per tier, and tiers that share the low-frequency world.

Design decisions already taken (details in the plan): one scale ladder from galaxy to surface; one shared clock, sky,
light and set of body objects; surface baked once into an RGBA8 cube map and shaded cheaply; level of detail by a float
octave uniform (never a material swap); quality only steps down.

## Deploy

`.github/workflows/deploy.yml`: checkout → Node 22 → `npm ci` → static `npm run build` with `STATIC_EXPORT=true`,
`NEXT_PUBLIC_BASE_PATH=/<repo name>`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_FORM_ENDPOINT=${{ vars.FORM_ENDPOINT }}` →
upload `out` → `actions/deploy-pages@v4`. One-time setting: repo **Settings → Pages → Source: GitHub Actions**.
Details in [deploy.md](deploy.md).
