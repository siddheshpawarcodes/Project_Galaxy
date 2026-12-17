# Journey parity harness

Purpose: prove, at every phase of the Explore work, that **the existing scroll Journey has not changed** except where the
owner approved it (Explore entry buttons; later, the Mars replacement). It is a dev tool: it never ships, and its captures
are never committed (large binaries).

Files: `tools/parity/capture.mjs` (take screenshots and a DOM snapshot), `tools/parity/compare.mjs` (compare two captures),
`tools/parity/png.mjs` (dependency-free PNG codec), `tools/lib/playwright.mjs` (finds `playwright-core`; if it is missing run
`npm install --no-save playwright-core`). A headless Chrome is used, so **no browser window appears**.

## What is captured

Per profile, **18 scroll positions**: page top, hero mid-dive, the middle of every section (11), the top of five sections
(Capabilities, Services, Projects, About, Contact) and the page end. Profiles:

| Profile | Viewport | Notes |
|---|---|---|
| `desktop` | 1280 x 800, dpr 1 | |
| `phone` | 375 x 812, dpr 1, mobile emulation + touch | Chrome widens the layout viewport to 388 px here because of a pre-existing 12 px overflow, see "Known Journey observations" in [phase0-results.md](phase0-results.md) |

Plus a **DOM snapshot** per profile (`dom.json`): title, element and link counts, all headings, nav labels, and per section
its offset, height, element count and a hash of its text, and the page's horizontal overflow in pixels. The element count leaves out
`<link rel="stylesheet">` (and style preloads): how many stylesheet files there are depends on how the bundler split the CSS, not on the
page. What the stylesheets *contain* is checked separately and strictly (next paragraph).

And a **CSS snapshot** per profile (`css.json`): every rule of every stylesheet, in cascade order, as normalised text, with its selector list
and declarations. `compare.mjs` then checks that
1. **no baseline rule was removed or changed** (exact text);
2. **rules that exist only in the candidate are listed and fail** unless named with `--allow-css <selector substring>` (the Explore entry button
   is `--allow-css .explore-entry`);
3. **rule order**: a different order is analysed, not just rejected. A bundler may place whole stylesheets in another order, and order only
   matters when two rules of equal specificity and importance can set the same property (or a shorthand/longhand of it) on the same element and
   pseudo-element. Every pair of rules whose relative order flipped is checked for exactly that. A pair that could conflict fails unless a **waiver**
   names both sides (`--accept-order ".btn|.shoot"`), and every waiver needs a reason written down here.

Waivers in use for the Phase 1 comparison (clean `a7eb254` against the candidate with the Explore entry; the 14 `components.css` rules moved
from after 59 other rules to the front, 5 theoretical conflicts, 0 real ones):

| Waiver | Why no element can match both sides |
|---|---|
| `.btn\|.shoot` | `.shoot` elements are created in code with `className = 'shoot'` (`app/ui/space/shooting-stars.tsx`): never also a button |
| `.btn\|.__className_` | next/font emits a `.className` rule per font, but the layout uses only the `variable` classes (on `<html>`); the `.className` classes are never applied |

The check was proven to still bite: removing one baseline rule, changing one declaration, adding an unrelated rule, or running without the waivers
each makes the comparison fail (negative controls, 2026-12-17). Captures carry `harnessVersion: 2`; the compare tool refuses to mix versions.
`--structure-only` on `capture.mjs` takes only the DOM and CSS snapshots (seconds, no screenshots) when pixels are not the question.

## Why there is a noise floor, and how it was made small

The scene reads the clock (planet spin, clouds, galaxy rotation, launch shake) and `Math.random` (asteroids, comets, the
Mars star field), so two captures of the same build are not identical. Two measures:

1. **Deterministic mode (default).** The *test browser*, not the site, gets a seeded `Math.random`, a virtual clock
   (`performance.now`, `Date.now`, `requestAnimationFrame` advance exactly 1/60 s per frame) and a pause between frames. The
   clock is anchored to the frame on which the scene creates its WebGL context, and each screenshot is taken after an exact
   number of frames with the clock paused. `--realtime` switches this off.
