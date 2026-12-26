#!/usr/bin/env node
// build.mjs - the CLI as one file: src/main.ts and @plaintask/core bundled into dist/plaintask.mjs.
// src/plaintask-mcp.mjs, which starts that file as the MCP server, is written beside it with that file's name.
// The flock binding stays outside the bundle and is imported only when a save takes the lock.
// esbuild cannot inline the native module. --help, --version and a read do not load it.
// The version in package.json is written into the file: it is what `plaintask --version` prints.
// An <outfile> builds there instead and leaves dist/ alone, so test files that run at once each build their own.
//   node apps/cli/build.mjs [<outfile>]
import { build } from 'esbuild';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const outfile = process.argv[2] ? resolve(process.argv[2]) : path('dist/plaintask.mjs');
const { version } = JSON.parse(await readFile(path('package.json'), 'utf8'));

if (!process.argv[2]) await rm(path('dist/'), { recursive: true, force: true });
await build({
  entryPoints: [path('src/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  define: { PLAINTASK_VERSION: JSON.stringify(version) },
  external: ['@deepseek-ai/node-addon-system', '@deepseek-ai/node-addon-system/flock'],
  logLevel: 'warning',
});
const mcp = join(dirname(outfile), 'plaintask-mcp.mjs');
const launcher = await readFile(path('src/plaintask-mcp.mjs'), 'utf8');
await writeFile(mcp, launcher.replace("'plaintask.mjs'", () => JSON.stringify(basename(outfile))));
for (const command of [outfile, mcp]) await chmod(command, 0o755);
