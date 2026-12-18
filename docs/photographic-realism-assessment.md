# Photographic realism: technical assessment (before Phase 2)

Status: **approved by the owner on 2026-12-17 (staged gates in section 7). Stage 2.0 spikes in progress; nothing past the spikes is built. Nothing is committed.** Stage 2.1 needs dataset downloads, each asked about first.
The owner's target is now **photographic realism** (desktop: highest fidelity; mobile: adaptive), everything generated in code, compact
scientific numeric datasets allowed, no images, photographic textures, pre-rendered backgrounds or model files. This document does not
lower that target. Where something cannot be reached it says so and says what would be needed.

Evidence labels: **[measured]** = measured in this project (desktop: integrated Intel GPU in headless Chrome; phone: physical Android
phone, Adreno 720, Chrome 159, over USB; raw files in the shared notes folder). **[estimate]** = reasoning or published practice that was
**not** measured here. Please read estimates as estimates.

## 1. Short answer

1. **The current cube-map architecture is not enough for photographic close inspection, and cannot be made enough by raising its
   resolution.** It is a good global layer (and a good "first pixel in 30 ms" layer). Photographic close-ups need a **view-dependent tiled
   surface** (a quadtree on each cube face, tiles generated on the GPU from data plus procedural detail, cached by screen need).
2. **Relief must be baked as gradients or normals, not derived from an 8-bit height**: this was the open finding F4 and it is now
   measured and closed (section 3).
3. **Orbital photographic quality is realistic** for Earth, Jupiter and Saturn on desktop, and approachable on a mid-range phone with
   baked layers. **Low-altitude photographic quality of real places is not achievable procedurally**: beyond the resolution of the datasets we
   can embed, terrain will be *plausible and photographic in character*, but it will not be the real place. The ceiling is set by data
   resolution, not by shader skill.
4. **A mid-range phone cannot match desktop.** Measured: High already uses 7 to 16 ms of a 16.7 ms frame on the phone at 2x pixel
   ratio, procedural volumetric clouds cost 24 to 89 ms per frame at full resolution, and a 256 px terrain tile costs 7.6 ms. Mobile gets
   photographic **orbital** views with progressive close-up, not desktop-level close inspection.
5. Real Earth coastlines, relief and city lights need **small numeric datasets** (the owner allowed these). They must be downloaded and
   embedded as numbers; I will not download anything without explicit permission (section 8).

## 2. What each planetary feature needs

| Feature | Photographic requirement | Technique | Desktop | Phone (mid-range Android) | Main limit |
|---|---|---|---|---|---|
| Terrain, close | Real relief, drainage, erosion, rock, snow lines | Tiled quadtree surface; data-guided base plus analytic erosion-style detail; baked gradient | yes | reduced tile resolution and budget; coarser close-up | Real places only to dataset resolution |
| Coastlines | Recognisable, fractal at every scale | Coastline vectors rasterised on the GPU into a signed-distance map, then fractal displacement below data resolution | yes | yes (small data) | Needs a coastline dataset (permission) |
| Oceans | Depth colour, Fresnel, sun glint, whitecaps, waves | Cox-Munk glint (cheap), depth absorption, near-camera wave synthesis | yes | glint and colour yes; waves near surface only | FFT waves too costly on phone at range |
| Atmosphere | Multiple scattering, aerial perspective, sunsets, limb | Precomputed transmittance and multi-scattering lookup tables, sky-view table | yes | yes (tables are small and built once) | Not measured here [estimate: cheap] |
| Clouds | Layered structure, shadows, 3D shape up close | Baked cloud layers with parallax from orbit; ray-marched volume only near the camera | full volume | layers only; volume on top devices | Volume cost, see section 4 |
| Storms | Hurricane spirals; Jovian turbulence, festoons, vortices | Earth: spiral vortex fields. Gas giants: GPU fluid simulation baked progressively | yes | reduced resolution bake | Section 5 |
| Rings | Fine radial structure, translucency, shadows, particles up close | Data-driven radial profile (have), light transport (have), instanced particles near the camera | yes | profile and shadows yes; particles no | Ring profile data (small) |
| Lighting | HDR, exposure, filmic tone map, eclipse shadows, earthshine, bloom | HDR pipeline, tone mapper, optional bloom | yes, bloom on | bloom off by default | Half-float targets needed |

