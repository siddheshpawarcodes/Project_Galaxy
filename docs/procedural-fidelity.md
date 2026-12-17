# Procedural fidelity study: how far code-only rendering can go

Written in response to the owner's brief (2026-12-17): keep the no-image-texture policy (AGENTS.md rule 11), but do not let it cap
visual quality or realism; scientific numbers are welcome as inputs; where a procedural approach cannot convincingly deliver an
effect, **say so** instead of quietly settling for less. This is a study and a decision list, not Phase 2 work. Nothing here is built
yet, and the Phase 1 planet look (`app/lib/universe/engine/look.ts`) is an openly labelled placeholder: coloured, banded or blotchy
spheres. It is not the quality target.

What the policy allows: any picture produced by code at run time (noise, analytic shapes, GPU passes that render into a
render-target), and any **number** from the literature (radii, albedos, band latitudes, ring boundaries, crater counts, feature
coordinates). What it forbids: image, video, texture or model files, and anything fetched as one.

## 1. The toolbox and what each piece buys

| Technique | Used for | Cost / notes (Phase 0 phone numbers where measured) |
|---|---|---|
| 3D fBm, ridged and domain-warped noise (no UV seams) | continents, mountains, cloud decks, storm texture | Direct per-pixel is too heavy for a whole sphere on a phone (15.6 ms/frame); **bake once, draw cheaply** (baked sphere 1.05 ms/frame) |
| Cube-map bake in render-targets (generated in code) | base albedo, height, roughness, cloud cover | 512 px face 12.1 ms, 1024 px face 25.9 ms on the phone; must be strip-scheduled beside the Journey (condition 4) |
| Worley/Voronoi + analytic crater profile (bowl, rim, ejecta rays, size-frequency law) | Mercury, Moon, Mars, Callisto, dwarf planets | Cheap; craters near the camera can be added per pixel at high zoom |
| Hypsometric remap and biome from altitude, latitude, moisture | Earth/Mars land cover, snow lines, ocean depth shading | Cheap, big realism gain |
| Float octave count (`uOct`) with distance-driven detail | "infinite zoom" detail with no storage | Already in the Phase 1 shaders; fixed cost per pixel is bounded |
| Single-scattering atmosphere (Rayleigh + Mie, 6-8 view samples + 3 light samples) | blue limb, red sunsets, haze, Venus/Titan/Mars skies | About 1 ms at phone resolution; no multiple scattering |
| Analytic sphere/cylinder occlusion in the shader | eclipses, moon shadows on Jupiter, ring shadow on Saturn, planetshine | Almost free and very convincing |
| Radial 1D noise + known ring boundaries + forward/back-scatter phase | Saturn/Uranus/Neptune rings | Cheap; near-camera instanced particles for the "you are inside the rings" moment |
| Zonal-shear warp of noise by latitude (differential rotation) and analytic vortices | Jupiter/Saturn/Neptune bands, Great Red Spot, polar hexagon | Cheap; looks fluid but is not a simulation |
| Cell noise + limb-darkening law + billboard streamers | the Sun: granulation, spots, corona, prominences | Cheap; HDR bloom faked with additive quads |
| Additive point sprites and instanced particles | stars, asteroid belts, comet tails, ring dust | Fill-rate bound on phones; budgeted per tier |
| ACES-style tone mapping with distance-based exposure | the Sun being 1e5 times brighter than Neptune's daylight | Cheap; needs care with the logarithmic depth buffer |

## 2. What "scientific numbers as inputs" can do (the biggest quality lever)

Noise alone gives *plausible* planets; numbers give *recognisable* ones. All of these are a few hundred numbers in a table, not images:

- **Mars:** Olympus Mons, Tharsis, Valles Marineris, Hellas, the hemispheric dichotomy and polar caps as analytic features at
  their true latitude/longitude and heights, with noise filling in the rest. This is what would replace the temporary Mars
  photograph (Phase 2a) while staying recognisably Mars.
- **Jupiter/Saturn:** band latitudes and colours, the Great Red Spot's position and size, Saturn's polar hexagon, ring boundaries
  and gaps (Cassini division, Encke gap) at their real radii.
