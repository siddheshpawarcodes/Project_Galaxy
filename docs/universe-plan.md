# Planetary universe ("Explore"): plan

Status: **Phase 0 approved (2026-12-17). Phase 1 (Explore shell) built behind `?explore`. Visual target is now photographic realism (owner, 2026-12-17, supersedes stylised realism); the assessment and its staged gates were approved the same day (photographic-realism-assessment.md). Stage 2.0 (spikes) is in progress; later stages need their gates passed, and any dataset download needs explicit permission first.** Nothing in the
Journey imports or depends on this work. See [phase0-results.md](phase0-results.md) for measured numbers and
[parity.md](parity.md) for the Journey safety net.

## Goal

An optional **Explore** mode on top of the existing scroll Journey: all 8 planets, 5 dwarf planets, the major moons,
the main belt, Kuiper belt, Trojans and comets, real exoplanets, and a seeded generator of fictional ones. Everything is
**generated in code (Three.js + GLSL)**: no stock textures, no downloaded planetary images. One connected universe:
galaxy → neighbouring stars → a system → a body, one continuous scale, one clock, one sky.

## Decisions on record

Resolved by the owner:

1. Everything is procedural; the Mars photograph is replaced (Phase 2a, after a side-by-side approval).
2. Real **and** fictional exoplanets. One connected universe. The existing Journey is preserved.
3. Keep the existing CPU-generated procedural textures (Earth, gas giant, Jupiter, Uranus) where they already work well.
4. Add **real Saturn** to Explore; the violet giant stays as a fictional world.
5. Start with the **eight** real exoplanet candidates below.
6. Fonts, favicon and SVG UI art stay.
7. Explore stays behind the feature flag (`?explore`) until the owner approves removing it.
8. The Journey is not modified or visually altered in Phase 0.

## Architecture in one page

- **Scale ladder.** One log-scale camera value drives four cross-fading layers: galaxy (the existing shader), nearby
  stars (points, light-year units), system (AU-compressed, floating origin), body (radii). Zooming from galaxy to
  surface is one continuous move; there are no loading cuts.
- **One universe.** A shared `UniverseClock`; one sky; the Journey's bodies are the same objects Explore uses
  (acquire/release on a hidden frame, so the hand-off is exact); one light direction; shadows and eclipses computed from
  real positions with small occluder uniform arrays.
- **Bake once, shade cheaply.** A body's surface (albedo + height) is rendered once into an RGBA8 cube-map render target
  by the same GLSL that could shade it per pixel, one face per frame, with a small LRU cache. Phase 0 measured this
  (see results).
- **Nine shader families**: rocky, cloud, terran, desert, gas, ice-giant, cryo, volcanic, irregular (plus star and comet).
  Level of detail is a **float octave uniform** and cross-fades, never a material swap (AGENTS.md rule 4).
- **Quality** is capability-probed and only ever steps **down** (rule 2). Idle drops to about 24 fps (rule 8).
- **Director** module for cinematic flights; hash-routed overlay behind `?explore`; no heavy post-processing.

Module layout (new code only):

```
app/lib/universe/
  types.ts  prng.ts  catalog.ts (real solar-system data)  exo-real.ts (real exoplanets)
  glsl/      shared chunks: noise, craters, cube, lighting, atmosphere, shadows, rings
  platform.ts   capability probe, device classes, quality governor
  spike/bake.ts Phase 0 measurement spike (replaced by the production baker in Phase 2)
tools/gpu-bench/   Phase 0 GPU benchmark (dev tool, never deployed)
tools/parity/      Journey parity harness (dev tool)
scripts/check-assets.mjs   asset-policy guard (runs before every build)
scripts/check-universe.mjs data cross-checks (Kepler's third law etc.)
```

## The eight real exoplanet systems

TRAPPIST-1 (seven planets), Proxima Centauri b, 51 Pegasi b, HD 189733 b, 55 Cancri e, Kepler-16 b (two suns),
WASP-12 b, Kepler-452 b. Measured values (period, size, star type, distance) come from the NASA Exoplanet Archive and
are entered by hand in `exo-real.ts`; everything visual is **imagined** and labelled as an artist's concept. Optional
later additions: HR 8799, WASP-76 b.

## Phases

| Phase | Scope | Exit criteria |
|---|---|---|
| **0** Foundations and safety nets | parity harness; `universe/` data, PRNG, GLSL chunks; `platform.ts`; GPU-bake spike measured on real devices; asset guard | baseline stored; spike numbers recorded; **no Journey change** |
| 1 Connected shell | lazy Explore chunk; ladder; clock; Sun + 8 planets; orbits; Director v1; HUD; match-cut in/out; hash routing; entry buttons | round trip restores scroll exactly; Journey diff = entry buttons only |
| 2 Procedural core | GPU bake + LOD; **2a Mars without the JPEG**; rocky/cloud/desert/cryo/irregular families; Mercury, Venus, Moon, dwarfs; belts, comets | blind-ID sheet passes; budgets met |
| 3 Giants, rings, moons | Saturn (rings, shadows, hexagon), Neptune; moon systems; eclipses | no pops between systems |
| 4 Exoplanets and discovery | star rendering; real set; sector map; fictional generator; ladder dive | 50 random seeds reviewed |
| 5 Story layer and polish | info cards, discovery log, copy review; flag removal if approved | owner approves copy and flag removal |
| 6 Hardening and release | tier tuning on the device matrix, platform quirks, reduced motion, both build modes | real-device pass; static build green |

Every phase re-runs the Journey parity harness; only allow-listed differences may appear. **No phase starts without the
owner's explicit approval.**

## Open items for later phases

- Procedural Mars may look less photographic than the mosaic: keep side-by-side approval before deleting the JPEG.
- Relief (bump) strategy from baked height: see the Phase 0 results ("relief" finding).
- Cold shader compile on phones: pre-warm during flights (measured in Phase 0).
