# Stage 2.1b: the Earth land table

Status 2026-12-18: **built and checked** (`npm run check:earth`, 111 checks). Nothing in the site imports it yet; the Journey and Explore bundles are unchanged.
It is the data foundation for the Earth hero (stage 2.1): an exact land/sea answer for any point, a land mask at any resolution, and a signed distance to the coast.

## What was built

| File | Role |
|---|---|
| `tools/data/build-earth-land.mjs` | Deterministic generator: Natural Earth `.shp` (path given as an argument, never stored) to the numeric table. `--report` prints the size/accuracy table below. |
| `app/lib/universe/data/earth-land.ts` | **Generated.** `EARTH_LAND_B64` (base64 string, 240.4 KB file) and `EARTH_LAND_META` (source, version, licence, hash, tolerance, counts). |
| `app/lib/universe/data/earth-land-decode.ts` | Pure, import-free (usable as a Web Worker source): `decodeLand`, `rasteriseLand`, `coastDistanceKm`, `buildLandIndex` + `landAt`, `ringAreaKm2`, `landAreaKm2`. |
| `scripts/check-earth-land.mjs` | `npm run check:earth`. `--png <folder>` also writes a land-mask and a coast-distance preview. |

## The source, and what it actually says

Natural Earth 1:10m physical vectors, `ne_10m_land` **5.1.1**, public domain. 11 polygon records, 6,838 rings, 439,337 distinct points (446,175 with the repeated closing points),
coastline 943 thousand km, land 146.74 million km² = **28.77 %** of the sphere. Facts found in the data, not assumed (each checked on the unsimplified source and on the table):

