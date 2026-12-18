# AGENTS.md — start here

Briefing for any AI coding agent (Claude Code, Codex, Cursor, Copilot, …) or new developer picking up this project.
Read this file first, then [docs/architecture.md](docs/architecture.md) and [docs/worklog.md](docs/worklog.md).

## What this is

A premium, space-themed marketing site for a software/web-solutions company (placeholder name **Windomaker**).
Scrolling is a journey through six destinations, each a different 3D environment: **Home** (a generated 3D spiral galaxy that
the camera dives into) → **Capabilities** (Earth) → **Services** (Mars with the NASA/JPL/USGS map, plus the five delivery
steps Discovery → Support) → **Projects** (violet ringed gas giant) → **About** (Jupiter, with its four big moons) →
**Contact** (Uranus, a turquoise ringed ice giant, in open space with drifting asteroids; Jupiter flies past on the way in; there is deliberately no red nebula here). The copy must say plainly that this is a software company. Palette: black,
white, rust-orange accent, one Sand panel (Services).

- **Live:** https://siddheshpawarcodes.github.io/Project_Galaxy/
- **Repo:** https://github.com/siddheshpawarcodes/Project_Galaxy (must stay **public** for free GitHub Pages)
- **Deploys:** every push to `main` runs `.github/workflows/deploy.yml` (static export → GitHub Pages).

## Stack

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Three.js 0.160 (plain, no wrapper, lazy-loaded) · zod ·
plain CSS files next to components (no Tailwind, no CSS Modules). Path alias `@/*` → `./app/*`.

## Commands

```bash
npm install
npm run dev          # http://localhost:3000
npm run typecheck    # tsc --noEmit  (run before every commit)
npm run build        # normal build (server action for the contact form); runs the asset guard first
npm run check:assets    # asset-policy guard (rule 11); also runs automatically before every build
npm run check:universe  # cross-checks the universe data (Kepler's third law etc.)
npm run check:earth     # Earth land table: decoder, mask, coast distance, reference points (stage 2.1b)
STATIC_EXPORT=true NEXT_PUBLIC_BASE_PATH=/Project_Galaxy npm run build   # what GitHub Pages runs → ./out
```

There are no unit tests. Verify visually in a browser and with `typecheck` + the static build.

## Two build modes (important)

`next.config.mjs` switches on `STATIC_EXPORT=true`:

- **Normal / Vercel:** contact form uses the server action `app/lib/actions.ts` (Resend email).
- **Static / GitHub Pages:** webpack swaps `app/lib/actions` for `app/lib/actions.static.ts`, which POSTs JSON to
  `NEXT_PUBLIC_FORM_ENDPOINT` (a form service such as Formspree/Web3Forms; set as repo variable `FORM_ENDPOINT`).
  Until set, the form says it is not connected yet. `basePath`/`assetPrefix` come from `NEXT_PUBLIC_BASE_PATH`.
  Route files (`robots.ts`, `sitemap.ts`, `opengraph-image.tsx`) are `force-static` so export works.

Keep both modes working. Anything that needs a server at runtime will break the Pages deploy.

## Where things live

See the tree in [README.md](README.md). The short version:

| To change | Edit |
|---|---|
| Any page text, projects, stats | `app/lib/data.ts` (and `app/lib/site.ts` for name/menu) |
| Section order; where each planet sits / flies per section | `app/lib/sections.ts` (`BODY_KEYS`) + `app/page.tsx` |
| Colours, fonts, tokens | top of `app/globals.css` |
| Buttons (orange glass) | `app/ui/components/components.css` |
| Hero (headline, product cards, tech chips) | `app/ui/sections/hero.tsx` + `hero.css` |
| Services panel / About | `app/ui/sections/services.*`, `about.*` |
| Chapter layout (text + visual) incl. phone stacking | `app/ui/components/chapter.css` |
| 3D scene | `app/lib/scene/*` (see architecture doc) |
| Explore (optional planetary universe, behind `?explore`; Phase 2 stage 2.0 spikes only): engine, data, GLSL, plan, results | `app/lib/universe/*`, `app/ui/explore/*`, [docs/universe-plan.md](docs/universe-plan.md), [docs/explore-phase1.md](docs/explore-phase1.md), [docs/phase0-results.md](docs/phase0-results.md) |
| Procedural-fidelity prototype, F4 relief test, feasibility benches and the tiled-surface spike (dev pages only, not deployed; target is photographic realism) | `app/lib/universe/proto/*`, `tools/fidelity/*`, [docs/procedural-prototype.md](docs/procedural-prototype.md), [docs/photographic-realism-assessment.md](docs/photographic-realism-assessment.md) |
| Surface engine v1 (tiled planet surface, tiers, mips; test page `/surface`), Earth land table from Natural Earth (numbers only; the source files are not in the repo) | `app/lib/universe/surface/*`, `app/lib/universe/data/*`, `tools/data/*`, `tools/fidelity/surface-main.ts`, `scripts/check-earth-land.mjs`, [docs/stage-2-1-earth-land.md](docs/stage-2-1-earth-land.md) |
| Gas giants and Saturn's rings (fluid bake, look, rings; dev page `/giants`, not wired into the site) | `app/lib/universe/giants/*`, `tools/fidelity/*giants*`, [docs/stage-2-2-giants.md](docs/stage-2-2-giants.md) |
| Procedural Mars as a surface source (first cut, dev page `/surface?only=mars`, relief still broken; not wired into the site) | `app/lib/universe/surface/mars.ts`, [docs/stage-2-3-mars.md](docs/stage-2-3-mars.md) |
| Journey safety net (screenshots + DOM snapshot) | `tools/parity/*`, [docs/parity.md](docs/parity.md) |

