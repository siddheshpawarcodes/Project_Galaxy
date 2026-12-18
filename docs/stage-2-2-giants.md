# Stage 2.2: production gas giants and Saturn's rings (dev only)

Status 2026-12-18: Jupiter and Saturn render and bake on the Mac; nothing in the site imports this code (`app/lib/universe/giants/`), it is
reachable only through the dev page `/giants` of `tools/gpu-bench/serve.mjs`. Everything is generated in code (asset policy holds;
`npm run check:assets` and `npm run typecheck` pass). Not run on a phone. **Not finished:** see "What is not done or not verified".
Saturn's rings were reworked in a second pass the same day (section 3b: shadows, structure, colour, compared against a NASA/JPL Cassini photograph).

## Entry point

```ts
const g = createGiant(renderer, SATURN_FULL, GIANT_TIERS[1], { scale: 1 });   // JUPITER, SATURN_FULL, or any GiantParams
scene.add(g.object3d);
// each frame
g.bakeStep(lastFrameMs);                       // progressive, governed; no-op once complete (then the solver memory is released)
g.update(camera, sunDirWorld, spinAngleRad);
```

`GiantParams` (`params.ts`) is documented field by field. Uranus and Neptune are parameters only: weak winds and bands, strong methane
absorption in `atmosphere.absorb`, optional `rings`. `URANUS_SKETCH` / `NEPTUNE_SKETCH` exist to prove the plumbing; they are untuned and were
not rendered in this stage. Tiers (`GIANT_TIERS`): Low (flow 64, dye 256), Medium (96, 512), High (144, 1024) texels per cube face edge. All
tiers simulate the same total time, so they show the same world at different sharpness.

## 1. Fluid bake without polar distortion

**Formulation: a cube sphere with an equiangular texel layout, state addressed by 3D direction.**