- **One hole, the Caspian Sea** (lon 46.7 to 54.8, lat 36.6 to 47.1): it is water. Orientation follows the shapefile convention (outer rings clockwise, holes counter-clockwise) and is kept.
- **Lakes are land** in this layer: Great Lakes, Victoria, Tanganyika, Baikal, Titicaca, Chad, the Dead Sea, Great Salt Lake and the Aral Sea all read as land. (Natural Earth ships lakes as a separate layer, `ne_10m_lakes`, which we have not downloaded. Fetching it needs the owner's permission.)
- **Antarctic ice shelves are water** (Ross and Ronne checked): land here is grounded ice and rock. This is why 28.77 % sits below the usual 29.2 %; the ice shelves are the main known reason (about 1.5 million km², from memory, not verified here). The Earth shader needs an ice-shelf / sea-ice layer of its own.
- **Planar rings, cut at the antimeridian**: islands that straddle lon 180 (Fiji, Wrangel, Chukotka) are two rings, one on each side, whose seam corners match. Antarctica is one ring that runs along lat -90 with a vertex every 0.5 degree. The North Pole is sea, the South Pole is land.
- 11 rings touch lon ±180 (Antarctica and Eurasia among them); only Antarctica touches the pole edge (lat -90); none reaches the North Pole.

## Method

1. Read the polygon records (the reader bounds-checks every offset; the file is untrusted data). Winding is kept: it gives the hole flag.
2. Drop rings smaller than `--min-area-km2` (default **4**, about one 2 km pixel; spherical area, exact for edges that are straight in lon/lat). Checked again after simplification.
3. **Douglas-Peucker per ring with a latitude-corrected tolerance**: the longitude axis is scaled by cos(latitude of the segment midpoint), so the tolerance is the same in km everywhere (1 degree = 111.195 km). The closed ring is split at the vertex farthest from its start.
4. **The corners of the antimeridian cut and of the pole edge are pinned** (ends of every run along lon ±180 or lat ±90). Without this the two halves of a cut island could drift apart by the tolerance. Interior points of a run are collinear and are dropped, so the 720-vertex pole edge costs 2 points.
5. **Quantise** to 1/400 degree (0.0025°, 0.28 km; ±180 and -90 land exactly on integers), remove repeats, drop rings that collapsed or flipped winding.
6. **Encode**: LEB128 varints, zigzag for signed. Per ring: `(points << 1) | holeBit`, first point as a delta from the previous ring's first point, then point deltas (dx, dy interleaved); the closing point is implicit. Rings are ordered by 10° latitude band, then longitude (small first-point deltas; saves 1.4 %). Base64, written as a template literal in 120-column lines (the decoder ignores whitespace).
7. The generator decodes its own string and asserts it equals the rings it encoded, and prints the accuracy against the source. Output is byte-identical between runs on the same Node.

## Tolerance choice: 0.02 degree (2.22 km)

Same data, `--min-area-km2 4`, quantum 1/400 degree. Accuracy is measured by rasterising the unsimplified source and each table at 16384 x 8192 (2.4 km per pixel); the number of differing pixels is an unbiased estimate of the area between the two coastlines, and dividing by the coastline length gives the mean shift.

| Tolerance | Rings | Points | Table bytes | Base64 text | Symmetric difference (share of land) | Mean coast shift | Fits the 250 KB file budget |
|---|---|---|---|---|---|---|---|
| 0.005° (0.56 km) | 4,685 | 197,303 | 415,885 | 542 KB | 116,933 km² (0.08 %) | 124 m | no |
| **0.010° (1.11 km)** | 4,624 | 128,437 | 283,490 | 369 KB | 243,003 km² (0.17 %) | 258 m | **no (+47 %)** |
| 0.015° (1.67 km) | 4,301 | 95,276 | 220,287 | 287 KB | 367,330 km² (0.25 %) | 389 m | no |
| **0.020° (2.22 km)** | 3,797 | 75,540 | 182,067 | 237 KB (file 240.4 KB) | 484,604 km² (0.33 %) | 514 m | **yes** |
| 0.030° (3.34 km) | 2,944 | 53,009 | 137,357 | 179 KB | 698,393 km² (0.48 %) | 740 m | yes |

**Chosen: 0.02 degree.** Reasons: (1) it is the only one of the two requested values that fits the "about 250 KB" source-file budget; 0.01 degree is 369 KB of base64 and would need the budget raised to about 370 KB (177 KB on the wire for 0.02, about 260 KB for 0.01 with gzip). (2) The stage target is tiles of about 2 km per pixel, so a 2.2 km tolerance loses nothing the target resolution can show, and anything finer has to be procedural anyway (the source itself is only good to 1 to 2 km). (3) What 0.01 would buy is half the mean shift (258 m instead of 514 m) at half a pixel of the final tiles. If the owner prefers 0.01, regenerate with `--tol 0.01` and move the data behind a lazy load; every consumer works unchanged.

Quantum: 1/400 degree adds at most 0.2 km radially (6 % of the tolerance) and costs nothing in size; 1/200 would save 22 KB but doubles that error, so it was not taken. The speck floor barely matters at this tolerance (0 / 4 / 10 km² give 3,816 / 3,797 / 3,551 rings and 182,228 / 182,067 / 180,105 table bytes); simplification already removes everything near the tolerance.

On the wire: the 246 KB `.ts` file is 177 KB with gzip and 175 KB with brotli; base64 of varints compresses by only about 28 %.

## What the table does and does not keep

- **Guarantee (Douglas-Peucker):** every source vertex that was dropped lies within 2.22 km of the simplified outline in the latitude-corrected metric, plus at most 0.2 km from quantisation. Measured mean shift: **514 m**; measured land area **146.682 vs 146.736 million km²** (-0.04 %).
- **Rings lost:** 3,041 of 6,838. 2,153 under 4 km² (2,428 km² in all) and 888 that collapsed under simplification (7,984 km² in all, **largest 48.5 km²**): 10,412 km² together, 0.007 % of the land. All sub-pixel at 2 km. Real small islands are not recreated.
- **Seam:** the two halves of a cut island agree at every seam corner. The exception is an island half thinner than the tolerance, which collapses on its side only. Seen once: a Fiji island whose eastern half is a sliver 1.7 km wide and 5.9 km tall (narrower than the tolerance), so `landAt` disagrees across lon 180 for 5 consecutive 0.01-degree samples (5.6 km of latitude). The mask's first and last columns differ in 3 of 1,024 rows for the same reason (they are 19.5 km apart: Fiji's islands).
- **Overlaps:** the mask area equals the vector area to 0.001 percentage point, so simplification did not make rings overlap in any way that matters.

## API and measured cost

All on this Mac, Node 26.12.1, median of several runs, single thread. **Nothing was measured on the phone**; decode and index build are a few ms and a few MB, but the distance transform is the one to watch there.

