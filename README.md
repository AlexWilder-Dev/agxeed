# AgXeed — "The tractor, redrawn"

A concept website for AgXeed, built as an interactive engineering drawing set.
Every visual on the page is generated live in WebGL, with no images or video: the AgBot is drafted line by line, then the drawing explodes, scans, plans, digs into the soil and works through the night as you scroll.

> **Concept proposal. This is not an official AgXeed website.** Product facts come from agxeed.com.
> The 3D machine is an original parametric interpretation. It is not AgXeed CAD data.

## View it

```bash
open dist/index.html          # macOS; on any OS, double-click it or drag it into Chrome, Edge, Safari or Firefox
```

`dist/index.html` is a single self-contained file of about 0.8 MB with JS, CSS and fonts inlined. It needs no server and no network connection, so it works offline in a meeting room. For the best result, present it full-screen on a laptop with a real GPU.

**Linked version:** `dist/concept.html` is the same site with a permanent "Website concept for AgXeed B.V. · Not an official AgXeed website" banner. Its sign-off approves the concept instead of booking a demo. Use this one wherever it's opened from a link.

**Presenting:** press <kbd>→</kbd> and <kbd>←</kbd> to glide between the key moment of each sheet, like slides. Ordinary scrolling still works everywhere.


## The drawing set

| Sheet | Title | What happens |
|---|---|---|
| 00 | General arrangement | A plotter draws the AgBot, with construction lines, a turntable and drafting leaders. A live dimension shows the track width moving between 1 900 and 3 200 mm. You can drag to rotate it. |
| 01 | Design change, Rev C | Side elevation. A conventional cab, seat and steering wheel are drawn in phantom line, red-lined with a revision cloud, then erased. |
| 02 | Exploded assembly | The machine comes apart into 12 numbered parts. Hover any line of the bill of materials and the matching part lights up on the drawing. |
| 03 | Perception | A ray-cast lidar simulation with real scan shadows, camera frustums and stop / slow / monitor zones. It detects a person in the path. |
| 04 | TraXwise mission | A live coverage-path planner on a 12 ha field. Change the working width or driving direction, or press **Optimise route** to search 180 headings for the fastest plan. The machine then drives it. |
| 05 | Soil stress A–A | A Boussinesq stress field, contoured, compares a conventional tyre with the AgBot track at equal load, checked against the 50 kPa @ 50 cm guideline. |
| 06 | Duty cycle | The scene switches to night mode with work lights and turning tracks. A 24 h dial shows a 10 h operator shift against up to 20 h on one tank. |
| 07 | Product range | T2 5, T2 7, W3 and W4, each drafted live in its own viewport. Hover a card to see it. |
| 08 | Approval | A title block with a working "Approve" stamp. |

## Develop

```bash
npm install
npm run build     # → dist/index.html
npm run dev       # rebuild on change
npm run serve     # http://localhost:4173
```

Source layout:

```
src/
  index.html, styles.css, main.js   page, drafting-sheet UI, orchestration
  director.js                       scroll → camera and scene keyframes
  gl/draft.js                       tiny CAD kernel: plotter-ordered edges + hidden-line occluders
  gl/agbot.js                       parametric AgBot (T2 5 / T2 7 / W3 / W4), explode, gauge, belts
  gl/lidar.js                       analytic ray-cast lidar scene + safety envelope
  gl/plan.js, gl/mission.js         coverage planner (pure maths) + its visuals
  gl/soil.js                        strip-load Boussinesq stress, isobars, stipple
  gl/materials.js, gl/stage.js      shaders, HDR bloom chain, camera rig
  ui/*                              labels, CAD cursor, dial, fleet viewports, scramble text
```

Built with three.js, d3-contour, esbuild, Archivo and IBM Plex Mono.

## What is factual and what is illustrative

- **From agxeed.com:** diesel-electric drive; rubber tracks; track width 1.90–3.20 m; lidar plus front and rear cameras; standard 3-point linkage, ISOBUS / TIM, VCU and TCU; up to 90% labour saving; 25–35% lower total cost; up to 20 h per tank at 75% engine load; up to 2,000 h a year; the two customer field logs; TraXwise mission planning.
- **Illustrative:** the machine geometry, the safety-zone shapes, the planner's speed and turn-time assumptions, and the soil model. The soil model is a 2D strip load with equal load, 0.55 m tyre contact against 2.4 m track contact. Each is labelled on the page.
