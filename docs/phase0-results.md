# Phase 0 results: foundations and safety nets

Date: 2026-12-17. Status: **built and measured on a desktop GPU, a software renderer, the iOS Simulator and one real Android
phone; no iPhone or iPad yet** (see "Not tested"). Phase 1 has **not** been started and waits for the owner's approval.

All numbers below are measured, not estimated. Raw result files are kept outside the repo; the tools that produced them are in
`tools/gpu-bench/` (re-runnable, see its header comments) and `tools/parity/`.

## 1. What was built

| Item | Where | Status |
|---|---|---|
| Real solar-system data (Sun, 8 planets, 5 dwarfs, 8 core + 6 optional moons, 3 comets, 3 belts) | `app/lib/universe/catalog.ts` | 253 cross-checks pass (`npm run check:universe`); every period is within 0.7% of Kepler's third law |
| 8 real exoplanet systems (NASA Exoplanet Archive values) | `app/lib/universe/exo-real.ts` | periods agree with Kepler's third law within 4% (worst WASP-12 b, -3.9%: the archive's orbit and star mass come from different papers) |
| Seeded PRNG (no `Math.random`) | `prng.ts` | done |
| Shared GLSL chunk library (noise with float octaves, craters, cube dirs, lighting, atmosphere, shadows, rings) | `glsl/*` | compiles with **0 errors** on every GPU/compiler tested |
| Capability probe, device classes, step-down-only governor, cadence detector | `platform.ts` | built; tier numbers still **provisional** (see 4) |
| GPU cube-map bake spike | `spike/bake.ts` | measured (section 2) |
| Benchmark tool | `tools/gpu-bench/` | runs on any WebGL2 browser |
| Journey parity harness | `tools/parity/`, [parity.md](parity.md) | baseline stored, noise floor measured, negative-tested |
| Asset-policy guard (AGENTS.md rule 11) | `scripts/check-assets.mjs`, runs before every build | negative-tested |
| Docs | `universe-plan.md`, `parity.md`, this file, AGENTS.md rule 11, architecture.md section | done |

**The Journey is unchanged**: no file under `app/` outside the new `app/lib/universe/` folder was modified; the production JS
is byte-for-byte the same size and the same content-hashed file names as the baseline build (17 chunks, 1,385,103 bytes raw;
`/` is 2.75 kB, First Load JS 106 kB); and the parity check of the new build against the baseline passed (section 3).

## 2. GPU-bake measurements

Design under test: render a body's surface (albedo + height) once into an RGBA8 cube map by GLSL, then shade the sphere by sampling
it, instead of evaluating the noise per pixel every frame. Test surface: warped continents, ridged mountains, two crater layers.
Timing is wall-clock with a forced GPU sync (one-pixel read-back). GPU timer queries were tried and rejected (finding F5).

Environments actually run (nothing else):

| Label | What it is | What it proves | What it does not |
|---|---|---|---|
| Mac GPU | Intel Core i7 laptop, Iris Plus Graphics, headless Chrome 159 (ANGLE/Metal), 1280x800 buffer | real GPU numbers on an integrated GPU | phone GPUs |
| Software | same Chrome, SwiftShader (CPU), 640x400 | a different shader compiler; the no-GPU worst case | any real device |
| iOS Simulator | iPhone 17 Pro simulator, **Safari 26.5**, 804x1428 buffer, headless (no window). It runs on the Mac's GPU | Safari's WebGL API support, limits and **shader compile behaviour**; correctness | iPhone GPU speed or memory |
| **Android phone** | **Motorola Edge 50 Pro** (Qualcomm Adreno 720, Android 16, Chrome 159, ANGLE over OpenGL ES 3.2), over USB, 866x1692 buffer (device pixel ratio 2.8), 60 Hz, cold compile, 36 degrees C throughout | **real phone GPU speed**, compile time, correctness | other phones (this is a mid/upper-range chip, not a budget one), sustained load, Samsung Internet or Firefox |