| Call | Does | Cost |
|---|---|---|
| `decodeLand(EARTH_LAND_B64)` | rings as typed arrays (`x`, `y` Int32 in 1/400 degree, `start`, `hole`) | **4 ms**, 609 KB |
| `rasteriseLand(land, w, h)` | equirectangular `Uint8Array`, 1 = land, scanline fill, even-odd | 2048x1024 **8 ms**; 4096x2048 **13 ms** (2 MB / 8 MB) |
| `buildLandIndex(land, 0.5)` then `landAt(index, lat, lon)` | exact even-odd point test, 0.5 degree grid, 0.4 edges per cell on average | build **17 ms**, 1.9 MB; **0.08 µs** per query (2.1 million queries in 160 ms) |
| `coastDistanceKm(mask, w, h)` | signed km to the coast, land positive, circular in longitude | 2048x1024 **179 ms** (8 MB out, 8 MB scratch); 4096x2048 **600 to 700 ms** (32 MB out, 32 MB scratch) |

Longitude wraps and latitude clamps in `landAt`. Table size: 182,067 bytes of numbers, 244,780 base64 characters. The distance transform was first 1.7 s at 4096x2048; reading columns out of a row-major array was memory bound, and storing pass 1 column-major made it 2.3 times faster with bit-identical output.

## Accuracy of what is computed from the table

`npm run check:earth` asserts all of these (thresholds in the script):

- **Land fraction** (area-weighted, mask) 28.757 % at 2048x1024 and 28.758 % at 4096x2048; vectors 28.758 %. Required 28 to 31.
- **75 reference points**, all correct, each also confirmed on the unsimplified source: mid-Pacific, mid-Atlantic, Southern Ocean (4), Arctic, both poles, seas and bays; Sahara, Amazon, Siberia, Greenland, Antarctica (3 interior points), the continents; Fiji (Taveuni, Vanua Levu, Viti Levu, two seam islands), Chukotka and Wrangel on both sides of lon 180; the Caspian (two points), Aral Sea, Victoria, Superior, Baikal, Titicaca, Ross and Ronne shelves as the dataset has them.
- **Mask vs exact query**: 100.0000 % of 2,097,152 pixels agree (the same predicate; the check guards against rasteriser or index bugs).
- **Hand-made shapes** (square with a hole, island cut at the antimeridian, polar cap, all-sea and all-land masks, wrap-around distance): all correct.
- **Coast distance, transform alone**: against a brute-force search of the true nearest opposite pixel (great-circle), 300 pixels within 300 km: median 0.000 km, 99th percentile 0.44 km, max 2.6 km.
- **Coast distance, end to end** against the distance to the vector coast at 4096x2048 (9.8 km per pixel), 500 pixels within 300 km: **median 1.96 km, 90th percentile 8.4 km** (0.2 and 0.85 pixel). The 99th percentile is 68 km and the maximum 133 km: those are islands smaller than a pixel that the vector table has and a mask cannot hold (Spratlys, Lampedusa, Tuamotu atolls, Juan Fernandez). So a mask distance is good for broad bands (shallow tint, climate) and **must not be used to place the coast**.

## Design note: coast roughening below 2 km

The table fixes the coast only to about ±2.4 km (tolerance plus quantisation) on top of the source's own 1 to 2 km, so below roughly 2 km the coast has to be procedural, and the table's job is to constrain it. What that needs from this data:

1. **A vector signed distance, not the mask distance.** `coastDistanceKm` is good to half a pixel (5 km at 4096), too coarse. The tile generator should evaluate a per-sample distance to the nearest table edge. `buildLandIndex` already lists the edges around any point (0.5 degree cells, so a 3 by 3 block covers 55 km); a `coastSignedDistanceKm(index, lat, lon)` is a small addition (the point-to-segment distance used in the check script) and is **not built yet**.
2. **Displace the iso-line, do not move vertices.** Land where `sdf(p) + A(sdf) * fbm(p) > 0`, with `fbm` a pure function of position and seed so every tile and every LOD agrees. Amplitude should follow a fractal coast: about 0.5 km at 2.2 km wavelength (the mean DP residual measured here is 0.51 km) falling roughly as wavelength^0.75, so about 50 m at 100 m. The exponent is a starting guess from published coastline fractal dimensions of about 1.25; it must be judged visually and is not measured here.
3. **Bound the work.** The displacement is bounded by `A_max` (about 1.5 km summed), so only samples with `|sdf| < A_max` pay for the noise and the edge search; the open ocean and the continental interior stay on the cheap mask path.
4. **Never move the pinned seam and pole edge**: those are cuts, not coast. The seam corners must keep sdf = 0 on both sides so Chukotka and Fiji stay whole.
5. **Level-of-detail rule**: add octaves only down to the sample footprint (as the existing shader detail layer does), so zooming in adds detail and never moves a coast that was already visible.
6. **Hints the table cannot give**: coast type (cliff, beach, delta, fjord) and islands below 4 km². Those need elevation or a coastal-class dataset later (each download needs permission); until then use one global roughness with a mild latitude / elevation dependence.
7. **Layers that this table leaves out**: ice shelves (water here), lakes (land here, and Aral is land), sea ice, rivers. Each is its own overlay on top of the land mask.

