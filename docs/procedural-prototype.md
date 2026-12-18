# Procedural-fidelity prototype (Earth, Jupiter, Saturn with rings)

Status: **prototype for review. Phase 2 has not been started and is not started by this document.** Nothing here is wired into
the site, nothing is committed. Dated 2026-12-17. Background and the study that led to it: [procedural-fidelity.md](procedural-fidelity.md).
Everything on screen is generated in code (asset policy, AGENTS.md rule 11): no image, texture or model file, no loader.

## What it is

A dev-only page, `tools/fidelity/` (served by `tools/gpu-bench/serve.mjs` at `/lab`, never deployed), driving library code in
`app/lib/universe/proto/`:

| File | What it holds |
|---|---|
| `shaders.ts` | All GLSL: bake shaders (Earth surface and clouds, Jupiter, Saturn), draw shaders (Earth surface with relief, ocean glint, night lights, cloud shadow; cloud shell; single-scattering atmosphere; gas-giant globe; ring light transport), optional bloom passes |
| `maps.ts` | `ProtoMap`: progressive cube-map baker (tiny map first, final resolution in scissored strips, one texture swap at the end); `buildRingProfile()`: the ring radial profile as a 4096-texel table made in code |
| `lab.ts` | `Lab`: builds a planet at a detail `Level`; `LEVELS` (Low, Medium, High); calibration constants |
| `main.ts`, `run.mjs`, `index.html` | Interactive page, `window.__lab` measurement API, headless runner, on-device `?auto=1` run |

Run it (headless, no window): `node tools/gpu-bench/serve.mjs --out <folder> --port 8788`, then
`node tools/fidelity/run.mjs --url http://localhost:8788/lab --out <folder outside the repo>`.
Interactive: open `http://localhost:8788/lab?planet=saturn&level=2`. On a phone: `adb reverse tcp:8788 tcp:8788`, then open
`http://localhost:8788/lab?auto=1&label=<name>` in the phone's Chrome; the report (timings plus thumbnails) is POSTed to the server.

## How the quality is produced (the architecture the prototype argues for)

1. **Bake view-independent layers once, progressively.** Surface colour and height, cloud density and the gas-giant colour maps are
   cube maps painted by fragment shaders. A 128 px map is baked in one go (first pixel appears in 16 to 50 ms after the build call);
   the final resolution is then baked in strips, one strip per frame (Low: 2 per face, Medium: 4, High: 16), and replaces the small map by
   swapping the uniform texture. No program or material changes while the planet is visible (rule 4). The GPU work added to any frame is
   one strip.
2. **Shade cheaply per pixel.** The per-frame shader samples the maps and adds only view-dependent effects: relief from screen-space
   derivatives of the height, ocean glint and Fresnel, a cloud shell with parallax and cloud shadow on the surface, night lights, a
   ray-marched single-scattering atmosphere (0, 5 or 8 samples), planet shadow on rings and ring shadow on the planet.
3. **Add analytic detail only where the bake runs out.** Close to a body, finer noise octaves are added in the shader. Each octave
   fades out by its screen-space footprint (`fwidth`), so it never turns into pixel noise. The camera distance drives how much is added.
4. **Switch effects at compile time per tier**, so a weak device compiles a smaller program instead of branching at run time.
5. **Scientific numbers as inputs, written next to where they are used** (shaders and `maps.ts`): Jupiter belt and zone latitudes
   (NEB about 13 N, SEB about 13.5 S, temperate belts about 29 and 40 degrees), Great Red Spot 22 S and about 16,000 by 12,000 km
   (so 0.115 by 0.085 rad on a 69,911 km radius), Oval BA about 33 S, Saturn's north polar hexagon (vertex about 12 degrees of colatitude),
   flattening (Jupiter 0.065, Saturn 0.098, Earth 0.0034), axial tilts (Earth 23.44, Jupiter 3.13, Saturn 26.73 degrees), and the real ring
   boundaries in Saturn radii (D 1.110 to 1.236, C 1.239 to 1.527, B 1.527 to 1.951, Cassini division 1.951 to 2.027, A 2.027 to 2.269,
   Encke gap near 2.217, Keeler gap near 2.265, F ring near 2.326). Earth's land fraction and cloud cover are **calibrated and
   measured** (below), not assumed.

