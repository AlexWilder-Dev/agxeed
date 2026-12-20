// Production build.
//   dist/index.html              HTML with critical CSS, subset font and logos inlined (one round trip to first paint)
//   dist/assets/app.<hash>.js    the 3D app, loaded with `defer` so it never blocks rendering (+ source map)
//   dist/og.jpg                  link-preview image
//   dist/offline.html            everything in one file, for presenting without a network
import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const watch = process.argv.includes('--watch');

const minifyHtml = (html) =>
  html
    .replace(/<!--(?!\s*#)[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\n\s*/g, '\n')
    .trim();

async function build() {
  const t0 = Date.now();
  const [js, css] = await Promise.all([
    esbuild.build({
      entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020',
      write: false, legalComments: 'none', sourcemap: 'external', outfile: 'dist/assets/app.js',
    }),
    esbuild.build({
      entryPoints: ['src/styles.css'], bundle: true, minify: true, write: false,
      loader: { '.woff2': 'dataurl', '.webp': 'dataurl' },
    }),
  ]);
  const jsFile = js.outputFiles.find((f) => f.path.endsWith('.js'));
  const mapFile = js.outputFiles.find((f) => f.path.endsWith('.map'));
  const hash = createHash('sha256').update(jsFile.contents).digest('hex').slice(0, 10);
  const appName = `app.${hash}.js`;
  const jsText = jsFile.text.replace(/\/\/# sourceMappingURL=.*$/m, '');

  let html = await fs.readFile('src/index.html', 'utf8');
  // inline local images so the first paint needs no extra requests
  const mime = { webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg' };
  for (const m of [...html.matchAll(/src="\.\/(assets\/[^"]+\.(webp|png|svg|jpg))"/g)]) {
    const data = (await fs.readFile(`src/${m[1]}`)).toString('base64');
    html = html.split(m[0]).join(`src="data:${mime[m[2]]};base64,${data}"`);
  }
  html = html.replace('<link rel="stylesheet" href="./styles.css">', () => `<style>${css.outputFiles[0].text}</style>`);
  const tag = '<script type="module" src="./main.js"></script>';
  // web: the script is discovered in <head> and runs after parsing
  const web = minifyHtml(html.replace(tag, '').replace('</head>', () => `<script defer src="./assets/${appName}"></script></head>`));
  const offline = minifyHtml(html.replace(tag, () => `<script>${jsText.replace(/<\/script/gi, '<\\/script')}</script>`));

  await fs.mkdir('dist/assets', { recursive: true });
  for (const f of await fs.readdir('dist/assets')) if (/^app\.[0-9a-f]+\.js(\.map)?$/.test(f) && !f.startsWith(appName)) await fs.unlink(`dist/assets/${f}`);
  await Promise.all([
    fs.writeFile('dist/index.html', web),
    fs.writeFile('dist/offline.html', offline),
    fs.writeFile(`dist/assets/${appName}`, `${jsText}//# sourceMappingURL=${appName}.map\n`),
    fs.writeFile(`dist/assets/${appName}.map`, mapFile.text),
    fs.copyFile('src/assets/og.jpg', 'dist/og.jpg').catch(() => {}),
  ]);
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`built in ${Date.now() - t0} ms: index.html ${kb(web.length)} + ${appName} ${kb(jsText.length)} | offline.html ${kb(offline.length)}`);
}

await build();
if (watch) {
  let timer;
  for await (const _ of fs.watch('src', { recursive: true })) {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 80);
  }
}