## Rules that took pain to learn — do not break

1. **Never put `backdrop-filter` or `filter: drop-shadow` on large areas over the live canvas.** It was the main
   cause of choppy scrolling (felt like 5 fps). The only exception is the small glass buttons.
2. **Never call `renderer.setSize` unless width/height/pixel-ratio actually changed**, and never let adaptive
   resolution step *up* again. Both clear the canvas and cause visible flicker, every 2–3 s on phones.
3. **No `Math.random()` per frame** for motion (launch shake uses smooth sin sums).
4. **Don't change a material while it is visible.** New shaders are pre-warmed (`renderer.compile`) and the Mars
   material swap happens under one hidden frame. Planet maps are painted in a Web Worker (`scene/bake.ts`) and
   uploaded one texture per frame while the planet is out of sight; a planet stays hidden until its map is ready.
5. **Responsive rules must live in the same stylesheet as the base rule** (or later in the cascade). A phone
   rule in `globals.css` was silently overridden by `chapter.css` and broke the phone layout.
6. Text over the bright planet needs a dark local glow (`.hero-copy::before`) plus text-shadow; `--mute` is
   deliberately bright (.84). Check contrast over Mars when editing copy colours.
7. Planets are alpha-blended (`transparent: true`, output `vec4(colour, uFade)`) so a distant planet fades in over the
   galaxy instead of showing as a black dot. Bigger bodies get a small z offset so overlapping planets sort correctly.
8. Idle and background: the render loop stops completely in a hidden tab and drops to ~24 fps after 15 s without input
   (`IDLE_AFTER_MS` in `scene/index.ts`); adaptive resolution ignores those slow idle frames. Keep both.
9. `bake.ts` must stay completely self-contained (no imports, no outer references): its source text becomes the
   worker. A bundler-managed worker file did not start in Next's dev server.
10. Commits are authored **only** as the owner's GitHub account `siddheshpawarcodes` (author and committer name
    `siddheshpawarcodes`, the account's GitHub noreply address), with no co-author trailers and no other identity
    (owner's instruction, 2026-12-18; the older history is under "Windomaker Dev" and stays as it is). Don't leak personal
    data: no personal emails, tokens or local paths in the repo.
11. **Everything you see is generated in code (asset policy).** No raster, video, texture or model files under `public/`
   or `app/` (SVG is fine: UI art and the favicon), and no image loaders (`TextureLoader`, `new Image()`, …) or external
   URLs in `app/lib/scene` or `app/lib/universe`. `scripts/check-assets.mjs` enforces it before every build. The one
   temporary exception, the Mars photograph (`public/textures/mars-color.jpg` and its `TextureLoader` line in `mars.ts`), is
   allow-listed until Phase 2a of the Explore plan replaces it with a generated surface; delete the allow-list entries
   in that same change.

## Git and publishing

- Branch `main`; never force-push. Commit messages: short imperative subject, then a body explaining why.
- Pushing needs the owner's GitHub credentials. **Do not ask for or accept tokens in chat.** The owner types their
  username and a fine-grained personal access token (Contents: Read and write on this repo; Workflows too only if
  `.github/workflows/*` changed) into a terminal themselves, then deletes the token on GitHub when finished.
  A convenient way: open a terminal tab in the project folder running `git -c credential.helper= push origin main`.
- After pushing, check the Actions run for the head commit is green and the live URL returns 200.

## Verifying work

- Software-rendered browsers (headless/preview panes) run the WebGL scene at ~1–2 fps and take 30 s+ to show
  Mars. That is the environment, not a bug; wait, then screenshot. Judge smoothness only on a real GPU/phone.
- Phone layout: preview in a same-origin **375 px wide iframe** rather than a resizing emulation preset (which
  reports odd `innerWidth`). Check `document.documentElement.scrollWidth` equals the viewport width in every section.
  Known (Phase 0 measurement): at 375 px `scrollWidth` is 387 because `.hero-copy::before` (the dark glow) extends ~12 px
  past the right edge; `body{overflow-x:hidden}` hides it, but Chrome's mobile emulation widens the layout viewport to 388
  because of it. That is the "odd innerWidth". Open item in the worklog; the parity harness records it as the baseline.
- Journey regressions: run the parity harness ([docs/parity.md](docs/parity.md)) before and after any change that touches
  the scene, sections or shared CSS.
- A transient `next/font` Google Fonts error can appear in a normal build in some sandboxes; the static build and CI
  have been fine. Retry before investigating.

## Assets

- `public/textures/mars-color.jpg` — NASA/JPL/USGS Viking mosaic (public domain).
- No other images: the galaxy, Earth, the gas giant, Jupiter and Uranus are all generated in code. (The galaxy used to be
  a picture the owner supplied; it was replaced, so there is no licence question left.)

## Open items

Tracked in [docs/worklog.md](docs/worklog.md#open-items). Placeholder content: company name, three case studies,
four statistics, contact recipient. The contact form on Pages is not connected until `FORM_ENDPOINT` is set.
