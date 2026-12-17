# Explore, Phase 1: connected shell (review notes)

Status: built behind `?explore` (and the deep link `#explore/<body>`), awaiting the owner's review. **Phase 2 has not started.**
Nothing is committed or pushed. Dated 2026-12-17. Plan: [universe-plan.md](universe-plan.md). Planets in Explore are **placeholders**
(`engine/look.ts`: one parameterised "proxy" look); they are not the visual quality target. The target is the procedural prototype
([procedural-prototype.md](procedural-prototype.md)).

## What Phase 1 contains

A separate lazy-loaded canvas and renderer (the Journey's renderer is untouched): floating origin in km with a logarithmic depth buffer, the
Sun and eight planets from JPL approximate Keplerian elements, orbit lines, a seeded sky, a Director that flies between bodies
(log-distance interpolation), a shared clock with speed steps, a HUD (focus list, time controls, optional stats), a quality governor that
only steps down, idle at 24 fps after 15 s and a full stop in a hidden tab. Programs are compiled by the `CompileScheduler`
(`engine/compile.ts`): one small program per job, only in a safe window (behind a frozen Journey frame or with the camera at rest),
`compileAsync` where `KHR_parallel_shader_compile` exists, and flights wait for the programs they need, so nothing compiles while the
camera moves. The only changes to the Journey are `scene/control.ts` (a small `journeyControl` singleton: `pause()`, `resume()`,
`pose()`) and the matching hook in `scene/index.ts`; they do nothing until Explore calls them.

## The transition (changed after the owner's review: no more fade through black)

Goal: one continuous universe. The Journey is not hidden behind a curtain; it **hands over its camera**:

1. **Freeze.** `journeyControl.pause()` stops the Journey's loop; its canvas keeps showing the last frame.
2. **Prepare behind the frozen frame.** The Explore renderer is created and its core programs compiled (the safe window). A
   "preparing" line appears only if that takes more than 700 ms (warm-up measured at 130 to 160 ms).
3. **Match-cut.** `journeyControl.pose()` returns the Journey's dominant planet (id, screen position, apparent radius). Explore places its
   camera so the same planet sits at the same screen position and size (`camera.setViewOffset`, distance from apparent radius, Sun on the
   left like the Journey's light). The Explore canvas dissolves in over the frozen frame (0.5 s); the HUD arrives later.
4. **Glide.** The view offset animates to zero while the camera glides to the body's standard arrival view: the planet drifts from where the page
   had it to the centre of the stage.
5. **Exit** reverses it: the camera flies back to the Journey's pose (`flyToMatched`), the Journey resumes, and the canvas dissolves out.
   If no planet is clearly visible (the galaxy at the top of the page, a planet whose map is not painted yet, or a deep link) it is a plain
   dissolve from the overview.

Mapping: Journey Earth, Mars, Jupiter, Uranus map to the same planets, and the violet ringed giant maps to Saturn.

Measured (headless Chrome, `tools/explore/transition-check.mjs`): the position and radius Explore projects at the first frame equal the
Journey's within 3 px at **entry and exit** for Mars (ignition, orbit sections), Earth, Jupiter-at-About, the gas giant at Work and Uranus
at Contact on the desktop profile, and for Mars (two sections) and Uranus on the 375 px phone profile (all within 0 to 3 px). **What this does and does not prove:** it compares positions computed by the same projection
maths, not pixels of two renderings. By eye, Explore's planet is about 8 % smaller than the Journey's glowing one (the Journey adds an
atmosphere glow that Explore's placeholder does not have; not calibrated), the surface is a different (placeholder) look, and the light
direction is approximate. So it is a convincing "same object, same place" cut, not a pixel-exact one. Late-added page elements are
made `inert` by a MutationObserver, so the page behind is never focusable while Explore is open.

## Checks (all headless, no window)

`tools/explore/run-checks.mjs` on the final build, both profiles (desktop 1280 x 800, phone 375 x 812 at 2x):

- Journey draws 0 frames while Explore is open; Explore draws; page is `inert`; hash is `#explore/mars` while open.
- Zero shader compiles while the camera moves; worst visible compile stall 0.6 ms (phone profile; the ring program on desktop was 1 ms).
- Time control is exactly one day per second at 1 day/s; keyboard fly-to works.
- Scroll position, hash, `inert` state and `scrollWidth` are restored exactly; the Journey resumes.
- Compile ledger on a warm cache: sky about 14 ms, sun 12 to 28, corona 11 to 16, proxy 11 to 16, orbit 11 to 13.
- An earlier run reported `exploreDrawsWhileOpen` failing; that was the harness looking up the canvas by a class name that changed with the new
  dissolve class (`xp-canvas xp-on`). Fixed in the harness, phone profile re-run: ALL CHECKS PASSED. (The desktop run listed only that one check as failing.)

## Journey parity (condition 6)

`tools/parity/` against a clean build of the previous commit (`a7eb254`, built in a scratch folder), same machine, same deterministic
clock, 18 scroll positions x 2 profiles, with a noise floor pooled from two baseline captures and two candidate captures.

- **Flag off, candidate vs baseline: all 36 screenshot comparisons are within the noise floor, for both baseline captures.** Most positions are
  pixel-identical (0.000 mean difference); the few non-zero ones (capabilities, ignition, liftoff, landing, mission, work) are the same positions
  that already differ between two captures of the same build (the planet-map fade-in timing).
- The first run reported "PARITY BROKEN: 2" from **one DOM difference per profile**: 1,299 elements became 1,298, the single missing element being
  a `<link rel="stylesheet">` in `<head>` (adding the Explore entry stylesheet changed how Next merged the CSS chunks: five files became four).
  **Resolved (2026-12-17) in the harness, not by waiving it:** the element count now leaves out stylesheet links, and a new CSS-content check
  compares every rule (text and cascade order) between baseline and candidate. Result against a clean normal build of the previous commit: DOM
  identical on both profiles; 388 baseline rules, none removed or changed; exactly 2 added (`.explore-entry` and its phone media rule); **14 rules
  (the `.btn` block from `components.css`) moved from after 59 other rules to the front**, which the old harness could not see. Of the flipped
  pairs, 5 could in theory conflict (equal specificity, shared property) and all 5 are between `.btn` and classes that cannot be on the same
  element (`.shoot`, unused next/font `.className` rules); they are waived by name with the reason written in [parity.md](parity.md). Four negative
  controls confirm the stricter harness still fails on a removed rule, a changed rule, an added rule and an unwaived order risk.
- Flag on (`?explore`), against the same baseline: differences are confined to the entry button (990..1229 x 741..784 on the desktop,
  176..375 x 738..781 on the phone) at the stable positions, plus +1 element and +1 button, as expected. The harness cannot call that parity
  because the button is deliberately there.

## Performance

**Mac (headless Chrome, integrated Intel GPU), load average 13 to 22 during the final run, so this is not a quiet machine.** The user's
other processes kept the load high throughout; I could not obtain a quiet window.

| | desktop profile | phone profile |
|---|---|---|
| Per flight (10 flights, 2 to 6 s each), frame p50 | 16.7 ms (two flights 33 ms) | 16.7 ms |
| p95 / worst frame in a flight | 50 to 100 ms / 67 to 200 ms | 33 to 83 ms / 67 to 183 ms |
| CPU time per frame (JS), p50 / p95 | 0.9 / 5.4 ms | 0.8 / 3.2 ms |
| `render()` call, p50 / p95 | 0.3 / 0.9 ms | 0.2 / 0.8 ms |
| Warm-up before the dissolve | 163 ms | 128 ms |

The JavaScript side is tiny (a millisecond a frame), so the long frames are not the page's own work; under the same load the unchanged Journey measured worse
earlier in the session (p50 50 ms, p95 217 ms) while an empty WebGL canvas stayed at 16.7 ms. That points at the contended GPU and compositor, but it does not prove it,
and **it is not a substitute for a quiet-machine run or a phone run.** First Load JS is unchanged at 106 kB (Explore is a lazy chunk).

**Android phone: not measured in this round.** The phone was no longer visible to `adb devices` when the run was due. The phone benchmark steps
are ready (`adb reverse`, then the Explore pages from a production build served on the LAN, plus the prototype's `?auto=1` page). To do once it is
reconnected.

## Builds and guards

`npm run typecheck`, `npm run check:assets` (asset policy, including `app/lib/universe/proto`), `npm run check:universe` (262 checks) and both build modes
pass: the normal build (route `/` 2.75 kB, First Load JS 106 kB) and the GitHub Pages build (`STATIC_EXPORT=true`, route `/` 16 kB, First Load JS 120 kB against
119 kB for a clean build of the previous commit: +1 kB for the entry button, its CSS and `journeyControl`). Explore, the prototype and their GLSL are in lazy chunks or dev-only
pages and add nothing else. No image, texture or model file was added (`out/` contains only the allow-listed Mars photograph).

## Known limitations and remaining issues

1. **No physical iPhone or iPad testing** (owner's decision, 2026-12-17). Documented as a known limitation and kept on the pre-release checklist
   ([iphone-benchmark.md](iphone-benchmark.md) is the runbook). Validation continues on desktop, browser emulation, the iOS Simulator and Android.
2. No Android phone timings for Explore yet; no quiet-machine Mac timings yet (see above).
3. Match-cut limits: size about 8 % off (atmosphere glow), orientation and light approximate, placeholder surfaces.
4. Phase 0 condition 4 (strip-bake beside the running Journey on a phone) and condition 5 (F4 relief against an analytic reference) are not done.
5. The Journey's phone overflow (F7: `scrollWidth` 387 at 375) is deliberately untouched.
6. Planets are placeholders; moons, dwarf planets, belts, comets, exoplanets and the real surfaces are Phase 2.