## Detail levels

| | Low | Medium | High |
|---|---|---|---|
| Surface / cloud cube map (px per face) | 256 / 128 | 512 / 256 | 1024 / 512 |
| Strips per face, per frame | 2, 2 | 4, 1 | 16, 1 |
| Noise octaves in the bake | 4 | 5 | 6 |
| Clouds | painted on the surface | shell with parallax | shell, fine detail, cloud shadow |
| Atmosphere | analytic rim only | 5-sample scattering | 8-sample scattering |
| Relief, ocean glint | no | yes | yes |
| Night lights, close-range analytic detail | no | no | yes |
| Saturn: ring shadow on the planet / ring fine structure | no / no | yes / no | yes / yes |
| Sphere segments, max pixel ratio | 48, 1.25 | 96, 1.5 | 128, 2 |
| Baked memory (Earth) | 3.1 MB | 10.6 MB | 40.6 MB |

Bloom is a separate, optional pass (`bloom on` in the page): bright pass, quarter-resolution separable blur, composite; it needs half-float
render targets, and the shaders then output linear HDR instead of tone-mapped values. It is **off by default**, is the first thing to
drop on a weak device, and was only checked on the desktop.

## Results (desktop, headless Chrome on an integrated Intel GPU, 1280 x 800, load average 12 to 18, so not a quiet machine)

Calibration, measured from the baked cube maps (solid-angle weighted): **land 29.1 %** (target about 29 %), **cloud opacity above 0.25 on
65.2 to 65.4 %** of the surface (target about 67 %), identical geography on all three tiers.

| Body, level | First pixel | Fully baked | Frames during bake p50 / p95 / max | GPU render, far / mid / close (ms, synced) |
|---|---|---|---|---|
| Earth Low | 37 ms | 0.2 s | 16.7 / 16.7 / 16.7 | 3.8 / 3.8 / 4.9 |
| Earth Medium | 30 ms | 0.6 s | 16.7 / 16.7 / 16.8 | 4.1 / 5.0 / 6.9 |
| Earth High | 49 ms | 2.5 s | 16.7 / 16.8 / 16.8 | 5.5 / 6.4 / 11.0 |
| Jupiter Low / Medium / High | 24 / 27 / 23 ms | 0.1 / 0.4 / 1.6 s | 16.7 / 16.7 / 16.8 | 3.6-4.6 / 3.8-6.0 / 4.5-6.7 |
| Saturn Low / Medium / High | 20 / 22 / 20 ms | 0.1 / 0.4 / 1.6 s | 16.7 / 16.8 / 16.8 (one 33 ms on Low) | 3.8-4.8 / 4.2-6.2 / 5.0-6.9 |

"Synced" means each timed frame ends with a one-pixel read-back, so it is a GPU cost without waiting for vsync. This is an integrated
laptop GPU: it says the design is cheap per frame and does not stall while baking, **not** that a mid-range phone will do the same.
In the final run no frame during any bake took longer than 33 ms (a single 33 ms frame on Saturn Low). Earlier runs on the same
loaded machine showed isolated spikes (up to about 1 s) in the first frames after a build, which is the first draw compiling the program
and the machine being busy; the prototype does not yet hide a cold compile behind a frozen frame the way Explore's CompileScheduler does. Console: no shader errors or warnings in the final run.

**Phone numbers (physical Android phone, Adreno 720, Chrome 159, USB, 543 to 868 px wide canvas at 1.25 / 1.5 / 2.0 pixel ratio, collected 2026-12-17):**

