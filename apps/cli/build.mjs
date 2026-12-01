#!/usr/bin/env node
// build.mjs - the CLI as one file with no dependencies: src/main.ts and @plaintask/core bundled into dist/plaintask.mjs.
// The version in package.json is written into the file: it is what `plaintask --version` prints.
//   node apps/cli/build.mjs
import { build } from 'esbuild';
import { chmod, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const outfile = path('dist/plaintask.mjs');
const { version } = JSON.parse(await readFile(path('package.json'), 'utf8'));

await rm(path('dist/'), { recursive: true, force: true });
await build({
  entryPoints: [path('src/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  define: { PLAINTASK_VERSION: JSON.stringify(version) },
  logLevel: 'warning',
});
await chmod(outfile, 0o755);
