import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const out = process.argv[2] ? resolve(process.argv[2]) + '/' : path('dist/');

if (!process.argv[2]) await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

await build({
  entryPoints: { main: path('src/main.ts') },
  outdir: out,
  bundle: true,
  format: 'esm',
  target: 'safari15',
  minify: true,
  logLevel: 'warning',
});

await build({
  entryPoints: { rules: path('native/rules.ts') },
  outdir: path('native/build/'),
  bundle: true,
  format: 'iife',
  target: 'safari15',
  minify: true,
  logLevel: 'warning',
});

const copies = [
  ['src/index.html', 'index.html'],
  ['../desktop/src/app.css', 'app.css'],
  ['src/mobile.css', 'mobile.css'],
  ['../../packages/design-system/tokens.css', 'tokens.css'],
  ['../../packages/design-system/components/bundle.css', 'bundle.css'],
  ['../../packages/design-system/components/bundle.js', 'bundle.js'],
];
await Promise.all(copies.map(([from, to]) => copyFile(path(from), out + to)));