| Body, level | First pixel | Fully baked | Baked MB | Synced GPU time per frame, far / mid / close | Frames during bake p50 / p95 / max |
|---|---|---|---|---|---|
| Earth Low | 57 ms | 0.22 s | 3.1 | 2.3 / 3.0 / 2.5 ms | 16.7 / 16.8 / 16.8 |
| Earth Medium | 56 ms | 0.65 s | 10.6 | 4.2 / 7.8 / 8.6 ms | 16.7 / 16.8 / 16.8 |
| Earth High | 84 ms | 2.5 s | 40.6 | 10.6 / 13.9 / 15.6 ms | 16.7 / 16.8 / 33.4 |
| Jupiter Low / Medium / High | 25 / 38 / 47 ms | 0.14 / 0.44 / 1.7 s | 2.5 / 8.5 / 32.5 | 1.6-2.7 / 2.4-3.1 / 8.2-14.4 ms | all 16.7 / 16.8 (High max 33.5) |
| Saturn Low / Medium / High | 40 / 32 / 66 ms | 0.15 / 0.44 / 1.7 s | 2.5 / 8.5 / 32.5 | 2.4-2.9 / 2.5-3.5 / 6.9-14.7 ms | all 16.7 / 16.8 |

Every combination held 60 fps while baking, but **High uses 7 to 16 ms of the 16.7 ms frame at 2x pixel ratio**: nothing else fits beside it (volumetric
clouds, bloom, a second planet). The Earth land fraction on the phone's GPU is 30.0 % against 29.1 % on the Mac: noise functions are not bit-identical across
GPUs. Physical iPhone/iPad testing is skipped on the owner's instruction and stays on the pre-release checklist (see "Known limitations").

### Tier consistency (Earth Low against High), validation 4

Cause of the large Low-against-High difference found earlier: Low has no scattering shell and no ocean Fresnel, so it was darker and greyer
(disc mean far / mid / close: Low (110,104,97) / (118,121,114) / (141,142,105) against High (136,145,153) / (152,176,188) / (172,193,176)).
Fix: a closed-form stand-in on the Low tier only (`VEIL` in `EARTH_SURFACE`: airlight that lengthens towards the limb, a mild
transmittance tint, sky reflection on water; constants fitted to High, `VEIL_T = .35`, `VEIL_A = .80`). Disc mean after the fix: Low (132,134,140) /
(147,160,170) / (170,184,189), i.e. within 2 to 18 levels of High in every channel and view (previously 26 to 51). The remaining difference is
structure that is meant to differ between tiers (shell clouds, relief, glint); the land and cloud fractions were already identical.
The fit is empirical for this sun angle and view set; the proper solution is the precomputed atmosphere
([photographic-realism-assessment.md](photographic-realism-assessment.md)), where Low would use the same tables at fewer samples.

## Visual quality at different detail levels

Screenshots (far 11, mid 5 and close 1.6 planet radii) for every body and level are in the review pack (notes folder, outside the repo).
Pixel difference against High (RMS on a 0 to 255 scale, HUD cropped out):

| | far Low / Medium | mid Low / Medium | close Low / Medium |
|---|---|---|---|
| Earth | 17.0 / 0.8 | 39.4 / 1.8 | 55.9 / 4.7 |
| Jupiter | 0.7 / 0.3 | 1.9 / 0.6 | 4.1 / 3.9 |
| Saturn | 2.6 / 0.8 | 8.3 / 2.2 | 8.0 / 4.0 |

What this says, honestly:

- **Jupiter and Saturn are nearly the same on Low as on High until you are close.** Bands, the Great Red Spot, the hexagon and all ring
  structure are baked or table-driven and cheap, so Low is a legitimate fallback for the gas giants (about 2.5 MB each).
- **Earth is where the tiers separate**, and the difference is mostly the atmosphere and ocean shading (Low has no scattering shell, no
  ocean Fresnel or glint, painted clouds). Low is the same world (same coastlines, same cloud layout) but darker and greyer, without the
  blue limb glow. Medium and High differ very little from each other at far and mid range; High adds cloud shadow, night lights and
  close-range detail.
