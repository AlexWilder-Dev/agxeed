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
      loader: { '.woff2': 'dataurl', '.webp': 'dataurl' },
    }),
  ]);
  let html = await fs.readFile('src/index.html', 'utf8');
  // inline local images so dist/index.html stays a single self-contained file
  const mime = { webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg' };
  for (const m of [...html.matchAll(/src="\.\/(assets\/[^"]+\.(webp|png|svg|jpg))"/g)]) {
    const data = (await fs.readFile(`src/${m[1]}`)).toString('base64');
    html = html.split(m[0]).join(`src="data:${mime[m[2]]};base64,${data}"`);
  }
  const jsText = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  html = html.replace('<link rel="stylesheet" href="./styles.css">', () => `<style>${css.outputFiles[0].text}</style>`);
  html = html.replace('<script type="module" src="./main.js"></script>', () => `<script>${jsText}</script>`);
  await fs.mkdir('dist', { recursive: true });
  await fs.writeFile('dist/index.html', html);
  console.log(`built dist/index.html  ${(html.length / 1024).toFixed(0)} KB  in ${Date.now() - t0} ms`);
}

await build();
if (watch) {
  let timer;
  for await (const _ of fs.watch('src', { recursive: true })) {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 80);
  }
}
