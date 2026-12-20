// Bundles src/ into a single, self-contained dist/index.html (JS, CSS and fonts inlined)
// so the site can be opened straight from disk or dropped on any static host.
import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';

const watch = process.argv.includes('--watch');

async function build() {
  const t0 = Date.now();
  const [js, css] = await Promise.all([
    esbuild.build({
      entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife',
      target: 'es2020', write: false, legalComments: 'none',
    }),
    esbuild.build({
      entryPoints: ['src/styles.css'], bundle: true, minify: true, write: false,
      loader: { '.woff2': 'dataurl' },
    }),
  ]);
  let html = await fs.readFile('src/index.html', 'utf8');
  const jsText = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  html = html.replace('<link rel="stylesheet" href="./styles.css">', () => `<style>${css.outputFiles[0].text}</style>`);
  html = html.replace('<script type="module" src="./main.js"></script>', () => `<script>${jsText}</script>`);
  await fs.mkdir('dist', { recursive: true });
  await fs.writeFile('dist/index.html', html);
  const concept = pitch(html);
  await fs.writeFile('dist/concept.html', concept);
  console.log(`built dist/index.html  ${(html.length / 1024).toFixed(0)} KB  + dist/concept.html  in ${Date.now() - t0} ms`);
}

// The linked build: a permanent banner says what this is, and the sign-off approves the concept
// rather than imitating AgXeed's own demo booking.
function pitch(html) {
  const swaps = [
    ['<title>AgXeed — The tractor, redrawn</title>',
      '<title>AgXeed website concept — The tractor, redrawn</title>\n<meta name="claude:search" content="A website concept for AgXeed\'s autonomous AgBot tractors, built as an interactive blueprint drawing set. Scrolling plays animated 3D line drawings: the machine being drafted, an exploded parts view, a lidar safety scan, a field route planner, a soil stress section and a night shift. Navy blueprint with green accents, like a CAD sheet or engineering drawing.">'],
    ['<body class="is-loading">',
      '<body class="is-loading is-pitch">\n<div class="pitchbar" role="note"><i></i><span><b>Website concept for AgXeed B.V.</b></span><span>&middot; Not an official AgXeed website</span></div>'],
    ['<p>Freedom to farm. Power to grow.</p>', '<p>A website concept for AgXeed.</p>'],
    ['data-approve>Approve &amp; book a field demo</button>', 'data-approve>Approve this concept</button>'],
    ['<span class="stamp__sub">for field demo &middot; <i data-today>', '<span class="stamp__sub">concept sign&#8209;off &middot; <i data-today>'],
    ['Find a dealer on agxeed.com <span class="arr">', 'Visit agxeed.com <span class="arr">'],
    ['now pick a date', 'concept signed off'],
  ];
  for (const [a, b] of swaps) {
    if (!html.includes(a)) throw new Error(`pitch build: marker not found: ${a.slice(0, 60)}`);
    html = html.replace(a, () => b);
  }
  return html;
}

await build();
if (watch) {
  let timer;
  for await (const _ of fs.watch('src', { recursive: true })) {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 80);
  }
}