- A first version of this comparison showed 54 RMS at mid for Low. Two **bugs of mine** caused most of that and are fixed: octave-count
  changes altered the fbm normalisation (so Low had different coastlines), and painted clouds were rotated by the body's rotation.
  Lesson for Phase 2: tiers must share the low-frequency world (fixed base octaves, tiers only add finer octaves and effects), and a tier
  comparison must be a regression test, not an afterthought.

## What works

- Saturn is the strongest result: real ring boundaries and gaps, ringlet structure, lit-side reflection versus dark-side transmission
  (the dense B ring turns dark seen from the shadow side), forward-scattering glow, the planet's shadow across the rings and the rings'
  shadow across the globe, a flattened globe, the polar hexagon. The table that drives it is 16 kB and made in code.
- Jupiter: belts and zones at published latitudes, turbulence, the Great Red Spot and Oval BA at plausible size and place.
- Earth at far and mid range: believable continents, shelf water, climate-driven colour, polar ice, clouds with a wet equator and
  mid-latitude storm tracks, terminator, atmosphere limb glow.
- Progressive baking is invisible: something is on screen within 16 to 50 ms and the final map arrives by a texture swap with no hitch.

## Limits found (identified, not hidden)

1. **Close orbital inspection of a baked map is soft.** At 1.6 radii even the 1024 px/face High map is about 10 km per texel on Earth and
   about 107 km on Jupiter. The analytic detail octaves keep it from looking empty, but this is stylised terrain, **not** photographic
   detail, and it will not be. The honest answer for true close-ups is either a quadtree of baked tiles per face (more complexity and
   memory) or evaluating terrain analytically per pixel (expensive on a phone). Neither is in the prototype; the owner's "no promise of
   photographic detail" is what makes the current approach acceptable.
2. **Gas-giant storm interiors** (the Great Red Spot close up) are a soft oval with noise-perturbed concentric streamlines. Real
   storms need advected flow, which a static bake cannot give. A cheap animated flow-field warp is a Phase 2 candidate.
3. **Tier consistency is not free.** Low must be tone-matched to High (a cheap analytic atmosphere tint plus the same cloud colour model; the
   cloud colour part is done), or switching tiers visibly shifts the planet. The remaining Earth Low/High gap above is this.
4. **Relief uses screen-space derivatives of an 8-bit height channel** (finding F4 from Phase 0): visible quantisation steps are possible
   in low-contrast terrain, and this has **not** yet been compared against an analytic reference. It is still the first Phase 2 task.
5. **Cloud fraction as a number** depends on the opacity threshold used (0.25 here). The target of about 67 % is a satellite-style
   "any cloud" figure; the render looks very cloudy at that value, so an art-directed lower value is a likely owner decision.
6. **Real geography is not used.** Continents are noise, calibrated only for land fraction. Real coastlines would need a numeric
   table (see the questions below).
7. **Bloom** was not evaluated on a phone, and half-float render targets are not available everywhere.

## Strip-baking beside the live Journey (Phase 0 condition 4) and the F4 comparison (condition 5)

**F4 is resolved**, with numbers in [photographic-realism-assessment.md](photographic-realism-assessment.md): relief must be baked as a gradient
(or normal) channel pair. The shipping method (screen-space derivative of the 8-bit baked height) shows 2 or more levels of lighting error on 72 % of
close-view pixels at 1024 px per face on both the Mac and the phone; three height taps are half as bad; the baked gradient is within 0.2 of a level
everywhere. Experiment: `tools/fidelity/f4.html`.