- Why not equirectangular (the prototype): a texel at 85 degrees is 11x narrower than at the equator. Eddies are squeezed, the Poisson solve
  becomes stiff near the poles (so the prototype's single dye channel pinched and smeared there), and a pole needs a special treatment.
- Why not a classic cube sphere with edge exchange: halo bookkeeping and rotating vectors across 12 edges and 8 corners.
- What it does: state lives in six-face cube render targets. Every texel position goes through `eaDir(face, uv)` (equiangular: uniform in angle
  along each face axis, texel areas vary about 1.3x over the sphere; the hardware's gnomonic layout would vary 5x) and every lookup through
  `eaLookup(dir)`, which remaps a direction so that the hardware's seamless cube filtering returns the equiangular texel. The face-edge exchange
  is therefore done by the hardware, velocity is a 3D tangent vector so nothing is rotated across edges, and the pole is the centre of the +Y
  face: it has no special code. Consumers of the albedo cube must use `eaLookup` (the body shader does).
- Equations: equivalent-barotropic vorticity on the rotating unit sphere. The zonal jets are analytic (a 1D latitude table from monotone cubic
  interpolation of wind anchors), the solver carries the eddy part. Potential vorticity Q = Q_jet + Q' + F sin(lat) is advected
  semi-Lagrangian (RK2); the planetary term is exact. `laplacian(psi') - psi'/Ld^2 = Q'` is solved by warm-started Jacobi with a 4-point
  geodesic stencil whose axes alternate by 45 degrees; `Ld` (`flow.deformation`, 0.06 rad) screens the large scales, which is what lets the Great
  Red Spot stay an oval instead of smearing the neighbouring belts (tuned by eye: with a larger `Ld` the GRS became a U-shaped plume).
  Vortices (GRS, ovals, polar cyclones) are nudged towards their target profile; random stirring and decay keep the belts turbulent.
- Dye: four species (cloud, brown chromophore, red chromophore, haze) at the higher dye resolution, advected with RK2 and a 5-tap Catmull-Rom
  (bilinear alone diffuses the dye away within a few hundred steps), relaxed towards the band table, fed by vortices, festoons and small-scale
  seeds. Species become colour in `FL_ALBEDO` (bright cloud deck over a dark deep layer, absorbed by chromophores, veiled by haze).
- A vortex smaller than about 3 flow texels is not resolved (Low tier showed square-spiral artefacts at the pole): its flow radius is widened to
  3 texels, the dye keeps the true size.
- Budget: one step = velocity, dye, vorticity, then K Jacobi sweeps, each drawn once per face. `step(n)` runs n steps; `budget(lastFrameMs)` is a
  small governor (cuts steps when a frame passes 28 ms, skips above 45 ms, creeps back up after 20 calm frames). `perFrame` per tier: 3 / 2 / 2.
  The albedo cube (8 bit, mipmapped once per refresh by toggling `generateMipmaps` around the last face) is refreshed every 20 / 30 / 40 steps and
  at the end, so the planet is usable (and visibly sharpening) while baking. The solver state is float32 when `OES_texture_float_linear` exists, else half
  float (this Mac: float32). The solver is freed when the bake completes.

### Pole proof

- Images (notes folder `stage-2.1/gas-giants/`): `proof-jupiter-pole-south-Medium.jpg` (the Juno 1+5 south polar cyclones: round, evenly spaced,
  nothing pinched), `proof-jupiter-pole-north-Medium.jpg`, `proof-saturn-hexagon-pole-Medium.jpg` (a regular hexagon), and the `*-pole.jpg` scene
  views. The pole views are azimuthal projections of the baked cube (`debug.ts`).
- Numeric: `check-giants.mjs` measures the Saturn hexagon's edge radius against azimuth and takes its Fourier amplitudes. Medium result:
  mean colatitude 12.95 degrees (target 12.6), m = 6 amplitude 4.25 % of the radius, every other m <= 0.34 % (ratio 12.4, threshold 3). PASS.
- Analytic: an equirectangular grid has texel width ~ cos(lat): Poisson conditioning and eddy squeezing scale with it. The cube layout has no such factor.
- **Not done:** the planned solid-body-rotation advection test (a cosine bell once around axes through the poles, across the poles and through the
  cube corners, `validate.ts: advectionTest`, `?mode=advect`) does not run: it fails at the float cube read-back (`readRenderTargetPixels`
  throws "parameter 2 is not of type WebGLFramebuffer"). The code is in place but unverified; I did not have time to find the cause. So there is no
  L2-error number for the pole and edge transport.
- Known cosmetic issue: the north Jupiter ring of 8 cyclones is only faintly visible (the south 1+5 is clear); a few straight line segments remain
  near the pole in the Low tier.

## 2. Look

- Atmosphere (`atmosphere.ts`, `glsl-look.ts`): precomputed transmittance table (256 x 64 half float, Bruneton/Hillaire addressing, rendered once at
  creation), Rayleigh (per colour), grey haze with Henyey-Greenstein asymmetry, optional absorber (methane). One ray march through the thin shell per
  pixel (6 / 10 / 16 samples, concentrated at the closest approach for limb rays) gives limb darkening, the blue-grey limb haze and the thin halo
  outside the disc. The deck is Minnaert-lit with a terminator wrap; the sky light is stood in for by returning 30 % of the removed sunlight (there is
  no multiple-scattering table, so this is a stand-in). The scale height is exaggerated for Jupiter (50 km against about 27 km true) to keep the
  grazing-ray geometry conditioned.
- Oblateness: the shell mesh is squashed in the vertex shader; rays are marched in sphere space (the space of the solver, whose latitude is the
  parametric latitude), normals and lights are evaluated in true space. Path lengths are off by up to the flattening (0.065 / 0.098), which is invisible at these optical depths.
- Close range: an isotropic warped ridged-noise layer fades in where a pixel is smaller than a dye texel (not streak-aligned: it reads as texture, not as filaments).
- Great Red Spot: ring-profile forced vortex at 22.2 S, about 18,400 x 13,200 km (full extent), kept by nudging; Oval BA, white ovals, an NTrZ oval,
  festoons at 7N, Juno polar cyclones are in `JUPITER`. Saturn: muted bands, hexagon (displaced band edge plus a pinned dye edge), polar vortices.
- Draw order: body shell (premultiplied alpha, writes depth) then ring disc.

## 3. Rings (`rings-data.ts`, `glsl-rings.ts`, `rings.ts`)

- Radial table authored in code (C, B, A, Cassini division with eight named gaps, Encke and Keeler gaps, Roche division, F ring, a few ringlets),
  turned into two half-float profile textures with CPU mip chains (4096 texels on Low/Medium, 8192 on High; about 8 km per texel on High). The table
  is typical optical depth plus noise, not a measured profile; sources and caveats are in the file header.
- Shading: the standard single-scattering thin-layer formulas (reflected and transmitted, Chandrasekhar/Cuzzi) with a multiple-scattering boost,
  a backscattering particle phase function with an opposition surge, and a forward-scattering dust phase blended by the dust fraction (C ring and
  Cassini division glow when backlit). The F ring and Roche division are dusty.
- Planet shadow on the rings and ring shadow on the planet: see 3b (the first version had a fixed penumbra and an aliased, streaky ring shadow).
- Edge-on: the disc is lifted by a render-only minimum apparent tilt (0.006) in the vertex shader while shading uses the true geometry, so a thin
  line stays visible (`rings-edge-on.jpg`); there it breaks into dashes where it crosses the planet.
- Close range: footprint-faded ringlet noise (3 octaves), density waves (8 illustrative wave trains, chirped, m-armed) and particle speckle.

## 3b. Ring fix (second pass, 2026-12-18)

Trigger: the rings looked weak next to a real photograph. The comparison image is the NASA/JPL Cassini mosaic PIA08388, kept **outside the repo** (it
was used only to compare renders by eye and by a radial brightness profile; nothing was copied from it, nothing loads it).

**What the photograph is.** It shows the **unlit face** of the rings: the camera about 40 degrees north of the ring plane at roughly 14 radii, the sun
about 16 degrees **south** of the plane and 90 degrees to the left (I inferred this from the ring ellipse, the position of the ring-shadow band on the
globe, about +12 to +38 degrees latitude near the terminator, and the brightness pattern; it is an estimate, not metadata). So the rings are seen by
*transmitted* light: the thick B ring is dark, the A ring and the inner B ring are bright, the Cassini division is dark, and the planet's shadow
on the rings is a black wedge. My first comparison used the sun on the camera's side and was wrong; the dev page now has the matching views.
Same-camera views (all Saturn, Medium tier, `?only=` selects them): `ref` (the photo's geometry), `ref-lit` (same camera, sun on the camera's side),
`ref-close` (the globe's shadow band and the left rings), `ref-topdown` (straight down on the ring plane).

What changed (files in `app/lib/universe/giants/` unless stated):
- **Planet's shadow on the rings** (`glsl-rings.ts`). It was already a geometrically right cylinder shadow (it is a half ellipse in the ring plane: 2 radii
  wide at the planet, narrowing to a tip at 1/sin(sun elevation) radii; the straight edges that converge in perspective are correct and match the photo), so
  there was no diagonal bug to fix; the apparent diagonal cut came from viewing it at a low camera elevation. What was wrong was the fixed penumbra. Now the penumbra
  half-width is the sun's angular radius (4.8e-4 rad at Saturn, `GiantOptions.sunAngularRadius`) times the distance to the planet along the sun line, plus
  half a pixel of anti-aliasing: tiny, growing with distance, as a real shadow. **Measured** (`check-giants.mjs`, straight-down view, three sun elevations,
  nine clean samples): the half-width of the shadow strip equals the analytic ellipse of the *oblate* planet's shadow cylinder to within 0.005 radii (about 1 pixel
  at 188 px per radius; typical error 0.001 to 0.003), edge width 1 pixel. Note the oblateness matters: the sphere formula is off by up to 0.07 radii at
  25 degrees sun elevation.
- **Ring shadow on the globe** (`glsl-look.ts`). It was an optical-depth lookup of one blurred mip level, aliased into streaks, and the haze above the deck
  was not shadowed (so the shadow looked blue-grey). Now: the transmittance `exp(-tau/mu0)` is averaged over the sun's disc projected on the ring plane
  (7 taps, semicircle weights, width = path length times angular radius divided by the sun elevation sine, about 100 to 500 km at Saturn, never narrower than a
  pixel), mip level chosen from the tap spacing, averaging over *transmittance* (thin rings and gaps are non-linear), the haze above the deck is shadowed by the same
  factor, and the floor of forward-scattered light is 1.2 %. The result is a smooth band with crisp edges whose darkness follows the optical depth: thin dark A-ring
  shadow, a light line for the Cassini division, black B-ring shadow, a graded fringe for the C ring: the same order and shape as the photograph.
- **Ring structure and optical depth** (`rings-data.ts`, `params.ts`): optional piecewise-linear `knots` per segment (C ring plateaus, B ring rising from about
  0.6 to 4.5, a Cassini division that is emptier at its inner edge with a ramp toward the A ring, an A ring that is denser inside (about 2) and thinner outside
  the Encke gap, a thinner and brighter outer A ring), plateau noise (sharp-edged radial bands instead of smooth blur) and 33 illustrative minor gaps
  (`MINOR_GAPS`; pseudo-random positions, **not real gaps**; the named gaps are the real ones listed in the file header).
- **Colour and brightness** (`rings-data.ts`, `rings.ts`, `glsl-rings.ts`): warm grey-brown albedos (A and B warmer, C and the Cassini division greyer; C
  particles darker, about 0.2), gain 1.7 to 2.0, and a diffuse-transmission term that decays slowly with optical depth so the middle of the B ring is a dark
  brown (about the photo's level) instead of black on its unlit face.
- Dev page: `?only=a,b` renders just those views, `?notime=1` skips the steady-frame timing, `?ringcheck=1` runs the shadow-geometry measurement, `dbg=5` shows the
  ring-shadow factor on the globe.

**Radial brightness against the photograph** (rendered `ref` view against the photo, mean luminance over bins of 2000 km, same geometry; the table was tuned to
this, so it is a fit, not an independent test; 8-bit values): C ring 14 to 31 against 16 to 31; inner B ring 65 against 54 to 74; middle and outer B ring 28 to 37
against 27 to 31; Cassini division 24 and 48 against 17 and 48; A ring 53 to 63 (inner) and 76 to 80 (outer) against 41 to 67 and 66 to 92. The A ring colour
ratios (G/R, B/R) are 0.92/0.84 against the photo's 0.91/0.83. **The optical-depth knots are therefore fitted shapes, not measured profiles.** Brightness of
the lit globe (95th percentile 206 against 199) is comparable.

**Status of the old thresholds.** The ring shader's earlier "numbers" were typical-value plateaus with no check at all; there are no old ring thresholds. The
belt/zone and hexagon thresholds of `check-giants.mjs` (belt centre within 3 degrees, contrast at least 10 %, hexagon ratio at least 3) are unchanged and
the fluid was not touched; they were re-run after this change (results below). A new check was added for the planet's shadow geometry (half-width within
0.006 radii on the clean samples, at least 8 clean samples).

**Results after the fix (`node tools/fidelity/check-giants.mjs --tier 1`, Medium; the ring check runs at Low): all three parts pass.** Jupiter: seven belts and
zones, centre errors 0.88 / 0 / 0.63 / 0.25 / 0 / 0.25 / 0.75 degrees (NEB, SEB, NTB, STB, NTrZ, STrZ, EZ), contrasts 0.11 to 4.07 (the fluid code was not touched). Saturn
hexagon: mean colatitude 12.95 degrees against 12.6 expected, ratio of the sixth harmonic to the next 12.4. Planet's shadow on the rings: 9 clean samples of 18
(the others have an edge wider than 3 pixels, so the sub-pixel edge position is less reliable; they are printed and within 0.03 radii except one at 0.10 and one where no edge was found, and are not counted, and I did not investigate why those edges are wider), clean errors 0.0001 to 0.0047 radii.
`npm run typecheck` and `npm run check:assets` pass.

**Still different from the photograph (honest list).**
- The globe: ours is a pale cream with strong banding; the photo's lit side is a more saturated golden-orange in the south and a muted grey-blue in the
  north, with finer detail. (Not part of this fix; the palette and the fluid were left alone.)
- The rings' fine structure: the photo has many sharp thin gaps and ringlets (Encke and Keeler lines, bright ringlets in the inner B ring, finer striation in
  the A ring); ours is softer and less contrasted, and our minor gaps are random, not the real ones.