2. **Animations are seeked, not waited for.** CSS and Web animations (the terminal typing in Orbit, the ticker and highlights in
   the project mock-ups, the caret) run on the browser's *real* clock, which the virtual clock cannot control, so their frame
   depended on how fast the machine happened to be and the noise floor drifted between sessions. Before each screenshot the
   harness seeks every animation to a fixed state (finite ones to their end, endless ones to their start). This was found
   in Phase 0 when two captures of the same build disagreed more than the earlier floor allowed.
3. **Shooting stars are hidden and not counted.** The page launches a `.shoot` element on a real timer from a random place; one
   can land in a screenshot (a thin 27 degree streak) or in the DOM count by chance. Deterministic mode hides them and leaves
   them out of the element counts. Consequence: parity does not check that shooting stars still appear.
4. **A measured noise floor.** Capture the same build twice (A and B) and let `compare.mjs --write-noise` record how much
   each position differs by chance. A later capture passes when every number is within max(2 x noise floor, a small absolute
   minimum). **Re-measure the floor whenever the harness, the machine, the browser or the load pattern changes**; Phase 0
   showed that an old floor can be optimistic.

Two views of difference are used for every screenshot: **fine** (per-pixel; catches detail changes) and **smooth** (each
16 x 16 block's average colour; ignores rotating textures but catches a missing planet, a colour shift or a moved layout).

## Runbook

The baseline must come from a **production build of the commit you are protecting**, served locally:

```bash
npm run build
npx next start -p 3100        # leave running in one terminal; do not rebuild while capturing
```

```bash
# 1. Baseline, three or four times (A, B, C, D), into a folder OUTSIDE the repo:
node tools/parity/capture.mjs --url http://localhost:3100/ --out ~/parity/baseline-A
node tools/parity/capture.mjs --url http://localhost:3100/ --out ~/parity/baseline-B
# ... same for baseline-C and baseline-D

# 2. Measure the noise floor from two pairs (one pair is a single random sample and can be too small):
node tools/parity/compare.mjs --a ~/parity/baseline-A --b ~/parity/baseline-B --write-noise ~/parity/noise-AB.json
node tools/parity/compare.mjs --a ~/parity/baseline-C --b ~/parity/baseline-D --write-noise ~/parity/noise-CD.json

# 3. After a change: rebuild, restart the server, capture, compare against the baseline:
node tools/parity/capture.mjs --url http://localhost:3100/ --out ~/parity/candidate
node tools/parity/compare.mjs --a ~/parity/baseline-A --b ~/parity/candidate --noise ~/parity/noise-AB.json,~/parity/noise-CD.json --diff-out ~/parity/diffs
```

To compare against an *older* commit while your working tree has moved on, extract it with `git archive <commit> | tar -x -C <dir>`
(link `node_modules`), build and serve it on another port (e.g. 3200), and capture the two builds **alternately** so machine
drift affects both equally. (Webpack ids depend on the folder path, so file names in a build made in another folder differ
even for identical source; compare pictures and DOM, not file names.) A transient `next/font` Google Fonts error can appear
in that build; retry it.

Exit code 0 means parity, 1 means a difference (the `--diff-out` heat maps show where; red is the difference), 2 is a usage
error. A capture takes about 4 minutes per profile.

Allowed differences are written down per phase in [universe-plan.md](universe-plan.md). When one is approved, re-baseline
from the approved build and say so in the worklog.

A structure-only check of two builds takes under a minute:

```bash
node tools/parity/capture.mjs --url http://localhost:3101/ --out ~/parity/base --structure-only
node tools/parity/capture.mjs --url http://localhost:3100/ --out ~/parity/cand --structure-only
node tools/parity/compare.mjs --a ~/parity/base --b ~/parity/cand --allow-css .explore-entry --accept-order '.btn|.shoot,.btn|.__className_'
```

## Limits (be honest about what this does not prove)

- The CSS check is static: it knows selectors and declarations, not which elements exist in states the capture does not reach (hover, focus,
  open menus). That is why order flips are judged conservatively (could-conflict) and waived only with a written reason.

- It runs on one GPU/driver. A different machine gives different pixels, so baselines are only compared on the machine that
  made them. Real-phone checks are separate (see [phase0-results.md](phase0-results.md)).
- It checks 18 positions, not every scroll offset, and not hover/focus states or the contact form.
- Fine detail inside large planets is compared at the noise floor; very small texture changes there can pass.
- Frame rate is not measured here (the virtual clock is always 60 Hz); use `--realtime` and the headless run's fps log.