- **Mercury/Moon:** the largest basins (Caloris, Mare Imbrium...) as features, craters from a size-frequency law.
- **Earth:** see decision 2 below. This is where the policy and the quality bar pull hardest.
- **Atmospheres:** composition and pressure to scattering coefficients; real albedos to calibrate brightness.
- **Sky:** a numeric star table (position, magnitude, colour index) for the brightest few thousand stars (Phase 4).

## 3. Limits: things procedural rendering will not do convincingly (stated, not hidden)

1. **Exact real geography from noise.** Noise cannot reproduce the actual shapes of Earth's continents or coastlines. Options:
   fictional-but-Earthlike continents (good looking, wrong map), or a compact **numeric** topography (low-order spherical
   harmonics, a few hundred coefficients) that gives a recognisable but blobby Earth at roughly 1000 km resolution, with
   procedural detail on top. The second is legal under the rule's wording but is a grey area (a numeric height field is close to an
   image in disguise), so it is the owner's call.
2. **Photographic close-up realism.** From orbit and in flybys, procedural planets can look excellent. At low altitude over
   rock, ice or vegetation, they read as "good game graphics", not photographs. Tri-planar procedural materials with detail
   noise help, but there is a ceiling.
3. **True fluid dynamics.** Jupiter's turbulence is imitated (warped, sheared noise, analytic vortices), not simulated. A
   real-time 2D flow simulation on a cube map is feasible on a desktop GPU but untested and probably too heavy for phones; it is a
   spike candidate, not a promise.
4. **Volumetric clouds.** Ray-marched cloud volumes look best but are fill-rate heavy. Plan: cloud shell with parallax and
   self-shadowing, ray-marching only on the high tier; phones get the shell.
5. **Multiple scattering and global illumination.** Twilight and haze will be a little less rich than Bruneton-class models.
6. **Bloom and lens effects.** True HDR bloom costs full-screen passes; on phones the Sun's glare is faked with additive quads.
7. **Memory.** A 1024 px cube map with several channels is tens of MB per planet. Only the focused body keeps its full-resolution
   maps; others hold 256-512 px or are re-baked, and that re-bake must not land in a Journey frame (F3, F12, condition 3).
8. **Shader compile time.** Richer surface shaders are bigger programs. The Phase 1 scheduler keeps each program small and
   compiles in safe windows; Safari's cold compile (measured up to 2-6 s for one huge program) is the open risk until the iPhone
   run in [iphone-benchmark.md](iphone-benchmark.md) is done.
9. **Real-time relief accuracy.** Finding F4 (relief from baked height needs extra taps; a baked normal cube is the alternative) is
   unresolved. Terminator shadows on mountains depend on it. It is compared against an analytic reference before Phase 2.

## 4. Architecture that follows from this (to be confirmed at Phase 2)

Bake rich, view-independent layers (albedo, height, cloud cover) once per body into render-targets, in strips scheduled around the
Journey; draw bodies from those maps; add view-dependent detail (fractional octaves, crater and tri-planar detail, atmosphere,
clouds, shadows) per pixel only where the camera is close; keep every program small and warmed in a safe window. That is the shape
Phase 0 measured as affordable on a phone. How good it can look inside that budget is the question the quality spike answers.

## 5. Proposed quality spike (needs the owner's go-ahead; it is the first part of Phase 2)

One standalone test page, outside the Journey, three bodies chosen to cover the techniques: **Earth** (continents, biomes, clouds,
atmosphere, night lights, ocean glint), **Jupiter** (bands, shear, vortices, moon-shadow transit), **Saturn's rings** (radial
structure, shadows both ways, scatter phase). Evidence is numeric where possible (land fraction near 29%, cloud cover near 67%,
Bond albedo, band latitudes against the published table) plus screenshots at three distances, plus frame time and bake time on the
phone with the Journey running next to it.

## 6. Decisions and context that would sharpen this (owner)

1. **Quality bar:** photographic (NASA-imagery look) or stylised-realistic? And how close will visitors realistically get (orbit
   only, or low flybys)? This sets how much of section 3 item 2 matters.
2. **Real geography:** may Earth, Mars and the Moon use compact **numeric** landmark tables and spherical-harmonic topography, or
   must their large-scale shapes be fictional?
3. **Budget:** the slowest phone tier that must look good, and how long a first visit may spend baking before it feels slow
   (progressive refinement lets low tiers start with a lower resolution and improve).
4. **Cinematic extras:** are bloom/lens effects wanted on phones if they cost frame time, or desktop only?