- The B ring in the photo has sharper brightness steps; the very bright outer A ring band is 76 to 80 here against 92 to 100.
- The ring shadow on the globe is dark brown (about 1 to 2 % light left), the photo's B-ring shadow is closer to black, and the photo's C-ring fringe is
  smoother and longer.
- No planetshine or ringshine on the night side or in the planet's shadow, no spokes, no moons, no haze glow at the dark limb (the photo shows a thin bluish
  rim at the top limb).
- The lit-face regime (`ref-lit`) was only checked by eye: B ring slightly brighter than A, C ring dark, gaps dark. No photograph was used for it.
- Not run on a phone.

## Numbers measured on this Mac

Intel Iris Plus (Metal via ANGLE) in headless Chrome, 1280 x 720, pixel ratio 1, vsync 60 Hz. Timed runs went through the shared GPU lock;
load average 2.2 at the start and 2.0 at the end of the batch (the machine is shared, so treat the third digit as noise; a first attempt at a load of 41 was discarded).
Raw files are in the notes folder (`timing-*.json`).

| | Low | Medium | High |
|---|---|---|---|
| Solver steps (Jupiter / Saturn) | 195 / 159 | 292 / 239 | 437 / 358 |
| Bake wall time, progressive with a live frame each step batch (Jupiter / Saturn) | 1.35 s / 1.35 s | 2.75 s / 2.28 s | 9.5 s / 6.5 s |
| Frame time while baking, median / p95 | 16.7 / 16.8 ms | 16.7 / 16.8 ms | 16.7 / 33.4 ms |
| Frames over 33.5 ms while baking (Jupiter, Saturn) | 2 of 74, 1 of 78 | 2 of 159, 2 of 132 | 7 of 438, 4 of 342 |
| Worst frame while baking (Jupiter) | 83 ms | 83 ms | 133 ms |
| Steady frame, Jupiter orbit / near / limb (GPU, median) | 1.1 / 2.2 / 2.3 ms | 1.8 / 4.8 / 4.8 ms | 2.8 / 6.3 / 6.3 ms |
| Steady frame, Saturn orbit (planet + rings) | 1.0 ms | 1.5 ms | 2.2 ms |
| Steady frame, Saturn rings edge-on / radial | 0.7 / 0.8 ms | 1.3 / 0.7 ms | 1.8 / 0.8 ms |
| Memory held after the bake (albedo cube with mips + tables) | 2.2 MB | 8.5 MB | 34 MB (+0.35 MB rings) |
| Solver memory during the bake (released afterwards) | 8 MB | 29 MB | 110 MB |

