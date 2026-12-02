#!/usr/bin/env node
// cli-binary.mjs - the `plaintask` command as one executable that needs no Node.js installed: apps/cli's bundle inside
// a copy of Node 26, built with Node's single executable application support (`node --build-sea`). build-app.mjs puts
// it in the app as Contents/MacOS/plaintask-cli, so an agent app can start `plaintask-cli mcp` on a Mac with only the app.
// Node is downloaded once from nodejs.org and checked against a pinned SHA-256; the official build links no Homebrew libraries.
//   node apps/desktop/scripts/cli-binary.mjs     prints the path of the built executable
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NODE_VERSION = '26.14.0';
const SHA256 = '57b68150e469154b550b3c7cc37311c53daeeb8517641d601e40c53e4c8ce26a';
const NAME = `node-v${NODE_VERSION}-darwin-arm64`;
const ARCHIVE = `https://nodejs.org/dist/v${NODE_VERSION}/${NAME}.tar.xz`;

const here = (path) => fileURLToPath(new URL('../' + path, import.meta.url));
const runtime = here('src-tauri/node-runtime');
const node = join(runtime, 'node');
const stamp = join(runtime, '.sha256');
const bundle = fileURLToPath(new URL('../../cli/dist/plaintask.mjs', import.meta.url));
export const OUTPUT = here('src-tauri/target/plaintask-cli');

async function downloadNode() {
  if (existsSync(node) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === SHA256) return;
  const response = await fetch(ARCHIVE);
  if (!response.ok) throw new Error(`${ARCHIVE}: HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const found = createHash('sha256').update(archive).digest('hex');
  if (found !== SHA256) throw new Error(`${ARCHIVE}: SHA-256 is ${found}, expected ${SHA256}`);
  const work = await mkdtemp(join(tmpdir(), 'plaintask-node-'));
  try {
    execFileSync('tar', ['-xJf', '-', '-C', work, `${NAME}/bin/node`], { input: archive });
    await rm(runtime, { recursive: true, force: true });
    await mkdir(runtime, { recursive: true });
    await cp(join(work, NAME, 'bin/node'), node);
    await writeFile(stamp, found + '\n');
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Builds the executable at OUTPUT and resolves with its path. It is signed ad hoc, which an Apple silicon Mac needs to
    run it; build-app.mjs signs it again with the app's identity. */
export async function buildCliBinary() {
  await downloadNode();
  execFileSync(process.execPath, [fileURLToPath(new URL('../../cli/build.mjs', import.meta.url))], { stdio: 'inherit' });
  const work = await mkdtemp(join(tmpdir(), 'plaintask-sea-'));
  try {
    const config = join(work, 'sea-config.json');
    await writeFile(config, JSON.stringify({
      main: bundle, mainFormat: 'module', output: OUTPUT, disableExperimentalSEAWarning: true, useCodeCache: true,
    }));
    await mkdir(here('src-tauri/target'), { recursive: true });
    execFileSync(node, ['--build-sea', config], { stdio: ['ignore', 'ignore', 'inherit'] });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  execFileSync('codesign', ['--force', '--sign', '-', OUTPUT]);
  return OUTPUT;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await buildCliBinary());