Run counts: Mac GPU 11 runs (3 with cached shaders, 6 with cold compile, 2 early), software 1, iOS Simulator 3, Android phone 3
(three consecutive cold runs, about a minute apart).

### 2.1 Bake and shading cost (milliseconds, median and range over runs)

| Measure | Mac GPU | iOS Simulator (Safari) | Software | **Android phone (Adreno 720)** |
|---|---|---|---|---|
| One 256 px cube face, 8 octaves | 3.4 (2.3-3.8) | 5 (4-5) | 27 | **4.4 (4.4-4.8)** |
| **One 512 px face, 8 octaves** | **7.0 (4.5-8.2)** | **7 (6-7)** | **110** | **12.1 (11.8-15.3)** |
| One 1024 px face, 8 octaves | 16 (11.7-18.3) | 13 (13-14) | not run (512 already over the 120 ms abort limit) | **25.9 (24.3-27)** |
| Mip chain for a 512 px cube (once) | 2.4 (1.8-3.3) | 3 (2-3) | 12 | 2.4 (2.3-3.1) |
| Whole 512 px cube (6 faces + mips) | about 45 | about 45 | about 670 | **about 75** |
| Baked sphere per frame (planet about 80% of screen height) | 0.45 (0.37-0.69) | 0.8 (0.68-1.0) | 5.7 | 1.05 (0.92-1.37) |
| Direct evaluation, 6 octaves, same view | 5.1 (4.9-5.5) | 12.5 (10.9-13.8) | 62 | **15.6 (15.3-15.9)** |
| **Baked / direct** (sphere view) | **0.09 (0.07-0.14)** | **0.06 (0.05-0.09)** | **0.09** | **0.066 (0.060-0.088)** |
| Baked / direct when the surface fills the screen | 0.06 (0.055-0.10) | 0.07 | 0.05 | 0.041 (0.038-0.042) |

The phone's buffer is 1.47 megapixels against 1.02 on the Mac, which is part of why direct evaluation costs 3x more there.

Reading:

* **Baking pays off everywhere, and on the phone it is not optional.** At the medians the baked sphere is about 11-17x cheaper
  per frame than evaluating the surface (individual runs 7-20x). Evaluating it directly takes **15.6 ms on the phone, the whole
  16.7 ms frame**; the baked sphere takes about 1 ms.
* **A 512 px face is too big to bake in one frame on a phone.** It costs 12 ms (up to 15), 1.7x the Mac, and the Journey needs its
  own share of the same frame. The plan's "one face per frame" would drop frames on this phone. Two untested options for
  Phase 1: bake a face in horizontal strips (a quarter of a face is about 3 ms; a whole 512 px body in about 24 frames, 0.4 s), or
  use 256 px faces on phones (4.4 ms each, 6 frames). The bake is a one-off per body, so strips cost nothing but time. 1024 px
  faces (26 ms) are not for phones.
* On the CPU renderer a 512 px face costs 110 ms, so a low tier must use 256 px faces (27 ms) or skip baking.

Memory: 4 x 512 px cube maps (about 32 MB) and 2 x 1024 px (about 64 MB) allocated without GL error everywhere, including the phone. Sizes are
arithmetic (RGBA8 x 6 faces x 4/3 for mips), not driver readings.

Per-face vs once-only mip generation (three r160 default is per face): 512 px on Mac GPU 4.8 vs 4.5 ms per face (no real
difference); on software 139 vs 110 ms (+26%). Generating mips once after the sixth face is kept.

### 2.2 Shader compile time: the real hitch risk

First-use compile, in milliseconds. "Cold" = a unique constant is compiled into each program so the driver cache cannot hit
(what a first-time visitor pays); "cached" = the same program a second time.