- **Re-measured after the ring fix (Saturn, 1280 x 720, shared GPU lock, load average about 3.5 to 4, higher than for the table above):** progressive bake 1.05 / 2.6 / 7.0 s
  (Low / Medium / High; Medium 2.27 s on the same code before the fix, so the spread is machine load, the fluid is untouched); frame time while baking p50 16.7 ms at every tier, p95 16.7 / 16.8 / 33.4 ms,
  frames over 33.5 ms 1 / 1 / 6; steady Saturn frame at orbit 1.17 / 1.54 / 2.14 ms (before the fix at Medium 1.48), `near` 2.56 / 4.75 / 6.28 ms, rings edge-on 0.88 / 1.30 / 1.88 ms, rings radial
  0.63 / 0.82 / 0.83 ms, and the new `ref` view (rings shadow on the globe, the 7-tap kernel) 1.16 / 1.94 / 2.85 ms (Medium before the fix, same view with the sun on the camera's side: 1.90 ms). The ring shadow
  kernel is therefore not measurable above the noise at Medium. Ring table memory is unchanged (0.17 MB Medium, 0.35 MB High). The worst frame while baking at High was 650 ms in the first run and 183 ms in a repeat (bake 7.0 s then 6.5 s, 6 frames over 33.5 ms both times, 336 frames in the repeat): one isolated spike of that size did not repeat at the same size, so I read it as load on the shared machine, not as the new shader, but one repeat does not prove that.
- The "no frame over about 33 ms" goal is **not fully met**: most frames sit at the vsync interval, but a handful per bake exceed 33 ms at every tier
  (the worst ones are the first frames, which include shader compilation, I did not separate them) and High has 7 of 438. Per-step GPU cost was not
  measured separately: the bake is limited by `perFrame` x 60 Hz, and the governor did not need to cut it on this Mac.
- Ring cost: the whole Saturn frame (body, atmosphere march and rings) is 1.0 / 1.5 / 2.2 ms at orbit, so the rings are inside the 2 ms target; the ring pass
  alone was not isolated.
- The `near` and `limb` views are the expensive ones (the whole screen is deck with the detail layer): 2.2 / 4.8 / 6.3 ms.
- Phone: **not run, estimate only.** The prototype's fluid step cost about the same on the phone as on this Mac (12.5 vs 13.8 ms for its 1024 x 512 grid), and the
  prototype's gas-giant surface shaders took 7-15 ms of a 16.7 ms frame at 2x pixel ratio. My bodies are heavier per pixel than the prototype's
  (the atmosphere march), so expect High to need the dpr capped near 1.25-1.5 on a phone and Low or Medium to be the phone tiers; the bake should take 2-4x the Mac
  wall time at the same per-frame step budget, with the governor cutting steps. The owner's phone is the only way to know.

## Published latitudes the check asserts (Jupiter)

`tools/fidelity/check-giants.mjs` bakes at Medium, computes the area-weighted zonal-mean luminance against planetographic latitude, finds the centre of
each band as the midpoint of its full width at half depth around the extremum, and asserts that it is within 3 degrees of the published centre and that
the contrast with the surroundings is at least 10 %.

| Band | Published extent (planetographic) | Centre asserted | Baked centre (Medium) | Error |
|---|---|---|---|---|
| NEB (belt) | 7 to 17 N | 12 | 11.1 | 0.9 |
| NTB (belt) | 24 to 31 N | 27.5 | 26.9 | 0.6 |
| SEB (belt) | 7 to 20 S | -13.5 | -13.5 | 0.0 |
| STB (belt) | 27 to 32 S | -29.5 | -29.3 | 0.3 |
| EZ (zone) | 7 S to 7 N | 0 | -0.8 | 0.8 |
| NTrZ (zone) | 17 to 24 N | 20.5 | 20.5 | 0.0 |
| STrZ (zone) | 20 to 27 S | -23.5 | -23.8 | 0.3 |

All seven pass. **What this does and does not show:** the extents come from my memory of Rogers (1995, "The Giant Planet Jupiter") and common
descriptions of the belts and zones; I had no network access and **did not verify any of them against a source**. The band table that drives the bake
(`JUPITER_BANDS`) was authored from the same numbers, so the check proves the bake reproduces the table, not that the table is right. The wind anchors are
stylised (jets sit on the band edges with the right sign of shear and roughly the remembered peak speeds, +150 m/s at 23.5 N after Porco et al. 2003), not a
fit to the Cassini profile. A first version of the check took the darkest point of each band and failed the SEB by 4.3 degrees (the darkness sits in the
band's northern half); I switched to the half-depth centre and report both numbers in the JSON (`extremumLat`). The check was run at Medium only.
Saturn's band latitudes, the GRS size (Sanchez-Lavega et al. 2008), the polar cyclone positions (Adriani et al. 2018), the hexagon geometry (Godfrey 1988;
apothem 12,560 km) and every ring radius, gap width and optical depth are likewise unverified recollections.

## What is not done or not verified

- The advection test (above). No L2 number for pole and edge transport.
- Phone: nothing measured. The belt check and the hexagon check ran at Medium only (Low and High not checked).
- Looks: Jupiter reads as Jupiter but is a stylised palette (belts orange-red, GRS pale orange, a lavender cast in the polar caps); the near view's detail
  layer is generic noise, not photographic filaments. Saturn's banding is blotchy and low-contrast (its vortex amplitudes and stirring were not retuned after
  the Jupiter tuning). The rings were reworked in section 3b (colour now warm, shadows fixed, structure fitted to a photograph); the list of what still differs is there.
  The density waves are not visible even at the closest ring view (about 1.4 km per pixel is not enough for 8-18 km waves at this fov); the grain is subtle. No ring
  spokes, no planet-shine on the unlit rings, no multiple-scattering table, no moons.
