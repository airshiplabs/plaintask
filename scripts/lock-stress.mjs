#!/usr/bin/env node
// lock-stress.mjs - forty writers, a thousand rounds, zero lost edits.
// The suite runs a shorter copy (tests/lock.test.mjs). This is the full run.
//   node --experimental-strip-types scripts/lock-stress.mjs
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fsStorage, writeLockPath } from '../apps/cli/src/storage.ts';

const rounds = Number(process.argv[2] ?? 1000);
const writers = Number(process.argv[3] ?? 40);
const root = mkdtempSync(join(tmpdir(), 'plaintask-lock-stress-'));
const tasks = join(root, 'Tasks');
await mkdir(tasks);
await writeFile(join(tasks, 'Inbox.md'), '0\n');
const storage = fsStorage(tasks, { agent: 'ada' });
const lock = await writeLockPath(tasks);
const start = Date.now();
for (let round = 0; round < rounds; round++) {
  await Promise.all(Array.from({ length: writers }, () => storage.lock(async () => {
    const cur = Number((await storage.read('inbox')).trim());
    await storage.write('inbox', String(cur + 1) + '\n');
  })));
}
const got = Number((await readFile(join(tasks, 'Inbox.md'), 'utf8')).trim());
const expected = writers * rounds;
console.log(got + ' of ' + expected + ' edits in ' + (Date.now() - start) + ' ms');
await rm(lock, { force: true }).catch(() => undefined);
await rm(dirname(lock), { recursive: true, force: true }).catch(() => undefined);
rmSync(root, { recursive: true, force: true });
if (got !== expected) process.exit(1);