**Strip baking beside the Journey** (harness: `node tools/gpu-bench/serve.mjs --journey http://127.0.0.1:3100 --out <folder>` serves the real site
through the bench server and injects `tools/fidelity/beside-journey.ts`, which runs Earth bakes on a second WebGL context in the same page while the
page scrolls like a visitor; the page's own frame cadence is measured in paired windows, bake and no-bake alternating so slow load drift cancels).
Mac (integrated GPU, headless, **load average 14 to 86 from other processes, so the Journey alone was already at p50 17 to 33 ms and p95 100 to 150 ms**):
paired difference of the median frame time bake minus no-bake was 0 to -17 ms and of the p95 -17 to -50 ms for Earth Medium at 1 strip per frame and High at
1, 2 and 4 strips per frame, i.e. **no measurable harm, but the machine was too noisy to detect a small one** (a 33 ms step is the resolution).
Bake times beside the Journey: Medium 3.3 to 9 s, High 3.1 to 5.3 s at 1 to 2 strips per frame and 0.9 s at 4 per frame (alone: 0.4 to 2.5 s).
Individual strips cost 0.1 to 0.2 ms of CPU submit time (max 26 to 57 ms for the first strip after a build). **The phone run is pending** (the phone was
in use when it was due; the same page runs there with `adb reverse tcp:8788 tcp:8788` and `?auto=1&label=android-phone`); it is the one that decides the strip budget,
because a quiet phone is a far better instrument than this Mac.

## Tiled-surface spike (stage 2.0)

`app/lib/universe/proto/tiles.ts` (class `TiledPlanet`), page `/tiles` on the bench server, `tools/fidelity/tiles-main.ts`, runner `tools/fidelity/run-tiles.mjs`.
Headless on the Mac: `node tools/gpu-bench/serve.mjs --out <folder> --port 8788`, then
`node tools/fidelity/run-tiles.mjs --url "http://localhost:8788/tiles?mode=both&layers=400&runs=20:1,20:2,20:4" --out <folder outside the repo>`.
Query parameters: `mode=view|hold|descent|gen|both` (`view` is a live loop for watching: `down`, `up`, `low` set its seconds and lowest altitude), `runs=<seconds>:<tiles per frame>,...`, `layers` (cache size), `tile` (256), `bias` (LOD bias, 0 strict, 0.5 relaxed),
`look=x,y,z` (view direction on the planet), `alts=...` (hold altitudes, km), `sunElev`, `gen=1` (batched per-tile cost), `scan=1` (rank directions by land and relief), `w`/`h`.
Hold mode also writes tile-level tint (`lod-*`), slope (`slope-*`) and height (`height-*`) debug views. Results and caveats: [assessment section 4](photographic-realism-assessment.md).
On the phone: `adb reverse tcp:8788 tcp:8788`, open `http://localhost:8788/tiles?auto=1&label=android-phone&mode=descent&runs=5:2,5:4` (pending).

## Known limitations (this round)

- No physical iPhone or iPad testing (owner's instruction, 2026-12-17). Kept on the pre-release checklist; the runbook is
  [iphone-benchmark.md](iphone-benchmark.md).
- On-device Android numbers exist for the prototype (table above) but not yet for strip baking beside the Journey (pending, see above).
- Desktop numbers are from a loaded machine and an integrated GPU.

## Questions for the owner (the answers change Phase 2)

1. **Quality bar:** *answered 2026-12-17: photographic realism* (supersedes the earlier "stylised realism"). See [photographic-realism-assessment.md](photographic-realism-assessment.md).
2. **Real geography:** *answered: yes, compact numeric datasets are allowed (no images, photographic textures or models); each download is asked about first.* Original question: may Phase 2 embed small numeric tables (for example a coarse land mask, crater positions, the real Great Red Spot
   longitude drift) as numbers in code? They are data, not images, but it is a policy call.
3. **Floor device and first-visit budget:** what is the slowest phone to support, and how many seconds of "preparing" are acceptable on
   first visit (the prototype shows something in under 0.1 s and finishes High in 2.5 s on a laptop)?
4. **Bloom on phones:** *answered: on for desktop, off by default on mobile.* Original question: keep off by default and opt-in, or drop it entirely on touch devices?