- Uranus and Neptune: parameter sketches only, never rendered here.
- (Fixed in 3b) The penumbrae are now derived from the sun's angular size; the planet's shadow on the rings was always geometrically right (a half ellipse), its hard
  edge is correct and matches the photograph.
- `mode=advect` in the dev page is broken; `mode=maps` and `mode=scene` and `mode=check` work.

## Files

`app/lib/universe/giants/`: `params.ts` (types, tiers, Jupiter/Saturn/sketch parameter sets), `tables.ts` (jet and band tables), `glsl-fluid.ts` and `fluid.ts` (solver),
`glsl-look.ts`, `atmosphere.ts` (look), `rings-data.ts`, `glsl-rings.ts`, `rings.ts` (rings), `giant.ts` (`createGiant`), `index.ts`, `debug.ts` (map and pole views),
`validate.ts` (checks). Dev: `tools/fidelity/giants.html`, `giants-main.ts`, `run-giants.mjs`, `check-giants.mjs`; one route line in `tools/gpu-bench/serve.mjs`.

Run: `node tools/gpu-bench/serve.mjs --out <folder> --port 8791`, then
`node tools/fidelity/run-giants.mjs --url "http://localhost:8791/giants?planet=saturn&tier=1&mode=scene" --out <folder>` (modes `scene`, `maps` with `&fields=1`, `check`),
and `node tools/fidelity/check-giants.mjs --tier 1`.