Workers: decode plus index build is about 20 ms and 2.5 MB, so every tile worker can own a copy. The mask-based distance should be baked once per session at 2048x1024 (about 180 ms) on a worker.

## Not verified

- Phone timings and memory (the distance transform at 4096x2048 needs about 72 MB; 2048x1024 about 18 MB). Use 2048x1024 there until measured.
- Determinism across Node versions: the generator uses `Math.cos`, which is not bit-identical across engines, so a different Node could, rarely, keep a different vertex. Same machine and Node: identical bytes (checked twice).
- The ice-shelf area figure above is from memory.
- Visual check was the mask and distance previews at 2048x1024 (continents, Caspian, Mediterranean, Antarctic bays, continuous left to right edge); no tile-level look at coasts yet, because there is no tile consumer.

## Reproduce

```bash
# the source is NOT in the repo (see the Natural Earth entry in the worklog); pass its path
node tools/data/build-earth-land.mjs <path to ne_10m_land.shp>                     # writes app/lib/universe/data/earth-land.ts (0.02 deg, 4 km2, 1/400 deg)
node tools/data/build-earth-land.mjs <path to ne_10m_land.shp> --report            # the table above, writes nothing
npm run check:earth                                                                # 111 checks, timings, sizes
npm run check:earth -- --png <existing folder>                                     # plus two preview images
```

## Worklog entry (to merge)

```markdown
### 2026-12-18 - Stage 2.1b: Earth land table (uncommitted at time of writing)

- Natural Earth `ne_10m_land` 5.1.1 converted to a compact numeric table: `tools/data/build-earth-land.mjs` (Douglas-Peucker with latitude-corrected tolerance, seam and pole corners pinned,
  quantised to 1/400 degree, zigzag varints, base64) writes `app/lib/universe/data/earth-land.ts` (240.4 KB file, 182,067 table bytes, 3,797 rings, 75,540 points, 177 KB gzip).
  Tolerance **0.02 degree (2.22 km)**: the only requested value inside the 250 KB budget (0.01 degree is 369 KB); mean shift from the source 514 m, land area -0.04 %.
- `app/lib/universe/data/earth-land-decode.ts` (pure, import-free): `decodeLand` 4 ms, `rasteriseLand` 13 ms at 4096x2048, `landAt` exact with a grid index (0.08 µs/query, build 17 ms),
  `coastDistanceKm` (signed, circular, great-circle refined; 600 to 700 ms at 4096x2048, 179 ms at 2048x1024). Nothing imports it yet.
- `npm run check:earth` (111 checks): land fraction 28.76 %, 75 reference points, mask equals `landAt` on every pixel, antimeridian and pole, coast distance against brute force.
- Dataset facts: the Caspian is the one hole (water); lakes and the Aral Sea are land; **Antarctic ice shelves are water**; the seam cuts Fiji, Wrangel and Chukotka into halves (one island half only 1.7 km wide collapses).
  Mask distance is good to half a pixel but blind to islands under a pixel (99th percentile 68 km), so coast placement and sub-2 km roughening need a vector distance (not built; design in `docs/stage-2-1-earth-land.md`).
- Open: phone timings; lakes, ice shelves and sea ice as overlay layers (the lakes layer needs the owner's permission to download); vector `coastSignedDistanceKm`.
```

Also for the merge: add a row to the "Where things live" table in `AGENTS.md` ("Earth land table | `app/lib/universe/data/*`, `tools/data/*`, `scripts/check-earth-land.mjs`, docs/stage-2-1-earth-land.md") and a line to `docs/architecture.md`; add `npm run check:earth` to the commands list in `AGENTS.md`.
