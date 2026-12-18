# Stage 2.3: procedural Mars on the surface engine (first cut, dev page only)

Status 2026-12-18: **unfinished and partly broken.** `app/lib/universe/surface/mars.ts` exports `createMarsSource()` and `createMarsLook()`; the dev page
`/surface?only=mars` renders it headless (`tools/fidelity/surface-main.ts`, one self-contained `only === 'mars'` block). Nothing in the site imports it, the
Mars photograph and its allow-list entries are untouched. `npm run typecheck` and `npm run check:assets` pass. Not run on a phone.

## What works (seen in the renders)

- Colour: bright rust dust, ochre, dark albedo regions placed from numbers (Syrtis, Acidalia, Sinus Meridiani, Sirenum, ...), a dark band round the north pole,
  Valles Marineris as a dark interior mask, white-pink polar caps. Baked once per texel (`bakeGlsl`, 24.7 ms vs 11.6 ms per level-9 tile without the bake).
- Lighting: Lommel-Seeliger-like diffuse, cheap dust haze on the surface (airmass through an exponential atmosphere), thin pale-butterscotch limb shell
  (`createMarsLook`, additive, rays that miss the planet only). The limb haze and the globe colour are plausible.
- Cost on the Mac (Intel Iris Plus, integrated, headless): steady frame 2.2 to 10 ms in the six views; tile 10.8 ms (level 6) and 24.7 ms (level 9) with bake, 11.6 ms
  without (`?tilebench=1`, 48 tiles batched, tier high). Heavy compared with Earth because of the crater loop (up to 14 octaves x 8 cells x 5 height evaluations per texel).

## What is broken or missing (be sceptical of everything below "works")

- **Relief does not show.** The height debug view (`dbg=3`) is black at every Mars view, even with the height function forced to a constant (`?mdbg=0`), and the slope view (`dbg=2`) is solid white
  with the full function. The same debug views are normal for Earth and for the engine's `NOISE_TERRAIN` pushed through the same `only=mars` code path (`&noise=1`, checked), and the browser console is empty
  (no shader errors), so the engine and the page are fine and the cause is in `mars.ts`. Not found before the deadline. Already ruled out: `pow(negative, 2.)` NaN in the crater and basin rims (now `sq()`);
  the white slope view may simply be genuinely steep fine detail. Result: no craters, Valles trench or volcanoes are visible in any render, so the renders show colour and haze only. Next step: bisect with `?mdbg=N`
  on the colour-free height view, compare the raw tile bytes of one Mars tile with an Earth tile, and check `uSea` / the `sea` option reaching the debug shader.
- Cube-face seams are visible at 3500 km (a brightness step across a face edge) and a notch at the globe's lower right edge; probably the same broken tile data at coarse levels.
- No albedo from craters (bright ejecta, dark floors), no wind streaks, no layered terrain, no outflow channels, no Noctis Labyrinthus, no chaos terrain, no dust devils or clouds,
  no cast shadows, no sun-path haze colour at low sun beyond the simple tint. The north cap spiral troughs exist only as relief (so they are currently invisible) and a thin darker albedo line.
- Compared with the NASA Viking photo (reference only, not in the repo): ours has no visible craters, no sharp dark/bright boundaries (our dark regions are soft blobs), no Valles
  detail (only a soft dark smear), no Olympus/Tharsis calderas, the cap is not a bright white disc with trough spirals, and global contrast is lower.

## Design

Height in km relative to the datum (height 0.25 = 0 km, `reliefKm` 40 so -10..+30 km; the engine's `sea` option is set to the datum). `marsKm`:
dichotomy (north 5.2 km lower, tilted boundary, warped) + Tharsis and Elysium bulges + band-limited fbm and ridged highlands + a fine fractal whose gain is 0.46 per octave +
seven shield volcanoes (`volc`: cone `H (1 - d/R)^1.25`, caldera) + three basins (Hellas, Argyre, Isidis: flat floor, wall, rim, apron) + Valles Marineris (`vallesField`, centre line
from lon -102 to -36, about 3800 km, up to 7 km deep, ribs and a wider shallow trough) + craters (`craterField`: octaves of jittered cells from 4 to 16384 cells per radian, one crater
in 6% (north) to 52% (south) of cells per octave, so the cumulative count goes as D^-2, simple bowls to D=8 km, flat floors and central peaks above 25 km, rim and ejecta apron; each octave fades out between 6 and 13 texels)
+ north cap troughs. Band limit: `octaves(level) = level + 6`, so `texRad = pi/2 / 2^(oct-6) / 256`.

## Parameters (all recalled from memory, not checked against MOLA or any source)

`MARS_VOLCANOES` (lat, lon east, base radius, height): Olympus 18.65, -133.8, 300 km, 21 km; Ascraeus 11.8, -104.5; Pavonis 0.8, -113.3; Arsia -8.3, -120.1; Elysium 25, 147.2; Hecates 32.2, 150.2; Alba 40.5, -109.6.
`MARS_BASINS`: Hellas -42.7, 70 (R 1000, 7 km); Argyre -49.7, -43 (R 700, 4 km); Isidis 12.9, 87 (R 650, 3.5 km). `MARS_DARK` / `MARS_BRIGHT`: classical albedo features as lat, lon, radius, strength.
Valles: lon -102 to -36, centre line lat -6 - 8 s, half width 14 + 150 sin^0.9, depth 7 km. Cap: colatitude 9.5 degrees with noisy edge, 6 spiral arms. Colours: dust (.56,.20,.052), ochre, dark rock (.085,.055,.042) in the engine's linear units.
Dust optical depth 0.16 per airmass on the surface and 0.3 (x0.25 x path factor) on the limb: tuned by eye only.

## How to run

`node tools/gpu-bench/serve.mjs --out <dir> --port 8796`, then `node tools/fidelity/run-tiles.mjs --url "http://localhost:8796/surface?only=mars&tilebench=1" --out <dir>`.
Views: `&views=lat:lon:altKm[:sunElev[:depressionDeg]],...` (default: globe 20000 km, Tharsis 3500 km, Valles 300 km, a low oblique Valles, the north cap, a southern crater field).
`&dbg=2|3` for slope / height, `&mdbg=N` stops the height sum after stage N (0 constant, 1 base, 2 fine, 3 volcanoes, 4 basins, 5 valles, 6 craters).

## Next

1. Find why Mars tile height/gradient data is wrong (see above) and re-render. 2. Crater albedo and a stronger relief look. 3. Sharper albedo boundaries, real cap. 4. Parity harness, then remove the JPEG and its allow-list entries in one change.