## Worklog entry (to merge)

2026-12-18 - Stage 2.2 (gas giants and Saturn's rings), dev only. New `app/lib/universe/giants/` (not imported by the site) and `/giants` dev page.
Fluid: cube-sphere with an equiangular layout and direction-addressed state (no polar singularity; hardware does the face-edge exchange), equivalent-barotropic
vorticity with analytic jets, warm-started Jacobi, progressive and governed (steps per frame per tier). Four-species dye gives belts, zones, a maintained Great
Red Spot, ovals, festoons, Juno polar cyclones; Saturn gets a regular north polar hexagon (m = 6 amplitude 4.3 %, 12x the next harmonic). Look: precomputed
transmittance table plus a shell ray march (limb darkening, haze, halo), Minnaert deck with terminator wrap. Rings: cited-from-memory radial table, thin-layer
single scattering with multiple-scattering boost, dust forward scatter, planet shadow on the rings, ring shadow on the planet, edge-on line. Checks:
`check-giants.mjs` (seven Jupiter belts and zones within 3 degrees of the table; Saturn hexagon regularity) pass at Medium. Measured on the Mac:
progressive bake 1.4 / 2.8 / 9.5 s (Jupiter Low / Medium / High), steady frame 1.1-2.8 ms orbit, Saturn with rings 1.0-2.2 ms. Unfinished: the solid-body
advection test (read-back bug), phone run, Uranus/Neptune renders, ring colour and wave visibility. All numeric inputs are unverified recollections (see doc).
Rules kept: no raster/texture/model files, no loaders, no `Math.random`, no `setSize` in the library, no material change while visible.
