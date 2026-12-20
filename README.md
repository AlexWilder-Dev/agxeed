# AgXeed — homepage concept

A concept homepage for AgXeed, built in AgXeed's own brand: white and soft-grey sections, navy and green, heavy uppercase headlines, pill buttons and their logo.

The AgBot is a live 3D model in the real machine's finishes: silver panels, slate frame, black tracks, green wheels. It sketches itself in, then turns solid. As you scroll it opens up to show what's inside, scans for obstacles, drives a planned field route, compares soil pressure, and works through the night.

> **Concept proposal. This is not an official AgXeed website.** Copy, figures and customer quotes come from agxeed.com, and every link points to AgXeed's real pages.
> The 3D machine is an original parametric model. It is not AgXeed CAD data.

Live: https://alexwilder-dev.github.io/agxeed/ (noindex). The site deploys from `main` through GitHub Actions.

## View it

- **Online:** the live link above.
- **Offline, single file:** `dist/offline.html` has everything inlined. Double-click it to present without a network.

**Presenting:** press <kbd>→</kbd> and <kbd>←</kbd> to glide between the key moment of each section. Ordinary scrolling still works everywhere.

## Performance

Lighthouse on the live site:

| | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Desktop | 100 | 100 | 100 | 63* |
| Mobile (emulated, no GPU) | 72–86 | 100 | 100 | 63* |

\* The only SEO failure is the deliberate `noindex` for the pitch. Remove the `robots` meta tag in `src/index.html` for production.

Desktop timings: LCP 0.3–0.5 s, Total Blocking Time 30–60 ms, CLS 0. The whole page is 222 KB transferred.

How it gets there:

- **First paint in one response.**
  - The 53 KB (gzipped) HTML carries the CSS, the font and the logos. The font is Archivo, cut to the glyphs, weights and widths used: 90 KB → 32 KB.
  - The 3D app loads with `defer` from a cache-busted file, so the page paints before any JavaScript runs.
  - There is no loader.
- **Hero first, everything else later.**
  - Only the hero machine is built at start, and its shaders compile in a separate task.
  - The lidar, route planner, soil and range scenes build in idle-time slices once you interact (or after 5 s). Any of them builds at once if you jump straight to its section.
- **Cheap rendering.**
  - Daylight sections draw straight to the canvas.
  - The bloom and grain chain is created lazily and used only for the navy night sections.
  - A pixel budget caps very large and very dense screens, and resolution adapts when frames run long.
  - The page drops to 30 fps when idle and stops drawing when the footer covers the scene.
- **No-GPU devices** (VMs, remote desktops, test rigs) are detected and get a lighter mode: fewer lidar points, no post-processing, animations shown complete, and no drawing while the page is at rest.
- **DOM work kept small.** Layout reads are batched before writes, and labels and classes are only touched when they change.

For production, serve `dist/assets/*` with a long, immutable cache lifetime: the filenames are content-hashed. GitHub Pages fixes caching at 10 minutes.

## Sections

| # | Section | What happens |
|---|---|---|
| 00 | Freedom to farm. Power to grow. | The AgBot sketches in, then turns solid. Notes point out its key features, and a live label shows the track width moving between 1 900 and 3 200 mm. You can drag to rotate the machine. |
| 01 | Why autonomy | Side view. A ghosted cab, seat and steering wheel fade away. AgXeed's headline figures sit alongside. |
| 02 | Inside the AgBot T2 | An exploded view. Hover a line of the "What's inside" list and the matching part lights up while the rest ghosts. |
| 03 | Safety | A lidar scan of the field with front and rear camera views and monitor / slow / stop zones. It picks up an obstacle in the path. |
| 04 | TraXwise | A working route planner on a 12 ha field. Change the working width or direction, or press "Find the fastest route", and the machine drives the result. |
| 05 | Less compaction | A cross-section of the soil compares pressure under a tyre and under the AgBot track. A quote from Volker Hack sits alongside. |
| 06 | Works while you sleep | Night mode, in navy, with work lights and a 24 h dial. Quotes from AgXeed customers. |
| 07 | The AgBot range | T2 5, T2 7, W3 and W4, each rendered live in its own card and linked to its product page. |
| 08 | See it for yourself | Find a dealer, talk to sales, or email AgXeed. |

## Develop

```bash
npm install
npm run build     # → dist/index.html, dist/assets/app.<hash>.js, dist/offline.html
npm run dev       # rebuild on change
npm run serve     # http://localhost:4173
```

```
src/
  index.html, styles.css, main.js   page, brand styling, orchestration
  director.js                       scroll → camera and scene keyframes
  assets/                           AgXeed logos (inlined at build)
  gl/draft.js                       line + solid-finish geometry builder
  gl/agbot.js                       parametric AgBot (T2 5 / T2 7 / W3 / W4): sketch-in, explode, gauge, tracks
  gl/lidar.js                       ray-cast lidar scene + safety zones
  gl/plan.js, gl/mission.js         coverage route planner (pure maths) + its visuals
  gl/soil.js                        soil pressure model, isobars, earth section
  gl/materials.js, gl/stage.js      shaders, lighting, day/night theme, camera rig
  ui/*                              projected labels, dial, range viewports
```

Built with three.js, d3-contour, esbuild and Archivo, a free stand-in for AgXeed's FatFrank and Indivisible. The font subset in `src/fonts/` was made with fontTools (`varLib.instancer` + `pyftsubset`).

## What is factual and what is illustrative

- **From agxeed.com:**
  - Product facts: diesel-electric drive, rubber tracks, track width 1.90–3.20 m, lidar plus front and rear cameras, standard 3-point linkage, ISOBUS / TIM, VCU and TCU, and TraXwise mission planning.
  - Figures: up to 90% labour saving, 25–35% lower total cost, up to 20 h per tank at 75% engine load, and up to 2,000 h a year.
  - Customer quotes from Volker Hack and SCEA du Trésor.
- **Illustrative:**
  - The machine geometry.
  - The safety-zone shapes.
  - The planner's speed and turn-time assumptions.
  - The soil model: a 2D strip load at equal load, with 0.55 m tyre contact against 2.4 m track contact.

  Each is labelled on the page.
