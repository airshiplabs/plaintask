import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(ROOT, path), 'utf8');

test('every `plaintask <command>` the feature map names is a command of the CLI', () => {
  const commands = [...read('apps/cli/src/cli.ts').matchAll(/^ {2}plaintask ([a-z-]+)/gm)].map(([, name]) => name);
  assert.ok(commands.includes('empty-trash'), 'apps/cli/src/cli.ts no longer lists its commands as "  plaintask <command>" lines in its usage text');
  const fenced = text => [...text.matchAll(/^```[\s\S]*?^```/gm)].flatMap(([block]) => [...block.matchAll(/(?<![\w./-])plaintask ([a-z-]+)/g)]);
  const unknown = globSync('docs/feature-map/**/*.md', { cwd: ROOT }).flatMap(file =>
    [...read(file).matchAll(/`plaintask ([a-z-]+)/g), ...fenced(read(file))].filter(([, name]) => !commands.includes(name)).map(([, name]) => file + ' names `plaintask ' + name + '`'));
  assert.deepEqual(unknown, [], 'the CLI has no such command. Its commands: ' + commands.join(', '));
});
