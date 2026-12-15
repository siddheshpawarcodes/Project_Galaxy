# Windomaker website

A space-themed site for a software development company. Scrolling is a journey through a generated 3D galaxy (Home),
Earth (Capabilities), Mars (Services and the delivery steps), a ringed gas giant (Projects), Jupiter (About) and Uranus, a
turquoise ringed ice giant (Contact), with drifting asteroids and comets throughout.

"Windomaker" is a **placeholder name**. Change it in [`app/lib/site.ts`](app/lib/site.ts).

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run typecheck  # TypeScript check
```

## Tech

Next.js (App Router) · TypeScript · Three.js (plain, no wrapper) · zod · Resend (contact email) · Vercel.

## Where things live

```
app/
  layout.tsx, page.tsx      page shell and the order of sections
  globals.css               colours, fonts, shared type (design tokens)
  ui/                       everything you see
    sections/               one file per page section (+ its .css)
    visuals/                the SVG drawings and the code-editor mock-up
    layout/                 header, mission ticker, side dot navigation
    space/                  3D canvas, shooting stars, launch button, scroll effects
    components/             button, chip list, glass frame
  lib/                      everything that is not visible
    data.ts                 ALL page text: chapters, capabilities, projects, stats, services, audiences, tech stack, pillars
    site.ts                 company name, description, menu links
    sections.ts             section ids, side-dot labels, where each planet sits in each section (BODY_KEYS)
    definitions.ts          types + contact form validation (zod)
    actions.ts              server action that sends the contact message
    scene/                  Three.js: index.ts, galaxy.ts, planets.ts, uranus.ts, bake.ts, mars.ts, nebula.ts, debris.ts, palettes.ts
    hooks/                  scroll behaviours (reveal, count-up, sideways cards, stacking cards)
docs/                       how to change content, how to deploy
```

Styles are plain `.css` files next to each component (class names are shared between sections, so CSS Modules
were not used). Colours and spacing come from the variables at the top of `app/globals.css`.

## Environment variables

Copy `.env.example` to `.env.local`. Without `RESEND_API_KEY` the contact form still works in development:
the message is printed in the terminal. In production, email must be configured or the form reports an error.

**AI agents / new developers:** start with [AGENTS.md](AGENTS.md), then [docs/architecture.md](docs/architecture.md) and
[docs/worklog.md](docs/worklog.md).

See [docs/change-content.md](docs/change-content.md) and [docs/deploy.md](docs/deploy.md).

**Hosting:** pushing to `main` publishes the site to GitHub Pages through `.github/workflows/deploy.yml`
(free; repository must be public). It can also run on Vercel with the working server-side contact form.

## Notes

- The 3D scene respects `prefers-reduced-motion` (slower spin, no comets, no shooting stars) and falls back to a CSS
  planet when WebGL is unavailable.
- Mars uses the public-domain NASA / JPL / USGS Viking colour mosaic (`public/textures/mars-color.jpg`, 3840x1920,
  from Wikimedia Commons) for its real colours and craters, with generated fine detail on top. It loads after the page and
  fades in; if it fails to load, the fully generated surface is shown. The asteroids are generated in code.
- Placeholder content: company name, the three projects, the four statistics and the contact recipient.
