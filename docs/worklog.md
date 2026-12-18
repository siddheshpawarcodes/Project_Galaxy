# Worklog

Running history of the project for the next person or agent. Newest entries last in the history; keep **Open items**
current. Add a dated entry for every meaningful change. No secrets, personal details or local paths here.

## Open items

- [ ] **Explore: Phase 1 shell built; photographic-realism target and staged Phase 2 approved by the owner (2026-12-17); stage 2.0 (spikes) in
      progress, nothing past the spikes built.** The owner changed the target from stylised to photographic realism; the assessment and gates are in
      [photographic-realism-assessment.md](photographic-realism-assessment.md). Reports: [explore-phase1.md](explore-phase1.md),
      [procedural-prototype.md](procedural-prototype.md). Plan: [universe-plan.md](universe-plan.md). **Phase 0 to 1 work and the 2026-12-17 validations are committed on branch `explore-universe-phase1` (not merged to `main`; the owner pushes).** Stage 2.1 (Earth hero)
      needs numeric datasets: each download needs the owner's explicit permission first (name, source, size).
- [ ] **Phone runs pending (phone was in use / locked when due):** strip baking beside the live Journey (`serve.mjs --journey`), the baked-volume
      cloud bench and the precomputed-atmosphere bench (`/feas`), and the tile bench on the phone's GPU with real rendering. Commands in
      [procedural-prototype.md](procedural-prototype.md).
