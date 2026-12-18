# Stage 2.3: procedural Mars on the surface engine (first cut, dev page only)

Status 2026-12-18: **first cut, rough but working** (relief, craters, Valles, caps and haze render; see the gaps below). `app/lib/universe/surface/mars.ts` exports `createMarsSource()` and `createMarsLook()`; the dev page
`/surface?only=mars` renders it headless (`tools/fidelity/surface-main.ts`, one self-contained `only === 'mars'` block). Nothing in the site imports it, the
Mars photograph and its allow-list entries are untouched. `npm run typecheck` and `npm run check:assets` pass. Not run on a phone.

## What works (seen in the renders)

- Relief: craters from basin size down to the texel (power law, denser in the south, rims, flat floors and central peaks for large ones), the Valles trench, polar cap troughs, basins and volcano cones, as shaded height from the baked gradient.

- Colour: bright rust dust, ochre, dark albedo regions placed from numbers (Syrtis, Acidalia, Sinus Meridiani, Sirenum, ...), a dark band round the north pole,
  Valles Marineris as a dark interior mask, white-pink polar caps. Baked once per texel (`bakeGlsl`, 24.7 ms vs 11.6 ms per level-9 tile without the bake).
- Lighting: Lommel-Seeliger-like diffuse, cheap dust haze on the surface (airmass through an exponential atmosphere), thin pale-butterscotch limb shell
  (`createMarsLook`, additive, rays that miss the planet only). The limb haze and the globe colour are plausible.
- Cost on the Mac (Intel Iris Plus, integrated, headless): steady frame 2.6 to 4.6 ms in the six default views; tile 10.2 ms (level 6) and 19.3 ms (level 9) with bake, 11.4 ms
  without (`?tilebench=1`, 48 tiles batched, tier high; another session was using the GPU). Heavy compared with Earth because of the crater loop (up to 14 octaves x 8 cells x 5 height evaluations per texel).

## What is missing or different (only looked at, never measured against data)

- Valles Marineris reads as a dark trench with a lit wall and a cratered floor, but the walls are gentle (about 15 degrees over 25 km) and there are no side canyons, tributaries or layered walls; Olympus Mons and the Tharsis volcanoes are only faint broad bumps with a caldera (slopes of 4 degrees, so they need a low sun and are not obvious at globe scale).
- Craters look like uniform clean bowls: all the same age and freshness, no degraded or filled craters, ejecta only as a faint apron, no bright rays, no albedo change; at 150 km the field looks like a dotted pattern more than Mars. Crater density is a single power law (the real one has a knee), and the northern plains are almost clean but still not as smooth as the real lowlands.
- No albedo from craters (bright ejecta, dark floors), no wind streaks, no layered terrain, no outflow channels, no Noctis Labyrinthus, no chaos terrain, no dust devils or clouds,
  no cast shadows, no sun-path haze colour at low sun beyond the simple tint. The north cap spiral troughs exist only as relief and a thin reddish albedo line; the cap is a pale pink-white disc with a frosty fringe, less white and less irregular than the real one.
- Compared with the NASA Viking photo (reference only, not in the repo): our dark regions are soft blobs with no sharp edges and no streaks, the global image is flatter and more uniform in tone (no bright dust-covered Arabia, no complex Syrtis shape), the craters are too clean and even, there is no Hellas or Argyre brightness, Noctis Labyrinthus and the outflow channels are missing, and the cap is too small and too regular. Colour and the dark-region layout are in the right family; the crater and canyon relief is plausible at 300 km, less so at the globe.

## Engine bug found and fixed on the way (affects every source)

`SurfaceEngine.fixMips` set `TEXTURE_MAX_LEVEL` with a raw `gl.bindTexture(..., null)`, which left three's texture-binding cache believing the tile texture was still bound.
The next draw then skipped its own bind and sampled an unbound texture: every tile height and slope read as zero (height debug view black, slope view white; colour and
`bakeGlsl` still looked fine because only `tTiles` was affected). Whether it showed depended on texture-unit order, which is why Earth rendered correctly (its source adds a data texture)
and Mars, `NOISE_TERRAIN` plus any bake, and a trivial bake on noise terrain did not. Fix: bind and unbind through `renderer.state` (`app/lib/universe/surface/engine.ts`, one line).
Found by bisecting with the `?mdbg`, `?mbk`, `?noise|noisebake|noisemars|noiseshade|elevonly` and `?viaearthflow=1..4` diagnostics of the dev page. Earth renders were only spot-checked (debug height view); the other sessions should re-render their own views.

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
`&tilebench=1` adds tile ms, `&layers=N`, `&dbg=2|3` for slope / height (sun azimuth is a sixth view field), `&mdbg=N` stops the height sum after stage N (0 constant, 1 base, 2 fine, 3 volcanoes, 4 basins, 5 valles, 6 craters).

## Next

1. Crater albedo (bright ejecta, dark floors), degraded craters and a knee in the size distribution. 2. Sharper albedo boundaries, wind streaks, a whiter irregular cap. 3. Steeper Valles walls, side canyons, Noctis Labyrinthus. 4. Parity harness, then remove the JPEG and its allow-list entries in one change.