| Program | Mac GPU cold (n) | Mac GPU cached | iOS Simulator (Safari) cold | Software | **Android phone cold (3)** |
|---|---|---|---|---|---|
| Bake program | 180-248 (6) | 13-16 | 384-520 | 102 | **84-85** |
| Direct-evaluated sphere | 77-237 (6) | 20-24 | 116-694 | 186 | **124-136** |
| **Baked sphere** | **149-247 (3)** | not measured | **190-661** | **40** | **24-28** |
| All chunks in one program ("library") | 174-492 (6) | 39-41 | **1,972-6,141** | 217 | **141-163** |
| `compileAsync` call, then first draw | 12-20 | | 37-54 | 162 (no parallel-compile extension, so no benefit) | 13-14, then **53-58** (no extension) |

Reading: a program costs roughly **0.1-0.25 s cold on Metal, 0.1-0.7 s in Safari and 0.08-0.14 s on the phone**, and one program
that contains everything took **2-6 seconds in Safari** (0.15 s on the phone). The baked sphere shader is **not** cheaper to
compile than the direct one on Metal (it is on the software compiler and, about 5x, on the phone; I did not isolate why), so "baked" does not remove the need to
pre-warm. `KHR_parallel_shader_compile` is present on desktop Chrome and Safari but **absent in this phone's Chrome**, so
`compileAsync` cannot hide compile time there: the first draw after it still cost 53-58 ms (indicative only: the async variant
differs from the synchronous one by a define). On the phone, compile on first use is a visible hitch unless it is done earlier
and spread out.

### 2.3 Correctness: baked vs direct, at equal pixel footprint, three views (face centre, cube edge, cube corner)

Mean absolute difference, 0-255. Within 0.1 of each other across every Mac Chrome, Safari and phone run (the differences are deterministic), so one figure is given:

| Compared | Mac GPU | iOS Simulator | Software | **Android phone** |
|---|---|---|---|---|
| Albedo only | 3.0 | 3.0 | 3.2-3.5 | 3.0 |
| Height only (8-bit storage) | 2.7 | 2.7 | 2.9-3.2 | 2.7 |
| Final lit image with relief switched **off** | 1.8 | 1.8 | 1.9-2.2 | 1.8 |
| **Final lit image with relief on** (gate G5) | **7.9** | **7.95** | **8.4-9.2** | **8.05** |

The cube-face orientation maths and the seams are correct (edge and corner views are as good as the face centre), and the phone's GPU
gives the same picture as the Mac's to within 0.1. The remaining
difference is entirely the **relief**: the spike derives bump normals from screen-space derivatives of an 8-bit, filtered height,
which does not reproduce the same relief as derivatives of the per-pixel height. Both look plausible, they are just different.
Note the first measurement (8.6-9.0) was inflated by a test bug (the direct path used a different pixel footprint for crater
fading); it was fixed and the corrected figures are the ones above.

### 2.4 Gates (defined in `tools/gpu-bench/bench.ts` before any data was taken)

| Gate | Limit (pass / warn) | Mac GPU | iOS Simulator | Software | **Android phone** |
|---|---|---|---|---|---|
| G1 everything compiles, 0 shader errors | 0 | pass | pass | pass | pass |
| G2 median 512 px face, 8 octaves | <=16 / <=50 ms | **pass** (7.0) | **pass** (7) | **fail** (110) | **pass** (12.1; its first run, 15.3, was 0.7 ms from the limit) |
| G3 mip chain, 512 px cube | <=4 / <=10 ms | pass (2.4) | pass (3) | fail (12) | pass (2.4) |
| G4 baked / direct cost | <=0.6 / <=0.9 | pass (0.09) | pass (0.06) | pass (0.09) | pass (0.066) |
| G5 baked vs direct, final lit image | <=4 / <=8 | **warn** (7.9) | **warn** (7.95) | **fail** (8.4-9.2) | **fail** (8.05, 0.05 over the limit) |
| G6 memory ramp allocates cleanly | all ok | pass | pass | pass | pass |
| G7 no context loss | 0 | pass | pass | pass | pass |