- [ ] **Known limitation: no physical iPhone or iPad testing** (owner's instruction, 2026-12-17: skip for now). Kept on the pre-release
      checklist; runbook in [iphone-benchmark.md](iphone-benchmark.md). Validation uses desktop, browser emulation, the iOS Simulator and
      Android.
- [ ] **Android phone timings for Explore and for the prototype (`/lab?auto=1`) still to be collected** (phone was not connected on
      2026-12-17 when the run was due), and a Mac run on a quiet machine (load average was 12 to 22 throughout).
- [ ] Phase 0 conditions still open: strip-bake beside the running Journey on a phone; F4 (relief from an 8-bit height channel) against an
      analytic reference. First Phase 2 tasks.
- [ ] Match-cut polish (optional): Explore's planet is about 8 % smaller than the Journey's glowing one (atmosphere glow not calibrated).
- [ ] **Validation list before any public release of Explore:** iPhone 16 Pro run ([iphone-benchmark.md](iphone-benchmark.md)), iPad,
      budget Android phone, sustained-load and thermal runs, strip-bake beside the Journey on a phone, F4 relief comparison.
- [ ] **F7 (phone `scrollWidth` 387 vs 375) is deliberately untouched**; tracked separately from Explore.
- [ ] **Real-device GPU-bake tests: one Android phone done (2026-12-17), iPad/iPhone and a budget Android phone still open.**
      The bench (`tools/gpu-bench/`) is ready; an iPad needs someone to open Safari at the Mac's network address. Tier numbers in
      `app/lib/universe/platform.ts` stay provisional until a low-end phone is measured (phase0-results.md F11).
- [ ] Journey overflow on phones: `.hero-copy::before` makes the page 387 px wide at 375 px (hidden by `overflow-x:hidden`, but it
      widens the layout viewport to 388 in Chrome's mobile emulation). Not fixed (Journey frozen in Phase 0). See phase0-results F7.
- [ ] Temporary asset-policy allow-list for the Mars photograph (`scripts/check-assets.mjs`) must be removed in Phase 2a.
- [ ] Replace placeholder tech stack (`stack` in `data.ts`), pillars, audiences and company name.
- [ ] Real-device check of the new scenes (Earth/gas/circuit shaders, texture worker, memory on phones).

- [ ] **Contact form on GitHub Pages is not connected.** Create a form (Formspree / Web3Forms), add its URL as the repo
      variable `FORM_ENDPOINT` (Settings → Secrets and variables → Actions → Variables), re-run the workflow.
- [ ] Replace placeholders: company name (`app/lib/site.ts`), three case studies, four statistics (`app/lib/data.ts`),
      contact recipient.
- [ ] Check very narrow phones (< 360 px) and landscape; the Liftoff and Mission sections were not individually
      screenshotted on phone (they share chapter CSS with the ones that were).
- [ ] Real-device smoothness not yet confirmed (all profiling was on software rendering). If weak phones stutter,
      render the nebula at lower resolution.
- [ ] Minor: faint square patches around some stars near the bottom of the page.
- [ ] Not yet confirmed on a real phone: glass buttons and the latest text-visibility changes.

## History

**Initial build** — Next.js + TypeScript + Three.js site: Mars hero, scroll story, capabilities, work, contact; nebula,
asteroids, comets; generated Mars surface. (`51d43ca`)

**Real Mars map** — switched to the public-domain NASA/JPL/USGS Viking mosaic with generated fine detail on top;
softened detail when the real map shows. (`29037ed`, `7c634ef`)

**GitHub Pages hosting** — static-export mode in `next.config.mjs`, `actions.static.ts`, deploy workflow, docs.
Needed: token with Workflows permission for the first push; Pages source set to "GitHub Actions". Also fixed the
asteroid texture pinch at the poles with triplanar mapping. (`0b9683b`)

**Hero flicker at launch** — Mars crossfade from generated to real texture was happening after the hero was visible;
launch shake used `Math.random()` per frame. Now: fade is gated until the map is ready, shaders pre-warmed, shake is
smooth. (`e66ddfc`)

**"Feels like 5 fps"** — profiling showed the Mars shader was ~75 % of frame time and `backdrop-filter` blurs over the
live canvas were expensive. Added the lighter `marsFast` shader, removed blurs and big drop-shadows, capped pixel
ratio, added the frame limiter. (`cb093f6`)

**Periodic flicker on phones (every 2–3 s)** — adaptive resolution flipped up and down, and each flip wiped the
canvas. Now resolution only steps down, `setSize` only on real changes. User confirmed it was gone. (`b7c99ff`)

**Phone layout bug** — chapter sections stayed two-column on phones and overflowed horizontally (rule in
`globals.css` lost to a later rule in `chapter.css`). Moved the rule into `chapter.css`; verified no horizontal
overflow in every section at 375 px. (`2941dad`)

**Hero text readability** — text over bright Mars was hard to read. Added `.hero-copy` wrapper with a dark glow,
brighter tagline/blurb. (`6fe9cb7`)

**Glass buttons + clearer text** — iOS-style glass buttons; white 600-weight hero title, stronger glow, brighter nav
links, `--mute` raised to .84, stronger lead-paragraph shadow. (`01883cc`)

**Orange glassmorphism buttons** — buttons restyled as translucent orange glass over a strong blur; primary has a
deeper tint. Checked on the desktop hero and header. Pushed and deployed. (`ac78271`)

**Agent documentation** — added `AGENTS.md`, `CLAUDE.md`, `docs/architecture.md` and this log so any AI agent can
get up to speed from the repo alone.

**Galaxy journey (branch `feature/galaxy-journey`)** — new brief: a software company site that is a cinematic trip through
Home (galaxy picture) → Capabilities (Earth) → Services (Mars + delivery steps) → Projects (ringed gas giant) → About
(circuit world) → Contact (gateway star). Replaced the single-Mars scene with a body/timeline system
(`BODY_KEYS`), added `galaxy.ts`, `planets.ts` and a worker-baked texture pipeline (`bake.ts`), planets became
alpha-blended. Copy now says "software" plainly: new headline, eyebrow, tech chips, floating code/dashboard/deploy cards,
menu Capabilities · Services · Projects · About · Contact, new Services panel and About section (stats moved there).
Verified: typecheck, static build, dev and built site in a software-rendered browser (each destination, 375 px phone
layout with no horizontal overflow). Not verified: smoothness and memory on a real GPU/phone.

**Generated galaxy, richer Earth, Jupiter** — the Home galaxy is now generated (spiral-arm stars as GL points plus a
procedural haze/dust-lane quad, own perspective, dives into the core), so nothing is downloaded and the licence question
is gone. Earth got height-based relief, biomes, mountain snow, coastal shelves, cloud wisps/shadows and a sharper map
swapped in after start-up. About's circuit world became Jupiter (belts, festoons, vortices, Great Red Spot, four moons);
Contact's gateway star was tried as a Sun (solar-telescope false colour with looping eruptions) but the owner found it childish,
so it was removed: Contact is now open space (warm nebula, asteroids, Jupiter flying past). Idle/background behaviour: loop stops in
hidden tabs, ~24 fps after 15 s idle.

**Uranus at Contact (2026-12-15)** — new body `uranus` (`app/lib/scene/uranus.ts`), built entirely in code from a visual reference
(turquoise planet, white cloud streaks, wide silver grooved rings tilted diagonally); the reference picture is not used or shipped.
Shader-only, no baked map, so it is ready instantly. Contact timeline in `BODY_KEYS` (`about:end` speck → `contact:start` settled),
with a `narrow` pose for phones. The ticker now reads "Uranus" at Contact. The red "God's Hand" nebula was removed from the Contact
palette (`nebula: 0`) at the owner's request; it also sat right behind Uranus and fought its silhouette. `planets.ts` now exports
`atmosphere` and `makePlanet`. Verified: typecheck, static build, desktop (1280×800) and phone (≈375×812) Contact in a software-rendered
browser, no horizontal overflow. Not verified: smoothness and heat on a real phone GPU; very short laptop screens, where the taller form
may sit nearer the rings (their lower-left tip can overlap the right end of the form fields by roughly 100 px at 1280 wide).

**Repo name in the docs (2026-12-15)** — the repository is `Project_Galaxy` (the Pages path comes from the repo name in
`deploy.yml`, so the live site is `/Project_Galaxy/`). `AGENTS.md` still pointed at the old `Project_Mars` name for the
live URL, the repo link and the static-build command; corrected. Docs only, no code change.

**Explore, Phase 0: foundations and safety nets (2026-12-17)** — new, not yet used by the site: `app/lib/universe/` (real
solar-system and 8 real exoplanet data cross-checked with Kepler's third law, seeded PRNG, shared GLSL chunks, capability probe
and quality governor, GPU cube-map bake spike); `tools/gpu-bench/` (benchmark for any WebGL2 browser); `tools/parity/` (Journey
screenshot and DOM parity harness with a measured noise floor, deterministic clock mode, negative-tested);
`scripts/check-assets.mjs` (asset policy, rule 11, run by `prebuild`, so no workflow change and no token scope change) and
`scripts/check-universe.mjs`. Docs: `universe-plan.md`, `phase0-results.md`, `parity.md`, AGENTS.md rule 11, architecture
section. Measured on a Mac GPU, a software renderer and the iOS Simulator (Safari 26.5): baked sphere is 10-18x cheaper per frame,
a 512 px cube bakes in about 45 ms; the real risk is cold shader compile (0.1-0.7 s per program, 2-6 s for one big program in
Safari); relief from baked height does not match direct evaluation (to be redesigned in Phase 2). Journey verified unchanged:
identical production bundle (17 of 17 chunks), and a clean build of the baseline commit vs the new build passed the parity
harness in all four pairings (36 screenshots each, DOM identical). Testing the harness itself found and fixed three weaknesses
(real-clock CSS animations, a random shooting star, a one-pair noise floor); see phase0-results.md section 3 and parity.md.
Normal, static (GitHub Pages) builds, typecheck, asset guard and universe check all pass.
Real phone (Motorola Edge 50 Pro, Adreno 720, Chrome 159, three cold runs): a 512 px face bakes in 12 ms and direct evaluation
costs 15.6 ms per frame (a whole frame), the baked sphere about 1 ms, so baking is mandatory on phones but must be spread over
frames (strips); no parallel shader compile there. Not verified: any iPhone/iPad, a budget phone, sustained load, or the
Journey's frame rate on a phone.

### 2026-12-17 - Explore Phase 1: connected shell (uncommitted)

Owner approved Phase 0 with conditions (iPhone benchmark runbook; F3/F12 handled architecturally; no GPU baking that blocks the
Journey; strip-bake measured beside the running Journey before adoption; F4 resolved before Phase 2; Journey unchanged and any
shared-renderer change through the parity harness; F7 left alone; budget Android, iPad, sustained-load and thermal stay on the
validation list). Built, all behind `?explore` and in a lazy chunk: `app/lib/universe/ephemeris.ts` (JPL approximate Keplerian
elements, checked: Earth heliocentric longitude 102 deg at perihelion, 180 deg at the March equinox) and `clock.ts`;
`engine/explore.ts` (own renderer and canvas, floating origin in km, logarithmic depth buffer, Sun, eight planets, orbits, seeded
sky, Director fly-to with log-distance interpolation, quality governor step-down only), `engine/compile.ts` (CompileScheduler: one
small program per job, compile only in a safe window, flights wait for their programs, ledger), `engine/shaders.ts`,
`engine/look.ts` (placeholder looks); `app/ui/explore/*` (HUD, overlay, hash routing `#explore/<body>`, inert page, fade-through-black
transition, entry button). The only change to the Journey is `scene/control.ts` plus a pause/resume hook in `scene/index.ts`
(behaviour-neutral until called). Added `tools/explore/run-checks.mjs`, `docs/iphone-benchmark.md`, `docs/procedural-fidelity.md`
(response to the owner's no-image-but-high-quality brief). Headless results: zero compiles while moving, Journey stops drawing
while Explore is open, scroll and hash restored exactly. Mac frame-time numbers were taken under heavy host load (other
processes, load average 100+; the unchanged Journey measured worse) and must be repeated on a quiet machine and on phones.

### 2026-12-17 - Phase 1 review follow-ups and procedural-fidelity prototype (uncommitted)

Owner reviewed Phase 1: run the Journey parity harness against a clean baseline, re-measure Explore on a quiet machine and a phone,
replace the fade through black with camera-based transitions, keep the planets as placeholders, then build a small procedural-fidelity
prototype (Earth, Jupiter, Saturn's rings) and wait for approval before any Phase 2. Owner also said to skip physical iPhone/iPad testing.

- **Transition rewritten** as a camera match-cut (`journeyControl.pause/resume/pose`, `engine/explore.ts` `beginMatched/flyToMatched`,
  `app/ui/explore/controller.ts`, `explore.css`): Journey freezes on its last frame, Explore matches the Journey's planet position and size,
  dissolves in, glides to the arrival view; exit reverses it. Details and limits in [explore-phase1.md](explore-phase1.md).
- **Parity:** clean baseline of `a7eb254` vs candidate, flag off: 36/36 screenshots within the noise floor; one build-chunking DOM
  difference (a merged stylesheet, verified lossless); flag on: only the entry button differs. See explore-phase1.md.
- **Checks re-run on the final build**, both profiles pass. Harness fix: the draw counter keyed the canvas by class name, which changed
  with the dissolve class.
- **Prototype** in `app/lib/universe/proto/` and `tools/fidelity/` (dev page `/lab` via `tools/gpu-bench/serve.mjs`): three detail levels, progressive strip
  baking, calibrated Earth (land 29 %, cloud 65 %), Jupiter with belts and the Great Red Spot, Saturn with real ring radii, ring and planet
  shadows, optional bloom. Results, limits and four owner questions in [procedural-prototype.md](procedural-prototype.md). Two of my own bugs
  found by the level comparison and fixed (fbm octave normalisation changing the geography per tier; painted clouds rotating with the body).
- Not done: phone timings (phone not connected), quiet-machine Mac timings, strip-bake beside the Journey, F4.

### 2026-12-17 - Validations for Phase 2 and stage 2.0 spikes

Owner approved the assessment, the gates and the open validation items ("everything is approved, go ahead"; iPad run skipped).

- **Parity harness fixed without weakening it:** stylesheet `<link>`s no longer count as elements (they were the Phase 1 false positive); a new
  rule-by-rule CSS check fails on any removed/changed/added rule and judges rule order by specificity and shared properties, with named, reasoned
  waivers; harness version 2; `--structure-only` quick mode. It found a real change the old harness hid (14 `.btn` rules now first in the merged
  stylesheet), analysed as harmless. Negative controls pass. Docs: [parity.md](parity.md), [explore-phase1.md](explore-phase1.md).
- **F4 closed:** baked gradient/normal channels, not derivatives of 8-bit height (Mac and phone agree).
- **Prototype measured on the physical phone** (Adreno 720) at all three levels; **Earth Low tone matched to High** with a closed-form airlight/sky veil.
- **Strip baking beside the live Journey:** harness built (`tools/gpu-bench/serve.mjs --journey`, `tools/fidelity/beside-journey.ts`); Mac run shows no
  measurable harm but the machine was too loaded to resolve small harm; phone run pending.
- **Stage 2.0 cost probes (dev pages only):** quadtree descent simulation (`tools/fidelity/tile-sim.mjs`), baked-3D-noise clouds (3.6 to 4x cheaper), precomputed
  atmosphere tables (136 KB, 4 to 5 ms per frame at 16 samples), GPU fluid for gas giants. Numbers and caveats in the assessment.
- Incident to remember: a diagnostic phone screenshot taken to see why a phone run had not reported showed the owner's personal screen. It was deleted
  immediately and not used; after that the phone was only checked by foreground-app name, and left alone when it was in use. Do not screenshot the owner's phone unless asked.
- Checks: `npm run typecheck`, `check:assets`, `check:universe` (264 checks) pass; both builds verified (see the closing report).

### 2026-12-18 - Tiled-surface spike, stage 2.0

- **Real tiled renderer on the Mac** (`app/lib/universe/proto/tiles.ts`, `tools/fidelity/tiles*.{html,ts}`, `run-tiles.mjs`, route `/tiles` in `tools/gpu-bench/serve.mjs`): cube-sphere quadtree, 256 px tiles in
  one texture array (slope + height, baked gradient per F4), GPU tile generation with a per-frame budget, parent fallback, skirts. Dev only, nothing in the site imports it.
- Findings (full numbers in the assessment, section 4): batched generation 2.7 to 3.5 ms per tile on the Mac; steady frame 4 to 6 ms; a view needs 110 to 250 tiles below 4,000 km at a strict LOD (the earlier
  simulation said about 50, so it was optimistic by 2 to 5x); a relaxed LOD removes 30 to 40 %; the cache needs about 1.3x the needed count (400 layers = 100 MB strict; the 160-layer first try thrashed);
  cold descents 12,000 to 400 km hold the frame lock at 4 tiles per frame in 5 s (2 frames of 33 ms), and at 1 to 2 tiles per frame in 20 s.
- The spike's picture is not photographic (noise terrain, analytic colour): it proves mechanics and cost only.
- Bugs found on the way: a `gl.finish()` timing that measured nothing (replaced by a one-pixel read-back); a descent test that reused a warm cache (added `clear()`); a terrain gain above 0.5 per octave
  that made slope grow toward the texel scale (noisy gradients), fixed with a banded model (coarse + detail whose gain drops to 0.5 below about 10 km).
- A live loop for the owner to watch: `/tiles?mode=view` (descent, linger, climb, repeat, with a readout).
- Commit identity changed by the owner's instruction: from now on every commit is authored only as `siddheshpawarcodes` (GitHub noreply address, no co-author line); AGENTS.md rule 10 updated. Earlier commits keep the old generic identity.
- Not done: phone runs (phone not connected), mips, displacement, tiles beside the live Journey.

### 2026-12-18 - Natural Earth data fetched for stage 2.1 (files are not in the repo)

Owner approved downloading two files ("yes download the two Natural Earth files"). Source: `https://naciscdn.org/naturalearth/10m/physical/`, kept in a scratch folder outside the repo
(raw shapefiles must never go under `public/` or `app/`; only a compact numeric table generated from them may).

| File | Bytes | SHA-256 | Version tag | Content |
|---|---|---|---|---|
| `ne_10m_coastline.zip` | 3,069,451 | `bfa04cdb...5484017` (full: `bfa04cdbcbef07ef90dfca1dabb48062eca29900a113df0f389303e255484017`) | 5.0.0-pre9 | 4,133 polylines, 410,957 points, lat -85.2 to 83.6 (no Antarctic mainland) |
| `ne_10m_land.zip` | 3,269,070 | `e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc` | 5.1.1 | 11 polygon records, 6,838 rings, 446,175 points, lat -90 to 83.6 (includes Antarctica) |

- Licence: Natural Earth's terms of use (checked 2026-12-18 on naturalearthdata.com) say all its vector and raster data is public domain. The licence text is not inside the zips.
- Compact size (`tools/fidelity/shp-stats.mjs`: Douglas-Peucker, quantised deltas, varint estimate): land at 2.2 km tolerance about 200 KB, at 1.1 km about 312 KB, at 5.6 km about 113 KB;
  coastline alone is 176 / 281 / 95 KB. The land polygons already contain the coast, so one dataset is enough for a land mask; the coastline file is only needed if stroked coast lines are wanted.
- Nothing is converted or used yet. At 1:10 million the data is good to about 1 to 2 km, so sub-2 km coast detail has to be procedural.

### 2026-12-18 - Stage 2.1b: Earth land table

- Natural Earth `ne_10m_land` 5.1.1 converted to a compact numeric table: `tools/data/build-earth-land.mjs` (Douglas-Peucker with latitude-corrected tolerance, seam and pole corners pinned,
  quantised to 1/400 degree, zigzag varints, base64) writes `app/lib/universe/data/earth-land.ts` (240.4 KB file, 182,067 table bytes, 3,797 rings, 75,540 points, 177 KB gzip).
  Tolerance **0.02 degree (2.22 km)**: the only requested value inside the 250 KB budget (0.01 degree is 369 KB; a one-line regeneration with `--tol 0.01` if the owner wants it); mean shift from the source 514 m, land area -0.04 %.
- `app/lib/universe/data/earth-land-decode.ts` (pure, import-free): `decodeLand` 4 ms, `rasteriseLand` 13 ms at 4096x2048, `landAt` exact with a grid index (0.08 microseconds per query, build 17 ms),
  `coastDistanceKm` (signed, circular, great-circle refined; 600 to 700 ms at 4096x2048, 179 ms at 2048x1024). Nothing imports it yet.
- `npm run check:earth` (111 checks): land fraction 28.76 %, 75 reference points, mask equals `landAt` on every pixel, antimeridian and pole, coast distance against brute force.
- Dataset facts: the Caspian is the one hole (water); lakes and the Aral Sea are land; **Antarctic ice shelves are water** (so 28.8 % sits below the usual 29.2 %; the ice shelves are the likely main reason, area not verified);
  the seam cuts Fiji, Wrangel and Chukotka into halves (one island half only 1.7 km wide collapses).
  Mask distance is good to half a pixel but blind to islands under a pixel (99th percentile 68 km), so coast placement and sub-2 km roughening need a vector distance (not built; design in `docs/stage-2-1-earth-land.md`).
- Open: phone timings (use 2048x1024 there; the 4096x2048 transform needs about 72 MB); lakes, ice shelves and sea ice as overlay layers (the lakes layer needs the owner's permission to download); vector `coastSignedDistanceKm`.

### 2026-12-18 - Stage 2.1g: Earth ocean and cloud tuning against the NASA reference (dev only)

- `earth-look.ts`: bluer in-scatter (saturation 1.8 around luminance in `atmoMarch`), deeper blue sea albedo, cloud opacity `density^1.5`, a finer wisp octave (shell only), cloud octaves capped at 8. Cover 66.8 % at bias 0.645; frames 9.0 / 19.3 / 16.8 ms (globe / 3000 km / 300 km). Details and what still differs: assessment section 4.
- Parallel sessions started (own worktrees and branches, not merged): Saturn rings fix (`saturn-rings`) and a first procedural Mars on the surface engine (`mars-procedural`, dev page only). Owner works until 18:00 IST on 2026-12-18 and resumes Monday.

### 2026-12-18 - Stage 2.1f: bake the Earth ground into the tiles (dev only)

- Engine: optional `SurfaceSource.bakeGlsl` renders a second tile array (`tAlbedo`, rgb stored as sqrt plus one value) once per texel and mip; the draw shader reads it as `gBaked`. Earth bakes land albedo (climate, snow, ice sheets) and sea-ice cover (`EARTH_BAKE_GLSL`).
- Measured on the Mac iGPU: regional frames 24.7 to 18.7 ms (3000 km) and 21.8 to 16.2 ms (300 km), look unchanged; tiles cost 5.8 ms instead of 2.1 ms and the cache doubles. Phone not run, so the Low tier is still unproven.
- Reference photos: the owner recommended NASA references for Earth, Jupiter, Saturn and Mars. They are for side-by-side comparison only, kept outside the repo (shared notes folder), never loaded by the site; not downloaded yet (needs the owner's yes on specific files).

### 2026-12-18 - Stages 2.1d to 2.1e: Earth look (dev only)

- `app/lib/universe/surface/earth-look.ts`: climate-driven ground, ice, ocean, one shared single-scattering atmosphere march (surface, limb shell, clouds), a cloud layer with coverage by circulation and cloud shadows on the ground, plus a map pass for numeric checks (cloud cover 68 % at the chosen bias; target about 67 %).
  Engine: `SurfaceSource.shadeGlsl` and `drawUniforms`, `sunUniform`; terrain octaves band-limited to the texels (`level + 2`). Views in the shared notes (`stage-2.1/earth-2.1d/`); details and the cost breakdown in the assessment, section 4.
- Honest status: recognisably Earth from orbit (continents, deserts, forests, ice, swirling clouds, thin blue limb, terminator) but not photographic; placeholder relief; 21 to 26 ms regional frames on the Mac iGPU (bake the ground into tiles next); a faint dotted pattern on big deserts is unresolved.

### 2026-12-18 - Stage 2.2: gas giants and Saturn's rings (dev only)

- New `app/lib/universe/giants/` (not imported by the site) and the `/giants` dev page (`tools/fidelity/giants-main.ts`, `run-giants.mjs`, `check-giants.mjs`); details and caveats in [stage-2-2-giants.md](stage-2-2-giants.md). Written by a background subagent, reviewed and committed by the main session.
- Fluid: cube sphere with an equiangular layout and direction-addressed state (no polar singularity), equivalent-barotropic vorticity with analytic jets, warm-started Jacobi, progressive and governed per tier. A four-species dye gives belts, zones,
  a maintained Great Red Spot, ovals, festoons and the Juno polar cyclones; Saturn gets a regular north polar hexagon. Look: precomputed transmittance table plus a shell ray march (limb darkening, haze, halo), Minnaert deck with terminator wrap.
- Rings: radial table authored in code, thin-layer single scattering with a multiple-scattering boost, dust forward scatter, planet shadow on the rings, ring shadow on the planet, thin edge-on line.
- Measured on the Mac (quiet): progressive bake 1.4 / 2.8 / 9.5 s (Jupiter Low / Medium / High); steady frame 1.1 to 2.8 ms at orbit; Saturn with rings 1.0 to 2.2 ms; memory held after the bake 2 / 8.5 / 34 MB. `check-giants.mjs`: seven Jupiter belts and zones within 1 degree of the authored table (limit 3), Saturn hexagon regular.
- **Not verified or unfinished:** every numeric input (belt latitudes, wind anchors, GRS size, hexagon size, ring radii, gaps, optical depths) is a recollection, not checked against a source, so the latitude check only proves the bake reproduces its own table; the solid-body advection test fails at a float read-back;
  a few frames per bake exceed 33 ms (worst 133 ms, probably shader compilation); no phone run; Uranus and Neptune are parameters only; Saturn's banding is blotchy, rings greyer than real, the planet's shadow cuts the rings with a hard straight edge and the ring shadow on the globe is streaky.
  Jupiter reads as Jupiter from orbit; the palette is stylised, not yet photographic. Rules kept: no raster, texture or model files, no loaders, no `Math.random`, no `setSize`.

### 2026-12-18 - Stage 2.2 ring fix: Saturn's rings against a Cassini photograph (dev only)

- Why: the rings were grey, the planet's shadow on them looked like a hard diagonal cut and the ring shadow on the globe was streaky. Compared against the NASA/JPL Cassini mosaic PIA08388 (kept outside the repo, never loaded or copied; asset policy kept). Details in [stage-2-2-giants.md](stage-2-2-giants.md) section 3b.
- **Finding:** the photograph shows the *unlit* face of the rings (camera about 40 degrees above the ring plane, sun about 16 degrees below it), so it is seen by transmitted light; my first comparison assumed the lit face and was wrong. The dev page has matching views (`ref`, `ref-close`, `ref-topdown`) and a lit-face one (`ref-lit`).
- Planet's shadow on the rings: the geometry (a half ellipse in the ring plane) was already right; the penumbra was a fixed width. Now it is the sun's angular radius times the distance along the sun line, plus half a pixel. A new check in `check-giants.mjs` measures the rendered shadow half-width in a straight-down view at three sun elevations against the analytic ellipse of the *oblate* planet: within 0.005 radii on 9 clean samples (the sphere formula would be off by up to 0.07).
- Ring shadow on the globe: sun-disc-smoothed transmittance (7 taps, mip from tap spacing), haze above the deck shadowed too, floor 1.2 %. Same structure and order as the photo (dark A line, light Cassini line, black B shadow, graded C fringe).
- Rings: real radii kept and listed in the file header (some inner C-ring gaps placed from memory and marked); optical-depth knots, plateau noise, warm albedos, gain 2.0, a diffuse-transmission term. Radial brightness is within about 20 % of the photo, **but the table was fitted to that photo, so it is not an independent test, and the optical depths are fitted shapes, not measured profiles**. 33 minor gaps are illustrative, not real.
- Measured on the Mac (shared GPU, load about 3.5 to 4): bake 1.05 / 2.6 / 7.0 s (Low / Medium / High, Saturn), steady Saturn frame 1.2 / 1.5 / 2.1 ms at orbit; the ring shadow kernel is below the noise at Medium. One 650 ms frame while baking at High did not repeat at that size (183 ms in a repeat). Jupiter belt and Saturn hexagon checks unchanged and passing.
- Still different from the photo: paler, more banded globe; fewer sharp gaps and ringlets; the B ring shadow is dark brown, not black; no planet-shine, ringshine, spokes or moons; outer A band 76 to 80 against 92 to 100; the lit-face regime was only checked by eye; not run on a phone.

### 2026-12-18 - Stage 2.1 started: surface engine v1

- Owner approved the roadmap ("Start 2.1"). Side sessions could not start (the repository has to be trusted in Claude Desktop first; three attempts left failed rows), so the two independent tracks run as background subagents in this checkout
  with disjoint files: Earth land table (`tools/data/*`, `app/lib/universe/data/*`) and gas giants (`app/lib/universe/giants/*`); the main session does the surface engine and commits for them.
- **Surface engine v1** `app/lib/universe/surface/engine.ts` + `/surface` test page (`tools/fidelity/surface-main.ts`): pluggable height source, mips by band-limited re-evaluation (shimmer 6 to 8x lower after a viewport fix, see the assessment), aux channel, tier presets, frame-time-driven budget.
  Found that `WebGLArrayRenderTarget` ignores filter options (spike was sampled nearest). Details in the assessment, section 4.
- **Bug found while drawing Earth:** three keeps the full-size viewport when rendering into a smaller mip level, so each mip got only a zoomed corner of its tile (tile-sized colour steps on the globe). Fixed with `rt.viewport` per level;
  the committed shimmer figure (14 to 17x) was wrong and is now 6 to 8x (0.463 to 0.057 at 400 km, 1.163 to 0.181 at 150 km). Tile cost re-measured on a quiet Mac: 3.0 to 4.0 ms with mips.
- **Earth on the engine (stage 2.1c):** `surface/earth.ts` builds a coast-distance texture from the land table and roughens the coast procedurally; continents render in the right places from 25,000 km down to 300 km. Placeholder terrain and palette.
  The engine gained `SurfaceSource.uniforms` / `uniformsGlsl` for a body's own data textures.
- Commit identity: `siddheshpawarcodes` only (AGENTS.md rule 10).

### 2026-12-18 - Stage 2.3 first cut: procedural Mars source (dev page only)

- New `app/lib/universe/surface/mars.ts` (`createMarsSource`, `createMarsLook`) and an `only=mars` block in `tools/fidelity/surface-main.ts`; design, parameters (all recalled from memory) and the list of what differs from the NASA photo in [stage-2-3-mars.md](stage-2-3-mars.md).
- Colour, dust haze, limb, craters, Valles trench and a polar cap with spiral troughs render and cost 2.6 to 4.6 ms per frame on the Mac (tile 10.2 / 19.3 ms at level 6 / 9 with the colour bake). The site, `app/lib/scene/*`, `public/` and the Mars JPEG allow-list are untouched.
- **Engine bug fixed:** `SurfaceEngine.fixMips` bound textures with raw GL calls, leaving three's binding cache stale, so tile heights could read as zero depending on texture-unit order (Earth was lucky). It now goes through `renderer.state`. Details in the doc.

## Lessons learned (short)

- Profile before optimising: the planet shader, not the geometry, was the bottleneck.
- Anything that clears or resizes the canvas shows as flicker; anything that blurs the canvas costs a lot.
- Preview browsers without a GPU are only good for correctness, not smoothness.
- Test phone layouts in a 375 px iframe and compare `scrollWidth` to the viewport width.
- A bundler-managed Web Worker (`new Worker(new URL(...))`) never started in Next's dev server; a worker built from a
  self-contained function's source text works everywhere.
- GitHub needs Pages enabled (Source: GitHub Actions) *before* the first deploy can succeed.