## 3. Is the cube map sufficient? No. Numbers.

Ground sample distance (metres or km per screen pixel) for a 40 degree field of view on a 1280 px wide view, looking straight down:

| Altitude | Km per screen pixel | Cube face size that matches it |
|---|---|---|
| 10,000 km (about 2.6 R) | 5.7 | 1,750 px/face |
| 3,800 km (1.6 R, the prototype's "close") | 2.2 | 4,600 px/face |
| 1,000 km | 0.57 | 17,600 px/face |
| 400 km (low Earth orbit) | 0.23 | 43,500 px/face |

A dense RGBA8 cube at 4,096 px/face is about **536 MB** with mips; at 17,600 px/face it is about 10 GB. [calculation] So a flat cube cannot
go below about 2 km per pixel on desktop and not below about 10 km on a phone (the High tier here, 1,024 px/face, is 40.6 MB for Earth
and is about 10 km per texel [measured soft at 1.6 R]).

**A tile cache costs by screen pixels, not by planet size.** 256 px tiles, only what the camera needs, parent tiles as fallback:
albedo (4 B) + gradient (2 B) + height (2 B) = 8 B per pixel, times mips (1.33), times a cache margin (2 to 3 for tile granularity and
hysteresis): about **30 to 60 MB on a phone-sized screen and 60 to 120 MB at 1080p** [estimate from the formula; the cache itself is not built].

### F4, relief from baked height: resolved with measurements

Test: an analytic terrain with an exact gradient, four methods rendered into float targets and compared to the exact normal (angle, and the
error of N.L for a low sun in 8-bit levels, where banding shows). Mac and phone agree.
At shipping strength, close view (magnified), high-contrast terrain, **share of pixels with 2 or more levels of lighting error**:

| Cube resolution | A: screen-space derivative of baked 8-bit height (shipping) | B: three height taps | C: baked gradient (2 x 8-bit channels) |
|---|---|---|---|
| 256 px/face | Mac 13 %, phone 50 % | 0.01 % | 0 % |
| 512 px/face | Mac 42 %, phone 53 % | 11 % | 0 % |
| 1024 px/face | Mac 72 %, phone 72 % | 45 % | 0 % |

C's worst-case lighting error is 0.2 of one level at every resolution on both devices in the magnified view, and at most 0.75 of a level when the planet is small on screen. **A and B get worse as resolution rises**, because
the height step per texel shrinks toward the 8-bit quantum. **Decision: bake relief as a gradient (or normal) channel pair; never derive
relief from an 8-bit height.** The cost is two more bytes per texel (tiles: included in the 8 B above). Derivatives (A) are also
visibly worse on the phone's GPU (coarser quad derivatives).

## 4. Measured costs

**Prototype on the physical phone (Adreno 720), all three levels, 543 to 868 px wide canvases at 1.25, 1.5 and 2.0 pixel ratio** [measured]:

| | Low | Medium | High |
|---|---|---|---|
| First pixel | 25 to 57 ms | 32 to 56 ms | 47 to 84 ms |
| Fully baked | 0.15 to 0.22 s | 0.44 to 0.65 s | 1.7 to 2.5 s |
| GPU per frame (far / mid / close) | 1.6 to 3.0 ms | 2.4 to 8.6 ms | **6.9 to 15.6 ms** |
| Frames during bake (p50 / p95) | 16.7 / 16.8 ms | 16.7 / 16.8 ms | 16.7 / 16.8 ms (one 33 ms) |
| Baked memory (Earth) | 3.1 MB | 10.6 MB | 40.6 MB |

Everything held 60 fps. The Earth land fraction on the phone's GPU is 30.0 % (29.1 % on the Mac): shaders do not give bit-identical noise across
GPUs, which matters for anything that must match across devices. High at 2x pixel ratio leaves almost no headroom for anything else
(clouds, volumetrics, bloom): the pixel ratio and tile budget must adapt.

**Terrain tile generation** (256 px tile, height plus two finite-difference taps, 3 evaluations per texel) [measured]: **phone 7.2 to 7.6 ms
per tile; Mac integrated GPU 3.3 to 5.2 ms**; 128 px tiles 2.7 to 3.1 ms on the phone. Caveat: the shader library caps octave count at
10, so the "12" and "16 octave" rows are really 10 octaves; true 16 octaves would cost more (about 1.5x [estimate]). A real tile also needs
albedo/biome, erosion-style detail, snow and water masks: **2 to 4x this cost [estimate]**, i.e. about 15 to 30 ms per tile on the phone.
Consequences: a descent that needs roughly 200 new tiles takes about 1.5 s of pure GPU time on the phone for the heights alone, so
generation must be budgeted (about one tile per frame) with the parent tile and shader detail covering the gap. Close-up on a phone will
therefore *sharpen over a few seconds*, which the owner's progressive-rendering decision already allows.

**Procedural volumetric clouds, ray-marched, per-sample noise** [measured, phone]: 1088 x 600 full resolution: **24 ms (16 steps),
46 ms (32), 89 ms (64)**; half resolution: 15 to 27 ms. (A 16-step half-resolution reading of 20 ms is an outlier, probably GPU clock
ramp-up.) Mac integrated GPU: full resolution 22 to 71 ms. **Not viable at 60 fps on a phone as written**; the standard mitigations
(baked 3D noise volumes instead of per-sample noise, quarter resolution, temporal reuse, march only within sight of the cloud layer) are
expected to give 3 to 5x [estimate, not measured] which would still be too costly for a mid-range phone at 60 fps. Mobile: baked layers
with parallax. Desktop: volume near the camera. A discrete desktop GPU is 5 to 20x faster than this integrated one [estimate].

**Clouds from a baked 3D noise volume (stage 2.0 spike, Mac integrated GPU, same frame and march as above)** [measured]: a 64^3 RGBA8 periodic noise volume
(1 MB, built once on the CPU in 0.28 s) replaces the per-sample noise: at 1088 x 600 full resolution **32 steps 8.7 ms (was 30.9), 64 steps 14.4 ms (was 59.5)**;
half resolution 32 steps 5.9 ms (was 9.6); quarter resolution 32 steps 3.8 ms. That is **3.6 to 4.1x cheaper at full resolution**. On the phone the earlier per-sample
cost was 46 ms (32 steps) and 89 ms (64 steps) at full resolution; the same 3.6 to 4x would put the baked volume at roughly 12 to 22 ms, so at half or quarter
resolution it could reach single-digit milliseconds, but **the phone has not run this bench yet** (pending, phone not available). The picture is a plausible volumetric
silhouette with lit lumps and a soft limb; it is a cost probe, not a finished cloud look (real cloud types need a proper shape model).

**Precomputed atmosphere (stage 2.0 spike, Hillaire-style tables, Mac integrated GPU)** [measured]: a 256 x 64 transmittance table and a 32 x 32 multiple-scattering table
(136 KB as half-float) are built once (0.3 s and 0.6 s on the loaded Mac; a few ms of GPU work in principle, the rest is first-draw overhead). A per-pixel march that uses
them costs, at 960 x 529: **8 samples 3.1 to 3.5 ms, 16 samples 4.3 to 5.0 ms, 32 samples 7.3 to 7.7 ms** (orbit, limb and ground-level scenes). A ground-level sunrise
renders physically correct colours (warm horizon, blue-grey zenith, sun disc); the orbit view is washed out and needs the tuning of stage 2.1 (exposure, ground albedo,
phase function). Memory is negligible, the sample count is the natural tier knob, and it replaces the closed-form veil used on Low. Phone cost not yet measured.

**Quadtree surface, descent simulation (stage 2.0 spike, arithmetic only, `tools/fidelity/tile-sim.mjs`)** [calculated from the measured per-tile cost, not a renderer]: a cube-sphere
quadtree with 256 px tiles, one texel per screen pixel (720 px high view, 40 degrees), horizon and view-cone culling. **The number of tiles a view needs is bounded by the
screen, not by the planet: about 50 finest-level tiles (65 with parents) at every altitude from 800 km down to 50 km**, falling to 35 at 20 km, and 55 to 108 from 10,000 km
to 1,600 km (level 2 at 9.8 km/texel, level 5 at 1.2 km/texel, level 7 at 0.3 km/texel at 400 km, level 9 at 76 m/texel at 100 km). Cache memory at 8 B per pixel with mips (683 KB per tile)
is 43 to 72 MB, peak resident during a descent 131 tiles (87 MB). A descent from orbit to 100 km in 30 s generates about 580 tiles, 4.4 s of phone GPU time at the measured
7.6 ms per tile (2.5 s on the Mac), with a worst second of 65 new tiles (0.49 s of GPU time per second): **that must be spread over time by a budget (about 0.5 tile per frame on a phone), so the
surface sharpens over a few seconds, and a real tile with albedo and masks (2 to 4x the measured height-only cost) makes the phone's descent about 10 to 20 s of GPU work at a 40 % budget.**
Halving the tile to 128 px or storing 4 B per pixel (gradient plus height, albedo computed per pixel from height and climate) halves memory (44 MB) for phones. The simulation
ignores oblique-view stretching, tile-boundary seams and the cost of drawing the patches; those are what the first stage-2.1 spike has to measure on real rendering.

**Tiled surface, real renderer (stage 2.0 spike, Mac only, `app/lib/universe/proto/tiles.ts`, page `/tiles`)** [measured; Intel Iris Plus integrated GPU through ANGLE/Metal, 1280 x 720, 40 degree view,
camera looking from orbit toward the horizon; headless, machine load 2 to 5 for these runs]: a cube-sphere quadtree with 256 px tiles held in one texture array (RGBA8: slope along u and v in
two channels, height in the third; 262,144 B per tile, no mips), tiles generated by a GPU pass into one array layer each, selection on the CPU every frame (horizon and frustum culling, one texel per
screen pixel), a per-frame generation budget nearest-first, parent tiles drawn while a child is missing, instanced 24 x 24 patches with skirts. **The mechanics work:** a descent from 12,000 km to 400 km
shows no cracks, popping or missing tiles, only the planned sharpening.
- **Generation cost, batched (48 tiles, one GPU sync): 3.5 ms per tile at level 3, 2.9 ms at level 6, 2.7 ms at level 9** (the terrain function here is a coarse band plus 8 to 17 detail octaves and four
  extra taps for the gradient; a real tile with albedo and masks is still 2 to 4x). Timed one tile at a time with a read-back after each, the same work shows 4.7 to 6.8 ms: the read-back adds about 2 ms,
  so the batched figure is the honest cost.
- **Steady frame (all tiles resident, 100 to 250 patches drawn, read-back after every frame): 3.8 to 5.5 ms median, 4 to 6.4 ms p95** at every altitude from 12,000 km to 100 km.
- **Tiles a view needs: 46 at 12,000 km, 111 to 136 at 4,000 km, 108 to 123 at 1,600 km, 154 to 164 at 800 km, 159 to 173 at 400 km, 195 to 201 at 200 km, 239 to 253 at 100 km** at a strict one texel per
  pixel, in a view that looks at the horizon. **This is 2 to 5x the descent simulation's "about 50"; the simulation was optimistic.** A likely contributor is that the selector uses conservative
  bounding spheres (so tiles near the camera are promoted to the finer level early); I have not isolated it. Allowing up to 1.4 texels per pixel (`lodBias` 0.5) removes 30 to 40 % of the tiles
  (33, 73, 93, 99, 96, 124, 154 at the same altitudes) and is the natural phone setting.
- **Cache size matters:** a 160-layer cache (40 MB) is too small below 800 km (the needed tiles plus parents no longer fit: only 87 % of needed tiles at full level at 800 km, 51 % at 100 km, with
  constant re-generation); **400 layers (100 MB) held everything at a strict LOD (sharpness 1 at every altitude); at `lodBias` 0.5 the needed count peaks at 154, so about 200 layers should do [estimate, not run].** Plan the cache as about 1.3x the needed count; 128 px tiles or 4 B per texel
  halve it. This is more than the 44 to 87 MB estimated above, so the mobile cache must come from `lodBias` and 128 px tiles, not from the 256 px / strict setting.
- **Cold-cache descent from 12,000 km to 400 km** (`sharpness` = share of the needed tiles drawn at their full level; about 570 tiles are generated in total whatever the speed):
  in **20 s** (about 1.7 s of GPU work at 3 ms per tile, spread over 20 s) one, two and four tiles per frame give mean sharpness 0.97, 0.99 and 0.995, the frame time stays at the 60 fps lock (p99 16.8 ms, one frame
  of 33 ms), and the picture is complete within one frame of stopping; in **5 s** one tile per frame reaches only 0.44 (1.1 s of catching up after stopping), two 0.84, **four 0.97 (two frames of 33 ms)**, eight 0.99
  (one frame of 67 ms), sixteen 0.997 (one frame of 117 ms, p99 33 ms). **On this Mac the knee is about 4 tiles per frame; a phone at twice the per-tile cost needs 2 per frame for the same frame time,
  so a 5 s dive on a phone would sharpen over about 2 s unless the tile is made cheaper.** Not yet run on the phone.
- **Known simplifications** (so not yet measured): no displacement of the geometry (flat patches), no mip chain on tiles (shimmer at oblique angles will need them), skirts instead of stitching, no atmosphere
  beyond a rim term, positions in float32 kilometres from the planet centre (fine to about 100 km altitude, not below; the floating-origin path in Explore covers closer), and **the picture is not photographic:**
  the terrain is plain noise bands with analytic colour, so mid-altitude views look like a smooth tinted globe with faint relief. What the spike settles is cost and mechanics. The look has to come
  from real coastline/elevation tables (stage 2.1), erosion-style detail synthesis and proper albedo and atmosphere, as the assessment already says.

**Surface engine v1 (stage 2.1a, `app/lib/universe/surface/engine.ts`, page `/surface`; Mac integrated GPU, load 6 to 16, so medians)** [measured]: the spike made reusable. A body supplies a GLSL height function (`SurfaceSource`);
the engine adds a real mip chain, an auxiliary channel, tier presets and a frame-time-driven generation budget. Findings:
- **Bug found in the spike: `WebGLArrayRenderTarget` ignores its filter options in three r160** (it replaces its texture), so the spike's tiles were sampled with nearest filtering. The engine sets the filters on the texture. Spike
  costs are unaffected; its screenshots were blockier than they should be.
- **Mips by band-limited re-evaluation** (each mip level is generated by the same shader at its own resolution with fewer detail octaves, written with `setRenderTarget(rt, layer, mip)`; GL needs `TEXTURE_MAX_LEVEL` set before the first
  write to level 1): cost about +33 % per tile; **shimmer (mean absolute difference of the slope view between frames when the camera moves a fraction of a pixel) falls from 0.463 to 0.057 at 400 km and from 1.163 to 0.181 at 150 km, 6 to 8 times calmer.**
  *Correction (same day):* the first version of this paragraph said 14 to 17 times (0.027 and 0.081). That was wrong: three keeps the full-size viewport when it renders into a smaller mip level, so every mip received only a zoomed lower-left
  quarter of its tile (visible as tile-sized colour steps once Earth was drawn). The engine now sets `rt.viewport` for each level; the numbers above are measured after that fix
- **Tiles needed at 100 km altitude by LOD bias: 239 strict, 138 at 0.5, 87 at 1, 63 at 1.5** (400 km: 159, 97, 65, 45). **LOD bias is the efficient knob; 128 px tiles are not**: they need about 3.5x the tiles (377 at 100 km) for 1.7 ms per tile instead of 4.1 to 5.8 ms (with mips,
  under load), so the cache is no smaller. Tier presets: low 256 px / bias 1.5 / 96 layers (about 34 MB), medium bias 1 / 120 layers (42 MB), high strict / 330 layers (115 MB).
- **Steady frame 2.7 to 5.3 ms median** at every tier and altitude (read-back each frame); **batched tile cost 3.0 to 4.0 ms with all four mips** on a quiet Mac (load about 2), re-measured after the mip viewport fix (earlier 4.1 to 5.8 ms figures were taken at load 6 to 16 and with the broken mips).
- **Adaptive budget:** under vsync a frame never shows spare time, so the controller compares with the display period (fastest recent frame): additive increase while frames stay near it, halving when a refresh is missed. A cold 12,000 km to 400 km descent in 5 s
  reaches the maximum budget (4) within about a second, is at full sharpness after about one second, and keeps every frame at 16.6 to 16.8 ms.
- **Earth as a source (stage 2.1c, `surface/earth.ts`, page `/surface?only=earth`):** the land table is rasterised at 2048 x 1024, turned into a signed coast-distance field (228 ms once, 4 MB as half floats) and sampled by the height function;
  the coast is displaced by band-limited fractal noise (about 14 km at 265 km wavelength, ending at 3 pixels per wavelength), land relief is the placeholder noise terrain, sea depth a shelf and a basin. From orbit the continents,
  Mediterranean and Black Sea are recognisable and correctly placed; at 300 km Florida's coast is coherent with no tile seams. Needs 16 tiles for the whole disc and 92 to 130 at 300 to 3000 km; frame 1.9 to 5.3 ms. Not photographic yet
  (flat palette, no atmosphere, clouds or night side, no real terrain), and the coast is only as sharp as the field (about 19 km per pixel) plus roughening: below about 2 km it needs the vector distance in `docs/stage-2-1-earth-land.md`.
- **Earth look (stages 2.1d to 2.1e, `surface/earth-look.ts`, pages `/surface?only=earth` and `?only=earthmaps`; Mac, 1280 x 720)** [measured]: the engine gained a pluggable shading function (`SurfaceSource.shadeGlsl`).
  Ground colour comes from a climate model (temperature from latitude and altitude, moisture from latitude bands, distance from the sea and noise: Sahara and Arabian deserts, Amazon and Congo forest, interior Australia, tundra and
  boreal belts land where they should, checked on a lighting-free map); Antarctica and a hand-fitted Greenland ellipse are ice sheets; the sea has a shelf, sea ice, Fresnel sky reflection and sun glint. One single-scattering atmosphere
  march (Rayleigh + Mie, packed around the closest approach, planet shadow) is shared by the surface (aerial perspective), a limb shell and the clouds. The cloud layer is a shaded shell with 3D fractal density whose coverage follows the
  circulation (wet tropics, storm tracks, clear subtropics), self-shadowed, and it casts shadows on the ground. **Cloud cover (density above 0.1, area weighted) 68 % at bias 0.64 (target about 67 %, default 0.645).**
  Terrain detail octaves are now band-limited to the tile texels (`level + 2`; the old `level + 8` aliased), which also lowered shimmer a little: 0.383 to 0.039 at 400 km and 0.962 to 0.138 at 150 km with mips.
  **Cost on this integrated GPU:** whole globe 8 to 12 ms, regional views 21 to 26 ms. Of the 24.7 ms at 3000 km, the cloud layer and limb shell are about 5.7 ms and the surface shader about 19 ms, almost all per-pixel noise
  (climate, ice edge, cloud shadow, about 25 value-noise calls), not the atmosphere march (3 versus 10 half-steps moves it by 3 ms). Next step for speed and phones: bake the ground colour into the tiles so the draw shader only samples it.
  **Bake (stage 2.1f, `SurfaceSource.bakeGlsl`)** [measured, same Mac, high tier]: the ground colour (climate, snow, ice sheets) and the sea-ice cover are now computed once per tile texel into a second tile array (same layers and mips, re-evaluated per mip), and the draw shader only samples them.
  Same look (before/after views match), regional frame **24.7 to 18.7 ms at 3000 km and 21.8 to 16.2 ms at 300 km**; the surface shader alone (no cloud shell or limb) **19 to 12.5 ms**; tile generation **2.1 to 5.8 ms per tile** (all 4 mips, mostly mip 0), so cold descents fill more slowly and the adaptive budget spreads it over frames; cache memory doubles (second array).
  What is left per pixel: cloud shadows (5 octaves), the atmosphere march, glint. Cloud shell plus limb is about 6 ms of the frame.
  **Ocean and clouds against the NASA Blue Marble (stage 2.1g)** [measured and viewed; reference kept outside the repo, comparison only]: the in-scatter radiance is now saturated 1.8x around its luminance (stand-in for ozone absorption and multiple scattering, which make the real sky and haze bluer than single scattering), so the ocean reads deep blue instead of grey and the limb is bluer;
  the deep-sea albedo is a little bluer and darker in red; cloud opacity is `density^1.5` so wisps and edges are transparent and only dense cores are opaque, a finer wisp octave is added where pixels can show it (octave count capped at 8; shading and shadow samples skip it), and
  cloud cover is **66.8 % (density above 0.1) with the same bias**, so the target of about 67 % holds. Frames: globe 9.0, 3000 km 19.3, 1200 km 19.6, 300 km 16.8 ms (Mac iGPU; the first version of this change cost +6 ms at 3000 km, the octave cap and the shadow-sample change took it back).
  **Still different from the photo:** large flat white tropical cloud masses (the photo has thinner, streakier cloud with more land visible), land is hazy and low contrast, the limb rim is still thinner than the photo, the dotted pattern on big deserts is unresolved.
  **Not done or not good enough:** not photographic (flat-ish palette, no real terrain: relief is placeholder noise, so no mountain ranges; Florida and similar coasts read olive rather than green); no city lights (no population data), no ozone,
  no multiple scattering, no volumetric clouds; a faint regular dotted pattern on large deserts seen from orbit, present in the shading and not in the tile data (the slope view is flat there), cause not found (suspects: the fine-variation terms in `earthGround`);
  Greenland and Antarctica are rules, not data; phone not run.
- Not done: displacement, camera-relative positions below about 1 km, per-body shading hooks, phone runs (pending the phone).

**GPU fluid simulation for gas giants** [measured]: 1024 x 512, 20 pressure iterations per step: **13.8 ms per step on the Mac, 12.5 ms
on the phone**; 500 steps is about 7 s on the Mac and 6 s on the phone as a one-time, progressive bake (or about 1.5 s at 512 x 256).
Visual result: with eddies seeded into banded jets, the dye field develops shear-driven filaments, festoons and turbulence that static noise
does not produce (image in the review pack). That is a convincing structural basis for photographic Jupiter and Saturn. What is *not*
done: multi-species colour chemistry, haze layers, the Great Red Spot as a maintained vortex, and a cube-sphere formulation (the test is
equirectangular and distorts toward the poles).

**Not measured here** (no claim made): ocean wave synthesis, ring particle detail, tile streaming and the other benches on the phone, tile generation running beside the live Journey. [estimates only]

## 5. What photographic realism we can reach, honestly

- **Orbital views (planet fills the frame, above roughly 1.3 R): reachable** on desktop for Earth, Jupiter and Saturn: data-guided
  continents and coastlines, physically based atmosphere, layered clouds with shadows, ocean glint, city lights, fluid-simulated gas
  giants, data-driven rings with shadows, HDR with bloom. It will read as photographic only if the details are right (colour
  calibration, atmospheric scattering, cloud structure); it is a lot of tuning, and success is judged by eye against references
  (section 7). Mobile: the same look from baked layers, with less close-up detail and no volumes.
- **Low altitude (below roughly 200 km on Earth): photographic in character, not in fact.** Procedural detail (erosion-style terrain,
  drainage, vegetation texture) can look like a photograph of *a* landscape; it cannot reproduce a specific place beyond the datasets, and
  it will not hold up if someone knows the place. This is an inherent ceiling.
- **Other bodies:** Moon and Mars craters can use a numeric crater catalogue (positions and sizes) plus a statistical population
  below that, which is very convincing; their real large-scale relief needs datasets. Venus and Titan-like hazes are procedural.
- **Risks:** the uncanny valley (nearly photographic but wrong looks worse than clearly stylised); GPU differences in noise results; the sheer
  tuning time; mobile thermal throttling under sustained load (only short runs measured, phone 35 to 36 degrees C).

## 6. Proposed architecture

1. **Global layer** (as built): data-guided cube maps, progressive (tiny map first, strips), gradient channels instead of height derivatives.
2. **Tiled surface layer:** quadtree per cube face, 256 px tiles, GPU generation from data plus analytic detail, gradient baked,
   screen-driven selection, per-frame generation budget, parent fallback with shader detail, tile cache sized by tier.
3. **Shader detail layer** (as built): sub-texel octaves faded by screen footprint.
4. **Atmosphere:** lookup-table single and multiple scattering; **clouds:** layers plus near-camera volume (desktop/high tier);
   **oceans:** Fresnel, depth colour, Cox-Munk glint, near-surface waves; **rings:** data profile plus near-field particles;
   **gas giants:** progressive fluid-simulation bake plus colour layers.
5. **Tier model:** pixel ratio, tile resolution and budget, atmosphere samples, cloud mode and bloom are chosen at start and only stepped
   down at run time (as the Phase 1 governor does). Bloom on by default on desktop, off on mobile.
6. **Tier consistency as a test:** every tier shares the same world (fixed base octaves) and tone; an automated image-difference test runs
   per tier (the prototype showed this catches real bugs).

## 7. Proposed Phase 2 gates (for approval; nothing starts without it)

| Stage | Content | Gate (measured, on desktop and on the phone) |
|---|---|---|
| 2.0 Spikes (in progress) | Tile pipeline on one cube face with baked gradient; atmosphere lookup tables; ocean glint; cloud 3D-noise volume; strip baking beside the live Journey. **Status: cost probes done for clouds and atmosphere on the Mac; a real tiled renderer measured on the Mac (section 4); phone runs still to do (section 9)** | Tile cost, memory, no frame over 33 ms beside the Journey; owner reviews screenshots |
| 2.1 Earth hero | Data pipeline (needs permission to fetch datasets), coastlines, ocean, atmosphere, layered clouds, tiles to about 2 km/px | Side-by-side review against owner-supplied references; albedo and cloud statistics against published values (Earth Bond albedo about 0.31) |
| 2.2 Gas giants | Fluid bake, colour layers, storms, Saturn rings fine structure and near-field | Same review protocol; bake time budget |
| 2.3 Rocky bodies | Mars, Moon, Mercury, Venus with crater catalogue and relief | Same |
| 2.4 Everything else | Moons, dwarf planets, belts, comets, exoplanets (procedural, seeded) | Same |
| Mobile track | Runs alongside each stage: tier tuning on the physical phone | 60 fps median on the phone at Medium, High as a stretch |

Acceptance protocol I propose: for each body, six fixed camera shots; your judgement against reference imagery that **you** supply (I cannot
download photographs); plus numeric checks where published values exist.

## 8. What I need from the owner

1. **Permission to download numeric datasets** (public domain, not images), each named before I fetch it: for example Natural Earth
   coastline vectors, a coarse global elevation grid, a crater catalogue, a ring-profile table. I will state source, licence and size first.
2. **Reference imagery** you want to be judged against (supplied by you).
3. **The mobile floor:** which phone is the slowest to support, and whether "photographic orbital, progressive close-up" is acceptable there.
4. **Time horizon:** photographic realism is a multi-week effort per hero body; Phase 2 as one block is not realistic. Staged gates above.

## 9. Status of the validation list (updated 2026-12-17, after the owner approved the assessment and the gates)

| Item | Status |
|---|---|
| Prototype on the physical phone, three levels | **Done** (section 4; table in [procedural-prototype.md](procedural-prototype.md)) |
| F4, relief against analytic reference | **Done**, decision recorded (section 3): bake gradients |
| Earth consistency across tiers | **Done for tone**: closed-form airlight and sky reflection on Low brought the disc mean from 26 to 51 levels off High to 2 to 18; structure differences between tiers are by design. Proper fix arrives with the precomputed atmosphere (stage 2.1) |
| Strip baking while the Journey renderer runs | **Mac done, phone pending.** Harness built (real site served through the bench server with the baker injected, paired windows). Mac: no measurable harm, but the machine load (14 to 86) made it too noisy to detect small harm. **Phone run waiting for the phone to be free** |
| Parity harness CSS-chunk false positive | **Done**: stylesheet links excluded from the element count, new rule-by-rule CSS check with order analysis and named waivers, negative controls pass ([parity.md](parity.md)). Real finding the old harness hid: 14 `.btn` rules now come first in the merged stylesheet (analysed, no real conflict) |
| Natural Earth data (stage 2.1 input) | **Fetched with the owner's permission (2026-12-18):** `ne_10m_coastline` and `ne_10m_land`, 6.3 MB, public domain, kept outside the repo. A land table at about 2 km tolerance is roughly 200 KB as numbers. Not converted or used yet (worklog entry has hashes and sizes) |
| Stage 2.0 spikes | **Done on the Mac:** real tiled renderer (cost, cache size, cold descents, budget; section 4), baked-volume clouds, precomputed atmosphere, descent simulation (optimistic by 2 to 5x against the renderer). **Not done:** phone runs of all the new benches (pending phone), tiles beside the live Journey, ocean wave synthesis, ring particles, mips and displacement on tiles |