The two software failures are the expected cost of having no GPU. **G5 is the one real design question**: it sits at 7.9-8.05
on every real GPU, right on the limit, so the phone's "fail" is a rounding-level difference from the Mac's "warn", not a
phone-specific problem. The bake itself is accurate (albedo 3.0, relief-off 1.8), but the relief approach must be replaced, see
F4. **G2 passes on the phone, but a pass here only means a face finishes inside one frame's worth of time on an otherwise idle
page**; see F11 for what that means once the Journey also renders.

## 3. Journey parity harness

* 18 scroll positions x 2 profiles (desktop 1280x800, phone 375x812) = 36 screenshots, plus a DOM snapshot, headless, no window.
* **What "unchanged" rests on (two independent checks).**
  1. *Byte level:* the production build of the Phase 0 working tree has the same 17 JavaScript chunks as the original build of
     the baseline commit, with identical content-hashed file names and sizes (1,385,103 bytes raw), and `/` is 2.75 kB / 106 kB
     First Load JS in both. `git status` shows no file under `app/` other than the new `app/lib/universe/` folder.
  2. *Pictures and DOM:* a clean build of the baseline commit (extracted with `git archive`, built and served in a separate
     folder on another port) was captured **alternately** with the new build, twice each. With a pooled noise floor (below) all
     four baseline-vs-new pairings are **PARITY OK**: 36 of 36 screenshots within the floor and the DOM snapshots identical
     (text, element counts, headings, section offsets, horizontal overflow).
* **Noise.** Two captures of the *same* build differ by at most 0.57 mean grey levels (phone Mission) and 1.9% of 32 px blocks;
  baseline-vs-new differs by at most 0.63 and 1.9%, so the new build is **not distinguishable from itself** at this resolution.
  About half of the 36 positions are exactly identical (baseline pair: 17; new pair: 24; cross pairs: 19-22).
* **Three weaknesses were found in my own harness while doing this and fixed** (details in [parity.md](parity.md)). They matter
  because the first noise floor looked excellent and was not:
  1. CSS/Web animations (terminal typing, ticker and highlights in the project cards) run on the real clock that the virtual
     clock cannot control, so the same build disagreed with itself by more than the floor allowed. Fix: every animation is
     seeked to a fixed state before each screenshot.
  2. A shooting star (a `.shoot` element on a real timer) landed in one screenshot as a thin streak and in one DOM count. Fix:
     hidden during screenshots only and left out of element counts. Consequence: parity does not check that shooting stars still
     appear. (Injecting a hiding `<style>` into the page was tried first and rejected: React hydration can drop it, which made
     the element count flaky.)
  3. A noise floor from a single pair of captures is one random sample. With the single baseline pair as floor, 3 of the 4
     baseline-vs-new pairings pass and 1 misses by a hair at one desktop position (Liftoff, 0.6% of blocks against 0.5%
     allowed), where a *same-build* pair differs by the same amount (1.0% of blocks). Fix: `--noise` accepts several floor
     files and pools them by worst value per position; use at least two same-build pairs.
  Also fixed: without `--noise` the tool compared only the DOM but still printed "PARITY OK"; it now says pixels were not judged.
* **Sensitivity, re-tested with the final harness and pooled floor on copies of a capture:** a swapped screenshot is caught (80% of
  blocks differ) and a +40 grey-level patch of 64 x 64 px is caught, but only just (0.6% of blocks against 0.4% allowed). Smaller
  patches can pass the pixel check. Earlier tests (a 12 px layout shift, a changed heading, an extra element, a swapped scene)
  were run with the first version of the harness and not repeated; the DOM checks they exercise were not changed.
