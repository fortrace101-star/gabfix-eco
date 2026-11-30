import { build } from 'esbuild';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const work = path.join(root, '.prerender');

await mkdir(work, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/prerender/privacy.tsx')],
  outfile: path.join(work, 'privacy.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/server'],
  alias: { '@mobile': path.join(root, '../client-app/src') },
  loader: { '.css': 'empty', '.png': 'empty' },
  logLevel: 'warning',
});

const { renderPrivacyPage } = await import(pathToFileURL(path.join(work, 'privacy.mjs')).href);
const markup = renderPrivacyPage();

const indexHtml = await readFile(path.join(dist, 'index.html'), 'utf8');
const assets = await readdir(path.join(dist, 'assets'));
const pageCss = assets.find((file) => /^PrivacyPolicy-.*\.css$/.test(file));
const baseCss = assets.find((file) => /^index-.*\.css$/.test(file));

const styles = [baseCss, pageCss]
  .filter(Boolean)
  .map((file) => `    <link rel="stylesheet" href="./assets/${file}" />`)
  .join('\n');

const head =
  `    <meta name="description" content="How Gabfix Home Solutions collects, uses and protects your information." />\n` +
  `    <meta name="robots" content="index, follow" />\n` +
  `    <link rel="canonical" href="/privacy-policy" />\n` +
  (styles ? `${styles}\n` : '');

const html = indexHtml
  .replace('<title>Gabfix Operations</title>', '<title>Privacy Policy · Gabfix Home Solutions</title>')
  .replace('</head>', `${head}  </head>`)
  .replace('<div id="root"></div>', `<div id="root">${markup}</div>`);

if (html === indexHtml) {
  throw new Error('prerender: could not inject the privacy page into dist/index.html');
}

await writeFile(path.join(dist, 'privacy-policy.html'), html, 'utf8');
await rm(work, { recursive: true, force: true });

console.log(`prerender: wrote dist/privacy-policy.html (${markup.length} bytes of markup)`);
