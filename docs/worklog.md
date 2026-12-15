# Worklog

Running history of the project for the next person or agent. Newest entries last in the history; keep **Open items**
current. Add a dated entry for every meaningful change. No secrets, personal details or local paths here.

## Open items

- [ ] **Branch `feature/galaxy-journey` is not merged to `main` yet** (so it is not live). Review it, then merge.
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

## Lessons learned (short)

- Profile before optimising: the planet shader, not the geometry, was the bottleneck.
- Anything that clears or resizes the canvas shows as flicker; anything that blurs the canvas costs a lot.
- Preview browsers without a GPU are only good for correctness, not smoothness.
- Test phone layouts in a 375 px iframe and compare `scrollWidth` to the viewport width.
- A bundler-managed Web Worker (`new Worker(new URL(...))`) never started in Next's dev server; a worker built from a
  self-contained function's source text works everywhere.
- GitHub needs Pages enabled (Source: GitHub Actions) *before* the first deploy can succeed.