* **Not covered:** hover and focus states, the contact form, scroll offsets between the 18 positions, frame rate (virtual clock),
  shooting stars, and any machine other than this one (pictures differ between GPUs, so baselines are only valid where made).

## 4. Findings and architectural problems (read these)

* **F1. The Journey's renderer is private** inside `createSpaceScene`'s closure. Explore needs an additive hook to share the canvas,
  renderer and clock. Planned for Phase 1; touches `scene/index.ts` and must be reviewed with the parity harness.
* **F2. The Journey is not deterministic** (Mars stars, asteroids and comets use `Math.random`; everything reads the wall clock).
  Not a bug, but it is why parity needs the controlled-clock mode.
* **F3. Cold shader compile is the largest real risk**, not bake or shading cost (section 2.2). Consequences for the design:
  never build an "uber shader" (one program took 2-6 s in Safari); compile one program at a time during flights; do not assume
  the baked shader is cheaper to compile; use `compileAsync`. This is rule 4 of AGENTS.md again, now with numbers.
* **F4. Relief from the baked height does not match direct evaluation** (G5 warn/fail). Phase 2 should decide between: height taps
  with small offsets in the sphere shader (3 extra cube samples, cheap), or a second baked normal cube (2x memory). Compare
  both against an analytic gradient, not against the other renderer. The tier table cannot be final until this is decided.
* **F5. GPU timer queries are unusable:** on ANGLE/Metal they reported 0.003 ms for passes that took 2-12 ms by wall clock, and
  Safari does not offer the extension. `platform.ts` therefore never depends on them (the governor uses frame times). The
  optional `noteGpuCost` hook should be removed or fed from wall-clock sync measurements only.
* **F6. Octave count is a weak quality lever for this surface:** 4 to 8 octaves changed direct cost by only about 16%, because the
  fixed warp, ridged and two crater layers dominate. The provisional tier table (octaves 8/6/4) will not by itself make a slow
  device faster; bake size and crater layers are better levers. Treat all `TIERS` numbers as unproven until real phones run.
* **F7. Pre-existing Journey overflow on phones:** `.hero-copy::before` (the dark glow, rule 6) is inset about -39 px on each side,
  so at 375 px the document is 387 px wide. `body{overflow-x:hidden}` hides it, but Chrome's mobile emulation widens the layout
  viewport to 388 px because of it; that is very likely the "odd `innerWidth`" that AGENTS.md blamed on emulation. A fix (e.g.
  `overflow: clip` on the hero, or a smaller inset on narrow screens) is a Journey change, so it was **not** made. Needs the
  owner's decision, and a real-phone check of whether Android Chrome and iOS Safari also rescale the page.
* **F8. Safari limits (measured in the simulator):** no `EXT_disjoint_timer_query_webgl2`, no `OES_texture_float_linear`,
  `deviceMemory` is unavailable, max cube map 8192, 16 texture units. RGBA8 cube targets work, which validates that choice.
  Safari's visible viewport is 402 x 714 CSS px inside its toolbars on a 402 x 874 screen, so the dynamic toolbar will resize the
  viewport during use (rule 2 applies).
* **F9. Kepler-452 b's archive distance is now about 1,800 light years** (the archive's newer Gaia value); older sources say 1,400.
  The data table uses the archive value and says so.
* **F10. Defects found in my own tools by testing them, and fixed:** the asset guard let a second `TextureLoader` through and cut
  URLs at `//` in `https://`; the parity harness was blind to real-clock CSS animations, caught a random shooting star, took its
  noise floor from one pair of captures, and said "PARITY OK" without judging pixels (section 3). None of these touch the site.
