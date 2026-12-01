#!/usr/bin/env node
// build.mjs - the CLI as one file with no dependencies: src/main.ts and @plaintask/core bundled into dist/plaintask.mjs.
//   node apps/cli/build.mjs
import { build } from 'esbuild';
import { chmod, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const outfile = path('dist/plaintask.mjs');

await rm(path('dist/'), { recursive: true, force: true });
await build({
  entryPoints: [path('src/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
});
await chmod(outfile, 0o755);