* **F11. Phone GPU cost shapes the bake design.** On the Adreno 720 a 512 px face takes 12 ms (11.8-15.3), a 1024 px face 26 ms,
  and direct evaluation of the surface 15.6 ms per frame, which is the whole 60 Hz frame. Baking is therefore required on phones,
  and a face must not be baked in one frame next to the Journey's own rendering. Phase 1 should plan on baking in strips
  (about 3 ms per quarter face) or 256 px faces (4.4 ms), spread over frames, and verify the Journey keeps 60 fps while a bake is
  running (not yet measured: no Journey frame rate was taken on the phone). The provisional `mid` tier (512 px faces, 6 octaves)
  is what this phone was classified as, so it needs that change.
* **F12. `KHR_parallel_shader_compile` is absent in this phone's Chrome** (present on desktop Chrome and Safari), so `compileAsync`
  gives no parallelism there; a first draw after it still cost 53-58 ms. Pre-warming has to be scheduled by hand, one program per
  frame or less, during flights.

## 5. Provisional device tiers (`platform.ts`)

Unchanged from the plan and **still provisional**: high (desktop) 512/1024 px bakes, mid 512 px, low 256 px. What the data says now:

* Desktop-class GPU (Mac Iris): 512 px faces at 7 ms, 1024 px at 16 ms. The `high` tier is plausible.
* One real mid/upper-range phone (Adreno 720): 512 px faces at 12 ms and 1024 px at 26 ms. `mid` at 512 px works only if a face is
  baked in strips or over several frames (F11); 1024 px is out for phones.
* CPU renderer: 256 px faces at 27 ms. `low` at 256 px is plausible but **no real low-end phone has been measured**, so the
  `low` tier and the 4 and 6 octave settings (a weak lever, F6) remain guesses.

## 6. Not tested (said plainly)

* **No iPhone or iPad has been run.** An iPad (6th gen) is paired, but Safari on it needs someone to open the benchmark page at
  the Mac's network address (the server would be visible on the local network while it runs). Safari's compile and API behaviour
  is covered by the simulator, but real Apple GPU speed, memory limits and context loss are not. The real-device exit criterion is
  therefore **only partly met**.
* **Only one Android phone was run**: a mid/upper-range chip (Adreno 720), three short runs at 36 degrees C. Not covered: a budget
  phone (the case that matters most for the `low` tier), sustained load and thermal throttling, memory pressure, backgrounding
  and context loss, battery, Samsung Internet or Firefox, and 90/120 Hz displays (this one measured 60 Hz).
* **The Android emulator was deliberately not used** (owner's instruction).
* The iOS Simulator and the software run do not measure phone GPU speed, thermal throttling, sustained load, memory pressure,
  iOS backgrounding/context loss, Low Power Mode, or battery.
* Firefox, Edge, discrete GPUs, and a **Journey frame-rate figure on any phone** (needed to prove a bake does not cost the Journey
  its 60 fps, F11).
* The Journey itself, in headless system Chrome on this Mac, ran at 60 fps at 1280x800 (an earlier headed run in a different
  Chromium build measured about 38 fps). That only says the Journey is comfortable on this one GPU.

## 7. Exit criteria

| Criterion | Result |
|---|---|
| Parity baseline stored, with a noise floor | **met** (kept outside the repo; runbook in parity.md) |
| Spike numbers recorded | **met for desktop GPU, software renderer, Safari (simulator) and one real Android phone**; **iPhone/iPad and a budget phone not met** |
| No Journey change | **met** (bundle identical, parity passed, `git status` shows only new files plus `package.json`, `AGENTS.md`, `docs/`) |
| Asset guard in place | **met** (temporary Mars allow-list, expires Phase 2a) |
| Real exoplanet data verified | **met** (8 systems; values and Kepler cross-checks) |

## 8. Decisions needed from the owner before Phase 1

1. The Android phone is done. Run the iPad too (needs someone with the iPad and the Mac's network address), or accept the
   simulator's Safari numbers plus a real-iPhone check later? A budget Android phone would be the most useful extra data point.
2. Approve Phase 1, or ask for changes after reading F3 to F7, F11 and F12.
3. Journey overflow (F7): leave it, or fix it as a separate small Journey change.
